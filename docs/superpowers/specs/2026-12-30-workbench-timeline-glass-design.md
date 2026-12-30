---
需求编号: REQ-20261230-WORKBENCH-TIMELINE-GLASS
规格编号: SPEC-20261230-WORKBENCH-TIMELINE-GLASS-V1
版本: v1.0
日期: 2026-12-30
covers: 工作台任务时间线 UI 优化方案 A「光轨玻璃」：淡蓝渐变底、蓝白渐变光轨轴线、半透明玻璃节点、亮蓝选中态、外环时间点圆点、玻璃文档 chip；浅色与深色两套配色，不改模板结构、坐标算法与数据请求
状态: 已实施待验收（2026-12-30）
---

# 工作台任务时间线「光轨玻璃」视觉改版规格

## 1. 背景与目标

1.1 现状：工作台 `/workbench` 任务时间线（`src/components/session/SessionGraphCanvas.vue`）为灰白底、2px 灰色轴线、白底胶囊节点、10px 圆点、金色选中（`#b8860b` / `#fdf6e3`），用户反馈样式单调。

1.2 已定方向：给出 5 套方案（光轨玻璃、夜航深色仪表、状态色带轨道 + 刻度尺、暖色手账纸、极简细线），用户在方案对比页选定方案 A「光轨玻璃」。

1.3 目标：不改变时间线交互、布局与坐标，只替换视觉材质——淡蓝渐变底加光晕、蓝白渐变光轨轴线、半透明毛玻璃节点、亮蓝选中态、带外环的圆点、玻璃质感文档 chip，并同步深色主题。

1.4 非目标：不改模板 DOM 结构；不改 JS 坐标常量（`AXIS_Y`、`CARD_H`、`LANE_STEP` 等）与布局计算；不改数据请求、轮询、后端 RPC 与 `plugin/`；不改点击节点展开 / 收起的动效逻辑；不改根会话行（`.sg-root-row`）与详情卡（`.sg-task-detail`）样式；不改任务卡片列表（`SessionGraphPage.vue`）；不改运行中节点气泡（`.sg-task-bubble`）的基础样式；不引入第三方依赖。

## 2. 接口规格

2.1 不新增、不修改任何后端 RPC 接口；不改 `plugin/`；不改前端组件对外 props / emits。

2.2 改动范围：`src/components/session/SessionGraphCanvas.vue` 的 `<style scoped>` 段，以及 `scripts/verify-session-graph-sfc.mjs` 中一条受影响的样式断言。

2.3 浅色主题 CSS 契约（选择器 → 生效值）：

- `.sg-timeline-scroll`：背景改为 `radial-gradient(60% 120% at 55% 50%, rgba(96, 165, 250, 0.14), transparent 70%), linear-gradient(180deg, #f8fbff 0%, #edf4ff 100%)`；`border-radius: 14px`；保留现有 `overflow-x: auto`、`overflow-y: hidden`、`padding: 0 14px 8px`。
- `.sg-timeline-title`：`display: inline-flex; align-items: center; gap: 6px;`；伪元素 `::before` 画 3px × 12px 蓝渐变竖条（`linear-gradient(180deg, #60a5fa, #2563eb)`，圆角 2px）。不改文字。
- `.sg-axis`：保持 `left: 21px; right: 21px; top: 150px; height: 2px; border-radius: 2px;` 的几何值不变（与圆点中心、连接线收尾对齐）；`background` 改为 `linear-gradient(90deg, rgba(191, 219, 254, 0) 0%, #bfdbfe 12%, #60a5fa 50%, #bfdbfe 88%, rgba(191, 219, 254, 0) 100%)`；`box-shadow: 0 0 10px rgba(96, 165, 250, 0.35)`。
- `.sg-stem`：`border-left-color` 由 `#cbd5e1` 改为 `#93c5fd`，虚线宽度不变。
- `.sg-dot-time`：`color` 由 `#64748b` 改为 `#7c8aa5`。
- `.sg-dot`：`border: 2px solid #fff` 保留；`box-shadow: 0 0 0 1px rgba(59, 130, 246, 0.22), 0 0 0 4px rgba(96, 165, 250, 0.16)`。状态底色保留语义色：完成 `#22c55e`、运行 `#3b82f6`、失败 `#ef4444`、等待 `#94a3b8`。新增 `.sg-dot:hover`：`box-shadow: 0 0 0 1px rgba(59, 130, 246, 0.35), 0 0 0 4px rgba(96, 165, 250, 0.25)`。
- `.sg-dot.st-running`：保留 `sg-enter-pop-center` 与 `sg-dot-pulse` 两条动画；`--sg-dot-ring` 改为 `0 0 0 1px rgba(37, 99, 235, 0.3), 0 0 0 5px rgba(59, 130, 246, 0.22)`。
- `.sg-dot.is-active`：`box-shadow: 0 0 0 2px #2563eb, 0 0 0 5px rgba(37, 99, 235, 0.18)`；`--sg-dot-ring` 取同一值（供运行中脉冲复用）。
- `.sg-task-node`：`border: 1px solid rgba(147, 197, 253, 0.55)`；`background: rgba(255, 255, 255, 0.78)`；`box-shadow: 0 4px 14px rgba(59, 130, 246, 0.10)`；新增 `backdrop-filter: blur(6px)` 与 `-webkit-backdrop-filter: blur(6px)`；几何（宽高上限、圆角 `20px 10px 10px 20px`、内边距、字号）不变。
- `.sg-task-node:hover, .sg-task-node:focus-visible`：`border-color: rgba(96, 165, 250, 0.85)`；`box-shadow: 0 6px 18px rgba(37, 99, 235, 0.16)`。
- `.sg-task-name`：`color` 由 `#374151` 改为 `#1e293b`。
- `.sg-task-node.st-failed`：`border-color: #fecaca`；`background: rgba(255, 248, 248, 0.85)`；文字 `#b91c1c` 保留。
- `.sg-task-node.st-running`：`border-color: #93c5fd`；`background: rgba(239, 246, 255, 0.82)`；保留 `sg-enter-pop` 与 `sg-task-glow` 两条动画；`::before` 波纹边框保留。
- `.sg-task-node.is-active`：`border-color: #2563eb`；`background: #ffffff`；`box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14), 0 6px 18px rgba(37, 99, 235, 0.20)`；`z-index: 3` 保留。选中态由金色改为蓝色。
- `.sg-doc-lane`：`border-top-color` 改为 `rgba(147, 197, 253, 0.45)`，虚线样式不变。
- `.sg-doc-title`：`color` 改为 `#334155`。
- `.sg-doc-chip`：`border-color: rgba(147, 197, 253, 0.55)`；`background: rgba(255, 255, 255, 0.78)`；`box-shadow: 0 1px 2px rgba(59, 130, 246, 0.06)`；几何不变。`:hover` 的 `border-color` 改为 `#60a5fa`；`.sg-doc-group.is-active .sg-doc-chip` 的 `border-color` 改为 `#2563eb`，`box-shadow` 改为 `0 1px 6px rgba(37, 99, 235, 0.22)`。
- `.sg-doc-more`：`color` 由 `#b8860b` 改为 `#2563eb`。

