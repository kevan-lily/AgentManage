// 用量聚合纯函数断言：用真实服务数据（session.list + experimental stats）验证行为
// 运行方式：node scripts/verify-usage-agg.mjs（需 OPENCODE_BASE_URL / OPENCODE_PW 环境变量）
import { OpenCode } from '@opencode/client'
import {
  sessionTotalTokens,
  statsTotalTokens,
  localDate,
  aggregateDailyStats,
  recentTrend,
  todayEntry,
  sessionsOfDay,
  sessionsByOutcome,
  activeSessions,
  aggregateByProject,
  sessionDurationMinutes,
  formatTokens
} from '../src/utils/usageAgg.js'

const assert = (cond, name) => {
  if (!cond) {
    console.error(`FAIL: ${name}`)
    process.exitCode = 1
  } else {
    console.log(`PASS: ${name}`)
  }
}

const pw = process.env.OPENCODE_PW
const baseUrl = process.env.OPENCODE_BASE_URL || 'http://127.0.0.1:51015'
const client = OpenCode.make({
  baseUrl,
  headers: { Authorization: 'Basic ' + Buffer.from('opencode:' + pw).toString('base64') }
})

// 拉真实数据
const listRes = await client.session.list({ limit: '50' })
const sessions = listRes.data
const stats = await client.experimental.session.stats({})

console.log(`真实数据：sessions=${sessions.length}，服务端 stats.sessions=${stats.sessions}`)

// 1. sessionTotalTokens：与手工求和一致
const s0 = sessions.find(s => s.tokens)
assert(s0 && sessionTotalTokens(s0) === (s0.tokens.input || 0) + (s0.tokens.output || 0) + (s0.tokens.reasoning || 0) + (s0.tokens.cache?.read || 0) + (s0.tokens.cache?.write || 0), 'sessionTotalTokens 与手工求和一致')
assert(sessionTotalTokens(null) === 0 && sessionTotalTokens({}) === 0, 'sessionTotalTokens 空输入返回 0')

// 2. statsTotalTokens：服务端 tokens 块求和
assert(statsTotalTokens(stats.tokens) === (stats.tokens.input + stats.tokens.output + stats.tokens.reasoning + stats.tokens.cache.read + stats.tokens.cache.write), 'statsTotalTokens 与服务端字段求和一致')

// 3. localDate：本地时区格式
const nowTs = Date.now()
assert(/^\d{4}-\d{2}-\d{2}$/.test(localDate(nowTs)), 'localDate 输出 YYYY-MM-DD')
assert(localDate(nowTs) === localDate(nowTs), 'localDate 确定性')
// 固定时间戳 → 固定日期：用本地字段构造 2024-01-16 00:30（东八区下其 UTC 表示已是 01-15），
// 期望值取本地日期字段；若实现误用 getUTC* 字段（回退 UTC 语义）将得到 '2024-01-15'，此处断言失败
assert(localDate(new Date(2024, 0, 16, 0, 30).getTime()) === '2024-01-16', 'localDate 固定时间戳取本地日期（防回退 UTC 字段）')
assert(localDate(new Date(2024, 0, 15, 23, 30).getTime()) === '2024-01-15', 'localDate 固定时间戳不跨日偏移')

// 4. aggregateDailyStats：总量守恒 + 日期倒序
const daily = aggregateDailyStats(sessions)
const dailySum = daily.reduce((sum, d) => sum + d.totalTokens, 0)
const manualSum = sessions.reduce((sum, s) => sum + sessionTotalTokens(s), 0)
assert(dailySum === manualSum, `aggregateDailyStats 总量守恒（${dailySum} === ${manualSum}）`)
const dateOk = daily.every((d, i) => i === 0 || daily[i - 1].date >= d.date)
assert(dateOk, 'aggregateDailyStats 日期倒序')
const countSum = daily.reduce((sum, d) => sum + d.count, 0)
assert(countSum === sessions.filter(s => s.time?.updated).length, 'aggregateDailyStats 会话计数守恒')

