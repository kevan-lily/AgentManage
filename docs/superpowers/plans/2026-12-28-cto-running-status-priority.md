# 首席技术官运行中状态优先级修正 Implementation Plan

> 版本：v1.0（2026-12-28）
>
> **For agentic workers:** 按任务顺序执行。步骤使用 `- [x]` 标记完成。

**Goal:** 修正首席技术官仍在运行中时任务状态被最新已完成子会话覆盖为「已完成」的问题。

**Architecture:** 纯函数 `buildSessionGraph`、`buildTaskTimeline` 修正状态优先级与归一；`SessionGraphPage.vue` 任务卡片仅在根任务自身已完成时采用最新子会话状态。

**Tech Stack:** Vue 3 SFC、Vite、Node 直跑校验脚本。

**Spec:** `docs/superpowers/specs/2026-12-28-cto-running-status-priority-design.md`

## Global Constraints

- 全程简体中文注释与文案。
- 不新增后端接口、不落库、不改数据库。
- 不修改入参数组/对象。
- 验证入口：`node scripts/verify-session-graph.mjs`、`node scripts/verify-session-graph-sfc.mjs`、全量 `scripts/verify-*.mjs`、`npm run build`。

---

### Task 1: 修正图谱根节点状态优先级

**Files:**
- Modify: `src/utils/sessionGraph.js`
- Modify: `scripts/verify-session-graph.mjs`

- [x] `buildSessionGraph` 中 CTO 根节点 `displayStatus`：`root.status === 'completed'` 时才采用 `latestChildStatus || ctoStatus || status`；否则取 `ctoStatus || status`。
- [x] 更新断言：根会话运行中 + 最新子会话已完成 → `displayStatus === 'executing'`；补充根会话失败 + 子会话已完成 → `displayStatus === 'failed'`。
- [x] 运行 `node scripts/verify-session-graph.mjs` 通过。

### Task 2: 时间线状态归一为四态

**Files:**
- Modify: `src/utils/sessionGraph.js`
- Modify: `scripts/verify-session-graph.mjs`

- [x] `buildTaskTimeline` 条目 `status` 将 `executing`、`dispatching` 归入 `running`。
- [x] 补充断言：时间线执行中/下发任务执行中状态均输出 `running`。
- [x] 运行 `node scripts/verify-session-graph.mjs` 通过。

### Task 3: 修正任务卡片状态优先级

**Files:**
- Modify: `src/components/session/SessionGraphPage.vue`
- Modify: `scripts/verify-session-graph-sfc.mjs`

- [x] 任务卡片 `effStatus` 仅在 `t.status === 'completed'` 时取 `childStatus || t.status`；运行中/失败/等待时取 `t.status`。
- [x] `running` 判定包含 `executing`；`statusKey` 走 `statusKeyOfRoot(effStatus)`；运行中耗时按来源选取。
- [x] 当前查看任务不在列表时 `useChild = root.status === 'completed' && !!rootChildStatus`。
- [x] 更新 SFC 契约断言。
- [x] 运行 `node scripts/verify-session-graph-sfc.mjs` 通过。

### Task 4: 全量验证与文档归档

- [x] 运行全量 `scripts/verify-*.mjs`（既有 `verify-usage-agg.mjs`、`verify-usage-store.mjs` 环境性失败保持）。
- [x] 运行 `npm run build` 退出码 0。
- [x] 设计文档与计划文档复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] 写入当日工作日记与思维片段。
