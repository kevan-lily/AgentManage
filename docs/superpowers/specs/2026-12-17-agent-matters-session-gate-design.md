# 员工事项卡片化 + 会话指令锁首席技术官 + 轨迹展示优化 设计文档

日期：2026-12-17
作者：lizhengkai_skill（首席技术官）
状态：待用户批准（含待确认项）
规模：中等（3 个改动块，8 个实现文件 + 4 个校验脚本）

## 意图与动机

1. 上轮（首页员工简报任务直出）把两页共用的 BriefingCard 改成了整行区块列表，但实际只应改首页：工作台页要维持原卡片形态。
2. 首页员工简报改名「员工事项」，整行列表不实用，改为卡片 + 光标悬停（hover）自动下拉任务清单。
3. 所有会话发送指令的入口只留首席技术官（lizhengkai_skill）岗位；其它 agent 不设单独会话入口，只能只读展示「操作轨迹 + 思考过程」，且展示 UI 要逻辑连贯。

## 已定决策（2026-12-17 用户拍板）

| 决策点 | 结论 |
|--------|------|
| 工作台页员工简报 | 恢复上一版卡片+明细抽屉（方案 A 恢复旧版） |
| 首页员工事项交互 | 卡片 + hover 浮层下拉任务列表（不点击） |
| 非首席技术官会话展示 | 展示思考过程(reasoning) + 工具调用轨迹(tool)，推翻 12-16 屏蔽工具调用的旧要求 |
| 任务卡「队长」字段 | 保留可编辑（任意队员可转移队长、导出任务单队长行不变）；只锁发起会话面板与 taskMd 的 leader |
| SessionMessagesDialog | 同步按 segments 升级（思考过程+工具轨迹） |
| 员工事项聚合口径 | 保持按 session.agent 聚合（接受新会话全归首席技术官卡，其它员工卡只剩历史会话）；不动聚合规则 |

## 现状（2026-12-17 探明，全部只读）

- **上轮改动未提交**：工作区 3 文件新状态；`git HEAD` 里旧版 `BriefingCard.vue`（623 行，150×64 小工位卡横排 + el-drawer 明细抽屉 + SessionMessagesDialog 接线）与旧版 `verify-briefing-sfc.mjs` 完好可还原。
- **首页 Dashboard.vue**：当前顺序 StatusBar → insight-row（InsightStream 思维片段，已上移）→ briefing-row（BriefingCard）→ workbench-row。import `BriefingCard from '../workbench/BriefingCard.vue'`，模板 `<BriefingCard ref="briefingCardRef" />`，30 秒刷新回调 `briefingCardRef.value?.refresh()`。
- **发起会话（TaskCardEditor.vue）**：
  - `onLaunchSession()` 拦截 `if (!draftLeader.value)`「请先设置队长」；`selectedLeader.value = draftLeader.value`。
  - `leaderOptions` = 草稿队长 ∪ 草稿队员（所有人可选，即每个 agent 都能当会话执行者）。
  - `onConfirmLaunch()`：校验 selectedLeader → `session.create({ agent: selectedLeader.value })` → `session.prompt(promptText)` → `record.leaderName = selectedLeader.value` → 落卡 sessions → openConversation。
  - `promptText`：`buildTaskMd({...leader: selectedLeader.value...})`。
- **会话抽屉（SessionConversationDrawer.vue）**：
  - props：sessionId / sessionTitle / directory / leaderName / leaderAgentId / sessionTime。
  - `alignSessionAgent()`：打开时 `session.get` → 若 `info.agent !== want`（want=leaderAgentId||leaderName）就 `session.switchAgent(want)`。
  - `#footer` 输入区（附件 + textarea + 发送）**始终渲染**；choices 可点选项「点击即发送」；`onSend` → session.prompt。
  - `rebuildMessages()`：`extractMessages(rows)` → filter(texts>0||tools>0) → `buildMessageContent(m.texts.join('\n\n'))` 补 segments(md/mermaid/openui) + choices。tools 仅一行灰字「共 N 次工具调用」。
