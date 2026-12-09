import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodeOs from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import {
  type InsightEntry,
  assertInsightTags,
  deleteInsight,
  defaultInsightsPath,
  listInsights,
  parseInsightsFile,
  readInsightsFile,
  saveInsight,
} from "../src/services/insights.ts"
/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempInsightsPath(): string {
  const dir = nodePath.join(tmpdir(), `amui-insights-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  mkdirSync(dir, { recursive: true })
  return nodePath.join(dir, "insights.json")
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
/** 直接落一份 insights.json 夹具（绕过服务函数，构造指定初始状态） */
function writeFixture(insightsPath: string, entries: unknown[], version = 1): void {
  writeFileSync(insightsPath, JSON.stringify({ version, entries }), "utf8")
}
/** 一条完整合法条目的夹具工厂 */
function makeEntry(overrides: Partial<InsightEntry> = {}): InsightEntry {
  return {
    id: `id-${Math.random().toString(36).slice(2, 10)}`,
    title: "测试片段",
    tags: ["测试"],
    body: "测试正文",
    source: "test",
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  }
}
/** 构造 RPC 调用上下文：insight 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(
  method: "insight.list" | "insight.save" | "insight.delete",
): RpcCallContext<(typeof Amui)["methods"]["insight.list"]> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error(`${method} 方法不会走到 error 工厂`)
    },
  } as unknown as RpcCallContext<(typeof Amui)["methods"]["insight.list"]>
}
describe("defaultInsightsPath：默认存储路径", () => {
  it("落 ~/.config/opencode/amui/insights/insights.json", () => {
    const expected = nodePath.join(
      nodePath.join(nodeOs.homedir(), ".config", "opencode", "amui", "insights"),
      "insights.json",
    )
    expect(defaultInsightsPath()).toBe(expected)
  })
})
describe("parseInsightsFile：文件内容解析与容错语义", () => {
  it("合法文件解析出 version 与 entries", () => {
    const parsed = parseInsightsFile(JSON.stringify({ version: 1, entries: [makeEntry()] }))
    expect(parsed.version).toBe(1)
    expect(parsed.entries).toHaveLength(1)
  })
  it("非法 JSON 抛错（readInsightsFile 在外层 catch 后按空态处理）", () => {
    expect(() => parseInsightsFile("{ 不是 JSON")).toThrow()
  })
  it("顶层非对象抛错", () => {
    expect(() => parseInsightsFile("[]")).toThrow()
    expect(() => parseInsightsFile("null")).toThrow()
    expect(() => parseInsightsFile('"文本"')).toThrow()
  })
  it("version 不是 1 抛错（未知版本按损坏处理，防未来格式被静默清空）", () => {
    expect(() => parseInsightsFile(JSON.stringify({ version: 2, entries: [] }))).toThrow()
  })
  it("entries 不是数组抛错", () => {
    expect(() => parseInsightsFile(JSON.stringify({ version: 1, entries: {} }))).toThrow()
  })
})
describe("readInsightsFile：缺失与损坏按空态处理，绝不抛错", () => {
  it("文件缺失返回 { version: 1, entries: [] }", async () => {
    const res = await readInsightsFile(makeTempInsightsPath())
    expect(res).toEqual({ version: 1, entries: [] })
  })
  it("损坏 JSON 返回空态而非报错，损坏原文件保持原样（读路径绝不写回）", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFileSync(insightsPath, "{ 损坏的内容", "utf8")
    const res = await readInsightsFile(insightsPath)
    expect(res).toEqual({ version: 1, entries: [] })
    expect(readFileSync(insightsPath, "utf8")).toBe("{ 损坏的内容")
  })
  it("结构不符（version=2）同样按空态处理", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [], 2)
    const res = await readInsightsFile(insightsPath)
    expect(res).toEqual({ version: 1, entries: [] })
  })
})
describe("normalizeEntry：条目字段宽容归一与未知键保真", () => {
  it("字段残缺补默认值（id 空串标记不可管理条目，tags 非法项被剔除）", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [{ title: "残缺条目" }, "不是对象", null])
    const items = await listInsights(insightsPath)
    expect(items).toHaveLength(3)
    expect(items[0]).toMatchObject({ id: "", title: "残缺条目", tags: [], source: "" })
    expect(items[1].id).toBe("")
    expect(items[2].id).toBe("")
  })
  it("tags 非数组归一为空数组、非字符串项剔除，字符串项保留", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [{ id: "a", title: "t", tags: "不是数组" }, { id: "b", title: "t", tags: ["合法", 123, null] }])
    const items = await listInsights(insightsPath)
    expect(items[0].tags).toEqual([])
    expect(items[1].tags).toEqual(["合法"])
  })
  it("外来未知字段经 list 读路径原样保留（agent 可能写入扩展元数据）", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [
      { ...makeEntry({ id: "x" }), sessionId: "ses-123", customMeta: { depth: 2 } },
    ])
    const items = (await listInsights(insightsPath)) as Array<InsightEntry & Record<string, unknown>>
    expect(items[0].sessionId).toBe("ses-123")
    expect(items[0].customMeta).toEqual({ depth: 2 })
  })
})
describe("listInsights：全量、tag 过滤与倒序", () => {
  it("全量返回按 updatedAt 倒序", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [
      makeEntry({ id: "old", title: "旧片段", updatedAt: 1000 }),
      makeEntry({ id: "new", title: "新片段", updatedAt: 3000 }),
      makeEntry({ id: "mid", title: "中间", updatedAt: 2000 }),
    ])
    const items = await listInsights(insightsPath)
    expect(items.map((e) => e.id)).toEqual(["new", "mid", "old"])
  })
  it("tag 过滤：命中条目 tags 含该标签，其余不返回；tag 为空串返回全量", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [
      makeEntry({ id: "a", tags: ["踩坑", "环境"] }),
      makeEntry({ id: "b", tags: ["决策"] }),
      makeEntry({ id: "c", tags: [] }),
    ])
    const hit = await listInsights(insightsPath, "踩坑")
    expect(hit.map((e) => e.id)).toEqual(["a"])
    const none = await listInsights(insightsPath, "不存在")
    expect(none).toHaveLength(0)
    expect((await listInsights(insightsPath)).length).toBe(3)
    expect((await listInsights(insightsPath, "")).length).toBe(3)
  })
})
describe("assertInsightTags：标签校验（单标签 ≤24 字、最多 8 个）", () => {
  it("合法标签通过", () => {
    expect(assertInsightTags(["踩坑", "环境事实"])).toBe(true)
    expect(assertInsightTags([])).toBe(true)
  })
  it("非数组抛错", () => {
    expect(() => assertInsightTags("踩坑" as unknown as string[])).toThrow()
    expect(() => assertInsightTags(null as unknown as string[])).toThrow()
  })
  it("含非字符串项抛错", () => {
    expect(() => assertInsightTags(["合法", 123 as unknown as string])).toThrow()
  })
  it("trim 后空串标签抛错", () => {
    expect(() => assertInsightTags(["   "])).toThrow()
  })
  it("单标签超 24 字抛错（错误信息含长度）", () => {
    expect(() => assertInsightTags(["一".repeat(25)])).toThrow(/24/)
    expect(assertInsightTags(["一".repeat(24)])).toBe(true)
  })
  it("去重后超 8 个抛错", () => {
    expect(() => assertInsightTags(Array.from({ length: 9 }, (_, i) => `标签${i}`))).toThrow()
    expect(assertInsightTags(["a", "a", "b", "c", "d", "e", "f", "g", "h"])).toBe(true)
  })
})
describe("saveInsight：新建与更新", () => {
  it("无 id 新建：自动生成 uuid、createdAt=updatedAt、source 缺省 manual、落盘结构正确", async () => {
    const insightsPath = makeTempInsightsPath()
    const res = await saveInsight(insightsPath, { title: "第一条", tags: ["踩坑"], body: "内容" })
    expect(res.ok).toBe(true)
    expect(res.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    const onDisk = JSON.parse(readFileSync(insightsPath, "utf8")) as { version: number; entries: InsightEntry[] }
    expect(onDisk.version).toBe(1)
    expect(onDisk.entries).toHaveLength(1)
    expect(onDisk.entries[0]).toMatchObject({
      id: res.id,
      title: "第一条",
      tags: ["踩坑"],
      body: "内容",
      source: "manual",
    })
    expect(onDisk.entries[0].createdAt).toBe(onDisk.entries[0].updatedAt)
  })
  it("显式传 source 落盘（agent 署名场景）", async () => {
    const insightsPath = makeTempInsightsPath()
    const res = await saveInsight(insightsPath, {
      title: "t",
      tags: [],
      body: "b",
      source: "lizhengkai_skill",
    })
    const items = await listInsights(insightsPath)
    expect(items[0].source).toBe("lizhengkai_skill")
    expect(res.id).toBeTruthy()
  })
  it("tags 缺省归一为空数组（RPC 可选字段语义）", async () => {
    const insightsPath = makeTempInsightsPath()
    await saveInsight(insightsPath, { title: "无标签", body: "b" })
    const items = await listInsights(insightsPath)
    expect(items[0].tags).toEqual([])
  })
  it("有 id 更新：保留 createdAt 与原 source（前端编辑不带 source 不破坏 agent 署名）、刷新 updatedAt", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [
      makeEntry({ id: "keep", title: "不动", updatedAt: 1000 }),
      makeEntry({ id: "edit", title: "原题", source: "lizhengkai_skill", createdAt: 500, updatedAt: 1000 }),
    ])
    const res = await saveInsight(insightsPath, { id: "edit", title: "新题", tags: ["新"], body: "新内容" })
    expect(res.id).toBe("edit")
    const items = await listInsights(insightsPath)
    const edited = items.find((e) => e.id === "edit")
    const kept = items.find((e) => e.id === "keep")
    expect(edited).toMatchObject({ title: "新题", tags: ["新"], body: "新内容", source: "lizhengkai_skill" })
    expect(edited?.createdAt).toBe(500)
    expect(edited!.updatedAt).toBeGreaterThan(1000)
    expect(kept?.title).toBe("不动")
  })
  it("更新时显式传 source 则覆盖", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [makeEntry({ id: "e", source: "manual" })])
    await saveInsight(insightsPath, { id: "e", title: "t", tags: [], body: "", source: "lizhengkai_skill" })
    const items = await listInsights(insightsPath)
    expect(items[0].source).toBe("lizhengkai_skill")
  })
  it("外来未知字段保真：save/delete 读改写后扩展键原样保留（防回归）", async () => {
    const insightsPath = makeTempInsightsPath()
    const agentStyle = {
      ...makeEntry({ id: "agent-entry", title: "agent 记的片段" }),
      sessionId: "ses-abc",
      pinned: true,
    }
    writeFixture(insightsPath, [agentStyle, makeEntry({ id: "plain", title: "普通" })])
    // 更新 agent 写入的条目
    await saveInsight(insightsPath, { id: "agent-entry", title: "页面改过", tags: [], body: "正文" })
    // 再新建一条（再次触发全量读改写）
    await saveInsight(insightsPath, { title: "新建", tags: [], body: "x" })
    // 删除普通条目
    await deleteInsight(insightsPath, "plain")
    const onDisk = JSON.parse(readFileSync(insightsPath, "utf8")) as { entries: Array<Record<string, unknown>> }
    const survivor = onDisk.entries.find((e) => e.id === "agent-entry")
    expect(survivor).toBeDefined()
    expect(survivor!.sessionId).toBe("ses-abc")
    expect(survivor!.pinned).toBe(true)
    expect(survivor!.title).toBe("页面改过")
    expect(onDisk.entries.some((e) => e.title === "新建")).toBe(true)
  })
  it("更新的 id 不存在时抛错且不落盘", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [makeEntry({ id: "real" })])
    const before = readFileSync(insightsPath, "utf8")
    await expect(saveInsight(insightsPath, { id: "ghost", title: "t", tags: [], body: "" })).rejects.toThrow("思维片段不存在")
    expect(readFileSync(insightsPath, "utf8")).toBe(before)
  })
  it("标题空白或标签非法抛错，均不落盘且不创建文件", async () => {
    const insightsPath = makeTempInsightsPath()
    await expect(saveInsight(insightsPath, { title: "  ", tags: [], body: "" })).rejects.toThrow()
    await expect(saveInsight(insightsPath, { title: "t", tags: ["一".repeat(30)], body: "" })).rejects.toThrow()
    await expect(saveInsight(insightsPath, { title: "t", tags: "不是数组" as unknown as string[], body: "" })).rejects.toThrow()
    expect(existsSync(insightsPath)).toBe(false)
  })
  it("写后无 tmp 残留（原子写路径复用 atomicWrite）", async () => {
    const insightsPath = makeTempInsightsPath()
    await saveInsight(insightsPath, { title: "t", tags: [], body: "" })
    const siblings = readdirSync(nodePath.dirname(insightsPath)).filter((f) => f.includes(".tmp-"))
    expect(siblings).toHaveLength(0)
  })
  it("覆盖既有完好文件不产生备份（仅损坏文件写前留 .bak）", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [makeEntry()])
    await saveInsight(insightsPath, { title: "第二条", tags: [], body: "" })
    const siblings = readdirSync(nodePath.dirname(insightsPath)).filter((f) => f.startsWith("insights.json.bak"))
    expect(siblings).toHaveLength(0)
  })
  it("损坏文件 save 前生成 insights.json.bak-*，内容等于损坏原文", async () => {
    const insightsPath = makeTempInsightsPath()
    const corrupt = "{ 坏掉的 JSON"
    writeFileSync(insightsPath, corrupt, "utf8")
    await saveInsight(insightsPath, { title: "重建", tags: [], body: "" })
    const dir = nodePath.dirname(insightsPath)
    const baks = readdirSync(dir).filter((f) => f.startsWith("insights.json.bak-"))
    expect(baks).toHaveLength(1)
    expect(readFileSync(nodePath.join(dir, baks[0]), "utf8")).toBe(corrupt)
    expect((await listInsights(insightsPath)).map((e) => e.title)).toEqual(["重建"])
  })
  it("损坏文件 delete 幂等不落盘：原文件保持原样（无写路径即无备份）", async () => {
    const insightsPath = makeTempInsightsPath()
    const corrupt = '{"version":1,"entries":'
    writeFileSync(insightsPath, corrupt, "utf8")
    await deleteInsight(insightsPath, "whatever")
    expect(readFileSync(insightsPath, "utf8")).toBe(corrupt)
    const dir = nodePath.dirname(insightsPath)
    expect(readdirSync(dir).filter((f) => f.startsWith("insights.json.bak-"))).toHaveLength(0)
  })
})
describe("deleteInsight：删除与幂等", () => {
  it("删除目标条目，其余保留", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [makeEntry({ id: "a" }), makeEntry({ id: "b" })])
    const res = await deleteInsight(insightsPath, "a")
    expect(res.ok).toBe(true)
    const items = await listInsights(insightsPath)
    expect(items.map((e) => e.id)).toEqual(["b"])
  })
  it("目标不存在幂等成功且文件保持不变", async () => {
    const insightsPath = makeTempInsightsPath()
    writeFixture(insightsPath, [makeEntry({ id: "a" })])
    const before = readFileSync(insightsPath, "utf8")
    const res = await deleteInsight(insightsPath, "ghost")
    expect(res.ok).toBe(true)
    expect(readFileSync(insightsPath, "utf8")).toBe(before)
  })
})
describe("handlers 接线：insight.* 全链路", () => {
  it("save → list(tag 过滤) → delete 经 createHandlers 走通", async () => {
    const insightsPath = makeTempInsightsPath()
    const handlers = createHandlers({ configHome: makeTempInsightsPath(), insightsPath })
    const save = handlers["insight.save"] as unknown as (
      input: { title: string; tags?: string[]; body: string; source?: string },
      ctx: RpcCallContext<(typeof Amui)["methods"]["insight.save"]>,
    ) => Promise<{ ok: boolean; id: string }>
    const list = handlers["insight.list"] as unknown as (
      input: { tag?: string },
      ctx: RpcCallContext<(typeof Amui)["methods"]["insight.list"]>,
    ) => Promise<{ entries: InsightEntry[] }>
    const del = handlers["insight.delete"] as unknown as (
      input: { id: string },
      ctx: RpcCallContext<(typeof Amui)["methods"]["insight.delete"]>,
    ) => Promise<{ ok: boolean }>
    const saved = await save(
      { title: "链路片段", tags: ["踩坑"], body: "正文", source: "lizhengkai_skill" },
      makeCallContext("insight.save"),
    )
    expect(saved.ok).toBe(true)
    const all = await list({}, makeCallContext("insight.list"))
    expect(all.entries.map((e) => e.title)).toEqual(["链路片段"])
    const hit = await list({ tag: "踩坑" }, makeCallContext("insight.list"))
    expect(hit.entries.map((e) => e.id)).toEqual([saved.id])
    const miss = await list({ tag: "不存在" }, makeCallContext("insight.list"))
    expect(miss.entries).toHaveLength(0)
    const removed = await del({ id: saved.id }, makeCallContext("insight.delete"))
    expect(removed.ok).toBe(true)
    expect((await list({}, makeCallContext("insight.list"))).entries).toHaveLength(0)
  })
  it("insight.save 契约校验：缺 title 报 issues；tags 非数组报 issues", () => {
    const schema = Amui.methods["insight.save"].input
    const missing = schema["~standard"].validate({ tags: [], body: "" })
    expect("issues" in missing && missing.issues !== undefined).toBe(true)
    const badTags = schema["~standard"].validate({ title: "t", tags: "不是数组", body: "" })
    expect("issues" in badTags && badTags.issues !== undefined).toBe(true)
  })
  it("insight.delete 契约校验：缺 id 报 issues", () => {
    const schema = Amui.methods["insight.delete"].input
    const result = schema["~standard"].validate({})
    expect("issues" in result && result.issues !== undefined).toBe(true)
  })
})
