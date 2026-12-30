---
需求编号: REQ-20261230-WORKBENCH-DAILY-NOTE
规格编号: SPEC-20261230-WORKBENCH-DAILY-NOTE-V1
版本: v1.1
日期: 2026-12-30
covers: 工作台员工简报条右端新增「今日笔记」按钮打开右侧抽屉展示当日工作日记；同时修复记忆菜单下「每日笔记」页进入时卡顿（ElTag type 空串警告洪水）
状态: 已实施待验收（2026-12-30）
---

# 工作台「当日笔记」入口与抽屉规格

## 1. 背景与目标

1.1 用户要求在工作台加一个按钮展示每日笔记（当日笔记），并确定入口位置与交互。用户已在方案对比中选定方案 A：员工简报条右端加按钮，点击打开右侧抽屉。

1.2 目标：工作台首屏「员工简报」条右端「刷新」按钮左侧新增「今日笔记」按钮；按钮带今日是否已记的状态点；点击打开右侧 `el-drawer`，读取并渲染当日笔记 Markdown，提供刷新与跳转每日笔记页入口。

1.3 非目标：不新增后端接口、不改插件代码、不改 `notes.*` 读写逻辑；不写日记文件；不修改 `/memory-daily` 页面；不新增路由。

## 2. 接口规格

2.1 复用插件既有 RPC（不新增接口）：
- `notes.list`（无入参）→ `[{ date: string, title: string }]` 按日期倒序；前端经 `store.loadNotes()` 读取到 `store.notesList`。
- `notes.read`（入参 `{ date: string }`）→ `{ text: string, exists: boolean }`；前端经 `store.readNote(date)` 按需读取，不在 store 缓存正文。

2.2 日期取值：`todayLocalDate()` 按本机时区生成 `YYYY-MM-DD`（`getFullYear`/`getMonth`/`getDate` 补零），不使用 `toISOString()` 的 UTC 日期。

2.3 新增前端状态（`BriefingCard.vue` 内）：
- `todayNoteDate`：本机时区当日 `YYYY-MM-DD`（字符串）；
- `todayNoteVisible = ref(false)`：抽屉显隐；
- `todayNoteText = ref('')`：当日笔记正文；
- `todayNoteExists = ref(false)`：当日文件是否存在；
- `todayNoteLoading = ref(false)`：读取中；
- `todayNoteError = ref('')`：读取失败文案；
- `todayNoteHasToday = computed`：`store.notesList` 中是否存在 `date === todayNoteDate` 的条目，用于按钮状态点；
- `todayNoteHtml = computed`：`renderMarkdown(todayNoteText)` 的渲染结果（复用 `src/utils/sessionMarkdown.js`）。

2.4 入口按钮：
- 位置：`.briefing-bar-right` 内「刷新」按钮左侧，`el-button size="small" text`，左侧日历图标（`Calendar`），文案「今日笔记」。
- 状态点：`todayNoteHasToday` 为真时按钮文字后展示一个绿色小圆点（`title` 提示「今日已记」）；为假时不显示圆点（`title` 提示「今日未记」）。
- 点击：先执行 `openTodayNote()`。

2.5 抽屉：
- 组件：`el-drawer`，右侧滑出；`size` 取 `min(560px, 92vw)`；带遮罩，点遮罩、按 Esc、点右上关闭按钮均可关闭。
- 标题：`今日笔记 · ${todayNoteDate}`（当日不存在时仍显示该日期）。
- 头部操作区：`刷新` 按钮（重新 `loadNotes` 并读当日文件）、`打开每日笔记页` 按钮（`router.push('/memory-daily')`）。
- 正文区：独立纵向滚动。
  - 加载中：`v-loading` 或「加载中…」文案；
  - 读取失败：错误文案 + 「重试」按钮（调 `loadTodayNote()`）；
  - 文件不存在或正文为空：`el-empty`「今日还没有笔记」，附按钮「去每日笔记页」（`router.push('/memory-daily')`）；
  - 有内容：`<div class="today-note-markdown" v-html="todayNoteHtml">`，排版沿用项目文档预览的 `.docs-markdown` 风格（标题、段落、列表、代码块、表格、引用），颜色全部使用 `--am-*` 变量适配浅色/深色主题。

2.6 数据装载：
- 抽屉打开时调用 `loadTodayNote()`：`store.readNote(todayNoteDate)`，写入 `todayNoteText`/`todayNoteExists`，异常写入 `todayNoteError`；
- 抽屉打开时同步调用 `store.loadNotes()` 刷新 `notesList`（失败静默，仅影响状态点，不影响正文）；
- 组件挂载时（`onMounted`）也调用一次 `store.loadNotes()`（失败静默），供入口按钮状态点使用，不阻塞简报卡片加载。

## 3. 字段校验规则

3.1 `date` 必须匹配 `^\d{4}-\d{2}-\d{2}$`；插件 `notes.read`/`notes.write` 已有 `assertDate` 校验，前端只传 `todayLocalDate()` 结果，不传用户输入。

