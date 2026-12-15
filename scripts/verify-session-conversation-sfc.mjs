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

console.log(`\nFAIL 条数: ${failCount}，PASS 条数: ${passCount}`)
console.log(process.exitCode ? '存在失败断言' : 'extractMessages 与会话抽屉全部断言通过')
