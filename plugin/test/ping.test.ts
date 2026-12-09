import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui, objectShape } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import { resolveIn } from "../src/services/guard.ts"

/** ping 方法的 RPC 调用上下文类型，从 Amui 契约推导 */
type PingContext = RpcCallContext<typeof Amui["methods"]["ping"]>

/** 造一个干净的临时配置目录，保证测试之间互不串扰 */
function makeTempConfigHome(): string {
  return mkdtempSync(nodePath.join(tmpdir(), "amui-ping-test-"))
}

/** 构造 RPC 调用上下文：ping 没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(): PingContext {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error("ping 不会走到 error 工厂")
    },
  } as unknown as PingContext
}

describe("createHandlers().ping", () => {
  it("ping 返回 { pong: true }", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    await expect(handlers.ping({}, makeCallContext())).resolves.toEqual({ pong: true })
  })
})

describe("objectShape 契约校验", () => {
  /** 造一个要求 name 为 string 的校验器，覆盖字段类型分支 */
  const rawValidate = objectShape<{ name: string }>({ name: "string" })["~standard"].validate
  // objectShape 的 validate 是同步实现；StandardSchemaV1 签名含 Promise 分支，这里断言为同步 Result
  const validate = (v: unknown): { issues?: { message: string }[]; value?: unknown } =>
    rawValidate(v) as { issues?: { message: string }[]; value?: unknown }

  it("合法对象通过且原样返回", () => {
    const got = validate({ name: "demo" })
    expect(got.issues).toBeUndefined()
    expect(got.value).toEqual({ name: "demo" })
  })

  it("非对象入参（字符串）返回 issues", () => {
    const got = validate("not-an-object")
    expect(got.issues).toBeDefined()
    expect(got.issues?.[0]?.message).toContain("对象")
  })

  it("非对象入参（null）返回 issues", () => {
    expect(validate(null).issues).toBeDefined()
  })

  it("非对象入参（数组）返回 issues", () => {
    expect(validate([]).issues).toBeDefined()
  })

  it("字段类型错误返回带字段名的 issues", () => {
    const got = validate({ name: 123 })
    expect(got.issues).toBeDefined()
    expect(got.issues?.[0]?.message).toContain("name")
  })

  it('"array" 期望字段用 Array.isArray 判定（数组过、对象与非数组拒）', () => {
    // 同上：断言同步 Result 后再取 issues/value
    const arrValidate = (v: unknown): { issues?: { message: string }[]; value?: unknown } =>
      objectShape<{ list: string[] }>({ list: "array" })["~standard"].validate(v) as {
        issues?: { message: string }[]
        value?: unknown
      }
    expect(arrValidate({ list: ["a"] }).value).toEqual({ list: ["a"] })
    expect(arrValidate({ list: "不是数组" }).issues).toBeDefined()
    expect(arrValidate({ list: {} }).issues).toBeDefined()
  })
})

describe("resolveIn", () => {
  it("合法相对路径返回 configHome 内的绝对路径", () => {
    const root = makeTempConfigHome()
    const got = resolveIn(root, "sub/a.json")
    expect(got).toBe(nodePath.resolve(root, "sub/a.json"))
    expect(got.startsWith(nodePath.resolve(root) + nodePath.sep)).toBe(true)
  })

  it("越界相对路径抛出「路径越界」", () => {
    const root = makeTempConfigHome()
    expect(() => resolveIn(root, "../../etc")).toThrow("路径越界")
  })

  it("以 .. 开头的合法目录名（..foo）不误杀，落在根内", () => {
    const root = makeTempConfigHome()
    const got = resolveIn(root, "..foo")
    expect(got).toBe(nodePath.resolve(root, "..foo"))
    expect(got.startsWith(nodePath.resolve(root) + nodePath.sep)).toBe(true)
  })

  it("指向根目录本身（空串）仍视为越界", () => {
    const root = makeTempConfigHome()
    expect(() => resolveIn(root, "")).toThrow("路径越界")
  })

  it("纯 ..（上级目录）仍视为越界", () => {
    const root = makeTempConfigHome()
    expect(() => resolveIn(root, "..")).toThrow("路径越界")
  })
})
