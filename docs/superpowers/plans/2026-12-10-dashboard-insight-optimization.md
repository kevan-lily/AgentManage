# 首页失败卡移除 + 思维片段响应式画布 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 首页删除「失败 / 中断会话」卡片；Agent 思维片段卡独占整行后，图谱画布按实测宽度布局（不再等比放大），列表视图改双列。

**Architecture:** Dashboard.vue 第一行栅格只剩 InsightStream（auto-fit 自动占满）。InsightStream 用 ResizeObserver 实测 `.graph-wrap` 容器宽度 → 动态 viewBox 宽 + `timelineLayout` 按实测宽布局，几何全部仍来自布局纯函数；星点装饰坐标按宽度比例铺展。列表视图单列 flex 改 auto-fill 网格。

**Tech Stack:** Vue 3 `<script setup>`、Element Plus、`src/utils/timelineLayout.js` 布局纯函数（`DEFAULTS`：width 520、height 380，吃 `opts.width/height`）、验证脚本 `scripts/verify-dashboard-sfc.mjs`（compiler-sfc 编译 + 模板绑定对照 + 负向自检）。

**Spec:** 短设计已于会话内经用户批准（改动清单 4 项 + InsightStream 两条改造要点 + 不动清单）。

## Global Constraints

- 全程简体中文：代码注释、提交信息一律简体中文。
- 提交信息格式照 git 既有风格：`type: 中文描述`（feat/fix/chore/docs）。
- 图谱黑白视觉范式、hover 高亮交互、标签过滤、原文/手动记录对话框、store 数据链路全部不动。
- 布局几何只出自 `timelineLayout` 纯函数；组件只做截断与渲染（既有规格红线）。
- dev server（5173）已在运行且 HMR 自动生效：不重启、不触碰。
- 本地验证命令统一：`node scripts/verify-dashboard-sfc.mjs`，通过标准 = 输出「全部 N 个组件编译零错误 + 绑定对照通过」且负向自检 PASS。

## Review Focus

- 窗口极窄（<420px）：画布宽度回落到 minmax 下限，`timelineLayout` 的 `minTextPx: 22` 保底，标题不得溢出画布——目检窄窗口确认。
- 视图切换（图谱 ↔ 列表）再切回：`.graph-wrap` 随 v-else-if 卸载/重建，ResizeObserver 必须重绑（模板 ref 变 null 再变元素），切回后画布宽度不得停留在旧值——目检切换后布局正确。
- 列表条目高度不齐（正文 0/1/3 行混杂）：grid 行内对齐用 `align-items: start`，矮条目不得被拉伸、不得产生大块空白错位——目检确认。
- 手动记录新片段后画布重排：`layout` computed 随 entries 变化自动重算，新节点须落在当前实测宽度内——保存一条片段后目检。
- 窗口连续拖拽缩放：ResizeObserver 高频触发 → `timelineLayout` 纯函数重算（几十节点规模），不得卡死或报错——拖拽窗口目检。

---

### Task 1: 首页移除「失败 / 中断会话」卡

**Files:**
- Modify: `src/components/dashboard/Dashboard.vue:8-12`（模板第一行）、`:47`（import）、`:80`（refreshAllComponents 注释）、`:139-146`（.insight-row 样式注释）
- Delete: `src/components/dashboard/ProblemSessions.vue`（整文件）
- Modify: `scripts/verify-dashboard-sfc.mjs:16`（taskFiles 清单移除 `'ProblemSessions.vue'`）

**Interfaces:**
- Consumes: 无（独立改动）。
- Produces: 首页第一行只剩 `<InsightStream />`；`usageStore.loadUsage()` 调用保留（Token 统计、会话列表仍依赖，仅注释里「失败/中断卡片」字样需清理）。

- [ ] **Step 1: 改 Dashboard.vue**

  - 删除模板第 8-12 行的注释与 `<ProblemSessions />`，第一行只留 `<InsightStream ref="insightStreamRef" />`，注释改为「第一行：Agent 思维片段（独占整行）」。
  - 删除第 47 行 `import ProblemSessions from './ProblemSessions.vue'`。
  - 第 80 行注释「失败/中断卡片随 store 自动更新」改为只描述剩余职责（会话列表、服务端聚合、服务信息）。
  - 第 139 行样式注释「思维片段 + 失败/中断会话」同步更新；`.insight-row` 的 `repeat(auto-fit, ...)` 保留（单卡自然占满，不另造单列布局）。

- [ ] **Step 2: 删除组件文件并清理验证清单**

  ```bash
  rm src/components/dashboard/ProblemSessions.vue
  ```

  `scripts/verify-dashboard-sfc.mjs` 第 16 行 `'InsightStream.vue', 'ProblemSessions.vue',` 改为 `'InsightStream.vue',`。

- [ ] **Step 3: 确认无残留引用**

  Run: `grep -rn "ProblemSessions" src/ scripts/`
  Expected: 无任何输出（零引用）。

- [ ] **Step 4: 跑验证脚本**

  Run: `node scripts/verify-dashboard-sfc.mjs`
  Expected: 「全部 N 个组件编译零错误 + 绑定对照通过」（N 比原来少 1，为 11）+ 负向自检 PASS，退出码 0。

- [ ] **Step 5: 提交**

  ```bash
  git add -A
  git commit -m "feat: 首页移除失败/中断会话卡片，思维片段卡独占第一行"
  ```

