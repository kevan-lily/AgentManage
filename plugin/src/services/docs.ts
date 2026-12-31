import { existsSync, statSync, type Dirent } from "node:fs"
import { execFile } from "node:child_process"
import { readFile, readdir } from "node:fs/promises"
import nodePath from "node:path"
import { type DocRootSpec, isDocPath, resolveInAnyRoot } from "./guard.ts"

/**
 * 文档树节点：前端「工作文档」树的单一数据形状。
 * path 一律是所属根内的 posix 相对路径（前端不接触绝对路径）；
 * rootId 供 docs.read 定位所属根。
 */
export interface DocNode {
  /** 稳定唯一 id：`<rootId>:<path>`（path 为空串时即分组节点本身） */
  id: string
  /** 展示名（文件名或目录名；分组节点为 label） */
  label: string
  /** 所属根内相对路径（posix）；分组节点为空串 */
  path: string
  /** 所属根 id */
  rootId: string
  /** 是否目录 */
  isDir: boolean
  /** 目录的递归文件数（白名单过滤后）；文件节点无此字段 */
  fileCount?: number
  /** 修改时间（epoch ms）；文件节点必有，目录节点取子树最大 mtime（无子内容时缺省） */
  mtime?: number
  /** 子节点（仅目录） */
  children?: DocNode[]
}

/** docs.read 单文件读取上限：超过即截断（utf8 文本） */
export const MAX_DOC_BYTES = 256 * 1024

/** docs.read 的返回：内容 + 修改时间 + 截断标记 */
export interface DocFileRead {
  exists: boolean
  text: string
  mtime?: number
  truncated?: boolean
}

/**
 * 计算目录下（白名单过滤后）的递归文件数与最大 mtime，供目录节点汇总展示。
 * 只统计常规文件；符号链接与黑名单目录跳过（与 buildDocTree 同一过滤语义）。
 */
async function summarizeDir(
  spec: DocRootSpec,
  absDir: string,
  relDir: string,
): Promise<{ files: number; mtime: number | undefined }> {
  let files = 0
  let maxMtime: number | undefined
  let entries: Dirent[]
  try {
    entries = await readdir(absDir, { withFileTypes: true })
  } catch {
    return { files: 0, mtime: undefined }
  }
  for (const entry of entries) {
    const childRel = relDir === "" ? entry.name : `${relDir}/${entry.name}`
    if (!isDocPath(spec, childRel, !entry.isDirectory())) continue
    const childAbs = nodePath.join(absDir, entry.name)
    // 符号链接一律不跟随（不 stat 目标，避免链接指到根外）
    if (entry.isSymbolicLink()) continue
    if (entry.isDirectory()) {
      const sub = await summarizeDir(spec, childAbs, childRel)
      files += sub.files
      if (sub.mtime !== undefined && (maxMtime === undefined || sub.mtime > maxMtime)) maxMtime = sub.mtime
    } else if (entry.isFile()) {
      files++
      try {
        const mtime = statSync(childAbs).mtimeMs
        if (maxMtime === undefined || mtime > maxMtime) maxMtime = mtime
      } catch {
        // stat 失败（竞态删除）不致命：不计入 mtime
      }
    }
  }
  return { files, mtime: maxMtime }
}

/**
 * 递归构建某根内的白名单目录树。
 * includes.entry 声明的目录入口：目录存在即产出节点（哪怕为空，如 commands/）；
 * 目录内部的子目录只在递归扫描到白名单内容时产出（避免空壳层层嵌套）。
 */
