// DdlAuditCard 组件验证：照 scripts/verify-briefing-sfc.mjs 模式（compiler-sfc 解析 + 临时 mjs 动态导入纯函数）
// 断言七类契约：
//   1. resolveTaskTitle 纯函数（非 setup 块导出）：直接命中 sessionID / 经 parentID 间接命中 /
//      均未命中返回「未关联任务」+ indirect 标记 + 边界（空 sessionID / 空输入）
//   2. compileScript / compileTemplate 零错误 + 模板绑定对照（引用标识符均有定义）
//   3. defineExpose({ refresh })
//   4. 模板含 el-drawer / el-empty / el-alert / v-loading（三分支 + 抽屉）
//   5. props 全有 default
//   6. Dashboard.vue 模板含 DdlAuditCard 挂载（ProjectStats 之后，接替会话记录槽位）且 import 路径正确
//   7. 负向自检：移除关键字后断言器判 FAIL——断言器有效，模板不含假关键字
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'

const target = join(dirname(fileURLToPath(import.meta.url)), '../src/components/dashboard/DdlAuditCard.vue')
const dashboardPath = join(dirname(fileURLToPath(import.meta.url)), '../src/components/dashboard/Dashboard.vue')

// 断言工具：PASS/FAIL 即时打印，失败置退出码
let failedCount = 0
const fail = (name) => { console.error(`FAIL: ${name}`); failedCount++ }
const pass = (name) => console.log(`PASS: ${name}`)
const assert = (cond, name) => { if (cond) pass(name); else fail(name) }

// ---------- 1. 组件文件存在 ----------
let source
try {
  source = readFileSync(target, 'utf-8')
  pass('组件文件存在: src/components/dashboard/DdlAuditCard.vue')
} catch {
  fail(`组件文件不存在: src/components/dashboard/DdlAuditCard.vue`)
  console.log('\n1 项失败')
  process.exit(1)
}

// ---------- 2. parse + compileScript + compileTemplate 零错误 ----------
const { descriptor, errors } = parse(source, { filename: 'DdlAuditCard.vue' })
const fileErrors = [...errors]
if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'DdlAuditCard.vue' })
  } catch (e) {
    fileErrors.push(e)
  }
}
if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'DdlAuditCard.vue',
    filename: 'DdlAuditCard.vue',
    source: descriptor.template.content,
    compilerOptions: { mode: 'module' }
  })
  fileErrors.push(...tpl.errors)
}
assert(fileErrors.length === 0, `parse + compileScript + compileTemplate 零错误（${fileErrors.length} 个错误${fileErrors[0] ? `：${fileErrors[0].message}` : ''}）`)

// ---------- 3. resolveTaskTitle 纯函数：普通 <script> 块导出 + 三分支行为断言 ----------
const plainScript = descriptor.script?.content ?? ''
if (!plainScript) {
  fail('缺少普通 <script> 块（resolveTaskTitle 必须从非 setup 块导出，供校验脚本直接 import）')
}
let mod = null
if (plainScript) {
  if (!/export\s+function\s+resolveTaskTitle/.test(plainScript)) {
    fail('普通 <script> 块未导出 resolveTaskTitle')
  }
  // 普通块必须零依赖（写入临时文件后相对 import 会失效），含 import 即 FAIL
  if (/^\s*import\s/m.test(plainScript)) {
    fail('普通 <script> 块含 import（临时文件动态导入会因相对路径失效，纯函数必须零依赖自包含）')
  }
  // 把 script 块源码写入临时 mjs 动态导入，验证行为（临时文件用后即删）
  const tmpFile = join(tmpdir(), `verify-ddlaudit-${Date.now()}.mjs`)
  try {
    writeFileSync(tmpFile, plainScript)
    mod = await import(pathToFileURL(tmpFile).href)
  } catch (e) {
    fail(`resolveTaskTitle 动态导入失败: ${e.message}`)
  } finally {
    rmSync(tmpFile, { force: true })
  }
}

