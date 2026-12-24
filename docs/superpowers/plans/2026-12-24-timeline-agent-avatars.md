# 任务时间线左上角 agent 迷你头像与子任务统计（实施计划）

> 需求编号：REQ-2026-12-24-TIMELINE-AGENTS
> 规格编号：SPEC-2026-12-24-TIMELINE-AGENTS
> 版本：v1.0
> 日期：2026-12-24

### Task 1: 纯函数与验证

- [x] `src/utils/sessionGraph.js` 新增 `UNASSIGNED_AGENT` 与 `groupAgentsOfTask(nodes)`（按 agent 分组统计 count/running/failed，数量降序、名字升序，不修改入参）。
- [x] `scripts/verify-session-graph.mjs` 追加 8 条断言。

### Task 2: 组件展示

- [x] `src/components/session/SessionGraphCanvas.vue`：`.sg-timeline-hd` 左侧新增 `.sg-timeline-hd-left`（标题 + `.sg-agent-strip` 迷你头像组），每个分组复用 `RoleAvatar`（size 22，working=running>0）+ 数量角标 `.sg-agent-count`（失败红底），`agentGroupTitle` 生成 title/aria-label；样式用 `--am-*` 变量。
- [x] `scripts/verify-session-graph-sfc.mjs` 追加 4 条断言。

### Task 3: 验证与自测

- [x] `node scripts/verify-session-graph.mjs`（196 项 PASS）、`node scripts/verify-session-graph-sfc.mjs`（212 项 PASS）、全量 verify 28 过 / 2 个既有环境性失败、`npm run build` 退出码 0。
- [x] 组件级浏览器实测（CDP 动态挂载 SessionGraphCanvas + 假数据）：4 个 agent 头像组、数量角标、运行中/失败提示、深浅主题适配均正常；截图 `timeline-verify/preview-light.png`、`preview-dark.png`。

### Task 4（v1.1）: 点击头像筛选 + 运行中动效增强

- [x] `src/utils/sessionGraph.js` 新增 `agentKeyOf(node)`，`groupAgentsOfTask` 复用（空 agent 归未指派）。
- [x] `src/components/session/SessionGraphCanvas.vue`：头像改 button，`activeAgent`/`toggleAgent`/`isDimAgent`/`isDimItem` 驱动节点与圆点置灰；切换根会话清空筛选、轮询后 agent 消失自动取消；运行中节点加 `sg-task-glow`/`sg-task-ring`/`sg-status-pulse`、圆点加 `sg-dot-pulse`，prefers-reduced-motion 关闭。
- [x] 断言：`verify-session-graph.mjs` 197 PASS；`verify-session-graph-sfc.mjs` 217 PASS；`npm run build` 退出码 0。
- [x] CDP 组件级实测：点击 backend_dev 头像后非该 agent 4 个节点 opacity 0.4、圆点 0.35，backend 3 个节点正常；再点取消恢复；运行中节点 animationName 为 sg-task-glow/sg-task-ring/sg-status-pulse，圆点 sg-dot-pulse；深浅截图正常。

### Task 5（v1.2）: 首席技术官根会话节点划入时间线

- [x] `SessionGraphCanvas.vue`：`timelineNodes = [root, ...children]`；`view`/`agentGroups` 改用 `timelineNodes`；时间线渲染条件改 `v-if="timelineNodes.length > 0"`（无子会话保留空态并显示根节点）；`taskLatestOf` 根节点回退 `rootLatestMessage`；头像组文案改「本次任务 N 个任务」。
- [x] 断言：`verify-session-graph.mjs` 201 PASS；`verify-session-graph-sfc.mjs` 219 PASS；`npm run build` 退出码 0。
- [x] CDP 组件级实测：根节点排最左、5 个任务、头像组 4 个（CTO count 1）、点击 CTO 头像仅根节点不变淡、详情卡标题/岗位/状态正确、小眼睛 emit `open-node:root`、仅根会话场景显示空态 + 根节点 + rootLatestMessage 气泡。

### Task 6（v1.3）: 统计头像圆形 + 工作台任务标题与任务卡片轨道上下对调 + 去掉刷新入口

- [x] `RoleAvatar.vue` 新增 `round` prop，`cardStyle` 圆角 `props.round ? '50%' : 原 30%`；`SessionGraphCanvas.vue` 迷你头像传 `:round="true"`（任务节点头像保持圆角方形）。
- [x] `SessionGraphPage.vue`：`.sg-task-filter` 块移到 `.sg-topbar` 之前并加 `v-if="hasLoaded"`；删除 `.sg-topbar-right`（刷新状态文字 + 刷新按钮）及 `.sg-refresh-info` 样式；更新文件头与该块注释。
- [x] 断言：`verify-session-graph.mjs` 201 PASS；`verify-session-graph-sfc.mjs` 220 PASS；`npm run build` 退出码 0。
- [x] CDP 实测：统计头像 4 个均 22px/radius 50%（深色同），任务节点头像仍 8px；真实 /workbench 顶栏无 `.sg-topbar-right`、无「刷新」按钮、无「每 5 秒自动刷新」文字，顶栏文本仅「会话关系图 | 子会话关系与实时任务流转 | 首席技术官会话」；截图 v13-round-avatars.png、v13-round-avatars-dark.png。

### Task 7（v1.4）: 项目标识与任务说明移入时间线卡片顶部

