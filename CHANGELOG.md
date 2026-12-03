# Changelog

All notable changes to the **Rosetta** public repository are documented in this file.

---

## [1.1.0] — 2026-12-03

### Dual Cold Library (`library/`) & Zero-Pollution MCP Discovery
- **On-Demand Dual Cold Library (`src/core/library-store.cjs`, `library/skills/`, `library/plugins.json`, `src/ui/library-modal.js`):** Separated low-frequency or niche packs out of the active wheel into a cold depot (`library/skills/` + `library/plugins.json`) so everyday sessions keep a lean context budget. Ships with 2 curated cold skill packs (`prisma-systematic-review`, `academic-poster-latex`) and 4 curated plugin / MCP / script catalog entries (`zotero-local-mcp`, `tavily-research-mcp`, `couyun-poetry-meter`, `kdense-scientific-skills`).
- **Desktop Depot Modal (`📦 预备库`) with Live Count Badge (`src/ui/index.html`, `src/ui/app.js`, `src/desktop/ipc-dispatcher.cjs`):** Added a top HUD `📦 预备库` entry displaying the live total item count badge, category filters, live security pre-scan preview, one-click install/sync into the active wheel, safe shelve-back (blocks shelving disk-drifted skills to prevent silently burying tampering), and plugin registry install/uninstall (protecting the core `rosetta` MCP entry against both overwrite and removal, and taking automatic pre-mutation snapshots).
- **Zero-Body-Leakage MCP Tool (`rosetta_library_search` in `src/mcp/server.cjs`):** Exposed a metadata-only cold library search tool (`kind`, `query`, `categoryId`) that returns summaries and install hints without leaking full `SKILL.md` bodies into model context, redacts untrusted titles/summaries of cold packs that fail static security scans, and prevents symlinks/NUL paths or malicious packs from installing.

### Curated Catalog Upgrades & Safety Guards
- **16th Active General-Purpose Skill (`poetry-craft`):** Added `catalog/skills/poetry-craft/` with a cross-tradition poetic form compass and two progressive reference guides (`references/chinese-and-east-asian-forms.md`, `references/western-and-global-forms.md`).
- **Retraction Alerts (`literature-verifier.cjs` & `literature-vault-search`):** Both the shared MCP verifier (`rosetta_verify_literature`) and standalone `scripts/verify_or_search_lit.cjs` now inspect Crossref `update-to` / `updated-by` / `relation['is-retracted-by']` and OpenAlex `is_retracted`, returning explicit `isRetracted`, `retractionWarning`, and `retractedCount` signals.
- **Peer-Review & Rebuttal Guide (`academic-course-and-paper`):** Added progressive reference `references/peer-review-and-rebuttal.md` for pre-submission 5-dimension self-audits and point-by-point reviewer responses.
- **Unisolated Temp-Root Sync Guard (`ERR_UNISOLATED_TEMP_SYNC` in `src/core/sync-engine.cjs`):** Prevents tests or scripts using a temporary `rosettaRoot` from accidentally syncing into a real user home directory (`~/.dsh/skills`) unless an explicit isolated `dshSkillsDir` or `homeDir` is provided.

### Desktop UI Ergonomics & Layout Fixes
- **Top HUD Overflow Protection (`src/ui/styles.css`, `src/ui/app.js`):** Fixed an issue where long breadcrumbs in Layer 2 (`cards`) or Layer 3 (`studio`) pushed the right-side action bar and Electron window controls (`□` maximize / `×` close) past the right viewport edge. Breadcrumbs now truncate cleanly with ellipsis + full hover tooltips while `.hud-right` and `.win-controls` stay pinned across `1040px–1920px+` viewports.
- **Continuous Pending Proposal Review (`src/ui/modals-panel.js`):** Approving or rejecting one pending proposal in the `待审变更` dialog now refreshes the queue in place (showing the remaining count in the dialog title) instead of closing the modal after every single decision; the modal auto-closes only when the queue reaches zero.

---

## [1.0.1] — 2026-11-24

