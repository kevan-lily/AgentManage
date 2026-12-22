// 会话关系图纯函数（会话全屏关系流程图页数据层）
// 零依赖、可被 Node 校验脚本直接 import；数据来自 OpenCode 只读接口
// （session.get / session.list(parentID) / session.active / session.diff / message.list）。
// 字段口径与边界规则见 docs/superpowers/specs/2026-12-18-session-graph-fullscreen-design.md；
// 横向时间站点（方案 K）口径见 docs/superpowers/specs/2026-12-22-session-graph-time-stations-design.md。

// 四种状态元数据：徽章文案与色调标识（供组件与断言共用）
export const GRAPH_STATUS = {
  running: { label: '运行中', tone: 'running' },
  completed: { label: '已完成', tone: 'completed' },
  failed: { label: '失败', tone: 'failed' },
  waiting: { label: '等待中', tone: 'waiting' }
}

// agent id → 岗位模板 key（与 constants/agentRoles.js 的 AGENT_ROLES.key 对齐）
export const AGENT_ROLE_MAP = {
  lizhengkai_skill: 'cto',
  frontend_dev: 'frontend',
  backend_dev: 'backend',
  penetration_test: 'tester',
  db_admin: 'dba',
  git_admin: 'git_admin',
  skill_creator: 'architect'
}

// 岗位 key → 中文岗位名（岗位特色动效与标签共用）
export const ROLE_LABELS = {
  cto: '首席技术官',
  frontend: '前端工程师',
  backend: '后端工程师',
  tester: '测试工程师',
  dba: 'DBA',
  git_admin: 'Git 管理员',
  architect: '架构师',
  generic: '通用代理'
}

// 首席技术官 agent id（岗位 key cto）：关系图页任务筛选与默认任务定位口径
export const CTO_AGENT_ID = 'lizhengkai_skill'

// 岗位 key → 主色（与 agentRoles.js 的 AGENT_ROLES 配色一致，避免跨模块读取整表）
export const ROLE_COLORS = {
  cto: '#B8860B',
  frontend: '#409EFF',
  backend: '#67C23A',
  tester: '#F56C6C',
  dba: '#909399',
  git_admin: '#EB2F96',
  architect: '#8B5CF6',
  generic: '#13C2C2'
}

// 有限数值判定：排除 NaN / Infinity / 字符串 / null
function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v)
}

// agent id → 岗位 key；未命中或非法入参返回空串
export function roleKeyOfAgent(agentId) {
  if (typeof agentId !== 'string' || !agentId) return ''
  return AGENT_ROLE_MAP[agentId] || ''
}

// agent id → 专属特效类型：命中岗位 key，否则通用装饰 generic
export function roleFxOfAgent(agentId) {
  return roleKeyOfAgent(agentId) || 'generic'
}

// agent id → 中文岗位名：未命中返回「通用代理」
export function roleLabelOfAgent(agentId) {
  const key = roleKeyOfAgent(agentId)
  if (key) return ROLE_LABELS[key] || ROLE_LABELS.generic
  return ROLE_LABELS.generic
}

// 岗位主色：命中映射取岗位色，未命中取通用青色
export function roleColorOfAgent(agentId) {
  const key = roleKeyOfAgent(agentId)
  return ROLE_COLORS[key] || ROLE_COLORS.generic
}

/**
 * 子会话状态判定（优先级：运行中映射 > outcome > 时间兜底 > 等待中）
 * @param {object} session SessionInfo（容忍缺字段/非对象）
 * @param {object} activeMap session.active() 的运行中映射 { [id]: { type: 'running' } }
 * @returns {'running'|'completed'|'failed'|'waiting'}
 */
export function sessionStatusOf(session, activeMap) {
  if (!session || typeof session !== 'object') return 'waiting'
  const id = session.id
  if (typeof id !== 'string' || !id) return 'waiting'
  const active = activeMap && typeof activeMap === 'object' ? activeMap : {}
  if (active[id] && active[id].type === 'running') return 'running'
  const outcome = session.outcome
  if (outcome === 'failed' || outcome === 'interrupted') return 'failed'
  if (outcome === 'succeeded') return 'completed'
  const t = session.time && typeof session.time === 'object' ? session.time : {}
  const idle = isFiniteNumber(t.idle) ? t.idle : null
  const busy = isFiniteNumber(t.busy) ? t.busy : null
  if (idle !== null && (busy === null || idle >= busy)) return 'completed'
  if (busy !== null && (idle === null || busy > idle)) return 'running'
  return 'waiting'
}

