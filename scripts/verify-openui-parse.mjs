// openui-lang 解析纯函数断言：Node 直跑（无测试框架，与 verify-session-conversation-sfc.mjs 同方式）
// 运行方式：node scripts/verify-openui-parse.mjs（纯 Node，不依赖服务）
// 覆盖：parseOpenuiProgram——用户真实样例（三分支 Cards + Badge + Text）解析出 3 个 Card 子节点、
//       含转义引号（\\" 与 \\n）与 \\uXXXX 的字符串解析、注释行 / 行尾分号 / 尾逗号容忍、
//       根约定（首句必须 root = Stack）校验、语法坏（缺括号 / 引号未闭合 / 裸变量引用 / ==）返回 null、
//       入参非字符串与空串返回 null、isOpenuiNode 判定；
//       分段切分回归——mermaid 与 openui-lang 并存互不影响、失败段 tree 为 null 且 code 保留原文、
//       围栏语言名大小写不敏感并容忍语言名后空白；会话内容组合（buildMessageContent）openui 段带解析结果
import { buildMessageContent, isOpenuiNode, parseOpenuiProgram, splitMermaidBlocks } from '../src/utils/sessionMarkdown.js'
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
// ===== 用例 1：用户真实样例（三分支 Cards + Badge + Text）→ Stack 下 3 个 Card 子节点 =====
const sample = [
  '// 方向选择预览：三个分支卡片',
  'root = Stack([',
  '  Card("方向 A：先改抽屉", [',
  '    Text("第一段说明，含 **加粗** 与普通文字。"),',
  '    Row([',
  '      Badge("推荐", "success"),',
  '      Badge("工作量大", "warning"),',
  '    ]),',
  '  ]),',
  '  Card("方向 B：只改任务卡", [',
  '    Text("说明 B。"),',
  '    Badge("低风险", "info"),',
  '  ]),',
  '  Card("方向 C：两处都动", [',
  '    Text("说明 C。"),',
  '    Badge("待评估", "error"),',
  '  ]),',
  '])'
].join('\n')
const tree = parseOpenuiProgram(sample)
assert(isOpenuiNode(tree), '真实样例解析出组件节点（isOpenuiNode 判定为节点）')
assert(tree?.component === 'Stack', '根约定：根组件为 Stack')
assert(tree?.children.length === 3, '真实样例解析出 3 个 Card 子节点')
assert(tree?.children.every((c) => c.component === 'Card'), '3 个子节点均为 Card')
assert(tree?.children[0].args[0] === '方向 A：先改抽屉', 'Card 第一个字符串参数为标题')
assert(
  tree?.children[0].children.map((c) => c.component).join(',') === 'Text,Row',
  'Card 内 children 按 args 出现顺序展平（Text → Row）'
)
const row = tree?.children[0].children[1]
assert(row?.children.length === 2 && row.children.every((c) => c.component === 'Badge'), 'Row 内嵌套数组里的 2 个 Badge 全部入 children')
assert(JSON.stringify(row?.children[0].args) === JSON.stringify(['推荐', 'success']), 'Badge 参数原样保留在 args')
// ===== 用例 2：含转义引号的字符串解析正确 =====
const DQ = '"'
const BS = '\\'
const NL = '\n'
const escapedSrc = `root = Stack([Text(${DQ}他说：${BS}${DQ}你好${BS}${DQ}${BS}n第二行${BS}${BS}${DQ})])`
const escapedTree = parseOpenuiProgram(escapedSrc)
assert(
  escapedTree?.children[0].args[0] === `他说：${DQ}你好${DQ}${NL}第二行${BS}`,
  '转义引号 \\" 与换行 \\n、反斜杠 \\\\ 按值解析（不是原文）'
)
assert(
  parseOpenuiProgram(`root = Stack([Badge(${DQ}${BS}u4f60${DQ})])`)?.children[0].args[0] === '你',
  '\\uXXXX unicode 转义解析'
)
assert(
  parseOpenuiProgram(`root = Stack([Text('it${BS}'s ok')])`)?.children[0].args[0] === "it's ok",
  '单引号字符串与内部转义引号解析'
)
// ===== 用例 3：语法坏（缺括号等）整体返回 null =====
assert(parseOpenuiProgram('root = Stack([Card("x")') === null, '缺右括号返回 null')
assert(parseOpenuiProgram(`root = Stack([Text(${DQ}没闭合])`) === null, '引号未闭合返回 null')
assert(parseOpenuiProgram('root = Stack([x])') === null, '裸变量引用（不支持）返回 null')
assert(parseOpenuiProgram('root == Stack([])') === null, '== 防呆：不误判为赋值语句，返回 null')
assert(parseOpenuiProgram('x = Stack([])') === null, '首句绑定名不是 root 返回 null（根约定）')
assert(parseOpenuiProgram('root = Row([])') === null, '首句组件不是 Stack 返回 null（根约定）')
// ===== 用例 4：入参非字符串 / 空串返回 null =====
assert(parseOpenuiProgram(null) === null, '入参 null 返回 null')
assert(parseOpenuiProgram(123) === null, '入参数字返回 null')
assert(parseOpenuiProgram(undefined) === null, '入参 undefined 返回 null')
assert(parseOpenuiProgram('') === null, '入参空串返回 null')
assert(parseOpenuiProgram('   \n  ') === null, '入参全空白返回 null')
// ===== 用例 5：容忍性——注释行、行尾分号、尾逗号、对象参数 =====
assert(
  parseOpenuiProgram('// 注释行\nroot = Stack([Badge("a", "success")]);')?.children[0].component === 'Badge',
  '容忍注释行与行尾分号'
)
assert(
  parseOpenuiProgram('root = Stack([Badge("a",),]);')?.children.length === 1,
  '容忍参数尾逗号'
)
const objTree = parseOpenuiProgram('root = Stack([Table(["列1"], [["a", 1]])])')
assert(
  Array.isArray(objTree?.children[0].args[1]) && objTree.children[0].args[1][0][1] === 1,
  '嵌套数组与数字参数解析'
)
const cfgTree = parseOpenuiProgram('root = Stack([Steps({ items: [{ title: "第一步", status: "finish" }, { title: "第二步" }] })])')
assert(
  cfgTree?.children[0].component === 'Steps' && cfgTree.children[0].args[0].items.length === 2,
  '对象参数（含嵌套对象数组）解析'
)
// ===== 用例 6：分段切分回归——mermaid 与 openui-lang 并存互不影响 =====
const segs = splitMermaidBlocks(`选择方向：

\`\`\`openui-lang
${sample}
\`\`\`

\`\`\`mermaid
flowchart LR
  A --> B
\`\`\`

结尾文字`)
// 注：两段围栏之间仅有空白行时不产出空 html 段（与改造前 mermaid 切分行为一致）
assert(segs.map((s) => s.type).join(',') === 'html,openui,mermaid,html', '分段顺序：openui 段与 mermaid 段各自摘出、文字各成 html 段（空白间隔不产空段）')
assert(segs[1].code.startsWith('// 方向选择预览') && segs[1].code.endsWith('])'), 'openui 段 code 保留围栏内原文')
assert(segs[1].tree?.component === 'Stack' && segs[1].tree.children.length === 3, 'openui 段同步解析：tree 上带组件树')
assert(segs[2].type === 'mermaid' && segs[2].code.includes('flowchart LR'), 'mermaid 段行为不变（不回归）')
assert(segs[0].html.includes('<p>') && segs[3].html.includes('结尾文字'), '前后文字段仍按 markdown 渲染')
// 失败段：tree 为 null 但 code 原文保留（渲染侧回落可折叠原文，内容不丢）
const badSegs = splitMermaidBlocks('```OPENUI-LANG   \nroot = Stack([Card("x")\n```')
assert(badSegs.length === 1 && badSegs[0].type === 'openui', '围栏语言名大小写不敏感且容忍语言名后空白')
assert(badSegs[0].tree === null, '语法坏段 tree 为 null（渲染侧回落原文展示）')
assert(badSegs[0].code === 'root = Stack([Card("x")', '语法坏段 code 原文保留（内容不丢）')
// mermaid 老用例不回归：纯 mermaid 消息切段行为与改造前一致
const oldSegs = splitMermaidBlocks('说明\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n结尾')
assert(oldSegs.length === 3 && oldSegs[1].type === 'mermaid', '纯 mermaid 消息切段行为不变')
// ===== 用例 7：buildMessageContent 组合——openui 段带解析结果，choices 不受影响 =====
const content = buildMessageContent(`请选择方向：

\`\`\`openui-lang
root = Stack([Card("方向 A", [Text("说明")])])
\`\`\``)
assert(content.segments[1]?.type === 'openui' && content.segments[1].tree?.children.length === 1, 'buildMessageContent 的 openui 段带解析结果')
assert(content.choices === null, 'openui 消息不误判出可点选项')

console.log(`\nFAIL 条数: ${failCount}，PASS 条数: ${passCount}`)
console.log(process.exitCode ? '存在失败断言' : 'openui-lang 解析与分段切分全部断言通过')
