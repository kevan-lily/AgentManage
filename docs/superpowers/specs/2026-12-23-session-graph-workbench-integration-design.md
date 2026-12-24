> 需求编号：REQ-2026-12-23-SG-10
> 规格编号：SPEC-2026-12-23-SG-10
> 版本：v1.0
> 日期：2026-12-23
> covers：会话关系图任务说明点击内联展开全文、会话关系图嵌入工作台（员工简报下方）、工作台员工简报改紧凑迷你头像条、旧 /session-graph 路由重定向到工作台

# 会话关系图集成工作台与任务说明内联全文（SG-10）

## 背景与目标

用户确认三项要求：任务说明点击后可查看完整信息且不要弹窗效果，采用顶栏下方内联展开全文面板；会话关系图页面集成到工作台，放在员工简报下面；工作台员工简报改成更小样式并采用迷你头像；打开工作台（首页跳转）默认展示员工简报和会话关系图。

范围只涉及前端组件与路由，不新增或修改后端接口，不触碰数据库。

## 交互与布局规格

### 任务说明内联展开（方案 A）

- 顶部栏中部「任务说明」条改为 `<button type="button">`，显示标签、单行省略摘要和「展开 / 收起」提示，保留 `aria-expanded` 与 `disabled`（无任务说明时置灰、原生 title 给原因）。
- 点击任务说明条在顶栏正下方展开 `.sg-task-brief-panel` 内联全文面板，占正常文档流，不遮挡关系图画布，不使用 dialog / drawer / popover。
- 全文面板含标签、右上角「收起」按钮和 `.sg-task-brief-full` 正文区；正文 `white-space: pre-wrap` 保留换行，`max-height: 200px` 超出内部滚动，`word-break: break-word` 折行，可键盘聚焦。
- 收起路径：再次点击任务说明条、「收起」按钮、按 Esc；切换会话或离开页面由 `resetState()` 重置为收起。
- 面板展开态才显示全文；任务说明为空或未取到时按钮置灰、不展开，摘要显示「暂无任务说明」。

### 工作台集成与布局顺序

- 工作台页面结构为：顶部紧凑员工简报通栏 → 会话关系图（嵌入）→ 原左右两栏（左 AgentEditor 工位卡片墙、右 TaskBoard 组队任务栏）。
- `SessionGraphPage.vue` 新增 `embedded` 布尔属性（默认 `false`）。嵌入工作台时传 `embedded`，隐藏顶部「返回」按钮，根节点加 `is-embedded` 去掉页面底部留白；其余顶部栏、任务筛选、关系图画布、抽屉与弹窗行为不变。
- 任务卡片切换与无会话标识自动定位默认任务时，写路由 query 走 `replaceSessionQuery(id)`：嵌入工作台写当前工作台路径（`/workbench`）并合并保留其它 query 参数，独立模式写 `/session-graph`；使用 `router.replace` 不污染返回历史。
- 路由 `/session-graph` 保留 name `SessionGraph`，移除独立页面组件注册，改为 `redirect: (to) => ({ path: '/workbench', query: to.query })`，首页员工事项入口和旧链接进入后落到工作台并保留 `sessionId` 查询参数。
- 打开工作台默认同时展示紧凑员工简报与会话关系图；无 `sessionId` 时由关系图自动定位运行中或最近的首席技术官任务并写回 `/workbench?sessionId=...`。

### 紧凑员工简报（迷你头像）

- `BriefingCard.vue` 改为约 46px 高的单行紧凑条 `.briefing-bar`：左侧标题「📋 员工简报」与今日/近 7 天切换，中间四态小胶囊（`.stats-inline` / `.stat-chip`：总数、运行中、完成、失败，失败数大于 0 红色），右侧迷你头像行与刷新按钮。
- 迷你头像按钮 `.mini-agent` 直径 30px，内嵌 24px `RoleAvatar` 岗位头像，右下角 8px 工作/空闲状态灯（沿用 `isWorkingAgent`），失败员工右上角红色数字徽章（`.mini-agent-failed`）；`title` 与 `aria-label` 给员工名、任务数和失败数，点击仍调用 `openDrawer(g.agent)` 打开原员工明细抽屉。
- 原大数字态势行与 150×64px 工位卡网格移除；数据链（`store.loadProjectSessions`）、30 秒刷新、`defineExpose({ refresh })`、明细抽屉与 `SessionMessagesDialog` 不变。

