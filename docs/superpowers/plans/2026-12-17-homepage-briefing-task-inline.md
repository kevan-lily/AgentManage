# 首页员工简报任务直出 + 思维片段上移 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 首页思维片段挪到员工简报上方；员工简报改为一行一员工区块、任务清单直出（去掉明细抽屉二级操作），附队长徽章与双层限高滚动。

**Architecture:** 纯前端改动。Dashboard.vue 仅交换两个 row 的模板顺序；BriefingCard.vue 布局重构但数据链（aggregateByAgent / isWorkingAgent / 10 秒心跳 / refresh）不动；verify-briefing-sfc.mjs 按 TDD 先行改契约（新断言先 FAIL，重构后 PASS）。

**Tech Stack:** Vue 3 `<script setup>` + Element Plus（el-tag / el-radio-group / el-empty）、@vue/compiler-sfc 校验脚本（node scripts/verify-*.mjs，本项目无 vitest）。

**Spec:** docs/superpowers/specs/2026-12-17-homepage-briefing-task-inline-design.md（含已定决策记录，执行者须与计划同读）

## Global Constraints

- 全程简体中文：注释、UI 文案（含断言文案）一律简体中文。
- 不重启 dev server（5173 端口）与 opencode-server；组件改动靠 HMR 与校验脚本验证。
- 数据链不动：`aggregateByAgent`、`isWorkingAgent`、`UNASSIGNED`、`refresh`/`defineExpose`、`REFRESH_MS=10000` 心跳保持原样。
- 禁止 git 写操作（commit 由 git_admin 按用户要求另行执行，本计划无 commit 步骤）。
- 保留既有契约：`SessionConversationDrawer` 点任务卡看对话、`SessionMessagesDialog` 防回潮、深色模式 `prefers-color-scheme: dark` 全覆盖、`prefers-reduced-motion` 关呼吸动画。
- 安全规范（secure-coding，MUST 级）：
  - SEC-BASE-007 调用契约：`defineExpose({ refresh })` 是 Dashboard 与 WorkbenchPage 两处调用方的契约，签名与失败语义（失败置 loadError、清空列表走空态）保留不变；新增/删除 setup 符号前核对其模板引用。
  - SEC-JS-003 DOM 输出：接口数据（会话标题、agent 名、岗位名等）一律经 Vue 插值 `{{ }}` 渲染（框架自动转义）；禁止引入 `v-html`；含尖括号的名称必须按纯文本显示。
- 类名命名沿用项目 kebab-case；两页（Dashboard / WorkbenchPage）共用 BriefingCard，不拆副本。

## Review Focus

1. 近 7 天切换后清单暴涨（几百条会话）：外层 60vh + 内层 240px 双层滚动必须兜住 → Task 2 断言 `max-height` + `overflow-y`，Task 4 人工切换验证。
2. 未指派员工（`session.agent` 为空归入"未指派"、岗位"未设岗"）：区块头不缺徽章不报错 → Task 3 模板结构对所有 `groupedWithStatus` 项一致渲染。
3. 深色模式：新容器 `.agent-block-list` / `.agent-block` / 滚动条无白底残留 → Task 3 深色段同步 + Task 4 断言。
4. 工作台页顶部通栏同步渲染（WorkbenchPage 无 props 传参差异）→ Task 4 跑 `verify-workbench-sfc.mjs` 回归。
5. 0 任务员工不出现（aggregateByAgent 只聚合有会话者，既有行为）→ 既有纯函数断言覆盖，不新增处理。

---

### Task 1: Dashboard.vue 两行交换

**Files:**
- Modify: `src/components/dashboard/Dashboard.vue:6-14`（模板区）

**Interfaces:**
- Consumes: 无
- Produces: 模板顺序 StatusBar → insight-row（InsightStream）→ briefing-row（BriefingCard）→ workbench-row；ref 名与 30 秒刷新逻辑（`refreshAllComponents` 第 2/7 步）不动。

- [ ] **Step 1: 交换 `.insight-row` 与 `.briefing-row` 两个 div 的先后**

原 6-14 行：briefing-row 在前、insight-row 在后。交换后 insight-row 在前。相邻注释同步改写，注明"2026-12-17 用户要求思维片段上移"。div 内 ref 绑定（`ref="insightStreamRef"` / `ref="briefingCardRef"`）原样保留。

- [ ] **Step 2: 跑首页校验**

Run: `node scripts/verify-dashboard-sfc.mjs`
Expected: 全 PASS（该脚本不断言行顺序，确认交换未破坏编译与绑定）。

### Task 2: verify-briefing-sfc.mjs 契约先行（TDD 红灯）

