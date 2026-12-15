// AvatarIcon 组件编译验证：照抄 scripts/verify-dashboard-sfc.mjs 的 @vue/compiler-sfc 解析模式
// 断言四类契约：props 三件套（roleKey/agentName/size）、crownVisible 纯函数可导入且行为正确、
// 模板含 svg 且内置形象覆盖 AGENT_ROLES 全部 8 个岗位 key、crown 在组件内真实被使用
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { AGENT_ROLES } from '../src/constants/agentRoles.js'

const here = dirname(fileURLToPath(import.meta.url))
const target = join(here, '../src/components/workbench/AvatarIcon.vue')

let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => console.log('PASS ' + msg)

// ---------- 1. 组件文件存在 ----------
let source
try {
  source = readFileSync(target, 'utf-8')
} catch {
  fail(`组件文件不存在: src/components/workbench/AvatarIcon.vue`)
  console.log('\n1 项失败')
  process.exit(1)
}
pass('组件文件存在')

// ---------- 2. parse + compileScript + compileTemplate 零错误 ----------
const { descriptor, errors } = parse(source, { filename: 'AvatarIcon.vue' })
const fileErrors = [...errors]

if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'AvatarIcon.vue',
    filename: 'AvatarIcon.vue',
    source: descriptor.template.content,
    compilerOptions: { mode: 'module' }
  })
  fileErrors.push(...tpl.errors)
}

if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'AvatarIcon.vue' })
  } catch (e) {
    fileErrors.push(e)
  }
}

if (fileErrors.length > 0) {
  fail('SFC 编译错误')
  for (const e of fileErrors) console.log('  ', e.message ?? e)
}

// ---------- 3. props 三件套（bindings 元数据 + defineProps 文本双重断言） ----------
const bindings = (() => {
  try {
    return compileScript(descriptor, { id: 'AvatarIcon.vue' }).bindings ?? {}
  } catch {
    return {}
  }
})()
const setupSrc = descriptor.scriptSetup?.content ?? ''

for (const name of ['roleKey', 'agentName', 'size']) {
  // bindings 形态随 compiler-sfc 版本不同：可能是字符串 'props' 或对象 { type: 'props' }，两种都认
  const binding = bindings[name]
  const isProps = binding === 'props' || binding?.type === 'props'
  if (isProps) pass(`props.${name} 已声明（setup 绑定 type=props）`)
  else fail(`props.${name} 未在 defineProps 中声明`)
}

// defineProps 文本断言：类型与默认值逐字契约（String 默认 ''、Number 默认 48）
const propsStart = setupSrc.indexOf('defineProps(')
if (propsStart === -1) {
  fail('script setup 未找到 defineProps 调用')
} else {
  const end = matchBrace(setupSrc, setupSrc.indexOf('{', propsStart))
  const propsText = end === -1 ? '' : setupSrc.slice(propsStart, end)
  const stringCount = (propsText.match(/type:\s*String/g) || []).length
  const numberCount = (propsText.match(/type:\s*Number/g) || []).length
  if (stringCount >= 2) pass('props 类型含 2 个 String（roleKey/agentName）')
  else fail(`props String 类型数量不足（期望 ≥2，实际 ${stringCount}）`)
  if (numberCount === 1) pass('props 类型含 1 个 Number（size）')
  else fail(`props Number 类型数量不为 1（实际 ${numberCount}）`)
  if (/size[\s\S]{0,80}default:\s*48/.test(propsText)) pass('props.size 默认值 48')
  else fail('props.size 未声明默认值 48')
}

// ---------- 4. crownVisible 纯函数：普通 <script> 块导出 + 行为断言 ----------
const plainScript = descriptor.script?.content ?? ''
if (!plainScript) {
  fail('缺少普通 <script> 块（crownVisible 必须从非 setup 块导出，供徽章逻辑直接 import）')
}
let mod = null
if (plainScript) {
  if (!/export\s+function\s+crownVisible/.test(plainScript)) {
    fail('普通 <script> 块未导出 crownVisible')
  }
  // 把 script 块源码写入临时 mjs 动态导入，验证行为（临时文件用后即删）
  const tmpFile = join(tmpdir(), `verify-avatars-${Date.now()}.mjs`)
  try {
    writeFileSync(tmpFile, plainScript)
    mod = await import(pathToFileURL(tmpFile).href)
  } catch (e) {
    fail(`crownVisible 动态导入失败: ${e.message}`)
  } finally {
    rmSync(tmpFile, { force: true })
  }
}
if (mod) {
  const cases = [
    ['lizhengkai_skill', true],
    ['', false],
    ['lizhengkai', false],
    ['lizhengkai_skill_x', false],
    ['other_agent', false]
  ]
  for (const [input, expected] of cases) {
    const actual = mod.crownVisible(input)
    if (actual === expected) pass(`crownVisible('${input}') === ${expected}`)
    else fail(`crownVisible('${input}') 期望 ${expected}，实际 ${actual}`)
  }
}

