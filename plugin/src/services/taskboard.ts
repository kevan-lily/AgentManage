import { copyFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import nodeFs from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { randomUUID } from "node:crypto"
import { atomicWrite } from "./files.ts"
import { resolveIn } from "./guard.ts"
/**
 * 任务卡：拖拽组队任务栏的最小存储单元（谁牵头、谁参与、在哪个目录干活）。
 * 存储于 amui 插件私有目录（~/.config/opencode/amui/taskboard/taskboard.json），
 * 不与其他进程共写，沿用 insights 的整套磁盘纪律（磁盘无小事）：
 * version 1 严格解析、字段宽容归一、损坏留底、原子写、resolveIn 防穿越。
 */
/**
 * 任务卡会话记录：该卡已发起的一次 OpenCode 会话（发起时的队长快照随卡落盘，
 * 之后会话内成员变化不影响卡上记录）。六字段全部为 JSON 值（无 undefined），
 * 供 RPC 响应编码器直接序列化。
 */
export interface TaskCardSession {
  sessionID: string
  title: string
  directory: string
  leaderName: string
  createdAt: number
  lastMessageAt: number
}
export interface TaskCard {
  id: string
  title: string
  description: string
  leader: string
  members: string[]
  directory?: string
  /** 该卡已发起的 OpenCode 会话（可选：normalizeCard 对旧文件缺键归一为 []） */
  sessions?: TaskCardSession[]
  createdAt: number
  updatedAt: number
}
/** taskboard.json 文件结构（version 固定 1） */
export interface TaskboardFile {
  version: 1
  cards: TaskCard[]
}
/** 默认存储路径：amui 插件私有目录（写入必须原子替换 + 损坏备份） */
export function defaultTaskboardPath(): string {
  return nodePath.join(nodeOs.homedir(), ".config", "opencode", "amui", "taskboard", "taskboard.json")
}
/**
 * 任务板路径校验：任何读写入口的第一道防线。
 * 本服务直接收完整路径（saveTaskCard/listTaskCards/removeTaskCard 的 path 参数），
 * 没有独立根可挂，穿越防护比 resolveIn 更严——
 * resolveIn(configHome, relative) 只拦把定位推出根的 ".." 段，此处任何产生实际
 * 回退效果的 ".."（含根内回退）一律拒；判定方式：原样 path 剔除 "." / ".." 段后
 * 重新解析，若与直接解析结果不同，说明 path 发生过真实回退（如
 * ~/xxx/../../etc/passwd 形态），即抛「路径越界」。
 * 另以 resolveIn(目录根, 文件名) 做形式兜底，保持与 files.ts 同一纪律。
 * 返回规范化后的路径，后续读写统一用它。
 */
function assertTaskboardPath(path: string): string {
  const resolved = nodePath.resolve(path)
  resolveIn(nodePath.dirname(resolved), nodePath.basename(resolved))
  // 剔除 "." / ".." 段后重新解析：绝对路径以 nodePath.sep 显式开头（resolve 遇绝对段重置基准，
  // 还原绝对形态）；相对路径从 cwd 起拼。回退段已剔除，若与直接解析结果不同即发生过真实穿越
  const noDotDot = path.split(nodePath.sep).filter((seg) => seg !== "." && seg !== ".." && seg !== "")
  const noTraversal = nodePath.resolve(...(path.startsWith(nodePath.sep) ? [nodePath.sep, ...noDotDot] : noDotDot))
  if (noTraversal !== resolved) {
    throw new Error(`路径越界: ${path}`)
  }
  return resolved
}
/**
 * 解析 taskboard.json 原文为结构化数据（严格版）。
 * 非法 JSON、顶层非对象、version !== 1、cards 不是数组都抛错——
 * 读路径在外层 catch 后按空态处理（先留底），写路径用同一解析判断「原文件是否损坏」
 * 来决定写前是否留备份。未知 version 视为损坏，防止未来格式被本插件静默清空重写。
 */
export function parseTaskboardFile(raw: string): TaskboardFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error("taskboard.json 不是合法 JSON")
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("taskboard.json 顶层必须是 JSON 对象")
  }
  const obj = parsed as Record<string, unknown>
  if (obj.version !== 1) {
    throw new Error(`taskboard.json version 必须为 1（实际 ${JSON.stringify(obj.version)}）`)
  }
  if (!Array.isArray(obj.cards)) {
    throw new Error("taskboard.json cards 必须是数组")
  }
  return { version: 1, cards: obj.cards.map(normalizeCard) }
}
/**
 * 任务卡字段宽容归一：外部与本插件先后写入同一文件，字段残缺时补默认值
 * 而不是抛错（list 不因此炸页）；id 补为空串，前端对空 id 卡不提供编辑/删除。
 * 关键约束：展开保留 raw 上的全部未知字段——外部可能写入本插件 schema 之外
 * 的键（sessionId、扩展元数据等），读-改-写回链路必须原样保真，绝不能剥离。
 * members 只保留字符串项；directory 非字符串归一为空串——RPC 响应编码器
 * 不接受 undefined 值键（实测 2026-12-15：缺键或 undefined 值触发
 * 「Server failed to encode its response」，空串是类型允许的最小缺省）。
 */
