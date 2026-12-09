import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import {
  listRememberedProjects,
  rememberProject,
  forgetProject,
  resolveProjectConfig,
  readProjectConfig,
  writeProjectConfig,
  listCommands,
  writeCommand,
  removeCommand,
} from "../src/services/projects.ts"

/** 每个用例独立临时目录（真实创建），结束后清理 */
const tempDirs: string[] = []
function makeTempConfigHome(): string {
  const dir = nodePath.join(tmpdir(), `amui-projects-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  mkdirSync(dir, { recursive: true })
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 构造 RPC 调用上下文：projects 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(
  method:
    | "projects.list"
    | "projects.remember"
    | "projects.forget"
    | "projectConfig.read"
    | "projectConfig.write"
    | "commands.list"
    | "commands.write"
    | "commands.remove",
): RpcCallContext<(typeof Amui)["methods"]["projects.list"]> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error(`${method} 方法不会走到 error 工厂`)
    },
  } as unknown as RpcCallContext<(typeof Amui)["methods"]["projects.list"]>
}

/** 建一个真实项目目录（可选带 opencode.json）作为测试夹具 */
function makeProjectDir(withFile?: string, opencodeDirFile?: string): string {
  const dir = nodePath.join(tmpdir(), `amui-proj-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  mkdirSync(dir, { recursive: true })
  if (withFile !== undefined) writeFileSync(nodePath.join(dir, "opencode.json"), withFile, "utf8")
  if (opencodeDirFile !== undefined) {
    mkdirSync(nodePath.join(dir, ".opencode"), { recursive: true })
    writeFileSync(nodePath.join(dir, ".opencode", "opencode.json"), opencodeDirFile, "utf8")
  }
  return dir
}

describe("resolveProjectConfig：项目级配置目标解析（guard 白名单的项目目录版）", () => {
  it("scope=root 解析到 <directory>/opencode.json", () => {
    const dir = makeProjectDir()
    expect(resolveProjectConfig(dir, "root")).toBe(nodePath.join(dir, "opencode.json"))
  })

  it("scope=opencode 解析到 <directory>/.opencode/opencode.json", () => {
    const dir = makeProjectDir()
    expect(resolveProjectConfig(dir, "opencode")).toBe(nodePath.join(dir, ".opencode", "opencode.json"))
  })

  it("非法 scope（字面量之外）拒绝", () => {
    const dir = makeProjectDir()
    expect(() => resolveProjectConfig(dir, "evil")).toThrow(/scope/)
    expect(() => resolveProjectConfig(dir, "")).toThrow(/scope/)
    expect(() => resolveProjectConfig(dir, "root/../evil")).toThrow()
  })

  it("directory 为空串/纯空白拒绝", () => {
    expect(() => resolveProjectConfig("", "root")).toThrow()
    expect(() => resolveProjectConfig("   ", "root")).toThrow()
  })

  it("directory 含 .. 段拒绝（防借 resolve 归一化逃出真实项目根）", () => {
    expect(() => resolveProjectConfig("/tmp/a/../etc", "root")).toThrow()
    expect(() => resolveProjectConfig("/tmp/../../Users", "opencode")).toThrow()
  })

  it("directory 是文件而非目录拒绝", () => {
    const dir = makeTempConfigHome()
    const file = nodePath.join(dir, "i-am-a-file.txt")
    writeFileSync(file, "x", "utf8")
    expect(() => resolveProjectConfig(file, "root")).toThrow(/不是目录/)
  })
})

describe("readProjectConfig：项目级配置读取（目录缺失视为空数据）", () => {
  it("root scope：文件存在时读出原文", async () => {
    const dir = makeProjectDir('{"model":"x"}')
    expect(await readProjectConfig(dir, "root")).toEqual({ exists: true, text: '{"model":"x"}' })
  })

  it("opencode scope：.opencode/opencode.json 存在时读出原文", async () => {
    const dir = makeProjectDir(undefined, '{"m":1}')
    expect(await readProjectConfig(dir, "opencode")).toEqual({ exists: true, text: '{"m":1}' })
  })

  it("文件缺失返回 { exists: false, text: '' }，不报错", async () => {
    const dir = makeProjectDir()
    expect(await readProjectConfig(dir, "root")).toEqual({ exists: false, text: "" })
    expect(await readProjectConfig(dir, "opencode")).toEqual({ exists: false, text: "" })
  })

  it("目录不存在时同样返回 exists: false（空数据语义）", async () => {
    const ghost = nodePath.join(tmpdir(), `amui-ghost-${Date.now()}`)
    expect(await readProjectConfig(ghost, "root")).toEqual({ exists: false, text: "" })
  })

  it("目录路径实际是文件时拒绝（不静默当空数据）", async () => {
    const home = makeTempConfigHome()
    const file = nodePath.join(home, "f.txt")
    writeFileSync(file, "x", "utf8")
    await expect(readProjectConfig(file, "root")).rejects.toThrow(/不是目录/)
  })
})

describe("writeProjectConfig：项目级配置写入（parseJsonc 校验 + 目录存在校验 + mkdir -p）", () => {
  it("root scope：合法 JSON 原子写入", async () => {
    const dir = makeProjectDir()
    await writeProjectConfig(dir, "root", '{"theme":"dark"}')
    expect(readFileSync(nodePath.join(dir, "opencode.json"), "utf8")).toBe('{"theme":"dark"}')
  })

  it("opencode scope：.opencode 目录缺失自动 mkdir -p", async () => {
    const dir = makeProjectDir()
    await writeProjectConfig(dir, "opencode", '{"a":1}')
    expect(readFileSync(nodePath.join(dir, ".opencode", "opencode.json"), "utf8")).toBe('{"a":1}')
  })

  it("非法 JSON（语法错误）拒绝且不落盘（尾逗号属 JSONC 容忍范围，不算非法）", async () => {
    const dir = makeProjectDir('{"keep":true}')
    await expect(writeProjectConfig(dir, "root", "{bad")).rejects.toThrow()
    // 原文件保持不变
    expect(readFileSync(nodePath.join(dir, "opencode.json"), "utf8")).toBe('{"keep":true}')
  })

  it("容忍注释与尾逗号的 JSONC 写入（parseJsonc 同规则）", async () => {
    const dir = makeProjectDir()
    await writeProjectConfig(dir, "root", '{\n  // 注释\n  "a": 1,\n}')
    expect(existsSync(nodePath.join(dir, "opencode.json"))).toBe(true)
  })

  it("项目目录不存在时拒绝写入", async () => {
    const ghost = nodePath.join(tmpdir(), `amui-ghost-${Date.now()}-w`)
    await expect(writeProjectConfig(ghost, "root", "{}")).rejects.toThrow(/不存在/)
  })

  it("覆盖写更新已有文件", async () => {
    const dir = makeProjectDir('{"v":1}')
    await writeProjectConfig(dir, "root", '{"v":2}')
    expect(readFileSync(nodePath.join(dir, "opencode.json"), "utf8")).toBe('{"v":2}')
  })
})

describe("projects 记忆链（projects.json）：remember 去重置顶 / forget 幂等 / list", () => {
  it("记忆文件缺失时 list 返回空数组，不报错", async () => {
    const home = makeTempConfigHome()
    expect(await listRememberedProjects(home)).toEqual([])
  })

  it("remember 新建记忆文件并置顶新条目", async () => {
    const home = makeTempConfigHome()
    await rememberProject(home, "/tmp/a")
    const list = await listRememberedProjects(home)
    expect(list).toHaveLength(1)
    expect(list[0].directory).toBe("/tmp/a")
    expect(typeof list[0].addedAt).toBe("number")
  })

  it("remember 去重：同目录重复记住只留一条且移到最前", async () => {
    const home = makeTempConfigHome()
    await rememberProject(home, "/tmp/a")
    await rememberProject(home, "/tmp/b")
    await rememberProject(home, "/tmp/a")
    const list = await listRememberedProjects(home)
    expect(list.map((e) => e.directory)).toEqual(["/tmp/a", "/tmp/b"])
  })

  it("remember 规范化：尾斜杠与无尾斜杠视为同一目录（存 resolve 后形态）", async () => {
    const home = makeTempConfigHome()
    await rememberProject(home, "/tmp/slash/")
    await rememberProject(home, "/tmp/slash")
    const list = await listRememberedProjects(home)
    expect(list).toHaveLength(1)
    expect(list[0].directory).toBe("/tmp/slash")
  })

  it("forget 与 remember 同一规范化语义：尾斜杠写入可用无尾斜杠删除（对称）", async () => {
    const home = makeTempConfigHome()
    await rememberProject(home, "/tmp/sym/")
    await forgetProject(home, "/tmp/sym")
    expect(await listRememberedProjects(home)).toEqual([])
  })

  it("forget 空 directory 拒绝（与 remember 校验一致）", async () => {
    const home = makeTempConfigHome()
    await expect(forgetProject(home, "")).rejects.toThrow(/directory 不能为空/)
    await expect(forgetProject(home, "   ")).rejects.toThrow()
  })

  it("remember 空 directory 拒绝", async () => {
    const home = makeTempConfigHome()
    await expect(rememberProject(home, "")).rejects.toThrow()
    await expect(rememberProject(home, "   ")).rejects.toThrow()
  })

  it("forget 移除指定目录；目标不存在时幂等成功", async () => {
    const home = makeTempConfigHome()
    await rememberProject(home, "/tmp/a")
    await rememberProject(home, "/tmp/b")
    await forgetProject(home, "/tmp/a")
    expect((await listRememberedProjects(home)).map((e) => e.directory)).toEqual(["/tmp/b"])
    // 幂等：再删不存在的也成功
    await expect(forgetProject(home, "/tmp/never")).resolves.toEqual({ ok: true })
  })

  it("记忆文件损坏（顶层非数组）时拒绝读写，不覆盖用户数据", async () => {
    const home = makeTempConfigHome()
    await mkdirSync(nodePath.join(home, "amui"), { recursive: true })
    const file = nodePath.join(home, "amui", "projects.json")
    writeFileSync(file, '"i-am-not-an-array"', "utf8")
    await expect(listRememberedProjects(home)).rejects.toThrow(/数组/)
    await expect(rememberProject(home, "/tmp/x")).rejects.toThrow(/数组/)
    // 原文件保持不变
    expect(readFileSync(file, "utf8")).toBe('"i-am-not-an-array"')
  })

  it("记忆文件损坏（非法 JSON）时同样拒绝", async () => {
    const home = makeTempConfigHome()
    await mkdirSync(nodePath.join(home, "amui"), { recursive: true })
    writeFileSync(nodePath.join(home, "amui", "projects.json"), "{broken", "utf8")
    await expect(listRememberedProjects(home)).rejects.toThrow()
  })
})

describe("commands：configHome/commands/*.md 命令模板（frontmatter description + 正文 template）", () => {
  it("commands 目录缺失时 list 返回空数组，不报错", async () => {
    const home = makeTempConfigHome()
    expect(await listCommands(home)).toEqual([])
  })

  it("write → list 读回一致（name/description/template）", async () => {
    const home = makeTempConfigHome()
    await writeCommand(home, "amui-task10-test", "测试命令描述", "帮我 $ARGUMENTS")
    const list = await listCommands(home)
    expect(list).toHaveLength(1)
    expect(list[0]).toEqual({ name: "amui-task10-test", description: "测试命令描述", template: "帮我 $ARGUMENTS" })
    // 文件实际形状：frontmatter description + 正文
    const raw = readFileSync(nodePath.join(home, "commands", "amui-task10-test.md"), "utf8")
    expect(raw).toContain("description: 测试命令描述")
    expect(raw).toContain("帮我 $ARGUMENTS")
  })

  it("description 含特殊字符时转义写入且读回一致（互逆）", async () => {
    const home = makeTempConfigHome()
    await writeCommand(home, "quoted", '带"引号"与\\反斜杠', "正文")
    const list = await listCommands(home)
    expect(list[0].description).toBe('带"引号"与\\反斜杠')
  })

  it("覆盖写更新 description 与正文", async () => {
    const home = makeTempConfigHome()
    await writeCommand(home, "dup", "旧描述", "旧正文")
    await writeCommand(home, "dup", "新描述", "新正文")
    const list = await listCommands(home)
    expect(list).toHaveLength(1)
    expect(list[0]).toEqual({ name: "dup", description: "新描述", template: "新正文" })
  })

  it("name 白名单外拒绝（防穿越）", async () => {
    const home = makeTempConfigHome()
    await expect(writeCommand(home, "../evil", "d", "b")).rejects.toThrow()
    await expect(writeCommand(home, "foo/bar", "d", "b")).rejects.toThrow()
    await expect(writeCommand(home, "foo.md", "d", "b")).rejects.toThrow()
    await expect(removeCommand(home, "../../etc/passwd")).rejects.toThrow()
  })

  it("remove 删除目标文件；不存在时幂等成功", async () => {
    const home = makeTempConfigHome()
    await writeCommand(home, "gone", "d", "b")
    await removeCommand(home, "gone")
    expect(await listCommands(home)).toEqual([])
    await expect(removeCommand(home, "gone")).resolves.toEqual({ ok: true })
  })

  it("list 按 name 排序；非 .md 文件与子目录不收录", async () => {
    const home = makeTempConfigHome()
    await writeCommand(home, "zulu", "d", "b")
    await writeCommand(home, "alpha", "d", "b")
    writeFileSync(nodePath.join(home, "commands", "notes.txt"), "x", "utf8")
    mkdirSync(nodePath.join(home, "commands", "fake.md"), { recursive: true })
    const list = await listCommands(home)
    expect(list.map((e) => e.name)).toEqual(["alpha", "zulu"])
  })

  it("无 frontmatter 的既有命令文件照常列出（description 空、正文剥一个尾换行）", async () => {
    const home = makeTempConfigHome()
    mkdirSync(nodePath.join(home, "commands"), { recursive: true })
    writeFileSync(nodePath.join(home, "commands", "plain.md"), "直接正文，没有 frontmatter\n", "utf8")
    const list = await listCommands(home)
    expect(list).toEqual([{ name: "plain", description: "", template: "直接正文，没有 frontmatter" }])
  })
})

describe("RPC handlers 接线：projects/projectConfig/commands 全链路", () => {
  it("projects.list / remember / forget 全链路", async () => {
    const home = makeTempConfigHome()
    const handlers = createHandlers({ configHome: home })
    expect(await handlers["projects.list"]({}, makeCallContext("projects.list"))).toEqual([])
    await handlers["projects.remember"]({ directory: "/tmp/x" }, makeCallContext("projects.remember"))
    await handlers["projects.remember"]({ directory: "/tmp/y" }, makeCallContext("projects.remember"))
    expect((await handlers["projects.list"]({}, makeCallContext("projects.list"))).map((e) => e.directory)).toEqual(["/tmp/y", "/tmp/x"])
    await handlers["projects.forget"]({ directory: "/tmp/x" }, makeCallContext("projects.forget"))
    expect((await handlers["projects.list"]({}, makeCallContext("projects.list"))).map((e) => e.directory)).toEqual(["/tmp/y"])
  })

  it("projectConfig.read/write 全链路（含非法 JSON 拒绝）", async () => {
    const dir = makeProjectDir()
    const handlers = createHandlers({ configHome: makeTempConfigHome() })
    const read1 = await handlers["projectConfig.read"]({ directory: dir, scope: "root" }, makeCallContext("projectConfig.read"))
    expect(read1).toEqual({ exists: false, text: "" })
    await handlers["projectConfig.write"]({ directory: dir, scope: "root", text: '{"ok":1}' }, makeCallContext("projectConfig.write"))
    const read2 = await handlers["projectConfig.read"]({ directory: dir, scope: "root" }, makeCallContext("projectConfig.read"))
    expect(read2).toEqual({ exists: true, text: '{"ok":1}' })
    await expect(
      handlers["projectConfig.write"]({ directory: dir, scope: "root", text: "{bad" }, makeCallContext("projectConfig.write")),
    ).rejects.toThrow()
  })

  it("commands.list/write/remove 全链路", async () => {
    const home = makeTempConfigHome()
    const handlers = createHandlers({ configHome: home })
    expect(await handlers["commands.list"]({}, makeCallContext("commands.list"))).toEqual([])
    await handlers["commands.write"](
      { name: "rpc-verify", description: "RPC 验证", body: "正文 $ARGUMENTS" },
      makeCallContext("commands.write"),
    )
    const list = await handlers["commands.list"]({}, makeCallContext("commands.list"))
    expect(list).toEqual([{ name: "rpc-verify", description: "RPC 验证", template: "正文 $ARGUMENTS" }])
    await handlers["commands.remove"]({ name: "rpc-verify" }, makeCallContext("commands.remove"))
    expect(await handlers["commands.list"]({}, makeCallContext("commands.list"))).toEqual([])
  })

  it("非法 name 经 handler 调用同样拒绝", async () => {
    const home = makeTempConfigHome()
    const handlers = createHandlers({ configHome: home })
    await expect(
      handlers["commands.write"]({ name: "../evil", description: "d", body: "b" }, makeCallContext("commands.write")),
    ).rejects.toThrow()
  })
})
