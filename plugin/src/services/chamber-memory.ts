import { copyFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import nodeFs from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { randomUUID } from "node:crypto"
import { atomicWrite } from "./files.ts"

/**
 * OpenChamber 记忆条目：与 OpenChamber memory 工具共用 ~/.config/openchamber/memory.json。
 * 当前文件的 entries 为空数组，日期字段按本插件约定落地：createdAt / updatedAt（epoch ms）。
 * type / scope 的枚举与 OpenChamber memory 工具文档语义一致。
 * 备案：若 OpenChamber 未来自带 memory HTTP 端点（2.3.2 尚无），应迁移走官方通道。
 */
export interface MemoryEntry {
  memoryId: string
  title: string
  body: string
  type: string
  scope: string
  createdAt: number
  updatedAt: number
}

/** memory.json 文件结构（version 固定 1） */
export interface MemoryFile {
  version: 1
  entries: MemoryEntry[]
}

/** type 枚举白名单（与 OpenChamber memory 工具语义一致） */
const MEMORY_TYPES = ["fact", "preference", "reference"] as const

/** scope 枚举白名单（与 OpenChamber memory 工具语义一致） */
const MEMORY_SCOPES = ["global", "project"] as const

/** 默认存储路径：OpenChamber 记忆文件（活文件，写路径必须原子替换 + 损坏备份） */
export function defaultMemoryPath(): string {
  return nodePath.join(nodeOs.homedir(), ".config", "openchamber", "memory.json")
}

/**
 * 解析 memory.json 原文为结构化数据（严格版）。
 * 非法 JSON、顶层非对象、version !== 1、entries 不是数组都抛错——
 * readMemoryFile 在外层 catch 后按空态处理，写路径用同一解析判断「原文件是否损坏」
 * 来决定写前是否留备份。未知 version 视为损坏，防止未来格式被本插件静默清空重写。
 */
export function parseMemoryFile(raw: string): MemoryFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error("memory.json 不是合法 JSON")
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("memory.json 顶层必须是 JSON 对象")
  }
  const obj = parsed as Record<string, unknown>
  if (obj.version !== 1) {
    throw new Error(`memory.json version 必须为 1（实际 ${JSON.stringify(obj.version)}）`)
  }
  if (!Array.isArray(obj.entries)) {
    throw new Error("memory.json entries 必须是数组")
  }
  return { version: 1, entries: obj.entries.map(normalizeEntry) }
}

/**
 * 条目字段宽容归一：OpenChamber 进程与本插件共写同一文件，字段残缺时补默认值
 * 而不是抛错（list 不因此炸页）；memoryId 补为空串，前端对空 id 条目禁用编辑/删除。
 * 关键约束：展开保留 raw 上的全部未知字段——OpenChamber 可能写入本插件 schema 之外
 * 的键（自有日期名、扩展元数据等），读-改-写回链路必须原样保真，绝不能剥离，
 * 否则一次页面编辑就会静默毁掉 AI 会话写入的记忆数据。schema 字段的容错值
 * 仅覆盖残缺场景，不覆盖既有合法值。
 */
function normalizeEntry(raw: unknown): MemoryEntry {
  const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0)
  return {
    ...obj,
    memoryId: typeof obj.memoryId === "string" ? obj.memoryId : "",
    title: typeof obj.title === "string" ? obj.title : "",
    body: typeof obj.body === "string" ? obj.body : "",
    type: typeof obj.type === "string" && obj.type !== "" ? obj.type : "fact",
    scope: typeof obj.scope === "string" && obj.scope !== "" ? obj.scope : "global",
    createdAt: num(obj.createdAt),
    updatedAt: num(obj.updatedAt),
  } as MemoryEntry
}

/**
 * 读 memory.json（容错版）：文件缺失或损坏一律返回 { version: 1, entries: [] } 空态，
 * 绝不抛错也绝不写回——损坏原文件在写路径才处理（写前先留备份再覆盖）。
 */
export async function readMemoryFile(memoryPath: string): Promise<MemoryFile> {
  if (!existsSync(memoryPath)) return { version: 1, entries: [] }
  try {
    return parseMemoryFile(await nodeFs.promises.readFile(memoryPath, "utf8"))
  } catch {
    return { version: 1, entries: [] }
  }
}

/**
 * 列记忆条目：updatedAt 倒序；query 可选，对 title 与 body 做子串过滤
 * （区分大小写，与 notes.search 语义一致）；query 为空/缺省返回全量。
 */
