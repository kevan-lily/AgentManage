import { existsSync, statSync } from "node:fs"
import { readFile, readdir, rm } from "node:fs/promises"
import nodePath from "node:path"
import { resolveIn } from "./guard.ts"
import { atomicWrite } from "./files.ts"
import { parseJsonc } from "./config.ts"
import { parseFrontmatter, encodeFrontmatterValue } from "./skills.ts"

// ===== 区域一：最近项目记忆（configHome/amui/projects.json）=====
// 仅作前端「最近项目」持久化记忆，不参与任何文件系统定位，因此 directory 不做路径白名单，
// 只校验非空与长度上限（写入内容仍是受控 JSON，不存在注入面）。

/** 记忆文件在 configHome 下的相对位置（amui/ 目录与记忆笔记/known-skills 同区） */
const PROJECTS_MEMORY_RELATIVE = nodePath.join("amui", "projects.json")
/** 记忆条目上限：超出时裁掉最旧（列表尾部）条目，防止文件无限增长 */
const MAX_REMEMBERED = 50
/** directory 长度上限（防御垃圾数据，正常路径远短于此） */
const MAX_DIRECTORY_LENGTH = 4096

/** projects.list 的条目：项目目录绝对路径 + 加入时间（毫秒时间戳） */
export interface RememberedProject {
  directory: string
  addedAt: number
}

/**
 * 读记忆文件并做形状防御：顶层必须是数组；条目非对象或缺 directory 时跳过
 * （手编容错，与 handlers.ts 里 known 元数据过滤同一模式）。文件缺失返回空数组（空数据语义）。
 * 顶层不是数组 / JSON 非法时抛错——损坏的记忆文件不能被静默清空，拒绝读写让用户人工检查。
 */
async function readProjectsMemory(configHome: string): Promise<RememberedProject[]> {
  const target = resolveIn(configHome, PROJECTS_MEMORY_RELATIVE)
  if (!existsSync(target)) return []
  const parsed = parseJsonc(await readFile(target, "utf8"))
  if (!Array.isArray(parsed)) {
    throw new Error("amui/projects.json 顶层必须是数组，拒绝读写（请人工检查该文件）")
  }
  const items: RememberedProject[] = []
  for (const entry of parsed) {
    if (typeof entry !== "object" || entry === null) continue
    const directory = (entry as Record<string, unknown>).directory
    if (typeof directory !== "string" || directory.trim() === "") continue
    items.push({ directory, addedAt: typeof (entry as Record<string, unknown>).addedAt === "number" ? (entry as Record<string, unknown>).addedAt as number : 0 })
  }
  return items
}

/** projects.list：返回记忆的项目目录（最新在前，即写入顺序天然置顶） */
export async function listRememberedProjects(configHome: string): Promise<RememberedProject[]> {
  return readProjectsMemory(configHome)
}

/**
 * projects.remember：记住一个项目目录。
 * 存前经 path.resolve 规范化（去尾斜杠、归一化路径段），与内置项目 canonical 的形态一致——
 * 避免同一目录因 `/foo/bar/` 与 `/foo/bar` 两种写法产生重复卡片；
 * 同目录（规范化后）已存在时移到最前并刷新时间（去重 + 置顶）；超出上限裁掉最旧条目。
 */
export async function rememberProject(configHome: string, directory: string): Promise<{ ok: true }> {
  if (typeof directory !== "string" || directory.trim() === "") {
    throw new Error("directory 不能为空")
  }
  // 注意：resolve 对空串会返回 CWD，所以先做非空校验再规范化
  const dir = nodePath.resolve(directory.trim())
  if (dir.length > MAX_DIRECTORY_LENGTH) {
    throw new Error(`directory 过长（上限 ${MAX_DIRECTORY_LENGTH} 字符）`)
  }
  const list = await readProjectsMemory(configHome)
  const next = [{ directory: dir, addedAt: Date.now() }, ...list.filter((e) => e.directory !== dir)]
  if (next.length > MAX_REMEMBERED) next.length = MAX_REMEMBERED
  await atomicWrite(resolveIn(configHome, PROJECTS_MEMORY_RELATIVE), JSON.stringify(next, null, 2) + "\n")
  return { ok: true }
}

/**
 * forget：忘记一个项目目录；目标不存在时幂等成功（列表不变照常落盘）。
 * 校验与规范化与 rememberProject 同一语义（拒绝非 string 与空串 + path.resolve 规范化），
 * 保证 remember 与 forget 用同一形态的键匹配（尾斜杠写法也能正确删除）。
 */
