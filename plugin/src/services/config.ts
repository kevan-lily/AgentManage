import { mkdir, readFile, rename, unlink, writeFile } from "node:fs/promises"
import { existsSync } from "node:fs"
import nodePath from "node:path"
import { resolveIn } from "./guard.ts"

/** 用户级配置文件的两个候选名：.jsonc 优先，其次 .json */
const JSONC_NAME = "opencode.jsonc"
const JSON_NAME = "opencode.json"

/**
 * 剥除 JSONC 语法糖，得到严格 JSON 文本：
 * - // 行注释与块注释（斜杠星号包裹形态，保留一个空格占位，避免相邻 token 粘连）
 * - 尾逗号（对象与数组，逗号与闭合括号之间允许夹空白和注释）
 * 字符串字面量内部的内容原样保留（含转义与 // 等形态）。
 * 手写实现零依赖，行为由 config.test.ts 固化；前端 src/utils/jsonc.js 与此保持一致。
 */
function stripJsonc(text: string): string {
  let out = ""
  let i = 0
  const n = text.length
  let inString = false
  while (i < n) {
    const ch = text[i]
    if (inString) {
      out += ch
      if (ch === "\\") {
        // 转义序列原样带上下一个字符
        if (i + 1 < n) {
          out += text[i + 1]
          i += 2
          continue
        }
        i += 1
        continue
      }
      if (ch === '"') inString = false
      i += 1
      continue
    }
    if (ch === '"') {
      inString = true
      out += ch
      i += 1
      continue
    }
    if (ch === "/" && text[i + 1] === "/") {
      // 行注释：剥到换行前（换行保留，不改变行结构）
      while (i < n && text[i] !== "\n") i += 1
      continue
    }
    if (ch === "/" && text[i + 1] === "*") {
      // 块注释：剥到 */；用一个空格占位防止 token 粘连
      const end = text.indexOf("*/", i + 2)
      const stop = end === -1 ? n : end + 2
      out += " "
      i = stop
      continue
    }
    if (ch === ",") {
      // 尾逗号探测：向后跳过空白与注释，看下一个有效字符
      let j = i + 1
      for (;;) {
        while (j < n && /\s/.test(text[j])) j += 1
        if (text[j] === "/" && text[j + 1] === "/") {
          while (j < n && text[j] !== "\n") j += 1
          continue
        }
        if (text[j] === "/" && text[j + 1] === "*") {
          const e = text.indexOf("*/", j + 2)
          j = e === -1 ? n : e + 2
          continue
        }
        break
      }
      // 逗号后紧跟闭合括号：是尾逗号，剥掉
      if (text[j] === "}" || text[j] === "]") {
        i += 1
        continue
      }
    }
    out += ch
    i += 1
  }
  return out
}

/**
 * 解析 JSONC 文本：容忍行注释、块注释与尾逗号。
 * 非法 JSON 抛出 Error（SyntaxError 透传），供写路径拒写判断。
 */
export function parseJsonc(text: string): unknown {
  return JSON.parse(stripJsonc(text))
}

/** readConfigFile 的返回：exists=false 时 text 为空串 */
export interface ReadConfigResult {
  exists: boolean
  text: string
}

/**
 * 读用户级 opencode 配置原文。
 * .jsonc 优先，其次 .json；两者都缺失（或目录不存在）返回 { exists: false, text: "" }，不报错。
 */
export async function readConfigFile(configHome: string): Promise<ReadConfigResult> {
  const jsoncPath = resolveIn(configHome, JSONC_NAME)
  const jsonPath = resolveIn(configHome, JSON_NAME)
  const target = existsSync(jsoncPath) ? jsoncPath : existsSync(jsonPath) ? jsonPath : null
  if (target === null) {
    return { exists: false, text: "" }
  }
  return { exists: true, text: await readFile(target, "utf8") }
}

/**
 * 写用户级 opencode 配置（原子写）。
 * 先 parseJsonc 校验，非法直接抛错、不碰文件；通过后写同目录临时文件再 rename，
 * 目录缺失自动 mkdir -p。已有 .jsonc 时写 .jsonc（保持用户文件格式），否则写 .json。
 */
export async function writeConfigFile(configHome: string, text: string): Promise<{ ok: true }> {
  // 校验先行：非法内容在此抛出，后续步骤不会执行，原文件保持不变
  parseJsonc(text)
  const jsoncPath = resolveIn(configHome, JSONC_NAME)
  const jsonPath = resolveIn(configHome, JSON_NAME)
  const target = existsSync(jsoncPath) ? jsoncPath : jsonPath
  await mkdir(configHome, { recursive: true })
  // 临时文件放同目录，保证 rename 原子性（跨设备 rename 会退化为复制）
  const tmpPath = `${target}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`
  try {
    await writeFile(tmpPath, text, "utf8")
    await rename(tmpPath, target)
  } catch (error) {
    // 写临时文件或 rename 失败时清理 tmp，避免残留垃圾文件后再抛原始错误
    try {
      await unlink(tmpPath)
    } catch {
      // 清理失败不掩盖原始错误（tmp 可能尚未创建）
    }
    throw error
  }
  return { ok: true }
}