/**
 * sessions 字段归一：该卡已发起会话列表。非数组归一为 []（旧文件无此键、外部写坏类型）；
 * 每项六字段按类型归一 JSON 缺省（sessionID/title/directory/leaderName → ""，
 * createdAt/lastMessageAt → 0，非对象项视同全缺省）——RPC 响应编码器不接受
 * undefined 值键（与 directory 同一铁律，实测 2026-12-15：缺键或 undefined 值
 * 触发「Server failed to encode its response」）。
 */
function normalizeSessions(raw: unknown): TaskCardSession[] {
  if (!Array.isArray(raw)) return []
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0)
  return raw.map((item): TaskCardSession => {
    const s = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {}
    return {
      sessionID: typeof s.sessionID === "string" ? s.sessionID : "",
      title: typeof s.title === "string" ? s.title : "",
      directory: typeof s.directory === "string" ? s.directory : "",
      leaderName: typeof s.leaderName === "string" ? s.leaderName : "",
      createdAt: num(s.createdAt),
      lastMessageAt: num(s.lastMessageAt),
    }
  })
}
function normalizeCard(raw: unknown): TaskCard {
  const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0)
  const members = Array.isArray(obj.members)
    ? obj.members.filter((m): m is string => typeof m === "string")
    : []
  return {
    ...obj,
    id: typeof obj.id === "string" ? obj.id : "",
    title: typeof obj.title === "string" ? obj.title : "",
    description: typeof obj.description === "string" ? obj.description : "",
    leader: typeof obj.leader === "string" ? obj.leader : "",
    members,
    directory: typeof obj.directory === "string" ? obj.directory : "",
    // sessions 归一在 ...obj 展开之后：未知字段先由展开保真落位，sessions 以归一值
    // 覆盖展开透传的原始值（脏数据透传会炸 RPC 编码，且不破坏未知字段保真语义）
    sessions: normalizeSessions(obj.sessions),
    createdAt: num(obj.createdAt),
    updatedAt: num(obj.updatedAt),
  } as TaskCard
}
/**
 * 读 taskboard.json（容错版）：文件缺失或损坏一律返回 { version: 1, cards: [] } 空态，
 * 绝不抛错也绝不写回——损坏留底由调用方决定（listTaskCards 读路径留 .bak，
 * 写路径 writeCards 写前留 .bak-<时间戳>），本函数保持纯净不产生副作用。
 */
async function readTaskboardFile(taskboardPath: string): Promise<TaskboardFile> {
  if (!existsSync(taskboardPath)) return { version: 1, cards: [] }
  try {
    return parseTaskboardFile(await nodeFs.promises.readFile(taskboardPath, "utf8"))
  } catch {
    return { version: 1, cards: [] }
  }
}
/**
 * 列任务卡：文件缺失或解析失败按空数组处理。
 * 解析失败时先把损坏原文留底为 <path>.bak（固定名，重复读到坏文件覆盖同一份，
 * 内容不变），再返回空数组——满足「绝不无备份地面对损坏文件」纪律。
 */
export async function listTaskCards(taskboardPath: string): Promise<TaskCard[]> {
  const path = assertTaskboardPath(taskboardPath)
  if (!existsSync(path)) return []
  const raw = await nodeFs.promises.readFile(path, "utf8")
  try {
    return parseTaskboardFile(raw).cards
  } catch {
    await copyFile(path, `${path}.bak`)
    return []
  }
}
/**
 * 成员校验与归一：必须是字符串数组，非字符串项抛错、空白成员名抛错；
 * 返回去重后的副本（重复成员落盘只保留一份）。
 */
export function assertTaskMembers(members: string[]): string[] {
  if (!Array.isArray(members)) {
    throw new Error(`成员必须是字符串数组: ${JSON.stringify(members)}`)
  }
  for (const member of members) {
    if (typeof member !== "string") {
      throw new Error(`成员必须是字符串: ${JSON.stringify(member)}`)
    }
    if (member.trim() === "") {
      throw new Error("成员名不能为空白")
    }
  }
  return [...new Set(members)]
}
/**
 * 损坏检测：当前文件存在且 parseTaskboardFile 失败时返回 true（写路径据此留备份）。
 * 文件缺失或完好返回 false。
 */
