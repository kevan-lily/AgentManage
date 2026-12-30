import nodeOs from "node:os"
import nodePath from "node:path"
import { lstatSync, readdirSync, statSync } from "node:fs"
import type { Dirent } from "node:fs"

/** 目录入参长度上限（与 services/projects.ts assertProjectDirectory 同一上限） */
const MAX_DIRECTORY_LENGTH = 4096

/** 文档树递归深度上限：深度 1~4 层（根下第一层为深度 1）的目录正常展开 children，
 * 更深层的目录条目仍保留（名字/relPath 可见）但只给空 children，其下内容不再读取 */
const MAX_TREE_DEPTH = 4

/** 文档树单个条目：目录或文件（叶子文件 children 为空数组，目录 size 恒为 0） */
export interface DocEntry {
  /** 条目名（不含路径） */
  name: string
  /** 相对 group 根的 posix 相对路径（如 "uat/rc-server.yml"） */
  relPath: string
  /** true 目录 / false 文件 */
  isDir: boolean
  /** 文件字节数；目录恒为 0；取不到给 0 */
  size: number
  /** 创建时间毫秒时间戳（statSync birthtimeMs，取不到/文件系统不支持给 0） */
  ctime: number
  /** 修改时间毫秒时间戳；取不到给 0 */
  mtime: number
  /** 子条目（仅目录有意义；文件、超深度目录均为 []）；目录在前文件在后，各自 localeCompare 排序 */
  children: DocEntry[]
}

/** 文档组：一个匹配到的文档目录（或未匹配时的占位） */
export interface DocGroup {
  /** 组名（精确匹配时即项目名；apollo 前缀匹配时为目录名） */
  name: string
  /** 组目录绝对路径（占位组也给出路径，便于前端提示「将创建于/预期位置」） */
  path: string
  /** 目录是否真实存在 */
  exists: boolean
  /** 组内递归常规文件总数（过滤隐藏与符号链接后）；不存在时为 0 */
  fileCount: number
  /** 子树最大 mtime（毫秒）；无内容或不存在时为 0 */
  mtime: number
  /** 第一层条目清单；不存在或读失败时为 [] */
  entries: DocEntry[]
}

/** projectDocs.tree 的一类文档根：根目录绝对路径 + 其下匹配到的组清单 */
export interface DocsSection {
  /** 该类文档的根目录（api_doc / project_doc / apollo_config） */
  root: string
  /** 匹配到的组；api/projectDoc 至多 1 个，apollo 可多个（字典序）；无匹配给占位组 */
  groups: DocGroup[]
}

/** projectDocs.tree 的返回（全字段 JSON 值，不含 undefined） */
export interface ProjectDocsTree {
  /** 项目名 = directory 规范化后的 basename（兼容尾部斜杠与反斜杠） */
  project: string
  /** 接口文档（api_doc 根，按项目名精确匹配） */
  api: DocsSection
  /** 项目/方案文档（project_doc 根，按项目名精确匹配） */
  projectDoc: DocsSection
  /** Apollo 配置（apollo_config 根，按项目名或「项目名-」前缀匹配，可多组） */
  apollo: DocsSection
}

/** 三类文档根目录注入点：测试传临时目录，生产走默认 */
export interface ProjectDocsRoots {
  api: string
  projectDoc: string
  apollo: string
}

/**
 * 默认文档根：<homedir>/Documents/Project/ 下的 api_doc、project_doc、apollo_config。
 * 函数形态（而非常量）避免模块加载期触碰 homedir，测试注入时不依赖真实用户目录。
 */
export function defaultProjectDocsRoots(): ProjectDocsRoots {
  const base = nodePath.join(nodeOs.homedir(), "Documents", "Project")
  return {
    api: nodePath.join(base, "api_doc"),
    projectDoc: nodePath.join(base, "project_doc"),
    apollo: nodePath.join(base, "apollo_config"),
  }
}

