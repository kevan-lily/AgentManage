// 会话消息流与文档清单纯函数断言：Node 直跑（无测试框架，与 verify-session-conversation-sfc.mjs 同方式）
// 运行方式：node scripts/verify-session-flow.mjs（纯 Node，不依赖服务）
// 覆盖：extractMessages 保留 snapshot；选项解析 multiple 标记（围栏 multiple/multi 与 JSON multiple: true）；
//       无标记默认单选；buildChoiceReply 拼接与空值处理；buildMessageFlow 的 reasoning/tool/text 顺序；
//       isMessageVisible 隐藏开启/关闭时的可见性；collectSessionDocs 的 snapshot 优先、工具兜底、
//       三种 input 键名、非 md 过滤、路径规范化与相对/绝对转换、重复路径去重。
import { extractMessages } from '../src/utils/sessionmessage.js'
import {
  buildChoiceReply,
  buildMessageContent,
  buildMessageFlow,
  isMessageVisible,
  parseTrailingChoices,
  stripChoiceFence
} from '../src/utils/sessionMarkdown.js'
import { collectSessionDocs } from '../src/utils/sessionDocs.js'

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

// ===== 用例 1：extractMessages 保留 snapshot =====
const snap = { files: ['docs/a.md'] }
const withSnap = extractMessages([
  { id: 'm1', time: { created: 1 }, type: 'assistant', content: [{ type: 'text', text: '完成' }], snapshot: snap }
])
assert(withSnap[0].snapshot === snap, 'extractMessages 带 snapshot 时返回同引用')
const noSnap = extractMessages([
  { id: 'm2', time: { created: 2 }, type: 'user', content: [{ type: 'text', text: '继续' }] }
])
assert(noSnap[0].snapshot === null, 'extractMessages 不带 snapshot 时返回 null')

// ===== 用例 2：选项多选标记识别 =====
assert(
  (() => {
    const c = buildMessageContent('```options multiple\n方案 A\n方案 B\n```')
    return c.choices && c.choices.multiple === true && c.choices.options.length === 2
  })(),
  '围栏 options multiple 识别为多选'
)
assert(
  (() => {
    const c = buildMessageContent('```choices multi\n方案 A\n方案 B\n```')
    return c.choices && c.choices.multiple === true
  })(),
  '围栏 choices multi 识别为多选'
)
assert(
  (() => {
    const c = buildMessageContent('```options\n{"question":"选哪些","multiple":true,"options":["A","B"]}\n```')
    return c.choices && c.choices.multiple === true && c.choices.options.length === 2
  })(),
  'JSON 对象 multiple: true 识别为多选'
)
assert(
  (() => {
    const c = buildMessageContent('```options\n```')
    return c.choices === null
  })(),
  '空围栏不产出选项'
)
assert(
  (() => {
    const c = buildMessageContent('```options\n- 方案 A\n- 方案 B\n```')
    return c.choices && c.choices.multiple === false
  })(),
  '普通 options 围栏默认单选（multiple 为 false）'
)
assert(
  (() => {
    const c = buildMessageContent('```choices\n{"question":"选一个","options":["A","B"]}\n```')
    return c.choices && c.choices.multiple === false
  })(),
  'JSON 未写 multiple 时默认单选'
)
const trailing = parseTrailingChoices('你更想先做哪个？\n\n1. 抽屉\n2. 任务卡')
assert(
  trailing && trailing.multiple === false && trailing.options.length === 2,
  '兜底结尾列表保持单选（multiple 固定 false）'
)
const stripped = stripChoiceFence('前情\n```options multiple\n方案一 | 说明\n方案二\n```')
assert(
  stripped.choices.multiple === true && stripped.choices.options[0].description === '说明'
    && stripped.text.includes('前情') && !stripped.text.includes('```options'),
  'stripChoiceFence 支持 multiple 标记并清洗正文'
)