3.2 `notes.read` 返回 `exists === false` 时按「今日还没有笔记」空态处理，不报错。

3.3 `todayNoteHtml` 在 `todayNoteText` 为空串时不渲染空 `.today-note-markdown` 容器。

3.4 正文渲染复用既有 `renderMarkdown`（`marked`），不引入新依赖、不启用自定义 HTML 过滤改造；笔记来源为本机用户自己的文件。

3.5 页面在 `store.notesLoaded === false` 前不展示「未记」以外的错误提示；`loadNotes()` 失败只写 `console`，不影响入口按钮可用。

3.6 按钮与抽屉样式适配浅色与深色主题；深色下不得出现白底黑字的不可读区。

## 4. 落库期望

4.1 无数据库变更、无新增表、无写入操作。

4.2 唯一数据落点是读取本机文件 `~/.config/opencode/amui/notes/YYYY-MM-DD.md`（由插件 `notes.read` 读取）；工作台入口与抽屉均为只读展示，不修改该文件。

4.3 笔记写入仍由 `/memory-daily` 页面或 `insight.sh`/人工编辑完成，不在本次范围。

## 5. 数据库设计

5.1 本需求不涉及数据库，无表结构、索引、迁移变更。

## 6. 现状依据

6.1 布局：`WorkbenchPage.vue` 自上而下为简报通栏（`BriefingCard`）→ 会话关系图（`SessionGraphPage embedded`）→ 左工位卡墙（`AgentEditor`）与右任务栏（`TaskBoard`）。

6.2 简报条：`BriefingCard.vue` 的 `.briefing-bar` 单行展示「📋 员工简报」、今日/近7天切换、态势胶囊、迷你头像行与右端 `.briefing-bar-right`（目前只有「刷新」按钮）。

6.3 已有抽屉模式：`BriefingCard.vue` 员工明细用 `el-drawer`（`size="440px"`），本次沿用右侧抽屉交互风格。

6.4 已有数据链：`src/stores/opencode.js` 的 `notesList`、`loadNotes()`、`readNote(date)`、`notesLoaded`；`src/api/client.js` 的 `notesList`、`notesRead`；插件 `plugin/src/services/notes.ts` 的 `listNotes`、`readNote`。

6.5 已有导航：`src/App.vue` 侧边栏「记忆」分区下已有「每日笔记」入口，路由 `/memory-daily` → `src/components/memory/DailyNotes.vue`；该页当前不读取路由查询参数。

## 7. 验收要点

7.1 工作台首屏简报条右端出现「今日笔记」按钮，位于「刷新」左侧；不影响简报条原有布局与功能。

7.2 点击按钮打开右侧抽屉，标题带今日日期；当日有笔记时渲染 Markdown 标题/列表；当日无笔记时显示空态与跳转按钮。

7.3 抽屉内「刷新」可重新读取文件内容；「打开每日笔记页」跳转 `/memory-daily`。

7.4 浅色与深色主题下抽屉与按钮样式正常；页面无横向滚动条。

7.5 原有 `verify-*.mjs` 全部通过，`npm run build` 无错误。

## 8. 附加需求（v1.1）：每日笔记页进入卡顿修复

8.1 现象：点击左侧「记忆」分区「每日笔记」菜单（路由 `/memory-daily`）后，loading 遮罩持续约 9 秒才消失。无头 Chrome 实测两次：第一次点击后 8.6 秒长任务、第二次 8.9 秒长任务，loading 状态分别在点击后约 9.3 秒和 9.9 秒结束。

8.2 排除项（证据）：插件接口不慢——`notes.list` 服务端 12ms、`notes.read` 1.5ms；浏览器侧 14 个 `notes.read` 在点击后约 0.4 秒发出、50~66ms 返回。慢的不是数据读取。

8.3 根因：`src/components/memory/DailyNotes.vue` 的 `getTagType(tag)` 无匹配时返回空串，`:type="getTagType(tag)"` 传给 Element Plus 的 `el-tag`。`el-tag` 的 `type` 只接受 `primary/success/info/warning/danger`，空串触发 prop 校验警告。当日 16 篇笔记共产生 104 条 Vue 警告（52 个标签 × 2 条）。dev 模式下 `@vite/client` 逐条序列化并向开发服务器转发控制台日志，CPU 采样显示 `stringifyConsoleArg` 与 `send` 占绝大部分时间，期间主线程被一条 8.6~8.9 秒长任务阻塞。

8.4 修复：`getTagType` 的兜底返回值由 `''` 改为 `'primary'`（与 Element Plus 默认标签色一致，视觉不变）；其余逻辑不动。不新增或修改接口、不改数据结构、不写文件、无数据库变更。

8.5 验收：修复后点击「每日笔记」菜单，loading 遮罩 1 秒内消失；控制台 `el-tag` prop 警告 0 条；列表 16 条笔记的标签、字数、大小与修复前一致。
