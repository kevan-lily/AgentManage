> 需求编号：REQ-2026-12-22-SG-06
> 规格编号：SPEC-2026-12-22-SG-06
> 版本：v1.2
> 日期：2026-12-22
> covers：会话关系图任务级时间线（每个任务一个节点）、上下分层排布、Agent 缩小头像样式、任务详情卡

# 会话关系图任务级时间线设计

## 背景与目标

用户要求把会话关系图的时间线从「按小时分站」改为「精确到每个任务」，并确认了设计稿：

1. 任务节点可在时间轴上下两侧排列，每侧最多两层。
2. 不同岗位使用不同样式区分，节点与详情卡复用首页员工卡片同款 `AvatarIcon` 卡通头像（缩小版）。
3. 点击时间线上的任务或时间点，下方展示任务详情卡：任务全名称、岗位、任务状态（失败附失败原因）、执行结果、生成的文件、「查看任务会话」按钮。

本变更取代 2026-12-22 早前按小时分站的 `buildTimeStations` 实现。

## 范围与接口规格

前端页面 `/session-graph` 与 `SessionGraphCanvas` 展示层改造，不新增后端接口、不改请求路径与鉴权。

- 数据来源（只读）：
  - `GET session.get`：根会话信息。
  - `GET session.list({ parentID: 根会话 id, limit: 100 })`：子会话列表，每个子会话对应时间线一个任务节点。
  - `GET session.active`：运行中映射，用于四态判定。
  - `GET session.diff`：每个子会话的生成文件，缓存按 `time.updated`。
- 交互出口：
  - 点击任务节点或时间轴圆点：切换下方任务详情卡（不触发请求）。
  - 「查看任务会话」按钮：`emit('open-node', node)` → 页面打开现有 `SubSessionDialog` 只读会话抽屉（页面层 `openNode` 对首席技术官根节点仍走 `SessionConversationDrawer`，与首页一致）。
  - 详情卡文件 chip：`emit('open-file', file, node)` → 页面打开 `FileDiffDialog`。
  - 顶部四态统计筛选 `statusFilter`：不匹配状态的任务节点与圆点置灰。

## 布局与字段校验规则

纯函数：`buildTaskTimeline(children, opts)`（`src/utils/sessionGraph.js`）。

- 输入 `children`：图谱子节点数组（`buildSessionGraph` + `attachFiles` 产物）。非数组按空数组处理；数组内非对象元素跳过；不修改入参数组。
- `opts.now`：当前时间戳；非有限数值回退 `Date.now()`。
- `opts.pxPerHour`：每小时像素宽度；非有限数值或 ≤0 回退 `TIMELINE_PX_PER_HOUR = 120`。
- 常量：`TIMELINE_PX_PER_HOUR = 120`、`TIMELINE_CARD_WIDTH = 188`。
- 时间范围：
  - 有创建时间的任务：`startHour` 为最早 `created` 向下取整到本地自然小时；`endHour` 为最晚活动时间（`updated`/`created` 最大值）向上取整到自然小时。
  - 「现在」标记仅在 `now >= 最早创建时间` 且 `now <= 最晚活动时间 + 1 小时` 时输出；否则 `nowMarker = null`。
  - 全部缺失时间时：以 `now` 所在自然小时起 1 小时输出 2 个刻度，`nowMarker = null`。
- 任务定位：
  - 有 `created`：`x = 36 + (created - startHour) / 1 小时 × pxPerHour`，四舍五入为整数像素。
  - 缺失 `created`：`x = 36`，排在最左，`timeLabel = '未记录时间'`。
  - 轨道排布：按创建时间升序（未记录时间在前，同值按原下标）依次放置；优先按序交替选择上/下侧，侧内优先 1 层、再 2 层，满足 `卡片左缘 >= 该轨已占右缘` 才放；都放不下时回退首选侧空闲更早的层位（密集时允许重叠）。
  - 输出 `items` 按传入下标升序，字段：`index/node/status/activityAt/created/x/side('up'|'down')/lane(1|2)/timeLabel`。
- 空间/刻度：
  - `ticks` 从 `startHour` 到 `endHour` 每小时一个，字段 `{ ts, left, label }`；标签同日 `HH:00`，跨日 `MM-DD HH:00`。
  - `trackWidth = max(720, round(72 + 小时跨度 × pxPerHour))`，超出容器横向滚动。
  - `defaultIndex`：失败 > 运行中 > 等待中 > 已完成；同状态 `created` 较新优先；再按 `index` 升序；空任务为 -1。
- 默认选中与保持：画布 `selectedIndex` 初始为空，取 `defaultIndex`；用户选中后轮询刷新仍存在则保持；切换根会话清空。
- 失败原因 `taskFailureReason(node)`：非失败状态返回空串；失败时优先取 `node.error` 去首尾空格；否则按 `outcome`：`interrupted` → 「会话被中断，任务未完成」；`failed` → 「会话执行失败（outcome：failed）」；其他 → 「任务执行失败，会话未返回具体原因」。
- 执行结果 `taskResultText(node)`：按状态、耗时与生成文件数生成可读摘要；运行中显示已运行耗时，等待中显示尚未开始，失败包含失败与耗时/文件数，已完成包含耗时及文件数或无文件变更；非法节点返回「暂无执行结果」。
- 布局常量：时间轴 `AXIS_Y = 150`，卡片高 `40`，层距 `46`，连接线间距 `12`，卡片左缘相对点位偏移 `15`。
- 样式约束：任务头像使用 `AvatarIcon`（`:size="26"`，详情卡 `:size="40"`），运行中 `working=true`；节点置灰 `opacity` 0.4；`prefers-reduced-motion` 下关闭动画与过渡；不使用 `v-html`、不使用容器宽度测量。