/**
 * 校验并提取项目名：directory 必须是字符串、非空、长度 <= 4096、不得含 ".." 路径段
 * （与 services/projects.ts assertProjectDirectory 同款判定，防路径穿越）。
 * 项目名取分隔符（/ 或 \）拆分后最后一个非空段——天然兼容尾斜杠/反斜杠与 Windows 风格路径；
 * 拆分后段内不含分隔符，满足「项目名不得含路径分隔符」；根目录（全空段）视为无项目名报错。
 */
function extractProjectName(directory: string): string {
  if (typeof directory !== "string" || directory.trim() === "") {
    throw new Error("directory 不能为空")
  }
  if (directory.length > MAX_DIRECTORY_LENGTH) {
    throw new Error(`directory 过长（上限 ${MAX_DIRECTORY_LENGTH} 字符）`)
  }
  if (directory.split(/[\\/]+/).some((segment) => segment === "..")) {
    throw new Error(`directory 含 ".." 路径段，拒绝路径穿越: ${directory}`)
  }
  const segments = directory.split(/[\\/]+/).filter((segment) => segment !== "")
  const name = segments[segments.length - 1] ?? ""
  if (name === "") {
    throw new Error(`无法从 directory 提取项目名: ${directory}`)
  }
  return name
}

/** stat 单个路径，失败（竞态删除/权限等）返回 null，由调用方按 0 兜底 */
function safeStat(absPath: string): { size: number; mtimeMs: number; birthtimeMs: number } | null {
  try {
    const st = statSync(absPath)
    return { size: st.size, mtimeMs: st.mtimeMs, birthtimeMs: st.birthtimeMs }
  } catch {
    return null
  }
}

/** 递归扫描的累计结果：本层条目 + 子树文件总数 + 子树最大 mtime */
interface ScanResult {
  entries: DocEntry[]
  fileCount: number
  mtime: number
}

/**
 * 递归扫描目录（只读）。depth 为当前正在扫描的目录的层级（group 根为 0，根下第一层条目深度 1）：
 * - 跳过 "." 开头的隐藏文件/目录、.DS_Store、符号链接（Dirent 基于 lstat，不跟随）与其余非常规类型；
 * - 深度上限 MAX_TREE_DEPTH：子条目深度 <= 上限的目录继续递归展开；更深层目录条目保留但 children 空；
 * - 目录在前、文件在后，各自按名称 localeCompare 升序；
 * - 单层 readdir 失败（权限/竞态）按该层空处理，不让整个 RPC 崩溃。
 */
function scanDir(absPath: string, relPrefix: string, depth: number): ScanResult {
  let dirents: Dirent[]
  try {
    dirents = readdirSync(absPath, { withFileTypes: true })
  } catch {
    return { entries: [], fileCount: 0, mtime: 0 }
  }
  const dirs: DocEntry[] = []
  const files: DocEntry[] = []
  let fileCount = 0
  let maxMtime = 0
  for (const dirent of dirents) {
    const name = dirent.name
    // 隐藏项与符号链接一律跳过（.DS_Store 以 . 开头，已包含，显式写出仅为可读性）
    if (name.startsWith(".") || name === ".DS_Store" || dirent.isSymbolicLink()) continue
    // relPath 手工按 posix 斜杠拼接，跨平台稳定（不依赖运行平台的 path.sep）
    const childRel = relPrefix === "" ? name : `${relPrefix}/${name}`
    const childAbs = nodePath.join(absPath, name)
    if (dirent.isDirectory()) {
      const childStat = safeStat(childAbs)
      maxMtime = Math.max(maxMtime, childStat?.mtimeMs ?? 0)
      const sub =
        depth + 1 <= MAX_TREE_DEPTH
          ? scanDir(childAbs, childRel, depth + 1)
          : { entries: [] as DocEntry[], fileCount: 0, mtime: 0 }
      fileCount += sub.fileCount
      maxMtime = Math.max(maxMtime, sub.mtime)
      dirs.push({
        name,
        relPath: childRel,
        isDir: true,
        size: 0,
        ctime: childStat?.birthtimeMs ?? 0,
        mtime: childStat?.mtimeMs ?? 0,
        children: sub.entries,
      })
    } else if (dirent.isFile()) {
      const childStat = safeStat(childAbs)
      const mtime = childStat?.mtimeMs ?? 0
      maxMtime = Math.max(maxMtime, mtime)
      fileCount += 1
      files.push({
        name,
        relPath: childRel,
        isDir: false,
        size: childStat?.size ?? 0,
        ctime: childStat?.birthtimeMs ?? 0,
        mtime,
        children: [],
      })
    }
    // fifo/socket 等非常规类型不进文档树
  }
  const byName = (a: DocEntry, b: DocEntry) => a.name.localeCompare(b.name)
  dirs.sort(byName)
  files.sort(byName)
  return { entries: [...dirs, ...files], fileCount, mtime: maxMtime }
}

