import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import type { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import { parseJsonc, readConfigFile, writeConfigFile } from "../src/services/config.ts"

/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempConfigHome(): string {
  const dir = nodePath.join(tmpdir(), `amui-config-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 构造 RPC 调用上下文：config 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(): RpcCallContext<typeof Amui["methods"]["config.read"]> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error("config 方法不会走到 error 工厂")
    },
  } as unknown as RpcCallContext<typeof Amui["methods"]["config.read"]>
}

describe("parseJsonc", () => {
  it("容忍 // 行注释", () => {
    expect(parseJsonc('{\n  // 这是注释\n  "a": 1\n}')).toEqual({ a: 1 })
  })

  it("容忍 /* */ 块注释", () => {
    expect(parseJsonc('{\n  /* 块\n   注释 */\n  "a": 1\n}')).toEqual({ a: 1 })
  })

  it("容忍尾逗号（对象与数组）", () => {
    expect(parseJsonc('{ "a": 1, "b": [1, 2, 3,], }')).toEqual({ a: 1, b: [1, 2, 3] })
  })

  it("字符串内的 // 与 ] 不误剥", () => {
    expect(parseJsonc('{ "url": "http://x//y", "s": "a,]" }')).toEqual({ url: "http://x//y", s: "a,]" })
  })

  it("注释后的尾逗号（逗号与括号间夹注释）", () => {
    expect(parseJsonc('{ "a": 1, /* 尾注释 */ }')).toEqual({ a: 1 })
  })

  it("非法 JSON 抛错", () => {
    expect(() => parseJsonc('{ "a": 1 ~~ }')).toThrow()
    expect(() => parseJsonc("不是 JSON")).toThrow()
  })

  it("字符串内转义引号后接 // 不误剥为注释", () => {
    // JSON 文本为 "a\"//b"：剥除器若不处理转义会把 // 当注释起点
    expect(parseJsonc('"a\\"//b"')).toBe('a"//b')
  })

  it("未闭合块注释收敛为剥到文件尾（不抛错）", () => {
    // 现实现：indexOf("*/") 未命中时剥到文本末尾，剩余部分是合法 JSON
    expect(parseJsonc('{ "a": 1 } /* 未闭合到尾')).toEqual({ a: 1 })
  })
})

describe("readConfigFile", () => {
  it("目录不存在时返回 exists:false 而非报错", async () => {
    const home = makeTempConfigHome() // 故意不 mkdir
    await expect(readConfigFile(home)).resolves.toEqual({ exists: false, text: "" })
  })

  it("目录存在但无配置文件时返回 exists:false", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    await expect(readConfigFile(home)).resolves.toEqual({ exists: false, text: "" })
  })

  it("只有 opencode.json 时读它", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    writeFileSync(nodePath.join(home, "opencode.json"), '{ "from": "json" }', "utf8")
    const got = await readConfigFile(home)
    expect(got.exists).toBe(true)
    expect(got.text).toBe('{ "from": "json" }')
  })

  it(".jsonc 与 .json 同时存在时 .jsonc 优先", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    writeFileSync(nodePath.join(home, "opencode.jsonc"), '{ "from": "jsonc" }', "utf8")
    writeFileSync(nodePath.join(home, "opencode.json"), '{ "from": "json" }', "utf8")
    const got = await readConfigFile(home)
    expect(got.exists).toBe(true)
    expect(got.text).toBe('{ "from": "jsonc" }')
  })
})

describe("writeConfigFile", () => {
  it("合法 JSON 写后读回一致", async () => {
    const home = makeTempConfigHome()
    await writeConfigFile(home, '{ "testAmui": true }')
    const got = await readConfigFile(home)
    expect(got.exists).toBe(true)
    expect(got.text).toBe('{ "testAmui": true }')
  })

  it("带注释与尾逗号的 jsonc 原文可写", async () => {
    const home = makeTempConfigHome()
    const text = '{\n  // 管理端写入\n  "model": "claude/sonnet",\n}\n'
    await writeConfigFile(home, text)
    expect(readFileSync(nodePath.join(home, "opencode.json"), "utf8")).toBe(text)
  })

  it("目标目录缺失时自动 mkdir -p", async () => {
    const home = makeTempConfigHome() // 不预先建目录
    await writeConfigFile(home, "{}")
    expect(existsSync(nodePath.join(home, "opencode.json"))).toBe(true)
  })

  it("非法 JSON 拒写：抛错且不落盘", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    await expect(writeConfigFile(home, "{ 非法 ~~")).rejects.toThrow()
    expect(existsSync(nodePath.join(home, "opencode.json"))).toBe(false)
  })

  it("非法 JSON 拒写时已有原文件保持不变", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    const original = '{ "keep": true }'
    writeFileSync(nodePath.join(home, "opencode.json"), original, "utf8")
    await expect(writeConfigFile(home, "{ 非法 ~~")).rejects.toThrow()
    expect(readFileSync(nodePath.join(home, "opencode.json"), "utf8")).toBe(original)
  })

  it("无 .jsonc 时写 opencode.json", async () => {
    const home = makeTempConfigHome()
    await writeConfigFile(home, "{}")
    expect(existsSync(nodePath.join(home, "opencode.json"))).toBe(true)
    expect(existsSync(nodePath.join(home, "opencode.jsonc"))).toBe(false)
  })

  it("已有 .jsonc 时写 .jsonc（保持用户文件格式）", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    writeFileSync(nodePath.join(home, "opencode.jsonc"), '{ "old": 1 }', "utf8")
    writeFileSync(nodePath.join(home, "opencode.json"), '{ "old": 2 }', "utf8")
    await writeConfigFile(home, '{ "new": true }')
    expect(readFileSync(nodePath.join(home, "opencode.jsonc"), "utf8")).toBe('{ "new": true }')
    expect(readFileSync(nodePath.join(home, "opencode.json"), "utf8")).toBe('{ "old": 2 }')
  })

  it("rename 失败时清理临时文件，不残留 tmp-*", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    // 把目标路径建成目录：写临时文件成功、rename 到目录路径必然失败（EISDIR）
    mkdirSync(nodePath.join(home, "opencode.json"))
    await expect(writeConfigFile(home, '{ "x": 1 }')).rejects.toThrow()
    const leftovers = readdirSync(home).filter((name) => name.startsWith("opencode.json.tmp-"))
    expect(leftovers).toEqual([])
  })
})

describe("createHandlers 接线：config.read / config.write", () => {
  it("config.read 文件不存在返回 { exists:false, text:'' }", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const read = handlers["config.read"] as (input: {}, ctx: ReturnType<typeof makeCallContext>) => Promise<{ exists: boolean; text: string }>
    await expect(read({}, makeCallContext())).resolves.toEqual({ exists: false, text: "" })
  })

  it("config.write 落盘后 config.read 读回一致", async () => {
    const home = makeTempConfigHome()
    const handlers = createHandlers({ configHome: home })
    const write = handlers["config.write"] as (input: { text: string }, ctx: ReturnType<typeof makeCallContext>) => Promise<{ ok: boolean }>
    const read = handlers["config.read"] as (input: {}, ctx: ReturnType<typeof makeCallContext>) => Promise<{ exists: boolean; text: string }>
    const text = '{ "viaRpc": true }'
    await expect(write({ text }, makeCallContext())).resolves.toEqual({ ok: true })
    await expect(read({}, makeCallContext())).resolves.toEqual({ exists: true, text })
  })

  it("config.write 非法 JSON 拒绝且原文件不变", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    const original = '{ "keep": true }'
    writeFileSync(nodePath.join(home, "opencode.json"), original, "utf8")
    const handlers = createHandlers({ configHome: home })
    const write = handlers["config.write"] as (input: { text: string }, ctx: ReturnType<typeof makeCallContext>) => Promise<{ ok: boolean }>
    await expect(write({ text: "{ bad ~~" }, makeCallContext())).rejects.toThrow()
    expect(readFileSync(nodePath.join(home, "opencode.json"), "utf8")).toBe(original)
  })
})
