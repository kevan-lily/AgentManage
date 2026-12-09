# AgentManangeUI → OpenCode 管理客户端 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把 OpenClaw 管理客户端改造为 OpenCode 管理客户端：Vue3 界面保留全模块，数据层换成 OpenCode 内置 API + 自研插件 RPC（只补真缺口）。

**Architecture:** 前端（Vue3/Element Plus）经 `@opencode/client`（锁 2.3.2）连 OpenCode 后台服务（本机为 OpenChamber 内置服务，HTTP Basic，动态端口）：内置 API 负责会话/用量聚合/agent/模型/技能列表/项目/VCS/MCP 运行时；插件 `plugin/` 只负责：配置与身份文件**写入**（直写用户级文件）、skills 安装、笔记记忆数据、备份。前端直接 `import` 插件 `rpc.ts` 契约。

**Tech Stack:** Vue 3.5 + Element Plus + Pinia + Vite 8（前端）；TypeScript + `@opencode/plugin@2.3.2` + `@opencode/client@2.3.2` + vitest（插件）。

**Spec:** `docs/superpowers/specs/2026-12-09-agentmanageui-opencode-design.md`（v2，含实测事实与全部裁决）

## Global Constraints

- 后端逻辑只存在于 OpenCode 插件进程内；不得新建独立 Node 服务器
- 版本锁：`@opencode/plugin`、`@opencode/client` 均为 `2.3.2`；API 形状以本机 `/openapi.json` 为准
- 插件直接发布 TS 源码（无构建）；`exports` 必含 `"."`、`"./rpc"`、`"./handlers"`
- 插件写入白名单：`~/.config/opencode/` 下 `opencode.json(c)`、`AGENTS.md`、`user.md`、`agent|agents/<name>.md`、`skills/<id>/SKILL.md`、`commands/*.md`、`amui/**`，及项目目录的 `opencode.json`/`.opencode/opencode.json`；越界拒绝（防路径穿越，白名单校验函数统一放 `plugin/src/services/guard.ts`）
- 目录缺失视为空数据而非报错；写时自动 `mkdir -p`
- 备份中 `providers.*.settings.apiKey` 一律替换为 `"__REDACTED__"`，无例外
- UI 文案全量去 OpenClaw 化；grep `openclaw|OpenClaw|SOUL\.md|MEMORY\.md` 最终仅允许命中 docs/ 下两个文档
- 注释与 UI 文案一律简体中文
- 每任务完成即 commit；插件 vitest TDD，前端以「运行验证」步骤代替组件测试（项目无测试框架，YAGNI）
- 配置写入一律插件直写用户级 `~/.config/opencode/opencode.json`；禁止用 `PATCH /api/experimental/config`（会写 OpenChamber 托管文件）

## Review Focus

- **opencode.json 含注释/尾逗号（JSONC）**：`JSON.parse` 直接炸；预期解析器容忍注释与尾逗号，写前校验、非法不落盘。→ Task 2 测试
- **服务未运行/换端口/Basic 凭据错误**：前端空白或反复 401；预期全局状态条区分「连不上」「凭据错误」并给 OpenChamber 启动引导。→ Task 1 验证
- **`~/.config/opencode` 不存在**：skills/agent/amui 列表抛 ENOENT；预期返回空列表、写时自动建目录。→ Task 5 测试
- **备份携带明文 apiKey**：预期导出永远脱敏（无开关）。→ Task 11 测试
- **路径穿越**（`id: "../../etc"`、`file: "../evil"`）：预期白名单校验全部拒绝。→ Task 2/3/5/7/10 各自测试
- **experimental 端点不可用**（服务版本差异）：session/stats 或 mcp 端点失败时预期页面显示「数据不可用」而非整页崩溃。→ Task 4/9 验证

---

### Task 1: 插件骨架 + 前端连接层（Basic 鉴权兼容）

**Files:**
- Create: `plugin/package.json`、`plugin/src/rpc.ts`、`plugin/src/handlers.ts`、`plugin/src/index.ts`、`plugin/src/services/guard.ts`
- Create: `plugin/test/ping.test.ts`
- Create: `src/api/client.js`、`src/stores/connection.js`
- Modify: `package.json`（根：`@opencode/client@2.3.2`）、`vite.config.js`（可选 dev 代理）、`src/App.vue`（连接状态条）

