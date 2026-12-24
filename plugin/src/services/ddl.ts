import { copyFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import nodeFs from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { randomUUID } from "node:crypto"
import { atomicWrite } from "./files.ts"

/**
 * 数据库操作审计条目：db_admin 等数据类 agent 执行 DDL / DML 时留档一条。
 * 存储于 amui 插件私有目录（~/.config/opencode/amui/ddl/ddl.json），
 * 不与其他进程共写，沿用 insights 的磁盘纪律（磁盘无小事）：
 * 严格解析 / 宽容归一 / 损坏留 .bak / 原子写。
 */
export interface DdlEntry {
  id: string
  sessionID: string
  agent: string
  tool: string
  command: string // 已遮蔽密码，截断 COMMAND_MAX_LENGTH 字符
  matched: string[] // 命中的 DDL / DML 关键词大写形态，如 ["ALTER TABLE"] / ["INSERT INTO"]
  sqlStatements: string[] // 从命令中提取出的可执行 SQL 语句（旧条目缺省为空数组，前端按 command 兜底提取）
  status: "completed" | "error"
  directory: string
  createdAt: number // 毫秒时间戳
}
/** ddl.json 文件结构（version 固定 1） */
export interface DdlFile {
  version: 1
  entries: DdlEntry[]
}
/** 单条命令最大字符数（遮蔽后截断，防超长命令撑爆审计文件） */
export const COMMAND_MAX_LENGTH = 2000
/** 条目容量上限（超出按 createdAt FIFO 淘汰最旧） */
export const MAX_ENTRIES = 1000
/**
 * DDL 语句检测正则：「动词 + 对象」全词匹配，大小写不敏感。
 * 不做 SQL 语法分析，注释里的 DDL 同样命中（宽松审计原则：宁可多记不可漏记）。
 */
export const DDL_PATTERN: RegExp =
  /\b(CREATE|ALTER|DROP|TRUNCATE|RENAME)\s+(TABLE|INDEX|DATABASE|SCHEMA|VIEW|USER|FUNCTION|PROCEDURE|TRIGGER)\b/gi

/**
 * DML（增删改数据）关键词规则：INSERT / REPLACE / DELETE / UPDATE，
 * 大小写不敏感，宽松审计原则（注释、脚本文本里的 DML 同样命中）；
 * UPDATE 要求同一语句内出现 SET，降低单词误报。
 */
export const DML_KEYWORD_RULES: Array<{ re: RegExp; label: string }> = [
  { re: /\bINSERT\s+(?:(?:LOW_PRIORITY|DELAYED|HIGH_PRIORITY|IGNORE)\s+)*INTO\b/gi, label: "INSERT INTO" },
  { re: /\bREPLACE\s+(?:(?:LOW_PRIORITY|DELAYED)\s+)*INTO\b/gi, label: "REPLACE INTO" },
  { re: /\bDELETE\s+(?:(?:LOW_PRIORITY|QUICK|IGNORE)\s+)*FROM\b/gi, label: "DELETE FROM" },
  { re: /\bUPDATE\s+[^\n;]{1,120}?\bSET\b/gi, label: "UPDATE SET" },
]

/** 默认存储路径：amui 插件私有目录（写入必须原子替换 + 损坏备份） */
export function defaultDdlPath(): string {
  return nodePath.join(nodeOs.homedir(), ".config", "opencode", "amui", "ddl", "ddl.json")
}

/**
 * 检测命令中的 DDL 关键词，返回命中的「动词 + 对象」大写形态数组
 * （如 ["ALTER TABLE"]），按出现顺序排列；未命中返回 []。
 * 每次调用新建正则实例，避免模块级 g 标志正则的 lastIndex 共享状态问题。
 */
export function matchDdlKeywords(command: string): string[] {
  if (typeof command !== "string" || command === "") return []
  const hits: Array<{ index: number; label: string }> = []
  const ddlMatcher = new RegExp(DDL_PATTERN.source, DDL_PATTERN.flags)
  let ddlHit: RegExpExecArray | null
  while ((ddlHit = ddlMatcher.exec(command)) !== null) {
    hits.push({
      index: ddlHit.index,
      label: ddlHit[0].replace(/\s+/g, " ").trim().toUpperCase(),
    })
  }
  for (const rule of DML_KEYWORD_RULES) {
    const matcher = new RegExp(rule.re.source, rule.re.flags)
    let hit: RegExpExecArray | null
    while ((hit = matcher.exec(command)) !== null) {
      hits.push({ index: hit.index, label: rule.label })
    }
  }
  hits.sort((a, b) => a.index - b.index)
  return hits.map((h) => h.label)
}

/** SQL 语句起始关键字：只识别常见可执行 SQL（查询 / 表结构 / 数据变更） */
const SQL_STATEMENT_START =
  /^(SELECT|SHOW|DESC|DESCRIBE|EXPLAIN|INSERT|UPDATE|DELETE|REPLACE|CREATE|ALTER|DROP|TRUNCATE|RENAME|MERGE|WITH|CALL|SET|GRANT|REVOKE)\b/i

/** 命令包含数据库执行入口（避免把 grep/sed/awk 搜索词误当执行过的 SQL） */
const DB_EXEC_HINT = /(hk_otc\.py|(?:^|[^\w])(?:mysql|mariadb|psql|sqlite3)(?:$|[^\w])|\.execute\s*\()/i

/** 引号内的转义还原：\" -> "、\\ -> \ */
function unescapeQuotedSql(raw: string): string {
  return raw.replace(/\\(["'`\\])/g, "$1")
}

/** 按分号拆分 SQL 语句（忽略引号内的分号），每条压缩空白并去重 */
function splitSqlStatements(text: string): string[] {
  const out: string[] = []
  let buf = ""
  let quote = ""
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quote) {
      buf += ch
      if (ch === "\\" && i + 1 < text.length) {
        buf += text[++i]
        continue
      }
      if (ch === quote) quote = ""
      continue
    }
    if (ch === "'" || ch === '"' || ch === "`") {
      quote = ch
      buf += ch
      continue
    }
    if (ch === ";") {
      const stmt = buf.replace(/\s+/g, " ").trim()
      if (stmt) out.push(stmt)
      buf = ""
      continue
    }
    buf += ch
  }
  const last = buf.replace(/\s+/g, " ").trim()
  if (last) out.push(last)
  return out
}

/**
 * 从 shell 命令文本中提取实际执行的 SQL 语句（按出现顺序去重）：
 * 识别 hk_otc.py / mysql / psql 的 -q / --query / -e / --execute 内联参数、
 * python .execute(...) 调用与 ddl/sql 变量赋值；grep/sed 等纯文件检索命令返回空数组。
 * 不做完整 shell 解析，只覆盖项目常见用法（宽松审计原则）。
 */
export function extractSqlStatements(command: string): string[] {
  const src = typeof command === "string" ? command : ""
  if (!src.trim() || !DB_EXEC_HINT.test(src)) return []
  const candidates: Array<{ index: number; raw: string }> = []
  const pushQuoteArg = (raw: string | undefined, index: number) => {
    if (typeof raw === "string" && raw.trim()) candidates.push({ index, raw })
  }
  // 引号组：支持单引号 / 双引号 / 反引号，内容允许嵌套其他引号，按引号类型回配对
  const quoted = `(["'\x60])((?:\\\\[\\s\\S]|[^\\\\])*?)\\1`
  // 1) 命令行内联 SQL：-q "..." / --query "..." / -e "..." / --execute="..."
  const argRe = new RegExp(`(?:^|\\s)(?:-q|--query|-e|--execute)(?:=|\\s+)${quoted}`, "gi")
  let m: RegExpExecArray | null
  while ((m = argRe.exec(src)) !== null) pushQuoteArg(unescapeQuotedSql(m[2] ?? ""), m.index)
  // 2) python .execute("...") / .execute('...')
  const execRe = new RegExp(`\\.execute\\s*\\(\\s*${quoted}`, "gi")
  while ((m = execRe.exec(src)) !== null) pushQuoteArg(unescapeQuotedSql(m[2] ?? ""), m.index)
  // 3) ddl/sql 变量赋值：ddl = 'CREATE TEMPORARY TABLE ...'
  const assignRe = new RegExp(`\\b(?:ddl|sql|query|stmt|statement)\\s*=\\s*${quoted}`, "gi")
  while ((m = assignRe.exec(src)) !== null) pushQuoteArg(unescapeQuotedSql(m[2] ?? ""), m.index)
  // 按在命令中的出现顺序排列，保证多语句展示顺序与执行顺序一致
  candidates.sort((a, b) => a.index - b.index)

  const seen = new Set<string>()
  const statements: string[] = []
  for (const { raw } of candidates) {
    for (const stmt of splitSqlStatements(raw)) {
      if (!SQL_STATEMENT_START.test(stmt)) continue
      if (seen.has(stmt)) continue
      seen.add(stmt)
      statements.push(stmt)
    }
  }
  return statements
}

/** 密码遮蔽三形态及替换目标：环境变量前缀 / 长选项 / 短选项紧贴密码，统一遮成 *** */
const PASSWORD_PATTERNS: Array<[RegExp, string]> = [
  [/MYSQL_PWD=\S+/g, "MYSQL_PWD=***"],
  [/--password=\S+/g, "--password=***"],
  // 短选项形态：-p 必须紧跟非空白密码；负向后顾排除前面是 - 的情况（--password 长选项），
  // 负向前瞻排除 -p 后紧跟 - 的情况，两个方向都不误伤长选项
  [/(?<!-)-p(?!-)\S+/g, "-p***"],
]

/**
 * 遮蔽命令中的数据库密码（三形态：-p密码 / --password=密码 / MYSQL_PWD=密码），
 * 防止明文密码落入审计文件；无密码命中原样返回。
 */
export function maskDbPassword(command: string): string {
  if (typeof command !== "string") return command
  let masked = command
  for (const [pattern, replacement] of PASSWORD_PATTERNS) {
    masked = masked.replace(pattern, replacement)
  }
  return masked
}

/**
 * 解析 ddl.json 原文为结构化数据（严格版）。
 * 非法 JSON、顶层非对象、version !== 1、entries 不是数组都抛错——
 * readDdlEntries 在外层 catch 后按空态处理，写路径用同一解析判断「原文件是否损坏」
 * 来决定写前是否留备份。未知 version 视为损坏，防止未来格式被本插件静默清空重写。
 */
export function parseDdlFile(raw: string): DdlFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error("ddl.json 不是合法 JSON")
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("ddl.json 顶层必须是 JSON 对象")
  }
  const obj = parsed as Record<string, unknown>
  if (obj.version !== 1) {
    throw new Error(`ddl.json version 必须为 1（实际 ${JSON.stringify(obj.version)}）`)
  }
  if (!Array.isArray(obj.entries)) {
    throw new Error("ddl.json entries 必须是数组")
  }
  return { version: 1, entries: obj.entries.map(normalizeDdlEntry) }
}

/**
 * 条目字段宽容归一：agent 与本插件先后写入同一文件，字段残缺时补默认值
 * 而不是抛错（审计读取不因脏数据炸掉）；id 补为空串。关键约束：展开保留
 * raw 上的全部未知字段——agent 可能写入本插件 schema 之外的键（扩展元数据等），
 * 读-改-写回链路必须原样保真，绝不能剥离，否则一次追加就会静默毁掉既有附加信息。
 * schema 字段的容错值仅覆盖残缺场景，不覆盖既有合法值；matched 中的非字符串项
 * 按残缺剔除；status 仅显式 "error" 才归 error，其余（缺省/非法）一律归 "completed"。
 */
export function normalizeDdlEntry(raw: unknown): DdlEntry {
  const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0)
  const matched = Array.isArray(obj.matched)
    ? obj.matched.filter((m): m is string => typeof m === "string")
    : []
  const sqlStatements = Array.isArray(obj.sqlStatements)
    ? obj.sqlStatements.filter((s): s is string => typeof s === "string" && s.trim() !== "")
    : []
  return {
    ...obj,
    id: typeof obj.id === "string" ? obj.id : "",
    sessionID: typeof obj.sessionID === "string" ? obj.sessionID : "",
    agent: typeof obj.agent === "string" ? obj.agent : "",
    tool: typeof obj.tool === "string" ? obj.tool : "",
    command: typeof obj.command === "string" ? obj.command : "",
    matched,
    sqlStatements,
    status: obj.status === "error" ? "error" : "completed",
    directory: typeof obj.directory === "string" ? obj.directory : "",
    createdAt: num(obj.createdAt),
  } as DdlEntry
}

