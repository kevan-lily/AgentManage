# 任务时间线左上角 agent 迷你头像与子任务统计（设计）

> 需求编号：REQ-2026-12-24-TIMELINE-AGENTS
> 规格编号：SPEC-2026-12-24-TIMELINE-AGENTS
> 版本：v1.7（v1.7 于 2026-12-24 追加详情卡右侧「最近会话」面板（方案B）并去掉左上角小眼睛按钮）
> 日期：2026-12-24
> covers：工作台嵌入的任务时间线（SessionGraphCanvas）左上角展示本次任务各 agent 迷你头像与子任务数量；纯函数 groupAgentsOfTask / agentKeyOf；验证脚本断言；v1.1 追加：点击迷你头像按 agent 筛选时间线（不匹配节点变淡、再点取消）与运行中节点/状态点/时间轴圆点的强动效；v1.2 追加：首席技术官根会话作为时间线节点（按创建时间排布、计入头像组与任务数、复用详情卡）；v1.3 追加：时间线统计头像圆形（RoleAvatar round）、工作台任务卡片轨道与任务标题栏上下对调、顶栏去掉刷新状态与刷新按钮；v1.4 追加：顶栏项目标识（rootDirName 项目名）与任务说明移入时间线卡片顶部（#timeline-meta 插槽，位于根会话行上方），任务标题模块只保留标题与首席技术官会话按钮；v1.5 追加：任务标题栏整栏移除（任务标题 + 首席技术官会话按钮 + 返回按钮），点击 agent 头像按该 agent 全部节点横向跨度自动缩放时间线全局比例（transform scale）并滚动定位，保证一次看到该 agent 所有任务节点；v1.6 追加：时间线节点明细卡去掉右侧「生成的文件」模块（详情主体改为全宽单列，同步清理相关样式与夜间覆盖）；v1.7 追加：详情卡右侧新增「最近会话」面板（最近 5 条消息的角色、时间、两行摘要，失败重试与空态，点击打开完整会话抽屉），同时去掉详情卡左上角小眼睛按钮

## 背景

用户 2026-12-24 要求：工作台的任务时间线左上角，加上当前任务的 agent 小头像（参考工作台的员工简报），同时统计每个 agent 在本次任务的子任务数量。

口径确认：本次任务 = 当前关系图根会话下的全部子会话（`graph.children`）；agent 取子节点 `agent` 字段并与员工简报同表映射岗位色头像（`RoleAvatar`）；数量为该 agent 在本次任务的子任务数。

## 接口规格（前端纯函数）

`src/utils/sessionGraph.js` 新增导出：

- `UNASSIGNED_AGENT = '未指派'`：子任务 `agent` 为空或非字符串时的分组名，与 `BriefingCard` 的 `UNASSIGNED` 口径一致。
- `groupAgentsOfTask(nodes) → Array<{ agent, roleKey, count, running, failed }>`
  - 入参 `nodes`：`graph.children`（可为空/非法，返回空数组，不抛错）。
  - 按 `agent` 分组；`roleKey` 走既有 `roleKeyOfAgent(agent)`，未映射或未指派为空串。
  - `count` 为该组子任务总数；`running` 统计 `status` 为 `running` 或 `executing`；`failed` 统计 `status === 'failed'`。
  - 排序：`count` 降序，同数量按 `agent` 升序。
  - 不修改入参数组。

## 字段校验规则

- `nodes` 非数组 → 返回 `[]`。
- 数组内非对象元素跳过。
- `agent` 为 `undefined` / `null` / 空串 / 纯空白 / 非字符串 → 归入 `未指派`。
- `status` 不在 `running` / `executing` / `failed` 时不计入 `running`、`failed`。

## 展示规格（SessionGraphCanvas.vue）

- 位置：任务时间线标题行 `.sg-timeline-hd` 左侧新增 `.sg-timeline-hd-left` 容器，内含 `任务时间线` 标题与 `.sg-agent-strip` 迷你头像组；右侧 `.sg-timeline-sub` 说明文案不变。
- 每个分组一个 `.sg-agent-mini` 容器：`RoleAvatar`（`size=22`，`working` 取 `g.running > 0`）+ 右上角 `.sg-agent-count` 数量角标（显示 `g.count`，失败时加 `is-failed` 红底）。
- `title` 与 `aria-label`：`{agent} · {岗位名} · 本次任务 {count} 个子任务`，运行中/失败追加括号说明；未映射岗位显示「未设岗」。
- 样式：容器边框与底色使用 `--am-border` / `--am-bg-card` 变量，深浅主题自适应；角标默认蓝底 `#2563eb`、失败红底 `#dc2626`，白字 10px。
- 无子会话时沿用既有空态提示，不渲染头像组。

