/**
 * MCP 服务器配置的形状校验（读路径纯函数，零副作用）。
 *
 * 实测依据（OpenCode 2.3.2，@opencode/schema 的 config/mcp.js 与 mcp.js）：
 * - 官方形态：顶层 mcp = { timeout?, servers?: Record<name, ServerConfig> }
 * - ServerConfig 是按 type 判别的联合：local（必填 type + command: string[]）| remote（必填 type + url: string），
 *   启用语义字段是 disabled（可选布尔），没有 enabled 字段（服务端会剥掉）
 * - 本机用户文件是旧兼容形态：mcp 直接是服务器字典（无 servers 层），
 *   服务端能兼容读取（GET /api/mcp 能列出该形态的条目），未知字段 enabled 被剥掉
 *
 * normalizeMcpServers 统一这两种形态做读校验：
 * 合法条目原样提取（未知字段保留，供迁移写回不丢数据），非法条目标 bad 并给出原因，不抛错、不静默丢弃。
 * 前端 src/stores/opencode.js 的 mcpServersView 与本函数同规则（镜像先例：stripJsonc 与前端
 * src/utils/jsonc.js 保持一致，规则由本文件测试固化）；写路径统一写官方形态 mcp.servers。
 */

/** 单个规范化后的服务器条目 */
export interface NormalizedMcpServer {
  /** 服务器名（配置字典的键） */
  name: string
  /** 类型：local / remote；条目不是对象或缺少 type 时为 unknown */
  type: "local" | "remote" | "unknown"
  /** 原始条目对象（引用共享，调用方不得原地修改；未知字段原样保留） */
  config: Record<string, unknown>
  /** bad 条目的原始值原样保留（可能是非对象值，如字符串/数组/null）；合法条目无此字段。
   *  存在目的：非对象条目 config 只能是 {}，若不带 raw，前端全量写回时会把原值静默改写成 {} */
  raw?: unknown
  /** true = 形状非法（与官方 ServerConfig schema 不符），UI 应提示「配置异常」 */
  bad: boolean
  /** bad 条目的原因说明；合法条目无此字段 */
  error?: string
}

/** normalizeMcpServers 的返回：source 说明数据来自哪一层 */
export interface NormalizeMcpServersResult {
  servers: NormalizedMcpServer[]
  /** servers = 官方 mcp.servers 层；legacy = 顶层字典兼容形态；none = 无 mcp 数据 */
  source: "servers" | "legacy" | "none"
}

/** 普通对象判定（排除数组与 null） */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * 解析单个服务器条目：与官方 ServerConfig schema 同规则。
 * local 要求 command 是字符串数组（schema 允许空数组，空命令运行时才会 failed，不算形状错误）；
 * remote 要求 url 是字符串；type 仅接受 local/remote；未知字段一律保留。
 */
function normalizeEntry(name: string, raw: unknown): NormalizedMcpServer {
  if (!isPlainObject(raw)) {
    // config 字段类型限定为对象，非对象原值放 raw 保留，避免写回时被改写成 {}
    return { name, type: "unknown", config: {}, raw, bad: true, error: "条目必须是对象" }
  }
  const type = raw.type
  if (type === "local") {
    const command = raw.command
    const ok = Array.isArray(command) && command.every((item) => typeof item === "string")
    if (!ok) {
      return { name, type: "local", config: raw, bad: true, error: "local 条目的 command 必须是字符串数组" }
    }
    return { name, type: "local", config: raw, bad: false }
  }
  if (type === "remote") {
    const url = raw.url
    if (typeof url !== "string") {
      return { name, type: "remote", config: raw, bad: true, error: "remote 条目的 url 必须是字符串" }
    }
    return { name, type: "remote", config: raw, bad: false }
  }
  if (typeof type !== "string") {
    return { name, type: "unknown", config: raw, bad: true, error: "缺少 type 字段（须为 local 或 remote）" }
  }
  return { name, type: "unknown", config: raw, bad: true, error: `type 须为 local 或 remote，实际为 ${type}` }
}

/**
 * 读校验 mcp 字段：统一官方 servers 层与顶层字典兼容形态。
 * servers 层存在时以它为准（忽略顶层其余键，与服务端合并视图行为一致）；
 * 否则顶层键里除 servers/timeout（官方保留键）外都视为兼容形态的服务器条目。
 * 输出按 name 升序排序，保证 UI 列表稳定。
 */
export function normalizeMcpServers(raw: unknown): NormalizeMcpServersResult {
  if (!isPlainObject(raw)) {
    return { servers: [], source: "none" }
  }
  // 官方 servers 层优先；层本身非对象时按空层处理（不回落到顶层，避免同一条目双源歧义）
  if ("servers" in raw) {
    const layer = raw.servers
    const entries = isPlainObject(layer) ? Object.entries(layer) : []
    return {
      servers: entries.map(([name, value]) => normalizeEntry(name, value)).sort((a, b) => (a.name < b.name ? -1 : 1)),
      source: "servers",
    }
  }
  // 顶层字典兼容形态：servers/timeout 是官方保留键，不当作服务器条目
  const entries = Object.entries(raw).filter(([key]) => key !== "servers" && key !== "timeout")
  return {
    servers: entries.map(([name, value]) => normalizeEntry(name, value)).sort((a, b) => (a.name < b.name ? -1 : 1)),
    source: "legacy",
  }
}
