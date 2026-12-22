// 会话关系图纯函数断言（Node 直跑，无测试框架，与项目 verify-*.mjs 同风格）
// 运行方式：node scripts/verify-session-graph.mjs
// 覆盖：状态判定四态与优先级、字段归一容错、耗时与格式化、图谱构建与排序统计、
//       文件挂载、补丁解析（行分类/截断/空）、时间站点聚合与排序、岗位映射与兜底
import {
  GRAPH_STATUS,
  sessionStatusOf,
  buildSessionGraph,
  attachFiles,
  normalizeFiles,
  durationOf,
  formatDuration,
  parseDiffPatch,
  buildTimeStations,
  STATION_BUCKET_MS,
  formatListTime,
  roleKeyOfAgent,
  roleFxOfAgent,
  roleLabelOfAgent,
  roleColorOfAgent,
  CTO_AGENT_ID,
  toSessionList,
  listRunningRoleTasks,
  listRoleTasks,
  listAllRoleTasks,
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

// ===== 用例 7：横向时间站点（方案 K，2026-12-22 用户确认）=====

const DAY_BASE = new Date(2026, 11, 21, 14, 0, 0).getTime()
const MIN = 60 * 1000
const HOUR = 60 * MIN

const stationNode = (over = {}) => ({
  id: 'x', title: '任务', status: 'completed', roleKey: 'frontend', roleLabel: '前端工程师', color: '#409EFF',
  created: DAY_BASE, updated: DAY_BASE + 2 * MIN, durationMs: 5 * MIN, files: [],
  ...over
})

assert(STATION_BUCKET_MS === 3600000, '时间站点桶宽常量固定为 1 小时')

const stEmpty = buildTimeStations([], { now: DAY_BASE })
assert(stEmpty.stations.length === 0 && stEmpty.bucketMs === STATION_BUCKET_MS && stEmpty.defaultKey === '',
  '空子会话返回空站点、默认桶宽 1 小时与空默认 key')
assert(buildTimeStations(null).stations.length === 0 && buildTimeStations('x').stations.length === 0
  && buildTimeStations(undefined).bucketMs === STATION_BUCKET_MS, '非法 children 按空集合处理不崩')
assert(buildTimeStations([null, 'x', 1]).stations.length === 0, '数组内非对象元素被跳过')

// 同一小时聚合、未知时间站点排最前、站点内排序与四态分布
const stationInput = [
  stationNode({ id: 'a1', status: 'completed', created: DAY_BASE, updated: DAY_BASE + 1 * MIN }),
  stationNode({ id: 'a2', status: 'failed', created: DAY_BASE, updated: DAY_BASE + 8 * MIN }),
  stationNode({ id: 'a3', status: 'running', created: DAY_BASE, updated: DAY_BASE + 12 * MIN }),
  stationNode({ id: 'a4', status: 'waiting', created: DAY_BASE, updated: DAY_BASE + 9 * MIN }),
  stationNode({ id: 'a5', status: 'weird', created: DAY_BASE + 59 * MIN, updated: DAY_BASE + 10 * MIN }),
  stationNode({ id: 'a6', status: 'completed', created: null, updated: null })
]
const stationBefore = JSON.stringify(stationInput)
const stationView = buildTimeStations(stationInput, { now: DAY_BASE + 30 * MIN })
assert(JSON.stringify(stationInput) === stationBefore, 'buildTimeStations 不修改入参数组')
assert(stationView.stations.length === 2 && stationView.stations[0].key === 'unknown'
  && stationView.stations[1].key === 't-' + DAY_BASE, '未知时间站点排最前，小时站点按时间升序输出')
const unknownStation = stationView.stations[0]
const timedStation = stationView.stations[1]
assert(unknownStation.start === null && unknownStation.end === null
  && unknownStation.label === '未记录时间' && unknownStation.rangeLabel === '未记录时间',
  '未记录时间站点起止为 null，标签与范围文案为「未记录时间」')
assert(timedStation.count === 5 && timedStation.distribution.completed === 1
  && timedStation.distribution.failed === 1 && timedStation.distribution.running === 1
  && timedStation.distribution.waiting === 2, '同一小时聚合 5 条且四态分布正确（非法状态按 waiting 兜底）')
assert(timedStation.start === DAY_BASE && timedStation.end === DAY_BASE + HOUR, '小时站点起止跨度为整点起 1 小时')
assert(timedStation.status === 'failed', '站点最需关注状态优先取失败')
assert(timedStation.items.map((it) => it.index).join(',') === '1,2,4,3,0',
  '站点内明细按失败→运行中→等待中→已完成排序，同状态最近活动优先，缺失时间排后')
assert(timedStation.items.every((it) => 'index' in it && 'node' in it && 'status' in it && 'activityAt' in it),
  '站点明细字段为 index/node/status/activityAt')
assert(timedStation.label === '14:00' && timedStation.rangeLabel === '14:00–15:00', '同日小时站点标签 14:00，范围标签 14:00–15:00')
assert(stationView.defaultKey === 't-' + DAY_BASE, '默认选中最后一个站点')
assert(stationView.stations.every((st, i) => st.index === i), '站点 index 按输出顺序 0 起编号')

// 站点最需关注状态优先级：失败 > 运行中 > 等待中 > 已完成
const stOf = (list) => buildTimeStations(list, { now: DAY_BASE }).stations[0].status
assert(stOf([stationNode({ status: 'completed' })]) === 'completed', '仅已完成时站点状态为 completed')
assert(stOf([stationNode({ status: 'completed' }), stationNode({ status: 'waiting' })]) === 'waiting', '含等待中（无失败/运行中）站点状态为 waiting')
assert(stOf([stationNode({ status: 'waiting' }), stationNode({ status: 'running' })]) === 'running', '含运行中（无失败）站点状态为 running')
assert(stOf([stationNode({ status: 'running' }), stationNode({ status: 'failed' })]) === 'failed', '含失败时站点状态为 failed')

// 按小时分站（2026-12-22 用户要求）：不同小时各自成站，站点数不设上限，不合并
const hourSpread = []
for (let i = 0; i < 25; i += 1) {
  hourSpread.push(stationNode({ id: 'hs' + i, created: DAY_BASE + i * HOUR + 20 * MIN, updated: DAY_BASE + i * HOUR + 20 * MIN }))
}
const hoursNow = new Date(2026, 11, 21, 23, 59, 0).getTime()
const hoursView = buildTimeStations(hourSpread, { now: hoursNow })
assert(hoursView.stations.length === 25, '跨 25 个小时生成 25 个时间站点（不再有 8 个上限）')
assert(hoursView.bucketMs === HOUR && hoursView.stations.every((st) => st.end - st.start === HOUR),
  '每个站点起止跨度固定为 1 小时')
assert(hoursView.stations.every((st, i, arr) => i === 0 || st.start > arr[i - 1].start), '小时站点按开始时间严格升序')
assert(hoursView.stations.reduce((sum, st) => sum + st.count, 0) === 25, '分站后子会话总数不丢')
assert(hoursView.stations[0].label === '14:00' && hoursView.stations[1].label === '15:00', '小时站点标签取整点 HH:00')
assert(hoursView.stations[24].rangeLabel === '12-22 14:00–15:00', '跨天小时站点标签带月-日')
assert(hoursView.defaultKey === hoursView.stations[hoursView.stations.length - 1].key, '默认站点为最后一个小时站点')

// 整点边界：14:59 属 14 点站，15:00 属 15 点站
const edgeBoundary = buildTimeStations([
  stationNode({ id: 'b1', created: new Date(2026, 11, 21, 14, 59, 59).getTime(), updated: DAY_BASE }),
  stationNode({ id: 'b2', created: new Date(2026, 11, 21, 15, 0, 0).getTime(), updated: DAY_BASE })
], { now: DAY_BASE })
assert(edgeBoundary.stations.length === 2 && edgeBoundary.stations[0].label === '14:00'
  && edgeBoundary.stations[1].label === '15:00', '整点边界按自然小时切分（14:59 归 14 点站，15:00 归 15 点站）')
assert(edgeBoundary.stations[0].items[0].node.id === 'b1' && edgeBoundary.stations[1].items[0].node.id === 'b2',
  '边界子会话落入正确小时站点')

// 同日多个小时站点聚合与非法 now 容错
const sameDayHours = buildTimeStations([
  stationNode({ id: 'c1', created: new Date(2026, 11, 21, 9, 5, 0).getTime(), updated: DAY_BASE }),
  stationNode({ id: 'c2', created: new Date(2026, 11, 21, 9, 55, 0).getTime(), updated: DAY_BASE }),
  stationNode({ id: 'c3', created: new Date(2026, 11, 21, 11, 10, 0).getTime(), updated: DAY_BASE })
], { now: DAY_BASE })
assert(sameDayHours.stations.length === 2 && sameDayHours.stations[0].count === 2
  && sameDayHours.stations[0].label === '09:00' && sameDayHours.stations[1].label === '11:00',
  '同一小时多条聚合、空小时不生成站点')
const badNow = buildTimeStations(hourSpread, { now: NaN })
assert(badNow.stations.length === 25 && badNow.bucketMs === HOUR, '非法 now 不崩溃且仍按小时分站')

// 全部缺失时间时只有未记录时间站点
const onlyUnknown = buildTimeStations([stationNode({ id: 'u1', created: null, updated: null })], { now: DAY_BASE })
assert(onlyUnknown.stations.length === 1 && onlyUnknown.stations[0].key === 'unknown'
  && onlyUnknown.bucketMs === HOUR && onlyUnknown.defaultKey === 'unknown',
  '全部时间缺失时仅生成未记录时间站点，桶宽保持 1 小时')

// 列表时间格式化
assert(formatListTime(DAY_BASE + 12 * MIN, DAY_BASE + 30 * MIN) === '14:12', '同自然日格式化为 HH:mm')
const nextDay = new Date(2026, 11, 22, 0, 10, 0).getTime()
const prevLate = new Date(2026, 11, 21, 23, 50, 0).getTime()
assert(formatListTime(prevLate, nextDay) === '12-21 23:50', '跨自然日格式化为 MM-DD HH:mm')
assert(formatListTime(NaN) === '' && formatListTime(null, nextDay) === '', '非法时间返回空串')
const crossStation = buildTimeStations([stationNode({ created: prevLate, updated: prevLate })], { now: nextDay })
assert(crossStation.stations[0].label === '12-21 23:00'
  && crossStation.stations[0].rangeLabel === '12-21 23:00–12-22 00:00', '跨天小时站点标签与范围均带月-日')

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

// ===== 首席技术官全部任务（2026-12-22 用户要求：时间线看任务的所有时间轨迹，不只是今日任务）=====

const allRoleResult = listAllRoleTasks(roleSessions, roleActive, CTO_AGENT_ID, dayNoon)
assert(
  allRoleResult.map((t) => t.id).join(',') === 'cto-t3,cto-t2,cto-t1,cto-t5,cto-t4',
  '全部任务不限时间范围：跨日与旧已完成会话纳入，按最后运行时间倒序'
)
assert(
  !allRoleResult.some((t) => t.id === 'cto-t6' || t.id === 'dev-t1'),
  '全部任务排除 created 缺失与其他岗位会话'
)
assert(
  allRoleResult.every((t) => t.roleLabel === '首席技术官' && t.statusLabel),
  '全部任务字段口径与今日任务一致（含岗位名与状态文案）'
)
assert(
  listAllRoleTasks([devToday], {}, 'frontend_dev', dayNoon).map((t) => t.id).join(',') === 'dev-t1',
  '全部任务可指定其他岗位'
)
assert(
  listAllRoleTasks(null, null).length === 0 && listAllRoleTasks(undefined, {}, '', dayNoon).length === 0,
  '全部任务非法入参不崩溃且返回空数组'
)
const allBefore = JSON.stringify(roleSessions.map((s) => s && s.id))
listAllRoleTasks(roleSessions, roleActive, CTO_AGENT_ID, dayNoon)
assert(
  JSON.stringify(roleSessions.map((s) => s && s.id)) === allBefore,
  '全部任务筛选不修改入参数组'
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