async function buildRootTree(spec: DocRootSpec): Promise<DocNode | null> {
  if (!existsSync(spec.root) || !statSync(spec.root).isDirectory()) return null
  const summary = await summarizeDir(spec, spec.root, "")
  if (summary.files === 0) {
    // 白名单内零文件：整组跳过（不产出空壳分组；组内显式入口的空目录仅在组有内容时展示）
    return null
  }
  const group: DocNode = {
    id: spec.id,
    label: spec.label,
    path: "",
    rootId: spec.id,
    isDir: true,
    fileCount: summary.files,
  }
  if (summary.mtime !== undefined) group.mtime = summary.mtime

  /** 递归扫描目录，产出白名单内的子树 */
  async function scanDir(absDir: string, relDir: string): Promise<DocNode[]> {
    let entries: Dirent[]
    try {
      entries = await readdir(absDir, { withFileTypes: true })
    } catch {
      return []
    }
    const nodes: DocNode[] = []
    for (const entry of entries) {
      const childRel = relDir === "" ? entry.name : `${relDir}/${entry.name}`
      if (!isDocPath(spec, childRel, !entry.isDirectory())) continue
      if (entry.isSymbolicLink()) continue
      const childAbs = nodePath.join(absDir, entry.name)
      if (entry.isDirectory()) {
        const sub = await summarizeDir(spec, childAbs, childRel)
        if (sub.files === 0) continue
        const node: DocNode = {
          id: `${spec.id}:${childRel}`,
          label: entry.name,
          path: childRel,
          rootId: spec.id,
          isDir: true,
          fileCount: sub.files,
        }
        if (sub.mtime !== undefined) node.mtime = sub.mtime
        node.children = await scanDir(childAbs, childRel)
        nodes.push(node)
      } else if (entry.isFile()) {
        const node: DocNode = {
          id: `${spec.id}:${childRel}`,
          label: entry.name,
          path: childRel,
          rootId: spec.id,
          isDir: false,
        }
        try {
          node.mtime = statSync(childAbs).mtimeMs
        } catch {
          // stat 失败不致命：mtime 缺省
        }
        nodes.push(node)
      }
    }
    // 目录在前、文件在后，各自按名称排序，展示顺序稳定
    const dirs = nodes.filter((n) => n.isDir).sort((a, b) => a.label.localeCompare(b.label))
    const files = nodes.filter((n) => !n.isDir).sort((a, b) => a.label.localeCompare(b.label))
    return [...dirs, ...files]
  }

  // 顶层 children：显式目录入口（存在即产出，含空目录）+ 根直属白名单文件
  const children: DocNode[] = []
  for (const inc of spec.includes) {
    if (inc.entry === "." || inc.entry.includes("/")) continue
    const incAbs = nodePath.join(spec.root, inc.entry)
    if (!existsSync(incAbs)) continue
    const st = statSync(incAbs)
    if (st.isDirectory()) {
      const sub = await summarizeDir(spec, incAbs, inc.entry)
      const node: DocNode = {
        id: `${spec.id}:${inc.entry}`,
        label: inc.entry,
        path: inc.entry,
        rootId: spec.id,
        isDir: true,
        fileCount: sub.files,
      }
      if (sub.mtime !== undefined) node.mtime = sub.mtime
      node.children = await scanDir(incAbs, inc.entry)
      children.push(node)
    } else if (st.isFile() && isDocPath(spec, inc.entry)) {
      const node: DocNode = {
        id: `${spec.id}:${inc.entry}`,
        label: inc.entry,
        path: inc.entry,
        rootId: spec.id,
        isDir: false,
        mtime: st.mtimeMs,
      }
      children.push(node)
    }
  }
  // entry "." 时根直属目录也产出（与 scanDir 目录分支同语义：白名单内、非空才产出）
  // T13 原实现只扫根直属文件，entry "." 配平铺目录够用；
  // 项目根（WorkStation）与 Apollo 根需要一级项目/子目录入树，这里补齐
  if (spec.includes.some((inc) => inc.entry === ".")) {
    for (const entry of await readdir(spec.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.isSymbolicLink()) continue
      if (!isDocPath(spec, entry.name, false)) continue
      if (children.some((c) => c.path === entry.name)) continue
      const childAbs = nodePath.join(spec.root, entry.name)
      const sub = await summarizeDir(spec, childAbs, entry.name)
      if (sub.files === 0) continue
      const node: DocNode = {
        id: `${spec.id}:${entry.name}`,
        label: entry.name,
        path: entry.name,
        rootId: spec.id,
        isDir: true,
        fileCount: sub.files,
      }
      if (sub.mtime !== undefined) node.mtime = sub.mtime
      node.children = await scanDir(childAbs, entry.name)
      children.push(node)
    }
  }
  // 根直属文件（includes 含 "." 或根级文件入口已覆盖；这里统一按白名单扫根层补齐）
  for (const entry of await readdir(spec.root, { withFileTypes: true })) {
    if (!entry.isFile()) continue
    if (!isDocPath(spec, entry.name)) continue
    if (children.some((c) => c.path === entry.name)) continue
    const st = statSync(nodePath.join(spec.root, entry.name))
    children.push({
      id: `${spec.id}:${entry.name}`,
      label: entry.name,
      path: entry.name,
      rootId: spec.id,
      isDir: false,
      mtime: st.mtimeMs,
    })
  }
  const dirs = children.filter((n) => n.isDir).sort((a, b) => a.label.localeCompare(b.label))
  const files = children.filter((n) => !n.isDir).sort((a, b) => a.label.localeCompare(b.label))
  group.children = [...dirs, ...files]
  return group
}

