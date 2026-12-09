import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import {
  assertDate,
  listNotes,
  readMemory,
  readNote,
  searchNotes,
  writeMemory,
  writeNote,
} from "../src/services/notes.ts"

/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempConfigHome(): string {
  const dir = nodePath.join(tmpdir(), `amui-notes-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 在 configHome/amui/notes/<date>.md 手工落一篇笔记（测试夹具） */
function writeNoteFixture(home: string, date: string, content: string): void {
  const dir = nodePath.join(home, "amui", "notes")
  mkdirSync(dir, { recursive: true })
  writeFileSync(nodePath.join(dir, `${date}.md`), content, "utf8")
}

/** 构造 RPC 调用上下文：notes 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(
  method: "memory.read" | "memory.write" | "notes.list" | "notes.read" | "notes.write" | "notes.search",
): RpcCallContext<(typeof Amui)["methods"]["notes.list"]> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error(`${method} 方法不会走到 error 工厂`)
    },
  } as unknown as RpcCallContext<(typeof Amui)["methods"]["notes.list"]>
}

describe("assertDate：date 格式校验（防穿越第一道门）", () => {
  it("合法 YYYY-MM-DD 通过", () => {
    expect(() => assertDate("2026-12-09")).not.toThrow()
  })

  it("路径穿越形态拒绝：notes/../../evil 不匹配正则直接抛错", () => {
    expect(() => assertDate("notes/../../evil")).toThrow()
    expect(() => assertDate("../evil")).toThrow()
    expect(() => assertDate("2026/01/01")).toThrow()
    expect(() => assertDate("2026-1-1")).toThrow()
    expect(() => assertDate("")).toThrow()
  })

  it("错误信息含非法值便于定位", () => {
    expect(() => assertDate("not-a-date")).toThrow(/not-a-date/)
  })
})

describe("readMemory / writeMemory：长期记忆固定文件 amui/memory/MEMORY.md", () => {
  it("目录缺失返回空数据（exists:false、text 空串），不报错", async () => {
    const home = makeTempConfigHome()
    const res = await readMemory(home)
    expect(res).toEqual({ exists: false, text: "" })
  })

  it("写入后读回一致；目录缺失时自动 mkdir -p", async () => {
    const home = makeTempConfigHome()
    await writeMemory(home, "# 长期记忆\n\n用户偏好：简体中文\n")
    const res = await readMemory(home)
    expect(res.exists).toBe(true)
    expect(res.text).toBe("# 长期记忆\n\n用户偏好：简体中文\n")
    // 落盘位置正确：amui/memory/MEMORY.md
    expect(
      existsSync(nodePath.join(home, "amui", "memory", "MEMORY.md")),
    ).toBe(true)
  })

  it("重复写入为覆盖语义", async () => {
    const home = makeTempConfigHome()
    await writeMemory(home, "第一版")
    await writeMemory(home, "第二版")
    const res = await readMemory(home)
    expect(res.text).toBe("第二版")
  })
})

describe("readNote / writeNote：每日笔记 amui/notes/<date>.md", () => {
  it("读不存在的笔记返回空数据（exists:false）", async () => {
    const home = makeTempConfigHome()
    const res = await readNote(home, "2026-12-09")
    expect(res).toEqual({ exists: false, text: "" })
  })

  it("写入后读回一致；notes 目录缺失自动 mkdir -p", async () => {
    const home = makeTempConfigHome()
    await writeNote(home, "2026-12-09", "# 2026-12-09 工作记录\n")
    const res = await readNote(home, "2026-12-09")
    expect(res.exists).toBe(true)
    expect(res.text).toBe("# 2026-12-09 工作记录\n")
    expect(existsSync(nodePath.join(home, "amui", "notes", "2026-12-09.md"))).toBe(true)
  })

  it("date 非法时拒绝读写（不落盘）", async () => {
    const home = makeTempConfigHome()
    await expect(readNote(home, "notes/../../evil")).rejects.toThrow()
    await expect(writeNote(home, "../../evil", "x")).rejects.toThrow()
    await expect(writeNote(home, "2026-12-9", "x")).rejects.toThrow()
    // 越界文件未被创建
    expect(existsSync(nodePath.join(home, "evil"))).toBe(false)
    expect(existsSync(nodePath.resolve(home, "../../evil"))).toBe(false)
  })
})

describe("listNotes：列表与倒序", () => {
  it("目录缺失返回空数组，不报错", async () => {
    const home = makeTempConfigHome()
    expect(await listNotes(home)).toEqual([])
  })

  it("按日期倒序返回 [{ date, title }]", async () => {
    const home = makeTempConfigHome()
    // 故意乱序写入
    writeNoteFixture(home, "2026-12-01", "# 十二月初一\n")
    writeNoteFixture(home, "2026-12-31", "# 十二月三十一\n")
    writeNoteFixture(home, "2026-11-15", "# 十一月十五\n")
    const list = await listNotes(home)
    expect(list.map((n) => n.date)).toEqual(["2026-12-31", "2026-12-01", "2026-11-15"])
    expect(list[0].title).toBe("十二月三十一")
  })

  it("title 取首个 h1（# 开头）行，无 h1 时为空串；h2 不算 h1", async () => {
    const home = makeTempConfigHome()
    writeNoteFixture(home, "2026-12-09", "## 先来一个 h2\n\n# 真标题\n")
    writeNoteFixture(home, "2026-12-08", "没有标题的正文\n")
    const list = await listNotes(home)
    expect(list[0].title).toBe("真标题")
    expect(list[1].title).toBe("")
  })

  it("文件名不是日期格式的文件不收录", async () => {
    const home = makeTempConfigHome()
    writeNoteFixture(home, "2026-12-09", "# 正常\n")
    writeFileSync(nodePath.join(home, "amui", "notes", "draft.md"), "# 草稿\n", "utf8")
    const list = await listNotes(home)
    expect(list.map((n) => n.date)).toEqual(["2026-12-09"])
  })

  it("日期名子目录被跳过：目录条目不 readFile，整个列表不报 EISDIR", async () => {
    const home = makeTempConfigHome()
    writeNoteFixture(home, "2026-12-09", "# 正常笔记\n")
    // 夹具：notes 下放一个日期名子目录（某些工具会产生目录而非文件）
    mkdirSync(nodePath.join(home, "amui", "notes", "2026-12-31"), { recursive: true })
    const list = await listNotes(home)
    // 子目录被跳过，只剩真正的 .md 文件；接口不抛错
    expect(list.map((n) => n.date)).toEqual(["2026-12-09"])
  })
})

describe("searchNotes：子串匹配 + snippet 截取 + limit", () => {
  it("目录缺失返回空数组", async () => {
    const home = makeTempConfigHome()
    expect(await searchNotes(home, "关键词")).toEqual([])
  })

  it("只返回含 query 的笔记；不含的不出现", async () => {
    const home = makeTempConfigHome()
    writeNoteFixture(home, "2026-12-09", "今天部署了 OpenCode\n")
    writeNoteFixture(home, "2026-12-08", "天气晴朗\n")
    const hits = await searchNotes(home, "OpenCode")
    expect(hits.map((h) => h.date)).toEqual(["2026-12-09"])
    expect(hits[0].title).toBe("")
  })

  it("snippet：命中点前后各 80 字符窗口，边界加省略号", async () => {
    const home = makeTempConfigHome()
    const pad = "A".repeat(100) + "命中词" + "B".repeat(100)
    writeNoteFixture(home, "2026-12-09", pad)
    const hits = await searchNotes(home, "命中词")
    expect(hits).toHaveLength(1)
    const s = hits[0].snippet
    // 前窗口恰为命中点前 80 个 A，后窗口恰为命中点后 80 个 B
    expect(s.startsWith("…" + "A".repeat(80) + "命中词" + "B".repeat(80) + "…")).toBe(true)
  })

  it("命中在文本开头时前面无省略号（不足 80 字符不填充）", async () => {
    const home = makeTempConfigHome()
    writeNoteFixture(home, "2026-12-09", "命中词" + "C".repeat(100))
    const hits = await searchNotes(home, "命中词")
    expect(hits[0].snippet.startsWith("命中词")).toBe(true)
    expect(hits[0].snippet.startsWith("…")).toBe(false)
    expect(hits[0].snippet.endsWith("…")).toBe(true)
  })

  it("limit 截断结果数：3 篇命中传 limit=2 只回 2 条", async () => {
    const home = makeTempConfigHome()
    for (const d of ["2026-12-01", "2026-12-02", "2026-12-03"]) {
      writeNoteFixture(home, d, "都含关键词\n")
    }
    const hits = await searchNotes(home, "关键词", 2)
    expect(hits).toHaveLength(2)
    expect(hits.map((h) => h.date)).toEqual(["2026-12-03", "2026-12-02"]) // 倒序取前 N
  })

  it("日期名子目录被跳过：目录条目不 readFile，搜索不报 EISDIR", async () => {
    const home = makeTempConfigHome()
    writeNoteFixture(home, "2026-12-09", "含关键词的正文\n")
    mkdirSync(nodePath.join(home, "amui", "notes", "2026-12-31"), { recursive: true })
    const hits = await searchNotes(home, "关键词")
    // 子目录被跳过，不抛错；命中仅来自真正的 .md 文件
    expect(hits.map((h) => h.date)).toEqual(["2026-12-09"])
  })

  it("默认 limit 20：25 篇命中只回前 20 条", async () => {
    const home = makeTempConfigHome()
    for (let i = 1; i <= 25; i++) {
      const date = `2026-11-${String(i).padStart(2, "0")}`
      writeNoteFixture(home, date, "统一关键词\n")
    }
    const hits = await searchNotes(home, "统一关键词")
    expect(hits).toHaveLength(20)
    // 倒序：第一篇是最晚日期
    expect(hits[0].date).toBe("2026-11-25")
  })
})

describe("handlers 接线：memory.* / notes.*", () => {
  it("memory.write → memory.read 全链路经 createHandlers", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const write = handlers["memory.write"] as (input: { text: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["memory.write"]>) => Promise<{ ok: boolean }>
    const read = handlers["memory.read"] as (input: Record<string, never>, ctx: RpcCallContext<(typeof Amui)["methods"]["memory.read"]>) => Promise<{ exists: boolean; text: string }>
    await write({ text: "长期记忆内容" }, makeCallContext("memory.write"))
    const res = await read({}, makeCallContext("memory.read"))
    expect(res).toEqual({ exists: true, text: "长期记忆内容" })
  })

  it("notes.write → notes.list → notes.read 全链路；list 倒序", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const write = handlers["notes.write"] as (input: { date: string; text: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["notes.write"]>) => Promise<{ ok: boolean }>
    const list = handlers["notes.list"] as (input: Record<string, never>, ctx: RpcCallContext<(typeof Amui)["methods"]["notes.list"]>) => Promise<{ date: string; title: string }[]>
    const read = handlers["notes.read"] as (input: { date: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["notes.read"]>) => Promise<{ exists: boolean; text: string }>
    await write({ date: "2026-12-01", text: "# 早\n" }, makeCallContext("notes.write"))
    await write({ date: "2026-12-31", text: "# 晚\n" }, makeCallContext("notes.write"))
    const items = await list({}, makeCallContext("notes.list"))
    expect(items.map((n) => n.date)).toEqual(["2026-12-31", "2026-12-01"])
    const one = await read({ date: "2026-12-01" }, makeCallContext("notes.read"))
    expect(one.text).toBe("# 早\n")
  })

  it("notes.write 非法 date 经 handler 抛错（防穿越门在插件侧）", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const write = handlers["notes.write"] as (input: { date: string; text: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["notes.write"]>) => Promise<unknown>
    await expect(write({ date: "../evil", text: "x" }, makeCallContext("notes.write"))).rejects.toThrow()
  })

  it("notes.search 经 handler：snippet 含命中内容", async () => {
    const home = makeTempConfigHome()
    writeNoteFixture(home, "2026-12-09", "部署 OpenCode 成功\n")
    const handlers = createHandlers({ configHome: home })
    const search = handlers["notes.search"] as (input: { query: string; limit?: number }, ctx: RpcCallContext<(typeof Amui)["methods"]["notes.search"]>) => Promise<{ date: string; title: string; snippet: string }[]>
    const hits = await search({ query: "OpenCode" }, makeCallContext("notes.search"))
    expect(hits).toHaveLength(1)
    expect(hits[0].snippet).toContain("OpenCode")
    expect(hits[0].date).toBe("2026-12-09")
  })

  it("RPC 契约出参校验：notes.list 输出是数组、notes.search 输出含 date/title/snippet", async () => {
    const home = makeTempConfigHome()
    writeNoteFixture(home, "2026-12-09", "# 标题\n含命中词\n")
    const listSchema = Amui.methods["notes.list"].output["~standard"]
    const listOut = await listSchema.validate([{ date: "2026-12-09", title: "标题" }])
    expect(listOut.issues).toBeUndefined()

    const searchSchema = Amui.methods["notes.search"].output["~standard"]
    const searchOut = await searchSchema.validate([{ date: "2026-12-09", title: "标题", snippet: "…命中词…" }])
    expect(searchOut.issues).toBeUndefined()
    // 形状不对要报 issue
    const bad = await searchSchema.validate([{ date: "2026-12-09" }])
    expect(bad.issues).toBeDefined()
    expect(home).toBeTruthy()
  })

  it("limit 非法时服务层容错回落默认 20（契约不校验未声明字段，服务层兜底）", async () => {
    const home = makeTempConfigHome()
    for (let i = 1; i <= 25; i++) {
      const date = `2026-10-${String(i).padStart(2, "0")}`
      writeNoteFixture(home, date, "容错关键词\n")
    }
    const handlers = createHandlers({ configHome: home })
    const search = handlers["notes.search"] as unknown as (input: Record<string, unknown>, ctx: RpcCallContext<(typeof Amui)["methods"]["notes.search"]>) => Promise<{ date: string }[]>
    const hits = await search({ query: "容错关键词", limit: "5" }, makeCallContext("notes.search"))
    expect(hits).toHaveLength(20)
  })

  it("RPC 契约入参校验：notes.write 缺 text 拒绝；notes.search 缺 query 拒绝", async () => {
    const writeIn = Amui.methods["notes.write"].input["~standard"]
    expect((await writeIn.validate({ date: "2026-12-09" })).issues).toBeDefined()
    const searchIn = Amui.methods["notes.search"].input["~standard"]
    expect((await searchIn.validate({})).issues).toBeDefined()
    // limit 是可选字段：缺省放行（服务层回落默认 20，容错见上一用例）
    expect((await searchIn.validate({ query: "x" })).issues).toBeUndefined()
  })

  it("落盘内容真实可读（readFileSync 对照）", async () => {
    const home = makeTempConfigHome()
    await writeNote(home, "2026-12-09", "# 内容\n")
    const raw = readFileSync(nodePath.join(home, "amui", "notes", "2026-12-09.md"), "utf8")
    expect(raw).toBe("# 内容\n")
  })
})
