import { afterAll, describe, expect, it } from "vitest"
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
  statSync,
} from "node:fs"
import nodeOs from "node:os"
import nodePath from "node:path"
import { buildProjectDocsTree, type ProjectDocsRoots } from "../src/services/projectDocs.ts"

/**
 * projectDocs.tree 服务层测试：文档根全部注入 mkdtempSync 临时目录，不访问真实用户目录。
 * 覆盖：api/projectDoc 精确匹配、apollo 前缀多目录、占位组、隐藏文件跳过、
 * 符号链接跳过、深度上限、排序、fileCount/mtime、directory 校验拒绝。
 */

// 临时目录：三个文档根都建在一个 mkdtemp 下，测试结束统一清理
const tmpRoot = mkdtempSync(nodePath.join(nodeOs.tmpdir(), "amui-projectdocs-"))
const roots: ProjectDocsRoots = {
  api: nodePath.join(tmpRoot, "api_doc"),
  projectDoc: nodePath.join(tmpRoot, "project_doc"),
  apollo: nodePath.join(tmpRoot, "apollo_config"),
}
mkdirSync(roots.api)
mkdirSync(roots.projectDoc)
mkdirSync(roots.apollo)

/** 建嵌套目录（含中间层） */
function mkdirp(dir: string): void {
  mkdirSync(dir, { recursive: true })
}

afterAll(() => {
  // 清理前恢复可能被 chmod 000 的目录（读失败用例），否则 rmSync 清理可能失败
  try {
    chmodSync(nodePath.join(roots.api, "locked"), 0o755)
  } catch {
    // 不存在则忽略
  }
  rmSync(tmpRoot, { recursive: true, force: true })
})