**Interfaces:**
- `plugin/src/rpc.ts` 导出 `Amui = Rpc.define({ id: "amui", methods: { ping }, events: {} })`；`ping`: `{}` → `{ pong: boolean }`
- `plugin/src/handlers.ts` 导出 `createHandlers(deps: { configHome: string })` → handlers 对象（后续任务的 RPC 方法全部在此工厂内接线，deps 可扩展）
- `plugin/src/services/guard.ts` 导出 `resolveIn(configHome: string, relative: string): string`——拼路径并断言结果仍在 configHome 内，越界抛 `Error("路径越界")`
- `src/api/client.js` 导出 `getOpencodeClient()` → Promise<client>（单例，读 connection store 的 baseUrl/凭据）与 `getAmuiRpc()`
- `src/stores/connection.js`（`useConnectionStore`）：`status: "disconnected"|"connecting"|"connected"|"auth_error"|"error"`、`baseUrl`、`basicUser`/`basicPass`（localStorage 持久化 + 历史地址列表）、`connect()`（`GET /api/info` 探活；401 → `auth_error`）、`ensureConnected()`
- `App.vue` 状态条：`auth_error` 显示「用户名或密码不正确」（Basic 形态）；`error` 显示「无法连接 OpenCode 服务，请确认 OpenChamber 已启动」

- [ ] **Step 1: 失败测试**（plugin/test/ping.test.ts）：`createHandlers({ configHome: 临时目录 }).ping({}, ctx)` 返回 `{ pong: true }`；`resolveIn(configHome, "../../etc")` 抛错
- [ ] **Step 2: 确认失败** — `cd plugin && npm install && npx vitest run` Expected: FAIL
- [ ] **Step 3: 实现** rpc 契约、guard、handlers（仅 ping）、index（`ctx.rpc.register`，参考 rpc 文档「Register the implementation inside setup」）
- [ ] **Step 4: 通过** — `npx vitest run` Expected: PASS
- [ ] **Step 5: 全局加载插件**：读 `~/.config/opencode/opencode.json`（保留现有内容），`plugins` 数组追加本仓库 `plugin/` 绝对路径；重启 OpenChamber 的 OpenCode 服务（或等 watch 加载）；验证：日志尾部无插件报错
- [ ] **Step 6: 前端连接层**：按 Interfaces 实现 client/store/状态条；`@opencode/client` 锁 2.3.2；Basic 凭据用 `Authorization` 头（`btoa(user:pass)`）；vite 代理可选项（CORS 已实测可行，直连为默认）
- [ ] **Step 7: 运行验证**：连接页填服务地址（当前运行实例的 `http://127.0.0.1:<端口>`）+ Basic 凭据（取自 OpenChamber 注入的 `OPENCODE_PASSWORD`，问用户或从 `ps eww <pid>` 环境读取）→ 状态条「已连接」；调 `getAmuiRpc().ping({})` 返回 `{pong:true}`；填错密码 → 「用户名或密码不正确」
- [ ] **Step 8: Commit** — `git commit -m "feat: OpenCode 插件骨架 + 连接层（Basic 兼容，版本锁 2.3.2）"`

---

### Task 2: 配置管理数据链

**Files:**
- Create: `plugin/src/services/config.ts`、`plugin/test/config.test.ts`、`src/utils/jsonc.js`
- Modify: `plugin/src/rpc.ts`、`plugin/src/handlers.ts`、`src/stores/opencode.js`（新建）、`src/components/config/ConfigEditor.vue`、`src/App.vue`

**Interfaces:**
- rpc 新增：`config.read`: `{}` → `{ text, exists }`（读用户级 opencode.json 原文；`.jsonc` 优先，其次 `.json`）；`config.write`: `{ text }` → `{ ok }`（parseJsonc 校验通过才原子写）
- `plugin/src/services/config.ts`：`readConfigFile(configHome)` / `writeConfigFile(configHome, text)` / `parseJsonc(text)`（容 `//`、`/* */`、尾逗号）
- 前端 `src/stores/opencode.js`（`useOpenCodeStore`）：`configText`、`configParsed`、`loadConfig()`（内置 `GET /api/config` 取合并结果 + rpc 读原文）、`saveConfig(text)`
- ConfigEditor：数据源换 `useOpenCodeStore`；标题「配置管理（~/.config/opencode/opencode.json）」