/**
 * 读 ddl.json（容错版）：文件缺失或损坏一律返回空数组，
 * 绝不抛错也绝不写回——损坏原文件在写路径才处理（写前先留备份再覆盖）。
 */
export async function readDdlEntries(ddlPath: string): Promise<DdlEntry[]> {
  if (!existsSync(ddlPath)) return []
  try {
    return (await parseDdlFile(await nodeFs.promises.readFile(ddlPath, "utf8"))).entries
  } catch {
    return []
  }
}

/**
 * 损坏检测：当前文件存在且 parseDdlFile 失败时返回 true（写路径据此留备份）。
 * 文件缺失或完好返回 false。
 */
async function isCorruptOnDisk(ddlPath: string): Promise<boolean> {
  if (!existsSync(ddlPath)) return false
  try {
    parseDdlFile(await nodeFs.promises.readFile(ddlPath, "utf8"))
    return false
  } catch {
    return true
  }
}

/**
 * 落盘：损坏文件先复制 ddl.json.bak-<时间戳> 留底再覆盖（满足「绝不覆盖写回
 * 损坏前无备份的文件」）；完好或缺失文件直接写，不产生备份垃圾。
 * 原子替换走 atomicWrite（同目录 tmp + rename，写失败时原文件保持不动）。
 */