## 落库期望

本需求为纯前端展示改动，无数据落库、无接口变更。

## 数据库设计

无数据库变更，不涉及任何表结构或数据操作。

## v1.1 追加：点击头像筛选与运行中动效增强（2026-12-24 用户要求）

1. 点击 agent 小头像筛选时间线：
   - 迷你头像改为 `<button type="button" class="sg-agent-mini">`，带 `aria-pressed` 与 `:title="agentMiniTitle(g)"`。
   - `activeAgent` ref 保存当前筛选 agent（空串=全部）；`toggleAgent(agent)` 点击选中、再点同一头像取消。
   - `isDimAgent(node)` 用 `agentKeyOf(node) !== activeAgent` 判定；`isDimItem(item) = isDimStatus(status) || isDimAgent(node)`，节点卡与时间轴圆点绑定 `'is-dim': isDimItem(it)`，不匹配的节点 opacity 0.4、圆点 0.35（与状态筛选取并集）。
   - 选中的头像加 `is-active` 高亮（蓝边 + 外环），其余头像在 `has-filter` 下 opacity 0.45；切换根会话清空筛选；轮询后该 agent 无任务自动取消筛选。
   - 新增导出 `agentKeyOf(node)`：`groupAgentsOfTask` 与 `isDimAgent` 共用「空 agent 归未指派」口径。
2. 执行中节点动效增强（`prefers-reduced-motion: reduce` 下全部关闭）：
   - 运行中任务卡 `.sg-task-node.st-running`：`sg-task-glow` 1.8s 蓝光呼吸（box-shadow 由 2px/12px 到 4px/20px 扩散）+ `::before` 扩散波纹边框 `sg-task-ring` 1.8s。
   - 状态小圆点 `.sg-task-status`：`sg-status-pulse` 1.2s 缩放 + 波纹。
   - 时间轴圆点 `.sg-dot.st-running`：`sg-dot-pulse` 1.4s 9px 扩散环；用 `--sg-dot-ring` 变量保留选中金环（`is-active` 时 2px #b8860b）。
   - 夜间沿用既有 `html.dark .sg-task-node.st-running` 半透明蓝底与边框覆盖，发光蓝环在暗底保持可见。

## v1.2 追加：首席技术官根会话节点划入时间线（2026-12-24 用户确认口径）

用户 2026-12-24 确认三项口径：根会话（首席技术官会话本身）作为时间线节点；按根会话创建时间排布并计入左上角头像组统计与「N 个任务」；选中后复用任务详情卡，小眼睛打开该会话（页面 `openNode` 已把根节点路由到首席技术官续聊抽屉）。

- `SessionGraphCanvas.vue` 新增 `timelineNodes` computed：有根节点时 `[root, ...children]`，否则 `children`。
- `view = buildTaskTimeline(timelineNodes)`、`agentGroups = groupAgentsOfTask(timelineNodes)`：根会话参与布局、默认选中、状态/agent 筛选、头像组计数（头像组文案「本次任务 N 个任务」）与标题任务数。
- 模板时间线渲染条件由 `v-else` 改为 `v-if="timelineNodes.length > 0"`：无子会话时保留空态提示，同时时间线仍显示仅首席技术官根节点及其详情卡。
- 根会话运行中气泡回退 `rootLatestMessage`（`taskLatestOf` 在 `taskLatestMessages` 无该 id 且 id 为根节点时取用），与其它运行中节点气泡口径一致。
- 顶部「子会话进度」与四态子会话统计仍只算子会话（`graph.stats`），不改变既有语义。
- 验证：`verify-session-graph.mjs` 追加根会话排布与头像统计断言（201 项 PASS）；`verify-session-graph-sfc.mjs` 追加 `timelineNodes`、渲染条件与气泡回退断言（219 项 PASS）；组件级浏览器实测确认根节点最左、头像组含首席技术官 count 1、点击头像只保留根节点、详情卡与 `open-node:root` 正常、仅根会话场景正常。