- **只读对话框（SessionMessagesDialog.vue，170 行）**：项目页 SessionTimeline + 首页 TokenStats 最近会话共用；texts 纯文本 + tools 折叠（⚙ N 次工具调用可展开工具名列表）；无发送；reasoning 被忽略。
- **utils/sessionmessage.js**：`extractMessages(list)` 返回 `{id, role, created, texts[], tools[]}`；段形状 text{text} / reasoning{text} / tool{id,name,executed}；**reasoning 忽略、顺序丢失**。
- **相关校验脚本**：
  - `verify-briefing-sfc.mjs`（上轮改成新版断言；HEAD 版为旧契约）
  - `verify-session-conversation-sfc.mjs`（413 行，61 PASS：断言 reasoning 忽略 + 抽屉契约）
  - `verify-taskboard-sfc.mjs`（972 行，含 `leaderName: selectedLeader.value` 断言：510 行附近）
  - `verify-session-launch-sfc.mjs`（218 行，发起面板契约）
  - `verify-workbench-sfc.mjs`（断言 WorkbenchPage import/mount `<BriefingCard>`）
  - `verify-dashboard-sfc.mjs`（编译范围 dashboard + project 目录 + 清单，含 SessionMessagesDialog modelValue 契约）

## 目标

- **A** 工作台页恢复旧版 BriefingCard（小工位卡横排 + 点击明细抽屉），首页换用新组件「员工事项」（卡片网格 + hover 浮层下拉任务清单）。
- **B** 首页「员工事项」：标题员工事项、卡片（头像/中文名/队长徽章/岗位/状态灯/状态徽章/任务数/失败徽章）、hover 自动浮出任务清单、点任务卡开会话抽屉；保留今日/近 7 天、刷新、态势行、空态、错误提示、10 秒心跳、30 秒刷新、深色模式。
- **C** 发起会话锁首席技术官：发起面板不再可选其它 agent 当会话执行者；`session.create` 的 `agent` 恒为 `lizhengkai_skill`；会话记录 leaderName 恒为首席技术官。
- **D** 会话抽屉只读门禁：会话实际执行者不是 `lizhengkai_skill` → 隐藏输入区、隐藏可点选项、只读展示轨迹与思考过程；是首席技术官 → 正常续聊。
- **E** 展示优化（抽屉 + 共享只读对话框统一口径）：消息按原始顺序渲染「思考过程（reasoning）→ 工具调用（tool）→ 正文（text/markdown/mermaid/openui）」；思考过程默认展开浅灰块；工具逐行显示名称与执行状态。

## 非目标

- 不改插件/后端接口、不动数据落盘格式（任务卡 sessions 与 message 结构不变）。
- 不动 TaskCardEditor 的保存草稿语义、队员管理、导出任务单（仅发起会话面板队长与发起动作）。
- 不动工作台 WorkbenchPage、TaskBoard、AgentEditor。
- 不碰项目页 SessionTimeline 布局本身（只升级其共享对话框 SessionMessagesDialog）。
- 不走 git 写操作（提交另转 git_admin）。

## 反目标（出现即失败）

- 工作台页仍渲染新区块列表，或首页员工事项需要点击才能看任务。
- 非首席技术官会话仍出现输入区 / 可点选项可发送指令。
- 发起会话仍能选其它 agent 当执行者。
- 只有 reasoning（或只有 tool）的消息被过滤成空气泡。
- 破坏 mermaid / openui-lang / markdown 渲染与既有选项解析。
- 接口数据经 v-html 渲染未审核内容（SEC-JS-003）。

## 设计方案

### A. 组件分离：工作台旧版 BriefingCard + 首页 AgentMatters

