# 员工事项卡纳入「区间内活跃的旧创建会话」设计文档

> 需求编号：REQ-2026-12-18-AM-01
> 规格编号：SPEC-2026-12-18-AM-01
> 版本：v1.1
> 日期：2026-12-18
> covers：首页员工事项卡（AgentMatters）会话聚合口径修正（旧创建但区间内有更新或仍在运行的会话纳入当前时间范围卡片）；员工事项新增「查看全部」卡内展开全量会话任务列表（按最近活动倒序）

## 背景与现状

用户反馈会话 `ses_d88838771ffesYAJf4KTYwQ0U2`（标题「bitex-kyc 组件安全升级」，agent=lizhengkai_skill）创建于 2026-12-15 10:16，今天 15:56 仍有更新、今天 15:51 还拉起过子会话，但首页员工事项卡的 lizhengkai_skill 卡片里看不到它。切「近 7 天」才看得到。

只读探明的原因：

- `src/components/dashboard/AgentMatters.vue` 的 `aggregateByAgent(sessions, rangeDays, now)` 只按 `session.time.created >= start` 过滤；`time.created` 早于范围起点的会话一律丢弃，不看 `time.updated` 与会话是否运行中。
- 首页员工事项卡默认时间范围为「今日」（`rangeDays = 1`），所以 12-15 创建的会话被挡在「今日」卡片外。
- 目标会话当前不在 `session.active()` 返回的运行中映射里，outcome 为 `succeeded`，`time.updated` 为今天 15:56。

## 用户已确认的决策（2026-12-18）

- 采用「改聚合口径」方案：创建在区间外、但区间内有更新或仍在运行的会话，也纳入当前时间范围的员工事项卡。
- 上一轮口径修正与新增「查看全部」两项一起做。
- 「查看全部」采用卡内展开形式：在员工事项卡片区域内就地展开全量会话任务列表，按最近活动时间倒序。
- 只改首页员工事项卡 `AgentMatters.vue`；工作台页旧版员工简报 `BriefingCard.vue` 不动。

## 目标

- `aggregateByAgent` 的纳入条件由「仅 created 在区间内」改为「created 在区间内，或 updated 在区间内，或会话运行中」。
- 目标会话 `ses_d88838771ffesYAJf4KTYwQ0U2` 出现在首页员工事项卡 lizhengkai_skill 卡片的今日任务列表里，可点击打开会话抽屉管理。
- 旧会话被纳入后，卡内任务数、失败数、态势统计与同一口径一致。
- 员工事项头部新增「查看全部」按钮，点击后在员工事项区域内展开全部会话任务列表，跨全部员工、全部时间，按最近活动时间倒序；点击任一任务项打开现有会话抽屉。

## 非目标

- 不改工作台页 `src/components/workbench/BriefingCard.vue` 的聚合口径。
- 不改插件（plugin）、OpenCode 服务端接口、任务卡（taskboard）数据结构。
- 不改时间范围切换（今日 / 近 7 天）、卡片排序、卡内任务列表排序（执行中按 updated 倒序 + 已完成按 updated 取最近 4 条）、放大卡全量排序。
- 不新增手动收藏/白名单会话的入口。
- 「查看全部」不做服务端分页、搜索与筛选；列表数据量受一次拉取上限约束（见下文）。

## 聚合规则（字段校验规则）

`aggregateByAgent(sessions, rangeDays, now = Date.now(), runningMap = {})`：

- 第 4 参 `runningMap` 可选，缺省为空对象，旧调用保持兼容；形状同 `session.active()` 返回值 `{ [sessionID]: { type: 'running' } }`。
- 时间范围起点 `start` 算法不变：`startOfLocalDay(now) - (days - 1) * 86400000`；`rangeDays` 非正数按 1 处理。
- 单条会话的字段校验与纳入条件：
  1. `time.created` 必须是有限数值；缺失或非法数值的会话继续直接过滤（保持原规则）。
  2. 满足以下任一条件即纳入：
     - `time.created >= start`；
     - `time.updated` 是有限数值，且 `time.updated >= start`；
     - `runningMap[s.id]?.type === 'running'`。
  3. 组名规则不变：`session.agent` 为非空字符串则用原值，否则归入「未指派」。
- 组内排序不变：`sessions` 仍按 `time.created` 倒序。
- `latestTs / latestTitle` 仍按 `time.created` 计算，`lastActiveTs` 仍取组内 `max(time.updated ?? time.created)`。
- 调用点：`AgentMatters.vue` 的 `rangeGrouped` computed 改为 `aggregateByAgent(allSessions.value, rangeDays.value, Date.now(), usageStore.activeSessionMap)`，让运行中映射成为响应式依赖。

## 「查看全部」交互与数据设计

