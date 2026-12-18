# DDL 审计记录 + 员工简报紧凑化 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** db_admin 的 DDL 操作自动落审计记录并关联任务卡，首页右栏新增 DDL 审计卡；员工简报改横向小工位卡并带工作/空闲状态灯。

**Architecture:** amui 插件新增 ddl 服务（独立 ddl.json，复用 insights 的磁盘纪律），`ctx.tool.hook("execute.after")` 拦截 bash 类命令正则命中 DDL 即静默落盘；前端新 DdlAuditCard 读 `ddl.list` RPC 并经 session parentID 反查任务卡；BriefingCard 渲染层改横向小卡 + 状态灯，明细收进 el-drawer。

**Tech Stack:** TypeScript（插件，vitest + tsc）、Vue 3 + Element Plus（前端，compiler-sfc 校验脚本）。

**Spec:** `docs/superpowers/specs/2026-12-16-ddl-audit-and-briefing-design.md`（已获用户批准）

## Global Constraints

- 全程简体中文：代码注释、UI 文案、提交信息。
- 提交风格照 git 历史：`feat(plugin): 中文描述` / `feat(ui): 中文描述`；当前分支 `feat/agentworkspace-enhance`，直接提交该分支。
- 插件磁盘纪律（照 insights.ts 现状）：version 1 严格解析、字段宽容归一且未知字段原样保真、损坏写前留 `.bak`、`atomicWrite` 原子写。
- DDL 审计必须静默失败：钩子内任何异常 `console.warn` 后吞掉，绝不影响工具调用。
- 数据库密码绝不落盘：`-p密码` / `--password=密码` / `MYSQL_PWD=密码` 三种形态在写盘前遮蔽。
- 子代理不得重启或触碰 dev server（5173 端口）与 opencode-server；HMR 自动生效。
- 不改 TaskCard / insights 存储结构；RPC 不提供 DDL 删除/写入口。

## Review Focus

1. 命令同时含密码与 DDL（`mysql -pSecret123 -e "ALTER TABLE ..."`）→ 落盘 command 中密码必须是 `***` 形态。钉子：Task 1 `maskDbPassword` 三模式测试 + `appendDdlEntry` 遮蔽后落盘断言。
2. 非 bash 工具（read/grep）混入 execute.after → 必须直接 return 不落盘。钉子：Task 2 钩子白名单单测。
3. ddl.json 被手改坏（非法 JSON / version≠1）→ 读路径返回空数组不炸页，写路径先留备份再覆盖。钉子：Task 1 损坏容错测试。
4. 记录数超过 1000 → FIFO 淘汰最旧，文件仍是合法 version 1。钉子：Task 1 容量淘汰测试。
5. 会话不属于任何任务卡（主会话直接发起）→ 前端显示「未关联任务」不报错。钉子：Task 4 verify 脚本对 resolveTaskTitle 空匹配断言。

---

### Task 1: 插件 DDL 审计服务（TDD）

**Files:**
- Create: `plugin/src/services/ddl.ts`
- Test: `plugin/test/ddl.test.ts`

**Interfaces:**
- Consumes: `atomicWrite`（`services/files.ts`，与 insights.ts 同用法）。
- Produces（Task 2 依赖，签名精确如下）:

```typescript
export interface DdlEntry {
  id: string            // uuid v4（randomUUID）
  sessionID: string
  agent: string
  tool: string
  command: string       // 已遮蔽密码，截断 2000 字符
  matched: string[]     // 命中的关键词大写形态，如 ["ALTER TABLE"]
  status: "completed" | "error"
  directory: string
  createdAt: number     // 毫秒时间戳
}
export interface DdlFile { version: 1; entries: DdlEntry[] }
export const COMMAND_MAX_LENGTH = 2000
export const MAX_ENTRIES = 1000
export function defaultDdlPath(): string   // ~/.config/opencode/amui/ddl/ddl.json
export const DDL_PATTERN: RegExp           // /\b(CREATE|ALTER|DROP|TRUNCATE|RENAME)\s+(TABLE|INDEX|DATABASE|SCHEMA|VIEW|USER|FUNCTION|PROCEDURE|TRIGGER)\b/gi
export function matchDdlKeywords(command: string): string[]   // 命中关键词大写数组；未命中 []
export function maskDbPassword(command: string): string       // -p*** / --password=*** / MYSQL_PWD=***
export function parseDdlFile(raw: string): DdlFile            // 非法 JSON/顶层非对象/version!==1/entries 非数组 → 抛错（照 parseInsightsFile）
export function normalizeDdlEntry(raw: unknown): DdlEntry     // 宽容归一 + {...obj} 展开保真未知字段（照 normalizeEntry）
export function readDdlEntries(path: string): Promise<DdlEntry[]>  // 缺失/损坏 → []，损坏留 .bak（照 readInsightsFile）
export function appendDdlEntry(path: string, input: { sessionID: string; agent: string; tool: string; command: string; matched: string[]; status: "completed" | "error"; directory: string }): Promise<{ ok: boolean; pruned: number }>  // 遮蔽→截断→追加→超 MAX_ENTRIES 按 createdAt FIFO 淘汰→原子写；pruned=淘汰条数
```

