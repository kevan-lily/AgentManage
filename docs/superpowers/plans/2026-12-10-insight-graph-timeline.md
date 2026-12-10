# 思维片段图谱时间主轴改造 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把图谱视图从力导向直连网换成「时间主轴 + 枝干」思维导图式呈现，修复语义边 30 秒轮询不刷新，退役旧布局模块，顺手修两处文档笔误。

**Architecture:** 新增纯函数 `timelineLayout(entries, opts)`（零依赖、确定性、无 `Date.now`）负责坐标计算；`InsightStream.vue` 图谱视图重做为主轴 SVG（节点=主轴圆点、标题+标签=枝干叶、语义边=常态虚线弧、词面边=仅悬停显示）；数据层、RPC 层、edge.sh 全部不动。

**Tech Stack:** Vue3 + 手写 SVG（无图形库）、Node test runner（前端零新依赖）、插件 TypeScript + vitest 2.1.9。

**Spec:** `docs/superpowers/specs/2026-12-10-insight-graph-timeline-design.md`

## Global Constraints

- 前端零新依赖，禁改 package.json。
- `timelineLayout` 纯函数：无随机、无 `Date.now`，只吃传入数据。
- 边计算永远基于全量 `store.insightEntries`（buildEdges 不吃过滤子集）；`activeTag` 只裁剪展示不重算布局。
- 插件不动：vitest 维持 313 PASS、`tsc --noEmit` 0 错误。
- 运行验证绝不写 `insights.json` / `edges.json`（视图只读）；触碰则逐字节还原。
- 全程简体中文（注释、UI 文案、提交信息）。
- 画布固定 520×380（viewBox 与现有一致）。

## 现状锚点（执行前已核实）

- `graphLayout.js` 仅两处引用：`InsightStream.vue:155`、`graphLayout.test.js` → 可随本次退役。
- `loadData` 只调 `store.loadInsightEntries()`；`store.loadGraphEdges()` 仅在 `onMounted` 调一次（Important 1 根因）。
- RPC 响应顶层是 `{"output": <出参>}`，**没有** JSON-RPC 信封（实测 insight.list）。
- 语义边实际文件名 `edges.json`（`~/.config/opencode/amui/insights/edges.json`，10 条边，顶层 `{version, generatedAt, model, edges}`）。
- 验证命令：`node --test src/utils/timelineLayout.test.js`、`node scripts/verify-dashboard-sfc.mjs`、`cd plugin && npx tsc --noEmit`、`cd plugin && npx vitest run`。

## Review Focus

1. **悬空语义边**（edges.json 引用已删除片段的 id）→ 组件沿用 `idSet.has(a) && idSet.has(b)` 双保险过滤，渲染不 NaN 不报错。
2. **tags 缺失/为空**（`tags: []` 或 undefined）→ 标签叶为空数组，枝干与标题仍正常出。
3. **createdAt 缺失**（undefined/null）→ 布局按 0 兜底，不 NaN（用例「坐标无 NaN」加一条 createdAt 缺失样本）。
4. **超长标题**（> 14 字）→ 沿用 shortTitle 截断，枝干叶不横向溢出 520 画布。
5. **词面边海量悬停**（悬停节点关联 ~8 条词面边）→ 只亮线不挂边签，语义边才挂 reason 签（防 43 条签炸版面）。

以上 1、2、5 由 Task 1 组合用例与 Task 2 组件过滤步骤覆盖；3、4 由 Task 1 用例与 Task 2 渲染步骤覆盖。

---

### Task 1: timelineLayout 布局纯函数

**Files:**
- Create: `src/utils/timelineLayout.js`
- Test: `src/utils/timelineLayout.test.js`

