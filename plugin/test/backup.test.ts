import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import nodePath from "node:path"
import { afterEach, describe, expect, it } from "vitest"
import AdmZip from "adm-zip"
import type { RpcCallContext } from "@opencode/plugin/promise/rpc"
import { Amui } from "../src/rpc.ts"
import { createHandlers } from "../src/handlers.ts"
import { REDACTED, exportBackup, importBackup, redactJsonValue } from "../src/services/backup.ts"
import { isBackupPath } from "../src/services/guard.ts"

/**
 * 自造假密钥（非真实凭据）：负向断言用它扫描 zip 原始字节，
 * 脱敏只要漏一处（如只处理 providers 不处理 provider.options）该断言必炸。
 */
const FAKE_KEY = "sk-test-FAKE-0123456789abcdefghijklmnop"

/** 每个用例独立临时目录（真实创建），结束后清理 */
const tempDirs: string[] = []
function makeTempConfigHome(): string {
  const dir = nodePath.join(tmpdir(), `amui-backup-test-${Date.now()}-${Math.random().toString(36).slice(2)}`)
  mkdirSync(dir, { recursive: true })
  tempDirs.push(dir)
  return dir
}
afterEach(() => {
  for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
})

/** 在 configHome 下造夹具文件（自动建父目录） */
function seed(configHome: string, rel: string, text: string): void {
  const target = nodePath.join(configHome, rel)
  mkdirSync(nodePath.dirname(target), { recursive: true })
  writeFileSync(target, text, "utf8")
}

/** 造一份「新旧两种 apiKey 形态都带假 key」的配置原文 */
function fakeConfigText(): string {
  return JSON.stringify({
    $schema: "https://opencode.ai/config.json",
    model: "x/m",
    provider: { x: { name: "x", options: { baseURL: "https://x.example/v1", apiKey: FAKE_KEY } } },
    providers: { y: { name: "y", settings: { apiKey: FAKE_KEY } } },
  })
}

/** 造一份白名单文件齐全的 configHome，返回预期入备份的相对路径集合 */
function seedFull(configHome: string): Set<string> {
  seed(configHome, "opencode.json", fakeConfigText())
  seed(configHome, "AGENTS.md", "# AGENTS 全局说明\n")
  seed(configHome, "user.md", "# 用户身份\n")
  seed(configHome, "agents/alpha.md", "---\ndescription: 复数目录 agent\n---\nalpha\n")
  seed(configHome, "agent/beta.md", "---\ndescription: 单数目录 agent\n---\nbeta\n")
  seed(configHome, "skills/hk/SKILL.md", "---\nname: hk\n---\n技能正文\n")
  seed(configHome, "skills/hk/extra.txt", "白名单外：skills 只收 SKILL.md\n")
  seed(configHome, "commands/deploy.md", "---\ndescription: 部署\n---\ndeploy 正文\n")
  seed(configHome, "amui/known-skills.json", "{}")
  seed(configHome, "amui/memory/MEMORY.md", "# 长期记忆\n")
  seed(configHome, "amui/notes/2026-12-01.md", "# 当日笔记\n")
  return new Set([
    "opencode.json",
    "AGENTS.md",
    "user.md",
    "agents/alpha.md",
    "agent/beta.md",
    "skills/hk/SKILL.md",
    "commands/deploy.md",
    "amui/known-skills.json",
    "amui/memory/MEMORY.md",
    "amui/notes/2026-12-01.md",
  ])
}

/** 解开 base64 备份，返回 { 条目名集合, 原始字节, 按条目名取文本 } */
function openArchive(archiveBase64: string): { names: Set<string>; raw: Buffer; text: (name: string) => string } {
  const zip = new AdmZip(Buffer.from(archiveBase64, "base64"))
  const entries = zip.getEntries()
  const names = new Set(entries.map((e) => e.entryName))
  return {
    names,
    raw: zip.toBuffer(),
    text: (name) => {
      const found = entries.find((e) => e.entryName === name)
      if (!found) throw new Error(`zip 内无条目: ${name}`)
      return found.getData().toString("utf8")
    },
  }
}

describe("guard.isBackupPath 备份白名单判定", () => {
  it("白名单内的相对路径全部放行", () => {
    const ok = [
      "opencode.json",
      "opencode.jsonc",
      "AGENTS.md",
      "user.md",
      "agents/alpha.md",
      "agent/beta.md",
      "skills/hk/SKILL.md",
      "commands/deploy.md",
      "amui/known-skills.json",
      "amui/memory/MEMORY.md",
      "amui/notes/2026-12-01.md",
    ]
    for (const rel of ok) expect(isBackupPath(rel), rel).toBe(true)
  })

  it("白名单外与穿越路径全部拒绝", () => {
    const bad = [
      "",
      "top.txt",
      "opencode.json.backup-context-mode",
      "package.json",
      "node_modules/pkg/x.js",
      "agents/a/b.md", // agents 只收单层 <name>.md
      "agents/sub.md/x.md",
      "skills/hk/extra.txt", // skills 只收 <id>/SKILL.md
      "skills/hk/SKILL.md.bak",
      "commands/deploy.md.bak",
      "amui-secret.txt", // amui 必须在目录内
      "../evil.txt",
      "agents/../../evil.txt",
      "..\\evil.txt",
      "/etc/passwd",
      "agents/",
      "amui/",
    ]
    for (const rel of bad) expect(isBackupPath(rel), rel).toBe(false)
  })
})

