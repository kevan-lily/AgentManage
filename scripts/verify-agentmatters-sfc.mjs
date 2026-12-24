// AgentMatters 员工事项组件验证（2026-12-17 改版：横排卡片 + 卡内任务列表 + 点击详细弹窗 + 待拍板提示）：照抄 scripts/verify-avatars-sfc.mjs（compiler-sfc 解析 + 临时 mjs 动态导入纯函数）
// 与 scripts/verify-dashboard-sfc.mjs 的模板绑定对照 + 负向自检模式
// 断言五类契约：
//   1. aggregateByAgent 纯函数（非 setup 块导出）：按 agent 分组计数、未指派归组、rangeDays=1 当日过滤、
//      failed 计数、latestTitle、排序、空输入
//   2. compileScript / compileTemplate 零错误
//   3. expose refresh（defineExpose）
//   4. 模板含 el-radio-group / SessionConversationDrawer / AvatarIcon 及正确 import 路径
//   5. props 无必填（每个 prop 都有 default）+ 模板绑定对照 + 负向自检
//   6. 动态刷新心跳（2026-12-17 刷新分级）：refreshIntervalMs 有运行中会话 3s / 无 10s、唯一入口 restartRefreshTimer
//      先清后启（禁叠加定时器）、refreshSilent 不置 loading、onBeforeUnmount 清定时器、旧 SessionMessagesDialog 防回潮
//   7. 工作状态标识收敛（用户 2026-12-17 口径）：岗位 tag 承载全部状态色（空闲恒 info / working 下 contextLevel
//      2/1/0 → danger/warning/success，橙红仅在执行任务时判断）、status-dot/status-tag 删除防回潮、AvatarIcon 传 working
//   8. 任务列表项目标识（2026-12-17）：projectNameOf basename 语义 / contextTokensOf 运行中优先 /
//      模板两处 v-if 绑定 / .task-project-tag 与 .matter-task-project 样式
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { AGENT_ROLES } from '../src/constants/agentRoles.js'

const target = join(dirname(fileURLToPath(import.meta.url)), '../src/components/dashboard/AgentMatters.vue')

// 断言工具：PASS/FAIL 即时打印，失败置退出码
let failedCount = 0
const fail = (name) => { console.error(`FAIL: ${name}`); failedCount++ }
const pass = (name) => console.log(`PASS: ${name}`)
const assert = (cond, name) => { if (cond) pass(name); else fail(name) }

// ---------- 1. 组件文件存在 ----------
let source
try {
  source = readFileSync(target, 'utf-8')
  pass('组件文件存在: src/components/dashboard/AgentMatters.vue')
} catch {
  fail(`组件文件不存在: src/components/dashboard/AgentMatters.vue`)
  console.log('\n1 项失败')
  process.exit(1)
}

// ---------- 2. parse + compileScript + compileTemplate 零错误 ----------
const { descriptor, errors } = parse(source, { filename: 'AgentMatters.vue' })
const fileErrors = [...errors]
if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'AgentMatters.vue' })
  } catch (e) {
    fileErrors.push(e)
  }
}
if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'AgentMatters.vue',
    filename: 'AgentMatters.vue',
    source: descriptor.template.content,
    compilerOptions: { mode: 'module' }
  })
  fileErrors.push(...tpl.errors)
}
assert(fileErrors.length === 0, `parse + compileScript + compileTemplate 零错误（${fileErrors.length} 个错误${fileErrors[0] ? `：${fileErrors[0].message}` : ''}）`)

// ---------- 3. aggregateByAgent 纯函数：普通 <script> 块导出 + 行为断言 ----------
const plainScript = descriptor.script?.content ?? ''
if (!plainScript) {
  fail('缺少普通 <script> 块（aggregateByAgent 必须从非 setup 块导出，供校验脚本直接 import）')
}
let mod = null
if (plainScript) {
  if (!/export\s+function\s+aggregateByAgent/.test(plainScript)) {
    fail('普通 <script> 块未导出 aggregateByAgent')
  }
  // 普通块必须零依赖（写入临时文件后相对 import 会失效），含 import 即 FAIL
  if (/^\s*import\s/m.test(plainScript)) {
    fail('普通 <script> 块含 import（临时文件动态导入会因相对路径失效，纯函数必须零依赖自包含）')
  }
  // 把 script 块源码写入临时 mjs 动态导入，验证行为（临时文件用后即删）
  const tmpFile = join(tmpdir(), `verify-agentmatters-${Date.now()}.mjs`)
  try {
    writeFileSync(tmpFile, plainScript)
    mod = await import(pathToFileURL(tmpFile).href)
  } catch (e) {
    fail(`aggregateByAgent 动态导入失败: ${e.message}`)
  } finally {
    rmSync(tmpFile, { force: true })
  }
}

