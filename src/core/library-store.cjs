'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  VALID_AGENTS,
  ValidationError,
  validateSlug,
  resolveSafeChildPath,
  parseSkillMarkdown
} = require('../contracts/schema.cjs');
const { scanSkillBundle } = require('./security-scanner.cjs');
const { atomicWriteFile } = require('./snapshot-store.cjs');
const { withCatalogLock, resolveAuditOrigin } = require('./lock-and-audit.cjs');
const { readAllExtraFilesFromDir } = require('./skill-bundle-io.cjs');

const VALID_PLUGIN_KINDS = new Set(['mcp-server', 'external-skill', 'host-plugin']);
const MAX_SKILL_MD_BYTES = 512 * 1024;
const EXTRA_COPY_SUBDIRS = new Set(['resources', 'examples', 'assets']);

function copyDirSafeNoSymlinks(srcDir, dstDir, depth = 0) {
  if (depth > 8) {
    throw new ValidationError('ERR_UNSCANNABLE_SKILL_FILE', 'Directory nesting exceeds safety limit.');
  }
  const srcStat = fs.lstatSync(srcDir);
  if (srcStat.isSymbolicLink() || !srcStat.isDirectory()) {
    throw new ValidationError('ERR_UNSCANNABLE_SKILL_FILE', 'Symlinks are forbidden in skill bundles.');
  }
  fs.mkdirSync(dstDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    if (entry.name.startsWith('.') || entry.name === '__pycache__') continue;
    const srcPath = resolveSafeChildPath(srcDir, entry.name);
    const dstPath = resolveSafeChildPath(dstDir, entry.name);
    const lstat = fs.lstatSync(srcPath);
    if (lstat.isSymbolicLink()) {
      throw new ValidationError('ERR_UNSCANNABLE_SKILL_FILE', `Symlink forbidden during copy: ${entry.name}`);
    }
    if (lstat.isDirectory()) {
      copyDirSafeNoSymlinks(srcPath, dstPath, depth + 1);
    } else if (lstat.isFile()) {
      fs.copyFileSync(srcPath, dstPath);
    }
  }
}

function splitBundleExtraFiles(skillDir, { strict = false } = {}) {
  const references = {};
  const scripts = {};
  const otherAllowed = {};
  const extraFiles = readAllExtraFilesFromDir(skillDir, { strict });
  for (const [rel, content] of Object.entries(extraFiles)) {
    if (typeof content !== 'string' || content.startsWith('\0')) continue;
    if (rel.startsWith('references/')) {
      references[rel.slice('references/'.length)] = content;
    } else if (rel.startsWith('scripts/')) {
      scripts[rel.slice('scripts/'.length)] = content;
    } else {
      const top = rel.split('/')[0];
      if (EXTRA_COPY_SUBDIRS.has(top)) otherAllowed[rel] = content;
    }
  }
  return { references, scripts, otherAllowed, extraFiles };
}

class LibraryStore {
  constructor(catalogService) {
    this.catalog = catalogService;
    this.rosettaRoot = catalogService.rosettaRoot;
    this.libraryDir = path.join(this.rosettaRoot, 'library');
    this.skillsDir = path.join(this.libraryDir, 'skills');
    this.pluginsPath = path.join(this.libraryDir, 'plugins.json');
  }

  ensureDirs() {
    fs.mkdirSync(this.skillsDir, { recursive: true });
    if (!fs.existsSync(this.pluginsPath)) {
      atomicWriteFile(this.pluginsPath, JSON.stringify({ version: 1, plugins: [] }, null, 2) + '\n');
    }
  }

