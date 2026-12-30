import { copyFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import nodeFs from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { randomUUID } from "node:crypto"
import { atomicWrite, atomicWriteBinary } from "./files.ts"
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
/**
 * 任务卡附件元数据：附件本体落在 <taskboard 目录>/attachments/<id>/ 下，
 * 卡片文件只存这份元数据（name 是清洗后的文件名，用于展示与下载名；
 * size 由服务端按实际字节算，不信任前端上报）。
 * 五字段全部为 JSON 值（无 undefined），供 RPC 响应编码器直接序列化。
 */
export interface TaskCardAttachment {
  /** uuid v4，同时是附件目录名 */
  id: string
  /** 清洗后的文件名（去路径段、去控制字符，最长 120 码点） */
  name: string
  /** 字节数 */
  size: number
  /** 浏览器上报的 MIME，缺省 application/octet-stream */
  mime: string
  /** 毫秒时间戳 */
  createdAt: number
}
/**
 * 附件目录内 `.amui-meta.json` 的结构：展示契约五字段 + 磁盘文件名。
 * storedName 是磁盘上的真实文件名（与用户上传名一致，唯独与元数据隐藏文件重名时加 -1 避让），
 * name 是回给前端的展示名。两者分开存，读取时才有确定依据，不必靠扫描目录猜。
 */
interface AttachmentMeta extends TaskCardAttachment {
  storedName: string
}
/** 任务生命周期状态（2026-12-29）：待办 / 进行中 / 已完成 / 阻塞（关联会话失败或被中断） */
export type TaskStatus = "todo" | "doing" | "done" | "blocked"
/** 任务状态合法枚举（校验与归一用） */
export const TASK_STATUSES: readonly TaskStatus[] = ["todo", "doing", "done", "blocked"]
/** 状态历史最多保留条数：超出裁掉最旧（自动流转是高频动作，防止文件无限膨胀） */
export const MAX_STATUS_HISTORY = 100
/** 状态历史条目：流转前后状态、时间、触发者（auto 自动推导 / user 手动）与原因 */
export interface TaskStatusChange {
  from: TaskStatus
  to: TaskStatus
  at: number
  by: "auto" | "user"
  reason: string
}
export interface TaskCard {
  id: string
  title: string
  description: string
  leader: string
  members: string[]
  directory?: string
  /** 小任务执行标记（2026-12-17）：true 按快优先流程执行；normalizeCard 展开保真透传，消费侧严格 === true 判读 */
  quickTrack?: boolean
  /** 自动交付标记（2026-12-23 方案 B）：true 时任务单输出自动交付行，验收通过后自动提交/打 tag/推送 */
  autoDeliver?: boolean
  /** 任务生命周期状态（2026-12-29）：normalizeCard 对旧文件缺键归一为 todo */
  status?: TaskStatus
  /** 状态原因（2026-12-29）：阻塞时记录失败会话标题等一句话说明，其余状态为空串 */
  statusReason?: string
  /** 状态变更历史（2026-12-29）：最近 100 条，自动推导流转由 taskboard.status 追加 */
  statusHistory?: TaskStatusChange[]
  /** 该卡已发起的 OpenCode 会话（可选：normalizeCard 对旧文件缺键归一为 []） */
  sessions?: TaskCardSession[]
  /** 该卡上传的附件元数据（可选：normalizeCard 对旧文件缺键归一为 []） */
  attachments?: TaskCardAttachment[]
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
/**
 * attachments 字段归一：与 normalizeSessions 同纪律——非数组归一为 []（旧文件无此键、
 * 外部写坏类型）；每项 id/name/mime 按 string、size/createdAt 按有限数字归一 JSON 缺省，
 * 非对象项视同全缺省——RPC 响应编码器不接受 undefined 值键。
 */
function normalizeAttachments(raw: unknown): TaskCardAttachment[] {
  if (!Array.isArray(raw)) return []
  const num = (v: unknown): number => (typeof v === "number" && Number.isFinite(v) ? v : 0)
  return raw.map((item): TaskCardAttachment => {
    const a = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : {}
    return {
      id: typeof a.id === "string" ? a.id : "",
      name: typeof a.name === "string" ? a.name : "",
      size: num(a.size),
      mime: typeof a.mime === "string" ? a.mime : "",
      createdAt: num(a.createdAt),
    }
  })
}
/** 状态合法判定：字符串且命中枚举 */
function isTaskStatus(v: unknown): v is TaskStatus {
  return typeof v === "string" && (TASK_STATUSES as readonly string[]).includes(v)
}
/**
 * 状态历史归一（2026-12-29）：非数组归 []；逐条校验 from/to 合法、at 为有限数字、
 * by 为 auto 或 user、reason 为字符串，非法条目丢弃；只保留最近 MAX_STATUS_HISTORY 条（裁最旧）。
 * 同 sessions/attachments 纪律：归一值全部是 JSON 值（无 undefined），RPC 编码器可直出。
 */
function normalizeStatusHistory(raw: unknown): TaskStatusChange[] {
  if (!Array.isArray(raw)) return []
  const list: TaskStatusChange[] = []
  for (const item of raw) {
    const h = typeof item === "object" && item !== null ? (item as Record<string, unknown>) : null
    if (!h) continue
    if (!isTaskStatus(h.from) || !isTaskStatus(h.to)) continue
    if (typeof h.at !== "number" || !Number.isFinite(h.at)) continue
    if (h.by !== "auto" && h.by !== "user") continue
    // reason 缺省归空串；显式传非字符串视为坏条目丢弃（与 from/to/at/by 校验同一纪律）
    if (h.reason !== undefined && typeof h.reason !== "string") continue
    list.push({
      from: h.from,
      to: h.to,
      at: h.at,
      by: h.by,
      reason: typeof h.reason === "string" ? h.reason : "",
    })
  }
  return list.length > MAX_STATUS_HISTORY ? list.slice(list.length - MAX_STATUS_HISTORY) : list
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
    // 状态字段归一（2026-12-29）：旧卡无 status 归一 todo，非法值回落 todo，原因/历史同纪律
    status: isTaskStatus(obj.status) ? obj.status : "todo",
    statusReason: typeof obj.statusReason === "string" ? obj.statusReason : "",
    statusHistory: normalizeStatusHistory(obj.statusHistory),
    // sessions 归一在 ...obj 展开之后：未知字段先由展开保真落位，sessions 以归一值
    // 覆盖展开透传的原始值（脏数据透传会炸 RPC 编码，且不破坏未知字段保真语义）
    sessions: normalizeSessions(obj.sessions),
    // attachments 同理：展开保真在前，归一覆盖在后
    attachments: normalizeAttachments(obj.attachments),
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
 * 保存任务卡：id 缺省或显式 null 新建（randomUUID），有 id 更新（保留 createdAt；directory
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
    /** 小任务执行标记（2026-12-17）：可选布尔，显式传入才覆盖（前端不传时保留卡上既有标记） */
    quickTrack?: boolean
    /** 自动交付标记（2026-12-23 方案 B）：可选布尔，显式传入才覆盖（前端不传时保留卡上既有标记） */
    autoDeliver?: boolean
    /** 已发起会话列表；可选——显式传入才覆盖（前端不传时不清掉已记录的会话） */
    sessions?: TaskCardSession[]
    /** 附件元数据列表；可选——显式传入才覆盖（不传时保留卡上既有附件，不被保存动作清空） */
    attachments?: TaskCardAttachment[]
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
  // JSON 传输无法表达 undefined，客户端显式 id:null 必须与缺省同语义，否则误走更新分支。
  // 实锤：2026-12-16T09:57:35Z 前端传 id:null 抛「任务卡不存在: null」，null/undefined 一律视为新建。
  if (input.id != null) {
    const target = cards.find((c) => c.id === input.id)
    if (!target) throw new Error(`任务卡不存在: ${input.id}`)
    target.title = title
    target.description = description
    target.leader = leader
    target.members = members
    if (input.directory !== undefined) target.directory = input.directory
    // sessions 与 directory 同一覆盖语义：仅显式传入时覆盖，传入值先归一（脏数据不落盘）
    if (input.sessions !== undefined) target.sessions = normalizeSessions(input.sessions)
    // attachments 与 sessions 完全一致：不传保留既有附件，显式传入先归一后覆盖
    if (input.attachments !== undefined) target.attachments = normalizeAttachments(input.attachments)
    // quickTrack 同一覆盖语义（2026-12-17 小任务）：仅显式传入时覆盖，不传保留卡上既有标记
    if (input.quickTrack !== undefined) target.quickTrack = input.quickTrack === true
    // autoDeliver 同 quickTrack 覆盖语义（2026-12-23 方案 B）：仅显式传入时覆盖，按 === true 归一
    if (input.autoDeliver !== undefined) target.autoDeliver = input.autoDeliver === true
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
    // 新建卡不传附件归 []（JSON 缺省），传入值同样先归一
    attachments: input.attachments === undefined ? [] : normalizeAttachments(input.attachments),
    // 小任务标记缺省 false（合法键非 undefined，消费侧严格 === true 判读）
    quickTrack: input.quickTrack === true,
    // 自动交付标记缺省 false（2026-12-23 方案 B）：合法键非 undefined，消费侧严格 === true 判读
    autoDeliver: input.autoDeliver === true,
    // 任务生命周期状态（2026-12-29）：新建卡待办，首个状态流转由 taskboard.status 写入并记历史
    status: "todo",
    statusReason: "",
    statusHistory: [],
    createdAt: now,
    updatedAt: now,
  }
  cards.push(card)
  await writeCards(path, cards)
  return card
}
/**
 * 附件业务错误码：必须与 rpc.ts 三个附件方法的 errors 声明同名。
 * RPC 边界只认 errors 里声明过的名字，不声明就只能收到英文 rpc.internal。
 */
export type AttachmentErrorCode = "attachment_too_large" | "attachment_invalid" | "attachment_not_found"
/**
 * 附件业务错误：带业务码的中文错误。handlers 捕获后转成 ctx.error(code, message)，
 * 让前端拿到「附件超过 5MB 上限」这类可读提示，而不是被吞成 "RPC call failed"。
 * 「附件内容为空」没有对应业务码，继续抛普通 Error（走 rpc.internal），不硬凑业务码。
 */
export class AttachmentError extends Error {
  readonly code: AttachmentErrorCode
  constructor(code: AttachmentErrorCode, message: string) {
    super(message)
    this.name = "AttachmentError"
    this.code = code
  }
}
/**
 * 附件存储根：与 taskboard.json 同目录的 attachments/ 子目录。
 * 跟着 deps.taskboardPath 注入走（测试可整体指到临时目录），
 * 落在 amui/** 备份白名单内，附件自动进备份，无需改 backup.ts。
 */
function attachmentsRoot(taskboardPath: string): string {
  return nodePath.join(nodePath.dirname(taskboardPath), "attachments")
}
/** 单附件上限 5 MiB：前后端都拦，防止一次上传把插件进程内存撑爆 */
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024
/** 附件 id 形态：uuid v4 小写（目录名即 id，先卡死字符集，路径穿越连门都进不来） */
const ATTACHMENT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
/** 附件目录内的元数据文件名：隐藏名，避免与用户附件重名（队长裁决 2026-12-15） */
const ATTACHMENT_META_FILE = ".amui-meta.json"
/** 文件名上限（码点）：过长会撑爆文件系统名长限制，也会在 UI 上挤成一团 */
const MAX_ATTACHMENT_NAME_CODEPOINTS = 120
/** 扩展名最多 20 码点，超过视为无后缀（防 "a.超长尾巴" 被当后缀后主干被清空） */
const MAX_ATTACHMENT_EXTENSION_CODEPOINTS = 20
/**
 * 拆分主干与扩展名：extension 不含点；无有效后缀时返回空串。
 * 点在首位（.bashrc 这类隐藏名）或点在最末（"a."）都按无后缀处理——
 * 隐藏名整体是主干，不该被当成"后缀"截掉。
 */
function splitAttachmentExtension(name: string): { stem: string; extension: string } {
  const lastDot = name.lastIndexOf(".")
  if (lastDot <= 0) return { stem: name, extension: "" }
  const extension = name.slice(lastDot + 1)
  if (extension === "") return { stem: name, extension: "" }
  if (Array.from(extension).length > MAX_ATTACHMENT_EXTENSION_CODEPOINTS) return { stem: name, extension: "" }
  return { stem: name.slice(0, lastDot), extension }
}
/**
 * 截断到 120 码点，保留后缀（队长裁决 2026-12-15）：
 * 有有效后缀时主干截到 120 - 后缀码点 - 1（那个 1 是点号），拼回后缀后总长恰好 120；
 * 无后缀时硬截 120；主体截空用 "file" 兜底，避免截出 ".txt" 这种只有后缀的名字。
 * 按码点而非 UTF-16 单元计数，避免把代理对切成乱码。
 */
function truncateAttachmentName(name: string): string {
  if (Array.from(name).length <= MAX_ATTACHMENT_NAME_CODEPOINTS) return name
  const { stem, extension } = splitAttachmentExtension(name)
  if (extension === "") return Array.from(name).slice(0, MAX_ATTACHMENT_NAME_CODEPOINTS).join("")
  const stemLimit = MAX_ATTACHMENT_NAME_CODEPOINTS - Array.from(extension).length - 1
  const keptStem = Array.from(stem).slice(0, Math.max(stemLimit, 0)).join("")
  return `${keptStem === "" ? "file" : keptStem}.${extension}`
}
/**
 * 附件文件名清洗：保留原名可读性（用户与 agent 直接用系统工具打开），但绝不带路径能力。
 * 步骤：反斜杠统一为 / 后取最后一段 → 剔除控制字符与段内 ".." → 去首尾空白与空白名兜底 "file"
 * → 截断到 120 码点（保留后缀）。
 * 与元数据隐藏文件重名不在这里改名：展示名要保用户原样，磁盘避让由 toStoredName 负责。
 * 真正的越界防线仍是 saveAttachment 里的 resolveIn，本函数只负责把名字压成单段。
 */
function sanitizeAttachmentName(name: string): string {
  const raw = typeof name === "string" ? name : ""
  // 反斜杠统一：Windows 形态 ..\..\evil.txt 也必须只取最后一段
  const segments = raw.replaceAll("\\", "/").split("/")
  let base = segments[segments.length - 1] ?? ""
  // 控制字符与段内 ".."：既防 "..%2f" 一类花招，也防 shell 里肉眼不可见的名字
  base = base.replaceAll(/[\u0000-\u001f\u007f]/g, "").replaceAll("..", "").trim()
  if (base === "" || base === ".") base = "file"
  const truncated = truncateAttachmentName(base)
  return truncated === "" || truncated === "." ? "file" : truncated
}
/**
 * 磁盘文件名：平常与展示名一致；只有用户真上传了 `.amui-meta.json` 同名的文件时，
 * 磁盘名加 "-1" 后缀避让（`.amui-meta-1.json`），展示名仍返回用户原样。
 * 磁盘名与展示名的对应关系以 `.amui-meta.json` 的 storedName/name 两字段为准，
 * 绝不靠"扫描目录猜哪个是用户文件"这种模糊规则。
 */
function toStoredName(displayName: string): string {
  if (displayName !== ATTACHMENT_META_FILE) return displayName
  const dot = ATTACHMENT_META_FILE.lastIndexOf(".")
  return `${ATTACHMENT_META_FILE.slice(0, dot)}-1${ATTACHMENT_META_FILE.slice(dot)}`
}
/**
 * 附件 id 校验：第一道防穿越。id 直接当目录名用，不合 uuid 形态一律拒，
 * 这样 "../xxx" 连 resolveIn 都不需要出场就被挡掉。
 */
function assertAttachmentId(id: string): void {
  if (typeof id !== "string" || !ATTACHMENT_ID_PATTERN.test(id)) {
    throw new AttachmentError("attachment_invalid", `附件 id 非法: ${JSON.stringify(id)}`)
  }
}
/**
 * base64 解码与体量校验：空串直接拒（空附件没有意义），解码后 0 字节也拒
 * （前端传了非法 base64 会解出空 Buffer），超 5 MiB 拒。
 * Buffer 的 base64 解码对非法字符是静默忽略，所以只能靠解码结果判空，不能靠抛错。
 * 超限抛 AttachmentError（业务码 attachment_too_large），前端才能显示中文原因；
 * 「内容为空」没有对应业务码，保留普通 Error 走 rpc.internal。
 */
function decodeAttachmentBase64(dataBase64: unknown): Buffer {
  if (typeof dataBase64 !== "string" || dataBase64 === "") {
    throw new Error("附件内容为空")
  }
  const bytes = Buffer.from(dataBase64, "base64")
  if (bytes.length === 0) throw new Error("附件内容为空")
  if (bytes.length > MAX_ATTACHMENT_BYTES) throw new AttachmentError("attachment_too_large", "附件超过 5MB 上限")
  return bytes
}
/**
 * 上传附件：落盘到 attachments/<uuid>/<磁盘文件名>，同目录写 `.amui-meta.json` 记元数据。
 * 落盘布局的取舍：一个附件独占一个目录，读取优先按 meta.storedName 定位，
 * 完全不信任前端回传的 name（那是展示用信息，不是定位依据）。
 * 先写内容、再写 meta：meta 是索引，内容落盘失败时不该留下指向空文件的索引；
 * 两次写都是原子写，任何一步失败都不会留下半截文件。
 */
export async function saveAttachment(
  taskboardPath: string,
  input: { name: string; mime: string; dataBase64: string },
): Promise<TaskCardAttachment> {
  const path = assertTaskboardPath(taskboardPath)
  const name = sanitizeAttachmentName(input.name)
  // mime 缺省走通用二进制流：前端（部分浏览器）对未知类型会上报空串
  const mime = typeof input.mime === "string" && input.mime.trim() !== "" ? input.mime.trim() : "application/octet-stream"
  const bytes = decodeAttachmentBase64(input.dataBase64)
  const id = randomUUID()
  const root = attachmentsRoot(path)
  // 磁盘名独立于展示名：只有与元数据隐藏文件重名时才加 -1 避让
  const storedName = toStoredName(name)
  // resolveIn 兜底：id 已卡 uuid 形态、storedName 已压成单段，这里再断一次越界（纵深防御）
  const target = resolveIn(root, `${id}/${storedName}`)
  await atomicWriteBinary(target, bytes)
  const meta: AttachmentMeta = { id, name, storedName, size: bytes.length, mime, createdAt: Date.now() }
  await atomicWrite(nodePath.join(root, id, ATTACHMENT_META_FILE), JSON.stringify(meta, null, 2) + "\n")
  // 回给前端的是展示契约（不含磁盘名）：磁盘布局是实现细节，不往外泄
  return { id: meta.id, name: meta.name, size: meta.size, mime: meta.mime, createdAt: meta.createdAt }
}
/**
 * 读 meta（宽容版）：文件缺失或损坏一律返回空缺省，由调用方回落到目录扫描，
 * 绝不因元数据坏了就读不出附件本体。
 */
async function readAttachmentMeta(dir: string): Promise<{
  name: string
  storedName: string
  mime: string
  createdAt: number
}> {
  const fallback = { name: "", storedName: "", mime: "", createdAt: 0 }
  try {
    const raw = await nodeFs.promises.readFile(nodePath.join(dir, ATTACHMENT_META_FILE), "utf8")
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return fallback
    const obj = parsed as Record<string, unknown>
    return {
      name: typeof obj.name === "string" ? obj.name : "",
      storedName: typeof obj.storedName === "string" ? obj.storedName : "",
      mime: typeof obj.mime === "string" ? obj.mime : "",
      createdAt: typeof obj.createdAt === "number" && Number.isFinite(obj.createdAt) ? obj.createdAt : 0,
    }
  } catch {
    return fallback
  }
}
/**
 * 磁盘名是否可用作定位依据：meta 是外部可改的文件，storedName 不能直接当路径拼，
 * 必须是不含分隔符、非元数据隐藏文件本身的单段名，再由 resolveIn 兜底。
 */
function isUsableStoredName(storedName: string, dir: string): boolean {
  if (storedName === "" || storedName === ATTACHMENT_META_FILE) return false
  if (storedName.includes("/") || storedName.includes("\\")) return false
  if (storedName === "." || storedName === "..") return false
  return existsSync(nodePath.join(dir, storedName))
}
/**
 * 读附件：按 id 找目录 → 优先按 meta.storedName 定位内容文件，
 * meta 缺失/损坏/storedName 不可用时回退到「目录内除 .amui-meta.json 外的首个文件」→ base64 回传。
 * size 与 mime 以服务端为准（stat 与 meta），name 展示用 meta，回退时用真实磁盘名兜底。
 * 目录不存在、目录内没有内容文件一律抛「附件不存在」（前端据此提示并清掉脏卡片记录）。
 * 读取前先 stat 看体积：超上限的文件不读进内存——防有人手工往目录里塞大文件把插件进程撑爆
 * （上传侧已拦 5 MiB，但磁盘是用户可写的，读取侧必须自己再守一道）。
 */
export async function readAttachment(
  taskboardPath: string,
  id: string,
): Promise<TaskCardAttachment & { dataBase64: string }> {
  const path = assertTaskboardPath(taskboardPath)
  assertAttachmentId(id)
  const root = attachmentsRoot(path)
  const dir = resolveIn(root, id)
  if (!existsSync(dir)) throw new AttachmentError("attachment_not_found", "附件不存在")
  const meta = await readAttachmentMeta(dir)
  let storedName = isUsableStoredName(meta.storedName, dir) ? meta.storedName : ""
  if (storedName === "") {
    const entries = await nodeFs.promises.readdir(dir, { withFileTypes: true })
    const contentEntry = entries.find((entry) => entry.isFile() && entry.name !== ATTACHMENT_META_FILE)
    if (contentEntry === undefined) throw new AttachmentError("attachment_not_found", "附件不存在")
    storedName = contentEntry.name
  }
  const target = resolveIn(root, `${id}/${storedName}`)
  const stat = await nodeFs.promises.stat(target)
  // 磁盘侧超限同样给业务码：前端要能显示中文原因，而不是 RPC call failed
  if (stat.size > MAX_ATTACHMENT_BYTES) throw new AttachmentError("attachment_too_large", "附件超过 5MB 上限")
  const bytes = await nodeFs.promises.readFile(target)
  return {
    id,
    name: meta.name !== "" ? meta.name : storedName,
    size: stat.size,
    mime: meta.mime !== "" ? meta.mime : "application/octet-stream",
    createdAt: meta.createdAt,
    dataBase64: bytes.toString("base64"),
  }
}
/**
 * 删附件：目录存在则整棵删掉，不存在幂等返回 { ok: true }。
 * 幂等是必需的——前端删卡后可能重复清理，插件删卡也会再清一遍，重复调用不该报错。
 */
export async function removeAttachment(taskboardPath: string, id: string): Promise<{ ok: true }> {
  const path = assertTaskboardPath(taskboardPath)
  assertAttachmentId(id)
  const dir = resolveIn(attachmentsRoot(path), id)
  if (!existsSync(dir)) return { ok: true }
  await nodeFs.promises.rm(dir, { recursive: true, force: true })
  return { ok: true }
}
/**
 * 删除任务卡：目标不存在抛「任务卡不存在」（组队任务栏要明确知道删没删掉，
 * 与 insights 的幂等删除语义不同）；存在则移除卡片并落盘。
 * 卡删成功后再 best-effort 清理该卡附件目录：附件是卡片私有物，卡没了留着就是垃圾；
 * 但清理失败不能反悔卡的删除结果（卡片已落盘），单条失败只告警。
 */
export async function removeTaskCard(taskboardPath: string, id: string): Promise<{ ok: true }> {
  const path = assertTaskboardPath(taskboardPath)
  const { cards } = await readTaskboardFile(path)
  const target = cards.find((c) => c.id === id)
  if (target === undefined) throw new Error("任务卡不存在")
  await writeCards(path, cards.filter((c) => c.id !== id))
  for (const attachment of target.attachments ?? []) {
    try {
      await removeAttachment(path, attachment.id)
    } catch (error) {
      // 附件清理属收尾动作：脏 id、权限不足都只告警，不影响卡删除结果
      console.warn(`清理任务卡附件失败: ${attachment.id}`, error)
    }
  }
  return { ok: true }
}
/**
 * 任务状态业务错误码：必须与 rpc.ts taskboard.status 的 errors 声明同名。
 * RPC 边界只认 errors 里声明过的名字，不声明就只能收到英文 rpc.internal。
 */
export type TaskStatusErrorCode = "task_status_invalid" | "task_not_found"
/** 任务状态业务错误：handlers 捕获后转成 ctx.error(code, message)，中文提示才能到前端 */
export class TaskStatusError extends Error {
  readonly code: TaskStatusErrorCode
  constructor(code: TaskStatusErrorCode, message: string) {
    super(message)
    this.name = "TaskStatusError"
    this.code = code
  }
}
/**
 * 更新任务卡状态（2026-12-29 任务生命周期）：
 * - 状态不同：更新 status / statusReason / updatedAt，追加状态历史（超出最近 100 条裁最旧）；
 * - 状态相同但原因不同：只更新 statusReason / updatedAt，不追加历史；
 * - 状态与原因都相同：幂等直接返回，不写盘。
 * 读-改-写单次完成 + 原子写（沿用 writeCards 纪律）；id 为空/状态非法/by 或 reason 类型非法
 * 抛 task_status_invalid，任务卡不存在抛 task_not_found。
 */
export async function updateTaskStatus(
  taskboardPath: string,
  input: { id: string; status: string; reason?: string; by?: string },
): Promise<TaskCard> {
  const path = assertTaskboardPath(taskboardPath)
  const id = typeof input?.id === "string" ? input.id : ""
  if (id === "") throw new TaskStatusError("task_status_invalid", "任务卡 id 不能为空")
  const status = input.status
  if (!isTaskStatus(status)) {
    throw new TaskStatusError("task_status_invalid", `任务状态非法: ${JSON.stringify(status)}`)
  }
  if (input.by !== undefined && input.by !== "auto" && input.by !== "user") {
    throw new TaskStatusError("task_status_invalid", `状态触发者非法: ${JSON.stringify(input.by)}`)
  }
  const by: "auto" | "user" = input.by === "user" ? "user" : "auto"
  if (input.reason !== undefined && typeof input.reason !== "string") {
    throw new TaskStatusError("task_status_invalid", "状态原因必须是字符串")
  }
  const reason = input.reason ?? ""
  const { cards } = await readTaskboardFile(path)
  const target = cards.find((c) => c.id === id)
  if (target === undefined) throw new TaskStatusError("task_not_found", `任务卡不存在: ${id}`)
  const from: TaskStatus = isTaskStatus(target.status) ? target.status : "todo"
  const currentReason = typeof target.statusReason === "string" ? target.statusReason : ""
  if (from === status && currentReason === reason) return target
  const now = Date.now()
  if (from !== status) {
    const history = normalizeStatusHistory(target.statusHistory)
    history.push({ from, to: status, at: now, by, reason })
    target.statusHistory = history.length > MAX_STATUS_HISTORY
      ? history.slice(history.length - MAX_STATUS_HISTORY)
      : history
  }
  target.status = status
  target.statusReason = reason
  target.updatedAt = now
  await writeCards(path, cards)
  return target
}
