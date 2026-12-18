# 员工事项旧会话纳入 + 查看全部 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 首页员工事项卡把「创建在区间外、但区间内有更新或仍在运行」的会话纳入当前时间范围卡片，并新增「查看全部」卡内展开全量会话任务列表（按最近活动倒序）。

**Architecture:** 只改 `src/components/dashboard/AgentMatters.vue` 与其校验脚本 `scripts/verify-agentmatters-sfc.mjs`。聚合纯函数 `aggregateByAgent` 增加纳入条件与可选第 4 参 `runningMap`；组件新增 `showAllSessions` 状态、`allSessionsByActivity` / `activityTsOf` 纯函数与展开态列表；`loadData()` 的 `session.list` 上限由 200 调为 500。无接口、插件、数据库变更。

**Tech Stack:** Vue 3 script setup + Element Plus + @vue/compiler-sfc 校验脚本（`node scripts/verify-agentmatters-sfc.mjs`，无 vitest）。

**Spec:** `docs/superpowers/specs/2026-12-18-agent-matters-active-session-design.md`（v1.1，已获用户批准）。

## Global Constraints

- 全程简体中文：注释、UI 文案、断言文案一律简体中文。
- 接口数据一律 Vue 插值 `{{ }}` 渲染；禁止新增 `v-html`。
- 普通 `<script>` 块必须零依赖（禁止任何 `import`），因为校验脚本把它写入临时 mjs 直接 import。
- 只允许修改 `src/components/dashboard/AgentMatters.vue` 与 `scripts/verify-agentmatters-sfc.mjs`；工作台 `BriefingCard.vue`、插件、`Dashboard.vue` 不动。
- 禁止任何 git 写操作（commit/tag/push 等交给 git_admin）；禁止重启 dev server（5173）与 opencode-server。
- 保留既有契约：`defineExpose({ refresh })`、`aggregateByAgent(sessions, rangeDays, now = Date.now())` 旧三参调用行为兼容、`refreshIntervalMs` 动态心跳、`SessionConversationDrawer` 用法不变。
- 深色模式 / `prefers-reduced-motion` 既有样式约束不破坏。

## Review Focus

1. `runningMap` 为空/未传/null 时 `aggregateByAgent` 不崩溃，旧调用行为兼容。
2. `time.updated` 缺失、null、NaN、Infinity 时纳入判定与 `allSessionsByActivity` 排序都不崩溃，不把无效时间当 0 参与倒序导致意外置顶。
3. `time.created` 缺失或非法时仍被过滤，不因新增「updated/running」条件而混入。
4. 展开态「查看全部」点击条目不触发卡片放大（`openSession` 是 stopPropagation 还是普通 click 需确认列表不在卡片内），且 `allSessionsByActivity(allSessions)` 不修改原数组、心跳刷新时列表实时更新。
5. 时间范围切换 / 项目筛选在展开态的行为与 spec 一致：展开态隐藏，收起后恢复原筛选状态。

---

### Task 1: `aggregateByAgent` 纳入「区间内有更新或仍在运行」的会话

**Files:**
- Modify: `src/components/dashboard/AgentMatters.vue`: 顶部注释约 1-35 行；`aggregateByAgent` 约 65-107 行；`rangeGrouped` computed 约 248 行
- Test: `scripts/verify-agentmatters-sfc.mjs`: 约 120-190 行（3c 后追加）

**Interfaces:**
- Consumes: 现有 `aggregateByAgent(sessions, rangeDays, now = Date.now())` 的返回结构与排序、`UNASSIGNED` / `TOP_ADMIN` / `startOfLocalDay`。
- Produces: `aggregateByAgent(sessions, rangeDays, now = Date.now(), runningMap = {})`；`runningMap` 形状 `{ [sessionID]: { type: 'running' } }`；`AgentMatters.vue` 的 `rangeGrouped` 传入 `usageStore.activeSessionMap`。

- [ ] **Step 1: 在校验脚本写失败断言**

在 `scripts/verify-agentmatters-sfc.mjs` 的 3c 断言段后追加新断言（复用已有 `mk` 构造器 / `startMs` / `now` / `DAY`）：

