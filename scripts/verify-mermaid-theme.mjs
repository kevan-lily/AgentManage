// SessionMessageFlow mermaid 主题跟随验证脚本（夜间主题计划 Task 3）
// 独立文件：不写入 scripts/verify-theme.mjs（该文件由 Task 1 负责人并行维护，避免冲突）
// 静态断言：mermaid theme 动态取值、onThemeChange 订阅与卸载清理、dataset.rendered 重置、
// dark/default 两种主题值、initialize 契约、失败降级保留、夜间样式改挂 html.dark、编译零错误
// 风格照抄 scripts/verify-briefing-sfc.mjs：PASS:/FAIL: 即时打印，失败退出码非零
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const target = join(dirname(fileURLToPath(import.meta.url)), '../src/components/session/SessionMessageFlow.vue')
// 断言工具：PASS/FAIL 即时打印，失败置退出码
let failedCount = 0
const fail = (name) => { console.error(`FAIL: ${name}`); failedCount++ }
const pass = (name) => console.log(`PASS: ${name}`)
const assert = (cond, name) => { if (cond) pass(name); else fail(name) }

// ---------- 1. 组件文件存在 ----------
let source
try {
  source = readFileSync(target, 'utf-8')
  pass('组件文件存在: src/components/session/SessionMessageFlow.vue')
} catch {
  fail('组件文件不存在: src/components/session/SessionMessageFlow.vue')
  console.log('\n1 项失败')
  process.exit(1)
}

// ---------- 2. parse + compileScript + compileTemplate 零错误 ----------
const { descriptor, errors } = parse(source, { filename: 'SessionMessageFlow.vue' })
const fileErrors = [...errors]
if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'SessionMessageFlow.vue' })
  } catch (e) {
    fileErrors.push(e)
  }
}
if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'SessionMessageFlow.vue',
    filename: 'SessionMessageFlow.vue',
    source: descriptor.template.content,
    compilerOptions: { mode: 'module' }
  })
  fileErrors.push(...tpl.errors)
}
assert(fileErrors.length === 0, `parse + compileScript + compileTemplate 零错误（${fileErrors.length} 个错误${fileErrors[0] ? `：${fileErrors[0].message}` : ''}）`)

// ---------- 3. script setup 契约 ----------
const setupSrc = descriptor.scriptSetup?.content ?? ''
if (!setupSrc) {
  fail('缺少 script setup 块')
} else {
  // 3a. 从主题模块导入 isDarkNow / onThemeChange
  assert(/import\s*\{[^}]*\bisDarkNow\b[^}]*\}\s*from\s*'\.\.\/\.\.\/utils\/theme\.js'/.test(setupSrc),
    "从 '../../utils/theme.js' 导入 isDarkNow")
  assert(/import\s*\{[^}]*\bonThemeChange\b[^}]*\}\s*from\s*'\.\.\/\.\.\/utils\/theme\.js'/.test(setupSrc),
    "从 '../../utils/theme.js' 导入 onThemeChange")
  // 3b. theme 动态取值：isDarkNow() ? 'dark' : 'default'
  assert(/isDarkNow\(\)\s*\?\s*'dark'\s*:\s*'default'/.test(setupSrc),
    "mermaid theme 按 isDarkNow() ? 'dark' : 'default' 动态取值")
  // 3c. dark / default 两种主题值都存在
  assert(/'dark'/.test(setupSrc) && /'default'/.test(setupSrc), 'dark 与 default 两种主题值并存')
  // 3d. 负向：不再写死 theme: 'default'
  assert(!/initialize\(\{[^}]*theme:\s*'default'/.test(setupSrc), "initialize 不再写死 theme: 'default'")
  // 3e. initialize 参数契约：startOnLoad false + theme 动态 + securityLevel strict
  assert(/mermaid\.initialize\(\{\s*startOnLoad:\s*false,\s*theme:\s*mermaidTheme\(\),\s*securityLevel:\s*'strict'\s*\}\)/.test(setupSrc),
    "initialize({ startOnLoad: false, theme: mermaidTheme(), securityLevel: 'strict' }) 契约成立")
  // 3f. 主题切换重画入口：清 dataset.rendered 后重跑 renderMermaidBlocks
  assert(/function rerenderMermaidWithTheme\(/.test(setupSrc), '存在主题切换重画入口 rerenderMermaidWithTheme()')
  const rerenderIdx = setupSrc.indexOf('function rerenderMermaidWithTheme')
  if (rerenderIdx >= 0) {
    const rerenderBody = setupSrc.slice(rerenderIdx)
    assert(/delete\s+node\.dataset\.rendered/.test(rerenderBody), '重画前清空已画节点的 dataset.rendered')
    assert(/querySelectorAll\('\.md-mermaid'\)/.test(rerenderBody), '重画范围限定当前消息区的 .md-mermaid 节点')
    assert(/renderMermaidBlocks\(\)/.test(rerenderBody), '清标记后重跑 renderMermaidBlocks()')
    assert(/applyMermaidTheme\(/.test(rerenderBody) && /mermaid\.initialize\(/.test(setupSrc),
      '重画前按新主题重新 mermaid.initialize')
  }
  // 3g. onThemeChange 订阅 + onBeforeUnmount 清理
  assert(/disposeThemeChange\s*=\s*onThemeChange\(/.test(setupSrc), 'onMounted 时用 onThemeChange 订阅主题变化')
  assert(/onBeforeUnmount\(/.test(setupSrc), '存在 onBeforeUnmount 卸载钩子')
  const unmountIdx = setupSrc.indexOf('onBeforeUnmount')
  assert(unmountIdx >= 0 && /disposeThemeChange\s*\(\)/.test(setupSrc.slice(unmountIdx)),
    '卸载时调用 disposeThemeChange() 清理订阅')
  // 3h. 失败降级保留：渲染失败写入 mermaid-fallback 原代码块（两处：库缺失 + render 抛错）
  assert((setupSrc.match(/mermaid-fallback/g) || []).length >= 2, '失败降级 mermaid-fallback 原代码块逻辑保留')
}

// ---------- 4. 样式契约：夜间选择器由 html.dark 驱动，不再依赖系统媒体查询 ----------
const styleSrc = (descriptor.styles ?? []).map((s) => s.content).join('\n')
if (!styleSrc) {
  fail('组件不含样式块')
} else {
  assert(!styleSrc.includes('prefers-color-scheme'), '样式不再含 prefers-color-scheme 媒体查询')
  assert(/html\.dark\s+\.seg-reasoning\s*\{/.test(styleSrc), '夜间推理段样式改挂 html.dark .seg-reasoning')
  assert(/html\.dark\s+\.seg-tool\s*\{/.test(styleSrc), '夜间工具行样式改挂 html.dark .seg-tool')
}

// ---------- 5. 负向自检：断言器在坏样本上确实失效 ----------
// 把 theme 动态取值替换成写死值后，3b 的正则应不再命中（防断言器失效成摆设）
const broken = setupSrc.replace(/isDarkNow\(\)\s*\?\s*'dark'\s*:\s*'default'/, "'default'")
assert(!/isDarkNow\(\)\s*\?\s*'dark'\s*:\s*'default'/.test(broken),
  '负向自检：theme 写死成 default 后动态取值断言不再命中——断言器有效')

console.log(failedCount ? `\n${failedCount} 项失败` : '\nSessionMessageFlow mermaid 主题跟随断言全部通过')
process.exit(failedCount ? 1 : 0)
