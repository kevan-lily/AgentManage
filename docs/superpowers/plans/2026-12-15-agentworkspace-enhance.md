# AgentManageUI 工作台增强实施计划（简报 / 工位 / 拖拽组队）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 为 AgentManageUI 增加每日简报卡、Agent 工位卡片墙与新建向导、拖拽组队任务栏（任务单先行，真执行为条件任务）。

**Architecture:** 插件侧新增 taskboard service（照抄 insights.ts 的严格解析 + 原子写模式）并注册 RPC；前端新增常量、四个组件与一个工作台页，复用现有 store 数据链（client.session.list / client.agent.list）与 AgentEditor 编辑抽屉。Dashboard 与工作台页共用 BriefingCard。

**Tech Stack:** Vue 3 + Element Plus + Pinia + @opencode/client 2.3.2；插件 TypeScript + vitest + tsc --noEmit。

**Spec:** `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/2026-12-15-agentworkspace-enhance-design.md`（执行者需同时读设计文档）。

## Global Constraints

- 全中文界面与代码注释；不修改 OpenCode 服务端本体。
- 插件改动验证命令：`cd plugin && npm test && npm run typecheck`（vitest + tsc --noEmit）。
- 前端组件改动验证：`node scripts/verify-<name>-sfc.mjs`（照抄 verify-dashboard-sfc.mjs 的 @vue/compiler-sfc 解析模式）。
- 修改现有符号前先跑 GitNexus impact 分析（仓库 AGENTS.md 要求）。
- 子代理不得重启 5173 dev server 与 opencode-server；HMR 自动生效。
- 文件写入必须走插件 RPC，前端不直接触盘；插件写文件用 atomicWrite + resolveIn。
- lizhengkai_skill 是最高管理员：皇冠徽章、置顶排序，硬编码于前端展示层。
- agent 名白名单正则：`/^[\w-]+$/`（与 plugin/src/services/agents.ts 的 AGENT_NAME_RE 一致）。

## Review Focus

1. taskboard.json 缺目录或损坏：读取按空态处理不崩溃，损坏文件写前留备份——Task 1 用「写坏 JSON 再 save」测试钉住。
2. agent 名含路径分隔符或空串：向导校验层拒绝——Task 8 的 verify 脚本断言校验函数拒绝 `../x`、`a/b`、`""`。
3. 同一 agent 重复拖入任务卡：拒绝并 toast，不产生重复成员——Task 10 的 verify 脚本对入队纯函数断言。
4. 无队长的任务卡导出：拦截并提示——Task 10 verify 脚本断言导出函数抛出「请先设置队长」。
5. session 缺 agent 字段（agent 为空或 undefined）：简报归入「未指派」分组，不崩溃——Task 5 verify 脚本对聚合纯函数断言。

---

### Task 1: taskboard service（TDD）

**Files:**
- Create: `plugin/src/services/taskboard.ts`
- Test: `plugin/test/taskboard.test.ts`

**Interfaces:**
- Consumes: `atomicWrite`（services/files.ts）、insights.ts 的解析纪律（参照实现，不 import）。
- Produces（Task 2 依赖，签名逐字）:
  - `interface TaskCard { id: string; title: string; description: string; leader: string; members: string[]; directory?: string; createdAt: number; updatedAt: number }`
  - `interface TaskboardFile { version: 1; cards: TaskCard[] }`
  - `defaultTaskboardPath(): string`（返回 `~/.config/opencode/amui/taskboard/taskboard.json`）
  - `listTaskCards(path: string): Promise<TaskCard[]>`（文件缺失或解析失败按空数组处理）
  - `saveTaskCard(path: string, input: { id?: string; title: string; description: string; leader: string; members: string[]; directory?: string }): Promise<TaskCard>`（无 id 新建并生成 randomUUID；有 id 更新并保留 createdAt；title 非空、members 去重、leader 必须在 members 内）
  - `removeTaskCard(path: string, id: string): Promise<{ ok: true }>`（id 不存在报错「任务卡不存在」）

