// dashboard 组件编译验证：@vue/compiler-sfc 逐个编译 + 模板绑定自动对照（零错误且绑定有定义才通过）
// 绑定对照移植自 scripts/verify-importexport-sfc.mjs（T8 Critical 教训产物）：
// 编译器不报未知绑定，必须显式对照模板标识符与 setup 绑定，并对本脚本自身做负向自检
import { readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
// 编译范围：dashboard + project 两个组件目录（project 下含会话时间线与共享消息对话框）
const dirs = [join(here, '../src/components/dashboard'), join(here, '../src/components/project')]
const files = dirs.flatMap((dir) => readdirSync(dir).filter(f => f.endsWith('.vue')).map(f => ({ dir, f })))

// 本任务清单（dashboard 组件 + project 会话组件）
const taskFiles = [
  'TokenStats.vue', 'TokenChart.vue', 'StatsCards.vue', 'SystemStatus.vue',
  'AlertsPanel.vue', 'Dashboard.vue',
  'InsightStream.vue',
  'AgentMatters.vue', 'GitAdminLog.vue',
  'AgentTaskChart.vue',
  'ProjectStats.vue', 'DocumentTree.vue',
  'SessionTimeline.vue', 'SessionMessagesDialog.vue',
  'StatusBar.vue'
]

let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => console.log('PASS ' + msg)

// 收集模板里用到的标识符：mustache 插值、指令值、动态参数（locals 返回模板局部变量集合）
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

// 绑定对照：模板引用的每个标识符要么是 setup 绑定，要么是模板局部变量，
// 要么是全局白名单（Date/URL/Math 等），否则记 FAIL（T8 Critical 教训）
const GLOBAL_ALLOW = new Set([
  'Date', 'Math', 'JSON', 'URL', 'Blob', 'window', 'document', 'console',
  'String', 'Number', 'Boolean', 'Array', 'Object', 'undefined', 'null', 'true', 'false',
  'parseInt', 'parseFloat', 'isNaN', 'Infinity', 'NaN',
  // 模板内置：v-if/v-for 上下文与组件标签解析所需
  '$event', '$emit', '$slots', '$props', '$attrs'
])

for (const { dir, f: file } of files) {
  const source = readFileSync(join(dir, file), 'utf-8')
  const { descriptor, errors } = parse(source, { filename: file })
  let fileErrors = [...errors]

  // 编译模板
  if (descriptor.template) {
    const tpl = compileTemplate({
      id: file,
      filename: file,
      source: descriptor.template.content,
      compilerOptions: { mode: 'module' }
    })
    fileErrors.push(...tpl.errors)
  }

  // 编译脚本（script setup 会做完整的语法与引用检查）并拿绑定元数据
  let bindings = {}
  if (descriptor.scriptSetup || descriptor.script) {
    try {
      const scriptResult = compileScript(descriptor, { id: file })
      bindings = scriptResult.bindings ?? {}
    } catch (e) {
      fileErrors.push(e)
    }
  }

  if (fileErrors.length > 0) {
    fail(`${file} 编译错误`)
    for (const e of fileErrors) console.log('  ', e.message ?? e)
    continue
  }

  // 模板绑定对照（脚本存在绑定时执行；纯模板无脚本组件跳过）
  if (descriptor.template && Object.keys(bindings).length > 0) {
    const { refs, locals } = collectTemplateRefs(descriptor.template.ast)
    const missing = [...refs].filter(
      (name) => !bindings[name] && !locals.has(name) && !GLOBAL_ALLOW.has(name)
    )
    if (missing.length > 0) {
      fail(`${file} 模板引用了未定义绑定: ${missing.join(', ')}`)
    } else {
      const inTask = taskFiles.includes(file) ? '（本任务清单）' : '（非本任务，仅回归）'
      pass(`${file} 编译零错误 + 绑定对照通过（${refs.size} 个模板标识符）${inTask}`)
    }
  } else {
    const inTask = taskFiles.includes(file) ? '（本任务清单）' : '（非本任务，仅回归）'
    pass(`${file} 编译零错误${inTask}`)
  }
}

// ---------- SessionMessagesDialog modelValue 契约（2026-12-16 简报侧实测确证空壳缺陷） ----------
// 漏声明时 v-model 落入 attrs：模板侧 el-dialog 靠 attrs 透传能弹壳，但 props.modelValue 恒 undefined，
// watch 守卫 (!visible || !sid) 恒提前返回、永不拉取 → 永远「该会话没有消息记录」
{
  const dlgPath = join(here, '../src/components/project/SessionMessagesDialog.vue')
  const dlgSrc = readFileSync(dlgPath, 'utf-8')
  const { descriptor: dlgDesc } = parse(dlgSrc, { filename: 'SessionMessagesDialog.vue' })
  const dlgSetup = dlgDesc.scriptSetup?.content ?? ''
  const dlgBindings = (() => {
    try {
      return compileScript(dlgDesc, { id: 'SessionMessagesDialog.vue' }).bindings ?? {}
    } catch {
      return {}
    }
  })()
  const mv = dlgBindings['modelValue']
  if (mv === 'props' || mv?.type === 'props') pass('SessionMessagesDialog props.modelValue 已声明（setup 绑定 type=props）')
  else fail('SessionMessagesDialog props.modelValue 未声明（v-model 落入 attrs，弹窗有壳无内容）')
  if (/modelValue[\s\S]{0,80}type:\s*Boolean[\s\S]{0,40}default:\s*false/.test(dlgSetup)) {
    pass('SessionMessagesDialog modelValue 类型 Boolean 默认 false')
  } else {
    fail('SessionMessagesDialog modelValue 须为 { type: Boolean, default: false }')
  }
  if (/props\.modelValue,\s*props\.sessionId/.test(dlgSetup)) {
    pass('watch 源读取 props.modelValue（守卫可见性走真 prop，不再恒真跳过拉取）')
  } else {
    fail('watch 源未读取 props.modelValue（守卫恒真、永不拉取，空壳复现）')
  }
}

// 负向自检：向临时副本注入假绑定，验证对照器真的会 FAIL（防对照器自身失效成摆设）
const probeFile = 'InsightStream.vue'
if (files.some((x) => x.f === probeFile)) {
  const original = readFileSync(join(dirs[0], probeFile), 'utf-8')
  const broken = original.replace('<template>', '<template>\n  <div v-if="amuiFakeBindingXX">{{ amuiFakeBindingYY }}</div>')
  try {
    writeFileSync(join(dirs[0], probeFile), broken)
    const { descriptor } = parse(readFileSync(join(dirs[0], probeFile), 'utf-8'), { filename: probeFile })
    const scriptResult = compileScript(descriptor, { id: 'probe' })
    const bindings = scriptResult.bindings ?? {}
    const { refs, locals } = collectTemplateRefs(descriptor.template.ast)
    const missing = [...refs].filter(
      (name) => !bindings[name] && !locals.has(name) && !GLOBAL_ALLOW.has(name)
    )
    if (missing.includes('amuiFakeBindingXX') || missing.includes('amuiFakeBindingYY')) {
      pass(`负向自检：注入假绑定被对照器抓到（${missing.join(', ')}）——对照器有效`)
    } else {
      fail('负向自检：注入假绑定未被对照器抓到——对照器失效！')
    }
  } finally {
    writeFileSync(join(dirs[0], probeFile), original)
  }
}

  // ---------- 8. 首页第三轮契约：槽位互换 + Git 提交日志整行（2026-12-17） ----------
  // 布局：briefing-row → gitlog-row → workbench-row（左工作文档 | 右栏 ProjectStats / DdlAuditCard）→ quick-row
  // 2026-12-17：会话记录（会话列表）模块删除，DdlAuditCard 接替其位置与尺寸
  // 注意：verify 主循环已覆盖全部 dashboard .vue 编译（TokenStats.vue / TokenChart.vue 文件保留仍参与编译）
  const dashPath = join(here, '../src/components/dashboard/Dashboard.vue')
  const dashSrc = readFileSync(dashPath, 'utf-8')
  const dashTpl = (() => { try { return parse(dashSrc, { filename: 'Dashboard.vue' }).descriptor.template?.content ?? '' } catch { return '' } })()
  const dashScript = (() => { try { return parse(dashSrc, { filename: 'Dashboard.vue' }).descriptor.scriptSetup?.content ?? '' } catch { return '' } })()
  if (dashSrc) {
    if (!/import\s+TokenStats\s+from/.test(dashScript) && !/<TokenStats\b/.test(dashTpl)) pass('Dashboard 已移除 TokenStats 引用（import 与模板标签均无）')
    else fail('Dashboard 仍引用 TokenStats（第二轮要求删除）')
    if (!/tokenStatsRef/.test(dashScript) && !/tokenStatsRef/.test(dashTpl)) pass('Dashboard 已移除 tokenStatsRef 与刷新调用')
    else fail('Dashboard 仍残留 tokenStatsRef')

    // side-col 区块（side-col 内无嵌套 div，首个 </div> 即区块结尾）
    const sideIdx = dashTpl.indexOf('class="side-col"')
    const sideCol = (() => {
      if (sideIdx === -1) return ''
      const end = dashTpl.indexOf('</div>', sideIdx)
      return end === -1 ? '' : dashTpl.slice(sideIdx, end)
    })()
    // quick-row 区块（原 ddl-row 位置，独占底部整行）
    const quickIdx = dashTpl.indexOf('class="quick-row"')
    const quickBlock = (() => {
      if (quickIdx === -1) return ''
      const start = dashTpl.lastIndexOf('<div', quickIdx)
      const end = dashTpl.indexOf('</div>', quickIdx)
      return start === -1 || end === -1 ? '' : dashTpl.slice(start, end)
    })()

    // DdlAuditCard 位于 side-col 内、ProjectStats 之后（原会话记录槽位与尺寸），且会话记录模块已删除
    if (sideCol.includes('<DdlAuditCard') && sideCol.includes('ref="ddlAuditRef"') && sideCol.includes('class="ddl-widget"') && sideCol.indexOf('<DdlAuditCard') > sideCol.indexOf('<ProjectStats')) pass('DdlAuditCard 位于 side-col 内、ProjectStats 之后并沿用 ddl-widget 槽位')
    else fail('DdlAuditCard 须位于 side-col 内、ProjectStats 之后并带 class="ddl-widget"')
    if (!dashTpl.includes('<TaskTimeline') && !dashScript.includes('TaskTimeline') && !dashScript.includes('taskTimelineRef')) pass('Dashboard 已删除会话记录（TaskTimeline）引用')
    else fail('Dashboard 仍残留 TaskTimeline 引用')
    if (!files.some((x) => x.f === 'TaskTimeline.vue')) pass('TaskTimeline.vue 模块文件已删除')
    else fail('TaskTimeline.vue 模块文件未删除')
    if (/\.ddl-widget\s*\{[^}]*min-height:\s*320px/.test(dashSrc)) pass('Dashboard 保留原会话记录槽位尺寸（.ddl-widget min-height: 320px）')
    else fail('Dashboard 缺少 .ddl-widget 槽位尺寸样式（min-height: 320px）')

    // QuickActions 移出 side-col 并位于底部整行 .quick-row
    if (quickIdx !== -1 && quickBlock.includes('<QuickActions') && quickBlock.includes('ref="quickActionsRef"') && !sideCol.includes('<QuickActions') && dashTpl.indexOf('class="quick-row"') > dashTpl.indexOf('class="workbench-row"')) pass('QuickActions 已移出 side-col，位于 workbench-row 之后的 .quick-row 独占整行')
    else fail('QuickActions 未移至底部 .quick-row 独占整行')

    // GitAdminLog 位于 briefing-row 与 workbench-row 之间的 .gitlog-row
    const briefingIdx = dashTpl.indexOf('class="briefing-row"')
    const gitlogIdx = dashTpl.indexOf('class="gitlog-row"')
    const workbenchIdx = dashTpl.indexOf('class="workbench-row"')
    if (briefingIdx !== -1 && gitlogIdx !== -1 && workbenchIdx !== -1 && gitlogIdx > briefingIdx && gitlogIdx < workbenchIdx && dashTpl.indexOf('<GitAdminLog') > gitlogIdx && dashTpl.indexOf('<GitAdminLog') < workbenchIdx) pass('GitAdminLog 位于 briefing-row 与 workbench-row 之间的 .gitlog-row')
    else fail('GitAdminLog 未位于 briefing-row 与 workbench-row 之间')

    if (dashScript.includes("import GitAdminLog from './GitAdminLog.vue'")) pass("Dashboard script 含 import GitAdminLog from './GitAdminLog.vue'")
    else fail('Dashboard 缺少 GitAdminLog 导入')
    // （2026-12-17 Task 2 反转）Git 日志卡刷新已从全局定时器剥离：GitAdminLog.vue 内部 20s 自治刷新（去向见 Task 3）
    if (!/gitLogRef\.value\?\.refresh/.test(dashScript)) pass('Dashboard 全局刷新已剥离 gitLogRef.value?.refresh()（Git 日志 20s 自治）')
    else fail('Dashboard 仍由全局定时器调用 gitLogRef.value?.refresh()（Task 2 要求剥离，Git 日志 20s 自治）')

    if (/\.quick-row\s*\{[^}]*display:\s*grid/.test(dashSrc)) pass('Dashboard 含 .quick-row 网格独占样式')
    else fail('Dashboard 缺少 .quick-row 网格独占样式')
    if (/\.gitlog-row\s*\{[^}]*display:\s*grid/.test(dashSrc)) pass('Dashboard 含 .gitlog-row 网格独占样式')
    else fail('Dashboard 缺少 .gitlog-row 网格独占样式')
    if (!/class="ddl-row"/.test(dashTpl) && !/\.ddl-row\s*\{/.test(dashSrc)) pass('Dashboard 已移除旧 .ddl-row 容器与样式')
    else fail('Dashboard 仍残留旧 .ddl-row 容器或样式')

    if (!sideCol.includes('<TokenStats')) pass('side-col 内不再含 TokenStats')
    else fail('side-col 内仍含 TokenStats')
    if (files.some((x) => x.f === 'TokenStats.vue')) pass('TokenStats.vue 文件保留（首页不再引用）')
    else fail('TokenStats.vue 文件被误删（本轮要求保留）')

    // ---------- Task 2（2026-12-17）：全局刷新 45s + 剥离员工事项卡与 Git 日志卡 ----------
    // 45 秒倒计时：countdown 初值与到点重置均为 45，且不允许 30 秒版本回潮
    if (dashScript.includes('const countdown = ref(45)')) pass('Dashboard countdown 初值为 ref(45)')
    else fail('Dashboard countdown 初值应为 ref(45)')
    if (/countdown\.value\s*=\s*45/.test(dashScript)) pass('Dashboard 到点重置 countdown.value = 45')
    else fail('Dashboard 到点重置应为 countdown.value = 45')
    if (!/ref\(30\)/.test(dashScript) && !/countdown\.value\s*=\s*30/.test(dashScript)) pass('Dashboard 已无 30 秒倒计时残留（防回潮：ref(30) 与 countdown.value = 30 均不存在）')
    else fail('Dashboard 仍残留 30 秒倒计时（ref(30) 或 countdown.value = 30）')
    if (/每45秒/.test(dashSrc)) pass('Dashboard 自动刷新注释已更新为每45秒')
    else fail('Dashboard 自动刷新注释应包含「每45秒」')

    // 剥离：refreshAllComponents 函数体内不得再出现 briefingCardRef / gitLogRef（两卡自治刷新，避免重复拉数）
    const refreshFn = (() => {
      const start = dashScript.indexOf('async function refreshAllComponents')
      if (start === -1) return ''
      const bounds = ['\nfunction ', '\nasync function ', '\nconst ', '\nonMounted']
        .map((m) => dashScript.indexOf(m, start + 30))
        .filter((i) => i !== -1)
      return dashScript.slice(start, Math.min(...bounds))
    })()
    if (refreshFn && !refreshFn.includes('briefingCardRef')) pass('refreshAllComponents 已剥离员工事项卡（briefingCardRef）调用')
    else fail('refreshAllComponents 仍调用 briefingCardRef（员工事项 3s/10s 自治，应剥离，去向 Task 1）')
    if (refreshFn && !refreshFn.includes('gitLogRef')) pass('refreshAllComponents 已剥离 Git 日志卡（gitLogRef）调用')
    else fail('refreshAllComponents 仍调用 gitLogRef（Git 日志 20s 自治，应剥离，去向 Task 3）')
    if (refreshFn.includes('自治') && refreshFn.includes('避免重复拉数')) pass('refreshAllComponents 注释注明剥离原因（自治刷新、避免重复拉数）')
    else fail('refreshAllComponents 缺少剥离原因注释（应含「自治」与「避免重复拉数」）')

    // 保留：两卡 ref 声明与模板绑定不动（组件仍挂载，仅不再由全局定时器刷新）
    if (/const briefingCardRef = ref\(null\)/.test(dashScript)) pass('briefingCardRef 声明保留')
    else fail('briefingCardRef 声明不应删除')
    if (/const gitLogRef = ref\(null\)/.test(dashScript)) pass('gitLogRef 声明保留')
    else fail('gitLogRef 声明不应删除')
    if (dashTpl.includes('ref="briefingCardRef"') && dashTpl.includes('ref="gitLogRef"')) pass('模板 ref 绑定保留（briefingCardRef / gitLogRef）')
    else fail('模板 ref 绑定（briefingCardRef / gitLogRef）不应删除')

    // ---------- 8.1 员工任务量占比卡（2026-12-30 方案 D）：位于 insight-row 与 briefing-row 之间的 .taskchart-row ----------
    if (dashScript.includes("import AgentTaskChart from './AgentTaskChart.vue'")) pass("Dashboard script 含 import AgentTaskChart from './AgentTaskChart.vue'")
    else fail('Dashboard 缺少 AgentTaskChart 导入')
    const insightIdx = dashTpl.indexOf('class="insight-row"')
    const taskChartIdx = dashTpl.indexOf('class="taskchart-row"')
    const briefIdx = dashTpl.indexOf('class="briefing-row"')
    const taskChartTag = dashTpl.indexOf('<AgentTaskChart')
    if (insightIdx !== -1 && taskChartIdx !== -1 && briefIdx !== -1 && insightIdx < taskChartIdx && taskChartIdx < briefIdx && taskChartTag > taskChartIdx && taskChartTag < briefIdx) pass('AgentTaskChart 位于 insight-row 与 briefing-row 之间的 .taskchart-row')
    else fail('AgentTaskChart 须位于 insight-row 与 briefing-row 之间的 .taskchart-row')
    if (/\.taskchart-row\s*\{[^}]*display:\s*grid/.test(dashSrc)) pass('Dashboard 含 .taskchart-row 网格独占样式')
    else fail('Dashboard 缺少 .taskchart-row 网格独占样式')
    if (refreshFn && !refreshFn.includes('AgentTaskChart') && !refreshFn.includes('taskChartRef') && refreshFn.includes('自治')) pass('AgentTaskChart 不进入全局 45 秒刷新（3s/10s 自治）')
    else fail('AgentTaskChart 不应进入全局刷新（自治），且注释注明自治')
  }

console.log(failed ? `\n${failed} 项失败` : `\n全部 ${files.length} 个组件编译零错误 + 绑定对照通过`)
process.exit(failed ? 1 : 0)
