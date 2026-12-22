# 会话关系图「岗位树形折叠清单 + 异常置顶 + 首席技术官会话按钮」设计文档

> 需求编号：REQ-2026-12-22-SG-04
> 规格编号：SPEC-2026-12-22-SG-04
> 版本：v1.0
> 日期：2026-12-22
> covers：会话关系图页面（/session-graph）子会话视图改为「岗位树形折叠清单 + 异常置顶」；顶部栏新增「首席技术官会话」按钮打开 SessionConversationDrawer 续聊抽屉；移除方案二泳道卡片时间轴与方案 A 聚合泳道总览；保留根会话行、完成进度条、四态统计筛选、节点详情弹窗与文件差异弹窗

## 背景

用户于 2026-12-22 否定方案 A「大数据量聚合泳道总览（点击时间桶下钻）」，要求重新设计更优秀、数据量大也能一眼看清全貌的方案。用户查看四套设计图后选定方案 D「岗位树形折叠清单 + 异常置顶」，并要求额外增加一个「首席技术官会话」按钮，方便与 agent 直接交互。

本次为纯前端改造，不改后端接口、OpenCode 接口、插件、路由、数据库。

## 用户已确认的决策（2026-12-22）

- 方案 D「岗位树形折叠清单 + 异常置顶」为最终子会话视图，取代方案二与方案 A，不再按子会话数量切换视图。
- 异常区「需处理与运行中」固定在岗位清单上方，失败与运行中子会话全部列出；无异常项时不渲染该区。
- 岗位清单按固定岗位顺序展示（架构师、前端工程师、后端工程师、测试工程师、DBA、Git 管理员、通用代理），只展示有子会话的岗位。
- 每个岗位行展示：展开/收起箭头、岗位色条、岗位头像字符、岗位名、子会话数量、四态分布迷你条、四态数量文案、最近活动时间。
- 岗位默认展开首个含失败子会话的岗位；无失败时展开首个含运行中岗位；都无时展开首个岗位。
- 展开后的子会话行默认最多展示 5 条，超出显示「展开其余 N 个子会话」按钮，点击展示全部；全部展示后按钮变为「收起子会话」。
- 子会话行按失败→运行中→等待中→已完成优先级排序，同状态按最近活动时间倒序，再按原下标升序。
- 顶部四态统计筛选继续生效：选中某状态时，不支持该状态的岗位、异常卡与子会话行变淡。
- 顶部栏新增「首席技术官会话」按钮：仅当前根会话为首席技术官时可用，点击打开 SessionConversationDrawer 抽屉（复用现有组件，支持消息流渲染、自动刷新、续聊输入与可点选项）。
- 点击根节点仍打开只读详情抽屉 SubSessionDialog；画布内点击异常卡、岗位子会话行、根节点文件 chip 的既有事件口径不变。

## 接口规格

本需求不新增、不修改任何后端接口与 OpenCode 接口，继续消费现有只读接口（`session.get` / `session.list` / `session.active` / `session.diff` / `message.list` / `session.prompt` 等）。

`src/utils/sessionGraph.js` 移除旧布局导出（`LANE_ROLE_ORDER`、`formatAxisTime`、`layoutSessionLanes`、`layoutAggregatedLanes`、`LANE_AGGREGATE_THRESHOLD`），新增：

- `ROLE_GROUP_ORDER = ['architect', 'frontend', 'backend', 'tester', 'dba', 'git_admin', 'generic']`：岗位清单固定顺序。
- `GROUP_VISIBLE_LIMIT = 5`：展开后的子会话行默认展示上限。
- `formatListTime(ts, now)`：列表时间展示，同一自然日返回 `HH:mm`，跨自然日返回 `MM-DD HH:mm`，非法时间返回空串。
- `buildRoleGroups(children, opts)`：
  - `children`：图谱子节点数组（字段 `id/title/status/roleKey/roleLabel/color/created/updated/durationMs/files`）。
  - `opts` 可覆盖：`now`（默认 `Date.now()`）、`visibleLimit`（默认 `GROUP_VISIBLE_LIMIT`，最小值 1）。
  - 返回：`{ groups, focus, defaultExpandedKey, visibleLimit }`。
    - `groups[]`：`{ key, roleLabel, color, short, count, distribution: { completed, running, failed, waiting }, latestAt, latestLabel, items }`。`items[]` 为 `{ index, node, status, activityAt }`，`index` 为该节点在 `children` 中的原始下标。
    - `focus[]`：失败与运行中子会话数组，元素结构同 `items[]`，失败在前、运行中在后，同状态按最近活动时间倒序。
    - `defaultExpandedKey`：首个含失败子会话的岗位 key；无失败取首个含运行中的岗位 key；都无取首个岗位 key；空集合返回空串。