- [ ] **Step 1: 失败测试**：不存在文件 `exists:false`；注释+尾逗号可解析；非法 JSON 拒写且原文件不变；写后读回一致
- [ ] **Step 2: 确认失败** Expected: FAIL
- [ ] **Step 3: 实现**（services + 契约 + handlers 接线）
- [ ] **Step 4: 通过** Expected: PASS
- [ ] **Step 5: 前端**（jsonc util、store、ConfigEditor 替换数据源；「加载配置」按钮改「连接并加载」）
- [ ] **Step 6: 运行验证**：页面显示真实配置（含注释不炸）；页面加 `"testAmui": true` 保存 → `grep testAmui ~/.config/opencode/opencode.json` 有值且内置 `GET /api/config` 热加载含它；删除还原
- [ ] **Step 7: Commit** — `git commit -m "feat: opencode.json 配置管理（内置读 + 插件直写用户文件）"`

---

### Task 3: 身份文件链（AGENTS.md / user.md + instructions 维护）

**Files:**
- Create: `plugin/src/services/files.ts`、`plugin/test/files.test.ts`
- Modify: rpc、handlers、`src/stores/opencode.js`、`SoulEditor.vue`、`UserEditor.vue`、`src/router/index.js`

**Interfaces:**
- rpc 新增：`identity.read`: `{ file: "AGENTS.md"|"user.md" }` → `{ text, exists }`；`identity.write`: `{ file, text }` → `{ ok }`
- `writeIdentityFile` 对 `user.md` 额外做 instructions 幂等维护：解析全局配置（parseJsonc），`instructions` 数组无 `"~/.config/opencode/user.md"` 则追加（保留其他条目与注释尽量原样），再原子写回
- 前端：`loadIdentity(file)/saveIdentity(file, text)`；SoulEditor→「全局指令（AGENTS.md）」（路由 `/agents-md`），UserEditor→「用户画像（user.md）」（路由 `/profile`）

- [ ] **Step 1: 失败测试**：白名单外 `file`（`"../evil"`、`"MEMORY.md"`）抛错；user.md 写入后全局配置 instructions 含该条目；重复写不产生重复条目；AGENTS.md 写读一致
- [ ] **Step 2: 确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 通过**
- [ ] **Step 5: 前端适配**（store + 两组件 + 路由改名）
- [ ] **Step 6: 运行验证**：`/agents-md` 显示真实全局 AGENTS.md（无则新建态），保存后 `cat` 生效；`/profile` 保存 user.md 后 `grep user.md ~/.config/opencode/opencode.json` 的 instructions 含条目；重复保存无重复
- [ ] **Step 7: Commit** — `git commit -m "feat: 全局指令与用户画像编辑（instructions 幂等维护）"`

---

### Task 4: 会话与用量（服务端聚合，删旧统计）

**Files:**
- Create: `src/stores/usage.js`
- Modify: dashboard 组件 10 个（TokenStats、TokenChart、StatsCards、SystemStatus、AlertsPanel、Dashboard、WelcomeSection、TodayOverview、ProjectStats、TaskTimeline）
- Delete: `src/stores/tokenStats.js`、`src/utils/gateway.js`

**Interfaces:**
- `src/stores/usage.js`（`useUsageStore`）：`loadUsage()` 调 `GET /api/experimental/session/stats`（时间范围参数按本机 openapi.json 形状）取服务端聚合；辅以 `client.session.list({ limit: "50" })` 取最近会话列表；状态 `dailyStats/totals/sessions/loading/unavailable`；`unavailable=true` 时组件显示「用量数据不可用」占位而非崩溃
- SystemStatus：`GET /api/info`（版本/健康）；AlertsPanel：最近 `outcome: "failed"` 会话 + 连接状态
- 组件替换规则：`useTokenStatsStore`→`useUsageStore`，旧字段（totalTokens/inputTokens/contextTokens）换新聚合字段，组件 props 形状不变

- [ ] **Step 1: 实现 usage store**（先用 `opencode api get "/api/experimental/session/stats?..."` 探明参数与响应形状再写）
- [ ] **Step 2: 十个组件数据源替换**
- [ ] **Step 3: 删除** tokenStats.js、gateway.js
- [ ] **Step 4: 运行验证**：Token 图表显示真实用量；SystemStatus 显示服务版本；模拟端点 404（临时改错 URL）→ 页面占位不崩溃；控制台无旧 store 引用报错
- [ ] **Step 5: Commit** — `git commit -m "feat: 用量统计切服务端聚合，删除 OpenClaw 统计与 gateway"`

---

### Task 5: Skills 管理链（模板新建 + 本地导入）

