# Agent 管理中心夜间 UI 主题实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development 按任务派发子代理逐项执行。步骤用 `- [ ]` 复选框跟踪。

**Goal:** 实现跟随操作系统明暗实时切换的夜间 UI 主题（方案 A），白天视觉零变化。

**Architecture:** `src/utils/theme.js` 用 `matchMedia('(prefers-color-scheme: dark)')` 驱动 `html.dark` 类；`src/styles/theme.css` 定义 `--am-*` 语义变量白/夜两套；`main.js` 引入 Element Plus 暗色变量文件与主题变量文件并在挂载前初始化；各组件把硬编码浅色替换为变量、6 处媒体查询统一改为 `html.dark`；mermaid 图随主题重渲染。

**Tech Stack:** Vue 3、Element Plus、Vite、Node ESM 校验脚本（`@vue/compiler-sfc`）。

**Spec:** `docs/superpowers/specs/2026-12-23-system-dark-theme-design.md`

## Global Constraints

- 白天视觉零变化：所有替换后的白天变量值必须与原硬编码值完全一致。
- 主题状态只存在 `html` 的 `dark` 类与内存，不读写 localStorage。
- 侧边栏 `.app-sidebar` 固定深色（#141519）不动。
- 死文件 `src/style.css` 未被任何入口引用，本次不动。
- 只读校验脚本输出 `PASS:` / `FAIL:` 行，失败时退出码非零。
- 子代理禁止：git 写操作、数据库操作、重启 5173 dev server 与 opencode-server。
- 子代理交付不 commit，由 git_admin 统一提交（自动交付开）。
- 全程简体中文输出与注释。

## Shared Reference：变量映射表

| 原硬编码浅色（白天） | 替换变量 | 夜间值 |
|------|------|------|
| `#fff` / `#ffffff`（卡片、面板、顶栏背景） | `--am-bg-card` | #141414 |
| `#f5f7fa`（页面主区背景） | `--am-bg-page` | #0a0a0a |
| `#f9fafb` / `#fafafa`（次级底、气泡） | `--am-bg-soft` | #1a1a1a |
| `#e6e6e6` / `#ebeef5` / `#e5e7eb`（边框分隔） | `--am-border` | #414243 |
| `#ebeef5` 轻分隔/虚线 | `--am-border-soft` | #363637 |
| `#303133`（主文字） | `--am-text` | #e5eaf3 |
| `#606266`（次文字） | `--am-text-secondary` | #cfd3dc |
| `#909399`（弱文字） | `--am-text-muted` | #a3a6ad |
| `rgba(0,0,0,0.0x)` 常规阴影 | `--am-shadow` | rgba(0,0,0,0.5) |

变量清单（`src/styles/theme.css` 必须全量定义白/夜两套）：`--am-bg-page`、`--am-bg-card`、`--am-bg-elevated`、`--am-bg-soft`、`--am-bg-hover`、`--am-border`、`--am-border-soft`、`--am-text`、`--am-text-secondary`、`--am-text-muted`、`--am-shadow`、`--am-mask`。

保留规则：彩色底/彩色描边/状态徽标底色/品牌渐变（如 `#409eff`、`#22c55e`、`#ef4444`、`#fef3c7` 等）保留原值不改；侧边栏深色区不改；`html.dark` 下由 Element Plus `--el-*` 变量自动接管的组件样式不重复覆盖。

## Review Focus

1. 页面打开期间系统由白天切到夜间：所有区域（含 mermaid 图）实时切换，不刷新页面。→ 行为测试放 Task 1，mermaid 重渲染放 Task 3。
2. Element Plus 弹窗/抽屉/下拉（挂 body 下）：暗色下背景与文字可读。→ Task 6 浏览器实测断言。
3. TokenChart 的 SVG 网格线与坐标文字、SessionGraphCanvas 节点卡片：暗色下不出现刺眼白底。→ Task 2、Task 3 编译与替换检查，Task 6 实测。
4. 无 `window.matchMedia` 的环境：`initTheme()` 不抛错，按白天渲染。→ Task 1 行为测试。
5. 白天模式零回归：原浅色值全部落到变量的白天值。→ Task 1 变量表断言 + Task 6 浅色实测。

---

### Task 1: 主题驱动模块、全局变量层与入口接入