// ---------- 5. 模板含 svg + 内置形象覆盖 8 个岗位 key ----------
if (descriptor.template?.content.includes('<svg')) pass('模板含内联 svg 元素')
else fail('模板未找到 svg 元素')

// AVATARS 对象括号配对提取：感知单双引号、模板串与 ${} 插值（SVG 片段均为模板串）
const avatarStart = setupSrc.indexOf('const AVATARS')
if (avatarStart === -1) {
  fail('script setup 未找到 AVATARS 形象定义')
} else {
  const openIdx = setupSrc.indexOf('{', avatarStart)
  const closeIdx = matchBrace(setupSrc, openIdx)
  const avatarText = closeIdx === -1 ? '' : setupSrc.slice(openIdx, closeIdx)
  // 顶层 key：恰好两空格缩进的「name:」行（嵌套 key 至少四空格，不会误计）
  const keys = [...avatarText.matchAll(/^  ([A-Za-z_$][\w$]*):\s*\{/gm)].map((m) => m[1])
  const roleKeys = AGENT_ROLES.map((r) => r.key)
  const missing = roleKeys.filter((k) => !keys.includes(k))
  if (missing.length === 0 && keys.length >= 8) {
    pass(`内置形象覆盖全部 ${roleKeys.length} 个岗位 key（另有 ${keys.filter((k) => !roleKeys.includes(k)).join('、') || '无'} 附加形象）`)
  } else {
    fail(`内置形象缺岗位 key: ${missing.join(', ') || '（数量不足）'}（现有 keys: ${keys.join(', ') || '无'}）`)
  }
  if (keys.includes('default')) pass('含 default 通用形象（roleKey 未命中时兜底）')
  else fail('缺少 default 通用形象')
}

// ---------- 6. crown 在组件内真实被使用（导出而不用 = 半吊子实现） ----------
if (/crownVisible\s*\(/.test(setupSrc)) pass('script setup 内调用 crownVisible 判定皇冠显隐')
else fail('script setup 未引用 crownVisible（皇冠叠加未接线）')
if ((descriptor.template?.content ?? '').includes('crown')) pass('模板含皇冠渲染节点（class 含 crown）')
else fail('模板未找到皇冠渲染节点')

console.log(failed ? `\n${failed} 项失败` : '\nAvatarIcon 全部契约断言通过')
process.exit(failed ? 1 : 0)

/**
 * 括号配对扫描：从 openIdx 的 { 起找配对 } 下标，返回 -1 表示未闭合。
 * 感知三类字符串（' " `）与模板串 ${} 插值——插值内回代码态、插值闭合回模板态；
 * 约定组件源码插值内不出现嵌套模板串（本项目源码满足该约定）。
 */
function matchBrace(src, openIdx) {
  let depth = 0
  let mode = 'code'
  const stack = []
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i]
    if (mode === 'squote' || mode === 'dquote') {
      if (ch === '\\') { i++; continue }
      if (ch === (mode === 'squote' ? "'" : '"')) mode = stack.pop() ?? 'code'
      continue
    }
    if (mode === 'tpl') {
      if (ch === '\\') { i++; continue }
      if (ch === '$' && src[i + 1] === '{') { stack.push('tpl'); mode = 'code'; depth++; i++; continue }
      if (ch === '`') mode = stack.pop() ?? 'code'
      continue
    }
    // code 态
    if (ch === "'") { stack.push('code'); mode = 'squote' }
    else if (ch === '"') { stack.push('code'); mode = 'dquote' }
    else if (ch === '`') { stack.push('code'); mode = 'tpl' }
    else if (ch === '{') depth++
    else if (ch === '}') {
      depth--
      if (depth === 0) return i
      if (stack[stack.length - 1] === 'tpl') { mode = 'tpl'; stack.pop() }
    }
  }
  return -1
}
