# 会话关系图「横向时间站点 + 下方明细面板」设计文档

> 需求编号：REQ-2026-12-22-SG-05
> 规格编号：SPEC-2026-12-22-SG-05
> 版本：v1.0
> 日期：2026-12-22
> covers：会话关系图页面（/session-graph）子会话视图改为「横向时间站点 + 下方明细面板」（方案 K）；按派发时间聚合为最多 8 个时间站点；站点圆点颜色表示该时刻最需关注状态；点击站点或上一站/下一站切换下方明细卡片；保留根会话行、完成进度条、四态统计筛选、节点详情弹窗、文件差异弹窗与顶部「首席技术官会话」续聊按钮

## 背景

用户于 2026-12-22 查看五套流程时间线设计方案（J~N）后选定方案 K「横向时间站点 + 下方明细面板」。该方案用横向时间轴一眼展示整条流程上哪些时刻出现失败（红点）或运行中（蓝点），下方只展示选中时刻的子会话明细，数据量大时横向滚动查看全部时刻。

本次为纯前端改造，不改后端接口、OpenCode 接口、插件、路由、数据库。顶部「首席技术官会话」按钮与 SessionConversationDrawer 复用保持不变。

## 用户已确认的决策（2026-12-22）

- 方案 K「横向时间站点 + 下方明细面板」为最终子会话视图，取代方案 D 的岗位树形折叠清单与异常置顶区。
- 时间站点按子会话 `created`（派发时间）分桶，时间升序排列；站点数量上限默认 8，超出时合并相邻时间桶保证不超过上限。
- `created` 缺失或非法的子会话归入「未记录时间」站点，排在最前。
- 每个站点圆点颜色取该站点最需关注的状态，优先级：失败（红）> 运行中（蓝）> 等待中（灰）> 已完成（绿）。
- 站点下方显示时间标签与子会话数量；时间轴末端固定显示「现在」标记。
- 默认选中最后一个站点（最新派发时刻）；轮询刷新时若当前选中站点仍存在则保持选中，不存在时回退默认站点。
- 下方明细面板展示选中站点的子会话卡片（标题 + 岗位 · 状态 · 耗时），按失败→运行中→等待中→已完成排序，同状态最近活动时间优先。
- 明细面板右上提供「‹ 上一站」「下一站 ›」按钮，边界禁用；点击站点圆点直接切换。
- 顶部四态统计筛选继续生效：筛选状态下，该站点无匹配状态时站点变淡；明细卡片状态不匹配时变淡。
- 点击明细卡片触发 `open-node` 打开只读详情抽屉；顶部「首席技术官会话」按钮继续打开续聊抽屉。

## 接口规格

本需求不新增、不修改任何后端接口与 OpenCode 接口，继续消费现有只读接口（`session.get` / `session.list` / `session.active` / `session.diff` / `message.list` / `session.prompt` 等）。

`src/utils/sessionGraph.js` 移除旧方案 D 导出（`ROLE_GROUP_ORDER`、`GROUP_VISIBLE_LIMIT`、`buildRoleGroups`），新增：

- `MAX_TIME_STATIONS = 8`：时间站点数量上限默认值。
- `buildTimeStations(children, opts)`：
  - `children`：图谱子节点数组（字段 `id/title/status/roleKey/roleLabel/color/created/updated/durationMs/files`）。
  - `opts` 可覆盖：`now`（默认 `Date.now()`，仅用于时间标签格式化）、`maxStations`（默认 `MAX_TIME_STATIONS`，非正数或非法值回退默认，向下取整，最小 1）。
  - 返回：`{ stations, bucketMs, maxStations, defaultKey }`。
    - `stations[]`：按时间升序排列（「未记录时间」站点排在最前），每项 `{ key, index, start, end, label, rangeLabel, count, distribution: { completed, running, failed, waiting }, status, items }`；`key` 对「未记录时间」为 `unknown`，其余为 `t-<start>`；`start/end` 为毫秒时间戳（未知时间为 `null`）；`items[]` 为 `{ index, node, status, activityAt }`，`index` 为节点在 `children` 中的原始下标。
    - `label`：同一自然日为 `HH:mm`，跨自然日为 `MM-DD HH:mm`；未知时间为 `未记录时间`。
    - `rangeLabel`：`<start 标签>–<end 标签>`；未知时间为 `未记录时间`。
    - `bucketMs`：时间桶宽度（毫秒），最小 60000；无有效时间时为 60000。
    - `defaultKey`：最后一个站点的 `key`；空集合为空串。

画布组件 `SessionGraphCanvas.vue` 的 props / emits 保持不变：

- props：`graph`、`statusFilter`、`now`。
- emits：`open-node`、`open-file`。
- 新增选中站点状态 `selectedKey`；根会话 id 变化时清空选择；监听站点列表，选中站点失效时回退 `defaultKey`。
- 新增「现在」标记（不可点击）、站点进度线、上一站/下一站切换与筛选置灰逻辑。