1. `src/components/workbench/BriefingCard.vue`：**整文件恢复为 git HEAD 版**（623 行旧版：小工位卡 + el-drawer 明细抽屉 + SessionMessagesDialog）。工作台页 `WorkbenchPage.vue` 不动（已 import `./BriefingCard.vue`）。
2. 新建 `src/components/dashboard/AgentMatters.vue`（首页员工事项，从当前新版 BriefingCard 派生改造）：
   - 保留数据链：普通 script 块 `export const TOP_ADMIN = 'lizhengkai_skill'`、`aggregateByAgent`、`isWorkingAgent`、`UNASSIGNED`；setup：`groupedWithStatus`、`stats`、`loadData`/`refresh`/`refreshSilent` 10 秒心跳、`defineExpose({ refresh })`、formatTime / modelName / tokenSummary / outcomeTag。
   - 卡头：`📋 员工事项` + 今日/近 7 天切换 + 刷新；态势行保留。
   - 卡片网格 `.matter-grid`（flex wrap，gap 12px）：
     - 每员工 `.matter-card-wrap`（position: relative；hover/focus-within 显示浮层）→ `.matter-card`（约 240px 宽卡片：AvatarIcon(32, working) + 中文名(`personaNameOf(g.agent) || g.agent`, title=g.agent) + 队长徽章(`g.agent === TOP_ADMIN`) + 岗位 tag(`roleNameOf`) + 状态灯(12px) + 状态徽章(工作中 success / 空闲 info) + `{{ g.count }} 个任务` + 失败徽章)。
     - 浮层 `.matter-dropdown`：absolute，top:100%（紧贴卡片底，无间隙；需留透明 padding 桥防鼠标穿出丢失 hover），left:0，宽约 380px，max-height 约 320px，overflow-y:auto，白底圆角边框阴影，z-index 高于下方模块（约 30）。内容 = 该员工任务清单，复用 `.session-card`（标题 / 时钟时间 / outcome tag / model / token / 费用），点击 → `openSession(s)` 打开 SessionConversationDrawer。
     - hover 机制：纯 CSS `.matter-card-wrap:hover .matter-dropdown, .matter-card-wrap:focus-within .matter-dropdown { 显示 }`（`visibility+opacity` 或 display），不依赖 JS；卡片键盘可达（tabindex）focus-within 兜底。
   - `.briefing-card` 外层现有 `overflow: hidden` 必须去/改（否则裁掉浮层）——圆角改由内部元素承担。
   - 移除上轮 `.agent-block-list` 的 60vh 整体限高（卡片网格自然排布，2 行内）。
   - 深色模式：`.matter-card`、`.matter-dropdown` 及滚动条配色同步。
   - 组件头注释如实改写。
3. `src/components/dashboard/Dashboard.vue`：`import AgentMatters from './AgentMatters.vue'`，模板 `<AgentMatters ref="briefingCardRef" />`（ref 名与 30 秒刷新接线保持），注释「员工事项」。

### B. 发起会话锁首席技术官（TaskCardEditor.vue）

- 新增常量 `const LAUNCH_LEADER = 'lizhengkai_skill'`（会话指令统一发起岗位）。
- 发起面板「队长」字段：由 `el-select` 下拉（leaderOptions = 草稿队长∪队员）改为**只读展示**：AvatarIcon + `agentNameOf(LAUNCH_LEADER)` + 岗位 tag + 说明「会话指令统一由首席技术官发起」。
- `onLaunchSession()`：移除 `if (!draftLeader.value) 请先设置队长` 前置拦截（发起不再依赖任务卡草稿队长，等 Q1 确认）；`selectedLeader` 恒取 `LAUNCH_LEADER`（或删除 selectedLeader 改用常量）。
- `promptText`：`buildTaskMd({... leader: LAUNCH_LEADER ...})`（任务单队长行=首席技术官）。
- `onConfirmLaunch()`：`session.create({ title, agent: LAUNCH_LEADER, location })`；`record.leaderName = LAUNCH_LEADER`。
- 「队员阵容」chips 的 👑 队长角标：`name === LAUNCH_LEADER` 时显示（CTO 不在阵容则不出现角标，不报错）。
- 删除 `leaderOptions` computed 与 `onChange` 接线（或无引用清理）。

### C. 会话抽屉只读门禁（SessionConversationDrawer.vue）

