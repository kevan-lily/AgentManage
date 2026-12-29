// 会话关系图纯函数（会话全屏关系流程图页数据层）
// 零依赖、可被 Node 校验脚本直接 import；数据来自 OpenCode 只读接口
// （session.get / session.list(parentID) / session.active / session.diff / message.list）。
// 字段口径与边界规则见 docs/superpowers/specs/2026-12-18-session-graph-fullscreen-design.md；
// 横向时间站点（方案 K）口径见 docs/superpowers/specs/2026-12-22-session-graph-time-stations-design.md。

// 四种状态元数据：徽章文案与色调标识（供组件与断言共用）
// 2026-12-23 新增首席技术官复合状态：executing（根会话执行中）/ dispatching（根会话已完成、下发子任务仍在处理）
export const GRAPH_STATUS = {
  running: { label: '运行中', tone: 'running' },
  executing: { label: '执行中', tone: 'running' },
  dispatching: { label: '下发任务执行中', tone: 'dispatching' },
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
  pm: '项目经理',
  frontend: '前端工程师',
  backend: '后端工程师',
  tester: '测试工程师',
  dba: 'DBA',
  security: '安全审计',
  docs: '文档工程师',
  ops: '运维工程师',
  git_admin: 'Git 管理员',
  architect: '架构师',
  generic: '通用代理'
}

// 首席技术官 agent id（岗位 key cto）：关系图页任务筛选与默认任务定位口径
export const CTO_AGENT_ID = 'lizhengkai_skill'

// 未指派分组名：子任务 agent 为空/非字符串时归入该组（与员工简报口径一致）
export const UNASSIGNED_AGENT = '未指派'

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
 * 首席技术官复合状态（2026-12-23 用户口径）：
 * - 当前 agent（根会话）正在执行 → executing（执行中）；
 * - 当前 agent 已完成，但下发子任务仍在处理（运行中或等待中）→ dispatching（下发任务执行中）；
 * - 当前 agent 与全部子任务都完成 → completed（已完成）；
 * - 根会话失败 / 等待，或子任务全部结束但存在失败 → 保留 failed / waiting，不标已完成。
 * @param {string|string[]} rootStatuses 根会话状态（单个或数组，数组用于首页聚合多条首席技术官会话）
 * @param {string[]} [childStatuses] 子任务状态数组
 * @returns {'executing'|'dispatching'|'completed'|'failed'|'waiting'}
 */
export function ctoStatusOf(rootStatuses, childStatuses) {
  const roots = (Array.isArray(rootStatuses) ? rootStatuses : [rootStatuses]).filter((s) => typeof s === 'string' && s)
  const children = (Array.isArray(childStatuses) ? childStatuses : []).filter((s) => typeof s === 'string' && s)
  if (roots.includes('running') || roots.includes('executing')) return 'executing'
  if (roots.length === 0) return 'waiting'
  if (roots.includes('waiting')) return 'waiting'
  if (roots.includes('failed')) return 'failed'
  // 到这里当前 agent 全部已完成：再核对子任务是否全部完成
  if (children.length === 0 || children.every((s) => s === 'completed')) return 'completed'
  if (children.some((s) => s === 'running' || s === 'executing' || s === 'waiting')) return 'dispatching'
  // 子任务均结束但存在失败：不标已完成
  return 'failed'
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
    outcome: typeof s.outcome === 'string' ? s.outcome : '',
    created: isFiniteNumber(t.created) ? t.created : null,
    updated: isFiniteNumber(t.updated) ? t.updated : null,
    durationMs: durationOf(s, now, status),
    files: []
  }
}

