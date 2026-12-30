// AgentTaskChart 组件验证：@vue/compiler-sfc 编译 + buildTaskStats 纯函数断言 + 模板/样式契约断言
// 会置 PASS/FAIL；任何断言失败退出码 1
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'

const here = dirname(fileURLToPath(import.meta.url))
const target = join(here, '../src/components/dashboard/AgentTaskChart.vue')

let failed = 0
const pass = (name) => console.log(`PASS: ${name}`)
const fail = (name) => { console.error(`FAIL: ${name}`); failed++ }
const assert = (cond, name) => { if (cond) pass(name); else fail(name) }

// ---------- 1. 文件存在与编译 ----------
if (!existsSync(target)) {
  fail('AgentTaskChart.vue 不存在')
  console.error(`\n${failed} 项校验失败`)
  process.exit(1)
}

const source = readFileSync(target, 'utf-8')
const { descriptor, errors } = parse(source, { filename: 'AgentTaskChart.vue' })
if (errors.length) {
  for (const e of errors) fail('SFC 解析：' + (e.message ?? e))
} else {
  pass('SFC 解析零错误')
}

if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'AgentTaskChart.vue',
    filename: 'AgentTaskChart.vue',
    source: descriptor.template.content,
    compilerOptions: { mode: 'module' },
  })
  assert(tpl.errors.length === 0, '模板编译零错误' + (tpl.errors.length ? '：' + tpl.errors.map((e) => e.message ?? e).join('; ') : ''))
} else {
  fail('缺少 <template> 块')
}

if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'AgentTaskChart.vue' })
    pass('script 编译（compileScript）零错误')
  } catch (e) {
    fail('script 编译失败：' + (e?.message ?? e))
  }
} else {
  fail('缺少 script 块')
}

