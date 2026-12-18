# 任务卡会话跟踪与发起面板增强 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 任务卡记录已发起会话并支持平台内跟踪对话（抽屉消息流 + 续聊）；发起会话面板增强（分支只读展示、队长头像、任务单预览）。

**Architecture:** 插件侧新增 git.branches RPC（execFile runner 注入）+ taskboard 会话字段扩展；前端抽公共消息映射函数，TaskCard 发起面板重做并新增 SessionConversationDrawer 抽屉组件。全部复用已实测接口（session.create / session.prompt / message.list），不发明新 OpenCode 接口。

**Tech Stack:** Vue 3 + Element Plus（前端）；TypeScript + vitest（插件）；@opencode/client 2.3.2。

**Spec:** `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/2026-12-15-task-session-tracking-design.md`

## Global Constraints

- 全程简体中文（注释、文案、提交信息）。
- 插件验证：`cd plugin && npm test && npm run typecheck` 全绿。
- 前端验证：改动到的每个组件跑对应 `node scripts/verify-*.mjs` + 最终 `npm run build` 全绿。
- 铁律：RPC 响应编码器不接受 undefined 值键——新增字段一律归一 JSON 缺省（字符串 ""、数组 []、数字 0）。
- taskboard.json 磁盘纪律不变：version 1 宽容解析、原子写、损坏留 .bak、resolveIn 防穿越、未知字段读改写保真。
- 真实密码不进输出与日志；不重启 5173 dev server 与 opencode-server（插件热加载已实测生效，Task 6 探针确认）。
- 不触碰 `src/components/dashboard/InsightStream.vue`（他人遗留改动）。
- subagent 派发固定 agent frontend_dev / model llmproxy/auto（本计划插件任务派 backend_dev）。

## Review Focus

1. 手工编辑过的 taskboard.json（含 schema 外扩展字段）读改写后字段保真 → Task 2 测试钉住。
2. 旧版 taskboard.json（无 sessions 字段）加载不炸、保存不清其它字段 → Task 2 测试钉住。
3. 非 git 目录被选为发起项目 → 分支区灰字「分支信息不可用」但不阻塞发起 → Task 4 模板断言钉住。
4. 纯 tool 段无文本的消息 → 抽屉渲染工具折叠行而非空白 → Task 3 纯函数测试钉住。
5. 发送中重复点击发送 → 按钮 loading + 输入禁用，二次 prompt 不会发出 → Task 5 断言钉住。

---

### Task 1: 插件 git.branches 服务与 RPC

**Files:**
- Create: `plugin/src/services/git.ts`
- Create: `plugin/test/git.test.ts`
- Modify: `plugin/src/rpc.ts`（methods 对象内注册，照 "taskboard.list" 的注释+objectShape 模式）

**Interfaces:**
- Consumes: `docs.ts:304-308` 的 runner 注入签名模式：`runner: (cmd, args, cb) => void = (cmd, args, cb) => execFile(cmd, args, { timeout: 10_000 }, (err) => cb(err ?? null))`
- Produces: `listBranches(directory: string, runner?): Promise<{ directory: string; current: string; branches: string[] }>`；RPC 方法名 `"git.branches"`，input `{ directory: string }`，output `{ directory: string; current: string; branches: string[] }`（objectShape 校验 directory "string" + branches "array"）。Task 4 前端经 `amuiCall('git.branches', { directory })` 调用。

- [ ] **Step 1: 写失败测试 `plugin/test/git.test.ts`**

