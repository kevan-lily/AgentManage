---
需求编号: REQ-20261230-DASHBOARD-AGENT-TASK-CHART
规格编号: SPEC-20261230-DASHBOARD-AGENT-TASK-CHART-V1
版本: v1.2
日期: 2026-12-30
covers: 首页仪表盘员工事项上方新增「员工任务量占比」模块：一条按员工任务数分段的占比堆叠条 + 两列图例（色点、头像、名称、数量与占比，固定高度滚动），头部支持今日 / 近 7 天 / 全部三档切换
状态: 已实施待验收（2026-12-30）
---

# 首页仪表盘「员工任务量占比」模块设计（方案 D）

## 1. 背景与目标

1.1 用户要在首页仪表盘「员工事项」上方加一个模块，统计每个 agent 员工的任务量。

1.2 时间维度提供三档切换：今日、近 7 天、全部。

1.3 经 5 套 UI 方案对比，用户选定方案 D：一条占比堆叠条 + 两列图例。

1.4 目标：一眼看出团队任务总量、各员工的任务数量与占比，切换时间维度后数字与条段立即变化。

## 2. 非目标（本期不做）

2.1 不做点击图例高亮、悬浮提示之外的交互动画。

2.2 不新增后端接口，不改插件与数据库。

2.3 不做历史数据导出、不下钻到会话列表（点击跳转员工事项已有列表）。

2.4 不引入图表库（项目无 echarts 依赖，堆叠条用纯 CSS 实现）。

## 3. 备选方案与取舍

3.1 方案 A 横向条形排行：两列横条，名字与数字最清晰；用户未选，因与下方员工事项卡片视觉重复度高、占比不直观。

3.2 方案 B 竖向柱状图：柱高直观；用户未选，因名字需缩写、员工增多后拥挤。

3.3 方案 C 员工卡网格：最紧凑；用户未选，因与员工事项卡片风格重叠。

3.4 方案 D 占比堆叠条 + 图例（选定）：一条 14px 横条按任务数比例分段，颜色取岗位色；下方两列图例给出色点、头像、名称、数量与占比。

3.5 方案 E 走势折线 + 前五榜：能看趋势；用户未选，因 11 人放不下只能看前五。

## 4. 界面规格

4.1 位置：`src/components/dashboard/Dashboard.vue` 中位于 `InsightStream` 行（`.insight-row`）之后、`AgentMatters` 行（`.briefing-row`）之前，新增一行容器 `.taskchart-row`，网格写法复用 `repeat(auto-fit, minmax(min(420px, 100%), 1fr))`。

4.2 卡片外壳：沿用 AgentMatters 卡片外观（边框、圆角、内边距、背景色与主题变量一致）；新组件名 `src/components/dashboard/AgentTaskChart.vue`。

4.3 卡头左侧：`📊 员工任务量占比` 标题 + 小字 `共 N 个任务` + `el-radio-group size="small"`，选项为今日（值 1）、近 7 天（值 7）、全部（值 0），默认今日。

4.4 卡头右侧：「刷新」小号 text 按钮（加载中显示转圈）。

4.5 堆叠条：高 14px，段间间隙 2px；每段颜色为对应员工岗位色；段宽按 `flex-grow` 等于该员工任务数；段最小宽 2px；首段左圆角 7px、末段右圆角 7px；每段 `title` 悬浮显示「名称 数量 · 占比%」。

4.6 图例：`grid-template-columns: repeat(2, minmax(0, 1fr))`，宽屏固定两列；视口宽 ≤640px 时改为单列；每项从左到右为 9px 圆角色块、16px 圆形员工头像（复用 RoleAvatar 的 round 模式）、名称（超出省略）、`数量 · 占比%`（右对齐、次要文字色、等宽数字）。
4.6.1 图例区固定最大高度 150px（约 6 行，每项行高 18px、行距 6px），条目超出时内部纵向滚动（`overflow-y: auto`），不撑高卡片；滚动条保留细样式，右侧留 4px 内边距避免文字贴滚动条。