// 最新子节点：按与任务栏最新子会话同一口径（运行中优先 → updated 回退 created 倒序 → id 升序）选取
function latestChildNodeOf(nodes) {
  let best = null
  for (const n of Array.isArray(nodes) ? nodes : []) {
    if (!n || typeof n !== 'object') continue
    const candidate = {
      node: n,
      id: typeof n.id === 'string' ? n.id : '',
      running: n.status === 'running',
      at: isFiniteNumber(n.updated) ? n.updated : (isFiniteNumber(n.created) ? n.created : 0)
    }
    if (!best || isBetterTaskChild(candidate, best)) best = candidate
  }
  return best ? best.node : null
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
  // 首席技术官根节点状态（2026-12-23 复合状态；2026-12-25 用户要求：展示状态按该任务最新子会话状态；
  // 2026-12-28 修正：仅根会话自身已完成时才按最新子会话状态展示，根会话仍运行中/失败/等待时以根会话自身状态为准，
  // 避免首席技术官仍在思考中却显示已完成）：
  // root.status 保留会话自身状态，ctoStatus 保留复合状态，displayStatus 供根节点卡片与时间线节点展示
  if (rootNode && rootNode.roleKey === 'cto') {
    rootNode.ctoStatus = ctoStatusOf(rootNode.status, childNodes.map((n) => n.status))
    const latestChild = latestChildNodeOf(childNodes)
    rootNode.latestChildStatus = latestChild && GRAPH_STATUS[latestChild.status] ? latestChild.status : ''
    rootNode.displayStatus = rootNode.status === 'completed'
      ? (rootNode.latestChildStatus || rootNode.ctoStatus || rootNode.status)
      : (rootNode.ctoStatus || rootNode.status)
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
    // 项目目录：location.directory 可能缺失或非字符串，统一归一为空串
    const loc = s.location && typeof s.location === 'object' ? s.location : null
    const directory = loc && typeof loc.directory === 'string' ? loc.directory : ''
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
      durationMs: durationOf(s, current, status),
      directory
    })
  }
  tasks.sort((a, b) => {
    if (a.activityAt !== b.activityAt) return b.activityAt - a.activityAt
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })
  return tasks
}

/**
 * 项目目录末段名（与首页员工事项目录名口径一致）：
 * 反斜杠统一为正斜杠，去掉末尾多余斜杠后取最后一段非空目录；非字符串/空串/根目录返回空串。
 * @param {string} dir 会话 location.directory
 * @returns {string}
 */
export function projectNameOfDirectory(dir) {
  if (typeof dir !== 'string') return ''
  const normalized = dir.replace(/\\/g, '/').replace(/\/+$/, '')
  if (!normalized) return ''
  const parts = normalized.split('/').filter((p) => p && p !== '.' && p !== '..')
  return parts.length > 0 ? parts[parts.length - 1] : ''
}

// 子会话候选比较：运行中优先 → 活动时间倒序 → id 升序（返回 true 表示 a 优于 b）
function isBetterTaskChild(a, b) {
  if (a.running !== b.running) return a.running
  if (a.at !== b.at) return a.at > b.at
  return a.id < b.id
}

/**
 * 任务最新子会话映射（2026-12-25 用户要求：任务卡状态按最新子会话状态显示）：
 * 组内子会话排序与 buildTaskActiveRoleMap 同一口径——运行中优先；
 * 其次 updated 优先、回退 created 倒序；同值按 id 升序。取排序第一的子会话。
 * 无子会话的任务不出现在映射中（调用方回退任务自身状态）。
 * 映射使用 null 原型对象，避免父任务 id 命中原型链键造成污染。
 * @param {Array} sessions 会话数组（session.list 全量返回）
 * @param {object} activeMap session.active() 运行中映射
 * @param {number} [now] 当前时间戳（计算运行中耗时）
 * @returns {Object<string, {sessionID: string, agent: string, roleKey: string, status: string, activityAt: number, durationMs: number|null}>}
 */
export function buildTaskLatestChildMap(sessions, activeMap, now = Date.now()) {
  const list = Array.isArray(sessions) ? sessions : []
  const current = isFiniteNumber(now) ? now : Date.now()
  const best = new Map()
  for (const s of list) {
    if (!s || typeof s !== 'object') continue
    const id = typeof s.id === 'string' ? s.id : ''
    const parentID = typeof s.parentID === 'string' ? s.parentID : ''
    if (!id || !parentID || parentID === id) continue
    const t = s.time && typeof s.time === 'object' ? s.time : {}
    const at = isFiniteNumber(t.updated) ? t.updated : (isFiniteNumber(t.created) ? t.created : 0)
    const status = sessionStatusOf(s, activeMap)
    const candidate = {
      id,
      running: status === 'running',
      at,
      roleKey: roleKeyOfAgent(s.agent),
      agent: typeof s.agent === 'string' ? s.agent : '',
      status,
      activityAt: at,
      durationMs: durationOf(s, current, status)
    }
    const prev = best.get(parentID)
    if (!prev || isBetterTaskChild(candidate, prev)) best.set(parentID, candidate)
  }
  const map = Object.create(null)
  for (const [parentID, c] of best) {
    map[parentID] = {
      sessionID: c.id,
      agent: c.agent,
      roleKey: c.roleKey,
      status: c.status,
      activityAt: c.activityAt,
      durationMs: c.durationMs
    }
  }
  return map
}

