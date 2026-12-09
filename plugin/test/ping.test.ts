import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import type { Amui } from "../src/rpc.ts"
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
})