4.7 加载：首次无数据时整卡 `v-loading`；定时静默刷新不显示遮罩、不闪。

4.8 空态：当前维度任务总数为 0 时，卡片内容区显示一行小字「该时间范围内暂无任务」，不显示堆叠条与图例。

4.9 失败：拉数失败时显示一行「员工任务量加载失败：<原因>」，保留上一次已渲染的图表数据；首次失败则同时走空态一行字。

4.10 深色模式：文字用 `--am-text` / `--am-text-secondary`，边框与背景沿用卡片主题变量；岗位色不随主题改。

4.11 页面宽度 1400 与宽度 390 时均不能出现横向滚动条（媒体查询沿用项目既有断点）。

## 5. 数据与口径

5.1 数据来源：与员工事项同源，`store.loadProjectSessions('', 500)` 拉全局会话（GET /api/session?limit=500），本组件自治拉数，不走 Dashboard 的 45 秒全家桶。

5.2 刷新节拍：首拉 + 自建定时器，`usageStore.activeSessionCount > 0` 时 3 秒、否则 10 秒（与 AgentMatters 同款）；`watch` 节拍变化时先清旧定时器再起新定时器；组件卸载清定时器。

5.3 手动刷新：`refresh()` 显示按钮加载，失败置错误行；静默刷新在加载中跳过本轮、失败只记 `console.warn`。

5.4 时间维度口径（本机时区自然日，与 AgentMatters 一致）：
- 今日（1）：起点 = 本机当天 0 点。
- 近 7 天（7）：起点 = 今天 0 点往前 6 天的 0 点（含今日共 7 天）。
- 全部（0）：起点 = 不设下限，所有 created 有效的会话。

5.5 会话纳入条件（与 AgentMatters 的 `aggregateByAgent` 同口径）：
- `session.time.created` 必须是有限数字，否则丢弃。
- 今日与近 7 天：`created >= 起点`，或 `time.updated >= 起点`，或运行中（`runningMap[session.id]?.type === 'running'`）三者满足其一即纳入。
- 全部：所有 `created` 有效的会话都纳入（无需再判 running）。

5.6 归组键：`session.agent` 为非空字符串则按该值分组；缺失或空串归「未指派」。

5.7 显示名：`store.agentPersonaNameMap` 中文人格名优先，其次 `FALLBACK_PERSONA_NAMES`，再回退 `session.agent` 原文（与员工事项卡名称规则一致）。

5.8 颜色：`matchRole(agentDesc(agent))?.color`（岗位色，来自 `AGENT_ROLES`）；命中不到与「未指派」统一用 `#94A3B8`。

5.9 排序：任务数降序；数量相同按显示名字符编码升序兜底（稳定）；「未指派」按数量参与排序，不特殊置顶。

5.10 合计：所有分组合计为 `total`；占比 = `round(count / total * 1000) / 10`（一位小数）。

## 6. 接口规格

6.1 不新增后端接口、不改 RPC 契约。

6.2 复用接口一：`store.loadProjectSessions(directory = '', limit = 500)`，底层 `GET /api/session?limit=500`（全局视角），返回数组，元素形状 `{ id, title, agent, model, cost, tokens, time: { created, updated }, outcome }`。

6.3 复用接口二：`store.loadBuiltinAgents()`，底层 `GET /api/agent`，仅当 `store.agentsLoaded` 为假时调用，用于 `matchRole` 输入。

6.4 复用接口三：`store.loadAgentFiles()` 与 `store.loadAgentFileDetails()`，仅当未加载过时调用，用于中文人格名（失败静默，与 AgentMatters 相同）。

6.5 复用数据：`usageStore.activeSessionCount` 用于刷新节拍分档。

6.6 组件对外暴露：`defineExpose({ refresh })`，供需要时手动调用（Dashboard 不自动调）。

## 7. 字段校验规则

7.1 `session.time.created`：`typeof === 'number' && Number.isFinite`，否则该会话丢弃。

