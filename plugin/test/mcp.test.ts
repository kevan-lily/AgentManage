import { describe, expect, it } from "vitest"
import { normalizeMcpServers } from "../src/services/mcp.ts"

/**
 * mcp.servers 配置形状校验测试（normalizeMcpServers 纯函数）。
 *
 * 实测依据（OpenCode 2.3.2，plugin/node_modules/@opencode/schema/dist/config/mcp.js 与 dist/mcp.js）：
 * - 官方形态：顶层 mcp = { timeout?, servers?: Record<name, ServerConfig> }
 * - ServerConfig 是 tagged union：local（必填 type+command）| remote（必填 type+url），启用字段是 disabled
 * - 本机用户文件是旧兼容形态：mcp 直接是服务器字典（无 servers 层），且 enabled 字段会被服务端剥掉
 * - normalizeMcpServers 读校验统一这两种形态；前端 src/stores/opencode.js 的 mcpServersView 与此保持一致
 *   （镜像先例：stripJsonc 与前端 src/utils/jsonc.js 同规则，插件测试固化行为）
 */

/** 官方形态 local 合法条目 */
const localOk = {
  type: "local",
  command: ["codegraph", "serve", "--mcp"],
  disabled: false,
}

/** 官方形态 remote 合法条目 */
const remoteOk = {
  type: "remote",
  url: "https://example.com/mcp",
}

describe("normalizeMcpServers：入参形态守门", () => {
  it("raw 为 null / undefined / 数组 / 字符串时返回空结果（source=none），不抛错", () => {
    for (const raw of [null, undefined, [], "mcp", 42]) {
      const res = normalizeMcpServers(raw)
      expect(res.servers).toEqual([])
      expect(res.source).toBe("none")
    }
  })

  it("raw 为空对象时走顶层兼容路径，条目为空（source=legacy）", () => {
    const res = normalizeMcpServers({})
    expect(res.servers).toEqual([])
    expect(res.source).toBe("legacy")
  })
})

describe("normalizeMcpServers：官方 servers 层读取", () => {
  it("servers 层的 local 与 remote 合法条目全部提取，按 name 排序", () => {
    const res = normalizeMcpServers({
      servers: { zeta: remoteOk, alpha: localOk },
    })
    expect(res.source).toBe("servers")
    expect(res.servers.map((s) => s.name)).toEqual(["alpha", "zeta"])
    const alpha = res.servers[0]
    expect(alpha.type).toBe("local")
    expect(alpha.bad).toBe(false)
    expect(alpha.config).toEqual(localOk)
    const zeta = res.servers[1]
    expect(zeta.type).toBe("remote")
    expect(zeta.bad).toBe(false)
  })

  it("servers 层存在时忽略顶层的其他键（服务端以官方层为准）", () => {
    const res = normalizeMcpServers({
      servers: { only: localOk },
      legacyLeftover: remoteOk,
    })
    expect(res.source).toBe("servers")
    expect(res.servers.map((s) => s.name)).toEqual(["only"])
  })

  it("servers 层存在但为非对象（数组/字符串）时返回空结果（source=servers），不抛错", () => {
    const res = normalizeMcpServers({ servers: ["nope"] })
    expect(res.servers).toEqual([])
    expect(res.source).toBe("servers")
  })
})

describe("normalizeMcpServers：顶层字典兼容形态读取（本机用户文件现状）", () => {
  it("顶层键视为服务器条目，servers/timeout 保留键不当作条目", () => {
    const res = normalizeMcpServers({
      codegraph: { type: "local", command: ["codegraph", "serve", "--mcp"], enabled: true },
      timeout: { startup: 5000 },
    })
    expect(res.source).toBe("legacy")
    expect(res.servers.map((s) => s.name)).toEqual(["codegraph"])
    expect(res.servers[0].type).toBe("local")
    expect(res.servers[0].bad).toBe(false)
    // 未知字段 enabled 原样保留在 config 里（迁移写回时不丢用户数据）
    expect(res.servers[0].config).toEqual({
      type: "local",
      command: ["codegraph", "serve", "--mcp"],
      enabled: true,
    })
  })

  it("顶层条目形状与官方层条目走同一套校验（非法照样标 bad）", () => {
    const res = normalizeMcpServers({
      badOne: { type: "local" },
      goodOne: remoteOk,
    })
    expect(res.source).toBe("legacy")
    expect(res.servers).toHaveLength(2)
    expect(res.servers.find((s) => s.name === "badOne")?.bad).toBe(true)
    expect(res.servers.find((s) => s.name === "goodOne")?.bad).toBe(false)
  })
})

