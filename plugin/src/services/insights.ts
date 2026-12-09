import { copyFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import nodeFs from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { randomUUID } from "node:crypto"
import { atomicWrite } from "./files.ts"
/**
 * 思维片段条目：AI（agent / 子代理）与人工共同记录的工作发现。
 * 存储于 amui 插件私有目录（~/.config/opencode/amui/insights/insights.json），
 * 不与其他进程共写，仍沿用 chamber-memory 的原子写 + 损坏备份纪律（磁盘无小事）。
 * source 记录「谁写的」：agent 传自己的名字（如 lizhengkai_skill），
 * 前端手动记录缺省 manual。
 */
export interface InsightEntry {
  id: string
  title: string
  tags: string[]
  body: string
  source: string
  createdAt: number
  updatedAt: number
}
/** insights.json 文件结构（version 固定 1） */
export interface InsightFile {
  version: 1
  entries: InsightEntry[]
}
/** 单标签最大字符数（中文一字一符） */
const TAG_MAX_LENGTH = 24
/** 条目标签数上限（去重后计数） */
const TAG_MAX_COUNT = 8
/** 默认存储路径：amui 插件私有目录（写入必须原子替换 + 损坏备份） */
export function defaultInsightsPath(): string {
  return nodePath.join(nodeOs.homedir(), ".config", "opencode", "amui", "insights", "insights.json")
}
/**
 * 解析 insights.json 原文为结构化数据（严格版）。
 * 非法 JSON、顶层非对象、version !== 1、entries 不是数组都抛错——
 * readInsightsFile 在外层 catch 后按空态处理，写路径用同一解析判断「原文件是否损坏」
 * 来决定写前是否留备份。未知 version 视为损坏，防止未来格式被本插件静默清空重写。
 */
export function parseInsightsFile(raw: string): InsightFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error("insights.json 不是合法 JSON")
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("insights.json 顶层必须是 JSON 对象")
  }
  const obj = parsed as Record<string, unknown>
  if (obj.version !== 1) {
    throw new Error(`insights.json version 必须为 1（实际 ${JSON.stringify(obj.version)}）`)
  }
  if (!Array.isArray(obj.entries)) {
    throw new Error("insights.json entries 必须是数组")
  }
  return { version: 1, entries: obj.entries.map(normalizeEntry) }
}
/**
 * 条目字段宽容归一：agent 与本插件先后写入同一文件，字段残缺时补默认值
 * 而不是抛错（list 不因此炸页）；id 补为空串，前端对空 id 条目不提供编辑/删除。
 * 关键约束：展开保留 raw 上的全部未知字段——agent 可能写入本插件 schema 之外
 * 的键（sessionId、扩展元数据等），读-改-写回链路必须原样保真，绝不能剥离，
 * 否则一次页面编辑就会静默毁掉 agent 记录的附加信息。schema 字段的容错值
 * 仅覆盖残缺场景，不覆盖既有合法值；tags 中的非字符串项按残缺剔除。
 */
function normalizeEntry(raw: unknown): InsightEntry {
  const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0)
  const tags = Array.isArray(obj.tags)
    ? obj.tags.filter((t): t is string => typeof t === "string")
    : []
  return {
    ...obj,
    id: typeof obj.id === "string" ? obj.id : "",
    title: typeof obj.title === "string" ? obj.title : "",
    tags,
    body: typeof obj.body === "string" ? obj.body : "",
    source: typeof obj.source === "string" ? obj.source : "",
    createdAt: num(obj.createdAt),
    updatedAt: num(obj.updatedAt),
  } as InsightEntry
}
/**
 * 读 insights.json（容错版）：文件缺失或损坏一律返回 { version: 1, entries: [] } 空态，
 * 绝不抛错也绝不写回——损坏原文件在写路径才处理（写前先留备份再覆盖）。
 */
export async function readInsightsFile(insightsPath: string): Promise<InsightFile> {
  if (!existsSync(insightsPath)) return { version: 1, entries: [] }
  try {
    return parseInsightsFile(await nodeFs.promises.readFile(insightsPath, "utf8"))
  } catch {
    return { version: 1, entries: [] }
  }
}
/**
 * 列思维片段：updatedAt 倒序；tag 可选，命中条目 tags 含该标签的才返回
 * （精确匹配，不模糊）；tag 为空/缺省返回全量。
 */
