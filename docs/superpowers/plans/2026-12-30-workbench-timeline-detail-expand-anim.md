# 任务详情卡从节点放大展开动效实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `SessionGraphCanvas.vue` 中实现点击时间线节点卡片时，详情卡从被点击节点位置与尺寸放大飞落到下方详情卡位置；到位后若异步数据使卡片变高，再从到位高度平滑展开。

**Architecture:** 仅改 `src/components/session/SessionGraphCanvas.vue`（模板传 `$event` 与 `ref="detailRef"`；脚本新增 FLIP 克隆飞行与高度展开）与 `scripts/verify-session-graph-sfc.mjs`（更新旧断言并新增动效断言）。不改后端、不改 `plugin/`、不改数据请求。

**Tech Stack:** Vue 3 `<script setup>` + Web Animations API（`Element.animate`、`cloneNode`）+ 无头 Chrome CDP 实测。

**Spec:** `docs/superpowers/specs/2026-12-30-workbench-timeline-detail-expand-anim-design.md`

## Global Constraints

- 全程简体中文；代码关键字、变量名、API 原名保留英文。
- 不引入第三方动画库；不执行 git 写操作；不重启 5173 dev server 与 opencode-server。
- 动画遵守 `prefers-reduced-motion: reduce`，组件卸载清理克隆与动画。
- CDP 实测不点击「VSCode 打开」按钮。

## Review Focus

1. 飞行克隆挂在 `document.body`、`position: fixed`，避免 `.graph-board` 的 `overflow: hidden` 裁剪或撑出滚动条。
2. 动画起点精确匹配被点击节点矩形（translate + scale + 圆角），终点匹配详情卡矩形。
3. 真实详情卡飞行期间 `visibility: hidden`，到位后恢复可见、克隆移除，无残留。
4. 到位后若真实卡因最近会话到达而更高，从到位高度平滑展开（高度差 ≤ 4px 不播放）。
5. 连续点击先清理旧动画与旧克隆；卸载时清理；`prefers-reduced-motion` 不播放。

---

### Task 1: 更新验证脚本断言（先红）

**Files:**
- Modify: `scripts/verify-session-graph-sfc.mjs`

- [x] **Step 1: 更新旧断言**

- 节点点击断言正则改为 `@click="selectTask(it.index, $event)"`。
- `function selectTask(index)` 断言改为 `function selectTask(index, ev)`。
- `nextTick(() => scrollToItem(index))` 断言改为 `nextTick(() => { ... scrollToItem(index) ... }`，兼容选中后 nextTick 内追加动效调用。
- 新增断言：详情卡 `ref="detailRef"`；`clickedNodeRect` / `playDetailExpand` / `clearDetailMotion` / `expandDetailHeight` 存在；克隆挂 body；fixed 定位；关键帧 translate/scale/borderRadius 与缓动曲线；`visibility: hidden`；`prefers-reduced-motion` 判断；卸载清理；高度差 ≤4px 不播放。

- [x] **Step 2: 跑脚本确认红灯**

Run: `node scripts/verify-session-graph-sfc.mjs`
Expected: 新增与修改的断言 FAIL，其余 PASS。

---

### Task 2: 组件模板与脚本

**Files:**
- Modify: `src/components/session/SessionGraphCanvas.vue`

- [x] **Step 1: 模板**

- `.sg-dot` 与 `.sg-task-node` 的 `@click="selectTask(it.index)"` 改为 `@click="selectTask(it.index, $event)"`。
- 详情卡 `<section v-if="selectedItem" class="sg-task-detail">` 增加 `ref="detailRef"`。

- [x] **Step 2: 脚本**

- 新增 `detailRef`、`detailGhost`、`detailAnim`。
- `selectTask(index, ev)` 记录 `clickedNodeRect(ev)`，在 `nextTick` 内 `scrollToItem(index)` 后调用 `playDetailExpand(fromRect)`。
- 新增 `clickedNodeRect(ev)`、`clearDetailMotion()`、`playDetailExpand(fromRect)`、`expandDetailHeight(fromHeight)`。
- 飞行关键帧：起点 `translate(dx, dy) scale(sx, sy)`、`opacity: 0.4`、`borderRadius: '20px 10px 10px 20px'`；`offset: 0.55` 透明度到 1；终点 `translate(0, 0) scale(1, 1)`、`borderRadius: '12px'`；时长 440ms、缓动 `cubic-bezier(0.22, 1, 0.36, 1)`、`fill: forwards`。
- 克隆插到 body，`position: fixed`、`z-index: 60`、`pointer-events: none`、`aria-hidden="true"`、`box-sizing: border-box`、继承字体；真实卡 `visibility: hidden`。
- `onfinish` 里 `clearDetailMotion()` 后调用 `expandDetailHeight(targetHeight)`。
- `onBeforeUnmount` 调用 `clearDetailMotion()`。

