import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import { listEdges, saveEdges } from "../src/services/edges.ts"

/** 每个用例独立临时目录（edges.json 与 insights.json 同目录），结束后清理 */
const tempDirs: string[] = []
function makeTempPair(): { dir: string; edgesPath: string; insightsPath: string } {
  const dir = nodePath.join(tmpdir(), `amui-edges-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  mkdirSync(dir, { recursive: true })
  return {
    dir,
    edgesPath: nodePath.join(dir, "edges.json"),
    insightsPath: nodePath.join(dir, "insights.json"),
  }
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 直接落一份 insights.json 夹具（绕过服务函数，构造指定 id 集合） */
function writeInsightsFixture(insightsPath: string, ids: string[]): void {
  const entries = ids.map((id) => ({
    id,
    title: `片段-${id}`,
    tags: [],
    body: "",
    source: "test",
    createdAt: 1,
    updatedAt: 1,
  }))
  writeFileSync(insightsPath, JSON.stringify({ version: 1, entries }), "utf8")
}

/** 一条语义边夹具工厂 */
function edge(a: string, b: string, reason: string): { a: string; b: string; reason: string } {
  return { a, b, reason }
}

/** 构造 RPC 调用上下文：edge 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(
  method: "edge.list" | "edge.save",
): RpcCallContext<(typeof Amui)["methods"]["edge.list"]> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error(`${method} 方法不会走到 error 工厂`)
    },
  } as unknown as RpcCallContext<(typeof Amui)["methods"]["edge.list"]>
}

describe("listEdges：读取语义边文件", () => {
  it("listEdges 缺文件返回空态", async () => {
    const { edgesPath } = makeTempPair()
    // generatedAt=0 语义=从未生成（objectShape 只认 number，不用 null）
    expect(await listEdges(edgesPath)).toEqual({ version: 1, generatedAt: 0, model: "", edges: [] })
  })

  it("listEdges 损坏文件降级", async () => {
    const { edgesPath } = makeTempPair()
    writeFileSync(edgesPath, "{ 不是合法 JSON", "utf8")
    expect(await listEdges(edgesPath)).toEqual({ version: 1, generatedAt: 0, model: "", edges: [] })
  })
})

describe("saveEdges：全量替换落盘（悬空过滤 + 校验 + 备份）", () => {
  it("saveEdges 全量替换", async () => {
    const { edgesPath, insightsPath } = makeTempPair()
    writeInsightsFixture(insightsPath, ["e1", "e2"])
    await saveEdges(edgesPath, insightsPath, {
      generatedAt: 100,
      model: "模型一",
      edges: [edge("e1", "e2", "第一批-1"), edge("e2", "e1", "第一批-2")],
    })
    await saveEdges(edgesPath, insightsPath, {
      generatedAt: 200,
      model: "模型二",
      edges: [edge("e1", "e2", "第二批")],
    })
    const file = await listEdges(edgesPath)
    // 第二次保存完全覆盖第一次：1 条边 + 新 generatedAt/model
    expect(file.edges).toEqual([edge("e1", "e2", "第二批")])
    expect(file.generatedAt).toBe(200)
    expect(file.model).toBe("模型二")
  })

  it("saveEdges 悬空边过滤", async () => {
    const { edgesPath, insightsPath } = makeTempPair()
    writeInsightsFixture(insightsPath, ["e1", "e2"])
    const saved = await saveEdges(edgesPath, insightsPath, {
      edges: [edge("e1", "e2", "合法"), edge("e3", "e1", "a 端悬空"), edge("e1", "e4", "b 端悬空")],
    })
    // 悬空边不落盘，saved=过滤后剩余条数
    expect(saved).toEqual({ ok: true, saved: 1 })
    const file = await listEdges(edgesPath)
    expect(file.edges.map((e) => e.reason)).toEqual(["合法"])
  })

  it("saveEdges 校验拒绝", async () => {
    const { edgesPath, insightsPath } = makeTempPair()
    // 600 个合法 id，保证 501 条边不会被悬空过滤干扰数量校验
    writeInsightsFixture(
      insightsPath,
      Array.from({ length: 600 }, (_, i) => `e${i}`),
    )
    const many = Array.from({ length: 501 }, (_, i) => edge(`e${i}`, `e${i + 1}`, "数量超限"))
    await expect(saveEdges(edgesPath, insightsPath, { edges: many })).rejects.toThrow("语义边")
    await expect(
      saveEdges(edgesPath, insightsPath, { edges: [edge("e1", "e2", "超".repeat(201))] }),
    ).rejects.toThrow("reason")
    await expect(saveEdges(edgesPath, insightsPath, { edges: [edge("e1", "e1", "自环")] })).rejects.toThrow()
    await expect(saveEdges(edgesPath, insightsPath, { edges: [edge("", "e1", "起点空")] })).rejects.toThrow()
    await expect(saveEdges(edgesPath, insightsPath, { edges: [edge("e1", "", "终点空")] })).rejects.toThrow()
    // 校验失败发生在写盘之前：文件保持空态
    expect(await listEdges(edgesPath)).toEqual({ version: 1, generatedAt: 0, model: "", edges: [] })
  })

  it("saveEdges 损坏文件写前留 .bak", async () => {
    const { dir, edgesPath, insightsPath } = makeTempPair()
    writeInsightsFixture(insightsPath, ["e1", "e2"])
    writeFileSync(edgesPath, "{ 损坏的 JSON", "utf8")
    const saved = await saveEdges(edgesPath, insightsPath, { edges: [edge("e1", "e2", "损坏后重写")] })
    expect(saved).toEqual({ ok: true, saved: 1 })
    // 落盘成功且同目录出现一个 .bak-<时间戳> 备份（照 insights writeEntries 行为）
    expect((await listEdges(edgesPath)).edges).toEqual([edge("e1", "e2", "损坏后重写")])
    const baks = readdirSync(dir).filter((name) => name.startsWith("edges.json.bak-"))
    expect(baks).toHaveLength(1)
  })

  it("insights 损坏时拒绝保存且不清空边", async () => {
    const { dir, edgesPath, insightsPath } = makeTempPair()
    // 预置完好的 edges.json（绕过服务函数，控制逐字节内容）
    const goodEdges =
      JSON.stringify({ version: 1, generatedAt: 42, model: "旧模型", edges: [edge("e1", "e2", "旧边")] }, null, 2) + "\n"
    writeFileSync(edgesPath, goodEdges, "utf8")
    // insights.json 损坏：悬空 id 无法可靠校验，必须拒绝落盘而不是把旧图清空
    writeFileSync(insightsPath, "{ 不是合法 JSON", "utf8")
    await expect(saveEdges(edgesPath, insightsPath, { edges: [edge("e1", "e2", "新边")] })).rejects.toThrow("拒绝保存")
    // 旧图逐字节保留：未写盘（无清空、也无 .bak 副作用）
    expect(readFileSync(edgesPath, "utf8")).toBe(goodEdges)
    expect(readdirSync(dir).filter((name) => name.startsWith("edges.json.bak-"))).toHaveLength(0)
  })

  it("insights 缺失时拒绝保存", async () => {
    const { edgesPath, insightsPath } = makeTempPair()
    // 不预置 insights.json：同样无法校验悬空 id，拒绝落盘
    await expect(saveEdges(edgesPath, insightsPath, { edges: [edge("e1", "e2", "r")] })).rejects.toThrow("拒绝保存")
  })
})

describe("edge RPC 接线", () => {
  it("RPC 接线走通 edge.list 与 edge.save", async () => {
    const { edgesPath, insightsPath } = makeTempPair()
    writeInsightsFixture(insightsPath, ["e1", "e2"])
    // configHome 必填但 edge 方法不用它，随便注入一个临时路径占位（照 insights.test.ts 范式）
    const handlers = createHandlers({ configHome: edgesPath, edgesPath, insightsPath })
    const save = handlers["edge.save"] as unknown as (
      input: { generatedAt?: number; model?: string; edges: Array<{ a: string; b: string; reason: string }> },
      ctx: RpcCallContext<(typeof Amui)["methods"]["edge.save"]>,
    ) => Promise<{ ok: boolean; saved: number }>
    const list = handlers["edge.list"] as unknown as (
      input: Record<string, never>,
      ctx: RpcCallContext<(typeof Amui)["methods"]["edge.list"]>,
    ) => Promise<{ version: number; generatedAt: number; model: string; edges: Array<{ a: string; b: string; reason: string }> }>
    const saved = await save(
      { generatedAt: 123, model: "测试模型", edges: [edge("e1", "e2", "同主题")] },
      makeCallContext("edge.save"),
    )
    expect(saved).toEqual({ ok: true, saved: 1 })
    const listed = await list({}, makeCallContext("edge.list"))
    expect(listed).toEqual({
      version: 1,
      generatedAt: 123,
      model: "测试模型",
      edges: [edge("e1", "e2", "同主题")],
    })
  })
})