  _readLibrarySkillRecord(skillId, { includeContent = false, strict = false } = {}) {
    validateSlug(skillId, 'library skill id');
    const dir = resolveSafeChildPath(this.skillsDir, skillId);
    if (!fs.existsSync(dir)) {
      throw new ValidationError('ERR_LIBRARY_SKILL_NOT_FOUND', `冷库中未找到技能包: ${skillId}`);
    }
    const dirStat = fs.lstatSync(dir);
    if (dirStat.isSymbolicLink() || !dirStat.isDirectory()) {
      throw new ValidationError('ERR_UNSCANNABLE_SKILL_FILE', `冷库技能目录不可为符号链接: ${skillId}`);
    }
    const mdPath = path.join(dir, 'SKILL.md');
    if (!fs.existsSync(mdPath)) {
      throw new ValidationError('ERR_LIBRARY_SKILL_NOT_FOUND', `冷库中未找到技能包: ${skillId}`);
    }
    const mdStat = fs.lstatSync(mdPath);
    if (mdStat.isSymbolicLink() || !mdStat.isFile()) {
      throw new ValidationError('ERR_UNSCANNABLE_SKILL_FILE', `冷库 SKILL.md 不可为符号链接: ${skillId}`);
    }
    if (mdStat.size > MAX_SKILL_MD_BYTES) {
      throw new ValidationError('ERR_UNSCANNABLE_SKILL_FILE', `冷库 SKILL.md 超过 512 KB 安全上限: ${skillId}`);
    }
    const rawBuf = fs.readFileSync(mdPath);
    if (rawBuf.includes(0)) {
      throw new ValidationError('ERR_UNSCANNABLE_SKILL_FILE', `冷库 SKILL.md 包含空字节/二进制内容: ${skillId}`);
    }
    const rawMarkdown = rawBuf.toString('utf8');
    const parsed = parseSkillMarkdown(rawMarkdown);
    const metaPath = path.join(dir, 'rosetta.meta.json');
    let meta = {};
    if (fs.existsSync(metaPath)) {
      const metaStat = fs.lstatSync(metaPath);
      if (metaStat.isSymbolicLink() || !metaStat.isFile() || metaStat.size > MAX_SKILL_MD_BYTES) {
        throw new ValidationError('ERR_UNSCANNABLE_SKILL_FILE', `冷库元数据文件异常或为符号链接: ${skillId}`);
      }
      try {
        meta = JSON.parse(fs.readFileSync(metaPath, 'utf8')) || {};
      } catch (_badMeta) {
        meta = {};
      }
    }
    const { references, scripts, otherAllowed, extraFiles } = splitBundleExtraFiles(dir, { strict });
    const security = scanSkillBundle({ markdown: rawMarkdown, extraFiles });

    const activeSkillDir = path.join(this.catalog.skillsDir, skillId, 'SKILL.md');
    const installedInWheel = fs.existsSync(activeSkillDir);

    const record = {
      id: skillId,
      kind: 'skill',
      categoryId: meta.categoryId || 'aesthetics',
      title: meta.title || parsed.frontmatter.name || skillId,
      summary: meta.summary || parsed.frontmatter.description || '',
      version: meta.version || '1.0.0',
      origin: meta.origin || 'bespoke',
      license: meta.license || '',
      sourceUrl: meta.sourceUrl || '',
      tags: Array.isArray(meta.tags) ? meta.tags : [],
      flavor: Array.isArray(meta.flavor) ? meta.flavor : [],
      lintExemptions: meta.lintExemptions || null,
      references: Object.keys(references).sort(),
      scripts: Object.keys(scripts).sort(),
      security,
      installedInWheel
    };

    if (includeContent) {
      record.rawMarkdown = rawMarkdown;
      record.body = parsed.body;
      record.referenceFiles = references;
      record.scriptFiles = scripts;
      record.otherAllowedFiles = otherAllowed;
      record.annotation = meta.annotation || '';
    }
    return record;
  }