**Files:**
- Create: `plugin/src/services/skills.ts`、`plugin/test/skills.test.ts`
- Modify: rpc、handlers、`src/stores/opencode.js`、`SkillManager.vue`

**Interfaces:**
- rpc 新增：`skills.list`: `{}` → `{ items: [{ id, name, description, enabled, path }] }`（扫描 `configHome/skills/*/SKILL.md` frontmatter，目录缺失→空数组；enabled 读主配置 skills 数组或默认 true）；`skills.upsert`: `{ id, frontmatter, body }` → `{ ok }`（写 `<configHome>/skills/<id>/SKILL.md`，id 校验 `^[\w-]+$` 经 guard）；`skills.remove`: `{ id }` → `{ ok }`；`skills.importFile`: `{ id, content }` → `{ ok }`（前端读本地文件内容后传文本）
- known-skills 元数据：`amui/known-skills.json`（首次 list 无则用内置默认表创建；前端合并展示）
- 前端：SkillManager「安装」= 表单新建（upsert）或选择本地 SKILL.md 文件（FileReader 读文本 → importFile）

- [ ] **Step 1: 失败测试**：空目录→空数组；frontmatter 解析 name/description；`id: "../../etc"` 拒绝；upsert 自动建目录；known-skills 首次自动创建
- [ ] **Step 2: 确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 通过**
- [ ] **Step 5: 前端适配**
- [ ] **Step 6: 运行验证**：列表显示本机真实技能；新建 `amui-test` 技能 → 文件存在且 `GET /api/skill` 可见（热加载）；导入本地 SKILL.md 成功；删除成功
- [ ] **Step 7: Commit** — `git commit -m "feat: 技能管理（模板新建+本地导入+删除）"`

---

### Task 6: 记忆与笔记（插件自管理数据）

**Files:**
- Create: `plugin/src/services/notes.ts`、`plugin/test/notes.test.ts`
- Modify: rpc、handlers、`src/stores/opencode.js`、`MemoryEditor.vue`、`DailyNotes.vue`、`MemorySearch.vue`

**Interfaces:**
- 数据：`configHome/amui/memory/MEMORY.md`、`configHome/amui/notes/YYYY-MM-DD.md`
- rpc 新增：`memory.read`/`memory.write`（固定文件）；`notes.list` → `[{ date, title }]`（倒序）；`notes.read`/`notes.write`（date 校验 `^\d{4}-\d{2}-\d{2}$`）；`notes.search`: `{ query, limit? }` → `[{ date, title, snippet }]`（子串匹配，snippet 含命中行±80 字符，默认 limit 20）
- 前端：store 方法替换；MemorySearch 由内存过滤改 rpc 调用；文案「记忆库（存放于 ~/.config/opencode/amui/）」

- [ ] **Step 1: 失败测试**：date 非法拒绝；list 倒序；search snippet 正确截取且遵守 limit；目录缺失视为空
- [ ] **Step 2: 确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 通过**
- [ ] **Step 5: 前端适配**
- [ ] **Step 6: 运行验证**：写长期记忆→重进仍在；新建今日笔记→list 出现；搜索命中含 snippet
- [ ] **Step 7: Commit** — `git commit -m "feat: 记忆库与每日笔记（amui 自管理目录）"`

---

### Task 7: Agent 管理与权限

**Files:**
- Create: `plugin/test/agents.test.ts`、`plugin/src/services/agents.ts`
- Modify: rpc、handlers、`src/stores/opencode.js`、`AgentEditor.vue`、`BindingRules.vue`、`PermissionEditor.vue`

**Interfaces:**
- 读：内置 `client.agent.list()`（含 permissions，前端直接用）
- rpc 新增：`agents.list.files` → `[{ name, path }]`（`configHome/agent|agents/*.md`，两个目录名都兼容）；`agents.read`/`agents.write`/`agents.remove`（name 校验 `^[\w-]+$` 经 guard）
- 权限：PermissionEditor/BindingRules 编辑 `configParsed.permissions` / `policies` 数组（action/resource/effect 表格），保存复用 `config.write`

- [ ] **Step 1: 失败测试**：name 非法拒绝；agent|agents 两目录都能列出；写读删一致
- [ ] **Step 2: 确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 通过**
- [ ] **Step 5: 前端适配**：AgentEditor 左列表=内置 agent.list（内置项标「内置」不可删）+文件 agent 右编辑器；PermissionEditor 占位→permissions 数组表格编辑；BindingRules→policies
- [ ] **Step 6: 运行验证**：列出真实 agent；新建 `reviewer-test` → `GET /api/agent` 出现；权限页加一条规则保存 → 配置文件数组变化（验证后还原）
- [ ] **Step 7: Commit** — `git commit -m "feat: Agent 定义管理与权限规则编辑"`

