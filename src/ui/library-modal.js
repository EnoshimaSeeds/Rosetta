'use strict';

(function () {
  function createLibraryController(ctx) {
    const { esc, rpc, showToast, onDashboardUpdated } = ctx;
    const dlg = document.getElementById('dlgLibrary');
    if (!dlg) return { openLibraryModal() {} };

    const elTabSkills = document.getElementById('libTabSkills');
    const elTabPlugins = document.getElementById('libTabPlugins');
    const elCatBar = document.getElementById('libCategoryBar');
    const elSearch = document.getElementById('libSearchInput');
    const elList = document.getElementById('libItemList');
    const elDetail = document.getElementById('libDetailPane');
    const elBtnOpenDir = document.getElementById('btnOpenLibraryDir');

    const libState = {
      tab: 'skills',
      categoryId: 'all',
      query: '',
      selectedId: null,
      categories: [],
      skills: [],
      plugins: [],
      previewCache: {}
    };

    const KIND_LABELS = {
      'mcp-server': 'MCP 服务',
      'external-skill': '脚本 / 工具源',
      'host-plugin': '宿主商店插件'
    };

    function getCategoryTitle(catId) {
      const hit = libState.categories.find((c) => c.id === catId);
      return hit ? `${hit.code} · ${hit.title}` : (catId || '未分类');
    }

    function filteredItems() {
      const q = libState.query.trim().toLowerCase();
      const source = libState.tab === 'skills' ? libState.skills : libState.plugins;
      return source.filter((item) => {
        if (libState.categoryId !== 'all' && item.categoryId !== libState.categoryId) return false;
        if (!q) return true;
        const hay = [item.id, item.title, item.summary, item.license, ...(item.tags || [])].join(' ').toLowerCase();
        return hay.includes(q);
      });
    }

    function renderCategoryBar() {
      const source = libState.tab === 'skills' ? libState.skills : libState.plugins;
      const counts = { all: source.length };
      for (const it of source) counts[it.categoryId] = (counts[it.categoryId] || 0) + 1;
      const pills = [{ id: 'all', label: `全部 (${counts.all || 0})` }];
      for (const c of libState.categories) {
        pills.push({ id: c.id, label: `${c.code} ${c.title.slice(0, 4)} (${counts[c.id] || 0})`, accent: c.accent });
      }
      elCatBar.innerHTML = pills.map((p) => `
        <button type="button" class="lib-cat-pill ${libState.categoryId === p.id ? 'on' : ''}" data-lib-cat="${esc(p.id)}"
          ${p.accent && libState.categoryId === p.id ? `style="border-color:${esc(p.accent)};"` : ''}>
          ${esc(p.label)}
        </button>
      `).join('');

      elCatBar.querySelectorAll('[data-lib-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          libState.categoryId = btn.dataset.libCat;
          renderListAndDetail();
        });
      });
    }

    function renderListAndDetail() {
      elTabSkills.classList.toggle('on', libState.tab === 'skills');
      elTabPlugins.classList.toggle('on', libState.tab === 'plugins');
      elTabSkills.textContent = `🧩 技能冷库 (${libState.skills.length})`;
      elTabPlugins.textContent = `🔌 插件 / MCP / 脚本源 (${libState.plugins.length})`;
      renderCategoryBar();

      const items = filteredItems();
      if (!items.some((x) => x.id === libState.selectedId)) {
        libState.selectedId = items[0] ? items[0].id : null;
      }

      if (items.length === 0) {
        elList.innerHTML = `<div class="dim" style="padding:18px;font-size:12.5px;">该分类下暂无备选${libState.tab === 'skills' ? '技能卡' : '插件'}。可点左下角「打开冷库目录」自行放入。</div>`;
        elDetail.innerHTML = `<div class="dim" style="padding:24px;font-size:13px;">选择左侧目录项即可预览详情并决定是否装载进 Rosetta 现役轮盘。</div>`;
        return;
      }

      elList.innerHTML = items.map((item) => {
        const installed = libState.tab === 'skills' ? item.installedInWheel : item.installedInRegistry;
        const badge = installed
          ? '<span class="lib-badge on">已装载</span>'
          : '<span class="lib-badge">冷库中</span>';
        const sec = libState.tab === 'skills' && item.security
          ? `<span class="lib-badge ${item.security.passed ? 'ok' : 'bad'}">${esc(item.security.verdict)}</span>`
          : (item.kind ? `<span class="lib-badge kind">${esc(KIND_LABELS[item.kind] || item.kind)}</span>` : '');
        return `
          <button type="button" class="lib-item ${item.id === libState.selectedId ? 'on' : ''}" data-lib-id="${esc(item.id)}">
            <div class="lib-item-top">
              <strong class="lib-item-title">${esc(item.title)}</strong>
              <span class="lib-item-badges">${badge}${sec}</span>
            </div>
            <div class="lib-item-id mono">${esc(item.id)} · ${esc(getCategoryTitle(item.categoryId))}</div>
            <div class="lib-item-sum">${esc(item.summary)}</div>
          </button>
        `;
      }).join('');

      elList.querySelectorAll('[data-lib-id]').forEach((btn) => {
        btn.addEventListener('click', () => {
          libState.selectedId = btn.dataset.libId;
          renderListAndDetail();
        });
      });

      const current = items.find((x) => x.id === libState.selectedId);
      if (!current) return;
      if (libState.tab === 'skills') renderSkillDetail(current);
      else renderPluginDetail(current);
    }

    async function renderSkillDetail(item) {
      let preview = libState.previewCache[item.id];
      if (!preview) {
        elDetail.innerHTML = `<div class="dim" style="padding:20px;">正在读取冷库技能目录预览…</div>`;
        try {
          preview = await rpc('previewLibrarySkill', { skillId: item.id });
          libState.previewCache[item.id] = preview;
        } catch (err) {
          elDetail.innerHTML = `<div class="dim" style="padding:20px;color:var(--danger);">读取预览失败: ${esc(err.message)}</div>`;
          return;
        }
      }
      if (libState.tab !== 'skills' || libState.selectedId !== item.id) return;

      const sec = preview.security || { verdict: 'UNKNOWN', score: 0, passed: false };
      const refs = preview.references || [];
      const scripts = preview.scripts || [];
      elDetail.innerHTML = `
        <div class="lib-detail-head">
          <div>
            <h4>${esc(preview.title)}</h4>
            <div class="mono dim" style="font-size:12px;">${esc(preview.id)} · ${esc(getCategoryTitle(preview.categoryId))} · v${esc(preview.version || '1.0.0')}${preview.license ? ` · ${esc(preview.license)}` : ''}</div>
          </div>
          <span class="lib-badge ${sec.passed ? 'ok' : 'bad'}">安全体检 ${esc(sec.verdict)} (${sec.score})</span>
        </div>
        <p class="lib-detail-sum">${esc(preview.summary)}</p>
        ${preview.annotation ? `<div class="lib-note">${esc(preview.annotation)}</div>` : ''}
        <div class="lib-meta-row mono">
          <span>附带参考: ${refs.length ? esc(refs.join(', ')) : '无'}</span>
          <span>附带脚本: ${scripts.length ? esc(scripts.join(', ')) : '无'}</span>
        </div>
        <pre class="lib-preview-code">${esc(preview.body || preview.rawMarkdown || '')}</pre>
        <div class="lib-detail-actions">
          ${item.installedInWheel
            ? `<button type="button" class="sbtn danger small" id="btnLibShelve">📦 退回冷库并从各端卸下</button>
               <button type="button" class="sbtn primary small" id="btnLibInstallSync">↻ 以冷库版本刷新并同步</button>`
            : `<button type="button" class="sbtn small" id="btnLibInstallOnly">📥 仅装载进轮盘</button>
               <button type="button" class="sbtn primary small" id="btnLibInstallSync">⚡ 装载进轮盘并立即 Sync</button>`
          }
        </div>
      `;

      const bindInstall = (syncNow) => async () => {
        try {
          const data = await rpc('installLibrarySkill', { skillId: item.id, syncNow });
          applyResponse(data, `已装载「${item.title}」进轮盘${syncNow ? '并同步至各终端' : ''}`, item.categoryId);
        } catch (err) {
          showToast('装载失败: ' + err.message, true);
        }
      };

      const btnOnly = elDetail.querySelector('#btnLibInstallOnly');
      const btnSync = elDetail.querySelector('#btnLibInstallSync');
      const btnShelve = elDetail.querySelector('#btnLibShelve');
      if (btnOnly) btnOnly.addEventListener('click', bindInstall(false));
      if (btnSync) btnSync.addEventListener('click', bindInstall(true));
      if (btnShelve) {
        btnShelve.addEventListener('click', async () => {
          try {
            const data = await rpc('shelveSkillToLibrary', { skillId: item.id, syncNow: true });
            delete libState.previewCache[item.id];
            applyResponse(data, `已将「${item.title}」退回冷库并同步卸载`);
          } catch (err) {
            showToast('退回冷库失败: ' + err.message, true);
          }
        });
      }
    }

    function renderPluginDetail(item) {
      const agents = (item.supportedAgents || []).join(', ') || '未指定';
      elDetail.innerHTML = `
        <div class="lib-detail-head">
          <div>
            <h4>${esc(item.title)}</h4>
            <div class="mono dim" style="font-size:12px;">${esc(item.id)} · ${esc(KIND_LABELS[item.kind] || item.kind)} · ${esc(getCategoryTitle(item.categoryId))}</div>
          </div>
          <span class="lib-badge ${item.installedInRegistry ? 'on' : ''}">${item.installedInRegistry ? '已在现役注册表' : '冷库待选'}</span>
        </div>
        <p class="lib-detail-sum">${esc(item.summary)}</p>
        <div class="lib-meta-row mono">
          <span>许可证: ${esc(item.license || '未标注')}</span>
          <span>适用终端: ${esc(agents)}</span>
        </div>
        ${item.marketplaceId ? `<div class="lib-note mono">Marketplace ID: ${esc(item.marketplaceId)}</div>` : ''}
        ${item.sourceUrl ? `<div class="lib-note mono">来源地址: ${esc(item.sourceUrl)}</div>` : ''}
        ${item.installNotes ? `<div class="lib-note">${esc(item.installNotes)}</div>` : ''}
        <div class="lib-detail-actions">
          ${item.installedInRegistry
            ? `<button type="button" class="sbtn danger small" id="btnLibPluginUninstall">📤 从现役注册表卸回冷库</button>`
            : `<button type="button" class="sbtn small" id="btnLibPluginInstallOnly">🔌 登记进现役注册表</button>
               <button type="button" class="sbtn primary small" id="btnLibPluginInstallSync">⚡ 装载插件并立即 Sync</button>`
          }
        </div>
      `;

      const bindInstall = (syncNow) => async () => {
        try {
          const data = await rpc('installLibraryPlugin', { pluginId: item.id, syncNow });
          applyResponse(data, `已装载插件「${item.title}」${syncNow ? '并执行同步' : ''}`);
        } catch (err) {
          showToast('装载插件失败: ' + err.message, true);
        }
      };

      const btnOnly = elDetail.querySelector('#btnLibPluginInstallOnly');
      const btnSync = elDetail.querySelector('#btnLibPluginInstallSync');
      const btnUn = elDetail.querySelector('#btnLibPluginUninstall');
      if (btnOnly) btnOnly.addEventListener('click', bindInstall(false));
      if (btnSync) btnSync.addEventListener('click', bindInstall(true));
      if (btnUn) {
        btnUn.addEventListener('click', async () => {
          try {
            const data = await rpc('uninstallLibraryPlugin', { pluginId: item.id, syncNow: true });
            applyResponse(data, `已将插件「${item.title}」卸回插件冷库`);
          } catch (err) {
            showToast('卸载插件失败: ' + err.message, true);
          }
        });
      }
    }

    function applyResponse(data, toastMsg, catId) {
      if (data.library) {
        libState.categories = data.library.categories || libState.categories;
        libState.skills = data.library.skills || [];
        libState.plugins = data.library.plugins || [];
      }
      if (data.dashboard && typeof onDashboardUpdated === 'function') {
        onDashboardUpdated(data.dashboard, catId);
      }
      renderListAndDetail();
      showToast(toastMsg);
    }

    elTabSkills.addEventListener('click', () => {
      libState.tab = 'skills';
      libState.selectedId = null;
      renderListAndDetail();
    });
    elTabPlugins.addEventListener('click', () => {
      libState.tab = 'plugins';
      libState.selectedId = null;
      renderListAndDetail();
    });
    elSearch.addEventListener('input', () => {
      libState.query = elSearch.value || '';
      renderListAndDetail();
    });
    if (elBtnOpenDir) {
      elBtnOpenDir.addEventListener('click', () => {
        rpc('openLibraryFolder', { sub: libState.tab === 'skills' ? 'skills' : '' })
          .catch((err) => showToast('打开目录失败: ' + err.message, true));
      });
    }

    async function openLibraryModal(initialTab = 'skills') {
      libState.tab = initialTab;
      libState.previewCache = {};
      try {
        const data = await rpc('getLibraryState');
        libState.categories = data.categories || [];
        libState.skills = data.skills || [];
        libState.plugins = data.plugins || [];
        renderListAndDetail();
        dlg.showModal();
      } catch (err) {
        showToast('加载备选冷库失败: ' + err.message, true);
      }
    }

    return { openLibraryModal };
  }

  window.RosettaLibrary = { createLibraryController };
})();
