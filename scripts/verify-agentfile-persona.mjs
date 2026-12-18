// extractPersona 纯函数校验：正文「## 人格特征」小节解析（persona 全文 + personaName 人名剥离）
// 运行方式：node scripts/verify-agentfile-persona.mjs（纯 Node，可任意 cwd）
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

const moduleUrl = pathToFileURL(
  join(dirname(fileURLToPath(import.meta.url)), '../src/utils/agentfile.js')
)

let mod
try {
  mod = await import(moduleUrl)
} catch (e) {
  console.error(`FAIL: 无法加载 src/utils/agentfile.js —— ${e.message}`)
  console.error('\n人格特征解析校验未通过')
  process.exit(1)
}

const { extractPersona } = mod

let failed = 0
function check(name, fn) {
  try {
    fn()
    console.log(`PASS: ${name}`)
  } catch (e) {
    failed++
    console.error(`FAIL: ${name} —— ${e.message}`)
  }
}

// —— 用例素材：模拟真实 agent 定义文件正文（无 frontmatter）——

const BODY_NORMAL = [
  '# 前端工程师',
  '',
  '负责具体代码开发（前端技术栈方向），上游是 CTO 的任务单。',
  '',
  '## 人格特征',
  '',
  '你是「小K研发团队」的架构师李大壮。你负责评估项目当前架构，给出改造方向。',
  '',
  '回复结构固定包含：【设计结论】【改动点】。',
  '',
  '## 职责',
  '',
  '1. 评估架构现状',
  '2. 输出设计文档'
].join('\n')

const PERSONA_NORMAL_EXPECTED = [
  '你是「小K研发团队」的架构师李大壮。你负责评估项目当前架构，给出改造方向。',
  '',
  '回复结构固定包含：【设计结论】【改动点】。'
].join('\n')

// —— 断言 ——

check('正常两段文本：抽出人名「李大壮」（岗位词「架构师」被剥离）', () => {
  const r = extractPersona(BODY_NORMAL)
  assert.equal(r.personaName, '李大壮')
})

check('正常两段文本：persona 为小节全文，trim 首尾空行、内部换行保留', () => {
  const r = extractPersona(BODY_NORMAL)
  assert.equal(r.persona, PERSONA_NORMAL_EXPECTED)
})

check('无人格小节：返回 { personaName: \'\', persona: \'\' }', () => {
  const body = '# 标题\n\n正文一段话。\n\n## 职责\n\n1. 干活'
  assert.deepEqual(extractPersona(body), { personaName: '', persona: '' })
})

check('正文为空串：返回空结果不抛错', () => {
  assert.deepEqual(extractPersona(''), { personaName: '', persona: '' })
})

check('body 非字符串健壮性：null / undefined / 数字 / 对象 均返回空结果', () => {
  for (const bad of [null, undefined, 123, {}, [], true]) {
    assert.deepEqual(extractPersona(bad), { personaName: '', persona: '' }, `入参 ${typeof bad} 应返回空结果`)
  }
})

check('人格小节后有其它 ## 标题：截断正确，不吞后续小节', () => {
  const r = extractPersona(BODY_NORMAL)
  assert.ok(!r.persona.includes('职责'), 'persona 不应包含后续「## 职责」小节内容')
  assert.ok(!r.persona.includes('评估架构现状'), 'persona 不应包含后续小节的正文')
  assert.ok(r.persona.endsWith('【设计结论】【改动点】。'), 'persona 应止于小节末行（trim 尾部空行）')
})

check('人格小节内 ### 深层子标题不算终止（保留在小节内）', () => {
  const body = '## 人格特征\n\n第一段。\n\n### 子标题\n\n子内容。\n\n## 职责\n\n干活'
  const r = extractPersona(body)
  assert.ok(r.persona.includes('### 子标题'), '### 子标题应保留在小节内')
  assert.ok(r.persona.includes('子内容。'), '子标题下内容应保留在小节内')
  assert.ok(!r.persona.includes('干活'), '不应包含后续「## 职责」内容')
})

check('岗位词最长优先：「前端工程师」不被「前端开发」抢先剥错', () => {
  const body = '## 人格特征\n\n你是「小K研发团队」的前端工程师李小跳。你活泼、认真负责。'
  assert.equal(extractPersona(body).personaName, '李小跳')
})

check('岗位词剥离：五字岗位「首席技术官」与双字岗位「测试」「DBA」均正确剥离', () => {
  assert.equal(
    extractPersona('## 人格特征\n\n你是「小K研发团队」的首席技术官王顶梁。你对交付质量负最终责任。').personaName,
    '王顶梁'
  )
  assert.equal(
    extractPersona('## 人格特征\n\n你是「小K研发团队」的测试钱靠谱。你负责质量把关。').personaName,
    '钱靠谱'
  )
  assert.equal(
    extractPersona('## 人格特征\n\n你是「小K研发团队」的DBA孙库管。你负责数据资产。').personaName,
    '孙库管'
  )
})

check('带排版空格：句式「的 DBA 嘉索颖」剥出「嘉索颖」（复现 db_admin.md 真实缺陷首句）', () => {
  const r = extractPersona('## 人格特征\n\n你是「小K研发团队」的 DBA 嘉索颖。你负责数据资产。')
  assert.equal(r.personaName, '嘉索颖', '捕获组前导空格不应导致剥词失配')
})

check('带排版空格：句式「的 测试工程师 谢永利」剥出「谢永利」（剥词后残留空格被 trim）', () => {
  const r = extractPersona('## 人格特征\n\n你是「小K研发团队」的 测试工程师 谢永利。你负责验证把关。')
  assert.equal(r.personaName, '谢永利')
})

check('带排版空格：句式「的 DBA嘉索颖」剥出「嘉索颖」（仅前空格、无内空格）', () => {
  const r = extractPersona('## 人格特征\n\n你是「小K研发团队」的 DBA嘉索颖。你负责数据资产。')
  assert.equal(r.personaName, '嘉索颖')
})

check('人格小节存在但无人名句式：persona 有内容、personaName 空串', () => {
  const r = extractPersona('## 人格特征\n\n严谨细致，关注边界条件。')
  assert.equal(r.persona, '严谨细致，关注边界条件。')
  assert.equal(r.personaName, '')
})

check('人名句式存在但剥完岗位词为空（纯岗位无人名）：personaName 空串', () => {
  const r = extractPersona('## 人格特征\n\n你是「小K研发团队」的测试工程师。你负责验证把关。')
  assert.equal(r.personaName, '')
  assert.ok(r.persona.length > 0)
})

check('CRLF 行尾健壮性：\\r\\n 换行归一为 LF，产出与 LF 版本一致', () => {
  const r = extractPersona(BODY_NORMAL.replace(/\n/g, '\r\n'))
  assert.equal(r.personaName, '李大壮')
  assert.equal(r.persona, PERSONA_NORMAL_EXPECTED)
})

check('返回形状恒为 { personaName, persona } 两字段字符串', () => {
  for (const r of [extractPersona(BODY_NORMAL), extractPersona(''), extractPersona(null)]) {
    assert.deepEqual(Object.keys(r).sort(), ['persona', 'personaName'])
    assert.equal(typeof r.personaName, 'string')
    assert.equal(typeof r.persona, 'string')
  }
})

// —— 汇总 ——

if (failed > 0) {
  console.error(`\n${failed} 项断言失败`)
  process.exit(1)
}
console.log('\nextractPersona 全部断言通过')
