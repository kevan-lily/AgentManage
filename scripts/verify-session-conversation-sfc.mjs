// 会话消息映射纯函数断言：Node 直跑（无测试框架，与 verify-secret-mask.mjs 同方式）
// 运行方式：node scripts/verify-session-conversation-sfc.mjs（纯 Node，不依赖服务）
// 覆盖：extractMessages 映射规则——text 段收 texts / tool 段收 tools / reasoning 忽略 / role 取 m.type
//       + Task 5 会话抽屉契约（SessionConversationDrawer.vue，模式照 verify-agentboard-sfc.mjs）：
//       文件存在 + compileScript/compileTemplate 零错误、message.list(limit '200')、session.prompt 续聊
//       （agents: [{ name }] 附件）、刷新按钮 :loading 与发送中 :disabled、import extractMessages 复用
//       + review 修复断言：props 含 sessionTime、模板头部消费 sessionTime、loadMessages 含
//       time.created 升序兜底排序
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import { extractMessages } from '../src/utils/sessionmessage.js'

let passCount = 0
let failCount = 0
const assert = (cond, name) => {
  if (cond) {
    passCount += 1
    console.log(`PASS: ${name}`)
  } else {
    failCount += 1
    console.error(`FAIL: ${name}`)
    process.exitCode = 1
  }
}

// 构造样例（形状为实测口径）：{ id, time:{created}, type:'user'|'assistant', content:[段] }
// 段：text{text} / reasoning{text} / tool{id,name,executed}

// ===== 用例 1：text + tool 混合消息 → texts 收集文本、tools 收集 tool 段 =====

const mixed = {
  id: 'msg-mixed',
  time: { created: 1700000000000 },
  type: 'assistant',
  content: [
    { type: 'text', text: '开始处理任务' },
    { type: 'tool', id: 'tool-1', name: 'read', executed: true },
    { type: 'text', text: '处理完成' }
  ]
}
const r1 = extractMessages([mixed])

assert(Array.isArray(r1) && r1.length === 1, '混合消息返回长度 1')
assert(r1[0].id === 'msg-mixed', 'id 原样透传')
assert(r1[0].role === 'assistant', 'role 取 m.type')
assert(r1[0].created === 1700000000000, 'created 取 m.time.created')
assert(
  r1[0].texts.length === 2 && r1[0].texts[0] === '开始处理任务' && r1[0].texts[1] === '处理完成',
  'texts 按序收集全部 text 段'
)
assert(r1[0].tools.length === 1 && r1[0].tools[0].name === 'read' && r1[0].tools[0].executed === true, 'tools 收集 tool 段（原对象）')

// ===== 用例 2：纯 tool 段消息 → texts 空、tools 长度 1（Review Focus #4）=====

const pureTool = {
  id: 'msg-pure-tool',
  time: { created: 1700000001000 },
  type: 'user',
  content: [{ type: 'tool', id: 'tool-2', name: 'bash', executed: false }]
}
const r2 = extractMessages([pureTool])

assert(r2[0].texts.length === 0, '纯 tool 消息 texts 为空')
assert(r2[0].tools.length === 1 && r2[0].tools[0].id === 'tool-2', '纯 tool 消息 tools 长度 1 且保留原段')
assert(r2[0].role === 'user', '纯 tool 消息 role 同样取 m.type')

// ===== 用例 3：reasoning 段被忽略 =====

const withReasoning = {
  id: 'msg-reasoning',
  time: { created: 1700000002000 },
  type: 'assistant',
  content: [
    { type: 'reasoning', text: '这是思考过程' },
    { type: 'text', text: '这是答案' }
  ]
}
const r3 = extractMessages([withReasoning])

assert(r3[0].texts.length === 1 && r3[0].texts[0] === '这是答案', 'reasoning 段不进 texts')
assert(r3[0].tools.length === 0, 'reasoning 段不进 tools')
assert(JSON.stringify(r3[0]).includes('思考过程') === false, 'reasoning 内容完全不出现在映射结果里')