export async function listInsights(insightsPath: string, tag?: string): Promise<InsightEntry[]> {
  const { entries } = await readInsightsFile(insightsPath)
  const wanted = typeof tag === "string" && tag !== "" ? tag : undefined
  const filtered = wanted ? entries.filter((e) => e.tags.includes(wanted)) : entries
  return [...filtered].sort((a, b) => b.updatedAt - a.updatedAt)
}
/**
 * 标签校验：tags 必须是字符串数组；单项 trim 后不得为空、不得超过 24 字；
 * 去重后不得超过 8 个。通过返回 true，失败抛错（错误信息带原值便于定位）。
 */
export function assertInsightTags(tags: string[]): boolean {
  if (!Array.isArray(tags)) {
    throw new Error(`标签必须是字符串数组: ${JSON.stringify(tags)}`)
  }
  for (const tag of tags) {
    if (typeof tag !== "string") {
      throw new Error(`标签必须是字符串: ${JSON.stringify(tag)}`)
    }
    if (tag.trim() === "") {
      throw new Error("标签不能为空白")
    }
    if (tag.length > TAG_MAX_LENGTH) {
      throw new Error(`单个标签不得超过 ${TAG_MAX_LENGTH} 字（实际 ${tag.length} 字）: ${JSON.stringify(tag)}`)
    }
  }
  const unique = new Set(tags)
  if (unique.size > TAG_MAX_COUNT) {
    throw new Error(`标签最多 ${TAG_MAX_COUNT} 个（去重后实际 ${unique.size} 个）`)
  }
  return true
}
/**
 * 损坏检测：当前文件存在且 parseInsightsFile 失败时返回 true（写路径据此留备份）。
 * 文件缺失或完好返回 false。
 */
async function isCorruptOnDisk(insightsPath: string): Promise<boolean> {
  if (!existsSync(insightsPath)) return false
  try {
    parseInsightsFile(await nodeFs.promises.readFile(insightsPath, "utf8"))
    return false
  } catch {
    return true
  }
}
/**
 * 落盘：损坏文件先复制 insights.json.bak-<时间戳> 留底再覆盖（满足「绝不覆盖写回
 * 损坏前无备份的文件」）；完好或缺失文件直接写，不产生备份垃圾。
 * 原子替换走 atomicWrite（同目录 tmp + rename，写失败时原文件保持不动）。
 */
async function writeEntries(insightsPath: string, entries: InsightEntry[]): Promise<void> {
  if (await isCorruptOnDisk(insightsPath)) {
    await copyFile(insightsPath, `${insightsPath}.bak-${Date.now()}`)
  }
  const file: InsightFile = { version: 1, entries }
  await atomicWrite(insightsPath, JSON.stringify(file, null, 2) + "\n")
}
/**
 * 保存思维片段：无 id 新建（randomUUID、source 缺省 manual），有则更新（保留
 * createdAt、source 仅在显式传入时覆盖——前端表单不带 source，编辑 agent 记录
 * 不应抹掉署名）。读-改-写压缩在单次调用内完成，写前基于磁盘最新内容应用变更；
 * 备案：这仍是非事务的读改写，极端并发下可能丢并发方的更新，与 chamber-memory
 * 同等风险、同等接受。
 */
export async function saveInsight(
  insightsPath: string,
  input: { id?: string; title: string; tags?: string[]; body: string; source?: string },
): Promise<{ ok: true; id: string }> {
  const title = typeof input.title === "string" ? input.title.trim() : ""
  if (title === "") throw new Error("思维片段标题不能为空")
  const tags = input.tags ?? []
  assertInsightTags(tags)
  const body = typeof input.body === "string" ? input.body : ""
  const { entries } = await readInsightsFile(insightsPath)
  const now = Date.now()
  if (input.id !== undefined) {
    const target = entries.find((e) => e.id === input.id)
    if (!target) throw new Error(`思维片段不存在: ${input.id}`)
    target.title = title
    target.tags = tags
    target.body = body
    if (typeof input.source === "string" && input.source !== "") target.source = input.source
    target.updatedAt = now
    await writeEntries(insightsPath, entries)
    return { ok: true, id: target.id }
  }
  const id = randomUUID()
  const source = typeof input.source === "string" && input.source !== "" ? input.source : "manual"
  entries.push({ id, title, tags, body, source, createdAt: now, updatedAt: now })
  await writeEntries(insightsPath, entries)
  return { ok: true, id }
}
/**
 * 删除思维片段：目标不存在幂等成功（与 projects.forget 同语义）、文件保持不变。
 */
export async function deleteInsight(insightsPath: string, id: string): Promise<{ ok: true }> {
  const { entries } = await readInsightsFile(insightsPath)
  const next = entries.filter((e) => e.id !== id)
  if (next.length === entries.length) return { ok: true }
  await writeEntries(insightsPath, next)
  return { ok: true }
}