async function isCorruptOnDisk(taskboardPath: string): Promise<boolean> {
  if (!existsSync(taskboardPath)) return false
  try {
    parseTaskboardFile(await nodeFs.promises.readFile(taskboardPath, "utf8"))
    return false
  } catch {
    return true
  }
}
/**
 * 落盘：损坏文件先复制 taskboard.json.bak-<时间戳> 留底再覆盖（与 insights.ts
 * 同一纪律：绝不覆盖写回损坏前无备份的文件）；完好或缺失文件直接写，不产生备份垃圾。
 * 原子替换走 atomicWrite（同目录 tmp + rename，写失败时原文件保持不动）。
 */
async function writeCards(taskboardPath: string, cards: TaskCard[]): Promise<void> {
  if (await isCorruptOnDisk(taskboardPath)) {
    await copyFile(taskboardPath, `${taskboardPath}.bak-${Date.now()}`)
  }
  const file: TaskboardFile = { version: 1, cards }
  await atomicWrite(taskboardPath, JSON.stringify(file, null, 2) + "\n")
}
/**
 * 保存任务卡：无 id 新建（randomUUID），有 id 更新（保留 createdAt；directory
 * 仅在显式传入时覆盖——前端表单缺省该字段时不清空既有工作目录，不丢数据）。
 * 校验纪律：title trim 后非空、members 去重、leader 必须在 members 内，违反抛中文错误。
 * 读-改-写压缩在单次调用内完成，写前基于磁盘最新内容应用变更；备案：这仍是
 * 非事务的读改写，极端并发下可能丢并发方的更新，与 insights 同等风险、同等接受。
 * 返回保存后的完整任务卡（前端需要 id 与落盘终态直接回填）。
 */
export async function saveTaskCard(
  taskboardPath: string,
  input: {
    id?: string
    title: string
    description: string
    leader: string
    members: string[]
    directory?: string
    /** 已发起会话列表；可选——显式传入才覆盖（前端不传时不清掉已记录的会话） */
    sessions?: TaskCardSession[]
  },
): Promise<TaskCard> {
  const path = assertTaskboardPath(taskboardPath)
  const title = typeof input.title === "string" ? input.title.trim() : ""
  if (title === "") throw new Error("任务卡标题不能为空")
  const description = typeof input.description === "string" ? input.description : ""
  const leader = typeof input.leader === "string" ? input.leader : ""
  const members = assertTaskMembers(input.members)
  if (!members.includes(leader)) {
    throw new Error(`组长必须在成员列表内: ${JSON.stringify(leader)}`)
  }
  const { cards } = await readTaskboardFile(path)
  const now = Date.now()
  if (input.id !== undefined) {
    const target = cards.find((c) => c.id === input.id)
    if (!target) throw new Error(`任务卡不存在: ${input.id}`)
    target.title = title
    target.description = description
    target.leader = leader
    target.members = members
    if (input.directory !== undefined) target.directory = input.directory
    // sessions 与 directory 同一覆盖语义：仅显式传入时覆盖，传入值先归一（脏数据不落盘）
    if (input.sessions !== undefined) target.sessions = normalizeSessions(input.sessions)
    target.updatedAt = now
    await writeCards(path, cards)
    return target
  }
  const card: TaskCard = {
    id: randomUUID(),
    title,
    description,
    leader,
    members,
    // 空串而非 undefined：RPC 编码器不接受 undefined 值键（实测 2026-12-15 拖拽入队失败根因）
    directory: input.directory ?? "",
    // 未传归一 []（JSON 缺省），传入值先归一，脏数据不落盘
    sessions: input.sessions === undefined ? [] : normalizeSessions(input.sessions),
    createdAt: now,
    updatedAt: now,
  }
  cards.push(card)
  await writeCards(path, cards)
  return card
}
/**
 * 删除任务卡：目标不存在抛「任务卡不存在」（组队任务栏要明确知道删没删掉，
 * 与 insights 的幂等删除语义不同）；存在则移除并落盘。
 */
export async function removeTaskCard(taskboardPath: string, id: string): Promise<{ ok: true }> {
  const path = assertTaskboardPath(taskboardPath)
  const { cards } = await readTaskboardFile(path)
  if (!cards.some((c) => c.id === id)) throw new Error("任务卡不存在")
  await writeCards(path, cards.filter((c) => c.id !== id))
  return { ok: true }
}