/**
 * 构建全部分组树：每个根一个顶层分组节点，根目录不存在（或白名单内无内容且无显式
 * 目录入口）时跳过该分组。符号链接一律不跟随（简化语义，防链接指到白名单外）。
 */
export async function buildDocTree(roots: readonly DocRootSpec[]): Promise<DocNode[]> {
  const groups: DocNode[] = []
  for (const spec of roots) {
    const node = await buildRootTree(spec)
    if (node) groups.push(node)
  }
  return groups
}

/**
 * 读白名单内文本文件：rootId 定根 → isDocPath 白名单（第一道）→ resolveInAnyRoot
 * 防穿越（第二道）→ 常规文件判定 → utf8 读取（超过 256KB 按字节截断）。
 * 截断可能把 utf8 多字节字符切成两半（尾部出现 U+FFFD 替换符），按字符回退修正。
 * 目录路径、白名单外路径、未知 rootId 一律抛错；文件缺失返回 exists=false（不抛）。
 */
export async function readDocFile(
  roots: readonly DocRootSpec[],
  rootId: string,
  relative: string,
): Promise<DocFileRead> {
  const spec = roots.find((r) => r.id === rootId)
  if (!spec) throw new Error(`未知文档根: ${rootId}`)
  if (!isDocPath(spec, relative)) throw new Error(`文档白名单外: ${relative}`)
  const target = resolveInAnyRoot(roots, rootId, relative)
  let st
  try {
    st = statSync(target)
  } catch {
    return { exists: false, text: "" }
  }
  if (!st.isFile()) throw new Error(`目标不是常规文件: ${relative}`)
  const buf = await readFile(target)
  let truncated = false
  let content = buf
  if (buf.length > MAX_DOC_BYTES) {
    truncated = true
    content = buf.subarray(0, MAX_DOC_BYTES)
  }
  let text = content.toString("utf8")
  // utf8 截断边界修正：尾部替换符最多回退 3 字节对应的残字符
  if (truncated && text.endsWith("\uFFFD")) {
    text = text.slice(0, -1)
    if (text.endsWith("\uFFFD")) text = text.slice(0, -1)
    if (text.endsWith("\uFFFD")) text = text.slice(0, -1)
  }
  return { exists: true, text, mtime: st.mtimeMs, truncated }
}

/** docs.open 的返回：ok + 绝对路径 + 失败原因（前端提示用） */
export interface DocOpenResult {
  ok: boolean
  target: string
  message?: string
}

/** 本机编辑器（macOS 用 open -a 指定 app 名；其余平台尝试 code CLI） */
const EDITOR_APP = "Visual Studio Code"

/**
 * 在本机 VSCode 中打开白名单内的文件或目录（项目文档根支持整体打开项目目录）。
 * 安全线与 docs.read 同源双门：resolveInAnyRoot 防穿越（第一道）→ 存在性 →
 * isDocPath 白名单按实际形态校验（文件严格过后缀白名单；目录只要求非隐藏可进）。
 * 任何失败不抛错，返回 ok=false + message。
 * runner 参数供测试注入（默认 child_process.execFile，避免用例真的拉起编辑器）。
 */
