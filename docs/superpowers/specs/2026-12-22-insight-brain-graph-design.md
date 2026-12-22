> 需求编号：REQ-2026-12-22-INS-01
> 规格编号：SPEC-2026-12-22-INS-01
> 版本：v1.0
> 日期：2026-12-22
> covers：首页 Agent 思维片段「大脑思考式关系图谱」视觉与交互（脑区聚类、中央思维中枢、语义光丝/流动脉冲、词面细丝、标签过滤、悬停回路高亮、点击固定详情卡）

# 思维片段：大脑思考式关系图谱设计

## 背景与目标

用户先要求「效果很不错的关系图谱，类似大脑思考的那种」，确认了深色脑网络效果图后要求「按这版大脑思考式关系图谱实现」。本次用大脑思考式关系图谱替换原时间主轴枝干视图，数据层与接口层不动。

目标：

1. 片段按标签聚成脑区光晕，簇内节点按黄金角螺线散开，中央是「思维中枢」。
2. 语义边是带流动脉冲的蓝色光丝，词面边是暗色细丝；悬停节点点亮相邻回路，其余退暗。
3. 点击节点固定并在画布右上浮出片段详情卡（标题、标签、时间、正文、查看原文、复制正文、取消固定）。
4. 大数据量可用：处理真实数据 182 条片段、70+ 标签、大量词面边时不堆叠、不成毛线球。
5. 保留标签过滤、列表/图谱切换、手动记录、删除、查看原文、展示开关等既有能力。

本次实现取代 `docs/superpowers/specs/2026-12-10-insight-graph-timeline-design.md` 的图谱视图部分。

## 范围与接口规格

仅前端展示层改造，无新增接口、不改请求路径、鉴权与 RPC 契约。

- 修改 `src/components/dashboard/InsightStream.vue`：图谱模板、图谱脚本与样式重写；列表视图、弹窗、展示开关逻辑保留。
- 新增 `src/utils/brainLayout.js`：纯函数布局模块，导出 `buildBrainLayout(nodes, links, opts)`、`brainEdgeCurve(p, q, kind)`、`BRAIN_WIDTH`、`BRAIN_HEIGHT`、`BRAIN_COLORS`、`BRAIN_MAX_REGIONS`、`BRAIN_MAX_LEXICAL`、`BRAIN_MIN_LEXICAL_WEIGHT`、`BRAIN_HUB_ID`。
- 数据来源（只读，接口未变更）：
  - `insight.list` → `store.insightEntries`，字段 `id, title, tags, body, source, createdAt, updatedAt`。
  - `edge.list` → `store.graphEdgesFile`，字段 `version, generatedAt, model, edges[{a,b,reason}]`。
  - 词面边由现有 `src/utils/graphEdges.js` 的 `buildEdges(entries)` 本地计算。
- 交互出口：
  - 点击标签 chip：`toggleTagFilter(tag)` 只过滤展示层；点「全部」或卡片头部关闭标签条：`clearTagFilter()`。
  - 悬停/聚焦节点：`onNodeEnter/onNodeFocus` 设置焦点；移出/失焦清除焦点。
  - 点击节点或 Enter/Space：`togglePin(id)` 固定/取消固定，右上详情卡显示；Esc 或点击画布空白：`clearPin()`。
  - 「查看原文」：沿用 `openView(entry)` 弹出现有原文对话框。
  - 「复制正文」：`copyEntry(entry)`，沿用剪贴板失败回退 `execCommand`。
  - 「手动记录」、删除条目、图谱/列表切换：沿用原有函数与接口。

## 布局与字段校验规则

纯函数 `buildBrainLayout(nodes, links, opts)`（`src/utils/brainLayout.js`）确定性、无随机、无 `Date.now`、不修改入参。

- 输入节点 `nodes`：`[{ id, entry }]`；跳过非对象、空 id、非字符串 id 元素。
- 输入边 `links`：元素 `{ a, b, kind, weight?, reason? }`；跳过两端不在节点集内、`a === b`、非对象元素；`kind` 归为 `semantic`（含 `both`）或 `lexical`。
- `opts.width` / `opts.height`：非有限数值或 ≤0 时分别回退 `720` / `380`；缩放系数 `scale = clamp(width / 720, 0.62, 1.15)`。
- 空节点返回 `{ width, height, clusters: [], nodes: [], links: [], hub: null }`。
- 分簇：
  - 节点按首个非空标签（去首尾空白）归主标签；无标签归「其他」。
  - 主标签种类 ≤ `BRAIN_MAX_REGIONS`（8）时，直接按主标签分簇（保留设计稿小样本多脑区观感）。
  - 超过 8 种时，取标签使用频次前 7 个（同频按名称本地升序）作为脑区；片段归入它命中的最高频标签；一个高频标签都没命中的归「其他」；条数 < 2 的非「其他」小簇并入「其他」。
  - 簇按条数倒序、同条数按标签本地升序排序，最多保留 8 个。