### Task 2: 思维片段图谱画布响应式（ResizeObserver + 动态宽度布局）

**Files:**
- Modify: `src/components/dashboard/InsightStream.vue`

**Interfaces:**
- Consumes: `timelineLayout(entries, opts)`（`src/utils/timelineLayout.js:81`，吃 `opts.width`，全部水平几何随 width 输出）；既有 `TL_OPTS` 常量、`layout`/`trunk`/`ticks`/`renderedNodes`/`renderedSemanticLinks` computed、`STARS` 常量。
- Produces: `canvasWidth` ref（数值，初始 520）；`tlOpts` computed（对象 `{ width, leftMargin: 40, rightMargin: 40, trunkY: 190, clusterGap: 30, laneSpacing: 30, leafSpacing: 12 }`）；`widthScale` computed（`canvasWidth / 520`，星点 x 铺展系数）。布局纯函数与 store 链路不改。

- [ ] **Step 1: script 部分加响应式宽度**

  - 新增 `const canvasWidth = ref(520)` 与 `const graphWrapRef = ref(null)`（模板 ref）。
  - `TL_OPTS` 常量改为 `tlOpts` computed：`width: canvasWidth.value`，其余字段值照抄旧 `TL_OPTS`（40/40/190/30/30/12）。
  - `layout` computed 改为 `timelineLayout(layoutInput.value, tlOpts.value)`；`trunk`/`ticks`/`renderedNodes` 链路不动（几何全部随 layout 输出）。
  - 新增 `widthScale` computed：`canvasWidth.value / 520`。
  - ResizeObserver：`watch(graphWrapRef, ...)`——ref 变为元素时新建 observer 观察（回调里 `canvasWidth.value = Math.max(320, Math.round(entry.contentRect.width))`），变为 null 时 disconnect（图谱视图 v-else-if 卸载/重建必须重绑）。`onUnmounted` 里兜底 disconnect。
  - 320 下限理由：容器缩到比布局 `leftMargin+rightMargin+minTextPx` 还窄时防止负可用宽。

- [ ] **Step 2: 模板部分接动态宽度**

  - `.graph-wrap` 加 `ref="graphWrapRef"`。
  - `<svg>` 的 `viewBox="0 0 520 380"` 改为 `:viewBox="\`0 0 ${canvasWidth} 380\`"`（模板字符串绑定；高度固定 380 与 layout `DEFAULTS.height` 一致）。
  - 星点 circle 的 `:cx="s[0]"` 改为 `:cx="s[0] * widthScale"`（y/r/opacity 不动）。
  - `preserveAspectRatio="xMidYMid meet"` 保留；CSS `.brain-graph` 的 `width:100%; height:auto` 保留（viewBox 宽随容器，比例锁定后 height 稳定约 380px 等效）。

- [ ] **Step 3: 编译验证**

  Run: `node scripts/verify-dashboard-sfc.mjs`
  Expected: 全部组件编译零错误 + 绑定对照通过（新增绑定 `canvasWidth`/`graphWrapRef`/`tlOpts`/`widthScale` 必须都有定义，否则对照器会 FAIL）+ 负向自检 PASS。

- [ ] **Step 4: 提交**

  ```bash
  git add src/components/dashboard/InsightStream.vue
  git commit -m "feat: 思维片段图谱画布响应式——实测容器宽度驱动布局，独占整行不再等比放大"
  ```

### Task 3: 思维片段列表视图双列网格

**Files:**
- Modify: `src/components/dashboard/InsightStream.vue`（`.entry-list` 与相关样式，约 719-727 行区域）

**Interfaces:**
- Consumes: Task 2 后的同一文件（纯 CSS 改动，无脚本接触）。
- Produces: `.entry-list` 由单列 flex 改为 auto-fill 网格；模板与 script 零改动。

- [ ] **Step 1: 改样式**

  `.entry-list` 改为：

  ```css
  .entry-list {
    max-height: 420px;
    overflow-y: auto;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
    gap: 8px;
    align-items: start;   /* 条目高度不齐：矮条目不被拉伸到行高 */
    padding: 2px;
  }
  ```

  `.entry-item` 样式不动（`border/padding/cursor` 与宽度无关）。

- [ ] **Step 2: 编译验证**

  Run: `node scripts/verify-dashboard-sfc.mjs`
  Expected: 全部通过（同 Task 2 标准）。

- [ ] **Step 3: 提交**

  ```bash
  git add src/components/dashboard/InsightStream.vue
  git commit -m "feat: 思维片段列表视图双列网格，窄窗口自动回落单列"
  ```

### Task 4: 浏览器目检验收
**Files:** 无代码改动（只读验收）。

- [ ] **Step 1: OpenChamber 浏览器面板打开 http://localhost:5173，逐项核对**

  - 首页无「失败 / 中断会话」卡；思维片段卡独占第一行。
  - 图谱视图：节点横向铺满整行，画布高约 380px 等效（不出现约 2.6 倍放大、文字巨大）。
  - 视图切换图谱 ↔ 列表再切回：布局不残留旧宽度。
  - 列表视图：双列网格、条目高度不齐无拉伸。
  - 窗口拖窄再拖宽：画布随宽度重排、列表回落单列再恢复双列。

- [ ] **Step 2: 工作日记 + 思维片段记录**（硬性要求：`~/.config/opencode/amui/notes/2026-12-10.md` 追加本轮；`bash ~/.config/opencode/amui/insight.sh ...` 记关键决策）

