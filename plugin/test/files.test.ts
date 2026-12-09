import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import { readIdentityFile, writeIdentityFile } from "../src/services/files.ts"

/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempConfigHome(): string {
  const dir = nodePath.join(tmpdir(), `amui-files-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 构造 RPC 调用上下文：identity 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(
  method: "identity.read" | "identity.write",
): RpcCallContext<typeof Amui["methods"]["identity.read"]> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error(`${method} 方法不会走到 error 工厂`)
    },
  } as unknown as RpcCallContext<typeof Amui["methods"]["identity.read"]>
}

describe("objectShape：identity 契约字段校验", () => {
  it("identity.read 要求 file 字段是 string", () => {
    const schema = Amui.methods["identity.read"].input
    const bad = schema["~standard"].validate({ file: 123 })
    expect((bad as { issues?: { message: string }[] }).issues?.[0]?.message).toContain("file")
    const ok = schema["~standard"].validate({ file: "AGENTS.md" })
    expect((ok as { value: unknown }).value).toEqual({ file: "AGENTS.md" })
  })

  it("identity.write 要求 file 与 text 都是 string", () => {
    const schema = Amui.methods["identity.write"].input
    const bad = schema["~standard"].validate({ file: "AGENTS.md" })
    expect((bad as { issues?: { message: string }[] }).issues?.[0]?.message).toContain("text")
    const ok = schema["~standard"].validate({ file: "user.md", text: "# hi" })
    expect((ok as { value: unknown }).value).toEqual({ file: "user.md", text: "# hi" })
  })
})

describe("白名单校验（防路径穿越与误写）", () => {
  it("readIdentityFile：白名单外 file 抛错（../evil、MEMORY.md）", async () => {
    const home = makeTempConfigHome()
    await expect(readIdentityFile(home, "../evil")).rejects.toThrow("白名单")
    await expect(readIdentityFile(home, "MEMORY.md")).rejects.toThrow("白名单")
  })

  it("writeIdentityFile：白名单外 file 抛错且不落盘", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    await expect(writeIdentityFile(home, "../evil", "x")).rejects.toThrow("白名单")
    await expect(writeIdentityFile(home, "MEMORY.md", "x")).rejects.toThrow("白名单")
    // 目录里不应有任何文件被创建（含逃逸出 configHome 的 ../evil）
    expect(existsSync(nodePath.join(home, "MEMORY.md"))).toBe(false)
    expect(existsSync(nodePath.join(home, "..", "evil"))).toBe(false)
  })

  it("handlers 接线：identity.read / identity.write 白名单外同样抛错", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const read = handlers["identity.read"] as (input: { file: string }, ctx: ReturnType<typeof makeCallContext>) => Promise<unknown>
    const write = handlers["identity.write"] as (input: { file: string; text: string }, ctx: ReturnType<typeof makeCallContext>) => Promise<unknown>
    await expect(read({ file: "../evil" }, makeCallContext("identity.read"))).rejects.toThrow("白名单")
    await expect(write({ file: "../evil", text: "x" }, makeCallContext("identity.write"))).rejects.toThrow("白名单")
    await expect(read({ file: "MEMORY.md" }, makeCallContext("identity.read"))).rejects.toThrow("白名单")
    await expect(write({ file: "MEMORY.md", text: "x" }, makeCallContext("identity.write"))).rejects.toThrow("白名单")
  })
})

describe("readIdentityFile", () => {
  it("目录缺失时返回 exists:false 而非报错", async () => {
    const home = makeTempConfigHome() // 故意不 mkdir
    await expect(readIdentityFile(home, "AGENTS.md")).resolves.toEqual({ exists: false, text: "" })
    await expect(readIdentityFile(home, "user.md")).resolves.toEqual({ exists: false, text: "" })
  })

  it("目录存在但文件缺失时返回 exists:false", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    await expect(readIdentityFile(home, "AGENTS.md")).resolves.toEqual({ exists: false, text: "" })
  })

  it("文件存在时读回原文", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    writeFileSync(nodePath.join(home, "AGENTS.md"), "# 全局指令\n保持简短。", "utf8")
    writeFileSync(nodePath.join(home, "user.md"), "# 用户画像\n李正铠", "utf8")
    await expect(readIdentityFile(home, "AGENTS.md")).resolves.toEqual({ exists: true, text: "# 全局指令\n保持简短。" })
    await expect(readIdentityFile(home, "user.md")).resolves.toEqual({ exists: true, text: "# 用户画像\n李正铠" })
  })
})

describe("writeIdentityFile：AGENTS.md", () => {
  it("写后读回一致", async () => {
    const home = makeTempConfigHome()
    const text = "# 全局指令\n\n- 回复使用简体中文\n"
    await writeIdentityFile(home, "AGENTS.md", text)
    const got = await readIdentityFile(home, "AGENTS.md")
    expect(got.exists).toBe(true)
    expect(got.text).toBe(text)
  })

  it("目录缺失时自动 mkdir -p", async () => {
    const home = makeTempConfigHome() // 不预先建目录
    await writeIdentityFile(home, "AGENTS.md", "# t")
    expect(existsSync(nodePath.join(home, "AGENTS.md"))).toBe(true)
  })

  it("写 AGENTS.md 不触碰全局配置 instructions（配置文件不被创建）", async () => {
    const home = makeTempConfigHome()
    await writeIdentityFile(home, "AGENTS.md", "# t")
    expect(existsSync(nodePath.join(home, "opencode.json"))).toBe(false)
    expect(existsSync(nodePath.join(home, "opencode.jsonc"))).toBe(false)
  })

  it("已存在的 AGENTS.md 被整体覆盖（编辑器语义）", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    writeFileSync(nodePath.join(home, "AGENTS.md"), "旧内容", "utf8")
    await writeIdentityFile(home, "AGENTS.md", "新内容")
    expect(readFileSync(nodePath.join(home, "AGENTS.md"), "utf8")).toBe("新内容")
  })
})

describe("writeIdentityFile：user.md 的 instructions 幂等维护", () => {
  const ENTRY = "~/.config/opencode/user.md"

  it("全局配置文件不存在：创建含 instructions 数组的新配置", async () => {
    const home = makeTempConfigHome()
    await writeIdentityFile(home, "user.md", "# 用户画像")
    // user.md 本体落盘
    expect(existsSync(nodePath.join(home, "user.md"))).toBe(true)
    // 全局配置被创建且含 instructions 条目
    expect(existsSync(nodePath.join(home, "opencode.json"))).toBe(true)
    const config = JSON.parse(readFileSync(nodePath.join(home, "opencode.json"), "utf8")) as { instructions: string[] }
    expect(config.instructions).toEqual([ENTRY])
  })

  it("全局配置无 instructions 字段：新建数组并追加", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    writeFileSync(nodePath.join(home, "opencode.json"), '{ "model": "claude/sonnet" }', "utf8")
    await writeIdentityFile(home, "user.md", "# 用户画像")
    const config = JSON.parse(readFileSync(nodePath.join(home, "opencode.json"), "utf8")) as {
      model: string
      instructions: string[]
    }
    expect(config.instructions).toEqual([ENTRY])
    // 其他字段原样保留
    expect(config.model).toBe("claude/sonnet")
  })

  it("instructions 已含条目：不动（含条目顺序与其他条目）", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    const original = JSON.stringify({
      model: "claude/sonnet",
      instructions: ["~/notes/rules.md", ENTRY, "~/team/rules.md"],
    })
    writeFileSync(nodePath.join(home, "opencode.json"), original, "utf8")
    await writeIdentityFile(home, "user.md", "# 用户画像")
    const config = JSON.parse(readFileSync(nodePath.join(home, "opencode.json"), "utf8")) as { instructions: string[] }
    expect(config.instructions).toEqual(["~/notes/rules.md", ENTRY, "~/team/rules.md"])
  })

  it("重复写 user.md 不产生重复条目", async () => {
    const home = makeTempConfigHome()
    await writeIdentityFile(home, "user.md", "第一版")
    await writeIdentityFile(home, "user.md", "第二版")
    const config = JSON.parse(readFileSync(nodePath.join(home, "opencode.json"), "utf8")) as { instructions: string[] }
    expect(config.instructions.filter((item) => item === ENTRY)).toHaveLength(1)
    // 文件本体是最新内容
    expect(readFileSync(nodePath.join(home, "user.md"), "utf8")).toBe("第二版")
  })

  it("保留 instructions 数组中其他条目", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    writeFileSync(nodePath.join(home, "opencode.json"), '{ "instructions": ["~/team/rules.md"] }', "utf8")
    await writeIdentityFile(home, "user.md", "# 用户画像")
    const config = JSON.parse(readFileSync(nodePath.join(home, "opencode.json"), "utf8")) as { instructions: string[] }
    expect(config.instructions).toEqual(["~/team/rules.md", ENTRY])
  })

  it("容忍全局配置含 JSONC 注释与尾逗号（注释丢失是 parseJsonc→stringify 的已知行为）", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    writeFileSync(
      nodePath.join(home, "opencode.json"),
      '{\n  // 模型设置\n  "model": "claude/sonnet", /* 行内 */\n}',
      "utf8",
    )
    await writeIdentityFile(home, "user.md", "# 用户画像")
    const config = JSON.parse(readFileSync(nodePath.join(home, "opencode.json"), "utf8")) as {
      model: string
      instructions: string[]
    }
    expect(config.model).toBe("claude/sonnet")
    expect(config.instructions).toEqual([ENTRY])
  })

  it("全局配置顶层非对象或 instructions 非数组时拒绝维护并抛错（原文件不动）", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    // 顶层是数组
    writeFileSync(nodePath.join(home, "opencode.json"), "[1, 2]", "utf8")
    await expect(writeIdentityFile(home, "user.md", "x")).rejects.toThrow()
    expect(readFileSync(nodePath.join(home, "opencode.json"), "utf8")).toBe("[1, 2]")
    // instructions 是字符串
    writeFileSync(nodePath.join(home, "opencode.json"), '{ "instructions": "not-array" }', "utf8")
    await expect(writeIdentityFile(home, "user.md", "x")).rejects.toThrow()
    expect(readFileSync(nodePath.join(home, "opencode.json"), "utf8")).toBe('{ "instructions": "not-array" }')
  })
})

describe("createHandlers 接线：identity.read / identity.write", () => {
  it("identity.read 文件不存在返回 { exists:false, text:'' }", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const read = handlers["identity.read"] as (input: { file: string }, ctx: ReturnType<typeof makeCallContext>) => Promise<{ exists: boolean; text: string }>
    await expect(read({ file: "AGENTS.md" }, makeCallContext("identity.read"))).resolves.toEqual({ exists: false, text: "" })
  })

  it("identity.write 落盘后 identity.read 读回一致（AGENTS.md）", async () => {
    const home = makeTempConfigHome()
    const handlers = createHandlers({ configHome: home })
    const read = handlers["identity.read"] as (input: { file: string }, ctx: ReturnType<typeof makeCallContext>) => Promise<{ exists: boolean; text: string }>
    const write = handlers["identity.write"] as (input: { file: string; text: string }, ctx: ReturnType<typeof makeCallContext>) => Promise<{ ok: boolean }>
    const text = "# 全局指令\n经 RPC 写入"
    await expect(write({ file: "AGENTS.md", text }, makeCallContext("identity.write"))).resolves.toEqual({ ok: true })
    await expect(read({ file: "AGENTS.md" }, makeCallContext("identity.read"))).resolves.toEqual({ exists: true, text })
  })

  it("identity.write user.md 后经 handlers 读全局配置确认 instructions 含条目", async () => {
    const home = makeTempConfigHome()
    const handlers = createHandlers({ configHome: home })
    const write = handlers["identity.write"] as (input: { file: string; text: string }, ctx: ReturnType<typeof makeCallContext>) => Promise<{ ok: boolean }>
    await expect(write({ file: "user.md", text: "# 用户画像" }, makeCallContext("identity.write"))).resolves.toEqual({ ok: true })
    const config = JSON.parse(readFileSync(nodePath.join(home, "opencode.json"), "utf8")) as { instructions: string[] }
    expect(config.instructions).toContain("~/.config/opencode/user.md")
  })
})
