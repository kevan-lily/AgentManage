# 任务时间线同分钟多任务共享时间点并纵向叠加（设计）

> 需求编号：REQ-2026-12-24-TIMELINE-STACK
> 规格编号：SPEC-2026-12-24-TIMELINE-STACK
> 版本：v1.1（v1.1 于 2026-12-24 追加：会话气泡不遮挡任务、紧凑槽位多任务簇回退）
> 日期：2026-12-24
> covers：工作台嵌入式任务时间线（SessionGraphCanvas.vue）与布局纯函数 buildTaskTimeline（src/utils/sessionGraph.js）：同一自然分钟（分钟粒度）的多个任务共享同一横向时间点、沿纵轴上下两列交错叠加（lane 逐层递增）；同簇圆点沿轴小幅错开（dotX）仍可逐个点选；同簇只由簇首渲染一个时间标签（isTimeLeader）；上侧层数超出余量时时间轴基线下移（axisY）且时间线容器高度随最大层数与运行中气泡动态增高；验证脚本与 CDP 实测；v1.1 追加：运行中气泡按层预留纵向空间（BUBBLE_SPACE）、气泡最大宽收窄至 196px、过去天紧凑槽位相邻多任务簇回退为 204px

## 背景

用户 2026-12-24 要求：任务时间线里同一分钟的多个任务不再沿横轴排成一条线，改为同一时间点共享横坐标、纵向上多层叠加。经用户确认的口径：

1. 横轴保持现状等距槽位（不同分钟仍按槽位等距排列，不按真实分钟比例拉伸）；只有同一分钟的任务共享同一横坐标。
2. 同一分钟簇内上下两列交错叠加：簇内第 1 个下侧 lane 1、第 2 个上侧 lane 1、第 3 个下侧 lane 2、第 4 个上侧 lane 2……；单任务时间点仍沿用既有上下交替节奏（lane 恒为 1）。
3. 同一分钟只显示一个时间标签；同簇各任务圆点在轴上小幅错开，仍可逐个点选；未记录时间任务保持现状；时间线高度随最大层数自动增长。

```mermaid
flowchart LR
    A["输入子节点 created"] --> B["按分钟取整 minuteKeyOf 聚簇"]
    B --> C["不同分簇按槽位等距推进 x"]
    C --> D["簇内 k：side 偶下奇上，lane=floor(k/2)+1"]
    D --> E["dotX 沿轴右移（步距 ≤10px、总跨度 ≤100px）"]
    E --> F["簇首 k=0 标 isTimeLeader 渲染唯一时间标签"]
    F --> G["组件：axisY 随上侧最大 lane 下移，容器高度随下侧最大 lane 与气泡增长"]
```

## 接口规格（前端纯函数）

### src/utils/sessionGraph.js

新增内部常量与函数：

- `minuteKeyOf(ts)`：有限数字返回 `Math.floor(ts / 60000)`，否则返回 `null`。同一自然分钟（同日期同一 HH:mm，秒级差异）key 相同。
- `TIMELINE_DOT_STEP = 10`、`TIMELINE_DOT_SPAN = 100`：簇内圆点横向错开步距与总跨度上限。

`buildTaskTimeline(children, opts)` 返回值结构不变，`items` 每项字段：

| 字段 | 类型 | 含义 |
|------|------|------|
| index | number | 传入子节点原下标（输出仍按 index 升序） |
| node | object | 原子节点引用 |
| status | string | 归一化状态（非法回 waiting） |
| activityAt | number\|null | 最近活动时间 |
| created | number\|null | 派发时间（非法为 null） |
| seq | number | 簇内按时间排序的全局序号（0 起） |
| x | number | 时间点横坐标（同簇成员相同，簇首轨道中心 = 卡片左边 + 15） |
| dotX | number | 该成员圆点横坐标（簇内向右错开；单成员等于 x） |
| side | 'down'\|'up' | 上侧/下侧 |
| lane | number | 纵向叠加层数（1 起） |
| compact | boolean | 是否过去天紧凑槽位 |
| isTimeLeader | boolean | 是否簇首（只有簇首渲染时间标签） |
| timeLabel | string | 时间文案（分钟级；缺时间为「未记录时间」） |

