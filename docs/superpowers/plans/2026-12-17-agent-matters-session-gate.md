# 员工事项卡片化 + 会话指令锁首席技术官 + 轨迹展示优化 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 工作台页恢复旧版简报卡片、首页改「员工事项」卡片+hover 浮层下拉任务清单；会话发起与续聊锁首席技术官；非首席技术官会话只读并展示「思考过程+工具调用轨迹」连贯排版。

**Architecture:** 组件分离（工作台 BriefingCard 恢复 git HEAD；首页新建 AgentMatters）；`utils/sessionmessage.js` 的 `extractMessages` 增有序 `segments`，会话抽屉与共享对话框统一按 segments 渲染；发起会话与只读门禁锁 `lizhengkai_skill`。两路可并行：A 路文件与 B 路文件零重叠。

**Tech Stack:** Vue 3 script setup + Element Plus + @vue/compiler-sfc 校验脚本（node scripts/verify-*.mjs，无 vitest）。

**Spec:** docs/superpowers/specs/2026-12-17-agent-matters-session-gate-design.md（已定决策表 + 已拍板三项）。

## Global Constraints

- 全程简体中文：注释、UI 文案、断言文案一律简体中文。
- 接口数据一律 Vue 插值 `{{ }}` 渲染（自动转义）；禁止新增 v-html（SEC-JS-003）。
- 保留调用契约（SEC-BASE-007）：`defineExpose({ refresh })`；SessionMessagesDialog 的 props（modelValue Boolean default false / sessionId / title）；SessionConversationDrawer 全部 props 名不变。
- 数据链不动：`aggregateByAgent`、`isWorkingAgent`、`UNASSIGNED`、`REFRESH_MS=10000`（10 秒心跳）、`refresh`/`refreshSilent`、聚合按 `session.agent` 口径不变（用户 2026-12-17 确认）。
- 任务卡「队长」字段保留可编辑（保存/导出/草稿队长逻辑不动，用户 2026-12-17 确认）；只锁发起会话面板与 taskMd 的 leader。
- 禁止重启 dev server（5173）与 opencode-server；禁止任何 git 写操作（`git show HEAD:...` 只读取旧版可用，文件写入用普通文件写入）。
- 组件内常量各自定义（项目惯例，不新建共享 constants）：`LAUNCH_LEADER='lizhengkai_skill'`、`CTO_AGENT_ID='lizhengkai_skill'`、`TOP_ADMIN='lizhengkai_skill'`。
- 保留既有无障碍/深色约束：`prefers-reduced-motion` 关呼吸动画、`prefers-color-scheme: dark` 新样式补齐。

## Review Focus

1. hover 浮层被外层 `overflow:hidden` 裁掉（现 `.briefing-card` 有 overflow hidden）→ 必须放开/改结构，浮层完整可见、盖住下方模块（z-index）。
2. hover 间隙丢 hover：卡片与浮层之间不能有断裂空隙 → 浮层贴卡片底（top:100%）或用透明 padding 桥接；`.matter-card-wrap:hover` 判定含浮层。
3. 只读判定竞态：`sessionAgent` 加载前为 ''（保守只读），`session.get` 返回后更新；非 CTO 历史会话不得因 `leaderAgentId` 被 switchAgent 成别人而变成可写。
4. 只有 reasoning / 只有 tool 的消息被过滤成空气泡 → 过滤条件必须包含 segments。
5. 两处只读展示（抽屉 + 对话框）口径漂移 → 同一套 seg 类名与默认展开思考块。

---

## A 路（可并行）：首页员工事项 + 工作台恢复旧版

### Task A1: 工作台恢复旧版 BriefingCard + 首页新建 AgentMatters

