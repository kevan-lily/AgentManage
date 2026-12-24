> 需求编号：REQ-2026-12-23-SG-07
> 规格编号：SPEC-2026-12-23-SG-07
> 版本：v1.1
> 日期：2026-12-23
> covers：会话关系图页顶部「首席技术官 · 全部任务」任务卡片改版（方案 A 横向卡片轨道 + 项目名 + 活跃子会话岗位头像）、全项目岗位色头像卡片统一替换

# 会话关系图任务列表 UI 重做设计（方案 A + 岗位色头像卡片）

## 背景与目标

用户指出会话关系图页顶部「首席技术官 · 全部任务」胶囊列表观感不佳，从 4 套候选（A 横向任务卡片轨道、B 左侧任务侧栏、C 状态分组看板条、D 紧凑表格任务列表）中选定方案 A。随后追加两点要求：

1. 任务卡片除任务标题外，还要展示项目名称与该任务的 agent 小头像。
2. 不同岗位 agent 使用不同颜色风格的头像卡片，并在全项目统一替换现有裸头像，做到按颜色区分岗位。

用户已确认：任务卡头像展示「该任务活跃子会话的岗位头像」；颜色风格头像卡片范围是「全项目统一替换」。

## 任务卡片规格（方案 A 改版）

- 外层 `.sg-task-filter` 保留白底、圆角 12px 卡片形态，纵向结构：头部行 + 横向卡片轨道。
- 头部行：首席技术官圆点、标题「首席技术官 · 全部任务」、数量徽标；右侧文字按钮「展开全部 N 条 / 收起」。原虚线胶囊「点击更多（还有 N 条）」移除。
- 卡片尺寸：宽 220px、高 78px（窄屏 ≤ 640px 时宽 196px），间距 8px；单行横向排列，轨道 `overflow-x: auto` 隐藏原生滚动条。
- 卡片内容：
  - 左侧 3px 状态色竖条：运行中 `#2563eb`、已完成 `#22c55e`、失败 `#ef4444`、等待中 `#94a3b8`。
  - 左侧 40px 岗位色头像卡片（`RoleAvatar`），岗位取「该任务活跃子会话」的岗位，无子会话回退任务自身岗位（首席技术官）。
  - 右侧文本区三行：第 1 行任务标题单行省略；第 2 行项目名称（前置文件夹小图标，单行省略，无项目名时隐藏该行）；第 3 行状态胶囊 + 时间文案（运行中为已运行时长，其余为最近运行时间）。
- 选中卡片：金边 `#b8860b`、浅金底 `#fdf6e3`、金色阴影、底部居中 12px 旋转小三角指向画布。
- 滚动增强：右侧 76px 渐变遮罩仅在可向右滚动时显示；左/右圆形箭头按钮仅在该方向可滚动时显示，点击按「实测卡片宽 + 间距 8」步进滚动；折叠态竖向滚轮在可横向溢出时转为横向滚动；容器尺寸变化由 `ResizeObserver` 与窗口 `resize` 重算箭头显隐。
- 展开态：点击「展开全部 N 条」后轨道改为换行网格展示全部任务，按钮变为「收起」；收起恢复单行轨道并把当前选中卡片滚入视口。默认收起只展示最近 10 条。
- 无障碍：列表保留 `role="group"` 与 `aria-label="首席技术官全部任务"`；卡片为原生 `button`，带 `aria-pressed` 与 `title`（含岗位名与完整标题）；箭头按钮带 `aria-label`；遮罩 `pointer-events: none`；`prefers-reduced-motion: reduce` 下关闭平滑滚动与过渡动画。

## 任务卡字段与派生规则

- `taskOptions` 在现有字段（`id`、`title`、`running`、`activityAt`、`metaText`）基础上新增：
  - `directory`：会话 `location.directory`（字符串，缺失为空串）。
  - `projectName`：取 `directory` 末段非空目录名（与首页员工事项 `projectNameOf` 同口径），空目录为空串，模板不渲染项目行。
  - `activeRoleKey`：该任务活跃子会话的岗位 key。
- 活跃子会话口径（新增纯函数 `buildTaskActiveRoleMap(sessions, activeMap)` 计算，入参为 `session.list` 全量会话与 `session.active` 映射）：
  - 仅取 `parentID` 非空且非字符串的会话按 `parentID` 归组到父任务；父任务 id 必须非空字符串。
  - 排序：优先运行中子会话（`sessionStatusOf === 'running'`），其次按 `time.updated` 优先、回退 `time.created` 倒序，再按 id 升序。
  - 排序第一的子会话即为活跃子会话，取其岗位 `roleKeyOfAgent(child.agent)`。
  - 任务无任何子会话或会话列表非法时，回退 `roleKeyOfAgent(task.agent)`（首席技术官）。
- 新增字段全部容错：非对象、空字符串、非法时间戳、未知岗位 key 均回退为空串或 `cto`，不抛错。
- `visibleTaskOptions` 仍按 `TASK_VISIBLE_LIMIT = 10` 截断，并保留「选中项不在前 10 条时替换最后一条」逻辑；展开态展示全部 `taskOptions`。
- 滚动状态：通过轨道 `scrollLeft`、`scrollWidth`、`clientWidth` 计算左右箭头显隐，监听滚动与窗口尺寸变化（`ResizeObserver`），组件卸载时移除监听。
- 切换会话时 `resetState` 重置展开态为收起（沿用既有行为）；展开/收起或选中任务变化后，选中卡片通过 `scrollIntoView({ block: 'nearest', inline: 'nearest' })` 滚入视口。

## 岗位色头像卡片（全项目统一）

