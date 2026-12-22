// 思维脑网络布局与 SFC 契约校验（Node 直跑，无测试框架）
// 运行方式：node scripts/verify-insight-brain.mjs
// 覆盖：brainLayout 纯函数（空输入/小样本三脑区/大数据分簇数量与上限/节点不越界不重叠/
//       词面边裁剪上限/确定性/中枢连线/不修改入参）+ InsightStream.vue 编译与关键契约
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import {
  buildBrainLayout,
  brainEdgeCurve,
  BRAIN_WIDTH,
  BRAIN_HEIGHT,
  BRAIN_MAX_REGIONS,
  BRAIN_MAX_LEXICAL,
  BRAIN_MIN_LEXICAL_WEIGHT,
  BRAIN_HUB_ID
} from '../src/utils/brainLayout.js'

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

// ===== 用例 1：空输入与非法输入 =====

const empty = buildBrainLayout([], [], { width: BRAIN_WIDTH })
assert(empty.clusters.length === 0 && empty.nodes.length === 0 && empty.links.length === 0 && empty.hub === null, '空节点返回空布局')
const nullInput = buildBrainLayout(null, undefined, null)
assert(nullInput.width === BRAIN_WIDTH && nullInput.height === BRAIN_HEIGHT, '空入参回退默认画布尺寸')
assert(buildBrainLayout([{ id: '' }, { id: null }, null], [], {}).nodes.length === 0, '过滤非法节点 id')

// ===== 用例 2：小样本（≤8 个主标签）按主标签分脑区 =====

const mkEntry = (id, tags, extra = {}) => ({
  id,
  entry: { title: `片段-${id}`, tags, body: `正文-${id}`, updatedAt: 1000 + id.length, ...extra }
})
const smallNodes = [
  mkEntry('a', ['踩坑', '数据库']),
  mkEntry('b', ['踩坑']),
  mkEntry('c', ['决策']),
  mkEntry('d', ['决策', '关系图']),
  mkEntry('e', ['环境事实'])
]
const smallLinks = [
  { a: 'a', b: 'b', kind: 'both', weight: 0.8, reason: '同数据库' },
  { a: 'a', b: 'c', kind: 'semantic', reason: '方案关联' },
  { a: 'c', b: 'd', kind: 'lexical', weight: 0.7 },
  { a: 'a', b: 'x', kind: 'semantic' } // 悬空边应被忽略
]
const smallInputBefore = JSON.stringify({ smallNodes, smallLinks })
const small = buildBrainLayout(smallNodes, smallLinks, { width: 720 })
assert(small.clusters.length === 3, '小样本按主标签分 3 个脑区')
assert(small.nodes.length === smallNodes.length + 1, '节点数 = 片段数 + 1 个思维中枢')
assert(small.nodes.some(n => n.isHub && n.id === BRAIN_HUB_ID), '存在中央思维中枢节点')
assert(small.links.length === 3 + 3, '保留 3 条片段边 + 3 条中枢语义连线，悬空边被忽略')
assert(small.links.filter(l => l.sourceKind === 'both').length === 1 && small.links.find(l => l.a === 'a' && l.b === 'b').kind === 'semantic', 'both 边合并为语义展示边')
assert(small.links.filter(l => l.kind === 'semantic').every(l => l.pulse === true) && small.links.filter(l => l.kind === 'lexical').every(l => l.pulse === false), '仅语义边带流动脉冲')
assert(small.nodes.every(n => n.x >= 0 && n.x <= 720 && n.y >= 0 && n.y <= 380), '小样本节点不越界')
assert(small.clusters.every(c => c.cx - c.r >= 0 && c.cx + c.r <= 720 && c.cy - c.r >= 0 && c.cy + c.r <= 380), '小样本脑区光晕不越界')
assert(new Set(small.nodes.filter(n => !n.isHub).map(n => n.cluster)).size === 3, '每个片段归属一个脑区')
assert(JSON.stringify({ smallNodes, smallLinks }) === smallInputBefore, '布局函数不修改入参')
assert(small.clusters.every(c => c.label === c.tag && c.count > 0), '脑区标签与条数元数据正确')

// ===== 用例 3：大数据集分簇上限与边裁剪 =====