if (mod && typeof mod.resolveTaskTitle === 'function') {
  pass('resolveTaskTitle 可从普通 <script> 块独立导入')
  const { resolveTaskTitle } = mod
  // 样本：两张任务卡（卡内 sessions 含 sessionID），会话列表含 parentID 反查链
  const cards = [
    { id: 'card-1', title: 'DDL 审计与简报', sessions: [{ sessionID: 'ses-direct', title: '直接会话' }] },
    { id: 'card-2', title: '任务卡附件', sessions: [{ sessionID: 'ses-parent', title: '父会话' }] }
  ]
  const sessions = [
    { id: 'ses-direct', parentID: undefined },
    { id: 'ses-child', parentID: 'ses-parent' }, // 子会话：sessionID 不在卡上，经 parentID 命中卡
    { id: 'ses-orphan', parentID: undefined } // 孤儿会话：无任务卡关联
  ]
  // 分支一：直接命中 sessionID → { title: 卡标题, indirect: false }
  const direct = resolveTaskTitle({ sessionID: 'ses-direct' }, cards, sessions)
  assert(direct && direct.title === 'DDL 审计与简报' && direct.indirect === false,
    `resolveTaskTitle 直接命中：期望 { title: 'DDL 审计与简报', indirect: false }，实际 ${JSON.stringify(direct)}`)
  // 分支二：经 parentID 间接命中 → { title: 卡标题, indirect: true }
  const indirect = resolveTaskTitle({ sessionID: 'ses-child' }, cards, sessions)
  assert(indirect && indirect.title === '任务卡附件' && indirect.indirect === true,
    `resolveTaskTitle parentID 间接命中：期望 { title: '任务卡附件', indirect: true }，实际 ${JSON.stringify(indirect)}`)
  // 分支三：均未命中 → { title: '未关联任务', indirect: false }
  const miss = resolveTaskTitle({ sessionID: 'ses-orphan' }, cards, sessions)
  assert(miss && miss.title === '未关联任务' && miss.indirect === false,
    `resolveTaskTitle 未命中：期望 { title: '未关联任务', indirect: false }，实际 ${JSON.stringify(miss)}`)
  // 边界：空 sessionID / 空 entry → 未关联任务，不炸
  const emptySid = resolveTaskTitle({ sessionID: '' }, cards, sessions)
  assert(emptySid && emptySid.title === '未关联任务' && emptySid.indirect === false,
    `resolveTaskTitle 空 sessionID：期望 { title: '未关联任务', indirect: false }，实际 ${JSON.stringify(emptySid)}`)
  const nullEntry = resolveTaskTitle(null, cards, sessions)
  assert(nullEntry && nullEntry.title === '未关联任务',
    `resolveTaskTitle null entry 不炸且返回未关联，实际 ${JSON.stringify(nullEntry)}`)
  // 边界：cards / sessions 缺失（尚未加载完）→ 未关联任务，不炸
  const emptyArgs = resolveTaskTitle({ sessionID: 'ses-direct' }, [], [])
  assert(emptyArgs && emptyArgs.title === '未关联任务' && emptyArgs.indirect === false,
    `resolveTaskTitle 空输入：期望未关联任务，实际 ${JSON.stringify(emptyArgs)}`)
} else {
  fail('resolveTaskTitle 不可导入或不是函数')
}

// ---------- 3b. firstMatchSnippet 纯函数：matched 大小写不敏感定位首个命中语句片段 ----------
if (mod && typeof mod.firstMatchSnippet === 'function') {
  pass('firstMatchSnippet 可从普通 <script> 块独立导入')
  const { firstMatchSnippet } = mod
  // 场景一（review Important 2 主样本）：多语句命令，matched 命中第二条语句——摘要从关键词位置起、含关键词、不含开头 mysql 前缀
  const multi = firstMatchSnippet(
    'mysql -h host -e "SELECT 1; ALTER TABLE t1 ADD COLUMN c1 INT;"',
    ['ALTER TABLE']
  )
  assert(
    multi.startsWith('ALTER TABLE') && multi.includes('ADD COLUMN'),
    `firstMatchSnippet 多语句定位：摘要应从 ALTER TABLE 起（实际开头 ${JSON.stringify(multi.slice(0, 24))}）`
  )
  assert(!multi.includes('mysql'), 'firstMatchSnippet 多语句定位：摘要不含关键词前的 mysql 前缀')
  // 场景二：大小写不敏感——command 小写、matched 大写形态也能命中
  const lower = firstMatchSnippet('mysql -e "alter table t1 drop col;"', ['ALTER TABLE'])
  assert(typeof lower === 'string' && lower.toLowerCase().includes('alter table'),
    `firstMatchSnippet 大小写不敏感：期望命中小写 alter table，实际 ${JSON.stringify(lower.slice(0, 24))}`)
  // 场景三：多关键词取最早命中位置（command 里 ALTER 在 DROP 前）
  const earliest = firstMatchSnippet('ALTER TABLE a; DROP TABLE b;', ['DROP TABLE', 'ALTER TABLE'])
  assert(earliest.startsWith('ALTER TABLE'),
    `firstMatchSnippet 多关键词取最早命中：期望从 ALTER TABLE 起，实际 ${JSON.stringify(earliest.slice(0, 24))}`)
  // 场景四：全部未命中 → 回退开头（压缩空白后前 60 字符）
  const fallback = firstMatchSnippet('SELECT 1 FROM t;', ['ALTER TABLE'])
  assert(fallback.startsWith('SELECT 1 FROM t;'),
    `firstMatchSnippet 未命中回退开头：期望 SELECT 开头，实际 ${JSON.stringify(fallback.slice(0, 24))}`)
  // 场景五：matched 空数组 / 非数组 → 回退开头
  assert(firstMatchSnippet('DROP TABLE t;', []).startsWith('DROP TABLE t;'),
    'firstMatchSnippet 空 matched 回退开头')
  assert(firstMatchSnippet('DROP TABLE t;', undefined).startsWith('DROP TABLE t;'),
    'firstMatchSnippet matched 缺省回退开头')
  // 场景六：空 command → 空命令占位
  assert(firstMatchSnippet('', ['ALTER TABLE']) === '（空命令）',
    `firstMatchSnippet 空 command：期望（空命令），实际 ${JSON.stringify(firstMatchSnippet('', ['ALTER TABLE']))}`)
  // 场景七：命中但剩余不足 60 字符时不补省略号
  const short = firstMatchSnippet('SELECT 1; ALTER TABLE t;', ['ALTER TABLE'])
  assert(short.startsWith('ALTER TABLE') && !short.endsWith('…'),
    `firstMatchSnippet 命中尾部不补省略号：实际 ${JSON.stringify(short)}`)
} else {
  fail('firstMatchSnippet 不可导入或不是函数（review Important 2 要求纯函数导出）')
}