- 新增组件 `src/components/workbench/RoleAvatar.vue`，封装岗位色头像卡片；原 `AvatarIcon.vue` 保留为内部人物画面，不改其 SVG 岗位形象与 `crownVisible` 导出。
- 组件 props：`roleKey`（默认空串）、`agentName`（默认空串）、`size`（卡片外框边长 px，默认 32）、`working`（默认 false）。
- 视觉规格：
  - 卡片外框：正方形、圆角 = 边长的 30%；背景为岗位色 14% → 3% 的 135° 线性渐变（白色为底）；边框 1.5px 为岗位色 55% 透明度；阴影 `0 1px 2px rgba(15,23,42,.08)`。
  - 岗位色取 `AGENT_ROLES` 的 `color`：项目经理 `#E6A23C`、前端 `#409EFF`、后端 `#67C23A`、测试 `#F56C6C`、DBA `#909399`、安全审计 `#C45656`、文档 `#9254DE`、运维 `#13C2C2`、Git 管理员 `#EB2F96`、首席技术官 `#B8860B`、架构师 `#8B5CF6`；未知或空岗位回退中性灰 `#90A4AE`。
  - 内部卡通头像：`AvatarIcon` 尺寸 = 卡片边长 × 0.76（四舍五入），居中；保留皇冠与 `working` 打字动画。
  - `working`：卡片外圈岗位色脉冲光环（2px，1.4s）；`prefers-reduced-motion: reduce` 下与内部打字动画一并关闭。
  - 透明度颜色统一用 `color-mix(in srgb, <岗位色> <百分比>, transparent)` 实现，不支持 `color-mix` 时回退纯岗位色实线边框 + 白色底。
  - 无障碍：外层不加 `aria-hidden`，内部 `AvatarIcon` 保留 `role="img"` 与 `aria-label` 岗位形象说明。
- 全项目替换清单（各调用处把 `<AvatarIcon>` 换成 `<RoleAvatar>`，`size` 取原数值，布局容器宽高按需适配卡片外框，不改交互与文案）：
  - `src/components/dashboard/AgentMatters.vue`（员工事项卡片，size 32，`working` 透传）
  - `src/components/workbench/BriefingCard.vue`（简报卡、抽屉头部，size 32）
  - `src/components/workbench/TaskCard.vue`（队长、队员重叠头像组，size 24 / 20）
  - `src/components/workbench/TaskCardEditor.vue`（队员瓦片、候选列表、发起队长、草稿队员，size 44 / 32 / 24 / 22）
  - `src/components/session/SSessionGraphNode.vue`（关系图节点，size 34 / 56；外圈 role-fx 动效保留）
  - `src/components/session/SessionGraphCanvas.vue`（时间线任务节点与明细卡，size 26 / 40）
  - `src/components/session/SubSessionDialog.vue`（子会话弹窗头部，size 40）
  - `src/components/config/AgentEditor.vue`（工位卡、详情抽屉头部，size 52 / 56）
  - `src/components/config/AgentWizard.vue`（岗位选择项，size 44）
- 替换后全面检查各宿主容器是否固定宽高导致裁切；固定宽高需同步放大到卡片外框或改用 `RoleAvatar` 的 `size` 控制，不自造第二套头像样式。

## 接口规格

不新增、不修改后端接口与 OpenCode 只读接口调用。`session.list` 返回的会话对象新增读取 `location.directory` 与子会话 `parentID`、`agent` 字段，均为既有字段；`session.get`、`session.active`、`session.diff`、`message.list` 入参与消费字段不变。任务列表只消费现有 `allSessions`、`roleTasks`、`activeMap` 计算结果，不发起额外请求。`.http` 接口文档无需更新。

## 落库期望与数据库设计

纯前端展示层改造，不新增或修改任何数据库表、字段、索引与落库逻辑，不读写本地持久化存储。

## 改动文件

- 新增 `src/components/workbench/RoleAvatar.vue`：岗位色头像卡片组件。
- 修改 `src/utils/sessionGraph.js`：`collectRoleTasks` 产出新增 `directory`；新增并导出目录末段名工具与 `buildTaskActiveRoleMap` 纯函数（含 JSDoc 类型注释）。
- 修改 `src/components/session/SessionGraphPage.vue`：任务卡片轨道改版，接入头像卡片、项目名、活跃子会话岗位，新增滚动箭头与展开/收起逻辑。
- 修改上列 9 个组件的 `AvatarIcon` 调用为 `RoleAvatar`（含必要样式适配：TaskCard 去掉队员圆形描边样式，SessionGraphCanvas 去掉圆形边框容器，SessionGraphNode 与 SubSessionDialog 保持原容器尺寸）。
- 修改 `scripts/verify-session-graph.mjs`、`scripts/verify-session-graph-sfc.mjs`：补充项目名与活跃子会话岗位映射纯函数断言、任务卡片与 `RoleAvatar` 编译契约断言；同步更新 `scripts/verify-agentmatters-sfc.mjs`、`scripts/verify-briefing-sfc.mjs`、`scripts/verify-wizard-sfc.mjs` 的 `AvatarIcon` 断言为 `RoleAvatar`。

## 验证标准

- `node scripts/verify-session-graph.mjs`、`node scripts/verify-session-graph-sfc.mjs` 全部 PASS。
- `node scripts/verify-dashboard-sfc.mjs`、`node scripts/verify-workbench-sfc.mjs`、`node scripts/verify-avatars-sfc.mjs` 等涉及组件的 verify 脚本全部 PASS。
- `npm run build` 成功。
- 浏览器核对：任务卡展示标题、项目名、活跃子会话岗位头像；默认 10 张单行横滑、箭头显隐；点击切换关系图；选中金边与小三角；展开全部换行网格；全项目各页面头像均为岗位色卡片且无裁切、无错位。
