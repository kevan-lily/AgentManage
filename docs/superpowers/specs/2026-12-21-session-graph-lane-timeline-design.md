# 会话关系图「岗位泳道时间轴」交互优化设计文档

> 需求编号：REQ-2026-12-21-SG-02
> 规格编号：SPEC-2026-12-21-SG-02
> 版本：v1.0
> 日期：2026-12-21
> covers：会话关系图页面（/session-graph）画布由蛇形时间线升级为「岗位泳道时间轴」；顶部根会话进度条；四态统计点击筛选；子会话按创建时间映射到横向时间轴并按岗位分泳道；运行中子会话延伸至「现在」时刻并带流光；失败子会话带「需处理」标记；等待中子会话虚线占位；悬停子会话轻微上浮

## 背景

用户反馈会话关系图当前画布「有点木讷」。现有画布用 `layoutSessionGraph` 把根节点与子会话按创建时间排成蛇形网格，相邻节点顺次连线；子任务之间并无依赖关系，蛇形连线会误导层级。用户对比三个方案设计图后，于 2026-12-21 确认采用方案二「岗位泳道时间轴」。

方案二定位为复盘分析视图：顶部展示根会话与子会话完成进度；下方按岗位分泳道（每个岗位一行），子任务卡按创建时间落到对应泳道的横向位置，卡片宽度对应耗时，运行中任务一直延伸到「现在」时刻线并带流光。

## 用户已确认的决策（2026-12-21）

- 画布采用方案二「岗位泳道时间轴」，替换现有蛇形网格布局与 SVG 连线。
- 顶部四态统计改为可点击筛选按钮：点击某状态只看该状态子会话，其余卡片与连线变淡；点击「子会话 N」或再次点击已选状态恢复全部。
- 根会话卡片继续可点击打开子会话抽屉；根会话行右侧展示完成进度分段条。
- 子会话卡片继续可点击（含 Enter / Space）打开详情抽屉；失败卡片带「需处理」标记；等待中卡片虚线占位并标注派发时刻。
- 横轴时间范围按数据自适应：跨度不足 10 分钟时按 10 分钟铺开；容器宽度不足时画布横向滚动。
- 只改前端，不改接口、插件、数据库。

## 接口规格

本需求不新增、不修改任何后端接口与 OpenCode 接口，继续消费现有只读接口：

| 接口 | 方法 | 入参 | 用途 |
| --- | --- | --- | --- |
| `session.get` | `client.session.get({ sessionID })` | 根会话 id | 根会话信息 |
| `session.list` | `client.session.list({ parentID, limit: 100 })` | 根会话 id | 子会话列表 |
| `session.active` | `client.session.active()` | 无 | 运行中会话映射 |
| `session.diff` | `client.session.diff({ sessionID })` | 会话 id | 文件差异 |
| `session.list` | `client.session.list({ limit: 500 })` | 无 | 首席技术官今日任务筛选 |

前端新增纯函数布局接口（`src/utils/sessionGraph.js`，供画布组件与 Node 校验脚本共用）：

- `layoutSessionLanes(children, opts)` 入参：`children` 为图谱子节点数组（字段 `id/title/status/roleKey/roleLabel/color/created/durationMs/files`）；`opts` 可覆盖 `containerWidth`（默认 1440）、`now`（默认当前时间）、`labelWidth`（132）、`padRight`（16）、`padY`（10）、`minTrackWidth`（560）、`cardHeight`（56）、`cardGapX`（10）、`cardGapY`（8）、`minCardWidth`（120）、`waitingCardWidth`（140）、`minSpanMs`（600000）、`tickCount`（6）。
- 返回：`{ canvasWidth, labelWidth, trackWidth, rangeStart, rangeEnd, nowX, nowOffset, nowLabel, lanes, cards, ticks, lanesHeight }`。
  - `lanes[]`：`{ key, roleLabel, color, short, count, top, height }`，按固定岗位顺序 `architect → frontend → backend → tester → dba → git_admin → generic` 排布，仅包含有子会话的岗位。
  - `cards[]`：`{ index, laneKey, status, row, x, y, w, h }`，`index` 为子会话数组下标；卡片按 `created` 映射横向位置，宽度按耗时映射；同泳道卡片重叠时换到下一行（`row` 递增）撑高泳道。
  - `ticks[]`：`{ x, offset, label, align }`，共 6 个刻度，首刻度 `align=start`、末刻度 `align=end`、其余 `middle`。
- `formatAxisTime(ts, crossDay)`：返回 `HH:mm`，`crossDay=true` 时返回 `MM-DD HH:mm`。
- 删除旧 `layoutSessionGraph`（蛇形网格布局），不再有任何引用。

## 字段校验规则

- `children` 非数组、元素非对象或为 null：按空集合处理，返回 `lanes: []`、`cards: []`、`ticks: []`、`lanesHeight: 0`，不抛异常。
- `status` 不在 `GRAPH_STATUS` 四态白名单内：布局与卡片组件统一按 `waiting` 兜底。
- `created` 缺失或非有限数值：时间范围计算忽略该值；卡片起点放在轨道最左端（`x = labelWidth`）。
- `durationMs` 缺失、非有限数值或 ≤ 0：终态卡片宽度取最小卡宽 `minCardWidth`。
- `roleKey` 缺失或不在岗位顺序表内：归入 `generic` 泳道，岗位名与主色回退通用代理。
- `color` 不是 `#RRGGBB` 格式：回退 `ROLE_COLORS[key]` 或 `ROLE_COLORS.generic`。
- `opts` 中数值字段非正数或非法：逐项回退默认值；`tickCount` 下限为 2；`containerWidth` 下限为 320。
- 时间范围：`rangeStart = min(now, 有效 created)`；`rangeEnd = max(now, 有效 created, 终态结束时刻)`；若跨度小于 `minSpanMs`，则 `rangeEnd = rangeStart + minSpanMs`。
- 卡片不越出轨道：`x ∈ [labelWidth, labelWidth + trackWidth - w]`，`w ≤ trackWidth`。
- `statusFilter` 非四态或 `'all'`：画布不置灰任何卡片（按显示全部处理）。

## 落库期望

本需求不产生任何落库写入。页面数据全部来自 OpenCode 只读接口，布局结果只存在于前端内存，不写 localStorage、不写数据库。

## 数据库设计

不涉及。无新增表、无字段变更、无索引变更。

## 验收口径

- `node scripts/verify-session-graph.mjs` 全部 PASS：布局纯函数的新用例覆盖岗位分组、固定泳道顺序、时间映射、最小跨度、运行中延伸、重叠换行、不越界、刻度格式、非法入参兜底。
- `node scripts/verify-session-graph-sfc.mjs` 全部 PASS：`SessionGraphLaneCard.vue` 与重写后的 `SessionGraphCanvas.vue` 编译零错误且契约断言通过；四态统计可点击筛选、图例文案更新。
- `node scripts/verify-session-conversation-sfc.mjs` 全部 PASS（无回归）。
- `npm run build` 通过。
