// Agent 定义文件（<configHome>/agents/<name>.md）的 frontmatter 解析与序列化。
//
// 实测依据（OpenCode 2.3.2，见 task-7-report）：
// - GET /api/agent 返回的 permissions 是服务端合成的扁平规则数组 [{ action, resource, effect }]；
// - agent .md 文件 frontmatter 里结构化权限的合法键是 permissions（Permission.Ruleset 数组，
//   effect 支持 allow/deny/ask）；存量文件常见 permission:（单数嵌套对象，schema 已标 deprecated）。
//
// 解析策略：只提取认识的结构化字段（mode / description / model / permissions 数组），
// 其余顶层键（含 deprecated 的 permission 嵌套块、注释、未知键）整块原样保留进 extraRaw，
// 序列化时原样写回——保证编辑不改丢用户手写的任何字段。

// agent name 白名单（与插件侧 agents.ts 的 AGENT_NAME_RE 同一规则，前端先行校验减少无效请求）
export const AGENT_NAME_RE = /^[\w-]+$/

// permissions 规则条目的合法 effect（Permission.Effect 枚举，openapi 实测）
export const EFFECT_OPTIONS = ['allow', 'deny', 'ask']

// 顶层 policies（策略规则）的 action 枚举（oc-schema.json Config.InfoEncoded.policies 实测，11 个）
export const POLICY_ACTION_OPTIONS = [
  'provider.use',
  'tool.use',
  'experimental.tool.auto',
  'experimental.permission.save',
  'experimental.server.pair',
  'integration.connect',
  'integration.use',
  'mcp.use',
  'skill.use',
  'plugin.use',
  'websearch.use'
]

// 顶层 policies 的 effect 只有 allow/deny（不含 ask，与 agent permissions 不同）
export const POLICY_EFFECT_OPTIONS = ['allow', 'deny']

// 结构化提取的 frontmatter 键（其余键原样进 extraRaw）
const KNOWN_KEYS = ['mode', 'description', 'model', 'permissions']
// YAML 双引号标量解包：整值被双引号包裹时还原转义序列（与序列化互逆）
function unquote(value) {
  const v = value
  if (v.length >= 2 && v.startsWith('"') && v.endsWith('"')) {
    const inner = v.slice(1, -1)
    let out = ''
    for (let i = 0; i < inner.length; i++) {
      const ch = inner[i]
      if (ch !== '\\') {
        out += ch
        continue
      }
      const next = inner[++i]
      if (next === undefined) break
      if (next === 'n') out += '\n'
      else if (next === 't') out += '\t'
      else out += next
    }
    return out
  }
  // YAML 单引号标量：'' 转义为 '
  if (v.length >= 2 && v.startsWith("'") && v.endsWith("'")) {
    return v.slice(1, -1).replace(/''/g, "'")
  }
  return v
}