if (mod && typeof mod.aggregateByAgent === 'function') {
  pass('aggregateByAgent 可从普通 <script> 块独立导入')
  const { aggregateByAgent } = mod

  // 固定时间样本：今日中点 / 6 天前 / 8 天前（本机时区当日边界）
  const DAY = 24 * 3600 * 1000
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0)
  const startMs = startOfToday.getTime()
  const now = Date.now()
  const todayTs = startMs + Math.max(1, Math.floor((now - startMs) / 2)) // 今日零点与现在的中点，必在当日
  const ago6 = todayTs - 6 * DAY   // 近 7 天内（今日外）
  const ago8 = todayTs - 8 * DAY   // 近 7 天外
  // 会话样本构造器：extra 缺省时不带 outcome（测缺失字段不计失败）
  const mk = (id, agent, created, extra = {}) => ({
    id,
    title: `t-${id}`,
    agent,
    time: { created, updated: created },
    ...(extra.outcome ? { outcome: extra.outcome } : {}),
    ...(extra.model ? { model: extra.model } : {})
  })
  const sessions = [
    mk('s1', 'agentA', todayTs, { outcome: 'succeeded', model: { id: 'auto', providerID: 'llmproxy' } }),
    mk('s2', 'agentA', ago6, { outcome: 'failed' }),
    mk('s3', 'agentB', todayTs), // 无 outcome → 不计失败
    mk('s4', '', ago6),                         // 空串 → 未指派
    mk('s5', undefined, ago6, { outcome: 'succeeded' }), // undefined → 未指派
    mk('s6', null, ago8),                        // null → 未指派，且 8 天前（7 天范围外）
    mk('s7', 'lizhengkai_skill', ago6)           // 最高管理员置顶排序样本
  ]

  const all = aggregateByAgent(sessions, 7)
  const byName = Object.fromEntries(all.map((g) => [g.agent, g]))

  // 3a. 分组计数：7 天范围 = agentA(2) / agentB(1) / 未指派(2) / lizhengkai_skill(1)，s6 在范围外
  assert(all.length === 4, `rangeDays=7 分成 4 组（实际 ${all.length}）`)
  assert(byName['agentA']?.count === 2, `agentA 计数 2（实际 ${byName['agentA']?.count}）`)
  assert(byName['agentB']?.count === 1, `agentB 计数 1（实际 ${byName['agentB']?.count}）`)
  assert(byName['lizhengkai_skill']?.count === 1, `lizhengkai_skill 计数 1（实际 ${byName['lizhengkai_skill']?.count}）`)

  // 3b. undefined/null/空串全归「未指派」单组（s6 在范围外不计）
  const unassignedCount = all.filter((g) => g.agent === '未指派').length
  assert(unassignedCount === 1, `未指派恰好单组（实际 ${unassignedCount} 组）`)
  assert(byName['未指派']?.count === 2, `未指派计数 2（s4 空串 + s5 undefined，实际 ${byName['未指派']?.count}）`)
  // 三种空值直接构造 → 仍单组 count=3
  const onlyEmpty = aggregateByAgent([mk('e1', undefined, todayTs), mk('e2', null, todayTs), mk('e3', '', todayTs)], 7)
  assert(onlyEmpty.length === 1 && onlyEmpty[0].agent === '未指派' && onlyEmpty[0].count === 3,
    `三种空值输入归单组「未指派」count=3（实际 ${JSON.stringify(onlyEmpty.map((g) => [g.agent, g.count]))}）`)

  // 3c. rangeDays=1 只含当日 session（s2/s4/s5/s6/s7 全部过滤，只剩 s1/s3）
  const today = aggregateByAgent(sessions, 1)
  const todayNames = Object.fromEntries(today.map((g) => [g.agent, g]))
  assert(today.length === 2, `rangeDays=1 只剩 2 组（实际 ${today.length}）`)
  assert(todayNames['agentA']?.count === 1, `rangeDays=1 agentA 只含当日 1 条（实际 ${todayNames['agentA']?.count}）`)
  assert(todayNames['lizhengkai_skill'] === undefined, 'rangeDays=1 过滤掉 6 天前的 lizhengkai_skill 会话')
  // 今日会话时间戳非法（无 time.created）不入组且不崩溃
  const bad = aggregateByAgent([{ id: 'x', title: 'x', agent: 'a', time: {} }], 1)
  assert(bad.length === 0, '缺 time.created 的 session 被过滤不崩溃')

  // 3c-1. 旧创建但今日有更新的会话纳入今日范围（2026-12-18）
  const mkWithUpdated = (id, agent, created, updated, extra = {}) => ({
    id, title: `t-${id}`, agent, time: { created, updated }, ...extra
  })
  const oldCreated = startMs - 3 * DAY + 3600_000 // 3 天前创建
  const updatedToday = startMs + 3600_000          // 今日 1 点更新
  const oldUpdated = startMs - 3 * DAY + 3600_000  // 3 天前更新
  const todayWithOldCreated = aggregateByAgent([
    mkWithUpdated('u1', 'agentOld', oldCreated, updatedToday, { outcome: 'succeeded' })
  ], 1)
  assert(todayWithOldCreated.length === 1 && todayWithOldCreated[0].count === 1
    && todayWithOldCreated[0].sessions[0].id === 'u1',
    'created 在今日外、updated 在今日内 → 纳入今日范围')
  // 3c-2. created 与 updated 都在今日外 → 不纳入；运行中命中 runningMap → 纳入
  const bothOld = [mkWithUpdated('u2', 'agentOld', oldCreated, oldUpdated)]
  assert(aggregateByAgent(bothOld, 1).length === 0, 'created/updated 都在今日外且未运行 → 不纳入')
  const runningMap = { u2: { type: 'running' } }
  const withRunning = aggregateByAgent(bothOld, 1, Date.now(), runningMap)
  assert(withRunning.length === 1 && withRunning[0].count === 1, 'created/updated 都在今日外但 runningMap 命中 → 纳入')
  assert(aggregateByAgent(bothOld, 1, Date.now(), { u2: { type: 'idle' } }).length === 0, 'runningMap 非 running 类型 → 不纳入')
  // 3c-3. updated 缺失/非有限数且未运行 → 不纳入；缺 created 仍过滤
  const oldNoUpdated = { id: 'u3', title: 't-u3', agent: 'agentOld', time: { created: oldCreated } }
  const oldNaNUpdated = mkWithUpdated('u4', 'agentOld', oldCreated, NaN)
  assert(aggregateByAgent([oldNoUpdated, oldNaNUpdated], 1).length === 0,
    '旧创建且 updated 缺失/非法、未运行 → 不纳入')
  assert(aggregateByAgent([{ id: 'u5', agent: 'agentOld', time: { updated: updatedToday } }], 1).length === 0,
    '缺 time.created 的会话仍被过滤（即使 updated 在今日内）')
  // 3c-4. 不传 runningMap（三参旧调用）行为兼容
  assert(aggregateByAgent(bothOld, 1, Date.now()).length === 0, '不传 runningMap 时旧三参调用兼容')
  // 3c-5. Minor 补充（2026-12-18 Task 2 顺手补）：runningMap 传 null 不崩溃；updated: Infinity 不纳入今日范围
  let nullRunRes = null
  try {
    nullRunRes = aggregateByAgent([mkWithUpdated('n1', 'agentOld', oldCreated, updatedToday)], 1, Date.now(), null)
  } catch {
    nullRunRes = null
  }
  assert(Array.isArray(nullRunRes) && nullRunRes.length === 1 && nullRunRes[0].sessions[0].id === 'n1',
    'aggregateByAgent 第 4 参 runningMap 传 null 不崩溃且 updated 在今日内仍纳入')
  assert(aggregateByAgent([mkWithUpdated('n2', 'agentOld', oldCreated, Infinity)], 1).length === 0,
    'updated: Infinity（非有限数）→ 不纳入今日范围')

  // 3f. failed 计数（outcome === 'failed'）与 latestTitle（组内最近会话标题）
  assert(byName['agentA']?.failed === 1, `agentA failed 计数 1（实际 ${byName['agentA']?.failed}）`)
  assert(byName['agentB']?.failed === 0, `agentB failed 计数 0（实际 ${byName['agentB']?.failed}）`)
  assert(byName['agentA']?.latestTitle === 't-s1', `agentA latestTitle 取最近会话（实际 ${byName['agentA']?.latestTitle}）`)

  // 3g. 输出排序（2026-12-17 改版）：TOP_ADMIN 置顶 → 工作中优先 → count 降序 → latestTs 降序 → 名字升序兜底
  // 用固定偏移样本 + 注入 now，避免当日边界（今日中点距 now 可能 < 90 秒）造成 working 判定漂移
  const sortNow = Date.now()
  const mkSort = (id, agent, updated) => ({
    id,
    title: `t-${id}`,
    agent,
    time: { created: updated, updated }
  })
  const sortSessions = [
    mkSort('k1', 'zzWorking', sortNow - 60_000), // 工作中（60 秒前活跃）
    mkSort('k2', 'lizhengkai_skill', sortNow - 300_000), // 置顶：非工作状态也置顶
    mkSort('k3', 'idleBig', sortNow - 400_000),
    mkSort('k4', 'idleBig', sortNow - 500_000), // idleBig count=2
    mkSort('k5', 'idleSmall', sortNow - 400_000), // idleSmall count=1，latest 400 秒前
    mkSort('k6', 'idleTiny', sortNow - 800_000), // idleTiny count=1，latest 800 秒前
    mkSort('k7', 'zzSame', sortNow - 900_000),
    mkSort('k8', 'aaSame', sortNow - 900_000) // 与 zzSame count/latest 全同 → 名字升序兜底
  ]
  const sorted = aggregateByAgent(sortSessions, 7, sortNow)
  const sortedOrder = sorted.map((g) => g.agent)
  assert(sortedOrder[0] === 'lizhengkai_skill', `最高管理员置顶（实际 ${sortedOrder[0]}）`)
  const restOrder = sortedOrder.slice(1)
  assert(restOrder[0] === 'zzWorking', `工作中优先于空闲（实际首位 ${restOrder[0]}）`)
  const idleOrder = restOrder.slice(1)
  assert(
    JSON.stringify(idleOrder) === JSON.stringify(['idleBig', 'idleSmall', 'idleTiny', 'aaSame', 'zzSame']),
    `空闲组按 count 降序 → latestTs 降序 → 名字升序（实际 ${idleOrder.join(' > ')}）`
  )

  // 3h. 组内 sessions 字段：原样会话数组，时间倒序（s1 今日在前）
  const aSessions = byName['agentA']?.sessions ?? []
  assert(aSessions.length === 2, `agentA 组 sessions 长度 2（实际 ${aSessions.length}）`)
  assert(aSessions[0]?.id === 's1', `组内 sessions 按时间倒序（首条 ${aSessions[0]?.id}）`)
  const structOk = all.every((g) =>
    ['agent', 'count', 'failed', 'latestTitle', 'sessions'].every((k) => k in g)
  )
  assert(structOk, '每条输出含全部 5 个契约字段')
  // 3h-1. lastActiveTs（2026-12-17 第二轮）：组内 max(time.updated ?? time.created)，缺失/非有限数跳过
  assert(all.every((g) => typeof g.lastActiveTs === 'number' && Number.isFinite(g.lastActiveTs)),
    '每组输出含有限数值 lastActiveTs')
  const mkAct = (id, agent, created, updated) => ({
    id, title: `t-${id}`, agent,
    time: { created, ...(updated !== undefined ? { updated } : {}) }
  })
  const actBase = Date.now()
  const actRes = aggregateByAgent([
    mkAct('a1', 'actA', actBase - 500_000, actBase - 100_000), // updated 更新 → 取 updated
    mkAct('a2', 'actA', actBase - 200_000, undefined), // updated 缺失 → 回退 created
    mkAct('a3', 'actA', actBase - 50_000, NaN) // updated 非有限数 → 跳过不计（不覆盖有效最大值）
  ], 7, actBase)
  const actA = actRes.find((g) => g.agent === 'actA')
  assert(actA && actA.lastActiveTs === actBase - 100_000,
    `lastActiveTs 取组内 max(time.updated ?? time.created)，非有限数跳过（期望 ${actBase - 100_000}，实际 ${actA?.lastActiveTs}）`)
  const actB = aggregateByAgent([
    mkAct('b1', 'actB', actBase - 500_000, actBase - 100_000),
    mkAct('b2', 'actB', actBase - 200_000, undefined)
  ], 7, actBase).find((g) => g.agent === 'actB')
  assert(actB && actB.lastActiveTs === actBase - 100_000,
    `lastActiveTs: updated 优先于 created，缺失时回退 created（实际 ${actB?.lastActiveTs}）`)

  // 3k. formatRelativeTime（2026-12-17 第二轮）：invalid → '-'；<0 或 <60s → 刚刚；<60min → N 分钟前；
  //     <24h → N 小时前；<7d → N 天前；更早 → M-D HH:mm
  if (typeof mod.formatRelativeTime === 'function') {
    pass('formatRelativeTime 可从普通 <script> 块独立导入')
    const { formatRelativeTime } = mod
    const nowTs = new Date(2026, 11, 17, 15, 30, 0).getTime()
    assert(formatRelativeTime(undefined, nowTs) === '-' && formatRelativeTime(NaN, nowTs) === '-' && formatRelativeTime('x', nowTs) === '-',
      'formatRelativeTime：非法/缺失时间戳返回 -')
    assert(formatRelativeTime(nowTs + 5000, nowTs) === '刚刚', 'formatRelativeTime：未来时间返回 刚刚')
    assert(formatRelativeTime(nowTs - 30_000, nowTs) === '刚刚', 'formatRelativeTime：30 秒前返回 刚刚')
    assert(formatRelativeTime(nowTs - 5 * 60_000, nowTs) === '5 分钟前', 'formatRelativeTime：5 分钟前返回 5 分钟前')
    assert(formatRelativeTime(nowTs - 3 * 3600_000, nowTs) === '3 小时前', 'formatRelativeTime：3 小时前返回 3 小时前')
    assert(formatRelativeTime(nowTs - 2 * 86400_000, nowTs) === '2 天前', 'formatRelativeTime：2 天前返回 2 天前')
    const oldTs = new Date(2026, 10, 5, 9, 7, 0).getTime()
    assert(formatRelativeTime(oldTs, nowTs) === '11-05 09:07', `formatRelativeTime：超过 7 天返回 M-D HH:mm（实际 ${formatRelativeTime(oldTs, nowTs)}）`)
  } else {
    fail(`formatRelativeTime 不是函数（实际 ${typeof mod.formatRelativeTime}）`)
  }

  // 3i. 空数组输入 → 空输出
  assert(aggregateByAgent([], 1).length === 0 && aggregateByAgent([], 7).length === 0, '空数组输入输出空数组')

  // 3j. isWorkingAgent 状态灯判定（Task 5 紧凑化：全部会话最新 time.updated 距 now < thresholdMs（默认 90s）→ 工作中）
  if (typeof mod.isWorkingAgent === 'function') {
    pass('isWorkingAgent 可从普通 <script> 块独立导入')
    const { isWorkingAgent } = mod
    const baseNow = 1_700_000_000_000 // 固定 now 全部注入，结果可复现
    // ① 10 秒前活跃 → true（工作中）
    assert(isWorkingAgent([{ time: { updated: baseNow - 10_000 } }], baseNow) === true,
      'isWorkingAgent：10 秒前活跃 → true（工作中）')
    // ② 120 秒前活跃 → false（空闲，超默认 90s 阈值）
    assert(isWorkingAgent([{ time: { updated: baseNow - 120_000 } }], baseNow) === false,
      'isWorkingAgent：120 秒前活跃 → false（空闲）')
    // ③ 空数组 → false
    assert(isWorkingAgent([], baseNow) === false, 'isWorkingAgent：空数组 → false')
    // ④ 自定义 thresholdMs 生效：阈值 200s 时 120s 前算工作中；阈值 5s 时 10s 前算空闲
    assert(isWorkingAgent([{ time: { updated: baseNow - 120_000 } }], baseNow, 200_000) === true,
      'isWorkingAgent：thresholdMs=200000 时 120 秒前 → true')
    assert(isWorkingAgent([{ time: { updated: baseNow - 10_000 } }], baseNow, 5_000) === false,
      'isWorkingAgent：thresholdMs=5000 时 10 秒前 → false')
    // ⑤ now 可注入：同一会话（50 秒前更新）随 now 推进 100 秒后状态翻转
    const halfMin = [{ time: { updated: baseNow - 50_000 } }]
    assert(isWorkingAgent(halfMin, baseNow) === true && isWorkingAgent(halfMin, baseNow + 100_000) === false,
      'isWorkingAgent：now 可注入（同一会话 now 推进 100 秒后 true → false）')
  } else if (mod) {
    fail(`isWorkingAgent 不是函数（实际 ${typeof mod.isWorkingAgent}）`)
  }
} else if (mod) {
  fail(`aggregateByAgent 不是函数（实际 ${typeof mod.aggregateByAgent}）`)
}

