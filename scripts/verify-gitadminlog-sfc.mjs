// GitAdminLog 组件验证：照 scripts/verify-ddlaudit-sfc.mjs 模式（compiler-sfc 解析 + 临时 mjs 动态导入纯函数）
// 断言八类契约：
//   1. 组件存在 + parse/compileScript/compileTemplate 零错误
//   2. 纯函数（普通 <script> 块导出、零 import）：shortHash 取前 7 位 / localDateStr 本地时区 YYYY-MM-DD /
//      formatHm / formatMd / fileCount / previewFiles / filesTitle 行为断言；
//      新增 projectName / normalizeDirectory / buildProjectGroups 行为断言
//   3. defineExpose({ refresh })
//   4. 模板契约：标题 + git_admin 标识 + 今日/全部切换（默认今日）+ 项目卡片网格（g.name / g.currentBranch /
//      g.latestTag / g.latestCommit）+ 点击展开（expandedKey）+ 展开区时间线 + 汇总条四项 + 空态/错误态 + 首载 loading 口径
//   5. 数据链：getAmuiRpc().gitLogList 调用、今日传 date / 全部传 {}、r?.entries ?? r?.data?.entries ?? [] 兼容口径
//   6. client.js 门面含 gitLogList / gitLogRecord（gitlog.list / gitlog.record）
//   7. 模板绑定对照：引用标识符均有定义
//   8. 负向自检：移除关键字后断言器判 FAIL（防断言恒真成摆设）
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'

const target = join(dirname(fileURLToPath(import.meta.url)), '../src/components/dashboard/GitAdminLog.vue')
const clientPath = join(dirname(fileURLToPath(import.meta.url)), '../src/api/client.js')

let failedCount = 0
const fail = (name) => { console.error(`FAIL: ${name}`); failedCount++ }
const pass = (name) => console.log(`PASS: ${name}`)
const assert = (cond, name) => { if (cond) pass(name); else fail(name) }

// ---------- 1. 组件文件存在 ----------
let source
try {
  source = readFileSync(target, 'utf-8')
  pass('组件文件存在: src/components/dashboard/GitAdminLog.vue')
} catch {
  fail('组件文件不存在: src/components/dashboard/GitAdminLog.vue')
  console.log('\n1 项失败')
  process.exit(1)
}

// ---------- 2. parse + compileScript + compileTemplate 零错误 ----------
const { descriptor, errors } = parse(source, { filename: 'GitAdminLog.vue' })
const fileErrors = [...errors]
if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'GitAdminLog.vue' })
  } catch (e) {
    fileErrors.push(e)
  }
}
if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'GitAdminLog.vue',
    filename: 'GitAdminLog.vue',
    source: descriptor.template.content,
    compilerOptions: { mode: 'module' }
  })
  fileErrors.push(...tpl.errors)
}
assert(fileErrors.length === 0, `parse + compileScript + compileTemplate 零错误（${fileErrors.length} 个错误${fileErrors[0] ? `：${fileErrors[0].message}` : ''}）`)

// ---------- 3. 纯函数：普通 <script> 块导出 + 零 import + 行为断言 ----------
const plainScript = descriptor.script?.content ?? ''
if (!plainScript) {
  fail('缺少普通 <script> 块（纯函数必须从非 setup 块导出，供校验脚本直接 import）')
}
let mod = null
if (plainScript) {
  const requiredExports = ['localDateStr', 'shortHash', 'formatHm', 'formatMd', 'fileCount', 'previewFiles', 'filesTitle', 'projectName', 'normalizeDirectory', 'buildProjectGroups']
  const missingExports = requiredExports.filter((n) => !new RegExp(`export\\s+function\\s+${n}\\b`).test(plainScript))
  assert(missingExports.length === 0, `普通 <script> 块导出纯函数: ${requiredExports.join(' / ')}（缺: ${missingExports.join(', ') || '无'}）`)
  if (/^\s*import\s/m.test(plainScript)) {
    fail('普通 <script> 块含 import（临时文件动态导入会因相对路径失效，纯函数必须零依赖自包含）')
  } else {
    pass('普通 <script> 块零 import（纯函数自包含）')
  }
  const tmpFile = join(tmpdir(), `verify-gitadminlog-${Date.now()}.mjs`)
  try {
    writeFileSync(tmpFile, plainScript)
    mod = await import(pathToFileURL(tmpFile).href)
  } catch (e) {
    fail(`纯函数动态导入失败: ${e.message}`)
  } finally {
    rmSync(tmpFile, { force: true })
  }
}