---

### Task 3: 验证与回归

- [x] **Step 1: 运行验证脚本与构建**

Run: `node scripts/verify-session-graph-sfc.mjs && node scripts/verify-session-graph.mjs && node scripts/verify-project-docs-sfc.mjs && node scripts/verify-workbench-project-docs-sfc.mjs && npm run build`
Actual: 294/0、245/0、43/0、69/0，`npm run build` 输出 `built in 1.39s`。

- [x] **Step 2: CDP 实测（无头 Chrome 1400x1300）**

Actual:
- 16 个任务节点；点击第 2 个节点后 body 下出现 `.sg-task-detail` 克隆（fixed、z-index 60），关键帧 `translate(-1104px, -326px) scale(0.147347, 0.182988)` → `translate(0, 0) scale(1, 1)`，时长 440ms，缓动 `cubic-bezier(0.22, 1, 0.36, 1)`，圆角 `20px 10px 10px 20px` → `12px`；真实详情卡 `visibility: hidden`。
- 到位后克隆移除、真实卡 `visibility: visible`；最近会话数据到达使卡片从 218.594px 变 401.938px 时，出现 180ms 高度展开动画（`height` 关键帧 218.594px → 401.938px）。
- 重复点击同一节点可重放动效；点击其它节点克隆起点对应该节点；点击时间点圆点同样出现克隆；均已清理无残留。
- 截图抽查 120ms/300ms/460ms 三帧，飞行与展开衔接正常。

- [x] **Step 3: 清理临时脚本、profile 与截图**。

---

### Task 4: 文档同步与记录

- [x] spec 状态为「已实施待验收（2026-12-30）」；plan 全部勾选并附实施记录；两份复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] 追加当日日记与 insight。

## 实施记录（2026-12-30）

- 改动仅在 `src/components/session/SessionGraphCanvas.vue` 与 `scripts/verify-session-graph-sfc.mjs`，无后端、无 `plugin/`、无数据请求变更。
- 验证：verify-session-graph-sfc 294 项 PASS 0 FAIL；verify-session-graph 245/0；verify-project-docs-sfc 43/0；verify-workbench-project-docs-sfc 69/0；`npm run build` built in 1.39s。
- CDP 实测数据见 Task 3 Step 2；临时脚本与 profile、截图均已清理。

---

## 追加变更（2026-12-30，spec v1.1）：再次点击已选中节点收起详情卡

- [x] 模板节点与时间点圆点点击改为 `toggleTask(it.index, $event)`。
- [x] 新增 `detailCollapsed` 状态与 `detailClosing` 标记；`activeIndex` 在收起态返回 -1（详情卡不渲染、节点不高亮）；`selectTask` 置 `detailCollapsed = false`；根会话切换重置收起态。
- [x] 新增 `toggleTask(index, ev)`：点已选中节点且非收起动画中走 `collapseDetail(index, ev)`，其余走 `selectTask(index, ev)`。
- [x] 抽取 `createDetailGhost(el, rect)` 供展开与收起共用；新增 `collapseDetail` 反向收缩动画（300ms、`cubic-bezier(0.4, 0, 0.2, 1)`，卡片矩形→节点矩形、opacity 1→0、圆角 12px→20px 10px 10px 20px），结束后置 `detailCollapsed = true` 并清理。
- [x] `clearDetailMotion` 重置 `detailClosing = false`。
- [x] `scripts/verify-session-graph-sfc.mjs`：点击断言改为 `toggleTask`，新增 3 组收起断言；共 297 项 PASS、FAIL 0。
- [x] 回归：verify-session-graph 245/0、verify-project-docs-sfc 43/0、verify-workbench-project-docs-sfc 69/0；`npm run build` built in 1.42s。
- [x] CDP 实测（1400x1300）：初始默认详情卡「提交现有代码到本地仓库」1 个节点高亮；点已选中节点 → 克隆出现、真实卡 hidden、300ms 反向关键帧 `translate(0,0) scale(1,1)`→`translate(432px,-326px) scale(0.159213,0.156021)`、opacity 1→0；450ms 后详情卡消失、无克隆、高亮节点 0；再点同一节点 → 展开动画、800ms 后详情卡恢复且高亮 1；点其它节点切换正常；再点新选中节点再次收起；点时间点圆点展开正常；点输出文档 chip 详情卡保持展开（不收起）且文档弹窗可正常打开关闭。
