import { existsSync, readFileSync, statSync } from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { atomicWrite } from "./files.ts"
import { DEFAULT_DOC_ROOTS, resolveIn, type DocRootSpec } from "./guard.ts"
import type { ProjectDocsRoots } from "./projectDocs.ts"

/**
 * 目录配置服务（2026-12-31）：把插件读取的 4 个业务目录做成可配置。
 * 存储文件 <configHome>/amui/directories.json，由插件每次请求现读，保存后立即生效；
 * 全局配置目录（configHome 自身）与 OpenChamber 记忆文件只读展示，不参与配置。
 */

/** 配置文件在 configHome 下的相对位置 */
const DIRECTORIES_RELATIVE = "amui/directories.json"
/** 路径长度上限（与 projects.ts / projectDocs.ts 同口径） */
const MAX_PATH_LENGTH = 4096

/** 可配置的 4 个目录键 */
export type DirectoryKey = "api" | "projectDoc" | "apollo" | "project"

/** 4 个目录的生效路径 */
export interface DirectoryConfig {
  api: string
  projectDoc: string
  apollo: string
  project: string
}

/** directories.write 的入参（空串表示恢复默认） */
export interface DirectoryWriteInput {
  api: string
  projectDoc: string
  apollo: string
  project: string
}

/** directories.read 的单个展示项 */
export interface DirectoryItem {
  key: string
  label: string
  usage: string
  path: string
  defaultPath: string
  exists: boolean
  editable: boolean
}

/** directories.read 的返回 */
export interface DirectoryReadResult {
  home: string
  configPath: string
  items: DirectoryItem[]
}

/** 目录配置业务错误：handler 用 ctx.error("directory_invalid", message) 透传中文原因 */
export class DirectoryConfigError extends Error {
  readonly code = "directory_invalid" as const
  constructor(message: string) {
    super(message)
    this.name = "DirectoryConfigError"
  }
}

const DIRECTORY_KEYS: readonly DirectoryKey[] = ["api", "projectDoc", "apollo", "project"]

/** 每个目录键的中文名称与用途说明（前端目录配置页展示） */
const META: Record<DirectoryKey, { label: string; usage: string }> = {
  api: {
    label: "接口文档根",
    usage: "首页文档树「接口文档」分组、工作台文档管理器接口文档套、VSCode 打开白名单（收 .http / .md）",
  },
  projectDoc: {
    label: "方案文档根",
    usage: "首页文档树「方案文档」分组、工作台文档管理器项目文档套",
  },
  apollo: {
    label: "Apollo 配置根",
    usage: "首页文档树「Apollo 配置」分组、工作台文档管理器 Apollo 套（收 .properties / .yml / .yaml / .xml / .sql / .md）",
  },
  project: {
    label: "项目根目录",
    usage: "仪表盘项目概览（只认含 .git 的一级与二级目录）、文档树「项目文档」分组、VSCode 打开整个项目",
  },
}

/** 默认目录：锚定当前用户主目录展开 */
export function defaultDirectories(): DirectoryConfig {
  const home = nodeOs.homedir()
  const base = nodePath.join(home, "Documents", "Project")
  return {
    api: nodePath.join(base, "api_doc"),
    projectDoc: nodePath.join(base, "project_doc"),
    apollo: nodePath.join(base, "apollo_config"),
    project: nodePath.join(home, "Desktop", "WorkStation"),
  }
}

/** 配置文件绝对路径（经 resolveIn 防穿越） */
export function directoriesFilePath(configHome: string): string {
  return resolveIn(configHome, DIRECTORIES_RELATIVE)
}

/** 是否为已存在的目录（stat 失败按 false 兜底） */
function isDirectory(target: string): boolean {
  try {
    return statSync(target).isDirectory()
  } catch {
    return false
  }
}

/**
 * 解析单个路径值：
 * - 空串/全空白 → null（调用方按「恢复默认/使用默认」处理）；
 * - strict=false（读取配置时）：非法返回 null 由调用方回退默认，不抛错；
 * - strict=true（写入校验时）：非法抛 DirectoryConfigError 中文原因。
 * 规则：长度上限 4096、不含 NUL、不含 ".." 段、必须以 / 或 ~ 开头，~ 展开为 home 后 resolve。
 */
function parsePathValue(raw: unknown, label: string, strict: boolean): string | null {
  const fail = (message: string): null => {
    if (strict) throw new DirectoryConfigError(message)
    return null
  }
  if (typeof raw !== "string") return fail(`${label}路径必须是字符串`)
  const text = raw.trim()
  if (text === "") return null
  if (text.length > MAX_PATH_LENGTH) return fail(`${label}路径过长（上限 ${MAX_PATH_LENGTH} 字符）`)
  if (text.includes("\0")) return fail(`${label}路径含非法字符`)
  const normalized = text.replaceAll("\\", "/")
  if (normalized.split("/").some((segment) => segment === "..")) {
    return fail(`${label}路径含 ".." 段，拒绝路径穿越`)
  }
  let expanded: string
  if (normalized === "~") expanded = nodeOs.homedir()
  else if (normalized.startsWith("~/")) expanded = nodePath.join(nodeOs.homedir(), normalized.slice(2))
  else if (normalized.startsWith("/")) expanded = normalized
  else return fail(`${label}路径必须是绝对路径或以 ~/ 开头`)
  return nodePath.resolve(expanded)
}

