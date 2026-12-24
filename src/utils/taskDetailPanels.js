// 会话关系图任务明细卡：岗位专项面板注册表与纯函数（零依赖，校验脚本可直接 import）
// 2026-12-23 用户确认设计：
// - 所有岗位共用「变更概览」（直接统计 node.files 的增删行与文件分类，不额外请求）
// - 专项面板沿用 git_admin 二级入口模式：默认收起，点开才拉数据，切换任务自动收起
// - 未注册的岗位不渲染专项面板，只展示通用变更概览

/** 岗位 key → 专项面板 key（未命中返回空串） */
export const TASK_PANEL_BY_ROLE = {
  git_admin: 'git-flow',
  dba: 'ddl',
  tester: 'receipt',
  frontend: 'receipt',
  backend: 'backend-change',
  architect: 'docs'
}

/**
 * 按岗位 key 解析专项面板 key；未知或非法入参返回空串（走通用变更概览）
 * @param {string} roleKey 岗位 key（sessionGraph 节点 roleKey）
 * @returns {string}
 */
export function taskPanelKeyOf(roleKey) {
  if (typeof roleKey !== 'string' || !roleKey) return ''
  return Object.prototype.hasOwnProperty.call(TASK_PANEL_BY_ROLE, roleKey) ? TASK_PANEL_BY_ROLE[roleKey] : ''
}

