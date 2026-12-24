> 需求编号：REQ-2026-12-23-SG-08
> 规格编号：SPEC-2026-12-23-SG-08
> 版本：v1.0
> 日期：2026-12-23
> covers：会话关系图页顶部标题改会话名称并去掉首席技术官标识、任务列表上方新增项目过滤、四态状态统计迁到子会话进度左侧、顶部中部展示任务说明（任务卡 description）

# 会话关系图页顶部信息区优化设计（标题 / 项目过滤 / 状态迁移 / 任务说明）

## 背景与目标

用户对会话关系图页（`SessionGraphPage.vue`）顶部提出三项优化：

1. 左上角「返回」按钮旁的固定标题「会话关系图」改为当前会话名称，旁边的首席技术官岗位标识去掉。
2. 任务列表上方增加按项目过滤。
3. 最上面「子会话 / 运行中 / 已完成 / 失败 / 等待中」状态统计移到子会话进度左侧，顶部中间和右侧留白放会话任务说明（任务描述）。

用户已确认：任务描述直接取任务卡里的 `description` 字段（不取根会话最新消息）。

## 改动规格

### 1. 顶部标题区

- `.sg-page-title` 文案改为 `rootNode.title`；`rootNode` 未就绪时回退「会话关系图」。
- 标题超长单行省略（`max-width: 420px`），`title` 悬浮显示完整会话名称。
- 移除 `.sg-root-role` 首席技术官岗位标识（模板与样式一并移除）。
- 副行保留项目目录名 `rootDirName`，无目录时显示原说明「子会话关系与实时任务流转」。
- 「首席技术官会话」按钮保留，打开会话抽屉逻辑不变。

### 2. 项目过滤（任务列表上方）

- 位置：`.sg-task-filter` 卡片内、头部行下方、横向任务卡片轨道上方，新增 `.sg-project-filter` 区块。
- 控件：`el-select`（size="small"，宽 180px，`aria-label="按项目过滤任务"`）。
- 选项：首项「全部项目」（value 为空串），其后取任务列表 `taskOptions[].projectName` 去重后按中文排序。
- 交互：`projectFilter` 空串展示全部；非空时按 `projectName === projectFilter` 精确过滤。
- 过滤后的列表驱动：头部数量徽标、展开判断与「展开全部 N 条 / 收起」文案、默认最近 10 条截断、当前选中任务合并保留规则。
- 任务列表刷新后已选项目若已不存在，自动恢复「全部项目」。

### 3. 四态状态统计迁移

- 原位于页顶栏右侧的 `.sg-stats`（子会话 / 运行中 / 已完成 / 失败 / 等待中 五个按钮）整体移入 `SessionGraphCanvas.vue` 根会话行。
- `SessionGraphCanvas.vue` 在根会话行新增 `.sg-root-status-area` 容器（同排靠右、可换行），内部从左到右为 `.sg-root-stats`（`<slot name="root-stats" />`）与 `.sg-root-side`（子会话进度与分段条）。
- 页面通过 `<SessionGraphCanvas>` 的 `#root-stats` 插槽传入原有统计按钮，按钮的 `statusFilter` 切换、`aria-pressed`、`role="group"`、`aria-label="按状态筛选子会话"` 与样式保持不变。

### 4. 任务说明（任务描述）

- 位置：页顶栏左侧标题区与右侧刷新区之间，`.sg-task-brief` 弹性占满中部与右侧留白，单行省略，`title` 给完整文案。
- 内容：标签胶囊「任务说明」+ 任务描述正文。
- 数据来源：既有只读 RPC `amui` 的 `taskboard.list`（`getAmuiRpc().taskboardList()`）。
- 匹配规则：遍历返回的 `cards`，命中存在 `card.sessions[].sessionID === sessionId` 的任务卡。
- 文案规则：`description` 为字符串时 `trim()`；有值展示描述；空描述显示「暂无任务描述」；未匹配到任务卡也显示「暂无任务描述」。
- 悬浮提示：有描述显示完整描述；任务卡无描述显示「任务卡暂无描述」；未匹配显示「当前会话未匹配到任务卡」。
- 拉取时机：首屏加载、手动刷新、或此前从未成功加载过时拉取；5 秒轮询不重复拉取；失败仅告警日志并保留旧值，不阻塞关系图加载。
- 切换会话时任务卡列表保持缓存，匹配计算随 `sessionId` 自动更新。

## 接口规格

本改动只改前端，不新增、不修改后端接口。

- 复用接口：`POST /api/rpc/amui/taskboard.list`（经由 `getAmuiRpc().taskboardList()`）。
  - 入参：`{}`。
  - 返回：`{ cards: Array<{ id, title, description, leader, members, sessions?: Array<{ sessionID, createdAt?, ... }>, ... }> }`。
- 其余仍复用既有只读接口：`session.get`、`session.list`、`session.active`、`session.diff`、`message.list`，调用方式与轮询周期不变。

## 字段校验规则

- `res?.cards` 非数组时归一为空数组。
- `card` 非对象时跳过匹配。
- `card.sessions` 非数组时按空数组处理。
- `sessions[].sessionID` 与当前 `sessionId` 做严格相等比较。
- `card.description` 非字符串时按空串处理；字符串经 `trim()` 后再判空。
- `projectFilter` 只接受 `projectOptions` 中存在的值；选项列表变化导致已选值消失时重置为空串。
- `taskOptions[].projectName` 为空串或缺失的任务不出现在项目选项中，但仍属于「全部项目」。

## 落库期望

本页面对任务卡数据只读，不调用 `taskboard.save`、`taskboard.remove` 等写接口，不改变任何落库内容。任务卡持久化仍由任务栏既有保存链路写入 `amui/taskboard/taskboard.json`，字段结构与校验规则保持不变。

## 数据库设计

无数据库表结构变更、无 SQL 执行、无数据库操作。项目过滤与任务说明均为前端内存计算。

## 验证

- `node scripts/verify-session-graph-sfc.mjs`：覆盖顶部标题改会话名称与移除岗位标识、项目过滤控件与逻辑、四态统计迁入画布 `root-stats` 插槽、任务说明读取 `taskboard.list` 与匹配规则。
- `node scripts/verify-session-graph.mjs`、`node scripts/verify-dashboard-sfc.mjs`、`node scripts/verify-workbench-sfc.mjs`、`node scripts/verify-task-detail-panels.mjs` 等既有校验脚本。
- `npm run build` 构建通过。
