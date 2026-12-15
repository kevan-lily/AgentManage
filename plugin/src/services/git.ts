import { execFile } from "node:child_process"

/**
 * 进程执行器注入签名：与 docs.ts openDocInEditor 同一模式（默认 execFile，测试注入假实现）。
 * 差异点：listBranches 需要读 git 的 stdout 输出（分支清单），故 cb 多带一个 stdout 参数
 * （默认实现从 execFile 回调透传；假 runner 直接给字面量输出）。
 */
export type GitRunner = (
  cmd: string,
  args: string[],
  cb: (err: Error | null, stdout: string) => void,
) => void

/** git.branches 的返回：目录、当前分支（detached HEAD 时空串）、字典序分支清单 */
export interface BranchList {
  /** 查询目录（原样回显入参） */
  directory: string
  /** 当前分支名；detached HEAD 时为空串（三字段全为 JSON 值，不含 undefined，RPC 编码器要求） */
  current: string
  /** 分支名清单，按 localeCompare 字典序升序 */
  branches: string[]
}

/** 把 runner 回调的错误转成含 stderr 摘要的 Error（execFile 的 err 对象通常自带 stderr 属性） */
function toGitError(err: Error): Error {
  const stderr = (err as Error & { stderr?: unknown }).stderr
  // stderr 优先（git 的失败原因在里面）；缺失或非字符串时回退 err.message
  const summary = typeof stderr === "string" && stderr.trim() ? stderr.trim() : err.message
  return new Error(`git branch 读取失败: ${summary}`)
}

/**
 * 列出指定目录 git 仓库的分支（只读，无任何写操作）。
 * 两次查询命令：git -C <dir> branch --list --format=%(refname:short) 取全部分支；
 * git -C <dir> branch --show-current 取当前分支（detached HEAD 输出空串）。
 * 任一命令失败即 reject（错误消息含 stderr 摘要）；分支按字典序排序。
 * runner 参数供测试注入（默认 child_process.execFile，10 秒超时）。
 */
export function listBranches(
  directory: string,
  runner: GitRunner = (cmd, args, cb) =>
    execFile(cmd, args, { timeout: 10_000 }, (err, stdout) => cb(err ?? null, stdout ?? "")),
): Promise<BranchList> {
  return new Promise<BranchList>((resolve, reject) => {
    // 第一次：分支清单（--format 只取短名，剥掉 * 前缀等修饰）
    runner("git", ["-C", directory, "branch", "--list", "--format=%(refname:short)"], (err1, listOut) => {
      if (err1) return reject(toGitError(err1))
      // 第二次：当前分支；依赖第一次成功（非 git 仓库两条命令都会失败，报第一次的错误即可）
      runner("git", ["-C", directory, "branch", "--show-current"], (err2, currentOut) => {
        if (err2) return reject(toGitError(err2))
        // 逐行 trim、滤空（末尾换行），再按字典序升序
        const branches = listOut
          .split("\n")
          .map((line) => line.trim())
          .filter((line) => line !== "")
          .sort((a, b) => a.localeCompare(b))
        resolve({ directory, current: currentOut.trim(), branches })
      })
    })
  })
}
