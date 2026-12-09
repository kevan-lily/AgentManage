import { existsSync, lstatSync, readdirSync } from "node:fs"
import { readFile } from "node:fs/promises"
import nodePath from "node:path"
import AdmZip from "adm-zip"
import { isBackupPath, resolveIn } from "./guard.ts"
import { parseJsonc, readConfigFile, writeConfigFile } from "./config.ts"
import { atomicWrite } from "./files.ts"

/** apiKey 脱敏占位符（与全局约束原文一致，无开关：导出路径永远脱敏） */
export const REDACTED = "__REDACTED__"

/** 备份格式版本（zip 结构或脱敏规则变化时递增） */
const BACKUP_VERSION = "1"

/** zip 炸弹防御：单条目解压上限（备份内容均为文本配置，5MB 足够宽裕） */
const MAX_ENTRY_BYTES = 5 * 1024 * 1024
/** zip 炸弹防御：全部条目解压总量上限 */
const MAX_TOTAL_BYTES = 20 * 1024 * 1024
/** zip 炸弹防御：条目数上限 */
const MAX_ENTRIES = 500

/** skipped 条目：白名单外 / 解析失败 / 占位符配置等未恢复（或未打包）的路径与原因 */
export interface ManifestSkipped {
  path: string
  reason: string
}

/** 导出清单：files 是 zip 内实际条目（posix 相对路径），skipped 是未能入备份的文件与原因 */
export interface BackupManifest {
  version: string
  files: string[]
  exportedAt: string
  skipped: ManifestSkipped[]
}

export interface ExportResult {
  archiveBase64: string
  manifest: BackupManifest
}

export interface ImportResult {
  /** 已恢复到 configHome 的相对路径 */
  restored: string[]
  /** 白名单外 / 凭据占位 / 非法内容等未恢复的条目与原因 */
  skipped: ManifestSkipped[]
}

/**
 * 深度脱敏：遍历整棵 JSON 树，凡键名为 apiKey 且值为非空字符串的，替换为占位符。
 * 覆盖全部层级——新形态 providers.<id>.settings.apiKey、旧形态 provider.<id>.options.apiKey
 * 以及未来任何嵌套位置（全局约束「providers.*.settings.apiKey 一律替换」的超集，凭据红线取最严解）。
 * 非字符串 apiKey（boolean/null/数字）保守保留（对齐 T8 裁决：非密钥值不打码避免改变语义；
 * 对象值继续递归其子树）；空字符串保留（无泄漏风险）。严格不改原对象，返回全新容器。
 */
export function redactJsonValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redactJsonValue)
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {}
    for (const [key, child] of Object.entries(value)) {
      out[key] = key === "apiKey" && typeof child === "string" && child !== "" ? REDACTED : redactJsonValue(child)
    }
    return out
  }
  return value
}

/**
 * 递归收集 configHome 下某相对目录的全部文件（posix 相对路径，字典序）。
 * 目录或文件不存在返回空数组（目录缺失视为空数据，不报错——全局约束）。
 * 全程 lstat 判定：symlink 一律跳过不跟随——备份会原样打包文件内容，
 * 跟随指向外部的 symlink 会把外部文件打进备份（本机自泄露边界，M3 收敛）。
 */
function walkDir(configHome: string, relDir: string): string[] {
  const abs = nodePath.join(configHome, relDir)
  let dirStat
  try {
    dirStat = lstatSync(abs)
  } catch {
    return []
  }
  if (!dirStat.isDirectory()) return []
  const out: string[] = []
  for (const name of readdirSync(abs)) {
    const childRel = `${relDir}/${name}`
    const childAbs = nodePath.join(abs, name)
    let child
    try {
      child = lstatSync(childAbs)
    } catch {
      continue // 读取瞬间被删除的条目直接跳过
    }
    if (child.isSymbolicLink()) continue
    if (child.isDirectory()) out.push(...walkDir(configHome, childRel))
    else if (child.isFile()) out.push(childRel)
  }
  return out.sort()
}

/**
 * 收集备份候选文件（opencode.json(c) 之外的部分）：
 * 顶层 AGENTS.md / user.md + agent|agents、skills、commands、amui 目录的递归收集结果，
 * 全部经 isBackupPath 白名单收口（结构性约束在这里统一生效），同名去重、字典序稳定。
 */
function collectCandidateRels(configHome: string): string[] {
  const out: string[] = []
  for (const name of ["AGENTS.md", "user.md"]) {
    // lstat + isFile：symlink 顶层文件不打包（同 walkDir 的防跟随边界）
    let st
    try {
      st = lstatSync(nodePath.join(configHome, name))
    } catch {
      continue
    }
    if (st.isFile()) out.push(name)
  }
  for (const dir of ["agents", "agent", "skills", "commands", "amui"]) {
    out.push(...walkDir(configHome, dir))
  }
  const seen = new Set<string>()
  return out.filter((rel) => {
    const keep = isBackupPath(rel) && !seen.has(rel)
    if (keep) seen.add(rel)
    return keep
  }).sort()
}

/**
 * 导出配置备份为 zip（base64）。
 * - opencode.json(c) 特殊处理：parseJsonc 成功后脱敏、以规范 JSON 入 zip
 *   （脱敏必须在 JSON 层面操作，JSONC 注释因此丢失——换取「凭据零泄漏」的确定性）；
 *   解析失败（无法安全脱敏，可能携带明文密钥）不入备份，计入 skipped。
 * - 其余白名单文件按原文打包；越界由 resolveIn 兜底拒绝。
 * - configHome 缺失视为空数据：返回空备份，不报错。
 */