2.4 深色主题 CSS 契约（`html.dark` 覆盖，追加在既有深色区块内）：

- `html.dark .sg-timeline-scroll`：`background: linear-gradient(180deg, rgba(30, 41, 59, 0.55) 0%, rgba(15, 23, 42, 0.35) 100%)`。
- `html.dark .sg-axis`：保留 `background` 覆盖为 `linear-gradient(90deg, rgba(56, 189, 248, 0) 0%, rgba(56, 189, 248, 0.25) 12%, #38bdf8 50%, rgba(56, 189, 248, 0.25) 88%, rgba(56, 189, 248, 0) 100%)`；`box-shadow: 0 0 10px rgba(56, 189, 248, 0.35)`。
- `html.dark .sg-stem`：`border-left-color: rgba(96, 165, 250, 0.35)`。
- `html.dark .sg-dot.is-active`：`box-shadow: 0 0 0 2px #38bdf8, 0 0 0 5px rgba(56, 189, 248, 0.20)`；`--sg-dot-ring` 取同一值。
- `html.dark .sg-task-node`：`border-color: rgba(96, 165, 250, 0.28)`；`background: rgba(30, 41, 59, 0.60)`；`box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35)`。
- `html.dark .sg-task-node.st-failed` 与 `.st-running`：保留既有深色覆盖值，不修改。
- `html.dark .sg-task-node.is-active`：把现有琥珀色三行替换为 `border-color: #38bdf8`；`background: rgba(56, 189, 248, 0.14)`；新增 `box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.18), 0 6px 18px rgba(56, 189, 248, 0.28)`。
- `html.dark .sg-doc-lane`：`border-top-color: rgba(96, 165, 250, 0.28)`。
- `html.dark .sg-doc-chip:hover`：`border-color: rgba(56, 189, 248, 0.45)`；`html.dark .sg-doc-group.is-active .sg-doc-chip`：`border-color: rgba(56, 189, 248, 0.45)`。
- `html.dark .sg-doc-more`：`color: #38bdf8`。

2.5 验证脚本契约：`scripts/verify-session-graph-sfc.mjs` 中要求 `.sg-axis` 含 `background: #e2e8f0;` 的断言，改为匹配新渐变（保留 `left: 21px`、`right: 21px`、`top: 150px` 的几何检查）；其余对动画名、`prefers-reduced-motion`、圆点与节点 DOM 的断言保持通过。

2.6 保留的现有行为契约：`toggleTask` / `selectTask` / `collapseDetail` / `playDetailExpand` / `expandDetailHeight` / `clearDetailMotion`、`prefers-reduced-motion: reduce` 规则、节点 `sg-enter-pop` 进场动画、运行中节点与圆点动画、文档 chip 点击预览与选中同步均不改。