- [ ] **Step 1: 写失败测试 `plugin/test/ddl.test.ts`**（照 `insights.test.ts` 的文件组织）

必须覆盖的断言（值逐字来自本计划）：
1. `matchDdlKeywords('ALTER TABLE t1 ADD COLUMN c1 INT')` → `['ALTER TABLE']`；小写 `create table t2` → `['CREATE TABLE']`；`SELECT * FROM t` → `[]`；`DROP INDEX i1` → `['DROP INDEX']`；含注释 `-- ALTER TABLE x` 的整段命令仍命中（宽松审计原则）。
2. `maskDbPassword('mysql -pSecret123 -h host')` → `'mysql -p*** -h host'`；`--password=abc` → `--password=***`；`MYSQL_PWD=xyz mysql ...` → `MYSQL_PWD=*** mysql ...`；无密码命令原样返回。
3. `appendDdlEntry` 落盘后：command 已遮蔽且长度 ≤ 2000；再追加至 1001 条 → 返回 `pruned: 1` 且文件 1000 条、最旧被淘汰；损坏 JSON 先 `readDdlEntries` 返回 `[]` 再写入时旧文件改名 `.bak`；未知字段写入后读出保真。
- [ ] **Step 2: 跑测试确认失败** — `cd plugin && npx vitest run test/ddl.test.ts`，预期 FAIL（模块不存在）。
- [ ] **Step 3: 实现 `plugin/src/services/ddl.ts`** 全部签名；`readDdlEntries`/`appendDdlEntry` 照 `insights.ts` 的 read/写前备份/原子写纪律。
- [ ] **Step 4: 跑测试确认通过** — 同 Step 2 命令，预期全 PASS；再跑 `npx tsc --noEmit` 无错。
- [ ] **Step 5: 提交** — `git add plugin/src/services/ddl.ts plugin/test/ddl.test.ts && git commit -m "feat(plugin): DDL 审计服务（检测正则/密码遮蔽/容量淘汰）"`

### Task 2: 插件钩子接线 + ddl.list RPC

**Files:**
- Modify: `plugin/src/index.ts`（setup 内加钩子）、`plugin/src/rpc.ts`（Amui 定义加方法）、`plugin/src/handlers.ts`（接线 + HandlerDeps 加 `ddlPath?: string`）
- Test: `plugin/test/ddl.test.ts`（追加 RPC/handler 断言）

**Interfaces:**
- Consumes: Task 1 全部导出；`HandlerDeps`（handlers.ts 现有工厂）。
- Produces: RPC `ddl.list`，input `{ limit?: number; agent?: string }`，output `{ version: 1; entries: DdlEntry[] }`（createdAt 倒序；limit 默认 50；agent 精确匹配过滤）。

- [ ] **Step 1: 追加失败测试** — `ddl.test.ts` 增：`createHandlers({ configHome, ddlPath })` 后调 `handlers["ddl.list"]({ limit: 2 })` 返回倒序前 2 条；`{ agent: 'db_admin' }` 过滤生效。
- [ ] **Step 2: 跑测试确认失败** — 预期 FAIL（无 ddl.list）。
- [ ] **Step 3: 实现** — rpc.ts 照 `insight.list` 的写法加 `ddl.list` 定义；handlers.ts 接线。index.ts setup 内加（在 rpc.register 之前或之后均可）：

