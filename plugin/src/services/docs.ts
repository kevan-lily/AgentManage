import { existsSync, statSync, type Dirent } from "node:fs"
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
