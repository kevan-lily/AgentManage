import { describe, expect, it } from "vitest"
import { listBranches } from "../src/services/git.ts"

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
