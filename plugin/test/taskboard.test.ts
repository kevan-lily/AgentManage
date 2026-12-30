import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodeOs from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it, vi } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import {
  type TaskCard,
  type TaskCardAttachment,
  AttachmentError,
  MAX_STATUS_HISTORY,
  TaskStatusError,
  defaultTaskboardPath,
  listTaskCards,
  readAttachment,
  removeAttachment,
  removeTaskCard,
  saveAttachment,
  saveTaskCard,
  updateTaskStatus,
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
function makeCallContext<
  M extends
    | "taskboard.list"
    | "taskboard.save"
    | "taskboard.remove"
    | "taskboard.status"
    | "taskboard.attachment.save"
    | "taskboard.attachment.get"
    | "taskboard.attachment.remove",
>(): RpcCallContext<typeof Amui["methods"][M]> {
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
  it("quickTrack 布尔字段透传保真：保存 true 落盘读回均为 true（normalizeCard 展开保真契约钉子：防止未来归一改白名单悄悄丢字段）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const card = await saveTaskCard(taskboardPath, makeInput({ quickTrack: true }))
    expect(card.quickTrack).toBe(true)
    const list = await listTaskCards(taskboardPath)
    expect(list.find((c) => c.id === card.id)?.quickTrack).toBe(true)
  })
  it("autoDeliver 布尔字段落盘保真：保存 true 落盘读回均为 true（2026-12-23 方案 B）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const card = await saveTaskCard(taskboardPath, makeInput({ autoDeliver: true }))
    expect(card.autoDeliver).toBe(true)
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards[0].autoDeliver).toBe(true)
    const list = await listTaskCards(taskboardPath)
    expect(list.find((c) => c.id === card.id)?.autoDeliver).toBe(true)
  })
  it("autoDeliver 新建未传：落盘为 false（不落 undefined，RPC 编码不接受 undefined 值键）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const card = await saveTaskCard(taskboardPath, makeInput({}))
    expect(card.autoDeliver).toBe(false)
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards[0].autoDeliver).toBe(false)
    expect("autoDeliver" in onDisk.cards[0]).toBe(true)
  })
  it("autoDeliver 更新：显式传 false 覆盖为 false，不传时保留卡上既有值", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const created = await saveTaskCard(taskboardPath, makeInput({ autoDeliver: true }))
    // 不传 autoDeliver 的更新：保留既有 true
    const kept = await saveTaskCard(taskboardPath, {
      id: created.id,
      title: created.title,
      description: created.description,
      leader: created.leader,
      members: created.members,
    })
    expect(kept.autoDeliver).toBe(true)
    // 显式传 false 的更新：覆盖为 false 并落盘
    const turnedOff = await saveTaskCard(taskboardPath, {
      id: created.id,
      title: created.title,
      description: created.description,
      leader: created.leader,
      members: created.members,
      autoDeliver: false,
    })
    expect(turnedOff.autoDeliver).toBe(false)
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards.find((c) => c.id === created.id)?.autoDeliver).toBe(false)
  })
  it("id 显式传 null 视同缺省：走创建分支返回带新 uuid 的完整卡（JSON 无法表达 undefined，前端显式 id:null 必须与缺省同语义）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    // id 类型声明是 string|undefined，但 JSON 反序列化运行时会给出 null，用断言模拟真实入参
    const card = await saveTaskCard(taskboardPath, makeInput({ id: null as unknown as string, title: "空 id 也建卡" }))
    expect(card.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(card).toMatchObject({ title: "空 id 也建卡", description: "协作说明", leader: "甲", members: ["甲", "乙"] })
    expect(card.createdAt).toBe(card.updatedAt)
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards).toHaveLength(1)
    expect(onDisk.cards[0]).toEqual(card)
  })
  it("id 显式传 null 且 members 含 leader：落盘成功且文件中卡数 +1（2026-12-16 线上缺陷回归：此前误走更新分支抛「任务卡不存在: null」）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [makeCard({ id: "seed" })])
    const card = await saveTaskCard(taskboardPath, makeInput({ id: null as unknown as string }))
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards).toHaveLength(2)
    expect(onDisk.cards.find((c) => c.id === "seed")).toBeDefined()
    expect(onDisk.cards[onDisk.cards.length - 1].id).toBe(card.id)
    expect(card.members).toEqual(["甲", "乙"])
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
/** 附件根：与 taskboard.json 同目录的 attachments/（用例里反复用到） */
function attachmentsRootOf(taskboardPath: string): string {
  return nodePath.join(nodePath.dirname(taskboardPath), "attachments")
}
/** 字节转 base64：上传入参形态 */
function toBase64(bytes: Buffer): string {
  return bytes.toString("base64")
}
/** handler 成功分支：从「成功值 | HandlerError<...>」联合里剔掉带 type 字段的错误成员 */
type HandlerOk<R> = R extends { readonly type: string } ? never : R
/**
 * 取 handler 的成功分支：RPC handler 返回「成功值 | HandlerError」联合类型，
 * 测试只关心成功值，这里做一次显式收窄；真拿到错误对象时直接失败并打出内容，
 * 不会被后续字段断言掩盖成 undefined 报错。
 */