- 新增常量 `const CTO_AGENT_ID = 'lizhengkai_skill'`。
- 新增 `sessionAgent = ref('')`（会话实际执行者，加载前空串=保守只读）。
- 改造 `alignSessionAgent()`：
  - `info = await client.session.get({ sessionID })`；`sessionAgent.value = info?.agent || ''`。
  - **仅在 `info.agent` 为空**（历史未指定执行者的旧会话）时 `switchAgent({ sessionID, agent: CTO_AGENT_ID })` 并置 `sessionAgent = CTO_AGENT_ID`，让旧会话恢复为首席技术官会话。
  - `info.agent` 已是首席技术官 → 可发送。
  - `info.agent` 是其它 agent → 不切换，只读（不再按 leaderAgentId 切回任意队长）。
  - 失败保持 `sessionAgent=''` → 只读。
- `const canSend = computed(() => sessionAgent.value === CTO_AGENT_ID)`。
- 只读 UI：
  - `#footer` 输入区 `v-if="canSend"`（整个不渲染）。
  - `.msg-choices` 可点选项 `v-if="canSend"`（隐藏，避免只读会话点选项发指令）。
  - `onSend` / `onPickOption` 首行 `if (!canSend.value) return` 双保险。
  - 头部工具区只读时显示 `<el-tag size="small" type="info">只读</el-tag>` 提示无输入框原因；10 秒自动刷新、刷新、全屏保留。

### D. 展示优化：思考过程 + 工具调用轨迹（统一口径）

1. `src/utils/sessionmessage.js` `extractMessages` 升级（向后兼容）：
   - 新增返回字段 `segments`：按 content 原顺序，`[{type:'text',text} | {type:'reasoning',text} | {type:'tool', ...原tool对象}]`。
   - 保留 `texts`（text 段文字）/ `tools`（tool 对象）旧字段；reasoning 仍不进 texts（既有断言保持）。
   - 返回结构：`{ id, role, created, texts, tools, segments }`。
2. 统一渲染规则（SessionConversationDrawer 与 SessionMessagesDialog 同口径）：
   - 按 `segments` 原顺序排：
     - `reasoning` → `.seg-reasoning`：`<details open>` 默认展开，summary「💭 思考过程」，内容小字浅灰底（#f8fafc 底 + 左 2px 竖线 #cbd5e1 + 12px 字 #64748b + padding 6px 10px + 圆角 6px），`white-space: pre-wrap`。
     - `tool` → `.seg-tool` 单行：`🔧 {tool.name}`，`tool.executed === false` 追加红色「未执行」；12px 等宽 #6b7280。
     - `text` → 抽屉走既有 buildMessageContent 分段渲染（markdown html / mermaid / openui 预览）；对话框保持纯文本。
   - 消息过滤（抽屉）：`m.segments.length > 0`（只有 reasoning 或只有 tool 的消息也显示，不再被过滤成空）。
   - 删除抽屉的「共 N 次工具调用」灰字统计行与对话框的 ⚙ 折叠工具区（改为逐条 tool 行）。
   - 选项解析（choices）：仍对整条消息全部 text 段 join('\n\n') 后走 `buildMessageContent`（options 围栏 / 尾部短列表），解析口径不变；仅 `canSend` 时渲染。
   - 视觉连贯示意：

```
助手 · 14:32
  ┃ 💭 思考过程（默认展开，浅灰块）
  ┃ 先看 BriefingCard 现状，再决定拆组件……
  🔧 read  src/components/workbench/BriefingCard.vue
  🔧 bash  node scripts/verify-briefing-sfc.mjs
  ← 正文（markdown / mermaid / openui 预览）
  [可点选项：仅首席技术官会话显示]
助手 · 14:35
  ┃ 💭 思考过程……
  🔧 edit  AgentMatters.vue · 未执行（红字）
  正文……
```

3. `SessionMessagesDialog.vue`（只读对话框，已确认同步升级）：
   - 模板改按 `m.segments` 顺序渲染（`.seg-reasoning` + `.seg-tool` + `.msg-text` 纯文本）；删除旧 `toolsOpen` 折叠逻辑与样式；加 segments 样式。
   - props（modelValue/sessionId/title）与数据拉取逻辑不变。

