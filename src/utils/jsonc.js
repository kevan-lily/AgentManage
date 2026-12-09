// JSONC 解析（浏览器端）：容忍 // 行注释、块注释与尾逗号
// 实现与插件侧 plugin/src/services/config.ts 的 parseJsonc 保持一致，行为由插件测试固化；
// 前端用它做保存前的本地校验，避免非法内容发起无谓的 RPC 请求

// 剥除注释与尾逗号，得到严格 JSON 文本
// 字符串字面量内部的内容原样保留（含转义与 // 等形态）
function stripJsonc(text) {
  let out = ''
  let i = 0
  const n = text.length
  let inString = false
  while (i < n) {
    const ch = text[i]
    if (inString) {
      out += ch
      if (ch === '\\') {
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
    if (ch === '/' && text[i + 1] === '/') {
      // 行注释：剥到换行前（换行保留，不改变行结构）
      while (i < n && text[i] !== '\n') i += 1
      continue
    }
    if (ch === '/' && text[i + 1] === '*') {
      // 块注释：剥到闭合；用一个空格占位防止 token 粘连
      const end = text.indexOf('*/', i + 2)
      const stop = end === -1 ? n : end + 2
      out += ' '
      i = stop
      continue
    }
    if (ch === ',') {
      // 尾逗号探测：向后跳过空白与注释，看下一个有效字符
      let j = i + 1
      for (;;) {
        while (j < n && /\s/.test(text[j])) j += 1
        if (text[j] === '/' && text[j + 1] === '/') {
          while (j < n && text[j] !== '\n') j += 1
          continue
        }
        if (text[j] === '/' && text[j + 1] === '*') {
          const e = text.indexOf('*/', j + 2)
          j = e === -1 ? n : e + 2
          continue
        }
        break
      }
      // 逗号后紧跟闭合括号：是尾逗号，剥掉
      if (text[j] === '}' || text[j] === ']') {
        i += 1
        continue
      }
    }
    out += ch
    i += 1
  }
  return out
}

// 解析 JSONC：非法 JSON 抛错（SyntaxError 透传），由调用方决定如何提示
export function parseJsonc(text) {
  return JSON.parse(stripJsonc(text))
}
