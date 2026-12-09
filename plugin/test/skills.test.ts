import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import {
  assertSkillId,
  importSkillFile,
  listSkills,
  parseFrontmatter,
  removeSkill,
  upsertSkill,
} from "../src/services/skills.ts"

/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempConfigHome(): string {
  const dir = nodePath.join(tmpdir(), `amui-skills-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 在 configHome/skills/<id>/SKILL.md 手工落一个技能文件（测试夹具） */
function writeSkillFixture(home: string, id: string, fileText: string): void {
  const dir = nodePath.join(home, "skills", id)
  mkdirSync(dir, { recursive: true })
  writeFileSync(nodePath.join(dir, "SKILL.md"), fileText, "utf8")
}

/** 构造 RPC 调用上下文：skills 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(
  method: "skills.list" | "skills.upsert" | "skills.remove" | "skills.importFile",
): RpcCallContext<(typeof Amui)["methods"]["skills.list"]> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error(`${method} 方法不会走到 error 工厂`)
    },
  } as unknown as RpcCallContext<(typeof Amui)["methods"]["skills.list"]>
}

describe("parseFrontmatter：--- 块内 key: value 简单解析", () => {
  it("解析 name/description 基本字段", () => {
    const text = "---\nname: my-skill\ndescription: 我的技能描述\n---\n\n正文内容\n"
    const got = parseFrontmatter(text)
    expect(got.frontmatter.name).toBe("my-skill")
    expect(got.frontmatter.description).toBe("我的技能描述")
    expect(got.body).toBe("正文内容\n")
  })

  it("无 frontmatter 时返回空对象且 body 为全文", () => {
    const got = parseFrontmatter("纯正文，没有 frontmatter 块\n")
    expect(got.frontmatter).toEqual({})
    expect(got.body).toBe("纯正文，没有 frontmatter 块\n")
  })

  it("列表值与含冒号值原样保留为字符串（YAGNI，不解析 YAML 结构）", () => {
    const text = "---\ntags: [a, b, c]\nusage: key: value 形态\n---\n正文"
    const got = parseFrontmatter(text)
    expect(got.frontmatter.tags).toBe("[a, b, c]")
    expect(got.frontmatter.usage).toBe("key: value 形态")
  })

  it("frontmatter 未闭合时按无 frontmatter 处理", () => {
    const got = parseFrontmatter("---\nname: 只有开头没有结束")
    expect(got.frontmatter).toEqual({})
    expect(got.body).toContain("name")
  })

  it("值含换行的双引号形态解回真实换行（与 serializeSkillFile 转义互逆）", () => {
    const got = parseFrontmatter('---\ndescription: "第一行\\n第二行"\n---\n正文')
    expect(got.frontmatter.description).toBe("第一行\n第二行")
  })

  it("整值双引号包裹时解包引号（YAML 引号字符串语义）", () => {
    const got = parseFrontmatter('---\ntitle: "hello world"\n---\n正文')
    expect(got.frontmatter.title).toBe("hello world")
  })

  it("块内无冒号行不静默丢弃：追加到上一个条目的值（近似块标量语义）", () => {
    const got = parseFrontmatter("---\ndescription: 概述\n第二行内容\nname: keep\n---\n正文")
    expect(got.frontmatter.description).toBe("概述\n第二行内容")
    expect(got.frontmatter.name).toBe("keep")
  })
})

describe("assertSkillId：id 白名单正则与防穿越", () => {
  it("合法 id（字母数字下划线连字符）通过", () => {
    expect(() => assertSkillId("my-skill")).not.toThrow()
    expect(() => assertSkillId("hk_otc_db")).not.toThrow()
    expect(() => assertSkillId("Skill1")).not.toThrow()
  })

  it("穿越与非法 id 一律拒绝（../../etc、a/b、含空格、空串、.、..）", () => {
    expect(() => assertSkillId("../../etc")).toThrow()
    expect(() => assertSkillId("a/b")).toThrow()
    expect(() => assertSkillId("has space")).toThrow()
    expect(() => assertSkillId("")).toThrow()
    expect(() => assertSkillId(".")).toThrow()
    expect(() => assertSkillId("..")).toThrow()
  })
})

describe("listSkills", () => {
  it("configHome/skills 目录缺失时返回空数组（不报错）", async () => {
    const home = makeTempConfigHome() // 故意不建 skills 目录
    await expect(listSkills(home)).resolves.toEqual([])
  })

  it("扫描 skills/*/SKILL.md 并解析 frontmatter 的 name/description", async () => {
    const home = makeTempConfigHome()
    writeSkillFixture(
      home,
      "hk-demo",
      "---\nname: hk-demo\ndescription: 演示技能\nversion: 1.0.0\n---\n\n## 用法\n",
    )
    const items = await listSkills(home)
    expect(items).toHaveLength(1)
    expect(items[0].id).toBe("hk-demo")
    expect(items[0].name).toBe("hk-demo")
    expect(items[0].description).toBe("演示技能")
    expect(items[0].path).toBe(nodePath.join(home, "skills", "hk-demo"))
  })

  it("frontmatter 缺 name/description 时回退 id 与空串", async () => {
    const home = makeTempConfigHome()
    writeSkillFixture(home, "bare-skill", "没有 frontmatter 的正文")
    const items = await listSkills(home)
    expect(items).toHaveLength(1)
    expect(items[0].name).toBe("bare-skill")
    expect(items[0].description).toBe("")
  })

  it("无 SKILL.md 的子目录不算技能（跳过）", async () => {
    const home = makeTempConfigHome()
    writeSkillFixture(home, "real", "---\nname: real\n---\n正文")
    mkdirSync(nodePath.join(home, "skills", "empty-dir"), { recursive: true })
    const items = await listSkills(home)
    expect(items.map((s) => s.id)).toEqual(["real"])
  })

  it("enabled 默认 true（主配置 skills 数组是发现路径语义，与启停无关）", async () => {
    const home = makeTempConfigHome()
    writeSkillFixture(home, "any", "---\nname: any\n---\n正文")
    const items = await listSkills(home)
    expect(items[0].enabled).toBe(true)
  })

  it("多个技能按 id 排序输出（稳定顺序）", async () => {
    const home = makeTempConfigHome()
    writeSkillFixture(home, "zeta", "---\nname: zeta\n---\n")
    writeSkillFixture(home, "alpha", "---\nname: alpha\n---\n")
    const items = await listSkills(home)
    expect(items.map((s) => s.id)).toEqual(["alpha", "zeta"])
  })
})

describe("upsertSkill", () => {
  it("目录缺失时自动 mkdir -p 并落盘 SKILL.md", async () => {
    const home = makeTempConfigHome() // 不预先建任何目录
    await upsertSkill(home, "fresh-skill", { name: "fresh-skill", description: "新技能" }, "# 正文")
    const file = nodePath.join(home, "skills", "fresh-skill", "SKILL.md")
    expect(existsSync(file)).toBe(true)
    const text = readFileSync(file, "utf8")
    expect(text).toContain("name: fresh-skill")
    expect(text).toContain("description: 新技能")
    expect(text).toContain("# 正文")
  })

  it("写后经 listSkills 读回（roundtrip：frontmatter 解析还原）", async () => {
    const home = makeTempConfigHome()
    await upsertSkill(home, "round-trip", { name: "round-trip", description: "往返一致" }, "正文甲")
    const items = await listSkills(home)
    expect(items).toHaveLength(1)
    expect(items[0].id).toBe("round-trip")
    expect(items[0].name).toBe("round-trip")
    expect(items[0].description).toBe("往返一致")
  })

  it("重复 upsert 覆盖已有技能（编辑语义）", async () => {
    const home = makeTempConfigHome()
    await upsertSkill(home, "dup", { name: "dup", description: "旧描述" }, "旧正文")
    await upsertSkill(home, "dup", { name: "dup", description: "新描述" }, "新正文")
    const items = await listSkills(home)
    expect(items).toHaveLength(1)
    expect(items[0].description).toBe("新描述")
    expect(readFileSync(nodePath.join(home, "skills", "dup", "SKILL.md"), "utf8")).toContain("新正文")
  })

  it("穿越 id 被拒绝且不落盘（../../etc 必拒）", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    await expect(upsertSkill(home, "../../etc", { name: "x" }, "y")).rejects.toThrow()
    // 逃逸路径上不应出现任何文件
    expect(existsSync(nodePath.join(home, "../etc"))).toBe(false)
    expect(existsSync(nodePath.dirname(nodePath.join(home, "../../etc")) + "/skills")).toBe(false)
  })

  it("frontmatter 非对象或值非字符串时拒绝", async () => {
    const home = makeTempConfigHome()
    await expect(upsertSkill(home, "bad-fm", "不是对象" as unknown as Record<string, string>, "y")).rejects.toThrow("frontmatter")
    await expect(upsertSkill(home, "bad-fm", { n: 123 } as unknown as Record<string, string>, "y")).rejects.toThrow("frontmatter")
  })

  it("多行 description 序列化为单行双引号转义形态（服务端 YAML 可解析）", async () => {
    const home = makeTempConfigHome()
    await upsertSkill(home, "multiline", { name: "multiline", description: "第一行\n第二行" }, "正文")
    const text = readFileSync(nodePath.join(home, "skills", "multiline", "SKILL.md"), "utf8")
    // 物理单行 + 字面 \n 转义：OpenCode 服务端按完整 YAML 解析不会断行
    expect(text).toContain('description: "第一行\\n第二行"')
    // 不允许裸换行把 description 拆成多行
    expect(text.split("\n").filter((line) => line.startsWith("description:"))).toHaveLength(1)
  })

  it("多行 description 写→读往返一致（upsert → listSkills）", async () => {
    const home = makeTempConfigHome()
    const description = "第一行\n第二行\n第三行"
    await upsertSkill(home, "multiline-rt", { name: "multiline-rt", description }, "正文")
    const items = await listSkills(home)
    expect(items[0].description).toBe(description)
  })

  it("值含双引号与反斜杠时转义后往返一致", async () => {
    const home = makeTempConfigHome()
    const value = '含"引号"与\\反斜杠'
    await upsertSkill(home, "escape-rt", { name: "escape-rt", description: value }, "正文")
    const items = await listSkills(home)
    expect(items[0].description).toBe(value)
  })
})

describe("importSkillFile", () => {
  it("完整 SKILL.md 文本原样落盘且 list 能解析 frontmatter", async () => {
    const home = makeTempConfigHome()
    const content = "---\nname: imported\ndescription: 导入的技能\n---\n\n## 导入正文\n"
    await importSkillFile(home, "imported", content)
    expect(readFileSync(nodePath.join(home, "skills", "imported", "SKILL.md"), "utf8")).toBe(content)
    const items = await listSkills(home)
    expect(items[0].name).toBe("imported")
    expect(items[0].description).toBe("导入的技能")
  })

  it("目录缺失时自动 mkdir -p", async () => {
    const home = makeTempConfigHome()
    await importSkillFile(home, "import-fresh", "---\nname: import-fresh\n---\n正文")
    expect(existsSync(nodePath.join(home, "skills", "import-fresh", "SKILL.md"))).toBe(true)
  })

  it("穿越 id 被拒绝", async () => {
    const home = makeTempConfigHome()
    await expect(importSkillFile(home, "../evil", "---\n---\n")).rejects.toThrow()
  })
})

describe("removeSkill", () => {
  it("删除后 list 不再出现该技能，目录被移除", async () => {
    const home = makeTempConfigHome()
    await upsertSkill(home, "to-remove", { name: "to-remove" }, "正文")
    expect((await listSkills(home)).map((s) => s.id)).toEqual(["to-remove"])
    await removeSkill(home, "to-remove")
    expect((await listSkills(home)).map((s) => s.id)).toEqual([])
    expect(existsSync(nodePath.join(home, "skills", "to-remove"))).toBe(false)
  })

  it("删除不存在的技能幂等返回 ok（不报错）", async () => {
    const home = makeTempConfigHome()
    await expect(removeSkill(home, "never-existed")).resolves.toEqual({ ok: true })
  })

  it("穿越 id 被拒绝且不动 configHome 外的目录", async () => {
    const home = makeTempConfigHome()
    mkdirSync(home, { recursive: true })
    await expect(removeSkill(home, "../../etc")).rejects.toThrow()
  })

  it("只删指定技能目录，其他技能不受影响", async () => {
    const home = makeTempConfigHome()
    await upsertSkill(home, "keep", { name: "keep" }, "留下")
    await upsertSkill(home, "drop", { name: "drop" }, "删除")
    await removeSkill(home, "drop")
    expect((await listSkills(home)).map((s) => s.id)).toEqual(["keep"])
  })
})

describe("known-skills 元数据：amui/known-skills.json", () => {
  it("首次 list 无该文件时用内置默认表自动创建", async () => {
    const home = makeTempConfigHome()
    const knownFile = nodePath.join(home, "amui", "known-skills.json")
    expect(existsSync(knownFile)).toBe(false)
    await listSkills(home)
    expect(existsSync(knownFile)).toBe(true)
    const known = JSON.parse(readFileSync(knownFile, "utf8")) as Record<string, { name: string; description: string }>
    // 内置默认表来自旧 openclaw.js KNOWN_SKILLS 迁移，条目非空且形状一致
    const keys = Object.keys(known)
    expect(keys.length).toBeGreaterThan(0)
    expect(known[keys[0]].name).toBeTruthy()
    expect(typeof known[keys[0]].description).toBe("string")
  })

  it("文件已存在时不覆盖（保留用户改动）", async () => {
    const home = makeTempConfigHome()
    const knownFile = nodePath.join(home, "amui", "known-skills.json")
    mkdirSync(nodePath.dirname(knownFile), { recursive: true })
    writeFileSync(knownFile, JSON.stringify({ "user-custom": { name: "user-custom", description: "用户自定义条目", category: "其他" } }), "utf8")
    await listSkills(home)
    const known = JSON.parse(readFileSync(knownFile, "utf8")) as Record<string, unknown>
    expect(Object.keys(known)).toEqual(["user-custom"])
  })

  it("文件损坏时用内置默认表重建（不报错）", async () => {
    const home = makeTempConfigHome()
    const knownFile = nodePath.join(home, "amui", "known-skills.json")
    mkdirSync(nodePath.dirname(knownFile), { recursive: true })
    writeFileSync(knownFile, "这不是 JSON{{{", "utf8")
    await listSkills(home)
    const known = JSON.parse(readFileSync(knownFile, "utf8")) as Record<string, unknown>
    expect(Object.keys(known).length).toBeGreaterThan(0)
  })

  it("文件是合法 JSON 但形状不对（数组）时重建为默认表", async () => {
    const home = makeTempConfigHome()
    const knownFile = nodePath.join(home, "amui", "known-skills.json")
    mkdirSync(nodePath.dirname(knownFile), { recursive: true })
    writeFileSync(knownFile, '["agent-browser"]', "utf8")
    await listSkills(home)
    const known = JSON.parse(readFileSync(knownFile, "utf8")) as Record<string, unknown>
    // 数组被默认表替换（对象形状）
    expect(Array.isArray(known)).toBe(false)
    expect(known["agent-browser"]).toEqual({
      name: "agent-browser",
      description: "浏览器自动化 CLI，用于网页交互、表单填写、截图、数据抓取等",
      category: "自动化",
    })
  })

  it("文件是合法 JSON 字符串（非对象）时同样重建", async () => {
    const home = makeTempConfigHome()
    const knownFile = nodePath.join(home, "amui", "known-skills.json")
    mkdirSync(nodePath.dirname(knownFile), { recursive: true })
    writeFileSync(knownFile, '"只是一个字符串"', "utf8")
    await listSkills(home)
    const known = JSON.parse(readFileSync(knownFile, "utf8")) as Record<string, unknown>
    expect(typeof known).toBe("object")
    expect(Array.isArray(known)).toBe(false)
    expect(Object.keys(known).length).toBeGreaterThan(0)
  })
})

describe("handlers 接线：skills.list / upsert / remove / importFile", () => {
  it("契约校验：skills.upsert 要求 id/body 是 string，skills.importFile 要求 id/content 是 string", () => {
    const upsertSchema = Amui.methods["skills.upsert"].input
    const bad = upsertSchema["~standard"].validate({ frontmatter: {} })
    expect((bad as { issues?: { message: string }[] }).issues?.[0]?.message).toContain("id")
    const ok = upsertSchema["~standard"].validate({ id: "a", frontmatter: {}, body: "b" })
    expect((ok as { value: unknown }).value).toEqual({ id: "a", frontmatter: {}, body: "b" })
    const importSchema = Amui.methods["skills.importFile"].input
    const badImport = importSchema["~standard"].validate({ id: "a" })
    expect((badImport as { issues?: { message: string }[] }).issues?.[0]?.message).toContain("content")
  })

  it("契约校验：skills.remove 要求 id 是 string；skills.list 入参为空对象", () => {
    const removeSchema = Amui.methods["skills.remove"].input
    const bad = removeSchema["~standard"].validate({})
    expect((bad as { issues?: { message: string }[] }).issues?.[0]?.message).toContain("id")
    const listSchema = Amui.methods["skills.list"].input
    expect((listSchema["~standard"].validate({}) as { value: unknown }).value).toEqual({})
  })

  it("全链路：list 空 → upsert → list 可见 → importFile → remove → list 空", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const list = handlers["skills.list"] as (input: Record<string, never>, ctx: RpcCallContext<(typeof Amui)["methods"]["skills.list"]>) => Promise<{ items: { id: string }[]; known: unknown[] }>
    const upsert = handlers["skills.upsert"] as (input: { id: string; frontmatter: Record<string, string>; body: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["skills.list"]>) => Promise<{ ok: boolean }>
    const remove = handlers["skills.remove"] as (input: { id: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["skills.list"]>) => Promise<{ ok: boolean }>
    const importFile = handlers["skills.importFile"] as (input: { id: string; content: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["skills.list"]>) => Promise<{ ok: boolean }>
    const ctx = () => makeCallContext("skills.list")

    // 初始：空 items；known-skills 首次创建
    const first = await list({}, ctx())
    expect(first.items).toEqual([])
    expect(Array.isArray(first.known)).toBe(true)
    expect((first.known as unknown[]).length).toBeGreaterThan(0)

    // upsert 新建
    await upsert({ id: "amui-test", frontmatter: { name: "amui-test", description: "链路测试" }, body: "正文" }, ctx())
    expect((await list({}, ctx())).items.map((s) => s.id)).toEqual(["amui-test"])

    // importFile 导入第二个
    await importFile({ id: "imported", content: "---\nname: imported\ndescription: 导入\n---\n正文" }, ctx())
    expect((await list({}, ctx())).items.map((s) => s.id)).toEqual(["amui-test", "imported"])

    // remove 删除
    await remove({ id: "amui-test" }, ctx())
    await remove({ id: "imported" }, ctx())
    expect((await list({}, ctx())).items).toEqual([])
  })

  it("handlers 层穿越 id 同样被拒绝", async () => {
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const upsert = handlers["skills.upsert"] as (input: { id: string; frontmatter: Record<string, string>; body: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["skills.list"]>) => Promise<unknown>
    const remove = handlers["skills.remove"] as (input: { id: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["skills.list"]>) => Promise<unknown>
    const importFile = handlers["skills.importFile"] as (input: { id: string; content: string }, ctx: RpcCallContext<(typeof Amui)["methods"]["skills.list"]>) => Promise<unknown>
    const ctx = () => makeCallContext("skills.list")
    await expect(upsert({ id: "../../etc", frontmatter: {}, body: "" }, ctx())).rejects.toThrow()
    await expect(remove({ id: "../../etc" }, ctx())).rejects.toThrow()
    await expect(importFile({ id: "../evil", content: "x" }, ctx())).rejects.toThrow()
  })

  it("known 元数据含 null/缺字段条目时防御处理（跳过 null、缺字段回退）", async () => {
    const home = makeTempConfigHome()
    const knownFile = nodePath.join(home, "amui", "known-skills.json")
    mkdirSync(nodePath.dirname(knownFile), { recursive: true })
    // 模拟手动编辑产生的脏条目：null 条目、只有 name 的条目、完整条目
    writeFileSync(
      knownFile,
      JSON.stringify({
        broken: null,
        partial: { name: "partial" },
        ok: { name: "ok", description: "完整条目", category: "开发" },
      }),
      "utf8",
    )
    const handlers = createHandlers({ configHome: home })
    const list = handlers["skills.list"] as (input: Record<string, never>, ctx: RpcCallContext<(typeof Amui)["methods"]["skills.list"]>) => Promise<{ known: { id: string; name: string; description: string; category: string }[] }>
    const res = await list({}, makeCallContext("skills.list"))
    // broken（null）被跳过，不抛 TypeError
    expect(res.known.map((k) => k.id)).toEqual(["partial", "ok"])
    // 缺字段条目回退：description → 空串、category → 其他
    expect(res.known[0]).toEqual({ id: "partial", name: "partial", description: "", category: "其他" })
    expect(res.known[1]).toEqual({ id: "ok", name: "ok", description: "完整条目", category: "开发" })
  })
})