export async function forgetProject(configHome: string, directory: string): Promise<{ ok: true }> {
  if (typeof directory !== "string" || directory.trim() === "") {
    throw new Error("directory 不能为空")
  }
  const dir = nodePath.resolve(directory.trim())
  const list = await readProjectsMemory(configHome)
  const next = list.filter((e) => e.directory !== dir)
  await atomicWrite(resolveIn(configHome, PROJECTS_MEMORY_RELATIVE), JSON.stringify(next, null, 2) + "\n")
  return { ok: true }
}

// ===== 区域二：项目级配置（<directory>/opencode.json 与 <directory>/.opencode/opencode.json）=====
// plan pre-flight 裁决：configHome 的 resolveIn 只覆盖用户级目录；项目目录写入需要独立校验，
// 不复用 resolveIn。文件名固定 opencode.json，scope 二选一（root / opencode）。

/** 项目级配置的固定文件名（两 scope 相同，目录层不同） */
export const PROJECT_CONFIG_NAME = "opencode.json"
/** scope 白名单：root = 项目根，opencode = 项目根下 .opencode/ 子目录 */
const PROJECT_CONFIG_SCOPES = ["root", "opencode"] as const
export type ProjectConfigScope = (typeof PROJECT_CONFIG_SCOPES)[number]

/**
 * 校验并归一化项目目录：非空、长度上限、不得含 ".." 路径段（防止借 resolve 归一化
 * 逃出真实项目根，如 /a/../../etc）、存在时必须是目录（不存在由调用方按 read/write 语义处理）。
 * 兼容 Windows 风格反斜杠分隔（split 同时按 / 与 \ 切段）。
 */
function assertProjectDirectory(directory: string): void {
  if (typeof directory !== "string" || directory.trim() === "") {
    throw new Error("directory 不能为空")
  }
  if (directory.length > MAX_DIRECTORY_LENGTH) {
    throw new Error(`directory 过长（上限 ${MAX_DIRECTORY_LENGTH} 字符）`)
  }
  if (directory.split(/[\\/]+/).some((segment) => segment === "..")) {
    throw new Error(`directory 含 ".." 路径段，拒绝路径穿越: ${directory}`)
  }
}

/**
 * 解析项目级配置文件目标路径（guard 白名单的项目目录版，独立于 resolveIn）：
 * scope=root → <directory>/opencode.json；scope=opencode → <directory>/.opencode/opencode.json。
 * 校验链：scope 字面量白名单 → directory 合法性 → directory 存在时必须是目录（文件拒绝）→
 * target 相对 root 兜底（防御将来改 relative 常量时引入穿越，与 resolveIn 同款判定）。
 * directory 不存在时不在此报错：read 按「空数据」返回 exists:false，write 报「目录不存在」。
 */
export function resolveProjectConfig(directory: string, scope: string): string {
  if (!(PROJECT_CONFIG_SCOPES as readonly string[]).includes(scope)) {
    throw new Error(`非法 scope: ${JSON.stringify(scope)}（仅允许 root / opencode）`)
  }
  assertProjectDirectory(directory)
  const root = nodePath.resolve(directory)
  // 目录存在但不是目录（是文件/符号链接到文件）：用户输错了路径，拒绝而非静默当空数据
  if (existsSync(root) && !statSync(root).isDirectory()) {
    throw new Error(`directory 不是目录: ${directory}`)
  }
  const relative = scope === "root" ? PROJECT_CONFIG_NAME : nodePath.join(".opencode", PROJECT_CONFIG_NAME)
  const target = nodePath.join(root, relative)
  const rel = nodePath.relative(root, target)
  if (rel === "" || rel === ".." || rel.startsWith(".." + nodePath.sep)) {
    throw new Error("路径越界")
  }
  return target
}

/** readProjectConfig 的返回：exists=false 时 text 为空串（与 config.read 同形状） */
export interface ProjectConfigText {
  exists: boolean
  text: string
}

/**
 * 读项目级配置原文：文件缺失（含项目目录本身不存在）返回 { exists: false, text: "" }，
 * 不报错（空数据语义）；directory 是文件时经 resolveProjectConfig 拒绝。
 */
export async function readProjectConfig(directory: string, scope: string): Promise<ProjectConfigText> {
  const target = resolveProjectConfig(directory, scope)
  if (!existsSync(target)) {
    return { exists: false, text: "" }
  }
  return { exists: true, text: await readFile(target, "utf8") }
}