describe("buildProjectDocsTree", () => {
  it("api/projectDoc 精确匹配：结构、排序、posix relPath、fileCount、size", () => {
    const apiDir = nodePath.join(roots.api, "demo-api")
    mkdirp(nodePath.join(apiDir, "sub", "uat"))
    writeFileSync(nodePath.join(apiDir, "a.md"), "hello") // 5 字节
    writeFileSync(nodePath.join(apiDir, "banana.md"), "x")
    writeFileSync(nodePath.join(apiDir, "sub", "uat", "b.yml"), "yml: 1")
    // projectDoc 根下建同名目录，验证精确匹配各自生效
    mkdirp(nodePath.join(roots.projectDoc, "demo-api"))
    writeFileSync(nodePath.join(roots.projectDoc, "demo-api", "design.md"), "d")

    const tree = buildProjectDocsTree(`${nodePath.join(tmpRoot, "demo-api")}/`, roots) // 尾斜杠入参
    expect(tree.project).toBe("demo-api")
    expect(tree.api.root).toBe(roots.api)
    expect(tree.api.groups).toHaveLength(1)
    const group = tree.api.groups[0]
    expect(group.exists).toBe(true)
    expect(group.path).toBe(apiDir)
    expect(group.fileCount).toBe(3) // a.md + banana.md + sub/uat/b.yml
    // 目录在前、文件在后，各自 localeCompare 升序
    expect(group.entries.map((e) => e.name)).toEqual(["sub", "a.md", "banana.md"])
    expect(group.entries[0].isDir).toBe(true)
    expect(group.entries[0].relPath).toBe("sub")
    expect(group.entries[0].size).toBe(0) // 目录 size 恒 0
    expect(group.entries[0].ctime).toBeGreaterThan(0) // 目录创建时间（birthtimeMs）
    expect(group.entries[0].children.map((e) => e.relPath)).toEqual(["sub/uat"])
    expect(group.entries[0].children[0].children[0]).toMatchObject({
      name: "b.yml",
      relPath: "sub/uat/b.yml",
      isDir: false,
      size: 6,
      children: [],
    })
    // 文件条目：size 为字节数、ctime 为 birthtimeMs、mtime > 0、children 为空数组
    expect(group.entries[1]).toMatchObject({ name: "a.md", relPath: "a.md", isDir: false, size: 5 })
    expect(group.entries[1].ctime).toBe(statSync(nodePath.join(apiDir, "a.md")).birthtimeMs)
    expect(group.entries[1].mtime).toBeGreaterThan(0)
    expect(group.entries[1].children).toEqual([])
    // mtime 为子树最大值（> 0 即视为取到）
    expect(group.mtime).toBeGreaterThan(0)
    // projectDoc 精确匹配独立生效
    expect(tree.projectDoc.groups[0]).toMatchObject({ name: "demo-api", exists: true, fileCount: 1 })
  })

  it("apollo 前缀多目录：项目名与前缀目录都匹配，字典序；根下文件不参与匹配", () => {
    // README-uat环境.md 是文件（任务背景中真实存在的形态），不应进入 groups
    writeFileSync(nodePath.join(roots.apollo, "README-uat环境.md"), "r")
    mkdirp(nodePath.join(roots.apollo, "bitex-kyc"))
    mkdirp(nodePath.join(roots.apollo, "bitex-kyc-gateway"))
    mkdirp(nodePath.join(roots.apollo, "bitex-kyc-provider"))
    mkdirp(nodePath.join(roots.apollo, "other-proj")) // 不该被匹配

    const tree = buildProjectDocsTree(nodePath.join(tmpRoot, "bitex-kyc"), roots)
    expect(tree.apollo.groups.map((g) => g.name)).toEqual([
      "bitex-kyc",
      "bitex-kyc-gateway",
      "bitex-kyc-provider",
    ])
    expect(tree.apollo.groups.every((g) => g.exists)).toBe(true)
    expect(tree.apollo.groups[0].path).toBe(nodePath.join(roots.apollo, "bitex-kyc"))
    expect(tree.apollo.root).toBe(roots.apollo)
  })

  it("api/projectDoc/apollo 无匹配：给 exists=false 占位组，不抛错", () => {
    const tree = buildProjectDocsTree(nodePath.join(tmpRoot, "ghost-proj"), roots)
    expect(tree.project).toBe("ghost-proj")
    for (const section of [tree.api, tree.projectDoc, tree.apollo]) {
      expect(section.groups).toHaveLength(1)
      const g = section.groups[0]
      expect(g.name).toBe("ghost-proj")
      expect(g.exists).toBe(false)
      expect(g.fileCount).toBe(0)
      expect(g.mtime).toBe(0)
      expect(g.entries).toEqual([])
    }
    // 占位组也给出预期路径，便于前端提示
    expect(tree.api.groups[0].path).toBe(nodePath.join(roots.api, "ghost-proj"))
  })

  it("根目录不存在：全部占位组，不抛错", () => {
    const absentRoots: ProjectDocsRoots = {
      api: nodePath.join(tmpRoot, "no-api"),
      projectDoc: nodePath.join(tmpRoot, "no-projectdoc"),
      apollo: nodePath.join(tmpRoot, "no-apollo"),
    }
    const tree = buildProjectDocsTree("/some/where/rc-actuator", absentRoots)
    expect(tree.project).toBe("rc-actuator")
    expect(tree.api.groups[0].exists).toBe(false)
    expect(tree.projectDoc.groups[0].exists).toBe(false)
    expect(tree.apollo.groups[0].exists).toBe(false)
  })

  it("隐藏文件/目录与 .DS_Store 跳过：不进 entries 也不进 fileCount", () => {
    const dir = nodePath.join(roots.api, "hidden-test")
    mkdirp(nodePath.join(dir, ".hidden-dir"))
    writeFileSync(nodePath.join(dir, ".DS_Store"), "d")
    writeFileSync(nodePath.join(dir, ".hidden.txt"), "h")
    writeFileSync(nodePath.join(dir, ".hidden-dir", "x.txt"), "x")
    writeFileSync(nodePath.join(dir, "normal.txt"), "n")

    const group = buildProjectDocsTree(nodePath.join(tmpRoot, "hidden-test"), roots).api.groups[0]
    expect(group.entries.map((e) => e.name)).toEqual(["normal.txt"])
    expect(group.fileCount).toBe(1)
  })

  it("符号链接跳过：不跟随文件/目录链接，链接目标内容不计入", () => {
    const dir = nodePath.join(roots.api, "link-test")
    const realDir = nodePath.join(roots.api, "link-real-target")
    mkdirp(dir)
    mkdirp(realDir)
    writeFileSync(nodePath.join(dir, "real.txt"), "r")
    writeFileSync(nodePath.join(realDir, "y.txt"), "y")
    symlinkSync(nodePath.join(dir, "real.txt"), nodePath.join(dir, "file-link.txt")) // 文件链接
    symlinkSync(realDir, nodePath.join(dir, "dir-link")) // 目录链接

    const group = buildProjectDocsTree(nodePath.join(tmpRoot, "link-test"), roots).api.groups[0]
    expect(group.entries.map((e) => e.name)).toEqual(["real.txt"])
    expect(group.fileCount).toBe(1) // dir-link 下的 y.txt 不计入（不跟随）
  })

  it("深度上限 4：第 4 层的子目录条目保留但 children 为空，更深层文件不出现", () => {
    const l4 = nodePath.join(roots.api, "deep-test", "l1", "l2", "l3", "l4")
    const l5 = nodePath.join(l4, "l5")
    mkdirp(nodePath.join(l5))
    writeFileSync(nodePath.join(l5, "deep.txt"), "d")

    const group = buildProjectDocsTree(nodePath.join(tmpRoot, "deep-test"), roots).api.groups[0]
    // 逐层下钻：l1 → l2 → l3 → l4（depth 4），l4 的子目录 l5 条目在但 children 为 []
    const l1 = group.entries[0]
    const l2 = l1.children[0]
    const l3 = l2.children[0]
    const l4Entry = l3.children[0]
    expect([l1.name, l2.name, l3.name, l4Entry.name]).toEqual(["l1", "l2", "l3", "l4"])
    const l5Entry = l4Entry.children[0]
    expect(l5Entry).toMatchObject({ name: "l5", isDir: true, children: [] })
    expect(group.fileCount).toBe(0) // deep.txt 在第 5 层之下，不读取
  })

  it("组内排序：目录在前文件在后，各自按名称 localeCompare", () => {
    const dir = nodePath.join(roots.api, "sort-test")
    mkdirp(nodePath.join(dir, "zeta-dir"))
    mkdirp(nodePath.join(dir, "alpha-dir"))
    writeFileSync(nodePath.join(dir, "banana.md"), "b")
    writeFileSync(nodePath.join(dir, "apple.md"), "a")

    const group = buildProjectDocsTree(nodePath.join(tmpRoot, "sort-test"), roots).api.groups[0]
    expect(group.entries.map((e) => `${e.name}${e.isDir ? "/" : ""}`)).toEqual([
      "alpha-dir/",
      "zeta-dir/",
      "apple.md",
      "banana.md",
    ])
  })

  it("group.mtime 取子树最大 mtime（毫秒）", () => {
    const dir = nodePath.join(roots.api, "mtime-test")
    mkdirp(dir)
    const oldFile = nodePath.join(dir, "old.txt")
    const newFile = nodePath.join(dir, "new.txt")
    writeFileSync(oldFile, "o")
    writeFileSync(newFile, "n")
    utimesSync(oldFile, new Date(1_000_000_000_000), new Date(1_000_000_000_000)) // 拨回很早的时间

    const group = buildProjectDocsTree(nodePath.join(tmpRoot, "mtime-test"), roots).api.groups[0]
    // mtimeMs 为浮点毫秒，与同一文件的 statSync 原值直接相等（old.txt 已拨回更早时间，max 应取 new.txt）
    expect(group.mtime).toBe(statSync(newFile).mtimeMs)
  })

  it("directory 含 .. 段：拒绝路径穿越", () => {
    expect(() => buildProjectDocsTree("/a/../b", roots)).toThrow(/拒绝路径穿越/)
    expect(() => buildProjectDocsTree("..\\..\\etc", roots)).toThrow(/拒绝路径穿越/)
  })

  it("directory 非法：空串/纯分隔符/超长均拒绝", () => {
    expect(() => buildProjectDocsTree("", roots)).toThrow(/不能为空/)
    expect(() => buildProjectDocsTree("   ", roots)).toThrow(/不能为空/)
    expect(() => buildProjectDocsTree("/", roots)).toThrow(/项目名/)
    expect(() => buildProjectDocsTree("x".repeat(4097), roots)).toThrow(/过长/)
  })

  it("项目名提取兼容：尾斜杠/反斜杠/Windows 风格路径", () => {
    expect(buildProjectDocsTree("/work/p1", roots).project).toBe("p1")
    expect(buildProjectDocsTree("/work/p1/", roots).project).toBe("p1")
    expect(buildProjectDocsTree("C:\\work\\rc-actuator\\", roots).project).toBe("rc-actuator")
    expect(buildProjectDocsTree("/work//double//slash", roots).project).toBe("slash")
  })

  it("根下同名条目是文件而非目录：按不存在处理（占位）", () => {
    writeFileSync(nodePath.join(roots.api, "file-proj"), "not a dir")
    const group = buildProjectDocsTree(nodePath.join(tmpRoot, "file-proj"), roots).api.groups[0]
    expect(group.exists).toBe(false)
    expect(group.entries).toEqual([])
  })

  it.skipIf(process.getuid?.() === 0)(
    "单 group 读失败（权限拒绝）：exists 保持真实值 true，entries 兜底为空",
    () => {
      const dir = nodePath.join(roots.api, "locked")
      mkdirp(dir)
      writeFileSync(nodePath.join(dir, "normal.txt"), "n")
      chmodSync(dir, 0o000) // 收走全部权限，readdir 应 EACCES
      try {
        const group = buildProjectDocsTree(nodePath.join(tmpRoot, "locked"), roots).api.groups[0]
        expect(group.exists).toBe(true) // 目录真实存在
        expect(group.entries).toEqual([]) // 读取失败按空处理
        expect(group.fileCount).toBe(0)
      } finally {
        chmodSync(dir, 0o755) // 恢复权限供 afterAll 清理
      }
    },
  )
})