// ===== 用例 3：buildChoiceReply 拼接 =====
const options = [
  { label: 'A 方案', value: 'a' },
  { label: 'B 方案', value: 'b' }
]
assert(buildChoiceReply(null, options) === 'a、b', 'buildChoiceReply 按顺序用「、」拼接 value')
assert(
  buildChoiceReply(null, [{ label: '方案 A' }, { label: '方案 B' }]) === '方案 A、方案 B',
  'buildChoiceReply 无 value 时回退 label'
)
assert(buildChoiceReply(null, []) === '', 'buildChoiceReply 空数组返回空串')
assert(
  buildChoiceReply(null, [{ label: 'A', value: ' a ' }, { label: '', value: '   ' }, null]) === 'a',
  'buildChoiceReply 修剪并忽略空值'
)

// ===== 用例 4：buildMessageFlow 生成 reasoning/tool/text 顺序 =====
const rawMsg = extractMessages([
  {
    id: 'flow-1',
    time: { created: 100 },
    type: 'assistant',
    content: [
      { type: 'reasoning', text: '先思考' },
      { type: 'text', text: '第一段' },
      { type: 'tool', id: 't1', name: 'read', executed: false },
      { type: 'text', text: '第二段' }
    ]
  }
])[0]
const flowMsg = buildMessageFlow(rawMsg)
assert(
  flowMsg.flow.map((s) => s.kind).join(',') === 'reasoning,text,tool,text',
  'buildMessageFlow 按 segments 原顺序生成 reasoning/text/tool'
)
assert(flowMsg.flow[0].text === '先思考', 'flow reasoning 步骤保留文本')
assert(
  flowMsg.flow[2].name === 'read' && flowMsg.flow[2].executed === false,
  'flow tool 步骤保留名称与 executed 状态'
)
assert(
  flowMsg.flow[1].kind === 'text' && flowMsg.flow[1].parts[0].type === 'html',
  'flow text 步骤含 buildMessageContent 分段结果'
)
const userFlow = buildMessageFlow(extractMessages([
  { id: 'flow-2', time: { created: 101 }, type: 'user', content: [{ type: 'text', text: '```options\nA\nB\n```' }] }
])[0])
assert(userFlow.choices === null, '用户消息 choices 恒为 null')
const assistantChoiceMsg = buildMessageFlow(extractMessages([
  {
    id: 'flow-3',
    time: { created: 102 },
    type: 'assistant',
    content: [{ type: 'text', text: '请选\n```options multiple\nA\nB\n```' }]
  }
])[0])
assert(
  assistantChoiceMsg.choices && assistantChoiceMsg.choices.multiple === true
    && assistantChoiceMsg.choices.options.length === 2,
  '助手消息 choices 按整条文本解析（含多选标记）'
)

// ===== 用例 5：isMessageVisible 隐藏逻辑 =====
const pureReasoning = extractMessages([
  { id: 'v1', time: { created: 1 }, type: 'assistant', content: [{ type: 'reasoning', text: '只有思考' }] }
])[0]
const pureTool = extractMessages([
  { id: 'v2', time: { created: 2 }, type: 'assistant', content: [{ type: 'tool', id: 't', name: 'read', executed: true }] }
])[0]
const withText = extractMessages([
  {
    id: 'v3',
    time: { created: 3 },
    type: 'assistant',
    content: [{ type: 'reasoning', text: '想' }, { type: 'text', text: '正文' }]
  }
])[0]
const optionsOnly = extractMessages([
  { id: 'v4', time: { created: 4 }, type: 'assistant', content: [{ type: 'text', text: '```options\nA\nB\n```' }] }
])[0]
assert(isMessageVisible(pureReasoning, true) === false, 'hideNoise 开启时纯 reasoning 消息不可见')
assert(isMessageVisible(pureTool, true) === false, 'hideNoise 开启时纯 tool 消息不可见')
assert(isMessageVisible(withText, true) === true, 'hideNoise 开启时含 text 段消息可见')
assert(isMessageVisible(optionsOnly, true) === true, 'hideNoise 开启时仅含选项围栏（text 段）消息仍可见')
assert(isMessageVisible(pureReasoning, false) === true, 'hideNoise 关闭时纯 reasoning 消息可见')
assert(isMessageVisible({ segments: [] }, false) === false, 'hideNoise 关闭时无任何段的消息不可见')