/**
 * 构建单个文档组：
 * - 目标路径（root/name）不存在或不是真实目录（含符号链接）时给占位组（exists=false）；
 * - 目录存在时递归扫描；扫描整体失败按空 entries 处理且 exists 保持真实值（true）。
 */
function buildGroup(root: string, name: string): DocGroup {
  const groupPath = nodePath.join(root, name)
  let exists = false
  try {
    // lstat 判定：符号链接目录不算匹配（与扫描阶段「不跟随符号链接」口径一致）
    exists = lstatSync(groupPath).isDirectory()
  } catch {
    exists = false
  }
  if (!exists) {
    return { name, path: groupPath, exists: false, fileCount: 0, mtime: 0, entries: [] }
  }
  try {
    // 初始 depth=0：根下第一层条目为深度 1，深度 1~4 正常展开，第 5 层起只给空 children
    const scanned = scanDir(groupPath, "", 0)
    return {
      name,
      path: groupPath,
      exists: true,
      fileCount: scanned.fileCount,
      mtime: scanned.mtime,
      entries: scanned.entries,
    }
  } catch {
    // 兜底：scanDir 内部已逐层容错，此处防御性再兜一次，不 let 单组读失败炸掉整个 RPC
    return { name, path: groupPath, exists: true, fileCount: 0, mtime: 0, entries: [] }
  }
}

/**
 * apollo 根下的匹配：目录名等于项目名、或以「项目名-」为前缀（如 bitex-kyc 与 bitex-kyc-gateway），
 * 全部返回，按名称字典序；根不存在/读失败或零匹配时给单个占位组（exists=false）。
 * 文件（如 README-uat环境.md）不算目录，不参与匹配。
 */
function listApolloGroups(root: string, projectName: string): DocGroup[] {
  const matched: string[] = []
  try {
    for (const dirent of readdirSync(root, { withFileTypes: true })) {
      if (!dirent.isDirectory()) continue
      if (dirent.name === projectName || dirent.name.startsWith(`${projectName}-`)) {
        matched.push(dirent.name)
      }
    }
  } catch {
    return [buildGroup(root, projectName)]
  }
  if (matched.length === 0) return [buildGroup(root, projectName)]
  matched.sort((a, b) => a.localeCompare(b))
  return matched.map((name) => buildGroup(root, name))
}

/**
 * 构建项目三套文档树（只读，不写任何文件）：
 * - project：directory 校验并规范化取 basename（见 extractProjectName）；
 * - api / projectDoc：各自根下精确匹配项目名目录，至多一组，无匹配给占位组；
 * - apollo：项目名或「项目名-」前缀匹配，可多组，字典序，无匹配给占位组。
 * roots 供测试注入临时目录；默认 defaultProjectDocsRoots()。任何读取失败不抛出（占位/空兜底）。
 */
export function buildProjectDocsTree(
  directory: string,
  roots: ProjectDocsRoots = defaultProjectDocsRoots(),
): ProjectDocsTree {
  const project = extractProjectName(directory)
  return {
    project,
    api: { root: roots.api, groups: [buildGroup(roots.api, project)] },
    projectDoc: { root: roots.projectDoc, groups: [buildGroup(roots.projectDoc, project)] },
    apollo: { root: roots.apollo, groups: listApolloGroups(roots.apollo, project) },
  }
}
