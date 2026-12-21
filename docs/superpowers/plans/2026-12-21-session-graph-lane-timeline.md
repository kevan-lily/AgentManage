# 会话关系图「岗位泳道时间轴」实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 `/session-graph` 画布从蛇形网格替换为方案二「岗位泳道时间轴」：根会话进度条 + 时间刻度轴 + 按岗位分泳道 + 时间定位子会话卡 + 「现在」时刻线 + 顶部四态点击筛选。

**Architecture:** 只改前端。`src/utils/sessionGraph.js` 新增纯函数 `layoutSessionLanes` 与 `formatAxisTime`，删除 `layoutSessionGraph`；新增 `SessionGraphLaneCard.vue` 作为泳道上的子会话卡；重写 `SessionGraphCanvas.vue`；`SessionGraphPage.vue` 把四态统计改为可点击筛选按钮并传 `statusFilter` 与 `now` 给画布；同步更新 `scripts/verify-session-graph.mjs` 与 `scripts/verify-session-graph-sfc.mjs`。

**Tech Stack:** Vue 3 script setup + Element Plus + `@vue/compiler-sfc` 校验脚本（无 vitest）。

**Spec:** `docs/superpowers/specs/2026-12-21-session-graph-lane-timeline-design.md`（SPEC-2026-12-21-SG-02）。

## Global Constraints

- 全程简体中文：注释、UI 文案、断言文案一律简体中文。
- 不新增 `v-html`；不改后端、插件、数据库、路由；不更新 `/Users/lizhengkai/Desktop/HttpFile/`。
- 禁止任何 git 写操作（提交/推送/分支由 git_admin 执行）；禁止重启 dev server（5173）与 opencode-server。
- 新组件样式使用 scoped；所有持续动画必须落入 `@media (prefers-reduced-motion: reduce)` 关闭规则。
- 校验脚本跑完必须零 FAIL；改动后跑 `node scripts/verify-session-graph.mjs`、`node scripts/verify-session-graph-sfc.mjs`、`node scripts/verify-session-conversation-sfc.mjs` 与 `npm run build`。

## Review Focus

1. 非法 `status`、缺失 `created`、非法 `durationMs`、未知 `roleKey`、非数组入参不得让布局抛异常；卡片仍落在合法轨道范围内。
2. 同一泳道多个子会话时间重叠时换行而不是互相覆盖；`row` 递增后泳道高度随之增大。
3. 运行中卡片右边缘随 `now` 增大而向右延伸，范围始终夹在轨道内；`now` 不在 [rangeStart, rangeEnd] 外导致 `nowX` 越界。
4. 状态筛选后卡片与泳道同时变淡；筛选状态切换会话时重置为 `'all'`。
5. 根节点仍可点击打开抽屉与查看文件差异；子会话卡 Enter / Space 可打开抽屉。

---

### Task 1: `src/utils/sessionGraph.js` 布局纯函数

**Files:**
- Modify: `src/utils/sessionGraph.js`
- Test: `scripts/verify-session-graph.mjs`

**Interfaces:**
- Produces：
  - `LANE_ROLE_ORDER = ['architect', 'frontend', 'backend', 'tester', 'dba', 'git_admin', 'generic']`
  - `formatAxisTime(ts, crossDay = false)` → `HH:mm` 或 `MM-DD HH:mm`；非法返回空串
  - `layoutSessionLanes(children, opts = {})` → `{ canvasWidth, labelWidth, trackWidth, rangeStart, rangeEnd, nowX, nowOffset, nowLabel, lanes, cards, ticks, lanesHeight }`
- Removes：`layoutSessionGraph`

- [ ] **Step 1: 替换 `scripts/verify-session-graph.mjs` 用例 7 为新布局断言**

覆盖：空集合返回空 lanes/cards/ticks 且 `lanesHeight === 0`；同岗位归同泳道；固定泳道顺序；卡片 x 随 created 增大；运行中卡片宽度随 now 增大且右缘等于 `nowX`；跨度不足 10 分钟扩展为 `minSpanMs`；同泳道重叠换行；卡片不越出轨道；6 个刻度首尾对齐与 `formatAxisTime` 格式；未知岗位归 generic；非法入参不崩。

- [ ] **Step 2: 运行 `node scripts/verify-session-graph.mjs` 确认失败**（缺少导出）

- [ ] **Step 3: 在 `src/utils/sessionGraph.js` 实现 `LANE_ROLE_ORDER`、`formatAxisTime`、`layoutSessionLanes`，删除 `layoutSessionGraph` 与旧 `LAYOUT_DEFAULTS`**

- [ ] **Step 4: 运行 `node scripts/verify-session-graph.mjs` 确认全部 PASS**

---

### Task 2: 新增 `src/components/session/SessionGraphLaneCard.vue`

**Files:**
- Create: `src/components/session/SessionGraphLaneCard.vue`
- Test: `scripts/verify-session-graph-sfc.mjs`

**Interfaces:**
- Props：`node: Object`（图谱子节点）
- Emits：`open(node)`
- 消费 Task 1 的 `GRAPH_STATUS`、`formatDuration`

