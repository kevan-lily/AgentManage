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
  // rel 为空串表示指向根目录本身，也不是合法的文件定位；以 ".." 开头或为绝对路径表示走出根
  if (rel === "" || rel.startsWith("..") || nodePath.isAbsolute(rel)) {
    throw new Error("路径越界")
  }
  return target
}