---

### Task 5: 时间主轴簇级等距 + 大簇 dot 越界修复（终审 Important 1 合流）

**Files:**
- Test: `src/utils/timelineLayout.test.js`（新增 3 个用例 + 更新用例 4 断言）
- Modify: `src/utils/timelineLayout.js`（簇心等距定位、刻度反解、effStep 超大簇压缩）

**Interfaces:**
- Consumes: 既有 `timelineLayout(entries, opts)` 签名与返回结构不变（调用方零改动）；既有测试 15 用例中仅用例 4 语义随方案更新，其余保持全绿。
- Produces: 簇心 `clusterX = leftMargin + usableW * (ci + 0.5) / N`（N 为簇数，首尾内缩半格）；`groups[].x` 同步；刻度 = 主轴视觉等距 5 点 + 簇心↔簇均时线性插值反解真实时间（N=1 时全部标簇均时）；`effStep = min(dotStep, usableW * 0.9 / N / max(1, n - 1))`，`dotBase` 直接取等距簇心（不再 clamp，倒置缺陷根治）。

- [ ] **Step 1: RED——写 3 个失败用例 + 更新用例 4**

  - 用例「簇心等距：长空档不再撕裂」：凌晨 2 条（间隔 1 分钟）+ 8 小时空档 + 下午 5 条（间隔 5 分钟），断言两簇簇心分别在可用宽 25%/75% 位置（±1px），主轴不再出现大片端部空白。
  - 用例「刻度视觉等距且标真实时间」：同构造，断言 5 个刻度 x 等距 110px、首刻度标 t0（00:00）、末刻度标下午簇均时（08:15）、中间 label 单调不减、两端钳制。
  - 用例「超大簇 dot 不越界（54 条 × 320 宽）」：54 条相邻 1 秒聚单簇，断言所有 dotX ∈ [leftMargin, width-rightMargin] 且跨度 ≤ usableW。
  - 用例 4 更新：全同时间 11 条 → 断言单簇居中、相邻 dotX 间距 ≥ 7、全部在画布内（原「相邻 clusterX ≥ 30」断言随簇级等距语义废弃）。

- [ ] **Step 2: 跑测试确认失败**

  Run: `node --test src/utils/timelineLayout.test.js`
  Expected: 用例 4 与 3 个新用例 FAIL，其余 14 个既有用例 PASS。

- [ ] **Step 3: GREEN——实现**

  - 聚簇逻辑不变（相邻线性 x 距 < clusterGap 归簇，rawX 仅用于聚簇判断）；簇心循环改为：`clusterX = leftMargin + usableW * (ci + 0.5) / N`，簇均时间 `clusterT` 存入数组供刻度反解。
  - `dotBase = clusterX`（等距簇心必在画布内）；`effStep = n > 1 ? Math.min(dotStep, usableW * 0.9 / N / (n - 1)) : dotStep`，`spread` 与 `dotX` 用 `effStep`。
  - 刻度：`tAt(x)` 按「相邻簇心之间线性插值簇均时、两端钳制」反解；5 个刻度 x = leftMargin + usableW × i/4；`t1 > t0` 才生成（N=1 且时间跨度零时无刻度，与现状一致）。
  - 删除不再使用的旧线性簇心赋值与旧刻度线性公式。

- [ ] **Step 4: 跑测试确认全绿**

  Run: `node --test src/utils/timelineLayout.test.js`
  Expected: 18 用例全 PASS（15 既有其中用例 4 更新 + 3 新增），fail 0。

- [ ] **Step 5: 组件级回归 + 提交**

  Run: `node scripts/verify-dashboard-sfc.mjs`
  Expected: 全部通过。

  ```bash
  git add src/utils/timelineLayout.js src/utils/timelineLayout.test.js
  git commit -m "feat: 时间主轴簇级等距——簇心均匀铺开消除长空档撕裂，超大簇 dot 压缩不越界，刻度反解真实时间"
  ```

---

### Task 6: 图谱交互扫视增强包（hover 预览卡 + 标签叶可点过滤 + 空白点击清除）

**Files:**
- Modify: `src/components/dashboard/InsightStream.vue`（template graph 区 + script 交互状态 + style）

**Interfaces:**
- Consumes: 既有 `hoverId`、`renderedNodes`（含 branchEnd/trunkY/side/title/tags/entry）、`toggleTagFilter`、`activeTag`、`clearTagFilter`、`formatTime`。
- Produces: `hoverEntry` computed（hoverId 对应条目）；`previewPos` computed（卡片定位样式对象，含边缘翻转）；`onCanvasClick(e)`（closest 判定非节点/叶时清 activeTag）；entry-node 与 leaf 的 click 均 `.stop`。

- [ ] **Step 1: script 交互状态**

  - `hoverEntry`：`renderedNodes.find(n => n.id === hoverId.value)?.entry ?? null`。
  - `previewPos`：以 hover 节点 branchEnd.x 为水平锚、trunkY 为垂直锚；水平 `left = branchEnd.x`，`transform` 按节点 x 占比 > 0.72 时 `translateX(calc(-100% - 10px))` 否则 `translateX(10px)`；垂直：side === 'up'（枝干朝上）时卡片放主轴上方（`bottom` 定位）否则下方（`top` 定位）。返回 `{ left, top, transform }` 样式对象。
  - `onCanvasClick(e)`：`if (e.target.closest?.('.entry-node, .leaf, .preview-card')) return`，否则 `activeTag.value = null`。

