import { copyFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import nodeFs from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { randomUUID } from "node:crypto"
import { atomicWrite } from "./files.ts"

/**
 * DDL 审计条目：db_admin 等数据类 agent 执行 DDL 时留档一条。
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
  matched: string[] // 命中的 DDL 关键词大写形态，如 ["ALTER TABLE"]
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
  const matcher = new RegExp(DDL_PATTERN.source, DDL_PATTERN.flags)
  const hits = command.match(matcher) ?? []
  return hits.map((h) => h.replace(/\s+/g, " ").trim().toUpperCase())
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
  return {
    ...obj,
    id: typeof obj.id === "string" ? obj.id : "",
    sessionID: typeof obj.sessionID === "string" ? obj.sessionID : "",
    agent: typeof obj.agent === "string" ? obj.agent : "",
    tool: typeof obj.tool === "string" ? obj.tool : "",
    command: typeof obj.command === "string" ? obj.command : "",
    matched,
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
    status: "completed" | "error"
    directory: string
  },
): Promise<{ ok: boolean; pruned: number }> {
  const command = maskDbPassword(typeof input.command === "string" ? input.command : "").slice(
    0,
    COMMAND_MAX_LENGTH,
  )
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