- 开关状态：`showAllSessions = ref(false)`；头部按钮「查看全部」点击切换为 true，展开态按钮文案变为「收起全部」，再次点击回到卡片态。
- 展开态布局：在 `.matter-card-root` 内、头部下方显示 `.all-sessions-panel`；同时隐藏态势行、项目筛选与 `.matter-grid` 卡片网格，避免当前时间范围控件与全量列表混淆；头部时间范围切换（今日 / 近 7 天）在展开态隐藏；「＋ 新建任务卡」与「刷新」保持可用。
- 数据范围：使用 `allSessions`，跨全部员工、全部时间，不受 `rangeDays`、`selectedProject` 限制；心跳刷新时列表随 `allSessions` 实时更新。
- 加载量：`loadData()` 的 `store.loadProjectSessions(props.directory, 200)` 改为 500（实测服务端接受 limit 500 且当前会话总数 298 条）；超过 500 条时的分页留作后续事项。
- 排序纯函数：普通 `<script>` 块导出 `allSessionsByActivity(sessions)`（零依赖、不抛错）：
  - 活动时间 `activityTs = time.updated` 为有限数值则取之，否则取有限的 `time.created`，都无效记 0；
  - 按活动时间倒序；活动时间相同按会话 id 字符串升序稳定兜底；
  - 不修改入参数组（先浅拷贝）。
- 列表项：每项复用 `.session-card` 视觉，展示会话标题、所属员工（`personaNameOf(agent) || agent || '未指派'`）、项目 tag（`projectNameOf` 非空才渲染）、状态 tag（复用 `taskTag`）、最近活动时间（列出 `formatTime(活动时间)`，并标注「最近活动」）；点击整项调用 `openSession(s)` 打开会话抽屉。列表为空时显示「暂无会话」。
- 列表区自身内部滚动，设最大高度约束，避免全量长列表把页面撑得过长。

## 接口规格

无接口变更（仅前端 session.list 的 limit 参数由 200 调整为 500）。本次只修改前端纯函数与组件交互。

## 落库期望与数据库设计

无落库变更、无数据库设计变更。会话列表仍来自 `session.list`，运行中映射仍来自 `session.active()`。

## 改动文件

- `src/components/dashboard/AgentMatters.vue`：`aggregateByAgent` 纳入条件与第 4 参 `runningMap`、调用点传入 `usageStore.activeSessionMap`、头部注释口径说明；新增「查看全部」按钮、展开态全量会话列表、`showAllSessions` 状态与 `allSessionsByActivity` 纯函数；`loadData()` limit 200 → 500。
- `scripts/verify-agentmatters-sfc.mjs`：新增纳入规则断言与「查看全部」断言。

## 验证与验收

- 运行 `node scripts/verify-agentmatters-sfc.mjs` 并全部 PASS。
- 新增断言：
  1. created 在今天、updated 与 created 一致 → 纳入（原有行为）。
  2. created 在 7 天外、updated 在今天 → 今日范围纳入，且计入所属 agent 组。
  3. created 与 updated 都在 7 天外、无 runningMap 命中 → 不纳入。
  4. created 与 updated 都在 7 天外、runningMap 命中 `{ type: 'running' }` → 纳入。
  5. created 在区间外、`time.updated` 缺失或非有限数、未运行 → 不纳入且不崩溃。
  6. 缺 `time.created` → 仍不纳入。
  7. 不传 `runningMap`（第 4 参缺省）时行为与旧版兼容。
- 「查看全部」断言：
  1. `allSessionsByActivity` 从普通 `<script>` 块导出且零 import。
  2. 排序：updated 新的排前；updated 缺失回退 created；两者均缺失/非有限排最后；不修改原数组。
  3. 模板含「查看全部」按钮、`.all-sessions-panel`、`v-for` 遍历 `allSessionsByActivity(allSessions)`、点击 `openSession(s)`、展开态隐藏卡片网格。
  4. `showAllSessions` 状态、切换函数与按钮文案「收起全部」存在；`loadProjectSessions(props.directory, 500)`。
- 运行 `node scripts/verify-dashboard-sfc.mjs` 与 `node scripts/verify-workbench-sfc.mjs` 确认不回归。
- 页面验收：打开首页员工事项卡「今日」视图，lizhengkai_skill 卡的任务列表出现「bitex-kyc 组件安全升级」，点击可打开会话抽屉；点击「查看全部」后展开全量会话列表并按最近活动倒序，点击任一任务项打开会话抽屉。

## 风险与边界

- 旧创建会话只要今天有更新就会进入今日卡片，今日任务总数会包含这些会话；这是用户确认的口径。
- 跨零点仍在运行但 updated 停在昨天的会话，依赖 `runningMap` 命中才能纳入；`activeSessionMap` 未命中时按 updated 口径判断。
- 目标会话当前 outcome 为 succeeded、不在运行中，本次靠 `time.updated` 在今天落入今日卡片。
