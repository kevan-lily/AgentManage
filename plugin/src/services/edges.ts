import { copyFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import nodeFs from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { atomicWrite } from "./files.ts"
import { listInsights, parseInsightsFile } from "./insights.ts"

/**
 * 单条语义边：连接两个思维片段（insight）节点的有向边，由 LLM 批量生成。
 * a / b 为 insights.json 中的条目 id，reason 是建立这条边的一句话理由。
 */
export interface GraphEdge {
  a: string
  b: string
  reason: string
}

/**
 * edges.json 文件结构。generatedAt=0 语义=从未生成过语义边
 * （RPC objectShape 校验 typeof==='number'，null 过不了，故用 0 表示空态而非 null）。
 */
export interface GraphEdgesFile {
  version: number
  generatedAt: number
  model: string
  edges: GraphEdge[]
}

/** 语义边数量上限（防 LLM 幻觉爆炸式写盘） */
const EDGES_MAX_COUNT = 500

/** 单条 reason 最大字符数（中文一字一符） */
const REASON_MAX_LENGTH = 200

/** 空态工厂：文件缺失或损坏时返回（generatedAt=0 表示从未生成） */
function emptyEdgesFile(): GraphEdgesFile {
  return { version: 1, generatedAt: 0, model: "", edges: [] }
}

/** 默认存储路径：与 insights.json 同目录（图谱数据集中存放，写入必须原子替换 + 损坏备份） */
export function defaultEdgesPath(): string {
  return nodePath.join(nodeOs.homedir(), ".config", "opencode", "amui", "insights", "edges.json")
}

/**
 * 解析 edges.json 原文为结构化数据（严格版）。
 * 非法 JSON、顶层非对象、version !== 1、edges 不是数组都抛错——
 * readEdgesFile 在外层 catch 后按空态处理，写路径用同一解析判断「原文件是否损坏」
 * 来决定写前是否留备份。未知 version 视为损坏，防止未来格式被本插件静默清空重写。
 */
export function parseEdgesFile(raw: string): GraphEdgesFile {
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new Error("edges.json 不是合法 JSON")
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("edges.json 顶层必须是 JSON 对象")
  }
  const obj = parsed as Record<string, unknown>
  if (obj.version !== 1) {
    throw new Error(`edges.json version 必须为 1（实际 ${JSON.stringify(obj.version)}）`)
  }
  if (!Array.isArray(obj.edges)) {
    throw new Error("edges.json edges 必须是数组")
  }
  return {
    version: 1,
    generatedAt:
      typeof obj.generatedAt === "number" && Number.isFinite(obj.generatedAt) ? obj.generatedAt : 0,
    model: typeof obj.model === "string" ? obj.model : "",
    edges: obj.edges.map(normalizeEdge),
  }
}

/**
 * 边字段宽容归一：字段残缺时补空串而不是抛错（list 不因此炸页）。
 * 与 insights 的 normalizeEntry 同一纪律：读路径容错，写路径再严格把关。
 */
function normalizeEdge(raw: unknown): GraphEdge {
  const obj = typeof raw === "object" && raw !== null ? (raw as Record<string, unknown>) : {}
  return {
    a: typeof obj.a === "string" ? obj.a : "",
    b: typeof obj.b === "string" ? obj.b : "",
    reason: typeof obj.reason === "string" ? obj.reason : "",
  }
}

/**
 * 读 edges.json（容错版）：文件缺失或损坏一律返回空态（generatedAt=0、edges=[]），
 * 绝不抛错也绝不写回——损坏原文件在写路径才处理（写前先留备份再覆盖）。
 */
export async function readEdgesFile(edgesPath: string): Promise<GraphEdgesFile> {
  if (!existsSync(edgesPath)) return emptyEdgesFile()
  try {
    return parseEdgesFile(await nodeFs.promises.readFile(edgesPath, "utf8"))
  } catch {
    return emptyEdgesFile()
  }
}

/** 列语义边：读全量 edges.json；缺失/损坏降级空态（generatedAt=0=从未生成） */
export async function listEdges(edgesPath: string): Promise<GraphEdgesFile> {
  return readEdgesFile(edgesPath)
}

/**
 * 损坏检测：当前文件存在且 parseEdgesFile 失败时返回 true（写路径据此留备份）。
 * 文件缺失或完好返回 false。
 */
async function isCorruptOnDisk(edgesPath: string): Promise<boolean> {
  if (!existsSync(edgesPath)) return false
  try {
    parseEdgesFile(await nodeFs.promises.readFile(edgesPath, "utf8"))
    return false
  } catch {
    return true
  }
}