## v1.3 追加：统计头像圆形与工作台顶栏布局调整（2026-12-24 用户要求）

1. 时间线的 agent 统计头像改成圆形：
   - `RoleAvatar.vue` 新增 `round` 布尔 prop（默认 `false`）；`cardStyle` 中 `borderRadius: props.round ? '50%' : Math.round(cardSize * 0.3) + 'px'`。
   - `SessionGraphCanvas.vue` 迷你头像传 `:round="true"`，外圈 `.sg-agent-mini` 本就是 28px 正圆；任务节点内的 RoleAvatar 不受影响（仍圆角方形）。
2. 工作台任务标题与任务卡片轨道上下对调：
   - 用户口径：「项目卡片」=「首席技术官 · 全部任务」任务卡片轨道；上下对调后任务卡片轨道（含项目过滤）在上、任务标题栏（会话标题 + 项目目录 + 首席技术官会话按钮 + 任务说明）在下。
   - `SessionGraphPage.vue` 将 `.sg-task-filter` 块移到 `.sg-topbar` 之前，并以 `v-if="hasLoaded"` 控制显隐（加载中/失败态不显示轨道）；原 `v-else-if="hasLoaded"` 分支内删除该块，画布与图例顺序不变。
3. 去掉刷新按钮与刷新状态文字：
   - 删除 `.sg-topbar-right`（「每 5 秒自动刷新 · 最近 xx:xx」文字 + 「刷新」按钮）及 `.sg-refresh-info` 样式（含夜间覆盖）。
   - 5 秒自动轮询逻辑保留；`refreshing` / `refreshError` / `lastRefreshAt` / `onManualRefresh` 等脚本状态保留但不再有顶栏 UI 入口。
4. 验证：`verify-session-graph-sfc.mjs` 更新 RoleAvatar `round` 断言、迷你头像 `:round="true"` 断言、顶栏无刷新状态/按钮断言、任务卡片轨道位于标题栏之前断言（220 项 PASS）；组件级浏览器实测统计头像 22px 正圆（任务节点头像仍 8px 圆角方形），真实工作台顶栏无刷新状态/按钮/自动刷新文字。

## v1.4 追加：项目标识与任务说明移入时间线卡片顶部（2026-12-24 用户确认口径）

用户确认：「项目标识」指顶栏的项目名（`rootDirName`，`projectNameOfDirectory` 结果）；「放到时间线上面」= 放进时间线画布卡片（`.graph-board`）内部最顶部、根会话行上方新增一行，任务标题模块只保留任务标题与「首席技术官会话」按钮。

- `SessionGraphCanvas.vue`：`.graph-board` 内第一个节点新增 `<slot name="timeline-meta" />`（位于 `.sg-root-row` 之前）。
- `SessionGraphPage.vue`：
  - 顶栏 `.sg-title-block` 删除 `.sg-root-meta`（项目名行），顶栏删除 `.sg-task-brief` 按钮；原独立 `.sg-task-brief-panel` 移入插槽。
  - `<SessionGraphCanvas>` 内新增 `<template #timeline-meta>`：`.sg-timeline-meta` 行（`.sg-project-badge` 项目徽标：Folder 图标 + `rootDirName`，`rootDirName` 为空不渲染徽标；任务说明按钮沿用 `sg-task-brief` 全部交互）+ 展开全文面板 `sg-task-brief-panel`。
  - 样式：新增 `.sg-timeline-meta`（`margin: 0 14px 10px`）、`.sg-project-badge`（`--am-border` / `--am-bg-hover` / `--am-text-secondary` 变量，100% 圆角胶囊）、`.sg-project-name`（260px 省略）；`.sg-task-brief-panel` margin 改为 `0 14px 12px` 对齐卡片内边距；删除 `.sg-root-meta` 基础/响应式/夜间三处样式。
  - 文件头注释更新结构与插槽说明。
- 验证：`verify-session-graph-sfc.mjs` 新增 `#timeline-meta` 插槽位置、页面插槽内容、顶栏不再含项目标识/任务说明、徽标与面板样式断言（224 项 PASS）；`verify-session-graph.mjs` 201 项 PASS；`npm run build` 退出码 0；浏览器实测真实 `/workbench` 顶栏只剩「会话关系图 | 首席技术官会话」，挂载画布时 `.sg-timeline-meta` 位于 `.sg-root-row` 之前，徽标/说明条/全文面板样式与昼夜变量生效（截图 `v14-timeline-meta-light.png`、`v14-timeline-meta-dark.png`）。

