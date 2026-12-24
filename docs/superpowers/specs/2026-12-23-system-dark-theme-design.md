> 需求编号：REQ-2026-12-23-THEME-11
> 规格编号：SPEC-2026-12-23-THEME-11
> 版本：v1.1（v1.1 于 2026-12-24 追加顶栏三态主题切换按钮）
> 日期：2026-12-23
> covers：跟随系统明暗实时切换的夜间 UI 主题方案（方案 A）：主题初始化脚本、Element Plus 暗色变量接入、全局语义变量层、组件硬编码色变量化、mermaid 图表主题跟随、验证脚本；v1.1 追加：顶栏右侧三态循环切换按钮（跟随系统 → 浅色 → 深色）与 localStorage 记忆

# Agent 管理中心夜间 UI 主题方案（跟随系统实时切换）

## 背景与目标

用户要求设计一套夜间 UI 方案，并根据系统实时切换白天黑夜。用户已确认执行方案 A：纯跟随系统，不做手动模式开关。

现状：

- 技术栈为 Vue 3 + Element Plus + Vite。
- 侧边栏 `.app-sidebar` 是固定深色（#141519），白天黑夜一致，本次不改。
- 主内容区硬编码浅色：`.app-header` 背景 #fff、`.app-main` 背景 #f5f7fa 等，全部散落在 App.vue 与 30 多个组件的 style 里。
- 项目共 7 处 `@media (prefers-color-scheme: dark)`：`src/style.css`（该文件未被任何入口引用，属模板遗留死文件）、`SessionTimeline.vue`、`ProjectCard.vue`、`GitInfoPanel.vue`、`AgentMatters.vue`、`BriefingCard.vue`、`SessionMessageFlow.vue`。
- Element Plus 暗色变量文件 `node_modules/element-plus/theme-chalk/dark/css-vars.css` 已随依赖存在，尚未引入。
- `SessionGraphCanvas.vue` 与 `TokenChart.vue` 等图表/画布样式为 CSS 内硬编码浅色；`TokenChart.vue` 的 SVG 呈现属性里写死 `stroke="#e5e7eb"`、`fill="#9ca3af"`。
- `SessionMessageFlow.vue` 的 mermaid 初始化写死 `theme: 'default'`，且节点渲染一次后打 `dataset.rendered = '1'` 不再重画，主题切换时不会跟随。

目标：

1. 白天视觉与现状保持一致，零变化。
2. 夜间模式下所有页面、Element Plus 组件、图表、流程图都可读、不刺眼。
3. 跟随操作系统明暗设置在页面打开时立即生效，系统切换时无需刷新页面，实时切换。

## 方案取舍

- 方案 A（已选定）：`html.dark` 类 + `matchMedia('(prefers-color-scheme: dark)')` 监听 + Element Plus 自带暗色变量 + 项目语义变量层。改一处变量全站生效，无新增界面入口。
- 方案 B（否决）：在方案 A 基础上增加手动三态开关与 localStorage 记忆。超出用户"根据系统实时切换"的要求，引入额外的覆盖逻辑与存储键。

## 设计

### 主题驱动（新增 `src/utils/theme.js`）

- 常量 `DARK_QUERY = '(prefers-color-scheme: dark)'`。
- `applyTheme(isDark, root = document.documentElement)`：`isDark` 强制布尔化，`root.classList.toggle('dark', !!isDark)`，并设置 `root.style.colorScheme` 为 `dark` 或 `light`。
- `initTheme(root = document.documentElement)`：用 `window.matchMedia(DARK_QUERY)` 读取系统当前模式并 `applyTheme`；注册 `MediaQueryList.addEventListener('change', handler)` 在系统切换时实时再应用；返回清理函数（含 `removeEventListener`）。无 `matchMedia` 的宿主环境按白天处理，不抛错。
- `isDarkNow()`：返回 `document.documentElement.classList.contains('dark')`，供 mermaid 等无法读 CSS 变量的场景使用。
- `onThemeChange(callback)`：订阅实时变更（基于同一 MediaQueryList 或 MutationObserver 观察 html class），返回清理函数。优先用 matchMedia 监听；`callback` 收到布尔值 `isDark`。

### 入口接入（`src/main.js`）

- 在 `element-plus/dist/index.css` 之后引入 `element-plus/theme-chalk/dark/css-vars.css`。
- 引入新建的 `src/styles/theme.css`。
- 在 `app.mount('#app')` 之前调用 `initTheme()`。
- 不引入、不删除模板遗留的 `src/style.css`（死文件，本次不改，避免无关范围）。

