// 会话上下文用量纯函数 + 上下文栏组件 + 抽屉接入断言（Node 直跑，不依赖服务）
// 运行方式：node scripts/verify-session-context.mjs
// 覆盖：
//   1. messageContextTokens / latestContextMessage / resolveContextLimit / contextUsageOf / formatContextTokens 行为
//   2. SessionContextBar.vue 编译零错误与 props / emit / 模板契约
//   3. SessionConversationDrawer.vue 接入 SessionContextBar、session.compact 调用与只读守卫
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  messageContextTokens,
  latestContextMessage,
  resolveContextLimit,
  contextUsageOf,
  formatContextTokens
} from '../src/utils/sessionContext.js'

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

// ===== 1. 纯函数断言 =====
assert(messageContextTokens(null) === 0 && messageContextTokens(undefined) === 0, 'messageContextTokens 空入参返回 0')
assert(
  messageContextTokens({ input: 1213, output: 138, reasoning: 200, cache: { read: 72064, write: 0 } }) === 73615,
  'messageContextTokens 五段求和（input+output+reasoning+cache.read+cache.write）'
)
assert(
  messageContextTokens({ input: 10, cache: { read: 'bad', write: -5 } }) === 10,
  'messageContextTokens 非数值/负数按 0 计'
)

const rows = [
  { id: 'u1', type: 'user', time: { created: 1 }, tokens: { input: 999, output: 999 }, model: { providerID: 'p', id: 'old' } },
  { id: 'a1', type: 'assistant', time: { created: 2 }, tokens: { input: 100, output: 20, reasoning: 10, cache: { read: 200, write: 5 } }, model: { providerID: 'p', id: 'm1' } },
  { id: 'a2', type: 'assistant', time: { created: 3 }, model: { providerID: 'p', id: 'm2' } },
  { id: 'a3', type: 'assistant', time: { created: 4 }, tokens: { input: 50, output: 10, reasoning: 0, cache: { read: 300, write: 0 } }, model: { providerID: 'q', id: 'm2' } }
]
const latest = latestContextMessage(rows)
assert(latest && latest.id === 'a3', 'latestContextMessage 跳过用户消息与无 tokens 助手消息，取最近有效助手消息')
assert(latestContextMessage([{ id: 'u', type: 'user', tokens: { input: 1 } }]) === null, 'latestContextMessage 无有效助手消息返回 null')
assert(latestContextMessage(null) === null, 'latestContextMessage 非数组返回 null')
const compactedRows = [
  ...rows,
  { id: 'c1', type: 'compaction', status: 'completed', time: { created: 5 }, tokens: { input: 8888 } }
]
assert(
  latestContextMessage(compactedRows) === null,
  'latestContextMessage 只认最近已完成压缩之后的助手消息（压缩后旧 tokens 不再代表当前窗口）'
)
const afterCompact = [
  ...rows,
  { id: 'c1', type: 'compaction', status: 'completed', time: { created: 5 } },
  { id: 'a4', type: 'assistant', time: { created: 6 }, tokens: { input: 900 }, model: { providerID: 'p', id: 'm1' } }
]
assert(
  latestContextMessage(afterCompact)?.id === 'a4',
  'latestContextMessage 压缩后新助手消息到来时取新消息'
)
assert(
  latestContextMessage([...rows, { id: 'c2', type: 'compaction', status: 'running', time: { created: 5 } }])?.id === 'a3',
  'latestContextMessage 运行中压缩不重置边界（仍取旧助手消息）'
)
assert(
  latestContextMessage([...rows].reverse())?.id === 'a3',
  'latestContextMessage 入参为服务端倒序（desc）时仍按 time.created 取最新助手消息'
)