- [ ] **Step 2: template 接线**

  - `<svg>` 加 `@click="onCanvasClick"`。
  - entry-node 的 `@click` 改 `@click.stop="openView(n.entry)"`。
  - leaf 的 `<g>` 加 `class="leaf leaf-click"` 与 `@click.stop="toggleTagFilter(t.text)"`（全量 text，非截断 shown）。
  - `.graph-wrap` 内（svg 之后）加预览卡：

  ```html
  <div v-if="hoverEntry" class="preview-card" :style="previewPos">
    <div class="preview-title">{{ hoverEntry.title || '（无标题）' }}</div>
    <div class="preview-meta">{{ (hoverEntry.tags || []).join(' · ') }} · {{ formatTime(hoverEntry.updatedAt) }}</div>
    <div class="preview-body" v-if="hoverEntry.body">{{ hoverEntry.body }}</div>
  </div>
  ```

- [ ] **Step 3: style**

  - `.preview-card`：绝对定位、`pointer-events: none`、深底 `#1b1b1f`、白 0.35 描边、圆角 8、阴影、最大宽 240px、过渡 0.15s；`.preview-title` 12px/600 白；`.preview-meta` 10px 灰、超出省略；`.preview-body` 11px 锌灰、`-webkit-line-clamp: 2`。
  - `.leaf-click`：`cursor: pointer`、`pointer-events: auto`（覆盖原 leaf text 的 none 需单独处理 text 保持 none、命中靠 g 内透明热区或 text 改 auto），hover 提亮。

- [ ] **Step 4: 编译验证**

  Run: `node scripts/verify-dashboard-sfc.mjs`
  Expected: 全部通过（新增绑定 hoverEntry/previewPos/onCanvasClick 必须有定义，否则对照器 FAIL）。

- [ ] **Step 5: 提交**

  ```bash
  git add src/components/dashboard/InsightStream.vue
  git commit -m "feat: 图谱扫视增强——hover 预览卡、标签叶点击过滤、空白点击清除过滤"
  ```

---

### Task 7: 时间线近一月窗口（30 天滚动窗口，只裁图谱展示层）

**Files:**
- Modify: `src/components/dashboard/InsightStream.vue`（script 窗口 computed + graphData/layoutInput 改源 + 模板窗口空态）

**Interfaces:**
- Consumes: 既有 `store.insightEntries`（全量）、`buildEdges`（红线：仍吃全量，DF 阈值不漂移）、`filteredEntries`（列表视图，保持全量）。
- Produces: `windowedEntries` computed（`createdAt >= now - 30d` 的条目，兜底 id 用窗口内下标——已核实 buildEdges 边端点只用真实 id，兜底 id 不参与边匹配，两通道同源即一致）；`graphData.nodes` 与 `layoutInput` 改吃窗口子集；模板新增窗口空态（全量有数据但窗口内无片段时）。

- [ ] **Step 1: script**——新增 `WINDOW_MS` 常量与 `windowedEntries` computed（中文注释写明红线边界）；`graphData` 仅 nodes 行改 `windowedEntries.value`（buildEdges 输入不动）；`layoutInput` 改 `windowedEntries.value`。

- [ ] **Step 2: template**——graph-canvas 内 svg 加窗口空态分支（`v-if="windowedEntries.length === 0"` 小字提示 + svg `v-else`）。

- [ ] **Step 3: 验证**——`node scripts/verify-dashboard-sfc.mjs`（新绑定 windowedEntries 进对照）全过 + dev 日志 HMR 干净。

- [ ] **Step 4: 提交**

  ```bash
  git add src/components/dashboard/InsightStream.vue
  git commit -m "feat: 时间线近一月窗口——图谱只展示近 30 天片段，边计算与列表保持全量"
  ```

---

### Task 8: 跨天分隔线（日期区分方案 A：簇间淡虚线 + MM-DD 小字）

**Files:**
- Test: `src/utils/timelineLayout.test.js`（新增 2 个用例）
- Modify: `src/utils/timelineLayout.js`（daySplits 输出 + fmtDate）
- Modify: `src/components/dashboard/InsightStream.vue`（daySplits computed + svg 分隔线层 + style）

**Interfaces:**
- Consumes: 既有簇心数组 centers 与簇均时间 clusterTimes（Task 5 产出）。
- Produces: `layout.daySplits: [{ x, label }]`——相邻簇均时间「本地日期」不同时，在两簇心中点输出分隔（x = (centers[i-1]+centers[i])/2，label = 后簇日期 MM-DD 本地时区）；组件只画线不算几何（规格红线）。

- [ ] **Step 1: RED**——用例「跨天分隔线画在两簇中点标次日日期」（今天 23:50 + 次日 00:10 本地时区构造，断言 daySplits 长 1、x 为两簇心中点、label 为次日 MM-DD 动态计算值）；用例「同日多簇与单簇无分隔」（断言 daySplits 空）。跑 node --test 确认新用例 FAIL、既有 18 用例 PASS。

- [ ] **Step 2: GREEN**——timelineLayout 成员几何循环里已有 centers/clusterTimes，循环后生成 daySplits（日期比较用本地 toDateString 口径，fmtDate 输出 MM-DD）；返回对象加 daySplits 字段。跑 node --test 确认 20 用例全 PASS。

