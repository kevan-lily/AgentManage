// BriefingCard 简报卡组件验证：照抄 scripts/verify-avatars-sfc.mjs（compiler-sfc 解析 + 临时 mjs 动态导入纯函数）
// 与 scripts/verify-dashboard-sfc.mjs 的模板绑定对照 + 负向自检模式
// 断言五类契约：
//   1. aggregateByAgent 纯函数（非 setup 块导出）：按 agent 分组计数、未指派归组、rangeDays=1 当日过滤、
//      totalCost/totalTokens 数值累加（缺失按 0）、failed 计数、latestTitle、排序、空输入
//   2. compileScript / compileTemplate 零错误
//   3. expose refresh（defineExpose）
//   4. 模板含 el-radio-group / SessionMessagesDialog / AvatarIcon 及正确 import 路径
//   5. props 无必填（每个 prop 都有 default）+ 模板绑定对照 + 负向自检
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { AGENT_ROLES } from '../src/constants/agentRoles.js'

const target = join(dirname(fileURLToPath(import.meta.url)), '../src/components/workbench/BriefingCard.vue')

// 断言工具：PASS/FAIL 即时打印，失败置退出码
let failedCount = 0
const fail = (name) => { console.error(`FAIL: ${name}`); failedCount++ }
const pass = (name) => console.log(`PASS: ${name}`)
const assert = (cond, name) => { if (cond) pass(name); else fail(name) }

// ---------- 1. 组件文件存在 ----------
let source
try {
  source = readFileSync(target, 'utf-8')
  pass('组件文件存在: src/components/workbench/BriefingCard.vue')
} catch {
  fail(`组件文件不存在: src/components/workbench/BriefingCard.vue`)
  console.log('\n1 项失败')
  process.exit(1)
}