**Files:**
- Modify: `src/components/workbench/BriefingCard.vue`（恢复 git HEAD 版，623 行）
- Modify: `scripts/verify-briefing-sfc.mjs`（恢复 git HEAD 版）
- Create: `src/components/dashboard/AgentMatters.vue`
- Create: `scripts/verify-agentmatters-sfc.mjs`
- Modify: `src/components/dashboard/Dashboard.vue`
- Modify: `scripts/verify-dashboard-sfc.mjs`（合并清单纳入 AgentMatters，如清单硬编码）

**Interfaces:**
- Consumes: 复用现工作区新版 BriefingCard.vue 的数据链（aggregateByAgent / isWorkingAgent / TOP_ADMIN export / refresh / 10s 心跳 / stats / formatTime / modelName / tokenSummary / outcomeTag / personaNameOf / roleKeyOf / roleNameOf / openSession）。
- Produces: `AgentMatters.vue`（首页挂载，ref=`briefingCardRef`，`defineExpose({ refresh })`）；类名 `.matter-grid` / `.matter-card-wrap` / `.matter-card` / `.matter-dropdown`；标题文案「📋 员工事项」；CSS hover 选择器 `.matter-card-wrap:hover .matter-dropdown`。

- [ ] **Step 1: 先拷贝（恢复前）**
  - 读当前工作区 `BriefingCard.vue`（705 行新版）与 `verify-briefing-sfc.mjs`（新版断言）作为 AgentMatters 派生底稿：`cp` 到 `src/components/dashboard/AgentMatters.vue` 与 `scripts/verify-agentmatters-sfc.mjs`。
  - 之后恢复旧版：`git show HEAD:src/components/workbench/BriefingCard.vue > src/components/workbench/BriefingCard.vue`；`git show HEAD:scripts/verify-briefing-sfc.mjs > scripts/verify-briefing-sfc.mjs`。
  - 跑 `node scripts/verify-briefing-sfc.mjs` → 期望全 PASS（旧契约），`node scripts/verify-workbench-sfc.mjs` → PASS。

- [ ] **Step 2: 改造 AgentMatters.vue（home 版）**
  - 卡头标题 `📋 员工事项`（文案保留今日/近 7 天 + 刷新）。
  - 模板：`.agent-block-list`/`.agent-block`/`.agent-block-header`/`.agent-block-tasks` 整段替换为：
    - `.matter-grid`（flex wrap，gap 12px，padding 14px 20px）
    - `v-for="g in groupedWithStatus"` → `.matter-card-wrap`（position: relative）内含 `.matter-card`（约 240px 宽卡片：AvatarIcon(32, working) + 中文名 `{{ personaNameOf(g.agent) || g.agent }}`（title=`g.agent`）+ 队长徽章（`g.agent === TOP_ADMIN`）+ 岗位 tag `roleNameOf` + 状态灯 12px + 状态徽章 + `{{ g.count }} 个任务` + 失败徽章）+ `.matter-dropdown`（绝对定位浮层：top:100%（贴卡片底）、left:0、宽度约 380px、max-height 约 320px、overflow-y:auto、白底圆角边框阴影、z-index 30）内为 `.session-card` 任务列表（标题/Clock 时间/outcomeTag/modelName/tokenSummary/cost，`@click="openSession(s)"`）。
  - CSS hover：`.matter-dropdown { display:none; }` + `.matter-card-wrap:hover .matter-dropdown, .matter-card-wrap:focus-within .matter-dropdown { display:block; }`（或 visibility/opacity 等价，保持无 JS 依赖；`.matter-card-wrap` 加 `tabindex="0"` 让键盘可达）。
  - 外层容器 `.matter-card-root`（原 `.briefing-card` 改名或改样式）：**不能** overflow hidden（否则裁浮层）；圆角由内部元素或外层 overflow:visible + 内层背景处理。
  - 不再有 60vh 整体限高（移除 `.agent-block-list` max-height/overflow 样式）。
  - 保留：态势行、加载/空态/错误提示、10 秒心跳、refresh/refreshSilent、深色段（`.matter-card` / `.matter-dropdown` / 滚动条配色补齐）、`prefers-reduced-motion`。
  - 深色模式下浮层背景/边框颜色补齐（#111827 / #374151）。
  - 头部注释如实改写（员工事项卡片 + hover 浮层下拉 + 数据链）。