用例（假 runner 注入，不真跑 git）：
1. 正常仓库：假 runner 对 `branch --list` 返回 `main\nfeat/x\n`、对 `--show-current` 返回 `main\n` → 断言 `{ directory, current: 'main', branches: ['feat/x', 'main'] }`（字典序）。
2. 非 git 仓库：假 runner 回 err（fatal: not a git repository）→ 断言 listBranches 抛 Error 且 message 含「git」。
3. 目录不存在：同 2 走 err 路径 → 断言抛错。
4. detached HEAD：`--show-current` 返回空串 → 断言 `current: ''`、branches 照常返回。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugin && npm test 2>&1 | tail -5`
Expected: git.test.ts FAIL（模块不存在）

- [ ] **Step 3: 实现 `plugin/src/services/git.ts`**

导出 `listBranches(directory, runner = 默认 execFile)`：两次 runner 调用（`["-C", directory, "branch", "--list", "--format=%(refname:short)"]` 与 `["-C", directory, "branch", "--show-current"]`），Promise 包裹，err 即抛含 stderr 摘要的 Error；branches 按 `String.prototype.localeCompare` 排序；current trim；返回对象三字段全为 JSON 值（无 undefined）。

- [ ] **Step 4: rpc.ts 注册**

Run: 对照 "taskboard.list" 注释格式写 `"git.branches"` 条目（JSDoc 说明只读、无写操作）。
Expected: 类型检查可过。

- [ ] **Step 5: 跑测试与类型检查通过**

Run: `cd plugin && npm test 2>&1 | tail -3 && npm run typecheck 2>&1 | tail -3`
Expected: git.test.ts 全 PASS、typecheck 零错。

- [ ] **Step 6: 提交**

```bash
git add plugin/src/services/git.ts plugin/test/git.test.ts plugin/src/rpc.ts
git commit -m "feat(plugin): 新增 git.branches RPC 读取项目分支（execFile runner 注入）"
```

### Task 2: 插件 taskboard 会话字段扩展

**Files:**
- Modify: `plugin/src/services/taskboard.ts`（TaskCard 接口约 16-24 行、normalizeCard 约 91 行、saveTaskCard 约 189 行）
- Modify: `plugin/src/rpc.ts`（taskboard.save input 类型补 sessions?）
- Test: `plugin/test/taskboard.test.ts`（追加用例）

**Interfaces:**
- Consumes: 既有 `normalizeCard` / `saveTaskCard` 结构与「directory 显式传入才覆盖」语义。
- Produces: `TaskCardSession` 接口 `{ sessionID: string; title: string; directory: string; leaderName: string; createdAt: number; lastMessageAt: number }`；`TaskCard.sessions?: TaskCardSession[]`；`saveTaskCard` input 新增 `sessions?: TaskCardSession[]`。Task 4/5 前端按此形状读写。

- [ ] **Step 1: 写失败测试（taskboard.test.ts 追加 4 用例）**

1. save 带 sessions 两项 → list 回读 sessions 长度 2、字段值一致（含 leaderName）。
2. 旧文件（手写 JSON 无 sessions 键，含一个扩展字段 `customNote: 'x'`）→ list 不炸、卡上 customNote 保真；save 更新该卡（不带 sessions）→ 回读 sessions 为 `[]` 且 customNote 仍保真。
3. save 第二次不带 sessions（第一次带了）→ 回读 sessions 保持第一次的两项（显式不传不清空，照 directory 覆盖语义）。
4. normalizeCard 输入 sessions 含 undefined 值键的脏数据（`{ sessionID: undefined, title: 't' }`）→ 归一为 `{ sessionID: '', title: 't', directory: '', leaderName: '', createdAt: 0, lastMessageAt: 0 }`（服务端可直接断言 normalizeCard 或经 list 间接断言）。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugin && npm test 2>&1 | tail -5`
Expected: 新用例 FAIL

- [ ] **Step 3: 实现**

taskboard.ts：导出 `TaskCardSession` 接口；`TaskCard` 加 `sessions?: TaskCardSession[]`；`normalizeCard` 展开保留后追加 sessions 归一（非数组 `[]`，每项五字段按类型归一缺省）；`saveTaskCard` input 类型加 `sessions?`，更新路径 `if (input.sessions !== undefined) target.sessions = 归一(input.sessions)`，新建路径 `sessions: input.sessions ?? []`。rpc.ts taskboard.save input 同步补类型；taskboard.list output 类型补 `sessions?: TaskCardSession[]`。