export async function listMemory(memoryPath: string, query?: string): Promise<MemoryEntry[]> {
  const { entries } = await readMemoryFile(memoryPath)
  const keyword = typeof query === "string" ? query : ""
  const filtered = keyword
    ? entries.filter((e) => e.title.includes(keyword) || e.body.includes(keyword))
    : entries
  return [...filtered].sort((a, b) => b.updatedAt - a.updatedAt)
}

/** type 枚举校验：通过返回 true，失败抛错（错误信息带原值便于定位） */
export function assertMemoryType(type: string): boolean {
  if (typeof type !== "string" || !(MEMORY_TYPES as readonly string[]).includes(type)) {
    throw new Error(`记忆类型白名单外: ${JSON.stringify(type)}（仅允许 fact / preference / reference）`)
  }
  return true
}

/** scope 枚举校验：语义同 assertMemoryType */
export function assertMemoryScope(scope: string): boolean {
  if (typeof scope !== "string" || !(MEMORY_SCOPES as readonly string[]).includes(scope)) {
    throw new Error(`记忆范围白名单外: ${JSON.stringify(scope)}（仅允许 global / project）`)
  }
  return true
}

/**
 * 损坏检测：当前文件存在且 parseMemoryFile 失败时返回 true（写路径据此留备份）。
 * 文件缺失或完好返回 false。
 */
async function isCorruptOnDisk(memoryPath: string): Promise<boolean> {
  if (!existsSync(memoryPath)) return false
  try {
    parseMemoryFile(await nodeFs.promises.readFile(memoryPath, "utf8"))
    return false
  } catch {
    return true
  }
}

/**
 * 落盘：损坏文件先复制 memory.json.bak-<时间戳> 留底再覆盖（满足「绝不覆盖写回
 * 损坏前无备份的文件」）；完好或缺失文件直接写，不产生备份垃圾。
 * 原子替换走 atomicWrite（同目录 tmp + rename，写失败时原文件保持不动）。
 */
async function writeEntries(memoryPath: string, entries: MemoryEntry[]): Promise<void> {
  if (await isCorruptOnDisk(memoryPath)) {
    await copyFile(memoryPath, `${memoryPath}.bak-${Date.now()}`)
  }
  const file: MemoryFile = { version: 1, entries }
  await atomicWrite(memoryPath, JSON.stringify(file, null, 2) + "\n")
}

/**
 * 保存记忆条目：无 memoryId 新建（randomUUID），有则更新（保留 createdAt、刷新
 * updatedAt、找不到 memoryId 抛错）。读-改-写压缩在单次调用内完成，写前基于
 * 磁盘最新内容应用变更（缓解与 OpenChamber 进程的写竞态）；备案：这仍是
 * 非事务的读改写，极端并发下可能丢并发方的更新，2.3.2 无官方端点前接受此风险。
 */
export async function saveMemory(
  memoryPath: string,
  input: { memoryId?: string; title: string; body: string; type: string; scope: string },
): Promise<{ ok: true; memoryId: string }> {
  const title = typeof input.title === "string" ? input.title.trim() : ""
  if (title === "") throw new Error("记忆标题不能为空")
  assertMemoryType(input.type)
  assertMemoryScope(input.scope)
  const body = typeof input.body === "string" ? input.body : ""
  const { entries } = await readMemoryFile(memoryPath)
  const now = Date.now()
  if (input.memoryId !== undefined) {
    const target = entries.find((e) => e.memoryId === input.memoryId)
    if (!target) throw new Error(`记忆条目不存在: ${input.memoryId}`)
    target.title = title
    target.body = body
    target.type = input.type
    target.scope = input.scope
    target.updatedAt = now
    await writeEntries(memoryPath, entries)
    return { ok: true, memoryId: target.memoryId }
  }
  const memoryId = randomUUID()
  entries.push({ memoryId, title, body, type: input.type, scope: input.scope, createdAt: now, updatedAt: now })
  await writeEntries(memoryPath, entries)
  return { ok: true, memoryId }
}

/**
 * 删除记忆条目：目标不存在幂等成功（与 projects.forget 同语义）、文件保持不变。
 */
export async function deleteMemory(memoryPath: string, memoryId: string): Promise<{ ok: true }> {
  const { entries } = await readMemoryFile(memoryPath)
  const next = entries.filter((e) => e.memoryId !== memoryId)
  if (next.length === entries.length) return { ok: true }
  await writeEntries(memoryPath, next)
  return { ok: true }
}
