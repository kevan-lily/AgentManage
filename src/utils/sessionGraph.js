// 会话关系图纯函数（会话全屏关系流程图页数据层）
// 零依赖、可被 Node 校验脚本直接 import；数据来自 OpenCode 只读接口
// （session.get / session.list(parentID) / session.active / session.diff / message.list）。
// 字段口径与边界规则见 docs/superpowers/specs/2026-12-18-session-graph-fullscreen-design.md。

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
  const list = Array.isArray(sessions) ? sessions : []
  const target = typeof agentId === 'string' && agentId ? agentId : CTO_AGENT_ID
  const current = isFiniteNumber(now) ? now : Date.now()
  const days = Number(rangeDays) > 0 ? Math.floor(Number(rangeDays)) : 1
  const start = startOfLocalDay(current) - (days - 1) * 24 * 3600 * 1000
  const tasks = []
  for (const s of list) {
    if (!s || typeof s !== 'object') continue
    if (typeof s.id !== 'string' || !s.id) continue
    if (s.agent !== target) continue
    const t = s.time && typeof s.time === 'object' ? s.time : {}
    const created = isFiniteNumber(t.created) ? t.created : null
    // 与首页 aggregateByAgent 一致：created 缺失/非有限数值不纳入
    if (created === null) continue
    const updated = isFiniteNumber(t.updated) ? t.updated : null
    const running = !!(activeMap && typeof activeMap === 'object' && activeMap[s.id]?.type === 'running')
    const updatedInRange = updated !== null && updated >= start
    if (created < start && !updatedInRange && !running) continue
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

// 岗位泳道固定顺序：轮询刷新时泳道不跳动；未命中岗位归入 generic
export const LANE_ROLE_ORDER = ['architect', 'frontend', 'backend', 'tester', 'dba', 'git_admin', 'generic']

// 岗位泳道时间轴布局默认尺寸（像素）与时间参数
const LANE_DEFAULTS = {
  containerWidth: 1440,
  labelWidth: 132,
  padRight: 16,
  padY: 10,
  minTrackWidth: 560,
  cardHeight: 56,
  cardGapX: 10,
  cardGapY: 8,
  minCardWidth: 120,
  waitingCardWidth: 140,
  minSpanMs: 10 * 60 * 1000,
  tickCount: 6
}

// 节点岗位 key 归一：缺失或不在泳道顺序表内归 generic
function laneKeyOfNode(node) {
  const k = node && typeof node.roleKey === 'string' ? node.roleKey : ''
  return LANE_ROLE_ORDER.includes(k) ? k : 'generic'
}

/**
 * 时间轴刻度标签：本机时区 HH:mm；跨天加月-日（MM-DD HH:mm）；非法时间返回空串
 * @param {number} ts 时间戳（毫秒）
 * @param {boolean} crossDay 时间范围是否跨自然日
 */
export function formatAxisTime(ts, crossDay = false) {
  if (!isFiniteNumber(ts)) return ''
  const d = new Date(ts)
  const p2 = (n) => String(n).padStart(2, '0')
  const hm = `${p2(d.getHours())}:${p2(d.getMinutes())}`
  return crossDay ? `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${hm}` : hm
}

/**
 * 岗位泳道时间轴布局（方案二，2026-12-21 用户确认）：
 * 每个岗位一行泳道；子会话卡按 created 映射横向位置，宽度按耗时映射；
 * 运行中卡片从 created 一直延伸到「现在」时刻；等待中固定占位宽度；
 * 同泳道卡片时间重叠时依次换行（row 递增）撑高泳道；
 * 时间跨度不足 minSpanMs 时按 minSpanMs 铺开，容器过窄时轨道保持最小宽度横向滚动。
 * @param {Array} children 图谱子节点数组（buildSessionGraph + attachFiles 产物）
 * @param {object} opts 覆盖参数与 now（当前时间戳，默认 Date.now()）
 * @returns {{canvasWidth:number, labelWidth:number, trackWidth:number, rangeStart:number,
 *   rangeEnd:number, nowX:number, nowOffset:number, nowLabel:string,
 *   lanes:Array<{key:string,roleLabel:string,color:string,short:string,count:number,top:number,height:number}>,
 *   cards:Array<{index:number,laneKey:string,status:string,row:number,x:number,y:number,w:number,h:number}>,
 *   ticks:Array<{x:number,offset:number,label:string,align:string}>,
 *   lanesHeight:number}}
 */
export function layoutSessionLanes(children, opts = {}) {
  const o = { ...LANE_DEFAULTS, ...(opts && typeof opts === 'object' ? opts : {}) }
  const num = (v, fallback) => (isFiniteNumber(v) && v > 0 ? v : fallback)
  const containerWidth = Math.max(320, Math.floor(num(o.containerWidth, LANE_DEFAULTS.containerWidth)))
  const labelWidth = Math.floor(num(o.labelWidth, LANE_DEFAULTS.labelWidth))
  const padRight = Math.floor(num(o.padRight, LANE_DEFAULTS.padRight))
  const padY = Math.floor(num(o.padY, LANE_DEFAULTS.padY))
  const minTrackWidth = Math.floor(num(o.minTrackWidth, LANE_DEFAULTS.minTrackWidth))
  const cardHeight = Math.floor(num(o.cardHeight, LANE_DEFAULTS.cardHeight))
  const cardGapX = Math.floor(num(o.cardGapX, LANE_DEFAULTS.cardGapX))
  const cardGapY = Math.floor(num(o.cardGapY, LANE_DEFAULTS.cardGapY))
  const minCardWidth = Math.floor(num(o.minCardWidth, LANE_DEFAULTS.minCardWidth))
  const waitingCardWidth = Math.floor(num(o.waitingCardWidth, LANE_DEFAULTS.waitingCardWidth))
  const minSpanMs = num(o.minSpanMs, LANE_DEFAULTS.minSpanMs)
  const tickCount = Math.max(2, Math.floor(num(o.tickCount, LANE_DEFAULTS.tickCount)))
  const now = isFiniteNumber(o.now) ? o.now : Date.now()

  const trackWidth = Math.max(minTrackWidth, containerWidth - labelWidth - padRight)
  const canvasWidth = labelWidth + trackWidth + padRight
  const list = Array.isArray(children)
    ? children.map((n, index) => ({ n, index })).filter((it) => it.n && typeof it.n === 'object')
    : []
  if (list.length === 0) {
    return {
      canvasWidth,
      labelWidth,
      trackWidth,
      rangeStart: now,
      rangeEnd: now + minSpanMs,
      nowX: labelWidth,
      nowOffset: 0,
      nowLabel: formatAxisTime(now, false),
      lanes: [],
      cards: [],
      ticks: [],
      lanesHeight: 0
    }
  }

  // 时间范围：起点取 min(now, 有效 created)，终点取 max(now, 有效 created, 终态结束时刻)
  const createdValues = []
  const endValues = []
  for (const { n } of list) {
    const status = GRAPH_STATUS[n.status] ? n.status : 'waiting'
    if (!isFiniteNumber(n.created)) continue
    createdValues.push(n.created)
    if (status === 'running') {
      endValues.push(now)
    } else if (status === 'waiting') {
      endValues.push(n.created)
    } else if (isFiniteNumber(n.durationMs) && n.durationMs > 0) {
      endValues.push(n.created + n.durationMs)
    } else {
      endValues.push(n.created)
    }
  }
  const rangeStart = Math.min(now, ...createdValues)
  let rangeEnd = Math.max(now, ...createdValues, ...endValues)
  if (rangeEnd - rangeStart < minSpanMs) rangeEnd = rangeStart + minSpanMs
  const span = rangeEnd - rangeStart
  const timeToX = (ts) => {
    const clamped = Math.min(Math.max(ts, rangeStart), rangeEnd)
    return labelWidth + ((clamped - rangeStart) / span) * trackWidth
  }

  // 按岗位分组：泳道按固定顺序输出，仅包含有子会话的岗位
  const groupMap = new Map()
  for (const it of list) {
    const key = laneKeyOfNode(it.n)
    if (!groupMap.has(key)) groupMap.set(key, [])
    groupMap.get(key).push(it)
  }
  const orderedKeys = LANE_ROLE_ORDER.filter((k) => groupMap.has(k))

  const lanes = []
  const cards = []
  let cursorY = 0
  for (const key of orderedKeys) {
    const items = groupMap.get(key)
    const first = items[0].n
    const roleLabel = typeof first.roleLabel === 'string' && first.roleLabel
      ? first.roleLabel
      : (ROLE_LABELS[key] || ROLE_LABELS.generic)
    const color = typeof first.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(first.color)
      ? first.color
      : (ROLE_COLORS[key] || ROLE_COLORS.generic)
    const rowEnds = []
    const laneCards = []
    for (const { n, index } of items) {
      const status = GRAPH_STATUS[n.status] ? n.status : 'waiting'
      let startX = isFiniteNumber(n.created) ? timeToX(n.created) : labelWidth
      let width
      if (status === 'running') {
        width = Math.max(minCardWidth, timeToX(now) - startX)
      } else if (status === 'waiting') {
        width = Math.max(minCardWidth, waitingCardWidth)
      } else {
        const dur = isFiniteNumber(n.durationMs) && n.durationMs > 0 ? n.durationMs : 0
        width = Math.max(minCardWidth, (dur / span) * trackWidth)
      }
      width = Math.min(width, trackWidth)
      startX = Math.min(Math.max(startX, labelWidth), labelWidth + trackWidth - width)
      let row = -1
      for (let r = 0; r < rowEnds.length; r += 1) {
        if (rowEnds[r] <= startX - cardGapX) {
          row = r
          break
        }
      }
      if (row === -1) {
        row = rowEnds.length
        rowEnds.push(0)
      }
      rowEnds[row] = startX + width
      laneCards.push({ index, startX, width, row, status })
    }
    const rows = Math.max(1, rowEnds.length)
    const height = padY * 2 + rows * cardHeight + (rows - 1) * cardGapY
    const top = cursorY
    cursorY += height
    lanes.push({
      key,
      roleLabel,
      color,
      short: (roleLabel || '通').slice(0, 1),
      count: items.length,
      top,
      height
    })
    for (const c of laneCards) {
      cards.push({
        index: c.index,
        laneKey: key,
        status: c.status,
        row: c.row,
        x: c.startX,
        y: top + padY + c.row * (cardHeight + cardGapY),
        w: c.width,
        h: cardHeight
      })
    }
  }
  cards.sort((a, b) => a.index - b.index)

  // 时间轴刻度：等分 span，首尾对齐
  const crossDay = new Date(rangeStart).toDateString() !== new Date(rangeEnd).toDateString()
  const ticks = []
  for (let i = 0; i < tickCount; i += 1) {
    const ratio = i / (tickCount - 1)
    const ts = rangeStart + span * ratio
    ticks.push({
      x: labelWidth + trackWidth * ratio,
      offset: trackWidth * ratio,
      label: formatAxisTime(ts, crossDay),
      align: i === 0 ? 'start' : (i === tickCount - 1 ? 'end' : 'middle')
    })
  }
  const nowX = timeToX(now)
  return {
    canvasWidth,
    labelWidth,
    trackWidth,
    rangeStart,
    rangeEnd,
    nowX,
    nowOffset: nowX - labelWidth,
    nowLabel: formatAxisTime(now, false),
    lanes,
    cards,
    ticks,
    lanesHeight: cursorY
  }
}

// 大数据量阈值：子会话超过该数量时，画布自动切换为「岗位聚合泳道总览」（方案 A）
export const LANE_AGGREGATE_THRESHOLD = 12

// 聚合泳道总览默认参数（像素与时间窗口）
const AGG_DEFAULTS = {
  containerWidth: 1440,
  labelWidth: 0,
  padRight: 16,
  laneHeight: 42,
  minTrackWidth: 200,
  bucketCount: 10,
  minSpanMs: 10 * 60 * 1000
}

// 时间桶范围标签：非跨天 HH:mm–HH:mm；跨天 MM-DD HH:mm–MM-DD HH:mm
function bucketRangeLabel(start, end, crossDay) {
  return `${formatAxisTime(start, crossDay)}–${formatAxisTime(end, crossDay)}`
}

/**
 * 岗位聚合泳道布局（方案 A，2026-12-21 用户确认）：
 * 每个岗位一行固定高度泳道；横轴均分为 bucketCount 个时间桶；
 * 每格统计四态数量与子会话下标（失败→运行中→等待中→已完成排序）；
 * 子会话 ≤ 阈值时画布仍使用卡片时间轴，本函数只负责聚合数据与几何。
 * @param {Array} children 图谱子节点数组（buildSessionGraph + attachFiles 产物）
 * @param {object} opts 覆盖参数与 now（当前时间戳，默认 Date.now()）
 * @returns {{canvasWidth:number, labelWidth:number, trackWidth:number, bucketCount:number,
 *   rangeStart:number, rangeEnd:number, maxCount:number,
 *   lanes:Array<{key:string,roleLabel:string,color:string,short:string,count:number,
 *     top:number,height:number,cells:Array<{bucket:number,count:number,completed:number,
 *     running:number,failed:number,waiting:number,items:number[]}>}>,
 *   buckets:Array<{index:number,start:number,end:number,label:string}>,
 *   ticks:Array<{offset:number,label:string,align:string}>, lanesHeight:number}}
 */
export function layoutAggregatedLanes(children, opts = {}) {
  const o = { ...AGG_DEFAULTS, ...(opts && typeof opts === 'object' ? opts : {}) }
  const num = (v, fallback) => (isFiniteNumber(v) && v > 0 ? v : fallback)
  const containerWidth = Math.max(320, Math.floor(num(o.containerWidth, AGG_DEFAULTS.containerWidth)))
  const labelWidth = Math.floor(num(o.labelWidth, containerWidth <= 520 ? 96 : 132))
  const padRight = Math.floor(num(o.padRight, AGG_DEFAULTS.padRight))
  const laneHeight = Math.floor(num(o.laneHeight, AGG_DEFAULTS.laneHeight))
  const minTrackWidth = Math.floor(num(o.minTrackWidth, AGG_DEFAULTS.minTrackWidth))
  const bucketCount = Math.max(2, Math.floor(num(o.bucketCount, AGG_DEFAULTS.bucketCount)))
  const minSpanMs = num(o.minSpanMs, AGG_DEFAULTS.minSpanMs)
  const now = isFiniteNumber(o.now) ? o.now : Date.now()
  const trackWidth = Math.max(minTrackWidth, containerWidth - labelWidth - padRight)
  const canvasWidth = labelWidth + trackWidth + padRight

  const list = Array.isArray(children)
    ? children.map((n, index) => ({ n, index })).filter((it) => it.n && typeof it.n === 'object')
    : []
  if (list.length === 0) {
    return {
      canvasWidth,
      labelWidth,
      trackWidth,
      bucketCount,
      rangeStart: now,
      rangeEnd: now + minSpanMs,
      maxCount: 0,
      lanes: [],
      buckets: [],
      ticks: [],
      lanesHeight: 0
    }
  }

  // 时间范围：与卡片时间轴一致，起点取 min(now, 有效 created)，终点取 max(now, 有效 created, 终态结束)
  const createdValues = []
  const endValues = []
  for (const { n } of list) {
    const status = GRAPH_STATUS[n.status] ? n.status : 'waiting'
    if (!isFiniteNumber(n.created)) continue
    createdValues.push(n.created)
    if (status === 'running') {
      endValues.push(now)
    } else if (status === 'waiting') {
      endValues.push(n.created)
    } else if (isFiniteNumber(n.durationMs) && n.durationMs > 0) {
      endValues.push(n.created + n.durationMs)
    } else {
      endValues.push(n.created)
    }
  }
  const rangeStart = Math.min(now, ...createdValues)
  let rangeEnd = Math.max(now, ...createdValues, ...endValues)
  if (rangeEnd - rangeStart < minSpanMs) rangeEnd = rangeStart + minSpanMs
  const span = rangeEnd - rangeStart
  const crossDay = new Date(rangeStart).toDateString() !== new Date(rangeEnd).toDateString()

  const buckets = []
  for (let i = 0; i < bucketCount; i += 1) {
    const start = rangeStart + span * (i / bucketCount)
    const end = rangeStart + span * ((i + 1) / bucketCount)
    buckets.push({ index: i, start, end, label: bucketRangeLabel(start, end, crossDay) })
  }

  // created → 时间桶下标：缺失或非法放首桶；等于范围终点落最后一桶
  const bucketIndexOf = (ts) => {
    if (!isFiniteNumber(ts)) return 0
    const clamped = Math.min(Math.max(ts, rangeStart), rangeEnd)
    if (clamped === rangeEnd) return bucketCount - 1
    return Math.min(bucketCount - 1, Math.max(0, Math.floor(((clamped - rangeStart) / span) * bucketCount)))
  }

  // 按岗位分组：泳道按固定岗位顺序输出，仅包含有子会话的岗位
  const groupMap = new Map()
  for (const it of list) {
    const key = laneKeyOfNode(it.n)
    if (!groupMap.has(key)) groupMap.set(key, [])
    groupMap.get(key).push(it)
  }
  const orderedKeys = LANE_ROLE_ORDER.filter((k) => groupMap.has(k))
  const statusOfIndex = new Map(list.map(({ n, index }) => [index, GRAPH_STATUS[n.status] ? n.status : 'waiting']))
  // 明细排序优先级：失败最前，其次运行中、等待中、已完成
  const priority = { failed: 0, running: 1, waiting: 2, completed: 3 }

  const lanes = []
  let maxCount = 0
  let cursorY = 0
  for (const key of orderedKeys) {
    const items = groupMap.get(key)
    const first = items[0].n
    const roleLabel = typeof first.roleLabel === 'string' && first.roleLabel
      ? first.roleLabel
      : (ROLE_LABELS[key] || ROLE_LABELS.generic)
    const color = typeof first.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(first.color)
      ? first.color
      : (ROLE_COLORS[key] || ROLE_COLORS.generic)
    const cells = buckets.map((b) => ({
      bucket: b.index,
      count: 0,
      completed: 0,
      running: 0,
      failed: 0,
      waiting: 0,
      items: []
    }))
    for (const { n, index } of items) {
      const status = GRAPH_STATUS[n.status] ? n.status : 'waiting'
      const cell = cells[bucketIndexOf(n.created)]
      cell.count += 1
      cell[status] += 1
      cell.items.push(index)
    }
    for (const cell of cells) {
      cell.items.sort((a, b) => (priority[statusOfIndex.get(a)] - priority[statusOfIndex.get(b)]) || (a - b))
      if (cell.count > maxCount) maxCount = cell.count
    }
    const top = cursorY
    cursorY += laneHeight
    lanes.push({
      key,
      roleLabel,
      color,
      short: (roleLabel || '通').slice(0, 1),
      count: items.length,
      top,
      height: laneHeight,
      cells
    })
  }

  // 聚合轴刻度：按轨道宽度自适应 3~6 个，首尾对齐
  const tickCount = Math.max(3, Math.min(6, Math.floor(trackWidth / 86) + 1))
  const ticks = []
  for (let i = 0; i < tickCount; i += 1) {
    const ratio = i / (tickCount - 1)
    ticks.push({
      offset: trackWidth * ratio,
      label: formatAxisTime(rangeStart + span * ratio, crossDay),
      align: i === 0 ? 'start' : (i === tickCount - 1 ? 'end' : 'middle')
    })
  }

  return {
    canvasWidth,
    labelWidth,
    trackWidth,
    bucketCount,
    rangeStart,
    rangeEnd,
    maxCount,
    lanes,
    buckets,
    ticks,
    lanesHeight: cursorY
  }
}
