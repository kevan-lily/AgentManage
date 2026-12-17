import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodeOs from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import {
  CONFLICT_NOTE_MAX_LENGTH,
  FILES_MAX_COUNT,
  HASH_MAX_LENGTH,
  MAX_GITLOG_ENTRIES,
  MESSAGE_MAX_LENGTH,
  type GitLogCommit,
  type GitLogEntry,
  type GitLogRecordInput,
  GitLogError,
  appendGitLogEntry,
  defaultGitlogPath,
  filterByLocalDate,
  formatLocalDate,
  normalizeGitLogEntry,
  parseGitLogFile,
  readGitLogEntries,
} from "../src/services/gitlog.ts"

/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempGitlogPath(): string {
  const dir = nodePath.join(tmpdir(), `amui-gitlog-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  mkdirSync(dir, { recursive: true })
  return nodePath.join(dir, "gitlog.json")
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 直接落一份 gitlog.json 夹具（绕过服务函数，构造指定初始状态） */
function writeFixture(gitlogPath: string, entries: unknown[], version = 1): void {
  writeFileSync(gitlogPath, JSON.stringify({ version, entries }), "utf8")
}

/** 一条完整合法条目的夹具工厂 */
function makeEntry(overrides: Partial<GitLogEntry> = {}): GitLogEntry {
  return {
    id: `id-${Math.random().toString(36).slice(2, 10)}`,
    time: 1700000000000,
    agent: "git_admin",
    directory: "/tmp/work",
    commits: [{ hash: "abc1234", message: "feat: 示例提交", files: ["src/a.vue"] }],
    tag: "",
    branch: "main",
    pushed: false,
    pushBranch: "",
    conflict: false,
    conflictNote: "",
    ...overrides,
  }
}

/** captureError：捕获异步调用抛出的错误（要断言 instanceof 与 message，不能用 rejects.toThrow） */
async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error("预期抛错但没有抛")
}

/** 记录 ctx.error 调用的假上下文：error 抛标记错误，用来断言 handler 走了业务错误通道 */
function makeRecordingContext(): {
  context: RpcCallContext<typeof Amui["methods"]["gitlog.record"]>
  calls: unknown[][]
} {
  const calls: unknown[][] = []
  const context = {
    signal: new AbortController().signal,
    error: (...args: unknown[]) => {
      calls.push(args)
      return new Error("ReturnedRpcError 标记")
    },
  } as unknown as RpcCallContext<typeof Amui["methods"]["gitlog.record"]>
  return { context, calls }
}

describe("defaultGitlogPath：默认存储路径", () => {
  it("落 ~/.config/opencode/amui/gitlog/gitlog.json", () => {
    const expected = nodePath.join(
      nodeOs.homedir(),
      ".config",
      "opencode",
      "amui",
      "gitlog",
      "gitlog.json",
    )
    expect(defaultGitlogPath()).toBe(expected)
  })
})

describe("parseGitLogFile：文件内容解析与容错语义", () => {
  it("合法文件解析出 version 与 entries", () => {
    const parsed = parseGitLogFile(JSON.stringify({ version: 1, entries: [makeEntry()] }))
    expect(parsed.version).toBe(1)
    expect(parsed.entries).toHaveLength(1)
  })
  it("非法 JSON 抛错", () => {
    expect(() => parseGitLogFile("{ 不是 JSON")).toThrow()
  })
  it("顶层非对象抛错", () => {
    expect(() => parseGitLogFile("[]")).toThrow()
    expect(() => parseGitLogFile("null")).toThrow()
  })
  it("version 不是 1 抛错", () => {
    expect(() => parseGitLogFile(JSON.stringify({ version: 2, entries: [] }))).toThrow()
  })
  it("entries 不是数组抛错", () => {
    expect(() => parseGitLogFile(JSON.stringify({ version: 1, entries: {} }))).toThrow()
  })
})

describe("normalizeGitLogEntry：宽容归一与未知字段保真", () => {
  it("残缺字段补默认值而非抛错", () => {
    const normalized = normalizeGitLogEntry({ id: "x" })
    expect(normalized.id).toBe("x")
    expect(normalized.time).toBe(0)
    expect(normalized.agent).toBe("")
    expect(normalized.directory).toBe("")
    expect(normalized.commits).toEqual([])
    expect(normalized.tag).toBe("")
    expect(normalized.branch).toBe("")
    expect(normalized.pushed).toBe(false)
    expect(normalized.pushBranch).toBe("")
    expect(normalized.conflict).toBe(false)
    expect(normalized.conflictNote).toBe("")
  })
  it("未知字段保真，commits 残缺项补默认值", () => {
    const normalized = normalizeGitLogEntry({
      id: "x",
      commits: [{ hash: "abc", files: ["a.ts", 42] }, "bad", { message: "缺 hash" }],
      extraKey: "keep-me",
    })
    expect(normalized.commits).toHaveLength(2)
    expect(normalized.commits[0]).toEqual({ hash: "abc", message: "", files: ["a.ts"] })
    expect(normalized.commits[1].hash).toBe("")
    expect((normalized as unknown as Record<string, unknown>).extraKey).toBe("keep-me")
  })
  it("非对象入参按空对象归一", () => {
    const normalized = normalizeGitLogEntry(null)
    expect(normalized.id).toBe("")
    expect(normalized.commits).toEqual([])
  })
})

describe("readGitLogEntries：缺失与损坏按空数组处理，绝不抛错", () => {
  it("文件缺失返回空数组", async () => {
    expect(await readGitLogEntries(makeTempGitlogPath())).toEqual([])
  })
  it("损坏 JSON 返回空数组而非报错，损坏原文件保持原样（读路径绝不写回）", async () => {
    const gitlogPath = makeTempGitlogPath()
    const corrupt = "{ 损坏的 JSON"
    writeFileSync(gitlogPath, corrupt, "utf8")
    expect(await readGitLogEntries(gitlogPath)).toEqual([])
    expect(readFileSync(gitlogPath, "utf8")).toBe(corrupt)
  })
  it("按 time 降序返回", async () => {
    const gitlogPath = makeTempGitlogPath()
    writeFixture(gitlogPath, [
      makeEntry({ id: "newest", time: 1700000000003 }),
      makeEntry({ id: "oldest", time: 1700000000001 }),
      makeEntry({ id: "middle", time: 1700000000002 }),
    ])
    const entries = await readGitLogEntries(gitlogPath)
    expect(entries.map((e) => e.id)).toEqual(["newest", "middle", "oldest"])
  })
})

describe("appendGitLogEntry：落盘、默认值、容量淘汰与损坏备份", () => {
  it("落盘并读回，字段齐全且 id 非空", async () => {
    const gitlogPath = makeTempGitlogPath()
    const entry = await appendGitLogEntry(gitlogPath, {
      commits: [{ hash: "abc1234", message: "feat(ui): 示例", files: ["src/a.vue"] }],
      branch: "feat/agentworkspace-enhance",
      pushed: true,
      pushBranch: "origin/feat/agentworkspace-enhance",
      directory: "/tmp/work",
      time: 1700000000000,
    })
    expect(entry.id).not.toBe("")
    const entries = await readGitLogEntries(gitlogPath)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toEqual(entry)
    expect(entries[0].commits[0].hash).toBe("abc1234")
    const file = JSON.parse(readFileSync(gitlogPath, "utf8")) as { version: number; entries: unknown[] }
    expect(file.version).toBe(1)
    expect(file.entries).toHaveLength(1)
  })
  it("入参全部省略时补默认值（commits=[]、agent=git_admin、time≈当前、其余空串/false）", async () => {
    const gitlogPath = makeTempGitlogPath()
    const before = Date.now()
    const entry = await appendGitLogEntry(gitlogPath, {})
    const after = Date.now()
    expect(entry.commits).toEqual([])
    expect(entry.agent).toBe("git_admin")
    expect(entry.directory).toBe("")
    expect(entry.tag).toBe("")
    expect(entry.branch).toBe("")
    expect(entry.pushed).toBe(false)
    expect(entry.pushBranch).toBe("")
    expect(entry.conflict).toBe(false)
    expect(entry.conflictNote).toBe("")
    expect(entry.time).toBeGreaterThanOrEqual(before)
    expect(entry.time).toBeLessThanOrEqual(after)
    // 字段始终存在，无 undefined
    expect(Object.values(entry).every((v) => v !== undefined)).toBe(true)
  })
  it("commit 省略 message/files 时补空串/空数组", async () => {
    const gitlogPath = makeTempGitlogPath()
    const entry = await appendGitLogEntry(gitlogPath, {
      commits: [{ hash: "abc1234" } as unknown as GitLogCommit],
    })
    expect(entry.commits).toEqual([{ hash: "abc1234", message: "", files: [] }])
  })
  it("容量超出 1000：淘汰 time 最旧的一条（FIFO）", async () => {
    const gitlogPath = makeTempGitlogPath()
    const base = 1700000000000
    writeFixture(
      gitlogPath,
      Array.from({ length: MAX_GITLOG_ENTRIES }, (_, i) => makeEntry({ id: `old-${i}`, time: base + i })),
    )
    await appendGitLogEntry(gitlogPath, { time: base + MAX_GITLOG_ENTRIES })
    const entries = await readGitLogEntries(gitlogPath)
    expect(entries).toHaveLength(MAX_GITLOG_ENTRIES)
    expect(entries.some((e) => e.id === "old-0")).toBe(false)
    expect(entries.some((e) => e.id === "old-1")).toBe(true)
    expect(entries[0].time).toBe(base + MAX_GITLOG_ENTRIES)
  })
  it("损坏 JSON：读回空数组，再写入时旧文件留 .bak 备份（内容为损坏原文）", async () => {
    const gitlogPath = makeTempGitlogPath()
    const corrupt = "{ 损坏的 JSON"
    writeFileSync(gitlogPath, corrupt, "utf8")
    expect(await readGitLogEntries(gitlogPath)).toEqual([])
    await appendGitLogEntry(gitlogPath, {})
    const dir = nodePath.dirname(gitlogPath)
    const baks = readdirSync(dir).filter((f) => f.startsWith("gitlog.json.bak"))
    expect(baks).toHaveLength(1)
    expect(readFileSync(nodePath.join(dir, baks[0]), "utf8")).toBe(corrupt)
    expect(await readGitLogEntries(gitlogPath)).toHaveLength(1)
  })
})

describe("校验错误：类型不符、空 hash、超长都给中文 GitLogError", () => {
  const invalidCases: Array<[string, Record<string, unknown>, string]> = [
    ["commits 非数组", { commits: "abc" }, "字段 commits 必须是数组"],
    ["commit 非对象", { commits: ["abc"] }, "commits[0] 必须是对象"],
    ["hash 缺失", { commits: [{}] }, "commits[0].hash 必须是非空字符串"],
    ["hash 空串", { commits: [{ hash: "   " }] }, "commits[0].hash 必须是非空字符串"],
    ["hash 非字符串", { commits: [{ hash: 123 }] }, "commits[0].hash 必须是非空字符串"],
    ["hash 超长", { commits: [{ hash: "a".repeat(HASH_MAX_LENGTH + 1) }] }, "超过 100 字符上限"],
    ["message 超长", { commits: [{ hash: "abc", message: "m".repeat(MESSAGE_MAX_LENGTH + 1) }] }, "超过 500 字符上限"],
    ["message 类型错", { commits: [{ hash: "abc", message: 1 }] }, "commits[0].message 必须是字符串"],
    ["files 非数组", { commits: [{ hash: "abc", files: "a" }] }, "commits[0].files 必须是数组"],
    ["files 超数量", { commits: [{ hash: "abc", files: Array.from({ length: FILES_MAX_COUNT + 1 }, () => "a") }] }, "最多 100 项"],
    ["files 项非字符串", { commits: [{ hash: "abc", files: [1] }] }, "commits[0].files[0] 必须是字符串"],
    ["files 项超长", { commits: [{ hash: "abc", files: ["f".repeat(301)] }] }, "超过 300 字符上限"],
    ["tag 类型错", { tag: 1 }, "字段 tag 必须是字符串"],
    ["tag 超长", { tag: "t".repeat(121) }, "字段 tag 超过 120 字符上限"],
    ["branch 超长", { branch: "b".repeat(201) }, "字段 branch 超过 200 字符上限"],
    ["pushBranch 类型错", { pushBranch: true }, "字段 pushBranch 必须是字符串"],
    ["pushed 类型错", { pushed: "yes" }, "字段 pushed 必须是布尔值"],
    ["conflict 类型错", { conflict: 1 }, "字段 conflict 必须是布尔值"],
    ["conflictNote 超长", { conflictNote: "n".repeat(CONFLICT_NOTE_MAX_LENGTH + 1) }, "字段 conflictNote 超过 1000 字符上限"],
    ["directory 超长", { directory: "d".repeat(501) }, "字段 directory 超过 500 字符上限"],
    ["agent 超长", { agent: "a".repeat(101) }, "字段 agent 超过 100 字符上限"],
    ["time 非数字", { time: "123" }, "字段 time 必须是有限数字"],
    ["time 为 NaN", { time: Number.NaN }, "字段 time 必须是有限数字"],
  ]
  for (const [name, input, expected] of invalidCases) {
    it(`${name}：抛 GitLogError（含中文原因）且不落盘`, async () => {
      const gitlogPath = makeTempGitlogPath()
      const error = await captureError(appendGitLogEntry(gitlogPath, input as GitLogRecordInput))
      expect(error).toBeInstanceOf(GitLogError)
      expect((error as GitLogError).code).toBe("gitlog_invalid")
      expect((error as Error).message).toContain(expected)
      expect(await readGitLogEntries(gitlogPath)).toEqual([])
    })
  }
})

describe("filterByLocalDate / formatLocalDate：按本机时区日期过滤", () => {
  it("formatLocalDate 输出本地时区 YYYY-MM-DD（补零）", () => {
    const time = new Date(2026, 0, 5, 8, 30, 0).getTime()
    expect(formatLocalDate(time)).toBe("2026-01-05")
  })
  it("filterByLocalDate 只保留指定当天条目，空日期原样返回", () => {
    const day1 = new Date(2026, 11, 16, 23, 59, 59).getTime()
    const day2 = new Date(2026, 11, 17, 0, 0, 0).getTime()
    const day2b = new Date(2026, 11, 17, 12, 0, 0).getTime()
    const entries = [
      makeEntry({ id: "a", time: day1 }),
      makeEntry({ id: "b", time: day2 }),
      makeEntry({ id: "c", time: day2b }),
    ]
    expect(filterByLocalDate(entries, "2026-12-17").map((e) => e.id)).toEqual(["b", "c"])
    expect(filterByLocalDate(entries, "2026-12-16").map((e) => e.id)).toEqual(["a"])
    expect(filterByLocalDate(entries, "")).toBe(entries)
  })
})

/** gitlog.list handler 类型断言：入参 { date?, limit? }，出参 { version, entries } */
type GitLogListHandler = (input: { date?: string; limit?: number }) => Promise<{
  version: number
  entries: GitLogEntry[]
}>
/** gitlog.record handler 类型断言 */
type GitLogRecordHandler = (input: GitLogRecordInput) => Promise<{ ok: boolean; entry: GitLogEntry }>

describe("handlers 接线：gitlog.list / gitlog.record", () => {
  it("gitlog.list：time 降序 + limit 截取 + date 当天过滤", async () => {
    const gitlogPath = makeTempGitlogPath()
    const day1 = new Date(2026, 11, 16, 10, 0, 0).getTime()
    const day2 = new Date(2026, 11, 17, 9, 0, 0).getTime()
    const day2Late = new Date(2026, 11, 17, 18, 0, 0).getTime()
    writeFixture(gitlogPath, [
      makeEntry({ id: "old", time: day1 }),
      makeEntry({ id: "new", time: day2 }),
      makeEntry({ id: "newest", time: day2Late }),
    ])
    const handlers = createHandlers({ configHome: makeTempGitlogPath(), gitlogPath })
    const list = handlers["gitlog.list"] as unknown as GitLogListHandler

    const all = await list({})
    expect(all.version).toBe(1)
    expect(all.entries.map((e) => e.id)).toEqual(["newest", "new", "old"])

    const limited = await list({ limit: 2 })
    expect(limited.entries.map((e) => e.id)).toEqual(["newest", "new"])

    const today = await list({ date: "2026-12-17" })
    expect(today.entries.map((e) => e.id)).toEqual(["newest", "new"])

    const todayLimited = await list({ date: "2026-12-17", limit: 1 })
    expect(todayLimited.entries.map((e) => e.id)).toEqual(["newest"])
  })
  it("gitlog.list：limit 缺省 100、上限 500、非正数回落默认；文件缺失返回空态", async () => {
    const gitlogPath = makeTempGitlogPath()
    writeFixture(
      gitlogPath,
      Array.from({ length: 600 }, (_, i) => makeEntry({ id: `e${i}`, time: 1700000000000 + i })),
    )
    const handlers = createHandlers({ configHome: makeTempGitlogPath(), gitlogPath })
    const list = handlers["gitlog.list"] as unknown as GitLogListHandler
    expect((await list({})).entries).toHaveLength(100)
    expect((await list({ limit: 999 })).entries).toHaveLength(500)
    const raw = handlers["gitlog.list"] as unknown as (input: Record<string, unknown>) => Promise<{ entries: GitLogEntry[] }>
    expect((await raw({ limit: 0 })).entries).toHaveLength(100)
    expect((await raw({ limit: -5 })).entries).toHaveLength(100)
    expect((await raw({ limit: "10" })).entries).toHaveLength(100)
    const emptyHandlers = createHandlers({ configHome: makeTempGitlogPath(), gitlogPath: makeTempGitlogPath() })
    const empty = await (emptyHandlers["gitlog.list"] as unknown as GitLogListHandler)({})
    expect(empty).toEqual({ version: 1, entries: [] })
  })
  it("gitlog.record：写入成功返回 { ok: true, entry }，且可被 gitlog.list 读回", async () => {
    const gitlogPath = makeTempGitlogPath()
    const handlers = createHandlers({ configHome: makeTempGitlogPath(), gitlogPath })
    const record = handlers["gitlog.record"] as unknown as GitLogRecordHandler
    const res = await record({
      commits: [{ hash: "abc1234", message: "feat: 示例", files: ["src/a.vue"] }],
      branch: "feat/agentworkspace-enhance",
      pushed: true,
      pushBranch: "origin/feat/agentworkspace-enhance",
      directory: "/tmp/work",
    })
    expect(res.ok).toBe(true)
    expect(res.entry.agent).toBe("git_admin")
    expect(res.entry.commits[0].hash).toBe("abc1234")
    const list = handlers["gitlog.list"] as unknown as GitLogListHandler
    const listed = await list({})
    expect(listed.entries).toHaveLength(1)
    expect(listed.entries[0].id).toBe(res.entry.id)
  })
  it("gitlog.record：校验失败经 ctx.error 透传 gitlog_invalid 与中文 message", async () => {
    const gitlogPath = makeTempGitlogPath()
    const handlers = createHandlers({ configHome: makeTempGitlogPath(), gitlogPath })
    const { context, calls } = makeRecordingContext()
    await expect(
      handlers["gitlog.record"](
        { commits: [{ hash: "" } as unknown as GitLogCommit] },
        context,
      ),
    ).rejects.toThrow("ReturnedRpcError 标记")
    expect(calls).toHaveLength(1)
    expect(calls[0][0]).toBe("gitlog_invalid")
    expect(calls[0][1]).toContain("commits[0].hash 必须是非空字符串")
  })
  it("RPC 契约：errors 声明 gitlog_invalid；入参非对象被拒，空对象放行", () => {
    expect(Object.keys(Amui.methods["gitlog.record"].errors ?? {})).toEqual(["gitlog_invalid"])
    for (const name of ["gitlog.record", "gitlog.list"] as const) {
      const schema = Amui.methods[name].input
      const notObject = schema["~standard"].validate("不是对象")
      expect("issues" in notObject && notObject.issues !== undefined).toBe(true)
      const ok = schema["~standard"].validate({})
      expect(!("issues" in ok) || ok.issues === undefined).toBe(true)
    }
  })
})
