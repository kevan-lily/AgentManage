// 会话消息映射纯函数断言：Node 直跑（无测试框架，与 verify-secret-mask.mjs 同方式）
// 运行方式：node scripts/verify-session-conversation-sfc.mjs（纯 Node，不依赖服务）
// 覆盖：extractMessages 映射规则——text 段收 texts / tool 段收 tools / reasoning 不进 texts / role 取 m.type
//       + 2026-12-17 segments 有序流（text/reasoning/tool 原顺序，tool 保留原段对象字段）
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
import { buildMessageContent, parseTrailingChoices, splitMermaidBlocks, stripChoiceFence } from '../src/utils/sessionMarkdown.js'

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
// 2026-12-17 segments 有序流：text/tool 按 content 原顺序保留
assert(
  Array.isArray(r1[0].segments) && r1[0].segments.length === 3
    && r1[0].segments.map((s) => s.type).join(',') === 'text,tool,text',
  'segments 按 content 原顺序保留 text/tool 段'
)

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
assert(JSON.stringify(r3[0].texts).includes('思考过程') === false, 'reasoning 内容不进 texts（保留在 segments）')

// ===== 用例 4（2026-12-17）：混合顺序 reasoning/text/tool → segments 原序可辨、类型齐全 =====
const ordered = {
  id: 'msg-ordered',
  time: { created: 1700000000500 },
  type: 'assistant',
  content: [
    { type: 'reasoning', text: '先想一下' },
    { type: 'text', text: '正文一' },
    { type: 'tool', id: 'tool-3', name: 'edit', executed: false },
    { type: 'reasoning', text: '再想一下' },
    { type: 'text', text: '正文二' }
  ]
}
const r4 = extractMessages([ordered])
assert(
  Array.isArray(r4[0].segments)
    && r4[0].segments.map((s) => s.type).join(',') === 'reasoning,text,tool,reasoning,text',
  'segments 按原顺序保留 reasoning/text/tool 混合段'
)
assert(
  r4[0].segments[0].text === '先想一下' && r4[0].segments[3].text === '再想一下',
  'segments 的 reasoning 段保留思考文本'
)
assert(
  r4[0].segments[2].type === 'tool' && r4[0].segments[2].id === 'tool-3'
    && r4[0].segments[2].name === 'edit' && r4[0].segments[2].executed === false,
  'segments 的 tool 段保留原对象字段（id/name/executed）且 type 可辨'
)
assert(
  r4[0].texts.join('|') === '正文一|正文二' && r4[0].tools.length === 1,
  'segments 新增后 texts/tools 兼容口径不变'
)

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