describe("normalizeMcpServers：条目形状校验（与官方 ServerConfig schema 一致）", () => {
  it("条目不是普通对象（字符串/数组/null）标 bad，error 说明原因", () => {
    const res = normalizeMcpServers({
      servers: { str: "oops", arr: ["x"], nil: null },
    })
    expect(res.servers.every((s) => s.bad)).toBe(true)
    expect(res.servers.every((s) => s.type === "unknown")).toBe(true)
    expect(res.servers.every((s) => typeof s.error === "string")).toBe(true)
  })
  it("非对象 bad 条目 raw 字段保留原始值（写回时不被改写为 {}）", () => {
    const res = normalizeMcpServers({
      servers: { str: "oops", arr: ["x"], nil: null },
    })
    const byName = new Map(res.servers.map((s) => [s.name, s]))
    expect(byName.get("str")?.raw).toBe("oops")
    expect(byName.get("arr")?.raw).toEqual(["x"])
    expect(byName.get("nil")?.raw).toBeNull()
    // 合法条目不携带 raw
    const ok = normalizeMcpServers({ servers: { good: { type: "local", command: ["echo"] } } })
    expect(ok.servers[0].raw).toBeUndefined()
  })

  it("缺少 type 字段标 bad", () => {
    const res = normalizeMcpServers({ servers: { noType: { command: ["echo"] } } })
    expect(res.servers[0].bad).toBe(true)
    expect(res.servers[0].error).toContain("type")
  })

  it("type 值不是 local/remote（如 http/sse）标 bad", () => {
    const res = normalizeMcpServers({
      servers: { httpOne: { type: "http", url: "https://x" }, sseOne: { type: "sse", url: "https://y" } },
    })
    expect(res.servers.every((s) => s.bad)).toBe(true)
  })

  it("local 条目 command 缺失 / 非数组 / 元素非字符串分别标 bad", () => {
    const res = normalizeMcpServers({
      servers: {
        noCommand: { type: "local" },
        notArray: { type: "local", command: "echo" },
        badItem: { type: "local", command: ["echo", 42] },
        emptyOk: { type: "local", command: [] },
      },
    })
    expect(res.servers.find((s) => s.name === "noCommand")?.bad).toBe(true)
    expect(res.servers.find((s) => s.name === "notArray")?.bad).toBe(true)
    expect(res.servers.find((s) => s.name === "badItem")?.bad).toBe(true)
    // schema 允许空数组（Schema.String 数组），空 command 只会在运行时 failed，不算配置形状错误
    expect(res.servers.find((s) => s.name === "emptyOk")?.bad).toBe(false)
  })

  it("remote 条目 url 缺失 / 非字符串标 bad；空串按 schema 宽松放行", () => {
    const res = normalizeMcpServers({
      servers: {
        noUrl: { type: "remote" },
        notString: { type: "remote", url: 42 },
        emptyOk: { type: "remote", url: "" },
      },
    })
    expect(res.servers.find((s) => s.name === "noUrl")?.bad).toBe(true)
    expect(res.servers.find((s) => s.name === "notString")?.bad).toBe(true)
    expect(res.servers.find((s) => s.name === "emptyOk")?.bad).toBe(false)
  })

  it("bad 条目携带 error 说明，合法条目无 error 字段", () => {
    const res = normalizeMcpServers({ servers: { ok: localOk, bad: { type: "remote" } } })
    const ok = res.servers.find((s) => s.name === "ok")
    const bad = res.servers.find((s) => s.name === "bad")
    expect(ok?.error).toBeUndefined()
    expect(typeof bad?.error).toBe("string")
    expect(bad?.error!.length).toBeGreaterThan(0)
  })
})
