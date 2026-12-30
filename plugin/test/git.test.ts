import { describe, expect, it } from "vitest"
import { listBranches, listCommits } from "../src/services/git.ts"

/** git log 的 pretty format（与 git.ts COMMIT_LOG_FORMAT 保持一致，此处按字面量断言命令形态） */
const COMMIT_LOG_FORMAT = "%H%x1f%h%x1f%an%x1f%aI%x1f%s"

/**
 * git.branches 服务层测试：全部注入假 runner，不真跑 git 进程。
 * 假 runner 按 args 特征分发（--list 给分支清单，否则给当前分支），
 * err 路径直接回调错误，模拟非 git 仓库 / 目录不存在等失败。
 */
describe("listBranches", () => {
  it("正常仓库：返回字典序分支清单与当前分支", async () => {
    // 记录 runner 收到的每次调用参数，末尾校验命令形态
    const calls: Array<{ cmd: string; args: string[] }> = []
    const result = await listBranches("/repo/demo", (cmd, args, cb) => {
      calls.push({ cmd, args })
      if (args.includes("--list")) {
        // 分支清单乱序给出，服务层应按字典序排序
        cb(null, "main\nfeat/x\n")
      } else {
        cb(null, "main\n")
      }
    })
    expect(result).toEqual({
      directory: "/repo/demo",
      current: "main",
      branches: ["feat/x", "main"],
    })
    // 命令形态：git -C <directory> branch --list/--show-current 两次调用
    expect(calls).toHaveLength(2)
    expect(calls[0]).toEqual({
      cmd: "git",
      args: ["-C", "/repo/demo", "branch", "--list", "--format=%(refname:short)"],
    })
    expect(calls[1]).toEqual({ cmd: "git", args: ["-C", "/repo/demo", "branch", "--show-current"] })
  })

  it("非 git 仓库：runner 回 err，抛 Error 且 message 含 git", async () => {
    const promise = listBranches("/not-a-repo", (_cmd, _args, cb) =>
      cb(new Error("fatal: not a git repository"), ""),
    )
    await expect(promise).rejects.toThrow(/git/)
  })

  it("目录不存在：同走 err 路径，断言抛错", async () => {
    const promise = listBranches("/no/such/dir", (_cmd, _args, cb) =>
      cb(new Error("fatal: cannot change to '/no/such/dir'"), ""),
    )
    await expect(promise).rejects.toThrow(Error)
  })

  it("detached HEAD：--show-current 返回空串，current 为空且分支照常返回", async () => {
    const result = await listBranches("/repo/detached", (_cmd, args, cb) => {
      if (args.includes("--list")) {
        cb(null, "dev\nmain\n")
      } else {
        // detached HEAD 下 --show-current 输出为空
        cb(null, "")
      }
    })
    // 三字段全为 JSON 值：current 空串而非 undefined（RPC 编码器不接受 undefined 键值）
    expect(result).toEqual({ directory: "/repo/detached", current: "", branches: ["dev", "main"] })
  })
})

/**
 * git.commits 服务层测试：全部注入假 runner，不真跑 git 进程。
 * 覆盖：字段拆分、limit 归一化（缺省/上限/非正数）、失败错误消息前缀、
 * 命令行参数形态与只读断言（无任何写动词）。
 */
describe("listCommits", () => {
  it("正常仓库：0x1f 字段拆分、命令形态只读、limit 缺省 20", async () => {
    const calls: Array<{ cmd: string; args: string[] }> = []
    const result = await listCommits("/repo/demo", undefined, (cmd, args, cb) => {
      calls.push({ cmd, args })
      cb(
        null,
        [
          "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0",
          "a1b2c3d",
          "吴八",
          "2026-12-29T10:00:00+08:00",
          "fix: 修复登录超时",
        ].join("\x1f") +
          "\n" +
          [
            "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
            "deadbee",
            "李四",
            "2026-12-28T09:30:00+08:00",
            "docs: 更新接口文档",
          ].join("\x1f"),
      )
    })
    // 逐字段对齐契约：hash/shortHash/message/author/date
    expect(result).toEqual({
      directory: "/repo/demo",
      commits: [
        {
          hash: "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6a7b8c9d0",
          shortHash: "a1b2c3d",
          message: "fix: 修复登录超时",
          author: "吴八",
          date: "2026-12-29T10:00:00+08:00",
        },
        {
          hash: "deadbeefdeadbeefdeadbeefdeadbeefdeadbeef",
          shortHash: "deadbee",
          message: "docs: 更新接口文档",
          author: "李四",
          date: "2026-12-28T09:30:00+08:00",
        },
      ],
    })
    // 命令形态：git -C <dir> log -n 20 --pretty=format:%H%x1f%h%x1f%an%x1f%aI%x1f%s
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual({
      cmd: "git",
      args: ["-C", "/repo/demo", "log", "-n", "20", `--pretty=format:${COMMIT_LOG_FORMAT}`],
    })
    // 只读断言：参数不含任何 git 写动词
    for (const writeVerb of ["commit", "push", "reset", "rebase", "merge", "cherry-pick", "tag", "clean"]) {
      expect(calls[0].args).not.toContain(writeVerb)
    }
  })

  it("limit 归一化：上限 50、非正数/NaN 回落 20、小数向下取整", async () => {
    const cases: Array<{ input: number | undefined; expected: string }> = [
      { input: 30, expected: "30" },
      { input: 50, expected: "50" },
      { input: 100, expected: "50" }, // 超上限按 50
      { input: 0, expected: "20" }, // 非正数回落默认
      { input: -5, expected: "20" },
      { input: Number.NaN, expected: "20" },
      { input: 7.9, expected: "7" }, // 小数向下取整
    ]
    for (const { input, expected } of cases) {
      let received = ""
      await listCommits("/repo/demo", input, (_cmd, args, cb) => {
        received = args[4] // args = [-C, dir, log, -n, <limit>, --pretty=...]
        cb(null, "")
      })
      expect(received).toBe(expected)
    }
  })

  it("失败：错误消息前缀「git log 读取失败: 」且含 stderr 摘要", async () => {
    const withStderr = Object.assign(new Error("git exited with code 128"), {
      stderr: "fatal: not a git repository",
    })
    await expect(listCommits("/not-a-repo", undefined, (_c, _a, cb) => cb(withStderr, ""))).rejects.toThrow(
      /^git log 读取失败: fatal: not a git repository$/,
    )
    // 无 stderr 时回退 err.message
    const noStderr = new Error("spawn git ENOENT")
    await expect(listCommits("/no/such/dir", undefined, (_c, _a, cb) => cb(noStderr, ""))).rejects.toThrow(
      "git log 读取失败: spawn git ENOENT",
    )
  })

  it("空仓库：输出为空串时 commits 为空数组", async () => {
    const result = await listCommits("/repo/empty", undefined, (_cmd, _args, cb) => cb(null, ""))
    expect(result).toEqual({ directory: "/repo/empty", commits: [] })
  })

  it("防御：subject 意外含 0x1f 时不丢内容，多余段拼回 message", async () => {
    const result = await listCommits("/repo/odd", undefined, (_cmd, _args, cb) =>
      cb(null, ["h1", "h2", "author", "2026-01-01T00:00:00Z", "msg part1", "msg part2"].join("\x1f")),
    )
    expect(result.commits[0]).toMatchObject({
      hash: "h1",
      shortHash: "h2",
      author: "author",
      date: "2026-01-01T00:00:00Z",
      message: "msg part1\x1fmsg part2",
    })
  })
})