// ---------- 2. 纯函数 buildTaskStats ----------
const plainScript = descriptor.script?.content ?? ''
if (!plainScript) {
  fail('缺少普通 <script> 块（buildTaskStats 必须从非 setup 块导出）')
} else if (/\bimport\s+/.test(plainScript.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1'))) {
  fail('普通 <script> 块含 import（纯函数必须零依赖自包含）')
} else {
  const tmpFile = join(tmpdir(), `verify-agent-task-chart-${Date.now()}.mjs`)
  let mod = null
  try {
    writeFileSync(tmpFile, plainScript)
    mod = await import(pathToFileURL(tmpFile).href)
  } catch (e) {
    fail('普通 <script> 块动态导入失败：' + (e?.message ?? e))
  } finally {
    rmSync(tmpFile, { force: true })
  }
  if (mod) {
    assert(typeof mod.buildTaskStats === 'function', 'buildTaskStats 从普通 script 块导出')
    assert(mod.UNASSIGNED === '未指派', 'UNASSIGNED = 未指派')
    assert(mod.DEFAULT_COLOR === '#94A3B8', 'DEFAULT_COLOR = #94A3B8')

    const now = new Date(2026, 11, 30, 12, 0, 0).getTime()
    const HOUR = 3600 * 1000
    const DAY = 24 * HOUR
    const todayStart = new Date(2026, 11, 30, 0, 0, 0).getTime()
    const mk = (agent, created, extra = {}) => ({ id: 's-' + Math.random().toString(36).slice(2), agent, time: { created }, ...extra })

    const empty = mod.buildTaskStats(undefined, 1, now)
    assert(empty.total === 0 && Array.isArray(empty.groups) && empty.groups.length === 0, '空输入返回 total 0 与空数组')
    const emptyAll = mod.buildTaskStats([], 0, now)
    assert(emptyAll.total === 0 && emptyAll.groups.length === 0, '全部维度空数组不抛错')

    // 今日
    const todayList = [
      mk('frontend', now - 1 * HOUR),            // 今天 created
      mk('frontend', now - 2 * HOUR),            // 今天 created
      mk('backend', todayStart - 1 * HOUR),      // 昨天 created，无 updated → 今日不纳入
      mk('qa', todayStart - 3 * HOUR, { time: { created: todayStart - 3 * HOUR, updated: now - HOUR } }), // 昨天 created，updated 今天 → 纳入
      mk('dba', now - 30 * DAY),                 // 很久前 created，运行中 → 纳入
    ]
    const today = mod.buildTaskStats(todayList, 1, now, { [todayList[4].id]: { type: 'running' } })
    assert(today.total === 4, '今日纳入 4 条（今天 2 + updated 今天 1 + 运行中 1，昨天无更新剔除）')
    const tMap = Object.fromEntries(today.groups.map((g) => [g.agent, g.count]))
    assert(tMap.frontend === 2 && tMap.qa === 1 && tMap.dba === 1 && !tMap.backend, '今日按员工计数正确')

    // 近 7 天
    const sevenList = [
      mk('a', todayStart - 6 * DAY),          // 6 天前 0 点 → 纳入
      mk('b', todayStart - 7 * DAY - 1),      // 7 天前 0 点前 1ms，无 updated 无运行 → 剔除
      mk('c', todayStart - 1 * DAY),          // 昨天 → 纳入
    ]
    const seven = mod.buildTaskStats(sevenList, 7, now)
    const sMap = Object.fromEntries(seven.groups.map((g) => [g.agent, g.count]))
    assert(seven.total === 2 && sMap.a === 1 && sMap.c === 1 && !sMap.b, '近 7 天边界正确（6 天前含、7 天前不含）')

    // 全部
    const allList = [mk('a', now - 60 * DAY), mk('b', now - 3 * DAY), mk('c', null), mk('d', '1700000000000')]
    const all = mod.buildTaskStats(allList, 0, now)
    assert(all.total === 2, '全部维度：有效 created 全部纳入，缺 created 与非数字丢弃')

    // 未指派归组
    const un = mod.buildTaskStats([
      { agent: '', time: { created: now } },
      { agent: '   ', time: { created: now } },
      { agent: undefined, time: { created: now } },
      { agent: 'x', time: { created: now } },
    ], 1, now)
    const uMap = Object.fromEntries(un.groups.map((g) => [g.agent, g.count]))
    assert(uMap['未指派'] === 3 && uMap.x === 1 && un.total === 4, '空串/空格/缺失 agent 归入「未指派」')

    // 排序：数量降序 + 同数量 agent 字符升序
    const sortList = [
      mk('b', now), mk('a', now), mk('c', now), mk('c', now), mk('c', now), mk('z', now),
    ]
    const sorted = mod.buildTaskStats(sortList, 1, now)
    assert(sorted.groups.map((g) => g.agent).join(',') === 'c,a,b,z', '排序：数量降序，同数量按 agent 升序')

    // 占比
    const pctList = []
    for (let i = 0; i < 12; i++) pctList.push(mk('top', now))
    for (let i = 0; i < 8; i++) pctList.push(mk('p2', now))
    for (let i = 0; i < 33; i++) pctList.push(mk('rest', now))
    const pct = mod.buildTaskStats(pctList, 1, now)
    assert(pct.total === 53, '占比样例总数 53')
    const top = pct.groups.find((g) => g.agent === 'top')
    assert(top && top.pct === 22.6, '占比 12/53 四舍五入为 22.6')
    const sumPct = pct.groups.reduce((s, g) => s + g.pct, 0)
    assert(sumPct >= 99.7 && sumPct <= 100.3, `占比之和在 99.7~100.3（实际 ${sumPct}）`)
  }
}

// ---------- 3. 模板与样式契约 ----------
assert(source.includes('el-radio-group') && source.includes('el-radio-button'), '模板含 el-radio-group 与 el-radio-button')
assert(/:value="1">今日/.test(source) && /:value="7">近 7 天/.test(source) && /:value="0">全部/.test(source), '三档选项 今日=1 / 近 7 天=7 / 全部=0')
assert(source.includes('员工任务量占比'), '标题文案「员工任务量占比」')
assert(source.includes('stack-bar') && source.includes('stack-seg'), '含堆叠条结构 stack-bar / stack-seg')
assert(source.includes('class="legend"') && source.includes('legend-item') && source.includes('legend-dot') && source.includes('legend-val'), '含图例 grid / 项 / 色点 / 数值')
assert(/\.legend\s*\{[^}]*max-height:\s*150px[^}]*overflow-y:\s*auto/.test(source), '图例固定最大高度 150px 内部滚动')
assert(/\.legend\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/.test(source), '图例宽屏固定两列')
assert(/@media\s*\(max-width:\s*640px\)\s*\{\s*\.legend\s*\{\s*grid-template-columns:\s*minmax\(0,\s*1fr\)/.test(source), '窄屏图例一列')
assert(source.includes('该时间范围内暂无任务'), '含空态文案')
assert(source.includes('员工任务量加载失败'), '含失败文案')
assert(source.includes('defineExpose({ refresh })'), 'defineExpose 暴露 refresh')
assert(/loadProjectSessions\('',\s*500\)/.test(source), "拉数用 loadProjectSessions('', 500)")
assert(source.includes('setInterval') && source.includes('clearInterval'), '含定时器启动与清理')
assert(/onBeforeUnmount\(/.test(source), '卸载钩子清理定时器')
assert(source.includes('RoleAvatar') && /\bround\b/.test(source), '图例头像复用 RoleAvatar round 模式')
assert(source.includes('matchRole') && source.includes('FALLBACK_PERSONA_NAMES'), '岗位色用 matchRole，名字回退 FALLBACK_PERSONA_NAMES')
assert(!/toISOString\(\)\.slice\(0,\s*10\)/.test(source), '日期不用 toISOString 取日（本机时区）')
assert(source.includes('activeSessionCount > 0 ? 3000 : 10000'), '刷新节拍 3s/10s 跟随 activeSessionCount')
assert(source.includes('console.warn') && source.includes('静默刷新'), '静默刷新失败只告警不打断')
assert(source.includes('agentsLoaded') && source.includes('loadBuiltinAgents'), '岗位清单仅未加载时拉取')
assert(source.includes("agentFilesLoaded") && source.includes('loadAgentFileDetails'), '中文名按需加载（失败静默）')

if (failed > 0) {
  console.error(`\n${failed} 项校验失败`)
  process.exit(1)
}
console.log('\nAgentTaskChart 全部契约断言通过')