```typescript
await ctx.tool.hook("execute.after", async (hook) => {
  try {
    if (!["bash", "shell", "Bash", "Shell"].includes(hook.tool)) return
    const command = typeof (hook.input as { command?: unknown })?.command === "string"
      ? (hook.input as { command: string }).command : ""
    const matched = matchDdlKeywords(command)
    if (matched.length === 0) return
    await appendDdlEntry(ddlPath, {
      sessionID: hook.sessionID, agent: hook.agent, tool: hook.tool,
      command, matched, status: hook.status, directory: ctx.location.directory,
    })
  } catch (e) { console.warn("[amui] DDL 审计记录失败", e) }
})
```

注意：`hook.input` 类型为 unknown，字段名 `command` 以防御式取值（上方代码即定案）；`hook.agent` 是 Agent.ID（string 品牌类型），存盘前 `String()` 归一。
- [ ] **Step 4: 跑测试 + tsc 全绿**；手工冒烟：`curl -su opencode:$PW -X POST "http://127.0.0.1:$PORT/api/rpc/amui/ddl.list" -H 'Content-Type: application/json' -d '{"jsonrpc":"2.0","id":1,"method":"ddl.list","input":{}}'` 返回 `{"version":1,"entries":[]}`（端口与密码从 serve.mjs 进程环境取，照 `~/.config/opencode/amui/insight.sh` 的发现方式；插件热载需重启 opencode-server 时**先报告队长，不得自行重启**）。
- [ ] **Step 5: 提交** — `git commit -m "feat(plugin): 工具钩子拦截 DDL 并落审计 + ddl.list RPC"`

### Task 3: db_admin 纪律条款（队长亲自改，一次编辑）

**Files:** Modify: `~/.config/opencode/agents/db_admin.md`（工作规则第 6 条后追加）

- [ ] **Step 1: 追加第 7 条**：「7. DDL 变更（CREATE/ALTER/DROP/TRUNCATE/RENAME）由系统自动记录审计，无需手动上报；回传结果必须完整给出执行的 DDL 语句、目标库表与影响行数，禁止省略或摘要带过。」
- [ ] **Step 2: 核对** — 重读文件确认序号连续、无重复条款。
- [ ] **Step 3: 提交说明** — 该文件在 opencode 配置目录（非本仓库），不进 git；改动记录到工作日记。

### Task 4: 前端 ddlList 门面 + DdlAuditCard + Dashboard 挂载

**Files:**
- Modify: `src/api/client.js`（getAmuiRpc 内加一行）
- Create: `src/components/dashboard/DdlAuditCard.vue`
- Modify: `src/components/dashboard/Dashboard.vue`（side-col 挂载 + 刷新接入）
- Test: Create `scripts/verify-ddlaudit-sfc.mjs`

**Interfaces:**
- Consumes: Task 2 的 `ddl.list` RPC；client.js 既有 `taskboardList()`；`useOpenCodeStore` 的会话列表（与 BriefingCard 同源，含 `parentID`）。
- Produces: `DdlAuditCard.vue` `defineExpose({ refresh })`；导出纯函数 `resolveTaskTitle(entry, cards, sessions)` 供校验脚本测试：

```typescript
// entry: DdlEntry 形态 { sessionID }; cards: taskboardList().cards（含 sessions[]）; sessions: store 会话列表（含 id/parentID）
// 返回 { title: string, indirect: boolean }：直接命中 sessionID → indirect=false；
// 经 parentID 命中 → indirect=true；均未命中 → { title: '未关联任务', indirect: false }
export function resolveTaskTitle(entry, cards, sessions)
```

- [ ] **Step 1: 写失败测试 `scripts/verify-ddlaudit-sfc.mjs`**（照 `verify-briefing-sfc.mjs` 模式）断言：① `resolveTaskTitle` 三分支（直接命中 / parentID 间接命中 / 未关联文案「未关联任务」）；② compileScript/compileTemplate 零错误；③ `defineExpose({ refresh })`；④ 模板含 `el-drawer`、`el-empty`、`el-alert`、`v-loading`；⑤ props 全有 default；⑥ Dashboard.vue 模板含 `DdlAuditCard` 且 import 路径正确；⑦ 负向自检（模板不含假关键字）。
- [ ] **Step 2: 跑脚本确认失败** — `node scripts/verify-ddlaudit-sfc.mjs` 预期 FAIL。
- [ ] **Step 3: 实现** — client.js 加 `ddlList: (input = {}) => amuiCall('ddl.list', input),`（注释照既有风格）。DdlAuditCard：卡头（`🗄️ db_admin DDL 审计` + 今日 N 徽章 tone=success + 全部 N muted + 刷新按钮）、最近 5 条（状态点绿/红 + statement 摘要取 command 首个命中语句片段截断约 60 字符 + `resolveTaskTitle(...).title` + 相对时间）、点击行开 el-drawer 展示完整 command（等宽可复制）/matched/status/执行者/时间/sessionID/任务标题；三分支齐备；`refresh()` 幂等可重入。Dashboard.vue：side-col 内 TaskTimeline 之后挂 `<DdlAuditCard ref="ddlAuditRef" />`，统一刷新回调里加 `ddlAuditRef.value?.refresh()`（照 briefingCardRef 模式，注释同步更新）。
- [ ] **Step 4: 跑脚本确认全 PASS**；另跑既有 `node scripts/verify-dashboard-sfc.mjs` 确认无回归。
- [ ] **Step 5: 提交** — `git commit -m "feat(ui): 首页 DDL 审计卡（任务关联反查/抽屉详情/三分支）"`

