import { copyFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import nodeFs from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { randomUUID } from "node:crypto"
import { atomicWrite } from "./files.ts"

/** 单条 commit 记录：hash 必填，message/files 缺省为空串/空数组 */
export interface GitLogCommit {
  hash: string
  message: string
  files: string[]
}

/**
 * Git 提交日志条目：git_admin 每次提交 / 打 tag / 推送 / 处理合并冲突后留档一条。
 * 字段始终存在，无值用空串 / false / 空数组，不用 undefined。
 * 存储于 ~/.config/opencode/amui/gitlog/gitlog.json，沿用 DDL 审计的磁盘纪律：
 * 严格解析 / 宽容归一 / 损坏留 .bak / 原子写 / FIFO 上限 1000 条。
 */
export interface GitLogEntry {
  id: string
  time: number // 毫秒时间戳
  agent: string
  directory: string
  commits: GitLogCommit[]
  tag: string
  branch: string
  pushed: boolean
  pushBranch: string
  conflict: boolean
  conflictNote: string
}

/** gitlog.json 文件结构（version 固定 1） */
export interface GitLogFile {
  version: 1
  entries: GitLogEntry[]
}

/** gitlog.record 入参：全部字段可选，未传字段由服务层补默认值 */
export interface GitLogRecordInput {
  commits?: GitLogCommit[]
  tag?: string
  branch?: string
  pushed?: boolean
  pushBranch?: string
  conflict?: boolean
  conflictNote?: string
  directory?: string
  agent?: string
  time?: number
}

/** 条目容量上限（超出按 time FIFO 淘汰最旧） */
export const MAX_GITLOG_ENTRIES = 1000
/** 各字段长度上限 */
export const HASH_MAX_LENGTH = 100
export const MESSAGE_MAX_LENGTH = 500
export const FILES_MAX_COUNT = 100
export const FILE_PATH_MAX_LENGTH = 300
export const TAG_MAX_LENGTH = 120
export const BRANCH_MAX_LENGTH = 200
export const CONFLICT_NOTE_MAX_LENGTH = 1000
export const DIRECTORY_MAX_LENGTH = 500
export const AGENT_MAX_LENGTH = 100

/**
 * gitlog 业务错误：code 固定 gitlog_invalid，handler 据此转 ctx.error 透传中文 message。
 */
export class GitLogError extends Error {
  readonly code = "gitlog_invalid" as const
  constructor(message: string) {
    super(message)
    this.name = "GitLogError"
  }
}

/** 默认存储路径：amui 插件私有目录（写入必须原子替换 + 损坏备份） */
export function defaultGitlogPath(): string {
  return nodePath.join(nodeOs.homedir(), ".config", "opencode", "amui", "gitlog", "gitlog.json")
}

/** 校验并读取字符串字段：未传用默认值，非字符串或超长抛 GitLogError */
function readStringField(raw: Record<string, unknown>, key: string, fallback: string, maxLength: number): string {
  const value = raw[key]
  if (value === undefined) return fallback
  if (typeof value !== "string") {
    throw new GitLogError(`字段 ${key} 必须是字符串`)
  }
  if (value.length > maxLength) {
    throw new GitLogError(`字段 ${key} 超过 ${maxLength} 字符上限`)
  }
  return value
}

/** 校验并读取布尔字段：未传用默认值，非布尔值抛 GitLogError */
function readBooleanField(raw: Record<string, unknown>, key: string, fallback: boolean): boolean {
  const value = raw[key]
  if (value === undefined) return fallback
  if (typeof value !== "boolean") {
    throw new GitLogError(`字段 ${key} 必须是布尔值`)
  }
  return value
}

/** 校验并归一 commits 数组：缺省 []，每项 hash 非空字符串且不超上限 */
function normalizeCommits(value: unknown): GitLogCommit[] {
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    throw new GitLogError("字段 commits 必须是数组")
  }
  return value.map((item, index) => {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      throw new GitLogError(`commits[${index}] 必须是对象`)
    }
    const obj = item as Record<string, unknown>
    if (typeof obj.hash !== "string" || obj.hash.trim() === "") {
      throw new GitLogError(`commits[${index}].hash 必须是非空字符串`)
    }
    if (obj.hash.length > HASH_MAX_LENGTH) {
      throw new GitLogError(`commits[${index}].hash 超过 ${HASH_MAX_LENGTH} 字符上限`)
    }
    let message = ""
    if (obj.message !== undefined) {
      if (typeof obj.message !== "string") {
        throw new GitLogError(`commits[${index}].message 必须是字符串`)
      }
      if (obj.message.length > MESSAGE_MAX_LENGTH) {
        throw new GitLogError(`commits[${index}].message 超过 ${MESSAGE_MAX_LENGTH} 字符上限`)
      }
      message = obj.message
    }
    let files: string[] = []
    if (obj.files !== undefined) {
      if (!Array.isArray(obj.files)) {
        throw new GitLogError(`commits[${index}].files 必须是数组`)
      }
      if (obj.files.length > FILES_MAX_COUNT) {
        throw new GitLogError(`commits[${index}].files 最多 ${FILES_MAX_COUNT} 项`)
      }
      files = obj.files.map((file, fileIndex) => {
        if (typeof file !== "string") {
          throw new GitLogError(`commits[${index}].files[${fileIndex}] 必须是字符串`)
        }
        if (file.length > FILE_PATH_MAX_LENGTH) {
          throw new GitLogError(
            `commits[${index}].files[${fileIndex}] 超过 ${FILE_PATH_MAX_LENGTH} 字符上限`,
          )
        }
        return file
      })
    }
    return { hash: obj.hash, message, files }
  })
}