// YAML 双引号标量编码：含换行/引号/反斜杠的值转义后物理单行（与插件侧 encodeFrontmatterValue 同规则）
function quoteIfNeeded(value) {
  if (!/[\n"\\]/.test(value)) return value
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\t/g, '\\t')
  return `"${escaped}"`
}

// 剥 YAML 行内注释（" #" 后的内容）：带引号的值先找配对引号，引号内的 # 不是注释
function stripComment(value) {
  const v = value.trim()
  if (v.startsWith('"')) {
    // 扫到配对的双引号为止（\" 转义不结束字符串）；引号外若有内容即为注释，直接剥掉
    for (let i = 1; i < v.length; i++) {
      if (v[i] === '\\') {
        i += 1
        continue
      }
      if (v[i] === '"') return v.slice(0, i + 1)
    }
    return v
  }
  if (v.startsWith("'")) {
    const close = v.indexOf("'", 1)
    if (close > 0) return v.slice(0, close + 1)
    return v
  }
  const idx = v.indexOf(' #')
  return idx >= 0 ? v.slice(0, idx).trim() : v
}

/**
 * 尝试把 permissions 块（`- action: x` 形式的列表行）解析成规则数组。
 * 形状不符（嵌套对象、标量、未知字段等）返回 null，由调用方整块归入 extraRaw。
 */
function parseRulesBlock(blockLines) {
  const rules = []
  let current = null
  for (const line of blockLines) {
    // 空行跳过
    if (line.trim() === '') continue
    // 新记录开始：`- action: value`（- 后直接跟键值对）
    const newItem = /^\s*-\s+([\w]+):\s*(.*)$/.exec(line)
    if (newItem) {
      if (current) rules.push(current)
      current = { [newItem[1]]: unquote(stripComment(newItem[2])) }
      continue
    }
    // 记录的后续字段：`  resource: value`
    const field = /^\s+([\w]+):\s*(.*)$/.exec(line)
    if (field && current) {
      current[field[1]] = unquote(stripComment(field[2]))
      continue
    }
    // 无法理解的行：整块判为不受支持
    return null
  }
  if (current) rules.push(current)
  // 每条规则必须是 action/resource/effect 三字段齐全且 effect 合法（Permission.Rule 形状）
  for (const rule of rules) {
    const keys = Object.keys(rule)
    if (
      keys.length !== 3 ||
      !keys.includes('action') ||
      !keys.includes('resource') ||
      !keys.includes('effect') ||
      !EFFECT_OPTIONS.includes(rule.effect)
    ) {
      return null
    }
  }
  return rules
}

/**
 * 解析 agent 定义文件全文。
 * 返回：
 * - hasFrontmatter：是否有 `---` frontmatter 块
 * - mode / description / model：结构化字段（没有则 undefined）
 * - permissions：解析成功的规则数组；frontmatter 里没有该键时为 undefined；
 *   存在但形状不受支持时为 null（UI 提示用原文编辑，序列化时不会覆盖它）
 * - extraRaw：不认识的 frontmatter 行块原样文本（序列化时写回，保证不丢字段）
 * - unsupportedKeys：frontmatter 里存在但形状不受结构化编辑的键
 *   （多行块标量、嵌套对象等）——UI 禁用对应输入框，序列化跳过该键避免与 raw 重复
 * - body：frontmatter 之外的正文
 */
export function parseAgentFile(text) {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!match) {
    return { hasFrontmatter: false, mode: undefined, description: undefined, model: undefined, permissions: undefined, extraRaw: '', unsupportedKeys: [], body: text }
  }
  const lines = match[1].split(/\r?\n/)
  const result = { hasFrontmatter: true, mode: undefined, description: undefined, model: undefined, permissions: undefined, extraRaw: '', unsupportedKeys: [], body: '' }
  const rawLines = []
  // 收集从 i 行开始的缩进续行块，返回块尾行号（不收集时返回 i）
  function collectIndented(start) {
    let j = start
    while (j < lines.length && (lines[j].startsWith(' ') || lines[j].startsWith('\t'))) {
      rawLines.push(lines[j])
      j += 1
    }
    return j
  }
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    // 顶层键行：无缩进的 `key:` 或 `key: value`
    const topKey = /^([\w][\w-]*):(.*)$/.exec(line)
    if (!topKey) {
      // 注释行、空行等游离行：原样保留
      rawLines.push(line)
      i += 1
      continue
    }
    const key = topKey[1]
    const inlineVal = stripComment(topKey[2])
    if (KNOWN_KEYS.includes(key)) {
      if (key === 'permissions') {
        // permissions 块：收集后续缩进行（直到下一个顶层键或块尾）
        if (inlineVal === '') {
          const block = []
          let j = i + 1
          while (j < lines.length && (lines[j].startsWith(' ') || lines[j].startsWith('\t'))) {
            block.push(lines[j])
            j += 1
          }
          const rules = parseRulesBlock(block)
          if (rules) {
            result.permissions = rules
          } else {
            // 形状不受支持（如嵌套对象）：整块进 raw，permissions 置 null 提示 UI
            result.permissions = null
            result.unsupportedKeys.push('permissions')
            rawLines.push(line)
            rawLines.push(...block)
          }
          // 两种分支的下一个扫描位置都是块尾 j
          i = j
          continue
        }
        // 行内值（如 permissions: [...] 流式写法）：不解析，原样保留
        result.permissions = null
        result.unsupportedKeys.push('permissions')
        rawLines.push(line)
        i += 1
        continue
      }
      // 单行值：先确认没有缩进续行——有续行（块标量/折叠标量）时不能只取第一行，
      // 否则主行与续行分离会损坏 YAML 挂靠关系（保存丢数据），整块降级为 raw
      const hasContinuation = i + 1 < lines.length && (lines[i + 1].startsWith(' ') || lines[i + 1].startsWith('\t'))
      if (inlineVal !== '' && !hasContinuation) {
        result[key] = unquote(inlineVal)
        i += 1
        continue
      }
      // 结构化键形状不受支持（空值+缩进块 / 行值+缩进续行）：原样保留并禁编辑
      result.unsupportedKeys.push(key)
      rawLines.push(line)
      i += 1
      i = collectIndented(i)
      continue
    }
    // 未知顶层键：本行 + 缩进续行整块原样保留
    rawLines.push(line)
    i += 1
    i = collectIndented(i)
  }
  result.extraRaw = rawLines.join('\n')
  // 块结束后通常紧跟空行，剥掉一个起始空行让 body 从正文开始
  result.body = text.slice(match[0].length).replace(/^\r?\n\r?\n/, '')
  return result
}

/**
 * 序列化 agent 定义文件：frontmatter（extraRaw 原样 + 结构化字段）+ 正文。
 * 结构化字段固定顺序 mode / description / model / permissions；
 * extraRaw 原样块在前（保持用户文件的字段顺序感）。
 */