### Safety & Core Engine Fixes
- **Default Incremental Merge for `references/` and `scripts/` (`skill-bundle-io.cjs`):** Partial proposals or updates that only pass modified subfiles no longer wipe untouched sibling files in `references/` or `scripts/`. Deletions now require explicit filename lists via `removeReferences` and `removeScripts` (validated against path traversal).
- **Mandatory Desktop Diff Gate on File Deletions & Destructive Shrink (`catalog-service.cjs`):** Even with a valid 5-minute single-use MCP authorization token (`rosetta_apply_authorized`), any payload containing `removeReferences` / `removeScripts`, blanking an existing non-empty file, or truncating a file below 10% of its original size is automatically routed to the Desktop Diff approval queue rather than applied silently. Conflicting add/update + remove on the same filename is rejected (`ERR_CONFLICTING_SUBFILE_OP`).
- **File-Level Diff Badges & Broken-Reference Preview (`catalog-service.cjs`, `modals-panel.js`, `styles.css`):** Pending proposals now compute and display structured file-level changes (`+ Added`, `~ Modified`, high-contrast red `- Deleted` chips, and `notFoundRemovals` notices) alongside pre-approval broken-reference warnings whenever `SKILL.md` points to missing `references/*` or `scripts/*` files.
- **Stronger Subfile Link Linting (`catalog-linter.cjs`):** `findBrokenSubfileRefs` now checks both bare (`references/foo.md`, `scripts/bar.cjs`) and `./`-prefixed (`./references/foo.md`, `./scripts/bar.cjs`) references across `SKILL.md`, and directory linting skips dot-prefixed entries.
- **Per-Skill Atomic Snapshot Rollback & Fail-Closed Snapshot Integrity (`snapshot-store.cjs`, `ipc-dispatcher.cjs`, `bin/rosetta.cjs`, `modals-panel.js`):** Added `rollbackSkill(snapshotId, skillId)` so a single skill directory can be verified (SHA-256) and restored from any historical snapshot without reverting concurrent edits to other skills or assignment switches. Both whole-catalog `rollback` and `rollbackSkill` now reject any unexpected unlisted files or symlinks inside snapshot directories, materialize strictly from verified buffers, and capture clean pre-rollback safety snapshots before creating staging dirs. Exposed via CLI (`node bin/rosetta.cjs rollback <snap-id> --skill <skill-id>`) and the Desktop Snapshots modal (`↩ 仅回滚此卡`).
- **Studio Script Removal Sync (`studio-panel.js`):** Removing a script in Tier 3 Studio now records `removedScripts` explicitly to stay aligned with incremental merge semantics.
- **Regression Test Suite (`test/incremental-merge-and-rollback.test.cjs`):** Added 4 dedicated tests covering incremental subfile merge, explicit deletions + grant blanking/shrink interception + `./` broken-ref linting, per-skill snapshot rollback, clean safety snapshots, and fail-closed unlisted-file rejection (16/16 passing).

### Documentation, Licensing Consistency & Polish
- **Removed Informal Nicknames:** Replaced all informal community nicknames across `FOR-DEEPSEEK-HARNESS.md`, `src/ui/index.html`, and the user manual with neutral product names (`DeepSeek Harness`, `ChatGPT / Codex`, `Claude`, `Gemini`).
- **Unified Licensing Messaging (`All Rights Reserved`):** Fixed lingering `MIT License` / `Open-Source Edition` text in the old PDF handbook, `CHARTER.md`, `README.md`, and linter message (`catalog-linter.cjs`) so every document consistently reflects the repository's `All Rights Reserved` terms (`LICENSE`).
- **Rebuilt Bilingual Multi-Assistant User Guide (`docs/USER_GUIDE.md` & `docs/Rosetta-User-Guide-Bilingual.pdf`):** Replaced the single-client Chinese-only PDF handbook with a formal Chinese/English bilingual manual covering multi-assistant architecture, incremental governance, and updated quick-start instructions (including `bash start-rosetta.sh` and per-skill rollback).

---

## [1.0.0] — 2026-11-22

- Initial public release of the zero-dependency Rosetta core engine, 3-tier orbital Desktop Studio, local stdio MCP server, full-bundle SHA-256 tamper-guard, hash-chained audit log, atomic snapshots, `rosetta lint`, 15 curated general-purpose skill packs, and the DeepSeek Harness (`dsh`) adapter.

---

## 中文更新说明（v1.1.0 · 2026-12-03）

### 双轨预备冷库与 MCP 零正文污染发现
- **双轨按需预备库（`library/skills/` + `library/plugins.json`）**：将低频或专项技能卡与外部插件/MCP/脚本源从现役轮盘中剥离至冷库目录，平时不占用现役上下文；随包预置 2 张冷库学术技能卡（`prisma-systematic-review`、`academic-poster-latex`）与 4 条中性插件/MCP/脚本源清单（`zotero-local-mcp`、`tavily-research-mcp`、`couyun-poetry-meter`、`kdense-scientific-skills`）。
- **桌面端「📦 预备库」入口与安全装卸闭环**：顶栏新增带实时数量角标的「📦 预备库」弹窗，支持按板块筛选、实时安全扫描预览、一键装载并同步至终端、安全退回冷库（若技能存在未裁决磁盘篡改将直接拦截退库），以及外部插件注册表登记/卸载（对核心 `rosetta` 条目的覆盖装载与卸载均做强保护，并自动留存变更前快照）。
- **新增 MCP 零污染检索工具 `rosetta_library_search`**：只向 AI 助手返回冷库元数据摘要与安装指引，不把冷库技能正文注入对话上下文；对未通过静态安全扫描的冷库包自动脱敏隐藏标题与摘要（仅返回 `id` 与判定状态），并拒绝符号链接、非法路径与高危技能包入库。