`trackWidth` 按所有 item 的 x 最大值 + 15 + TIMELINE_CARD_WIDTH + TIMELINE_PAD_X 计算；同分钟簇只占一个槽位，所以总宽度不再随同分钟任务数增加。

### src/components/session/SessionGraphCanvas.vue

- 模板：`.sg-axis` 内联 `:style="{ top: axisY + 'px' }"`；`.sg-dot-time` 改为 `v-if="it.isTimeLeader"`；`.sg-dot` 内联 `{ left: it.dotX + 'px', top: (axisY - 5) + 'px' }`；`.sg-stem` 与卡片仍按 `cardStyle(it)`（left 用 `it.x - 15`）。
- 新增 computed / 函数：
  - `maxLaneOn(items, side)`：返回该侧最大 lane（无则 0）。
  - `laneExtent`：`{ up: Math.max(1, maxLaneOn(items,'up')), down: Math.max(1, maxLaneOn(items,'down')) }`。
  - `axisY`：`Math.max(AXIS_Y, AXIS_TOP_SAFE + STEM_GAP + CARD_H + (up - 1) * LANE_STEP)`；默认 150 不变，上侧多层时下移，避免最上层卡片顶出画布。
  - `timelineBaseHeight`：`Math.max(TIMELINE_H, axisY + STEM_GAP + CARD_H + (down - 1) * LANE_STEP + TIMELINE_BOTTOM_PAD) + (hasTaskBubbles ? TIMELINE_BUBBLE_EXTRA : 0)`。默认无叠加仍为 238，有气泡 316；下侧第 4 层（无气泡）= 198 + 12 + 40 + 3*46 + 36 = 424。
- `cardTop(item)`：`side==='up' ? axisY - STEM_GAP - CARD_H - (lane-1)*LANE_STEP : axisY + STEM_GAP + (lane-1)*LANE_STEP`。
- `stemStyle(item)`：left 取 `Number.isFinite(item.dotX) ? item.dotX : item.x`，top/height 以动态 `axisY` 为界（上侧卡底到轴、下侧轴到卡顶）。
- `timelineStyle`：width `trackWidth`、height `timelineBaseHeight`、transform scale（保持等比缩放）；`stageStyle` 高度随之同步。

## 字段校验规则

- `children` 非数组、数组内非对象元素：跳过（既有规则不变）。
- `created` 非有限数字 → 视为未记录时间，按原下标排最前、各自独立成簇、side 按簇序号交替、lane 恒为 1、`isTimeLeader` 为真、`timeLabel === '未记录时间'`。
- 同分钟判定只看 `Math.floor(created / 60000)`，跨分钟边界（如 12:00:59 与 12:01:00）算两个时间点。
- 簇内排序保持 created 升序、同值按原 index 升序（稳定排序）。
- 槽位推进：仅在不同簇之间发生，规则沿用既有（同天当天 +slotWidth 204，同天过去 +TIMELINE_COMPACT_SLOT_WIDTH 132，跨天 +slotWidth + TIMELINE_DAY_GAP 24，两簇均未记录时间 +slotWidth）。
- `dotX = Math.round(clusterX + k * min(10, 100 / (n - 1)))`（n=1 时 dotStep=0）；圆点直径 10、步距 ≥ (100/(n-1))，在 n 较大时仍保证互不重叠，n ≤ 11 时步距 10、总跨度 ≤ 100，不侵入相邻槽位（最窄槽位 132）。
- `buildTaskTimeline` 不修改入参数组与节点。

## 落库期望与数据库设计

无数据库、无接口落库：本功能是前端纯函数布局与组件渲染，仅影响本地视图，不写任何持久化数据、不改后端表结构与接口。

## 验证口径

