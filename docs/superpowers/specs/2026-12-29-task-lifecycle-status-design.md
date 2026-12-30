# 任务卡生命周期状态与事件流实时更新设计

> 需求编号：REQ-2026-12-29-TASK-LIFECYCLE-STATUS
> 规格编号：SPEC-2026-12-29-TASK-LIFECYCLE-STATUS
> 版本：v1.0
> 日期：2026-12-29
> covers：任务卡（组队任务栏）新增任务生命周期状态（待办 / 进行中 / 已完成 / 阻塞）并落盘 taskboard.json；任务状态由关联会话（根会话 + parentID 子会话）的真实执行事实自动推导，全部关联会话成功即自动标已完成；新增 RPC taskboard.status 由前端对账时更新状态并追加状态历史；前端接入 OpenCode 服务端事件流 GET /api/event（SSE）按会话执行事件节流触发全量对账，断线自动重连并重连后全量对账；TaskCard 摘要行展示状态徽章与阻塞原因；不改数据库结构

## 背景与目标

用户确认三点：任务卡状态允许关联会话全部成功就自动标已完成；实时更新直接上服务端事件流；先提交现有代码到本地仓库后开始研发。

现状：任务卡（`TaskCard`）只有标题、描述、队长、队员、目录、会话列表与附件，没有状态字段；工作台关系图页的四态（运行中 / 已完成 / 失败 / 等待）是会话级状态推导（`sessionGraph.js` 的 `sessionStatusOf`）。服务端提供真实会话事实：`session.list` 返回 `SessionInfo`（含 `outcome: succeeded | failed | interrupted`、`time.busy`、`time.idle`、`parentID`），`session.active` 返回运行中映射；事件流 `GET /api/event?types=...`（SSE）首事件固定为 `server.connected`，后续推送 `session.execution.started / succeeded / failed / interrupted`、`session.status`、`session.idle`、`session.created`、`session.deleted` 等事件（已实测首事件 17ms 内到达）。

目标：

1. 任务卡新增 `status`（`todo` / `doing` / `done` / `blocked`）、`statusReason`、`statusHistory` 字段，落盘 `taskboard.json`。
2. 状态由纯函数从关联会话的真实事实自动推导：无会话 → 待办；任一关联会话运行中 → 进行中；全部关联会话已完成（`succeeded`）→ 已完成；任一关联会话失败或被中断 → 阻塞；其余（等待首包、等待确认）→ 进行中。
3. 前端工作台挂载时启动事件流；相关事件到达后节流 300ms 做一次全量对账，与卡上状态有差异才调用 `taskboard.status` 写盘；事件流断线按指数退避重连，重连成功后做一次全量对账。
4. TaskCard 摘要行显示状态徽章（四态配色），阻塞时展示原因；批量模式明细区展示状态行。

```mermaid
stateDiagram-v2
  [*] --> 待办: 新建任务卡（无关联会话）
  待办 --> 进行中: 关联会话出现运行中或等待
  进行中 --> 已完成: 全部关联会话 succeeded
  进行中 --> 阻塞: 任一关联会话 failed 或 interrupted
  阻塞 --> 进行中: 重新发起会话后出现运行中
  已完成 --> 进行中: 再次发起会话出现运行中
```

## 接口规格

新增 1 个插件 RPC `taskboard.status`；复用既有 OpenCode 服务端事件流 `GET /api/event`（前端首次接入）。既有 RPC `taskboard.list` / `taskboard.save` 返回结构向后兼容，仅任务卡对象增加三个字段。

| 接口 | 方向 | 变更 |
|-----------|------|------|
| RPC `taskboard.list` | 插件 → 前端 | 返回的每张卡补齐 `status`、`statusReason`、`statusHistory`（旧文件缺字段归一为 `todo` / `""` / `[]`） |
| RPC `taskboard.save` | 前端 → 插件 | 不变：不传状态字段时保留卡上既有状态与历史 |
| RPC `taskboard.status`（新增） | 前端 → 插件 | 入参 `{ id, status, reason?, by? }`；出参 `{ card }`（更新后的完整任务卡） |
| `GET /api/event?types=...`（既有服务端接口） | 服务端 → 前端（SSE） | 前端订阅 8 类会话事件；首事件 `server.connected` 握手校验；空闲 45 秒判停滞重连 |

`taskboard.status` 契约细节：

- 入参：`id` 必填字符串；`status` 必填字符串（`todo` / `doing` / `done` / `blocked`）；`reason` 可选字符串（阻塞原因，缺省空串）；`by` 可选 `auto` / `user`（缺省 `auto`）。
- 出参：`{ card }`，`card.status`、`card.statusReason`、`card.statusHistory` 为落盘终态。
- 业务错误（rpc 契约 `errors` 已声明，前端拿到中文 message）：
  - `task_status_invalid`：状态枚举非法、`by` 非法、`reason` 非字符串、任务卡 id 为空；
  - `task_not_found`：任务卡不存在。