**Interfaces:**
- Consumes: `entries`（`store.insightEntries` 元素形状：`{ id, title, tags, body, source, createdAt, updatedAt }`）。
- Produces: `timelineLayout(entries, opts)` → `{ trunk: {x1, y, x2}, ticks: [{x, label}], nodes: [{ id, clusterX, trunkY, side, tier, branchEnd: {x, y}, labelAnchor: {x, y}, tags: [{text, x, y}] }], groups: [{ x, ids }] }`。
  - `opts`（组件侧传，默认值）：`width=520, leftMargin=40, rightMargin=40, trunkY=190, clusterGap=30, laneSpacing=30, leafSpacing=12`。
  - `side ∈ 'up' | 'down'`；`branchEnd.y = trunkY ± (tier+1)*laneSpacing`；`labelAnchor = {x: clusterX, y: branchEnd.y}`（标题贴枝干末端）；`tags[k].y = branchEnd.y + side 方向 * (k+1)*leafSpacing`，`tags[k].x = clusterX + 4`（文本左对齐起点，圆点在 clusterX）。

- [ ] **Step 1: 写失败测试** `src/utils/timelineLayout.test.js`

用例（node:test + assert/strict，中文用例名，参照 `graphLayout.test.js` 风格）：

```js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { timelineLayout } from './timelineLayout.js'

const OPTS = { width: 520, leftMargin: 40, rightMargin: 40, trunkY: 190, clusterGap: 30, laneSpacing: 30, leafSpacing: 12 }

test('空数组返回空节点空刻度', () => {
  const r = timelineLayout([], OPTS)
  assert.deepEqual(r.ticks, [])
  assert.deepEqual(r.nodes, [])
  assert.deepEqual(r.groups, [])
  assert.ok(r.trunk && typeof r.trunk.x1 === 'number')
})

test('单条居中不除零', () => {
  const r = timelineLayout([{ id: 'a', title: 't', tags: ['x'], createdAt: 1000 }], OPTS)
  assert.equal(r.nodes.length, 1)
  assert.equal(r.nodes[0].clusterX, 260) // (40 + 520-40-40) / 2
})

test('时间递增 clusterX 单调递增', () => { /* 3 条递增 createdAt，断言 n[i].clusterX < n[i+1].clusterX */ })

test('全同时间均匀分布不重叠', () => { /* 11 条同 createdAt，断言相邻 clusterX 差 ≥ clusterGap */ })

test('近同时间 5 条聚成一簇上下堆叠不重叠', () => { /* 5 条 createdAt 差 <2ms → 同簇 groups.length===1；nodes 两两 |branchEnd.y 差| ≥ 16 */ })

test('所有坐标有限且在画布内', () => { /* 全字段 isFinite；0 ≤ x ≤ 520；0 ≤ y ≤ 380 */ })

test('createdAt 缺失按 0 兜底不 NaN', () => { /* 混入 {id:'x', createdAt: undefined} */ })

test('同 createdAt 按 id 字典序稳定', () => { /* 2 条同时间，id 'b' 在 'a' 后 */ })

test('同输入两次调用结果一致（确定性）', () => { /* JSON.stringify 相等 */ })

test('语义边端点过滤后都在节点集内', () => {
  // 复刻组件双保险过滤规则：idSet.has(a) && idSet.has(b)
  const entries = [{ id: 'a', createdAt: 1 }, { id: 'b', createdAt: 2 }, { id: 'c', createdAt: 3 }]
  const rawEdges = [{ a: 'a', b: 'b' }, { a: 'a', b: 'ghost' }] // 一条悬空
  const r = timelineLayout(entries, OPTS)
  const idSet = new Set(r.nodes.map(n => n.id))
  const shown = rawEdges.filter(e => idSet.has(e.a) && idSet.has(e.b))
  assert.equal(shown.length, 1)
  for (const e of shown) assert.ok(idSet.has(e.a) && idSet.has(e.b))
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test src/utils/timelineLayout.test.js`
Expected: FAIL（模块不存在 / `ERR_MODULE_NOT_FOUND`）

- [ ] **Step 3: 实现 `src/utils/timelineLayout.js`**