/**
 * 归一 session.diff 返回：兼容数组与 { data: [] } 包装，逐字段兜底
 * @returns {Array<{file:string, additions:number, deletions:number, status:'added'|'modified'|'deleted', patch:string}>}
 */
export function normalizeFiles(diffRes) {
  let raw = []
  if (Array.isArray(diffRes)) raw = diffRes
  else if (diffRes && typeof diffRes === 'object' && Array.isArray(diffRes.data)) raw = diffRes.data
  const list = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    if (typeof item.file !== 'string' || !item.file.trim()) continue
    const status = item.status === 'added' || item.status === 'deleted' || item.status === 'modified'
      ? item.status
      : 'modified'
    list.push({
      file: item.file,
      additions: isFiniteNumber(item.additions) ? item.additions : 0,
      deletions: isFiniteNumber(item.deletions) ? item.deletions : 0,
      status,
      patch: typeof item.patch === 'string' ? item.patch : ''
    })
  }
  return list
}

/**
 * 会话耗时（毫秒）：created 非法返回 null；运行中终点取 now；
 * 终态依次取 idle、updated、now；终点早于起点返回 null。
 * @param {object} session SessionInfo
 * @param {number} now 当前时间戳
 * @param {string} status 可选：已知状态（页面传入，避免重复判定）
 */
export function durationOf(session, now = Date.now(), status = '') {
  if (!session || typeof session !== 'object') return null
  const t = session.time && typeof session.time === 'object' ? session.time : {}
  if (!isFiniteNumber(t.created)) return null
  const created = t.created
  const effectiveStatus = typeof status === 'string' && status ? status : sessionStatusOf(session, {})
  const current = isFiniteNumber(now) ? now : Date.now()
  let end
  if (effectiveStatus === 'running') {
    end = current
  } else if (isFiniteNumber(t.idle)) {
    end = t.idle
  } else if (isFiniteNumber(t.updated)) {
    end = t.updated
  } else {
    end = current
  }
  return end >= created ? end - created : null
}

// 耗时格式化：不足 1 秒 / N 秒 / M 分 S 秒 / H 小时 M 分；非法返回空串
export function formatDuration(ms) {
  if (!isFiniteNumber(ms) || ms < 0) return ''
  if (ms < 1000) return '不足 1 秒'
  const totalSec = Math.floor(ms / 1000)
  if (totalSec < 60) return `${totalSec} 秒`
  const totalMin = Math.floor(totalSec / 60)
  if (totalMin < 60) {
    const sec = totalSec % 60
    return sec ? `${totalMin} 分 ${sec} 秒` : `${totalMin} 分`
  }
  const hours = Math.floor(totalMin / 60)
  const mins = totalMin % 60
  return mins ? `${hours} 小时 ${mins} 分` : `${hours} 小时`
}

// 单个会话 → 图谱节点（字段归一与兜底）
function nodeOf(session, activeMap, now) {
  const s = session && typeof session === 'object' ? session : {}
  const status = sessionStatusOf(s, activeMap)
  const agent = typeof s.agent === 'string' ? s.agent : ''
  const t = s.time && typeof s.time === 'object' ? s.time : {}
  const title = typeof s.title === 'string' && s.title.trim() ? s.title : '未命名任务'
  return {
    id: typeof s.id === 'string' ? s.id : '',
    title,
    agent,
    status,
    roleKey: roleKeyOfAgent(agent),
    fx: roleFxOfAgent(agent),
    roleLabel: roleLabelOfAgent(agent),
    color: roleColorOfAgent(agent),
    created: isFiniteNumber(t.created) ? t.created : null,
    updated: isFiniteNumber(t.updated) ? t.updated : null,
    durationMs: durationOf(s, now, status),
    files: []
  }
}

/**
 * 构建关系图数据：根节点 + 按创建时间升序的子节点 + 四态统计
 * 不修改入参数组；created 缺失或非法排最后，同值按 id 升序。
 * @param {{ root?: object|null, children?: object[], activeMap?: object, now?: number }} input
 */