事件流订阅事件类型（`TASK_EVENT_TYPES`）：`session.created`、`session.deleted`、`session.execution.started`、`session.execution.succeeded`、`session.execution.failed`、`session.execution.interrupted`、`session.status`、`session.idle`。不订阅流式增量事件（`session.step.streamed`、`session.text.delta` 等），避免事件风暴。

## 字段校验规则

- `status` 枚举：`todo`（待办）、`doing`（进行中）、`done`（已完成）、`blocked`（阻塞）。插件侧 `normalizeCard` 归一：旧卡缺字段或非法值 → `todo`。
- `statusReason`：字符串，非法或缺失归一为 `""`。
- `statusHistory`：数组，逐条校验 `from` / `to` 为合法状态、`at` 为有限数字、`by` 为 `auto` 或 `user`、`reason` 为字符串；非法条目丢弃。最多保留最近 100 条（超出裁掉最旧）。
- `updateTaskStatus` 行为：
  - 目标状态与卡上当前状态不同：更新 `status`、`statusReason`、`updatedAt`，追加历史 `{ from, to, at, by, reason }`；
  - 目标状态与当前相同但 `reason` 不同：只更新 `statusReason` 与 `updatedAt`，不追加历史；
  - 状态与原因都相同：幂等返回卡，不写盘。
- 状态推导纯函数（`src/utils/taskStatus.js`）：
  - 关联会话集合 = 卡上 `sessions[].sessionID` 对应会话 + 全量会话列表中 `parentID` 递归挂接的子孙会话；
  - 卡无关联会话 → `todo`，原因空串；
  - 卡有关联会话但全量列表中一条都查不到（会话被删或超出拉取范围）→ 返回无法判定，保持卡上现状不写盘；
  - 逐会话用 `sessionStatusOf(session, activeMap)` 判四态：任一运行中 → `doing`；任一失败（failed / interrupted）→ `blocked`（原因取失败会话标题，最多列 3 个）；全部已完成 → `done`；其余等待态 → `doing`。
  - 对账仅当推导结果与卡上 `status` / `statusReason` 有差异才生成更新项。
- 事件流连接规则：
  - 首事件必须是 `server.connected`，否则断开并按指数退避重连（1 秒起，翻倍，上限 30 秒）；
  - 任意字节活动重置 45 秒空闲看门狗；看门狗超时主动中止连接并重连；
  - 连接成功（含重连成功）回调一次全量对账；
  - 事件到达只置节流标记（300ms 合并），到期执行全量对账；
  - 停止后不再重连、不再回调。

## 落库期望

- 落盘文件：`~/.config/opencode/amui/taskboard/taskboard.json`（既有文件，`version: 1`）。
- 任务卡新增字段：`status`、`statusReason`、`statusHistory`。旧任务卡首次读取归一补齐（不主动批量改写磁盘，只有状态实际变化时由 `taskboard.status` 原子写回）。
- `taskboard.save` 保存编辑表单时不传状态字段，服务层保留卡上既有状态与历史，不丢数据。
- 状态历史条目结构：`{ from, to, at, by, reason }`（`at` 毫秒时间戳；`by` 为 `auto` / `user`；`reason` 可为空串）。
- 写盘纪律沿用 `taskboard.ts`：原子写（tmp + rename）；损坏文件写前先留 `.bak-<时间戳>`；路径防穿越校验不变。
- 事件流状态不落盘，仅进程内连接管理。

## 数据库设计

无数据库变更：不建表、不改表结构、不执行 SQL。任务状态存储在本机 `taskboard.json` 文件。

## 验证

- 插件单测 `plugin/test/taskboard.test.ts`：状态归一（旧卡默认 todo、非法值回落、非法历史条目丢弃）、状态更新（追加历史、同状态幂等、原因更新、历史截断 100、非法状态与卡不存在抛错）、RPC handler 错误码透传。
- 前端校验脚本 `scripts/verify-task-status-sfc.mjs`：
  - `deriveTaskStatus` 各分支实例（无会话、运行中、全部成功、失败阻断、中断阻断、等待态、子会话递归、会话查不到返回 null）；
  - `planTaskStatusUpdates` 只返回有差异项；
  - 事件流模块假客户端测试（首事件握手、事件回调、重连、停止）；
  - 插件与前端契约断言（rpc、handler、store、client、组件编译、TaskCard 徽章渲染）；
  - 全量 `scripts/verify-*.mjs`、`plugin` 全量 vitest、`tsc --noEmit`、`npm run build`。
- 运行中服务实测：Node 调 `taskboard.status`（临时构造并清理测试卡或对既有卡验证幂等）；浏览器工作台观察任务卡状态徽章与事件流连接。