- [ ] **Step 3: 改 verify-agentmatters-sfc.mjs（新契约，TDD 红灯）**
  - 目标改为 `../src/components/dashboard/AgentMatters.vue`；断言收敛为：
    - `parse + compileScript + compileTemplate` 零错误
    - 纯函数：`aggregateByAgent` / `isWorkingAgent` 从普通 script 块导出并通过现有断言（保留原断言不动）
    - `TOP_ADMIN` export（普通 script 块）且模板含 `g.agent === TOP_ADMIN` 的队长徽章（el-tag 文本「队长」，正则绑定 `v-if="g.agent === TOP_ADMIN"` 与 `队长`）
    - 模板含 `.matter-grid` / `.matter-card` / `.matter-dropdown`；含 `v-for="s in g.sessions"` 直出；**不含** `el-drawer`（首页无明细抽屉）；不含 `v-html`
    - 中文名优先：`{{ personaNameOf(g.agent) || g.agent }}` 与 `:title="g.agent"`
    - 样式含 hover 选择器 `/\.matter-card-wrap:hover\s+\.matter-dropdown/` 且 `.matter-dropdown` 块含 `max-height` 与 `overflow-y`
    - 无 60vh 整体限高（`/\.matter-grid[^}]*max-height:\s*60vh/` 不成立）
    - `defineExpose({ refresh })`、`REFRESH_MS = 10000`
    - 深色段含 `.matter-card` 和 `.matter-dropdown`
  - 跑 `node scripts/verify-agentmatters-sfc.mjs` → 期望 FAIL（红灯，组件还是临时拷贝未改造）。

- [ ] **Step 4: Dashboard.vue 换挂 AgentMatters**
  - `import AgentMatters from './AgentMatters.vue'`（替换 BriefingCard import）。
  - 模板 `<AgentMatters ref="briefingCardRef" />`（ref 名、refreshAllComponents 的 `briefingCardRef.value?.refresh()` 均保持）；注释改为「员工事项」。
  - `scripts/verify-dashboard-sfc.mjs`：看其任务清单是否硬编码（如 `taskFiles` 数组）；是则追加 `'AgentMatters.vue'`，否则不动。

- [ ] **Step 5: 验证绿灯**
  - `node scripts/verify-agentmatters-sfc.mjs` → 全 PASS
  - `node scripts/verify-dashboard-sfc.mjs` → 全 PASS
  - `node scripts/verify-workbench-sfc.mjs` → 全 PASS
  - `node scripts/verify-briefing-sfc.mjs` → 全 PASS

### Task A2: A 路运行反馈交付

- [ ] 回报：改动文件列表、每个 verify 脚本的退出码与 PASS/FAIL 数、红灯→绿灯证据（Step 3 的 FAIL 数与 Step 5 的 PASS 数）。

---

## B 路（可并行）：会话入口锁首席技术官 + 只读门禁 + 轨迹展示

### Task B1: 发起会话锁首席技术官（TaskCardEditor.vue）

**Files:**
- Modify: `src/components/workbench/TaskCardEditor.vue`
- Modify: `scripts/verify-taskboard-sfc.mjs`、`scripts/verify-session-launch-sfc.mjs`（发起面板断言同步）

**Interfaces:**
- Consumes: 现有 `agentNameOf` / `roleKeyOf` / `roleNameOf` / `AvatarIcon` / `promptText`（buildTaskMd 调用）/ `onLaunchSession` / `onConfirmLaunch` / `onSave` / `onExport`（全部保留）。
- Produces: 常量 `LAUNCH_LEADER = 'lizhengkai_skill'`；发起面板队长只读展示；`session.create` 的 `agent` 与 `record.leaderName` 恒 `LAUNCH_LEADER`；`buildTaskMd` 的 `leader` 恒 `LAUNCH_LEADER`。