// ---------- 3c. SQL 提取纯函数：从命令提取真正执行的 SQL 语句 ----------
if (mod && typeof mod.extractSqlStatementsFromCommand === 'function' && typeof mod.ddlSqlStatements === 'function' && typeof mod.ddlDisplaySummary === 'function') {
  pass('extractSqlStatementsFromCommand / ddlSqlStatements / ddlDisplaySummary 可从普通 <script> 块独立导入')
  const { extractSqlStatementsFromCommand, ddlSqlStatements, ddlDisplaySummary } = mod
  // 场景一：hk_otc.py 多命令 -q "..." 提取出两条 SELECT/SHOW
  const hk = 'cd /x && python3 scripts/hk_otc.py scalar -q "SELECT 1" && python3 scripts/hk_otc.py query -q "SHOW CREATE TABLE otc_settlement_asset"'
  const hkSql = extractSqlStatementsFromCommand(hk)
  assert(
    hkSql.length === 2 && hkSql[0] === 'SELECT 1' && hkSql[1] === 'SHOW CREATE TABLE otc_settlement_asset',
    `hk_otc.py -q 提取 SQL：实际 ${JSON.stringify(hkSql)}`
  )
  // 场景二：DML 语句（UPDATE SET / INSERT INTO / DELETE FROM）照常提取
  const dml = 'mysql -h db -e "UPDATE otc_settlement_asset SET amount = 1 WHERE id = 2; DELETE FROM t WHERE id = 3;"'
  const dmlSql = extractSqlStatementsFromCommand(dml)
  assert(
    dmlSql.length === 2 && dmlSql[0].startsWith('UPDATE') && dmlSql[1].startsWith('DELETE FROM'),
    `DML 命令提取 SQL：实际 ${JSON.stringify(dmlSql)}`
  )
  // 场景三：python .execute / ddl 变量赋值提取（含单引号 SQL、引号内分号不误拆）
  const py = 'python3 -c "from hk_otc import connect\nddl = \'CREATE TEMPORARY TABLE t (id INT)\'\ncur.execute(ddl)\ncur.execute(\'SELECT id FROM t WHERE name = \\\'a;b\\\'\')"'
  const pySql = extractSqlStatementsFromCommand(py)
  assert(
    pySql.length === 2 && pySql[0] === 'CREATE TEMPORARY TABLE t (id INT)' && pySql[1].startsWith('SELECT id FROM t'),
    `python 命令提取 SQL 且按命令顺序排列：实际 ${JSON.stringify(pySql)}`
  )
  // 场景四：grep/sed 文件检索不返回 SQL（避免误把搜索词当执行 SQL）
  const grep = 'grep -rn "CREATE TABLE" --include="*.sql" bitv-otc-boot/src/main/resources/db/migration/'
  const grepSql = extractSqlStatementsFromCommand(grep)
  assert(grepSql.length === 0, `grep 检索不提取 SQL：实际 ${JSON.stringify(grepSql)}`)
  // 场景五：ddlSqlStatements 优先用插件落盘 sqlStatements，旧条目回退命令提取
  const stored = ddlSqlStatements({ sqlStatements: ['ALTER TABLE t ADD c INT'], command: 'mysql -e "DROP TABLE x"' })
  assert(stored.length === 1 && stored[0] === 'ALTER TABLE t ADD c INT',
    `ddlSqlStatements 优先落盘字段：实际 ${JSON.stringify(stored)}`)
  const legacy = ddlSqlStatements({ command: 'mysql -e "SELECT 1"' })
  assert(legacy.length === 1 && legacy[0] === 'SELECT 1', `ddlSqlStatements 旧条目回退命令提取：实际 ${JSON.stringify(legacy)}`)
  // 场景六：ddlDisplaySummary 有 SQL 展示 SQL，多条带条数；无 SQL 回退命令片段
  const summary = ddlDisplaySummary({ sqlStatements: ['SELECT 1', 'SELECT 2'] })
  assert(summary.includes('SELECT 1') && summary.includes('共 2 条'), `ddlDisplaySummary 多条 SQL 摘要：实际 ${JSON.stringify(summary)}`)
  const fallbackSummary = ddlDisplaySummary({ command: 'grep -rn "CREATE TABLE" x.sql', matched: ['CREATE TABLE'] })
  assert(fallbackSummary.includes('CREATE TABLE'), `ddlDisplaySummary 无 SQL 回退命令片段：实际 ${JSON.stringify(fallbackSummary)}`)
  // 场景七：空命令与非法入参宽容
  assert(ddlSqlStatements(null).length === 0 && extractSqlStatementsFromCommand('').length === 0,
    'SQL 提取空入参返回空数组')
} else {
  fail('SQL 提取纯函数未导出（extractSqlStatementsFromCommand / ddlSqlStatements / ddlDisplaySummary）')
}