export function buildSessionGraph(input = {}) {
  const { root = null, children = [], activeMap = {}, now = Date.now() } = input && typeof input === 'object' ? input : {}
  const rootNode = root && typeof root === 'object' ? nodeOf(root, activeMap, now) : null
  const rawChildren = Array.isArray(children) ? children : []
  const childNodes = rawChildren
    .filter((c) => c && typeof c === 'object')
    .map((c) => nodeOf(c, activeMap, now))
  childNodes.sort((a, b) => {
    if (a.created === null && b.created === null) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    if (a.created === null) return 1
    if (b.created === null) return -1
    if (a.created !== b.created) return a.created - b.created
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  const stats = { total: childNodes.length, running: 0, completed: 0, failed: 0, waiting: 0 }
  for (const n of childNodes) {
    if (stats[n.status] !== undefined) stats[n.status] += 1
  }
  return { root: rootNode, children: childNodes, stats }
}

// 兼容会话列表接口两种返回形状：{ data: [] } 包装或直接数组；非法入参返回空数组
export function toSessionList(res) {
  if (Array.isArray(res)) return res
  if (res && typeof res === 'object' && Array.isArray(res.data)) return res.data
  return []
}

/**
 * 筛出指定岗位（默认首席技术官）当前正在执行的任务（会话）
 * 运行中判定复用 sessionStatusOf（与关系图节点四态口径一致）。
 * @param {Array} sessions 会话数组（session.list 返回）
 * @param {object} activeMap session.active() 的运行中映射
 * @param {string} [agentId] 岗位对应 agent id（默认首席技术官 CTO_AGENT_ID）
 * @param {number} [now] 当前时间戳（默认 Date.now()）
 * @returns {Array<{id,title,agent,status,roleLabel,statusLabel,created,updated,durationMs}>}
 *   按创建时间倒序，created 缺失排最后，同值按 id 升序
 */
export function listRunningRoleTasks(sessions, activeMap, agentId = CTO_AGENT_ID, now = Date.now()) {
  const list = Array.isArray(sessions) ? sessions : []
  const target = typeof agentId === 'string' && agentId ? agentId : CTO_AGENT_ID
  const current = isFiniteNumber(now) ? now : Date.now()
  const tasks = []
  for (const s of list) {
    if (!s || typeof s !== 'object') continue
    if (typeof s.id !== 'string' || !s.id) continue
    if (s.agent !== target) continue
    const status = sessionStatusOf(s, activeMap)
    if (status !== 'running') continue
    const t = s.time && typeof s.time === 'object' ? s.time : {}
    tasks.push({
      id: s.id,
      title: typeof s.title === 'string' && s.title.trim() ? s.title : '未命名任务',
      agent: s.agent,
      status,
      roleLabel: roleLabelOfAgent(s.agent),
      statusLabel: GRAPH_STATUS[status].label,
      created: isFiniteNumber(t.created) ? t.created : null,
      updated: isFiniteNumber(t.updated) ? t.updated : null,
      durationMs: durationOf(s, current, status)
    })
  }
  tasks.sort((a, b) => {
    if (a.created === null && b.created === null) return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    if (a.created === null) return 1
    if (b.created === null) return -1
    if (a.created !== b.created) return b.created - a.created
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  return tasks
}

// 某时刻所在本机时区自然日的零点毫秒值（时区感知，防 UTC 跨日错位，与首页员工事项同口径）
function startOfLocalDay(ts) {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

// 岗位任务收集（内部共享）：start 为毫秒时间戳时按区间过滤，null 表示不限时间
function collectRoleTasks(sessions, activeMap, target, current, start) {
  const list = Array.isArray(sessions) ? sessions : []
  const tasks = []
  for (const s of list) {
    if (!s || typeof s !== 'object') continue
    if (typeof s.id !== 'string' || !s.id) continue
    if (s.agent !== target) continue
    const t = s.time && typeof s.time === 'object' ? s.time : {}
    const created = isFiniteNumber(t.created) ? t.created : null
    // created 缺失/非有限数值不纳入（无法按时间排序）
    if (created === null) continue
    const updated = isFiniteNumber(t.updated) ? t.updated : null
    if (start !== null) {
      const running = !!(activeMap && typeof activeMap === 'object' && activeMap[s.id]?.type === 'running')
      const updatedInRange = updated !== null && updated >= start
      if (created < start && !updatedInRange && !running) continue
    }
    const status = sessionStatusOf(s, activeMap)
    tasks.push({
      id: s.id,
      title: typeof s.title === 'string' && s.title.trim() ? s.title : '未命名任务',
      agent: s.agent,
      status,
      roleLabel: roleLabelOfAgent(s.agent),
      statusLabel: GRAPH_STATUS[status].label,
      created,
      updated,
      activityAt: updated !== null ? updated : created,
      durationMs: durationOf(s, current, status)
    })
  }
  tasks.sort((a, b) => {
    if (a.activityAt !== b.activityAt) return b.activityAt - a.activityAt
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  return tasks
}

/**
 * 与首页首席技术官 agent 卡片展示任务同口径的任务列表（2026-12-21 用户要求）：
 * 纳入条件与首页 aggregateByAgent 一致——created 必须是有限数值，且 created 在区间内、
 * updated 在区间内或 session.active 命中运行中之一；不区分是否运行。
 * 排序只按「最后运行时间」（updated 优先，回退 created）倒序，相同按 id 升序。
 * @param {Array} sessions 会话数组（session.list 返回）
 * @param {object} activeMap session.active() 的运行中映射
 * @param {string} [agentId] 岗位对应 agent id（默认首席技术官 CTO_AGENT_ID）
 * @param {number} [now] 当前时间戳（默认 Date.now()）
 * @param {number} [rangeDays] 时间范围天数：1=今日（首页默认），其余=近 N 天
 * @returns {Array<{id,title,agent,status,roleLabel,statusLabel,created,updated,activityAt,durationMs}>}
 */
export function listRoleTasks(sessions, activeMap, agentId = CTO_AGENT_ID, now = Date.now(), rangeDays = 1) {
  const target = typeof agentId === 'string' && agentId ? agentId : CTO_AGENT_ID
  const current = isFiniteNumber(now) ? now : Date.now()
  const days = Number(rangeDays) > 0 ? Math.floor(Number(rangeDays)) : 1
  const start = startOfLocalDay(current) - (days - 1) * 24 * 3600 * 1000
  return collectRoleTasks(sessions, activeMap, target, current, start)
}

/**
 * 该岗位的全部历史任务（2026-12-22 用户要求：关系图时间线看任务的所有时间轨迹，不只是今日任务）：
 * 不限时间范围，纳入与排序口径同 listRoleTasks（created 有限数值、activityAt 倒序、同值 id 升序）。
 * @param {Array} sessions 会话数组（session.list 返回）
 * @param {object} activeMap session.active() 的运行中映射
 * @param {string} [agentId] 岗位对应 agent id（默认首席技术官 CTO_AGENT_ID）
 * @param {number} [now] 当前时间戳（默认 Date.now()）
 * @returns {Array<{id,title,agent,status,roleLabel,statusLabel,created,updated,activityAt,durationMs}>}
 */
export function listAllRoleTasks(sessions, activeMap, agentId = CTO_AGENT_ID, now = Date.now()) {
  const target = typeof agentId === 'string' && agentId ? agentId : CTO_AGENT_ID
  const current = isFiniteNumber(now) ? now : Date.now()
  return collectRoleTasks(sessions, activeMap, target, current, null)
}

/**
 * 挑选默认查看的岗位任务（用于首页入口不带 sessionId 直接进入关系图）：
 * 优先取今日任务列表第一条（listRoleTasks 按最后运行时间倒序，与页面胶囊列表一致）；
 * 今日无任务时回退到该岗位最近运行（updated 优先，回退 created）的会话；都没有返回空串。
 * @param {Array} sessions 会话数组（session.list 返回）
 * @param {object} activeMap session.active() 的运行中映射
 * @param {string} [agentId] 岗位对应 agent id（默认首席技术官 CTO_AGENT_ID）
 * @param {number} [now] 当前时间戳（默认 Date.now()）
 * @returns {string} 会话 id；找不到返回空串
 */
export function pickDefaultRoleTask(sessions, activeMap, agentId = CTO_AGENT_ID, now = Date.now()) {
  const target = typeof agentId === 'string' && agentId ? agentId : CTO_AGENT_ID
  const todayTasks = listRoleTasks(sessions, activeMap, target, now)
  if (todayTasks.length > 0) return todayTasks[0].id
  const list = Array.isArray(sessions) ? sessions : []
  const fallback = []
  for (const s of list) {
    if (!s || typeof s !== 'object') continue
    if (typeof s.id !== 'string' || !s.id) continue
    if (s.agent !== target) continue
    const t = s.time && typeof s.time === 'object' ? s.time : {}
    const updated = isFiniteNumber(t.updated) ? t.updated : null
    const created = isFiniteNumber(t.created) ? t.created : null
    const activityAt = updated !== null ? updated : (created !== null ? created : -Infinity)
    fallback.push({ id: s.id, activityAt })
  }
  if (fallback.length === 0) return ''
  fallback.sort((a, b) => {
    if (a.activityAt !== b.activityAt) return b.activityAt - a.activityAt
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  return fallback[0].id
}

/**
 * 把文件差异缓存挂到图上（返回新对象，不修改原图）
 * @param {{root: object|null, children: object[], stats: object}} graph
 * @param {object} filesById { [sessionId]: diff 返回值 }
 */
export function attachFiles(graph, filesById) {
  if (!graph || typeof graph !== 'object') return graph
  const map = filesById && typeof filesById === 'object' ? filesById : {}
  const children = (Array.isArray(graph.children) ? graph.children : []).map((n) => ({
    ...n,
    files: normalizeFiles(map[n.id])
  }))
  return {
    ...graph,
    root: graph.root ? { ...graph.root, files: normalizeFiles(map[graph.root.id]) } : graph.root,
    children
  }
}

/**
 * 解析统一差异补丁（unified diff）为着色行列表
 * 行类型：meta（文件头）/ hunk（@@ 段头）/ add（+）/ del（-）/ ctx（上下文）
 * @param {string} patch 补丁全文
 * @param {number} maxLines 最多保留行数（默认 600）
 */
export function parseDiffPatch(patch, maxLines = 600) {
  if (typeof patch !== 'string' || !patch.trim()) {
    return { lines: [], truncated: false, additions: 0, deletions: 0 }
  }
  const limit = isFiniteNumber(maxLines) && maxLines > 0 ? Math.floor(maxLines) : 600
  const all = patch.split('\n')
  const truncated = all.length > limit
  const kept = truncated ? all.slice(0, limit) : all
  const lines = []
  let additions = 0
  let deletions = 0
  for (const text of kept) {
    let type = 'ctx'
    if (text.startsWith('@@')) {
      type = 'hunk'
    } else if (
      text.startsWith('+++') ||
      text.startsWith('---') ||
      text.startsWith('diff --git') ||
      text.startsWith('index ')
    ) {
      type = 'meta'
    } else if (text.startsWith('+')) {
      type = 'add'
      additions += 1
    } else if (text.startsWith('-')) {
      type = 'del'
      deletions += 1
    }
    lines.push({ type, text })
  }
  return { lines, truncated, additions, deletions }
}

// 时间站点数量上限默认值：超出时按分钟向上合并时间桶
export const MAX_TIME_STATIONS = 8

// 子会话行排序优先级：失败→运行中→等待中→已完成
const STATUS_SORT_PRIORITY = { failed: 0, running: 1, waiting: 2, completed: 3 }

// 节点最近活动时间：updated 与 created 取最大，均非法返回 null
function activityAtOf(node) {
  if (!node || typeof node !== 'object') return null
  const updated = isFiniteNumber(node.updated) ? node.updated : null
  const created = isFiniteNumber(node.created) ? node.created : null
  if (updated === null && created === null) return null
  if (updated === null) return created
  if (created === null) return updated
  return Math.max(updated, created)
}

/**
 * 列表时间展示：同一自然日 HH:mm，跨自然日 MM-DD HH:mm；非法时间返回空串
 * @param {number} ts 时间戳（毫秒）
 * @param {number} now 当前时间戳（毫秒）
 */
export function formatListTime(ts, now = Date.now()) {
  if (!isFiniteNumber(ts)) return ''
  const d = new Date(ts)
  const current = new Date(isFiniteNumber(now) ? now : Date.now())
  const pad = (n) => String(n).padStart(2, '0')
  const hm = `${pad(d.getHours())}:${pad(d.getMinutes())}`
  const sameDay = d.getFullYear() === current.getFullYear()
    && d.getMonth() === current.getMonth()
    && d.getDate() === current.getDate()
  return sameDay ? hm : `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${hm}`
}

// 站点内子会话排序：失败→运行中→等待中→已完成；同状态最近活动优先；缺失时间排后；再按原下标升序
function compareStationItems(a, b) {
  const pa = STATUS_SORT_PRIORITY[a.status]
  const pb = STATUS_SORT_PRIORITY[b.status]
  if (pa !== pb) return pa - pb
  if (a.activityAt !== b.activityAt) {
    if (a.activityAt === null) return 1
    if (b.activityAt === null) return -1
    return b.activityAt - a.activityAt
  }
  return a.index - b.index
}

// 站点最需关注状态：失败 > 运行中 > 等待中 > 已完成
function statusOfDistribution(distribution) {
  if (distribution.failed > 0) return 'failed'
  if (distribution.running > 0) return 'running'
  if (distribution.waiting > 0) return 'waiting'
  return 'completed'
}

/**
 * 横向时间站点数据（方案 K，2026-12-22 用户确认）：
 * 按子会话 created 分桶为最多 maxStations 个时间站点（未记录时间站点排最前），
 * 每个站点输出最需关注状态、四态分布与已排序的明细；默认选中最后一个站点。
 * 不修改入参数组。
 * @param {Array} children 图谱子节点数组（buildSessionGraph + attachFiles 产物）
 * @param {{ now?: number, maxStations?: number }} opts
 * @returns {{ stations: Array, bucketMs: number, maxStations: number, defaultKey: string }}
 */
export function buildTimeStations(children, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {}
  const now = isFiniteNumber(o.now) ? o.now : Date.now()
  const parsedMax = isFiniteNumber(o.maxStations) ? Math.floor(o.maxStations) : 0
  const maxStations = parsedMax >= 1 ? parsedMax : MAX_TIME_STATIONS
  const list = Array.isArray(children)
    ? children.map((node, index) => ({ node, index })).filter((it) => it.node && typeof it.node === 'object')
    : []
  if (list.length === 0) {
    return { stations: [], bucketMs: 60000, maxStations, defaultKey: '' }
  }

  const entries = list.map(({ node, index }) => ({
    index,
    node,
    status: GRAPH_STATUS[node.status] ? node.status : 'waiting',
    created: isFiniteNumber(node.created) ? node.created : null,
    activityAt: activityAtOf(node)
  }))
  const timed = entries.filter((e) => e.created !== null)
  const untimed = entries.filter((e) => e.created === null)

  let bucketMs = 60000
  let earliest = 0
  const bucketMap = new Map()
  if (timed.length > 0) {
    let latest = -Infinity
    earliest = Infinity
    for (const e of timed) {
      if (e.created < earliest) earliest = e.created
      if (e.created > latest) latest = e.created
    }
    const range = latest - earliest
    bucketMs = Math.max(60000, Math.ceil((range + 1) / (maxStations * 60000)) * 60000)
    while (Math.floor(range / bucketMs) + 1 > maxStations) bucketMs += 60000
    for (const e of timed) {
      const bi = Math.floor((e.created - earliest) / bucketMs)
      if (!bucketMap.has(bi)) bucketMap.set(bi, [])
      bucketMap.get(bi).push(e)
    }
  }

  const stations = []
  const pushStation = (key, start, end, rawItems) => {
    const sorted = rawItems.slice().sort(compareStationItems)
    const distribution = { completed: 0, running: 0, failed: 0, waiting: 0 }
    for (const it of sorted) distribution[it.status] += 1
    const label = start === null ? '未记录时间' : formatListTime(start, now)
    const rangeLabel = start === null
      ? '未记录时间'
      : `${formatListTime(start, now)}–${formatListTime(end, now)}`
    stations.push({
      key,
      index: stations.length,
      start,
      end,
      label,
      rangeLabel,
      count: sorted.length,
      distribution,
      status: statusOfDistribution(distribution),
      items: sorted.map(({ index, node, status, activityAt }) => ({ index, node, status, activityAt }))
    })
  }

  // 未记录时间站点排最前
  if (untimed.length > 0) {
    pushStation('unknown', null, null, untimed)
  }
  const bucketIndexes = Array.from(bucketMap.keys()).sort((a, b) => a - b)
  for (const bi of bucketIndexes) {
    const start = earliest + bi * bucketMs
    pushStation(`t-${start}`, start, start + bucketMs, bucketMap.get(bi))
  }

  return {
    stations,
    bucketMs,
    maxStations,
    defaultKey: stations.length > 0 ? stations[stations.length - 1].key : ''
  }
}
