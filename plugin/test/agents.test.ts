import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import {
  assertAgentName,
  listAgentFiles,
  readAgentFile,
  removeAgentFile,
  writeAgentFile,
} from "../src/services/agents.ts"

/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempConfigHome(): string {
  const dir = nodePath.join(tmpdir(), `amui-agents-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 在指定 agent 目录（单数 agent 或复数 agents）下落一个 agent 文件（测试夹具） */
function writeAgentFixture(home: string, dirName: "agent" | "agents", name: string, content: string): void {
  const dir = nodePath.join(home, dirName)
  mkdirSync(dir, { recursive: true })
  writeFileSync(nodePath.join(dir, `${name}.md`), content, "utf8")
}

/** 构造 RPC 调用上下文：agents 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(
  method: "agents.list.files" | "agents.read" | "agents.write" | "agents.remove",
): RpcCallContext<(typeof Amui)["methods"]["agents.list.files"]> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error(`${method} 方法不会走到 error 工厂`)
    },
  } as unknown as RpcCallContext<(typeof Amui)["methods"]["agents.list.files"]>
}

describe("assertAgentName：name 白名单校验（防穿越第一道门）", () => {
  it("合法 name 通过：字母、数字、下划线、连字符", () => {
    expect(() => assertAgentName("reviewer-test")).not.toThrow()
    expect(() => assertAgentName("penetration_test")).not.toThrow()
    expect(() => assertAgentName("a")).not.toThrow()
    expect(() => assertAgentName("A-b_1")).not.toThrow()
  })

  it("非法 name 拒绝：路径穿越、空串、分隔符、点号、空格", () => {
    expect(() => assertAgentName("../evil")).toThrow()
    expect(() => assertAgentName("../../etc")).toThrow()
    expect(() => assertAgentName("")).toThrow()
    expect(() => assertAgentName("foo/bar")).toThrow()
    expect(() => assertAgentName("foo.md")).toThrow()
    expect(() => assertAgentName("foo bar")).toThrow()
    expect(() => assertAgentName(".")).toThrow()
    expect(() => assertAgentName("..")).toThrow()
  })

  it("错误信息含非法 name 便于定位", () => {
    expect(() => assertAgentName("../evil")).toThrow(/\.\.\/evil/)
  })
})

describe("listAgentFiles：agent|agents 两目录合并列出", () => {
  it("两个目录都不存在返回空数组，不报错", async () => {
    const home = makeTempConfigHome()
    expect(await listAgentFiles(home)).toEqual([])
  })

  it("只扫 .md 文件：非 .md 文件与子目录不收录", async () => {
    const home = makeTempConfigHome()
    writeAgentFixture(home, "agents", "alpha", "---\nmode: all\n---\n正文\n")
    // 非 .md 文件不收录
    writeFileSync(nodePath.join(home, "agents", "notes.txt"), "x", "utf8")
    writeFileSync(nodePath.join(home, "agents", "meta.json"), "{}", "utf8")
    // 名字像 .md 的子目录也不收录（isFile 过滤）
    mkdirSync(nodePath.join(home, "agents", "fake.md"), { recursive: true })
    const list = await listAgentFiles(home)
    expect(list.map((e) => e.name)).toEqual(["alpha"])
  })

  it("复数 agents/ 目录的文件列出，path 指向 agents/ 下", async () => {
    const home = makeTempConfigHome()
    writeAgentFixture(home, "agents", "alpha", "---\nmode: all\n---\n")
    const list = await listAgentFiles(home)
    expect(list).toHaveLength(1)
    expect(list[0].name).toBe("alpha")
    expect(list[0].path).toBe(nodePath.join(home, "agents", "alpha.md"))
  })

  it("单数 agent/ 目录的文件也列出（兼容旧目录名），path 指向 agent/ 下", async () => {
    const home = makeTempConfigHome()
    writeAgentFixture(home, "agent", "legacy", "---\nmode: all\n---\n")
    const list = await listAgentFiles(home)
    expect(list).toHaveLength(1)
    expect(list[0].name).toBe("legacy")
    expect(list[0].path).toBe(nodePath.join(home, "agent", "legacy.md"))
  })

  it("两个目录的文件合并列出，按 name 排序", async () => {
    const home = makeTempConfigHome()
    writeAgentFixture(home, "agents", "zulu", "---\n")
    writeAgentFixture(home, "agent", "alpha", "---\n")
    const list = await listAgentFiles(home)
    expect(list.map((e) => e.name)).toEqual(["alpha", "zulu"])
    expect(list.map((e) => nodePath.basename(nodePath.dirname(e.path)))).toEqual(["agent", "agents"])
  })

  it("同名文件两目录都存在时去重，取复数 agents/ 的那份", async () => {
    const home = makeTempConfigHome()
    writeAgentFixture(home, "agents", "dup", "复数目录版本")
    writeAgentFixture(home, "agent", "dup", "单数目录版本")
    const list = await listAgentFiles(home)
    expect(list).toHaveLength(1)
    expect(list[0].name).toBe("dup")
    expect(list[0].path).toBe(nodePath.join(home, "agents", "dup.md"))
  })

  it("条目解析 frontmatter 三标量：双引号解包与转义还原、空值归一化 undefined、非目标字段不干扰", async () => {
    const home = makeTempConfigHome()
    // 多行 description 走 YAML 双引号标量转义（\n 物理单行），parseFrontmatter 解包还原
    writeAgentFixture(
      home,
      "agents",
      "skill_creator",
      [
        "---",
        'description: "架构师：负责评估项目当前架构，输出设计文档\\n第二行描述"',
        "mode: primary",
        'model: "auto"',
        "tools: [read, write]",
        "---",
        "",
        "正文",
      ].join("\n"),
    )
    // mode 值为空（YAML 空值）应归一化为 undefined
    writeAgentFixture(home, "agents", "no-mode", "---\ndescription: 测试员：负责验证把关\nmode:\n---\n正文")
    const list = await listAgentFiles(home)
    expect(list).toHaveLength(2)
    const creator = list.find((e) => e.name === "skill_creator")
    expect(creator).toBeDefined()
    expect(creator!.description).toBe("架构师：负责评估项目当前架构，输出设计文档\n第二行描述")
    expect(creator!.mode).toBe("primary")
    expect(creator!.model).toBe("auto")
    // tools 是非目标字段，不进条目
    expect("tools" in creator!).toBe(false)
    const noMode = list.find((e) => e.name === "no-mode")
    expect(noMode!.description).toBe("测试员：负责验证把关")
    expect(noMode!.mode).toBeUndefined()
  })

  it("frontmatter 缺 mode/model 字段时条目上不产生对应键（opencode RPC 编码器拒绝 undefined 值，显式赋 undefined 会导致 agents.list.files 500）", async () => {
    const home = makeTempConfigHome()
    // 缺 model：真机 penetration_test.md 就是这个形态（description + mode，无 model）
    writeAgentFixture(home, "agents", "pen-like", "---\ndescription: 测试工程师：负责验证把关\nmode: all\n---\n正文")
    // 缺 mode：只有 description + model
    writeAgentFixture(home, "agents", "no-mode-field", "---\ndescription: 岗位：只有 model\nmodel: auto\n---\n正文")
    // mode 值为空串（YAML 空值）→ 不加键
    writeAgentFixture(home, "agents", "empty-mode", '---\ndescription: 岗位：空 mode\nmode: ""\n---\n正文')
    // model 值为空串（YAML 空值）→ 不加键
    writeAgentFixture(home, "agents", "empty-model", '---\ndescription: 岗位：空 model\nmodel: ""\n---\n正文')
    const list = await listAgentFiles(home)
    expect(list).toHaveLength(4)
    const byName = new Map(list.map((e) => [e.name, e]))
    // 缺 model：无 model 键，mode 正常
    const penLike = byName.get("pen-like")!
    expect("model" in penLike).toBe(false)
    expect(penLike.mode).toBe("all")
    // 缺 mode：无 mode 键，model 正常
    const noModeField = byName.get("no-mode-field")!
    expect("mode" in noModeField).toBe(false)
    expect(noModeField.model).toBe("auto")
    // 空串同样不加键
    expect("mode" in byName.get("empty-mode")!).toBe(false)
    expect("model" in byName.get("empty-model")!).toBe(false)
    // 决定性断言：JSON 往返后键集合不变——RPC 序列化等价于 JSON.stringify，
    // 若条目含 undefined 值的键，stringify 会静默丢键，键集合对比即暴露
    for (const entry of list) {
      const roundTrip = JSON.parse(JSON.stringify(entry)) as Record<string, unknown>
      expect(Object.keys(roundTrip).sort()).toEqual(Object.keys(entry).sort())
    }
  })

  it("坏 frontmatter 文件也返回条目：description 空串、无 mode/model 键，不抛错（列表接口对坏文件健壮）", async () => {
    const home = makeTempConfigHome()
    // 场景：frontmatter 块未闭合（服务端拒载的坏文件之一），列表必须照常返回该条目
    writeAgentFixture(home, "agents", "broken-agent", "---\ndescription: 岗位名：缺少闭合线\nmode: all\n正文但没有结束的 ---")
    // 场景：有 frontmatter 块但缺 description/model 字段（mode 正常）
    writeAgentFixture(home, "agents", "no-fields", "---\nmode: all\n---\n正文")
    const list = await listAgentFiles(home)
    expect(list.map((e) => e.name)).toEqual(["broken-agent", "no-fields"])
    const broken = list[0]
    expect(broken.description).toBe("")
    // 解析失败走回落分支：无 mode/model 键（该文件原文含 mode: all，但坏文件不透传任何字段）
    expect("mode" in broken).toBe(false)
    expect("model" in broken).toBe(false)
    const noFields = list[1]
    expect(noFields.description).toBe("")
    expect(noFields.mode).toBe("all")
    expect("model" in noFields).toBe(false)
  })
})

describe("readAgentFile：读 agent 文件（两目录兼容）", () => {
  it("读复数 agents/ 下的文件", async () => {
    const home = makeTempConfigHome()
    writeAgentFixture(home, "agents", "alpha", "# alpha 定义\n")
    const res = await readAgentFile(home, "alpha")
    expect(res).toEqual({ exists: true, text: "# alpha 定义\n" })
  })

  it("复数目录没有时回落读单数 agent/ 目录", async () => {
    const home = makeTempConfigHome()
    writeAgentFixture(home, "agent", "legacy", "# 旧目录文件\n")
    const res = await readAgentFile(home, "legacy")
    expect(res).toEqual({ exists: true, text: "# 旧目录文件\n" })
  })

  it("不存在返回 { exists: false, text: \"\" }，不报错", async () => {
    const home = makeTempConfigHome()
    expect(await readAgentFile(home, "ghost")).toEqual({ exists: false, text: "" })
  })

  it("name 非法时拒绝（防穿越）", async () => {
    const home = makeTempConfigHome()
    await expect(readAgentFile(home, "../evil")).rejects.toThrow()
    await expect(readAgentFile(home, "../../etc/passwd")).rejects.toThrow()
  })
})

describe("writeAgentFile：写 agent 文件（写读一致 + 原位覆盖）", () => {
  it("新文件落在复数 agents/ 目录，读回一致，list 出现", async () => {
    const home = makeTempConfigHome()
    await writeAgentFile(home, "reviewer-test", "---\nmode: all\n---\n正文\n")
    // 落盘位置：agents/（复数）
    expect(existsSync(nodePath.join(home, "agents", "reviewer-test.md"))).toBe(true)
    const res = await readAgentFile(home, "reviewer-test")
    expect(res).toEqual({ exists: true, text: "---\nmode: all\n---\n正文\n" })
    const list = await listAgentFiles(home)
    expect(list.map((e) => e.name)).toEqual(["reviewer-test"])
  })

  it("已存在于单数 agent/ 的文件原位覆盖（不产生两份）", async () => {
    const home = makeTempConfigHome()
    writeAgentFixture(home, "agent", "legacy", "旧内容")
    await writeAgentFile(home, "legacy", "新内容")
    // 单数目录下被覆盖，复数目录没有产生新文件
    expect(readFileSync(nodePath.join(home, "agent", "legacy.md"), "utf8")).toBe("新内容")
    expect(existsSync(nodePath.join(home, "agents", "legacy.md"))).toBe(false)
  })

  it("已存在于复数 agents/ 的文件覆盖写", async () => {
    const home = makeTempConfigHome()
    await writeAgentFile(home, "alpha", "第一版")
    await writeAgentFile(home, "alpha", "第二版")
    const res = await readAgentFile(home, "alpha")
    expect(res.text).toBe("第二版")
  })

  it("name 非法时拒绝且不落盘", async () => {
    const home = makeTempConfigHome()
    await expect(writeAgentFile(home, "../evil", "x")).rejects.toThrow()
    await expect(writeAgentFile(home, "../../evil", "x")).rejects.toThrow()
    // 越界文件未被创建
    expect(existsSync(nodePath.join(home, "evil"))).toBe(false)
    expect(existsSync(nodePath.resolve(home, "../../evil"))).toBe(false)
  })
})

describe("removeAgentFile：删 agent 文件（幂等 + 两目录清理）", () => {
  it("删除复数 agents/ 下的文件后 list 不再见", async () => {
    const home = makeTempConfigHome()
    await writeAgentFile(home, "alpha", "x")
    await removeAgentFile(home, "alpha")
    expect(await listAgentFiles(home)).toEqual([])
    expect(await readAgentFile(home, "alpha")).toEqual({ exists: false, text: "" })
  })

  it("删除单数 agent/ 下的文件也生效", async () => {
    const home = makeTempConfigHome()
    writeAgentFixture(home, "agent", "legacy", "旧")
    await removeAgentFile(home, "legacy")
    expect(existsSync(nodePath.join(home, "agent", "legacy.md"))).toBe(false)
  })

  it("两目录同名文件都存在时一并删除", async () => {
    const home = makeTempConfigHome()
    writeAgentFixture(home, "agents", "dup", "复数")
    writeAgentFixture(home, "agent", "dup", "单数")
    await removeAgentFile(home, "dup")
    expect(existsSync(nodePath.join(home, "agents", "dup.md"))).toBe(false)
    expect(existsSync(nodePath.join(home, "agent", "dup.md"))).toBe(false)
  })

  it("目标不存在时幂等成功", async () => {
    const home = makeTempConfigHome()
    await expect(removeAgentFile(home, "ghost")).resolves.toEqual({ ok: true })
  })

  it("name 非法时拒绝", async () => {
    const home = makeTempConfigHome()
    await expect(removeAgentFile(home, "../../evil")).rejects.toThrow()
  })
})

describe("handlers 接线：agents.*", () => {
  it("agents.write → agents.list.files → agents.read → agents.remove 全链路经 createHandlers", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const write = handlers["agents.write"] as (input: { name: string; text: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["agents.write"]>) => Promise<{ ok: boolean }>
    const list = handlers["agents.list.files"] as (input: Record<string, never>, ctx: RpcCallContext<(typeof Amui)["methods"]["agents.list.files"]>) => Promise<{ name: string; path: string }[]>
    const read = handlers["agents.read"] as (input: { name: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["agents.read"]>) => Promise<{ exists: boolean; text: string }>
    const remove = handlers["agents.remove"] as (input: { name: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["agents.remove"]>) => Promise<{ ok: boolean }>
    await write({ name: "reviewer-test", text: "---\nmode: all\n---\n定义\n" }, makeCallContext("agents.write"))
    const items = await list({}, makeCallContext("agents.list.files"))
    expect(items.map((e) => e.name)).toEqual(["reviewer-test"])
    const one = await read({ name: "reviewer-test" }, makeCallContext("agents.read"))
    expect(one).toEqual({ exists: true, text: "---\nmode: all\n---\n定义\n" })
    await remove({ name: "reviewer-test" }, makeCallContext("agents.remove"))
    expect(await list({}, makeCallContext("agents.list.files"))).toEqual([])
  })

  it("agents.write 非法 name 经 handler 抛错（防穿越门在插件侧）", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const write = handlers["agents.write"] as unknown as (input: Record<string, unknown>, ctx: RpcCallContext<(typeof Amui)["methods"]["agents.write"]>) => Promise<unknown>
    await expect(write({ name: "../evil", text: "x" }, makeCallContext("agents.write"))).rejects.toThrow()
    await expect(write({ name: "../../etc", text: "x" }, makeCallContext("agents.write"))).rejects.toThrow()
  })

  it("RPC 契约入参校验：缺 name / 缺 text 拒绝；agents.list.files 出参过 arrayShape", async () => {
    const writeIn = Amui.methods["agents.write"].input["~standard"]
    expect((await writeIn.validate({ name: "a" })).issues).toBeDefined()
    expect((await writeIn.validate({ text: "x" })).issues).toBeDefined()
    expect((await writeIn.validate({ name: "a", text: "x" })).issues).toBeUndefined()

    const readIn = Amui.methods["agents.read"].input["~standard"]
    expect((await readIn.validate({})).issues).toBeDefined()

    const listSchema = Amui.methods["agents.list.files"].output["~standard"]
    const good = await listSchema.validate([{ name: "alpha", path: "/tmp/agents/alpha.md", description: "" }])
    expect(good.issues).toBeUndefined()
    const bad = await listSchema.validate([{ name: "alpha", description: "" }])
    expect(bad.issues).toBeDefined()
  })
})
