# 任务列表项目标识 + 首页刷新分级 + 状态标识收敛 实现计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 员工事项任务列表标识项目名、岗位 tag 承载工作状态色（灰/绿/橙/红）、首页刷新分级（全局 45s、员工事项 3s/10s 动态、Git 日志 20s）。

**Architecture:** 三个 dashboard 组件各自小改，零接口零 store 结构变更；契约断言脚本（verify-*-sfc.mjs）红灯→绿灯先行，与项目既有 TDD 模式一致。

**Tech Stack:** Vue 3 script setup + Element Plus + @vue/compiler-sfc 契约校验脚本（node 直跑）。

**Spec:** docs/superpowers/specs/2026-12-17-agent-matters-project-tag-and-refresh-design.md

## Global Constraints

- 全程简体中文注释；禁止 git 写操作；禁止触碰 dev server（5173）与 opencode-server。
- 不改数据接口、不改 store 数据结构；`location.directory` 与 `session.tokens` 均为现成字段。
- 校验脚本断言沿用各脚本既有写法（正向 + 防回潮反向断言）。
- 数值一律照抄 spec：45s / 3000ms / 10000ms / 20000ms / 80_000 / 140_000。

## Review Focus

1. 会话无 `location.directory`（旧数据/全局会话）→ `projectNameOf` 返回 `''`，两处均 `v-if` 不渲染（Task 1 断言钉住）。
2. `tokens` 缺失或三项全 0 → `contextLevel=0`，岗位 tag 按工作中/空闲着色（Task 1 断言钉住）。
3. `activeSessionCount` 0→1→0 抖动 → watch 重设 interval 必须先 clearInterval，禁止叠加多个定时器（Task 1 断言钉住）。
4. 运行中会话不是最近会话 → 上下文口径「运行中优先，否则 time.updated 最新」（Task 1 断言钉住）。
5. **空闲 + 上下文超长 → 岗位 tag 仍为灰（橙/红仅 working 时判断，用户 2026-12-17 口径修正）**（Task 1 断言钉住）。
6. 20s 定时器撞上手动刷新进行中 → GitAdminLog 既有 refreshBusy 防重入兜底，无需新锁（Task 3 注释说明即可）。

---

### Task 1: AgentMatters.vue —— 项目标识 + 状态收敛 + 动态刷新

**Files:**
- Modify: `src/components/dashboard/AgentMatters.vue`（模板 + 普通 script 导出区 + setup 脚本 + 样式）
- Test: `scripts/verify-agentmatters-sfc.mjs`

**Interfaces:**
- Produces（普通 `<script>` 块导出，供校验脚本 import，沿用 `aggregateByAgent`/`isWorkingAgent`/`TOP_ADMIN` 惯例）:
  - `export const CONTEXT_WARN_TOKENS = 80_000`
  - `export const CONTEXT_DANGER_TOKENS = 140_000`
  - `export function projectNameOf(s)` → string：`s.location?.directory` 取末段非空 basename，无/空返回 `''`
  - `export function contextTokensOf(sessions)` → number：运行中会话（复用 `isSessionRunning`）优先，否则 `time?.updated` 最大者；取其 `tokens.input+output+reasoning` 累计；无 tokens 返回 0
- Produces（setup 内）:
  - `groupedWithStatus` 每项新增 `contextLevel: 0|1|2`（≥140K→2、≥80K→1、否则 0）与 `contextTokens: number`
  - `refreshIntervalMs` computed：`usageStore.activeSessionCount > 0 ? 3000 : 10000`
  - watch `refreshIntervalMs` → 清旧 interval 再 `setInterval(refreshSilent, 新值)`（不得叠加）；onMounted 启动改走同一路径，onUnmounted 清理沿用
- 删除：`REFRESH_MS` 常量、原固定 `setInterval(refreshSilent, REFRESH_MS)`、模板 status-dot/status-tag（约 690-693 行）及其全部样式（含深色模式段与呼吸动画残留）
- 保留不动：`AvatarIcon` 及其 `:working="g.working"` 绑定（头像动画是唯一保留的工作状态视觉，禁删）

**模板改动：**
- 岗位 tag（现 `el-tag size="small" type="info"`）：`:type` 映射——**空闲（`!g.working`）恒为 `'info'`（灰），橙/红仅在 working 时判断**；working 时 `contextLevel===2 → 'danger'`、`===1 → 'warning'`、否则 `'success'`；`:title` 显示状态原因（上下文档显示「上下文 X tokens」用现有 `formatTokenCount`，否则「工作中」/「空闲」）
- 放大态 detail-task 的 session-header：时间 span 前加 `<el-tag v-if="projectNameOf(s)" size="small" effect="plain" class="task-project-tag">{{ projectNameOf(s) }}</el-tag>`
- 收起态 matter-task-item：title span 后加 `<span v-if="projectNameOf(s)" class="matter-task-project">{{ projectNameOf(s) }}</span>`
- 样式新增：`.task-project-tag`（与时间间距 6px 内）；`.matter-task-project`（11px、#9ca3af、flex-shrink:0、max-width + ellipsis）