页面 `SessionGraphPage.vue`：

- 保留顶部「首席技术官会话」按钮与 `SessionConversationDrawer` 绑定，不变。
- 更新图例说明为横向时间站点口径。

## 字段校验规则

- `children` 非数组：按空集合处理，返回 `stations: []`、`bucketMs: 60000`、`maxStations` 为解析后的上限、`defaultKey: ''`；数组内非对象元素（含 null）跳过。
- `status` 不在 `GRAPH_STATUS` 四态白名单内：统一按 `waiting` 兜底计数、配色与排序。
- `created` 缺失或非有限数值：归入「未记录时间」站点（`key: 'unknown'`，`start/end: null`），即使存在有效时间也排在最前；全部缺失时只有该站点。
- 时间桶计算：对有效时间取 `earliest = min(created)`、`latest = max(created)`、`range = latest - earliest`；初始 `bucketMs = max(60000, ceil((range + 1) / (maxStations * 60000)) * 60000)`；若 `floor(range / bucketMs) + 1 > maxStations` 则每次加 60000 直到不超过上限。桶下标 `floor((created - earliest) / bucketMs)`，仅保留有子会话的桶，按桶下标升序生成站点。
- 站点 `start = earliest + 桶下标 * bucketMs`，`end = start + bucketMs`。
- 站点 `status` 取站点内子会话的最需关注状态：失败 > 运行中 > 等待中 > 已完成。
- 站点内 `items` 排序：失败→运行中→等待中→已完成；同状态按 `activityAt`（`updated` 与 `created` 最大值，非法为 `null`）倒序，缺失排后；再按原始下标升序。
- `opts.maxStations` 非有限数值或小于 1：回退 `MAX_TIME_STATIONS = 8`；小数向下取整；`opts.now` 非法时取 `Date.now()`。
- `statusFilter` 为 `all` 或非法值：不做置灰；四态筛选值下，站点 `distribution[filter] === 0` 时站点变淡，明细卡片状态不匹配时变淡。
- 选中站点：初始为空；站点列表到达后若当前 `selectedKey` 不在站点中，选 `defaultKey`；选中站点存在时轮询刷新不清空用户选择。
- 上一站/下一站：已选站点在列表首项时上一站禁用，末项时下一站禁用；点击可用方向切换到相邻站点。

## 落库期望

本需求不产生任何落库写入。页面数据全部来自 OpenCode 只读接口与 `session.prompt` 续聊接口；选中站点、筛选状态与抽屉开关只存在于前端内存，不写 localStorage、不写数据库。

## 数据库设计

不涉及。无新增表、无字段变更、无索引变更。

## 验收口径

- `node scripts/verify-session-graph.mjs` 全部 PASS：覆盖空入参、非法 children、站点上限常量、时间桶合并与上限、未知时间站点、站点最需关注状态、四态分布、站点内与站点排序、默认站点、时间与范围标签、跨天标签、非法参数兜底、不修改入参数组。
- `node scripts/verify-session-graph-sfc.mjs` 全部 PASS：画布与页面编译零错误；时间站点轨道、站点圆点状态与选中态、现在标记、上下站切换、明细卡片与事件透传、状态筛选置灰、空态、图例文案、首席技术官会话按钮断言通过；移除方案 D 岗位折叠清单断言。
- `node scripts/verify-session-conversation-sfc.mjs` 全部 PASS（无回归）。
- `npm run build` 通过；5173 端口 `/session-graph` 页面与画布模块返回 200。

## 追加变更（v1.1，2026-12-22 用户要求）

- 时间站点改为按子会话 `created` 所在的本地自然小时分站：每小时一个站点，桶宽固定 `STATION_BUCKET_MS = 3600000`，不再有 8 个站点上限，也不再按分钟合并；未记录时间站点仍排最前。
- 站点标签：同日 `HH:00`，跨日 `MM-DD HH:00`；范围标签结束时间跨自然日时带 `MM-DD`。
- 任务胶囊默认只展示最近更新的 10 条（`TASK_VISIBLE_LIMIT = 10`），超过时在末尾渲染「点击更多（还有 N 条）」按钮，点击展开全部并可「收起」；当前查看任务不在前 10 条时替换末位保证选中可见；切换会话时收起。
- 接口规格无变化：仍为 OpenCode 只读接口 `session.list`、`session.get`、`session.active`、`session.diff` 与 `session.prompt`，不新增后端接口、不落库。
- 校验脚本同步：`verify-session-graph.mjs` 覆盖 1 小时桶宽、整点边界、25 小时 25 站、跨天标签；`verify-session-graph-sfc.mjs` 覆盖默认 10 条折叠与「点击更多」按钮契约。