- [ ] **Step 3: 组件接线**——daySplits computed；svg 内主轴后加分隔线层（虚线贯穿 y 45→215、标签 x+6/y38）；.day-split 样式（0.15 虚线 + 0.5 灰标签）。

- [ ] **Step 4: 验证 + 提交**——`node scripts/verify-dashboard-sfc.mjs` 全过 + HMR 干净；提交 `feat: 时间线跨天分隔线——相邻簇跨本地日期时画淡虚线并标注 MM-DD`。

---

### Task 9: hover 脉冲光环（节点悬停强化，用户重选后定为方案 B）

**Files:**
- Modify: `src/components/dashboard/InsightStream.vue`（entry-node 模板加光环 circle ×3 + .halo 样式 + 涟漪动画 + reduced-motion 降级）

**Interfaces:**
- Consumes: 既有 `n.dotX`/`n.trunkY` 绑定（光环与 dot 同心，零新几何计算）；涟漪动画用 transform scale + opacity（fill-box 同既有 dot 放大做法），不动画 SVG r 属性。
- Produces: `.halo-in`（r10 白 0.55）/ `.halo-out`（r15 白 0.22）hover 淡入；`.halo-ripple`（r10 白 0.5）hover 时播一次 `ripple-out` 0.5s 扩散（scale 1→2.2 + opacity 0.5→0，both 停终态）；reduced-motion 下涟漪停播压掉、降级为静态双环。纯视觉层无单测，验证走 verify 脚本。

- [ ] **Step 1: 模板**——entry-dot 后加光环 circle ×3（halo-in/halo-out/halo-ripple，绑定同 dot）。光环非 first-child，不被 `circle:first-child` dot 放大规则误伤。
- [ ] **Step 2: 样式**——.halo 基础（fill:none、pointer-events:none、opacity:0、transition 0.18s）+ in/out 描边 + ripple keyframes + `.entry-node:hover .halo { opacity: 1 }`；reduced-motion 块补涟漪停播压透明 + transition:none。
- [ ] **Step 3: 验证 + 提交**——`node scripts/verify-dashboard-sfc.mjs` 全过 + HMR 干净；提交 `feat: 图谱节点 hover 脉冲光环——双环锁定感加一次涟漪扩散，减弱动态效果自动降级`。

---

### Task 10: 簇内 dot 自适应铺开（数据少时稀疏、多时紧凑）

**Files:**
- Test: `src/utils/timelineLayout.test.js`（新增 2 个用例）
- Modify: `src/utils/timelineLayout.js`（effStep 公式：固定 ≤9px → 领地自适应）

**Interfaces:**
- Consumes: 既有 centers/usableW/N（Task 5 等距布局产出）。
- Produces: `effStep = n>1 ? min(max(dotStep, territory*0.55/(n-1)), territory*0.85/(n-1)) : dotStep`——territory=usableW/N。下限保 dotStep=9（相邻枝干胶囊距 ≥7 语义不变），上限领地 85%（防撞邻簇；旧 0.9 收紧）。单成员钉簇心不变；越界防线（dotBase=等距簇心）结构不变。

- [ ] **Step 1: RED**——用例「数据少时簇内 dot 铺开」（2 簇：3 条近邻 + 1 条远端，断言近邻簇相邻 dotX 间距 ≥ 25，旧逻辑 9px 必 FAIL）；用例「数据多时紧凑且不越领地」（54 条×320 单簇，断言 spread ≤ territory×0.85，旧逻辑 0.9 封顶必 FAIL）。跑 node --test 确认新用例 FAIL、既有 20 用例 PASS。

- [ ] **Step 2: GREEN**——改 effStep 公式 + 注释。跑 node --test 确认 22 用例全 PASS（既有用例 4/19 数值推演均兼容）。

- [ ] **Step 3: 验证 + 提交**——`node scripts/verify-dashboard-sfc.mjs` 全过；提交 `feat: 簇内 dot 步距随簇领地自适应——数据少时铺开稀疏，多时紧凑不越领地`。

---

### Task 11: 修复项目概览偶发刷不出数据（响应式断链 bug）

**Files:**
- Modify: `src/components/dashboard/ProjectStats.vue`（script 一行：顶层解包改 computed）

**根因（侦察已确认）:**
`const projects = store.workspaceProjects` 在 setup 顶层一次性解包——Pinia setup store 的 ref 经 store 访问返回当时 `.value` 数组引用；`loadWorkspaceProjects()` 后续整体替换 `.value` 指向新数组后，组件常量仍持旧引用。首次打开首页（store 为空数组时挂载）必然永远显示空（无报错、静默空，与「有时候刷不出」吻合）；组件重挂载时 store 恰有旧数据则显示旧数据。全项目仅此一处顶层解包（其余组件均在 computed/函数内访问 store，响应式安全）。

- [ ] **Step 1:** `const projects = computed(() => store.workspaceProjects)`（import computed；模板零改动，computed 模板内自动解包）。
- [ ] **Step 2:** verify 全过 + 提交 `fix: 项目概览刷不出数据——store 顶层解包断链改 computed 保持响应式`。

---

### Task 12: 会话记录点击查看对话上下文（用户确认：现在做，文本为主 + 工具调用可展开）

**Files:**
- Modify: `src/components/project/SessionTimeline.vue`（卡片点击 + 消息对话框 + 渲染逻辑，单文件）