### 全局语义变量层（新增 `src/styles/theme.css`）

在 `:root` 定义白天值、在 `html.dark` 定义夜间值。白天值必须与现状硬编码色逐一对齐，确保白天零变化。夜间值以 Element Plus 暗色体系为基准（页面底 #0a0a0a / 卡片底 #141414 / 浮层 #1d1e1f / 主文字 #e5eaf3 / 次文字 #a3a6ad / 边框 #414243 / 分隔 #363637）。

| 变量 | 白天值 | 夜间值 | 用途 |
|------|--------|--------|------|
| `--am-bg-page` | #f5f7fa | #0a0a0a | 页面主区背景 |
| `--am-bg-card` | #fff | #141414 | 卡片、顶栏、面板背景 |
| `--am-bg-elevated` | #fff | #1d1e1f | 浮层、弹窗、下拉背景 |
| `--am-bg-soft` | #f9fafb | #1a1a1a | 次级底色（气泡、条带） |
| `--am-bg-hover` | #f5f7fa | #262727 | hover 底色 |
| `--am-border` | #e6e6e6 | #414243 | 常规边框 |
| `--am-border-soft` | #ebeef5 | #363637 | 轻分隔线、虚线 |
| `--am-text` | #303133 | #e5eaf3 | 主文字 |
| `--am-text-secondary` | #606266 | #cfd3dc | 次文字 |
| `--am-text-muted` | #909399 | #a3a6ad | 弱文字、占位 |
| `--am-shadow` | rgba(0,0,0,0.08) | rgba(0,0,0,0.5) | 常规阴影 |
| `--am-mask` | rgba(255,255,255,0.8) | rgba(0,0,0,0.8) | 遮罩类底色 |

- 彩色状态色（成功绿、警告橙、错误红、信息蓝、主色 #409eff）沿用 Element Plus 变量 `--el-color-*`，不新增语义色变量。
- 渐变、品牌色、侧边栏固定深色值不在变量层内。

### 组件改造规则

1. `@media (prefers-color-scheme: dark)` 统一改写为 `html.dark` 选择器（`SessionTimeline.vue`、`ProjectCard.vue`、`GitInfoPanel.vue`、`AgentMatters.vue`、`BriefingCard.vue`、`SessionMessageFlow.vue` 共 6 个有效文件）。`src/style.css` 死文件不动。
2. 浅色硬编码色替换为语义变量：白色卡片/面板背景 → `var(--am-bg-card)`；页面底 #f5f7fa → `var(--am-bg-page)`；浅灰次级底 → `var(--am-bg-soft)`；#303133/#606266/#909399 文字 → 对应文字变量；#e6e6e6/#ebeef5 边框 → 对应边框变量；`rgba(0,0,0,0.0x)` 阴影 → `var(--am-shadow)`。白天值与原值一致，允许视觉零差异。
3. 彩色底/彩色边框/状态徽标底色保留原值，或改用 `--el-color-*` 的 rgba 派生写法；不得为改而改。
4. 浮层类组件（`el-dialog`、`el-drawer`、`el-popper` 等）由 Element Plus 暗色变量自动接管，无需逐个覆盖。
5. `TokenChart.vue` 的 SVG 硬编码属性（`stroke`、`fill`）改为 class 或改用 CSS 变量可读的写法：网格线颜色用 `var(--am-border)`、坐标标签颜色用 `var(--am-text-muted)`；若 SVG 呈现属性对 CSS 变量支持不稳，则改为 class 在 `<style>` 里设 `stroke` / `fill`，颜色取同一变量。
6. `SessionGraphCanvas.vue`、`SessionGraphNode.vue` 等画布类 CSS 颜色按第 2 条变量化。
7. 侧边栏（`.app-sidebar` 及其子元素）颜色不动。

### mermaid 图表主题跟随（`SessionMessageFlow.vue`）

- `loadMermaid()` 里的 `theme: 'default'` 改为按 `isDarkNow()` 选择 `isDarkNow() ? 'dark' : 'default'`；或抽成 `mermaidTheme()` 并在每次重新初始化时调用 `mermaid.initialize`。
- 订阅主题变更（`onThemeChange`）：主题变化时把当前消息区内 `.md-mermaid` 节点的 `dataset.rendered` 清空，重新调用 `mermaid.initialize({ theme })` 后重跑 `renderMermaidBlocks()`。组件卸载时清理订阅。

## 接口规格

本改动不新增、不修改任何后端接口，不调用任何写接口。前端内部新增模块契约：