画布组件 `SessionGraphCanvas.vue` 的 props / emits 保持不变：

- props：`graph`、`statusFilter`、`now`。
- emits：`open-node`、`open-file`。
- 移除 ResizeObserver 与容器宽度测量，移除 `SessionGraphLaneCard` 引用。

页面 `SessionGraphPage.vue` 新增：

- `ctoChatVisible` 抽屉开关。
- `ctoChatSessionId`：仅根节点存在且 `roleKey === 'cto'` 且 `id` 非空时返回根会话 id，否则空串。
- `rootDirectory`：从根会话 `location` 提取完整项目目录（兼容字符串与对象两种形状）。
- 顶部栏按钮「首席技术官会话」：无可用首席技术官根会话时禁用；点击置 `ctoChatVisible = true`。
- 页面挂载 `SessionConversationDrawer`，绑定 `session-id`、`session-title`、`session-time`、`directory`、`leader-name="首席技术官"`、`leader-agent-id="lizhengkai_skill"`。

## 字段校验规则

- `children` 非数组：按空集合处理，返回 `groups: []`、`focus: []`、`defaultExpandedKey: ''`；数组内的非对象元素（含 null）跳过。
- `status` 不在 `GRAPH_STATUS` 四态白名单内：统一按 `waiting` 兜底计数、排序与展示。
- `roleKey` 缺失或不在 `ROLE_GROUP_ORDER` 内：归入 `generic` 岗位；岗位名取首个节点非空 `roleLabel`，否则回退 `ROLE_LABELS[key]`；配色取首个节点合法 `#RRGGBB`，否则回退 `ROLE_COLORS[key]`。
- `short`：岗位名首字符，空串回退「通」。
- `created` / `updated` 缺失或非有限数值：忽略该项；两者都缺失时 `activityAt = null`、`latestAt = null`、`latestLabel = ''`；`activityAt` 取两者最大值。
- `opts.visibleLimit` 非正数或非有限数值：回退 `GROUP_VISIBLE_LIMIT = 5`；小数向下取整；`opts.now` 非法时取 `Date.now()`。
- `statusFilter` 为 `all` 或非法值：不做置灰；四态筛选值下，岗位 `distribution[filter] === 0` 时整行变淡（含展开区），异常卡与子会话行状态不匹配时变淡。
- 展开状态：根会话 id 变化时重置已展开岗位集合与「展开全部」集合；首次拿到数据后自动展开 `defaultExpandedKey` 对应岗位；用户手动切换后不再被轮询刷新覆盖。
- 抽屉展示：根会话非首席技术官或无 id 时按钮禁用且 `ctoChatSessionId` 为空串；`SessionConversationDrawer` 内部仍按既有只读门禁决定是否可续聊。
- 轮询刷新时 `graph` 引用变化不重置展开状态与展开全部状态（仅根会话 id 变化才重置）。

## 落库期望

本需求不产生任何落库写入。页面数据全部来自 OpenCode 只读接口与 `session.prompt` 续聊接口；展开状态、筛选状态与抽屉开关只存在于前端内存，不写 localStorage、不写数据库。

## 数据库设计

不涉及。无新增表、无字段变更、无索引变更。

## 验收口径

- `node scripts/verify-session-graph.mjs` 全部 PASS：新增岗位树形分组用例覆盖空入参、非法入参、固定岗位顺序、四态分布统计、非法状态与未知岗位兜底、异常置顶筛选与排序、组内明细排序、最近活动时间与跨天格式、默认展开岗位规则、可见上限与非法值回退、不修改入参数组。
- `node scripts/verify-session-graph-sfc.mjs` 全部 PASS：`SessionGraphCanvas.vue` 与 `SessionGraphPage.vue` 编译零错误；岗位树形分组渲染、异常置顶区、展开/收起、默认可见上限与展开其余按钮、状态筛选置灰、根节点与空态、页面「首席技术官会话」按钮与 SessionConversationDrawer 绑定、图例文案同步断言通过；移除 `SessionGraphLaneCard.vue` 相关断言。
- `node scripts/verify-session-conversation-sfc.mjs` 全部 PASS（无回归）。
- `npm run build` 通过；5173 端口 `/session-graph` 页面与画布模块返回 200。