describe("redactJsonValue 深度脱敏", () => {
  it("新旧两种形态与任意嵌套位置的 apiKey 字符串都被替换为占位符", () => {
    const input = JSON.parse(fakeConfigText())
    const out = redactJsonValue(input) as Record<string, unknown>
    const provider = out.provider as Record<string, { options: { apiKey: string; baseURL: string } }>
    const providers = out.providers as Record<string, { settings: { apiKey: string } }>
    expect(provider.x.options.apiKey).toBe(REDACTED)
    expect(providers.y.settings.apiKey).toBe(REDACTED)
    // 非 apiKey 字段不受影响
    expect(provider.x.options.baseURL).toBe("https://x.example/v1")
  })

  it("非字符串 apiKey 保守保留（对齐 T8 裁决），对象值继续递归其子树", () => {
    const input = {
      apiKey: false,
      nested: { list: [{ apiKey: null }, { apiKey: 123 }, { apiKey: { deep: { apiKey: "sk-inner-secret-aaaaaaaaaaaa" } } }] },
    }
    const out = redactJsonValue(input) as {
      apiKey: boolean
      nested: { list: Array<{ apiKey: unknown }> }
    }
    expect(out.apiKey).toBe(false)
    expect(out.nested.list[0].apiKey).toBeNull()
    expect(out.nested.list[1].apiKey).toBe(123)
    expect((out.nested.list[2].apiKey as { deep: { apiKey: string } }).deep.apiKey).toBe(REDACTED)
  })

  it("空字符串 apiKey 不打码（无泄漏风险，保留原样）", () => {
    expect((redactJsonValue({ apiKey: "" }) as { apiKey: string }).apiKey).toBe("")
  })

  it("严格不改原对象（与前端 maskSecrets 同约定）", () => {
    const input = { provider: { x: { options: { apiKey: FAKE_KEY } } } }
    redactJsonValue(input)
    expect((input.provider.x.options as { apiKey: string }).apiKey).toBe(FAKE_KEY)
  })
})

describe("exportBackup 导出", () => {
  it("manifest 列全白名单文件；zip 条目与 manifest 一致；白名单外文件不入备份", async () => {
    const home = makeTempConfigHome()
    const expected = seedFull(home)
    const { archiveBase64, manifest } = await exportBackup(home)
    expect(manifest.version).toBe("1")
    expect(typeof manifest.exportedAt).toBe("string")
    expect(new Set(manifest.files)).toEqual(expected)
    expect(manifest.skipped).toEqual([])
    const { names } = openArchive(archiveBase64)
    expect(names).toEqual(expected)
  })

  it("脱敏无例外：zip 原始字节不含假 key，两种 apiKey 形态均变为占位符", async () => {
    const home = makeTempConfigHome()
    seedFull(home)
    const { archiveBase64 } = await exportBackup(home)
    const { raw, text } = openArchive(archiveBase64)
    // 负向断言：原始字节层面扫不到假 key（防「文本层替换但字节残留」类漏洞）
    expect(raw.toString("latin1").includes(FAKE_KEY)).toBe(false)
    // 解包后的 opencode.json 两种形态都已替换
    const restored = JSON.parse(text("opencode.json"))
    expect(restored.provider.x.options.apiKey).toBe(REDACTED)
    expect(restored.providers.y.settings.apiKey).toBe(REDACTED)
    // 所有文本条目扫 sk- 长串形态零命中
    const zip = new AdmZip(Buffer.from(archiveBase64, "base64"))
    for (const entry of zip.getEntries()) {
      const content = entry.getData().toString("utf8")
      expect(content.match(/sk-[A-Za-z0-9_-]{20,}/), entry.entryName).toBeNull()
    }
  })

  it("opencode.json 解析失败时不入备份（防明文 key 原样打包），计入 skipped", async () => {
    const home = makeTempConfigHome()
    seed(home, "opencode.json", '{ "broken": ') // 非法 JSON（无法安全脱敏）
    seed(home, "AGENTS.md", "# 说明\n")
    const { archiveBase64, manifest } = await exportBackup(home)
    const { names, text } = openArchive(archiveBase64)
    expect(names.has("opencode.json")).toBe(false)
    expect(names.has("AGENTS.md")).toBe(true)
    expect(manifest.skipped).toEqual([
      { path: "opencode.json", reason: expect.stringContaining("解析失败") },
    ])
    void text
  })

  it("configHome 缺失或为空时导出空备份，不报错", async () => {
    const home = nodePath.join(makeTempConfigHome(), "not-exist")
    const { archiveBase64, manifest } = await exportBackup(home)
    expect(manifest.files).toEqual([])
    expect(openArchive(archiveBase64).names.size).toBe(0)
  })
  it("symlink 文件与 symlink 目录不入备份（lstat 不跟随，防外部内容打进备份）", async () => {
    const home = makeTempConfigHome()
    const outsideDir = makeTempConfigHome()
    const outsideFile = nodePath.join(outsideDir, "secret.txt")
    writeFileSync(outsideFile, "外部机密内容", "utf8")
    seed(home, "agents/real.md", "# 正常文件\n")
    // symlink 文件（agents/link.md → 外部文件）
    symlinkSync(outsideFile, nodePath.join(home, "agents", "link.md"))
    // symlink 目录（skills/extdir → 外部目录）
    mkdirSync(nodePath.join(home, "skills"), { recursive: true })
    symlinkSync(outsideDir, nodePath.join(home, "skills", "extdir"))
    const { archiveBase64, manifest } = await exportBackup(home)
    const { names } = openArchive(archiveBase64)
    expect(names.has("agents/real.md")).toBe(true)
    expect(names.has("agents/link.md")).toBe(false)
    expect(names.has("skills/extdir")).toBe(false)
    expect(manifest.files).toEqual(["agents/real.md"])
  })
})