## 接口规格

本改动不新增、不修改后端接口。复用既有只读接口：

- `GET /api/session`（`client.session.list({ limit: 500 })`）：全局会话列表，供关系图默认任务定位与任务筛选；字段会话沿用既有 `toSessionList` 归一。
- `GET /api/session/{sessionID}/message?limit=1&order=asc`（`client.message.list`）：根会话首条用户消息，供顶部任务说明；响应兼容 `{ data: [...] }` 与数组。
- `GET /api/session/{sessionID}/message?limit=8&order=desc`、`session.get`、`session.list({ parentID })`、`session.active`、`session.diff`：关系图既有数据链不变。

本改动移除 `/session-graph` 独立页面路由的懒加载组件注册，改为重定向；不影响工作台懒加载路由 `/workbench` 与 App.vue 导航配置。

## 字段校验规则

- `embedded` 属性仅接受布尔值，缺省 `false`；模板以 `!props.embedded` 控制返回按钮显隐，以 `props.embedded ? route.path : '/session-graph'` 选择 query 写入路径。
- 任务说明按钮：`taskBrief` 为空白串时 `disabled` 为真、`aria-expanded` 为 `false` 且 `toggleTaskBrief` 直接返回；展开面板仅在 `taskBriefExpanded && taskBrief` 同时成立时渲染。
- 任务说明正文沿用 `taskBriefOfRows` / `taskSheetDescriptionOf` 解析结果，仅作文本展示，不做 HTML 渲染；`Esc` 监听仅在 `taskBriefExpanded` 为真时收起面板。
- 迷你头像列表来自 `grouped`（`aggregateByAgent` 结果），每项按 `g.agent` 作为 key；`g.failed > 0` 才渲染徽章；点击参数为 `g.agent` 字符串。
- 路由重定向保留原 `to.query`，不改写 `sessionId`；`replaceSessionQuery` 对非法/空 id 的调用沿用调用方校验（`onPickTask` 仅接受非空字符串且不同于当前 id）。

## 落库期望

本改动不调用 `taskboard.save`、`taskboard.remove` 或任何写接口，不修改任务板文件、会话数据、简报数据或 localstorage 之外的内容；所有数据均来自既有只读接口并在前端内存中聚合展示。点击迷你头像仅打开明细抽屉，不修改任何持久化数据。

## 数据库设计

无数据库表结构变更，无 SQL，无数据库操作。所有展示状态（`taskBriefExpanded`、`rangeDays` 等）为前端组件内存状态；`rangeDays` 仍由 `el-radio-group` 双向绑定，不新增持久化字段。

## 涉及文件与验证

- `src/components/session/SessionGraphPage.vue`：任务说明按钮与内联全文面板、Esc 收起、`embedded` 属性、`replaceSessionQuery`、嵌入样式。
- `src/components/workbench/WorkbenchPage.vue`：引入并挂载 `<SessionGraphPage embedded />`，位于紧凑员工简报与两栏之间。
- `src/components/workbench/BriefingCard.vue`：紧凑条与迷你头像模板、四态胶囊、迷你头像样式、深色模式适配。
- `src/router/index.js`：`/session-graph` 重定向到 `/workbench` 并保留 query。
- `scripts/verify-session-graph-sfc.mjs`：校验内联展开、Esc、缓存重置、嵌入属性、路由重定向断言。
- `scripts/verify-workbench-sfc.mjs`：校验嵌入组件引入、挂载与布局顺序断言。
- `scripts/verify-briefing-sfc.mjs`：校验迷你头像 24px、单行胶囊与旧工位卡网格移除断言。
- 验证：`node scripts/verify-session-graph-sfc.mjs`（207 PASS / 0 FAIL）、`node scripts/verify-session-graph.mjs`（188 PASS / 0 FAIL）、`node scripts/verify-workbench-sfc.mjs`、`node scripts/verify-briefing-sfc.mjs`、其余相关 verify 脚本通过、`npm run build` 退出码 0。