function ok<R extends object>(result: R): HandlerOk<R> {
  if ("type" in result && typeof (result as { type?: unknown }).type === "string") {
    throw new Error(`期望成功返回，实际收到 RPC 错误: ${JSON.stringify(result)}`)
  }
  return result as unknown as HandlerOk<R>
}
/** 一条合法附件元数据夹具（不落盘，仅用于卡片字段） */
function makeAttachment(overrides: Partial<TaskCardAttachment> = {}): TaskCardAttachment {
  return {
    id: "11111111-1111-4111-8111-111111111111",
    name: "需求.md",
    size: 12,
    mime: "text/markdown",
    createdAt: 1700000000000,
    ...overrides,
  }
}
describe("attachments：上传落盘与元数据", () => {
  it("上传成功：文件名取最后一段并清洗控制字符，.amui-meta.json 记 name/storedName/mime/size/createdAt，size 等于实际字节数", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const bytes = Buffer.from("附件内容 ABC", "utf8")
    const attachment = await saveAttachment(taskboardPath, {
      // 伪造穿越 + 内嵌 NUL：清洗后应只剩最后一段的可见字符
      name: "../../evil/报告\u0000截图.png",
      mime: "image/png",
      dataBase64: toBase64(bytes),
    })
    expect(attachment.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
    expect(attachment.name).toBe("报告截图.png")
    expect(attachment.size).toBe(bytes.length)
    expect(attachment.mime).toBe("image/png")
    expect(attachment.createdAt).toBeGreaterThan(0)
    // 返回给前端的元数据不含磁盘文件名（磁盘布局是实现细节）
    expect("storedName" in attachment).toBe(false)
    const dir = nodePath.join(attachmentsRootOf(taskboardPath), attachment.id)
    expect(readdirSync(dir).sort()).toEqual([".amui-meta.json", "报告截图.png"].sort())
    // 落盘内容与上传字节完全一致（二进制通道，不受 utf8 影响）
    expect(readFileSync(nodePath.join(dir, "报告截图.png"))).toEqual(bytes)
    const meta = JSON.parse(readFileSync(nodePath.join(dir, ".amui-meta.json"), "utf8")) as Record<string, unknown>
    expect(meta).toEqual({
      id: attachment.id,
      name: "报告截图.png",
      storedName: "报告截图.png",
      size: bytes.length,
      mime: "image/png",
      createdAt: attachment.createdAt,
    })
  })
  it("mime 缺省（空串/未给）回落 application/octet-stream，二进制字节不被污染", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const bytes = Buffer.from([0x00, 0xff, 0xfe, 0x0a, 0x0d, 0x80])
    const attachment = await saveAttachment(taskboardPath, { name: "raw.bin", mime: "  ", dataBase64: toBase64(bytes) })
    expect(attachment.mime).toBe("application/octet-stream")
    const read = await readAttachment(taskboardPath, attachment.id)
    expect(read.dataBase64).toBe(toBase64(bytes))
    expect(read.size).toBe(bytes.length)
  })
  it("超过 5 MiB 拒绝且不落盘", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const big = Buffer.alloc(5 * 1024 * 1024 + 1, 1)
    await expect(
      saveAttachment(taskboardPath, { name: "big.bin", mime: "application/octet-stream", dataBase64: toBase64(big) }),
    ).rejects.toThrow("附件超过 5MB 上限")
    expect(existsSync(attachmentsRootOf(taskboardPath))).toBe(false)
  })
  it("恰好 5 MiB 允许（边界不误杀）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const exact = Buffer.alloc(5 * 1024 * 1024, 2)
    const attachment = await saveAttachment(taskboardPath, { name: "exact.bin", mime: "", dataBase64: toBase64(exact) })
    expect(attachment.size).toBe(5 * 1024 * 1024)
  })
  it("空内容拒绝：空串与非法 base64 解码出 0 字节都抛「附件内容为空」", async () => {
    const taskboardPath = makeTempTaskboardPath()
    await expect(saveAttachment(taskboardPath, { name: "a.txt", mime: "text/plain", dataBase64: "" })).rejects.toThrow(
      "附件内容为空",
    )
    await expect(saveAttachment(taskboardPath, { name: "a.txt", mime: "text/plain", dataBase64: "!!!" })).rejects.toThrow(
      "附件内容为空",
    )
    expect(existsSync(attachmentsRootOf(taskboardPath))).toBe(false)
  })
})
describe("attachments：防穿越与非法 id", () => {
  it("穿越文件名（../ 与反斜杠形态）清洗后仍只落在 attachments/<id>/ 内", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const bytes = Buffer.from("x", "utf8")
    const first = await saveAttachment(taskboardPath, { name: "../../../etc/passwd", mime: "", dataBase64: toBase64(bytes) })
    const second = await saveAttachment(taskboardPath, { name: "..\\..\\..\\windows\\evil.txt", mime: "", dataBase64: toBase64(bytes) })
    const root = nodePath.resolve(attachmentsRootOf(taskboardPath))
    for (const [attachment, expectedName] of [
      [first, "passwd"],
      [second, "evil.txt"],
    ] as const) {
      const dir = nodePath.join(root, attachment.id)
      // 目录里除元数据隐藏文件外只有清洗后的单段文件名
      expect(readdirSync(dir).filter((f) => f !== ".amui-meta.json")).toEqual([expectedName])
      expect(nodePath.resolve(dir).startsWith(root + nodePath.sep)).toBe(true)
    }
    // 附件根本身之外不产生任何目录（穿越未遂）：taskboard.json 都没写，目录里只该有 attachments
    expect(readdirSync(nodePath.dirname(taskboardPath)).sort()).toEqual(["attachments"])
  })
  it("非法 id（非 uuid 形态）读取与删除都抛「附件 id 非法」，不触达文件系统", async () => {
    const taskboardPath = makeTempTaskboardPath()
    for (const bad of ["../../etc/passwd", "not-a-uuid", "", "11111111111111111111111111111111"]) {
      await expect(readAttachment(taskboardPath, bad)).rejects.toThrow("附件 id 非法")
      await expect(removeAttachment(taskboardPath, bad)).rejects.toThrow("附件 id 非法")
    }
    expect(existsSync(attachmentsRootOf(taskboardPath))).toBe(false)
  })
  it("文件名清洗兜底：空名 / 全点段得到 file，超长名截断到 120 码点", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const bytes = Buffer.from("y", "utf8")
    const blank = await saveAttachment(taskboardPath, { name: "   ", mime: "", dataBase64: toBase64(bytes) })
    const dots = await saveAttachment(taskboardPath, { name: "..", mime: "", dataBase64: toBase64(bytes) })
    const long = await saveAttachment(taskboardPath, { name: "长".repeat(200), mime: "", dataBase64: toBase64(bytes) })
    expect(blank.name).toBe("file")
    expect(dots.name).toBe("file")
    // 无后缀：硬截 120 码点
    expect(Array.from(long.name)).toHaveLength(120)
  })
})
describe("attachments：文件名裁决（2026-12-15 队长裁决）", () => {
  it("用户上传名恰好 .amui-meta.json：磁盘名避让为 .amui-meta-1.json，展示名不变且往返正常", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const bytes = Buffer.from("用户文件与元数据同名", "utf8")
    const saved = await saveAttachment(taskboardPath, {
      name: ".amui-meta.json",
      mime: "application/json",
      dataBase64: toBase64(bytes),
    })
    // 展示名保持用户原样，磁盘名加 -1 避让
    expect(saved.name).toBe(".amui-meta.json")
    const dir = nodePath.join(attachmentsRootOf(taskboardPath), saved.id)
    expect(readdirSync(dir).sort()).toEqual([".amui-meta-1.json", ".amui-meta.json"].sort())
    // meta 里 storedName 与 name 分离保存
    const meta = JSON.parse(readFileSync(nodePath.join(dir, ".amui-meta.json"), "utf8")) as Record<string, unknown>
    expect(meta.name).toBe(".amui-meta.json")
    expect(meta.storedName).toBe(".amui-meta-1.json")
    // 用户内容未被元数据覆盖，按 storedName 读回一致
    expect(readFileSync(nodePath.join(dir, ".amui-meta-1.json"))).toEqual(bytes)
    const read = await readAttachment(taskboardPath, saved.id)
    expect(read.name).toBe(".amui-meta.json")
    expect(read.mime).toBe("application/json")
    expect(read.dataBase64).toBe(toBase64(bytes))
  })
  it("超长带后缀名截断后仍保留 .txt 后缀，总长 120 码点", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const bytes = Buffer.from("截断", "utf8")
    const saved = await saveAttachment(taskboardPath, {
      name: `${"长".repeat(200)}.txt`,
      mime: "text/plain",
      dataBase64: toBase64(bytes),
    })
    expect(Array.from(saved.name)).toHaveLength(120)
    expect(saved.name.endsWith(".txt")).toBe(true)
    // 主干 116 码点 + ".txt"（点 + 3）= 120
    expect(saved.name).toBe(`${"长".repeat(116)}.txt`)
    // 磁盘名同样带后缀，读回一致
    expect(readdirSync(nodePath.join(attachmentsRootOf(taskboardPath), saved.id)).sort()).toEqual(
      [".amui-meta.json", saved.name].sort(),
    )
    expect((await readAttachment(taskboardPath, saved.id)).dataBase64).toBe(toBase64(bytes))
  })
  it("扩展名超 20 码点视为无后缀，按 120 码点硬截断", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const saved = await saveAttachment(taskboardPath, {
      name: `${"头".repeat(120)}.${"尾".repeat(30)}`,
      mime: "",
      dataBase64: toBase64(Buffer.from("z")),
    })
    expect(Array.from(saved.name)).toHaveLength(120)
    // 无有效后缀 → 从原串头部硬截，全是主干字符，尾部那串"尾"不进文件名
    expect(saved.name).toBe("头".repeat(120))
  })
})
describe("attachments：读取与删除", () => {
  it("读取往返：base64 与上传一致，元数据（name/size/mime/createdAt）来自服务端", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const bytes = Buffer.from("往返内容 round-trip", "utf8")
    const saved = await saveAttachment(taskboardPath, { name: "截图.png", mime: "image/png", dataBase64: toBase64(bytes) })
    const read = await readAttachment(taskboardPath, saved.id)
    expect(read.dataBase64).toBe(toBase64(bytes))
    expect(read).toEqual({ ...saved, dataBase64: toBase64(bytes) })
  })
  it("元数据 .amui-meta.json 损坏时仍能读回内容（name 用真实文件名兜底，mime 回落通用类型）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const bytes = Buffer.from("no meta", "utf8")
    const saved = await saveAttachment(taskboardPath, { name: "a.log", mime: "text/plain", dataBase64: toBase64(bytes) })
    writeFileSync(nodePath.join(attachmentsRootOf(taskboardPath), saved.id, ".amui-meta.json"), "{ 坏掉", "utf8")
    const read = await readAttachment(taskboardPath, saved.id)
    expect(read.dataBase64).toBe(toBase64(bytes))
    expect(read.name).toBe("a.log")
    expect(read.mime).toBe("application/octet-stream")
    expect(read.createdAt).toBe(0)
  })
  it("meta 的 storedName 被改成越界值：忽略并回退目录扫描（meta 是外部可改文件，不能直接当路径拼）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const bytes = Buffer.from("meta 被改", "utf8")
    const saved = await saveAttachment(taskboardPath, { name: "b.txt", mime: "text/plain", dataBase64: toBase64(bytes) })
    const metaPath = nodePath.join(attachmentsRootOf(taskboardPath), saved.id, ".amui-meta.json")
    const meta = JSON.parse(readFileSync(metaPath, "utf8")) as Record<string, unknown>
    writeFileSync(metaPath, JSON.stringify({ ...meta, storedName: "../../../etc/passwd" }), "utf8")
    const read = await readAttachment(taskboardPath, saved.id)
    expect(read.dataBase64).toBe(toBase64(bytes))
    expect(read.name).toBe("b.txt")
  })
  it("id 合法但目录不存在：读取抛「附件不存在」", async () => {
    const taskboardPath = makeTempTaskboardPath()
    await expect(readAttachment(taskboardPath, "22222222-2222-4222-8222-222222222222")).rejects.toThrow("附件不存在")
  })
  it("删除幂等：第一次删掉，第二次仍返回 { ok: true }，删后读取抛「附件不存在」", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const saved = await saveAttachment(taskboardPath, { name: "d.txt", mime: "text/plain", dataBase64: toBase64(Buffer.from("d")) })
    const dir = nodePath.join(attachmentsRootOf(taskboardPath), saved.id)
    expect(await removeAttachment(taskboardPath, saved.id)).toEqual({ ok: true })
    expect(existsSync(dir)).toBe(false)
    expect(await removeAttachment(taskboardPath, saved.id)).toEqual({ ok: true })
    await expect(readAttachment(taskboardPath, saved.id)).rejects.toThrow("附件不存在")
  })
})
describe("attachments：删卡顺带清理", () => {
  it("删卡落盘成功后清理该卡全部附件目录；卡上脏 id 只告警，不影响删除结果", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const bytes = Buffer.from("附件", "utf8")
    const saved = await saveAttachment(taskboardPath, { name: "a.txt", mime: "text/plain", dataBase64: toBase64(bytes) })
    const card = await saveTaskCard(
      taskboardPath,
      makeInput({ attachments: [saved, makeAttachment({ id: "not-a-uuid", name: "脏记录" })] }),
    )
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
    try {
      expect(existsSync(nodePath.join(attachmentsRootOf(taskboardPath), saved.id))).toBe(true)
      expect(await removeTaskCard(taskboardPath, card.id)).toEqual({ ok: true })
      expect(existsSync(nodePath.join(attachmentsRootOf(taskboardPath), saved.id))).toBe(false)
      // 脏 id 触发的告警被吞掉：卡删除结果不受影响
      expect(warn).toHaveBeenCalledTimes(1)
      expect(await listTaskCards(taskboardPath)).toEqual([])
    } finally {
      warn.mockRestore()
    }
  })
  it("卡不带 attachments 键：删卡不触碰附件根（不报错、不误删别的卡附件）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const saved = await saveAttachment(taskboardPath, { name: "keep.txt", mime: "", dataBase64: toBase64(Buffer.from("k")) })
    writeFixture(taskboardPath, [makeCard({ id: "legacy" })])
    expect(await removeTaskCard(taskboardPath, "legacy")).toEqual({ ok: true })
    expect(existsSync(nodePath.join(attachmentsRootOf(taskboardPath), saved.id))).toBe(true)
  })
})
describe("attachments：字段归一", () => {
  it("save 传入脏 attachments（项非对象、字段错类型）：归一后落盘，非数组整体归一 []", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const dirty = [
      { id: 1, name: 2, size: "x", mime: null, createdAt: Number.NaN },
      "oops",
    ] as unknown as TaskCardAttachment[]
    const card = await saveTaskCard(taskboardPath, makeInput({ attachments: dirty }))
    const normalized = [
      { id: "", name: "", size: 0, mime: "", createdAt: 0 },
      { id: "", name: "", size: 0, mime: "", createdAt: 0 },
    ]
    expect(card.attachments).toEqual(normalized)
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards[0].attachments).toEqual(normalized)
    // 非数组（字符串）整体归一 []
    const second = await saveTaskCard(taskboardPath, makeInput({ attachments: "bad" as unknown as TaskCardAttachment[] }))
    expect(second.attachments).toEqual([])
    const after = await listTaskCards(taskboardPath)
    expect(after[1].attachments).toEqual([])
  })
  it("save 第二次不带 attachments：保留第一次的附件（显式不传不清空，照 sessions 覆盖语义）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const two = [makeAttachment(), makeAttachment({ id: "33333333-3333-4333-8333-333333333333", name: "日志.txt" })]
    const first = await saveTaskCard(taskboardPath, makeInput({ attachments: two }))
    await saveTaskCard(taskboardPath, { id: first.id, title: "改题", description: "d", leader: "甲", members: ["甲"] })
    const cards = await listTaskCards(taskboardPath)
    expect(cards[0].attachments).toEqual(two)
  })
  it("新建卡不传 attachments：返回与落盘都归一 []（RPC 编码器不接受 undefined 值键）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const input = makeInput()
    expect("attachments" in input).toBe(false)
    const card = await saveTaskCard(taskboardPath, input)
    expect(card.attachments).toEqual([])
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards[0].attachments).toEqual([])
  })
  it("旧文件无 attachments 键：list 归一 []，扩展字段仍保真，json 内容不被顺手改写", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const legacy = { id: "old", title: "旧卡", description: "", leader: "甲", members: ["甲"], createdAt: 1, updatedAt: 1, customNote: "x" }
    writeFixture(taskboardPath, [legacy])
    const before = readFileSync(taskboardPath, "utf8")
    const cards = await listTaskCards(taskboardPath)
    expect(cards[0].attachments).toEqual([])
    expect((cards[0] as unknown as Record<string, unknown>).customNote).toBe("x")
    // 读路径不产生写副作用
    expect(readFileSync(taskboardPath, "utf8")).toBe(before)
  })
})
describe("attachments RPC 链路（createHandlers）", () => {
  it("attachment.save → attachment.get → taskboard.save 带元数据 → attachment.remove 全链路一致", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const handlers = createHandlers({ configHome: makeTempConfigHome(), taskboardPath })
    const bytes = Buffer.from("链路附件", "utf8")
    const saved = ok(
      await handlers["taskboard.attachment.save"](
        { name: "../链路附件.txt", mime: "text/plain", dataBase64: toBase64(bytes) },
        makeCallContext<"taskboard.attachment.save">(),
      ),
    )
    expect(saved.attachment.name).toBe("链路附件.txt")
    expect(saved.attachment.size).toBe(bytes.length)

    const fetched = ok(
      await handlers["taskboard.attachment.get"](
        { id: saved.attachment.id },
        makeCallContext<"taskboard.attachment.get">(),
      ),
    )
    expect(fetched.attachment.dataBase64).toBe(toBase64(bytes))
    expect(fetched.attachment.name).toBe("链路附件.txt")

    // 卡片挂元数据：list 回读一致（attachments 只存元数据，附件本体不进 taskboard.json）
    const card = ok(
      await handlers["taskboard.save"](
        { title: "带附件卡", description: "d", leader: "甲", members: ["甲"], attachments: [saved.attachment] },
        makeCallContext<"taskboard.save">(),
      ),
    )
    expect(card.card.attachments).toEqual([saved.attachment])
    const listed = ok(await handlers["taskboard.list"]({}, makeCallContext<"taskboard.list">()))
    expect(listed.cards[0].attachments).toEqual([saved.attachment])
    const cardFileSize = readFileSync(taskboardPath, "utf8").length
    expect(cardFileSize).toBeLessThan(4096)

    const removed = await handlers["taskboard.attachment.remove"](
      { id: saved.attachment.id },
      makeCallContext<"taskboard.attachment.remove">(),
    )
    expect(removed).toEqual({ ok: true })
    expect(await handlers["taskboard.attachment.remove"](
      { id: saved.attachment.id },
      makeCallContext<"taskboard.attachment.remove">(),
    )).toEqual({ ok: true })
  })
  it("attachment.save 缺 dataBase64 键被 schema 拒绝（必填字段校验先于服务层）", () => {
    const schema = Amui.methods["taskboard.attachment.save"].input["~standard"]
    const result = schema.validate?.({ name: "a.txt", mime: "text/plain" } as unknown)
    expect(result && "issues" in result ? (result.issues?.length ?? 0) : 0).toBeGreaterThan(0)
  })
})
/** 附件三个 RPC 方法名 + 状态更新：错误码用例复用 */
type AttachmentMethod =
  | "taskboard.attachment.save"
  | "taskboard.attachment.get"
  | "taskboard.attachment.remove"
  | "taskboard.status"
