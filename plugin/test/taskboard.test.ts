import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodeOs from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import {
  type TaskCard,
  defaultTaskboardPath,
  listTaskCards,
  removeTaskCard,
  saveTaskCard,
} from "../src/services/taskboard.ts"
/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempTaskboardPath(): string {
  const dir = nodePath.join(tmpdir(), `amui-taskboard-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  mkdirSync(dir, { recursive: true })
  return nodePath.join(dir, "taskboard.json")
}
/** createHandlers 需要一个 configHome（taskboard 链路不读它，给独立临时目录即可） */
function makeTempConfigHome(): string {
  const dir = nodePath.join(tmpdir(), `amui-taskboard-confighome-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  mkdirSync(dir, { recursive: true })
  return dir
}
/**
 * taskboard 方法的 RPC 调用上下文：从 Amui 契约推导。
 * 链路测试直接调 handler，不会走到 error 工厂；signal 用一次性 AbortController。
 */
function makeCallContext<M extends "taskboard.list" | "taskboard.save" | "taskboard.remove">(): RpcCallContext<
  typeof Amui["methods"][M]
> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error("taskboard 链路测试不会走到 error 工厂")
    },
  } as unknown as RpcCallContext<typeof Amui["methods"][M]>
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})
/** 直接落一份 taskboard.json 夹具（绕过服务函数，构造指定初始状态） */
function writeFixture(taskboardPath: string, cards: unknown[], version = 1): void {
  writeFileSync(taskboardPath, JSON.stringify({ version, cards }), "utf8")
}
/** 一张完整合法任务卡的夹具工厂 */
function makeCard(overrides: Partial<TaskCard> = {}): TaskCard {
  return {
    id: `card-${Math.random().toString(36).slice(2, 10)}`,
    title: "测试任务",
    description: "测试描述",
    leader: "甲",
    members: ["甲", "乙"],
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    ...overrides,
  }
}
/** 一份合法 saveTaskCard 输入的夹具工厂 */
function makeInput(overrides: Partial<Parameters<typeof saveTaskCard>[1]> = {}): Parameters<typeof saveTaskCard>[1] {
  return {
    title: "组队任务",
    description: "协作说明",
    leader: "甲",
    members: ["甲", "乙"],
    ...overrides,
  }
}
describe("defaultTaskboardPath：默认存储路径", () => {
  it("落 ~/.config/opencode/amui/taskboard/taskboard.json", () => {
    const expected = nodePath.join(
      nodePath.join(nodeOs.homedir(), ".config", "opencode", "amui", "taskboard"),
      "taskboard.json",
    )
    expect(defaultTaskboardPath()).toBe(expected)
  })
})
describe("saveTaskCard：新建与更新", () => {
  it("无 id 新建：返回带 uuid 的完整卡、createdAt=updatedAt、落盘可读且结构正确", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const card = await saveTaskCard(taskboardPath, makeInput({ directory: "/tmp/demo" }))
    expect(card.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(card).toMatchObject({ title: "组队任务", description: "协作说明", leader: "甲", members: ["甲", "乙"], directory: "/tmp/demo" })
    expect(card.createdAt).toBe(card.updatedAt)
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { version: number; cards: TaskCard[] }
    expect(onDisk.version).toBe(1)
    expect(onDisk.cards).toHaveLength(1)
    expect(onDisk.cards[0]).toEqual(card)
  })
  it("有 id 更新：createdAt 不变、updatedAt 刷新、其余卡不受影响", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [
      makeCard({ id: "keep", title: "不动的卡", updatedAt: 1000 }),
      makeCard({ id: "edit", title: "原题", createdAt: 500, updatedAt: 1000 }),
    ])
    const card = await saveTaskCard(taskboardPath, { id: "edit", title: "新题", description: "新描述", leader: "乙", members: ["乙", "丙"] })
    expect(card.id).toBe("edit")
    expect(card.createdAt).toBe(500)
    expect(card.updatedAt).toBeGreaterThan(1000)
    expect(card.title).toBe("新题")
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards).toHaveLength(2)
    const edited = onDisk.cards.find((c) => c.id === "edit")
    const kept = onDisk.cards.find((c) => c.id === "keep")
    expect(edited).toMatchObject({ title: "新题", description: "新描述", leader: "乙", members: ["乙", "丙"] })
    expect(edited?.createdAt).toBe(500)
    expect(kept?.title).toBe("不动的卡")
    expect(kept?.updatedAt).toBe(1000)
  })
  it("更新不传 directory 字段：落盘卡 directory 保留原值（显式传入才覆盖，前端表单缺省不清空工作目录）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [makeCard({ id: "with-dir", directory: "/tmp/origin" })])
    await saveTaskCard(taskboardPath, { id: "with-dir", title: "改题", description: "d", leader: "甲", members: ["甲"] })
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards.find((c) => c.id === "with-dir")?.directory).toBe("/tmp/origin")
  })
  it("新建不传 directory：返回卡与落盘卡 directory 归一为空串（RPC 编码器不接受 undefined 值键，实测 2026-12-15）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const input = makeInput()
    expect("directory" in input).toBe(false)
    const card = await saveTaskCard(taskboardPath, input)
    expect(card.directory).toBe("")
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards[0].directory).toBe("")
  })
  it("directory 显式传 null 视同未传：归一为空串（编码器要求键存在且为 string）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const card = await saveTaskCard(taskboardPath, makeInput({ directory: undefined }))
    expect(card.directory).toBe("")
  })
  it("members 重复项去重落盘只保留一份", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const card = await saveTaskCard(taskboardPath, makeInput({ leader: "甲", members: ["甲", "乙", "甲", "乙"] }))
    expect(card.members).toEqual(["甲", "乙"])
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards[0].members).toEqual(["甲", "乙"])
  })
  it("外来未知字段保真：save 读改写后扩展键原样保留（agent 可能写入扩展元数据，防回归）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const agentStyle = { ...makeCard({ id: "agent-card" }), sessionId: "ses-abc", pinned: true }
    writeFixture(taskboardPath, [agentStyle])
    await saveTaskCard(taskboardPath, { id: "agent-card", title: "页面改过", description: "d", leader: "甲", members: ["甲"] })
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: Array<Record<string, unknown>> }
    const survivor = onDisk.cards.find((c) => c.id === "agent-card")
    expect(survivor).toBeDefined()
    expect(survivor!.sessionId).toBe("ses-abc")
    expect(survivor!.pinned).toBe(true)
    expect(survivor!.title).toBe("页面改过")
  })
  it("更新的 id 不存在时抛错且不落盘", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [makeCard({ id: "real" })])
    const before = readFileSync(taskboardPath, "utf8")
    await expect(saveTaskCard(taskboardPath, { id: "ghost", title: "t", description: "d", leader: "甲", members: ["甲"] })).rejects.toThrow("任务卡不存在")
    expect(readFileSync(taskboardPath, "utf8")).toBe(before)
  })
  it("title 空白或 leader 不在 members 抛错，均不落盘且不创建文件", async () => {
    const taskboardPath = makeTempTaskboardPath()
    await expect(saveTaskCard(taskboardPath, makeInput({ title: "   " }))).rejects.toThrow()
    await expect(saveTaskCard(taskboardPath, makeInput({ leader: "丙", members: ["甲", "乙"] }))).rejects.toThrow()
    expect(existsSync(taskboardPath)).toBe(false)
  })
  it("写后无 tmp 残留（原子写路径复用 atomicWrite）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    await saveTaskCard(taskboardPath, makeInput())
    const siblings = readdirSync(nodePath.dirname(taskboardPath)).filter((f) => f.includes(".tmp-"))
    expect(siblings).toHaveLength(0)
  })
  it("损坏文件 save 前生成 taskboard.json.bak-<时间戳>，内容等于损坏原文（写前留底纪律）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const corrupt = "{ 坏掉的 JSON"
    writeFileSync(taskboardPath, corrupt, "utf8")
    await saveTaskCard(taskboardPath, makeInput({ title: "重建" }))
    const dir = nodePath.dirname(taskboardPath)
    const baks = readdirSync(dir).filter((f) => f.startsWith("taskboard.json.bak-"))
    expect(baks).toHaveLength(1)
    expect(readFileSync(nodePath.join(dir, baks[0]), "utf8")).toBe(corrupt)
    const cards = await listTaskCards(taskboardPath)
    expect(cards).toHaveLength(1)
    expect(cards[0].title).toBe("重建")
  })
  it("覆盖既有完好文件不产生备份", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [makeCard()])
    await saveTaskCard(taskboardPath, makeInput({ title: "第二条" }))
    const siblings = readdirSync(nodePath.dirname(taskboardPath)).filter((f) => f.startsWith("taskboard.json.bak"))
    expect(siblings).toHaveLength(0)
  })
})
describe("listTaskCards：缺失与损坏按空数组处理", () => {
  it("文件缺失返回 []", async () => {
    expect(await listTaskCards(makeTempTaskboardPath())).toEqual([])
  })
  it("读到坏 JSON 返回 []，且原文件被备份为 .bak 后缀、内容等于损坏原文", async () => {    const taskboardPath = makeTempTaskboardPath()
    const corrupt = "{ 不是 JSON"
    writeFileSync(taskboardPath, corrupt, "utf8")
    expect(await listTaskCards(taskboardPath)).toEqual([])
    const dir = nodePath.dirname(taskboardPath)
    const baks = readdirSync(dir).filter((f) => f === "taskboard.json.bak")
    expect(baks).toHaveLength(1)
    expect(readFileSync(nodePath.join(dir, baks[0]), "utf8")).toBe(corrupt)
  })
  it("读到完好文件返回全部卡且原样返回", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [makeCard({ id: "a", title: "甲任务" }), makeCard({ id: "b", title: "乙任务" })])
    const cards = await listTaskCards(taskboardPath)
    expect(cards).toHaveLength(2)
    expect(cards.map((c) => c.id)).toEqual(["a", "b"])
  })
  it("缺 directory 键的历史卡归一补空串（旧数据兼容：undefined 值键会炸 RPC 编码，实测 2026-12-15）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    // 夹具卡不带 directory 键（makeCard 工厂默认形态，历史落盘数据即此形态）
    writeFixture(taskboardPath, [{ id: "old", title: "旧卡", description: "", leader: "甲", members: ["甲"], createdAt: 1, updatedAt: 1 }])
    const cards = await listTaskCards(taskboardPath)
    expect(cards).toHaveLength(1)
    expect(cards[0].directory).toBe("")
  })
})
describe("removeTaskCard：删除", () => {
  it("删除存在的 id：返回 { ok: true } 且落盘移除", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [makeCard({ id: "del" }), makeCard({ id: "stay" })])
    expect(await removeTaskCard(taskboardPath, "del")).toEqual({ ok: true })
    const cards = await listTaskCards(taskboardPath)
    expect(cards.map((c) => c.id)).toEqual(["stay"])
  })
  it("id 不存在抛「任务卡不存在」且文件保持不变", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [makeCard({ id: "real" })])
    const before = readFileSync(taskboardPath, "utf8")
    await expect(removeTaskCard(taskboardPath, "ghost")).rejects.toThrow("任务卡不存在")
    expect(readFileSync(taskboardPath, "utf8")).toBe(before)
  })
})
describe("路径越界：resolveIn 之外路径不可写", () => {
  it("save 传 ~/xxx/../../etc/passwd 穿越形态抛错", async () => {
    // 模板字符串原样拼接，保留 ".." 段（nodePath.join 会提前消化穿越段，测不到）
    const evil = `${tmpdir()}/xxx/../../etc/passwd`
    await expect(saveTaskCard(evil, makeInput())).rejects.toThrow("路径越界")
  })
  it("list 传同形态路径同样抛错（读路径同一道防线）", async () => {
    const evil = `${tmpdir()}/xxx/../../etc/passwd`
    await expect(listTaskCards(evil)).rejects.toThrow("路径越界")
  })
})
describe("taskboard RPC 链路（createHandlers）", () => {
  it("taskboard.save → taskboard.list → taskboard.remove：往返数据一致，list 返回 { cards } 形状", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const handlers = createHandlers({ configHome: makeTempConfigHome(), taskboardPath })
    // save：经 RPC 入口新建，返回 { card } 形状且带 uuid
    const saved = await handlers["taskboard.save"](
      { title: "链路卡", description: "走 RPC 入口的组队卡", leader: "甲", members: ["甲", "乙"], directory: "/tmp/chain" },
      makeCallContext<"taskboard.save">(),
    )
    expect(saved.card.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(saved.card).toMatchObject({
      title: "链路卡",
      description: "走 RPC 入口的组队卡",
      leader: "甲",
      members: ["甲", "乙"],
      directory: "/tmp/chain",
    })
    // save 写的是注入的 taskboardPath（而非默认 ~/.config 路径），临时文件应已产生
    expect(existsSync(taskboardPath)).toBe(true)
    // list：返回 { cards } 形状，读到的卡与 save 返回值全等（往返一致）
    const listed = await handlers["taskboard.list"]({}, makeCallContext<"taskboard.list">())
    expect(Array.isArray(listed.cards)).toBe(true)
    expect(listed.cards).toHaveLength(1)
    expect(listed.cards[0]).toEqual(saved.card)
    // remove：返回 { ok: true }，再 list 确认已删空
    const removed = await handlers["taskboard.remove"]({ id: saved.card.id }, makeCallContext<"taskboard.remove">())
    expect(removed).toEqual({ ok: true })
    const listedAfter = await handlers["taskboard.list"]({}, makeCallContext<"taskboard.list">())
    expect(listedAfter.cards).toHaveLength(0)
  })
})
describe("sessions：任务卡会话记录字段（发起时队长随卡落盘）", () => {
  /** 两项合法会话记录的夹具（含发起时队长 leaderName） */
  const twoSessions = [
    { sessionID: "ses-a", title: "会话甲", directory: "/tmp/a", leaderName: "甲", createdAt: 1000, lastMessageAt: 2000 },
    { sessionID: "ses-b", title: "会话乙", directory: "/tmp/b", leaderName: "乙", createdAt: 3000, lastMessageAt: 4000 },
  ]
  it("save 带 sessions 两项：list 回读长度 2 且字段值一致（含 leaderName）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const saved = await saveTaskCard(taskboardPath, makeInput({ sessions: twoSessions }))
    expect(saved.sessions).toEqual(twoSessions)
    const cards = await listTaskCards(taskboardPath)
    expect(cards[0].sessions).toHaveLength(2)
    expect(cards[0].sessions).toEqual(twoSessions)
  })
  it("旧文件手写 JSON 无 sessions 键（含扩展字段 customNote）：list 不炸且 customNote 保真；save 更新不带 sessions 回读 sessions 归一 [] 且 customNote 仍保真", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [
      { id: "legacy", title: "旧卡", description: "", leader: "甲", members: ["甲"], createdAt: 1, updatedAt: 1, customNote: "x" },
    ])
    const cards = await listTaskCards(taskboardPath)
    expect(cards).toHaveLength(1)
    // customNote 是 schema 外扩展字段：TaskCard 类型不含它，经 unknown 断言读取保真值
    expect((cards[0] as unknown as Record<string, unknown>).customNote).toBe("x")
    await saveTaskCard(taskboardPath, { id: "legacy", title: "改题", description: "d", leader: "甲", members: ["甲"] })
    const after = await listTaskCards(taskboardPath)
    expect(after[0].sessions).toEqual([])
    expect((after[0] as unknown as Record<string, unknown>).customNote).toBe("x")
  })
  it("save 第二次不带 sessions：回读保持第一次的两项（显式不传不清空，照 directory 覆盖语义）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const first = await saveTaskCard(taskboardPath, makeInput({ sessions: twoSessions }))
    await saveTaskCard(taskboardPath, { id: first.id, title: "改题", description: "d", leader: "甲", members: ["甲"] })
    const cards = await listTaskCards(taskboardPath)
    expect(cards[0].sessions).toEqual(twoSessions)
  })
  it("sessions 项含 undefined 值键（sessionID: undefined）：normalizeCard 归一为六字段 JSON 缺省（RPC 编码器不接受 undefined 值键）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    // JS 对象层面写入 undefined 值键：writeFixture 落盘时 JSON.stringify 丢弃该键（键缺失形态），
    // normalizeCard 对「键缺失」与「undefined 值」走同一 typeof 归一分支，结果一致
    writeFixture(taskboardPath, [
      { id: "dirty", title: "脏卡", description: "", leader: "甲", members: ["甲"], createdAt: 1, updatedAt: 1, sessions: [{ sessionID: undefined, title: "t" }] },
    ])
    const cards = await listTaskCards(taskboardPath)
    expect(cards[0].sessions).toEqual([
      { sessionID: "", title: "t", directory: "", leaderName: "", createdAt: 0, lastMessageAt: 0 },
    ])
  })
})
