import { existsSync } from "node:fs"
import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises"
import nodePath from "node:path"
import { resolveIn } from "./guard.ts"
import { parseJsonc, readConfigFile, writeConfigFile } from "./config.ts"

/**
 * 身份文件白名单：仅这两个字面量。
 * 白名单外的 file（如 "../evil"、"MEMORY.md"）一律抛错——
 * 路径穿越在白名单层就被拦下，guard 仅作兜底防线。
 */
const IDENTITY_FILES = ["AGENTS.md", "user.md"] as const
export type IdentityFile = (typeof IDENTITY_FILES)[number]

/** user.md 在全局配置 instructions 数组中的固定条目 */
const USER_MD_INSTRUCTION = "~/.config/opencode/user.md"

/** 白名单校验：非白名单字面量一律抛错 */
function assertIdentityFile(file: string): asserts file is IdentityFile {
  if (!(IDENTITY_FILES as readonly string[]).includes(file)) {
    throw new Error(`身份文件白名单外: ${file}（仅允许 AGENTS.md / user.md）`)
  }
}

/**
 * 读身份文件原文（~/.config/opencode/<file>）。
 * 目录或文件缺失返回 { exists: false, text: "" }，不报错（新建态）。
 */
export async function readIdentityFile(
  configHome: string,
  file: string,
): Promise<{ exists: boolean; text: string }> {
  assertIdentityFile(file)
  // resolveIn 兜底路径穿越（白名单内文件实际不会越界，保持与 guard 约定一致）
  const target = resolveIn(configHome, file)
  if (!existsSync(target)) {
    return { exists: false, text: "" }
  }
  return { exists: true, text: await readFile(target, "utf8") }
}

/**
 * 写身份文件（~/.config/opencode/<file>），原子写 + 目录缺失自动 mkdir -p。
 * 对 user.md 额外做全局配置 instructions 幂等维护：
 * 解析全局配置（parseJsonc），instructions 数组无 "~/.config/opencode/user.md" 条目则追加
 * （保留其他条目），再经 writeConfigFile 的原子写路径落盘；重复保存不产生重复条目。
 * AGENTS.md 写入不做该维护。
 * 已知行为：instructions 维护经 parseJsonc→JSON.stringify 重写，全局配置里的注释会丢失。
 */
export async function writeIdentityFile(
  configHome: string,
  file: string,
  text: string,
): Promise<{ ok: true }> {
  assertIdentityFile(file)
  const target = resolveIn(configHome, file)
  await atomicWrite(target, text)
  if (file === "user.md") {
    await ensureInstructions(configHome)
  }
  return { ok: true }
}

/**
 * 原子写：同目录临时文件 + rename，目录缺失自动 mkdir -p。
 * 失败时清理 tmp 再抛原始错误（模式与 config.ts 的 writeConfigFile 一致；
 * 不复用它的原因是它带 parseJsonc 校验与 jsonc/json 候选逻辑，Markdown/JSON 不适用）。
 * 导出供 skills.ts（技能文件与 known-skills.json 落盘）复用。
 */
export async function atomicWrite(target: string, text: string): Promise<void> {
  await mkdir(nodePath.dirname(target), { recursive: true })
  const tmpPath = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`
  try {
    await writeFile(tmpPath, text, "utf8")
    await rename(tmpPath, target)
  } catch (error) {
    try {
      await unlink(tmpPath)
    } catch {
      // 清理失败不掩盖原始错误（tmp 可能尚未创建）
    }
    throw error
  }
}

/**
 * 二进制原子写：与 atomicWrite 同款（同目录 tmp + rename，目录缺失自动 mkdir -p），
 * 唯一差别是内容按字节写（附件是图片/文档，不能走 utf8 文本通道）。
 * 失败时清理 tmp 再抛原始错误——不留半截文件，也不掩盖真实原因。
 * 导出供 taskboard.ts 的附件落盘复用。
 */
export async function atomicWriteBinary(target: string, bytes: Uint8Array): Promise<void> {
  await mkdir(nodePath.dirname(target), { recursive: true })
  const tmpPath = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`
  try {
    await writeFile(tmpPath, Buffer.from(bytes))
    await rename(tmpPath, target)
  } catch (error) {
    try {
      await unlink(tmpPath)
    } catch {
      // 清理失败不掩盖原始错误（tmp 可能尚未创建）
    }
    throw error
  }
}

/**
 * user.md 写入后的全局配置 instructions 幂等维护（仅 user.md 调用）。
 * 三态容忍：全局配置不存在（创建含 instructions 的新配置）、
 * 无 instructions 字段（新建数组）、instructions 已含条目（不动）。
 * 配置损坏（顶层非对象 / instructions 非数组）时抛错拒绝维护，原文件保持不变。
 */
async function ensureInstructions(configHome: string): Promise<void> {
  const current = await readConfigFile(configHome)
  let config: Record<string, unknown>
  if (!current.exists) {
    // 全局配置不存在：以空对象为基线，稍后创建仅含 instructions 的新配置
    config = {}
  } else {
    const parsed = parseJsonc(current.text)
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("全局配置顶层必须是 JSON 对象，拒绝自动维护 instructions")
    }
    config = parsed as Record<string, unknown>
  }
  const list = config.instructions
  if (list === undefined) {
    config.instructions = [USER_MD_INSTRUCTION]
  } else if (Array.isArray(list)) {
    if (!list.includes(USER_MD_INSTRUCTION)) {
      list.push(USER_MD_INSTRUCTION)
    }
  } else {
    throw new Error("全局配置 instructions 不是数组，拒绝自动维护（请人工检查配置）")
  }
  await writeConfigFile(configHome, JSON.stringify(config, null, 2) + "\n")
}