### Task 5: BriefingCard 紧凑化 + 状态灯

**Files:**
- Modify: `src/components/workbench/BriefingCard.vue`
- Test: Modify `scripts/verify-briefing-sfc.mjs`（追加断言，不删既有断言中仍成立的项）

**Interfaces:**
- Consumes: 组件既有 `aggregateByAgent`（不动其签名）；会话对象 `time.updated`（毫秒）。
- Produces: 导出纯函数供校验脚本与未来复用：

```typescript
// 该员工全部会话最新 time.updated 距 now 不足 thresholdMs（默认 90_000）→ true（工作中）
export function isWorkingAgent(sessions, now = Date.now(), thresholdMs = 90_000)
```

- [ ] **Step 1: 追加失败测试** — verify-briefing-sfc.mjs 增：① `isWorkingAgent([{ time: { updated: now - 10_000 } }])` → true；`updated: now - 120_000` → false；空数组 → false；自定义 thresholdMs 生效；② 模板含 `el-drawer` 与状态灯 class（`status-dot` / `working` / `idle`）；③ compileScript/compileTemplate 零错误。
- [ ] **Step 2: 跑脚本确认失败**。
- [ ] **Step 3: 实现** — `expandedAgent` 改名 `drawerAgent`，点击小卡开 el-drawer（原 task-list 明细整体迁入，保留时间/标题/outcome/model 字段）；agent-section 行式改横向 flex wrap 小卡（约 150×64px：AvatarIcon 32 + 状态灯 8px + 名字 + 任务数 + 失败红徽章）；状态灯 `isWorkingAgent(g.sessions)` → `.status-dot.working`（绿色 + `animation: pulse 2s infinite` 呼吸）否则 `.status-dot.idle`（灰）；stats-row 保留但收窄；CSS 照卡片既有色板变量，不引入新依赖。注释同步更新（描述紧凑化与状态灯判定）。
- [ ] **Step 4: 跑 `node scripts/verify-briefing-sfc.mjs` 全 PASS**；再跑 `node scripts/verify-workbench-sfc.mjs` 确认工作台无回归。
- [ ] **Step 5: 提交** — `git commit -m "feat(ui): 员工简报紧凑化（横向小工位卡/工作空闲状态灯/明细抽屉）"`

### Task 6: 端到端验证与终审

**Files:** 无新代码；产出验证报告。

**Interfaces:**
- Consumes: Task 1-5 全部交付物。

- [ ] **Step 1: 全量回归** — `cd plugin && npx vitest run && npx tsc --noEmit` 全绿；`node scripts/verify-ddlaudit-sfc.mjs && node scripts/verify-briefing-sfc.mjs && node scripts/verify-dashboard-sfc.mjs && node scripts/verify-workbench-sfc.mjs` 全 PASS。
- [ ] **Step 2: 钩子真实链路**（队长执行）— 主会话派 db_admin 在 hk_otc 测试库执行 `CREATE TEMPORARY TABLE amui_ddl_audit_probe (id INT)`（临时表连接断开自动消失，无副作用）→ `ddl.list` 应新增一条 completed 记录、密码无泄漏、sessionID 为 db_admin 子会话。
- [ ] **Step 3: 前端展示核对** — 首页右栏出现 DDL 审计卡且新记录可见；简报为横向小卡且状态灯正确（有活跃会话的 agent 绿灯呼吸）。
- [ ] **Step 4: 终审报告** — 带证据（命令输出、截图描述）汇报；发现问题回派对应任务修复后复验。