// ---------- 4. defineExpose({ refresh }) ----------
assert(/defineExpose\(\s*\{\s*refresh\s*\}\s*\)/.test(source), 'defineExpose({ refresh }) 暴露刷新方法')

// ---------- 5. 模板含 el-drawer / el-empty / el-alert / v-loading ----------
const templateText = descriptor.template?.content ?? ''
const hasDrawer = templateText.includes('el-drawer')
const hasEmpty = templateText.includes('el-empty')
const hasAlert = templateText.includes('el-alert')
const hasLoading = templateText.includes('v-loading')
assert(hasDrawer, '模板含 el-drawer（抽屉详情）')
assert(hasEmpty, '模板含 el-empty（空态）')
assert(hasAlert, '模板含 el-alert（错误态）')
assert(hasLoading, '模板含 v-loading（首载分支）')
// 首载口径防回归（review Important 1）：遮罩只在「加载中且列表为空」出现，30 秒统一刷新不闪整卡遮罩
assert(
  /v-loading="loading && entries\.length === 0"/.test(templateText),
  'v-loading 为首载口径（loading && entries.length === 0），刷新不闪遮罩'
)
assert(templateText.includes('暂无 DDL 记录'), '空态文案为「暂无 DDL 记录」')

// ---------- 6. props 全有 default ----------
// 从 setup 块提取 defineProps({...}) 段，逐 prop 检查 default（组件数据自拉，prop 应全部可选）
const setupContent = descriptor.scriptSetup?.content ?? ''
const propsMatch = setupContent.match(/defineProps\(\s*\{([\s\S]*?)\}\s*\)/)
if (!propsMatch) {
  fail('setup 块未找到 defineProps（组件须声明可选 props 且全带 default）')
} else {
  const propsBlock = propsMatch[1]
  // 逐 prop 提取：形如 key: { type: ..., default: ... } 的对象字面量
  const propNames = [...propsBlock.matchAll(/([A-Za-z_$][\w$]*)\s*:\s*\{/g)].map((m) => m[1])
  const missingDefault = propNames.filter((name) => {
    const seg = propsBlock.match(new RegExp(`${name}\\s*:\\s*\\{[\\s\\S]*?\\}`))
    return !seg || !seg[0].includes('default')
  })
  assert(
    propNames.length > 0 && missingDefault.length === 0,
    `props 全有 default（${propNames.length} 个 prop${missingDefault.length ? `，缺 default: ${missingDefault.join(', ')}` : ''}）`
  )
}

// ---------- 7. Dashboard.vue 挂载：模板含 DdlAuditCard（位于 side-col 内、ProjectStats 之后，接替会话记录槽位）且 import 路径正确 ----------
let dashboardSource = ''
try {
  dashboardSource = readFileSync(dashboardPath, 'utf-8')
} catch (e) {
  fail(`Dashboard.vue 读取失败: ${e.message}`)
}
if (dashboardSource) {
  const dashTpl = dashboardSource.slice(0, dashboardSource.indexOf('<script'))
  const dashScript = dashboardSource.slice(dashboardSource.indexOf('<script'))
  assert(dashTpl.includes('<DdlAuditCard'), 'Dashboard 模板含 <DdlAuditCard> 挂载')
  assert(dashTpl.includes('ref="ddlAuditRef"'), 'Dashboard 模板 DdlAuditCard 带 ref="ddlAuditRef"')
  // 2026-12-17：会话记录（会话列表）模块删除，DdlAuditCard 占用其原位置与原尺寸
  const sideColIdx = dashTpl.indexOf('class="side-col"')
  const sideColBlock = (() => {
    if (sideColIdx === -1) return ''
    const end = dashTpl.indexOf('</div>', sideColIdx)
    return end === -1 ? '' : dashTpl.slice(sideColIdx, end)
  })()
  const projectIdxInSide = sideColBlock.indexOf('<ProjectStats')
  const ddlIdxInSide = sideColBlock.indexOf('<DdlAuditCard')
  assert(
    sideColIdx !== -1 && projectIdxInSide !== -1 && ddlIdxInSide > projectIdxInSide && sideColBlock.includes('ref="ddlAuditRef"') && !sideColBlock.includes('<TaskTimeline'),
    'DdlAuditCard 位于 side-col 内、ProjectStats 之后（接替已删除的会话记录槽位）'
  )
  assert(
    dashScript.includes("import DdlAuditCard from './DdlAuditCard.vue'"),
    "Dashboard script 含 import DdlAuditCard from './DdlAuditCard.vue'"
  )
  assert(dashScript.includes('ddlAuditRef'), 'Dashboard script 含 ddlAuditRef 声明')
  assert(
    /ddlAuditRef\.value\?\.refresh/.test(dashboardSource),
    'Dashboard 统一刷新回调接入 ddlAuditRef.value?.refresh()'
  )
}

// ---------- 8. 模板绑定对照：引用标识符均有定义（照 verify-briefing-sfc.mjs 模式） ----------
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
    }
    for (const child of node.children || []) walk(child)
    if (node.branches) node.branches.forEach(walk)
  }
  walk(templateAst)
  return { refs, locals }
}
const GLOBAL_ALLOW = new Set([
  'Date', 'Math', 'JSON', 'URL', 'Blob', 'window', 'document', 'console',
  'String', 'Number', 'Boolean', 'Array', 'Object', 'undefined', 'null', 'true', 'false',
  'parseInt', 'parseFloat', 'isNaN', 'Infinity', 'NaN', 'navigator',
  '$event', '$emit', '$slots', '$props', '$attrs'
])
if (descriptor.template) {
  const bindings = (() => {
    try {
      return compileScript(descriptor, { id: 'ddlaudit-bindings' }).bindings ?? {}
    } catch {
      return {}
    }
  })()
  const { refs, locals } = collectTemplateRefs(descriptor.template.ast)
  const missing = [...refs].filter((name) => !bindings[name] && !locals.has(name) && !GLOBAL_ALLOW.has(name))
  assert(missing.length === 0, `模板绑定对照：引用标识符均有定义（缺: ${missing.join(', ') || '无'}）`)
}

// ---------- 9. 负向自检：移除关键字后断言器判 FAIL（防断言恒真成摆设） ----------
// 模板不含假关键字（正向：源码干净）+ 纯内存篡改验证断言器真的会抓（负向：断言器有效）
const checkDrawerIn = (text) => text.includes('el-drawer')
const tampered = source.replace(/el-drawer/g, 'el-fake-widget')
assert(
  !source.includes('amuiFakeBinding') && !templateText.includes('TODO_占位'),
  '模板不含假关键字占位（源码干净）'
)
assert(
  checkDrawerIn(source) && !checkDrawerIn(tampered),
  '负向自检：移除 el-drawer 后断言器判 FAIL——断言器有效'
)

console.log(failedCount ? `\n${failedCount} 项失败` : '\nDdlAuditCard 全部契约断言通过')
process.exit(failedCount ? 1 : 0)