export async function exportBackup(configHome: string): Promise<ExportResult> {
  const files: string[] = []
  const skipped: ManifestSkipped[] = []
  const zip = new AdmZip()

  // opencode.json(c)：.jsonc 优先（与 readConfigFile 同候选顺序），解析失败不入备份
  const config = await readConfigFile(configHome)
  if (config.exists) {
    // .jsonc 优先判定沿用 existsSync（跟随 symlink）：主配置可能是用户主动 symlink 到外部管理，跟随是预期行为
    const rel = existsSync(resolveIn(configHome, "opencode.jsonc")) ? "opencode.jsonc" : "opencode.json"
    try {
      const parsed = parseJsonc(config.text)
      zip.addFile(rel, Buffer.from(JSON.stringify(redactJsonValue(parsed), null, 2) + "\n", "utf8"))
      files.push(rel)
    } catch {
      skipped.push({ path: rel, reason: "解析失败，为避免明文密钥原样进入备份，该文件未打包" })
    }
  }

  for (const rel of collectCandidateRels(configHome)) {
    const abs = resolveIn(configHome, rel)
    zip.addFile(rel, Buffer.from(await readFile(abs, "utf8"), "utf8"))
    files.push(rel)
  }

  return {
    archiveBase64: zip.toBuffer().toString("base64"),
    manifest: { version: BACKUP_VERSION, files, exportedAt: new Date().toISOString(), skipped },
  }
}

/** 严格 base64 解码：含非法字符或 roundtrip 不一致即抛错（Node 的 Buffer.from 会静默忽略脏字符，不能裸用） */
function decodeBase64Strict(value: string): Buffer {
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    throw new Error("archiveBase64 不是合法 base64，拒绝导入")
  }
  const buffer = Buffer.from(value, "base64")
  if (buffer.toString("base64") !== value) {
    throw new Error("archiveBase64 不是合法 base64，拒绝导入")
  }
  return buffer
}

/**
 * 从 base64 zip 备份恢复到 configHome。
 * 安全边界（顺序即防线）：
 * 1. 条目路径过 isBackupPath 白名单——穿越条目（agents/../../evil）与白名单外条目计入 skipped，绝不落盘；
 * 2. 单条目 / 总量 / 条目数上限——防 zip 炸弹；
 * 3. 含 __REDACTED__ 占位符的 opencode.json 一律不落盘（占位假 key 覆盖现网真实 key、
 *    或让服务带假 key 静默上线，都比缺配置更难排查），计入 skipped 提示重新填写；
 * 4. 恢复的 opencode.json 先经 parseJsonc 校验（非法不落盘），再走 writeConfigFile 原子写；
 * 5. 其余白名单文件经 resolveIn 兜底后原子写，目录缺失自动 mkdir -p。
 */
export async function importBackup(configHome: string, archiveBase64: string): Promise<ImportResult> {
  const zip = new AdmZip(decodeBase64Strict(archiveBase64))
  const entries = zip.getEntries()
  if (entries.length > MAX_ENTRIES) {
    throw new Error(`备份条目数超限（${entries.length} > ${MAX_ENTRIES}），拒绝导入`)
  }

  const restored: string[] = []
  const skipped: ManifestSkipped[] = []
  let totalBytes = 0

  for (const entry of entries) {
    if (entry.isDirectory) continue // 目录条目无需恢复，写文件时按需建目录
    const rel = entry.entryName
    if (!isBackupPath(rel)) {
      skipped.push({ path: rel, reason: "白名单外条目，拒绝恢复（防路径穿越与越权写入）" })
      continue
    }
    const data = entry.getData()
    if (data.length > MAX_ENTRY_BYTES) {
      skipped.push({ path: rel, reason: `条目解压后超限（${data.length} 字节 > 上限），拒绝恢复` })
      continue
    }
    totalBytes += data.length
    if (totalBytes > MAX_TOTAL_BYTES) {
      throw new Error("备份解压总量超限，拒绝导入")
    }
    const text = data.toString("utf8")

    // opencode.json(c)：凭据占位 + 现网已有配置 → 拒绝覆盖；现网缺失 → 恢复脱敏版结构。
    // （brief 语义「不覆盖现网文件」：无可被覆盖的真实 key 时，恢复带占位符的配置结构是安全的，
    // UI 文案已明示「导入后请重新填写 API Key」）
    if (rel === "opencode.json" || rel === "opencode.jsonc") {
      if (text.includes(REDACTED) && (await readConfigFile(configHome)).exists) {
        skipped.push({ path: rel, reason: "凭据已脱敏（含 __REDACTED__），不覆盖现网配置；导入后请重新填写 API Key" })
        continue
      }
      try {
        parseJsonc(text)
      } catch {
        skipped.push({ path: rel, reason: "非法 JSON/JSONC，拒绝落盘" })
        continue
      }
      await writeConfigFile(configHome, text)
      // restored 报实际落盘文件名：writeConfigFile 的 jsonc 优先策略可能在现网已有
      // opencode.jsonc 时把条目名 opencode.json 的内容写进 jsonc（M4 边界，名称须与落盘一致）
      restored.push(existsSync(nodePath.join(configHome, "opencode.jsonc")) ? "opencode.jsonc" : "opencode.json")
      continue
    }

    await atomicWrite(resolveIn(configHome, rel), text)
    restored.push(rel)
  }

  return { restored, skipped }
}