**Files:**
- Create: `src/utils/theme.js`
- Create: `src/styles/theme.css`
- Create: `scripts/verify-theme.mjs`
- Modify: `src/main.js`
- Modify: `src/App.vue`（仅 `.app-header`、`.breadcrumb-*`、`.app-main`、`.connection-bar` 等主区样式）

**Interfaces:**
- Produces: `DARK_QUERY`、`applyTheme(isDark, root = document.documentElement)`、`initTheme(root = document.documentElement) → cleanup`、`isDarkNow() → boolean`、`onThemeChange(callback(isDark)) → cleanup`。
- Produces: `--am-*` 变量 12 个，定义于 `src/styles/theme.css`。

- [ ] **Step 1: 写 verify-theme.mjs 第一组断言（theme.js 行为）**

用 Node ESM 桩对象测试 `src/utils/theme.js`：构造带 `classList.toggle/contains` 的假 root 与带 `matches`/`addEventListener`/`removeEventListener` 的假 `matchMedia`。断言：
  - `applyTheme(true)` 使 `root.classList.contains('dark')` 为真且 `root.style.colorScheme === 'dark'`；`applyTheme(false)` 为假且 `'light'`；`applyTheme(undefined)` 等同 `false`。
  - `initTheme` 在 `matchMedia.matches === true` 时立即加 `dark`；触发 change 回调 `{ matches: false }` 后 `dark` 移除；调用返回的 cleanup 后再触发 change 不再变化。
  - 删除 `globalThis.matchMedia` 时 `initTheme()` 不抛错并返回可调用 cleanup。
  - `onThemeChange(cb)` 在 change 时以布尔值回调；cleanup 后不再回调。
  - `isDarkNow()` 与 root class 同步。
  - 文件顶部输出用 `PASS:`/`FAIL:`，末尾 `failedCount > 0` 时 `process.exit(1)`。

- [ ] **Step 2: 运行 verify-theme.mjs 确认失败**

Run: `node scripts/verify-theme.mjs`
Expected: FAIL（模块不存在或断言失败），退出码非零。

- [ ] **Step 3: 实现 `src/utils/theme.js`**

按 Interfaces 实现 5 个导出。要点：`applyTheme` 布尔化；`initTheme` 内部用 `window.matchMedia(DARK_QUERY)` 并调 `applyTheme`，注册 `addEventListener('change', e => applyTheme(e.matches))`；无 `matchMedia` 时按白天处理；cleanup 幂等；`onThemeChange` 同样基于 `matchMedia('(prefers-color-scheme: dark)')` 注册 change，并立即不回调（只回调后续变化）。

- [ ] **Step 4: 运行 verify-theme.mjs 确认通过**

Run: `node scripts/verify-theme.mjs`
Expected: 全部 PASS，退出码 0。

- [ ] **Step 5: 新建 `src/styles/theme.css` 并接入 `src/main.js`**

`theme.css` 定义 Global Constraints 所列 12 个变量两套值（白天值与映射表一致，夜间值按 spec 表）。`main.js` 在 `import 'element-plus/dist/index.css'` 之后追加 `import 'element-plus/theme-chalk/dark/css-vars.css'` 与 `import './styles/theme.css'`，在 `app.mount('#app')` 前调用 `initTheme()`。

- [ ] **Step 6: 扩展 verify-theme.mjs 断言入口接入与变量层**

断言：`main.js` 中 `dark/css-vars.css` 的 import 位置在 `element-plus/dist/index.css` 之后；包含 `./styles/theme.css`；包含 `initTheme()` 且在 `app.mount` 之前。`theme.css` 中 `:root` 与 `html.dark` 两块均含 12 个 `--am-*` 变量，且 `:root` 的 `--am-bg-page` 为 `#f5f7fa`、`--am-bg-card` 为 `#fff`，`html.dark` 的 `--am-bg-page` 为 `#0a0a0a`、`--am-bg-card` 为 `#141414`。

- [ ] **Step 7: App.vue 主区样式变量化**

把 `.app-header` 背景改 `var(--am-bg-card)`、边框改 `var(--am-border)`，`.breadcrumb-title` 文字改 `var(--am-text)`，`.app-main` 背景改 `var(--am-bg-page)`，`.connection-bar` 背景与边框改 `var(--am-bg-card)`/`var(--am-border)`。`hidden` 保留：`.app-sidebar`、`.nav-*`、`.action-item`、`.save-btn`、`.nav-tooltip` 等深色固定区一律不动。