// ===== 用例 6：collectSessionDocs =====
// 6.1 snapshot.files 优先，空数组不回退工具
const docsSnap = collectSessionDocs(
  [
    {
      role: 'assistant',
      snapshot: { files: ['docs/spec.MD', 'src/index.js'] },
      tools: [{ name: 'write', state: { input: { filePath: 'should/ignore.md' } } }]
    }
  ],
  '/repo'
)
assert(
  docsSnap.length === 1 && docsSnap[0].path === 'docs/spec.MD' && docsSnap[0].absPath === '/repo/docs/spec.MD',
  'snapshot.files 优先；非 md 过滤；相对路径拼目录'
)
const docsEmptySnap = collectSessionDocs(
  [
    {
      role: 'assistant',
      snapshot: { files: [] },
      tools: [{ name: 'write', state: { input: { filePath: 'docs/ignore.md' } } }]
    }
  ],
  '/repo'
)
assert(docsEmptySnap.length === 0, 'snapshot.files 为空数组时不回退工具提取')

// 6.2 snapshot 缺失时写类工具兜底，read 工具不计，三种 input 键名
const docsTools = collectSessionDocs(
  [
    {
      role: 'assistant',
      snapshot: null,
      tools: [
        { name: 'write', state: { input: { filePath: 'docs/a.md' } } },
        { name: 'EDIT', state: { input: { file_path: './docs/b.MD' } } },
        { name: 'patch', state: { input: { path: 'C:\\work\\c.md' } } },
        { name: 'read', state: { input: { filePath: 'docs/read.md' } } },
        { name: 'write', state: { input: { filePath: 'docs/not-md.txt' } } }
      ]
    }
  ],
  '/repo/'
)
assert(
  docsTools.map((d) => d.path).join(',') === 'docs/a.md,docs/b.MD,C:/work/c.md',
  '工具兜底提取三种 input 键名、大小写不敏感写工具、read 与非 md 不计'
)
assert(
  docsTools[1].absPath === '/repo/docs/b.MD' && docsTools[0].absPath === '/repo/docs/a.md',
  '相对路径去掉开头 ./ 后与目录拼接出 absPath'
)
assert(
  docsTools[2].absPath === 'C:/work/c.md',
  '目录外绝对路径 path 与 absPath 保持原值（反斜杠转 /）'
)

// 6.3 会话目录内绝对路径转相对展示
const docsAbs = collectSessionDocs(
  [
    {
      role: 'assistant',
      snapshot: { files: ['/repo/docs/guide.md', '/other/note.md'] }
    }
  ],
  '/repo'
)
assert(
  docsAbs.length === 2
    && docsAbs[0].path === 'docs/guide.md' && docsAbs[0].absPath === '/repo/docs/guide.md'
    && docsAbs[1].path === '/other/note.md' && docsAbs[1].absPath === '/other/note.md',
  '绝对路径在会话目录内转相对展示，目录外原样保留'
)

// 6.4 去重保持首次出现顺序、label 为末段文件名；非助手消息忽略
const docsDedup = collectSessionDocs(
  [
    { role: 'user', snapshot: { files: ['docs/user.md'] } },
    { role: 'assistant', snapshot: { files: ['docs/first.md', 'docs/second.md'] } },
    { role: 'assistant', snapshot: { files: ['docs/second.md', 'docs/third.md'] } }
  ],
  '/repo'
)
assert(
  docsDedup.map((d) => d.path).join(',') === 'docs/first.md,docs/second.md,docs/third.md',
  '重复路径只出现一次并保持首次出现顺序（用户消息不计入）'
)
assert(
  docsDedup[0].label === 'first.md' && docsDedup[1].label === 'second.md',
  'label 为路径末段文件名'
)

// 6.5 directory 为空时相对路径 absPath 保持原路径
const docsNoDir = collectSessionDocs(
  [{ role: 'assistant', snapshot: { files: ['notes/todo.md'] } }],
  ''
)
assert(
  docsNoDir.length === 1 && docsNoDir[0].path === 'notes/todo.md' && docsNoDir[0].absPath === 'notes/todo.md',
  'directory 为空时 absPath 等于原相对路径'
)

console.log(`\nFAIL 条数: ${failCount}，PASS 条数: ${passCount}`)
console.log(process.exitCode ? '存在失败断言' : '会话消息流与文档清单全部断言通过')