if (mod) {
  // shortHash：取前 7 位（git 默认短哈希口径）
  assert(mod.shortHash('abcdef1234567890') === 'abcdef1', `shortHash 截取前 7 位：期望 abcdef1，实际 ${JSON.stringify(mod.shortHash('abcdef1234567890'))}`)
  assert(mod.shortHash('abc') === 'abc', `shortHash 不足 7 位原样返回：实际 ${JSON.stringify(mod.shortHash('abc'))}`)
  assert(mod.shortHash('') === '' && mod.shortHash(null) === '' && mod.shortHash(undefined) === '', 'shortHash 空值/非字符串返回空串不炸')

  // localDateStr：本地时区 YYYY-MM-DD（避免 UTC 跨日），日期取本地年月日
  const localDay = new Date(2026, 11, 17, 23, 59, 59)
  const expectedDay = `${localDay.getFullYear()}-${String(localDay.getMonth() + 1).padStart(2, '0')}-${String(localDay.getDate()).padStart(2, '0')}`
  assert(mod.localDateStr(localDay) === expectedDay, `localDateStr 本地日期：期望 ${expectedDay}，实际 ${JSON.stringify(mod.localDateStr(localDay))}`)
  assert(/^\d{4}-\d{2}-\d{2}$/.test(mod.localDateStr()), `localDateStr 默认当前日期格式合法：实际 ${JSON.stringify(mod.localDateStr())}`)
  assert(mod.localDateStr(new Date('invalid')) === '', 'localDateStr 非法日期返回空串')
  // 本地时区零点（UTC 可能跨日）仍返回当天日期
  const midnight = new Date(2026, 0, 1, 0, 5, 0)
  assert(mod.localDateStr(midnight) === '2026-01-01', `localDateStr 本地零点边界：期望 2026-01-01，实际 ${JSON.stringify(mod.localDateStr(midnight))}`)

  // formatHm / formatMd：本地 时:分 / 月-日
  const ts = new Date(2026, 11, 17, 9, 5, 0).getTime()
  assert(mod.formatHm(ts) === '09:05', `formatHm 补零：期望 09:05，实际 ${JSON.stringify(mod.formatHm(ts))}`)
  assert(mod.formatMd(ts) === '12-17', `formatMd 补零：期望 12-17，实际 ${JSON.stringify(mod.formatMd(ts))}`)
  assert(mod.formatHm(undefined) === '—' && mod.formatMd(undefined) === '', 'formatHm/formatMd 非法时间兜底')

  // fileCount / previewFiles / filesTitle
  assert(mod.fileCount(['a', 'b']) === 2 && mod.fileCount(undefined) === 0, 'fileCount 计数与空值兜底')
  const pv = mod.previewFiles(['a.js', 'b.js', 'c.js', 'd.js'], 3)
  assert(Array.isArray(pv) && pv.length === 3 && pv[0] === 'a.js' && pv[2] === 'c.js', `previewFiles 最多取前 3 个：实际 ${JSON.stringify(pv)}`)
  assert(Array.isArray(mod.previewFiles(null)) && mod.previewFiles(null).length === 0, 'previewFiles 非数组返回空数组')
  assert(mod.filesTitle(['a.js', 'b.js']) === 'a.js\nb.js', 'filesTitle 换行拼接完整文件清单')

  // normalizeDirectory：去尾部斜杠，非字符串返回空串
  assert(mod.normalizeDirectory('/a/b/AgentManangeUI/') === '/a/b/AgentManangeUI', `normalizeDirectory 去尾部斜杠：实际 ${JSON.stringify(mod.normalizeDirectory('/a/b/AgentManangeUI/'))}`)
  assert(mod.normalizeDirectory('/a/b///') === '/a/b', `normalizeDirectory 去多个尾部斜杠：实际 ${JSON.stringify(mod.normalizeDirectory('/a/b///'))}`)
  assert(mod.normalizeDirectory(null) === '' && mod.normalizeDirectory(undefined) === '' && mod.normalizeDirectory(123) === '', 'normalizeDirectory 非字符串返回空串')

  // projectName：取路径最后一段；尾部斜杠容错；空串/空白返回「未指定项目」
  assert(mod.projectName('/a/b/AgentManangeUI') === 'AgentManangeUI', `projectName 取最后一段：实际 ${JSON.stringify(mod.projectName('/a/b/AgentManangeUI'))}`)
  assert(mod.projectName('/a/b/AgentManangeUI/') === 'AgentManangeUI', 'projectName 尾部斜杠容错')
  assert(mod.projectName('') === '未指定项目' && mod.projectName('   ') === '未指定项目' && mod.projectName(null) === '未指定项目', 'projectName 空串或空白返回「未指定项目」')

  // buildProjectGroups：按 directory 分组、组内 time 降序、组间按组内最新 time 降序、分支/tag/最新提交/计数正确
  const sampleEntries = [
    { id: 'r1', directory: '/a/ProjA/', time: 1000, branch: 'main', tag: '', pushed: false, conflict: false, commits: [{ hash: 'aaa11112222', message: 'm1', files: ['x.js'] }] },
    { id: 'r2', directory: '/a/ProjB', time: 3000, branch: 'dev', tag: 'v1.2.0', pushed: true, conflict: true, conflictNote: '冲突说明', commits: [{ hash: 'bbb11112222', message: 'm2', files: ['y.js', 'z.js'] }] },
    { id: 'r3', directory: '/a/ProjA', time: 2000, branch: 'feat', tag: 'v1.0.0', pushed: true, conflict: false, commits: [] },
    { id: 'r4', directory: '', time: 500, branch: '', tag: '', pushed: false, conflict: false, commits: [] },
    { id: 'r5', directory: '/a/ProjA', time: 1500, branch: 'old', tag: 'v0.9.0', pushed: false, conflict: true, commits: [{ hash: 'ccc11112222', message: 'm3', files: [] }] }
  ]
  const groups = mod.buildProjectGroups(sampleEntries)
  assert(Array.isArray(groups) && groups.length === 3, `buildProjectGroups 按 directory 分组（ProjA/ProjB/空串）：实际 ${groups.length} 组`)
  assert(groups.map((g) => g.directory).join('|') === '/a/ProjB|/a/ProjA|', `buildProjectGroups 组间按组内最新 time 降序：实际 ${JSON.stringify(groups.map((g) => g.directory))}`)
  const gb = groups[0]
  const ga = groups[1]
  const ge = groups[2]
  assert(gb.name === 'ProjB' && gb.recordCount === 1 && gb.commitCount === 1 && gb.pushedCount === 1 && gb.conflictCount === 1, 'buildProjectGroups 组内计数正确')
  assert(gb.currentBranch === 'dev' && gb.latestTag === 'v1.2.0' && gb.latestCommit?.hash === 'bbb11112222', 'buildProjectGroups 当前分支 / 最新 tag / 最新提交取值正确')
  assert(ga.name === 'ProjA' && ga.entries.map((e) => e.id).join(',') === 'r3,r5,r1', `buildProjectGroups 组内按 time 降序：实际 ${ga.entries.map((e) => e.id).join(',')}`)
  assert(ga.recordCount === 3 && ga.commitCount === 2 && ga.pushedCount === 1 && ga.conflictCount === 1, 'buildProjectGroups ProjA 计数正确（记录/提交/已推送/冲突）')
  assert(ga.currentBranch === 'feat' && ga.latestTag === 'v1.0.0', 'buildProjectGroups 当前分支与最新非空 tag 取组内最新记录')
  assert(ga.latestCommit?.hash === 'ccc11112222' && ga.latestCommit?.message === 'm3', 'buildProjectGroups 最新提交跳过空 commits 取首条含 commits 记录的首个 commit')
  assert(ge.name === '未指定项目' && ge.directory === '' && ge.recordCount === 1 && ge.currentBranch === '' && ge.latestTag === '' && ge.latestCommit === null, 'buildProjectGroups 空 directory 单独成组且空值兜底')
  assert(Array.isArray(mod.buildProjectGroups(null)) && mod.buildProjectGroups(undefined).length === 0, 'buildProjectGroups 非数组返回空数组')
}

