// 会话关系图纯函数断言（Node 直跑，无测试框架，与项目 verify-*.mjs 同风格）
// 运行方式：node scripts/verify-session-graph.mjs
// 覆盖：状态判定四态与优先级、字段归一容错、耗时与格式化、图谱构建与排序统计、
//       文件挂载、补丁解析（行分类/截断/空）、布局坐标与连线、岗位映射与兜底
import {
  GRAPH_STATUS,
  sessionStatusOf,
  buildSessionGraph,
  attachFiles,
  normalizeFiles,
  durationOf,
  formatDuration,
  parseDiffPatch,
  layoutSessionLanes,
  layoutAggregatedLanes,
  LANE_AGGREGATE_THRESHOLD,
  formatAxisTime,
  roleKeyOfAgent,
  roleFxOfAgent,
  roleLabelOfAgent,
  roleColorOfAgent,
  CTO_AGENT_ID,
  toSessionList,
  listRunningRoleTasks,
  listRoleTasks,
  pickDefaultRoleTask
} from '../src/utils/sessionGraph.js'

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

// ===== 用例 1：状态判定 =====

const base = { id: 's1', time: { created: 1000, updated: 2000 } }
assert(sessionStatusOf({ ...base, outcome: 'succeeded' }, {}) === 'completed', 'outcome=succeeded → completed')
assert(sessionStatusOf({ ...base, outcome: 'failed' }, {}) === 'failed', 'outcome=failed → failed')
assert(sessionStatusOf({ ...base, outcome: 'interrupted' }, {}) === 'failed', 'outcome=interrupted → failed')
const activeRunning = { s1: { type: 'running' } }
assert(sessionStatusOf({ ...base, outcome: 'failed' }, activeRunning) === 'running', '运行中映射优先于 outcome')
assert(sessionStatusOf({ ...base, time: { created: 1000, updated: 2000, busy: 2100, idle: 2500 } }, {}) === 'completed', 'idle>=busy → completed')
assert(sessionStatusOf({ ...base, time: { created: 1000, updated: 2000, busy: 2600, idle: 2500 } }, {}) === 'running', 'busy>idle → running')
assert(sessionStatusOf({ ...base, time: { created: 1000, updated: 2000, busy: 2100 } }, {}) === 'running', '仅 busy 存在 → running')
assert(sessionStatusOf({ ...base, time: { created: 1000, updated: 2000 } }, {}) === 'waiting', '无 outcome 且无时间定论 → waiting')
assert(sessionStatusOf({ id: 's1', time: { created: 1000 } }, { s1: { type: 'idle' } }) === 'waiting', 'activeMap 非 running 类型不命中运行中')
assert(sessionStatusOf(null, {}) === 'waiting', '非对象 → waiting')
assert(sessionStatusOf({}, {}) === 'waiting', '缺 id → waiting')
assert(sessionStatusOf({ ...base }, null) === 'waiting', 'activeMap 为 null 不崩')
assert(GRAPH_STATUS.running.label === '运行中' && GRAPH_STATUS.completed.label === '已完成'
  && GRAPH_STATUS.failed.label === '失败' && GRAPH_STATUS.waiting.label === '等待中', '四态中文元数据齐备')

// ===== 用例 2：文件归一 =====

const nf1 = normalizeFiles([
  { file: 'a.mjs', additions: 3, deletions: 1, status: 'added', patch: '+x' },
  { file: '   ', additions: 1 },
  { additions: 2 },
  { file: 'b.txt', additions: '3', deletions: NaN, status: 'weird', patch: 123 }
])
assert(nf1.length === 2 && nf1[0].status === 'added' && nf1[0].additions === 3, '合法文件保留且字段原样')
assert(nf1[1].additions === 0 && nf1[1].deletions === 0 && nf1[1].status === 'modified' && nf1[1].patch === '', '非法字段兜底归零/改默认')
assert(normalizeFiles({ data: [{ file: 'c.js', status: 'deleted' }] }).length === 1, '兼容 { data } 包装')
assert(normalizeFiles(null).length === 0 && normalizeFiles(undefined).length === 0 && normalizeFiles({}).length === 0, '空值返回空数组')

// ===== 用例 3：耗时与格式化 =====