async function writeEntries(ddlPath: string, entries: DdlEntry[]): Promise<void> {
  if (await isCorruptOnDisk(ddlPath)) {
    await copyFile(ddlPath, `${ddlPath}.bak-${Date.now()}`)
  }
  const file: DdlFile = { version: 1, entries }
  await atomicWrite(ddlPath, JSON.stringify(file, null, 2) + "\n")
}

/**
 * 追加一条 DDL 审计记录：遮蔽密码 → 截断超长命令 → 读-改-写追加 →
 * 超 MAX_ENTRIES 按 createdAt FIFO 淘汰最旧 → 原子落盘。
 * pruned 返回本次淘汰的条数（容量未超时为 0）。
 * 备案：这仍是非事务的读改写，极端并发下可能丢并发方的更新，与 insights
 * 同等风险、同等接受（审计场景允许极小概率丢并发写，不允许半截文件）。
 */
export async function appendDdlEntry(
  ddlPath: string,
  input: {
    sessionID: string
    agent: string
    tool: string
    command: string
    matched: string[]
    sqlStatements?: string[]
    status: "completed" | "error"
    directory: string
  },
): Promise<{ ok: boolean; pruned: number }> {
  const maskedFull = maskDbPassword(typeof input.command === "string" ? input.command : "")
  const command = maskedFull.slice(0, COMMAND_MAX_LENGTH)
  const sqlStatements = Array.isArray(input.sqlStatements)
    ? input.sqlStatements.filter((s): s is string => typeof s === "string" && s.trim() !== "")
    : extractSqlStatements(maskedFull)
  const matched = Array.isArray(input.matched)
    ? input.matched.filter((m): m is string => typeof m === "string")
    : []
  const entries = await readDdlEntries(ddlPath)
  entries.push({
    id: randomUUID(),
    sessionID: typeof input.sessionID === "string" ? input.sessionID : "",
    agent: typeof input.agent === "string" ? input.agent : "",
    tool: typeof input.tool === "string" ? input.tool : "",
    command,
    matched,
    sqlStatements,
    status: input.status === "error" ? "error" : "completed",
    directory: typeof input.directory === "string" ? input.directory : "",
    createdAt: Date.now(),
  })
  let pruned = 0
  if (entries.length > MAX_ENTRIES) {
    entries.sort((a, b) => a.createdAt - b.createdAt)
    pruned = entries.length - MAX_ENTRIES
    entries.splice(0, pruned) // 排序后队首即 createdAt 最旧
  }
  await writeEntries(ddlPath, entries)
  return { ok: true, pruned }
}