/**
 * 读取目录配置：文件缺失、JSON 损坏、非对象、字段非法一律回退默认值，不抛错。
 * 读取时不要求目录存在（目录被删时文档树自然为空），存在性由 directories.read 的 exists 反映。
 */
export function readDirectoryConfig(configHome: string): DirectoryConfig {
  const defaults = defaultDirectories()
  let parsed: unknown
  try {
    parsed = JSON.parse(readFileSync(directoriesFilePath(configHome), "utf8"))
  } catch {
    return defaults
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return defaults
  const record = parsed as Record<string, unknown>
  const out: DirectoryConfig = { ...defaults }
  for (const key of DIRECTORY_KEYS) {
    const value = parsePathValue(record[key], META[key].label, false)
    if (value !== null) out[key] = value
  }
  return out
}

/**
 * 写入目录配置：四个字段全部校验通过才原子写；任一失败不写盘。
 * 空串表示恢复默认，该键不写入文件（读取时回退默认）。
 * 非空路径必须存在且是目录，写入文件的是 ~ 展开后的绝对路径。
 */
export async function writeDirectoryConfig(
  configHome: string,
  input: DirectoryWriteInput,
): Promise<{ ok: true }> {
  const defaults = defaultDirectories()
  const payload: Record<string, unknown> = { version: 1 }
  for (const key of DIRECTORY_KEYS) {
    const label = META[key].label
    const value = parsePathValue(input[key], label, true)
    if (value === null) continue
    let stat
    try {
      stat = statSync(value)
    } catch {
      throw new DirectoryConfigError(`${label}目录不存在: ${value}`)
    }
    if (!stat.isDirectory()) throw new DirectoryConfigError(`${label}路径不是目录: ${value}`)
    // 与默认路径相同视为默认：不写入文件，避免默认值变化后被旧值钉死
    if (value === defaults[key]) continue
    payload[key] = value
  }
  await atomicWrite(directoriesFilePath(configHome), JSON.stringify(payload, null, 2) + "\n")
  return { ok: true }
}

/**
 * 解析 docs.* / workspace.projects 使用的根清单：
 * 有测试注入时直接返回注入值；否则现读 directories.json，
 * 把 DEFAULT_DOC_ROOTS 中 httpfile / apollo / project 的 root 替换为配置值，
 * global 固定为 configHome（不参与配置），includes / excludes 等白名单字段保持不变。
 */
export function resolveDocRoots(configHome: string, injected?: readonly DocRootSpec[]): readonly DocRootSpec[] {
  if (injected) return injected
  const dirs = readDirectoryConfig(configHome)
  const overrides: Record<string, string> = {
    httpfile: dirs.api,
    apollo: dirs.apollo,
    project: dirs.project,
  }
  return DEFAULT_DOC_ROOTS.map((spec) => {
    const root = overrides[spec.id]
    return root === undefined ? spec : { ...spec, root }
  })
}

/** 解析 projectDocs.tree 使用的三个文档根（api / projectDoc / apollo 均取配置值） */
export function resolveProjectDocsRoots(configHome: string): ProjectDocsRoots {
  const dirs = readDirectoryConfig(configHome)
  return { api: dirs.api, projectDoc: dirs.projectDoc, apollo: dirs.apollo }
}

/**
 * 构建 directories.read 返回：前 4 项为可配置目录（当前生效路径、默认路径、是否存在），
 * 后 2 项为只读展示的全局配置目录与 OpenChamber 记忆文件。
 */
export function buildDirectoryReadResult(configHome: string, memoryPath: string): DirectoryReadResult {
  const dirs = readDirectoryConfig(configHome)
  const defaults = defaultDirectories()
  const items: DirectoryItem[] = []
  for (const key of DIRECTORY_KEYS) {
    const path = dirs[key]
    items.push({
      key,
      label: META[key].label,
      usage: META[key].usage,
      path,
      defaultPath: defaults[key],
      exists: isDirectory(path),
      editable: true,
    })
  }
  items.push({
    key: "global",
    label: "全局配置目录",
    usage: "opencode.json、AGENTS.md、skills/、commands/、agents/ 与 amui 数据文件（插件自身数据存储所在，只读）",
    path: configHome,
    defaultPath: configHome,
    exists: isDirectory(configHome),
    editable: false,
  })
  items.push({
    key: "memory",
    label: "OpenChamber 记忆文件",
    usage: "长期记忆页读写（单个文件，只读）",
    path: memoryPath,
    defaultPath: memoryPath,
    exists: existsSync(memoryPath),
    editable: false,
  })
  return { home: nodeOs.homedir(), configPath: directoriesFilePath(configHome), items }
}
