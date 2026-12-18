# DDL 审计记录 + 员工简报紧凑化 设计文档

- 日期：2026-12-16
- 作者：lizhengkai_skill（首席技术官）
- 状态：待用户批准
- 决策确认：用户已于 2026-12-16 选定三项方案（钩子自动+规则双保险 / 首页右栏新卡片 / 横向小工位卡）

## 一、背景与动机

1. db_admin 是全团队唯一被授权执行数据库操作的 agent，目前它的 DDL 操作（CREATE/ALTER/DROP 等）没有任何系统性留痕，只在会话回传里可见，事后无法审计、无法按任务追溯。
2. 用户要求：收集 db_admin 的所有 DDL 操作记录，且记录能对应上任务（任务卡）。
3. 首页与工作台的员工简报（BriefingCard）每个员工独占一行，6 名员工占约 400px 高度，太占地方；且看不出哪个 agent 正在工作、哪个空闲。

## 二、目标 / 非目标 / 反目标

### 目标
1. DDL 自动审计：插件钩子拦截工具调用，正则命中 DDL 关键字即落盘记录，agent 无法绕过。
2. 任务可追溯：每条记录带 sessionID，展示端通过 parentID 链上溯匹配任务卡标题。
3. 首页展示：Dashboard 右栏新增「DDL 审计」卡片，最近记录 + 今日计数，点击行看完整 SQL。
4. 简报紧凑化：员工简报改为横向小工位卡（一行 4-6 人），明细收进点击后的抽屉。
5. 状态标识：工作中（绿色呼吸灯）/ 空闲（灰色圆点）。

### 非目标（本期不做）
1. DDL 记录的编辑/删除 UI——审计数据不可篡改，清理只能手动删文件。
2. 事件流（event.subscribe）实时状态推送——第一版用 `time.updated` 距今阈值判定。
3. 非 bash 工具的 SQL 拦截（如 MCP mysql 工具）——本机无此配置，后续可扩展。
4. TaskBoard / TaskCard 存储结构变更。

### 反目标（绝不允许发生）
1. 钩子处理失败阻塞或报错工具调用——审计必须静默失败（console.warn + 继续）。
2. 数据库密码明文落盘——落盘前遮蔽 `-p密码`/`--password=密码`/`MYSQL_PWD=密码` 模式。
3. 破坏 insights.json / taskboard.json 现有数据。

## 三、方案对比与决策

### DDL 收集方式
| 方案 | 优点 | 缺点 | 结论 |
|------|------|------|------|
| A. 插件钩子自动拦截 | 必不漏记、天然带 sessionID/agent | 需改插件代码 | **采用（主通道）** |
| B. agent 规则手动上报 | 实现简单 | 靠自觉、必漏 | 仅作纪律条款辅助 |
| C. A+B 双保险 | 记录靠钩子、回传质量靠规则 | — | **用户已选定** |

### DDL 展示位置
首页右栏堆叠区（TaskTimeline 下方）新增卡片——与现有卡片视觉一致、不拉长首页。用户已选定。

### 简报紧凑化
横向小工位卡（头像+状态灯+名字+任务数，点击开抽屉看明细）。用户已选定。

## 四、详细设计

### 4.1 插件侧：DDL 审计服务（backend_dev 承接）

**新文件 `plugin/src/services/ddl.ts`**：

```typescript
/** DDL 审计条目 */
export interface DdlEntry {
  id: string                 // uuid v4
  sessionID: string          // 工具调用所在会话
  agent: string              // 执行者（db_admin 等）
  tool: string               // bash / shell / …
  command: string            // 命令原文，截断 2000 字符，密码先遮蔽
  matched: string[]          // 命中的 DDL 关键词（如 ["ALTER TABLE"]）
  status: "completed" | "error"
  directory: string          // 会话目录
  createdAt: number          // 毫秒时间戳
}
/** 文件结构，version 固定 1；存储 ~/.config/opencode/amui/ddl/ddl.json */
export interface DdlFile { version: 1; entries: DdlEntry[] }
```