- [ ] **Step 1: 在 verify-agentmatters-sfc.mjs 追加断言（红灯）**：四个导出存在且阈值=80000/140000；projectNameOf basename 与空值语义（源码断言沿脚本既有写法）；contextTokensOf 运行中优先；groupedWithStatus 含 contextLevel/contextTokens；岗位 tag :type 断言：空闲恒 `'info'`（`!g.working` 分支先于 contextLevel）、working 下 2/1/0 → danger/warning/success；模板两处 `v-if="projectNameOf` 绑定；`refreshIntervalMs` 含 3000/10000 且 watch 清理；反向断言：源文件不再出现 `REFRESH_MS`、`status-dot`、`status-tag`
- [ ] **Step 2: 跑脚本确认新断言全 FAIL**：`node scripts/verify-agentmatters-sfc.mjs` → 退出码非 0，失败项恰为本步新增项
- [ ] **Step 3: 按 Interfaces 与模板改动实现**
- [ ] **Step 4: 跑脚本确认全 PASS**：`node scripts/verify-agentmatters-sfc.mjs` → 退出码 0
- [ ] **Step 5: 回报**：断言数（红→绿）、改动行号清单

### Task 2: Dashboard.vue —— 全局 45s + 剥离两卡

**Files:**
- Modify: `src/components/dashboard/Dashboard.vue`
- Test: `scripts/verify-dashboard-sfc.mjs`

**Interfaces:**
- Consumes: 无（独立文件）
- Produces: `startAutoRefresh` 倒计时 45；`refreshAllComponents` 不再调用 `briefingCardRef` 与 `gitLogRef`（员工事项 3s/10s、Git 日志 20s 自治，注释注明剥离原因与去向 Task 1/Task 3）

- [ ] **Step 1: verify-dashboard-sfc.mjs 追加断言（红灯）**：`countdown.value = 45` 与初值 45 存在；防回潮反向断言 `countdown.value = 30` / `ref(30)` 不再出现；`refreshAllComponents` 函数体内无 `briefingCardRef`、`gitLogRef`
- [ ] **Step 2: 跑脚本确认 FAIL**：`node scripts/verify-dashboard-sfc.mjs`
- [ ] **Step 3: 实现**（ref(30)→ref(45)、两处重置 30→45、删第 6/8 步调用、注释更新）
- [ ] **Step 4: 跑脚本确认 PASS**
- [ ] **Step 5: 回报**：断言数、改动行号

### Task 3: GitAdminLog.vue —— 20s 自治定时器

**Files:**
- Modify: `src/components/dashboard/GitAdminLog.vue`
- Test: `scripts/verify-gitadminlog-sfc.mjs`

**Interfaces:**
- Consumes: 既有 `refresh()`（refreshBusy 防重入已兜底 20s 定时与手动刷新并发，无需新锁）
- Produces: `const REFRESH_MS = 20000`；onMounted `setInterval(refresh, REFRESH_MS)` + onUnmounted 清理（现有首拉 `refresh()` 调用保持不动）

- [ ] **Step 1: verify-gitadminlog-sfc.mjs 追加断言（红灯）**：`REFRESH_MS = 20000` 存在；onMounted interval + onUnmounted clearInterval 成对；防回潮：无第二处 setInterval
- [ ] **Step 2: 跑脚本确认 FAIL**
- [ ] **Step 3: 实现**（vue import 补 onMounted/onUnmounted，如已有则复用）
- [ ] **Step 4: 跑脚本确认 PASS**
- [ ] **Step 5: 回报**：断言数、改动行号

### Task 4: 回归验证

**Files:**
- 无新改动，只跑验证

- [ ] **Step 1: 三脚本 + 全家桶回归**：`node scripts/verify-agentmatters-sfc.mjs && node scripts/verify-dashboard-sfc.mjs && node scripts/verify-gitadminlog-sfc.mjs` 全退出码 0；`npx vite build` 成功；既有 4 个失败脚本（agent-roles/avatars/usage 两项）不新增失败即可
- [ ] **Step 2: 回报**：各脚本退出码、build 耗时、与既有失败的 diff 确认

## 执行方式

Task 1 与 Task 2/3 文件零交集可并行；Task 1 内部两点（标识/刷新）同文件由同一实现者一次完成。全部完成后 Task 4 收尾。实现者：frontend_dev；git 写操作一律不做。