- [ ] **Step 1: 改 verify 脚本断言（红灯）**
  - `verify-taskboard-sfc.mjs`：原「`leaderName: selectedLeader.value`」类断言改：`leaderName: LAUNCH_LEADER`（或实现所选常量名）+ `agent: LAUNCH_LEADER`（session.create）；发起面板模板断言「无 el-select 队长下拉（leaderOptions 已删）/ 只读展示首席技术官」；无「请先设置队长」拦截。
  - `verify-session-launch-sfc.mjs`：发起面板断言同步（LAUNCH_LEADER、移除旧「selectedLeader.value = ...」断言、promptText leader=LAUNCH_LEADER）。
  - 注意：verify-session-launch-sfc.mjs 107 行有关于「默认 leader」的旧断言（检查 `/默认.*leader|leader.*默认|selectedLeader\.value = /`），按新语义同步改写（具体检查该处并改写为 LAUNCH_LEADER 语义）。
  - 跑两个脚本 → 期望 FAIL（红灯）。

- [ ] **Step 2: 实现 TaskCardEditor.vue**
  - 常量：`const LAUNCH_LEADER = 'lizhengkai_skill'`（z`时有注释：所有会话指令统一由首席技术官岗位发起，2026-12-17 用户要求）。
  - `onLaunchSession()`：删除 `if (!draftLeader.value) { ElMessage.error('请先设置队长'); return }` 拦截；保留项目清单加载与 `dialogVisible = true`。删除 `selectedLeader.value = draftLeader.value`（若 selectedLeader 保留，改赋 LAUNCH_LEADER）。
  - `leaderOptions` computed 删除；`selectedLeader`：删掉改为常量，或保留 ref 恒 `LAUNCH_LEADER`（实现者从最小改动出发，但下游 `selectedLeader` 的引用处统一改）。所有 `selectedLeader.value` → `LAUNCH_LEADER`。
  - `promptText` computed：守卫 `if (!selectedLeader)` 改为不依赖（恒有 LAUNCH_LEADER）；`buildTaskMd({... leader: LAUNCH_LEADER ...})`。
  - `onConfirmLaunch()`：校验保留 `!selectedDirectory.value`；去掉对 selectedLeader 的空校验（恒有）；`session.create({ title, agent: LAUNCH_LEADER, location: { directory: selectedDirectory.value } })`；`record.leaderName = LAUNCH_LEADER`（落卡会话记录 leaderName 记首席技术官）。
  - 模板「队长」字段：`el-select` 改只读展示块：AvatarIcon(:role-key="roleKeyOf(LAUNCH_LEADER)" :agent-name="LAUNCH_LEADER" :size="24") + `{{ agentNameOf(LAUNCH_LEADER) }}` + `<el-tag size="small" effect="plain">{{ roleNameOf(LAUNCH_LEADER) }}</el-tag>`；`launch-hint` 文案「会话指令统一由首席技术官发起；队长负责拆解调度，队员按岗位承接」。
  - 「队员阵容」chips 的队长角标判定 `name === selectedLeader` → `name === LAUNCH_LEADER`。
  - 不改：任务卡草稿队长（draftLeader/draftMembers/toggleMember/转移队长/保存/导出）逻辑全部不动。

- [ ] **Step 3: 验证绿灯**
  - `node scripts/verify-taskboard-sfc.mjs` → 全 PASS
  - `node scripts/verify-session-launch-sfc.mjs` → 全 PASS

### Task B2: extractMessages 增有序 segments（utils/sessionmessage.js）

**Files:**
- Modify: `src/utils/sessionmessage.js`
- Modify: `scripts/verify-session-conversation-sfc.mjs`（纯函数断言部分）

**Interfaces:**
- Produces: `extractMessages(list)` 返回 `[{ id, role, created, texts: string[], tools: object[], segments: Array<{type:'text',text}|{type:'reasoning',text}|{type:'tool',...原tool对象}> }]`；`segments` 按 content 原数组顺序；`texts` 仍只收 text 段、`tools` 仍只收 tool 段（向后兼容）。
- Consumes: 下游 Task B3/B4 消费 `segments`。

- [ ] **Step 1: 先改 verify-session-conversation-sfc.mjs 纯函数断言（红灯）**
  - 新增：混合消息 `segments` 顺序与类型断言（如 content: [reasoning, text, tool] → segments 类型顺序 `['reasoning','text','tool']`）；`texts` 不含 reasoning（既有断言保留）；`tools` 与 segments 中 tool 一致。
  - 跑脚本 → 期望新增断言 FAIL（红灯）。

- [ ] **Step 2: 实现 extractMessages**
  - 单次遍历 content 同时构造 `texts`、`tools`、`segments`：
    - `seg.type === 'text' && seg.text` → texts.push(seg.text)；segments.push({ type:'text', text: seg.text })
    - `seg.type === 'reasoning' && seg.text` → segments.push({ type:'reasoning', text: seg.text })（不进 texts）
    - `seg.type === 'tool'` → tools.push(seg)；segments.push(seg)（保持原对象，含 name/executed/id；下游按 `type` 区分：加 `type:'tool'`——注意原 tool 段对象可能没有 type 字段（content 里的对象本身有 `type:'tool'` 吗？content 段对象形状是 { type:'tool', ... }——按实际情况，段带 type 字段；用 `{ ...seg, type:'tool' }` 保底）。
  - 更新文件头注释为中文说明 segments 口径。

- [ ] **Step 3: 跑脚本 → 纯函数部分全 PASS**（其它旧断言保持）。

### Task B3: 会话抽屉只读门禁 + segments 渲染（SessionConversationDrawer.vue）

**Files:**
- Modify: `src/components/workbench/SessionConversationDrawer.vue`
- Modify: `scripts/verify-session-conversation-sfc.mjs`（抽屉契约断言部分）

**Interfaces:**
- Consumes: Task B2 的 `segments`；`buildMessageContent` / `renderMarkdown` / `isOpenuiNode` 既有渲染。
- Produces: `CTO_AGENT_ID='lizhengkai_skill'`；`sessionAgent` ref；`canSend` computed；模板类名 `.seg-reasoning` / `.seg-tool`；只读时隐藏 `#footer` 与 `.msg-choices`、头部显示「只读」el-tag。

