import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import {
  DirectoryConfigError,
  buildDirectoryReadResult,
  defaultDirectories,
  directoriesFilePath,
  readDirectoryConfig,
  resolveDocRoots,
  resolveProjectDocsRoots,
  writeDirectoryConfig,
} from "../src/services/directories.ts"

/** 每个用例独立临时目录，结束后清理 */
const tempDirs: string[] = []
function makeTempDir(name: string): string {
  const dir = mkdtempSync(nodePath.join(nodeOs.tmpdir(), `amui-dirs-${name}-`))
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 造一套四个合法目录的配置输入（临时目录内） */
function makeValidInput(): { api: string; projectDoc: string; apollo: string; project: string } {
  const root = makeTempDir("valid")
  const input = {
    api: nodePath.join(root, "api_doc"),
    projectDoc: nodePath.join(root, "project_doc"),
    apollo: nodePath.join(root, "apollo_config"),
    project: nodePath.join(root, "WorkStation"),
  }
  for (const dir of Object.values(input)) mkdirSync(dir, { recursive: true })
  return input
}

/** 捕获异步调用抛出的错误（要断言 code 与 message，不能用 rejects.toThrow） */
async function captureError(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error("期望抛错，实际成功返回")
}

/** 记录 ctx.error 调用的假上下文 */
function makeRecordingContext(): {
  context: RpcCallContext<(typeof Amui)["methods"]["directories.write"]>
  calls: unknown[][]
} {
  const calls: unknown[][] = []
  const context = {
    signal: new AbortController().signal,
    error: (...args: unknown[]) => {
      calls.push(args)
      return new Error("ReturnedRpcError 标记")
    },
  } as unknown as RpcCallContext<(typeof Amui)["methods"]["directories.write"]>
  return { context, calls }
}

describe("defaultDirectories：默认路径锚定当前用户主目录", () => {
  it("四个键分别是 Documents/Project 下三根与 Desktop/WorkStation", () => {
    const home = nodeOs.homedir()
    expect(defaultDirectories()).toEqual({
      api: nodePath.join(home, "Documents", "Project", "api_doc"),
      projectDoc: nodePath.join(home, "Documents", "Project", "project_doc"),
      apollo: nodePath.join(home, "Documents", "Project", "apollo_config"),
      project: nodePath.join(home, "Desktop", "WorkStation"),
    })
  })
})

describe("readDirectoryConfig：文件缺失/损坏/非法字段回退默认", () => {
  it("文件缺失返回默认值", () => {
    const configHome = makeTempDir("missing")
    expect(readDirectoryConfig(configHome)).toEqual(defaultDirectories())
  })

  it("JSON 损坏或非对象返回默认值", () => {
    const configHome = makeTempDir("broken")
    mkdirSync(nodePath.dirname(directoriesFilePath(configHome)), { recursive: true })
    writeFileSync(directoriesFilePath(configHome), "{not json", "utf8")
    expect(readDirectoryConfig(configHome)).toEqual(defaultDirectories())
    writeFileSync(directoriesFilePath(configHome), "[1,2,3]", "utf8")
    expect(readDirectoryConfig(configHome)).toEqual(defaultDirectories())
  })

  it("合法字段生效、非法字段回退默认", () => {
    const configHome = makeTempDir("partial")
    const custom = makeTempDir("custom-api")
    mkdirSync(nodePath.dirname(directoriesFilePath(configHome)), { recursive: true })
    writeFileSync(
      directoriesFilePath(configHome),
      JSON.stringify({
        version: 1,
        api: custom,
        projectDoc: "relative/path",
        apollo: "/tmp/../evil",
        project: 123,
      }),
      "utf8",
    )
    const cfg = readDirectoryConfig(configHome)
    expect(cfg.api).toBe(custom)
    expect(cfg.projectDoc).toBe(defaultDirectories().projectDoc)
    expect(cfg.apollo).toBe(defaultDirectories().apollo)
    expect(cfg.project).toBe(defaultDirectories().project)
  })

  it("~/ 开头路径展开为 home 绝对路径", () => {
    const configHome = makeTempDir("tilde")
    mkdirSync(nodePath.dirname(directoriesFilePath(configHome)), { recursive: true })
    writeFileSync(directoriesFilePath(configHome), JSON.stringify({ version: 1, api: "~/my-api-doc" }), "utf8")
    expect(readDirectoryConfig(configHome).api).toBe(nodePath.join(nodeOs.homedir(), "my-api-doc"))
  })
})

describe("writeDirectoryConfig：校验与落盘", () => {
  it("四个合法目录写入配置文件，内容为规范 JSON", async () => {
    const configHome = makeTempDir("write-ok")
    const input = makeValidInput()
    const res = await writeDirectoryConfig(configHome, input)
    expect(res).toEqual({ ok: true })
    const raw = readFileSync(directoriesFilePath(configHome), "utf8")
    expect(JSON.parse(raw)).toEqual({ version: 1, ...input })
    expect(raw.endsWith("\n")).toBe(true)
    expect(readDirectoryConfig(configHome)).toEqual(input)
  })

  it("空串表示恢复默认，该键不写入文件", async () => {
    const configHome = makeTempDir("reset-default")
    const input = makeValidInput()
    await writeDirectoryConfig(configHome, { ...input, api: "" })
    const parsed = JSON.parse(readFileSync(directoriesFilePath(configHome), "utf8")) as Record<string, unknown>
    expect(parsed.api).toBeUndefined()
    expect(readDirectoryConfig(configHome).api).toBe(defaultDirectories().api)
  })

  it("相对路径拒绝：DirectoryConfigError code=directory_invalid", async () => {
    const configHome = makeTempDir("relative")
    const input = makeValidInput()
    const error = await captureError(writeDirectoryConfig(configHome, { ...input, api: "Documents/api_doc" }))
    expect(error).toBeInstanceOf(DirectoryConfigError)
    expect((error as DirectoryConfigError).code).toBe("directory_invalid")
    expect((error as DirectoryConfigError).message).toContain("必须是绝对路径或以 ~/ 开头")
    expect(existsSync(directoriesFilePath(configHome))).toBe(false)
  })

  it("目录不存在或不是目录拒绝，且不写盘", async () => {
    const configHome = makeTempDir("not-exist")
    const input = makeValidInput()
    const missing = nodePath.join(makeTempDir("missing-target"), "no-such-dir")
    const error1 = await captureError(writeDirectoryConfig(configHome, { ...input, project: missing }))
    expect((error1 as DirectoryConfigError).message).toContain("目录不存在")
    const fileTarget = nodePath.join(makeTempDir("file-target"), "plain.txt")
    writeFileSync(fileTarget, "x", "utf8")
    const error2 = await captureError(writeDirectoryConfig(configHome, { ...input, apollo: fileTarget }))
    expect((error2 as DirectoryConfigError).message).toContain("不是目录")
    expect(existsSync(directoriesFilePath(configHome))).toBe(false)
  })

  it("含 .. 段拒绝", async () => {
    const configHome = makeTempDir("dotdot")
    const input = makeValidInput()
    const error = await captureError(
      writeDirectoryConfig(configHome, { ...input, projectDoc: `${input.projectDoc}/../evil` }),
    )
    expect((error as DirectoryConfigError).message).toContain("拒绝路径穿越")
  })

  it("超长路径拒绝", async () => {
    const configHome = makeTempDir("toolong")
    const input = makeValidInput()
    const error = await captureError(
      writeDirectoryConfig(configHome, { ...input, api: "/" + "a".repeat(4100) }),
    )
    expect((error as DirectoryConfigError).message).toContain("路径过长")
  })

  it("与默认路径相同的值不写入文件", async () => {
    const configHome = makeTempDir("write-default")
    const defaults = defaultDirectories()
    // 默认目录在测试机存在与否不影响：不存在会先抛「目录不存在」——只挑存在的默认目录测
    const existingKey = (Object.keys(defaults) as Array<keyof typeof defaults>).find((k) => {
      try {
        return statSync(defaults[k]).isDirectory()
      } catch {
        return false
      }
    })
    if (!existingKey) return
    const input = makeValidInput()
    const payload = { ...input, [existingKey]: defaults[existingKey] }
    await writeDirectoryConfig(configHome, payload)
    const parsed = JSON.parse(readFileSync(directoriesFilePath(configHome), "utf8")) as Record<string, unknown>
    expect(parsed[existingKey]).toBeUndefined()
  })

  it("~/ 路径展开后落盘为绝对路径", async () => {
    const configHome = makeTempDir("write-tilde")
    const input = makeValidInput()
    // ~/.config/opencode 在当前插件运行环境一定存在，用它验证 ~ 展开
    const realDir = nodePath.join(nodeOs.homedir(), ".config", "opencode")
    const res = await writeDirectoryConfig(configHome, { ...input, api: "~/.config/opencode" })
    expect(res.ok).toBe(true)
    const parsed = JSON.parse(readFileSync(directoriesFilePath(configHome), "utf8")) as Record<string, unknown>
    expect(parsed.api).toBe(realDir)
  })
})

describe("resolveDocRoots / resolveProjectDocsRoots：配置覆盖默认根", () => {
  it("注入优先，不读配置文件", () => {
    const configHome = makeTempDir("injected")
    const injected = [{ id: "httpfile", label: "接口文档", root: "/tmp/injected", includes: [] }]
    expect(resolveDocRoots(configHome, injected)).toBe(injected)
  })

  it("未注入时 httpfile/apollo/project 用配置值，global 固定 configHome", async () => {
    const configHome = makeTempDir("resolve-docs")
    const input = makeValidInput()
    await writeDirectoryConfig(configHome, input)
    const roots = resolveDocRoots(configHome)
    const byId = Object.fromEntries(roots.map((r) => [r.id, r]))
    expect(byId.httpfile.root).toBe(input.api)
    expect(byId.apollo.root).toBe(input.apollo)
    expect(byId.project.root).toBe(input.project)
    expect(byId.global.root).toBe(nodePath.join(nodeOs.homedir(), ".config", "opencode"))
    // 白名单字段保留默认
    expect(byId.httpfile.includes).toEqual([{ entry: ".", extensions: [".http", ".md"] }])
  })

  it("resolveProjectDocsRoots 返回配置后的三个根", async () => {
    const configHome = makeTempDir("resolve-pd")
    const input = makeValidInput()
    await writeDirectoryConfig(configHome, input)
    expect(resolveProjectDocsRoots(configHome)).toEqual({
      api: input.api,
      projectDoc: input.projectDoc,
      apollo: input.apollo,
    })
  })
})

describe("buildDirectoryReadResult：展示项顺序与只读标记", () => {
  it("返回 6 项，前 4 项可编辑、后 2 项只读，exists 反映实际目录", async () => {
    const configHome = makeTempDir("read-result")
    const input = makeValidInput()
    await writeDirectoryConfig(configHome, input)
    const memoryPath = nodePath.join(configHome, "memory.json")
    writeFileSync(memoryPath, "{}", "utf8")
    const res = buildDirectoryReadResult(configHome, memoryPath)
    expect(res.home).toBe(nodeOs.homedir())
    expect(res.configPath).toBe(directoriesFilePath(configHome))
    expect(res.items.map((i) => i.key)).toEqual(["api", "projectDoc", "apollo", "project", "global", "memory"])
    expect(res.items.map((i) => i.editable)).toEqual([true, true, true, true, false, false])
    expect(res.items.slice(0, 4).every((i) => i.exists)).toBe(true)
    expect(res.items[4].path).toBe(configHome)
    expect(res.items[5].path).toBe(memoryPath)
    expect(res.items[5].exists).toBe(true)
    expect(res.items[0].defaultPath).toBe(defaultDirectories().api)
  })
})

describe("handlers：配置保存后 docs.tree / workspace.projects / projectDocs.tree 立即生效", () => {
  it("连续两次写配置，三次 RPC 各自立即使用新根", async () => {
    const configHome = makeTempDir("handler-home")
    const first = makeValidInput()
    const second = makeValidInput()
    // 项目根下建两个 git 项目
    mkdirSync(nodePath.join(first.project, "alpha", ".git"), { recursive: true })
    mkdirSync(nodePath.join(second.project, "beta", ".git"), { recursive: true })
    // 接口文档根下建项目目录与文件
    mkdirSync(nodePath.join(first.api, "demo"), { recursive: true })
    writeFileSync(nodePath.join(first.api, "demo", "a.http"), "GET /", "utf8")
    const handlers = createHandlers({ configHome })
    const docsTree = handlers["docs.tree"] as unknown as (
      input: Record<string, never>,
      ctx: unknown,
    ) => Promise<{ groups: Array<{ rootId: string; children?: unknown[] }> }>
    const workspaceProjects = handlers["workspace.projects"] as unknown as (
      input: Record<string, never>,
      ctx: unknown,
    ) => Promise<{ projects: Array<{ name: string }> }>
    const projectDocsTree = handlers["projectDocs.tree"] as unknown as (
      input: { directory: string },
      ctx: unknown,
    ) => Promise<{ api: { root: string; groups: Array<{ exists: boolean; entries: unknown[] }> } }>
    const ctx = { signal: new AbortController().signal }

    await writeDirectoryConfig(configHome, first)
    const tree1 = await docsTree({}, ctx)
    const httpGroup1 = tree1.groups.find((g) => g.rootId === "httpfile")
    expect(httpGroup1?.children?.length).toBe(1)
    expect((await workspaceProjects({}, ctx)).projects.map((p) => p.name)).toEqual(["alpha"])
    const pd1 = await projectDocsTree({ directory: "/tmp/demo" }, ctx)
    expect(pd1.api.root).toBe(first.api)
    expect(pd1.api.groups[0].exists).toBe(true)
    expect(pd1.api.groups[0].entries.length).toBe(1)

    await writeDirectoryConfig(configHome, second)
    const tree2 = await docsTree({}, ctx)
    const httpGroup2 = tree2.groups.find((g) => g.rootId === "httpfile")
    // 第二个接口根为空：无白名单内容时分组可能不产出或 children 为空
    expect(httpGroup2?.children?.length ?? 0).toBe(0)
    expect((await workspaceProjects({}, ctx)).projects.map((p) => p.name)).toEqual(["beta"])
    const pd2 = await projectDocsTree({ directory: "/tmp/demo" }, ctx)
    expect(pd2.api.root).toBe(second.api)
    expect(pd2.api.groups[0].exists).toBe(false)
  })

  it("directories.write 校验失败经 ctx.error 透传 directory_invalid 中文消息", async () => {
    const configHome = makeTempDir("handler-error")
    const handlers = createHandlers({ configHome })
    const write = handlers["directories.write"] as unknown as (
      input: { api: string; projectDoc: string; apollo: string; project: string },
      ctx: RpcCallContext<(typeof Amui)["methods"]["directories.write"]>,
    ) => Promise<unknown>
    const { context, calls } = makeRecordingContext()
    await expect(
      write({ api: "relative/api", projectDoc: "", apollo: "", project: "" }, context),
    ).rejects.toThrow("ReturnedRpcError 标记")
    expect(calls).toHaveLength(1)
    expect(calls[0][0]).toBe("directory_invalid")
    expect(String(calls[0][1])).toContain("必须是绝对路径或以 ~/ 开头")
  })

  it("directories.read 经 handler 返回配置项与只读项", async () => {
    const configHome = makeTempDir("handler-read")
    const input = makeValidInput()
    await writeDirectoryConfig(configHome, input)
    const handlers = createHandlers({ configHome })
    const read = handlers["directories.read"] as unknown as (
      input: Record<string, never>,
      ctx: unknown,
    ) => Promise<{ items: Array<{ key: string; path: string }> }>
    const res = await read({}, { signal: new AbortController().signal })
    expect(res.items).toHaveLength(6)
    expect(res.items.find((i) => i.key === "api")?.path).toBe(input.api)
  })
})
