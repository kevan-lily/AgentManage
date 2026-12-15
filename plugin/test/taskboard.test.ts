import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodeOs from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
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
  it("读到坏 JSON 返回 []，且原文件被备份为 .bak 后缀、内容等于损坏原文", async () => {
    const taskboardPath = makeTempTaskboardPath()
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