assert(durationOf({ time: { created: 1000 }, outcome: 'succeeded', time: { created: 1000 } }, 9999) === 8999, '终态无 idle/updated 用 now 兜底')
const doneSession = { id: 'd1', outcome: 'succeeded', time: { created: 1000, idle: 61000, updated: 62000 } }
assert(durationOf(doneSession, 99999) === 60000, '终态优先取 idle')
const runningSession = { id: 'r1', time: { created: 1000, busy: 2000 } }
assert(durationOf(runningSession, 51000, 'running') === 50000, '运行中终点取 now')
assert(durationOf({ time: {} }, 5000) === null, '缺 created → null')
assert(durationOf({ time: { created: 5000 } }, 1000, 'completed') === null, '终点早于起点 → null')
assert(durationOf(null) === null, '非对象 → null')
assert(formatDuration(0) === '不足 1 秒' && formatDuration(999) === '不足 1 秒', '不足 1 秒文案')
assert(formatDuration(12000) === '12 秒', '秒级文案')
assert(formatDuration(200000) === '3 分 20 秒' && formatDuration(180000) === '3 分', '分钟级文案（整分省略秒）')
assert(formatDuration(3900000) === '1 小时 5 分' && formatDuration(3600000) === '1 小时', '小时级文案')
assert(formatDuration(NaN) === '' && formatDuration(-5) === '' && formatDuration('x') === '', '非法耗时返回空串')

// ===== 用例 4：图谱构建、排序、统计 =====

const mk = (id, created, extra = {}) => ({
  id,
  title: `任务-${id}`,
  agent: 'frontend_dev',
  time: { created },
  ...extra
})
const activeMap = { c3: { type: 'running' } }
const childrenInput = [
  mk('c3', 3000),
  mk('c1', 1000, { outcome: 'succeeded', time: { created: 1000, idle: 2000 } }),
  mk('c2', 2000, { outcome: 'failed' }),
  mk('c5', undefined),
  mk('c4', 1000, { outcome: 'interrupted' })
]
const childrenBefore = JSON.stringify(childrenInput)
const graph = buildSessionGraph({
  root: { id: 'root', title: '任务：主会话', agent: 'lizhengkai_skill', time: { created: 500, idle: 9000 }, outcome: 'succeeded' },
  children: childrenInput,
  activeMap,
  now: 10000
})
assert(JSON.stringify(childrenInput) === childrenBefore, 'buildSessionGraph 不修改入参数组')
assert(graph.root && graph.root.roleKey === 'cto' && graph.root.fx === 'cto' && graph.root.roleLabel === '首席技术官', '根节点岗位映射正确')
assert(graph.children.map((n) => n.id).join(',') === 'c1,c4,c2,c3,c5', '子节点按 created 升序、同值按 id 升序、缺失排最后')
assert(graph.children[0].created === null || typeof graph.children[0].created === 'number', 'created 数值或 null')
assert(graph.children[3].status === 'running', 'activeMap 命中节点为 running')
assert(graph.children[2].status === 'failed' && graph.children[1].status === 'failed', 'failed/interrupted 节点为 failed')
assert(graph.children[0].status === 'completed', 'succeeded 节点为 completed')
assert(graph.stats.total === 5 && graph.stats.running === 1 && graph.stats.completed === 1
  && graph.stats.failed === 2 && graph.stats.waiting === 1, '四态统计正确')
assert(graph.children[4].created === null, '缺 created 节点排在最后')
const emptyGraph = buildSessionGraph({})
assert(emptyGraph.root === null && emptyGraph.children.length === 0 && emptyGraph.stats.total === 0, '空输入不崩溃')
const titleFallback = buildSessionGraph({ children: [{ id: 'x', time: { created: 1 }, title: '  ' }] })
assert(titleFallback.children[0].title === '未命名任务' && titleFallback.children[0].roleLabel === '通用代理', '标题空与 agent 缺失兜底')

// ===== 用例 5：文件挂载 =====

const attached = attachFiles(graph, {
  c3: [{ file: 'src/a.vue', additions: 5, deletions: 0, status: 'added', patch: '+a' }],
  root: []
})
assert(attached.children[3].files.length === 1 && attached.children[3].files[0].file === 'src/a.vue', 'attachFiles 按 id 挂文件')
assert(graph.children[3].files.length === 0, 'attachFiles 不修改原图')
assert(attached.stats.total === graph.stats.total, 'attachFiles 保留统计')
assert(attachFiles(null, {}) === null, 'attachFiles 非对象入参返回原值')

// ===== 用例 6：补丁解析 =====

const patch = [
  'diff --git a/x b/x',
  'index 111..222 100644',
  '--- a/x',
  '+++ b/x',
  '@@ -1,2 +1,3 @@',
  ' context',
  '-old line',
  '+new line',
  '+another new'
].join('\n')
const parsed = parseDiffPatch(patch)
assert(parsed.lines.length === 9, '补丁行数逐行解析')
const types = parsed.lines.map((l) => l.type).join(',')
assert(types === 'meta,meta,meta,meta,hunk,ctx,del,add,add', '行分类：meta/hunk/ctx/del/add 顺序正确')
assert(parsed.additions === 2 && parsed.deletions === 1, '增删行统计正确（+++/---不计数）')
assert(parsed.truncated === false, '未超限不截断')
const trunc = parseDiffPatch(patch, 5)
assert(trunc.lines.length === 5 && trunc.truncated === true && trunc.additions === 0 && trunc.deletions === 0, '超限截断且统计只算保留行')
const emptyPatch = parseDiffPatch('')
assert(emptyPatch.lines.length === 0 && !emptyPatch.truncated && emptyPatch.additions === 0 && emptyPatch.deletions === 0, '空补丁返回空结果')
assert(parseDiffPatch(null).lines.length === 0 && parseDiffPatch(undefined).lines.length === 0, '非法补丁不崩')