---

### Task 8: 模型与 Provider 管理（语义重写）

**Files:**
- Modify: `src/stores/opencode.js`、`ModelEditor.vue`、`ProviderManager.vue`、`ModelCard.vue`、`ModelEditDialog.vue`、`QuickModelSwitch.vue`
- Create: `src/utils/secretMask.js`

**Interfaces:**
- 读：内置 `client.provider.list()` / `client.model.list()`
- 写：`configParsed.providers` 修改 → `config.write` 整体保存；默认模型=顶层 `model` 字段
- `src/utils/secretMask.js`：`maskSecrets(config)`（展示用：apiKey → `"sk-***"`）与 `mergeSecrets(next, prev)`（保存用：apiKey 输入留空=继承原值），纯函数
- QuickModelSwitch：候选=model.list，切换=写顶层 `model`（形状 `providerID/modelID`，以本机 openapi/config 文档为准）

- [ ] **Step 1: 实现 secretMask 纯函数 + store providers 状态**
- [ ] **Step 2: 五个组件语义重写**（旧 `config.models.providers`/`agents.defaults.model` → 新字段）
- [ ] **Step 3: 运行验证**：provider 列表显示真实数据；改 apiKey 保存→仅该字段变化；QuickModelSwitch 切默认模型→`GET /api/config` 顶层 model 变化（还原）；apiKey 展示为打码
- [ ] **Step 4: Commit** — `git commit -m "feat: Provider/模型管理语义重写（密钥打码+写用户文件）"`

---

### Task 9: MCP 管理（原通道页语义重写）

**Files:**
- Modify: `ChannelEditor.vue`、`ChannelCard.vue`、`src/stores/opencode.js`、`src/router/index.js`（`/config-channels`→`/config-mcp`）、rpc、handlers
- Create: `plugin/src/services/mcp.ts`、`plugin/test/mcp.test.ts`

**Interfaces:**
- 状态：内置 `GET /api/experimental/mcp` 或 openapi 对应端点（先探明）；不可用时 `unavailable` 占位
- 持久化：`configParsed.mcp.servers` 增删改 → `config.write`（本地 stdio `command` / 远程 http `url` 两类表单）
- rpc `mcp.status`: `{}` → `{ items: [{ name, state }], unavailable?: boolean }`（插件转发内置端点或返回 unavailable；若前端可直查内置则本方法可省——builder 探明后择一，测试按实现写）

- [ ] **Step 1: 探明端点**（`opencode api get /api/experimental/mcp` 等）
- [ ] **Step 2: 实现 + 前端改造**（ChannelEditor/ChannelCard 字段全部换 MCP 语义；本地 server 表单：name/command/args/env；远程：name/url/enabled）
- [ ] **Step 3: 运行验证**：列表显示真实 servers；添加测试 stdio server（command `echo`）→ 配置文件出现且热加载；删除还原；端点不可用时占位不崩
- [ ] **Step 4: Commit** — `git commit -m "feat: 通道页语义重写为 MCP 服务器管理"`

---

### Task 10: 项目模块与命令模板

**Files:**
- Modify: `src/stores/opencode.js`、`ProjectList.vue`、`ProjectDetail.vue`、`ProjectCard.vue`、`GitInfoPanel.vue`、`GitCommitTree.vue`、`ScriptEditor.vue`、rpc、handlers、`src/router/index.js`
- Create: `plugin/src/services/projects.ts`、`plugin/test/projects.test.ts`

**Interfaces:**
- 项目列表：内置 `GET /api/project` + `configHome/amui/projects.json`（rpc `projects.remember`/`projects.forget` 维护最近项目；前端目录路径输入）
- 项目详情：内置 session.list（location 参数）→ 会话时间线（GitCommitTree 区块删除替换）；git 信息=内置 `/api/vcs/*`（GitInfoPanel 数据源）
- rpc `projectConfig.read/write`: `{ directory, scope: "root"|"opencode", text }` → `{ text, exists }`/`{ ok }`——目标仅限 `<directory>/opencode.json` 或 `<directory>/.opencode/opencode.json`（guard 校验文件名固定），写前 parseJsonc 校验、校验目录存在
- rpc `commands.list/write/remove`：`configHome/commands/*.md`（frontmatter description + 正文 template）；ScriptEditor 占位→真实现（slash 命令表格）

