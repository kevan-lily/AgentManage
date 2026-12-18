// AvatarIcon 组件编译验证：照抄 scripts/verify-dashboard-sfc.mjs 的 @vue/compiler-sfc 解析模式
// 断言五类契约：props 三件套（roleKey/agentName/size）+ working 可选开关（默认 false 其它使用处零影响）、
// crownVisible 纯函数可导入且行为正确、模板含 svg 且内置形象覆盖 AGENT_ROLES 全部 8 个岗位 key、
// crown 在组件内真实被使用、悬停动画契约（设计文档 2.4）：13 个 ap-* 配件 class 齐全、ap-crown 兼顾
// CROWN_SVG 与 cto、前端两只 ap-hand、scoped style 用 :global(.avatar-hover-host:hover) 触发、
// 每个配件都有对应 keyframes 与引用、transform-box: fill-box、prefers-reduced-motion 下全部关动画、
// 工作中动效契约（2026-12-16 用户要求「头像动起来像在敲键盘」）：is-working 弹跳 + typing-dots 三点
// 打字指示 + 独立 keyframes + reduced-motion 覆盖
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

// ---------- 3b. working prop 契约（2026-12-16 工作中动效）：Boolean 默认 false，其它使用处零影响 ----------
// propsText 在上方 else 块内是块级作用域，这里按同款 indexOf + matchBrace 自行提取
const workingPropsStart = setupSrc.indexOf('defineProps(')
let workingPropsText = ''
if (workingPropsStart !== -1) {
  const wOpen = setupSrc.indexOf('{', workingPropsStart)
  const wClose = matchBrace(setupSrc, wOpen)
  workingPropsText = wClose === -1 ? '' : setupSrc.slice(wOpen, wClose + 1)
}
const workingBinding = bindings['working']
const workingIsProps = workingBinding === 'props' || workingBinding?.type === 'props'
if (workingIsProps) pass('props.working 已声明（setup 绑定 type=props）')
else fail('props.working 未在 defineProps 中声明')
if (/working[\s\S]{0,120}type:\s*Boolean[\s\S]{0,40}default:\s*false/.test(workingPropsText)) {
  pass('props.working 类型 Boolean 默认 false（不传即零影响）')
} else {
  fail('props.working 须为 { type: Boolean, default: false }')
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

// ---------- 6b. 工作中动效契约（2026-12-16 用户要求「头像动起来像在敲键盘」） ----------
const templateContent = descriptor.template?.content ?? ''
if (/\:class="\{\s*'is-working':\s*working\s*\}"/.test(templateContent)) {
  pass('svg 根绑定 is-working 类（:class="{ \'is-working\': working }"）')
} else {
  fail('svg 根缺 is-working 类绑定（working 动效未接线）')
}
if (/v-if="working"/.test(templateContent) && templateContent.includes('typing-dots')) {
  pass('打字指示器 typing-dots 仅 working 时渲染（v-if="working"，默认 false 零影响）')
} else {
  fail('模板缺 v-if="working" 的 typing-dots 打字指示器')
}
for (const td of ['td-1', 'td-2', 'td-3']) {
  if (templateContent.includes(td)) pass(`打字指示器含三个圆点之一：${td}`)
  else fail(`打字指示器缺圆点 ${td}（三点依次闪现需 3 个）`)
}

// ---------- 7. 悬停动画契约（设计文档 2.4）：配件 class + keyframes + :global 触发 + 无障碍关闭 ----------
// 配件稳定 class 与动画名一一对应（表格逐行照抄；ap-term 的闪烁落在终端窗口内的光标条上）
const AP_CLASSES = ['ap-body', 'ap-kb', 'ap-hand', 'ap-gear', 'ap-db', 'ap-flask', 'ap-glass', 'ap-pencil', 'ap-badge', 'ap-crown', 'ap-tube', 'ap-ahoge', 'ap-term']
const missingClasses = AP_CLASSES.filter((cls) => !new RegExp(`class="[^"]*\\b${cls}\\b`).test(setupSrc))
if (missingClasses.length === 0) pass(`配件 class 齐全（${AP_CLASSES.length} 个 ap-* 全部挂在 SVG 元素上）`)
else fail(`SVG 配件缺 class: ${missingClasses.join(', ')}`)

// 皇冠两处都要挂 ap-crown：组件内 CROWN_SVG 与 cto 岗位形象
const crownClassCount = (setupSrc.match(/class="ap-crown"/g) || []).length
if (crownClassCount >= 2) pass(`ap-crown 同时挂在 CROWN_SVG 与 cto 形象（出现 ${crownClassCount} 处）`)
else fail(`ap-crown 出现 ${crownClassCount} 处（须 ≥2：CROWN_SVG 与 cto 形象两处都要）`)

// 前端形象两只手：class ap-hand 恰好两个圆
const handCount = (setupSrc.match(/class="ap-hand"/g) || []).length
if (handCount === 2) pass('前端形象含两只 ap-hand 小手')
else fail(`ap-hand 出现 ${handCount} 处（设计文档 2.4：两只肤色小圆）`)

// 动画写在 scoped style 里，用 :global 宿主 hover 前缀选中（v-html 子元素没有 scope 属性）
const styles = descriptor.styles ?? []
const styleSrc = styles.map((s) => s.content).join('\n')
if (styles.some((s) => s.scoped)) pass('动画写在 scoped style 块中')
else fail('缺少 scoped style 块（动画须写在组件 scoped style 中）')
if (/:global\(\.avatar-hover-host:hover/.test(styleSrc)) pass('动画选择器用 :global(.avatar-hover-host:hover …) 前缀（穿透 scoped 选中 v-html 子元素）')
else fail('动画选择器缺 :global(.avatar-hover-host:hover …) 前缀（scoped 会挡住 v-html 子元素）')
if (/transform-box:\s*fill-box/.test(styleSrc)) pass('SVG 配件设 transform-box: fill-box（绕自身包围盒变换，不绕 viewBox 原点飞出）')
else fail('缺少 transform-box: fill-box（SVG 旋转/缩放会以 viewBox 原点为基准）')

// 动画清单：每个配件 class 都有对应 keyframes，且规则里引用了该动画名
const AP_ANIMATIONS = {
  'ap-body': 'avatarBob',
  'ap-kb': 'kbPress',
  'ap-hand': 'handTap',
  'ap-gear': 'gearSpin',
  'ap-term': 'cursorBlink',
  'ap-db': 'dbFloat',
  'ap-flask': 'flaskBubble',
  'ap-glass': 'glassScan',
  'ap-pencil': 'pencilWrite',
  'ap-badge': 'badgeSwing',
  'ap-crown': 'crownGlow',
  'ap-tube': 'tubeSway',
  'ap-ahoge': 'ahogeWiggle'
}
for (const [cls, keyframe] of Object.entries(AP_ANIMATIONS)) {
  const hasHoverRule = new RegExp(`:global\\(\\.avatar-hover-host:hover \\.${cls}\\b`).test(styleSrc)
  const hasKeyframe = new RegExp(`@keyframes\\s+${keyframe}\\b`).test(styleSrc)
  const usesAnimation = new RegExp(`animation:\\s*${keyframe}\\b`).test(styleSrc)
  if (hasHoverRule && hasKeyframe && usesAnimation) pass(`.${cls} 悬停动画 ${keyframe}（hover 规则 + keyframes + 引用齐备）`)
  else fail(`.${cls} 动画契约不全（hover 规则 ${hasHoverRule} / keyframes ${hasKeyframe} / 引用 ${usesAnimation}）`)
}

// 无障碍：prefers-reduced-motion 下全部关动画
const reducedIdx = styleSrc.indexOf('@media (prefers-reduced-motion: reduce)')
if (reducedIdx !== -1) {
  const reducedBlock = styleSrc.slice(reducedIdx)
  if (/animation:\s*none/.test(reducedBlock) && reducedBlock.includes('.ap-body') && reducedBlock.includes('.ap-gear')) {
    pass('prefers-reduced-motion: reduce 下动画全部关闭（含 ap-body / ap-gear）')
  } else {
    fail('prefers-reduced-motion 块缺 animation: none 或未覆盖配件 class')
  }
  // 工作中动效同样必须被 reduced-motion 覆盖（弹跳 + 打字点一并关闭）
  if (reducedBlock.includes('.avatar-icon.is-working')) {
    pass('prefers-reduced-motion 覆盖工作中动效（.avatar-icon.is-working 关闭）')
  } else {
    fail('prefers-reduced-motion 未覆盖 .avatar-icon.is-working（弹跳/打字点须一并关闭）')
  }
} else {
  fail('缺少 @media (prefers-reduced-motion: reduce) 关动画块')
}

// ---------- 8. 工作中动效样式契约（working=true 才动，弹跳 + 三点打字指示） ----------
if (/@keyframes\s+workingBounce\b/.test(styleSrc) && /animation:\s*workingBounce/.test(styleSrc)) {
  pass('workingBounce keyframes + .is-working 引用齐备（整体轻微上下弹跳）')
} else {
  fail('workingBounce 动画契约不全（keyframes 或引用缺失）')
}
if (/@keyframes\s+typingFlash\b/.test(styleSrc) && /animation:\s*typingFlash/.test(styleSrc)) {
  pass('typingFlash keyframes + .td 引用齐备（打字点依次闪现）')
} else {
  fail('typingFlash 动画契约不全（keyframes 或引用缺失）')
}
if (/\.avatar-icon\.is-working \.td-2/.test(styleSrc) && /\.avatar-icon\.is-working \.td-3/.test(styleSrc)) {
  pass('td-2/td-3 有 animation-delay（三点依次闪现的时序）')
} else {
  fail('打字点缺 animation-delay（td-2/td-3 须错峰闪现）')
}
if (/\btranslateY\(-2\.5px\)/.test(styleSrc)) {
  pass('弹跳幅度 translateY 2.5px（2-3px 区间内）')
} else {
  fail('弹跳幅度须为 translateY 2-3px 循环')
}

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