/**
 * 写项目级配置（覆盖语义，原子写）：写前 parseJsonc 校验（容忍注释/尾逗号，非法不落盘）、
 * 校验项目目录存在（brief 硬约束；.opencode 子目录不要求——写时由 atomicWrite 自动 mkdir -p）。
 */
export async function writeProjectConfig(directory: string, scope: string, text: string): Promise<{ ok: true }> {
  const target = resolveProjectConfig(directory, scope)
  // 校验先行：非法内容在此抛出，后续步骤不会执行，原文件保持不变
  parseJsonc(text)
  const root = nodePath.resolve(directory)
  if (!existsSync(root)) {
    throw new Error(`项目目录不存在: ${directory}`)
  }
  await atomicWrite(target, text)
  return { ok: true }
}

// ===== 区域三：命令模板（configHome/commands/*.md）=====
// OpenCode 的 slash 命令文件：frontmatter 的 description + 正文模板（template）。
// commands 写的是 markdown，不走 JSON 校验；name 白名单与 agents/skills 同一套 ^[\w-]+$ 规则。

/** 命令模板目录在 configHome 下的相对位置 */
const COMMANDS_DIR = "commands"
/** 命令 name 白名单：字母、数字、下划线、连字符（与 agents/skills id 同一规则，防穿越第一道门） */
const COMMAND_NAME_RE = /^[\w-]+$/

/** commands.list 的条目：name（文件名去 .md）+ description（frontmatter）+ template（正文） */
export interface CommandEntry {
  name: string
  description: string
  template: string
}

/** name 校验：不匹配白名单正则时抛错，错误信息含原值便于定位 */
function assertCommandName(name: string): void {
  if (typeof name !== "string" || !COMMAND_NAME_RE.test(name)) {
    throw new Error(`非法命令名: ${JSON.stringify(name)}（仅允许字母、数字、下划线、连字符）`)
  }
}

/**
 * 列命令模板：扫 configHome/commands/*.md，frontmatter 的 description + 块外正文为 template。
 * 目录缺失返回空数组（空数据语义）；非 .md 文件与子目录不收录；结果按 name 排序。
 * 复用 skills.ts 的 parseFrontmatter（同一套 YAML 简化解析与引号解包规则）；
 * template 剥掉一个尾部换行，与 writeCommand 的补尾换行互逆（write→list 读回与写入 body 严格相等）。
 */
export async function listCommands(configHome: string): Promise<CommandEntry[]> {
  const dir = resolveIn(configHome, COMMANDS_DIR)
  if (!existsSync(dir)) return []
  const entries = await readdir(dir, { withFileTypes: true })
  const items: CommandEntry[] = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".md")) continue
    const name = entry.name.slice(0, -".md".length)
    const parsed = parseFrontmatter(await readFile(nodePath.join(dir, entry.name), "utf8"))
    items.push({
      name,
      description: parsed.frontmatter.description ?? "",
      template: parsed.body.replace(/\n$/, ""),
    })
  }
  items.sort((a, b) => a.name.localeCompare(b.name))
  return items
}

/**
 * 写命令模板（新建/覆盖）：组装 `---\ndescription: <escaped>\n---\n\n<body>` 落盘。
 * description 经 encodeFrontmatterValue 转义（含引号/换行/反斜杠时双引号标量），与 list 读回互逆；
 * body 补尾换行。目录缺失由 atomicWrite 自动 mkdir -p。
 */
export async function writeCommand(
  configHome: string,
  name: string,
  description: string,
  body: string,
): Promise<{ ok: true }> {
  assertCommandName(name)
  const target = resolveIn(configHome, nodePath.join(COMMANDS_DIR, `${name}.md`))
  const desc = typeof description === "string" ? description : ""
  const head = `---\ndescription: ${desc === "" ? '""' : encodeFrontmatterValue(desc)}\n---\n\n`
  const text = `${head}${body}${body.endsWith("\n") || body === "" ? "" : "\n"}`
  await atomicWrite(target, text)
  return { ok: true }
}

/** 删命令模板；目标不存在时幂等成功 */
export async function removeCommand(configHome: string, name: string): Promise<{ ok: true }> {
  assertCommandName(name)
  const target = resolveIn(configHome, nodePath.join(COMMANDS_DIR, `${name}.md`))
  await rm(target, { force: true })
  return { ok: true }
}