/**
 * 任务活跃子会话岗位映射（2026-12-23 用户要求：任务卡头像展示该任务活跃子会话的岗位）：
 * 按 parentID 把会话归组到父任务，组内子会话排序：运行中优先；
 * 其次 updated 优先、回退 created 倒序；同值按 id 升序。取排序第一的子会话岗位。
 * 无子会话的任务不出现在映射中（调用方回退任务自身岗位）。
 * 映射使用 null 原型对象，避免父任务 id 命中原型链键造成污染。
 * @param {Array} sessions 会话数组（session.list 全量返回）
 * @param {object} activeMap session.active() 运行中映射
 * @returns {Object<string, {roleKey: string, agent: string, sessionID: string}>}
 */
export function buildTaskActiveRoleMap(sessions, activeMap) {
  const full = buildTaskLatestChildMap(sessions, activeMap)
  const map = Object.create(null)
  for (const parentID of Object.keys(full)) {
    const c = full[parentID]
    map[parentID] = { roleKey: c.roleKey, agent: c.agent, sessionID: c.sessionID }
  }
  return map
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

// 任务时间线布局常量（2026-12-22 用户要求：不按小时画网格，按任务数量与任务时间点实时排列）
export const TIMELINE_CARD_WIDTH = 188
export const TIMELINE_CARD_GAP = 16
export const TIMELINE_SLOT_WIDTH = TIMELINE_CARD_WIDTH + TIMELINE_CARD_GAP
// 过去天数同一天任务更紧凑的槽位（同侧间隔 2×132=264 > 卡片宽 188，不重叠）
export const TIMELINE_COMPACT_SLOT_WIDTH = 132
// 跨天额外间隔（区分不同日期）
export const TIMELINE_DAY_GAP = 24

const TIMELINE_PAD_X = 36

// 本地自然日 key（YYYY-M-D），非法时间返回 null
function localDayKeyOf(ts) {
  if (!isFiniteNumber(ts)) return null
  const d = new Date(ts)
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`
}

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

// 默认选中任务：失败 > 运行中 > 等待中 > 已完成；同状态创建时间最近优先；再按下标升序
function pickDefaultTimelineIndex(items) {
  const priority = { failed: 0, running: 1, waiting: 2, completed: 3 }
  let best = null
  for (const it of items) {
    if (best === null) { best = it; continue }
    const pa = priority[it.status] ?? 9
    const pb = priority[best.status] ?? 9
    if (pa !== pb) { if (pa < pb) best = it; continue }
    const ca = it.created === null ? -Infinity : it.created
    const cb = best.created === null ? -Infinity : best.created
    if (ca !== cb) { if (ca > cb) best = it; continue }
    if (it.index < best.index) best = it
  }
  return best ? best.index : -1
}

// 时间点分钟 key：同一自然分钟（同一日期同一 HH:mm，秒级差异归为同一时间点）
function minuteKeyOf(ts) {
  return isFiniteNumber(ts) ? Math.floor(ts / 60000) : null
}

// 同一时间点簇内圆点沿轴向右微错开：最大步距 10px、总跨度 ≤ 100px，
// 防止多个任务圆点完全重叠无法逐个点选，同时不侵入相邻时间点槽位（最窄槽位 132 > 100 + 圆点直径 10）
const TIMELINE_DOT_STEP = 10
const TIMELINE_DOT_SPAN = 100

/**
 * 任务级时间线布局（2026-12-22 用户要求：不按每小时画网格，按任务数量与任务时间点实时排列；
 * 2026-12-24 用户要求：同一分钟多个任务不排成一条线，横轴同一时间点向上叠加纵轴多层）：
 * 任务按派发时间 created 升序（缺失时间的排最前「未记录时间」，同值按原下标）排列；
 * 同一分钟（created 按分钟取整相同）的任务共享同一个横坐标（只占一个时间点槽位），
 * 簇内第 1 个下侧 lane 1、第 2 个上侧 lane 1、第 3 个下侧 lane 2、第 4 个上侧 lane 2……上下两列交错叠加；
 * 簇内圆点沿轴向右小幅错开（dotX），只有簇首渲染时间标签（isTimeLeader）；
 * 单任务时间点仍按既有节奏上下交替（lane 1）。
 * 间距动态计算：当天任务用 TIMELINE_SLOT_WIDTH（204）；过去天数同一天的任务用
 * TIMELINE_COMPACT_SLOT_WIDTH（132）更紧凑（相邻任一为同分钟多任务簇时回退为
 * slotWidth，避免多任务簇两侧卡片与气泡在 132px 槽距下横向重叠）；跨天额外加 TIMELINE_DAY_GAP（24）。
 * 时间标签为每个时间点自己的时间，总宽度只随时间点数量与日期分组变化。不修改入参数组。
 * @param {Array} children 图谱子节点数组（buildSessionGraph + attachFiles 产物）
 * @param {{ now?: number, slotWidth?: number }} opts
 * @returns {{ items: Array, trackWidth: number, slotWidth: number, defaultIndex: number }}
 */
export function buildTaskTimeline(children, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {}
  const now = isFiniteNumber(o.now) ? o.now : Date.now()
  const slotWidth = isFiniteNumber(o.slotWidth) && o.slotWidth > TIMELINE_CARD_WIDTH
    ? o.slotWidth
    : TIMELINE_SLOT_WIDTH
  const list = Array.isArray(children)
    ? children.map((node, index) => ({ node, index })).filter((it) => it.node && typeof it.node === 'object')
    : []
  if (list.length === 0) {
    return { items: [], trackWidth: 0, slotWidth, defaultIndex: -1 }
  }

  const entries = list.map(({ node, index }) => {
    // 2026-12-25 用户要求：时间线节点状态与任务栏同口径，优先取 displayStatus（首席技术官根节点 = 最新子会话状态）
    // 2026-12-28 修正：时间线只认四态样式与运行中动效/气泡，executing、dispatching 统一归入 running
    const rawStatus = GRAPH_STATUS[node.displayStatus]
      ? node.displayStatus
      : (GRAPH_STATUS[node.status] ? node.status : 'waiting')
    const status = rawStatus === 'executing' || rawStatus === 'dispatching' ? 'running' : rawStatus
    return {
      index,
      node,
      status,
      created: isFiniteNumber(node.created) ? node.created : null,
      activityAt: activityAtOf(node)
    }
  })
  const untimed = entries.filter((e) => e.created === null)
  const timed = entries.filter((e) => e.created !== null)
    .sort((a, b) => (a.created - b.created) || (a.index - b.index))
  const ordered = untimed.concat(timed)
  const todayKey = localDayKeyOf(now)

  // 按分钟聚簇：缺时间任务各占一个独立簇；同分钟任务归入同一时间点簇
  const clusters = []
  for (let i = 0; i < ordered.length;) {
    const first = ordered[i]
    const key = minuteKeyOf(first.created)
    const members = [first]
    i += 1
    if (key !== null) {
      while (i < ordered.length && minuteKeyOf(ordered[i].created) === key) {
        members.push(ordered[i])
        i += 1
      }
    }
    clusters.push(members)
  }

  let x = TIMELINE_PAD_X
  let prev = null
  let prevLen = 0
  let seq = 0
  const items = []
  for (let ci = 0; ci < clusters.length; ci += 1) {
    const members = clusters[ci]
    const first = members[0]
    const dayKey = localDayKeyOf(first.created)
    let compact = false
    if (prev !== null) {
      const prevDay = localDayKeyOf(prev.created)
      const sameDay = dayKey !== null && prevDay !== null && dayKey === prevDay
      const bothUntimed = dayKey === null && prevDay === null
      if (sameDay) {
        compact = dayKey !== todayKey
        // 相邻任一为同分钟多任务簇时回退为当天槽距：多任务簇上下两侧都有卡片，
        // 紧凑槽位 132px 小于卡片宽 188px 与气泡最大宽 196px，会让相邻簇同层卡片/气泡横向重叠
        if (compact && (members.length > 1 || prevLen > 1)) compact = false
        x += compact ? TIMELINE_COMPACT_SLOT_WIDTH : slotWidth
      } else if (bothUntimed) {
        x += slotWidth
      } else {
        x += slotWidth + TIMELINE_DAY_GAP
      }
    }
    prev = first
    prevLen = members.length
    const clusterX = Math.round(x)
    const n = members.length
    const dotStep = n > 1 ? Math.min(TIMELINE_DOT_STEP, TIMELINE_DOT_SPAN / (n - 1)) : 0
    for (let k = 0; k < n; k += 1) {
      const e = members[k]
      // 单任务时间点沿用上下交错节奏；同分钟多任务簇内固定第 1 个下侧，上下两列按 lane 逐层叠加
      const side = n === 1 ? (ci % 2 === 0 ? 'down' : 'up') : (k % 2 === 0 ? 'down' : 'up')
      const lane = n === 1 ? 1 : Math.floor(k / 2) + 1
      items.push({
        index: e.index,
        node: e.node,
        status: e.status,
        activityAt: e.activityAt,
        created: e.created,
        seq: seq++,
        x: clusterX,
        dotX: Math.round(clusterX + k * dotStep),
        side,
        lane,
        compact,
        isTimeLeader: k === 0,
        timeLabel: e.created !== null ? formatListTime(e.created, now) : '未记录时间'
      })
    }
  }
  // 输出顺序恢复为传入子会话顺序，便于与图谱/状态筛选一致
  items.sort((a, b) => a.index - b.index)

  const lastX = items.reduce((max, it) => (it.x > max ? it.x : max), TIMELINE_PAD_X)
  const trackWidth = Math.round(lastX + 15 + TIMELINE_CARD_WIDTH + TIMELINE_PAD_X)
  return {
    items,
    trackWidth,
    slotWidth,
    defaultIndex: pickDefaultTimelineIndex(items)
  }
}

/**
 * 失败原因文案（2026-12-22 用户要求：失败要有失败原因）：
 * 优先取节点自带 error 文案，其次按 outcome 给出可读原因；非失败状态返回空串。
 */
export function taskFailureReason(node) {
  if (!node || typeof node !== 'object') return ''
  if (node.status !== 'failed') return ''
  const raw = typeof node.error === 'string' ? node.error.trim() : ''
  if (raw) return raw
  if (node.outcome === 'interrupted') return '会话被中断，任务未完成'
  if (node.outcome === 'failed') return '会话执行失败（outcome：failed）'
  return '任务执行失败，会话未返回具体原因'
}

/**
 * 执行结果文案：按状态、耗时与生成文件数生成可读摘要（无接口字段时如实描述）
 */
export function taskResultText(node) {
  if (!node || typeof node !== 'object') return '暂无执行结果'
  const files = Array.isArray(node.files) ? node.files : []
  const status = GRAPH_STATUS[node.status] ? node.status : 'waiting'
  const dur = formatDuration(node.durationMs)
  if (status === 'running') return dur ? `正在执行，已运行 ${dur}` : '正在执行中'
  if (status === 'waiting') return '尚未开始执行，等待执行'
  if (status === 'failed') {
    const base = dur ? `执行失败，耗时 ${dur}` : '执行失败'
    return files.length > 0 ? `${base}，生成 ${files.length} 个文件` : base
  }
  const base = dur ? `已完成，耗时 ${dur}` : '已完成'
  return files.length > 0 ? `${base}，生成 ${files.length} 个文件` : `${base}，无文件变更`
}

// 最后一次会话角色文案：assistant → 助手，user → 用户，其它兜底「会话」
const LAST_MESSAGE_ROLE_LABELS = { assistant: '助手', user: '用户' }

// 单条原始消息的正文文本：新接口直接给 text 字段，旧形态拼接 content[] 里的 text 段
// （跳过 reasoning 思考与 tool 工具段）；无正文返回空串
function messageTextOf(message) {
  if (!message || typeof message !== 'object') return ''
  const flat = typeof message.text === 'string' ? message.text.trim() : ''
  if (flat) return flat
  const content = Array.isArray(message.content) ? message.content : []
  const parts = []
  for (const seg of content) {
    if (seg && seg.type === 'text' && typeof seg.text === 'string' && seg.text.trim()) {
      parts.push(seg.text.trim())
    }
  }
  return parts.join('\n').trim()
}

/**
 * 任务单「任务描述」段提取：从 Markdown 正文里找任务描述标题，取到下一个 Markdown 标题（或文末）之间。
 * 标题匹配对 # 层级与前后空白宽容（任务单为「## 任务描述」）；无该段或段内为空返回空串。
 * @param {string} text 消息正文（任务单 Markdown）
 * @returns {string}
 */
export function taskSheetDescriptionOf(text) {
  if (typeof text !== 'string' || !text.trim()) return ''
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  let start = -1
  for (let i = 0; i < lines.length; i += 1) {
    if (/^\s{0,3}#{1,6}\s*任务描述\s*$/.test(lines[i])) {
      start = i + 1
      break
    }
  }
  if (start === -1) return ''
  const body = []
  for (let i = start; i < lines.length; i += 1) {
    if (/^\s{0,3}#{1,6}\s+\S/.test(lines[i])) break
    body.push(lines[i])
  }
  return body.join('\n').trim()
}

/**
 * 当前会话（页面级任务）的任务说明（2026-12-23 用户确认口径）：
 * 取根会话首条用户消息（任务卡发起会话时发出的任务单 Markdown），优先取「任务描述」段；
 * 没有该段（普通会话直接提问等）回退整条正文；无用户消息或正文为空返回空串。
 * @param {Array} rows message.list 返回的原始消息数组（order=asc，取首条带正文的 user 消息）
 * @returns {string}
 */
export function taskBriefOfRows(rows) {
  const list = Array.isArray(rows) ? rows : []
  for (const m of list) {
    if (!m || typeof m !== 'object') continue
    const kind = typeof m.type === 'string' ? m.type : (typeof m.role === 'string' ? m.role : '')
    if (kind !== 'user') continue
    const text = messageTextOf(m)
    if (!text) continue
    return taskSheetDescriptionOf(text) || text
  }
  return ''
}

// 节点归属 agent：agent 为空/纯空白/非字符串归入未指派（分组与筛选共用口径）
export function agentKeyOf(node) {
  if (!node || typeof node !== 'object') return UNASSIGNED_AGENT
  return typeof node.agent === 'string' && node.agent.trim() !== '' ? node.agent : UNASSIGNED_AGENT
}

/**
 * 当前任务（图谱子节点）按 agent 分组统计（2026-12-24 用户要求：任务时间线左上角显示
 * 各 agent 小头像，并统计每个 agent 在本次任务的子任务数量）。
 * 口径：agent 为空/非法归入「未指派」；running 统计 running/executing，failed 统计 failed；
 * 不修改入参；按数量降序、同为数量按名字升序排序。
 * @param {Array} nodes 图谱子节点数组（graph.children）
 * @returns {Array<{agent: string, roleKey: string, count: number, running: number, failed: number}>}
 */
export function groupAgentsOfTask(nodes) {
  const list = Array.isArray(nodes) ? nodes : []
  const groups = new Map()
  for (const n of list) {
    if (!n || typeof n !== 'object') continue
    const agent = agentKeyOf(n)
    let g = groups.get(agent)
    if (!g) {
      g = {
        agent,
        roleKey: agent === UNASSIGNED_AGENT ? '' : roleKeyOfAgent(agent),
        count: 0,
        running: 0,
        failed: 0
      }
      groups.set(agent, g)
    }
    g.count++
    if (n.status === 'running' || n.status === 'executing') g.running++
    if (n.status === 'failed') g.failed++
  }
  return [...groups.values()].sort((a, b) => {
    if (a.count !== b.count) return b.count - a.count
    return a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0
  })
}

/**
 * 最后一次会话内容（2026-12-22 用户要求）：从 message.list 原始消息中取最新一条带正文文本的消息。
 * 口径：按 time.created 倒序选第一条有 text 段的消息（仅思考/工具调用的消息跳过）；
 * 时间缺失排最后，同时间按输入顺序稳定；正文超过 maxChars 截断并附省略号。
 * @param {Array} rows message.list 返回的原始消息数组（通常 order=desc）
 * @param {number} [maxChars] 正文最大字符数（默认 600，非法值不截断）
 * @returns {{ id: string, role: string, roleLabel: string, created: number|null, text: string }|null}
 *   无有效消息或无正文时返回 null
 */
export function lastMessageOf(rows, maxChars = 600) {
  const list = Array.isArray(rows) ? rows : []
  const candidates = list
    .map((message, index) => ({ message, index }))
    .filter((it) => it.message && typeof it.message === 'object')
    .map((it) => ({
      ...it,
      created: isFiniteNumber(it.message?.time?.created) ? it.message.time.created : null,
      text: messageTextOf(it.message)
    }))
    .filter((it) => it.text)
    .sort((a, b) => {
      if (a.created === null && b.created === null) return a.index - b.index
      if (a.created === null) return 1
      if (b.created === null) return -1
      if (a.created !== b.created) return b.created - a.created
      return a.index - b.index
    })
  if (candidates.length === 0) return null
  const hit = candidates[0]
  const role = typeof hit.message.type === 'string' ? hit.message.type : ''
  const limit = isFiniteNumber(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 0
  const text = limit > 0 && hit.text.length > limit ? `${hit.text.slice(0, limit)}…` : hit.text
  return {
    id: typeof hit.message.id === 'string' ? hit.message.id : '',
    role,
    roleLabel: LAST_MESSAGE_ROLE_LABELS[role] || '会话',
    created: hit.created,
    text
  }
}

/**
 * 最近若干条会话消息（2026-12-24 用户确认方案B：详情卡右侧「最近会话」面板）：
 * 从 message.list 原始消息（order=desc）中筛选带正文文本的消息，按 time.created 倒序取前 limit 条；
 * 时间缺失排最后，同时间按输入顺序稳定；正文超过 maxChars 截断并附省略号。
 * @param {Array} rows message.list 返回的原始消息数组（通常 order=desc）
 * @param {number} [maxChars] 正文最大字符数（默认 160，非法值不截断）
 * @param {number} [limit] 最多返回条数（默认 5，非法值按 5）
 * @returns {Array<{ id: string, role: string, roleLabel: string, created: number|null, text: string }>}
 *   无有效消息或无正文返回空数组
 */
export function recentMessagesOf(rows, maxChars = 160, limit = 5) {
  const list = Array.isArray(rows) ? rows : []
  const max = isFiniteNumber(limit) && limit > 0 ? Math.floor(limit) : 5
  const candidates = list
    .map((message, index) => ({ message, index }))
    .filter((it) => it.message && typeof it.message === 'object')
    .map((it) => ({
      ...it,
      created: isFiniteNumber(it.message?.time?.created) ? it.message.time.created : null,
      text: messageTextOf(it.message)
    }))
    .filter((it) => it.text)
    .sort((a, b) => {
      if (a.created === null && b.created === null) return a.index - b.index
      if (a.created === null) return 1
      if (b.created === null) return -1
      if (a.created !== b.created) return b.created - a.created
      return a.index - b.index
    })
    .slice(0, max)
  const textLimit = isFiniteNumber(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 0
  return candidates.map((it) => {
    const role = typeof it.message.type === 'string' ? it.message.type : ''
    const text = textLimit > 0 && it.text.length > textLimit ? `${it.text.slice(0, textLimit)}…` : it.text
    return {
      id: typeof it.message.id === 'string' ? it.message.id : '',
      role,
      roleLabel: LAST_MESSAGE_ROLE_LABELS[role] || '会话',
      created: it.created,
      text
    }
  })
}

// ===== 时间线输出文档泳道（2026-12-24：任务时间轴下方按任务对齐展示各任务产出的 Markdown 文档） =====
// 泳道文档组宽度：与任务卡片同宽 188，组左缘对齐任务卡片左缘
export const DOC_CHIP_WIDTH = 188
// 泳道单行文档高度与行间距
export const DOC_ROW_HEIGHT = 28
export const DOC_ROW_GAP = 6
// 文档组横向避让间距：下一组左缘与已占右缘须至少保持该距离
export const DOC_GROUP_GAP = 16
// 每个任务直出显示的文档数上限，超出部分折叠为「+N」
export const DOC_MAX_SHOWN = 2

// 文件名拆分：取 file 最后一段（/ 与 \ 都视为分隔符），缺失时回退完整 file
function docFileNameOf(file) {
  const parts = String(file).split(/[\\/]/)
  const last = parts[parts.length - 1]
  return typeof last === 'string' && last.trim() ? last : file
}

// 增删行数兜底：非有限数值或小于 0 归 0
function docDiffCountOf(v) {
  return isFiniteNumber(v) && v > 0 ? v : 0
}

/**
 * 取任务的输出文档列表：仅保留 file 匹配 .md/.mdx 的条目（与 TaskArchitectDocPanel 的 mdFiles 同口径）。
 * 条目非对象、file 非字符串或去空白后为空、同一 file 重复只保留首次；增删行数非法归 0。
 * 返回 [{ file, name, additions, deletions }]；node 非对象或 files 非数组返回空数组，不修改入参。
 */
export function docFilesOf(node) {
  const files = node && typeof node === 'object' && Array.isArray(node.files) ? node.files : []
  const seen = new Set()
  const list = []
  for (const f of files) {
    if (!f || typeof f !== 'object') continue
    const file = typeof f.file === 'string' ? f.file : ''
    if (!file.trim() || !/\.(md|mdx)$/i.test(file) || seen.has(file)) continue
    seen.add(file)
    list.push({
      file,
      name: docFileNameOf(file),
      additions: docDiffCountOf(f.additions),
      deletions: docDiffCountOf(f.deletions)
    })
  }
  return list
}

/**
 * 时间线输出文档泳道排布：逐任务收集 .md/.mdx 产出并按行避让放置。
 * - items 为 buildTaskTimeline 返回的 items（含 index/node/x/seq）；非数组按空数组，不修改入参。
 * - entries 按任务原下标（数组遍历序）输出，字段：index/x（卡片左缘 item.x - 15）/row/total/shown/more。
 * - 行分配：按 item.seq 升序依次放置，优先放到第一个满足「该行已占右缘 + DOC_GROUP_GAP <= 当前 x」的行，
 *   都放不下时新增一行，防止同分钟多任务文档组横向重叠。
 * - 返回 { entries, total, rowCount }：total 为全部任务文档总数，rowCount 为占用行数（无文档为 0）。
 */
export function buildDocLane(items, opts = {}) {
  const list = Array.isArray(items) ? items : []
  const valid = []
  list.forEach((raw, at) => {
    if (!raw || typeof raw !== 'object') return
    const docs = docFilesOf(raw.node)
    if (docs.length === 0) return
    valid.push({
      index: raw.index,
      at,
      x: isFiniteNumber(raw.x) ? raw.x - 15 : 0,
      seq: isFiniteNumber(raw.seq) ? raw.seq : 0,
      docs
    })
  })
  // 行分配：按 seq 升序（非有限按 0，同 seq 按数组原序稳定排序）依次放置
  const ordered = valid.slice().sort((a, b) => (a.seq - b.seq) || (a.at - b.at))
  const rowRight = []
  const rowOfAt = new Map()
  for (const it of ordered) {
    let row = -1
    for (let r = 0; r < rowRight.length; r += 1) {
      if (rowRight[r] + DOC_GROUP_GAP <= it.x) {
        row = r
        break
      }
    }
    if (row === -1) {
      row = rowRight.length
      rowRight.push(-Infinity)
    }
    rowRight[row] = it.x + DOC_CHIP_WIDTH
    rowOfAt.set(it.at, row)
  }
  const entries = valid.map((it) => {
    const shown = it.docs.slice(0, DOC_MAX_SHOWN)
    return {
      index: it.index,
      x: it.x,
      row: rowOfAt.get(it.at),
      total: it.docs.length,
      shown,
      more: it.docs.length - shown.length
    }
  })
  const total = entries.reduce((sum, e) => sum + e.total, 0)
  return { entries, total, rowCount: rowRight.length }
}