- 脑区几何：
  - 颜色按簇顺序循环 `BRAIN_COLORS`：`#60a5fa,#fb7185,#34d399,#fbbf24,#c084fc,#22d3ee,#f472b6,#a3e635`。
  - 半径 `clusterRadiusOf(count, nodeCount, scale)`：样本 ≤24 时 `38 + √count × 16`，否则 `18 + √count × 6.4`，夹在 32–72 再乘 `scale` 取整。
  - 1 个脑区：位于画布水平居中、`y = max(r + 26, height × 0.3)`。
  - 多个脑区：从 `-135°` 起按等角分布在椭圆环 `rx = max(width × 0.33, 96)`、`ry = height × 0.31`，中心 `(width/2, height/2)`；随后把中心夹在 `[r+12, width-r-12]` 与 `[r+26, height-r-8]`，保证光晕与标签不越界。
  - 簇内节点：`angle = -π/2 + idx × 2.399963`，`dist = √((idx+0.35)/count) × r × 0.78`；单条放簇心。
- 节点半径 `radiusOf(degree, nodeCount, scale)`：≤24 条时 `5.2 + min(3, degree×0.45)`；>60 条时 `3.2 + min(2.2, degree×0.25)`；其余 `4.2 + min(2.5, degree×0.35)`；乘 `scale` 后下限 2.2。
- 思维中枢：id 固定 `brain-hub`，位于 `(width/2, height × 0.52)`，半径 `round(12 × min(1, scale + 0.08))`，标题固定显示；正文说明当前片段数与脑区列表。
- 边裁剪：
  - 语义边全部保留。
  - 词面边只保留 `weight >= BRAIN_MIN_LEXICAL_WEIGHT`（0.5）；按权重降序、节点对键升序取前 `BRAIN_MAX_LEXICAL`（70）条。
  - 中枢向每个脑区连接度最高（同度取输入顺序靠前）的代表节点连一条语义边。
  - 同一节点对只输出一条边；`both` 按语义边渲染；语义边 `opacity 0.5` 且 `pulse=true`，词面边 `opacity 0.3` 且 `pulse=false`。
  - 贝塞尔弧线：语义边弯曲量 `clamp(len × 0.075, 10, 22)`，词面边反向 `-clamp(len × 0.045, 7, 14)`。
- 组件展示裁剪：
  - 图谱节点取近 30 天窗口条目（`createdAt >= Date.now() - 30 天`，字段缺失按 0）；边计算 `buildEdges` 仍吃全量条目，防 DF 阈值随过滤漂移。
  - `graphData` 阶段跳过 `weight < 0.5` 的词面边；语义边按现有节点集合去悬空。
  - `activeTag` 过滤只裁展示层：保留匹配标签节点与中枢，边只保留两端可见者，脑区按可见条数重算并隐藏空脑区；过滤后在 ≤14 节点时自动显示全部标题。
  - 标题显示：节点数（含中枢）≤14 直接显示全部节点标题；否则默认只显示中枢标题，悬停/固定时显示焦点节点及其邻居标题；CSS 默认 `opacity: 0`、`.show` 为 1。
  - 标签 chips：`全部 {总数}` + 全量标签按频次倒序（同频按名称本地升序）；默认显示前 12 个，`+N 更多` 展开全部并可收起；已选过滤标签即使被收起也强制显示；标签圆点颜色优先匹配脑区色，否则按标签哈希取 `BRAIN_COLORS`。
  - 切换 `activeTag` 时收起固定详情卡；动效遵守 `prefers-reduced-motion: reduce`：关闭节点呼吸与语义边流动脉冲。
- 视觉常量：深色画布径向渐变（`#17233f → #0b1224 → #070b16`），星尘 46 颗确定性伪随机分布，节点呼吸动画 4.6s（中枢 3.2s），脉冲动画 2.6s（焦点相关边 1.1s）。

## 落库期望

不产生任何落库写入。

- 图谱视图、标签过滤、悬停焦点、固定节点均只在组件内存。
- 既有 `amui.insight.visible` 展示开关与手动记录/删除行为不变；本次不改 localStorage key，不新增持久化。
- 语义边文件 `edges.json` 与思维片段数据由既有插件维护，本次只读。

## 数据库设计

不涉及。无新增表、无字段变更、无索引变更、无 SQL 执行。

## 验收口径

- `node scripts/verify-insight-brain.mjs` 全 PASS：覆盖空/非法输入、小样本三脑区分簇、大数据 8 脑区上限与小簇合并、节点互不重叠且不越界、词面边权重过滤与 70 条上限、语义边不被裁剪、中枢语义连线、`both` 合并、脉冲标记、确定性同输入同输出、不修改入参、SFC 编译与关键模板/样式契约。
- `node scripts/verify-session-graph.mjs`、`node scripts/verify-session-graph-sfc.mjs`、`node scripts/verify-session-conversation-sfc.mjs` 无回归。
- `npm run build` 通过；5173 服务及 `InsightStream.vue` 模块返回 200。
- 真实数据布局冒烟：182 条片段得到 7 个脑区、节点零重叠、光晕不越界、词面边裁剪到 70 条内。