- [ ] **Step 1: 在 `scripts/verify-session-graph-sfc.mjs` 增加 LaneCard 编译与契约断言**

覆盖：`class="lane-card"` + `:class="'status-' + status"`；`role="button"`、`tabindex="0"`、Enter/Space 触发 `onOpen`；运行中 `.lane-card-shimmer` 与底部流光动画；失败卡片「需处理」标记；非法状态兜底 waiting；文件数展示；`prefers-reduced-motion` 关闭动画。

- [ ] **Step 2: 运行 `node scripts/verify-session-graph-sfc.mjs` 确认失败**

- [ ] **Step 3: 实现 `SessionGraphLaneCard.vue`**：第一行状态圆标 + 标题（失败加「需处理」），第二行状态文案 + 耗时 + 文件数；hover 上浮；四态配色与运行中流光。

- [ ] **Step 4: 运行 `node scripts/verify-session-graph-sfc.mjs` 确认新增断言 PASS**

---

### Task 3: 重写 `src/components/session/SessionGraphCanvas.vue` 为泳道时间轴画布

**Files:**
- Modify: `src/components/session/SessionGraphCanvas.vue`
- Test: `scripts/verify-session-graph-sfc.mjs`

**Interfaces:**
- Props：`graph: Object`、`statusFilter: String`（默认 `'all'`）、`now: Number`（默认 0）
- Emits：`open-node`、`open-file`
- 消费 Task 1 的 `layoutSessionLanes`、`GRAPH_STATUS`；Task 2 的 `SessionGraphLaneCard`；保留 `SessionGraphNode` 渲染根节点

- [ ] **Step 1: 更新 `scripts/verify-session-graph-sfc.mjs` 的 Canvas 段断言**

覆盖：引入 `layoutSessionLanes`、`SessionGraphNode`、`SessionGraphLaneCard`；ResizeObserver 测量容器宽度；`statusFilter` prop 与 `isDimStatus` 置灰；根节点 `:is-root="true"` 绑定 `open-node`/`open-file`；`v-for="lane in layout.lanes"`；`v-for="card in layout.cards"` + `<SessionGraphLaneCard :node="children[card.index]" @open="(n) => emit('open-node', n)" />`；`.sg-now-line` 与 `.sg-now-flag`；`v-for="(tick, i) in layout.ticks"`；空态文案；`prefers-reduced-motion` 关闭动画。

- [ ] **Step 2: 运行 `node scripts/verify-session-graph-sfc.mjs` 确认 Canvas 断言失败**

- [ ] **Step 3: 重写 `SessionGraphCanvas.vue`**：根会话行（`SessionGraphNode` + 完成进度分段条）、刻度轴、岗位泳道、子会话卡绝对定位、「现在」时刻线、状态筛选置灰、空态提示、减弱动效规则。

- [ ] **Step 4: 运行 `node scripts/verify-session-graph-sfc.mjs` 确认 Canvas 断言 PASS**

---

### Task 4: `SessionGraphPage.vue` 四态可点击筛选与图例更新

**Files:**
- Modify: `src/components/session/SessionGraphPage.vue`
- Test: `scripts/verify-session-graph-sfc.mjs`

**Interfaces:**
- Produces：`statusFilter` ref、`toggleStatusFilter(status)`、`setStatusFilter(status)`；向 `SessionGraphCanvas` 传 `:status-filter="statusFilter"`、`:now="nowTs"`

- [ ] **Step 1: 更新 `scripts/verify-session-graph-sfc.mjs` 的 Page 断言**：统计为 button 且带 `@click`、`is-active`、`aria-pressed`；`<SessionGraphCanvas :graph="graph" :status-filter="statusFilter" :now="nowTs" @open-node="openNode" @open-file="openFile" />`；图例含「横轴为派发时间」；`resetState` 重置 `statusFilter.value = 'all'`。

- [ ] **Step 2: 运行 `node scripts/verify-session-graph-sfc.mjs` 确认 Page 断言失败**

- [ ] **Step 3: 修改 `SessionGraphPage.vue`**：统计改 button、新增筛选状态与处理函数、画布传参、图例文案、统计按钮交互 CSS；更新文件头注释为泳道时间轴口径。

- [ ] **Step 4: 运行 `node scripts/verify-session-graph.mjs`、`node scripts/verify-session-graph-sfc.mjs`、`node scripts/verify-session-conversation-sfc.mjs`、`npm run build` 确认全部通过**

---

### Task 5: 交付与记录

- [ ] 确认 dev server HMR 无报错（不重启服务），用 `curl` 确认 5173 页面可访问。
- [ ] 追加当日工作日记 `~/.config/opencode/amui/notes/2026-12-21.md`，记录方案二落地与校验结果。
- [ ] 用 `bash ~/.config/opencode/amui/insight.sh` 记录本轮关键决策。
- [ ] 向用户汇报改动与校验证据，提交由 git_admin 执行；提交后按规则询问是否打 tag。
