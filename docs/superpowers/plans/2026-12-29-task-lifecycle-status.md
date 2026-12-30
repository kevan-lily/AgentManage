# 任务卡生命周期状态与事件流实时更新 Implementation Plan

> 版本：v1.0（2026-12-29）
>
> **For agentic workers:** 按任务顺序执行。步骤使用 `- [x]` 标记完成。

**Goal:** 任务卡新增任务生命周期状态（待办 / 进行中 / 已完成 / 阻塞）并自动由关联会话真实执行事实推导，前端接入 OpenCode 服务端事件流实时刷新，全部关联会话成功自动标已完成。

**Architecture:** 插件 `taskboard.ts` 负责状态字段归一与新 RPC `taskboard.status` 读写落盘；前端纯函数 `taskStatus.js` 复用 `sessionStatusOf` 口径从会话列表 + 运行中映射推导卡状态；前端 `opencodeEventStream.js` 封装 SSE 事件流（握手校验、空闲看门狗、指数退避重连）；store `syncTaskStatuses` 做全量对账并按差异写盘；TaskBoard 挂载时启动事件流；TaskCard 展示状态徽章。

**Tech Stack:** Vue 3 SFC、Pinia store、OpenCode 插件（TypeScript + vitest）、Vite、校验脚本。

**Spec:** `docs/superpowers/specs/2026-12-29-task-lifecycle-status-design.md`

## Global Constraints

- 全程简体中文注释与文案。
- 不修改数据库；落盘仅 `taskboard.json` 新增字段，原子写沿用既有纪律。
- 不改既有 RPC 入参必填项，不破坏旧任务卡兼容（缺字段归一）。
- 验证入口：`cd plugin && npx vitest run`、`cd plugin && npx tsc --noEmit`、`node scripts/verify-task-status-sfc.mjs`、全量 `scripts/verify-*.mjs`、`npm run build`。

---

### Task 1: 插件任务状态字段与 RPC

**Files:**
- Modify: `plugin/src/services/taskboard.ts`
- Modify: `plugin/src/rpc.ts`
- Modify: `plugin/src/handlers.ts`
- Modify: `plugin/test/taskboard.test.ts`

- [x] `taskboard.ts` 新增 `TaskStatus`、`TaskStatusChange`、`TASK_STATUSES`、`TaskStatusError`、`updateTaskStatus`；`normalizeCard` 归一 `status` / `statusReason` / `statusHistory`（历史最多 100 条）。
- [x] `rpc.ts` 新增 `taskboard.status` 契约（输入 `id`、`status` 必传；`reason`、`by` 可选；错误码 `task_status_invalid`、`task_not_found`）；`taskboard.list` 输出类型补三字段说明。
- [x] `handlers.ts` 注册 `taskboard.status` 并把 `TaskStatusError` 转 `ctx.error`。
- [x] `taskboard.test.ts` 补齐归一、更新、幂等、截断、错误码用例。

### Task 2: 前端状态推导纯函数与事件流模块

**Files:**
- Add: `src/utils/taskStatus.js`
- Add: `src/utils/opencodeEventStream.js`

- [x] `taskStatus.js`：`TASK_STATUS` 元数据、`isValidTaskStatus`、`collectTaskSessions`、`deriveTaskStatus`、`planTaskStatusUpdates`。
- [x] `opencodeEventStream.js`：`TASK_EVENT_TYPES`、`createEventStream`（握手校验 `server.connected`、空闲看门狗 45 秒、指数退避重连 1 秒到 30 秒、连接成功回调对账、事件回调、stop 清理）。

### Task 3: store、client 与组件接入

**Files:**
- Modify: `src/api/client.js`
- Modify: `src/stores/opencode.js`
- Modify: `src/components/workbench/TaskCard.vue`
- Modify: `src/components/workbench/TaskBoard.vue`

- [x] `client.js` 新增 `taskboardStatus`。
- [x] `opencode.js` 新增 `syncTaskStatuses`、`scheduleTaskStatusSync`、`startTaskEventStream`、`stopTaskEventStream` 并导出；对账防重入 + 300ms 合并；只对有差异项调 `taskboard.status`。
- [x] `TaskCard.vue` 摘要行加状态徽章（四态配色，title 含阻塞原因与最近变更时间），批量明细区加状态行。
- [x] `TaskBoard.vue` 挂载加载任务卡后启动事件流并做初始对账，卸载停止事件流。

### Task 4: 校验、接口文档与实测

**Files:**
- Add: `scripts/verify-task-status-sfc.mjs`
- Modify: `/Users/lizhengkai/Desktop/HttpFile/amui-insight-graph.http`

- [x] 校验脚本覆盖状态推导全分支、对账差异、事件流握手与重连、插件与前端契约、组件编译。
- [x] `.http` 文档追加 `taskboard.status` 请求示例与错误码说明。
- [x] 跑插件 vitest、tsc、校验脚本、全量 verify、build。
- [x] 运行中服务实测：事件流首事件实测已有（17ms），调 `taskboard.status` 验证幂等或状态更新，浏览器工作台看徽章。

### Task 5: 文档与记录

- [x] spec / plan 复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] 追加 `~/.config/opencode/amui/notes/2026-12-29.md` 日记；`insight.sh` 记思维片段。
- [x] 未授权 git_admin 时说明改动未提交。