const models = [
  { providerID: 'p', id: 'm1', modelID: 'm1', limit: { context: 100000 } },
  { providerID: 'q', id: 'm2', limit: { context: 200000 } }
]
assert(resolveContextLimit({ providerID: 'p', id: 'm1' }, models) === 100000, 'resolveContextLimit 按 providerID + id 精确匹配')
assert(resolveContextLimit({ providerID: 'q', id: 'm2' }, models) === 200000, 'resolveContextLimit 支持 id 字段')
assert(resolveContextLimit({ providerID: 'p', id: 'm2' }, models) === 0, 'resolveContextLimit 不跨 provider 匹配')
assert(resolveContextLimit({ providerID: 'p', id: 'none' }, models) === 0, 'resolveContextLimit 未匹配返回 0')
assert(resolveContextLimit(null, models) === 0 && resolveContextLimit({ providerID: 'p', id: 'm1' }, null) === 0, 'resolveContextLimit 空入参返回 0')

const u1 = contextUsageOf(rows, null, models)
assert(u1.used === 360 && u1.limit === 200000 && u1.percent === 0, 'contextUsageOf 取消息 model（m2 200K）与五段用量求和')
assert(u1.level === 0 && u1.exceeded === false, 'contextUsageOf 低占比 level=0 未超限')

const half = contextUsageOf(
  [{ type: 'assistant', tokens: { input: 80000, cache: { read: 0, write: 0 } }, model: { providerID: 'p', id: 'm1' } }],
  null,
  models
)
assert(half.limit === 100000 && half.percent === 80 && half.level === 2, 'contextUsageOf 80% → level 2（≥70%）')
assert(half.ratio === 0.8 && half.exceeded === false, 'contextUsageOf 80% 未超限')

const warn = contextUsageOf(
  [{ type: 'assistant', tokens: { input: 40000 }, model: { providerID: 'p', id: 'm1' } }],
  null,
  models
)
assert(warn.percent === 40 && warn.level === 1, 'contextUsageOf 40% → level 1（≥40%）')

const noMsg = contextUsageOf([], { providerID: 'q', id: 'm2' }, models)
assert(noMsg.used === 0 && noMsg.limit === 200000, 'contextUsageOf 无消息时回退 sessionModel 查窗口上限')
assert(noMsg.percent === 0 && noMsg.level === 0, 'contextUsageOf 无消息 percent/level 为 0')

const unknown = contextUsageOf([{ type: 'assistant', tokens: { input: 5000 }, model: { providerID: 'z', id: 'x' } }], null, models)
assert(unknown.used === 5000 && unknown.limit === 0 && unknown.percent === 0 && unknown.level === 0, 'contextUsageOf 窗口未知时 limit/percent/level 为 0')

const over = contextUsageOf(
  [{ type: 'assistant', tokens: { input: 150000 }, model: { providerID: 'p', id: 'm1' } }],
  null,
  models
)
assert(over.percent === 150 && over.exceeded === true && over.level === 2, 'contextUsageOf 超出窗口 percent 不截断且 exceeded=true')

assert(formatContextTokens(0) === '0' && formatContextTokens(-1) === '0' && formatContextTokens(NaN) === '0', 'formatContextTokens 0/负值/NaN 返回 0')
assert(formatContextTokens(500) === '500', 'formatContextTokens 小于 1000 原样')
assert(formatContextTokens(1500) === '1.5K' && formatContextTokens(73600) === '73.6K', 'formatContextTokens K 缩写保留一位小数')
assert(formatContextTokens(200000) === '200K', 'formatContextTokens 整 K 去掉 .0')
assert(formatContextTokens(1500000) === '1.5M' && formatContextTokens(2000000) === '2M', 'formatContextTokens M 缩写')

// ===== 2. SessionContextBar 组件编译与契约 =====
const here = dirname(fileURLToPath(import.meta.url))
function compileVueSource(src, filename) {
  const descriptor = parse(src, { filename }).descriptor
  const errors = []
  try {
    compileScript(descriptor, { id: filename })
  } catch (e) {
    errors.push(e)
  }
  if (descriptor.template) {
    const t = compileTemplate({ id: filename, filename, source: descriptor.template.content })
    for (const err of t.errors || []) errors.push(err)
  }
  return { descriptor, errors }
}