- [ ] **Step 8: 校验并报告**

Run: `node scripts/verify-theme.mjs`（期望 PASS）与 `npm run build`（期望退出码 0）。报告变更文件列表与命令输出。

---

### Task 2: dashboard 组组件暗色适配

**Files:**
- Modify: `src/components/dashboard/AgentMatters.vue`、`DocumentTree.vue`、`InsightStream.vue`、`GitAdminLog.vue`、`TokenStats.vue`、`SystemStatus.vue`、`ProjectStats.vue`、`DdlAuditCard.vue`、`StatusBar.vue`、`QuickActions.vue`、`Dashboard.vue`、`TokenChart.vue`、`AlertsPanel.vue`（实际存在且含硬编码浅色的文件）

**Interfaces:**
- Consumes: Task 1 的 `--am-*` 变量。

- [ ] **Step 1:** 逐个文件把映射表中的浅色硬编码替换成对应 `--am-*` 变量；`AgentMatters.vue` 的 `@media (prefers-color-scheme: dark)` 媒体查询改为 `html.dark` 选择器并统一引用变量。
- [ ] **Step 2:** `TokenChart.vue` 的 SVG 呈现属性 `stroke="#e5e7eb"`、`fill="#9ca3af"`（及其它同类硬编码）改为 class 并在 `<style>` 里设置 `stroke: var(--am-border)` / `fill: var(--am-text-muted)`。
- [ ] **Step 3:** 本组所有组件 compileScript / compileTemplate 零错误，且不再含 `prefers-color-scheme`。
- [ ] **Step 4:** 报告改动文件与替换摘要。

---

### Task 3: session 组组件暗色适配 + mermaid 主题跟随

**Files:**
- Modify: `src/components/session/` 下的硬编码浅色组件（`SessionGraphCanvas.vue`、`SessionGraphPage.vue`、`SessionGraphNode.vue`、`TaskGitFlow.vue`、`TaskDdlPanel.vue`、`TaskReceiptPanel.vue`、`TaskArchitectDocPanel.vue`、`TaskBackendPanel.vue`、`SubSessionDialog.vue`、`FileDiffDialog.vue`、`LastMessageDialog.vue`、`TaskChangeSummary.vue`、`SessionContextBar.vue`、`SessionDocsBar.vue`、`AgentRoleFx.vue`、`SessionDeleteButton.vue`、`SessionMessageFlow.vue` 等）

**Interfaces:**
- Consumes: Task 1 的 `--am-*` 变量、`isDarkNow()`、`onThemeChange(cb)`、`applyTheme`。
- Produces: `SessionMessageFlow.vue` 里 mermaid 主题随 `html.dark` 实时切换。

- [ ] **Step 1:** 本组浅色硬编码按映射表替换为 `--am-*` 变量；`SessionMessageFlow.vue` 的 `@media (prefers-color-scheme: dark)` 改 `html.dark` 选择器。
- [ ] **Step 2:** 改 `SessionMessageFlow.vue` 的 `loadMermaid()`：`theme` 按 `isDarkNow() ? 'dark' : 'default'` 传入；提供重新初始化入口（主题变化时再次 `mermaid.initialize({ startOnLoad: false, theme, securityLevel: 'strict' })` 并清 `.md-mermaid` 节点的 `dataset.rendered` 后重跑 `renderMermaidBlocks()`）。
- [ ] **Step 3:** 组件挂载时用 `onThemeChange()` 订阅主题变化并触发重渲染，卸载时清理订阅。
- [ ] **Step 4:** 本组所有组件 compileScript / compileTemplate 零错误，且不再含 `prefers-color-scheme`；mermaid 相关断言（`isDarkNow`、`onThemeChange`、`theme` 动态取值）写入 `scripts/verify-theme.mjs` 并跑通。
- [ ] **Step 5:** 报告改动文件与替换摘要。

---

### Task 4: project / workbench / memory / 其余组件暗色适配