## 3. 字段校验规则

3.1 本次不涉及数据字段、表单与入参校验。

3.2 样式约束（实施与验收时逐条核对）：

- 几何不得变：`.sg-axis` 的 `left: 21px`、`right: 21px`、`top: 150px`、`height: 2px`；`.sg-task-node` 高 40px、最大宽 178px、圆角 `20px 10px 10px 20px`；`.sg-dot` 10px；`.sg-doc-chip` 高 28px；`.sg-timeline` 高 238px（含气泡 316px）。
- 对比度：浅色主题白底上正文文字 `#1e293b` 对白对比度 ≥ 7:1；深色主题沿用现有文字色变量（`--am-text`、`--am-text-muted`），不新增低对比度文字色。
- 状态色语义不得混用：完成绿（`#22c55e`）、运行蓝（`#3b82f6`）、失败红（`#ef4444`）、等待灰（`#94a3b8`）；选中态统一为亮蓝（浅色 `#2563eb`，深色 `#38bdf8`）。
- `backdrop-filter` 不被支持的浏览器自动退化为半透明白底，节点可读性不变。
- 不新增横向滚动条：新样式不得改变任何元素的占位宽高或外边距。
- `prefers-reduced-motion: reduce` 生效时，所有进场与状态动画关闭，视觉配色仍为方案 A。
- 不改 `SessionGraphPage.vue` 的 `.sg-task-card` 样式与断言。

## 4. 落库期望

不读写数据库、不写 localStorage、不调用写入类 RPC；本次改动不产生任何持久化数据。

## 5. 数据库设计

不涉及数据库表结构、索引与迁移脚本变更。

## 6. 验收标准

6.1 浅色主题下打开 `/workbench`：时间线区域显示淡蓝渐变底与光晕；轴线为蓝白渐变光轨带微光；节点为半透明玻璃胶囊带淡蓝细边与柔和投影；选中节点为亮蓝描边加外圈光晕；时间点圆点带淡蓝外环；运行中圆点与节点保留原有脉冲与呼吸动画；文档泳道分隔线、chip 与「+N」与节点同色系。

6.2 深色主题下时间线区域显示深蓝渐变底、亮蓝光轨、深色半透明节点与天蓝选中态，无琥珀色残留（`.sg-task-node.is-active`、`.sg-doc-chip:hover`、`.sg-doc-group.is-active .sg-doc-chip`、`.sg-doc-more`、`.sg-dot.is-active` 均已改为天蓝系）。

6.3 交互无回归：点击节点或圆点展开 / 收起详情卡及放大缩回动效正常；点击文档 chip 打开预览并同步选中；agent 头像筛选时节点与文档置灰正常；hover 状态正常；首屏进入动画正常。

6.4 验证通过：`node scripts/verify-session-graph-sfc.mjs`、`node scripts/verify-session-graph.mjs`、`node scripts/verify-project-docs-sfc.mjs`、`node scripts/verify-workbench-project-docs-sfc.mjs` 全部 PASS；`npm run build` 无错误；无头 Chrome 截取浅色与深色时间线图核对，且页面滚动宽度与改动前一致（无横向滚动条）。

6.5 改动范围仅限 `src/components/session/SessionGraphCanvas.vue` 与 `scripts/verify-session-graph-sfc.mjs`；无后端、无 `plugin/`、无数据请求变更。


## 7. 实施记录（2026-12-30）

- 改动文件仅两个：`src/components/session/SessionGraphCanvas.vue`（`<style scoped>` 浅色与 `html.dark` 深色共 25 处样式替换）、`scripts/verify-session-graph-sfc.mjs`（`.sg-axis` 断言改为匹配蓝白渐变，保留 left/right 21px、top 150px、height 2px 几何检查）。
- 验证脚本：verify-session-graph-sfc 297 项 PASS 0 FAIL；verify-session-graph 245/0；verify-project-docs-sfc 43/0；verify-workbench-project-docs-sfc 69/0；`npm run build` 输出 `✓ built in 1.59s`。
- 无头 Chrome 实测（1400x1300，浅色与深色各一次）：16 个任务节点；页面 scrollWidth 1400 等于 clientWidth 1400（无横向滚动条）；轴线 left 21px、top 150px、height 2px 未变，背景为蓝白渐变且带 10px 光晕；时间线滚动容器底为渐变加光晕、圆角 14px；选中节点尺寸 178×40、边框 #2563eb、底 #ffffff、阴影蓝环加蓝影、backdrop-filter blur(6px)；深色主题选中节点边框 #38bdf8、底 rgba(56, 189, 248, 0.14)、阴影天蓝，选中圆点 #38bdf8；文档 chip 高 28px、淡蓝边与半透明白底；标题前竖条 3×12px 蓝色渐变。
- 截图抽查：浅色主题淡蓝底、光轨轴线、玻璃节点、亮蓝选中正常；深色主题深蓝底、天蓝光轨与选中正常，无金色或琥珀色残留。