// ---------- 4. expose refresh（defineExpose 文本断言） ----------
const setupSrc = descriptor.scriptSetup?.content ?? ''
if (!setupSrc) {
  fail('缺少 script setup 块')
} else {
  if (/defineExpose\s*\(/.test(setupSrc) && /refresh/.test(setupSrc.slice(setupSrc.indexOf('defineExpose')))) {
    pass('script setup 通过 defineExpose 对外暴露 refresh')
  } else {
    fail('未找到 defineExpose({ refresh ... })')
  }

  // ---------- 5. props 无必填：defineProps 里每个 prop 都有 default ----------
  const propsStart = setupSrc.indexOf('defineProps(')
  if (propsStart === -1) {
    // 完全不声明 props 也是「无必填」的合法形态
    pass('组件未声明任何 props（无必填成立）')
  } else {
    const openIdx = setupSrc.indexOf('{', propsStart)
    let depth = 0, end = -1
    for (let i = openIdx; i < setupSrc.length; i++) {
      if (setupSrc[i] === '{') depth++
      else if (setupSrc[i] === '}') { depth--; if (depth === 0) { end = i; break } }
    }
    const propsText = end === -1 ? '' : setupSrc.slice(openIdx, end + 1)
    const propKeys = [...propsText.matchAll(/^  ([A-Za-z_$][\w$]*):\s*\{/gm)].map((m) => m[1])
    const allHaveDefault = propKeys.every((k) => {
      const seg = propsText.slice(propsText.indexOf(`  ${k}:`))
      const nextKey = seg.slice(1).match(/\n  [A-Za-z_$][\w$]*:\s*\{/)
      const body = nextKey ? seg.slice(0, seg.slice(1).indexOf(nextKey[0]) + 1) : seg
      return /default\s*:/.test(body)
    })
    if (propKeys.length === 0) fail('defineProps 未解析到任何 prop 声明')
    else assert(allHaveDefault, `props 无必填：${propKeys.join('/')} 均有 default`)
  }
}

// ---------- 6. 模板契约：el-radio-group / SessionConversationDrawer / AvatarIcon ----------
const templateSrc = descriptor.template?.content ?? ''
assert(templateSrc.includes('el-radio-group'), '模板含 el-radio-group（今日/近7天切换）')
assert(/el-radio(-button)?\b/.test(templateSrc), '模板含 el-radio 或 el-radio-button 选项')
assert(templateSrc.includes('SessionConversationDrawer'), '模板含 SessionConversationDrawer（会话详情抽屉，2026-12-16 替换空内容的 SessionMessagesDialog）')
assert(templateSrc.includes('RoleAvatar'), '模板含 RoleAvatar（岗位色头像卡片）')
assert(/import\s+SessionConversationDrawer\s+from\s+'\.\.\/workbench\/SessionConversationDrawer\.vue'/.test(setupSrc),
  "import 路径正确: '../workbench/SessionConversationDrawer.vue'")
// 旧组件防回潮：简报侧不得再引用 SessionMessagesDialog（其 defineProps 漏声明 modelValue，内容恒空）
assert(!templateSrc.includes('SessionMessagesDialog') && !setupSrc.includes('SessionMessagesDialog'),
  '不再引用 SessionMessagesDialog（防回潮：该组件 watch 守卫恒真导致内容恒空）')
assert(/import\s+RoleAvatar\s+from\s+'\.\.\/workbench\/RoleAvatar\.vue'/.test(setupSrc),
  "import 路径正确: '../workbench/RoleAvatar.vue'")
assert(/import\s*\{[^}]*matchRole[^}]*\}\s*from\s+'\.\.\/\.\.\/constants\/agentRoles\.js'/.test(setupSrc),
  "import 路径正确: matchRole from '../../constants/agentRoles.js'")
assert(/matchRole\s*\(/.test(setupSrc), 'matchRole 在组件内被实际调用（岗位徽章）')
assert(/loadProjectSessions/.test(setupSrc), '组件复用 store 的 loadProjectSessions 数据链')
// 态势行已下线「总花费」「总 token」两个 stat（2026-12 简报瘦身），防文案与消费方回潮
assert(!templateSrc.includes('总花费') && !templateSrc.includes('总 token'), '态势行不含「总花费」「总 token」文案（防回归）')
assert(!/\bshortTokens\b/.test(setupSrc) && !/stats\.(cost|tokens)\b/.test(setupSrc), 'setup 不再有 stats.cost/stats.tokens/shortTokens 消费（防回归）')

// ---------- 6b. 首页员工事项模板契约（2026-12-17 改版：卡片横排 + 卡内任务列表 + 点击详细弹窗）+ 工作/空闲状态灯 ----------
assert(templateSrc.includes('📋 员工事项'), '模板标题为「📋 员工事项」（2026-12-17 用户改名）')
assert(templateSrc.includes('matter-grid'), '模板含卡片横排容器 .matter-grid')
assert(templateSrc.includes('matter-card-wrap'), '模板含卡片包裹层 .matter-card-wrap（点击打开详细弹窗）')
assert(templateSrc.includes('matter-card'), '模板含卡片 .matter-card')
assert(templateSrc.includes('matter-task-list'), '模板含卡内任务列表 .matter-task-list（2026-12-17 替代 hover 浮层）')
assert(!templateSrc.includes('matter-dropdown'), 'hover 浮层 .matter-dropdown 已删除（2026-12-17 改版防回潮）')
assert(/v-for="s in cardTaskList\(g\)"/.test(templateSrc), '卡内任务列表遍历 cardTaskList(g)（执行中全部 + 已完成最近 4 条，2026-12-17 第二轮）')
assert(!templateSrc.includes('el-dialog'), 'el-dialog 详细弹窗已移除（2026-12-17 晚改版：点击卡片放大交互，防回潮）')
assert(/@click="toggleExpand\(g\.agent\)"/.test(templateSrc) && /expanded:\s*expandedKey === g\.agent/.test(templateSrc), '点击卡片 toggleExpand 放大 + expanded class 数据驱动绑定')
assert(templateSrc.includes('matter-expand-body'), '放大态全量任务详情区 .matter-expand-body（原弹窗内容搬入卡内）')
assert(/v-for="s in fullTasksOf\(g\)"/.test(templateSrc), '放大态详情遍历 fullTasksOf(g)（待拍板优先 → 执行中 → 其余倒序）')
assert(templateSrc.includes('待拍板') && templateSrc.includes('需拍板'), '模板含待拍板 / 需拍板文案')
assert(templateSrc.includes('暂无任务'), '卡内任务列表空态文案「暂无任务」')
assert(!templateSrc.includes('el-drawer'), '模板不含 el-drawer（首页无明细抽屉，2026-12-17）')
assert(!templateSrc.includes('v-html') && !setupSrc.includes('v-html'), '不使用 v-html（接口数据只走 Vue 插值自动转义）')
assert(!/drawerAgent|openDrawer|summaryOf/.test(setupSrc), '明细抽屉与一句话总结符号已删（drawerAgent/openDrawer/summaryOf 防回潮）')
assert(/\bworking\b/.test(templateSrc), '模板含 working 状态绑定（AvatarIcon :working 驱动头像动画，状态灯已收敛进岗位 tag）')

// ---------- 6c. 动态刷新心跳契约（2026-12-17 刷新分级：有运行中会话 3s / 无 10s，随 activeSessionCount 切换） ----------
assert(/const\s+refreshIntervalMs\s*=\s*computed/.test(setupSrc), 'refreshIntervalMs computed 存在（动态刷新周期，固定常量 REFRESH_MS 已删）')
assert(/usageStore\.activeSessionCount\s*>\s*0\s*\?\s*3000\s*:\s*10000/.test(setupSrc),
  'refreshIntervalMs 口径：activeSessionCount > 0 ? 3000 : 10000（有运行中 3 秒 / 无 10 秒）')
assert(/watch\s*\(\s*refreshIntervalMs/.test(setupSrc), 'watch(refreshIntervalMs) 存在（运行中计数抖动时重设定时器）')
// 唯一定时器入口：setInterval(refreshSilent 全 setup 恰好 1 处（watch 变化与 onMounted 启动走同一路径，禁止叠加定时器）
const intervalCalls = (setupSrc.match(/setInterval\s*\(\s*refreshSilent/g) || []).length
assert(intervalCalls === 1, `setInterval(refreshSilent 全 setup 恰好 1 处（唯一入口防叠加，实际 ${intervalCalls} 处）`)
{
  // 唯一入口函数体内先 clearInterval 再 setInterval（切档先清旧再启新，防叠加）
  const fnStart = setupSrc.indexOf('function restartRefreshTimer')
  if (fnStart === -1) {
    fail('未找到 restartRefreshTimer 唯一定时器入口函数')
  } else {
    const body = setupSrc.slice(fnStart, setupSrc.indexOf('\n}', fnStart))
    const clearIdx = body.indexOf('clearInterval')
    const setIdx = body.indexOf('setInterval')
    assert(clearIdx !== -1 && setIdx !== -1 && clearIdx < setIdx,
      'restartRefreshTimer 先 clearInterval 再 setInterval(refreshSilent, 新值)')
    const watchIdx = setupSrc.search(/watch\s*\(\s*refreshIntervalMs/)
    if (watchIdx === -1) {
      fail('未找到 watch(refreshIntervalMs)')
    } else {
      const watchLine = setupSrc.slice(watchIdx, setupSrc.indexOf('\n', watchIdx))
      assert(/restartRefreshTimer/.test(watchLine), 'watch 回调走 restartRefreshTimer 重设定时器（同一路径禁叠加）')
    }
    const mountedStart = setupSrc.indexOf('onMounted(() => {')
    const mountedBody = mountedStart === -1 ? '' : setupSrc.slice(mountedStart, setupSrc.indexOf('})', mountedStart))
    assert(mountedBody.includes('restartRefreshTimer()'), 'onMounted 启动走 restartRefreshTimer 同一路径')
  }
}
assert(/onBeforeUnmount/.test(setupSrc) && /clearInterval\s*\(\s*refreshTimer\s*\)/.test(setupSrc),
  'onBeforeUnmount 里 clearInterval(refreshTimer)（组件卸载清心跳，防后台空转）')
{
  // refreshSilent 必须静默：函数体内不得置 loading / loadError（失败不打扰、不闪按钮转圈）
  const fnStart = setupSrc.indexOf('async function refreshSilent')
  if (fnStart === -1) {
    fail('未找到 refreshSilent 静默刷新函数')
  } else {
    const body = setupSrc.slice(fnStart, setupSrc.indexOf('\n}', fnStart))
    assert(!/loading\.value\s*=\s*true/.test(body), 'refreshSilent 不置 loading（静默刷新不闪 loading）')
    assert(!/loadError\.value\s*=/.test(body), 'refreshSilent 不写 loadError（失败不打扰，保留旧数据）')
    assert(/console\.warn/.test(body), 'refreshSilent 失败只 console.warn 留痕（不打扰用户）')
  }
}

// ---------- 6d. 岗位 tag 状态色契约（2026-12-17 收敛：岗位 tag 承载全部状态色，状态灯/文字徽章已删） ----------
{
  const stylesSrc = (descriptor.styles ?? []).map((s) => s.content).join('\n')
  // 呼吸动画只服务执行中任务呼吸点 task-dot（状态灯删除后 dot-pulse 保留给任务呼吸点）
  assert(/@keyframes\s+dot-pulse/.test(stylesSrc) && /animation:\s*dot-pulse/.test(stylesSrc),
    '执行中任务呼吸点保留 dot-pulse 呼吸动画')
  const reducedIdx = stylesSrc.indexOf('@media (prefers-reduced-motion: reduce)')
  assert(reducedIdx !== -1 && /animation:\s*none/.test(stylesSrc.slice(reducedIdx)),
    'prefers-reduced-motion 下呼吸动画关闭（无障碍）')
}
assert(templateSrc.includes('el-tag') && templateSrc.includes("'success'") && templateSrc.includes("'info'"),
  '员工岗位 el-tag 状态色（空闲=info / working 下含 success 档）')
assert(templateSrc.includes('工作中') && templateSrc.includes('空闲'),
  '岗位 tag title 状态文案：工作中 / 空闲（谁在干活一眼可见）')
assert(/:working="g\.working"/.test(templateSrc),
  'RoleAvatar 传 :working="g.working"（工作中的头像卡片动起来，唯一保留的工作状态视觉）')
assert(/working:\s*isWorkingAgent\(g\.sessions\)/.test(setupSrc),
  'groupedWithStatus 预计算 working: isWorkingAgent(g.sessions)（模板单点消费，口径不漂移）')

// ---------- 6d-2. 首席技术官复合状态契约（2026-12-23 用户口径） ----------
assert(/import\s*\{[^}]*ctoStatusOf[^}]*\}\s*from\s*'\.\.\/\.\.\/utils\/sessionGraph\.js'/.test(setupSrc),
  'AgentMatters 引入 sessionGraph.ctoStatusOf 作为首席技术官复合状态唯一判定口径')
assert(/const ctoStatus = g\.agent === TOP_ADMIN[\s\S]{0,120}ctoStatusOf\([\s\S]{0,120}ctoChildrenOf\(g\.sessions\)/.test(setupSrc),
  'groupedWithStatus 为首席技术官卡片预计算 ctoStatus：根会话状态 + 下发子会话状态')
assert(/function ctoChildrenOf\(roots\)[\s\S]{0,260}typeof s\.parentID === 'string'[\s\S]{0,80}ids\.has\(s\.parentID\)/.test(setupSrc),
  'ctoChildrenOf 按 parentID 命中首席技术官会话 id 筛出全部下发子会话')
assert(/v-if="g\.agent === TOP_ADMIN && g\.ctoStatus"[\s\S]{0,260}ctoStatusTagType\(g\.ctoStatus\)[\s\S]{0,120}ctoStatusTitle\(g\.ctoStatus\)[\s\S]{0,80}\{\{\s*ctoStatusLabel\(g\.ctoStatus\)\s*\}\}/.test(templateSrc),
  '模板仅对首席技术官卡片渲染复合状态标签（执行中 / 下发任务执行中 / 已完成）')
assert(/function ctoStatusTagType\(code\)[\s\S]{0,120}executing[\s\S]{0,40}primary[\s\S]{0,160}dispatching[\s\S]{0,40}warning[\s\S]{0,120}completed[\s\S]{0,40}success/.test(setupSrc),
  '首席技术官状态标签配色：执行中蓝 / 下发任务执行中橙 / 已完成绿')
assert(/function ctoStatusLabel\(code\)[\s\S]{0,80}GRAPH_STATUS\[code\]\?\.label/.test(setupSrc),
  '首席技术官状态文案复用 GRAPH_STATUS 元数据（执行中 / 下发任务执行中 / 已完成）')

// ---------- 6e. 员工区块中文名优先契约（2026-12-16 用户要求全站中文名主显示） ----------
assert(/\{\{\s*personaNameOf\(g\.agent\)\s*\|\|\s*g\.agent\s*\}\}/.test(templateSrc),
  '员工区块名：personaNameOf(g.agent) 中文名优先，未命中回退显示 id（explore/general/lizhengkai_skill 不受影响）')
assert(/:title="g\.agent"/.test(templateSrc),
  '员工区块名 title 悬浮保留英文 id（中文名与 id 可对照）')
assert(/function\s+personaNameOf\(id\)\s*\{[\s\S]*?store\.agentPersonaNameMap\.get\(id\)/.test(setupSrc),
  'personaNameOf 读 store.agentPersonaNameMap（快照映射键 = 文件名去 .md 后缀 = 运行时 id）')
assert(/loadPersonaNames/.test(setupSrc) && /store\.loadAgentFileDetails\(\)/.test(setupSrc),
  '人格名快照预拉接线 loadPersonaNames（员工区块中文名的数据源，失败静默不打扰）')

// ---------- 6f. 队长徽章 + 横排卡片/卡内任务列表样式契约（2026-12-17 改版） ----------
assert(/export\s+const\s+TOP_ADMIN/.test(plainScript), 'TOP_ADMIN 从普通 script 块导出（队长徽章复用置顶排序常量）')
// 队长徽章断言收紧为同标签校验：纯 includes('队长') 会被注释误满足（红灯期假阳性实测）
assert(/v-if="g\.agent === TOP_ADMIN"[^>]*>队长<\/el-tag>/.test(templateSrc), '模板含队长徽章（g.agent === TOP_ADMIN 时渲染 el-tag 队长，lizhengkai_skill 置顶标识，2026-12-17 用户拍板）')
// 样式契约需读 <style> 块源码：descriptor.styles?.[0]?.content（组件仅一个 scoped style 块）
const styleSrc = descriptor.styles?.[0]?.content ?? ''
assert(!/\.matter-dropdown/.test(styleSrc), 'hover 浮层样式 .matter-dropdown 已删除（2026-12-17 改版防回潮）')
assert(/\.matter-grid\s*\{[^}]*flex-wrap:\s*nowrap/.test(styleSrc), '卡片横排：.matter-grid flex-wrap: nowrap（一行不换行）')
assert(/\.matter-grid\s*\{[^}]*overflow-x:\s*auto/.test(styleSrc), '卡片横排：.matter-grid overflow-x:auto（横向滚动兜底）')
assert(/\.matter-card-wrap\s*\{[^}]*flex:\s*1 1 0/.test(styleSrc), '卡片等分宽度：.matter-card-wrap flex:1 1 0')
assert(/\.matter-card-wrap\s*\{[^}]*min-width:\s*220px/.test(styleSrc), '卡片最小宽度：.matter-card-wrap min-width:220px')
// 2026-12-17 用户要求：点击放大改为横向扩展，其余卡片移到下面一排（放大卡占满整行 + 网格开启换行）
assert(/class="matter-grid"\s+:class="\{\s*'has-expanded':\s*!!expandedKey/.test(templateSrc), '模板 .matter-grid 绑定 has-expanded（有放大卡时开启换行）')
assert(/\.matter-grid\.has-expanded\s*\{[^}]*flex-wrap:\s*wrap/.test(styleSrc), '放大态：.matter-grid.has-expanded 开启 flex-wrap: wrap（其余卡片换到下一排）')
assert(/\.matter-card-wrap\.expanded\s*\{[^}]*order:\s*-1/.test(styleSrc) && /\.matter-card-wrap\.expanded\s*\{[^}]*flex:\s*1 0 100%/.test(styleSrc), '放大卡：order:-1 + flex:1 0 100% 横向占满整行并置顶')
assert(!/\.matter-card-wrap\.expanded\s*\{[^}]*flex:\s*4/.test(styleSrc), '旧放大态 flex:4 已移除（防回潮：不再与其余卡片挤在一行）')
// 2026-12-17：失败数量隔壁加「当前任务项目」列表，点击项目筛选所有员工卡上的任务
assert(/class="project-filter"/.test(templateSrc) && templateSrc.indexOf('class="project-filter"') > templateSrc.indexOf('stat-label">失败<'), '项目筛选列表位于失败数量隔壁（stats-row 内）')
assert(/v-for="p in projectOptions"/.test(templateSrc) && /class="project-chip"/.test(templateSrc), '项目列表渲染 projectOptions 项目按钮（project-chip）')
assert(/@click="selectedProject = selectedProject === p \? '' : p"/.test(templateSrc), '点击项目切换 selectedProject 筛选（再点取消回全部）')
assert(/const\s+selectedProject\s*=\s*ref\(''\)/.test(setupSrc), 'selectedProject 默认空串（全部项目）')
assert(/const\s+projectOptions\s*=\s*computed/.test(setupSrc) && /projectNameOf\(s\)/.test(setupSrc), 'projectOptions 由当前时间范围会话的 projectNameOf 去重生成')
assert(/const\s+grouped\s*=\s*computed/.test(setupSrc) && /projectNameOf\(s\) === selectedProject\.value/.test(setupSrc), 'grouped 按 selectedProject 过滤所有员工卡上的任务')
assert(/\.project-chip\s*\{/.test(styleSrc) && /\.project-chip\.active\s*\{/.test(styleSrc), '项目筛选按钮样式（.project-chip / active 态）')
assert(/\.matter-task-list\s*\{[^}]*height:\s*180px/.test(styleSrc), '卡内任务列表固定高度约 180px（最近任务 4 条，超出内部滚动）')
assert(/\.matter-task-list\s*\{[^}]*overflow-y:\s*auto/.test(styleSrc), '卡内任务列表 overflow-y:auto 内部滚动')
assert(/\.matter-card-wrap\.needs-confirm\s+\.matter-card/.test(styleSrc), 'CTO 待拍板卡片 warning 边框高亮 .matter-card-wrap.needs-confirm')
assert(!/\.briefing-card\s*\{[^}]*overflow:\s*hidden/.test(styleSrc) && !/\.matter-card-root\s*\{[^}]*overflow:\s*hidden/.test(styleSrc), '外层容器不设 overflow:hidden（不裁卡片阴影）')
assert(!/\.matter-grid\s*\{[^}]*max-height:\s*60vh/.test(styleSrc), '不再有 60vh 整体限高（移除 .agent-block-list 限高）')
assert(!/\.agent-block-list/.test(styleSrc) && !/\.agent-block-tasks/.test(styleSrc), '旧区块列表样式已移除（.agent-block-list/.agent-block-tasks 防回潮）')
// 夜间主题方案 A：媒体查询已改为 html.dark 类驱动（见 src/utils/theme.js），改为断言组件含 html.dark 覆盖块并引用 --am-* 变量
assert(!/@media \(prefers-color-scheme: dark\)/.test(styleSrc), '深色样式不再依赖系统媒体查询（方案 A 改为 html.dark 类驱动）')
assert(/html\.dark\s+\.matter-card\s*\{[^}]*--am-/.test(styleSrc), '夜间模式补齐 html.dark .matter-card 配色并引用 --am-* 变量')
assert(/html\.dark\s+\.matter-task-list\s*\{/.test(styleSrc), '夜间模式补齐 html.dark .matter-task-list 配色')
assert(/html\.dark[^{]*\{[^}]*--am-/.test(styleSrc), '夜间样式 html.dark 覆盖块引用 --am-* 主题变量')
// ---------- 6g. 任务列表 + 详细弹窗 + 待拍板链路契约（2026-12-17 改版） ----------
assert(/function\s+isSessionRunning\(s/.test(setupSrc) && /activeSessionMap/.test(setupSrc), '执行中判定：activeSessionMap 命中 + 90 秒窗口并集（isSessionRunning）')
assert(/function\s+cardTaskList\(g\)/.test(setupSrc) && /done\.slice\(0,\s*4\)/.test(setupSrc), '卡内任务列表：执行中全部 + 已完成最近 4 条（slice(0, 4)，2026-12-17 第二轮）')
assert(/function\s+toggleExpand\(agent\)/.test(setupSrc) && /expandedKey/.test(setupSrc), '点击卡片 toggleExpand 切换放大（expandedKey 同键收起、异键展开，同一时刻只放大一张）')
assert(/permission\.request\.list\(\)/.test(setupSrc), '待拍板链路调 client.permission.request.list()')
assert(/Array\.isArray\(r\?\.data\)/.test(setupSrc), '待拍板接口兼容 SDK 形状不统一（r?.data ?? r）')
assert(/const\s+pendingPermissions\s*=\s*ref\(\[\]\)/.test(setupSrc), 'pendingPermissions ref 存在')
assert(/const\s+ctoPendingCount\s*=\s*computed/.test(setupSrc) && /TOP_ADMIN/.test(setupSrc), 'ctoPendingCount 只统计 TOP_ADMIN 会话的待审批请求')
assert(/ctoPendingList/.test(setupSrc) && /sessionAgentMap/.test(setupSrc), 'ctoPendingList 由 allSessions 建的 sessionID→agent 映射筛选')
assert(/await\s+loadPendingPermissions\(\)/.test(setupSrc), 'loadData（10 秒心跳链路）内一并拉取待拍板请求')
assert(/pendingRequestsOf\(s\.id\)/.test(templateSrc) && /function\s+pendingText\(p\)/.test(setupSrc), '弹窗内待拍板任务项按 sessionID 挂「需拍板」标识与 message/action 文案')
assert(/function\s+pendingText\(p\)\s*\{[\s\S]*?p\?\.message\s*\|\|\s*p\?\.action/.test(setupSrc), '待拍板文案：有 message 显示 message，否则显示 action')
// 放大卡全量任务排序（2026-12-17 验收修正沿用，晚间改版搬入 fullTasksOf）：待拍板优先 → 执行中 → 其余按 time.updated 倒序
assert(/const\s+aPending\s*=\s*pendingRequestsOf\(a\.id\)\.length\s*>\s*0\s*\|\|\s*pendingFormsOf\(a\.id\)\.length\s*>\s*0/.test(setupSrc) && /const\s+bPending\s*=\s*pendingRequestsOf\(b\.id\)\.length\s*>\s*0\s*\|\|\s*pendingFormsOf\(b\.id\)\.length\s*>\s*0/.test(setupSrc), '放大卡排序：待拍板优先（permission 请求或表单 pendingRequestsOf(id)/pendingFormsOf(id) 非空置顶）')
{
  const detailStart = setupSrc.indexOf('function fullTasksOf(g)')
  const detailEnd = detailStart === -1 ? -1 : setupSrc.indexOf('\n}', detailStart)
  const detailBody = detailStart === -1 ? '' : setupSrc.slice(detailStart, detailEnd + 2)
  assert(/if\s*\(aPending !== bPending\)\s*return\s+bPending - aPending/.test(detailBody) && /if\s*\(aRun !== bRun\)\s*return\s+bRun - aRun/.test(detailBody) && /\(b\.time\?\.updated \?\? 0\) - \(a\.time\?\.updated \?\? 0\)/.test(detailBody), '放大卡排序层次：待拍板 → 执行中 → time.updated 倒序')
}
assert(/@click\.stop="openSession\(s\)"/.test(templateSrc) && (templateSrc.match(/@click\.stop="openSession\(s\)"/g) || []).length >= 2, '卡内与放大卡任务项点击均为 stopPropagation 只开对话抽屉')
assert(!/@click="openSession\(s\)"/.test(templateSrc), '放大卡内任务项不再有裸 @click（防冒泡回卡片）')
assert(/@click\.stop="toggleExpand\(g\.agent\)"/.test(templateSrc), 'CTO 待拍板徽章点击 stopPropagation 直接放大该卡')

// ---------- 6h. 第二轮优化契约（2026-12-17）：最近活动时间 / 批准拒绝 / 表单链路 ----------
// 卡片头部最近活动时间
assert(templateSrc.includes('最近活动'), '卡片头部含「最近活动」文案')
assert(/formatRelativeTime\(g\.lastActiveTs,\s*tickNow\)/.test(templateSrc), '模板用 formatRelativeTime(g.lastActiveTs, tickNow) 每轮心跳重算')
assert(/export\s+function\s+formatRelativeTime\(ts,\s*now\s*=\s*Date\.now\(\)\)/.test(plainScript), 'formatRelativeTime(ts, now = Date.now()) 从普通 script 块导出')
assert(/lastActiveTs/.test(plainScript) && /s\?\.time\?\.updated\s*\?\?\s*s\?\.time\?\.created/.test(plainScript), 'aggregateByAgent 每组 lastActiveTs = max(time.updated ?? time.created)')
// 一键批准 / 拒绝 permission
assert(/import\s*\{\s*ElMessage\s*\}\s*from\s*'element-plus'/.test(setupSrc), "import { ElMessage } from 'element-plus'")
assert(/client\.permission\.reply\(\s*\{\s*sessionID:\s*p\.sessionID,\s*requestID:\s*p\.id,\s*decision\s*\}\)/.test(setupSrc), 'permission.reply({ sessionID, requestID, decision }) 调用')
assert(/replyPermission\(p,\s*'once'\)/.test(templateSrc) && /replyPermission\(p,\s*'reject'\)/.test(templateSrc), '弹窗 permission 条目含「批准」「拒绝」按钮（once / reject）')
assert(templateSrc.includes('>批准</el-button>') && templateSrc.includes('>拒绝</el-button>'), '模板含批准 / 拒绝按钮文案')
assert(/@click\.stop="replyPermission\(p,\s*'once'\)"/.test(templateSrc) && /@click\.stop="replyPermission\(p,\s*'reject'\)"/.test(templateSrc), '批准/拒绝按钮 click.stop 防冒泡')
assert(/const\s+busyPermissionIds\s*=\s*ref\(\{\}\)/.test(setupSrc) && /busyPermissionIds\[p\.id\]/.test(templateSrc), '每请求独立 busy（busyPermissionIds[p.id]）驱动按钮 loading/disabled')
assert(/async function replyPermission[\s\S]*?ElMessage\.success[\s\S]*?await loadPendingPermissions\(\)/.test(setupSrc), 'replyPermission 成功后重新 loadPendingPermissions 并 ElMessage 提示')
assert(/async function replyPermission[\s\S]*?catch[\s\S]*?ElMessage\.error[\s\S]*?finally/.test(setupSrc), 'replyPermission 失败 ElMessage.error 且 finally 恢复可用')
// 表单链路：form.list / session.form.reply / session.form.cancel
assert(/const\s+pendingForms\s*=\s*ref\(\[\]\)/.test(setupSrc), 'pendingForms ref 存在')
assert(/client\.form\.list\(\)/.test(setupSrc), 'loadPendingForms 调 client.form.list()')
assert(/async function loadPendingForms[\s\S]*?Array\.isArray\(r\?\.data\)[\s\S]*?Array\.isArray\(r\)/.test(setupSrc), 'loadPendingForms 兼容 r?.data 与裸数组')
assert(/async function loadPendingForms[\s\S]*?catch[\s\S]*?console\.warn/.test(setupSrc), 'loadPendingForms 失败 console.warn 静默降级保留旧值')
assert(/await loadPendingForms\(\)/.test(setupSrc), 'loadData（10 秒心跳）内一并拉起表单')
assert(/ctoPendingCount\s*=\s*computed\(\(\)\s*=>\s*ctoPendingList\.value\.length\s*\+\s*ctoFormsList\.value\.length\)/.test(setupSrc), 'ctoPendingCount = CTO permission 请求数 + 表单数')
assert(/client\.session\.form\.reply\(\s*\{\s*sessionID,\s*formID:\s*form\.id,\s*answer\s*\}\)/.test(setupSrc), 'session.form.reply({ sessionID, formID, answer }) 提交')
assert(/client\.session\.form\.cancel\(\s*\{\s*sessionID,\s*formID:\s*form\.id\s*\}\)/.test(setupSrc), 'session.form.cancel({ sessionID, formID }) 取消')
assert(templateSrc.includes('待填表') && /'收起'\s*:\s*'填写'/.test(templateSrc), '弹窗表单项含「待填表」标识与「填写/收起」切换')
assert(templateSrc.includes('>提交</el-button>') && templateSrc.includes('>取消表单</el-button>'), '弹窗表单含提交 / 取消表单按钮')
assert(/@click\.stop="submitForm\(f\.sessionID,\s*f\)"/.test(templateSrc) && /@click\.stop="cancelForm\(f\.sessionID,\s*f\)"/.test(templateSrc), '提交/取消按钮 click.stop 防冒泡')
assert(/const\s+busyFormKeys\s*=\s*ref\(\{\}\)/.test(setupSrc) && /busyFormKeys\[formKey\(f\.sessionID,\s*f\.id\)\]/.test(templateSrc), '表单提交/取消各自独立 busy 防重入')
assert(/const\s+expandedFormKeys\s*=\s*ref\(\{\}\)/.test(setupSrc) && /function\s+formKey\(sessionID,\s*formID\)/.test(setupSrc), '展开态按 session+form id 记录（expandedFormKeys + formKey）')
// 表单字段类型渲染分支
assert(/field\.type === 'string' && !\(field\.options/.test(templateSrc) && /el-input-number/.test(templateSrc) && /el-switch/.test(templateSrc) && /el-select/.test(templateSrc), '表单字段渲染：string(el-input/el-select) / number/integer(el-input-number) / boolean(el-switch) / multiselect(el-select)')
assert(/field\.type === 'multiselect'/.test(templateSrc) && /field\.type === 'external'/.test(templateSrc), '表单字段渲染含 multiselect 与 external 只读分支')
assert(/hidden\s*!==\s*true/.test(setupSrc) && /FORM_FIELD_TYPES\s*=\s*\['string',\s*'number',\s*'integer',\s*'boolean',\s*'multiselect',\s*'external'\]/.test(setupSrc), 'hidden:true 与未知类型字段不渲染')
assert(/function\s+submitForm[\s\S]*?field\.required[\s\S]*?ElMessage\.warning[\s\S]*?return/.test(setupSrc), 'submitForm 提交前校验 required（缺失 ElMessage.warning 不提交）')
assert(/pendingFormsOf\(s\.id\)/.test(templateSrc) && /function\s+pendingFormsOf\(sessionId\)/.test(setupSrc), '弹窗按 pendingFormsOf(s.id) 展示该会话待填报表单')
// ---------- 6i. 项目标识 + 上下文分档 + 防回潮契约（2026-12-17 Task 1） ----------
// 阈值常量：源码字面量 + 动态导入值双断言
assert(/export\s+const\s+CONTEXT_WARN_TOKENS\s*=\s*80_000/.test(plainScript),
  'CONTEXT_WARN_TOKENS = 80_000 从普通 script 块导出（≥80K → 橙 warning）')
assert(/export\s+const\s+CONTEXT_DANGER_TOKENS\s*=\s*140_000/.test(plainScript),
  'CONTEXT_DANGER_TOKENS = 140_000 从普通 script 块导出（≥140K → 红 danger）')
assert(mod != null && mod.CONTEXT_WARN_TOKENS === 80000 && mod.CONTEXT_DANGER_TOKENS === 140000,
  `导入值核对：CONTEXT_WARN_TOKENS=80000 / CONTEXT_DANGER_TOKENS=140000（实际 ${mod ? `${mod.CONTEXT_WARN_TOKENS}/${mod.CONTEXT_DANGER_TOKENS}` : 'mod 导入失败'}）`)
// projectNameOf：basename 语义（无/空目录返回空串，模板 v-if 不渲染）
assert(/export\s+function\s+projectNameOf/.test(plainScript), 'projectNameOf 从普通 script 块导出')
if (mod && typeof mod.projectNameOf === 'function') {
  pass('projectNameOf 可从普通 <script> 块独立导入')
  const { projectNameOf } = mod
  assert(projectNameOf({ location: { directory: '/Users/lzk/WorkStation/AgentManangeUI' } }) === 'AgentManangeUI',
    'projectNameOf：目录末段 basename（…/WorkStation/AgentManangeUI → AgentManangeUI）')
  assert(projectNameOf({ location: { directory: '/Users/lzk/WorkStation/AgentManangeUI/' } }) === 'AgentManangeUI',
    'projectNameOf：末尾斜杠跳过空段取非空末段（…/AgentManangeUI/ → AgentManangeUI）')
  assert(projectNameOf({ location: { directory: 'AgentManangeUI' } }) === 'AgentManangeUI',
    'projectNameOf：无斜杠纯目录名原样返回')
  assert(projectNameOf({}) === '' && projectNameOf({ location: {} }) === '' &&
      projectNameOf({ location: { directory: '' } }) === '' && projectNameOf(undefined) === '',
    'projectNameOf：无 location/directory/空串/undefined → 空串（v-if 不渲染）')
} else if (mod) {
  fail(`projectNameOf 不是函数（实际 ${typeof mod.projectNameOf}）`)
}
// contextTokensOf：运行中会话优先（isRunning 谓词由 setup 注入 isSessionRunning，纯函数块零依赖）
assert(/export\s+function\s+contextTokensOf/.test(plainScript), 'contextTokensOf 从普通 script 块导出')
assert(/contextTokensOf\(g\.sessions/.test(setupSrc), 'setup 以 g.sessions 调 contextTokensOf（isRunning 注入 isSessionRunning 口径）')
if (mod && typeof mod.contextTokensOf === 'function') {
  pass('contextTokensOf 可从普通 <script> 块独立导入')
  const { contextTokensOf } = mod
  const K = 1000
  const mkTok = (id, updated, tokens) => ({ id, time: { created: updated, updated }, tokens })
  const tCtx = 1_700_000_000_000
  const sRun = mkTok('run', tCtx - 600_000, { input: 30 * K, output: 10 * K, reasoning: 10 * K }) // 50K，updated 更旧
  const sIdle = mkTok('idle', tCtx, { input: 100 * K, output: 20 * K, reasoning: 0 }) // 120K，updated 更新
  assert(contextTokensOf([sRun, sIdle], (s) => s.id === 'run') === 50 * K,
    'contextTokensOf：运行中会话优先（即使其 time.updated 更旧，取 50K 而非 120K）')
  assert(contextTokensOf([sRun, sIdle], () => false) === 120 * K,
    'contextTokensOf：无运行中时取 time.updated 最大会话（120K）')
  assert(contextTokensOf([{ id: 'x', time: { created: tCtx, updated: tCtx } }], () => false) === 0,
    'contextTokensOf：选中会话无 tokens → 0')
  assert(contextTokensOf([mkTok('p', tCtx, { input: 80 * K })], () => false) === 80 * K,
    'contextTokensOf：tokens 部分字段缺失按 0 累计（input+output+reasoning）')
  assert(contextTokensOf([], () => false) === 0, 'contextTokensOf：空数组 → 0')
} else if (mod) {
  fail(`contextTokensOf 不是函数（实际 ${typeof mod.contextTokensOf}）`)
}
// groupedWithStatus 扩展：contextTokens + contextLevel 分档（≥140K→2 / ≥80K→1 / 否则 0，口径集中一处）
assert(/const\s+contextTokens\s*=\s*contextTokensOf\(g\.sessions/.test(setupSrc),
  'groupedWithStatus 预计算 contextTokens = contextTokensOf(g.sessions, …)')
const lvlLine = (setupSrc.match(/const\s+contextLevel\s*=\s*([^\n]+)/) || [])[1] ?? ''
assert(/>=\s*CONTEXT_DANGER_TOKENS\s*\?\s*2/.test(lvlLine) && />=\s*CONTEXT_WARN_TOKENS\s*\?\s*1/.test(lvlLine),
  'contextLevel 分档：≥CONTEXT_DANGER_TOKENS→2 / ≥CONTEXT_WARN_TOKENS→1 / 否则 0')
// 岗位 tag :type 映射：空闲（!g.working）恒 info 且先于 contextLevel 判断，working 下 2/1/0 → danger/warning/success
{
  const typeMatch = templateSrc.match(/:type="([^"]*contextLevel[^"]*)"/)
  if (!typeMatch) {
    fail('岗位 tag :type 未绑定 contextLevel 分档映射')
  } else {
    const expr = typeMatch[1]
    const iIdle = expr.indexOf("!g.working ? 'info'")
    const iDanger = expr.indexOf("contextLevel === 2 ? 'danger'")
    const iWarn = expr.indexOf("contextLevel === 1 ? 'warning'")
    const iSucc = expr.indexOf(": 'success'")
    assert(iIdle === 0, '岗位 tag :type 空闲分支恒 info 且先于 contextLevel 判断（橙红仅在执行任务时判断，空闲一律灰）')
    assert(iDanger !== -1 && iWarn !== -1 && iSucc !== -1 && iDanger < iWarn && iWarn < iSucc,
      '岗位 tag :type working 分档顺序：contextLevel 2→danger / 1→warning / 0→success')
  }
}
// 岗位 tag :title：状态原因（上下文用现有 formatTokenCount 缩写，如「上下文 92K tokens」）
{
  const titleMatch = templateSrc.match(/:title="([^"]*formatTokenCount\(g\.contextTokens\)[^"]*)"/)
  if (!titleMatch) {
    fail('岗位 tag :title 未含 formatTokenCount(g.contextTokens) 上下文提示')
  } else {
    const expr = titleMatch[1]
    assert(expr.startsWith("!g.working ? '空闲'"), ':title 空闲显示「空闲」（不受上下文长度影响）')
    assert(expr.includes('上下文') && expr.includes('tokens'), ':title 上下文文案「上下文 X tokens」')
    assert(expr.includes("'工作中'"), ':title working 且未超阈值显示「工作中」')
  }
}
// 模板三处项目标识绑定（放大态 el-tag + 收起态小字 span + 「查看全部」列表项项目 tag，均 v-if 有值才渲染）
const projIfCount = (templateSrc.match(/v-if="projectNameOf\(s\)"/g) || []).length
assert(projIfCount === 3, `模板恰三处 v-if="projectNameOf(s)"（放大态项目 tag + 收起态项目小字 + 查看全部列表项项目 tag，2026-12-18 Task 2 新增第三处，实际 ${projIfCount} 处）`)
assert(/<el-tag v-if="projectNameOf\(s\)" size="small" effect="plain" class="task-project-tag"/.test(templateSrc),
  '放大态 session-header：时间前 el-tag.task-project-tag（size=small effect=plain）')
{
  const projTagIdx = templateSrc.indexOf('task-project-tag')
  const timeIdx = templateSrc.indexOf('session-time')
  assert(projTagIdx !== -1 && timeIdx !== -1 && projTagIdx < timeIdx,
    '放大态项目 tag 位于 session-time 之前（时间 span 前）')
  const taskTitleIdx = templateSrc.indexOf('matter-task-title')
  const projSpanIdx = templateSrc.indexOf('matter-task-project')
  assert(taskTitleIdx !== -1 && projSpanIdx !== -1 && projSpanIdx > taskTitleIdx,
    '收起态项目小字位于标题 span 之后')
}
assert(/<span v-if="projectNameOf\(s\)" class="matter-task-project"/.test(templateSrc),
  '收起态任务项标题后：span.matter-task-project')
// 项目标识样式契约
{
  const stylesSrc = (descriptor.styles ?? []).map((s) => s.content).join('\n')
  const tagRule = stylesSrc.match(/\.task-project-tag\s*\{[^}]*\}/)
  assert(tagRule && /flex-shrink:\s*0/.test(tagRule[0]), '.task-project-tag 样式存在（flex-shrink:0 防压缩）')
  const spanRule = stylesSrc.match(/\.matter-task-project\s*\{[^}]*\}/)
  assert(spanRule && /font-size:\s*11px/.test(spanRule[0]) && /color:\s*var\(--am-text-muted\)/.test(spanRule[0]) &&
      /flex-shrink:\s*0/.test(spanRule[0]) && /max-width/.test(spanRule[0]) && /text-overflow:\s*ellipsis/.test(spanRule[0]),
    '.matter-task-project 样式：11px / 弱文字 var(--am-text-muted)（主题迁移后替代硬编码 #9ca3af） / flex-shrink:0 / max-width + ellipsis')
  assert(/\.detail-task \.session-header\s*\{[^}]*gap:\s*6px/.test(stylesSrc),
    '.detail-task .session-header gap 6px（项目 tag 与时间间距 6px 内）')
}
// 防回潮：固定周期常量与旧状态标识不得回潮
assert(!source.includes('REFRESH_MS'), '防回潮：源文件不再出现 REFRESH_MS（固定周期已改动态 refreshIntervalMs）')
assert(!source.includes('status-dot'), '防回潮：源文件不再出现 status-dot（状态灯已删，岗位 tag 承载状态色）')
assert(!source.includes('status-tag'), '防回潮：源文件不再出现 status-tag（文字状态徽章已删）')

// ---------- 6j. 「查看全部」全量会话列表契约（2026-12-18 Task 2）：纯函数 + 状态 + 模板 + 样式 ----------
// 纯函数导出断言（普通 <script> 块，零依赖）
assert(/export\s+function\s+activityTsOf/.test(plainScript), 'activityTsOf 从普通 script 块导出（查看全部列表排序依据）')
assert(/export\s+function\s+allSessionsByActivity/.test(plainScript), 'allSessionsByActivity 从普通 script 块导出（查看全部列表数据源）')
if (mod && typeof mod.activityTsOf === 'function' && typeof mod.allSessionsByActivity === 'function') {
  pass('activityTsOf / allSessionsByActivity 可从普通 <script> 块独立导入')
  const { activityTsOf, allSessionsByActivity } = mod
  // activityTsOf：优先有效 time.updated，非有限数回退有效 time.created，都无效返回 0
  assert(activityTsOf({ time: { created: 1000, updated: 2000 } }) === 2000, 'activityTsOf：优先有效 time.updated')
  assert(activityTsOf({ time: { created: 1000 } }) === 1000, 'activityTsOf：updated 缺失回退 time.created')
  assert(activityTsOf({ time: { created: 1000, updated: NaN } }) === 1000, 'activityTsOf：updated 为 NaN 回退 time.created')
  assert(activityTsOf({ time: { created: 1000, updated: Infinity } }) === 1000, 'activityTsOf：updated 为 Infinity 回退 time.created')
  assert(activityTsOf({ time: {} }) === 0 && activityTsOf({}) === 0 && activityTsOf(undefined) === 0,
    'activityTsOf：时间都无效/缺失/非对象 → 返回 0')
  // allSessionsByActivity：updated 新的排前（b 活动 900 > a 活动 500）
  const orderOut = allSessionsByActivity([
    { id: 'a', time: { created: 1000, updated: 500 } },
    { id: 'b', time: { created: 900, updated: 900 } }
  ])
  assert(orderOut.map((s) => s.id).join(',') === 'b,a',
    `allSessionsByActivity：updated 新的排前（实际 ${orderOut.map((s) => s.id).join(',')}）`)
  // updated 缺失回退 created 参与排序（b 回退 created=900 > a 的 updated=800 → b 排前）
  const fbOut = allSessionsByActivity([
    { id: 'a', time: { created: 1000, updated: 800 } },
    { id: 'b', time: { created: 900 } }
  ])
  assert(fbOut.map((s) => s.id).join(',') === 'b,a',
    `allSessionsByActivity：updated 缺失回退 created 参与排序（实际 ${fbOut.map((s) => s.id).join(',')}）`)
  // updated 为 NaN / Infinity 时回退 created
  const badOut = allSessionsByActivity([
    { id: 'a', time: { created: 1000, updated: NaN } },
    { id: 'b', time: { created: 900, updated: Infinity } }
  ])
  assert(badOut.map((s) => s.id).join(',') === 'a,b',
    `allSessionsByActivity：updated 为 NaN/Infinity 回退 created（实际 ${badOut.map((s) => s.id).join(',')}）`)
  // 活动时间都无效（0）的会话排最后
  const missOut = allSessionsByActivity([
    { id: 'a', time: {} },
    { id: 'b', time: { created: 1000, updated: 1000 } }
  ])
  assert(missOut.map((s) => s.id).join(',') === 'b,a',
    `allSessionsByActivity：活动时间都无效的会话排最后（实际 ${missOut.map((s) => s.id).join(',')}）`)
  // 相同活动时间按 String(id) 升序稳定兜底
  const tieOut = allSessionsByActivity([
    { id: 'b', time: { created: 1000, updated: 1000 } },
    { id: 'a', time: { created: 1000, updated: 1000 } }
  ])
  assert(tieOut.map((s) => s.id).join(',') === 'a,b',
    `allSessionsByActivity：相同活动时间按 String(id) 升序兜底（实际 ${tieOut.map((s) => s.id).join(',')}）`)
  // 不修改入参数组（浅拷贝后排序）
  const noMutateSrc = [
    { id: 'b', time: { created: 500, updated: 500 } },
    { id: 'a', time: { created: 1000, updated: 1000 } }
  ]
  const snapshot = JSON.stringify(noMutateSrc.map((s) => s.id))
  allSessionsByActivity(noMutateSrc)
  assert(JSON.stringify(noMutateSrc.map((s) => s.id)) === snapshot,
    'allSessionsByActivity：不修改入参数组顺序（浅拷贝后排序）')
  // 空数组/undefined/null 返回 [] 不抛错
  assert(allSessionsByActivity([]).length === 0 && allSessionsByActivity(undefined).length === 0
      && allSessionsByActivity(null).length === 0,
    'allSessionsByActivity：空数组/undefined/null → [] 不抛错')
} else if (mod) {
  fail(`activityTsOf / allSessionsByActivity 不是函数（实际 ${typeof mod.activityTsOf} / ${typeof mod.allSessionsByActivity}）`)
}
// setup 状态与加载量断言
assert(/const\s+showAllSessions\s*=\s*ref\(false\)/.test(setupSrc), 'showAllSessions ref 默认 false（展开态开关）')
assert(/loadProjectSessions\(props\.directory,\s*500\)/.test(setupSrc), 'loadData 拉取 500 条（查看全部跨全部时间口径）')
assert(!/loadProjectSessions\(props\.directory,\s*200\)/.test(setupSrc), 'loadProjectSessions limit 200 已升 500（防旧值回潮）')
// 模板断言：按钮 / 面板 / 列表 / 文案 / 展开态隐藏
assert(/showAllSessions\s*\?\s*'收起全部'\s*:\s*'查看全部'/.test(templateSrc), '「查看全部」按钮文案随展开态切换（展开后变「收起全部」）')
assert(/@click="showAllSessions = !showAllSessions"/.test(templateSrc), '「查看全部」按钮点击切换 showAllSessions')
assert(templateSrc.includes('全部会话任务'), '面板头标题「全部会话任务」')
assert(templateSrc.includes('按最近活动倒序'), '面板头含「按最近活动倒序」文案')
assert(/v-for="s in allSessionsByActivity\(allSessions\)"/.test(templateSrc), '全量列表遍历 allSessionsByActivity(allSessions)（按最近活动倒序）')
assert(/class="session-card all-session-item"/.test(templateSrc), '列表项复用 session-card 视觉并挂 all-session-item 类')
assert(/@click\.stop="openSession\(s\)"/.test(templateSrc), '列表项点击 openSession(s) 打开会话抽屉')
assert(/formatTime\(activityTsOf\(s\)\)/.test(templateSrc), '列表项展示最近活动 formatTime(activityTsOf(s))')
assert(/personaNameOf\(s\.agent\)\s*\|\|\s*s\.agent\s*\|\|\s*'未指派'/.test(templateSrc), '列表项员工展示 personaNameOf 优先、id 次之、未指派兜底')
assert(templateSrc.includes('暂无会话'), '全量列表空态文案「暂无会话」')
assert(/v-if="!showAllSessions"/.test(templateSrc), '卡片态容器 v-if="!showAllSessions"（展开态隐藏卡片网格）')
assert(/<el-radio-group v-if="!showAllSessions"/.test(templateSrc), '时间范围 el-radio-group 展开态隐藏（v-if="!showAllSessions"）')
{
  // 展开态面板由 v-else 渲染：v-if（卡片态）在前、<template v-else> 与 .all-sessions-panel 成对
  const cardIfIdx = templateSrc.indexOf('v-if="!showAllSessions"')
  const panelIdx = templateSrc.indexOf('class="all-sessions-panel"')
  const elseBeforePanel = templateSrc.lastIndexOf('<template v-else>', panelIdx)
  assert(cardIfIdx !== -1 && panelIdx !== -1, '模板含卡片态开关与 .all-sessions-panel 面板')
  assert(elseBeforePanel !== -1 && elseBeforePanel > cardIfIdx,
    '展开态 .all-sessions-panel 由 v-else 渲染（与卡片态 v-if 成对，展开/收起互斥）')
}
// 样式断言：面板 / 列表内部滚动 / 列表项 / 深色模式配色
assert(/\.all-sessions-panel\s*\{/.test(styleSrc), '面板样式 .all-sessions-panel 存在')
assert(/\.all-sessions-list\s*\{[^}]*max-height:\s*60vh/.test(styleSrc) && /\.all-sessions-list\s*\{[^}]*overflow-y:\s*auto/.test(styleSrc),
  '全量列表 .all-sessions-list max-height 约 60vh 且 overflow-y:auto 内部滚动')
assert(/\.all-session-item\s*\{/.test(styleSrc), '列表项样式 .all-session-item 存在')
assert(/html\.dark\s+\.all-sessions-panel\s*\{/.test(styleSrc), '夜间模式 html.dark 补齐 .all-sessions-panel 配色')
assert(/html\.dark\s+\.all-sessions-title\s*\{/.test(styleSrc), '夜间模式 html.dark 补齐 .all-sessions-title 配色')

// ---------- 7. 模板绑定对照 + 负向自检（照抄 verify-dashboard-sfc.mjs） ----------
// 收集模板里用到的标识符：mustache 插值、指令值、动态参数（locals 返回模板局部变量集合）
// 照抄 scripts/verify-dashboard-sfc.mjs 的实现（属性访问 tail 剥离、对象键名剥离、箭头参数收集）
function collectTemplateRefs(templateAst) {
  const refs = new Set()
  const locals = new Set()
  const KEYWORDS = new Set(['in', 'of', 'typeof', 'instanceof', 'new', 'true', 'false', 'null', 'undefined', '$'])
  // 表达式提取：先去字符串字面量（含模板串），再剥对象字面量键名（:class="{ active: x }" 的
  // active 是 CSS 类名不是变量），再做箭头函数参数收集（:ref="el => ..." 的 el 是模板局部），
  // 然后去属性访问 tail（a.b.c 只留 a），最后抓标识符
  const collectFromExp = (exp) => {
    let src = exp?.loc?.source || exp?.content || ''
    src = src.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '')
    // 箭头函数参数加入 locals（单参数 el => 与多参数 (a, b) => 两种形态）
    const arrow = src.match(/^\(?\s*([A-Za-z_$][\w$]*(?:\s*,\s*[A-Za-z_$][\w$]*)*)\s*\)?\s*=>/)
    if (arrow) {
      for (const m of arrow[1].matchAll(/[A-Za-z_$][\w$]*/g)) locals.add(m[0])
    }
    // 剥对象字面量键名：{ 或 , 后跟 标识符: 的键部分删掉（值表达式保留）
    src = src.replace(/[{,]\s*[A-Za-z_$][\w$]*\s*:/g, '{')
    src = src.replace(/\.[A-Za-z_$][\w$]*/g, '')
    for (const m of src.matchAll(/[A-Za-z_$][\w$]*/g)) {
      if (!KEYWORDS.has(m[0])) refs.add(m[0])
    }
  }
  const walk = (node) => {
    if (!node) return
    if (Array.isArray(node)) return node.forEach(walk)
    if (typeof node !== 'object') return
    if (node.type === 5) { // INTERPOLATION
      collectFromExp(node.content)
    } else if (node.type === 0 || node.type === 1 || node.type === 11) { // ROOT / ELEMENT / FOR
      for (const prop of node.props || []) {
        if (prop.type === 6 && /^[:@]/.test(prop.name)) collectFromExp(prop.value) // :foo="exp" / @foo="exp" 静态属性形态
        if (prop.type === 7) { // DIRECTIVE
          if (prop.name === 'for' && prop.exp) {
            const src2 = prop.exp.loc?.source || prop.exp.content || ''
            const left = src2.split(/\s+(?:in|of)\s+/)[0] || ''
            for (const m of left.matchAll(/[A-Za-z_$][\w$]*/g)) locals.add(m[0])
          }
          if (prop.name === 'slot' && prop.exp) {
            const src2 = prop.exp.loc?.source || prop.exp.content || ''
            for (const m of src2.matchAll(/[A-Za-z_$][\w$]*/g)) locals.add(m[0])
          }
          if (prop.exp) collectFromExp(prop.exp)
          if (prop.arg && prop.arg.isStatic === false) collectFromExp(prop.arg)
        }
      }
      if (node.type === 11) { // FOR：迭代变量是模板局部变量
        for (const aliasNode of [node.valueAlias, node.keyAlias, node.objectIndexAlias]) {
          const src2 = aliasNode?.loc?.source || aliasNode?.content || ''
          for (const m of src2.matchAll(/[A-Za-z_$][\w$]*/g)) locals.add(m[0])
        }
      }
      for (const child of node.children || []) walk(child)
      if (node.branches) node.branches.forEach(walk)
    }
  }
  walk(templateAst)
  return { refs, locals }
}
const GLOBAL_ALLOW = new Set([
  'Date', 'Math', 'JSON', 'URL', 'Blob', 'window', 'document', 'console',
  'String', 'Number', 'Boolean', 'Array', 'Object', 'undefined', 'null', 'true', 'false',
  'parseInt', 'parseFloat', 'isNaN', 'Infinity', 'NaN',
  '$event', '$emit', '$slots', '$props', '$attrs'
])
if (descriptor.template) {
  const bindings = (() => {
    try {
      return compileScript(descriptor, { id: 'briefing-bindings' }).bindings ?? {}
    } catch {
      return {}
    }
  })()
  const { refs, locals } = collectTemplateRefs(descriptor.template.ast)
  const missing = [...refs].filter((name) => !bindings[name] && !locals.has(name) && !GLOBAL_ALLOW.has(name))
  assert(missing.length === 0, `模板绑定对照：引用标识符均有定义（缺: ${missing.join(', ') || '无'}）`)

  // 负向自检：注入假绑定验证对照器真的会 FAIL（防对照器失效成摆设）
  const original = source
  const broken = original.replace('<template>', '<template>\n  <div v-if="amuiFakeBindingXX">{{ amuiFakeBindingYY }}</div>')
  try {
    writeFileSync(target, broken)
    const { descriptor: d2 } = parse(readFileSync(target, 'utf-8'), { filename: 'AgentMatters.vue' })
    const b2 = compileScript(d2, { id: 'probe' }).bindings ?? {}
    const r2 = collectTemplateRefs(d2.template.ast)
    const m2 = [...r2.refs].filter((name) => !b2[name] && !r2.locals.has(name) && !GLOBAL_ALLOW.has(name))
    if (m2.includes('amuiFakeBindingXX') && m2.includes('amuiFakeBindingYY')) {
      pass('负向自检：注入假绑定被对照器抓到——对照器有效')
    } else {
      fail('负向自检：注入假绑定未被对照器抓到——对照器失效！')
    }
  } finally {
    writeFileSync(target, original)
  }
}

// ---------- 8. AGENT_ROLES 联动健全性：岗位徽章文案来自 AGENT_ROLES.name ----------
assert(AGENT_ROLES.length >= 8, `AGENT_ROLES 岗位数 ≥8（实际 ${AGENT_ROLES.length}）`)

// ---------- 9. 会话关系图入口（2026-12-21 用户要求：放员工事项头部「查看全部」与「刷新」之间）----------
const actionsStart = templateSrc.indexOf('class="header-actions"')
const actionsEnd = templateSrc.indexOf('</div>', actionsStart)
const headerActionsSrc = actionsStart >= 0 && actionsEnd > actionsStart ? templateSrc.slice(actionsStart, actionsEnd) : ''
assert(
  /function goSessionGraph\(\)[\s\S]{0,120}router\.push\('\/session-graph'\)/.test(setupSrc),
  'goSessionGraph 跳转 /session-graph（无会话标识由关系图页自动定位默认任务）'
)
assert(/@click="goSessionGraph"/.test(headerActionsSrc), '员工事项头部会话关系图按钮绑定 goSessionGraph')
assert(
  headerActionsSrc.indexOf('查看全部') >= 0
    && headerActionsSrc.indexOf('会话关系图') > headerActionsSrc.indexOf('查看全部')
    && headerActionsSrc.indexOf('会话关系图') < headerActionsSrc.indexOf('刷新'),
  '会话关系图入口位于「查看全部」与「刷新」之间'
)

console.log(failedCount ? `\n${failedCount} 项失败` : '\nAgentMatters 全部契约断言通过')
process.exit(failedCount ? 1 : 0)