**Files:**
- Modify: `src/components/project/`（`SessionTimeline.vue`、`ProjectCard.vue`、`GitInfoPanel.vue` 等）、`src/components/workbench/`（`BriefingCard.vue`、`RoleAvatar.vue` 等）、`src/components/memory/DailyNotes.vue`、`src/components/ImportExport.vue`、`src/components/config/` 与其余含硬编码浅色的组件文件。

**Interfaces:**
- Consumes: Task 1 的 `--am-*` 变量。

- [ ] **Step 1:** `SessionTimeline.vue`、`ProjectCard.vue`、`GitInfoPanel.vue`、`BriefingCard.vue` 的 `@media (prefers-color-scheme: dark)` 改为 `html.dark` 选择器，样式统一引用 `--am-*` 变量。
- [ ] **Step 2:** 其余浅色硬编码按映射表替换；保留彩色状态色与侧边栏深色不动。
- [ ] **Step 3:** 在 `scripts/verify-theme.mjs` 追加断言：`src/` 下除 `src/style.css` 外不再出现 `prefers-color-scheme` 媒体查询。
- [ ] **Step 4:** 跑 `node scripts/verify-theme.mjs` 通过（PASS），组件编译零错误。
- [ ] **Step 5:** 报告改动文件与替换摘要。

---

### Task 5: 全量验证（penetration_test）

**Files:**
- Test: `scripts/verify-theme.mjs`、全部既有 `scripts/verify-*.mjs`、`npm run build`

- [ ] **Step 1:** `node scripts/verify-theme.mjs` —— 全部 PASS、退出码 0。
- [ ] **Step 2:** 循环跑 `scripts/verify-*.mjs` 全量 —— 全部退出码 0。
- [ ] **Step 3:** `npm run build` —— 退出码 0。
- [ ] **Step 4:** 浏览器实测（5173）：浅色与深色两种系统模式下打开主要页面（仪表盘、工作台、项目、会话），检查主区背景、卡片、文字、弹窗、TokenChart、会话关系图、mermaid 流程图可读；切换系统模式后页面不刷新即实时变化。
- [ ] **Step 5:** 输出带证据的验证回执（命令输出摘要 + 实测结论）。不通过则回单对应责任任务。

---

### Task 7: 顶栏三态主题切换按钮（2026-12-24 追加，v1.1）

**Files:**
- Modify: `src/utils/theme.js`、`src/App.vue`、`scripts/verify-theme.mjs`、`docs/superpowers/specs/2026-12-23-system-dark-theme-design.md`

- [x] **Step 1:** `theme.js` 增加模式状态（`THEME_MODES = ['system','light','dark']`、`MODE_STORAGE_KEY = 'amui.theme.mode.v1'`、`getThemeMode`、`setThemeMode`、`cycleThemeMode`、`resolveIsDark`）；`initTheme` 读存储模式；手动模式不随系统变化但记录系统最新值；`onThemeChange` 增加手动切换通知；存储读写 try/catch 兜底。
- [x] **Step 2:** `App.vue` 顶栏 `.header-right` 内新增 `.theme-toggle` 按钮（Monitor/Sunny/Moon 图标 + 跟随系统/浅色/深色文案 + title/aria-label 提示下一模式），点击调用 `cycleThemeMode()` 同步展示；样式引用 `--am-*` 变量。
- [x] **Step 3:** `verify-theme.mjs` 追加第 13、14 节断言（假 localStorage / 假 window / 假 root 桩）。
- [x] **Step 4:** 验证 `node scripts/verify-theme.mjs` 全 PASS、`npm run build` 退出码 0、28 个 verify 脚本通过（2 个环境性失败与主题无关）。

### Task 6: 自动交付（git_admin）

**Files:**
- 新增：`src/utils/theme.js`、`src/styles/theme.css`、`scripts/verify-theme.mjs`、`docs/superpowers/specs/2026-12-23-system-dark-theme-design.md`、`docs/superpowers/plans/2026-12-23-system-dark-theme.md`
- 修改：`src/main.js`、`src/App.vue` 及各组件、可能既有 `src/style.css` 不改

- [ ] **Step 1:** 按仓库历史提交规则提交全部变更。
- [ ] **Step 2:** 按历史 tag 规则打 tag 并推送远程。
- [ ] **Step 3:** 回执 commit SHA、tag 名、push 结果。
