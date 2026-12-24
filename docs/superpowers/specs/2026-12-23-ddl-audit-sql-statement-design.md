> 需求编号：REQ-2026-12-23-DDL-01
> 规格编号：SPEC-2026-12-23-DDL-01
> 版本：v1.0
> 日期：2026-12-23
> covers：DDL 审计扩展 DML 关键词、新增 sqlStatements 提取落盘、首页与工作台 DDL 列表展示真实 SQL 语句

# DDL 审计记录 SQL 语句并覆盖 DML（DDL-01）

## 背景与目标

用户指出两处问题：DDL 审计列表把整条 shell 命令片段当语句展示，读不出实际执行了哪些 SQL；且 `ddl.json` 12 条历史记录里没有任何增删改数据语句，因为匹配正则只认 DDL 动词、不认 DML。

目标：扩展审计关键词覆盖 DML（`INSERT INTO` / `REPLACE INTO` / `DELETE FROM` / `UPDATE ... SET`）；落盘时从 shell 命令提取真正执行的 SQL 语句到 `sqlStatements`；首页 `DdlAuditCard` 与工作台 `TaskDdlPanel` 优先展示 SQL 语句，旧条目由前端同口径兜底提取，文件检索命中（grep/sed）明确标注「未执行 SQL」。

## 接口规格

不新增 RPC 方法与 HTTP 接口，沿用既有 `ddl.list`（`src/components/dashboard/DdlAuditCard.vue` 与 `TaskDdlPanel.vue` 共用）：

- 请求：`rpc.ddlList({ agent?: string, limit?: number })`，前端分别传 `{ limit: 100 }`（首页）与 `{ agent: 'db_admin', limit: 100 }`（工作台）。
- 响应：`{ version: 1, entries: DdlEntry[] }`，`createdAt` 倒序。
- `DdlEntry` 新增字段：`sqlStatements: string[]`，从命令提取出的可执行 SQL 语句（按命令出现顺序、语句分隔符拆条、去重）；旧条目缺省为空数组时由前端从 `command` 兜底提取。
- 插件钩子 `plugin/src/index.ts` 的 `execute.after` 仍只拦 `bash/shell/Bash/Shell` 四类工具，`matchDdlKeywords(command)` 命中即调 `appendDdlEntry`。

## 字段校验规则

- `matchDdlKeywords(command)`：DDL 规则沿用 `\b(CREATE|ALTER|DROP|TRUNCATE|RENAME)\s+(TABLE|INDEX|DATABASE|SCHEMA|VIEW|USER|FUNCTION|PROCEDURE|TRIGGER)\b`；新增 `DML_KEYWORD_RULES`：
  - `INSERT\s+(LOW_PRIORITY|DELAYED|HIGH_PRIORITY|IGNORE)*\s*INTO` → `INSERT INTO`
  - `REPLACE\s+(LOW_PRIORITY|DELAYED)*\s*INTO` → `REPLACE INTO`
  - `DELETE\s+(LOW_PRIORITY|QUICK|IGNORE)*\s*FROM` → `DELETE FROM`
  - `UPDATE\s+[^\n;]{1,120}?\bSET\b` → `UPDATE SET`
  - 大小写不敏感；命中项按在命令中的出现位置混合排序；空命令或非字符串返回空数组。
- `extractSqlStatements(command)`（插件侧）与 `extractSqlStatementsFromCommand(command)`（前端纯函数同口径）：
  - 仅当命令含数据库执行入口（`hk_otc.py`、`mysql`/`mariadb`/`psql`/`sqlite3` 独立命令词、`.execute(`）才提取，否则返回空数组（grep/sed 等文件检索不产出 SQL）。
  - 提取来源：`-q` / `--query` / `-e` / `--execute` 内联引号参数、`.execute("...")` / `.execute('...')` 引号参数、`ddl/sql/query/stmt/statement = "..."` 引号赋值；支持单引号、双引号、反引号，按引号类型回配对，支持 `\"` 类转义还原。
  - 按分号拆分语句（引号内分号不拆），压缩空白、去重；丢弃不以 `SELECT|SHOW|DESC|DESCRIBE|EXPLAIN|INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|TRUNCATE|RENAME|MERGE|WITH|CALL|SET|GRANT|REVOKE` 开头的片段。
  - 候选按在命令中的出现位置排序，展示顺序与执行顺序一致。