## v1.5 追加：任务标题栏整栏移除 + 点击 agent 头像自动缩放时间线全局比例（2026-12-24 用户要求）

1. 去掉中间任务标题栏：
   - `SessionGraphPage.vue` 删除整个 `.sg-topbar` 模板块（返回按钮 + 会话标题 `.sg-page-title` + 「首席技术官会话」按钮 `.sg-cto-chat-btn`），删除 `.sg-topbar` / `.sg-topbar-left` / `.sg-back-btn` / `.sg-cto-chat-btn` / `.sg-title-block` / `.sg-title-row` / `.sg-page-title` 样式及其响应式与夜间覆盖；移除不再使用的 `ArrowLeft`、`ChatDotRound` 图标导入。
   - 保留脚本能力：根节点点击仍走 `openCtoChat()` 打开续聊抽屉；无会话 / 失败态仍保留 `goBack()` 返回上一页入口；`props.embedded` 仍用于嵌入样式标记。
   - 页面从上到下顺序：任务卡片轨道（`.sg-task-filter`）→ 关系图画布（`.graph-board`，顶部 #timeline-meta 插槽含项目徽标与任务说明）→ 状态图例。
2. 点击 agent 迷你头像自动缩放时间线全局比例：
   - 选中状态 `activeAgent` 变化后，按该 agent 的全部时间线节点计算横向跨度：左边界 = 最早节点卡片左缘（`x - CARD_OFFSET_X - 20`），右边界 = 最晚节点卡片右缘（`x - CARD_OFFSET_X + TIMELINE_CARD_WIDTH + 20`）。
   - 缩放比例 `timelineScale = clamp((滚动容器可视宽 - 28) / 跨度宽, 0.35, 1.4)`，四舍五入到千分位；未选 agent 或无匹配节点时为 1。
   - 渲染结构：`.sg-timeline-scroll` 内新增 `.sg-timeline-stage`（`margin: 0 auto`，宽高按 `trackWidth * scale` 与 `基础高度 * scale` 占位），内层 `.sg-timeline` 使用 `transform: scale(k); transform-origin: top left`（过渡 0.24s，`prefers-reduced-motion` 下关闭过渡），整体等比缩放节点、时间轴、圆点与气泡。
   - 定位：`focusAgentSpan()` 把该 agent 跨度中心换算到缩放后的滚动坐标并居中滚入可视区；取消筛选恢复 1:1 并回到最新节点（`scrollToLatest`）；任务列表数量变化或窗口尺寸变化（`window resize` → `measureScroller`）时重新计算与聚焦。
   - 任务节点与圆点仍按 `isDimItem` 对非该 agent 节点变淡；悬浮文案提示「点击只看该 agent 并自动缩放到全部任务节点」。
3. 验证：`verify-session-graph.mjs` 201 项 PASS；`verify-session-graph-sfc.mjs` 228 项 PASS；`npm run build` 退出码 0。浏览器实测真实 `/workbench` 无 `.sg-topbar` / `.sg-title-block` / `.sg-back-btn` / `.sg-cto-chat-btn`；组件挂载 8 个节点点击 `db_admin` 头像后 transform 缩放为 0.949、两个 DBA 节点均在可视区且不变淡；点击 `backend_dev` 头像后放大到 1.4、两个后端节点均可见；再次点击恢复 1:1 并滚回最新节点。

## v1.6 追加：去掉时间线节点明细卡右侧「生成的文件」模块（2026-12-24 用户要求）

- `SessionGraphCanvas.vue`：删除详情主体右侧 `.sg-detail-files-panel`（标题「生成的文件」+ 文件 chip 列表 + 空态「暂无生成文件」）；详情主体 `.sg-detail-body` 改为全宽单列（仅保留任务状态与执行结果 `.sg-detail-grid`）。
- 样式清理：删除 `.sg-detail-files-panel` / `.sg-detail-files-title` / `.sg-detail-files` / `.sg-file-chip` / `.sg-detail-empty` 及其 560px 响应式与夜间覆盖；`.sg-detail-body` 去掉 flex 布局。
- 保留：`selectedFiles` 仍供 `TaskChangeSummary` 与其他岗位专项面板使用；根节点卡片（SessionGraphNode）底部文件 chip 不受影响；详情卡小眼睛仍可打开任务会话查看文件。
- 验证：`verify-session-graph.mjs` 201 PASS；`verify-session-graph-sfc.mjs` 228 PASS；`npm run build` 退出码 0；浏览器实测详情卡无 `.sg-detail-files-panel`，详情主体 `display: block` 且占满卡片宽度 1348px（截图 v16-detail-no-files.png）。