const barPath = join(here, '../src/components/session/SessionContextBar.vue')
const barSrc = readFileSync(barPath, 'utf-8')
const barResult = compileVueSource(barSrc, 'SessionContextBar.vue')
const barTpl = barResult.descriptor.template?.content ?? ''
assert(barResult.errors.length === 0, 'SessionContextBar parse + compileScript + compileTemplate 零错误')
assert(
  /usage:\s*\{\s*type:\s*Object/.test(barSrc)
    && /compacting:\s*\{\s*type:\s*Boolean,\s*default:\s*false\s*\}/.test(barSrc)
    && /canCompact:\s*\{\s*type:\s*Boolean,\s*default:\s*true\s*\}/.test(barSrc),
  'SessionContextBar props 契约：usage/compacting/canCompact 默认值正确'
)
assert(/defineEmits\(\['compact'\]\)/.test(barSrc), 'SessionContextBar defineEmits 声明 compact')
assert(
  /@click="emit\('compact'\)"/.test(barTpl)
    && /:loading="compacting"/.test(barTpl)
    && /:disabled="!canCompact \|\| compacting"/.test(barTpl),
  'SessionContextBar 按钮点击 emit compact，绑定 loading 与只读/压缩中禁用'
)
assert(
  /上下文使用/.test(barTpl) && /压缩上下文/.test(barTpl)
    && /<el-progress/.test(barTpl) && /formatContextTokens/.test(barSrc),
  'SessionContextBar 展示上下文使用文案、el-progress 与压缩上下文按钮'
)

// ===== 3. 抽屉接入断言 =====
const drawerPath = join(here, '../src/components/workbench/SessionConversationDrawer.vue')
const drawerSrc = readFileSync(drawerPath, 'utf-8')
const drawerResult = compileVueSource(drawerSrc, 'SessionConversationDrawer.vue')
const drawerTpl = drawerResult.descriptor.template?.content ?? ''
assert(drawerResult.errors.length === 0, 'SessionConversationDrawer parse + compileScript + compileTemplate 零错误')
assert(
  /import SessionContextBar from '\.\.\/session\/SessionContextBar\.vue'/.test(drawerSrc)
    && /import \{ contextUsageOf \} from '\.\.\/\.\.\/utils\/sessionContext\.js'/.test(drawerSrc),
  '抽屉引入 SessionContextBar 与 contextUsageOf'
)
assert(
  /<SessionContextBar[\s\S]*?:usage="contextUsage"[\s\S]*?:compacting="compacting"[\s\S]*?:can-compact="canSend"[\s\S]*?@compact="onCompact"/.test(drawerTpl),
  '抽屉模板渲染 SessionContextBar：绑 usage/compacting/canSend 并监听 compact'
)
assert(
  drawerTpl.indexOf('<SessionContextBar') !== -1 && drawerTpl.indexOf('<SessionContextBar') < drawerTpl.indexOf('ref="msgsBox"'),
  'SessionContextBar 位于消息流上方'
)
assert(
  /contextUsageOf\(rawRows, sessionModel\.value, modelList\.value\)/.test(drawerSrc),
  '抽屉用 contextUsageOf(rawRows, sessionModel, modelList) 重算上下文用量'
)
assert(
  /async function onCompact\(\)[\s\S]*?if \(!canSend\.value \|\| compacting\.value \|\| !props\.sessionId\) return/.test(drawerSrc)
    && /client\.session\.compact\(\{ sessionID: sid \}\)/.test(drawerSrc),
  'onCompact 首行只读/进行中/缺 sessionId 守卫，调 client.session.compact'
)
assert(
  /client\.model\.list\(\)/.test(drawerSrc) && /sessionModel\.value = info\?\.model \|\| null/.test(drawerSrc),
  '抽屉加载 model.list 取窗口上限并记录 session.get 的 model 回退'
)
assert(
  /contextUsage\.value = \{ used: 0, limit: 0, percent: 0, ratio: 0, exceeded: false, level: 0, model: '' \}/.test(drawerSrc)
    && /compacting\.value = false/.test(drawerSrc.slice(drawerSrc.indexOf('function resetAndLoad'))),
  'resetAndLoad 切换会话时重置上下文用量与压缩状态'
)

console.log(`\nFAIL 条数: ${failCount}，PASS 条数: ${passCount}`)
console.log(process.exitCode ? '存在失败断言' : '会话上下文用量、上下文栏组件与抽屉接入全部断言通过')
