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