- [ ] **Step 4: 跑测试与类型检查通过**

Run: `cd plugin && npm test 2>&1 | tail -3 && npm run typecheck 2>&1 | tail -3`
Expected: 全 PASS、零错。

- [ ] **Step 5: 提交**

```bash
git add plugin/src/services/taskboard.ts plugin/src/rpc.ts plugin/test/taskboard.test.ts
git commit -m "feat(plugin): 任务卡支持会话记录字段 sessions（发起时队长 leaderName 随卡落盘）"
```

### Task 3: 前端消息映射公共函数

**Files:**
- Create: `src/utils/sessionmessage.js`
- Modify: `src/components/project/SessionMessagesDialog.vue`（parsedMessages computed 改 import，行为不变）
- Test: `scripts/verify-session-conversation-sfc.mjs`（本任务先建骨架 + 纯函数断言；Task 5 追加抽屉契约断言）

**Interfaces:**
- Produces: `extractMessages(list)` → `[{ id, role, created, texts: string[], tools: object[] }]`（输入 message.list 的原始消息数组；映射规则照 SessionMessagesDialog 现实现：text 段收 texts、tool 段收 tools、reasoning 忽略、role 取 `m.type`）。Task 5 抽屉与 Task 3 改造后的 SessionMessagesDialog 共用。

- [ ] **Step 1: 写失败测试（verify-session-conversation-sfc.mjs 骨架 + 纯函数用例）**

脚本模式照 `scripts/verify-secret-mask.mjs`（node 直接 import 纯函数断言 + PASS/FAIL 计数 + 非零退出码）。用例：
1. text+tool 混合消息 → texts 收集文本、tools 收集 tool 段。
2. 纯 tool 段消息 → texts 空、tools 长度 1（Review Focus #4）。
3. reasoning 段被忽略。

- [ ] **Step 2: 跑脚本确认失败**

Run: `node scripts/verify-session-conversation-sfc.mjs`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `src/utils/sessionmessage.js`**

导出 `extractMessages(list)`：照 SessionMessagesDialog.vue:36-50 现实现的映射逻辑（该文件注释为实测口径：消息形状 `{ id, time:{created}, type:'user'|'assistant', content:[段] }`）。

- [ ] **Step 4: SessionMessagesDialog 改 import**

parsedMessages computed 改为 `extractMessages(messages.value)`，删除原内联映射；模板消费字段不变（id/role/created/texts/tools），行为零变化。

- [ ] **Step 5: 跑 verify + 既有 dashboard verify 确认无回归**

Run: `node scripts/verify-session-conversation-sfc.mjs && node scripts/verify-dashboard-sfc.mjs 2>&1 | tail -1`
Expected: 双双 PASS。

- [ ] **Step 6: 提交**

```bash
git add src/utils/sessionmessage.js src/components/project/SessionMessagesDialog.vue scripts/verify-session-conversation-sfc.mjs
git commit -m "refactor(ui): 会话消息映射抽公共函数 extractMessages（项目页改 import 行为不变）"
```

### Task 4: 发起面板重做（分支展示 + 发起落卡）

**Files:**
- Modify: `src/api/client.js`（amui 封装加 gitBranches，约 112 行后）
- Modify: `src/components/workbench/TaskCard.vue`（发起面板模板约 413-450 行、launchPanel 脚本约 235-345 行）
- Test: `scripts/verify-taskboard-sfc.mjs`（追加断言）