- `normalizeDdlEntry(raw)`：`sqlStatements` 仅保留非空字符串项，缺失或非数组回落 `[]`；未知字段继续按原逻辑保真。
- 前端纯函数（`DdlAuditCard.vue` 非 setup 块导出，零依赖）：
  - `ddlSqlStatements(entry)`：`entry.sqlStatements` 非空优先返回，否则用 `extractSqlStatementsFromCommand(entry.command)` 兜底。
  - `ddlDisplaySummary(entry)`：有 SQL 展示首条（超 80 字符截断，多条附「共 N 条」）；无 SQL 回退 `firstMatchSnippet(entry.command, entry.matched)`。
  - `firstMatchSnippet(command, matched)`：既有口径保持不变。

## 落库期望

- 存储文件仍为 `~/.config/opencode/amui/ddl/ddl.json`，`version` 固定 `1`，`entries` 追加 `sqlStatements` 字段，向后兼容旧文件（缺字段归一为 `[]`，读-改-写不剥离未知字段）。
- 写入前先对完整命令做密码遮蔽（`-p密码` / `--password=密码` / `MYSQL_PWD=密码` 遮成 `***`），再截断至 `COMMAND_MAX_LENGTH = 2000` 字符存 `command`；`sqlStatements` 从遮蔽后的完整命令提取，单条 SQL 不再二次截断（由正常语句长度约束）。
- 条目超 `MAX_ENTRIES = 1000` 按 `createdAt` 最旧 FIFO 淘汰；损坏文件写前留 `ddl.json.bak-<时间戳>` 备份后原子替换。
- 钩子任何异常只 `console.warn` 吞掉，不影响工具调用本身。

## 数据库设计

本需求不涉及数据库表结构变更，不新增、不修改业务库表。审计数据保存在本机 JSON 文件，字段契约如下：

```mermaid
erDiagram
  DDL_FILE ||--o{ DDL_ENTRY : entries
  DDL_FILE {
    number version "固定 1"
  }
  DDL_ENTRY {
    string id "uuid v4"
    string sessionID "来源会话"
    string agent "执行者"
    string tool "工具名 bash/shell"
    string command "已遮蔽密码并截断至 2000 字符的原始命令"
    string_array matched "命中的 DDL/DML 关键词"
    string_array sqlStatements "从命令提取的可执行 SQL 语句"
    string status "completed | error"
    string directory "工作目录"
    number createdAt "毫秒时间戳"
  }
```

## 展示规格

- 首页 `DdlAuditCard.vue`：列表行主文本用 `ddlDisplaySummary(e)`；无 SQL 的条目在元信息行显示「未执行 SQL」标记；抽屉新增「SQL 语句」块逐条展示并支持复制 SQL（无 SQL 时提示「未执行 SQL（文件检索 / 文案命中，仅留档原始命令）」），原「完整命令」改名「原始命令」保留复制。
- 工作台 `TaskDdlPanel.vue`：工具栏计数口径改为「N 条审计记录」；列表行用 `ddlDisplaySummary(e)` 并标注「未执行 SQL」；展开行展示「SQL 语句（从命令提取）」与「原始命令（已做密码遮蔽）」两块，分别提供复制 SQL 与复制原始命令。
- 既有 12 条历史记录无需迁移：前端兜底提取后 4 条真实执行过 SQL 的记录（`hk_otc.py -q`）可展示 `SELECT` / `SHOW CREATE TABLE` 语句，其余 grep/sed/文案命中标注「未执行 SQL」。

## 验证口径

- 插件单测：`cd plugin && npx vitest run`（覆盖 DML 关键词、SQL 提取顺序、落盘 `sqlStatements`、归一与旧数据兼容）。
- 前端断言：`node scripts/verify-ddlaudit-sfc.mjs`、`node scripts/verify-session-graph-sfc.mjs`（SQL 提取纯函数行为与模板展示断言）。
- 构建校验：`npm run build`；插件类型检查：`cd plugin && npm run typecheck`。