- [ ] **Step 1: 改 verify 抽屉断言（红灯）**
  - 新增断言：模板含 `seg-reasoning`、`seg-tool`、`v-if="canSend"`（footer/choices 关联）；setup 含 `CTO_AGENT_ID` 常量、`canSend` computed、`sessionAgent`；`onSend`/`onPickOption` 有 `canSend` 守卫；不再有「共 N 次工具调用」统计（`共 .* 次工具调用` 断言若存在则改为工具行）。
  - 跑 → FAIL（红灯）。

- [ ] **Step 2: 实现只读门禁**
  - `const CTO_AGENT_ID = 'lizhengkai_skill'`；`const sessionAgent = ref('')`；`const canSend = computed(() => sessionAgent.value === CTO_AGENT_ID)`。
  - `alignSessionAgent()` 改造：
    - `const info = await client.session.get({ sessionID: props.sessionId })`
    - `sessionAgent.value = info?.agent || ''`
    - 仅当 `!info?.agent`（空 agent 历史会话）→ `await client.session.switchAgent({ sessionID: props.sessionId, agent: CTO_AGENT_ID })`；成功后 `sessionAgent.value = CTO_AGENT_ID`。
    - `info.agent` 非空且非 CTO → 不切换（只读）。
    - 失败保持 `sessionAgent=''` → 只读；`catch` 仅 console.warn（不弹 toast）。
    - 不再按 `props.leaderAgentId || props.leaderName` switchAgent。
  - `resetAndLoad()` 里重置 `sessionAgent.value = ''`（切会话时不沿用上一个会话的可发送态——保守）。
  - 模板：
    - `#footer` 加 `v-if="canSend"`。
    - `.msg-choices` 块加 `v-if="canSend"`（保留原有 `m.choices && m.choices.options.length > 0` 条件）。
    - 头部头部信息区：只读时 `<el-tag v-if="!canSend" size="small" type="info" class="readonly-tag">只读</el-tag>`（title 提示「该会话执行者非首席技术官，仅展示操作轨迹与思考过程」）。
  - `onSend()` 首行 `if (!canSend.value) return`；`onPickOption(opt)` 首行 `if (!canSend.value) return`。

