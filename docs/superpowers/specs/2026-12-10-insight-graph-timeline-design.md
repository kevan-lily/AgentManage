# 思维片段图谱：时间主轴 + 枝干（思维导图式）设计

日期：2026-12-10
状态：待批准
分支：feature/opencode-migration

## 背景

现有图谱是力导向直连网（片段直连，力导向布局）。用户反馈「换一种表现形式：按时间线，类似思维导图」。真实数据 11 条片段全部落在 2026-12-10 的 02:12–03:19，时间维度真实存在，不需要改数据层。本次只换呈现，数据层、边层、RPC 层不动。

## 目标

1. 用一条时间主轴当主干，片段按真实创建时间落轴。
2. 片段在轴上是节点，标题与标签向上下长成枝干，形成思维导图的读法。
3. 语义关联用带理由的弧线连接。
4. 保留现有交互：点条目看全文、标签筛选、悬停高亮、列表/图谱切换。
5. 修复审查发现的 Important 1：语义边在 30 秒轮询后不刷新。

## 用户已拍板

- 形态：A 时间主轴 + 枝干。
- 时间轴方向：横向，左旧右新。
- 词面边（graphEdges 产出的 43 条）显示策略：仅悬停时显示该节点关联的边，常态不显示。
- 语义边（edges.json 产出的 10 条）：常态显示。

## 数据与输入

- 条目：`store.insightEntries`，字段 `id, title, tags, body, source, createdAt, updatedAt`。
- 词面边：`graphEdges.buildEdges(entries)`，元素 `{a, b, shared, weight}`。
- 语义边：`store.graphEdgesFile`（读 edges.json），元素 `{a, b, reason}`；缺失时为空，不报错。
- 时间：`createdAt` 为毫秒时间戳。

## 布局算法（纯函数）

新增 `src/utils/timelineLayout.js`，导出 `timelineLayout(entries, opts)`。纯函数、无随机、无 `Date.now`，只吃传入数据。

输入 `opts`：`width`、`leftMargin`、`rightMargin`、`trunkY`、`clusterGap`、`laneSpacing`、`leafSpacing`。

步骤：

1. 空数组 → 返回 `{ trunk, ticks: [], nodes: [], groups: [] }`。
2. 按 `createdAt` 升序排序，相同时间按 `id` 字典序稳定排序。
3. `t0 = min(createdAt)`，`t1 = max(createdAt)`。
   - `t1 > t0`：`x(t) = leftMargin + (t - t0) / (t1 - t0) * (width - leftMargin - rightMargin)`。
   - `t1 == t0`：所有条目在可用区间内均匀分布（避免重叠）。
4. 聚簇：按排序顺序单遍扫描，相邻条目 `x` 距离小于 `clusterGap` 归同一簇；簇 `x` 取簇内均值。真实数据里 02:12 的 5 条会落进同一簇。
5. 簇内垂直堆叠：簇内成员按序号 `k` 交替上下，`tier = floor(k / 2)`，`side = k 偶数 ? 'up' : 'down'`；节点圆点在主轴上 `(clusterX, trunkY)`，枝干末端在 `(clusterX, trunkY ± (tier + 1) * laneSpacing)`。
6. 单成员簇（`n == 1`）：按全局序号奇偶交替上下，让主轴两侧都有枝干，读起来是枝干不是单侧刺。
7. 标签叶：每条目的每个标签从枝干末端继续外延 `(tagIndex + 1) * leafSpacing`，挂小圆点。
8. 时间刻度：在可用区间取约 5 个等距刻度，格式 `HH:mm`，置于主轴下方。

输出节点结构：`{ id, clusterX, trunkY, side, tier, branchEnd: {x, y}, labelAnchor: {x, y}, tags: [{text, x, y}] }`。

## 视觉规范

沿用当前黑白极简范式：

- 主轴：单色细线，横向贯穿可用宽度。
- 节点：小圆点（半径约 3.5）落在主轴上；标题贴近枝干末端，默认淡色。
- 枝干：发丝级细线，颜色随层级递减亮度。
- 标签叶：更小的圆点或短标签，默认淡。
- 语义边：虚线弧（二次贝塞尔），常态可见，透明度按边数克制；悬停显示 reason。
- 词面边：仅悬停某节点时，画出它的关联词面边，其余不画；移出即隐。
- 文字默认低对比，悬停节点时该节点及其连线提亮，其余变淡（沿用现有 hover 变淡逻辑）。

## 交互

- 点击条目节点 → 弹出对话框看全文（沿用 03453a0 行为，删除/标签点击的 `.stop` 冒泡隔离保留）。
- 标签筛选 chips → 过滤节点与连线（沿用现有 activeTag 逻辑）。
- 悬停节点 → 高亮其语义边与词面边，显示边签。
- 列表/图谱视图切换保留。

## 数据刷新修复（Important 1）

`InsightStream.vue` 的 `loadData` 目前只刷新 `insightEntries`，不刷新 `graphEdgesFile`。Dashboard 每 30 秒调一次 `loadData`，edge.sh 跑完后语义边不更新，只能 F5。

修法：`loadData` 内补一行 `store.loadGraphEdges()`，与刷新条目同步。

## 确定性与测试

- `timelineLayout` 是纯函数，用 `node:test`（`node --test src/utils/timelineLayout.test.js`）单测，零新依赖，禁改 package.json。
- 用例覆盖：空数组、单条、时间递增 x 单调、全同时间均匀分布、同簇堆叠不重叠、坐标无 NaN、都在画布边界内、语义边端点都在节点集内。
- 前端验证用 `scripts/verify-dashboard-sfc.mjs`（编译 + 模板绑定对照 + 负向自检）。
- 全量 vitest 不回退（插件不动，维持 313 PASS）、`tsc --noEmit` 0。
- 旧的 `src/utils/graphLayout.js` 若确认无其他引用，随本次一并退役（删除文件与测试）；若仍有引用则保留只删图谱视图对它的使用。执行前先 grep 确认。

## 文件清单

- 新增 `src/utils/timelineLayout.js`
- 新增 `src/utils/timelineLayout.test.js`
- 改 `src/components/dashboard/InsightStream.vue`（图谱视图重做 + loadData 修复）
- 退役 `src/utils/graphLayout.js` 与 `src/utils/graphLayout.test.js`（确认无引用后）
- 修 `docs/superpowers/specs/2026-12-10-insight-graph-redesign-design.md` 的 `graph-edges.json` 笔误为 `edges.json`（Minor 1）
- 修 `/Users/lizhengkai/Desktop/HttpFile/amui-insight-graph.http` 的 `result.output` 与伪 Basic 语法（Minor 2）

## 验收标准

1. 真实 11 条数据渲染：11 个节点按时间落在主轴，02:12 的 5 条堆叠成列不重叠，10 条语义弧常态显示，悬停节点才出现其词面边。
2. 点击条目弹全文、标签筛选、列表切换都正常。
3. edge.sh 跑完后 30 秒内语义边自动更新（无需 F5）。
4. `node --test` 新布局用例全过；`tsc 0`；SFC 验证器全过；vitest 不回退。
5. 运行验证不写 insights.json / edges.json（视图只读）；若触碰则逐字节还原。

## 非目标

- 不重新生成语义边、不改 edge.sh 与 LLM 调用。
- 不补 ARIA/键盘可访问（旧图谱同样缺，另开工单）。
- 不做上百条数据的性能优化（O(E²V) 词面边交集已在审查登记 follow-up）。
