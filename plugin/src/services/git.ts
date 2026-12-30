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

/**
 * 把 runner 回调的错误转成含 stderr 摘要的 Error（execFile 的 err 对象通常自带 stderr 属性）。
 * prefix 为中文错误前缀（如「git branch 读取失败」「git log 读取失败」），由各查询自报家门。
 */
function toGitError(prefix: string, err: Error): Error {
  const stderr = (err as Error & { stderr?: unknown }).stderr
  // stderr 优先（git 的失败原因在里面）；缺失或非字符串时回退 err.message
  const summary = typeof stderr === "string" && stderr.trim() ? stderr.trim() : err.message
  return new Error(`${prefix}: ${summary}`)
}

/** git.commits 的单条提交记录：完整 hash、短 hash、subject 单行、作者名、ISO 8601 时间 */
export interface CommitEntry {
  /** 完整 commit hash（%H） */
  hash: string
  /** 短 hash（%h） */
  shortHash: string
  /** 提交说明单行 subject（%s） */
  message: string
  /** 作者名（%an） */
  author: string
  /** 作者时间 ISO 8601 带时区（%aI） */
  date: string
}

/** git.commits 的返回：目录（原样回显入参）与提交清单（新→旧，git log 天然顺序） */
export interface CommitList {
  /** 查询目录（原样回显入参） */
  directory: string
  /** 提交清单，按 git log 默认顺序（最新在前）；空仓库给空数组 */
  commits: CommitEntry[]
}

/**
 * 归一化 limit：缺失/非正数/非有限数回落 20，超过 50 按 50，小数向下取整。
 * 独立导出供单测直接覆盖边界（-n 参数最终取这里的返回值）。
 */
export function normalizeCommitLimit(limit: number | undefined): number {
  if (typeof limit !== "number" || !Number.isFinite(limit) || limit <= 0) return 20
  return Math.min(Math.floor(limit), 50)
}

/** git log 的 pretty format：字段间用 0x1f（ASCII 单元分隔符）隔开，逐条一行，杜绝 shell 注入面 */
const COMMIT_LOG_FORMAT = "%H%x1f%h%x1f%an%x1f%aI%x1f%s"

/**
 * 列出指定目录 git 仓库的提交记录（只读，无任何写操作，仅 git log 查询）。
 * 命令：git -C <dir> log -n <limit> --pretty=format:%H%x1f%h%x1f%an%x1f%aI%x1f%s。
 * limit 归一化见 normalizeCommitLimit（缺省 20、上限 50）。
 * 失败（非 git 仓库/目录不存在等）reject，错误消息前缀「git log 读取失败: 」+ stderr 摘要。
 * runner 参数供测试注入（默认 child_process.execFile，不经 shell，10 秒超时）。
 */
export function listCommits(
  directory: string,
  limit: number | undefined,
  runner: GitRunner = (cmd, args, cb) =>
    execFile(cmd, args, { timeout: 10_000 }, (err, stdout) => cb(err ?? null, stdout ?? "")),
): Promise<CommitList> {
  const effectiveLimit = normalizeCommitLimit(limit)
  return new Promise<CommitList>((resolve, reject) => {
    runner(
      "git",
      ["-C", directory, "log", "-n", String(effectiveLimit), `--pretty=format:${COMMIT_LOG_FORMAT}`],
      (err, stdout) => {
        if (err) return reject(toGitError("git log 读取失败", err))
        // 逐行拆记录；行内按 0x1f 拆字段，前 4 段固定，剩余段拼回 message（防 subject 意外含分隔符丢内容）
        const commits = stdout
          .split("\n")
          .filter((line) => line !== "")
          .map((line) => {
            const parts = line.split("\x1f")
            const entry: CommitEntry = {
              hash: parts[0] ?? "",
              shortHash: parts[1] ?? "",
              author: parts[2] ?? "",
              date: parts[3] ?? "",
              message: parts.slice(4).join("\x1f"),
            }
            return entry
          })
        resolve({ directory, commits })
      },
    )
  })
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
      if (err1) return reject(toGitError("git branch 读取失败", err1))
      // 第二次：当前分支；依赖第一次成功（非 git 仓库两条命令都会失败，报第一次的错误即可）
      runner("git", ["-C", directory, "branch", "--show-current"], (err2, currentOut) => {
        if (err2) return reject(toGitError("git branch 读取失败", err2))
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
