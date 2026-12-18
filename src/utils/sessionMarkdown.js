// 会话消息渲染工具（纯函数，供会话抽屉与校验脚本共用）
// 四段职责：
//   1. markdown → html：与 TaskCard 描述区同口径（marked，breaks + gfm）
//   2. 流程图切分：```mermaid 代码块单独摘出，交给 mermaid 画（懒加载，不进首屏）
//   3. openui-lang 切分与解析：```openui-lang 围栏（一行一个 `name = Component(args)` 的
//      UI 描述语言）摘出并解析成组件树，解析成功由抽屉渲染成可读 UI 预览，失败回落原文展示
//   4. 可点击选项解析：优先认约定选项块（```options 围栏，JSON 或「标签|说明」行），
//      没有约定块时兜底解析消息结尾的短列表（2~6 项、每项 ≤ 60 字）
import { marked } from 'marked'

// 与 TaskCard 的 renderMarkdown 保持同一套选项：gfm 管表格/删除线，breaks 让单换行也换行
marked.setOptions({ breaks: true, gfm: true })

// 选项块围栏：语言名认 options / choices / choice 三种写法（大小写不敏感），
// 语言名后可附带 multiple / multi 标记表示多选（如 ```options multiple）
const CHOICE_FENCE_RE = /```(?:options|choices|choice)(?:[ \t]+(multiple|multi))?[ \t]*\r?\n([\s\S]*?)```/gi
// markdown 列表项：- / * / • / 1. / 1、/ 1) / A. / A、 开头（兜底解析只认这几种）
const LIST_ITEM_RE = /^\s*(?:[-*•]|\d+[.、)]|[A-Za-z][.)、])\s+(.+)$/
// 兜底解析的长度约束：标签过长说明是正文条目而不是可点选项
const OPTION_MAX_CHARS = 60
const OPTION_MIN_COUNT = 2
const OPTION_MAX_COUNT = 6

// markdown 渲染：空文本直接返回空串（避免 marked 把空串渲染成多余空行）
export function renderMarkdown(text) {
  const src = String(text || '')
  if (!src.trim()) return ''
  return marked.parse(src)
}

// 选项归一：字符串当标签；对象取 label/value/text，description 取说明，
// recommended 认显式布尔或标签里带「（推荐）」——两种写法都允许
function normalizeOption(item) {
  if (item === null || item === undefined) return null
  if (typeof item === 'string') {
    const label = item.trim()
    return label ? { label, value: label, description: '', recommended: false } : null
  }
  if (typeof item !== 'object') return null
  const label = String(item.label ?? item.value ?? item.text ?? '').trim()
  if (!label) return null
  const value = String(item.value ?? label).trim() || label
  const description = String(item.description ?? item.desc ?? '').trim()
  const recommended = item.recommended === true || /（推荐）|\(推荐\)/.test(label)
  return { label, value, description, recommended }
}

// 选项块正文解析：先按 JSON（{ question, multiple, options: [...] } 或直接数组），失败再按行
// 行格式：`标签 | 说明`（竖线可省；行首的 - / 1. 会被剥掉）；无 multiple 标记一律按单选
function parseChoiceBody(body) {
  const raw = String(body || '').trim()
  if (!raw) return null
  if (raw.startsWith('{') || raw.startsWith('[')) {
    try {
      const data = JSON.parse(raw)
      const list = Array.isArray(data) ? data : Array.isArray(data?.options) ? data.options : []
      const options = list.map(normalizeOption).filter(Boolean)
      if (options.length > 0) {
        const question = Array.isArray(data) ? '' : String(data?.question ?? data?.title ?? '').trim()
        const multiple = Array.isArray(data) ? false : data?.multiple === true
        return { question, multiple, options }
      }
    } catch {
      // 不是合法 JSON，落到行解析（不算错误：作者可能写的是 `标签|说明` 行）
    }
  }
  const options = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith('#'))
    .map((line) => {
      const matched = line.match(LIST_ITEM_RE)
      const content = (matched ? matched[1] : line).trim()
      const [label, ...desc] = content.split('|')
      return normalizeOption({ label: (label || '').trim(), description: desc.join('|').trim() })
    })
    .filter(Boolean)
  return options.length > 0 ? { question: '', multiple: false, options } : null
}