**Interfaces（真实接口探测已确认，非猜测）:**
- Consumes: `client.session.messages({ sessionID, limit })` → `{ data: [消息], cursor }`（SDK 返回 {data} 包装，与 session.list 同构，usage.js rList.value.data 同款处理）。消息形状：`{ id, time:{created,...}, type:'user'|'assistant', agent, model, content:[段] }`；段类型 `text{text}` / `reasoning{text}` / `tool{id,name,executed,state,time}`。
- Produces: `openSession(session)`（拉消息 + 弹窗）；`activeSession`/`messages`/`dialogLoading` 状态；消息按 time.created 正序；text 段直接渲染，reasoning 段忽略（文本为主），tool 段聚合成该消息下方「⚙ N 次工具调用」折叠行（点击展开工具名列表）；limit '200'，超出提示。无单测（对话框交互），验证走 verify 编译 + 用户目检。

- [ ] **Step 1: script**——状态与 openSession（错误 ElMessage、正序排序、解包 .data）+ formatClock。
- [ ] **Step 2: template**——session-card 加 @click 与 hover 提示；el-dialog（680 宽、正文 60vh 滚动、v-loading、空态）。
- [ ] **Step 3: style**——卡片 cursor:pointer/hover 提升、用户/助手气泡、工具折叠行。
- [ ] **Step 4: verify 全过 + 提交 `feat: 会话时间线点击查看对话上下文——文本为主工具调用可展开`。**

---

### Task 13: 修会话消息 SDK 方法名 + 会话上下文对话框抽共享组件 + 首页最近会话接入

**Files:**
- Modify: `src/components/project/SessionTimeline.vue`（修方法名 + 对话框内联实现改用共享组件）
- New: `src/components/project/SessionMessagesDialog.vue`（共享：拉消息 + 渲染 + 工具折叠）
- Modify: `src/components/dashboard/TokenStats.vue`（最近会话展示卡加点击接入）
- Modify: `scripts/verify-dashboard-sfc.mjs`（编译范围扩 src/components/project）

**Interfaces（SDK 组装层源码确认，修正 Task 12 的猜测错误）:**
- 真实调用路径是 `client.message.list({ sessionID, limit })`（adaptClient 顶层 `message: adaptGroupMessage(...)`，adaptGroupMessage 返回 `{ list }`）——Task 12 写的 `client.session.messages` 不存在（即用户报错 client.session.messages is not a function 的根因）。
- 共享组件契约：props `sessionId`（String）、`title`（String），`v-model` 控制显隐；内部 watch 弹开即拉取，text 段正文 / tool 段折叠 / reasoning 忽略逻辑随组件迁移。

- [ ] **Step 1:** 新建 SessionMessagesDialog.vue（逻辑自 SessionTimeline 迁移 + 方法名修正 + sessionId/visible watch）。
- [ ] **Step 2:** SessionTimeline 瘦身（openSession 只置状态，对话框与拉取逻辑删除改用共享组件）。
- [ ] **Step 3:** TokenStats 最近会话卡 @click + hover 提示 + 接入共享对话框。
- [ ] **Step 4:** verify 脚本加 project 目录扫描 + 全部通过 + HMR 干净 + 提交 `fix: 会话消息接口改用 client.message.list 并抽共享对话框组件，首页最近会话卡接入点击查看`。

---

### Task 14: 项目概览改用 IntelliJ IDEA 打开（jetbrains:// URL 协议）

**Files:**
- Modify: `src/components/dashboard/ProjectStats.vue`（openProject 改 URL 协议 + 提示语）

**Interfaces（本机实测确认）:**
- `open 'jetbrains://idea/open?project=<绝对路径>'` 已实测唤起本机 IntelliJ IDEA.app（JetBrains IDE 默认注册 jetbrains:// 协议；IDEA 2020+ 支持 /open?project=）。纯前端实现，不依赖 docs.open RPC（其处理器在 OpenChamber app.asar 内，不可改——签名应用包红线）。
- `store.openDoc` 保留：DocumentTree（工作文档）仍在用，不受影响。

- [ ] **Step 1:** openProject 改 `window.location.href = 'jetbrains://idea/open?project=' + encodeURIComponent(project.path)`（自定义协议不导航页面，未注册时浏览器仅弹提示不跳走）；注释与成功提示改为 IDEA；tooltip「在 VSCode 打开」→「在 IntelliJ IDEA 打开」。
- [ ] **Step 2:** verify 全过 + HMR 干净 + 提交 `feat: 项目概览点击改用 IntelliJ IDEA 打开——jetbrains 协议唤起本机 IDEA`。

---

### Task 15: 首页重构——方案一「文档工作台」（用户三选一拍板）

**Files:**
- Modify: `src/components/dashboard/Dashboard.vue`（删欢迎栏 + workbench 双栏布局）
- Modify: `src/components/dashboard/TokenStats.vue`（卡头并入今日三数）
- Delete: `src/components/dashboard/WelcomeSection.vue`（仅 Dashboard 一处引用，孤儿文件随删）
- Modify: `scripts/verify-dashboard-sfc.mjs`（taskFiles 清单去 WelcomeSection）