// 5. recentTrend：升序 + 最多 7 条
const trend = recentTrend(daily, 7)
assert(trend.length <= 7, `recentTrend 最多 7 天（实际 ${trend.length}）`)
const trendAsc = trend.every((d, i) => i === 0 || trend[i - 1].date <= d.date)
assert(trendAsc, 'recentTrend 升序（最早在前）')
assert(trend.every(d => 'date' in d && 'totalTokens' in d), 'recentTrend 字段形状 {date, totalTokens}（TokenChart props 兼容）')

// 6. todayEntry：今天或 null
const today = todayEntry(daily)
assert(today === null || today.date === localDate(Date.now()), 'todayEntry 返回今天条目或 null')

// 7. sessionsOfDay：全部日期匹配且倒序
const dayList = sessionsOfDay(sessions, localDate(Date.now()))
assert(dayList.every(s => localDate(s.time.updated) === localDate(Date.now())), 'sessionsOfDay 全部属于指定日期')

// 8. sessionsByOutcome('failed')：包含真实失败会话
const manualFailed = sessions.filter(s => s.outcome === 'failed')
const failed = sessionsByOutcome(sessions, 'failed', 50)
assert(failed.length === manualFailed.length, `sessionsByOutcome failed 数量一致（${failed.length} === ${manualFailed.length}）`)
console.log(`  真实失败会话：${manualFailed.map(s => s.title).join('、') || '（无）'}`)

// 9. activeSessions：24h 内
const active = activeSessions(sessions)
const threshold = Date.now() - 24 * 3600 * 1000
assert(active.every(s => s.time.updated >= threshold), 'activeSessions 全部在 24h 内')
assert(active.length === sessions.filter(s => s.time.updated >= threshold).length, 'activeSessions 数量与手工筛选一致')

// 10. aggregateByProject：分组数与手工一致 + tokens 守恒
const byProject = aggregateByProject(sessions)
const manualDirs = new Set(sessions.filter(s => s.location?.directory).map(s => s.location.directory))
assert(byProject.length === manualDirs.size, `aggregateByProject 目录数一致（${byProject.length} === ${manualDirs.size}）`)
const projTokenSum = byProject.reduce((sum, p) => sum + p.tokens, 0)
assert(projTokenSum === manualSum, 'aggregateByProject tokens 守恒')
const lastActiveSorted = byProject.every((p, i) => i === 0 || byProject[i - 1].lastActive >= p.lastActive)
assert(lastActiveSorted, 'aggregateByProject 按最近活跃倒序')

// 11. sessionDurationMinutes：与手工计算一致
const s1 = sessions.find(s => s.time?.created && s.time?.updated)
const expectMin = Math.round((s1.time.updated - s1.time.created) / 60000)
assert(sessionDurationMinutes(s1) === expectMin, `sessionDurationMinutes 与手工计算一致（${expectMin} 分钟）`)
assert(sessionDurationMinutes({ time: {} }) === null, 'sessionDurationMinutes 缺时间戳返回 null')

// 12. formatTokens：边界值
assert(formatTokens(0) === '0', 'formatTokens(0)')
assert(formatTokens(999) === '999', 'formatTokens(999)')
assert(formatTokens(1500) === '1.5K', 'formatTokens(1500)')
assert(formatTokens(2500000) === '2.5M', 'formatTokens(2500000)')
assert(formatTokens(null) === '0', 'formatTokens(null)')

console.log('\n服务端聚合交叉参考：')
console.log(`  服务端 tokens 总量口径值：${statsTotalTokens(stats.tokens)}（range ${stats.range.sessions} 个会话全量）`)
console.log(`  最近 50 会话前端聚合值：${manualSum}（session.list 口径）`)
console.log(`  activeDays=${stats.activeDays} streak=${stats.streak} activity 天数=${stats.activity?.length}`)
console.log(process.exitCode ? '\n存在失败断言' : '\n全部断言通过')