// 摘掉选项围栏：返回清洗后的正文 + 第一个选项块（多个块只用第一个，避免同一屏两套按钮）
// 围栏语言名后的 multiple / multi 标记会把选项块强制标为多选
export function stripChoiceFence(text) {
  let choices = null
  const cleaned = String(text || '').replace(CHOICE_FENCE_RE, (_m, modifier, body) => {
    if (!choices) {
      const parsed = parseChoiceBody(body)
      if (parsed) {
        if (modifier) parsed.multiple = true
        choices = parsed
      }
    }
    return ''
  })
  return { text: cleaned, choices }
}

// 兜底解析：消息结尾的连续列表项 → 可点选项。
// 约束（缺一不可）：2~6 项、每项 1~60 字且不带句号、必须是消息结尾（后面没有正文）、
// 且列表上方那行像提问（问号结尾，或含「选一个 / 哪个 / 方向 / 要不要」这类字眼）。
// 目的是避开「改动四条：1. xxx 2. xxx」这类正文清单——那种清单上面是陈述句，不是提问。
export function parseTrailingChoices(text) {
  const lines = String(text || '').split(/\r?\n/)
  let cursor = lines.length - 1
  while (cursor >= 0 && !lines[cursor].trim()) cursor -= 1 // 跳过尾部空行
  let i = cursor
  const items = []
  for (; i >= 0; i -= 1) {
    const line = lines[i]
    if (!line.trim()) break
    const matched = line.match(LIST_ITEM_RE)
    if (!matched) break
    items.unshift(matched[1].trim())
  }
  if (items.length < OPTION_MIN_COUNT || items.length > OPTION_MAX_COUNT) return null
  if (items.some((label) => !label || label.length > OPTION_MAX_CHARS || /[。！]/.test(label))) return null
  // 问题行：列表上方最近的一行非空正文，剥掉常见 markdown 标记后截断 100 字
  let question = ''
  for (let j = i; j >= 0; j -= 1) {
    const line = lines[j].trim()
    if (!line) continue
    question = line
      .replace(/^[#>\s]+/, '')
      .replace(/\*\*|__|`/g, '')
      .replace(/[：:]$/, '')
      .trim()
      .slice(0, 100)
    break
  }
  // 提问特征：问号结尾，或含「选 / 哪个 / 方向 / 要不要」这类字眼；都不满足就认定是正文清单
  const looksLikeQuestion = /[？?]\s*$/.test(question) || /(选一个|选择一个|选哪|哪个|哪种|方向|要不要|请你选)/.test(question)
  if (!looksLikeQuestion) return null
  // 兜底解析的结尾短列表保持单选（不猜作者是否想多选）
  return { question, multiple: false, options: items.map((label) => normalizeOption(label)) }
}

// 正文切分：把 ```mermaid 与 ```openui-lang 围栏块摘出，其余按 markdown 渲染成 html 段。
// mermaid → { type:'mermaid', code }；openui-lang → { type:'openui', code, tree }，
// tree 为 parseOpenuiProgram 的结果（null 表示语法没解析过，渲染侧回落原文展示，内容不丢）。
// 正则与 mermaid 同款风格：大小写不敏感、容忍语言名后的空白。顺序即原文顺序，
// 渲染时按序插到同一个气泡里。
export function splitMermaidBlocks(text) {
  const src = String(text || '')
  const segments = []
  const re = /```(mermaid|openui-lang)[ \t]*\r?\n([\s\S]*?)```/gi
  let last = 0
  let matched
  while ((matched = re.exec(src)) !== null) {
    const before = src.slice(last, matched.index)
    if (before.trim()) segments.push({ type: 'html', html: renderMarkdown(before) })
    if (matched[1].toLowerCase() === 'mermaid') {
      segments.push({ type: 'mermaid', code: matched[2].trim() })
    } else {
      const code = matched[2].trim()
      segments.push({ type: 'openui', code, tree: parseOpenuiProgram(code) })
    }
    last = matched.index + matched[0].length
  }
  const tail = src.slice(last)
  if (tail.trim()) segments.push({ type: 'html', html: renderMarkdown(tail) })
  if (segments.length === 0 && src.trim()) segments.push({ type: 'html', html: renderMarkdown(src) })
  return segments
}

// ===== openui-lang 程序解析 =====
// openui-lang：一行一个 `name = Component(args)` 语句的 UI 描述语言（组件目录：
// Stack/Row/Card/Text/Badge/Callout/KeyValue/Table/Steps/Progress/Stat/Details/Choice/
// Input/DateInput/Slider/Button/Series/LineChart/BarChart）。
// 根约定：第一条有效语句必须是 `root = Stack([...])`，整棵组件树写在它的参数里；
// 后续语句即使合法也不参与渲染（解析它们只为保证语法整体合法）。
// 解析器零依赖（粘性正则 + 递归下降的手写扫描器），node 脚本可直接 import：
//   - 语法任何一步失败（缺括号、引号未闭合、裸变量引用等）整体返回 null，调用方回落
//     原文展示，绝不丢内容、绝不抛错（内部哨兵异常只做流程跳转，出口统一吞掉转 null）；
//   - 字符串支持单双引号与 \n \t \\ \" \uXXXX 等转义，未识别的转义原样保留不丢内容；
//   - 容忍注释行 //、空行、行尾分号、参数尾逗号（字符串内的 // 是普通字符，不受注释影响）。
// 节点形状：{ component: 'Card', args: [原始值...], children: [子节点...] }。
// children 是 args 中（含嵌套数组里）的全部子节点、按出现顺序展平，渲染层直接遍历；
// args 保留原始值（含普通对象参数），供 Button / 未知组件展示参数摘要。

// 哨兵异常：解析失败用它中断流程，出口统一转 null（对调用方绝不抛错）
const OU_PARSE_ERR = Symbol('openui-parse-error')
// 节点标记：区分「组件节点」与用户写的普通对象参数（如 Table 列配置对象），Symbol 不会被
// JSON.stringify 序列化，也不怕撞上用户对象里的同名字段
const OU_NODE_MARK = Symbol('openui-node')
// 语句 token 的粘性正则（exec 前设 lastIndex），避免逐字符 slice 造成的开销
const OU_IDENT_RE = /[A-Za-z_$][A-Za-z0-9_$]*/y
const OU_NUM_RE = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y
// 字符串常见转义映射；\uXXXX 与未知转义单独处理
const OU_STRING_ESCAPES = { n: '\n', t: '\t', r: '\r', b: '\b', f: '\f', v: '\v', '0': '\0', "'": "'", '"': '"', '\\': '\\' }

// 是否为解析产出的组件节点（供渲染层与摘要工具复用，不暴露 Symbol 本身）
export function isOpenuiNode(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && value[OU_NODE_MARK] === true
}

// children 收集：节点直接入列，数组递归展平（字符串/数字/普通对象参数不算子节点）
function ouCollectChildren(node, value) {
  if (isOpenuiNode(value)) {
    node.children.push(value)
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) ouCollectChildren(node, item)
  }
}

// openui-lang 程序 → 根节点（root = Stack），失败返回 null；详见上方块注释
export function parseOpenuiProgram(code) {
  if (typeof code !== 'string' || !code.trim()) return null
  const src = code
  const len = src.length
  let pos = 0

  // 跳过空白与 // 注释（到行尾）；只在 token 间隙调用，字符串内部的 // 不受影响
  function skipWs() {
    for (;;) {
      while (pos < len && /\s/.test(src[pos])) pos += 1
      if (src[pos] === '/' && src[pos + 1] === '/') {
        while (pos < len && src[pos] !== '\n') pos += 1
        continue
      }
      return
    }
  }

  function readIdent() {
    OU_IDENT_RE.lastIndex = pos
    const m = OU_IDENT_RE.exec(src)
    if (!m) throw OU_PARSE_ERR
    pos = OU_IDENT_RE.lastIndex
    return m[0]
  }

  // 字符串字面量：单双引号皆可；允许字符串内换行（引号未闭合会一路吃到 EOF 才失败）
  function readString() {
    const quote = src[pos]
    pos += 1
    let out = ''
    for (;;) {
      if (pos >= len) throw OU_PARSE_ERR
      const ch = src[pos]
      if (ch === quote) {
        pos += 1
        return out
      }
      if (ch === '\\') {
        pos += 1
        if (pos >= len) throw OU_PARSE_ERR
        const esc = src[pos]
        if (esc === 'u') {
          const hex = src.slice(pos + 1, pos + 5)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw OU_PARSE_ERR
          out += String.fromCharCode(parseInt(hex, 16))
          pos += 5
          continue
        }
        // 未知转义保留「反斜杠 + 字符」原文，绝不丢内容
        out += esc in OU_STRING_ESCAPES ? OU_STRING_ESCAPES[esc] : '\\' + esc
        pos += 1
        continue
      }
      out += ch
      pos += 1
    }
  }

  function makeNode(component, args) {
    const node = { component, args, children: [] }
    node[OU_NODE_MARK] = true
    for (const arg of args) ouCollectChildren(node, arg)
    return node
  }

  // 表达式：字符串 / 数组 / 对象 / 数字 / true / false / null / 组件调用。
  // 其它裸标识符（变量引用）不支持——宁可回落原文展示也不猜内容
  function parseValue() {
    skipWs()
    if (pos >= len) throw OU_PARSE_ERR
    const ch = src[pos]
    if (ch === '"' || ch === "'") return readString()
    if (ch === '[') {
      pos += 1
      const arr = []
      for (;;) {
        skipWs()
        if (src[pos] === ']') {
          pos += 1
          return arr
        }
        arr.push(parseValue())
        skipWs()
        if (src[pos] === ',') {
          pos += 1 // 消费逗号；逗号后循环顶部再看一眼，天然容忍尾逗号
          continue
        }
        if (src[pos] === ']') {
          pos += 1
          return arr
        }
        throw OU_PARSE_ERR
      }
    }
    if (ch === '{') {
      pos += 1
      const obj = {}
      for (;;) {
        skipWs()
        if (src[pos] === '}') {
          pos += 1
          return obj
        }
        const key = src[pos] === '"' || src[pos] === "'" ? readString() : readIdent()
        skipWs()
        if (src[pos] !== ':') throw OU_PARSE_ERR
        pos += 1
        obj[key] = parseValue()
        skipWs()
        if (src[pos] === ',') {
          pos += 1
          continue
        }
        if (src[pos] === '}') {
          pos += 1
          return obj
        }
        throw OU_PARSE_ERR
      }
    }
    if (ch === '-' || (ch >= '0' && ch <= '9')) {
      OU_NUM_RE.lastIndex = pos
      const m = OU_NUM_RE.exec(src)
      if (!m) throw OU_PARSE_ERR
      pos = OU_NUM_RE.lastIndex
      return Number(m[0])
    }
    const name = readIdent()
    skipWs()
    if (src[pos] === '(') {
      pos += 1
      const args = []
      for (;;) {
        skipWs()
        if (src[pos] === ')') {
          pos += 1
          return makeNode(name, args)
        }
        args.push(parseValue())
        skipWs()
        if (src[pos] === ',') {
          pos += 1
          continue
        }
        if (src[pos] === ')') {
          pos += 1
          return makeNode(name, args)
        }
        throw OU_PARSE_ERR
      }
    }
    if (name === 'true') return true
    if (name === 'false') return false
    if (name === 'null') return null
    throw OU_PARSE_ERR
  }

  // 一条语句：binding = Component(args)，语句尾容忍 `;`；`==` / `=>` 一律按语法坏处理
  function parseStatement() {
    skipWs()
    const binding = readIdent()
    skipWs()
    if (src[pos] !== '=' || src[pos + 1] === '=' || src[pos + 1] === '>') throw OU_PARSE_ERR
    pos += 1
    skipWs()
    const component = readIdent()
    skipWs()
    if (src[pos] !== '(') throw OU_PARSE_ERR
    pos += 1
    const args = []
    for (;;) {
      skipWs()
      if (src[pos] === ')') {
        pos += 1
        break
      }
      args.push(parseValue())
      skipWs()
      if (src[pos] === ',') {
        pos += 1
        continue
      }
      if (src[pos] === ')') {
        pos += 1
        break
      }
      throw OU_PARSE_ERR
    }
    skipWs()
    if (src[pos] === ';') pos += 1
    return { binding, node: makeNode(component, args) }
  }

  const statements = []
  try {
    for (;;) {
      skipWs()
      if (pos >= len) break
      statements.push(parseStatement())
    }
  } catch {
    // 哨兵异常（语法坏）与任何意外（超深嵌套的栈溢出等）统一回落 null，绝不抛错
    return null
  }
  if (statements.length === 0) return null
  const root = statements[0]
  if (root.binding !== 'root' || root.node.component !== 'Stack') return null
  return root.node
}

// 一条消息的渲染内容：先摘选项围栏，再判兜底选项，最后切流程图。
// 返回 { segments, choices }；choices 为 null 表示这条消息没有可点选项。
export function buildMessageContent(text) {
  const { text: cleaned, choices: fenced } = stripChoiceFence(text)
  const choices = fenced || parseTrailingChoices(cleaned)
  return { segments: splitMermaidBlocks(cleaned), choices }
}

// 多选回传文本拼接：按所选顺序取每项 value || label，修剪后忽略空值，用「、」连接。
// selectedOptions 为选项对象数组；全部为空时返回空串（调用方据此不发送）。
export function buildChoiceReply(choices, selectedOptions) {
  const list = Array.isArray(selectedOptions) ? selectedOptions : []
  const parts = []
  for (const opt of list) {
    const text = String(opt?.value || opt?.label || '').trim()
    if (text) parts.push(text)
  }
  return parts.join('、')
}

// 共享消息流构建：把 extractMessages 的结果转成按原顺序渲染的 flow 与整条消息的 choices。
// flow 步骤：
// - { kind: 'reasoning', text }：思考过程
// - { kind: 'tool', name, executed }：工具调用行（executed !== false 视为已执行）
// - { kind: 'text', parts }：正文段切分结果（markdown / mermaid / openui 分段）
// choices 仅助手消息解析（按整条消息 text 段 join 后走 buildMessageContent），用户消息恒为 null。
export function buildMessageFlow(message) {
  const segments = Array.isArray(message?.segments) ? message.segments : []
  const flow = []
  for (const seg of segments) {
    if (seg.type === 'reasoning') {
      if (seg.text) flow.push({ kind: 'reasoning', text: seg.text })
    } else if (seg.type === 'tool') {
      flow.push({ kind: 'tool', name: seg.name || '工具', executed: seg.executed !== false })
    } else if (seg.type === 'text') {
      const { segments: parts } = buildMessageContent(seg.text)
      flow.push({ kind: 'text', parts })
    }
  }
  const texts = Array.isArray(message?.texts) ? message.texts : []
  const choices = message?.role === 'assistant' ? buildMessageContent(texts.join('\n\n')).choices : null
  return { ...message, flow, choices }
}

// 可见性判断：开启隐藏时只保留含 text 段的消息（reasoning / tool 段不参与渲染）；
// 关闭隐藏时保留有任意段的消息。一条消息没有可显示内容时由调用方从可见列表剔除。
export function isMessageVisible(message, hideNoise) {
  const segments = Array.isArray(message?.segments) ? message.segments : []
  if (hideNoise) return segments.some((s) => s.type === 'text')
  return segments.length > 0
}