- [ ] **Step 1: 写失败测试**——覆盖：save 新建返回带 id 的卡且落盘可读；save 带 id 更新且 createdAt 不变；list 缺文件返回 `[]`；list 读到坏 JSON 返回 `[]` 且原文件被备份为 `.bak` 后缀；save 校验（title 空、leader 不在 members 各抛错）；remove 不存在的 id 抛错；resolveIn 之外路径不可写（传 `~/xxx/../../etc/passwd` 形态抛错）。
- [ ] **Step 2: 跑测试确认失败**——`cd plugin && npx vitest run test/taskboard.test.ts`，期望 FAIL（模块不存在）。
- [ ] **Step 3: 实现 services/taskboard.ts**——结构与校验纪律照抄 insights.ts（version 1 严格解析、normalize、损坏备份、atomicWrite）。
- [ ] **Step 4: 跑测试确认通过**——同 Step 2 命令，期望 PASS 全绿。
- [ ] **Step 5: 提交**——`git add plugin/src/services/taskboard.ts plugin/test/taskboard.test.ts && git commit -m "feat(plugin): 新增任务板 taskboard 存储服务"`

### Task 2: taskboard RPC 注册

**Files:**
- Modify: `plugin/src/rpc.ts`（Amui 方法类型映射加三条）
- Modify: `plugin/src/handlers.ts`（HandlerDeps 加 `taskboardPath?: string`；注册三个 case）
- Modify: `plugin/test/taskboard.test.ts`（追加走 createHandlers 的三条链路测试）

**Interfaces:**
- Consumes: Task 1 全部导出。
- Produces（前端 Task 10 依赖）: RPC 方法 `taskboard.list`（output `{ cards: TaskCard[] }`）、`taskboard.save`（input 同 saveTaskCard 参数，output `{ card: TaskCard }`）、`taskboard.remove`（input `{ id }`，output `{ ok: true }`）。

- [ ] **Step 1: 写失败测试**——createHandlers 实例依次调 `taskboard.save` → `taskboard.list` → `taskboard.remove`，断言往返数据一致；list 返回 `{ cards }` 形状。
- [ ] **Step 2: 跑失败**——`npx vitest run test/taskboard.test.ts`，期望类型或 case 缺失报错。
- [ ] **Step 3: 实现**——rpc.ts 三条类型（注释格式照抄 insight.* 段）；handlers.ts 注册（默认路径 `deps.taskboardPath ?? defaultTaskboardPath()`）。
- [ ] **Step 4: 全量验证**——`cd plugin && npm test && npm run typecheck`，期望全绿无类型错误。
- [ ] **Step 5: 提交**——`git commit -m "feat(plugin): 注册 taskboard.list/save/remove RPC"`

### Task 3: 岗位模板常量

**Files:**
- Create: `src/constants/agentRoles.js`
- Test: `scripts/verify-agent-roles.mjs`

**Interfaces:**
- Produces（Task 4/8/10 依赖）: `AGENT_ROLES: Array<{ key: string; name: string; icon: string; color: string; duty: string; frontmatter: { mode: string; model: string; description: string }; promptBody: string }>` 与 `DEFAULT_ROLE`；`matchRole(description: string): object | null`（按岗位 name/关键词匹配 frontmatter description，供工位徽章用）。
- 岗位 ≥8 个：项目经理、前端工程师、后端工程师、测试工程师、DBA、安全审计、文档工程师、运维工程师。duty 是一句话职责（任务单「执行建议」逐队员引用）；promptBody 含职责、工作规则、输出要求三段；description 模板以「{岗位名}：」开头便于 matchRole。

- [ ] **Step 1: 写失败校验脚本**——verify 脚本断言：`AGENT_ROLES.length >= 8`；每项 key/name/duty 非空且 name 唯一；`matchRole('项目经理：管理整个项目')` 返回对应岗位；`matchRole('乱写的')` 返回 null；promptBody 包含「职责」与「输出」。
- [ ] **Step 2: 跑失败**——`node scripts/verify-agent-roles.mjs`，期望模块不存在报错。
- [ ] **Step 3: 实现 agentRoles.js**——文案按现有身份编辑（SoulEditor）的语言风格写全中文。
- [ ] **Step 4: 跑过**——同 Step 2，期望输出「岗位模板校验通过」退出码 0。
- [ ] **Step 5: 提交**——`git commit -m "feat(ui): 内置 8 类 agent 岗位模板常量"`

### Task 4: AvatarIcon 头像组件

**Files:**
- Create: `src/components/workbench/AvatarIcon.vue`
- Test: `scripts/verify-avatars-sfc.mjs`