**Files:**
- Modify: `scripts/verify-briefing-sfc.mjs:240-330`（第 6 类模板契约区）

**Interfaces:**
- Consumes: 无（本任务独立可跑）
- Produces: Task 3 的验收标准——以下新断言在 Task 3 完成前必须 FAIL，完成后必须全 PASS。

- [ ] **Step 1: 反转 el-drawer 断言（原 262 行）**

```js
assert(!templateSrc.includes('el-drawer'), '模板不含 el-drawer（员工明细抽屉已删除，任务直出，2026-12-17 用户要求）')
```

注意：`SessionConversationDrawer` 不含子串 `el-drawer`（大小写与连字符差异），此断言不误伤（builder check 已核对）。

- [ ] **Step 2: 新增任务直出与结构断言**

```js
assert(templateSrc.includes('agent-block-tasks'), '员工区块任务直出容器 agent-block-tasks（不经抽屉，2026-12-17）')
assert(/v-for="s in g\.sessions"/.test(templateSrc), '任务清单直接渲染 g.sessions（主模板直出）')
```

- [ ] **Step 3: 新增双层限高滚动断言**

脚本当前只用 `templateSrc` 与 `setupSrc`。需先补样式源读取（脚本若未解析 `<style>`）：

```js
const styleSrc = descriptor.styles?.[0]?.content ?? ''
assert(/\.agent-block-list\s*\{[^}]*max-height:\s*60vh/.test(styleSrc), '员工区块列表整体限高 60vh 内部滚动（员工多时不推远下方模块）')
assert(/\.agent-block-tasks\s*\{[^}]*max-height:\s*240px/.test(styleSrc), '单员工任务清单限高 240px 内部滚动')
```

- [ ] **Step 4: 新增防回潮断言（抽屉与一句话总结符号已删）**

```js
assert(!/drawerAgent|openDrawer|summaryOf/.test(setupSrc), '明细抽屉与一句话总结符号已删（drawerAgent/openDrawer/summaryOf 防回潮）')
```

- [ ] **Step 5: 新增队长徽章断言**

```js
assert(/export\s+const\s+TOP_ADMIN/.test(scriptSrc ?? setupSrc + (descriptor.script?.content ?? '')), 'TOP_ADMIN 从普通 script 块导出（队长徽章复用置顶排序常量）')
assert(templateSrc.includes('队长'), '模板含队长徽章（lizhengkai_skill 置顶标识，2026-12-17 用户拍板）')
```

注：`TOP_ADMIN` 在普通 `<script>` 块，`setupSrc` 是 setup 块内容；断言取双块合并源码（脚本实现者按其现有变量取法取普通块内容，变量名可自定）。

- [ ] **Step 6: 6d / 6e 断言文案改语境（逻辑不动）**

"工位卡名 / 工位卡状态徽章"等断言文案中的"工位卡"改为"员工区块"；`personaNameOf(g.agent) || g.agent` 插值正则与 `:title="g.agent"` 正则保持原样（Task 3 模板沿用同一写法）。

- [ ] **Step 7: 跑脚本确认红灯**

Run: `node scripts/verify-briefing-sfc.mjs`
Expected: FAIL——新增断言全部失败（组件尚未重构），既有断言仍 PASS。FAIL 数 ≥ 6 即为预期红灯。

### Task 3: BriefingCard.vue 布局重构（TDD 绿灯）

**Files:**
- Modify: `src/components/workbench/BriefingCard.vue`（模板 320-404 区、setup 185-200 区、样式 405-707 区）

**Interfaces:**
- Consumes: Task 2 的全部断言（作为本任务验收）；既有 `groupedWithStatus`（含 `working` 字段）、`openSession`、`roleKeyOf` / `roleNameOf` / `personaNameOf`、`outcomeTag` / `modelName` / `tokenSummary` / `formatTime`。
- Produces: 模板结构 `.agent-block-list > .agent-block > .agent-block-header + .agent-block-tasks`；普通 script 块 `export const TOP_ADMIN = 'lizhengkai_skill'`（原常量加 export）。

- [ ] **Step 1: 普通 script 块给 TOP_ADMIN 加 export**

`const TOP_ADMIN = 'lizhengkai_skill'` → `export const TOP_ADMIN = 'lizhengkai_skill'`（aggregateByAgent 内部用法不变）。

- [ ] **Step 2: setup 块删除明细抽屉与一句话总结符号**

删 `drawerAgent`、`drawerGroup` computed、`openDrawer` 函数、`summaryOf` 函数。保留 `openSession`、`msgDialog`、`dialogSession` 与 SessionConversationDrawer 接线。

- [ ] **Step 3: 模板替换员工卡与抽屉段（`<template v-else>` 内态势行之后 + el-drawer 整段删除）**