- [x] `SessionGraphCanvas.vue`：`.graph-board` 顶部（`.sg-root-row` 前）新增 `<slot name="timeline-meta" />`。
- [x] `SessionGraphPage.vue`：顶栏删除 `.sg-root-meta` 与 `.sg-task-brief`；通过 `<template #timeline-meta>` 在时间线卡片顶部渲染 `.sg-timeline-meta`（项目徽标 `.sg-project-badge`：Folder 图标 + rootDirName，空则不显示；任务说明条沿用原交互）与展开全文面板；`.sg-task-brief-panel` margin 改 `0 14px 12px`；删除 `.sg-root-meta` 样式。
- [x] 断言：`verify-session-graph.mjs` 201 PASS；`verify-session-graph-sfc.mjs` 224 PASS；`npm run build` 退出码 0。
- [x] CDP 实测：真实 `/workbench` 顶栏文本仅「会话关系图 | 首席技术官会话」，无 sg-root-meta/sg-task-brief；挂载画布后 `.sg-timeline-meta` 在 `.sg-root-row` 之前，徽标「AgentManangeUI」圆角 999px，说明条与展开面板 margin 正确，深色变量生效；截图 v14-timeline-meta-light.png、v14-timeline-meta-dark.png。

### Task 8（v1.5）: 任务标题栏整栏移除 + 点击 agent 头像自动缩放时间线全局比例

- [x] `SessionGraphPage.vue`：删除 `.sg-topbar` 整块（返回按钮 + 会话标题 + 首席技术官会话按钮）及对应样式（含响应式与夜间覆盖），移除 `ArrowLeft` / `ChatDotRound` 导入；保留根节点点击打开续聊抽屉与空态返回入口。
- [x] `SessionGraphCanvas.vue`：新增 `.sg-timeline-stage` 舞台与 `timelineStyle`（`transform: scale(k)`）；`timelineScale` 按选中 agent 全部节点横向跨度适配滚动容器宽度（0.35~1.4）；`focusAgentSpan()` 居中滚动、`toggleAgent` 触发、`window resize` 重测；`prefers-reduced-motion` 关闭缩放过渡。
- [x] 断言：`verify-session-graph.mjs` 201 PASS；`verify-session-graph-sfc.mjs` 228 PASS；`npm run build` 退出码 0；全量 verify 28 过、2 个既有环境性失败不变。
- [x] CDP 实测：真实 `/workbench` 无 `.sg-topbar` / `.sg-title-block` / `.sg-back-btn` / `.sg-cto-chat-btn`；组件挂载 8 节点，点 `db_admin` 缩到 0.949 两 DBA 节点可见且不变淡，点 `backend_dev` 放大到 1.4 两后端节点可见，取消恢复 1:1 回到最新节点；截图 v15-agent-zoom-in.png、v15-agent-zoom-out-dark.png。

### Task 9（v1.6）: 去掉时间线节点明细卡右侧「生成的文件」模块

- [x] `SessionGraphCanvas.vue`：删除详情主体右侧文件面板（标题、文件 chip、空态）；`.sg-detail-body` 改为全宽单列；清理对应样式、560px 响应式与夜间覆盖。
- [x] 断言：`verify-session-graph.mjs` 201 PASS；`verify-session-graph-sfc.mjs` 228 PASS；`npm run build` 退出码 0；全量 verify 28 过、2 个既有环境性失败不变。
- [x] CDP 实测：详情卡无 `.sg-detail-files-panel`，详情主体 `display: block`、宽 1348px 与卡片内容同宽；截图 v16-detail-no-files.png。

### Task 10（v1.7）: 详情卡右侧「最近会话」面板（方案B）+ 去掉左上角小眼睛

- [x] `src/utils/sessionGraph.js`：新增并导出 `recentMessagesOf(rows, maxChars=160, limit=5)`（倒序取最近带正文消息、超长截断、角色中文文案）。
- [x] `SessionGraphPage.vue`：新增 `RECENT_MSG_LIMIT='5'`、`RECENT_MSG_MAX_CHARS=160`、`taskRecentMessages`、`selectedCanvasTaskId`、`loadTaskRecentMessages`（缓存 + 过期响应丢弃）、`onCanvasSelectTask`；`loadGraph` 成功后对选中运行中任务 `force` 刷新；`resetState` 清空缓存；模板传入 `:task-recent-messages` 并监听 `@select-task`。
- [x] `SessionGraphCanvas.vue`：删除 `.sg-last-eye` 按钮/样式/夜间覆盖与 `View` 图标；保留 `openTaskSession()` 透传 `open-node`；新增 `taskRecentMessages` prop、`select-task` 事件、`selectedRecent`、`recentTime`、`retrySelectedRecent` 与 `selectedTaskId` watch（`flush: 'post'`）；详情主体恢复两栏，右侧「最近会话」面板含角色/时间/两行摘要与加载中/失败重试/空态，窄屏折上下。
- [x] 断言：`verify-session-graph.mjs` 212 PASS；`verify-session-graph-sfc.mjs` 236 PASS；`npm run build` 退出码 0；全量 verify 28 过、2 个既有环境性失败不变。
- [x] CDP 实测：无 `.sg-last-eye`；详情主体 flex、右侧栏 320px；3 条消息展示、点击「查看全部」/消息项触发 open-node；切换任务后右侧切到对应任务最近消息；加载中/失败重试/空态分支正确；截图 v17-recent-topics-light.png、v17-recent-topics-dark.png。