/**
 * 解析 gitlog.json 原文为结构化数据（严格版）。
 * 非法 JSON、顶层非对象、version !== 1、entries 不是数组都抛错；
 * readGitLogEntries 在外层 catch 后按空态处理，写路径用同一解析判断原文件是否损坏。
 */
export function parseGitLogFile(raw: string): GitLogFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error("gitlog.json 不是合法 JSON")
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("gitlog.json 顶层必须是 JSON 对象")
  }
  const obj = parsed as Record<string, unknown>
  if (obj.version !== 1) {
    throw new Error(`gitlog.json version 必须为 1（实际 ${JSON.stringify(obj.version)}）`)
  }
  if (!Array.isArray(obj.entries)) {
    throw new Error("gitlog.json entries 必须是数组")
  }
  return { version: 1, entries: obj.entries.map(normalizeGitLogEntry) }
}

/**
 * 条目字段宽容归一：读取侧不因脏数据炸掉，残缺字段补默认值；
 * 展开保留未知字段（写回时保真，不剥离扩展信息）。
 */
export function normalizeGitLogEntry(raw: unknown): GitLogEntry {
  const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
  const commits: GitLogCommit[] = Array.isArray(obj.commits)
    ? obj.commits
        .filter((item): item is Record<string, unknown> => typeof item === "object" && item !== null && !Array.isArray(item))
        .map((item) => ({
          ...item,
          hash: typeof item.hash === "string" ? item.hash : "",
          message: typeof item.message === "string" ? item.message : "",
          files: Array.isArray(item.files) ? item.files.filter((f): f is string => typeof f === "string") : [],
        }))
    : []
  return {
    ...obj,
    id: typeof obj.id === "string" ? obj.id : "",
    time: typeof obj.time === "number" && Number.isFinite(obj.time) ? obj.time : 0,
    agent: typeof obj.agent === "string" ? obj.agent : "",
    directory: typeof obj.directory === "string" ? obj.directory : "",
    commits,
    tag: typeof obj.tag === "string" ? obj.tag : "",
    branch: typeof obj.branch === "string" ? obj.branch : "",
    pushed: typeof obj.pushed === "boolean" ? obj.pushed : false,
    pushBranch: typeof obj.pushBranch === "string" ? obj.pushBranch : "",
    conflict: typeof obj.conflict === "boolean" ? obj.conflict : false,
    conflictNote: typeof obj.conflictNote === "string" ? obj.conflictNote : "",
  } as GitLogEntry
}

