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