**设计（用户在线框图三选一，选方案一）:**
- 顶部欢迎栏删除；「今日会话 / 今日 Token / 今日时长」三数搬进 TokenStats 卡头（数据源 usageStore.sessions，工具函数 usageAgg.js 已共享 export，WelcomeSection 的 sessionStats computed 平移）。
- 思维片段（InsightStream）保持全宽顶部（图谱 380px 固定高）。
- 新 workbench 行：左 = 工作文档（DocumentTree）`height: calc(100vh - 头部与思维片段占用)`，全高常驻；右 = 右栏纵向堆叠 项目概览 / 会话记录 / Token 统计 / 快捷操作（自然高度）。
- DocumentTree 卡片已是 height:100% + flex + 内部 scrollbar(height:100%)——外层容器给高即生效，零改动。
- 响应式：≤1100px 回落单列（工作文档先全宽，高度改 auto/视口比例）。

- [ ] **Step 1:** Dashboard.vue 布局改造 + 删 WelcomeSection 文件 + TokenStats 并入今日三数 + verify 清单更新。
- [ ] **Step 2:** verify 全过 + HMR 干净 + 提交 `feat: 首页重构文档工作台布局——删欢迎栏工作文档全高左栏今日三数并入Token卡`。

---

### Task 16: 项目概览卡内上下分区——下半接入项目文档列表（用户确认形态）

**Files:**
- Modify: `src/components/dashboard/ProjectStats.vue`（上半项目列表不变 + 分隔线下半项目文档列表）

**Interfaces:**
- 数据：`store.docsGroups`（rpc.docsTree → groups[]，分组 rootId: global/httpfile/apollo/project）；「项目文档」= rootId==='project' 组（rootTitleMap: ~/Desktop/WorkStation/AgentManangeUI）。树节点字段 id/label/isDir/children/path/mtime。
- 响应式红线：docsGroups 必须 computed 读 store（ProjectStats 刚修过顶层解包断链坑，不重犯）。
- 加载守卫：docsLoaded 为 false 时才调 store.loadDocs（首页 DocumentTree 也会拉，避免双拉；两者共享 store 状态互为驱动）。
- 交互取舍（本轮从简）：条目点击 → store.openDoc('project', path) VSCode 打开（复用现有 RPC）；完整预览在左栏工作文档树已有，概览卡不重复造预览对话框。目录条目可展开一层。

- [ ] **Step 1:** ProjectStats 上下分区：上半项目列表 + 分隔线 + 「项目文档」小节（两级列表：顶层文件直接列、目录点击展开一层；max-height 内滚动防右栏被顶过长）。
- [ ] **Step 2:** verify 全过 + 提交 `feat: 项目概览卡上下分区接入项目文档列表——复用docsTree数据VSCode打开`。

---

### Task 17: 工作文档模块新增「方案文档」分组（前端独立数据源）

**Files:**
- Modify: `src/components/dashboard/DocumentTree.vue`（加载时追加方案文档组 + 预览分支 + VSCode 按钮按组隐藏）

**Interfaces（实测确认）:**
- amui docs.tree 白名单写死在 OpenChamber 混淆代码（asar 全量解包 grep 无明文、无配置文件），**不可改**——方案文档组走 OpenCode server 文件 API：`client.file.list({ path })` 可列任意绝对路径（返回 {path 相对 Users 根, type: 'directory'|'file'}，目录带尾斜杠）；`client.file.read({ path })` 返回字节序数对象（Object.values + TextDecoder 转文本）。
- 方案文档根：`/Users/lizhengkai/Documents/Project/project_doc`（全局 AGENTS.md 已定规则；现有 bitex-uc / bitex-api-verify / hongkong-finance / rc-server 四项目子目录）。
- 组形状对齐 docs.tree：{ rootId: 'projectdoc', children: [{id, label, path 绝对, isDir, children}] }；rootId==='projectdoc' 的条目：预览走 file.read（复用现有对话框与 markdown 渲染），VSCode 打开按钮隐藏（amui docs.open 白名单外必拒）。

- [ ] **Step 1:** loadDocuments 追加方案文档组（递归列目录，深度限 4，失败降级为无该组）+ rootTitleMap 路径提示。
- [ ] **Step 2:** 预览分支（file.read 字节转文本）+ VSCode 按钮按组隐藏（行内与预览 footer 两处）。
- [ ] **Step 3:** verify 全过 + 提交 `feat: 工作文档模块新增方案文档分组——fileAPI独立数据源支持预览`。

---

### Task 18: 首页补三模块——顶部状态条 + 活跃会话 + 工作日记流（用户三选）

**Files:**
- New: `src/components/dashboard/StatusBar.vue`（顶部全宽细状态条：服务状态/版本/主机/延迟/活跃会话数）
- New: `src/components/dashboard/ActiveSessions.vue`（右栏卡：session.active ∩ session.list 联查标题，点击复用 SessionMessagesDialog 看上下文）
- New: `src/components/dashboard/NotesFeed.vue`（右栏卡：notes.list 最近 5 天日记，点开 notes.read 全文对话框）
- Modify: `src/components/dashboard/Dashboard.vue`（接入三组件 + 刷新链）
- Modify: `scripts/verify-dashboard-sfc.mjs`（taskFiles 清单加三个新组件）

**Interfaces（实测确认）:**
- `client.session.active()` → `{ [sesId]: { type: 'running' } }` 键值对；标题/时间从 usageStore.sessions（session.list 数据）按 id 联查。
- `amui notes.list` → `[{ date: 'YYYY-MM-DD', title }]`（output 顶层数组）；`notes.read({ date })` 读全文。
- StatusBar 数据源 = usageStore 现成字段（info.version/hostname/pid、latency、unavailable）+ connectionStore.status——零新接口。
- SystemStatus.vue 保持闲置（信息与 StatusBar 重叠，完整版卡后续可复用）。