- [ ] **Step 1: 失败测试**：projectConfig 白名单外（`scope` 之外的文件名/`directory` 为文件而非目录）拒绝；projects.remember 去重；commands 写读删一致
- [ ] **Step 2: 确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 通过**
- [ ] **Step 5: 前端适配**（六组件按 Interfaces；GitCommitTree 区块替换为会话时间线）
- [ ] **Step 6: 运行验证**：记住本仓库→卡片显示会话数；详情列该项目会话；GitInfoPanel 显示真实分支；ScriptEditor 新建命令→配置生效可见
- [ ] **Step 7: Commit** — `git commit -m "feat: 项目管理/项目配置/命令模板/VCS 概览"`

---

### Task 11: 导入导出（凭据永不入备份）

**Files:**
- Create: `plugin/src/services/backup.ts`、`plugin/test/backup.test.ts`
- Modify: rpc、handlers、`ImportExport.vue`、`src/stores/opencode.js`

**Interfaces:**
- rpc 新增：`backup.export`: `{}` → `{ archiveBase64, manifest: { version, files, exportedAt } }`；`backup.import`: `{ archiveBase64 }` → `{ restored, skipped }`
- 白名单：`opencode.json(c)`、`AGENTS.md`、`user.md`、`agent|agents/`、`skills/`、`commands/`、`amui/`
- 脱敏：导出前 `providers.*.settings.apiKey` → `"__REDACTED__"`（无开关）；import 遇 `__REDACTED__` 的 opencode.json 计入 skipped（避免覆盖用户现网 key）
- zip：`adm-zip`（纯 JS）

- [ ] **Step 1: 失败测试**：manifest 列全白名单文件；apiKey 永远被替换；import 往返非凭据部分一致；含 `__REDACTED__` 的配置不覆盖现网（skipped）；zip 塞白名单外文件→skipped
- [ ] **Step 2: 确认失败**
- [ ] **Step 3: 实现**
- [ ] **Step 4: 通过**
- [ ] **Step 5: 前端适配**（下载/上传 zip；文案「OpenCode 配置备份（凭据不含在内，导入后请重新填写 API Key）」）
- [ ] **Step 6: 运行验证**：导出 zip 解包无明文 key；手动改一个文件制造差异后导入→restored 正确、配置页恢复
- [ ] **Step 7: Commit** — `git commit -m "feat: 配置备份（凭据永久脱敏）"`

---

### Task 12: 清理、文案与全量验收

**Files:**
- Delete: `src/stores/openclaw.js`
- Modify: `src/App.vue`、`README.md`、`manage.sh`（改 OpenCode 版或删）、`index.html` 标题、残余组件文案

- [ ] **Step 1: 删** `openclaw.js`；`grep -rn "openclaw\|OpenClaw" src/` 清零
- [ ] **Step 2: 文案清理**：`grep -rn "SOUL\.md\|MEMORY\.md\|工作区\|通道" src --include="*.vue"` 逐个替换
- [ ] **Step 3: README 重写**（定位、安装：插件加载+连接服务、模块清单）；`index.html` 标题改「OpenCode 管理中心」
- [ ] **Step 4: 全量冒烟**：spec 验收口径 8 条逐项验证记录
- [ ] **Step 5: Commit** — `git commit -m "chore: 清理 OpenClaw 残留，重写 README，全量验收"`
- [ ] **Step 6: 分支级复查**：`git diff master --stat` 全量过一遍；`cd plugin && npx vitest run` 全绿；dev server 全模块走通

## Self-Review 结论

- Spec 覆盖：v2 spec 模块映射 16 行全部有任务对应（连接/骨架→T1、配置→T2、身份→T3、用量→T4、Skills→T5、记忆→T6、Agent/权限→T7、模型→T8、MCP→T9、项目/命令→T10、备份→T11、清理→T12）
- 裁决落地：写路径（T2/T3/T7/T8/T9/T10 全部插件直写用户文件）、备份脱敏无开关（T11）、版本锁（全局约束）、服务端聚合（T4）、instructions 维护（T3）
- Review Focus 6 项各有测试/验证归属
- 接口一致性：`createHandlers(deps)`、`resolveIn`、`Amui`、`useOpenCodeStore`、`useUsageStore`、`useConnectionStore` 各任务同名
- 篇幅：接口+验证为主，无组件实现抄写