// 契约 2（2026-12-16 修正）：续聊走 client.session.prompt，且不再传 agents。
// SessionPromptInput.agents 是「agent 附件」语义（把该 agent 当上下文），不决定执行者；
// 只传它会让会话 agent 落成 null、服务端用默认 build 跑（实测会话 ses_d83249f2... 就是如此）
assert(
  /client\.session\.prompt\(/.test(drawerSrc) && !/agents:\s*\[\{\s*name/.test(drawerSrc),
  '抽屉续聊走 session.prompt 且不传 agents（附件语义不决定执行者）'
)

// 契约 2b（2026-12-17 只读门禁）：执行者由会话自身 agent 决定，打开抽屉时读 session.get：
// 仅当 info.agent 为空时 switchAgent 到 CTO_AGENT_ID；非空非 CTO 只读不切；不再按 leaderAgentId/leaderName 切人。
// props leaderAgentId/leaderName 契约保留（SEC-BASE-007）
assert(
  /leaderAgentId:\s*\{\s*type:\s*String/.test(drawerSrc) && /leaderName:\s*\{\s*type:\s*String/.test(drawerSrc),
  '抽屉 props leaderAgentId / leaderName 契约保留'
)
assert(
  /session\.get\(\{\s*sessionID/.test(drawerSrc) && !/props\.leaderAgentId \|\| props\.leaderName/.test(drawerSrc),
  '抽屉打开时读回会话 agent，不再按 leaderAgentId/leaderName 切执行者'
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

// 契约 13（终审修复）：TaskCardEditor 绑定 @session-activity，且 handler emit save 时带完整 sessions
// 合并列表（sessions 是「显式传入才覆盖」语义，只传单条会清掉其余记录）。
// 2026-12-16 三轮返工：会话区随完整编辑表单从 TaskCard 迁入 TaskCardEditor（摘要卡 + 抽屉拆分），
// 断言宿主随之更换（SessionConversationDrawer 组件本体始终不改）
const taskCardFullPath = join(here, '../src/components/workbench/TaskCardEditor.vue')
let taskCardSrc = ''
try {
  taskCardSrc = readFileSync(taskCardFullPath, 'utf-8')
} catch {
  console.error('TaskCardEditor.vue 读取失败（终审断言契约 13 无法执行）')
  process.exitCode = 1
}
const activityHandler = (taskCardSrc.match(/function onSessionActivity\([^)]*\) \{[\s\S]*?\n\}/) || [''])[0]
assert(
  taskCardSrc.includes('@session-activity=')
    && activityHandler.includes("emit('save'")
    && activityHandler.includes('buildInput({ sessions')
    && /\[\.\.\.\(props\.card\.sessions \|\| \[\]\)\]/.test(activityHandler),
  'TaskCardEditor 绑定 @session-activity，handler emit save 带完整 sessions 合并列表'
)

// 契约 14（2026-12-16 用户反馈修复）：首次挂载即拉取消息。
// TaskCard 用 v-if="conversationSession" 懒挂载抽屉，组件创建时 modelValue 已为 true、
// sessionId 已定值，非 immediate 的 watch 不会回调 → 首次打开一直显示「暂无消息」。
// 断言：watch 第三参数含 immediate: true，且 TaskCard 侧确实是 v-if 懒挂载（条件成立才需要 immediate）。
const watchBlock = (drawerSrc.match(/watch\(\s*\(\) => \[props\.modelValue, props\.sessionId\][\s\S]{0,600}?immediate:\s*true/) || [''])[0]
assert(
  watchBlock !== '',
  '抽屉消息 watch 带 immediate: true（首次挂载即拉取）'
)
assert(
  taskCardSrc.includes('v-if="conversationSession"') && taskCardSrc.includes('<SessionConversationDrawer'),
  'TaskCardEditor 以 v-if="conversationSession" 懒挂载抽屉（与 immediate 修复互为前提）'
)

// 契约 16（2026-12-16 真根因修复）：prop 名必须与模板 kebab 绑定驼峰化后的名字一致。
// TaskCard 用 :session-id 绑定，Vue 把 "session-id" 驼峰化成 "sessionId" 再匹配声明；
// 声明写成 sessionID 时比较大小写不等，值静默落进 attrs，props.sessionId 恒为空串，
// loadMessages / onSend 首行守卫直接 return → 抽屉永远「暂无消息」且发送按钮无反应。
// 断言：抽屉 prop 声明为 sessionId、代码里不出现 props.sessionID；TaskCard 绑定仍为 :session-id。
assert(
  /sessionId:\s*\{\s*type:\s*String/.test(drawerSrc) && !/props\.sessionID/.test(drawerSrc),
  '抽屉 prop 声明为 sessionId（小写 d），代码不出现 props.sessionID'
)
assert(
  taskCardSrc.includes(':session-id="conversationSession.sessionID"'),
  'TaskCardEditor 用 :session-id 绑定（与 prop 名 sessionId 驼峰对齐）'
)

// 契约 15（2026-12-16 用户拍板）：抽屉过滤空气泡——idle/system 这类既无正文也无工具段的消息
// 会渲染成只有角色名和时间的空块；只过滤抽屉，公共 extractMessages 与项目页对话框不动
assert(
  /extractMessages\(rows\)\s*\.filter\(\s*\(m\) => m\.segments\.length > 0\s*\)/.test(drawerSrc),
  '抽屉过滤空气泡按 m.segments.length > 0（只有 reasoning 或只有 tool 的消息也显示）'
)

// 契约 17（2026-12-16 用户反馈修复）：抽屉 body 的 flex 布局必须写在非 scoped 块里。
// scoped 的 :deep(.el-drawer__body) 编译成 [data-v-xxx] .el-drawer__body，而 el-drawer 的抽屉容器
// 实测不带本组件 scope id，选择器匹配不上 → body 仍是 display:block + overflow:auto，
// 消息流被内容撑到 1.8 万像素高，输入框被顶出视口点不到（用户「没办法发送消息」）。
// 断言：存在 .conv-drawer .el-drawer__body 的非 scoped 规则、模板带 class="conv-drawer"、
// 且不再出现 :deep(.el-drawer__body)。
const globalStyleBlock = (drawerSrc.match(/<style>\n([\s\S]*?)<\/style>/) || ['', ''])[1]
assert(
  /\.conv-drawer \.el-drawer__body\s*\{[^}]*display:\s*flex[^}]*flex-direction:\s*column/.test(globalStyleBlock),
  '抽屉 body flex 布局写在非 scoped 的 .conv-drawer 规则里'
)
assert(
  drawerSrc.includes('class="conv-drawer"') && !/:deep\(\.el-drawer__body\)/.test(drawerSrc),
  '模板带 class="conv-drawer"，且不再用匹配不上的 :deep(.el-drawer__body)'
)

// 契约 18（2026-12-16 用户要求）：会话抽屉每 10 秒自动刷新。
// 断言：周期常量 10000、setInterval 用它、增量刷新只拉最新 30 条（order desc）、卸载时清定时器
assert(
  /AUTO_REFRESH_MS\s*=\s*10000/.test(drawerSrc) && /setInterval\(refreshLatest,\s*AUTO_REFRESH_MS\)/.test(drawerSrc),
  '抽屉每 10 秒自动刷新（AUTO_REFRESH_MS = 10000 + setInterval）'
)
assert(
  /limit:\s*RECENT_LIMIT,\s*order:\s*'desc'/.test(drawerSrc) && /RECENT_LIMIT\s*=\s*'30'/.test(drawerSrc),
  '自动刷新只拉最新 30 条增量（order desc）'
)
assert(
  /function stopAutoRefresh\(\)/.test(drawerSrc) && /onBeforeUnmount\(stopAutoRefresh\)/.test(drawerSrc),
  '抽屉卸载时清理定时器（stopAutoRefresh + onBeforeUnmount）'
)

// 契约 19（2026-12-17 推翻 12-16 屏蔽要求）：工具调用逐行展示名称与执行状态，不再只留一行统计
assert(
  !/次工具调用/.test(drawerSrc) && /class="seg-tool"/.test(drawerSrc),
  '工具调用逐行渲染 .seg-tool，删除「共 N 次工具调用」灰字统计'
)

// 契约 20（2026-12-16 用户要求）：抽屉面积加大且可全屏。
// 断言：默认宽度 76%、全屏切 100%、模板按钮触发 toggleFullscreen
assert(
  /fullscreen\.value \? '100%' : '76%'/.test(drawerSrc) && /function toggleFullscreen\(\)/.test(drawerSrc),
  '抽屉默认 76% 宽、支持一键全屏（100%）'
)

// 契约 21（2026-12-16 用户要求）：助手给出的选项可点击确认。
// 断言：引用 buildMessageContent 解析选项、模板渲染 choice-btn 按钮、点击走 onPickOption，
// 且历史选项按「最后一条用户消息下标」置灰（canPick）
assert(
  /import\s*\{[^}]*buildMessageContent[^}]*\}\s*from\s*['"][^'"]*sessionMarkdown\.js['"]/.test(drawerSrc),
  '抽屉 import buildMessageContent（markdown / 流程图 / 选项解析复用）'
)
assert(
  /class="choice-btn"/.test(drawerSrc) && /function onPickOption\(option\)/.test(drawerSrc) && /canPick\(mi\)/.test(drawerSrc),
  '助手选项渲染成可点按钮，点击走 onPickOption，历史选项置灰'
)
assert(
  /function canPick\(index\)[\s\S]{0,200}index > lastUserIndex\.value/.test(drawerSrc),
  'canPick 只放行最后一条用户消息之后的选项'
)

// 契约 22（2026-12-16 用户要求）：会话窗口支持上传附件。
// 断言：选文件/拖入/粘贴三入口、data URL 读取、随 session.prompt 的 files 发送（source inline）、
// 前端拦 10MB 上限（服务端 20MB，留出 base64 膨胀余量）
assert(
  /files\.length > 0 \? \{ files \}/.test(drawerSrc) && /source: \{ type: 'inline' \}/.test(drawerSrc),
  '附件随 session.prompt 的 files 字段发送（source: inline）'
)
assert(
  /function onFilesPicked\(/.test(drawerSrc) && /function onDrop\(/.test(drawerSrc) && /function onPaste\(/.test(drawerSrc),
  '附件支持选文件 / 拖入 / 粘贴三入口'
)
assert(
  /MAX_FILE_BYTES = 10 \* 1024 \* 1024/.test(drawerSrc) && /function readAsDataUrl\(/.test(drawerSrc),
  '附件前端拦 10MB 上限并读成 data URL'
)

// 契约 23（2026-12-16 用户要求）：助手正文按 markdown 渲染并支持流程图。
// 断言：mermaid 懒加载动态 import、正文按段渲染（mermaid 段单独画，其余走 v-html）、
// 渲染失败降级成原始代码块（不吞内容）
assert(
  /import\('mermaid'\)/.test(drawerSrc) && /mermaid\.initialize\(\{ startOnLoad: false/.test(drawerSrc),
  '流程图库 mermaid 懒加载（动态 import + startOnLoad false）'
)
assert(
  /seg\.type === 'mermaid'/.test(drawerSrc) && /v-html="seg\.html"/.test(drawerSrc),
  '正文按段渲染：mermaid 段单独画、其余段走 v-html'
)
assert(
  /class="mermaid-fallback"/.test(drawerSrc),
  '流程图渲染失败降级成原始代码块'
)

// ===== 会话渲染工具纯函数断言（sessionMarkdown.js）=====
// 选项块（JSON）：围栏内容解析成问题 + 选项，正文里不再残留围栏原文
const jsonChoice = buildMessageContent([
  '## 选一个方向',
  '',
  '```options',
  JSON.stringify({ question: '选一个方向', options: [{ label: 'A 方案' }, { label: 'B 方案', description: '更省事', recommended: true }] }),
  '```'
].join('\n'))
assert(
  jsonChoice.choices && jsonChoice.choices.options.length === 2 && jsonChoice.choices.options[1].description === '更省事',
  '选项块（JSON）：解析出 2 个选项与说明'
)
assert(jsonChoice.choices.options[1].recommended === true, '选项块（JSON）：recommended 透传')
assert(!jsonChoice.segments.some((s) => s.html.includes('```options')), '选项块（JSON）：围栏原文不进正文')

// 选项块（行格式）：`标签 | 说明`
const lineChoice = stripChoiceFence('前情\n```choices\n方案一 | 快\n方案二\n```')
assert(
  lineChoice.choices && lineChoice.choices.options.length === 2 && lineChoice.choices.options[0].description === '快',
  '选项块（行格式）：`标签 | 说明` 解析成选项'
)

// 兜底解析：消息结尾短列表 → 选项；问题取列表上方那行
const trailing = parseTrailingChoices('你更想先做哪块？\n\n1. 抽屉改造\n2. 任务卡折叠\n3. 两件都做')
assert(
  trailing && trailing.options.length === 3 && trailing.question.startsWith('你更想先做哪块'),
  '兜底解析：结尾 3 项短列表解析成选项，问题取上方一行'
)

// 兜底解析的反例：正文清单（条目过长 / 后面还有正文）不得变成按钮
assert(parseTrailingChoices('改动四条：\n1. 把抽屉宽度从 620px 改成 76% 并支持一键全屏展示按钮\n2. 加自动刷新') === null, '兜底解析：超长正文条目不算选项')
assert(parseTrailingChoices('1. 甲\n2. 乙\n\n后面还有一段正文') === null, '兜底解析：列表后还有正文不算选项')
assert(parseTrailingChoices('只有一项\n1. 甲') === null, '兜底解析：少于 2 项不算选项')

// 流程图切分：```mermaid 段单独摘出，其余按 markdown 渲染
const segs = splitMermaidBlocks('说明文字\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n结尾')
assert(
  segs.length === 3 && segs[1].type === 'mermaid' && segs[1].code.includes('flowchart LR'),
  '流程图切分：mermaid 段摘出，前后文字各成 html 段'
)
assert(segs[0].html.includes('<p>') && segs[2].html.includes('结尾'), '流程图切分：文字段按 markdown 渲染')

// ===== 2026-12-17 只读门禁 + segments 有序渲染（Task B3）=====
// 只读门禁：CTO_AGENT_ID / sessionAgent / canSend；alignSessionAgent 仅在 info.agent 为空时切首席技术官
assert(
  /const CTO_AGENT_ID = 'lizhengkai_skill'/.test(drawerSrc),
  '抽屉常量 CTO_AGENT_ID = lizhengkai_skill'
)
assert(
  /const sessionAgent = ref\(''\)/.test(drawerSrc) && /const canSend = computed\(\(\) => sessionAgent\.value === CTO_AGENT_ID\)/.test(drawerSrc),
  'sessionAgent 初始空串（保守只读）+ canSend 判定等于 CTO_AGENT_ID'
)
const alignBody = (drawerSrc.match(/async function alignSessionAgent\(\) \{[\s\S]*?\n\}/) || [''])[0]
assert(
  alignBody.includes('client.session.get(')
    && /sessionAgent\.value = info\?\.agent \|\| ''/.test(alignBody),
  'alignSessionAgent 从 session.get 记录 sessionAgent（info.agent || 空串）'
)
assert(
  /if \(!info\?\.agent\)/.test(alignBody)
    && /switchAgent\(\{\s*sessionID: props\.sessionId,\s*agent: CTO_AGENT_ID\s*\}\)/.test(alignBody)
    && /sessionAgent\.value = CTO_AGENT_ID/.test(alignBody),
  'alignSessionAgent 仅 info.agent 为空时 switchAgent 到 CTO_AGENT_ID 并置可发送'
)
assert(
  !/leaderAgentId|leaderName/.test(alignBody) && /console\.warn/.test(alignBody),
  'alignSessionAgent 不再按队长切人；失败只 warn 保持空串只读'
)
const resetBody = (drawerSrc.match(/function resetAndLoad\(\) \{[\s\S]*?\n\}/) || [''])[0]
assert(
  /sessionAgent\.value = ''/.test(resetBody),
  'resetAndLoad 重置 sessionAgent 为空串（切会话保守只读）'
)
assert(
  /<template v-if="canSend" #footer>/.test(drawerSrc),
  '模板 #footer 输入区 v-if="canSend"（只读会话不渲染输入区）'
)
assert(
  /v-if="canSend && m\.choices && m\.choices\.options\.length > 0"[\s\S]{0,60}class="msg-choices"/.test(drawerSrc),
  '模板 .msg-choices 选项区 v-if="canSend"（只读会话隐藏可点选项）'
)
assert(
  /<el-tag v-if="!canSend"[^>]*>只读<\/el-tag>/.test(drawerSrc),
  '头部只读时显示「只读」el-tag 标记'
)
const onSendGuard = (drawerSrc.match(/async function onSend\(\) \{\s*\n([^\n]*)/) || ['', ''])[1]
const onPickGuard = (drawerSrc.match(/function onPickOption\([^)]*\) \{\s*\n([^\n]*)/) || ['', ''])[1]
assert(
  /if \(!canSend\.value\) return/.test(onSendGuard),
  'onSend 首行 canSend 守卫（防御性双保险）'
)
assert(
  /if \(!canSend\.value\) return/.test(onPickGuard),
  'onPickOption 首行 canSend 守卫（只读会话点选项也不发送）'
)

// segments 有序渲染：reasoning 思考块默认展开 + tool 行（未执行红字）+ text 走既有分段渲染
const drawerTpl = drawerDescriptor.template?.content ?? ''
assert(
  /v-for="\(step, fi\) in m\.flow"/.test(drawerTpl) && /step\.kind === 'reasoning'/.test(drawerTpl)
    && /step\.kind === 'tool'/.test(drawerTpl),
  '模板按 m.flow（segments 有序流）渲染 reasoning / tool / text 三类步骤'
)
assert(
  /<details[^>]*class="seg-reasoning"[^>]*\bopen\b/.test(drawerTpl) && /💭 思考过程/.test(drawerTpl),
  '思考过程渲染为 .seg-reasoning details 默认展开（💭 思考过程）'
)
assert(
  /class="seg-tool"/.test(drawerTpl) && /🔧 /.test(drawerTpl) && /未执行/.test(drawerTpl),
  '工具调用渲染为 .seg-tool 行（🔧 名称 + 未执行红字）'
)
const rebuildBody = (drawerSrc.match(/function rebuildMessages\(\) \{[\s\S]*?\n\}/) || [''])[0]
assert(
  rebuildBody.includes('m.segments') && /kind:\s*'reasoning'/.test(rebuildBody) && /kind:\s*'tool'/.test(rebuildBody)
    && /buildMessageContent\(seg\.text\)/.test(rebuildBody),
  'rebuildMessages 遍历 m.segments 生成 flow（reasoning/tool/text 分段渲染）'
)
assert(
  /buildMessageContent\(m\.texts\.join\('\\n\\n'\)\)/.test(rebuildBody),
  'choices 仍按整条 text 段 join 的 buildMessageContent 解析（口径不变）'
)
const segStyle = (drawerSrc.match(/\.seg-reasoning \{[\s\S]*?\n\}/) || [''])[0]
assert(
  /background:\s*#f8fafc/.test(segStyle) && /border-left:\s*2px solid #cbd5e1/.test(segStyle),
  '.seg-reasoning 样式：浅灰底 #f8fafc + 左 2px 竖线 #cbd5e1'
)
assert(
  /\.seg-reasoning-body \{[\s\S]*?white-space:\s*pre-wrap/.test(drawerSrc),
  '.seg-reasoning-body white-space: pre-wrap 保留换行'
)
assert(
  /\.seg-tool \{[\s\S]*?font-family:[^;]*monospace/.test(drawerSrc) && /\.seg-tool-une \{[\s\S]*?color:\s*#dc2626/.test(drawerSrc),
  '.seg-tool 等宽字体 + .seg-tool-une 未执行红字 #dc2626'
)
assert(
  /@media \(prefers-color-scheme: dark\)/.test(drawerSrc),
  'seg 新增样式补齐 prefers-color-scheme: dark 深色段'
)

// ===== 2026-12-17 SessionMessagesDialog 同步 segments 渲染（Task B4）=====
const dialogPath = join(here, '../src/components/project/SessionMessagesDialog.vue')
let dialogSrc = ''
try {
  dialogSrc = readFileSync(dialogPath, 'utf-8')
} catch {
  assert(false, 'SessionMessagesDialog.vue 文件不存在')
}
if (dialogSrc) {
  const dialogDescriptor = parse(dialogSrc, { filename: 'SessionMessagesDialog.vue' }).descriptor
  const dialogErrors = []
  try {
    compileScript(dialogDescriptor, { id: 'SessionMessagesDialog.vue' })
  } catch (e) {
    dialogErrors.push(e)
  }
  if (dialogDescriptor.template) {
    const dt = compileTemplate({ id: 'SessionMessagesDialog.vue', filename: 'SessionMessagesDialog.vue', source: dialogDescriptor.template.content })
    for (const err of dt.errors || []) dialogErrors.push(err)
  }
  assert(dialogErrors.length === 0, '对话框 parse + compileScript + compileTemplate 零错误')

  const dialogTpl = dialogDescriptor.template?.content ?? ''
  assert(
    /v-for="\(seg, si\) in m\.segments"/.test(dialogTpl)
      && /seg\.type === 'reasoning'/.test(dialogTpl) && /seg\.type === 'tool'/.test(dialogTpl),
    '对话框模板按 m.segments 原顺序渲染 reasoning / tool / text'
  )
  assert(
    /<details[^>]*class="seg-reasoning"[^>]*\bopen\b/.test(dialogTpl) && /💭 思考过程/.test(dialogTpl),
    '对话框思考过程渲染为 .seg-reasoning details 默认展开'
  )
  assert(
    /class="seg-tool"/.test(dialogTpl) && /🔧 /.test(dialogTpl) && /未执行/.test(dialogTpl),
    '对话框工具调用渲染为 .seg-tool 行（🔧 名称 + 未执行）'
  )
  assert(
    /<div v-else class="msg-text">\{\{ seg\.text \}\}<\/div>/.test(dialogTpl),
    '对话框 text 段走 .msg-text 纯文本插值渲染'
  )
  assert(
    !/toolsOpen|tools-toggle|tools-list/.test(dialogSrc) && !/v-html/.test(dialogSrc),
    '对话框删除 toolsOpen 折叠逻辑与旧样式，且无 v-html'
  )
  assert(
    /\.seg-reasoning \{[\s\S]*?background:\s*#f8fafc/.test(dialogSrc)
      && /\.seg-reasoning \{[\s\S]*?border-left:\s*2px solid #cbd5e1/.test(dialogSrc)
      && /\.seg-tool \{[\s\S]*?font-family:[^;]*monospace/.test(dialogSrc)
      && /\.seg-tool-une \{[\s\S]*?color:\s*#dc2626/.test(dialogSrc),
    '对话框补齐 .seg-reasoning / .seg-tool / .seg-tool-une 样式'
  )
  assert(
    /@media \(prefers-color-scheme: dark\)/.test(dialogSrc),
    '对话框 seg 样式补齐 prefers-color-scheme: dark 深色段'
  )
  assert(
    /modelValue:\s*\{\s*type:\s*Boolean,\s*default:\s*false\s*\}/.test(dialogSrc)
      && /sessionId:\s*\{\s*type:\s*String,\s*default:\s*''\s*\}/.test(dialogSrc)
      && /title:\s*\{\s*type:\s*String,\s*default:\s*''\s*\}/.test(dialogSrc),
    '对话框 props 契约保留（modelValue Boolean default false / sessionId / title）'
  )
}

console.log(`\nFAIL 条数: ${failCount}，PASS 条数: ${passCount}`)
console.log(process.exitCode ? '存在失败断言' : 'extractMessages 与会话抽屉全部断言通过')