// ===== Task 5：会话抽屉契约断言（SessionConversationDrawer.vue）=====
// 模式照 verify-agentboard-sfc.mjs：compiler-sfc 解析编译校验 + 源码 grep

const here = dirname(fileURLToPath(import.meta.url))
const drawerPath = join(here, '../src/components/workbench/SessionConversationDrawer.vue')
let drawerSrc
try {
  drawerSrc = readFileSync(drawerPath, 'utf-8')
} catch {
  assert(false, '会话抽屉文件不存在（应新建 src/components/workbench/SessionConversationDrawer.vue）')
  console.log(`\nFAIL 条数: ${failCount}，PASS 条数: ${passCount}`)
  process.exit(1)
}
assert(true, '会话抽屉文件存在')

// 编译零错误：parse + compileScript + compileTemplate
const drawerDescriptor = parse(drawerSrc, { filename: 'SessionConversationDrawer.vue' }).descriptor
const drawerErrors = []
try {
  compileScript(drawerDescriptor, { id: 'SessionConversationDrawer.vue' })
} catch (e) {
  drawerErrors.push(e)
}
if (drawerDescriptor.template) {
  const t = compileTemplate({
    id: 'SessionConversationDrawer.vue',
    filename: 'SessionConversationDrawer.vue',
    source: drawerDescriptor.template.content
  })
  for (const err of t.errors || []) drawerErrors.push(err)
}
assert(drawerErrors.length === 0, '会话抽屉 parse + compileScript + compileTemplate 零错误')

