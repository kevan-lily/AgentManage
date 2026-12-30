import nodeOs from "node:os"
import nodePath from "node:path"

/**
 * 把 relative 拼到 configHome 下，并断言结果仍在 configHome 内。
 * 越界（走出 configHome，如 "../../etc"）时抛出 Error("路径越界")。
 * 后续所有用户级配置文件读写都必须经过它，防止路径穿越。
 */
export function resolveIn(configHome: string, relative: string): string {
  const root = nodePath.resolve(configHome)
  const target = nodePath.resolve(root, relative)
  const rel = nodePath.relative(root, target)
  // rel 为空串表示指向根目录本身，不是合法的文件定位；
  // rel 为 ".." 或以 "../" 开头表示走出根（注意 ..foo 是合法目录名，不能误杀）
  if (rel === "" || rel === ".." || rel.startsWith(".." + nodePath.sep)) {
    throw new Error("路径越界")
  }
  return target
}

/**
 * 备份白名单判定：configHome 相对路径（posix 风格）是否允许进入备份或从备份恢复。
 * 白名单（全局约束原文）：opencode.json(c)、AGENTS.md、user.md、agent|agents/<name>.md、
 * skills/<id>/SKILL.md、commands/*.md、amui/**。
 * 含空段/"."/".." 段与绝对路径一律拒绝（zip 条目防穿越的第一道门），
 * 越界兜底由 resolveIn 在实际读写时把守最后一道。
 */
export function isBackupPath(relative: string): boolean {
  // 反斜杠统一按 posix 分隔符处理（zip 条目名可能是 windows 形态）
  const norm = relative.replaceAll("\\", "/")
  if (norm === "" || norm.startsWith("/")) return false
  const parts = norm.split("/")
  if (parts.some((p) => p === "" || p === "." || p === "..")) return false
  const [head, second, third] = parts
  if (parts.length === 1) {
    return head === "opencode.json" || head === "opencode.jsonc" || head === "AGENTS.md" || head === "user.md"
  }
  // agent|agents 两个历史目录名都兼容，仅收单层 <name>.md
  if (head === "agents" || head === "agent") {
    return parts.length === 2 && second.endsWith(".md")
  }
  // skills 只收 <id>/SKILL.md 两段结构
  if (head === "skills") {
    return parts.length === 3 && third === "SKILL.md"
  }
  // commands 只收单层 *.md（T10 实测单层是合理边界）
  if (head === "commands") {
    return parts.length === 2 && second.endsWith(".md")
  }
  // amui 目录整体入备份（projects.json / memory / notes 等插件自有数据），任意深度放行
  if (head === "amui") return true
  return false
}

/**
 * 文档树白名单根定义：前端「工作文档」树可见的全部文件都必须落在其中一根的
 * 收录入口（includes）之内。root 是绝对路径；includes 声明根级收录入口——
 * entry 是文件名（只收该文件）或目录名（递归收整棵子树，"." 表示根本身），
 * extensions 可选限定该入口下文件的后缀（仅作用于 entry 为目录/"."
 * 的递归收录；entry 是具体文件名时不受限）；excludes 是目录名黑名单，递归时整棵剪枝。
 */
export interface DocInclude {
  /** 根级收录入口：具体文件名（如 "AGENTS.md"）或目录名（如 "skills"，"." 表示根本身） */
  readonly entry: string
  /** 递归收录时限定文件后缀（如 [".http", ".md"]）；省略表示不限 */
  readonly extensions?: readonly string[]
}

export interface DocRootSpec {
  /** 根 id：前端 docs.read 用它定位所属根（前端只传 rootId + 根内相对路径，不传绝对路径） */
  readonly id: string
  /** 分组展示名（前端树顶层节点文案） */
  readonly label: string
  /** 根目录绝对路径（~ 已展开；目录不存在时该分组整体跳过） */
  readonly root: string
  /** 收录入口清单（空数组 = 该根不收录任何文件，分组整体不产出） */
  readonly includes: readonly DocInclude[]
  /** 目录名黑名单：递归扫描时命中即整棵剪枝（默认剪 node_modules/.git/dist） */
  readonly excludes?: readonly string[]
}

/**
 * 默认根清单（需求原文给定，与当前 AI 业务流程对齐）：
 * 1. 全局配置 ~/.config/opencode：AGENTS.md、skills/**、commands/**、agents/**
 * 2. 接口文档 ~/Documents/Project/api_doc：递归 *.http 与 *.md（按服务名分目录，2026-12-29 自 ~/Desktop/HttpFile 迁入）
 * 3. Apollo 配置 ~/Documents/Project/apollo_config：递归 *.properties/.yml/.yaml/.xml/.sql/.md
 *    （用户复制到此的测试环境 Apollo 配置，含 uat环境/ 子目录；2026-12-21 支持 xml）
 * 4. 项目文档 ~/Desktop/WorkStation：用户全部开发项目所在目录，递归 *.md
 *    （各项目的 AGENTS.md / README.md / docs 等；剪枝 node_modules/.git/dist/target/.venv/build；
 *    隐藏目录如 .superpowers/.git 由 entry "." 的隐藏段规则自动跳过）
 * 备案：接口文档根与项目根按需求原文锚定当前用户主目录展开（homedir()），
 * 多用户机器上需按用户调整。
 */