export function serializeAgentFile(parsed) {
  const fmLines = []
  if (parsed.extraRaw.trim() !== '') fmLines.push(...parsed.extraRaw.split('\n'))
  const blocked = parsed.unsupportedKeys || []
  // unsupportedKeys 里的键不序列化：原值已在 extraRaw 原样保留，重复写会产生同名键
  if (parsed.mode !== undefined && parsed.mode !== '' && !blocked.includes('mode')) fmLines.push(`mode: ${parsed.mode}`)
  if (parsed.description !== undefined && parsed.description !== '' && !blocked.includes('description')) fmLines.push(`description: ${quoteIfNeeded(parsed.description)}`)
  if (parsed.model !== undefined && parsed.model !== '' && !blocked.includes('model')) fmLines.push(`model: ${parsed.model}`)
  // permissions 是 null（不受支持的原文块）或不支持列表里时不在此序列化——它已在 extraRaw 里原样保留
  if (Array.isArray(parsed.permissions) && !blocked.includes('permissions')) {
    if (parsed.permissions.length === 0) {
      fmLines.push('permissions: []')
    } else {
      fmLines.push('permissions:')
      for (const rule of parsed.permissions) {
        fmLines.push(`  - action: ${quoteIfNeeded(rule.action)}`)
        fmLines.push(`    resource: ${quoteIfNeeded(rule.resource)}`)
        fmLines.push(`    effect: ${rule.effect}`)
      }
    }
  }
  const head = fmLines.length > 0 ? `---\n${fmLines.join('\n')}\n---\n\n` : ''
  let body = parsed.body || ''
  if (body !== '' && !body.endsWith('\n')) body += '\n'
  return head + body
}

/** 新建 agent 的文件模板：mode 默认 all（主对话与子任务都可用），description 占位 */
export function newAgentTemplate(name, description) {
  return serializeAgentFile({
    hasFrontmatter: true,
    mode: 'all',
    description: description || `${name} 的用途描述`,
    model: undefined,
    permissions: undefined,
    extraRaw: '',
    unsupportedKeys: [],
    body: `<!-- ${name} 的系统提示（正文即 agent 的 system prompt） -->\n`
  })
}

// ===== 人格特征解析（Agent 配置页卡片/抽屉展示链路用，2026-12-16）=====

// 已知岗位词列表：剥 personaName 前缀用，必须按长度降序匹配——
// 保证「前端工程师」不被更短的「前端开发」抢先剥错前缀
const PERSONA_ROLE_WORDS = [
  '首席技术官',
  '前端工程师',
  '后端工程师',
  '测试工程师',
  '文档工程师',
  '运维工程师',
  '仓库管理员',
  '前端开发',
  '后端开发',
  '安全审计',
  '项目经理',
  '架构师',
  'DBA',
  '测试'
]

// 写死人格名兜底表（2026-12-17）：id → 中文名，值来自现网 agent 文件实测——
// 动态解析（extractPersona / 工位卡快照预拉）因 RPC 异常、文件拒载拿不到结果时，
// 卡片仍能显示中文名；动态解析结果优先，此表只兜空值，不覆盖解析成功的人名。
// lizhengkai_skill 正文无人格特征段，中文名「小k」由用户 2026-12-17 指定写死
export const FALLBACK_PERSONA_NAMES = {
  backend_dev: '吴八哥',
  db_admin: '嘉索颖',
  frontend_dev: '李小跳',
  git_admin: '葛提交',
  lizhengkai_skill: '小k',
  penetration_test: '谢永利',
  skill_creator: '李大壮'
}

/**
 * 从 agent 定义文件正文（无 frontmatter 的原始文本）解析「## 人格特征」小节。
 * 返回 { personaName, persona }：
 * - persona：标题行之后到下一个行首「## 」标题（或文末）之间的文本，trim 首尾空行、内部换行保留；
 * - personaName：persona 首句「你是「小K研发团队」的<岗位><人名>。」中剥掉开头岗位词后的剩余部分。
 * 未命中标题、正文非字符串或空串 → { personaName: '', persona: '' }（调用方按空值降级不渲染）。
 */
export function extractPersona(body) {
  if (typeof body !== 'string' || body === '') return { personaName: '', persona: '' }
  // /\r?\n/ 拆行顺带把 CRLF 归一为 LF：persona 内部换行统一，展示端 pre-line 渲染不受换行风格影响
  const lines = body.split(/\r?\n/)
  // 定位标题行：行首「## 人格特征」（允许 ## 后空格数与行尾空白变化，前导空格的嵌套标题不算）
  let start = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^##\s*人格特征\s*$/.test(lines[i])) {
      start = i
      break
    }
  }
  if (start === -1) return { personaName: '', persona: '' }
  // 小节终止：下一个行首 ## 标题或文末；### 深层子标题不算终止（保留在小节内）
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^##(\s|$)/.test(lines[i])) {
      end = i
      break
    }
  }
  const persona = lines.slice(start + 1, end).join('\n').trim()
  // 人名：首句固定句式「你是「小K研发团队」的<岗位><人名>。」，按最长优先剥掉开头岗位词；
  // 捕获组可能有排版空格（如「的 DBA 嘉索颖」捕获 " DBA 嘉索颖"），剥词前后都 trim 才能命中词表
  let personaName = ''
  const nameMatch = persona.match(/你是「小K研发团队」的(.+?)。/)
  if (nameMatch) {
    let rest = nameMatch[1].trim()
    for (const word of PERSONA_ROLE_WORDS) {
      if (rest.startsWith(word)) {
        rest = rest.slice(word.length).trim()
        break
      }
    }
    personaName = rest.trim()
  }
  return { personaName, persona }
}