**Interfaces:**
- Consumes: Task 3 的 `icon`、`color`。
- Produces（Task 5/7/10 依赖）: `<AvatarIcon :role-key="String" :agent-name="String" :size="Number" />`——roleKey 命中内置形象渲染对应 SVG，未命中渲染默认形象；agent-name 为 `lizhengkai_skill` 时叠加皇冠 SVG；导出 `crownVisible(name)` 纯函数供徽章逻辑复用。

- [ ] **Step 1: 写失败校验脚本**——compileScript 断言组件声明 props roleKey/agentName/size 且导出 crownVisible。
- [ ] **Step 2: 跑失败**——期望文件不存在报错。
- [ ] **Step 3: 实现**——内置 SVG 形象 ≥8 个（圆脸人物 + 岗位配色，风格统一简洁），皇冠用简单金色三角冠。
- [ ] **Step 4: 跑过 + 提交**——`node scripts/verify-avatars-sfc.mjs` 通过后 `git commit -m "feat(ui): Agent 工位卡通头像组件"`

### Task 5: BriefingCard 简报卡

**Files:**
- Create: `src/components/workbench/BriefingCard.vue`
- Test: `scripts/verify-briefing-sfc.mjs`

**Interfaces:**
- Consumes: store 的 `loadProjectSessions`（返回 `[{ id, title, agent, model, cost, tokens, time }]`）、Task 3 `matchRole`、Task 4 AvatarIcon、现有 SessionMessagesDialog。
- Produces: 聚合纯函数 `aggregateByAgent(sessions, rangeDays)`（输出 `[{ agent, count, failed, latestTitle, totalCost, totalTokens, sessions }]`，agent 空值归 `未指派`）供 verify 与组件共用；组件对外 expose `refresh()`，props 无必填。

- [ ] **Step 0: 数据形状 spike（先于一切产品代码）**——临时脚本实测 session.list：确认响应里 agent/cost/tokens/time 字段是否存在、limit 上限、client.session.active() 返回形状。若 agent 或 cost 需逐会话拉消息，聚合降级为可用字段子集并在本任务提交说明里记录。测完删除脚本。
- [ ] **Step 1: 写失败校验脚本**——对 aggregateByAgent 断言：按 agent 分组计数正确；agent 为 undefined/null/空串全归「未指派」单组；rangeDays=1 只含当日 session；仅断言 totalCost 为数值累加。compileScript 断言 expose refresh、含 el-radio-group。聚合字段以 Step 0 实测结果为准。
- [ ] **Step 2: 跑失败**。
- [ ] **Step 3: 实现**——态势行（任务总数/花费/token，异常红）+ 今日/近7天切换 + 员工明细行（头像、名字、岗位徽章、任务数、一句话总结「今日 N 个任务，最近：{title}」）+ 展开任务清单（复用 SessionTimeline 卡片样式，点击开 SessionMessagesDialog）。
- [ ] **Step 4: 跑过 + 提交**——`git commit -m "feat(ui): 每日 Agent 简报卡（按员工分组统计）"`

### Task 6: Dashboard 接入简报卡

**Files:**
- Modify: `src/components/dashboard/Dashboard.vue`（StatusBar 之后插入 `<BriefingCard ref="briefingCardRef" />`；refreshTimer 回调里调 `briefingCardRef.value?.refresh()`）

**Interfaces:**
- Consumes: Task 5 组件与 refresh()。

- [ ] **Step 1: impact 分析**——`npx gitnexus impact` Dashboard.vue 对应符号，无 HIGH/CRITICAL 才继续。
- [ ] **Step 2: 修改**——两处改动照 Interfaces 描述，位置在 StatusBar 与 insight-row 之间。
- [ ] **Step 3: 验证**——`node scripts/verify-dashboard-sfc.mjs`（既有脚本，必要时把 BriefingCard 加入其组件解析清单）+ `npm run build`，期望全绿。
- [ ] **Step 4: 提交**——`git commit -m "feat(ui): 首页顶部接入每日简报卡"`

### Task 7: AgentBoard 工位卡片墙

**Files:**
- Modify: `src/components/config/AgentEditor.vue`（列表区 el-table 换卡片墙；编辑抽屉保留）
- Test: `scripts/verify-agentboard-sfc.mjs`