**Interfaces:**
- Consumes: Task 1 的 `git.branches` RPC（经 client.js 新封装 `gitBranches: (directory) => amuiCall('git.branches', { directory })`）；Task 2 的 sessions 形状（taskboardSave input 透传）。
- Produces: `onConfirmLaunch` 成功路径改为：追加 session 记录 `{ sessionID: created.id, title, directory, leaderName: selectedLeader.value, createdAt: Date.now(), lastMessageAt: Date.now() }` 进 `props.card.sessions`（经 emit('save', {...card, sessions}) 走 TaskBoard 既有保存链路——先读 TaskBoard.vue 109 行 TaskCard 绑定确认 save 事件名与入参形状，照现有保存链路接线，不自造新事件名）+ toast + 打开会话抽屉（Task 5 组件，本任务先留 `conversationSession` ref 状态与 `v-if` 占位，Task 5 换真组件）；**删除 router.push 跳项目页**。

- [ ] **Step 1: 写失败断言（verify-taskboard-sfc.mjs 追加）**

1. 模板含 `gitBranches` 调用与分支信息区（grep `分支`）。
2. 模板不再含 `router.push({ path: '/project/detail'`（发起不跳项目页）。
3. setup 含 `sessions` 落卡逻辑与 `leaderName`。
4. 模板含「分支信息不可用」降级文案（Review Focus #3）。
5. 模板含任务单预览折叠（`el-collapse`）与队员阵容区。

- [ ] **Step 2: 跑断言确认失败**

Run: `node scripts/verify-taskboard-sfc.mjs 2>&1 | tail -3`
Expected: 新断言 FAIL

- [ ] **Step 3: client.js 加封装 + TaskCard 面板重做**

client.js：`gitBranches: (directory) => amuiCall('git.branches', { directory })`。
TaskCard.vue：
- dialog width 420px → 560px。
- 项目 el-select 选中（watch selectedDirectory）→ 调 gitBranches；loading 态 → 当前分支徽章（el-tag 高亮）+ 分支 chips（超出 max-height 滚动）；RPC 失败 → 灰字「分支信息不可用（非 git 仓库或 git 不可用）」，不阻塞。
- 队长 el-select option 模板：AvatarIcon（:role-key/:agent-name，复用 roleKeyOf）+ 名字 + 岗位 tag。
- 新增队员阵容只读 chips 区 + 任务单预览 el-collapse（内容 = promptText 组装逻辑的产出，实时反映草稿）。
- onConfirmLaunch：成功后按 Produces 描述落 sessions 并删除跳转；既有失败 toast / launching 防重入不动。

- [ ] **Step 4: 跑断言 + taskboard 全套 verify 通过**

Run: `node scripts/verify-taskboard-sfc.mjs 2>&1 | tail -2`
Expected: 全 PASS（含既有 55 断言零回归）。

- [ ] **Step 5: 提交**

```bash
git add src/api/client.js src/components/workbench/TaskCard.vue scripts/verify-taskboard-sfc.mjs
git commit -m "feat(ui): 发起会话面板增强（分支只读展示/队长头像/任务单预览）并发起成功落卡会话记录"
```

### Task 5: 会话记录区 + 会话抽屉组件

**Files:**
- Create: `src/components/workbench/SessionConversationDrawer.vue`
- Modify: `src/components/workbench/TaskCard.vue`（会话行区 + 挂抽屉）
- Test: `scripts/verify-session-conversation-sfc.mjs`（追加抽屉契约断言）、`scripts/verify-taskboard-sfc.mjs`（会话行断言）

**Interfaces:**
- Consumes: Task 3 的 `extractMessages`；Task 4 的 `conversationSession` ref 状态；`getOpencodeClient()` 的 `client.message.list({ sessionID, limit: '200' })` 与 `client.session.prompt({ sessionID, text, agents: [{ name }] })`（两接口形状以 SessionMessagesDialog.vue:78 与 TaskCard.vue:326-330 现役调用为准）。
- Produces: `SessionConversationDrawer` props `{ sessionID: string, sessionTitle: string, directory: string, leaderName: string }` + `v-model` 开关；内部自拉消息、输入框发送、刷新按钮。TaskCard 会话行点击 → 置 conversationSession → 开抽屉。

- [ ] **Step 1: 写失败断言**

