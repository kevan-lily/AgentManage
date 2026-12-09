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