## 落库期望

不产生任何落库写入。选中任务、状态筛选、抽屉开关、文件差异缓存均只存在于前端内存；不写 localStorage、不写数据库。

## 数据库设计

不涉及。无新增表、无字段变更、无索引变更。

## 验收口径

- `node scripts/verify-session-graph.mjs` 全 PASS：覆盖空/非法入参、任务按派发时刻定位、时间范围取整、整点刻度与跨日标签、上下双层轨道排布与密集避让、默认选中优先级、现在标记显隐、非法参数兜底、失败原因与执行结果文案、不修改入参数组。
- `node scripts/verify-session-graph-sfc.mjs` 全 PASS：画布引用任务时间线纯函数、引入 `AvatarIcon`、时间刻度与现在标记、任务节点/圆点/连接线、缩小头像与 working、任务详情卡字段（全名称、岗位、状态、失败原因、执行结果、生成文件、查看任务会话）、选中态与置灰、样式与动效约束断言通过。
- `node scripts/verify-session-conversation-sfc.mjs` 全 PASS（无回归）。
- `npm run build` 通过；5173 端口 `/session-graph`、画布组件、`AvatarIcon`、`sessionGraph.js` 返回 200。

## v1.1 变更（2026-12-22 用户要求：时间线不按每小时画网格）

原 v1.0 按 `pxPerHour = 120` 把任务定位到小时坐标并生成整点刻度，任务少时右侧大片留白、跨时长时被拉得很宽。v1.1 改为按任务数量与任务时间点实时排列：

- 取消 `TIMELINE_PX_PER_HOUR`、整点刻度 `ticks`、网格线 `sg-gridline` 与「现在」标记 `nowMarker`。
- 布局常量：`TIMELINE_CARD_WIDTH = 188`、`TIMELINE_CARD_GAP = 16`、`TIMELINE_SLOT_WIDTH = 204`、`TIMELINE_PAD_X = 36`。
- 排序：缺失 `created` 的任务排最前（`timeLabel = '未记录时间'`），其余按 `created` 升序，同值按原下标升序。
- 定位：`x = round(36 + seq × slotWidth)`，`seq` 为排序后序号；`slotWidth` 可由 `opts.slotWidth` 覆盖（必须大于卡片宽 188，否则回退 204）。
- 上下排列：`seq % 2 === 0` 在下侧（`side = 'down'`）、奇数在上侧（`side = 'up'`），`lane` 固定 1，同侧任务不相邻。
- 时间标签：每个任务圆点下方渲染 `it.timeLabel`（同日 `HH:mm`，跨日 `MM-DD HH:mm`），替代原来的整点刻度。
- 宽度：`trackWidth = round(lastX + 15 + 188 + 36)`，只随任务数量增长，由 `sg-timeline-scroll` 横向滚动。
- 返回值：`{ items, trackWidth, slotWidth, defaultIndex }`；`items` 仍按传入下标升序输出，每项含 `seq`。
- 校验：`verify-session-graph.mjs` 130 项、`verify-session-graph-sfc.mjs` 144 项、`verify-session-conversation-sfc.mjs` 119 项全部通过。

## v1.2 变更（2026-12-22 用户优化：时间轴线条恢复、右侧最新自动滚动、按日期动态间距）

1. 时间轴线条：`.sg-axis` 样式在 v1.1 被误删，现恢复为 `left: 21px; right: 21px; top: 150px; height: 2px; background: #e2e8f0`，横贯时间线。
2. 右侧最新与自动滚动：任务仍按时间升序从左到右，最右为最新任务。画布新增 `scrollerRef` 指向横向滚动容器，`scrollToLatest()` 置 `scrollLeft = scrollWidth - clientWidth`，在挂载完成、切换根会话、任务数量变化后执行；点击任务走 `selectTask` 后调用 `scrollToItem(index)` 把选中节点平滑滚入可视区居中。
3. 动态间距（`TIMELINE_COMPACT_SLOT_WIDTH = 132`、`TIMELINE_DAY_GAP = 24`）：
   - 与 `opts.now` 同一本地自然日的任务：保持 `TIMELINE_SLOT_WIDTH = 204` 排列。
   - 过去天数且同一本地自然日的任务：槽位 132px 更紧凑（同侧间隔 2×132 = 264 > 卡片宽 188，不重叠），节点 `compact = true`。
   - 跨越不同自然日（含未记录时间任务进入有日期任务、过去天进入当天）：额外加 `TIMELINE_DAY_GAP = 24`，步进 228。
   - 未记录时间任务之间：步进 204。
   - `trackWidth` 按最大 x（最右最新节点）加尾部半宽、卡片宽与内边距计算。
   - 校验：`verify-session-graph.mjs` 137 项、`verify-session-graph-sfc.mjs` 147 项、`verify-session-conversation-sfc.mjs` 119 项全部通过；`npm run build` 成功。