**Interfaces:**
- Consumes: store 的 loadBuiltinAgents（GET /api/agent）+ agents RPC（agents.read/write/remove，经 `client.rpc.call`，参照 store 既有调用）；Task 3 matchRole；Task 4 AvatarIcon。
- Produces: 卡片墙数据纯函数 `mergeAgentView(fileAgents, builtinAgents)`（同名文件 agent 优先、带 `source: 'file' | 'builtin'` 标记、lizhengkai_skill 置顶）供 verify 与组件共用；卡片快捷动作 emit `edit(name)` / `clone(name)` / `remove(name)` / `create`（Task 8 消费 edit/create）。

- [ ] **Step 1: impact 分析**——AgentEditor.vue 符号。
- [ ] **Step 2: 写失败校验脚本**——mergeAgentView 断言：同名去重取 file；lizhengkai_skill 排首位；source 标记正确；matchRole 未命中徽章文案为「未设岗」。compileScript 断言含启停 el-switch 与四个 emit。
- [ ] **Step 3: 跑失败**。
- [ ] **Step 4: 实现**——卡片（头像、名字、mode 标签、岗位徽章、model 标签、启停开关：先实测 frontmatter `enabled` 字段写入后 GET /api/agent 是否认账，认账才渲染开关（写回经 agents.write），不认账则降级为只读运行态展示；hover 动作编辑/克隆/删除，内置 agent（source 为 builtin）禁用这三个动作并显示「内置」角标；删除二次确认走 agents.remove；克隆=读原文+`-copy` 后缀重名再追加序号+agents.write）；新建按钮（Task 8 前先占位 emit create）。
- [ ] **Step 5: 验证 + 提交**——verify 脚本过 + `npm run build` 过，`git commit -m "feat(ui): Agent 管理升级为工位卡片墙"`

### Task 8: AgentWizard 新建向导

**Files:**
- Create: `src/components/config/AgentWizard.vue`
- Modify: `src/components/config/AgentEditor.vue`（接 create/edit 事件挂向导抽屉）
- Test: `scripts/verify-wizard-sfc.mjs`

**Interfaces:**
- Consumes: Task 3 AGENT_ROLES；Task 7 的 edit/create 事件；store 的 agentsRead/agentsWrite。
- Produces: 校验纯函数 `validateAgentName(name: string): boolean`（`/^[\w-]+$/`）；`buildAgentMd(role, { name, mode, model }): string`（frontmatter + promptBody 拼接，供 verify 与向导共用）。

- [ ] **Step 1: 写失败校验脚本**——validateAgentName 断言拒绝 `""`、`../x`、`a b`、`.md`，接受 `my_agent-1`；buildAgentMd 产出含 `---` 包裹的 frontmatter、description 以岗位名开头、正文含 promptBody。
- [ ] **Step 2: 跑失败**。
- [ ] **Step 3: 实现**——el-drawer + el-steps 三步：选岗位卡片单选（头像+名字+一句话）→ 基础信息（名字校验、model 下拉复用 ProviderManager 数据源、mode 单选）→ 预览（md 全文可编辑 textarea，确认走 agentsWrite 落盘复数 agents/ 目录）。
- [ ] **Step 4: 验证 + 提交**——verify 脚本 + build 过，`git commit -m "feat(ui): 新建 Agent 三步向导（选岗位预填角色）"`

### Task 9: 工作台页 + 路由 + 导航

**Files:**
- Create: `src/components/workbench/WorkbenchPage.vue`
- Modify: `src/router/index.js`（`/workbench` → WorkbenchPage，懒加载）
- Modify: `src/App.vue`（菜单配置映射加 `workbench: { title: '工作台', icon: '🚀' }` 与模板导航项，位置放「仪表盘」之后）

**Interfaces:**
- Consumes: Task 5 BriefingCard、Task 7 卡片墙（复用 AgentBoard 展示态，编辑抽屉本页同样可用）、Task 10 TaskBoard（占位引入，Task 10 实现后填充）。

- [ ] **Step 1: 实现 WorkbenchPage**——三区布局：顶部 BriefingCard；左栏卡片墙；右栏 TaskBoard 占位（标题+空态文案）。宽度比例约 5:4，窄屏纵向堆叠。
- [ ] **Step 2: 路由与导航**——按 Interfaces 逐字加。
- [ ] **Step 3: 验证**——`node scripts/verify-workbench-sfc.mjs`（compileScript 通过）+ `npm run build`，期望全绿。
- [ ] **Step 4: 提交**——`git commit -m "feat(ui): 新增工作台页（简报+工位+任务栏三区）"`