结构（骨架，session-card 内层 header/footer 从现抽屉原样迁入）：

```html
<div class="agent-block-list">
  <div v-for="g in groupedWithStatus" :key="g.agent" class="agent-block">
    <div class="agent-block-header">
      <AvatarIcon :role-key="roleKeyOf(g.agent)" :agent-name="g.agent" :size="32" :working="g.working" />
      <span class="agent-name" :title="g.agent">{{ personaNameOf(g.agent) || g.agent }}</span>
      <el-tag v-if="g.agent === TOP_ADMIN" size="small" type="warning">队长</el-tag>
      <el-tag size="small" type="info">{{ roleNameOf(g.agent) }}</el-tag>
      <span class="status-dot" :class="g.working ? 'working' : 'idle'" :title="g.working ? '工作中' : '空闲'" />
      <el-tag size="small" :type="g.working ? 'success' : 'info'" class="status-tag">{{ g.working ? '工作中' : '空闲' }}</el-tag>
      <span class="agent-count">{{ g.count }} 个任务</span>
      <el-tag v-if="g.failed > 0" size="small" type="danger">失败 {{ g.failed }}</el-tag>
    </div>
    <div class="agent-block-tasks">
      <div v-for="s in g.sessions" :key="s.id" class="session-card" title="点击查看对话上下文" @click="openSession(s)">
        <!-- .session-header（标题 + Clock 时间）与 .session-footer（outcome/model/token/cost 标签）原样迁入 -->
      </div>
    </div>
  </div>
</div>
```

删除：整个 `<el-drawer>`（含 drawer-header / drawer-summary / task-list 段）。`SessionConversationDrawer` 组件段保留原样。

- [ ] **Step 4: 样式增删**

删：`.agent-grid`、`.agent-card`（含 hover）、`.agent-card-main`、`.agent-card-status`、`.agent-failed`、`.task-list`、`.drawer-header`、`.drawer-name`、`.drawer-summary` 及深色段中对应条目。
增：

```css
.agent-block-list { display: flex; flex-direction: column; gap: 12px; padding: 14px 20px; max-height: 60vh; overflow-y: auto; }
.agent-block { border: 1px solid #e5e7eb; border-radius: 12px; background: #fff; }
.agent-block-header { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; padding: 10px 14px; border-bottom: 1px solid #f3f4f6; }
.agent-block-tasks { display: flex; flex-direction: column; gap: 8px; padding: 10px 14px; max-height: 240px; overflow-y: auto; }
```

（视觉细节：内边距/圆角按现有 `.session-card` 视觉语言微调，240px ±40px 内自由。）
滚动条：`.agent-block-list` 与 `.agent-block-tasks` 加 `scrollbar-width: thin; scrollbar-color: #c7cdd6 transparent;`，深色段补对应颜色。
深色模式：`.agent-block`（#111827 / #374151 边框）、`.agent-block-header` 边框色、`.agent-block-list` / `.agent-block-tasks` 滚动条色。
保留：`.status-dot`（含呼吸动画与 reduced-motion）、`.agent-name`、`.agent-count`、`.status-tag`、`.session-card` 全系列。

- [ ] **Step 5: 组件头注释改写**

头部 `<!-- BriefingCard：… -->` 注释如实描述新结构（员工区块 + 任务直出 + 双层限高 + 队长徽章 + 明细抽屉已删），保留数据链说明。

- [ ] **Step 6: 跑脚本确认绿灯**

Run: `node scripts/verify-briefing-sfc.mjs`
Expected: 全 PASS（含 Task 2 新增断言与既有 1-7 类断言）。FAIL 则按报错回改组件，不得改断言迁就错误实现。

### Task 4: 全量回归

**Files:**
- 无新改动，纯验证。

**Interfaces:**
- Consumes: Task 1-3 产物。

- [ ] **Step 1: 跑相关校验脚本全家桶**

Run:
```bash
node scripts/verify-briefing-sfc.mjs && node scripts/verify-dashboard-sfc.mjs && node scripts/verify-workbench-sfc.mjs && node scripts/verify-avatars-sfc.mjs && node scripts/verify-session-conversation-sfc.mjs
```
Expected: 五个脚本全 PASS、退出码 0。

- [ ] **Step 2: 构建校验**

Run: `npx vite build`
Expected: 构建成功无报错（确认两页懒加载链路无损）。

- [ ] **Step 3: 视觉抽查（penetration_test 承接）**

打开首页与工作台页：确认思维片段在员工简报上方；任务无需点击即可见；今日/近 7 天切换、刷新、点任务卡开对话抽屉均正常；系统深色模式下无样式错乱。缺陷带可复现步骤回单。