```js
// 3c-1. 旧创建但今日有更新的会话纳入今日范围（2026-12-18）
const mkWithUpdated = (id, agent, created, updated, extra = {}) => ({
  id, title: `t-${id}`, agent, time: { created, updated }, ...extra
})
const oldCreated = startMs - 3 * DAY + 3600_000 // 3 天前创建
const updatedToday = startMs + 3600_000          // 今日 1 点更新
const oldUpdated = startMs - 3 * DAY + 3600_000  // 3 天前更新
const todayWithOldCreated = aggregateByAgent([
  mkWithUpdated('u1', 'agentOld', oldCreated, updatedToday, { outcome: 'succeeded' })
], 1)
assert(todayWithOldCreated.length === 1 && todayWithOldCreated[0].count === 1
  && todayWithOldCreated[0].sessions[0].id === 'u1',
  'created 在今日外、updated 在今日内 → 纳入今日范围')
// 3c-2. created 与 updated 都在今日外 → 不纳入；运行中命中 runningMap → 纳入
const bothOld = [mkWithUpdated('u2', 'agentOld', oldCreated, oldUpdated)]
assert(aggregateByAgent(bothOld, 1).length === 0, 'created/updated 都在今日外且未运行 → 不纳入')
const runningMap = { u2: { type: 'running' } }
const withRunning = aggregateByAgent(bothOld, 1, Date.now(), runningMap)
assert(withRunning.length === 1 && withRunning[0].count === 1, 'created/updated 都在今日外但 runningMap 命中 → 纳入')
assert(aggregateByAgent(bothOld, 1, Date.now(), { u2: { type: 'idle' } }).length === 0, 'runningMap 非 running 类型 → 不纳入')
// 3c-3. updated 缺失/非有限数且未运行 → 不纳入；缺 created 仍过滤
const oldNoUpdated = { id: 'u3', title: 't-u3', agent: 'agentOld', time: { created: oldCreated } }
const oldNaNUpdated = mkWithUpdated('u4', 'agentOld', oldCreated, NaN)
assert(aggregateByAgent([oldNoUpdated, oldNaNUpdated], 1).length === 0,
  '旧创建且 updated 缺失/非法、未运行 → 不纳入')
assert(aggregateByAgent([{ id: 'u5', agent: 'agentOld', time: { updated: updatedToday } }], 1).length === 0,
  '缺 time.created 的会话仍被过滤（即使 updated 在今日内）')
// 3c-4. 不传 runningMap（三参旧调用）行为兼容
assert(aggregateByAgent(bothOld, 1, Date.now()).length === 0, '不传 runningMap 时旧三参调用兼容')
```

- [ ] **Step 2: 运行校验脚本确认新断言失败**

Run: `node scripts/verify-agentmatters-sfc.mjs`
Expected: FAIL（旧实现只按 created 过滤，`created 在今日外、updated 在今日内 → 纳入今日范围` 等新断言失败）。

- [ ] **Step 3: 实现 `aggregateByAgent` 新纳入条件与调用点**

`src/components/dashboard/AgentMatters.vue` 中：

1. 函数签名改为 `export function aggregateByAgent(sessions, rangeDays, now = Date.now(), runningMap = {})`。
2. 过滤段替换为：
   - `created` 非有限数值时 `continue`（保持原规则）；
   - `updated` 为有限数值且 `updated >= start` 时纳入；
   - `runningMap?.[s?.id]?.type === 'running'` 时纳入；
   - 否则 `created < start` 时 `continue`。
3. 头部注释更新：说明纳入条件「created 在区间内，或 updated 在区间内，或 runningMap 命中运行中」，并把「缺 time.created 的会话直接过滤」口径同步。
4. `rangeGrouped` computed 改为 `aggregateByAgent(allSessions.value, rangeDays.value, Date.now(), usageStore.activeSessionMap)`。

- [ ] **Step 4: 运行校验脚本确认全部 PASS**

Run: `node scripts/verify-agentmatters-sfc.mjs`
Expected: 全部 PASS，0 FAIL。

- [ ] **Step 5: 提交**

无需自行提交；报告改动文件，由 git_admin 统一提交（`src/components/dashboard/AgentMatters.vue` + `scripts/verify-agentmatters-sfc.mjs`）。

---

### Task 2: 员工事项新增「查看全部」卡内展开全量会话列表

**Files:**
- Modify: `src/components/dashboard/AgentMatters.vue`: 普通 script 块（`aggregateByAgent` 附近追加 `activityTsOf` / `allSessionsByActivity`）；setup（`loadData()` 约 559-560 行、新增 `showAllSessions` ref）；模板（头部 `.header-actions` 约 723 行、时间范围控件约 717-721 行、`stats-row` / `matter-grid` 约 745-985 行）；样式 `<style scoped>` 内新增面板样式
- Test: `scripts/verify-agentmatters-sfc.mjs`（setup 断言段约 320 行附近、模板断言段约 329 行附近、导出断言段）

**Interfaces:**
- Consumes: 结构同 `sessions` 数组、`projectNameOf`、`personaNameOf`、`taskTag`、`openSession`、`formatTime`、`allSessions`、`props.directory`、`store.loadProjectSessions`。
- Produces: 纯函数 `activityTsOf(session) → number` 与 `allSessionsByActivity(sessions) → Array`（普通 `<script>` 块导出）；组件状态 `showAllSessions`（默认 `false`）；模板类名 `.all-sessions-panel` / `.all-sessions-list` / `.all-session-item`。