算法按 spec「布局算法」步骤 1–8 逐条实现：
1. 空数组短路返回。
2. 排序：`(a.createdAt ?? 0) - (b.createdAt ?? 0)`，同值按 `id` 字典序。
3. `t0/t1` 取 min/max；`t1 > t0` 线性映射；`t1 == t0` 时 n=1 居中、n>1 均匀分布。
4. 单遍聚簇：相邻 `x` 差 < `clusterGap` 归同簇（`clusterGap` 恰好相等不归簇，用 `<`）；簇 x 取均值。
5. 簇内 `tier = floor(k/2)`、`side = k 偶数 ? 'up' : 'down'`。
6. 单成员簇按全局序号奇偶交替 up/down（tier=0）。
7. 标签叶沿枝干方向逐个外延。
8. 刻度：5 个等距（含两端），`HH:mm` 用 `new Date(t)` 格式化（允许 `new Date`，禁 `Date.now`）。
注释全中文，头部注明纯函数契约（无随机、无 Date.now、同输入同输出）。

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test src/utils/timelineLayout.test.js`
Expected: 全 PASS（10 个用例）

- [ ] **Step 5: Commit**

```bash
git add src/utils/timelineLayout.js src/utils/timelineLayout.test.js
git commit -m "feat: timelineLayout 时间主轴+枝干布局纯函数（确定性，node:test 10 用例）"
```

---

### Task 2: InsightStream.vue 图谱视图重做 + loadData 修复

**Files:**
- Modify: `src/components/dashboard/InsightStream.vue`（图谱模板 + script 图谱段 + loadData）

**Interfaces:**
- Consumes: Task 1 的 `timelineLayout(entries, opts)`（签名见上）。`buildEdges(entries)`、`store.graphEdgesFile.edges`（`{a, b, reason}`）。
- Produces: `loadData` 刷新 `insightEntries` + `graphEdgesFile` 双数据源；对外 `defineExpose({ loadData })` 不变。

**组件侧拍板（spec 未细化的视觉决策）：**

- 语义弧统一朝上弯：控制点 `(中点x, trunkY - min(46, 距离*0.3))`；透明度沿用 `SEMANTIC_BASE_OPACITY=0.2`。
- 词面边仅悬停显示：hover 节点时画其关联词面边（细实线 0.6），**不挂边签**；语义边才在弧中点显示 reason 边签（复用 `edgeSign` 截断规则）。
- 轨道同心圆装饰（`orbit-rings`）删除（力导向中心隐喻不再成立）；星点装饰（`STARS`）保留。
- 悬浮变淡逻辑沿用：`hoverId` 时无关节点/枝干 `dim`，其关联边 0.7、其余边 0.04。
- 词面/语义边端点统一取节点圆点 `(clusterX, trunkY)`。
- 语义边过滤双保险保留（`idSet.has(a) && idSet.has(b) && a !== b`）。
- 标签叶渲染：小圆点 r=1.5 + 左对齐短文本，默认淡色。

- [ ] **Step 1: 改 `loadData`（Important 1 修复）**

`loadData` 的 try 块内、`await store.loadInsightEntries()` 之后补一行：

```js
// 语义边与片段同步刷新（修复：30 秒轮询后 edge.sh 产物不更新，只能 F5）
store.loadGraphEdges()
```

（`loadGraphEdges` 自带静默降级，失败不参与错误态，与 onMounted 处调用口径一致。）

- [ ] **Step 2: 重写 script 图谱段**

- 删 `forceLayout` import，换 `timelineLayout`。
- `layout = computed(() => timelineLayout(store.insightEntries, OPTS))`（OPTS 常量对象，数值同 Task 1 默认）。
- `graphData` 保留词面/语义合并逻辑（`linkMap` + `pairKey` + kind: lexical/semantic/both），删除「度数→半径」（主轴节点统一 r=3.5）。
- `renderedNodes`：`activeTag` 过滤沿用；每节点产出 `{ id, clusterX, trunkY, side, tier, branchEnd, labelAnchor, tags, entry, title(截断14字) }`，位置取 `layout` 的 node 映射（按 id 查 `nodes`，找不到跳过——簇均值/排序由布局层保证一致）。
- `renderedSemanticLinks`：两端节点都在展示集才画；产出 `{ key, a, b, x1, y1, x2, y2, cx, cy, mx, my, sign, baseOpacity }`（cx/cy 为贝塞尔控制点）。
- `hoveredLexicalLinks = computed(...)`：`hoverId` 为空返回 `[]`；否则取该节点关联、两端都在展示集的**纯词面边**（`kind === 'lexical'`，不含 both——both 边走语义弧通道悬停提亮，避免弧与直线双重绘制）产出直线坐标。
- `isRelated`/`linkOpacity` 语义沿用，作用于语义边 + 悬停词面边。
- `STARS` 保留；`SEMANTIC_BASE_OPACITY` 保留；删除 `estimateTextWidth`/`layoutNodeLabel`（自适应锚点属力导向节点的贴边问题；主轴形态标题居中锚定 `labelAnchor`，超长靠 shortTitle 截断）。
- 时间刻度行 `ticks` 直接渲染。

- [ ] **Step 3: 重写图谱模板段**

SVG 结构（520×380 不变）：
- 星点装饰层保留。
- 主轴：`<line :x1="trunk.x1" :y1="trunk.y" :x2="trunk.x2" :y2="trunk.y">` 细线 + 刻度层（小竖线 + HH:mm 淡色小字，置于主轴下方）。
- 语义弧层：`<path :d="M x1 y1 Q cx cy x2 y2">` 虚线 `stroke-dasharray="3 3"`，`stroke-opacity` 走 `linkOpacity`；弧中点 reason 边签 text（悬停其端点时提亮，否则隐藏——`v-if`/opacity 由 hover 判定）。
- 枝干层（每节点一组 `<g>`，沿用 `@click="openView"` `@mouseenter` `@mouseleave` `:class="{dim}"`）：
  - 主轴圆点 `<circle :cx="clusterX" :cy="trunkY" r="3.5">` + 透明热区 r+6。
  - 枝干线 `<line :x1="clusterX" :y1="trunkY" :x2="branchEnd.x" :y2="branchEnd.y">`（颜色随 tier 递减亮度，用 CSS opacity 或 stroke 亮度分档）。
  - 标题 `<text :x="labelAnchor.x" :y="labelAnchor.y" text-anchor="middle">`（title 截断 14 字）。
  - 标签叶：`<circle r="1.5">` + `<text x+4 text-anchor="start">`（tags 数组循环）。
- 悬停词面边层：`<line v-for="l in hoveredLexicalLinks">` 实线 0.6、opacity 0.7，挂在节点层之下（渲染顺序：语义弧 → 悬停词面边 → 节点枝干）。
- chips 行、`semantic-stamp`、空态、列表视图、查看原文对话框、手动记录对话框全部不动。

- [ ] **Step 4: SFC 编译与绑定验证**

Run: `node scripts/verify-dashboard-sfc.mjs`
Expected: 全 PASS（12 个组件零错误，InsightStream.vue 模板绑定全有定义；脚本负向自检也过）

- [ ] **Step 5: 全量回归**

Run: `node --test src/utils/timelineLayout.test.js src/utils/graphEdges.test.js && cd plugin && npx tsc --noEmit && npx vitest run`
Expected: node:test 全 PASS；tsc 0 错误；vitest 313 PASS 不回退

- [ ] **Step 6: Commit**

```bash
git add src/components/dashboard/InsightStream.vue
git commit -m "feat: 图谱视图重做为时间主轴+枝干思维导图——语义弧常态显示词面边悬停浮现，loadData 同步刷新语义边"
```

---

### Task 3: 退役 graphLayout

**Files:**
- Delete: `src/utils/graphLayout.js`
- Delete: `src/utils/graphLayout.test.js`

**Interfaces:**
- Consumes: Task 2 已移除 `InsightStream.vue` 对 `forceLayout` 的引用。
- Produces: 无（纯删除）。

- [ ] **Step 1: grep 确认零引用**

Run: `grep -rn "graphLayout\|forceLayout" src scripts plugin/src --include="*.js" --include="*.vue" --include="*.mjs" --include="*.ts"`
Expected: 仅命中 `src/utils/graphLayout.js` 与 `src/utils/graphLayout.test.js` 自身（若命中其他文件 → 停下，按 spec「仍有引用则保留」处理并 ledger）

- [ ] **Step 2: 删除两文件**

Run: `git rm src/utils/graphLayout.js src/utils/graphLayout.test.js`
Expected: 删除成功，`git status` 显示两文件 D

- [ ] **Step 3: 回归验证**

Run: `node --test src/utils/ && node scripts/verify-dashboard-sfc.mjs && cd plugin && npx tsc --noEmit`
Expected: node:test（timelineLayout + graphEdges）全 PASS；SFC 零错；tsc 0

- [ ] **Step 4: Commit**

```bash
git commit -m "chore: 退役力导向布局 graphLayout——时间主轴形态上线后无引用，连同测试一并删除"
```

---

### Task 4: 文档修复（Minor 1 + Minor 2）

**Files:**
- Modify: `docs/superpowers/specs/2026-12-10-insight-graph-redesign-design.md:58,95`（`graph-edges.json` → `edges.json`，2 处）
- Modify: `/Users/lizhengkai/Desktop/HttpFile/amui-insight-graph.http`（响应结构注释 + Basic 伪语法）

**Interfaces:** 无（纯文档）。

- [ ] **Step 1: 修旧 spec 笔误（Minor 1）**

`graph-edges.json` 共 2 处（58 行、95 行）改为 `edges.json`（实际文件名已实测：`~/.config/opencode/amui/insights/edges.json`）。

- [ ] **Step 2: 修 .http 文件（Minor 2）**

- 文首注释「响应体：`{"jsonrpc":"2.0","id":1,"result":{"output":<出参>}}` 或 error 段」→「响应体：`{"output":<出参>}}`（服务端剥掉 JSON-RPC 信封，顶层直接是 output）或 `{"error":{...}}` 段」。（已实测：顶层键只有 `output`。）
- `Authorization: Basic base64("opencode:{{password}}")` → `Authorization: Basic opencode {{password}}`（HTTP Client 原生语法，用户名密码空格分隔自动编码；`base64("...")` 是无效伪语法）。全文替换所有出现处。
- 检查文件内其余 `result.output` 字样一并对齐。

- [ ] **Step 3: 验证**

Run: `grep -n "graph-edges.json" docs/superpowers/specs/2026-12-10-insight-graph-redesign-design.md; grep -cn "Basic base64" /Users/lizhengkai/Desktop/HttpFile/amui-insight-graph.http`
Expected: 第一个 grep 零输出；第二个计数 0

- [ ] **Step 4: Commit（仅项目内 spec；.http 在项目外不入库）**

```bash
git add docs/superpowers/specs/2026-12-10-insight-graph-redesign-design.md
git commit -m "docs: 修正旧图谱设计文档语义边文件名笔误 graph-edges.json → edges.json"
```

（`.http` 文件在 `~/Desktop/HttpFile/`，非本仓库文件，只改不提交。）

---

## 验收对照（spec 验收标准）

1. 11 条数据渲染：11 节点按时间落轴、02:12 的 5 条堆叠成列 → Task 1 用例「近同时间 5 条聚成一簇」+ Task 2 渲染；运行时人工验收（HMR 生效后浏览器确认）。
2. 点击/筛选/切换 → Task 2 模板保留既有交互；SFC 验证器保证绑定存在。
3. 30 秒轮询语义边自动更新 → Task 2 Step 1 一行修复。
4. node:test / tsc / SFC 验证器 / vitest 全过 → 各任务验证步骤。
5. 不写 insights.json / edges.json → 全程只读（无写路径）；RPC 验证仅调 insight.list（只读）。