磁盘纪律完全沿用 insights.ts：version 1 严格解析、字段宽容归一（展开保留未知字段）、损坏留 `.bak` 备份、`atomicWrite` 原子写。
**容量上限 1000 条**：超出时按 createdAt 淘汰最旧（审计长期累积的保护，CTO 裁决）。

**检测逻辑（导出纯函数便于单测）**：

```typescript
/** DDL 关键词正则：大小写不敏感，词边界防误伤 */
export const DDL_PATTERN =
  /\b(CREATE|ALTER|DROP|TRUNCATE|RENAME)\s+(TABLE|INDEX|DATABASE|SCHEMA|VIEW|USER|FUNCTION|PROCEDURE|TRIGGER)\b/gi

/** 密码遮蔽：-p密码 / --password=密码 / MYSQL_PWD=密码 → 值替换为 *** */
export function maskDbPassword(command: string): string

/** 判定是否 DDL 命令：返回命中的关键词数组，空数组=未命中 */
export function matchDdlKeywords(command: string): string[]
```

审计宽松原则：只要正则命中即记录（宁多记不漏记），不做 mysql 上下文门条件；误报由展示端人工甄别，`matched` 字段辅助过滤。

**钩子接线（`plugin/src/index.ts` 的 setup 内）**：

```typescript
await ctx.tool.hook("execute.after", async (input) => {
  try {
    // 只拦命令执行类工具；agent 不过滤——全量记录，展示端标注来源（越权执行也要抓）
    if (!["bash", "shell", "Bash", "Shell"].includes(input.tool)) return
    const command = typeof input.input?.command === "string" ? input.input.command : ""
    const matched = matchDdlKeywords(command)
    if (matched.length === 0) return
    // 落盘：静默失败，绝不抛出影响工具调用
    await appendDdlEntry({ ...摘要, status: input.status, configHome })
  } catch (e) { console.warn("[amui] DDL 审计记录失败", e) }
})
```

注意：`execute.after` 的 `input` 对象含 `input`（工具入参）与 `status`（completed/error）两键，实际字段名以 `@opencode/plugin@2.3.2` 的 `tool.d.ts` 为准（已实测确认存在），施工时先写一个临时打印钩子验证字段形态再定型代码。

**RPC（`plugin/src/rpc.ts` + `handlers.ts`）**：

```
ddl.list: { limit?: number, agent?: string } → { version: 1, entries: DdlEntry[] }
```
- entries 按 createdAt 倒序；limit 默认 50；agent 有值时精确过滤。
- 不提供 ddl.delete / ddl.save——审计数据只读（RPC 层面），前端无写入口。

**测试（`plugin/test/ddl.test.ts`）**：正则命中/不命中/多语句/大小写；密码遮蔽三种模式；文件损坏容错；容量淘汰最旧；RPC limit/agent 过滤。

### 4.2 agent 定义：db_admin.md 纪律条款（lizhengkai_skill 亲自改，1 行）

在工作规则末尾追加：

> 7. DDL 变更（CREATE/ALTER/DROP/TRUNCATE/RENAME）由系统自动记录审计，无需手动上报；回传结果必须完整给出执行的 DDL 语句、目标库表与影响行数，禁止省略或摘要带过。

### 4.3 任务关联链路（frontend_dev 承接，含验证点）

```mermaid
flowchart TD
    A[DDL 记录 sessionID=子会话] --> B{taskboard cards.sessions<br/>直接命中 sessionID?}
    B -->|是| C[显示任务卡标题]
    B -->|否| D[查 session 详情取 parentID]
    D --> E{cards.sessions 命中 parentID?}
    E -->|是| F[显示任务卡标题 + 子会话标注]
    E -->|否| G[显示 未关联任务]
```

**施工前验证点（必须先做）**：`GET /api/session/:id` 响应是否含 `parentID` 字段。已确认 session schema 定义有 parentID（`@opencode/schema/session.d.ts` 实测），但 API 响应形态需实测一次；若列表响应已带 parentID 则直接用 store 缓存，不再逐条请求。