### 技能库升级与同步安全防线
- **现役通用技能扩充至 16 张（新增 `poetry-craft`）**：内置古今中外诗体选调罗盘与两份按需加载格律参考谱（东亚诗词词谱 + 西洋定型诗）。
- **学术文献撤稿预警（`literature-verifier.cjs` & `literature-vault-search`）**：Crossref DOI 核验与 OpenAlex 检索同步解析撤稿字段，返回 `isRetracted`、`retractionWarning` 与 `retractedCount`，拦截将撤稿文献作为有效证据引用。
- **投稿自检与审稿回复蓝图（`academic-course-and-paper`）**：新增按需参考 `references/peer-review-and-rebuttal.md`，提供五维模拟审稿自检表与四段式 Point-by-Point Rebuttal 模板。
- **临时测试库防误同步真实宿主目录（`ERR_UNISOLATED_TEMP_SYNC`）**：当 `rosettaRoot` 位于系统临时目录且未显式传入隔离的 `dshSkillsDir`/`homeDir` 时，同步引擎直接阻断，防止测试脚本污染真实 `~/.dsh/skills/`。

### 桌面端交互与布局修复
- **修复进入二级/三级界面时顶栏溢出挤掉窗口关闭/最大化按钮**：为顶栏面包屑增加弹性收缩、单行省略号截断与悬停完整提示，锁定右侧操作区与窗口控制按钮组不收缩，并在 `1040px–1920px` 多宽度下实测无遮挡。
- **修复待审队列每审批一条就自动关闭弹窗的问题**：批复单条提案后弹窗保留并原地刷新剩余列表与标题计数，仅当队列清空时才自动关闭。

---

## 中文更新说明（v1.0.1 · 2026-11-24）

### 核心安全与工程修复
- **`references/` 与 `scripts/` 默认改为增量合并**：局部提案只提交修改过的子文件时，不再静默清空同目录下未提及的既有文件；真要删除必须通过 `removeReferences` / `removeScripts` 显式点名，并强制校验安全文件名防路径穿越。
- **删除、清空与大幅截断均强制走桌面 Diff 审批**：即便是持有 5 分钟单次授权码的 `rosetta_apply_authorized` 调用，只要包含 `removeReferences` / `removeScripts`，或将既有非空文件清空、缩减至原体积 10% 以下，一律强制转入桌面待审队列；同一文件同时出现在增改与删除列表中时直接报错拒绝（`ERR_CONFLICTING_SUBFILE_OP`）。
- **桌面审批弹窗新增文件级差异栏与断链预警**：每条待审提案顶部直接以颜色标签展示 `+ 新增`、`~ 修改` 与**醒目红色 `- 删除`** 文件清单（删除不存在文件名时记入 `notFoundRemovals` 提示）；若 `SKILL.md` 引用了不存在的子文件，审批前即弹出红色断链警告。
- **Linter 补强 `./` 相对路径断链校验**：同时检查 `references/*`、`./references/*`、`scripts/*`、`./scripts/*` 的文件存在性，且遍历技能目录时跳过点开头隐藏目录。
- **新增按 `skillId` 单卡原子回滚与快照防注入校验**：支持只恢复指定一张技能卡的目录并刷新其基线，不回退其他并发修改过的技能与挂载开关（CLI `rollback <snap-id> --skill <skill-id>` 与桌面端「↩ 仅回滚此卡」）；整库与单卡回滚均改为先拍干净安全快照、再严格只物化 manifest 验签通过的文件，发现任何快照清单外文件（如意外塞入的脚本）或符号链接立即拒绝回滚。
- **补齐 4 条专项回归测试**：全仓测试由 12 项扩至 **16/16 全部通过**，仓库体检脚本 0 HIGH / 0 WARN。

### 文档、称谓与许可口径清理
- **彻底清除圈内昵称**：清除了 `FOR-DEEPSEEK-HARNESS.md`、`src/ui/index.html` 与用户手册中的所有非正式昵称，统一使用中性正式产品名称（`DeepSeek Harness`、`ChatGPT / Codex`、`Claude`、`Gemini`）。
- **统一 `All Rights Reserved` 许可口径**：修正了旧版 PDF 手册、宪章标题、README 与 linter 提示里残留的 `MIT` / 开源字样，与仓库根目录 `LICENSE` 与 `package.json` 完全一致。
- **重构中英双语正式用户手册**：新增可直接在线阅读的 [`docs/USER_GUIDE.md`](./docs/USER_GUIDE.md) 与重新排版生成的 [`docs/Rosetta-User-Guide-Bilingual.pdf`](./docs/Rosetta-User-Guide-Bilingual.pdf)，替代旧版单客户端手册，并同步补齐 `bash start-rosetta.sh` 等启动提示。
