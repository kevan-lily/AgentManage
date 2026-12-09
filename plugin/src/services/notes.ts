import { existsSync } from "node:fs"
import { readFile, readdir } from "node:fs/promises"
import nodePath from "node:path"
import { resolveIn } from "./guard.ts"
import { atomicWrite } from "./files.ts"

/**
 * date 白名单正则：仅 YYYY-MM-DD 形态。
 * `notes.read` / `notes.write` 的 date 先过这道门（防路径穿越的第一道防线，
 * "../../evil" 等形态不匹配正则直接抛错），resolveIn 仅作兜底防线。
 * 注意：只校验格式不校验日历语义（如 2026-02-31 也放行），与 brief 约定一致。
 */
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** date 校验：不匹配正则时抛错，错误信息含原值便于定位 */
export function assertDate(date: string): void {
  if (typeof date !== "string" || !DATE_RE.test(date)) {
    throw new Error(`非法日期: ${JSON.stringify(date)}（仅允许 YYYY-MM-DD）`)
  }
}

/** 长期记忆固定文件在 configHome 下的相对位置 */
const MEMORY_FILE = nodePath.join("amui", "memory", "MEMORY.md")

/** 每日笔记目录在 configHome 下的相对位置 */
const NOTES_DIR = nodePath.join("amui", "notes")

/** 读文件的统一三态结果（与身份文件的 readIdentityFile 形状一致） */
interface FileText {
  exists: boolean
  text: string
}

/**
 * 读固定路径文本文件；文件缺失（含目录缺失）返回空数据，不报错（新建态）。
 */
async function readTextFile(target: string): Promise<FileText> {
  if (!existsSync(target)) {
    return { exists: false, text: "" }
  }
  return { exists: true, text: await readFile(target, "utf8") }
}

/**
 * 读长期记忆（configHome/amui/memory/MEMORY.md）。
 * 目录或文件缺失返回 { exists: false, text: "" }（记忆页上线即空是预期行为，不迁移旧数据）。
 */
export function readMemory(configHome: string): Promise<FileText> {
  return readTextFile(resolveIn(configHome, MEMORY_FILE))
}

/**
 * 写长期记忆（固定文件，覆盖语义），原子写 + 目录缺失自动 mkdir -p。
 */
export async function writeMemory(configHome: string, text: string): Promise<{ ok: true }> {
  await atomicWrite(resolveIn(configHome, MEMORY_FILE), text)
  return { ok: true }
}

/** notes.list 的条目：日期 + 从正文首个 h1 提取的标题 */
export interface NoteEntry {
  date: string
  title: string
}

/**
 * 从笔记正文提取标题：首个 `# ` 开头（h1）行的文本，trim 后返回。
 * `##`（h2）不算；没有 h1 时返回空串。按行简单扫描，不解析完整 Markdown。
 */
function extractTitle(text: string): string {
  for (const line of text.split(/\r?\n/)) {
    const m = /^#\s+(.+)$/.exec(line)
    if (m) return m[1].trim()
  }
  return ""
}

/**
 * 列每日笔记：扫 configHome/amui/notes 下 `YYYY-MM-DD.md` 文件名的文件。
 * 目录缺失返回空数组；文件名不是日期格式的文件不收录（assertDate 同一正则）；
 * 结果按日期倒序（ISO 日期字符串直接比较即时间倒序）。
 */
export async function listNotes(configHome: string): Promise<NoteEntry[]> {
  const dir = resolveIn(configHome, NOTES_DIR)
  if (!existsSync(dir)) return []
  // withFileTypes 拿到 Dirent：只处理 isFile() 的条目。
  // 目录（如日期名子目录）被跳过——否则 readFile 目录会抛 EISDIR 使整个接口报错
  const entries = await readdir(dir, { withFileTypes: true })
  const items: NoteEntry[] = []
  for (const entry of entries) {
    if (!entry.isFile()) continue
    const date = entry.name.replace(/\.md$/, "")
    if (!DATE_RE.test(date)) continue
    const text = await readFile(nodePath.join(dir, entry.name), "utf8")
    items.push({ date, title: extractTitle(text) })
  }
  items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
  return items
}

/**
 * 读每日笔记（configHome/amui/notes/<date>.md）。
 * date 过白名单正则 + resolveIn 兜底；文件缺失返回 { exists: false, text: "" }。
 */
export async function readNote(configHome: string, date: string): Promise<FileText> {
  assertDate(date)
  return readTextFile(resolveIn(configHome, nodePath.join(NOTES_DIR, `${date}.md`)))
}

/**
 * 写每日笔记（覆盖语义），date 过白名单正则 + resolveIn 兜底；
 * 目录缺失由 atomicWrite 自动 mkdir -p。
 */
export async function writeNote(configHome: string, date: string, text: string): Promise<{ ok: true }> {
  assertDate(date)
  await atomicWrite(resolveIn(configHome, nodePath.join(NOTES_DIR, `${date}.md`)), text)
  return { ok: true }
}

/** notes.search 的命中条目 */
export interface NoteSearchHit {
  date: string
  title: string
  snippet: string
}

/** searchNotes 默认返回条数（brief 约定 20） */
export const DEFAULT_SEARCH_LIMIT = 20

/** snippet 上下文窗口：命中点前后各取的字符数（brief 约定 80） */
const SNIPPET_CONTEXT = 80

/**
 * 搜索每日笔记：全文子串匹配（区分大小写的字面子串），每篇命中文件取第一个命中点
 * 生成一条结果；snippet 以命中点为中心截取前后各 80 字符，截断侧加省略号「…」。
 * 结果按日期倒序，limit 截断返回条数（缺省 20）。
 * 目录缺失返回空数组。
 */
export async function searchNotes(
  configHome: string,
  query: string,
  limit?: number,
): Promise<NoteSearchHit[]> {
  const max = typeof limit === "number" && Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : DEFAULT_SEARCH_LIMIT
  const dir = resolveIn(configHome, NOTES_DIR)
  if (!existsSync(dir)) return []
  // withFileTypes + isFile()：跳过目录条目（日期名子目录），避免 readFile 抛 EISDIR/ENOENT
  const entries = await readdir(dir, { withFileTypes: true })
  // 与 listNotes 同序：日期倒序，保证 limit 截断时保留的是最近的笔记
  const dates = entries
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name.replace(/\.md$/, ""))
    .filter((date) => DATE_RE.test(date))
    .sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
  const hits: NoteSearchHit[] = []
  for (const date of dates) {
    const text = await readFile(nodePath.join(dir, `${date}.md`), "utf8")
    const pos = text.indexOf(query)
    if (pos < 0) continue
    const start = Math.max(0, pos - SNIPPET_CONTEXT)
    const end = Math.min(text.length, pos + query.length + SNIPPET_CONTEXT)
    const snippet =
      (start > 0 ? "…" : "") + text.slice(start, end) + (end < text.length ? "…" : "")
    hits.push({ date, title: extractTitle(text), snippet })
    if (hits.length >= max) break
  }
  return hits
}
