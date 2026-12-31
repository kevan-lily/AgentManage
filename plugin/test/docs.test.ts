import { existsSync, mkdirSync, rmSync, utimesSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import { DEFAULT_DOC_ROOTS, isDocPath, resolveInAnyRoot, type DocRootSpec } from "../src/services/guard.ts"
import { buildDocTree, listWorkspaceProjects, openDocInEditor, readDocFile } from "../src/services/docs.ts"

/** 每个用例独立临时根目录集合，结束后清理 */
const tempDirs: string[] = []
function makeTempRoot(name: string): string {
  const dir = nodePath.join(tmpdir(), `amui-docs-test-${name}-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  tempDirs.push(dir)
  mkdirSync(dir, { recursive: true })
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 造一组与生产同构的三根夹具：全局配置 / 接口文档 / 项目文档 */
function makeFixtureRoots(): { roots: DocRootSpec[]; globalRoot: string; httpRoot: string; projectRoot: string } {
  const globalRoot = makeTempRoot("global")
  const httpRoot = makeTempRoot("http")
  const projectRoot = makeTempRoot("project")
  const roots: DocRootSpec[] = [
    {
      id: "global",
      label: "全局配置",
      root: globalRoot,
      includes: [
        { entry: "AGENTS.md" },
        { entry: "skills" },
        { entry: "commands" },
        { entry: "agents" },
      ],
    },
    {
      id: "http",
      label: "接口文档",
      root: httpRoot,
      includes: [{ entry: ".", extensions: [".http", ".md"] }],
    },
    {
      id: "project",
      label: "项目文档",
      root: projectRoot,
      includes: [{ entry: ".", extensions: [".md"] }],
      excludes: ["node_modules", ".git", "dist", "target"],
    },
  ]
  return { roots, globalRoot, httpRoot, projectRoot }
}

/** 构造 RPC 调用上下文：docs 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
function makeCallContext(
  method: "docs.tree" | "docs.read",
): RpcCallContext<(typeof Amui)["methods"]["docs.tree"]> {
  return {
    signal: new AbortController().signal,
    error: () => {
      throw new Error(`${method} 方法不会走到 error 工厂`)
    },
  } as unknown as RpcCallContext<(typeof Amui)["methods"]["docs.tree"]>
}

describe("resolveInAnyRoot：任一根内合法，穿越必拒", () => {
  const roots = makeFixtureRoots().roots

  it("各根内合法相对路径解析到根下目标", () => {
    expect(resolveInAnyRoot(roots, "http", "api.http")).toBe(nodePath.resolve(roots[1].root, "api.http"))
    expect(resolveInAnyRoot(roots, "global", "skills/x/SKILL.md")).toBe(
      nodePath.resolve(roots[0].root, "skills/x/SKILL.md"),
    )
  })

  it("路径穿越（..、走出根）抛「路径越界」", () => {
    expect(() => resolveInAnyRoot(roots, "http", "../../evil")).toThrow("路径越界")
    expect(() => resolveInAnyRoot(roots, "http", "a/../../b")).toThrow("路径越界")
    expect(() => resolveInAnyRoot(roots, "http", "")).toThrow("路径越界")
    // ..foo 是合法目录名不能误杀（与单根 resolveIn 同语义）
    expect(() => resolveInAnyRoot(roots, "http", "..foo/bar.md")).not.toThrow()
  })

  it("rootId 不存在时抛错（不回退到任意根）", () => {
    expect(() => resolveInAnyRoot(roots, "nope", "x.md")).toThrow("未知文档根")
  })

  it("合法路径落入另一根的兄弟位置也不能骗过校验（rootId 定根，path 相对根）", () => {
    // path 里带 http 根的绝对路径形态同样按相对路径解析后越界拒绝
    expect(() => resolveInAnyRoot(roots, "global", nodePath.resolve(roots[1].root, "x.http"))).toThrow("路径越界")
  })
})

describe("isDocPath：白名单模式判定", () => {
  const roots = makeFixtureRoots().roots
  const [globalSpec, httpSpec, projectSpec] = roots

  it("全局配置根：AGENTS.md 与 skills/commands/agents 下任意文件收录", () => {
    expect(isDocPath(globalSpec, "AGENTS.md")).toBe(true)
    expect(isDocPath(globalSpec, "skills/demo/SKILL.md")).toBe(true)
    expect(isDocPath(globalSpec, "commands/foo.md")).toBe(true)
    expect(isDocPath(globalSpec, "agents/build.md")).toBe(true)
    expect(isDocPath(globalSpec, "amui/projects.json")).toBe(false)
    expect(isDocPath(globalSpec, "opencode.json")).toBe(false)
    expect(isDocPath(globalSpec, "node_modules/x/index.js")).toBe(false)
  })

  it("接口文档根：仅 *.http 与 *.md（含子目录），.json/.py 等不收", () => {
    expect(isDocPath(httpSpec, "api.http")).toBe(true)
    expect(isDocPath(httpSpec, "sub/otc-settlement.md")).toBe(true)
    expect(isDocPath(httpSpec, "elliptic-kya.json")).toBe(false)
    expect(isDocPath(httpSpec, "helper.py")).toBe(false)
    expect(isDocPath(httpSpec, ".hidden/a.http")).toBe(false)
  })

  it("项目文档根：各项目递归收 .md（entry . 形态），源码/隐藏目录/黑名单剪枝", () => {
    expect(isDocPath(projectSpec, "AGENTS.md")).toBe(true)
    expect(isDocPath(projectSpec, "README.md")).toBe(true)
    expect(isDocPath(projectSpec, "my-app/docs/plan.md")).toBe(true)
    expect(isDocPath(projectSpec, "my-app/CHANGELOG.md")).toBe(true)
    expect(isDocPath(projectSpec, "src/App.vue")).toBe(false)
    expect(isDocPath(projectSpec, ".superpowers/sdd/task-1-report.md")).toBe(false)
    expect(isDocPath(projectSpec, ".git/config")).toBe(false)
    expect(isDocPath(projectSpec, "node_modules/vite/index.js")).toBe(false)
  })

  it("穿越形态一律拒绝（isDocPath 是 resolveInAnyRoot 之前的硬白名单）", () => {
    expect(isDocPath(httpSpec, "../evil.md")).toBe(false)
    expect(isDocPath(httpSpec, "a/../../b.http")).toBe(false)
    expect(isDocPath(httpSpec, "")).toBe(false)
  })
})

describe("buildDocTree：分组树构建与白名单过滤", () => {
  it("三根夹具产出分组树，白名单外文件与空目录按规则处理", async () => {
    const { roots, globalRoot, httpRoot, projectRoot } = makeFixtureRoots()

    // 全局配置根：AGENTS.md + skills/demo/SKILL.md + agents/build.md；commands 空目录保留分组
    writeFileSync(nodePath.join(globalRoot, "AGENTS.md"), "# 全局身份\n")
    mkdirSync(nodePath.join(globalRoot, "skills", "demo"), { recursive: true })
    writeFileSync(nodePath.join(globalRoot, "skills", "demo", "SKILL.md"), "---\nname: demo\n---\n")
    mkdirSync(nodePath.join(globalRoot, "agents"), { recursive: true })
    writeFileSync(nodePath.join(globalRoot, "agents", "build.md"), "# build\n")
    mkdirSync(nodePath.join(globalRoot, "commands"), { recursive: true })
    mkdirSync(nodePath.join(globalRoot, "amui"), { recursive: true })
    writeFileSync(nodePath.join(globalRoot, "amui", "projects.json"), "[]")

    // 接口文档根：.http 与 .md 收录，.json/.py 滤掉；隐藏目录整个剪掉
    writeFileSync(nodePath.join(httpRoot, "api.http"), "GET /api\n")
    writeFileSync(nodePath.join(httpRoot, "otc.md"), "# OTC\n")
    writeFileSync(nodePath.join(httpRoot, "data.json"), "{}")
    writeFileSync(nodePath.join(httpRoot, "helper.py"), "print(1)")
    mkdirSync(nodePath.join(httpRoot, ".hidden"), { recursive: true })
    writeFileSync(nodePath.join(httpRoot, ".hidden", "secret.http"), "GET /secret\n")

    // 项目文档根：docs 与 .superpowers 收录；node_modules 整目录剪枝；src 不在白名单
    writeFileSync(nodePath.join(projectRoot, "AGENTS.md"), "# 项目身份\n")
    writeFileSync(nodePath.join(projectRoot, "README.md"), "# README\n")
    mkdirSync(nodePath.join(projectRoot, "docs", "sub"), { recursive: true })
    writeFileSync(nodePath.join(projectRoot, "docs", "plan.md"), "# 计划\n")
    writeFileSync(nodePath.join(projectRoot, "docs", "sub", "deep.md"), "# 深层\n")
    mkdirSync(nodePath.join(projectRoot, ".superpowers", "sdd"), { recursive: true })
    writeFileSync(nodePath.join(projectRoot, ".superpowers", "sdd", "task-1-report.md"), "# 报告\n")
    writeFileSync(nodePath.join(projectRoot, ".superpowers", "sdd", "task.diff"), "diff --git a")
    mkdirSync(nodePath.join(projectRoot, "node_modules", "vite"), { recursive: true })
    writeFileSync(nodePath.join(projectRoot, "node_modules", "vite", "index.js"), "export {}")
    mkdirSync(nodePath.join(projectRoot, "src"), { recursive: true })

    const groups = await buildDocTree(roots)
    expect(groups.map((g) => g.id)).toEqual(["global", "http", "project"])

    // 全局配置分组：AGENTS.md 文件节点 + skills/commands/agents 目录节点，amui 不出现
    const globalGroup = groups[0]
    const globalNames = (globalGroup.children ?? []).map((c) => c.label).sort()
    expect(globalNames).toEqual(["AGENTS.md", "agents", "commands", "skills"])
    const skillsNode = globalGroup.children!.find((c) => c.label === "skills")!
    expect(skillsNode.isDir).toBe(true)
    expect(skillsNode.fileCount).toBe(1)

    // 接口文档分组：只收 2 个白名单文件，隐藏目录被剪
    const httpGroup = groups[1]
    expect((httpGroup.children ?? []).map((c) => c.label).sort()).toEqual(["api.http", "otc.md"])
    expect(httpGroup.fileCount).toBe(2)

    // 项目文档分组：entry "." 形态——各项目 .md 收录；.superpowers（隐藏）与 node_modules/src 剪枝
    const projectGroup = groups[2]
    const projectNames = (projectGroup.children ?? []).map((c) => c.label).sort()
    expect(projectNames).toEqual(["AGENTS.md", "README.md", "docs"])
    const docsNode = projectGroup.children!.find((c) => c.label === "docs")!
    expect(docsNode.fileCount).toBe(2)
    expect((docsNode.children ?? []).map((c) => c.label)).toContain("sub")

    // 文件节点带修改时间（mtime > 0）；分组节点 path 为空串（即根本身）
    const agentsMd = globalGroup.children!.find((c) => c.label === "AGENTS.md")!
    expect(agentsMd.isDir).toBe(false)
    expect(agentsMd.mtime).toBeGreaterThan(0)
    expect(globalGroup.path).toBe("")
    expect(agentsMd.path).toBe("AGENTS.md")
    expect(agentsMd.rootId).toBe("global")
  })

  it("根目录不存在时跳过该分组（不产出空壳）", async () => {
    const existsRoot = makeTempRoot("exists")
    const missingRoot = nodePath.join(makeTempRoot("missing"), "not-created")
    const groups = await buildDocTree([
      { id: "a", label: "存在", root: existsRoot, includes: [{ entry: "README.md" }] },
      { id: "b", label: "不存在", root: missingRoot, includes: [{ entry: "." }] },
    ])
    writeFileSync(nodePath.join(existsRoot, "README.md"), "# hi\n")
    const groups2 = await buildDocTree([
      { id: "a", label: "存在", root: existsRoot, includes: [{ entry: "README.md" }] },
      { id: "b", label: "不存在", root: missingRoot, includes: [{ entry: "." }] },
    ])
    expect(groups.map((g) => g.id)).toEqual([])
    expect(groups2.map((g) => g.id)).toEqual(["a"])
  })

  it("符号链接条目跳过（简化为不跟随），常规文件照常收录", async () => {
    const httpRoot = makeTempRoot("symlink")
    writeFileSync(nodePath.join(httpRoot, "real.http"), "GET /real\n")
    try {
      await (await import("node:fs/promises")).symlink(nodePath.join(httpRoot, "real.http"), nodePath.join(httpRoot, "link.http"))
    } catch {
      // 个别环境不允许建 symlink：跳过本用例的链接断言
    }
    const groups = await buildDocTree([
      { id: "http", label: "接口文档", root: httpRoot, includes: [{ entry: ".", extensions: [".http", ".md"] }] },
    ])
    const labels = (groups[0]?.children ?? []).map((c) => c.label)
    expect(labels).toContain("real.http")
    expect(labels).not.toContain("link.http")
  })
})

describe("readDocFile：读白名单内文本文件", () => {
  it("正常读返回内容与 mtime", async () => {
    const { roots, httpRoot } = makeFixtureRoots()
    writeFileSync(nodePath.join(httpRoot, "api.http"), "GET /api/ping\n")
    const res = await readDocFile(roots, "http", "api.http")
    expect(res.exists).toBe(true)
    expect(res.text).toBe("GET /api/ping\n")
    expect(res.truncated).toBe(false)
    expect(res.mtime).toBeGreaterThan(0)
  })

  it("白名单外路径拒绝（先 isDocPath 后 resolveInAnyRoot 双道门）", async () => {
    const { roots, httpRoot } = makeFixtureRoots()
    writeFileSync(nodePath.join(httpRoot, "data.json"), "{}")
    await expect(readDocFile(roots, "http", "data.json")).rejects.toThrow("白名单外")
    await expect(readDocFile(roots, "http", "../evil.md")).rejects.toThrow()
    await expect(readDocFile(roots, "ghost", "a.md")).rejects.toThrow("未知文档根")
  })

  it("文件缺失返回 exists=false；目录路径抛错", async () => {
    const { roots, httpRoot } = makeFixtureRoots()
    mkdirSync(nodePath.join(httpRoot, "subdir"), { recursive: true })
    const missing = await readDocFile(roots, "http", "nope.md")
    expect(missing.exists).toBe(false)
    await expect(readDocFile(roots, "http", "subdir")).rejects.toThrow()
  })

  it("超过 256KB 截断并标记 truncated=true", async () => {
    const { roots, httpRoot } = makeFixtureRoots()
    // 300KB ASCII 文本（免 utf8 边界问题）
    const big = "a".repeat(300 * 1024)
    writeFileSync(nodePath.join(httpRoot, "big.md"), big)
    const res = await readDocFile(roots, "http", "big.md")
    expect(res.exists).toBe(true)
    expect(res.truncated).toBe(true)
    expect(Buffer.byteLength(res.text, "utf8")).toBeLessThanOrEqual(256 * 1024)
    // 精确等于上限
    const exact = "b".repeat(256 * 1024)
    writeFileSync(nodePath.join(httpRoot, "exact.md"), exact)
    const exactRes = await readDocFile(roots, "http", "exact.md")
    expect(exactRes.truncated).toBe(false)
    expect(exactRes.text).toBe(exact)
  })
})

describe("DEFAULT_DOC_ROOTS：默认根清单与生产白名单规则", () => {
  it("默认清单含四个根：全局配置 / 接口文档 api_doc / Apollo 配置 / 项目文档", () => {
    expect(DEFAULT_DOC_ROOTS.map((r) => r.id)).toEqual(["global", "httpfile", "apollo", "project"])
    expect(nodePath.basename(DEFAULT_DOC_ROOTS[1].root)).toBe("api_doc")
    expect(nodePath.basename(DEFAULT_DOC_ROOTS[2].root)).toBe("apollo_config")
    expect(nodePath.basename(DEFAULT_DOC_ROOTS[3].root)).toBe("WorkStation")
    // 项目根：全项目目录递归收 .md（各项目 AGENTS.md/README.md/docs）
    expect(DEFAULT_DOC_ROOTS[3].includes).toEqual([{ entry: ".", extensions: [".md"] }])
  })

  it("生产规则冒烟：任务书样例路径全部按预期判定", () => {
    // 按 id 取根（不按位置解构，插入新根不影响本用例）
    const byId = Object.fromEntries(DEFAULT_DOC_ROOTS.map((r) => [r.id, r]))
    const globalSpec = byId.global
    const httpSpec = byId.httpfile
    const apolloSpec = byId.apollo
    const projectSpec = byId.project
    expect(isDocPath(globalSpec, "AGENTS.md")).toBe(true)
    expect(isDocPath(globalSpec, "skills/demo/SKILL.md")).toBe(true)
    expect(isDocPath(httpSpec, "api-verify.http")).toBe(true)
    expect(isDocPath(httpSpec, "otc-settlement-api.md")).toBe(true)
    expect(isDocPath(httpSpec, "elliptic-kya.json")).toBe(false)
    expect(isDocPath(apolloSpec, "rc-server.yml")).toBe(true)
    expect(isDocPath(apolloSpec, "uat环境/rc-server.yml")).toBe(true)
    expect(isDocPath(apolloSpec, "rc-fuse.yaml")).toBe(true)
    expect(isDocPath(apolloSpec, "bitex-kyc-gateway.xml")).toBe(true)
    expect(isDocPath(apolloSpec, "uat环境/bitex-kyc-provider.xml")).toBe(true)
    expect(isDocPath(apolloSpec, "uat环境配置.md")).toBe(true)
    expect(isDocPath(apolloSpec, ".DS_Store")).toBe(false)
    expect(isDocPath(apolloSpec, "random-binary.exe")).toBe(false)
    // 项目根 = WorkStation：各项目 .md 收录；源码/隐藏目录/黑名单剪枝
    expect(isDocPath(projectSpec, "rc-server/README.md")).toBe(true)
    expect(isDocPath(projectSpec, "AgentManangeUI/docs/plan.md")).toBe(true)
    expect(isDocPath(projectSpec, "AgentManangeUI/.superpowers/sdd/task-13-report.md")).toBe(false)
    expect(isDocPath(projectSpec, "rc-server/src/Main.java")).toBe(false)
    expect(isDocPath(projectSpec, "rc-server/node_modules/vite/index.js")).toBe(false)
    expect(isDocPath(projectSpec, "src/App.vue")).toBe(false)
  })

  it("openDocInEditor：白名单外/不存在路径拒绝并带原因，合法路径注入 runner 成功打开", async () => {
    const { roots, projectRoot } = makeFixtureRoots()
    mkdirSync(nodePath.join(projectRoot, "my-app"), { recursive: true })
    writeFileSync(nodePath.join(projectRoot, "my-app", "README.md"), "# demo\n")
    writeFileSync(nodePath.join(projectRoot, "my-app", "index.js"), "export {}\n")
    // 未知根
    const r1 = await openDocInEditor(roots, "nope", "my-app/README.md")
    expect(r1.ok).toBe(false)
    expect(r1.message).toContain("未知文档根")
    // 白名单外（.java 不在 .md 白名单）
    const r2 = await openDocInEditor(roots, "project", "my-app/index.js")
    expect(r2.ok).toBe(false)
    expect(r2.message).toContain("白名单外")
    // 路径不存在
    const r3 = await openDocInEditor(roots, "project", "my-app/gone.md")
    expect(r3.ok).toBe(false)
    expect(r3.message).toContain("不存在")
    // 合法：注入 fake runner，校验目标绝对路径与成功态
    const calls: Array<{ cmd: string; args: string[] }> = []
    const r4 = await openDocInEditor(roots, "project", "my-app/README.md", (cmd, args, cb) => {
      calls.push({ cmd, args })
      cb(null)
    })
    expect(r4.ok).toBe(true)
    expect(r4.target).toBe(nodePath.join(projectRoot, "my-app", "README.md"))
    expect(calls).toHaveLength(1)
    // 目录整体打开同样放行（isFile=false 形态）
    const r5 = await openDocInEditor(roots, "project", "my-app", (cmd, args, cb) => cb(null))
    expect(r5.ok).toBe(true)
    expect(r5.target).toBe(nodePath.join(projectRoot, "my-app"))
    // runner 报错 → ok=false + message
    const r6 = await openDocInEditor(roots, "project", "my-app", (cmd, args, cb) =>
      cb(new Error("App not installed")),
    )
    expect(r6.ok).toBe(false)
    expect(r6.message).toContain("打开失败")
  })

  it("listWorkspaceProjects：只收目录下有 .git（目录或文件）的非隐藏常规目录，跳过符号链接，按修改时间倒序", async () => {
    const { roots, projectRoot } = makeFixtureRoots()
    mkdirSync(nodePath.join(projectRoot, "beta-app", ".git"), { recursive: true })
    mkdirSync(nodePath.join(projectRoot, "alpha-app"), { recursive: true })
    // worktree 形态：.git 是文件也算
    writeFileSync(nodePath.join(projectRoot, "alpha-app", ".git"), "gitdir: ../.git/worktrees/alpha\n")
    // 没有 .git 的普通目录不算项目（2026-12-28 用户要求）
    mkdirSync(nodePath.join(projectRoot, "no-git-app"), { recursive: true })
    mkdirSync(nodePath.join(projectRoot, ".hidden-dir", ".git"), { recursive: true })
    mkdirSync(nodePath.join(projectRoot, "node_modules", ".git"), { recursive: true })
    writeFileSync(nodePath.join(projectRoot, "plain-file.txt"), "x")
    // beta-app 改成最新（utimes 设过去时间戳，alpha 用默认当前时间更早于显式设的新时间）
    const now = Date.now()
    utimesSync(nodePath.join(projectRoot, "beta-app"), now, now + 10_000)
    const res = await listWorkspaceProjects(roots)
    expect(res.map((p) => p.name)).toEqual(["beta-app", "alpha-app"])
    expect(res[0].path).toBe("beta-app")
    expect(res[0].mtime).toBeGreaterThan(0)
  })

  it("listWorkspaceProjects：一级目录不是 git 仓库时下探二级目录，path 为一级/二级", async () => {
    const { roots, projectRoot } = makeFixtureRoots()
    // 一级目录 rc-group 无 .git，其下两个二级 git 项目（2026-12-31 用户要求：首页项目概览支持二级目录）
    mkdirSync(nodePath.join(projectRoot, "rc-group", "rc-fuse", ".git"), { recursive: true })
    mkdirSync(nodePath.join(projectRoot, "rc-group", "rc-actuator", ".git"), { recursive: true })
    // 二级目录里没有 .git 的普通目录不算项目
    mkdirSync(nodePath.join(projectRoot, "rc-group", "plain-sub"), { recursive: true })
    // 隐藏二级目录与 node_modules 跳过
    mkdirSync(nodePath.join(projectRoot, "rc-group", ".hidden-sub", ".git"), { recursive: true })
    mkdirSync(nodePath.join(projectRoot, "rc-group", "node_modules", ".git"), { recursive: true })
    // 一级目录本身是 git 项目时不再下探其子目录（避免扫到仓库内部目录）
    mkdirSync(nodePath.join(projectRoot, "top-app", ".git"), { recursive: true })
    mkdirSync(nodePath.join(projectRoot, "top-app", "inner", ".git"), { recursive: true })
    const now = Date.now()
    utimesSync(nodePath.join(projectRoot, "rc-group", "rc-fuse"), now, now + 10_000)
    const res = await listWorkspaceProjects(roots)
    const byPath = Object.fromEntries(res.map((p) => [p.path, p]))
    expect(Object.keys(byPath).sort()).toEqual(["rc-group/rc-actuator", "rc-group/rc-fuse", "top-app"])
    expect(byPath["rc-group/rc-fuse"].name).toBe("rc-fuse")
    expect(byPath["rc-group/rc-actuator"].name).toBe("rc-actuator")
    expect(byPath["rc-group/rc-fuse"].mtime).toBeGreaterThan(0)
    // 按修改时间倒序：rc-fuse 最新排第一
    expect(res[0].path).toBe("rc-group/rc-fuse")
  })
})

describe("handlers 接线：docs.*", () => {
  it("docs.tree / docs.read 经 createHandlers 走通", async () => {
    const { roots, globalRoot, httpRoot, projectRoot } = makeFixtureRoots()
    // 三个根各放一个白名单文件（空组会被 buildDocTree 跳过）
    writeFileSync(nodePath.join(globalRoot, "AGENTS.md"), "# 全局身份\n")
    writeFileSync(nodePath.join(httpRoot, "api.http"), "GET /api\n")
    writeFileSync(nodePath.join(projectRoot, "README.md"), "# README\n")
    const handlers = createHandlers({ configHome: roots[0].root, docsRoots: roots })
    const tree = await (handlers["docs.tree"] as (
      input: Record<string, never>,
      ctx: RpcCallContext<(typeof Amui)["methods"]["docs.tree"]>,
    ) => Promise<{ groups: unknown[] }>)({}, makeCallContext("docs.tree"))
    expect(tree.groups.map((g) => (g as { id: string }).id)).toEqual(["global", "http", "project"])

    const read = await (handlers["docs.read"] as (
      input: { rootId: string; path: string },
      ctx: RpcCallContext<(typeof Amui)["methods"]["docs.read"]>,
    ) => Promise<{ text: string; exists: boolean }>)({ rootId: "http", path: "api.http" }, makeCallContext("docs.read"))
    expect(read).toMatchObject({ text: "GET /api\n", exists: true })
  })

  it("docs.read 契约校验：缺 path 报 issues", () => {
    const schema = Amui.methods["docs.read"].input
    const result = schema["~standard"].validate({ rootId: "http" })
    expect("issues" in result && result.issues !== undefined).toBe(true)
  })
})
