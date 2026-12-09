import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import {
  type MemoryEntry,
  assertMemoryType,
  assertMemoryScope,
  deleteMemory,
  listMemory,
  parseMemoryFile,
  readMemoryFile,
  saveMemory,
} from "../src/services/chamber-memory.ts"

/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempMemoryPath(): string {
  const dir = nodePath.join(tmpdir(), `amui-chamber-memory-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  mkdirSync(dir, { recursive: true })
  return nodePath.join(dir, "memory.json")
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 直接落一份 memory.json 夹具（绕过服务函数，构造指定初始状态） */
function writeFixture(memoryPath: string, entries: unknown[], version = 1): void {
  writeFileSync(memoryPath, JSON.stringify({ version, entries }), "utf8")
}

/** 一条完整合法条目的夹具工厂 */
function makeEntry(overrides: Partial<MemoryEntry> = {}): MemoryEntry {
  return {
    memoryId: `id-${Math.random().toString(36).slice(2, 10)}`,
    title: "测试条目",
    body: "测试正文",
    type: "fact",
    scope: "project",
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  }
}

/** 构造 RPC 调用上下文：chamberMemory 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(
  method: "chamberMemory.list" | "chamberMemory.save" | "chamberMemory.delete",
): RpcCallContext<(typeof Amui)["methods"]["chamberMemory.list"]> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error(`${method} 方法不会走到 error 工厂`)
    },
  } as unknown as RpcCallContext<(typeof Amui)["methods"]["chamberMemory.list"]>
}

describe("parseMemoryFile：文件内容解析与容错语义", () => {
  it("合法文件解析出 version 与 entries", () => {
    const parsed = parseMemoryFile(JSON.stringify({ version: 1, entries: [makeEntry()] }))
    expect(parsed.version).toBe(1)
    expect(parsed.entries).toHaveLength(1)
  })

  it("非法 JSON 抛错（readMemoryFile 在外层 catch 后按空态处理）", () => {
    expect(() => parseMemoryFile("{ 不是 JSON")).toThrow()
  })

  it("顶层非对象抛错", () => {
    expect(() => parseMemoryFile("[]")).toThrow()
    expect(() => parseMemoryFile("null")).toThrow()
    expect(() => parseMemoryFile('"文本"')).toThrow()
  })

  it("version 不是 1 抛错（未知版本按损坏处理，防未来格式被静默清空）", () => {
    expect(() => parseMemoryFile(JSON.stringify({ version: 2, entries: [] }))).toThrow()
  })

  it("entries 不是数组抛错", () => {
    expect(() => parseMemoryFile(JSON.stringify({ version: 1, entries: {} }))).toThrow()
  })
})

describe("readMemoryFile：缺失与损坏按空态处理，绝不抛错", () => {
  it("文件缺失返回 { version: 1, entries: [] }", async () => {
    const res = await readMemoryFile(makeTempMemoryPath())
    expect(res).toEqual({ version: 1, entries: [] })
  })

  it("损坏 JSON 返回空态而非报错", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFileSync(memoryPath, "{ 损坏的内容", "utf8")
    const res = await readMemoryFile(memoryPath)
    expect(res).toEqual({ version: 1, entries: [] })
    // 损坏原文件保持原样（读路径绝不写回）
    expect(readFileSync(memoryPath, "utf8")).toBe("{ 损坏的内容")
  })

  it("结构不符（version=2）同样按空态处理", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFixture(memoryPath, [], 2)
    const res = await readMemoryFile(memoryPath)
    expect(res).toEqual({ version: 1, entries: [] })
  })
})

describe("listMemory：全量、contains 过滤与倒序", () => {
  it("全量返回按 updatedAt 倒序", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFixture(memoryPath, [
      makeEntry({ memoryId: "old", title: "旧条目", updatedAt: 1000 }),
      makeEntry({ memoryId: "new", title: "新条目", updatedAt: 3000 }),
      makeEntry({ memoryId: "mid", title: "中间", updatedAt: 2000 }),
    ])
    const items = await listMemory(memoryPath)
    expect(items.map((e) => e.memoryId)).toEqual(["new", "mid", "old"])
  })

  it("query 对 title 与 body 做子串过滤（区分大小写，与 notes.search 语义一致）", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFixture(memoryPath, [
      makeEntry({ memoryId: "a", title: "PR 列表规范", body: "一句话一条" }),
      makeEntry({ memoryId: "b", title: "部署流程", body: "先跑 typecheck" }),
      makeEntry({ memoryId: "c", title: "大写标题", body: "Contains 大写命中" }),
    ])
    const byTitle = await listMemory(memoryPath, "PR")
    expect(byTitle.map((e) => e.memoryId)).toEqual(["a"])
    const byBody = await listMemory(memoryPath, "typecheck")
    expect(byBody.map((e) => e.memoryId)).toEqual(["b"])
    const byCase = await listMemory(memoryPath, "contains")
    expect(byCase).toHaveLength(0)
  })

  it("query 为空串返回全量（可选参数缺省语义）", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFixture(memoryPath, [makeEntry(), makeEntry()])
    expect((await listMemory(memoryPath)).length).toBe(2)
    expect((await listMemory(memoryPath, "")).length).toBe(2)
  })

  it("条目字段残缺时补默认值而不炸（memoryId 空串标记不可管理条目）", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFixture(memoryPath, [{ title: "残缺条目" }, "不是对象", null])
    const items = await listMemory(memoryPath)
    expect(items).toHaveLength(3)
    expect(items[0]).toMatchObject({ title: "残缺条目", memoryId: "", type: "fact", scope: "global" })
    expect(items[1].memoryId).toBe("")
    expect(items[2].memoryId).toBe("")
  })
})

describe("assertMemoryType / assertMemoryScope：枚举白名单", () => {
  it("type 仅允许 fact|preference|reference", () => {
    expect(assertMemoryType("fact")).toBe(true)
    expect(() => assertMemoryType("note")).toThrow()
    expect(() => assertMemoryType("")).toThrow()
  })

  it("scope 仅允许 global|project", () => {
    expect(assertMemoryScope("project")).toBe(true)
    expect(() => assertMemoryScope("workspace")).toThrow()
  })
})

describe("saveMemory：新建与更新", () => {
  it("无 memoryId 新建：自动生成 uuid、createdAt=updatedAt、落盘结构正确", async () => {
    const memoryPath = makeTempMemoryPath()
    const res = await saveMemory(memoryPath, { title: "第一条", body: "内容", type: "fact", scope: "global" })
    expect(res.ok).toBe(true)
    expect(res.memoryId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    const onDisk = JSON.parse(readFileSync(memoryPath, "utf8")) as { version: number; entries: MemoryEntry[] }
    expect(onDisk.version).toBe(1)
    expect(onDisk.entries).toHaveLength(1)
    expect(onDisk.entries[0]).toMatchObject({
      memoryId: res.memoryId,
      title: "第一条",
      body: "内容",
      type: "fact",
      scope: "global",
    })
    expect(onDisk.entries[0].createdAt).toBe(onDisk.entries[0].updatedAt)
  })

  it("有 memoryId 更新：保留 createdAt、刷新 updatedAt、其余条目不受影响", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFixture(memoryPath, [
      makeEntry({ memoryId: "keep", title: "不动", updatedAt: 1000 }),
      makeEntry({ memoryId: "edit", title: "原题", createdAt: 500, updatedAt: 1000 }),
    ])
    const res = await saveMemory(memoryPath, {
      memoryId: "edit",
      title: "新题",
      body: "新内容",
      type: "preference",
      scope: "global",
    })
    expect(res.memoryId).toBe("edit")
    const items = await listMemory(memoryPath)
    const edited = items.find((e) => e.memoryId === "edit")
    const kept = items.find((e) => e.memoryId === "keep")
    expect(edited).toMatchObject({ title: "新题", type: "preference", scope: "global" })
    expect(edited?.createdAt).toBe(500)
    expect(edited!.updatedAt).toBeGreaterThan(1000)
    expect(kept?.title).toBe("不动")
  })

  it("外来字段保真：OpenChamber 写入的 schema 外键经 save/delete 读改写后原样保留（Critical 防回归）", async () => {
    const memoryPath = makeTempMemoryPath()
    const chamberStyle = {
      memoryId: "chamber-entry",
      title: "AI 会话写入的记忆",
      body: "正文",
      type: "fact",
      scope: "global",
      created: "2026-12-09T10:00:00Z",
      customMeta: { source: "openchamber-session", turns: 3 },
      pinned: true,
    }
    writeFixture(memoryPath, [
      chamberStyle,
      makeEntry({ memoryId: "plain-entry", title: "普通条目" }),
    ])
    // 页面编辑 AI 写入的条目（save 更新路径）
    await saveMemory(memoryPath, {
      memoryId: "chamber-entry",
      title: "页面改过的标题",
      body: "正文",
      type: "fact",
      scope: "global",
    })
    // 插件再新建一条（再次触发全量读改写）
    await saveMemory(memoryPath, { title: "插件新建", body: "x", type: "reference", scope: "project" })
    // 删除普通条目（delete 路径同样走全量读改写）
    await deleteMemory(memoryPath, "plain-entry")
    const onDisk = JSON.parse(readFileSync(memoryPath, "utf8")) as { entries: Array<Record<string, unknown>> }
    const survivor = onDisk.entries.find((e) => e.memoryId === "chamber-entry")
    expect(survivor).toBeDefined()
    // 外来字段逐字段原样保留（深度相等，不只是键存在）
    expect(survivor!.created).toBe("2026-12-09T10:00:00Z")
    expect(survivor!.customMeta).toEqual({ source: "openchamber-session", turns: 3 })
    expect(survivor!.pinned).toBe(true)
    // schema 字段照常更新
    expect(survivor!.title).toBe("页面改过的标题")
    expect(onDisk.entries.some((e) => e.title === "插件新建")).toBe(true)
  })

  it("更新的 memoryId 不存在时抛错且不落盘", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFixture(memoryPath, [makeEntry({ memoryId: "real" })])
    const before = readFileSync(memoryPath, "utf8")
    await expect(
      saveMemory(memoryPath, { memoryId: "ghost", title: "t", body: "", type: "fact", scope: "global" }),
    ).rejects.toThrow("记忆条目不存在")
    expect(readFileSync(memoryPath, "utf8")).toBe(before)
  })

  it("title 空白抛错、type/scope 白名单外抛错，均不落盘", async () => {
    const memoryPath = makeTempMemoryPath()
    // 注意：本用例不预建夹具——校验必须发生在任何写盘之前，文件不应被创建
    await expect(saveMemory(memoryPath, { title: "  ", body: "", type: "fact", scope: "global" })).rejects.toThrow()
    await expect(saveMemory(memoryPath, { title: "t", body: "", type: "bad", scope: "global" })).rejects.toThrow()
    await expect(saveMemory(memoryPath, { title: "t", body: "", type: "fact", scope: "bad" })).rejects.toThrow()
    // 校验失败绝不创建文件
    expect(existsSync(memoryPath)).toBe(false)
  })

  it("写后无 tmp 残留（原子写路径复用 atomicWrite）", async () => {
    const memoryPath = makeTempMemoryPath()
    await saveMemory(memoryPath, { title: "t", body: "", type: "fact", scope: "project" })
    const siblings = readdirSync(nodePath.dirname(memoryPath)).filter((f) => f.includes(".tmp-"))
    expect(siblings).toHaveLength(0)
  })

  it("覆盖既有完好文件不产生备份（仅损坏文件写前留 .bak）", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFixture(memoryPath, [makeEntry()])
    await saveMemory(memoryPath, { title: "第二条", body: "", type: "reference", scope: "project" })
    const siblings = readdirSync(nodePath.dirname(memoryPath)).filter((f) => f.startsWith("memory.json.bak"))
    expect(siblings).toHaveLength(0)
  })
})

describe("deleteMemory：删除与幂等", () => {
  it("删除目标条目，其余保留", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFixture(memoryPath, [makeEntry({ memoryId: "a" }), makeEntry({ memoryId: "b" })])
    const res = await deleteMemory(memoryPath, "a")
    expect(res.ok).toBe(true)
    const items = await listMemory(memoryPath)
    expect(items.map((e) => e.memoryId)).toEqual(["b"])
  })

  it("目标不存在幂等成功且文件保持不变", async () => {
    const memoryPath = makeTempMemoryPath()
    writeFixture(memoryPath, [makeEntry({ memoryId: "a" })])
    const before = readFileSync(memoryPath, "utf8")
    const res = await deleteMemory(memoryPath, "ghost")
    expect(res.ok).toBe(true)
    expect(readFileSync(memoryPath, "utf8")).toBe(before)
  })
})

describe("损坏文件写路径：先备份再覆盖，原数据不丢", () => {
  it("损坏文件 save 前生成 memory.json.bak-*，内容等于损坏原文", async () => {
    const memoryPath = makeTempMemoryPath()
    const corrupt = "{ 坏掉的 JSON"
    writeFileSync(memoryPath, corrupt, "utf8")
    await saveMemory(memoryPath, { title: "重建", body: "", type: "fact", scope: "global" })
    const dir = nodePath.dirname(memoryPath)
    const baks = readdirSync(dir).filter((f) => f.startsWith("memory.json.bak-"))
    expect(baks).toHaveLength(1)
    expect(readFileSync(nodePath.join(dir, baks[0]), "utf8")).toBe(corrupt)
    // 新数据已落盘
    expect((await listMemory(memoryPath)).map((e) => e.title)).toEqual(["重建"])
  })

  it("损坏文件 delete 幂等不落盘：原文件保持原样（无写路径即无备份，数据零风险）", async () => {
    const memoryPath = makeTempMemoryPath()
    const corrupt = '{"version":1,"entries":'
    writeFileSync(memoryPath, corrupt, "utf8")
    await deleteMemory(memoryPath, "whatever")
    // 幂等分支没走写路径：损坏原文件原样保留，不产生备份也不被覆盖
    expect(readFileSync(memoryPath, "utf8")).toBe(corrupt)
    const dir = nodePath.dirname(memoryPath)
    expect(readdirSync(dir).filter((f) => f.startsWith("memory.json.bak-"))).toHaveLength(0)
  })
})

describe("handlers 接线：chamberMemory.* 全链路", () => {
  it("save → list → delete 经 createHandlers 走通", async () => {
    const memoryPath = makeTempMemoryPath()
    const handlers = createHandlers({ configHome: makeTempMemoryPath(), chamberMemoryPath: memoryPath })
    const save = handlers["chamberMemory.save"] as (
      input: { title: string; body: string; type: string; scope: string },
      ctx: RpcCallContext<(typeof Amui)["methods"]["chamberMemory.save"]>,
    ) => Promise<{ ok: boolean; memoryId: string }>
    const list = handlers["chamberMemory.list"] as unknown as (
      input: { query?: string },
      ctx: RpcCallContext<(typeof Amui)["methods"]["chamberMemory.list"]>,
    ) => Promise<{ entries: MemoryEntry[] }>
    const del = handlers["chamberMemory.delete"] as (
      input: { memoryId: string },
      ctx: RpcCallContext<(typeof Amui)["methods"]["chamberMemory.delete"]>,
    ) => Promise<{ ok: boolean }>

    const saved = await save({ title: "链路条目", body: "正文", type: "fact", scope: "project" }, makeCallContext("chamberMemory.save"))
    expect(saved.ok).toBe(true)

    const all = await list({}, makeCallContext("chamberMemory.list"))
    expect(all.entries.map((e) => e.title)).toEqual(["链路条目"])

    const filtered = await list({ query: "不存在" }, makeCallContext("chamberMemory.list"))
    expect(filtered.entries).toHaveLength(0)

    const removed = await del({ memoryId: saved.memoryId }, makeCallContext("chamberMemory.delete"))
    expect(removed.ok).toBe(true)
    expect((await list({}, makeCallContext("chamberMemory.list"))).entries).toHaveLength(0)
  })

  it("chamberMemory.save 契约校验：缺 title 报 issues", () => {
    const schema = Amui.methods["chamberMemory.save"].input
    const result = schema["~standard"].validate({ body: "", type: "fact", scope: "global" })
    expect("issues" in result && result.issues !== undefined).toBe(true)
  })
})
