import { existsSync } from "node:fs"
import { readFile, readdir, rm } from "node:fs/promises"
import nodePath from "node:path"
import { resolveIn } from "./guard.ts"
import { atomicWrite } from "./files.ts"

/**
 * agent name 白名单正则：仅字母、数字、下划线、连字符（与 skills 的 id 同一规则）。
 * `.` / `..` / 空串 / 路径分隔符 / 空格 / `.md` 后缀一律不匹配，
 * 路径穿越在正则层被拦下，resolveIn 仅作兜底防线（白名单前置校验同一模式）。
 */
const AGENT_NAME_RE = /^[\w-]+$/

/** name 校验：不匹配白名单正则时抛错，错误信息含原值便于定位 */
export function assertAgentName(name: string): void {
  if (typeof name !== "string" || !AGENT_NAME_RE.test(name)) {
    throw new Error(`非法 agent name: ${JSON.stringify(name)}（仅允许字母、数字、下划线、连字符）`)
  }
}

/**
 * agent 文件的两个候选目录名：OpenCode 历史上单数 `agent/` 与复数 `agents/` 都出现过，
 * 本机实测复数目录存在、单数不存在——读和列表两个目录名都兼容（合并去重），
 * 新文件统一写复数 `agents/`；单数目录下已有的文件编辑时原位写回（不产生两份）。
 */
const AGENT_DIRS = ["agents", "agent"] as const
/** 新建文件的落盘目录（复数，当前文档约定的目录名） */
const PRIMARY_AGENT_DIR = "agents"

/** agents.list.files 的条目：agent 名（文件名去 .md）+ 文件绝对路径 */
export interface AgentFileEntry {
  name: string
  path: string
}

/**
 * 列文件 agent：扫 configHome/agents/*.md 与 configHome/agent/*.md（两个目录名都兼容），
 * 合并去重——同名文件两目录都存在时取复数 agents/ 的那份（与服务端读取优先级一致）；
 * 目录缺失视为空数组；非 .md 文件与子目录（isFile 过滤）不收录；结果按 name 排序。
 */
export async function listAgentFiles(configHome: string): Promise<AgentFileEntry[]> {
  const items: AgentFileEntry[] = []
  for (const dirName of AGENT_DIRS) {
    const dir = resolveIn(configHome, dirName)
    if (!existsSync(dir)) continue
    // withFileTypes 拿到 Dirent：isFile() 过滤掉子目录（目录条目 readFile 会抛 EISDIR）
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue
      const name = entry.name.slice(0, -".md".length)
      // 同名去重：复数 agents/ 先扫（AGENT_DIRS 首位），单数目录里的同名文件跳过
      if (items.some((item) => item.name === name)) continue
      items.push({ name, path: nodePath.join(dir, entry.name) })
    }
  }
  items.sort((a, b) => a.name.localeCompare(b.name))
  return items
}

/**
 * 定位 agent 文件：按 AGENT_DIRS 顺序找第一个存在的 `<dir>/<name>.md`。
 * 都不存在时返回复数目录的路径（供 write/remove 使用）。
 * name 必须先过 assertAgentName（调用方负责，本函数不重复校验）。
 */
function locateAgentFile(configHome: string, name: string): string {
  for (const dirName of AGENT_DIRS) {
    const target = resolveIn(configHome, nodePath.join(dirName, `${name}.md`))
    if (existsSync(target)) return target
  }
  return resolveIn(configHome, nodePath.join(PRIMARY_AGENT_DIR, `${name}.md`))
}

/** 读文件的统一三态结果（与身份文件/笔记的返回形状一致） */
export interface AgentFileText {
  exists: boolean
  text: string
}

/**
 * 读 agent 定义文件：复数 agents/ 优先，回落单数 agent/（旧目录名兼容）。
 * 目录或文件缺失返回 { exists: false, text: "" }（新建态）；name 过白名单正则 + resolveIn 兜底。
 */
export async function readAgentFile(configHome: string, name: string): Promise<AgentFileText> {
  assertAgentName(name)
  const target = locateAgentFile(configHome, name)
  if (!existsSync(target)) return { exists: false, text: "" }
  return { exists: true, text: await readFile(target, "utf8") }
}

/**
 * 写 agent 定义文件（覆盖语义，整文件原文写回）。
 * 新文件落复数 agents/；已存在于单数 agent/ 的文件原位写回（编辑不产生两份）。
 * name 过白名单正则 + resolveIn 兜底；目录缺失由 atomicWrite 自动 mkdir -p。
 */
export async function writeAgentFile(configHome: string, name: string, text: string): Promise<{ ok: true }> {
  assertAgentName(name)
  const target = locateAgentFile(configHome, name)
  await atomicWrite(target, text)
  return { ok: true }
}

/**
 * 删除 agent 定义文件：两个目录里的同名文件一并删除（避免删一份残留另一份）。
 * name 过白名单正则 + resolveIn 兜底；目标不存在时幂等成功。
 */
export async function removeAgentFile(configHome: string, name: string): Promise<{ ok: true }> {
  assertAgentName(name)
  for (const dirName of AGENT_DIRS) {
    const target = resolveIn(configHome, nodePath.join(dirName, `${name}.md`))
    await rm(target, { force: true })
  }
  return { ok: true }
}