### Task 10: TaskBoard 拖拽任务栏

**Files:**
- Create: `src/components/workbench/TaskBoard.vue`（容器+任务卡列表）与 `src/components/workbench/TaskCard.vue`（单卡）
- Modify: `src/components/workbench/WorkbenchPage.vue`（占位换真组件，传 agent 清单）
- Modify: `src/stores/opencode.js`（追加 taskboard 数据链：loadTaskboard/saveTaskboard/removeTaskboard，走 `client.rpc.call('taskboard.xxx', ...)`，参照既有 rpc.call 用法）
- Test: `scripts/verify-taskboard-sfc.mjs`

**Interfaces:**
- Consumes: Task 2 RPC；Task 4 AvatarIcon；卡片墙拖出的 agent 名（dragstart `dataTransfer.setData('text/agent-name', name)`）。
- Produces: 入队纯函数 `addMember(members, name): { members, error }`（重复返回 error 非空、members 不变）；任务单导出纯函数 `buildTaskMd(card): string`（无 leader 抛「请先设置队长」；结构照设计文档 5.4 模板，含按队员岗位 duty 逐行职责）。TaskCard 含可选 `directory` 字段（目标项目，建卡可不填，发起会话时必选）。

- [ ] **Step 1: impact 分析**——stores/opencode.js 追加不改动既有符号，确认无冲突即可。
- [ ] **Step 2: 写失败校验脚本**——addMember 断言：新增成功、重复返回 error；buildTaskMd 断言：无队长抛错、有队长产出含「队长」「队员」「任务描述」「执行建议」四段且队员职责行数等于队员数。compileScript 断言拖拽事件与导出按钮存在。
- [ ] **Step 3: 跑失败**。
- [ ] **Step 4: 实现**——任务卡（标题、描述、槽位区、保存/导出/删除按钮）；HTML5 拖拽入队（dragover 高亮、drop 调 addMember、错误 toast）；队长徽章点击转移（leader 换位）；导出=Blob 下载+剪贴板复制双通道；持久化走 store 数据链，页面加载拉取，操作后增量刷新；删除二次确认。
- [ ] **Step 5: 验证 + 提交**——verify 脚本 + build 过，`git commit -m "feat(ui): 拖拽组队任务栏与任务单导出"`

### Task 11: 真执行 spike 与发起会话（条件任务）

**Files:**
- Modify: `src/components/workbench/TaskCard.vue`（发起会话按钮，默认隐藏）
- Test: `scripts/verify-session-launch-sfc.mjs`

**Interfaces:**
- Consumes: @opencode/client 2.3.2 的 session 创建与消息发送方法（确切方法名以 spike 实测为准）。

- [ ] **Step 1: spike 验证（不写产品代码）**——写临时脚本 `scripts/probe-session-create.mjs`：连当前服务实测创建会话 + 发一条带 agent 的消息；打印两接口方法名、入参、返回。跑完删除脚本或移入 docs 备查。任一不通：停在本任务，向用户报告「真执行挂起」，后续步骤不做。
- [ ] **Step 2: spike 通过后实现**——任务卡「发起会话」按钮：先选目标项目（弹项目选择，复用 store 已记忆项目清单；任务卡 directory 已填则默认选中）→ 弹队长选择（默认当前 leader）→ 组 prompt（任务描述+队员清单+按岗位 duty 的调度说明）→ 创建会话发消息（directory 作为会话目标目录）→ 成功 toast 并跳 `/project` 会话时间线；失败 toast 含原因。
- [ ] **Step 3: 验证 + 提交**——verify 脚本 + build 过，`git commit -m "feat(ui): 任务卡一键发起 OpenCode 会话（队长调度队员）"`

### Task 12: 收尾

**Files:**
- Modify: `README.md`（功能模块清单追加：工作台简报、工位卡片墙、岗位向导、拖拽任务栏；真执行状态按 Task 11 结果标注）

- [ ] **Step 1: 全量回归**——`cd plugin && npm test && npm run typecheck` + `npm run build`，期望全绿。
- [ ] **Step 2: 变更范围核查**——`gitnexus detect_changes` 确认改动仅落在计划清单文件；`npx gitnexus analyze` 刷新索引。
- [ ] **Step 3: README + 提交**——更新后 `git commit -m "docs: README 补充工作台增强功能说明"`
