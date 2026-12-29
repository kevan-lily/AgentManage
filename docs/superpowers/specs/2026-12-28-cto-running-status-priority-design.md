# 首席技术官运行中状态优先级修正设计

> 需求编号：REQ-2026-12-28-CTO-RUNNING-STATUS
> 规格编号：SPEC-2026-12-28-CTO-RUNNING-STATUS
> 版本：v1.0
> 日期：2026-12-28
> covers：工作台会话关系图（SessionGraphPage.vue / SessionGraphCanvas.vue / SessionGraphNode.vue）与图谱纯函数（src/utils/sessionGraph.js）中的首席技术官根节点状态展示：修正「首席技术官仍在思考中（根会话运行中），状态却显示已完成」的错误；根会话自身运行中/失败/等待时以根会话自身状态为准，仅根会话自身已完成时才按最新子会话状态展示；时间线节点 executing、dispatching 统一归入 running 样式与动效口径；不新增后端接口、不落库、不改数据库结构

## 背景与问题

用户反馈：工作台里首席技术官岗位 agent 仍在思考中，任务状态已经显示「已完成」。

根因：2026-12-25 新增「首席技术官根节点展示状态按最新子会话状态显示」规则，`buildSessionGraph` 中 `displayStatus = latestChildStatus || ctoStatus || status`，`SessionGraphPage.vue` 任务卡片以 `effStatus = childStatus || t.status` 取最新子会话状态。当根会话自身仍在运行（`activeMap` 命中 running，`ctoStatus = executing`）而最新子会话已完成（completed）时，展示状态被覆盖为 completed，节点卡片、任务卡片与时间线均显示「已完成」。

## 状态口径与规则

| 根会话自身状态 | 最新子会话状态 | 修正后展示状态 | 说明 |
|----------------|----------------|----------------|------|
| running | completed | executing（执行中） | 根会话仍在思考/执行，不得显示已完成 |
| running | running | executing（执行中） | 根会话自身运行优先 |
| completed | running | running（运行中） | 根会话已完成，按最新子会话状态展示（沿用 2026-12-25 规则） |
| completed | completed | completed（已完成） | 根会话与最新子会话均完成 |
| completed | 无子会话 | ctoStatus（复合状态） | 回退复合状态 |
| failed | completed | failed（失败） | 根会话失败不被子会话覆盖 |
| waiting | 任意 | waiting（等待中） | 根会话等待不被子会话覆盖 |

时间线（`buildTaskTimeline`）仅支持四态样式与运行中动效/气泡：`executing`、`dispatching` 统一归入 `running`。

## 接口规格

无新增或变更 HTTP/RPC 接口。涉及内部纯函数与组件计算属性：

- `buildSessionGraph(input)`（src/utils/sessionGraph.js）
  - 入参：`{ root, children, activeMap, now }`，与既有定义一致。
  - 输出根节点新增或修正字段：`ctoStatus`、`latestChildStatus`、`displayStatus`。
  - `displayStatus` 规则：`root.status === 'completed'` 时取 `latestChildStatus || ctoStatus || status`；否则取 `ctoStatus || status`。
- `buildTaskTimeline(children, opts)`（src/utils/sessionGraph.js）
  - 条目 `status` 取值归一为 `running | completed | failed | waiting`；`executing`、`dispatching` 归入 `running`。
- `taskOptions`（src/components/session/SessionGraphPage.vue 计算属性）
  - 任务条目字段：`{ id, title, agent, running, hasLatestChild, statusKey, statusLabel, timeText, activityAt, directory, projectName, roleKey, roleLabel, metaText }`。
  - `effStatus` 规则：`t.status === 'completed'` 时取 `childStatus || t.status`；否则取 `t.status`。
  - `running` 为 `effStatus === 'running' || effStatus === 'executing'`；`statusKey` 经 `statusKeyOfRoot(effStatus)` 映射（executing/dispatching → running）。
  - 当前查看任务不在列表时，`useChild = root.status === 'completed' && !!rootChildStatus`。

## 字段校验规则

- `sessionStatusOf` 保持既有优先级：运行中映射 > outcome > 时间兜底 > 等待中；非法入参返回 `waiting`。
- 非首席技术官根节点不写 `ctoStatus` 与 `displayStatus`。
- `displayStatus` 仅可为 `GRAPH_STATUS` 已定义状态；缺失回退 `root.status`。
- `buildTaskTimeline` 条目 `status` 非法值回退 `waiting`。
- 任务卡片 `statusKey` 仅允许 `running`、`completed`、`failed`、`waiting`；`statusLabel` 运行中固定为「执行中」，其余取 `GRAPH_STATUS[status].label`。
- 纯函数不得修改入参数组/对象。

## 落库期望与数据库设计

无落库、无数据库表结构变更、无 SQL 执行。状态仅在浏览器端由只读接口数据实时计算展示。

## 影响文件

- `src/utils/sessionGraph.js`
- `src/components/session/SessionGraphPage.vue`
- `scripts/verify-session-graph.mjs`
- `scripts/verify-session-graph-sfc.mjs`