// 文件分类规则：按顺序匹配，命中即停（接口文档与文档优先，避免被语言扩展名误分）
const FILE_CATEGORY_RULES = [
  { key: 'http', label: '接口文档', test: (p) => p.endsWith('.http') },
  {
    key: 'test',
    label: '测试与校验',
    test: (p) => /(^|\/)(tests?|__tests__)\//.test(p) || /\.(test|spec)\.[^/]+$/.test(p) || /(^|\/)verify-[^/]+\.mjs$/.test(p)
  },
  { key: 'doc', label: '文档', test: (p) => /\.(md|mdx|txt)$/i.test(p) },
  {
    key: 'config',
    label: '配置',
    test: (p) => /\.(ya?ml|properties|json|toml|ini)$/i.test(p) || /(^|\/)\.env/.test(p)
  },
  { key: 'sql', label: '数据库', test: (p) => /\.sql$/i.test(p) || /(^|\/)(migration|migrations|ddl)\//i.test(p) },
  {
    key: 'route',
    label: '接口层',
    test: (p) => /(controller|router|routes?|handler|api|endpoints?)/i.test(p)
  },
  { key: 'service', label: '业务层', test: (p) => /(service|usecase|biz|domain)/i.test(p) },
  {
    key: 'data',
    label: '数据访问',
    test: (p) => /(mapper|dao|repository|repo|entity|model|dto|vo|schema)/i.test(p)
  },
  { key: 'frontend', label: '前端', test: (p) => /\.(vue|tsx|jsx|css|scss|less)$/i.test(p) },
  { key: 'other', label: '其它', test: () => true }
]

// 路径归一：反斜杠转正斜杠、去末尾斜杠、转小写（仅用于规则匹配）
function normalizePathForRule(file) {
  return String(file || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
}

/**
 * 单文件分类：返回 { key, label }
 * @param {string} file 文件路径
 */
export function classifyFilePath(file) {
  const p = normalizePathForRule(file)
  const hit = FILE_CATEGORY_RULES.find((r) => r.test(p))
  return hit ? { key: hit.key, label: hit.label } : { key: 'other', label: '其它' }
}

// 数值归一：非法或负数归零
function countOf(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0
}

/**
 * 变更概览：统计生成文件的文件数、增删行数与分类分布
 * @param {Array<{file?:string, additions?:number, deletions?:number, status?:string}>} files
 * @returns {{ fileCount:number, additions:number, deletions:number, categories:Array<{key:string,label:string,count:number,additions:number,deletions:number}> }}
 */
export function buildChangeSummary(files) {
  const list = Array.isArray(files) ? files.filter((f) => f && typeof f.file === 'string' && f.file.trim()) : []
  let additions = 0
  let deletions = 0
  const map = new Map()
  for (const f of list) {
    const a = countOf(f.additions)
    const d = countOf(f.deletions)
    additions += a
    deletions += d
    const cat = classifyFilePath(f.file)
    const prev = map.get(cat.key) || { key: cat.key, label: cat.label, count: 0, additions: 0, deletions: 0 }
    prev.count += 1
    prev.additions += a
    prev.deletions += d
    map.set(cat.key, prev)
  }
  const categories = [...map.values()].sort((x, y) => (y.count - x.count) || x.label.localeCompare(y.label))
  return { fileCount: list.length, additions, deletions, categories }
}

// 路由候选规则（只从 patch 新增行里找，只作候选提示，不承诺为真实生效路由）
const ROUTE_RULES = [
  // 注解式：@GetMapping("/x") / @RequestMapping(value = "/x")
  (line) => {
    const m = line.match(/@(Get|Post|Put|Delete|Patch|Request)Mapping\s*\(([^)]*)\)/)
    if (!m) return null
    const raw = m[1].toLowerCase() === 'request' ? 'REQUEST' : m[1].toUpperCase()
    const pm = m[2].match(/["']([^"']*)["']/)
    return { method: raw, path: pm ? pm[1] : '' }
  },
  // 链式注册：app.get('/x' / router.post('/x' / bp.get('/x'
  (line) => {
    const m = line.match(/\b(?:app|router|bp|server|api)\.(get|post|put|delete|patch|route)\(\s*['"`]([^'"`]+)['"`]/i)
    if (!m) return null
    return { method: m[1].toUpperCase(), path: m[2] }
  }
]

/**
 * 从文件差异 patch 的新增行中提取路由声明候选（去重，最多 limit 条）
 * @param {Array<{file?:string, patch?:string}>} files
 * @param {number} [limit]
 * @returns {Array<{method:string, path:string, file:string}>}
 */
export function extractRouteCandidates(files, limit = 20) {
  const max = typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 20
  const list = Array.isArray(files) ? files : []
  const seen = new Set()
  const out = []
  for (const f of list) {
    if (!f || typeof f.file !== 'string' || typeof f.patch !== 'string' || !f.patch) continue
    for (const raw of f.patch.split('\n')) {
      if (!raw.startsWith('+') || raw.startsWith('+++')) continue
      const line = raw.slice(1).trim()
      if (!line) continue
      for (const rule of ROUTE_RULES) {
        const hit = rule(line)
        if (!hit) continue
        const key = `${hit.method} ${hit.path} ${f.file}`
        if (seen.has(key)) break
        seen.add(key)
        out.push({ method: hit.method, path: hit.path, file: f.file })
        break
      }
      if (out.length >= max) return out
    }
  }
  return out
}

/**
 * DDL 审计条目匹配当前任务：
 * 优先按 sessionID 精确匹配；无精确命中时按任务时间窗（created ~ updated）兜底并标记 inferred
 * @param {Array<{sessionID?:string, createdAt?:number}>} entries ddl.list 返回条目（createdAt 倒序）
 * @param {{ sessionID?:string, created?:number|null, updated?:number|null }} target
 * @returns {{ entries:Array, inferred:boolean }}
 */
export function matchDdlEntries(entries, target) {
  const list = Array.isArray(entries) ? entries.filter((e) => e && typeof e === 'object') : []
  const sid = target && typeof target.sessionID === 'string' ? target.sessionID : ''
  if (sid) {
    const exact = list.filter((e) => e.sessionID === sid)
    if (exact.length > 0) return { entries: exact, inferred: false }
  }
  const created = target && typeof target.created === 'number' && Number.isFinite(target.created) ? target.created : null
  const updatedRaw = target && typeof target.updated === 'number' && Number.isFinite(target.updated) ? target.updated : null
  const updated = updatedRaw !== null && created !== null && updatedRaw >= created ? updatedRaw : created
  if (created !== null && updated !== null) {
    const inWindow = list.filter((e) => {
      const ts = typeof e.createdAt === 'number' && Number.isFinite(e.createdAt) ? e.createdAt : null
      return ts !== null && ts >= created && ts <= updated
    })
    if (inWindow.length > 0) return { entries: inWindow, inferred: true }
  }
  return { entries: [], inferred: false }
}

// 取最新一条助手消息正文（只拼 text 段，跳过思考与工具段）
function latestAssistantText(rows, maxChars) {
  const list = Array.isArray(rows) ? rows : []
  const candidates = []
  list.forEach((m, index) => {
    if (!m || typeof m !== 'object' || m.type !== 'assistant') return
    const content = Array.isArray(m.content) ? m.content : []
    const text = content
      .filter((seg) => seg && seg.type === 'text' && typeof seg.text === 'string')
      .map((seg) => seg.text)
      .join('\n')
      .trim()
    if (!text) return
    const created = typeof m?.time?.created === 'number' && Number.isFinite(m.time.created) ? m.time.created : null
    candidates.push({ text, created, index })
  })
  if (candidates.length === 0) return ''
  candidates.sort((a, b) => {
    if (a.created === null && b.created === null) return b.index - a.index
    if (a.created === null) return 1
    if (b.created === null) return -1
    if (a.created !== b.created) return b.created - a.created
    return b.index - a.index
  })
  const limit = typeof maxChars === 'number' && Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 6000
  const text = candidates[0].text
  return text.length > limit ? `${text.slice(0, limit)}…` : text
}

/**
 * 取该任务会话最新一条助手回执正文（供测试/前端面板解析 PASS/FAIL 与展示原文）
 * @param {Array} rows message.list 原始消息数组
 * @param {number} [maxChars]
 * @returns {string}
 */
export function latestAssistantReceipt(rows, maxChars = 6000) {
  return latestAssistantText(rows, maxChars)
}

/**
 * 解析回执文本中的验证信号：PASS/FAIL 行数、汇总计数与失败条目
 * @param {string} text 助手回执正文
 * @returns {{ passCount:number, failCount:number, hasSignal:boolean, failures:string[], summary:string }}
 */
export function parseReceiptText(text) {
  const src = typeof text === 'string' ? text : ''
  if (!src.trim()) return { passCount: 0, failCount: 0, hasSignal: false, failures: [], summary: '' }
  const lines = src.split('\n').map((l) => l.trim()).filter(Boolean)
  let passLines = 0
  let failLines = 0
  const failures = []
  for (const line of lines) {
    if (/^(PASS\b|PASS[:：]|✓)/i.test(line)) {
      passLines += 1
    } else if (/^(FAIL\b|FAIL[:：]|✗|×)/i.test(line)) {
      failLines += 1
      if (failures.length < 5) failures.push(line.slice(0, 160))
    }
  }
  // 汇总计数：如「共 174 项 PASS，0 项 FAIL」「12 passed, 1 failed」
  const passMatch = src.match(/(\d+)\s*项\s*PASS/i) || src.match(/(\d+)\s*passed\b/i)
  const failMatch = src.match(/(\d+)\s*项\s*FAIL/i) || src.match(/(\d+)\s*failed\b/i)
  const passCount = Math.max(passLines, passMatch ? Number(passMatch[1]) || 0 : 0)
  const failCount = Math.max(failLines, failMatch ? Number(failMatch[1]) || 0 : 0)
  const hasSignal = passCount > 0 || failCount > 0
  return {
    passCount,
    failCount,
    hasSignal,
    failures,
    summary: hasSignal ? `${passCount} 项通过 / ${failCount} 项失败` : ''
  }
}

/**
 * 从 patch 新增行提取 Markdown 标题大纲（# ~ ####，去重，最多 limit 条）
 * @param {string} patch
 * @param {number} [limit]
 * @returns {string[]}
 */
export function extractMarkdownOutline(patch, limit = 8) {
  const max = typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 8
  if (typeof patch !== 'string' || !patch) return []
  const seen = new Set()
  const out = []
  for (const raw of patch.split('\n')) {
    if (!raw.startsWith('+') || raw.startsWith('+++')) continue
    const line = raw.slice(1).trim()
    const m = line.match(/^(#{1,4})\s+(.+)$/)
    if (!m) continue
    const heading = `${m[1]} ${m[2].trim()}`
    if (seen.has(heading)) continue
    seen.add(heading)
    out.push(heading)
    if (out.length >= max) break
  }
  return out
}

// 递归展开文档树：取全部文件节点（isDir 为 false）
function collectDocFiles(nodes, out) {
  if (!Array.isArray(nodes)) return
  for (const n of nodes) {
    if (!n || typeof n !== 'object') continue
    if (n.isDir) {
      collectDocFiles(n.children, out)
    } else if (typeof n.path === 'string') {
      out.push({
        label: typeof n.label === 'string' ? n.label : n.path,
        path: n.path,
        rootId: typeof n.rootId === 'string' ? n.rootId : '',
        mtime: typeof n.mtime === 'number' ? n.mtime : null
      })
    }
  }
}

/**
 * 从 docs.tree 分组中筛出「方案文档」分组里与项目名匹配的文档（最多 limit 条）
 * @param {Array} groups docs.tree 返回的 groups
 * @param {string} keyword 项目名（当前项目目录末段）
 * @param {number} [limit]
 * @returns {Array<{label:string, path:string, rootId:string, mtime:number|null}>}
 */
export function filterProjectDocs(groups, keyword, limit = 10) {
  const kw = typeof keyword === 'string' ? keyword.trim().toLowerCase() : ''
  if (!kw || !Array.isArray(groups)) return []
  const max = typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? Math.floor(limit) : 10
  // 优先「方案文档 / 项目文档」分组；未命中时退回全部分组
  const schemeGroups = groups.filter(
    (g) => g && (String(g.rootId || '').toLowerCase().includes('project') || /方案|项目文档/.test(String(g.label || '')))
  )
  const pool = schemeGroups.length > 0 ? schemeGroups : groups
  const all = []
  for (const g of pool) {
    const nodes = g && Array.isArray(g.children) ? g.children : []
    const acc = []
    collectDocFiles(nodes, acc)
    for (const d of acc) all.push({ ...d, rootId: d.rootId || (g.rootId || '') })
  }
  const hit = all.filter((d) => d.path.toLowerCase().includes(kw) || d.label.toLowerCase().includes(kw))
  return hit.slice(0, max)
}