export const DEFAULT_DOC_ROOTS: readonly DocRootSpec[] = [
  {
    id: "global",
    label: "全局配置",
    root: nodePath.join(nodeOs.homedir(), ".config", "opencode"),
    includes: [{ entry: "AGENTS.md" }, { entry: "skills" }, { entry: "commands" }, { entry: "agents" }],
    excludes: ["node_modules", ".git", "dist"],
  },
  {
    id: "httpfile",
    label: "接口文档",
    root: nodePath.join(nodeOs.homedir(), "Documents", "Project", "api_doc"),
    includes: [{ entry: ".", extensions: [".http", ".md"] }],
    excludes: ["node_modules", ".git", "dist"],
  },
  {
    id: "apollo",
    label: "Apollo 配置",
    root: nodePath.join(nodeOs.homedir(), "Documents", "Project", "apollo_config"),
    includes: [{ entry: ".", extensions: [".properties", ".yml", ".yaml", ".xml", ".sql", ".md"] }],
    excludes: ["node_modules", ".git", "dist"],
  },
  {
    id: "project",
    label: "项目文档",
    root: nodePath.join(nodeOs.homedir(), "Desktop", "WorkStation"),
    includes: [{ entry: ".", extensions: [".md"] }],
    excludes: ["node_modules", ".git", "dist", "target", ".venv", "build"],
  },
]

/** 规范化相对路径为 posix 段；含空段/"."/".." 段时返回 null（一律视为非法） */
function toSafeSegments(relative: string): string[] | null {
  const norm = relative.replaceAll("\\", "/")
  if (norm === "" || norm.startsWith("/")) return null
  const parts = norm.split("/")
  if (parts.some((p) => p === "" || p === "." || p === "..")) return null
  return parts
}

/** 文件后缀匹配 extensions 白名单（无 extensions 限制时恒真） */
function matchExtensions(fileName: string, extensions?: readonly string[]): boolean {
  if (!extensions || extensions.length === 0) return true
  return extensions.some((ext) => fileName.toLowerCase().endsWith(ext.toLowerCase()))
}

/**
 * 白名单模式判定：相对路径是否落在根的某个收录入口之内。
 * 是 docs.tree / docs.read 的第一道门（防穿越在模式层就拒绝），resolveInAnyRoot 兜底第二道。
 * isFile 标记目标是否文件：extensions 只约束文件名（末段），目录段不受后缀限制——
 * 递归扫描目录时传 false（如 ".superpowers/sdd" 是目录需放行进入），
 * 默认 true（docs.read 只读文件）。
 * 隐藏目录（以 "." 开头的段，收录入口本身除外，如 .superpowers）不收录。
 */
export function isDocPath(spec: DocRootSpec, relative: string, isFile = true): boolean {
  const parts = toSafeSegments(relative)
  if (!parts) return false
  const excludes = spec.excludes ?? []
  // 任何中间段命中黑名单剪枝（入口目录名与黑名单同名时以黑名单优先，整棵拒）
  if (parts.some((p) => excludes.includes(p))) return false
  for (const inc of spec.includes) {
    if (inc.entry === ".") {
      // 根本身收录：仅要求每段非隐藏、文件段后缀（若有）匹配
      const fileName = parts[parts.length - 1]
      if (parts.some((p) => p.startsWith("."))) continue
      if (!isFile || matchExtensions(fileName, inc.extensions)) return true
      continue
    }
    if (inc.entry.includes("/")) {
      // 入口带子路径（预留能力）：路径必须以该前缀开头
      const prefix = inc.entry.split("/")
      if (parts.length <= prefix.length) continue
      if (prefix.some((p, i) => parts[i] !== p)) continue
      const rest = parts.slice(prefix.length)
      if (rest.some((p) => p.startsWith("."))) continue
      if (!isFile || matchExtensions(parts[parts.length - 1], inc.extensions)) return true
      continue
    }
    // 入口是根级文件名：精确匹配
    if (parts.length === 1 && parts[0] === inc.entry) return true
    // 入口是根级目录名：首段匹配即递归收录
    if (parts.length > 1 && parts[0] === inc.entry) {
      const rest = parts.slice(1)
      // 子路径里不再收隐藏目录/文件
      if (rest.some((p) => p.startsWith("."))) continue
      if (!isFile || matchExtensions(parts[parts.length - 1], inc.extensions)) return true
    }
  }
  return false
}

/**
 * 多根定位：rootId 找到对应根后按单根语义解析相对路径。
 * 语义是「任一根内合法」——rootId 指定哪根，relative 必须落在那根之内；
 * rootId 不存在或路径走出该根都抛错（绝不回退到其他根，防止跨根钓鱼）。
 */
export function resolveInAnyRoot(roots: readonly DocRootSpec[], rootId: string, relative: string): string {
  const spec = roots.find((r) => r.id === rootId)
  if (!spec) throw new Error(`未知文档根: ${rootId}`)
  return resolveIn(spec.root, relative)
}
