# 思维片段大脑思考式关系图谱实施计划

对应规格：`docs/superpowers/specs/2026-12-22-insight-brain-graph-design.md`（SPEC-2026-12-22-INS-01）

## 改动清单

1. `src/utils/brainLayout.js`（新增）
   - 导出 `buildBrainLayout`、`brainEdgeCurve`、画布/配色/上限/权重常量与 `BRAIN_HUB_ID`。
   - 小样本按主标签分簇；大数据取高频标签 + 「其他」合并成不超过 8 个脑区。
   - 脑区椭圆环排布、簇内黄金角螺线、中枢节点、边界夹取。
   - 词面边按权重过滤并裁剪前 70 条；语义边全保留；中枢向每脑区代表节点连语义边。
2. `src/components/dashboard/InsightStream.vue`
   - 图谱视图重写为深色脑网络 SVG：星尘、脑区光晕/虚线环/标签、语义光丝与词面细丝、语义边流动脉冲、节点呼吸、悬停回路点亮、点击固定与右上片段详情卡。
   - 标签 chips 移到画布上方白底区域：新增「全部」、频次徽标、彩色圆点、前 12 个折叠与展开。
   - 大数据节点标题默认隐藏，悬停/固定显示焦点及邻居标题；≤14 节点自动全显。
   - 切换标签过滤时收起固定详情卡；点击画布空白只收起详情卡；`prefers-reduced-motion` 关闭动效。
   - 列表视图、查看原文、手动记录、删除、展示开关逻辑保留。
3. `scripts/verify-insight-brain.mjs`（新增）
   - 布局纯函数与 SFC 编译/模板/样式契约校验。

## 验证

- `node scripts/verify-insight-brain.mjs`
- `node scripts/verify-session-graph.mjs`
- `node scripts/verify-session-graph-sfc.mjs`
- `node scripts/verify-session-conversation-sfc.mjs`
- `npm run build`
- 5173 服务与 `InsightStream.vue` 模块连通检查

## 风险与边界

- 真实数据已出现 182 条片段与 13684 条词面边，因此必须在组件层做词面弱边过滤、在布局层做词面边上限裁剪与标题显隐，否则画面与性能不可用。
- 无后端接口、无数据库、无落库变更。