7.2 `session.time.updated`：有限数字才用于「区间内」判断，否则只看 created 与运行中。

7.3 `session.agent`：`typeof === 'string' && trim() !== ''` 才作归组键，否则归「未指派」。

7.4 `session.id`：作 runningMap 取值键，缺失不影响纳入判断（取不到视为非运行中）。

7.5 分组计数 `count`：必须为 ≥1 的整数；`count < 1` 或非有限数的分组从结果中剔除。

7.6 `total`：所有分组 count 之和；`total === 0` 时不计算占比、不渲染条段与图例，显示空态小字。

7.7 占比：`Math.round(count * 1000 / total) / 10`，范围 0~100，保留一位小数，越小值也至少显示 `0.1%` 以上（跟随实际四舍五入结果）。

7.8 纯函数 `buildTaskStats(sessions, range, now, runningMap)` 在普通 `<script>` 块导出，不得 import 任何模块（校验脚本直接导入测试，与 AgentMatters 同约定）；输入非数组时当作空数组，不抛错。

7.9 员工名与颜色解析函数对未加载的 `builtinAgents` / 空描述返回空串或兜底色，不抛错。

## 8. 落库期望

8.1 无写入：本模块只读拉取会话与岗位清单，不写任何文件、不调写接口。

8.2 不新增本地存储键，不改既有 localStorage 结构。

8.3 定时器、事件监听在组件卸载时清理干净。

## 9. 数据库设计

9.1 不涉及数据库：无新表、无字段变更、无迁移脚本。

## 10. 文件清单

10.1 新增 `src/components/dashboard/AgentTaskChart.vue`。

10.2 修改 `src/components/dashboard/Dashboard.vue`：新增 `.taskchart-row` 容器与组件引用 `<AgentTaskChart />`（放 InsightStream 行与 AgentMatters 行之间）。

10.3 修改 `scripts/verify-dashboard-sfc.mjs`：把 `AgentTaskChart.vue` 加入编译清单，并加 Dashboard 行顺序断言（InsightStream 在 AgentTaskChart 之前、AgentTaskChart 在 AgentMatters 之前）。

10.4 新增 `scripts/verify-agent-task-chart-sfc.mjs`：编译校验 + 纯函数 `buildTaskStats` 断言（空输入、今日/7天/全部、缺 created 丢弃、运行中纳入、未指派归组、排序、占比四舍五入、总数 0）+ 模板契约断言（radio 三档、堆叠条、图例、空态、错误行、刷新按钮）。

## 11. 验收标准

11.1 首页仪表盘在「Agent 思维片段」下方、「员工事项」上方出现「员工任务量占比」卡片，1400 宽屏幕无横向滚动。

11.2 默认「今日」：条段与图例按当日任务数降序，数量与占比数字正确（合计 100% 允许 ±0.3 的舍入误差）。

11.3 切换近 7 天、全部后，总数、条段、图例同步变化；切回今日结果与首次一致。

11.4 悬浮条段显示「名称 数量 · 占比%」。

11.5 空维度（无任务）显示空态小字；连接失败显示错误行且保留旧图。
11.5.1 图例区最大高度 150px，条目超过 6 行时内部滚动，不撑高卡片（可临时注入多条数据核对，或由校验脚本断言样式）。

11.6 浅色与深色主题下文字与背景可读，岗位色条段可辨。

11.7 `verify-dashboard-sfc.mjs`、`verify-agent-task-chart-sfc.mjs` 全 PASS，`npm run build` 成功。

## 12. 变更记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v1.0 | 2026-12-30 | 初版，方案 D 定型 |
| v1.1 | 2026-12-30 | 图例区改为固定最大高度 150px 内部滚动（用户确认）；排序兜底键明确为归集键；状态改已批准待实施 |
| v1.2 | 2026-12-30 | 图例列宽实测修正：宽屏固定 2 列（`repeat(2, minmax(0, 1fr))`），≤640px 单列；状态改已实施待验收 |