- `src/utils/theme.js` 导出：`DARK_QUERY`、`applyTheme(isDark, root?)`、`initTheme(root?)→cleanup`、`isDarkNow()→boolean`、`onThemeChange(callback)→cleanup`。
- 依赖浏览器原生 API：`window.matchMedia`、`MediaQueryList.addEventListener('change')`、`document.documentElement.classList`。
- `src/styles/theme.css` 被 `src/main.js` 引入，提供 `--am-*` 变量。
- `element-plus/theme-chalk/dark/css-vars.css` 在 `element-plus/dist/index.css` 之后被 `src/main.js` 引入。

## 字段校验规则

- `html.dark` 类只由 `applyTheme` 增删，初始值由 `initTheme` 在 `mount` 前写入；不读写 localStorage。
- `applyTheme` 的 `isDark` 一律布尔化（`!!`），传 `undefined` 等同 `false`。
- 无 `window.matchMedia` 或 `MediaQueryList.addEventListener` 的环境：`initTheme` 按白天处理并返回空清理函数，不抛错。
- `initTheme` / `onThemeChange` 返回的清理函数必须可重复调用不报错。
- mermaid 重渲染仅在收到主题变更通知且当前有 `.md-mermaid` 节点时执行；节点清空 `dataset.rendered` 后沿用既有逐节点渲染与降级逻辑。
- 变量值合法性：白天值写死与现状一致；夜间值只允许十六进制色值或 `rgba(...)`。

## 落库期望

不涉及持久化。不写入 localStorage、不调用任何写接口、不修改任何配置文件；主题状态只存在内存与 `html` 的 class 上，页面刷新后由系统模式实时决定。

## 数据库设计

无数据库表结构变更，无 SQL，不调用数据库类技能。

## v1.1 追加：顶栏三态主题切换按钮

用户 2026-12-24 确认：新增主题切换按钮，采用三态循环并持久化，位置在顶栏右侧「已加载」标签旁。

- 模式集合 `THEME_MODES = ['system', 'light', 'dark']`，循环顺序：跟随系统 → 浅色 → 深色 → 跟随系统。
- 存储键 `MODE_STORAGE_KEY = 'amui.theme.mode.v1'`（值即模式字符串）；读写走 `localStorage`，读非法值/异常回退 `system`，写失败只保留内存生效。
- `theme.js` v1.1 契约新增导出：`MODE_STORAGE_KEY`、`THEME_MODES`、`getThemeMode()`、`setThemeMode(mode, root?) → mode`、`cycleThemeMode(root?) → mode`、`resolveIsDark(mode, systemPrefersDark) → boolean`。
- `initTheme` 先读存储模式；`system` 模式跟系统 `matchMedia` 实时变化，`light`/`dark` 模式下系统变化不改变主题（但持续记录系统最新值，切回 `system` 时立即对齐）。
- `onThemeChange(cb)` 保持系统变化回调，并新增手动切换（`setThemeMode`/`cycleThemeMode` 造成明暗变化时）回调；`cleanup` 同时移除两种订阅。mermaid 依赖该订阅在手动切换后重渲染。
- 按钮（`src/App.vue` 顶栏 `.header-right` 内）：`<button class="theme-toggle">`，图标/文案随当前模式显示：跟随系统（Monitor）/浅色（Sunny）/深色（Moon）；`title` 与 `aria-label` 为「主题：当前模式（点击切换为下一模式）」，点击调用 `cycleThemeMode()` 后同步本地 `themeMode` ref。样式使用 `--am-*` 变量，昼夜自适应。
- 验证：`scripts/verify-theme.mjs` 追加第 13、14 节断言（三态循环、持久化、手动模式不随系统、非法值回退、手动切换回调、App.vue 按钮模板与样式）。

## 涉及文件与验证

- 新增：`src/utils/theme.js`、`src/styles/theme.css`、`scripts/verify-theme.mjs`。
- 修改：`src/main.js`、`src/App.vue`、`src/components/**` 中的浅色硬编码样式文件（以实际替换为准）、`src/components/session/SessionMessageFlow.vue`。
- 验证：
  - `node scripts/verify-theme.mjs`：覆盖 `theme.js` 的 applyTheme/initTheme/onThemeChange 行为桩测试、main.js 引入顺序断言、theme.css 双套变量断言、有效组件无残留 `prefers-color-scheme` 断言、mermaid 主题跟随断言。
  - `npm run build` 退出码 0。
  - 既有 verify 脚本全量回归通过。
  - 浏览器实测：5173 页面在浅色与深色系统模式下检查主区、卡片、弹窗、流程图、图表。