// ---------- 4. defineExpose({ refresh }) ----------
assert(/defineExpose\(\s*\{\s*refresh\s*\}\s*\)/.test(source), 'defineExpose({ refresh }) 暴露刷新方法')

// ---------- 5. 模板契约 ----------
const templateText = descriptor.template?.content ?? ''
assert(templateText.includes('Git 提交日志'), '卡头含标题「Git 提交日志」')
assert(templateText.includes('git_admin'), '卡头含 git_admin 标识')
assert(templateText.includes('el-radio-group') && templateText.includes('今日') && templateText.includes('全部'), '卡头含「今日 / 全部」el-radio-group 切换')
const setupContent = descriptor.scriptSetup?.content ?? ''
assert(/const\s+filter\s*=\s*ref\('today'\)/.test(setupContent), "默认筛选为今日（filter = ref('today')）")
assert(templateText.includes('刷新'), '卡头含刷新按钮')
assert(templateText.includes('个项目') && templateText.includes('条记录'), '卡头含「N 个项目 · M 条记录」')
assert(/v-for="g in groups"/.test(templateText), '模板遍历项目分组（v-for="g in groups"）')
assert(templateText.includes('g.name') && templateText.includes('g.currentBranch') && templateText.includes('g.latestTag') && templateText.includes('g.latestCommit'), '项目卡片含项目名称 / 当前分支 / 最新 tag / 最新提交记录')
assert(templateText.includes('@click="toggleExpand') && templateText.includes('expandedKey'), '卡片可点击切换展开（expandedKey + toggleExpand）')
assert(/v-for="e in g\.entries"/.test(templateText), '展开区遍历该组提交历史（v-for="e in g.entries"）')
assert(templateText.includes('点击卡片查看提交历史轨迹'), '含折叠提示文案「点击卡片查看提交历史轨迹」')
assert(templateText.includes('role="button"') && templateText.includes('aria-expanded') && templateText.includes('@keydown.enter') && templateText.includes('@keydown.space'), '卡片支持键盘 Enter / 空格切换与无障碍属性')
assert(/const\s+expandedKey\s*=\s*ref\(\s*null\s*\)/.test(setupContent), 'setup 定义 expandedKey = ref(null)')
assert(/function\s+toggleExpand\s*\(/.test(setupContent), 'setup 定义 toggleExpand 切换展开')
assert(/const\s+groups\s*=\s*computed\(\s*\(\)\s*=>\s*buildProjectGroups\(\s*entries\.value\s*\)\s*\)/.test(setupContent), 'setup 用 computed 计算 groups = buildProjectGroups(entries.value)')
assert(templateText.includes('记录数') && templateText.includes('提交数') && templateText.includes('已推送') && templateText.includes('冲突数'), '汇总条含 记录数 / 提交数 / 已推送 / 冲突数 四项')
assert(templateText.includes('timeline') && templateText.includes('tl-axis') && templateText.includes('tl-dot'), '记录区含时间线（竖线与节点圆点）')
assert(templateText.includes('formatHm') && templateText.includes('formatMd'), '时间列使用 HH:mm（全部模式附 MM-DD）')
assert(templateText.includes('分支') && templateText.includes('tag:') && templateText.includes('已推送 →') && templateText.includes('未推送') && templateText.includes('有冲突') && templateText.includes('conflictNote'), '信息卡含分支 / tag / 推送 / 冲突徽章与冲突说明')
assert(templateText.includes('shortHash') && templateText.includes('commit-msg') && templateText.includes('fileCount') && templateText.includes('previewFiles'), 'commit 行含短哈希 / 提交信息 / 改动文件数与文件预览')
assert(/v-if="e\.commits && e\.commits\.length"/.test(templateText), 'commits 为空时不渲染 commit 区')
assert(templateText.includes('v-loading') && /v-loading="loading && entries\.length === 0"/.test(templateText), 'v-loading 首载口径（loading && entries.length === 0，刷新不闪遮罩）')
assert(templateText.includes('el-empty') && setupContent.includes('今日暂无 git_admin 提交记录') && setupContent.includes('暂无 git_admin 提交记录'), 'el-empty 空态 + 今日/全部对应文案')
assert(templateText.includes('el-alert'), 'el-alert 错误态')

// ---------- 5b. 展示开关（2026-12-21 用户要求：仿思维片段可隐藏，默认隐藏）----------
assert(
  /<el-card\s+v-if="visible"/.test(templateText) && /gitlog-hidden-bar/.test(templateText)
    && templateText.includes('Git 提交日志已隐藏'),
  '卡片由 visible 控制渲染（v-if），隐藏态留一行恢复条'
)
assert(
  /const\s+GITLOG_VISIBLE_KEY\s*=\s*'amui\.gitlog\.visible'/.test(setupContent)
    && /localStorage\.getItem\(GITLOG_VISIBLE_KEY\)\s*===\s*'1'/.test(setupContent),
  '默认隐藏（localStorage 值为 1 才展示），开关 key 为 amui.gitlog.visible'
)
assert(
  /function\s+toggleVisible\s*\(val\)[\s\S]{0,200}localStorage\.setItem\(GITLOG_VISIBLE_KEY/.test(setupContent),
  'toggleVisible 切换展示态并写入 localStorage'
)
assert(
  /@change="toggleVisible"/.test(templateText) && /@click="toggleVisible\(true\)"/.test(templateText)
    && templateText.includes('visible-switch'),
  '头部「展示」开关与隐藏条「显示」按钮均可恢复展示'
)

// ---------- 6. 数据链与兼容口径 ----------
assert(/getAmuiRpc\(\)/.test(setupContent) && /rpc\.gitLogList\(/.test(setupContent), 'setup 调用 getAmuiRpc().gitLogList')
assert(/filterSnapshot === 'today' \? \{ date: localDateStr\(new Date\(\)\) \} : \{\}/.test(setupContent), "今日传 { date: localDateStr(new Date()) }，全部传 {}")
assert(/r\?\.entries \?\? r\?\.data\?\.entries \?\? \[\]/.test(setupContent), '返回兼容口径 r?.entries ?? r?.data?.entries ?? []')
assert(/loadError\.value\s*=/.test(setupContent) && /catch\s*\(e\)/.test(setupContent), '接口异常写入 loadError（el-alert 提示）')
assert(/let\s+refreshBusy\s*=\s*false/.test(setupContent) && /if\s*\(refreshBusy\)/.test(setupContent), '刷新带防重入锁')

// client.js 门面
let clientSource = ''
try {
  clientSource = readFileSync(clientPath, 'utf-8')
} catch (e) {
  fail(`client.js 读取失败: ${e.message}`)
}
if (clientSource) {
  assert(/gitLogList:\s*\(input\s*=\s*\{\}\)\s*=>\s*amuiCall\('gitlog\.list',\s*input\)/.test(clientSource), "client.js 门面含 gitLogList → amuiCall('gitlog.list', input)")
  assert(/gitLogRecord:\s*\(input\)\s*=>\s*amuiCall\('gitlog\.record',\s*input\)/.test(clientSource), "client.js 门面含 gitLogRecord → amuiCall('gitlog.record', input)")
}

// ---------- 7. 模板绑定对照：引用标识符均有定义 ----------
function collectTemplateRefs(templateAst) {
  const refs = new Set()
  const locals = new Set()
  const KEYWORDS = new Set(['in', 'of', 'typeof', 'instanceof', 'new', 'true', 'false', 'null', 'undefined', '$'])
  const collectFromExp = (exp) => {
    let src = exp?.loc?.source || exp?.content || ''
    src = src.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '')
    const arrow = src.match(/^\(?\s*([A-Za-z_$][\w$]*(?:\s*,\s*[A-Za-z_$][\w$]*)*)\s*\)?\s*=>/)
    if (arrow) {
      for (const m of arrow[1].matchAll(/[A-Za-z_$][\w$]*/g)) locals.add(m[0])
    }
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
    if (node.type === 5) {
      collectFromExp(node.content)
    } else if (node.type === 0 || node.type === 1 || node.type === 11) {
      for (const prop of node.props || []) {
        if (prop.type === 6 && /^[:@]/.test(prop.name)) collectFromExp(prop.value)
        if (prop.type === 7) {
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
      if (node.type === 11) {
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
  'parseInt', 'parseFloat', 'isNaN', 'Infinity', 'NaN', 'navigator',
  '$event', '$emit', '$slots', '$props', '$attrs'
])
if (descriptor.template) {
  const bindings = (() => {
    try {
      return compileScript(descriptor, { id: 'gitadminlog-bindings' }).bindings ?? {}
    } catch {
      return {}
    }
  })()
  const { refs, locals } = collectTemplateRefs(descriptor.template.ast)
  const missing = [...refs].filter((name) => !bindings[name] && !locals.has(name) && !GLOBAL_ALLOW.has(name))
  assert(missing.length === 0, `模板绑定对照：引用标识符均有定义（缺: ${missing.join(', ') || '无'}）`)
}

// ---------- 8. 20s 自治定时器：REFRESH_MS + onMounted/onUnmounted 成对清理 ----------
// 契约：组件挂载后每 20 秒自治刷新；卸载时清理定时器防泄漏；全文件只允许这一处 setInterval（防回潮）
assert(/const\s+REFRESH_MS\s*=\s*20000/.test(setupContent), '定义 REFRESH_MS = 20000（20s 自治刷新周期）')
assert(
  /onMounted\(\s*\(\)\s*=>\s*\{[^{}]*refreshTimer\s*=\s*setInterval\(refresh,\s*REFRESH_MS\)[^{}]*\}\s*\)/.test(setupContent),
  'onMounted 里启动定时器 setInterval(refresh, REFRESH_MS)'
)
assert(
  /onUnmounted\(\s*\(\)\s*=>\s*\{[^{}]*clearInterval\(refreshTimer\)[^{}]*\}\s*\)/.test(setupContent),
  'onUnmounted 里 clearInterval(refreshTimer) 与启动成对清理'
)
assert(
  (source.match(/setInterval\s*\(/g) ?? []).length === 1,
  `全文件仅一处 setInterval（防回潮）：实际 ${(source.match(/setInterval\s*\(/g) ?? []).length} 处`
)

// ---------- 9. 负向自检：移除关键字后断言器判 FAIL（防断言恒真成摆设） ----------
const checkTimelineIn = (text) => text.includes('tl-axis')
const tampered = source.replace(/tl-axis/g, 'tl-fake-axis')
assert(
  !source.includes('amuiFakeBinding') && !templateText.includes('TODO_占位'),
  '模板不含假关键字占位（源码干净）'
)
assert(
  checkTimelineIn(source) && !checkTimelineIn(tampered),
  '负向自检：移除 tl-axis 后断言器判 FAIL——断言器有效'
)

console.log(failedCount ? `\n${failedCount} 项失败` : '\nGitAdminLog 全部契约断言通过')
process.exit(failedCount ? 1 : 0)