/**
 * 检测 insights 片段文件异常状态：返回异常描述文案，完好返回 null。
 * 检测规则与 insights.ts 的私有 isCorruptOnDisk 行为对齐（那边不导出，这里借它
 * 导出的严格解析器 parseInsightsFile 自建同款，不改 insights.ts 的导出面）：
 * 缺失（existsSync false）或按 insights.json 严格规则解析失败（非法 JSON / 顶层
 * 非对象 / version 非 1 / entries 非数组）均视为异常。
 */
async function describeInsightsProblem(insightsPath: string): Promise<string | null> {
  if (!existsSync(insightsPath)) return "文件缺失"
  try {
    parseInsightsFile(await nodeFs.promises.readFile(insightsPath, "utf8"))
    return null
  } catch {
    return "文件损坏（无法按 insights.json 严格格式解析）"
  }
}

/**
 * 落盘：损坏文件先复制 edges.json.bak-<时间戳> 留底再覆盖（满足「绝不覆盖写回
 * 损坏前无备份的文件」）；完好或缺失文件直接写，不产生备份垃圾。
 * 原子替换走 atomicWrite（同目录 tmp + rename，写失败时原文件保持不动）。
 */
async function writeEdges(edgesPath: string, file: GraphEdgesFile): Promise<void> {
  if (await isCorruptOnDisk(edgesPath)) {
    await copyFile(edgesPath, `${edgesPath}.bak-${Date.now()}`)
  }
  await atomicWrite(edgesPath, JSON.stringify(file, null, 2) + "\n")
}

/**
 * 保存语义边：全量替换非合并（LLM 每次批量生成后整体重写）。
 * 前置守卫：insights 片段文件缺失或损坏时抛错拒绝落盘——悬空 id 无法可靠校验属于
 * 异常态，宁可拒绝也不得把完好旧图误判成「全部悬空」而静默清空。
 * 之后流程：读 insights.json 取合法 id 集 → 过滤悬空边（任一端 id 不存在则整条丢弃）
 * → 校验（数量 ≤500、reason ≤200 字、两端非空且不同），任一不通过抛错拒绝、不落盘
 * → 原子替换写盘。saved=过滤悬空后实际落盘条数。
 * generatedAt 缺省取当前时间（落盘成功即视为完成一次生成，保证 saved 文件非 0，
 * 与「0=从未生成」的裁决语义自洽）；model 缺省空串。
 */
export async function saveEdges(
  edgesPath: string,
  insightsPath: string,
  input: { generatedAt?: number; model?: string; edges: Array<{ a: string; b: string; reason: string }> },
): Promise<{ ok: true; saved: number }> {
  const problem = await describeInsightsProblem(insightsPath)
  if (problem !== null) {
    throw new Error(`无法读取 insights 片段文件（${problem}），已拒绝保存语义边: ${insightsPath}`)
  }
  const knownIds = new Set((await listInsights(insightsPath)).map((e) => e.id))
  // 悬空过滤：两端均为非空字符串、且任一端不在合法 id 集的边整条丢弃。
  // 空串/非字符串端不算「悬空」而是「非法」——保留进 kept 交给下方校验抛错，不静默吞掉。
  const kept = input.edges.filter((e) => {
    const aPresent = typeof e.a === "string" && e.a !== ""
    const bPresent = typeof e.b === "string" && e.b !== ""
    if (aPresent && bPresent && (!knownIds.has(e.a) || !knownIds.has(e.b))) return false
    return true
  })
  if (kept.length > EDGES_MAX_COUNT) {
    throw new Error(`语义边最多 ${EDGES_MAX_COUNT} 条（实际 ${kept.length} 条）`)
  }
  const normalized = kept.map((e) => ({
    a: typeof e.a === "string" ? e.a : "",
    b: typeof e.b === "string" ? e.b : "",
    reason: typeof e.reason === "string" ? e.reason : "",
  }))
  for (const e of normalized) {
    if (e.a === "") throw new Error("语义边起点 a 不能为空")
    if (e.b === "") throw new Error("语义边终点 b 不能为空")
    if (e.a === e.b) throw new Error(`语义边两端不能相同: ${e.a}`)
    if (e.reason.length > REASON_MAX_LENGTH) {
      throw new Error(
        `语义边 reason 不得超过 ${REASON_MAX_LENGTH} 字（实际 ${e.reason.length} 字）: ${JSON.stringify(e.reason)}`,
      )
    }
  }
  const generatedAt =
    typeof input.generatedAt === "number" && Number.isFinite(input.generatedAt)
      ? input.generatedAt
      : Date.now()
  const model = typeof input.model === "string" ? input.model : ""
  await writeEdges(edgesPath, { version: 1, generatedAt, model, edges: normalized })
  return { ok: true, saved: normalized.length }
}