  listLibrarySkills({ categoryId, query } = {}) {
    this.ensureDirs();
    const q = String(query || '').trim().toLowerCase();
    const catFilter = String(categoryId || '').trim().toLowerCase();
    const out = [];
    for (const entry of fs.readdirSync(this.skillsDir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      try {
        const rec = this._readLibrarySkillRecord(entry.name, { includeContent: false });
        if (catFilter && catFilter !== 'all' && String(rec.categoryId).toLowerCase() !== catFilter) continue;
        if (q) {
          const hay = [rec.id, rec.title, rec.summary, rec.license, ...(rec.tags || [])].join(' ').toLowerCase();
          if (!hay.includes(q)) continue;
        }
        out.push(rec);
      } catch (_skipMalformed) { /* ignore malformed cold entry */ }
    }
    out.sort((a, b) => a.categoryId.localeCompare(b.categoryId) || a.id.localeCompare(b.id));
    return out;
  }

  previewLibrarySkill(skillId) {
    this.ensureDirs();
    return this._readLibrarySkillRecord(skillId, { includeContent: true });
  }

  installLibrarySkill(skillId, opts = {}, actorOrOrigin = 'User') {
    this.ensureDirs();
    return withCatalogLock(this.rosettaRoot, () => {
      const origin = resolveAuditOrigin(actorOrOrigin, 'desktop');
      const forwardOrigin = (actorOrOrigin && typeof actorOrOrigin === 'object') ? actorOrOrigin : origin;
      const rec = this._readLibrarySkillRecord(skillId, { includeContent: true, strict: true });
      if (!rec.security.passed) {
        const err = new ValidationError(
          'ERR_SECURITY_BLOCKED',
          `冷库技能 ${skillId} 未通过静态安全扫描 (${rec.security.verdict})，已阻止装载进轮盘。`
        );
        err.scanResult = rec.security;
        throw err;
      }

      const allAssign = this.catalog.getAssignments();
      const existingAssign = allAssign[rec.id];
      const assigned = {};
      if (opts.assigned && typeof opts.assigned === 'object') {
        for (const a of VALID_AGENTS) assigned[a] = Boolean(opts.assigned[a]);
      } else if (existingAssign && typeof existingAssign === 'object') {
        for (const a of VALID_AGENTS) assigned[a] = Boolean(existingAssign[a]);
      } else {
        for (const a of VALID_AGENTS) assigned[a] = true;
      }

      const savePayload = {
        id: rec.id,
        categoryId: rec.categoryId,
        title: rec.title,
        summary: rec.summary,
        annotation: rec.annotation || '',
        origin: rec.origin,
        sourceUrl: rec.sourceUrl,
        version: rec.version,
        tags: rec.tags,
        flavor: rec.flavor,
        lintExemptions: rec.lintExemptions || undefined,
        body: rec.body,
        references: rec.referenceFiles,
        scripts: rec.scriptFiles,
        assigned
      };
      if (rec.otherAllowedFiles && Object.keys(rec.otherAllowedFiles).length > 0) {
        savePayload.extraFiles = rec.otherAllowedFiles;
      }

      const saved = this.catalog.saveSkill(savePayload, Object.assign({}, forwardOrigin, {
        reason: `从预备冷库装载技能 ${rec.id} (${rec.categoryId})`
      }));

      this.catalog.audit.log(Object.assign({}, origin, {
        action: 'library.skill_install',
        targetId: rec.id,
        summary: `从冷库装载技能「${rec.title}」进入板块 ${rec.categoryId}`
      }));

      return { installed: true, skill: saved };
    });
  }

  shelveSkillToLibrary(skillId, actorOrOrigin = 'User') {
    this.ensureDirs();
    validateSlug(skillId, 'skill id');
    return withCatalogLock(this.rosettaRoot, () => {
      const origin = resolveAuditOrigin(actorOrOrigin, 'desktop');
      const forwardOrigin = (actorOrOrigin && typeof actorOrOrigin === 'object') ? actorOrOrigin : origin;
      const liveDir = resolveSafeChildPath(this.catalog.skillsDir, skillId);
      if (!fs.existsSync(path.join(liveDir, 'SKILL.md'))) {
        throw new ValidationError('ERR_SKILL_NOT_FOUND', `现役轮盘中未找到技能: ${skillId}`);
      }
      const liveSkill = this.catalog.getSkill(skillId, { includeBody: false });
      if (liveSkill.diskDrifted) {
        throw new ValidationError(
          'ERR_UNREVIEWED_DISK_DRIFT',
          `现役技能 ${skillId} 存在未审阅的磁盘漂移，请先在桌面端审阅 Diff（采纳或还原）后再退回冷库。`
        );
      }
      const coldDir = resolveSafeChildPath(this.skillsDir, skillId);
      if (fs.existsSync(coldDir) && fs.lstatSync(coldDir).isSymbolicLink()) {
        throw new ValidationError('ERR_UNSCANNABLE_SKILL_FILE', `冷库目标目录不可为符号链接: ${skillId}`);
      }
      const stamp = `${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
      const stageDir = resolveSafeChildPath(this.skillsDir, `.rosetta-tmp-${skillId}-${stamp}`);
      const backupDir = resolveSafeChildPath(this.skillsDir, `.rosetta-bak-${skillId}-${stamp}`);
      let movedBackup = false;
      try {
        copyDirSafeNoSymlinks(liveDir, stageDir);
        if (fs.existsSync(coldDir)) {
          fs.renameSync(coldDir, backupDir);
          movedBackup = true;
        }
        fs.renameSync(stageDir, coldDir);
        if (movedBackup && fs.existsSync(backupDir)) {
          fs.rmSync(backupDir, { recursive: true, force: true });
        }
      } catch (err) {
        if (fs.existsSync(stageDir)) fs.rmSync(stageDir, { recursive: true, force: true });
        if (movedBackup && !fs.existsSync(coldDir) && fs.existsSync(backupDir)) {
          try { fs.renameSync(backupDir, coldDir); } catch (_restoreErr) { /* best effort */ }
        }
        throw err;
      }
      this.catalog.deleteSkill(skillId, forwardOrigin);
      this.catalog.audit.log(Object.assign({}, origin, {
        action: 'library.skill_shelve',
        targetId: skillId,
        summary: `已将现役技能 ${skillId} 备份退回冷库并移出轮盘`
      }));
      return { shelved: true, skillId, coldDir };
    });
  }

  _readPluginsFile() {
    this.ensureDirs();
    try {
      const raw = JSON.parse(fs.readFileSync(this.pluginsPath, 'utf8'));
      return {
        version: raw.version || 1,
        plugins: Array.isArray(raw.plugins) ? raw.plugins : []
      };
    } catch (_bad) {
      return { version: 1, plugins: [] };
    }
  }

  listLibraryPlugins({ categoryId, query } = {}) {
    const raw = this._readPluginsFile();
    const activeMcps = new Set(this.catalog.getMcpRegistry().map((m) => m.id));
    const activeExt = new Set(this.catalog.externalSkills.listExternalSkills().map((e) => e.id));
    const q = String(query || '').trim().toLowerCase();
    const catFilter = String(categoryId || '').trim().toLowerCase();

    const out = [];
    for (const p of raw.plugins) {
      if (!p || !p.id) continue;
      const item = {
        id: String(p.id),
        kind: VALID_PLUGIN_KINDS.has(p.kind) ? p.kind : 'mcp-server',
        categoryId: p.categoryId || 'industrial',
        title: String(p.title || p.id),
        summary: String(p.summary || ''),
        license: String(p.license || ''),
        sourceUrl: String(p.sourceUrl || ''),
        command: p.command || '',
        entryRel: p.entryRel || '',
        externalPath: p.externalPath || '',
        marketplaceId: p.marketplaceId || '',
        supportedAgents: Array.isArray(p.supportedAgents) ? p.supportedAgents : [...VALID_AGENTS],
        installNotes: String(p.installNotes || ''),
        tags: Array.isArray(p.tags) ? p.tags : [],
        installedInRegistry: activeMcps.has(p.id) || activeExt.has(p.id)
      };
      if (catFilter && catFilter !== 'all' && String(item.categoryId).toLowerCase() !== catFilter) continue;
      if (q) {
        const hay = [item.id, item.title, item.summary, item.kind, item.license, ...(item.tags || [])].join(' ').toLowerCase();
        if (!hay.includes(q)) continue;
      }
      out.push(item);
    }
    out.sort((a, b) => a.categoryId.localeCompare(b.categoryId) || a.id.localeCompare(b.id));
    return out;
  }

  installLibraryPlugin(pluginId, opts = {}, actorOrOrigin = 'User') {
    validateSlug(pluginId, 'plugin id');
    if (pluginId === 'rosetta') {
      throw new ValidationError('ERR_CORE_MCP_PROTECTED', '核心服务 rosetta 不可通过冷库装载覆盖。');
    }
    return withCatalogLock(this.rosettaRoot, () => {
      const origin = resolveAuditOrigin(actorOrOrigin, 'desktop');
      const plugins = this.listLibraryPlugins();
      const target = plugins.find((p) => p.id === pluginId);
      if (!target) {
        throw new ValidationError('ERR_LIBRARY_PLUGIN_NOT_FOUND', `插件冷库中未找到条目: ${pluginId}`);
      }

      const raw = JSON.parse(fs.readFileSync(this.catalog.mcpRegistryPath, 'utf8'));
      const servers = Array.isArray(raw.servers) ? raw.servers : [];
      const existingIdx = servers.findIndex((s) => s.id === pluginId);

      const mounted = {};
      for (const a of VALID_AGENTS) {
        if (opts.mounted && typeof opts.mounted === 'object' && a in opts.mounted) {
          mounted[a] = Boolean(opts.mounted[a]);
        } else {
          mounted[a] = target.supportedAgents.includes(a);
        }
      }

      const entry = {
        id: target.id,
        title: target.title,
        summary: target.summary,
        annotation: target.installNotes || `来自 Rosetta 插件冷库 (${target.kind} · ${target.license || 'license-check'})`,
        origin: target.sourceUrl ? 'github-verified' : 'bespoke',
        kind: target.kind,
        categoryId: target.categoryId,
        ...(target.command ? { command: target.command } : {}),
        ...(target.entryRel ? { entryRel: target.entryRel } : {}),
        ...(target.externalPath ? { externalPath: target.externalPath } : {}),
        ...(target.marketplaceId ? { marketplaceId: target.marketplaceId } : {}),
        ...(target.sourceUrl ? { sourceUrl: target.sourceUrl } : {}),
        mounted,
        updatedAt: new Date().toISOString()
      };

      if (existingIdx >= 0) {
        servers[existingIdx] = Object.assign({}, servers[existingIdx], entry);
      } else {
        servers.push(entry);
      }

      this.catalog.snapshots.createSnapshot(`从插件冷库装载: ${target.title} (${pluginId})`, origin.actor);
      atomicWriteFile(
        this.catalog.mcpRegistryPath,
        JSON.stringify({ version: raw.version || 1, servers }, null, 2) + '\n'
      );

      this.catalog.audit.log(Object.assign({}, origin, {
        action: 'library.plugin_install',
        targetId: pluginId,
        summary: `从插件冷库装载「${target.title}」进入现役注册表 (${target.kind})`
      }));

      return { installed: true, plugin: entry };
    });
  }

  uninstallLibraryPlugin(pluginId, actorOrOrigin = 'User') {
    validateSlug(pluginId, 'plugin id');
    if (pluginId === 'rosetta') {
      throw new ValidationError('ERR_CORE_MCP_PROTECTED', '核心服务 rosetta 不可从现役注册表移除。');
    }
    return withCatalogLock(this.rosettaRoot, () => {
      const origin = resolveAuditOrigin(actorOrOrigin, 'desktop');
      const raw = JSON.parse(fs.readFileSync(this.catalog.mcpRegistryPath, 'utf8'));
      const servers = Array.isArray(raw.servers) ? raw.servers : [];
      const next = servers.filter((s) => s.id !== pluginId);
      if (next.length === servers.length) {
        throw new ValidationError('ERR_MCP_NOT_FOUND', `现役注册表中未找到插件: ${pluginId}`);
      }
      this.catalog.snapshots.createSnapshot(`从现役注册表卸载插件: ${pluginId}`, origin.actor);
      atomicWriteFile(
        this.catalog.mcpRegistryPath,
        JSON.stringify({ version: raw.version || 1, servers: next }, null, 2) + '\n'
      );
      this.catalog.audit.log(Object.assign({}, origin, {
        action: 'library.plugin_uninstall',
        targetId: pluginId,
        summary: `已将插件 ${pluginId} 从现役注册表卸回冷库`
      }));
      return { uninstalled: true, pluginId };
    });
  }

  /**
   * Read-only metadata search exposed to MCP agents.
   * Deliberately omits SKILL.md bodies, references content, and script source code
   * so cold-storage items remain strictly unreadable until equipped in Desktop UI.
   */
  searchForMcp({ kind = 'all', categoryId = '', query = '', limit = 20 } = {}) {
    const k = String(kind || 'all').trim().toLowerCase();
    const maxItems = Math.max(1, Math.min(50, Number(limit) || 20));
    const skills = (k === 'all' || k === 'skills')
      ? this.listLibrarySkills({ categoryId, query }).slice(0, maxItems).map((s) => {
          const passed = Boolean(s.security && s.security.passed);
          if (!passed) {
            return {
              id: s.id,
              kind: 'skill',
              categoryId: s.categoryId,
              installedInWheel: s.installedInWheel,
              securityPassed: false,
              securityVerdict: s.security ? s.security.verdict : 'BLOCKED',
              note: '该冷库包未通过静态安全扫描，元数据摘要已脱敏隐藏，请在桌面端人工审查。'
            };
          }
          return {
            id: s.id,
            kind: 'skill',
            categoryId: s.categoryId,
            title: s.title,
            summary: s.summary,
            license: s.license,
            sourceUrl: s.sourceUrl,
            tags: s.tags,
            installedInWheel: s.installedInWheel,
            securityPassed: true,
            securityVerdict: s.security.verdict,
            hasScripts: s.scripts.length > 0
          };
        })
      : [];
    const plugins = (k === 'all' || k === 'plugins')
      ? this.listLibraryPlugins({ categoryId, query }).slice(0, maxItems).map((p) => ({
          id: p.id,
          kind: p.kind,
          categoryId: p.categoryId,
          title: p.title,
          summary: p.summary,
          license: p.license,
          sourceUrl: p.sourceUrl,
          supportedAgents: p.supportedAgents,
          installedInRegistry: p.installedInRegistry
        }))
      : [];

    return {
      note: '冷库仅开放元数据目录检索供推荐参考；未在桌面端装载进轮盘前，AI 无法直接读取冷库技能正文或脚本源码。',
      skillCount: skills.length,
      pluginCount: plugins.length,
      skills,
      plugins
    };
  }
}

module.exports = { LibraryStore, VALID_PLUGIN_KINDS };