export function openDocInEditor(
  roots: readonly DocRootSpec[],
  rootId: string,
  relative: string,
  runner: (
    cmd: string,
    args: string[],
    cb: (err: Error | null) => void,
  ) => void = (cmd, args, cb) => execFile(cmd, args, { timeout: 10_000 }, (err) => cb(err ?? null)),
): Promise<DocOpenResult> {
  const spec = roots.find((r) => r.id === rootId)
  if (!spec) return Promise.resolve({ ok: false, target: "", message: `未知文档根: ${rootId}` })
  let target: string
  try {
    target = resolveInAnyRoot(roots, rootId, relative)
  } catch (e) {
    return Promise.resolve({ ok: false, target: "", message: String((e as Error)?.message ?? e) })
  }
  if (!existsSync(target)) {
    return Promise.resolve({ ok: false, target, message: "路径不存在（可能已移动或删除）" })
  }
  // 白名单按目标实际形态校验：文件严格过后缀；目录免后缀（隐藏段仍拒）
  const isDir = statSync(target).isDirectory()
  if (!isDocPath(spec, relative, !isDir)) {
    return Promise.resolve({ ok: false, target, message: `文档白名单外: ${relative}` })
  }
  return new Promise((resolve) => {
    const [cmd, args] =
      process.platform === "darwin"
        ? ["open", ["-a", EDITOR_APP, target]]
        : ["code", [target]]
    runner(cmd, args, (err) => {
      if (err) {
        resolve({ ok: false, target, message: `打开失败（本机需安装 ${EDITOR_APP}）: ${err.message}` })
      } else {
        resolve({ ok: true, target })
      }
    })
  })
}

/** workspace.projects 的条目：WorkStation 下的项目目录（一级或二级） */
export interface WorkspaceProject {
  /** 项目目录名（二级项目取二级目录名，如 rc-fuse） */
  name: string
  /** project 根内相对路径（一级项目为目录名，二级项目为「一级/二级」；可传给 docs.open 整体打开该项目） */
  path: string
  /** 目录修改时间（epoch ms） */
  mtime?: number
}

/**
 * 列出项目根（project 根 = ~/Desktop/WorkStation）下的项目目录（一级 + 二级），按修改时间倒序。
 * 一级目录含 .git 即收；不含 .git 的普通一级目录（如 rc/）继续下探其二级目录，二级目录含 .git 也收
 * （2026-12-31 用户要求：首页项目概览支持二级目录）。
 * 只收非隐藏的常规目录，且目录下必须有 .git（目录或文件，2026-12-28 用户要求：
 * 只有 git 仓库才算项目）；跳过 node_modules 与符号链接；目录 stat 失败跳过。
 */
export async function listWorkspaceProjects(
  roots: readonly DocRootSpec[],
): Promise<WorkspaceProject[]> {
  const spec = roots.find((r) => r.id === "project")
  if (!spec || !existsSync(spec.root)) return []
  const entries = await readdir(spec.root, { withFileTypes: true })
  const out: WorkspaceProject[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    if (entry.name.startsWith(".") || entry.name === "node_modules") continue
    if (entry.isSymbolicLink()) continue
    const firstDir = nodePath.join(spec.root, entry.name)
    // 只认目录下存在 .git（普通仓库是目录，worktree 是文件）的目录为项目
    if (existsSync(nodePath.join(firstDir, ".git"))) {
      try {
        const mtime = statSync(firstDir).mtimeMs
        out.push({ name: entry.name, path: entry.name, mtime })
      } catch {
        // 竞态删除不致命：跳过
      }
      continue
    }
    // 一级目录不是 git 仓库时下探二级目录（如 WorkStation/rc/rc-fuse）
    let children
    try {
      children = await readdir(firstDir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const child of children) {
      if (!child.isDirectory()) continue
      if (child.name.startsWith(".") || child.name === "node_modules") continue
      if (child.isSymbolicLink()) continue
      const secondDir = nodePath.join(firstDir, child.name)
      if (!existsSync(nodePath.join(secondDir, ".git"))) continue
      try {
        const mtime = statSync(secondDir).mtimeMs
        out.push({ name: child.name, path: `${entry.name}/${child.name}`, mtime })
      } catch {
        // 竞态删除不致命：跳过
      }
    }
  }
  out.sort((a, b) => (b.mtime ?? 0) - (a.mtime ?? 0))
  return out
}