describe("importBackup 导入", () => {
  it("导出→导入往返：restored 全量、非凭据内容一致、凭据位为占位符", async () => {
    const homeA = makeTempConfigHome()
    const expected = seedFull(homeA)
    const { archiveBase64 } = await exportBackup(homeA)

    const homeB = makeTempConfigHome() // 全新空目录
    const { restored, skipped } = await importBackup(homeB, archiveBase64)
    expect(new Set(restored)).toEqual(expected)
    expect(skipped).toEqual([])
    // 非凭据部分一致：markdown 逐字节
    expect(readFileSync(nodePath.join(homeB, "agents/alpha.md"), "utf8")).toBe(
      readFileSync(nodePath.join(homeA, "agents/alpha.md"), "utf8"),
    )
    expect(readFileSync(nodePath.join(homeB, "amui/notes/2026-12-01.md"), "utf8")).toBe("# 当日笔记\n")
    // 配置恢复的是脱敏版：结构在、占位符在、假 key 不在
    const cfg = JSON.parse(readFileSync(nodePath.join(homeB, "opencode.json"), "utf8"))
    expect(cfg.model).toBe("x/m")
    expect(cfg.provider.x.options.apiKey).toBe(REDACTED)
    expect(readFileSync(nodePath.join(homeB, "opencode.json"), "utf8").includes(FAKE_KEY)).toBe(false)
  })

  it("含 __REDACTED__ 的 opencode.json 不覆盖现网配置（skipped），现网文件逐字节不变", async () => {
    const homeA = makeTempConfigHome()
    seedFull(homeA)
    const { archiveBase64 } = await exportBackup(homeA)

    const homeB = makeTempConfigHome()
    const sentinel = JSON.stringify({ provider: { live: { options: { apiKey: "sk-live-SENTINEL-key-999999999" } } } })
    seed(homeB, "opencode.json", sentinel)
    const before = readFileSync(nodePath.join(homeB, "opencode.json"))

    const { restored, skipped } = await importBackup(homeB, archiveBase64)
    expect(restored).not.toContain("opencode.json")
    const entry = skipped.find((s) => s.path === "opencode.json")
    expect(entry?.reason).toContain("重新填写")
    // 现网文件逐字节不变
    expect(readFileSync(nodePath.join(homeB, "opencode.json")).equals(before)).toBe(true)
  })

  it("zip 塞白名单外文件与穿越路径条目 → skipped 且不落盘", async () => {
    const zip = new AdmZip()
    zip.addFile("evil.txt", Buffer.from("白名单外顶层文件", "utf8"))
    zip.addFile("agents/../../evil2.txt", Buffer.from("穿越条目", "utf8"))
    zip.addFile("node_modules/pkg/x.js", Buffer.from("白名单外目录", "utf8"))
    zip.addFile("skills/hk/extra.txt", Buffer.from("skills 白名单外", "utf8"))
    zip.addFile("amui/ok.txt", Buffer.from("白名单内", "utf8"))
    const archiveBase64 = zip.toBuffer().toString("base64")

    const home = makeTempConfigHome()
    const { restored, skipped } = await importBackup(home, archiveBase64)
    expect(restored).toEqual(["amui/ok.txt"])
    const skippedPaths = skipped.map((s) => s.path)
    expect(skippedPaths).toContain("evil.txt")
    // adm-zip 读取时会把 "../" 段清洗掉（实测行为：entryName 变为 evil2.txt），
    // 清洗后的名字仍在白名单外，我们的 isBackupPath 是第二道防线
    expect(skippedPaths).toContain("evil2.txt")
    expect(skippedPaths).toContain("node_modules/pkg/x.js")
    expect(skippedPaths).toContain("skills/hk/extra.txt")
    // 白名单外条目一律不落盘（含穿越清洗后的目标）
    expect(existsSync(nodePath.join(home, "evil.txt"))).toBe(false)
    expect(existsSync(nodePath.join(home, "evil2.txt"))).toBe(false)
    expect(existsSync(nodePath.join(nodePath.dirname(home), "evil2.txt"))).toBe(false)
    expect(readFileSync(nodePath.join(home, "amui/ok.txt"), "utf8")).toBe("白名单内")
  })

  it("超大条目（超单文件上限）skipped，不落盘", async () => {
    const zip = new AdmZip()
    zip.addFile("amui/big.bin", Buffer.alloc(6 * 1024 * 1024, 97)) // 6MB > 5MB 上限
    zip.addFile("amui/small.txt", Buffer.from("ok", "utf8"))
    const home = makeTempConfigHome()
    const { restored, skipped } = await importBackup(home, zip.toBuffer().toString("base64"))
    expect(restored).toEqual(["amui/small.txt"])
    expect(skipped).toEqual([{ path: "amui/big.bin", reason: expect.stringContaining("超限") }])
    expect(existsSync(nodePath.join(home, "amui/big.bin"))).toBe(false)
  })

  it("zip 内 opencode.json 非法 JSON → skipped 不落盘，其余照常恢复", async () => {
    const zip = new AdmZip()
    zip.addFile("opencode.json", Buffer.from("{ broken", "utf8"))
    zip.addFile("AGENTS.md", Buffer.from("# 说明\n", "utf8"))
    const home = makeTempConfigHome()
    const { restored, skipped } = await importBackup(home, zip.toBuffer().toString("base64"))
    expect(restored).toEqual(["AGENTS.md"])
    expect(skipped).toEqual([{ path: "opencode.json", reason: expect.stringContaining("非法") }])
    expect(existsSync(nodePath.join(home, "opencode.json"))).toBe(false)
  })

  it("现网已有 opencode.jsonc 时，条目名 opencode.json 恢复进 jsonc，restored 报实际落盘名", async () => {
    const home = makeTempConfigHome()
    seed(home, "opencode.jsonc", '{ "existing": true }')
    const zip = new AdmZip()
    zip.addFile("opencode.json", Buffer.from(JSON.stringify({ fromBackup: true }), "utf8"))
    const { restored } = await importBackup(home, zip.toBuffer().toString("base64"))
    expect(restored).toEqual(["opencode.jsonc"])
    expect(readFileSync(nodePath.join(home, "opencode.jsonc"), "utf8")).toContain('"fromBackup"')
  })

  it("非法 base64 抛错拒绝导入", async () => {
    const home = makeTempConfigHome()
    await expect(importBackup(home, "!!!这不是base64!!!")).rejects.toThrow()
  })
})