- [ ] **Step 1: 在校验脚本写失败断言**

在 `scripts/verify-agentmatters-sfc.mjs` 追加：

1. 纯函数导出与行为断言（在 `mod` 已导入后、其他纯函数断言附近）：
   - `typeof mod.activityTsOf === 'function'` 与 `typeof mod.allSessionsByActivity === 'function'`；
   - updated 新的排前：`[{id:'a', time:{created:1000, updated:500}} , {id:'b', time:{created:900, updated:900}}]` → 顺序 `b, a`（**待实现的纯函数契约：`activityTsOf` 优先取有效 `time.updated`，非有限数回退有效 `time.created`，都无效返回 `0`；`allSessionsByActivity` 浅拷贝后按活动时间倒序，相同按 `String(id)` 升序，缺时间排最后**）；
   - updated 缺失回退 created；
   - updated 为 NaN / Infinity 时回退 created；
   - 两者都缺失的会话排最后；
   - 不修改入参数组（断言调用后原数组顺序未变）；
   - 空数组/undefined 返回 `[]` 不抛错。
2. setup 源码断言：
   - `/const\s+showAllSessions\s*=\s*ref\(false\)/`；
   - `/loadProjectSessions\(props\.directory,\s*500\)/`；
   - 不再出现 `loadProjectSessions(props.directory, 200)`。
3. 模板断言：
   - 含 `查看全部` 与 `收起全部` 文案，且有按钮绑定切换 `showAllSessions`；
   - 含 `class="all-sessions-panel"`、`v-for="s in allSessionsByActivity(allSessions)"`、点击调用 `openSession(s)`；
   - 含「按最近活动倒序」文案；
   - 展开态隐藏卡片网格：`v-if="!showAllSessions"` 作用于 `stats-row` / `matter-grid` 所在容器，且 `v-else` 面板存在（按实现用正则断言 `showAllSessions` 在模板出现且与 `.all-sessions-panel` 同段 `v-else`）。

（以实际实现的类名/结构为准，断言名称使用简体中文。）

- [ ] **Step 2: 运行校验脚本确认新断言失败**

Run: `node scripts/verify-agentmatters-sfc.mjs`
Expected: FAIL（`activityTsOf` / `allSessionsByActivity` 未定义、模板缺「查看全部」等）。

- [ ] **Step 3: 实现纯函数、状态、模板与样式**

`src/components/dashboard/AgentMatters.vue` 中：

1. 普通 `<script>` 块追加导出 `activityTsOf(s)` 与 `allSessionsByActivity(sessions)`（零 import，规则见 Interfaces）。
2. setup 新增 `const showAllSessions = ref(false)`；`loadData()` 改为 `store.loadProjectSessions(props.directory, 500)`。
3. 头部 `.header-actions` 增加「查看全部」按钮：点击切换 `showAllSessions`；文案 `showAllSessions ? '收起全部' : '查看全部'`。
4. 模板：用 `<template v-if="!showAllSessions">` 包裹现有 `stats-row` 与 `matter-grid`（保留空态分支不变）；`v-else` 渲染 `.all-sessions-panel`：
   - 面板头：「全部会话任务」 + 「N 条 · 按最近活动倒序」；
   - 空列表显示 `el-empty`（description「暂无会话」，`:image-size="60"`）；
   - `.all-sessions-list` 内 `v-for="s in allSessionsByActivity(allSessions)"`，每项 `.session-card.all-session-item` 点击 `openSession(s)`，展示会话标题、员工（`personaNameOf(s.agent) || s.agent || '未指派'`）、项目 tag（`projectNameOf(s)` 非空）、状态 tag（复用 `taskTag(s)`，含 running 点）、最近活动时间（`最近活动 {{ formatTime(activityTsOf(s)) }}`）。
   - 时间范围 `el-radio-group` 在 `showAllSessions` 为 true 时隐藏（沿用现有 `header-left` 结构）；项目筛选与态势行已随卡片态模板隐藏。
5. 样式：新增 `.all-sessions-panel` / `.all-sessions-head` / `.all-sessions-title` / `.all-sessions-meta` / `.all-sessions-list`（最大高度约 60vh、`overflow-y:auto`）/ `.all-session-item` 相关样式；深色模式媒体块补齐面板配色（与 `.matter-card` 同色系）。

- [ ] **Step 4: 运行校验脚本与回归校验**

Run: `node scripts/verify-agentmatters-sfc.mjs && node scripts/verify-dashboard-sfc.mjs && node scripts/verify-workbench-sfc.mjs`
Expected: 全部 PASS，0 FAIL。

- [ ] **Step 5: 提交**

无需自行提交；报告改动文件，由 git_admin 统一提交。