/** 记录 ctx.error 调用的假上下文：error 抛标记错误，用来断言 handler 是否走了业务错误通道 */
function makeRecordingContext<M extends AttachmentMethod>(): {
  context: RpcCallContext<typeof Amui["methods"][M]>
  calls: unknown[][]
} {
  const calls: unknown[][] = []
  const context = {
    signal: new AbortController().signal,
    error: (...args: unknown[]) => {
      calls.push(args)
      return new Error("ReturnedRpcError 标记")
    },
  } as unknown as RpcCallContext<typeof Amui["methods"][M]>
  return { context, calls }
}
/** 捕获异步调用抛出的错误（要断言 code，不能用 rejects.toThrow） */
async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error("期望抛错，实际成功返回")
}
describe("attachments：业务错误码与 RPC 边界透传", () => {
  const overLimit = Buffer.alloc(5 * 1024 * 1024 + 1, 1)
  it("超 5 MiB 抛 AttachmentError：code=attachment_too_large，中文 message 不变", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const error = await captureError(
      saveAttachment(taskboardPath, { name: "big.bin", mime: "", dataBase64: toBase64(overLimit) }),
    )
    expect(error).toBeInstanceOf(AttachmentError)
    expect((error as AttachmentError).code).toBe("attachment_too_large")
    expect((error as AttachmentError).message).toBe("附件超过 5MB 上限")
  })
  it("非法 id 抛 AttachmentError：code=attachment_invalid（读取与删除同码）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const readError = await captureError(readAttachment(taskboardPath, "../etc/passwd"))
    expect(readError).toBeInstanceOf(AttachmentError)
    expect((readError as AttachmentError).code).toBe("attachment_invalid")
    expect((readError as AttachmentError).message).toContain("附件 id 非法")
    const removeError = await captureError(removeAttachment(taskboardPath, "not-a-uuid"))
    expect(removeError).toBeInstanceOf(AttachmentError)
    expect((removeError as AttachmentError).code).toBe("attachment_invalid")
    expect((removeError as AttachmentError).message).toContain("附件 id 非法")
  })
  it("附件不存在抛 AttachmentError：code=attachment_not_found，message「附件不存在」", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const error = await captureError(readAttachment(taskboardPath, "22222222-2222-4222-8222-222222222222"))
    expect(error).toBeInstanceOf(AttachmentError)
    expect((error as AttachmentError).code).toBe("attachment_not_found")
    expect((error as AttachmentError).message).toBe("附件不存在")
  })
  it("「附件内容为空」没有业务码：仍抛普通 Error，不硬凑 AttachmentError", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const error = await captureError(saveAttachment(taskboardPath, { name: "a.txt", mime: "", dataBase64: "" }))
    expect(error).toBeInstanceOf(Error)
    expect(error).not.toBeInstanceOf(AttachmentError)
    expect((error as Error).message).toBe("附件内容为空")
  })
  it("RPC 契约 errors 声明齐全：save 两个码、get 三个码、remove 一个码（不声明就只剩 rpc.internal）", () => {
    const errorsOf = (name: AttachmentMethod): string[] => Object.keys(Amui.methods[name].errors ?? {}).sort()
    expect(errorsOf("taskboard.attachment.save")).toEqual(["attachment_invalid", "attachment_too_large"])
    expect(errorsOf("taskboard.attachment.get")).toEqual([
      "attachment_invalid",
      "attachment_not_found",
      "attachment_too_large",
    ])
    expect(errorsOf("taskboard.attachment.remove")).toEqual(["attachment_invalid"])
  })
  it("handler 把 AttachmentError 转成 ctx.error：type/message 原样透传（save 超限）", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const handlers = createHandlers({ configHome: makeTempConfigHome(), taskboardPath })
    const { context, calls } = makeRecordingContext<"taskboard.attachment.save">()
    await expect(
      handlers["taskboard.attachment.save"](
        { name: "big.bin", mime: "", dataBase64: toBase64(overLimit) },
        context,
      ),
    ).rejects.toThrow("ReturnedRpcError 标记")
    expect(calls).toHaveLength(1)
    expect(calls[0][0]).toBe("attachment_too_large")
    expect(calls[0][1]).toBe("附件超过 5MB 上限")
  })
  it("handler 把 AttachmentError 转成 ctx.error：get 不存在 → attachment_not_found", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const handlers = createHandlers({ configHome: makeTempConfigHome(), taskboardPath })
    const { context, calls } = makeRecordingContext<"taskboard.attachment.get">()
    await expect(
      handlers["taskboard.attachment.get"]({ id: "22222222-2222-4222-8222-222222222222" }, context),
    ).rejects.toThrow("ReturnedRpcError 标记")
    expect(calls).toHaveLength(1)
    expect(calls[0][0]).toBe("attachment_not_found")
    expect(calls[0][1]).toBe("附件不存在")
  })
  it("handler 对非 AttachmentError 原样抛出：空内容不进 ctx.error 通道", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const handlers = createHandlers({ configHome: makeTempConfigHome(), taskboardPath })
    const { context, calls } = makeRecordingContext<"taskboard.attachment.save">()
    await expect(
      handlers["taskboard.attachment.save"]({ name: "a.txt", mime: "", dataBase64: "" }, context),
    ).rejects.toThrow("附件内容为空")
    expect(calls).toHaveLength(0)
  })
})
describe("updateTaskStatus / taskboard.status：任务生命周期状态（2026-12-29）", () => {
  it("旧卡缺 status 字段：listTaskCards 归一 status=todo、statusReason=\"\"、statusHistory=[]", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [makeCard({ id: "old" })])
    const cards = await listTaskCards(taskboardPath)
    expect(cards[0].status).toBe("todo")
    expect(cards[0].statusReason).toBe("")
    expect(cards[0].statusHistory).toEqual([])
  })
  it("非法 status 与非法历史条目归一：status 回落 todo，坏历史条目丢弃、合法条目保留", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [
      makeCard({
        id: "dirty",
        status: "weird" as unknown as TaskCard["status"],
        statusReason: 123 as unknown as string,
        statusHistory: [
          { from: "todo", to: "doing", at: 1000, by: "auto", reason: "" },
          { from: "todo", to: "nope", at: 2000, by: "auto", reason: "" },
          { from: "todo", to: "done", at: "x", by: "auto", reason: "" },
          { from: "doing", to: "done", at: 3000, by: "bot", reason: "" },
          { from: "doing", to: "done", at: 4000, by: "user", reason: 5 },
        ] as unknown as TaskCard["statusHistory"],
      }),
    ])
    const cards = await listTaskCards(taskboardPath)
    expect(cards[0].status).toBe("todo")
    expect(cards[0].statusReason).toBe("")
    expect(cards[0].statusHistory).toEqual([
      { from: "todo", to: "doing", at: 1000, by: "auto", reason: "" },
    ])
  })
  it("新建卡默认状态：status=todo、statusReason=\"\"、statusHistory=[] 并落盘", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const card = await saveTaskCard(taskboardPath, makeInput({}))
    expect(card.status).toBe("todo")
    expect(card.statusReason).toBe("")
    expect(card.statusHistory).toEqual([])
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards[0].status).toBe("todo")
  })
  it("saveTaskCard 更新不传状态字段：保留卡上既有 status、statusReason 与 statusHistory", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const created = await saveTaskCard(taskboardPath, makeInput({}))
    await updateTaskStatus(taskboardPath, { id: created.id, status: "doing" })
    const updated = await saveTaskCard(taskboardPath, {
      id: created.id,
      title: "改标题",
      description: created.description,
      leader: created.leader,
      members: created.members,
    })
    expect(updated.title).toBe("改标题")
    expect(updated.status).toBe("doing")
    expect(updated.statusHistory?.length).toBe(1)
  })
  it("updateTaskStatus：todo → doing 更新状态并追加历史，reason 缺省为空串、by 缺省 auto", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const created = await saveTaskCard(taskboardPath, makeInput({}))
    const before = created.updatedAt
    const card = await updateTaskStatus(taskboardPath, { id: created.id, status: "doing" })
    expect(card.status).toBe("doing")
    expect(card.statusReason).toBe("")
    expect(card.statusHistory).toHaveLength(1)
    expect(card.statusHistory?.[0]).toMatchObject({ from: "todo", to: "doing", by: "auto", reason: "" })
    expect(card.statusHistory?.[0].at).toBeGreaterThan(0)
    expect(card.updatedAt).toBeGreaterThanOrEqual(before)
    const onDisk = JSON.parse(readFileSync(taskboardPath, "utf8")) as { cards: TaskCard[] }
    expect(onDisk.cards[0].status).toBe("doing")
    expect(onDisk.cards[0].statusHistory).toHaveLength(1)
  })
  it("updateTaskStatus：doing → blocked 写原因，blocked → done 清空原因并追加第二条历史", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const created = await saveTaskCard(taskboardPath, makeInput({}))
    await updateTaskStatus(taskboardPath, { id: created.id, status: "doing" })
    const blocked = await updateTaskStatus(taskboardPath, {
      id: created.id,
      status: "blocked",
      reason: "关联会话失败：任务 A",
    })
    expect(blocked.status).toBe("blocked")
    expect(blocked.statusReason).toBe("关联会话失败：任务 A")
    const done = await updateTaskStatus(taskboardPath, { id: created.id, status: "done" })
    expect(done.status).toBe("done")
    expect(done.statusReason).toBe("")
    expect(done.statusHistory?.map((h) => `${h.from}->${h.to}`)).toEqual(["todo->doing", "doing->blocked", "blocked->done"])
  })
  it("updateTaskStatus：状态相同原因不同只更新原因不追加历史；全相同幂等不写盘", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const created = await saveTaskCard(taskboardPath, makeInput({}))
    await updateTaskStatus(taskboardPath, { id: created.id, status: "blocked", reason: "原因一" })
    const changed = await updateTaskStatus(taskboardPath, { id: created.id, status: "blocked", reason: "原因二" })
    expect(changed.statusReason).toBe("原因二")
    expect(changed.statusHistory).toHaveLength(1)
    const rawBefore = readFileSync(taskboardPath, "utf8")
    const same = await updateTaskStatus(taskboardPath, { id: created.id, status: "blocked", reason: "原因二" })
    expect(same.updatedAt).toBe(changed.updatedAt)
    expect(readFileSync(taskboardPath, "utf8")).toBe(rawBefore)
  })
  it("updateTaskStatus：状态历史超过 MAX_STATUS_HISTORY 条时裁掉最旧", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const history = Array.from({ length: MAX_STATUS_HISTORY + 5 }, (_, i) => ({
      from: "todo" as const,
      to: "doing" as const,
      at: i + 1,
      by: "auto" as const,
      reason: "",
    }))
    writeFixture(taskboardPath, [makeCard({ id: "long", status: "todo", statusHistory: history })])
    const card = await updateTaskStatus(taskboardPath, { id: "long", status: "done" })
    expect(card.statusHistory).toHaveLength(MAX_STATUS_HISTORY)
    expect(card.statusHistory?.[MAX_STATUS_HISTORY - 1].to).toBe("done")
    // 初始 105 条读盘归一已裁成最近 100 条（at=6..105），追加新条目再裁最旧，首条 at=7
    expect(card.statusHistory?.[0].at).toBe(7)
  })
  it("updateTaskStatus：非法状态/id 空/by 非法/reason 非字符串抛 TaskStatusError(code=task_status_invalid)", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const created = await saveTaskCard(taskboardPath, makeInput({}))
    const cases: Array<{ id: string; status: string; reason?: unknown; by?: string }> = [
      { id: "", status: "doing" },
      { id: created.id, status: "nope" },
      { id: created.id, status: "doing", by: "bot" },
      { id: created.id, status: "doing", reason: 123 },
    ]
    for (const input of cases) {
      const error = await captureError(updateTaskStatus(taskboardPath, input as Parameters<typeof updateTaskStatus>[1]))
      expect(error).toBeInstanceOf(TaskStatusError)
      expect((error as TaskStatusError).code).toBe("task_status_invalid")
    }
  })
  it("updateTaskStatus：任务卡不存在抛 TaskStatusError(code=task_not_found)", async () => {
    const taskboardPath = makeTempTaskboardPath()
    writeFixture(taskboardPath, [makeCard({ id: "seed" })])
    const error = await captureError(updateTaskStatus(taskboardPath, { id: "missing", status: "done" }))
    expect(error).toBeInstanceOf(TaskStatusError)
    expect((error as TaskStatusError).code).toBe("task_not_found")
    expect((error as TaskStatusError).message).toBe("任务卡不存在: missing")
  })
  it("handler taskboard.status：成功返回 { card }；TaskStatusError 走 ctx.error 业务码", async () => {
    const taskboardPath = makeTempTaskboardPath()
    const created = await saveTaskCard(taskboardPath, makeInput({}))
    const handlers = createHandlers({ configHome: makeTempConfigHome(), taskboardPath })
    const ok = (await handlers["taskboard.status"](
      { id: created.id, status: "done" },
      makeCallContext<"taskboard.status">(),
    )) as { card: TaskCard }
    expect(ok.card.status).toBe("done")
    const { context, calls } = makeRecordingContext<"taskboard.status">()
    await expect(
      handlers["taskboard.status"]({ id: "missing", status: "done" }, context),
    ).rejects.toThrow("ReturnedRpcError 标记")
    expect(calls).toHaveLength(1)
    expect(calls[0][0]).toBe("task_not_found")
    const invalid = makeRecordingContext<"taskboard.status">()
    await expect(
      handlers["taskboard.status"]({ id: created.id, status: "nope" }, invalid.context),
    ).rejects.toThrow("ReturnedRpcError 标记")
    expect(invalid.calls[0][0]).toBe("task_status_invalid")
  })
})