verify-session-conversation-sfc.mjs 追加（compileScript/compileTemplate 校验 + grep，模式照 verify-agentboard-sfc.mjs）：
1. 抽屉含 message.list 调用（limit '200'）。
2. 抽屉含 session.prompt 续聊调用与 `agents: [{ name` 附件。
3. 抽屉含刷新按钮与发送中禁用态（`:loading` + `:disabled`）。
4. 抽屉 import extractMessages。
verify-taskboard-sfc.mjs 追加：
5. TaskCard 模板含会话行渲染（v-for card.sessions）与抽屉挂载。

- [ ] **Step 2: 跑断言确认失败**

Run: `node scripts/verify-session-conversation-sfc.mjs 2>&1 | tail -3`
Expected: 新断言 FAIL

- [ ] **Step 3: 实现 SessionConversationDrawer.vue**

结构照 AgentEditor 换版风格（620px el-drawer + drawer-head 头部）：头部标题/目录/发起时间；消息流固定高度滚动（extractMessages 映射，user/assistant 气泡区分，tools 段折叠行文案「工具调用 N 次」）；底部 textarea + 发送按钮（发送中 :loading + 输入 :disabled，成功后自动重拉消息流，Review Focus #5）；刷新按钮手动重拉；空态 el-empty「暂无消息」。

- [ ] **Step 4: TaskCard 会话行 + 挂抽屉**

卡片 description 下方新增：`card.sessions` 非空渲染会话行（标题/相对时间/目录小字，hover 高亮），点击置 `conversationSession` 并开抽屉；Task 4 占位换成真组件挂载（四 props 绑定）。

- [ ] **Step 5: 跑两脚本 + 全量 verify + build**

Run: `node scripts/verify-session-conversation-sfc.mjs && node scripts/verify-taskboard-sfc.mjs && for s in scripts/verify-*.mjs; do node "$s" >/dev/null 2>&1 || echo "FAIL: $s"; done; npm run build 2>&1 | grep built`
Expected: 无 FAIL 行（usage-store 的 @别名基线问题豁免，出现时注明）、build 零错。

- [ ] **Step 6: 提交**

```bash
git add src/components/workbench/SessionConversationDrawer.vue src/components/workbench/TaskCard.vue scripts/verify-session-conversation-sfc.mjs scripts/verify-taskboard-sfc.mjs
git commit -m "feat(ui): 任务卡会话记录区与会话抽屉（消息流/续聊/刷新，平台内闭环）"
```

### Task 6: 真机验证与收尾

**Files:**
- Modify: 无代码（验证 + 台账）；`.superpowers/sdd/2026-12-15-agentworkspace-enhance/progress.md` 追加

**Interfaces:**
- Consumes: Task 1-5 全部产出。

- [ ] **Step 1: 插件探针确认热加载**

Run: `curl -s -X POST http://127.0.0.1:52898/api/rpc/amui/git.branches -H 'Content-Type: application/json' -d '{"directory":"/Users/lizhengkai/Desktop/WorkStation/AgentManangeUI"}' | head -c 300`
Expected: 返回含 `"current":"feat/agentworkspace-enhance"` 与 branches 数组（热加载生效）。未生效 → 停手上报用户，不得擅自重启 opencode-server。

- [ ] **Step 2: 非 git 目录场景**

Run: 同上，directory 换一个非 git 目录（如 `/Users/lizhengkai/Desktop/HttpFile`，先 ls 确认无 .git）
Expected: 返回错误信息（含 git 字样），前端降级逻辑以此错误为触发。

- [ ] **Step 3: 真机全链路**

由用户或验证 agent 在 5173 页面操作：任务卡发起会话（观察分支区）→ 成功后抽屉自动打开 → 消息流出现 → 输入框续聊 → 刷新按钮。证据：每步截图或口头确认。

- [ ] **Step 4: 台账与汇报**

progress.md 追加本计划执行记录（任务/证据/遗留）；向用户汇报七项证据要点。
