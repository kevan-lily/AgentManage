# 会话关系图「大数据量聚合泳道总览」设计文档

> 需求编号：REQ-2026-12-21-SG-03
> 规格编号：SPEC-2026-12-21-SG-03
> 版本：v1.0
> 日期：2026-12-21
> covers：会话关系图页面（/session-graph）子会话超过 12 个时自动切换为「岗位聚合泳道总览」；每岗位一行泳道、固定 10 个时间桶堆叠柱；点击时间桶右侧展开该岗位该时段子会话明细并支持打开详情抽屉；子会话不超过 12 个时保留原岗位泳道卡片时间轴

## 背景

用户于 2026-12-21 验收方案二「岗位泳道时间轴」后反馈：数据量大时卡片会重叠换行、横向滚动，展示不美观且无法一眼看清全貌。用户对比三套方案设计图后选定方案 A「聚合泳道总览 + 点击下钻」：数据多时自动按时间桶聚合，每岗位每桶一根堆叠柱，一屏看完所有岗位工作量与状态分布；点击某个时间桶，在右侧直接列出该桶明细。

本次为纯前端改造，不改后端接口、插件、路由、数据库。

## 用户已确认的决策（2026-12-21）

- 方案 A「聚合泳道总览 + 点击下钻」为最终方案。
- 子会话数量超过 12 个时自动启用聚合视图；不超过 12 个时继续显示原岗位泳道卡片时间轴（方案二）。
- 聚合视图时间轴固定为 10 个时间桶；岗位按固定顺序排布，仅展示有子会话的岗位。
- 每个时间桶以堆叠柱展示四态数量（完成/运行中/失败/等待中），颜色与现有四态配色一致。
- 点击某岗位某时间桶选中该格（再次点击取消选中）；右侧明细面板列出该桶子会话，按失败、运行中、等待中、已完成优先级排序，点击条目触发 `open-node` 打开详情抽屉。
- 顶部四态统计筛选继续生效：选中某状态时，聚合柱中不匹配的状态段变淡，该格与该岗位无匹配状态时整体变淡；明细列表不匹配条目变淡。
- 窄容器（<640px）明细面板自动排到泳道下方，未选中时不展示占位面板；桌面端未选中时保留窄占位面板提示「点击任意时间柱查看明细」。

## 接口规格

本需求不新增、不修改任何后端接口与 OpenCode 接口，继续消费现有只读接口（`session.get` / `session.list` / `session.active` / `session.diff` 等，详见 SPEC-2026-12-21-SG-02）。

前端新增纯函数布局接口（`src/utils/sessionGraph.js`，供画布组件与 Node 校验脚本共用）：

- `LANE_AGGREGATE_THRESHOLD = 12`：启用聚合视图的子会话数量阈值（`children.length > 12` 时启用聚合）。
- `layoutAggregatedLanes(children, opts)`：
  - `children`：图谱子节点数组（字段 `id/title/status/roleKey/roleLabel/color/created/durationMs/files`）。
  - `opts` 可覆盖：`containerWidth`（默认 1440）、`labelWidth`（默认按容器自适应：`containerWidth <= 520` 取 96，否则 132）、`padRight`（16）、`laneHeight`（42）、`minTrackWidth`（200）、`bucketCount`（10）、`minSpanMs`（600000）、`now`（默认当前时间毫秒）。
  - 返回：`{ canvasWidth, labelWidth, trackWidth, bucketCount, rangeStart, rangeEnd, maxCount, lanes, buckets, ticks, lanesHeight }`。
    - `lanes[]`：`{ key, roleLabel, color, short, count, top, height, cells }`；`cells` 长度等于 `bucketCount`，每格 `{ bucket, count, completed, running, failed, waiting, items }`，`items` 为子会话数组下标，按失败→运行中→等待中→已完成优先级排序。
    - `buckets[]`：`{ index, start, end, label }`；`label` 非跨天为 `HH:mm–HH:mm`，跨天为 `MM-DD HH:mm–MM-DD HH:mm`。
    - `ticks[]`：`{ offset, label, align }`，刻度数量 `max(3, min(6, floor(trackWidth / 86) + 1))`，首刻度 `align=start`、末刻度 `align=end`、其余 `middle`。
    - `lanesHeight = lanes.length * laneHeight`；`maxCount` 为所有时间桶中最大单桶数量，用于画布计算柱高（柱高上限 26px，最小 4px）。

画布组件 `SessionGraphCanvas.vue` 新增内部状态与视图分支，props / emits 保持不变：

- `isAggregated = children.length > LANE_AGGREGATE_THRESHOLD`。
- 选中格状态 `{ laneKey, bucket }`；点击已有子会话的时间桶切换选中/取消，空桶禁用。
- 明细面板点击条目 `emit('open-node', node)`；根节点行、`open-file`、进度条、统计筛选口径保持不变。

## 字段校验规则

- `children` 非数组、元素非对象或为 null：按空集合处理，返回 `lanes: []`、`buckets: []`、`ticks: []`、`lanesHeight: 0`，不抛异常。
- `status` 不在 `GRAPH_STATUS` 四态白名单内：统一按 `waiting` 兜底计数与排序。
- `created` 缺失或非有限数值：不计入时间范围计算，聚合时放入第 0 个时间桶（`items` 仍包含该下标）。
- `roleKey` 缺失或不在 `LANE_ROLE_ORDER` 内：归入 `generic` 泳道，岗位名与配色回退通用代理。
- `color` 不是 `#RRGGBB` 格式：回退 `ROLE_COLORS[key]` 或 `ROLE_COLORS.generic`。
- `opts` 数值字段非正数或非法：逐项回退默认值；`containerWidth` 下限 320；`bucketCount` 下限 2；`now` 非法时取 `Date.now()`。
- 时间范围：`rangeStart = min(now, 有效 created)`；`rangeEnd = max(now, 有效 created, 终态结束时刻)`；跨度小于 600000ms 时按 10 分钟铺开。时间桶映射：`floor((clamp(created, rangeStart, rangeEnd) - rangeStart) / span * bucketCount)`，结果限制在 `[0, bucketCount - 1]`，`created === rangeEnd` 落入最后一桶。
- `statusFilter` 为 `all` 或非法值：不做置灰；四态筛选值下，聚合柱内不匹配状态段透明度降为 0.18，无匹配状态的格子整体变淡。
- 时间桶数量、泳道高度、刻度对齐方式均为确定值，不受轮询刷新频繁变化影响（仅时间范围和计数变化）。

## 落库期望

本需求不产生任何落库写入。页面数据全部来自 OpenCode 只读接口，聚合结果与选中状态只存在于前端内存，不写 localStorage、不写数据库。

## 数据库设计

不涉及。无新增表、无字段变更、无索引变更。

## 验收口径

- `node scripts/verify-session-graph.mjs` 全部 PASS：新增聚合布局用例覆盖空入参、非法入参、阈值常量、岗位分组与固定顺序、10 个时间桶映射、四态计数与最大单桶数量、明细排序、跨天标签、窄容器自适应、刻度与非法字段兜底。
- `node scripts/verify-session-graph-sfc.mjs` 全部 PASS：`SessionGraphCanvas.vue` 编译零错误，聚合视图分支、时间桶渲染、选中明细面板、状态筛选置灰、保留原卡片时间轴分支与空态断言通过；`SessionGraphPage.vue` 图例文案同步。
- `node scripts/verify-session-conversation-sfc.mjs` 全部 PASS（无回归）。
- `npm run build` 通过；5173 端口页面与画布模块返回 200。