/**
 * 读 gitlog.json（容错版）：按 time 降序返回；文件缺失或损坏一律返回空数组，
 * 绝不抛错也绝不写回（损坏原文件在写路径才留备份再覆盖）。
 */
export async function readGitLogEntries(gitlogPath: string): Promise<GitLogEntry[]> {
  if (!existsSync(gitlogPath)) return []
  try {
    const file = parseGitLogFile(await nodeFs.promises.readFile(gitlogPath, "utf8"))
    return [...file.entries].sort((a, b) => b.time - a.time)
  } catch {
    return []
  }
}

/** 把毫秒时间戳格式化为本机时区的 YYYY-MM-DD */
export function formatLocalDate(time: number): string {
  const date = new Date(time)
  const pad = (n: number): string => String(n).padStart(2, "0")
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/** 按本机时区 YYYY-MM-DD 过滤条目；date 为空串时原样返回 */
export function filterByLocalDate(entries: GitLogEntry[], date: string): GitLogEntry[] {
  if (typeof date !== "string" || date === "") return entries
  return entries.filter((entry) => formatLocalDate(entry.time) === date)
}

/** 损坏检测：当前文件存在且 parseGitLogFile 失败时返回 true（写路径据此留备份） */
async function isCorruptOnDisk(gitlogPath: string): Promise<boolean> {
  if (!existsSync(gitlogPath)) return false
  try {
    parseGitLogFile(await nodeFs.promises.readFile(gitlogPath, "utf8"))
    return false
  } catch {
    return true
  }
}

/**
 * 落盘：损坏文件先复制 gitlog.json.bak-<时间戳> 留底再覆盖；
 * 完好或缺失文件直接写；原子替换走 atomicWrite（同目录 tmp + rename）。
 */
async function writeEntries(gitlogPath: string, entries: GitLogEntry[]): Promise<void> {
  if (await isCorruptOnDisk(gitlogPath)) {
    await copyFile(gitlogPath, `${gitlogPath}.bak-${Date.now()}`)
  }
  const file: GitLogFile = { version: 1, entries }
  await atomicWrite(gitlogPath, JSON.stringify(file, null, 2) + "\n")
}

/**
 * 追加一条 Git 提交日志：校验/归一入参（缺省字段补默认值）→ 读-改-写追加 →
 * 超 MAX_GITLOG_ENTRIES 按 time FIFO 淘汰最旧 → 原子落盘。
 * 校验失败抛 GitLogError（中文 message），不落盘。
 */
export async function appendGitLogEntry(gitlogPath: string, input: GitLogRecordInput): Promise<GitLogEntry> {
  const raw = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>
  const commits = normalizeCommits(raw.commits)
  const tag = readStringField(raw, "tag", "", TAG_MAX_LENGTH)
  const branch = readStringField(raw, "branch", "", BRANCH_MAX_LENGTH)
  const pushed = readBooleanField(raw, "pushed", false)
  const pushBranch = readStringField(raw, "pushBranch", "", BRANCH_MAX_LENGTH)
  const conflict = readBooleanField(raw, "conflict", false)
  const conflictNote = readStringField(raw, "conflictNote", "", CONFLICT_NOTE_MAX_LENGTH)
  const directory = readStringField(raw, "directory", "", DIRECTORY_MAX_LENGTH)
  const agent = readStringField(raw, "agent", "git_admin", AGENT_MAX_LENGTH)
  let time = Date.now()
  if (raw.time !== undefined) {
    if (typeof raw.time !== "number" || !Number.isFinite(raw.time)) {
      throw new GitLogError("字段 time 必须是有限数字")
    }
    time = raw.time
  }
  const entry: GitLogEntry = {
    id: randomUUID(),
    time,
    agent,
    directory,
    commits,
    tag,
    branch,
    pushed,
    pushBranch,
    conflict,
    conflictNote,
  }
  const entries = await readGitLogEntries(gitlogPath)
  entries.push(entry)
  if (entries.length > MAX_GITLOG_ENTRIES) {
    entries.sort((a, b) => a.time - b.time)
    entries.splice(0, entries.length - MAX_GITLOG_ENTRIES)
  }
  await writeEntries(gitlogPath, entries)
  return entry
}