- `scripts/verify-session-graph.mjs`：同分钟共享 x/纯宽、lane 与 side 交错递增、dotX 步距与跨度上限、簇首唯一标签、同分钟跨秒合并、跨分钟不合并、簇后下一时间点槽位与 upper/lower 交替、12 个同分钟任务 lane 到 6、自定义 slotWidth。
- `scripts/verify-session-graph-sfc.mjs`：模板 isTimeLeader 时间标签、dotX 圆点与动态 axisY、maxLaneOn/laneExtent/axisY、cardTop/stemStyle、timelineBaseHeight 与 timelineStyle height。
- CDP 实测 `timeline-verify/cdp-timeline-stack.mjs`：真实 SessionGraphCanvas 挂载 15 节点，断言同分钟簇共享 left、四个卡片 top 分层、轴基线下移 198、高度 424、圆点错开、时间标签 4 个、点击同分钟卡片切换详情；截图 v110-timeline-stack-light/dark.png。

## v1.1 追加：气泡与紧凑槽位避让（2026-12-24）

纵叠后层间缝只有 6px，而运行中任务气泡最高约 76px（正文最多三行 45px + 头部 + 内边距），原来气泡浮在卡片外侧必然盖住相邻层卡片；同时紧凑槽位 132px 小于卡片宽 188px 与气泡宽，相邻两个多任务簇同层会横向重叠。v1.1 规则：

### 接口规格（组件常量与派生）

- `CARD_GAP = LANE_STEP - CARD_H = 6`：层间缝。
- `BUBBLE_GAP = 8`、`BUBBLE_MAX_H = 80`、`BUBBLE_SPACE = BUBBLE_GAP + BUBBLE_MAX_H = 88`：气泡与卡片间距、气泡最大高度保守估算、带气泡层预留的纵向空间。
- `hasBubbleItem(item)`：`item.status === 'running' && !!taskLatestOf(item.node)`。
- `bubbleLayers`：按上下侧记录带气泡的 lane 集合（`{ up: Set, down: Set }`）。
- `sideSpan(lanes, layers) = STEM_GAP + lanes * CARD_H + (lanes - 1) * CARD_GAP + Σ(BUBBLE_SPACE for L=1..lanes if layers.has(L))`。
- `axisY = Math.max(AXIS_Y, AXIS_TOP_SAFE + sideSpan(up 层数, bubbleLayers.up))`。
- `laneTops`：上侧从 `axisY - STEM_GAP - CARD_H` 起逐层上移 `CARD_H + CARD_GAP + (近轴层带气泡 ? BUBBLE_SPACE : 0)`；下侧从 `axisY + STEM_GAP` 起逐层下移同样增量。
- `cardTop(item)` 取 `laneTops[side][lane]`（未匹配层按 `axisY` 与 `LANE_STEP` 兜底）；`stemStyle`、`bubbleStyle`（`top ± BUBBLE_GAP`）都基于 `cardTop`。
- `timelineBaseHeight = Math.max(TIMELINE_H, axisY + sideSpan(down 层数, bubbleLayers.down) + TIMELINE_BOTTOM_PAD)`，不再另加 `TIMELINE_BUBBLE_EXTRA`（气泡高度已按层计入）。`.sg-timeline.has-bubbles` 的 316px 仅留作静态兜底，内联高度覆盖。
- `.sg-task-bubble` 的 `max-width` 由 240px 收窄为 196px（小于最小相邻时间点槽距 204px）。

### 字段校验规则

- 只有「状态 running 且存在最新带正文消息（`taskLatestOf` 非空）」的节点才计入气泡层与占位；气泡高度最大 80px（CSS 三行截断），预留 88px 含 8px 间距，保证气泡不遮挡相邻层卡片。
- `bubbleLayers` 按全时间线同侧同 lane 汇总：同层任一时间点带气泡即该层上下相邻层让出 88px，保证同一层高度对齐。
- 舱底/顶部安全：上侧最外层气泡由 `axisY` 下移容纳（顶部留 8px）；下侧最外层气泡由 `timelineBaseHeight` 容纳，底部时间标签留 36px 不与气泡重叠。
- 紧凑槽位回退（sessionGraph.js）：过去天同一天内，相邻两个簇任一成员数 > 1 时槽距用 `slotWidth`（204）并把该簇 `compact` 记为 false；纯单任务相邻仍用 132。

### 落库期望与数据库设计

无数据库、无接口落库：均为前端布局与样式调整，不涉及持久化与表结构。