describe("handlers 层 backup.* RPC 接线", () => {
  /** 构造 RPC 调用上下文：backup 方法没有自定义错误，error 工厂在测试里不会被真正调用 */
  function makeCallContext(
    method: "backup.export" | "backup.import",
  ): RpcCallContext<(typeof Amui)["methods"]["backup.export"]> {
    return {
      signal: new AbortController().signal,
      error: () => {
        throw new Error(`${method} 方法不会走到 error 工厂`)
      },
    } as unknown as RpcCallContext<(typeof Amui)["methods"]["backup.export"]>
  }

  it("backup.export 返回 base64 + manifest；backup.import 消费同一备份", async () => {
    const homeA = makeTempConfigHome()
    seedFull(homeA)
    const handlersA = createHandlers({ configHome: homeA })
    const exported = await handlersA["backup.export"]({}, makeCallContext("backup.export"))
    expect(typeof exported.archiveBase64).toBe("string")
    expect(exported.manifest.files.length).toBe(10)

    const homeB = makeTempConfigHome()
    const handlersB = createHandlers({ configHome: homeB })
    const imported = await handlersB["backup.import"](
      { archiveBase64: exported.archiveBase64 },
      makeCallContext("backup.import"),
    )
    expect(imported.restored.length).toBe(10)
    expect(imported.skipped).toEqual([])
  })
})