// ===== 用例 7：岗位泳道时间轴布局计算 =====

const DAY_BASE = new Date(2026, 11, 21, 14, 0, 0).getTime()
const MIN = 60 * 1000

const laneNode = (over) => ({
  id: 'x', title: '任务', status: 'completed', roleKey: 'frontend', roleLabel: '前端工程师', color: '#409EFF',
  created: DAY_BASE, durationMs: 5 * MIN, files: [],
  ...over
})

const e0 = layoutSessionLanes([], { now: DAY_BASE })
assert(e0.lanes.length === 0 && e0.cards.length === 0 && e0.ticks.length === 0 && e0.lanesHeight === 0, '0 子会话无泳道无卡片无刻度')
assert(typeof e0.canvasWidth === 'number' && e0.canvasWidth >= e0.trackWidth && e0.labelWidth > 0, '0 子会话返回合法画布宽度组成')
assert(layoutSessionLanes(null).lanes.length === 0 && layoutSessionLanes('x').cards.length === 0, '非法 children 按空集合处理不崩')

// 同岗位归同一泳道；固定岗位顺序
const env1 = layoutSessionLanes([
  laneNode({ id: 'b1', status: 'completed', roleKey: 'backend', roleLabel: '后端工程师', color: '#67C23A', created: DAY_BASE + 1 * MIN, durationMs: 4 * MIN }),
  laneNode({ id: 'f1', status: 'completed', created: DAY_BASE + 2 * MIN, durationMs: 4 * MIN }),
  laneNode({ id: 'f2', status: 'completed', created: DAY_BASE + 20 * MIN, durationMs: 5 * MIN })
], { now: DAY_BASE + 30 * MIN, containerWidth: 1200 })
assert(env1.lanes.length === 2 && env1.lanes[0].key === 'frontend' && env1.lanes[1].key === 'backend', '按固定岗位顺序排泳道（前端在后端前）')
assert(env1.lanes[0].count === 2 && env1.lanes[1].count === 1, '同岗位子会话归入同一泳道且计数正确')
assert(env1.cards.length === 3, '每张子会话卡生成一条布局')
assert(env1.cards.every((c) => c.x >= env1.labelWidth && c.x + c.w <= env1.labelWidth + env1.trackWidth + 0.001), '所有卡片不越出时间轴轨道')
const laneF1 = env1.cards.find((c) => c.index === 1)
const laneF2 = env1.cards.find((c) => c.index === 2)
assert(laneF2.x > laneF1.x, '同泳道后创建子会话横向位置更靠右')
assert(env1.lanesHeight === env1.lanes.reduce((sum, l) => sum + l.height, 0), '总泳道高度等于各泳道高度之和')
assert(env1.nowX >= env1.labelWidth && env1.nowX <= env1.labelWidth + env1.trackWidth, '「现在」时刻线落在轨道内')