## v1.7 追加：详情卡右侧「最近会话」面板（方案B）并去掉左上角小眼睛（2026-12-24 用户确认）

1. 去掉小眼睛：
   - `SessionGraphCanvas.vue` 删除详情卡头部 `.sg-last-eye` 按钮模板、`View` 图标导入、`.sg-last-eye` 浅色样式/悬停/夜间覆盖与 `prefers-reduced-motion` 列表项；`openTaskSession()` 保留并改由右侧面板的「查看全部 →」与每条消息项触发，透传 `open-node` 打开 `SubSessionDialog` 完整会话抽屉。
2. 右侧「最近会话」面板（方案B）：
   - 详情主体 `.sg-detail-body` 恢复左右两栏：左侧 `.sg-detail-grid`（任务状态、失败原因、执行结果），右侧 `.sg-detail-recent` 独立栏宽 320px、左侧分隔线；`≤560px` 折成上下排列（分隔线改为顶部边框，夜间同步换变量）。
   - 面板内容：标题「最近会话」+「查看全部 →」；消息列表按条展示角色徽标（助手/用户，`is-assistant`/`is-user` 配色）、时间（当天时:分，跨天带月-日）与两行截断摘要（`-webkit-line-clamp: 2`）；覆盖加载中（`加载中…`）、加载失败（错误文案 + `重试`）、空态（`暂无会话消息`）。
   - 数据流：画布在 `selectedTaskId` 变化时（`watch`，`immediate: true, flush: 'post'`）`emit('select-task', node)`；`SessionGraphPage.vue` 接收 `onCanvasSelectTask(node)` 记录 `selectedCanvasTaskId` 并调用 `loadTaskRecentMessages(id)`，走 `client.message.list({ sessionID, limit: '5', order: 'desc' })`，用纯函数 `recentMessagesOf(rows, 160, 5)` 解析（倒序、跳过无正文/仅思考消息、超 160 字截断加省略号）；结果通过 `taskRecentMessages` prop 传回画布。
   - 缓存与轮询：已完成任务成功结果入缓存不重复请求；`loadGraph` 每轮 5 秒轮询后若当前选中任务状态为 `running`，`force: true` 刷新该任务最近消息；失败保留上一轮列表并给出可重试错误；切会话/重置清空 `taskRecentMessages` 与 `selectedCanvasTaskId`，过期响应按属性是否仍存在丢弃。
   - 保留 `taskLatestMessages` 原有口径（运行中任务时间线气泡）不变。
3. 验证：`verify-session-graph.mjs` 212 项 PASS（新增 `recentMessagesOf` 9 项断言）；`verify-session-graph-sfc.mjs` 236 项 PASS；`npm run build` 退出码 0；全量 verify 28 过、2 个既有环境性失败不变。浏览器组件实测：详情卡无 `.sg-last-eye`，`.sg-detail-body` 为 flex，右侧 `.sg-detail-recent` 宽 320px、带 1px 左边框，3 条消息角色/时间/摘要正确展示；点击「查看全部」与消息项均触发 `open-node`；切换任务到后端任务二后右侧切为其最近消息；加载中/失败重试/空态分别显示「加载中…」「消息加载失败：网络异常 + 重试」「暂无会话消息」。截图 `v17-recent-topics-light.png`、`v17-recent-topics-dark.png`。

## 验证

- `scripts/verify-session-graph.mjs` 追加 `groupAgentsOfTask` 断言（分组计数、排序、运行中/失败统计、未指派、非法入参、不改入参）。
- `scripts/verify-session-graph-sfc.mjs` 追加画布模板与样式断言（头像组位置、RoleAvatar 复用、数量角标、提示文案、变量化样式）。
- 执行 `node scripts/verify-session-graph.mjs`、`node scripts/verify-session-graph-sfc.mjs`、`npm run build`。