- [ ] **Step 3: 实现 segments 渲染（思考过程 + 工具调用轨迹）**
  - `rebuildMessages()`：
    - 过滤条件：`m.segments.length > 0`（不再 `texts.length > 0 || tools.length > 0`）。
    - 对新版消息（m）构造渲染流 `flow`（在 map 里生成并合并进消息对象）：
      - 遍历 `m.segments`：
        - `reasoning` → `flow.push({ kind:'reasoning', text: seg.text })`
        - `tool` → `flow.push({ kind:'tool', name: seg.name || '工具', executed: seg.executed !== false })`
        - `text` → 对该 text 段调 `buildMessageContent(seg.text)` 的 `segments` 展开（html/mermaid/openui 各自 push 为 `{kind:'part', part}`）；累计 text 到 `allTexts`。
      - `choices`：`buildMessageContent(m.texts.join('\n\n')).choices`（沿用现有选项解析口径，只在 `m.role === 'assistant'` 时保留）。
    - 保留旧字段 `segments`/`choices` 兼容（模板改用 flow；或直接把 flow 命名为 `flow` 字段新增）。
  - 模板消息渲染（原 `m.segments` 渲染段 + tools 灰字行）替换为：
    - `v-for="(step, fi) in m.flow"`：
      - `step.kind === 'reasoning'` → `<details class="seg-reasoning" open><summary class="seg-reasoning-summary">💭 思考过程</summary><div class="seg-reasoning-body">{{ step.text }}</div></details>`
      - `step.kind === 'tool'` → `<div class="seg-tool">🔧 {{ step.name }}<span v-if="!step.executed" class="seg-tool-une">（未执行）</span></div>`
      - `step.kind === 'part'` → 沿用现有 part.type 分支（mermaid/md-openui/html）渲染。
  - 删除「共 N 次工具调用」`msg-tools-note` 模板行与样式。
  - 样式（scoped）：
    - `.seg-reasoning`：margin 6px 0；border-left 2px solid #cbd5e1；background #f8fafc；border-radius 6px；padding 6px 10px；font-size 12px；color #64748b；
    - `.seg-reasoning-body`：white-space: pre-wrap; word-break: break-word; margin-top 4px。
    - `.seg-tool`：font-size 12px；color #6b7280；font-family 'SF Mono', Monaco, monospace；margin 4px 0。
    - `.seg-tool-une`：color #dc2626。
    - 深色模式（若该组件已有深色段，补 `.seg-reasoning` 底色 #111827 / 字色 #94a3b8；`.seg-tool` 字色 #9ca3af）。
  - 头部注释如实更新（只读门禁 + segments 渲染）。

- [ ] **Step 4: 验证绿灯**
  - `node scripts/verify-session-conversation-sfc.mjs` → 全 PASS（纯函数 + 抽屉新断言）。

### Task B4: SessionMessagesDialog 同步升级 segments（SessionMessagesDialog.vue）