## 校验脚本同步（TDD：先改断言红灯 → 实现绿灯）

| 脚本 | 动作 |
|------|------|
| `scripts/verify-briefing-sfc.mjs` | 恢复 git HEAD 版（旧版 BriefingCard 契约） |
| `scripts/verify-agentmatters-sfc.mjs` | 新建：从现新版断言改写到 AgentMatters（aggregateByAgent/isWorkingAgent/REFRESH_MS/refresh expose/TOP_ADMIN 队长徽章/`.matter-card`+`.matter-dropdown` 模板/hover CSS 选择器/无 el-drawer 明细抽屉/无 v-html/深色样式） |
| `scripts/verify-session-conversation-sfc.mjs` | 更新：extractMessages segments 保序（text/reasoning/tool 原顺序）+ texts/tools 兼容 + reasoning 不进 texts；抽屉 canSend 判定（CTO_AGENT_ID）/footer :if canSend/choices 只读隐藏/seg-reasoning、seg-tool 渲染断言 |
| `scripts/verify-taskboard-sfc.mjs` | 更新发起面板断言：LAUNCH_LEADER 常量、session.create agent 恒 LAUNCH_LEADER、leaderName 恒 LAUNCH_LEADER、队长只读展示（无 el-select leaderOptions）、无「请先设置队长」拦截 |
| `scripts/verify-session-launch-sfc.mjs` | 同上发起面板断言同步 |
| `scripts/verify-dashboard-sfc.mjs` | 若组件清单硬编码：把 AgentMatters.vue 纳入编译校验（否则自动按目录扫描则不动） |
| `scripts/verify-workbench-sfc.mjs` | 不动（WorkbenchPage 仍挂 BriefingCard），作为工作台不回退的证据 |

## 已定决策（原待确认项已全部拍板）

- Q1 任务卡队长字段 → 保留可编辑（只锁发起会话面板与 taskMd 的 leader；保存/导出/草稿队长逻辑不动）。
- Q2 SessionMessagesDialog → 同步升级 segments（必须做，两处只读展示口径统一）。
- Q3 员工事项聚合口径 → 保持 session.agent 聚合不动（新会话全归首席技术官卡，预期效果）。

## 影响文件清单（预期）

| 文件 | 动作 |
|------|------|
| src/components/workbench/BriefingCard.vue | 恢复 git HEAD 旧版 |
| src/components/dashboard/AgentMatters.vue | 新建（首页员工事项） |
| src/components/dashboard/Dashboard.vue | 换 import/挂载 + 注释 |
| src/components/workbench/TaskCardEditor.vue | 发起会话锁首席技术官 |
| src/components/workbench/SessionConversationDrawer.vue | 只读门禁 + segments 渲染 |
| src/components/project/SessionMessagesDialog.vue | segments 渲染升级（已确认同步） |
| src/utils/sessionmessage.js | extractMessages 增 segments |
| scripts/verify-*.mjs | 见上表 |

## 验收标准

1. 工作台页（/workbench）顶部简报为旧版卡片形态（小工位卡 + 点击明细抽屉），`verify-workbench-sfc`、`verify-briefing-sfc` 全 PASS。
2. 首页（/）「员工事项」卡片网格，hover 卡片自动浮出该员工任务清单，移开消失；点任务卡打开会话抽屉；`verify-agentmatters-sfc` 全 PASS。
3. 发起会话面板队长只读显示首席技术官，发起后 `session.create` 的 agent = `lizhengkai_skill`。
4. 首席技术官会话：抽屉有输入区可续聊；非首席技术官会话：抽屉无输入区、无选项按钮、有「只读」标记。
5. 两处只读展示：消息内按顺序渲染 思考过程（浅灰块默认展开）→ 工具调用行（名称+未执行状态）→ 正文；只有 reasoning/tool 的消息不显示为空气泡。
6. `npx vite build` 成功；无新增 v-html。