const bigTags = ['前端', '踩坑', 'bitex-kyc', '会话关系图', 'AgentManangeUI', 'rc-server', '交互', 'elliptic', '首页', '组件升级', ...Array.from({ length: 20 }, (_, i) => `长尾标签${i}`)]
const bigNodes = []
for (let i = 0; i < 180; i++) {
  const tags = [bigTags[i % 9], bigTags[(i * 3) % bigTags.length]]
  if (i % 5 === 0) tags.push('长尾标签' + (i % 20))
  bigNodes.push(mkEntry(`n${i}`, tags))
}
const bigLinks = []
for (let i = 0; i < 180; i++) {
  for (let j = i + 1; j < 180; j++) {
    if ((i + j) % 7 === 0) bigLinks.push({ a: `n${i}`, b: `n${j}`, kind: 'lexical', weight: 0.4 + ((i * j) % 60) / 100 })
  }
}
bigLinks.push({ a: 'n0', b: 'n1', kind: 'semantic', reason: '强语义' })
const big = buildBrainLayout(bigNodes, bigLinks, { width: 760 })
assert(big.clusters.length <= BRAIN_MAX_REGIONS, `大数据脑区数量不超过上限 ${BRAIN_MAX_REGIONS}`)
assert(big.clusters[0].count >= big.clusters[big.clusters.length - 1].count, '脑区按条数倒序')
assert(big.nodes.length === 181, '大数据全部片段入图（含中枢）')
const lexicalShown = big.links.filter(l => l.kind === 'lexical')
assert(lexicalShown.length <= BRAIN_MAX_LEXICAL, `词面边裁剪不超过 ${BRAIN_MAX_LEXICAL} 条`)
assert(lexicalShown.every(l => l.weight >= BRAIN_MIN_LEXICAL_WEIGHT), '词面边只保留权重达标边')
assert(big.links.some(l => l.sourceKind === 'semantic' && l.reason === '强语义'), '语义边不被词面边上限挤掉')
assert(big.clusters.every(c => c.count >= 2 || c.tag === '其他' || bigNodes.length <= 24), '大数据小脑区并入其他')

// 节点互不重叠、不越界、脑区不越界
let overlaps = 0
for (let i = 0; i < big.nodes.length; i++) {
  const a = big.nodes[i]
  if (a.x < 0 || a.x > 760 || a.y < 0 || a.y > 380) overlaps += 1000
  for (let j = i + 1; j < big.nodes.length; j++) {
    const b = big.nodes[j]
    if (Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r) overlaps += 1
  }
}
assert(overlaps === 0, '大数据节点互不重叠且不出画布')
assert(big.clusters.every(c => c.cx - c.r >= 0 && c.cx + c.r <= 760 && c.cy - c.r >= 0 && c.cy + c.r <= 380), '大数据脑区光晕均不越界')

// 确定性：同输入重复调用结果完全一致
const bigAgain = buildBrainLayout(bigNodes, bigLinks, { width: 760 })
assert(JSON.stringify(big) === JSON.stringify(bigAgain), '同输入同输出（确定性）')

// 边曲线几何：语义边与词面边弯曲方向相反
const c1 = brainEdgeCurve({ x: 0, y: 0 }, { x: 100, y: 0 }, 'semantic')
const c2 = brainEdgeCurve({ x: 0, y: 0 }, { x: 100, y: 0 }, 'lexical')
assert(c1.d.startsWith('M 0 0 Q') && c1.my === 0 && c2.my === 0 && c1.d !== c2.d, '贝塞尔弧线按边类型生成且不退化')

// ===== 用例 4：InsightStream.vue 编译与关键契约 =====

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const rel = 'src/components/dashboard/InsightStream.vue'
const src = readFileSync(join(root, rel), 'utf-8')
const { descriptor, errors: parseErrors } = parse(src, { filename: rel })
assert(parseErrors.length === 0, 'InsightStream.vue 解析零错误')
let tpl = ''
let script = ''
let compileOk = true
try {
  const s = compileScript(descriptor, { id: 'insight' })
  script = s.content || ''
  const t = compileTemplate({ source: descriptor.template.content, filename: rel, id: 'insight', scoped: true })
  tpl = descriptor.template.content
  if ((t.errors || []).length > 0) compileOk = false
} catch {
  compileOk = false
}
assert(compileOk, 'InsightStream.vue 脚本与模板编译零错误')
assert(/import \{ buildBrainLayout/.test(script) && /buildBrainLayout\(/.test(script), '组件引入并调用 buildBrainLayout')
assert(/image|brain-graph/.test(tpl) && /class="brain-graph"/.test(tpl), '模板渲染 brain-graph 画布 SVG')
assert(/class="tag-chips"/.test(tpl) && /全部 \{\{ totalCount \}\}/.test(tpl) && /chip-dot/.test(tpl), '标签 chips 含全部与彩色圆点计数')
assert(/class="node-title" :class="\{ show: showNodeTitle\(n\) \}"/.test(tpl), '节点标题按 showNodeTitle 控制显隐（大数据不堆叠文字）')
assert(/animateMotion/.test(tpl) && /prefers-reduced-motion/.test(src), '语义边流动脉冲且遵守减少动态偏好')
assert(/const showAllLabels = computed\(\(\) => brainView\.value\.nodes\.length <= 14\)/.test(script), '少量节点自动显示全部标题，大数据悬停显示')
assert(/e\.weight < BRAIN_MIN_LEXICAL_WEIGHT/.test(script), '组件按权重阈值过滤词面弱边')
assert(/windowedEntries = computed\(\(\) => \{[\s\S]*?createdAt/.test(script), '近一月窗口按 createdAt 过滤节点')
assert(/\.brain-node \.node-title \{\n[\s\S]*?opacity: 0;/.test(src) && /\.graph-canvas \{[\s\S]*?radial-gradient/.test(src), '节点标题默认隐藏、画布为深色脑网络背景')
assert(/watch\(activeTag, \(\) => clearPin\(\)\)/.test(script), '切换标签过滤时收起固定详情卡')

console.log(`\n${passCount} PASS, ${failCount} FAIL`)
if (failCount > 0) process.exitCode = 1