// 未知岗位归 generic 泳道
const envG = layoutSessionLanes([laneNode({ roleKey: 'unknown', roleLabel: '', color: 'bad' })], { now: DAY_BASE + 10 * MIN })
assert(envG.lanes.length === 1 && envG.lanes[0].key === 'generic', '未知 roleKey 归入 generic 泳道')
assert(envG.lanes[0].roleLabel === '通用代理' && /^#[0-9a-fA-F]{6}$/.test(envG.lanes[0].color), '未知岗位文案与配色回退通用代理')

// 运行中：右缘延伸到 nowX，now 增大而延伸
const anchor = laneNode({ id: 'a1', status: 'completed', roleKey: 'backend', roleLabel: '后端工程师', color: '#67C23A', created: DAY_BASE, durationMs: 60 * MIN })
const runningNode2 = laneNode({ id: 'r2', status: 'running', created: DAY_BASE + 30 * MIN, durationMs: 0 })
const runA = layoutSessionLanes([anchor, runningNode2], { now: DAY_BASE + 40 * MIN, containerWidth: 1200 })
const runB = layoutSessionLanes([anchor, runningNode2], { now: DAY_BASE + 50 * MIN, containerWidth: 1200 })
const runCardA = runA.cards.find((c) => c.index === 1)
const runCardB = runB.cards.find((c) => c.index === 1)
assert(Math.abs((runCardA.x + runCardA.w) - runA.nowX) < 0.5, '运行中卡片右缘对齐「现在」时刻线')
assert(Math.abs((runCardB.x + runCardB.w) - runB.nowX) < 0.5 && runCardB.w > runCardA.w, '运行中卡片随 now 增大同步向右延伸')

// 最小跨度扩展
const shortSpan = layoutSessionLanes([laneNode({ created: DAY_BASE, durationMs: MIN })], { now: DAY_BASE + 2 * MIN })
assert(shortSpan.rangeEnd - shortSpan.rangeStart === 600000, '时间跨度不足 10 分钟按 10 分钟铺开')

// 同泳道重叠换行
const overlap = layoutSessionLanes([
  laneNode({ id: 'w1', status: 'waiting', created: DAY_BASE, durationMs: null }),
  laneNode({ id: 'w2', status: 'waiting', created: DAY_BASE + MIN, durationMs: null })
], { now: DAY_BASE + 20 * MIN, containerWidth: 1200 })
assert(overlap.cards[0].row === 0 && overlap.cards[1].row === 1, '同泳道时间重叠卡片换行排布')
assert(overlap.lanes[0].height > 76, '换行后泳道高度随之增高')
assert(overlap.cards.every((c) => c.x + c.w <= overlap.labelWidth + overlap.trackWidth + 0.001), '等待中卡片不越出轨道右边界')

// 刻度与时间格式化
assert(env1.ticks.length === 6, '时间轴生成 6 个刻度')
assert(env1.ticks[0].align === 'start' && env1.ticks[5].align === 'end' && env1.ticks[2].align === 'middle', '刻度首尾与中间对齐方式')
assert(env1.ticks.every((t, i) => i === 0 || t.offset > env1.ticks[i - 1].offset), '刻度从左到右递增')
assert(env1.ticks[0].label === '14:01', '刻度标签按 HH:mm 格式展示（起点取最早子会话时间）')
assert(formatAxisTime(DAY_BASE, false) === '14:00', 'formatAxisTime 非跨天返回 HH:mm')
const crossA = new Date(2026, 11, 21, 23, 50, 0).getTime()
const crossB = new Date(2026, 11, 22, 0, 10, 0).getTime()
const crossEnv = layoutSessionLanes([laneNode({ created: crossA, durationMs: 20 * MIN })], { now: crossB })
assert(crossEnv.ticks[0].label === '12-21 23:50' && crossEnv.ticks[5].label === '12-22 00:10', '跨天时间跨度刻度带月-日')
assert(formatAxisTime(NaN) === '' && formatAxisTime(null) === '', 'formatAxisTime 非法入参返回空串')

// 窄容器横向滚动与非法字段兜底
const narrow = layoutSessionLanes([laneNode({})], { containerWidth: 500, now: DAY_BASE + 10 * MIN })
assert(narrow.trackWidth === 560 && narrow.canvasWidth === 132 + 560 + 16, '容器过窄时轨道保持最小宽度并产生横向滚动')
const noCreatedLane = layoutSessionLanes([laneNode({ created: null, status: 'completed' })], { now: DAY_BASE })
assert(noCreatedLane.cards[0].x === noCreatedLane.labelWidth && noCreatedLane.lanes.length === 1, 'created 缺失的卡片落在轨道最左端')
const badStatus = layoutSessionLanes([laneNode({ status: 'unknown' })], { now: DAY_BASE + 10 * MIN })
assert(badStatus.cards[0].status === 'waiting', '非法状态按 waiting 兜底参与布局')

// ===== 用例 7B：大数据量聚合泳道布局（方案 A，2026-12-21 用户确认）=====

const aggNode = (over = {}) => ({
  id: 'agg', title: '聚合任务', status: 'completed', roleKey: 'frontend', roleLabel: '前端工程师',
  color: '#409EFF', created: DAY_BASE + 5 * MIN, durationMs: 2 * MIN, files: [], ...over
})

assert(LANE_AGGREGATE_THRESHOLD === 12, '聚合阈值常量固定为 12 个子会话')

const aggEmpty = layoutAggregatedLanes([], { now: DAY_BASE })
assert(
  aggEmpty.lanes.length === 0 && aggEmpty.buckets.length === 0 && aggEmpty.ticks.length === 0
    && aggEmpty.lanesHeight === 0 && aggEmpty.maxCount === 0,
  '聚合布局空入参返回空泳道/时间桶/刻度'
)
assert(
  layoutAggregatedLanes(null).lanes.length === 0 && layoutAggregatedLanes('x').buckets.length === 0,
  '聚合布局非法 children 按空集合处理不崩'
)
assert(
  typeof aggEmpty.canvasWidth === 'number' && aggEmpty.canvasWidth >= aggEmpty.trackWidth
    && aggEmpty.labelWidth > 0,
  '聚合布局空入参仍返回合法画布尺寸组成'
)

// 岗位固定顺序、时间桶映射、四态计数与最大单桶数量
const aggNow = DAY_BASE + 60 * MIN
const aggItems = [
  aggNode({ id: 'f1', created: DAY_BASE + 1 * MIN }),
  aggNode({ id: 'f2', status: 'failed', created: DAY_BASE + 2 * MIN }),
  aggNode({ id: 'b1', roleKey: 'backend', roleLabel: '后端工程师', color: '#67C23A', created: DAY_BASE + 3 * MIN }),
  aggNode({ id: 'f3', status: 'running', created: DAY_BASE + 25 * MIN, durationMs: 0 }),
  aggNode({ id: 'b2', roleKey: 'backend', roleLabel: '后端工程师', color: '#67C23A', status: 'waiting', created: DAY_BASE + 45 * MIN })
]
const agg = layoutAggregatedLanes(aggItems, { now: aggNow, containerWidth: 1200 })
assert(agg.lanes.length === 2 && agg.lanes[0].key === 'frontend' && agg.lanes[1].key === 'backend', '聚合泳道按固定岗位顺序输出（前端在后端前）')
assert(agg.lanes[0].count === 3 && agg.lanes[1].count === 2, '聚合泳道子会话计数正确')
assert(agg.bucketCount === 10 && agg.buckets.length === 10 && agg.lanes.every((l) => l.cells.length === 10), '聚合时间轴默认固定 10 个时间桶')
assert(agg.maxCount === 2, '最大单桶数量统计正确（用于柱高缩放）')
assert(agg.lanesHeight === agg.lanes.length * 42 && agg.lanes.every((l) => l.height === 42), '聚合泳道固定行高且总高度正确')

const aggFrontCells = agg.lanes[0].cells
assert(aggFrontCells[0].count === 2 && aggFrontCells[0].completed === 1 && aggFrontCells[0].failed === 1, 'created 映射到时间桶并累加四态计数')
assert(aggFrontCells[0].items.length === 2 && aggFrontCells[0].items[0] === 1 && aggFrontCells[0].items[1] === 0, '时间桶明细按失败优先于已完成排序')
assert(aggFrontCells[4].running === 1 && agg.lanes[1].cells[7].waiting === 1, '运行中与等待中按 created 落入对应时间桶')
assert(aggFrontCells.filter((c) => c.count === 0).length === 8, '空时间桶计数为 0 且保留占位')

// 未知岗位、非法状态、缺失 created 与非法颜色兜底
const aggFallback = layoutAggregatedLanes([
  aggNode({ roleKey: 'unknown', roleLabel: '', color: 'bad', status: 'weird', created: null })
], { now: DAY_BASE + 10 * MIN })
assert(aggFallback.lanes.length === 1 && aggFallback.lanes[0].key === 'generic', '未知岗位归入 generic 泳道')
assert(aggFallback.lanes[0].roleLabel === '通用代理' && /^#[0-9a-fA-F]{6}$/.test(aggFallback.lanes[0].color), '未知岗位文案与配色回退通用代理')
assert(
  aggFallback.lanes[0].cells[0].count === 1 && aggFallback.lanes[0].cells[0].waiting === 1,
  '非法状态按 waiting 兜底且缺失 created 落入首个时间桶'
)

// 时间桶标签与刻度
assert(/^\d{2}:\d{2}–\d{2}:\d{2}$/.test(agg.buckets[0].label), '非跨天时间桶标签为 HH:mm–HH:mm')
assert(agg.ticks.length === 6 && agg.ticks[0].align === 'start' && agg.ticks[5].align === 'end' && agg.ticks[2].align === 'middle', '宽容器聚合轴生成 6 个刻度且首尾对齐')
assert(agg.ticks.every((t, i) => i === 0 || t.offset > agg.ticks[i - 1].offset), '聚合轴刻度从左到右递增')
const aggCrossA = new Date(2026, 11, 21, 23, 50, 0).getTime()
const aggCrossB = new Date(2026, 11, 22, 0, 10, 0).getTime()
const aggCross = layoutAggregatedLanes([aggNode({ created: aggCrossA, durationMs: 20 * MIN })], { now: aggCrossB, containerWidth: 1200 })
assert(/^\d{2}-\d{2} \d{2}:\d{2}–\d{2}-\d{2} \d{2}:\d{2}$/.test(aggCross.buckets[0].label), '跨天时间桶标签带月-日')
assert(aggCross.ticks[0].label === '12-21 23:50' && aggCross.ticks[5].label === '12-22 00:10', '跨天聚合轴刻度标签带月-日')

// 最短跨度与窄容器自适应
const aggShort = layoutAggregatedLanes([aggNode({ created: DAY_BASE, durationMs: MIN })], { now: DAY_BASE + 2 * MIN })
assert(aggShort.rangeEnd - aggShort.rangeStart === 600000, '聚合时间跨度不足 10 分钟按 10 分钟铺开')
const aggNarrow = layoutAggregatedLanes(aggItems, { now: aggNow, containerWidth: 360 })
assert(aggNarrow.labelWidth === 96 && aggNarrow.trackWidth === 248 && aggNarrow.canvasWidth === 360, '窄容器自动收窄岗位列并保持画布不超宽')
assert(aggNarrow.ticks.length === 3, '窄容器聚合轴自动减少为 3 个刻度')
const aggTiny = layoutAggregatedLanes(aggItems, { now: aggNow, containerWidth: 100 })
assert(aggTiny.canvasWidth === 320 && aggTiny.trackWidth === 208, '容器宽度下限 320 且轨道保持最小 200px')

// ===== 用例 8：岗位映射 =====

assert(roleKeyOfAgent('lizhengkai_skill') === 'cto' && roleKeyOfAgent('frontend_dev') === 'frontend'
  && roleKeyOfAgent('backend_dev') === 'backend' && roleKeyOfAgent('penetration_test') === 'tester'
  && roleKeyOfAgent('db_admin') === 'dba' && roleKeyOfAgent('git_admin') === 'git_admin'
  && roleKeyOfAgent('skill_creator') === 'architect', '7 个已知 agent 映射到岗位 key')
assert(roleKeyOfAgent('general') === '' && roleKeyOfAgent('') === '' && roleKeyOfAgent(null) === '', '未命中/非法入参返回空串')
assert(roleFxOfAgent('general') === 'generic' && roleFxOfAgent('explore') === 'generic' && roleFxOfAgent(undefined) === 'generic', '未命中岗位特效兜底 generic')
assert(roleLabelOfAgent('penetration_test') === '测试工程师' && roleLabelOfAgent('unknown_x') === '通用代理', '岗位中文名与兜底')
assert(roleColorOfAgent('frontend_dev') === '#409EFF' && roleColorOfAgent('unknown_x') === '#13C2C2', '岗位主色与兜底')

// ===== 用例 9：首席技术官正在执行任务筛选（2026-12-21 新增）=====

assert(CTO_AGENT_ID === 'lizhengkai_skill' && roleKeyOfAgent(CTO_AGENT_ID) === 'cto', 'CTO_AGENT_ID 对应首席技术官岗位')
assert(toSessionList([{ id: 'a' }]).length === 1, 'toSessionList 兼容直接数组')
assert(toSessionList({ data: [{ id: 'b' }] })[0].id === 'b', 'toSessionList 兼容 { data } 包装')
assert(toSessionList(null).length === 0 && toSessionList({ data: null }).length === 0 && toSessionList('x').length === 0, 'toSessionList 非法入参返回空数组')

const ctoRunningA = { id: 'cto-a', title: '任务甲', agent: 'lizhengkai_skill', time: { created: 2000, updated: 9000 } }
const ctoRunningB = { id: 'cto-b', title: '任务乙', agent: 'lizhengkai_skill', time: { created: 5000, updated: 9000 } }
const ctoRunningC = { id: 'cto-c', title: '  ', agent: 'lizhengkai_skill', time: { created: undefined, updated: 9500 } }
const ctoDone = { id: 'cto-d', title: '任务丁', agent: 'lizhengkai_skill', outcome: 'succeeded', time: { created: 1000, updated: 3000 } }
const devRunning = { id: 'dev-a', title: '前端任务', agent: 'frontend_dev', time: { created: 6000, updated: 9000 } }
const filterSessions = [ctoRunningA, ctoDone, devRunning, ctoRunningB, ctoRunningC, null, { id: 'bad', agent: 'lizhengkai_skill' }]
const filterActive = { 'cto-a': { type: 'running' }, 'cto-b': { type: 'running' }, 'cto-c': { type: 'running' } }
const ctoTasks = listRunningRoleTasks(filterSessions, filterActive, CTO_AGENT_ID, 10000)
assert(ctoTasks.map((t) => t.id).join(',') === 'cto-b,cto-a,cto-c', '仅保留运行中的首席技术官任务，按创建时间倒序、缺失排最后')
assert(ctoTasks.every((t) => t.status === 'running' && t.statusLabel === '运行中' && t.roleLabel === '首席技术官'), '任务字段带运行中状态与岗位名')
assert(ctoTasks[0].durationMs === 5000 && ctoTasks[1].durationMs === 8000 && ctoTasks[2].durationMs === null, '耗时按 now 与 created 计算，缺 created 返回 null')
assert(ctoTasks[2].title === '未命名任务', '标题空白兜底未命名任务')
assert(!ctoTasks.some((t) => t.id === 'dev-run' || t.id === 'dev-a' || t.id === 'cto-d'), '非首席技术官任务与已完成任务不进入候选')
assert(listRunningRoleTasks([ctoRunningA], filterActive, 'frontend_dev', 10000).length === 0, '可指定其他岗位筛选（无命中返回空）')
const busyOnly = listRunningRoleTasks(
  [{ id: 'cto-z', title: '忙任务', agent: 'lizhengkai_skill', time: { created: 1000, updated: 2000, busy: 3000, idle: 2500 } }],
  {},
  CTO_AGENT_ID,
  10000
)
assert(busyOnly.length === 1 && busyOnly[0].durationMs === 9000, '运行中判定含时间兜底（busy > idle）')
const tieTasks = listRunningRoleTasks(
  [
    { id: 'cto-2', title: '乙', agent: 'lizhengkai_skill', time: { created: 1000 } },
    { id: 'cto-1', title: '甲', agent: 'lizhengkai_skill', time: { created: 1000 } }
  ],
  { 'cto-2': { type: 'running' }, 'cto-1': { type: 'running' } },
  CTO_AGENT_ID,
  10000
)
assert(tieTasks.map((t) => t.id).join(',') === 'cto-1,cto-2', '创建时间相同按 id 升序')
assert(listRunningRoleTasks(null, null).length === 0 && listRunningRoleTasks(undefined, {}, '', 10000).length === 0, '非法入参不崩溃且返回空数组')
assert(JSON.stringify(filterSessions.map((s) => s && s.id)) === JSON.stringify(['cto-a', 'cto-d', 'dev-a', 'cto-b', 'cto-c', null, 'bad']), '筛选不修改入参数组')

// ===== 首席技术官今日任务（2026-12-21 用户要求：口径同首页首席技术官 agent 卡片展示任务）=====

const dayNoon = new Date(2026, 11, 21, 12, 0, 0).getTime()
const dayStart = new Date(2026, 11, 21, 0, 0, 0).getTime()
const HOUR = 3600_000
const DAY = 24 * HOUR
const todayRun = { id: 'cto-t3', title: '今日运行中', agent: 'lizhengkai_skill', time: { created: dayStart + 3 * HOUR, updated: dayStart + 4 * HOUR } }
const todayFail = { id: 'cto-t2', title: '今日失败任务', agent: 'lizhengkai_skill', outcome: 'failed', time: { created: dayStart + HOUR, updated: dayStart + 2 * HOUR } }
const todayCrossDay = { id: 'cto-t1', title: '跨天完成', agent: 'lizhengkai_skill', outcome: 'succeeded', time: { created: dayStart - HOUR, updated: dayStart + HOUR } }
const oldStillRunning = { id: 'cto-t4', title: '旧任务仍运行', agent: 'lizhengkai_skill', time: { created: dayStart - 3 * DAY, updated: dayStart - 3 * DAY } }
const oldDone = { id: 'cto-t5', title: '旧已完成', agent: 'lizhengkai_skill', outcome: 'succeeded', time: { created: dayStart - 2 * DAY, updated: dayStart - 2 * DAY } }
const noCreated = { id: 'cto-t6', title: '无创建时间', agent: 'lizhengkai_skill', time: { updated: dayStart + 5 * HOUR } }
const devToday = { id: 'dev-t1', title: '前端今日任务', agent: 'frontend_dev', time: { created: dayStart + HOUR, updated: dayStart + 5 * HOUR } }
const roleSessions = [todayRun, todayFail, todayCrossDay, oldStillRunning, oldDone, noCreated, devToday, null]
const roleActive = { 'cto-t3': { type: 'running' }, 'cto-t4': { type: 'running' } }
const ctoTodayTasks = listRoleTasks(roleSessions, roleActive, CTO_AGENT_ID, dayNoon)
assert(
  ctoTodayTasks.map((t) => t.id).join(',') === 'cto-t3,cto-t2,cto-t1,cto-t4',
  '今日任务纳入 created/updated/运行中命中会话，不区分运行，按最后运行时间倒序'
)
assert(
  ctoTodayTasks.find((t) => t.id === 'cto-t2')?.status === 'failed'
    && ctoTodayTasks.find((t) => t.id === 'cto-t1')?.status === 'completed'
    && ctoTodayTasks.find((t) => t.id === 'cto-t3')?.status === 'running'
    && ctoTodayTasks.find((t) => t.id === 'cto-t4')?.status === 'running',
  '任务状态沿用四态判定（失败/已完成/运行中并存）'
)
assert(
  ctoTodayTasks.find((t) => t.id === 'cto-t1')?.activityAt === dayStart + HOUR
    && ctoTodayTasks.find((t) => t.id === 'cto-t2')?.activityAt === dayStart + 2 * HOUR,
  'activityAt 取最后运行时间（updated 优先）'
)
assert(
  !ctoTodayTasks.some((t) => t.id === 'cto-t5' || t.id === 'cto-t6' || t.id === 'dev-t1'),
  '旧已完成、created 缺失与其他岗位会话不进入今日任务'
)
assert(
  listRoleTasks(roleSessions, roleActive, CTO_AGENT_ID, dayNoon, 7).some((t) => t.id === 'cto-t5')
    && !listRoleTasks(roleSessions, roleActive, CTO_AGENT_ID, dayNoon, 7).some((t) => t.id === 'cto-t6'),
  'rangeDays=7 时近 7 天会话纳入，created 缺失仍排除'
)
const roleFilterActive = { 'cto-a': { type: 'running' }, 'cto-b': { type: 'running' }, 'cto-c': { type: 'running' } }
assert(
  listRoleTasks(filterSessions, roleFilterActive, CTO_AGENT_ID, 10000).map((t) => t.id).join(',') === 'cto-a,cto-b,cto-d',
  'created 缺失会话排除，同活动时间按 id 升序，已完成任务保留'
)
assert(
  listRoleTasks(null, null).length === 0 && listRoleTasks(undefined, {}, '', 10000).length === 0,
  'listRoleTasks 非法入参不崩溃且返回空数组'
)
assert(
  JSON.stringify(roleSessions.map((s) => s && s.id)) === JSON.stringify(['cto-t3', 'cto-t2', 'cto-t1', 'cto-t4', 'cto-t5', 'cto-t6', 'dev-t1', null]),
  '今日任务筛选不修改入参数组'
)

// ===== 默认岗位任务定位（首页员工事项入口不带 sessionId 进入关系图）=====

assert(
  pickDefaultRoleTask(filterSessions, filterActive, CTO_AGENT_ID, 10000) === 'cto-a',
  '默认任务取今日任务首条（按最后运行时间倒序，同值 id 升序）'
)
assert(
  pickDefaultRoleTask(filterSessions, {}, CTO_AGENT_ID, 10000) === 'cto-a',
  '默认任务不区分是否运行，仍按最后运行时间取首条'
)
assert(
  pickDefaultRoleTask([ctoDone, ctoRunningA], {}, CTO_AGENT_ID, 10000) === 'cto-a',
  '默认任务按 updated 优先排序（非运行任务也可胜出）'
)
assert(
  pickDefaultRoleTask([ctoRunningC, ctoRunningA], {}, CTO_AGENT_ID, 10000) === 'cto-a',
  'created 缺失会话不进入今日列表，默认仍取有效会话'
)
assert(
  pickDefaultRoleTask([{ id: 'cto-2', agent: 'lizhengkai_skill', time: { created: 1 } }, { id: 'cto-1', agent: 'lizhengkai_skill', time: { created: 1 } }], {}, CTO_AGENT_ID, 10000) === 'cto-1',
  '活动时间相同时按 id 升序取第一条'
)
assert(
  pickDefaultRoleTask([devRunning, { id: 'other', title: '别的岗位' }], { 'dev-a': { type: 'running' } }, CTO_AGENT_ID, 10000) === '',
  '没有首席技术官会话时返回空串'
)
assert(
  pickDefaultRoleTask([devRunning], { 'dev-a': { type: 'running' } }, 'frontend_dev', 10000) === 'dev-a',
  '可指定其他岗位定位默认任务'
)
const prevDayY = { id: 'cto-y', agent: 'lizhengkai_skill', time: { created: dayStart - 5 * DAY, updated: dayStart - 1 * DAY } }
const prevDayZ = { id: 'cto-z', agent: 'lizhengkai_skill', time: { created: dayStart - 4 * DAY, updated: dayStart - 2 * DAY } }
const noTimeCto = { id: 'cto-notime', agent: 'lizhengkai_skill', time: {} }
assert(
  pickDefaultRoleTask([prevDayZ, prevDayY], {}, CTO_AGENT_ID, dayNoon) === 'cto-y',
  '今日无任务时回退到最近运行的首席技术官会话（updated 倒序）'
)
assert(
  pickDefaultRoleTask([noTimeCto, prevDayZ], {}, CTO_AGENT_ID, dayNoon) === 'cto-z',
  '回退时无时间会话排最后，不抢占有效会话'
)
assert(
  pickDefaultRoleTask(null, null) === '' && pickDefaultRoleTask([null, { agent: 'lizhengkai_skill' }], {}, '', 10000) === '',
  '非法入参与缺 id 会话不崩溃且返回空串'
)
assert(
  JSON.stringify(filterSessions.map((s) => s && s.id)) === JSON.stringify(['cto-a', 'cto-d', 'dev-a', 'cto-b', 'cto-c', null, 'bad']),
  '默认任务定位不修改入参数组'
)

console.log(`\n共 ${passCount} 项 PASS，${failCount} 项 FAIL`)
