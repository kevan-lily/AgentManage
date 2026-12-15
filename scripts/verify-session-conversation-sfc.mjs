// 会话消息映射纯函数断言：Node 直跑（无测试框架，与 verify-secret-mask.mjs 同方式）
// 运行方式：node scripts/verify-session-conversation-sfc.mjs（纯 Node，不依赖服务）
// 覆盖：extractMessages 映射规则——text 段收 texts / tool 段收 tools / reasoning 忽略 / role 取 m.type
// 注：本脚本名含 sfc，是给 Task 5 预留的会话抽屉契约校验入口；抽屉断言由 Task 5 追加到文末占位段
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

// ===== Task 5 占位：会话抽屉契约断言（后续任务追加于此）=====

console.log(`\nFAIL 条数: ${failCount}，PASS 条数: ${passCount}`)
console.log(process.exitCode ? '存在失败断言' : 'extractMessages 全部断言通过')
