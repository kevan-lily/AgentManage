# 首页员工事项卡片改造设计（2026-12-17）

## 背景与目标

首页「员工事项」（`src/components/dashboard/AgentMatters.vue`）当前为小卡片网格 + hover 浮层任务清单。本次改造目标：

1. 卡片加长并横向一行按比例排列，卡片内直接展示任务列表（正在执行的全部 + 已完成的最近 2 条，两种状态有明确视觉区分）。
2. 点击卡片弹出详细任务列表弹窗（替代 hover 浮层）。
3. 首席技术官（`lizhengkai_skill`，常量 `TOP_ADMIN`）卡片保持第一位，其余卡片按「工作状态 → 任务条数」实时排序。
4. 首席技术官卡片提示「需要用户拍板」的操作项。

范围约束：仅改首页员工事项模块，其余模块不动。

## 可行性结论（任务第 4 点）

**可行，已验证。** 依据：

- `@opencode/client` SDK 提供 `client.permission.request.list()` 端点，返回待审批请求列表 `data: Permission.Request[]`，每个请求含 `sessionID / action / resources / message / id`。
- SDK 事件总线存在 `permission.asked` / `permission.replied` 事件（本版不采用，见方案取舍）。
- 前端已有会话列表数据链（`loadProjectSessions`），session 自带 `agent` 字段，可建立 `sessionID → agent` 映射，从而判定哪些待审批请求属于首席技术官的会话。
- 回复审批也有现成端点 `permission.reply`（`once / always / reject`），本版只做「提示」，不做一键代批（避免误操作，列为后续可选项）。

## 口径定义（拍板）

- 「任务」= 一个会话（session），与现有组件口径一致。
- 「正在执行的任务」= `usageStore.activeSessionMap` 中存在该 session 的 running 记录，或 session 无 `outcome` 且 `time.updated` 距今 < 90 秒（复用现有 `isWorkingAgent` 判定口径）。两种判定取并集去重。
- 「已完成的任务」= `outcome` 有值（`succeeded / failed / interrupted`），按 `time.updated` 倒序取最近 2 条。
- 「按比例横向排列」= 卡片网格一行横排（flex 不换行），每卡 `flex: 1 1 0` 等分宽度、设最小宽度，容器 `overflow-x: auto` 兜底；卡内任务列表区固定高度、内部滚动。
- 排序 = `TOP_ADMIN` 置顶（不变）→ 工作中优先于空闲 → 任务数降序 → 最近活跃降序 → 名字升序兜底。
- 待拍板提示 = 首席技术官卡片显示橙色「待拍板 N」徽章 + warning 边框高亮；详细弹窗内待拍板任务置顶并带标识；轮询周期 10 秒，与现有静默心跳合并。

## 方案取舍

- 方案 A（采纳）：纯前端改造单组件 `AgentMatters.vue`，permission 用轮询拉取。理由：现有数据链已覆盖全部需求，不新增 plugin 接口，符合「复用既有接口」原则；轮询与现有 10 秒心跳节奏一致。
- 方案 B（否决）：plugin 端新增任务聚合 RPC。数据已齐全，另起炉灶无收益。
- 方案 C（否决）：SSE 事件订阅实时感知 `permission.asked`。前端当前无事件订阅机制，引入成本高，10 秒轮询已满足实时性要求。

## 改动点

只改 `src/components/dashboard/AgentMatters.vue`（含头注释同步）：

1. 布局：`.matter-grid` 一行横排等分 + 横向滚动兜底；卡片加高；删除 hover 浮层 `.matter-dropdown`。
2. 卡内任务列表：执行中全部 + 已完成最近 2 条；执行中用蓝色「执行中」tag + 呼吸点，完成/失败/中断沿用现有 `outcomeTag` 配色；空态显示「暂无任务」小字；列表项点击开 `SessionConversationDrawer`（复用 `openSession`）。
3. 点击卡片打开 `el-dialog` 详细任务弹窗：标题含员工名/岗位/状态；内容为该员工时间范围内全部任务，排序为待拍板任务优先（带橙色「需拍板」标识与文案）→ 执行中置顶 → 其余按时间倒序；任务项点击开对话抽屉。
4. 排序：`aggregateByAgent` 纯函数改为 `TOP_ADMIN` 置顶 → 工作中优先（复用 `isWorkingAgent`，函数加可选 `now` 参数便于测试）→ 任务数降序 → 最近活跃 → 名字。
5. 待拍板：新增 `pendingPermissions` ref，随 10 秒心跳调 `permission.request.list()`；`sessionID → agent` 映射自 `allSessions` 建立；计算首席技术官待拍板数；卡片徽章 + 边框高亮；接口异常静默降级（不影响主列表）。

## 验证要求

- `node scripts/verify-agentmatters-sfc.mjs` 通过（组件专用 SFC 校验）。
- `node scripts/verify-dashboard-sfc.mjs` 通过（Dashboard 引用方不受破坏）。
- 排序纯函数行为经校验脚本 import 验证（校验脚本可直接 import 普通 script 块导出）。
- 头注释同步更新为新结构文档。

## 遗留与后续可选项

- 一键批准/拒绝（`permission.reply`）未在本版实现，如需要可后续加在详细弹窗内。
- 「需要拍板」的口径目前只覆盖 permission 审批请求；如后续要覆盖表单类交互（`form.created` 事件），需另起设计。
