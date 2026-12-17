# 首页第二轮优化设计（2026-12-17）

## 背景

第一轮交付（提交 0eaefd2）后用户追加 6 条需求：不推送 remote、实现一键批准/拒绝、表单类交互纳入「需要拍板」、卡片展示最近活动时间、最近任务数改 4 条、DDL 审计模块加宽并删除 Token 统计。范围仍限首页模块。

## 需求逐条与方案

### 1. 不推送 remote
本仓库不配置远程地址，git_admin 只做本地提交。

### 2. 一键批准/拒绝（permission）
- 接口（已查证 SDK 类型）：`client.permission.reply({ sessionID, requestID, decision: 'once' | 'always' | 'reject', message? })`。
- 界面：详细弹窗内待拍板 permission 条目增加「批准」「拒绝」按钮（`.stop` 防止冒泡）。批准 = decision `'once'`，拒绝 = decision `'reject'`。
- 行为：点击后禁用按钮（每请求独立 busy 状态防重复），调用成功后重新拉取待拍板列表并 ElMessage 成功提示；失败 ElMessage.error 提示且不禁用。
- 校验脚本断言：模板含批准/拒绝按钮与 permission.reply 调用，setup 含防重入 busy。

### 3. 表单类交互纳入「需要拍板」
- 接口（已查证 SDK 类型）：
  - `client.form.list()` → `{ location, data: Form.Info[] }`（Form.Info 含 id / sessionID / title / metadata / fields）。
  - `client.session.form.reply({ sessionID, formID, answer: { [key]: 值 } })`。
  - `client.session.form.cancel({ sessionID, formID, message? })`。
- 数据：新增 `pendingForms` ref，与 `pendingPermissions` 同节奏（loadData 内拉取、10 秒心跳），兼容 `r?.data ?? r` 与裸数组，失败静默 warn 保留旧值。
- 汇总：待拍板计数 = CTO 会话的 permission 请求数 + CTO 会话的表单数；弹窗内待拍板条目同时覆盖两类（permission 与表单都按会话归属置顶）。
- 表单条目 UI：显示标题 + 字段数；点击展开字段表单（`el-form` 风格）：
  - 字段类型渲染：`string`（带 `options` 时用 el-select，否则 el-input）、`number`/`integer`（el-input-number）、`boolean`（el-switch）、`multiselect`（el-select multiple，取 options）、`external`（只读说明文本）。
  - `required` 字段提交前校验，缺失时 ElMessage.warning 不提交。
  - 操作：「提交」→ `session.form.reply`；「取消表单」→ `session.form.cancel`。成功后重新拉取待拍板列表。
  - `hidden: true` 或不可识别类型的字段不渲染。
- 弹窗排序：待拍板（permission + 表单）优先 → 执行中 → time.updated 倒序。

### 4. 卡片最近活动时间
- 聚合函数 `aggregateByAgent` 为每组增加 `lastActiveTs`：组内会话 `time.updated ?? time.created` 的最大值。
- 新增/复用相对时间格式化函数导出 `formatRelativeTime(ts, now)`（刚刚 / N 分钟前 / N 小时前 / N 天前 / 更早显示月日时间），用组件 `tickNow` 驱动模板每 10 秒重算。
- 卡片头部状态行展示「最近活动」：`最近活动 刚刚 / 5 分钟前`。

### 5. 最近任务改成 4 条
- `cardTaskList` 中已完成列表 `done.slice(0, 2)` 改为 `done.slice(0, 4)`；校验脚本断言同步。

### 6. DDL 审计模块优化 + 删除 Token 统计
- `Dashboard.vue`：从右栏 side-col 移除 `TokenStats`（删模板、import、tokenStatsRef、refresh 调用）；删除后右栏保留 ProjectStats、TaskTimeline、QuickActions。
- `DdlAuditCard` 移出 side-col，在 `workbench-row` 之后独占整行（新增 `ddl-row` 行，样式沿用 briefing-row 的网格独占模式），工作台左侧文档与右栏其余模块恢复正常宽度分配。
- `TokenStats.vue` / `TokenChart.vue` 文件暂保留（首页不再引用），避免误删校验脚本编译范围内的文件；如需物理删除另开任务。
- `verify-dashboard-sfc.mjs` 如有 TokenStats / DDL 位置相关断言需同步。

## 改动文件

1. `src/components/dashboard/AgentMatters.vue`（第 2-5 点）
2. `src/components/dashboard/Dashboard.vue`（第 6 点）
3. `scripts/verify-agentmatters-sfc.mjs`、`scripts/verify-dashboard-sfc.mjs`（断言同步）
4. 设计文档本轮文件

## 验证要求

- `node scripts/verify-agentmatters-sfc.mjs`
- `node scripts/verify-dashboard-sfc.mjs`
- `node scripts/verify-ddlaudit-sfc.mjs`
- `npx vite build`

## 遗留与可选

- 表单 `when` 条件显隐、`pattern` / `minLength` / `format` 严格校验暂不做，只做 required 与控件类型渲染。
- 表单填写在弹窗内完成，不额外新增独立审批中心页面。
- 一键批准/拒绝的 `always`（永久允许）未做，仅 `once` 与 `reject`。