- [ ] **Step 1:** 三个新组件（StatusBar 细条 40px；ActiveSessions 空态「无运行中会话」；NotesFeed 列表+全文对话框）。
- [ ] **Step 2:** Dashboard 接入（状态条顶部、活跃会话右栏第一卡、日记右栏第 4）+ 刷新链接入 + verify 清单更新。
- [ ] **Step 3:** verify 全过 + 提交 `feat: 首页补系统状态条活跃会话监控与工作日记流三模块`。

---

### Task 19: 删首页工作日记与活跃会话模块，健康检测收归顶部状态条

**Files:**
- Modify: `src/components/dashboard/Dashboard.vue`（删两卡 import/模板/ref/刷新链调用）
- Delete: `src/components/dashboard/ActiveSessions.vue`、`src/components/dashboard/NotesFeed.vue`
- Modify: `scripts/verify-dashboard-sfc.mjs`（清单删两项）
- Modify: `src/components/dashboard/StatusBar.vue`（注释校正：活跃会话数数据源说明）

**要点:**
- usage store 的 activeSessionMap/activeSessionCount/loadActiveSessions 保留——状态条「活跃会话 N」继续由 Dashboard 刷新链供数（loadUsage 后调 loadActiveSessions）
- SessionMessagesDialog 为 project 共享组件，删 ActiveSessions 不影响
- 状态条信息 = 服务状态/版本/主机/延迟/活跃会话数，即现有全部健康检测能力

- [ ] **Step 1:** 删两卡与全部引用，verify 清单同步，状态条注释校正。
- [ ] **Step 2:** verify 全过 + 提交 `refactor: 删首页工作日记与活跃会话模块健康检测收归状态条`。

---

### Task 20: 思维片段标签区防堆积——频次排序 + Top 12 截断 + 展开/收起

**背景（数据实测）:** 47 条片段聚出 73 个唯一标签，77% 只出现 1 次；tagChips 全量平铺永不收敛。

**Files:**
- Modify: `src/components/dashboard/InsightStream.vue`（tagChips 排序改造 + showAllTags 状态 + 更多/收起按钮 + activeTag 强制可见）

**要点:**
- tagChips 按频次倒序、同频按名称排；visibleTagChips = showAllTags ? 全量 : 前 12
- 总数 > 12 时末尾显示「+N 更多 ▾ / 收起 ▴」
- 被选中的 activeTag 即使不在 Top 12 也强制显示（防收起后选中的标签消失，过滤提示条仍在兜底）
- 纯展示层，不动历史数据

- [ ] **Step 1:** 实现排序/截断/展开与 activeTag 强制可见。
- [ ] **Step 2:** verify 全过 + 提交 `feat: 思维片段标签频次排序Top12截断防堆积可展开`。

---

### Task 21: 思维片段卡配色翻转——暗色系改白底黑字（与首页主题统一）

**Files:**
- Modify: `src/components/dashboard/InsightStream.vue`（容器底色/文字/边框/hover/accent/SVG 线条与节点配色全量翻转）

**要点:**
- 底色白、数据黑（用户明确口径）；激活态 accent 保留但调整为浅底下可读
- SVG 时间轴（主轴/节点/枝干/语义边/标签叶）同步翻转
- 纯样式，模板与逻辑不动

- [ ] **Step 1:** 样式全量翻转 + verify + 提交 `style: 思维片段卡配色翻转为白底黑字与首页主题统一`。

---
### Task 22: 思维片段图谱节点悬停交互升级（延迟预览 + 单击固定 + 卡内操作 + 键盘可达）
**来源:** 用户需求「光标移到节点后，优化UI交互方式」，三选拍板：悬停延迟 + 卡内操作按钮、单击固定预览、键盘可达。
**Files:**
- Modify: `src/components/dashboard/InsightStream.vue`
**要点:**
- 焦点状态拆分：hoverId（移入 120ms 后才生效，防密集节点误触）+ pinnedId（单击固定）；activeId = hoverId ?? pinnedId，高亮/预览/边签/星点退后统一读它
- 移出后 200ms 才关闭，留出鼠标滑进预览卡的时间；预览卡 pointer-events:auto，卡上介入取消关闭（悬停态也能点按钮）
- 单击节点 = 固定/取消固定（原单击打开原文改为卡内「查看原文」按钮）；点画布空白、卡内「取消固定」、Esc 三处清除
- 卡内操作：查看原文、复制正文（标题+空行+正文；剪贴板 API 被拒时回退隐藏 textarea + execCommand）、取消固定（仅固定态显示）
- 键盘可达：节点 g 加 tabindex=0 / role=button / aria-label；focus 立即聚焦（不走延迟）；Enter 打开原文、空格切换固定、Esc 清除；:focus-visible 用圆点外环表达焦点
- 固定态视觉：节点圆点实心加重、卡描边与阴影加深、标题旁「已固定」小标
- [ ] **Step 1:** 状态拆分与事件处理（延迟/关闭/固定/键盘）。
- [ ] **Step 2:** 预览卡操作按钮与样式、固定态视觉。
- [ ] **Step 3:** verify 全过 + 浏览器实测（悬停出卡、单击固定、移开保持、取消固定、复制、查看原文）。
