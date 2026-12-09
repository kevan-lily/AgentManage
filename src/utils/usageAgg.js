// 用量聚合纯函数：输入 OpenCode 会话列表与服务端聚合结果，输出 dashboard 组件所需形状。
// 全部为无副作用纯函数（不依赖 Vue / store / 网络），便于将来脱离浏览器环境补测试。

// 会话 Token 总量口径：输入 + 输出 + 推理 + 缓存读 + 缓存写（服务端 tokens 字段全量求和）
export function sessionTotalTokens(session) {
  const t = session?.tokens
  if (!t) return 0
  return (t.input || 0) + (t.output || 0) + (t.reasoning || 0) + (t.cache?.read || 0) + (t.cache?.write || 0)
}

// 服务端聚合（/api/experimental/session/stats 的 tokens 块）同口径求和
export function statsTotalTokens(tokens) {
  if (!tokens) return 0
  return (tokens.input || 0) + (tokens.output || 0) + (tokens.reasoning || 0) + (tokens.cache?.read || 0) + (tokens.cache?.write || 0)
}

// 毫秒时间戳 → 本地日期字符串 YYYY-MM-DD（按用户本地时区分组，避免 UTC 跨日错位）
export function localDate(ts) {
  const d = new Date(ts)
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${month}-${day}`
}

// 会话列表 → 按本地日期聚合，输出 [{date, input, output, totalTokens, count}]（日期倒序，最新在前）
export function aggregateDailyStats(sessions) {
  const byDate = new Map()
  for (const s of sessions || []) {
    const ts = s?.time?.updated
    if (!ts) continue
    const date = localDate(ts)
    if (!byDate.has(date)) {
      byDate.set(date, { date, input: 0, output: 0, totalTokens: 0, count: 0 })
    }
    const day = byDate.get(date)
    day.input += s.tokens?.input || 0
    day.output += s.tokens?.output || 0
    day.totalTokens += sessionTotalTokens(s)
    day.count++
  }
  return Array.from(byDate.values()).sort((a, b) => b.date.localeCompare(a.date))
}

// 最近 N 天趋势（升序，最早在前），供折线图：[{date, totalTokens}]
export function recentTrend(dailyStats, days = 7) {
  return (dailyStats || [])
    .slice(0, days)
    .map((d) => ({ date: d.date, totalTokens: d.totalTokens }))
    .reverse()
}

// 今日聚合条目（无数据返回 null）
export function todayEntry(dailyStats) {
  const today = localDate(Date.now())
  return (dailyStats || []).find((d) => d.date === today) || null
}

// 某一天的会话子列表（更新时间倒序）
export function sessionsOfDay(sessions, dateStr) {
  return (sessions || [])
    .filter((s) => s?.time?.updated && localDate(s.time.updated) === dateStr)
    .sort((a, b) => (b.time?.updated || 0) - (a.time?.updated || 0))
}

// 按结果筛选会话（outcome: 'failed' | 'interrupted' | 'succeeded'，最近在前）
export function sessionsByOutcome(sessions, outcome, limit = 5) {
  return (sessions || [])
    .filter((s) => s?.outcome === outcome)
    .sort((a, b) => (b.time?.updated || 0) - (a.time?.updated || 0))
    .slice(0, limit)
}

// 活跃会话：withinMs 毫秒内有更新（默认近 24 小时），最近在前
export function activeSessions(sessions, withinMs = 24 * 3600 * 1000) {
  const threshold = Date.now() - withinMs
  return (sessions || [])
    .filter((s) => (s?.time?.updated || 0) >= threshold)
    .sort((a, b) => (b.time?.updated || 0) - (a.time?.updated || 0))
}

// 按工作目录聚合：[{directory, sessions, tokens, lastActive}]（最近活跃在前）
export function aggregateByProject(sessions) {
  const byDir = new Map()
  for (const s of sessions || []) {
    const dir = s?.location?.directory
    if (!dir) continue
    if (!byDir.has(dir)) {
      byDir.set(dir, { directory: dir, sessions: 0, tokens: 0, lastActive: 0 })
    }
    const p = byDir.get(dir)
    p.sessions++
    p.tokens += sessionTotalTokens(s)
    p.lastActive = Math.max(p.lastActive, s.time?.updated || 0)
  }
  return Array.from(byDir.values()).sort((a, b) => b.lastActive - a.lastActive)
}

// 会话持续时长（分钟）：created → updated，缺时间戳返回 null
export function sessionDurationMinutes(session) {
  const created = session?.time?.created
  const updated = session?.time?.updated
  if (!created || !updated || updated < created) return null
  return Math.round((updated - created) / 60000)
}

// Token 数格式化：≥100 万显示 M，≥1000 显示 K，其余原样
export function formatTokens(num) {
  if (!num) return '0'
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`
  if (num >= 1000) return `${(num / 1000).toFixed(1)}K`
  return String(num)
}