// ---------- 2. parse + compileScript + compileTemplate 零错误 ----------
const { descriptor, errors } = parse(source, { filename: 'BriefingCard.vue' })
const fileErrors = [...errors]
if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'BriefingCard.vue' })
  } catch (e) {
    fileErrors.push(e)
  }
}
if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'BriefingCard.vue',
    filename: 'BriefingCard.vue',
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
  const tmpFile = join(tmpdir(), `verify-briefing-${Date.now()}.mjs`)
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
  // 会话样本构造器：extra 缺省时不带 cost/tokens/outcome（测缺失字段按 0）
  const mk = (id, agent, created, extra = {}) => ({
    id,
    title: `t-${id}`,
    agent,
    time: { created, updated: created },
    ...(extra.cost !== undefined ? { cost: extra.cost } : {}),
    ...(extra.tokens ? { tokens: extra.tokens } : {}),
    ...(extra.outcome ? { outcome: extra.outcome } : {}),
    ...(extra.model ? { model: extra.model } : {})
  })
  const sessions = [
    mk('s1', 'agentA', todayTs, { cost: 1.5, tokens: { input: 100, output: 50, reasoning: 0, cache: { read: 10, write: 0 } }, outcome: 'succeeded', model: { id: 'auto', providerID: 'llmproxy' } }),
    mk('s2', 'agentA', ago6, { cost: 0.5, tokens: { input: 10, output: 5, reasoning: 0, cache: { read: 0, write: 0 } }, outcome: 'failed' }),
    mk('s3', 'agentB', todayTs), // 无 cost/tokens/outcome → 按 0
    mk('s4', '', ago6, { cost: 2 }),            // 空串 → 未指派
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

  // 3d. totalCost 数值累加（缺失按 0）：agentA 7 天 = 1.5 + 0.5 = 2；agentB = 0
  assert(byName['agentA']?.totalCost === 2, `agentA totalCost 累加 2（实际 ${byName['agentA']?.totalCost}）`)
  assert(byName['agentB']?.totalCost === 0, `agentB 缺 cost 字段按 0（实际 ${byName['agentB']?.totalCost}）`)
  assert(byName['未指派']?.totalCost === 2, `未指派 totalCost 累加 2（实际 ${byName['未指派']?.totalCost}）`)
  assert(typeof byName['agentB']?.totalCost === 'number', 'totalCost 是数值类型')

  // 3e. totalTokens 数值累加（input+output+reasoning+cache.read+cache.write 口径，缺失按 0）
  // agentA：s1 = 100+50+0+10+0 = 160，s2 = 10+5+0+0+0 = 15，合计 175
  assert(byName['agentA']?.totalTokens === 175, `agentA totalTokens 累加 175（实际 ${byName['agentA']?.totalTokens}）`)
  assert(byName['agentB']?.totalTokens === 0, `agentB 缺 tokens 字段按 0（实际 ${byName['agentB']?.totalTokens}）`)

  // 3f. failed 计数（outcome === 'failed'）与 latestTitle（组内最近会话标题）
  assert(byName['agentA']?.failed === 1, `agentA failed 计数 1（实际 ${byName['agentA']?.failed}）`)
  assert(byName['agentB']?.failed === 0, `agentB failed 计数 0（实际 ${byName['agentB']?.failed}）`)
  assert(byName['agentA']?.latestTitle === 't-s1', `agentA latestTitle 取最近会话（实际 ${byName['agentA']?.latestTitle}）`)

  // 3g. 输出排序：lizhengkai_skill 置顶，其余按最近活跃倒序（agentA/agentB 同为今日，按任务数降序）
  const order = all.map((g) => g.agent)
  assert(order[0] === 'lizhengkai_skill', `最高管理员置顶（实际 ${order[0]}）`)
  const rest = order.slice(1)
  const restOk = rest.every((name, i) => {
    if (i === 0) return true
    const prev = byName[rest[i - 1]]
    const cur = byName[name]
    return prev.latestTs >= cur.latestTs && (prev.latestTs !== cur.latestTs || prev.count >= cur.count)
  })
  assert(restOk, `非置顶组按最近活跃倒序（实际顺序 ${rest.join(' > ')}）`)

  // 3h. 组内 sessions 字段：原样会话数组，时间倒序（s1 今日在前）
  const aSessions = byName['agentA']?.sessions ?? []
  assert(aSessions.length === 2, `agentA 组 sessions 长度 2（实际 ${aSessions.length}）`)
  assert(aSessions[0]?.id === 's1', `组内 sessions 按时间倒序（首条 ${aSessions[0]?.id}）`)
  const structOk = all.every((g) =>
    ['agent', 'count', 'failed', 'latestTitle', 'totalCost', 'totalTokens', 'sessions'].every((k) => k in g)
  )
  assert(structOk, '每条输出含全部 7 个契约字段')

  // 3i. 空数组输入 → 空输出
  assert(aggregateByAgent([], 1).length === 0 && aggregateByAgent([], 7).length === 0, '空数组输入输出空数组')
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

// ---------- 6. 模板契约：el-radio-group / SessionMessagesDialog / AvatarIcon ----------
const templateSrc = descriptor.template?.content ?? ''
assert(templateSrc.includes('el-radio-group'), '模板含 el-radio-group（今日/近7天切换）')
assert(/el-radio(-button)?\b/.test(templateSrc), '模板含 el-radio 或 el-radio-button 选项')
assert(templateSrc.includes('SessionMessagesDialog'), '模板含 SessionMessagesDialog（会话详情）')
assert(templateSrc.includes('AvatarIcon'), '模板含 AvatarIcon（员工头像）')
assert(/import\s+SessionMessagesDialog\s+from\s+'\.\.\/project\/SessionMessagesDialog\.vue'/.test(setupSrc),
  "import 路径正确: '../project/SessionMessagesDialog.vue'")
assert(/import\s+AvatarIcon\s+from\s+'\.\/AvatarIcon\.vue'/.test(setupSrc),
  "import 路径正确: './AvatarIcon.vue'")
assert(/import\s*\{[^}]*matchRole[^}]*\}\s*from\s+'\.\.\/\.\.\/constants\/agentRoles\.js'/.test(setupSrc),
  "import 路径正确: matchRole from '../../constants/agentRoles.js'")
assert(/matchRole\s*\(/.test(setupSrc), 'matchRole 在组件内被实际调用（岗位徽章）')
assert(/loadProjectSessions/.test(setupSrc), '组件复用 store 的 loadProjectSessions 数据链')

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
    const { descriptor: d2 } = parse(readFileSync(target, 'utf-8'), { filename: 'BriefingCard.vue' })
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

console.log(failedCount ? `\n${failedCount} 项失败` : '\nBriefingCard 全部契约断言通过')
process.exit(failedCount ? 1 : 0)