### 4.4 前端：DDL 审计卡（frontend_dev 承接）

**新文件 `src/components/dashboard/DdlAuditCard.vue`**：
- 卡头：`🗄️ db_admin DDL 审计` + 今日 N 徽章（success 色）+ 全部 N（muted）+ 刷新按钮。
- 列表：最近 5 条——状态点（绿/红）+ statement 摘要（取 command 中首个命中语句片段，截断约 60 字符）+ 任务标题或「未关联任务」+ 相对时间。
- 点击行 → `el-drawer`：完整 command（等宽字体、可复制）、matched 关键词、status、执行者、时间、sessionID、关联任务标题。
- 三分支齐备：v-loading 加载 / el-empty 空态（文案「暂无 DDL 记录」）/ el-alert 错误态。
- 挂载：Dashboard.vue 右栏 side-col 内、TaskTimeline 之后；暴露 `refresh()` 并入 Dashboard 30s 统一刷新回调（照抄 briefingCardRef 模式）。

### 4.5 前端：简报紧凑化 + 状态灯（frontend_dev 承接）

**改造 `src/components/workbench/BriefingCard.vue`**（保留 aggregateByAgent 与统计行逻辑，替换渲染层）：
- agent-section 行式列表 → 横向 flex wrap 小工位卡（每张约 150×64px）：AvatarIcon(32) + 状态灯(8px) + 名字 + 任务数 + 失败徽章（红，有才显示）。
- 状态灯判定：该员工全部会话的 `max(time.updated)` 距今 < 90_000ms → 工作中（绿色圆点 + CSS `animation: pulse 2s infinite` 呼吸）；否则空闲（灰色圆点）。判定函数导出便于测试。
- 点击小卡 → `el-drawer`：迁移现有 task-list 会话明细（时间、标题、outcome、model）。
- 首页 Dashboard 与工作台 WorkbenchPage 共用本组件，两处自动同时生效，无需分别修改。
- 高度收益：6 员工从约 6×64px 行式 ≈ 384px 降到两行小卡 ≈ 150px，省约 60%。

## 五、验证与验收标准

1. 插件：`cd plugin && vitest run` 全绿 + `tsc --noEmit` 通过（含新 ddl.test.ts）。
2. 前端：所有改动组件过 compiler-sfc 编译校验（项目既有脚本）；DdlAuditCard 三分支与简报两态渲染正确。
3. 端到端：手动造一条含 `ALTER TABLE` 的 bash 工具调用（子代理模拟）→ ddl.json 新增记录且密码已遮蔽 → 首页卡片可见且能反查任务卡标题。
4. 回归：insights.json / taskboard.json 读写不受影响（既有测试全绿即为证）。

## 六、风险与开放问题

| 风险 | 应对 |
|------|------|
| execute.after 字段形态与预期不符 | 施工第一步先加临时日志钩子实测字段，再定型 |
| session.list 不带 parentID | 逐条 GET /api/session/:id 补查（仅展开抽屉时请求，量小） |
| 长命令执行期间 updated 不动被误判空闲 | 90s 阈值可接受；精确状态列为后续增强 |
| 误报（SELECT 字符串里含 DDL 文本） | 审计宽松原则接受，matched 字段辅助甄别 |

## 七、任务拆解（批准后执行）

| # | 任务 | 承接 | 依赖 |
|---|------|------|------|
| 1 | 插件 ddl.ts 服务 + 钩子接线 + RPC + 单测 | backend_dev | 验证钩子字段形态 |
| 2 | db_admin.md 纪律条款 | lizhengkai_skill | 无 |
| 3 | session parentID 验证 | frontend_dev | 无（与 1 并行） |
| 4 | DdlAuditCard.vue + Dashboard 挂载 | frontend_dev | 1、3 |
| 5 | BriefingCard 紧凑化 + 状态灯 | frontend_dev | 3（updated 字段已有，可并行） |
| 6 | 端到端验证 + 汇总 | penetration_test + lizhengkai_skill | 1-5 |