**Files:**
- Modify: `src/components/project/SessionMessagesDialog.vue`
- Modify: `scripts/verify-session-conversation-sfc.mjs`（或 verify-dashboard-sfc.mjs——按 B 路范围，放 verify-session-conversation-sfc.mjs，B 路归属）新增对话框段断言

**Interfaces:**
- Consumes: Task B2 `extractMessages` 的 `segments`。
- Produces: 模板按 segments 渲染 `.seg-reasoning` / `.seg-tool` / `.msg-text`；删除 toolsOpen 折叠逻辑。

- [ ] **Step 1: 改断言（红灯）**
  - 在 verify-session-conversation-sfc.mjs 尾部新增：读 `SessionMessagesDialog.vue`：模板含 `seg-reasoning`、`seg-tool`、遍历 `m.segments`；不含旧 `toolsOpen`/`tools-toggle`（防回潮）。
  - 跑 → FAIL（红灯）。

- [ ] **Step 2: 实现 SessionMessagesDialog.vue**
  - 模板：将 `m.texts` + `m.tools` 折叠块替换为按 `m.segments` 顺序渲染：
    - `reasoning` → `<details class="seg-reasoning" open>`（同抽屉样式）
    - `tool` → `<div class="seg-tool">🔧 {{ seg.name }}（未执行）…`
    - `text` → `<div class="msg-text">{{ seg.text }}</div>`
  - 删除 `toolsOpen` ref 与相关函数/样式（tools-toggle/tools-list/tool-line 等）；补齐 seg 样式（scoped，与抽屉同款数值）；保留原 props/加载逻辑/空态。
  - 组件注释更新（segments 展示口径）。

- [ ] **Step 3: 验证绿灯**
  - `node scripts/verify-session-conversation-sfc.mjs` 全 PASS；`node scripts/verify-dashboard-sfc.mjs`（dashboard 编译包含 project 目录）全 PASS——注意此时若 A 路并行未完成 verify-dashboard 可能因 AgentMatters 中间态失败，由队长在 Task C 统一复跑为准。

### Task B5: B 路运行反馈交付

- [ ] 回报：改动文件列表、每个 verify 脚本的退出码与 PASS/FAIL 数、红灯→绿灯证据。

---

## 汇总回归（队长派 penetration_test 承接）

### Task C: 全量回归 + 视觉抽查

- [ ] 脚本：`node scripts/verify-briefing-sfc.mjs && node scripts/verify-agentmatters-sfc.mjs && node scripts/verify-dashboard-sfc.mjs && node scripts/verify-workbench-sfc.mjs && node scripts/verify-taskboard-sfc.mjs && node scripts/verify-session-launch-sfc.mjs && node scripts/verify-session-conversation-sfc.mjs` 全 PASS。
  - 已知既有遗留：`verify-avatars-sfc.mjs` 的 git_admin 形象缺口 1 项 FAIL（非本任务，根因未变）。
- [ ] `npx vite build` 成功。
- [ ] 视觉抽查（浏览器 + 截图存 `/private/var/folders/48/_mrd4p3d3f31k3d1gjdj3q9mj1_l1m/T/opencode/`，只报路径）：
  1. 首页：模块顺序（思维片段 → 员工事项）；标题「员工事项」；卡片网格；hover 卡片出现任务清单浮层（移开消失、不被裁、盖住下方）；点任务卡开抽屉。
  2. 工作台页（/workbench）：顶部简报为旧版小工位卡 + 点击开明细抽屉。
  3. 会话抽屉：首席技术官会话有输入区；非 CTO 会话无输入区/无选项按钮/有「只读」标记，展示思考过程+工具行。
  4. 发起会话面板：队长只读显示首席技术官，发起成功会记录 leaderName 首席技术官（可不真实发起，只查 UI 或按现有测试证据）。
  5. 展示连贯：思考块→工具行→正文顺序正确（用任一含 reasoning/tool 的会话查看）。
