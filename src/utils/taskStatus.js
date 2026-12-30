// 任务生命周期状态推导（2026-12-29）：纯函数，不碰 Vue / 网络 / 存储
// 状态由关联会话（卡上 sessions[].sessionID 根会话 + 全量会话里按 parentID 递归挂接的子孙会话）
// 的真实执行事实自动推导，口径复用 sessionGraph.js 的 sessionStatusOf，不另造一套会话状态判定。
import { sessionStatusOf } from './sessionGraph.js'

// 任务状态枚举与展示元数据（与插件侧 TASK_STATUSES 一致）
export const TASK_STATUS = {
  todo: { label: '待办', key: 'todo' },
  doing: { label: '进行中', key: 'doing' },
  done: { label: '已完成', key: 'done' },
  blocked: { label: '阻塞', key: 'blocked' }
}

// 合法状态数组（顺序固定，校验与遍历用）
export const TASK_STATUSES = ['todo', 'doing', 'done', 'blocked']

// 状态是否合法
export function isValidTaskStatus(v) {
  return typeof v === 'string' && TASK_STATUSES.includes(v)
}

// 状态中文标签：未知状态回落待办
export function taskStatusLabel(status) {
  return TASK_STATUS[status]?.label || TASK_STATUS.todo.label
}

// 归一全量会话列表：兼容 session.list 返回数组或 { data: [] }
function normalizeSessionList(sessions) {
  if (Array.isArray(sessions)) return sessions.filter((s) => s && typeof s === 'object' && typeof s.id === 'string' && s.id)
  if (sessions && typeof sessions === 'object' && Array.isArray(sessions.data)) {
    return sessions.data.filter((s) => s && typeof s === 'object' && typeof s.id === 'string' && s.id)
  }
  return []
}

// 收集某张任务卡的关联会话：根会话 id + 按 parentID 递归挂接的子孙会话（BFS，防环）
// 返回 { roots: 有效根会话 id 数组, related: 全量列表里命中的会话数组 }
export function collectTaskSessions(card, sessions) {
  const list = normalizeSessionList(sessions)
  const rootIds = []
  const rawSessions = card && Array.isArray(card.sessions) ? card.sessions : []
  for (const item of rawSessions) {
    const sid = item && typeof item.sessionID === 'string' ? item.sessionID : ''
    if (sid && !rootIds.includes(sid)) rootIds.push(sid)
  }
  if (rootIds.length === 0) return { roots: [], related: [] }
  // 父会话 → 子会话索引（按 parentID 挂接）
  const childrenOf = new Map()
  for (const s of list) {
    const pid = typeof s.parentID === 'string' ? s.parentID : ''
    if (!pid) continue
    if (!childrenOf.has(pid)) childrenOf.set(pid, [])
    childrenOf.get(pid).push(s)
  }
  const visited = new Set()
  const queue = [...rootIds]
  const related = []
  while (queue.length > 0) {
    const id = queue.shift()
    if (visited.has(id)) continue
    visited.add(id)
    const hit = list.find((s) => s.id === id)
    if (hit) related.push(hit)
    const kids = childrenOf.get(id) || []
    for (const kid of kids) {
      if (!visited.has(kid.id)) queue.push(kid.id)
    }
  }
  return { roots: rootIds, related }
}

// 从关联会话推导任务状态与原因
// 返回 { status, reason }；卡上有关联会话但全量列表一条都查不到时返回 null（无法判定，保持现状不写盘）
export function deriveTaskStatus(card, sessions, activeMap) {
  const { roots, related } = collectTaskSessions(card, sessions)
  if (roots.length === 0) return { status: 'todo', reason: '' }
  if (related.length === 0) return null
  const statuses = related.map((s) => ({ session: s, status: sessionStatusOf(s, activeMap) }))
  // 运行中优先级最高：有会话在跑就是进行中
  if (statuses.some((it) => it.status === 'running')) return { status: 'doing', reason: '' }
  // 任一失败（failed / interrupted）判阻塞，原因列出失败会话标题（最多 3 个）
  const failed = statuses.filter((it) => it.status === 'failed')
  if (failed.length > 0) {
    // 同名失败会话去重后再截最多 3 个，避免重复标题刷屏
    const names = Array.from(new Set(failed.map((it) => {
      const t = typeof it.session.title === 'string' && it.session.title.trim() ? it.session.title.trim() : it.session.id
      return t
    }))).slice(0, 3)
    return { status: 'blocked', reason: `关联会话失败：${names.join('、')}` }
  }
  // 全部已完成才标已完成
  if (statuses.every((it) => it.status === 'completed')) return { status: 'done', reason: '' }
  // 其余等待态（等待首包 / 等待确认）归进行中
  return { status: 'doing', reason: '' }
}

// 全量对账：返回与卡上现状有差异的更新项 [{ id, status, reason }]
// 卡缺 id 或推导结果无法判定（null）跳过；旧卡缺 status 视为 todo，不因归一差异写盘
export function planTaskStatusUpdates(cards, sessions, activeMap) {
  const list = Array.isArray(cards) ? cards : []
  const updates = []
  for (const card of list) {
    if (!card || typeof card.id !== 'string' || !card.id) continue
    const derived = deriveTaskStatus(card, sessions, activeMap)
    if (!derived) continue
    const curStatus = isValidTaskStatus(card.status) ? card.status : 'todo'
    const curReason = typeof card.statusReason === 'string' ? card.statusReason : ''
    if (derived.status === curStatus && derived.reason === curReason) continue
    updates.push({ id: card.id, status: derived.status, reason: derived.reason })
  }
  return updates
}