// 契约 1：内部自拉消息——client.message.list 调用且 limit 传字符串 '200'（现役接口形状）
assert(
  /client\.message\.list\(/.test(drawerSrc) && /limit:\s*'200'/.test(drawerSrc),
  '抽屉含 client.message.list 调用且 limit 传字符串 200'
)

// 契约 2：续聊走 client.session.prompt 且带 agents: [{ name }] 附件（照 TaskCard.vue 现役调用形状）
assert(
  /client\.session\.prompt\(/.test(drawerSrc) && /agents:\s*\[\{\s*name/.test(drawerSrc),
  '抽屉含 client.session.prompt 续聊调用与 agents: [{ name }] 附件'
)

// 契约 3：刷新按钮 :loading + 发送中禁用态 :disabled（防重复发送硬要求）
assert(/:loading=/.test(drawerSrc), '抽屉含刷新/发送按钮 :loading 态')
assert(/:disabled=/.test(drawerSrc), '抽屉含发送中 :disabled 禁用态')

// 契约 4：import extractMessages（Task 3 公共函数复用，不在抽屉内重复实现映射）
assert(
  /import\s*\{[^}]*extractMessages[^}]*\}\s*from\s*['"][^'"]*sessionmessage\.js['"]/.test(drawerSrc),
  '抽屉 import extractMessages（sessionmessage.js 公共函数复用）'
)

// 契约 5（review 修复）：props 含 sessionTime（头部发起时间，Number，默认 0）
assert(
  /sessionTime:\s*\{\s*type:\s*Number/.test(drawerSrc),
  '抽屉 props 含 sessionTime（Number，默认 0）'
)

// 契约 6（review 修复）：模板头部消费 sessionTime 展示发起时间（compileTemplate 已零错误，此处再查消费点）
assert(
  drawerDescriptor.template ? drawerDescriptor.template.content.includes('sessionTime') : false,
  '抽屉模板头部消费 sessionTime 展示发起时间'
)

// 契约 7（review 修复）：loadMessages 含 time.created 升序兜底排序（sort + time.created 减法比较）
assert(
  /\.sort\(/.test(drawerSrc) && /time\?\.created/.test(drawerSrc),
  '抽屉 loadMessages 含 time.created 升序兜底排序'
)

// ===== 终审修复断言（round 2）：lastMessageAt 回传 + 高度布局 =====
// 提取 loadMessages / onSend 函数体（函数结尾为顶格 }，内部嵌套块均有缩进，非贪婪匹配安全）
const loadBody = (drawerSrc.match(/async function loadMessages\(\) \{[\s\S]*?\n\}/) || [''])[0]
const onSendBody = (drawerSrc.match(/async function onSend\(\) \{[\s\S]*?\n\}/) || [''])[0]

// 契约 8（终审修复）：loadMessages 返回布尔——sessionID 缺失 / stale 丢弃 / catch 失败三出口
// return false，成功写回 messages 后 return true（watch 调用处不消费返回值，签名变化无害）
assert(
  (loadBody.match(/return false/g) || []).length >= 3 && loadBody.includes('return true'),
  'loadMessages 返回布尔：失败三出口 return false + 成功写回 return true'
)

// 契约 9（终审修复）：onSend 消费 loadMessages 返回值——发送成功且重拉成功（ok 为 true）才
// emit session-activity；emit 调用必须在 await loadMessages() 取值之后
const okIdx = onSendBody.indexOf('await loadMessages()')
const emitIdx = onSendBody.indexOf("emit('session-activity'")
assert(
  /const ok = await loadMessages\(\)/.test(onSendBody)
    && okIdx !== -1 && emitIdx !== -1 && emitIdx > okIdx
    && /if \(ok\b/.test(onSendBody),
  'onSend 消费 loadMessages 返回值：重拉成功（ok）才 emit session-activity'
)

// 契约 10（终审修复）：lastMessageAt 取消息列表最后一条的 created（服务端时间，已按升序排序
// 最后一条即最新），禁止用 Date.now() 兜底伪造服务端时间（剥掉行注释后检查，注释提及不构成行为）
const onSendCode = onSendBody.replace(/\/\/[^\n]*/g, '')
assert(
  /messages\.value\[messages\.value\.length - 1\]/.test(onSendBody)
    && /lastMessageAt:\s*last\.created/.test(onSendBody)
    && !onSendCode.includes('Date.now()'),
  'session-activity 的 lastMessageAt 取最后一条消息 created（无 Date.now() 兜底）'
)

// 契约 11（终审修复）：defineEmits 声明 session-activity（保留既有 update:modelValue）
assert(
  /defineEmits\(\[\s*'update:modelValue',\s*'session-activity'\s*\]\)/.test(drawerSrc),
  '抽屉 defineEmits 声明 update:modelValue + session-activity'
)

// 契约 12（终审修复）：.drawer-msgs 用 flex 自撑剩余高度（flex: 1 + min-height: 0），
// 不含 calc(100vh 魔法数——标题换行或小屏下不再遮挡/双滚动条
const msgsStyle = (drawerSrc.match(/\.drawer-msgs\s*\{[^}]*\}/) || [''])[0]
assert(
  /flex:\s*1/.test(msgsStyle) && /min-height:\s*0/.test(msgsStyle) && !msgsStyle.includes('calc(100vh'),
  '.drawer-msgs 样式 flex:1 + min-height:0 自撑高度（无 calc(100vh 魔法数）'
)

// 契约 13（终审修复）：TaskCard 绑定 @session-activity，且 handler emit save 时带完整 sessions
// 合并列表（sessions 是「显式传入才覆盖」语义，只传单条会清掉其余记录）
const taskCardFullPath = join(here, '../src/components/workbench/TaskCard.vue')
let taskCardSrc = ''
try {
  taskCardSrc = readFileSync(taskCardFullPath, 'utf-8')
} catch {
  console.error('TaskCard.vue 读取失败（终审断言契约 13 无法执行）')
  process.exitCode = 1
}
const activityHandler = (taskCardSrc.match(/function onSessionActivity\([^)]*\) \{[\s\S]*?\n\}/) || [''])[0]
assert(
  taskCardSrc.includes('@session-activity=')
    && activityHandler.includes("emit('save'")
    && activityHandler.includes('buildInput({ sessions')
    && /\[\.\.\.\(props\.card\.sessions \|\| \[\]\)\]/.test(activityHandler),
  'TaskCard 绑定 @session-activity，handler emit save 带完整 sessions 合并列表'
)

console.log(`\nFAIL 条数: ${failCount}，PASS 条数: ${passCount}`)
console.log(process.exitCode ? '存在失败断言' : 'extractMessages 与会话抽屉全部断言通过')
