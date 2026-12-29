// 会话关系图纯函数断言（Node 直跑，无测试框架，与项目 verify-*.mjs 同风格）
// 运行方式：node scripts/verify-session-graph.mjs
// 覆盖：状态判定四态与优先级、字段归一容错、耗时与格式化、图谱构建与排序统计、
//       文件挂载、补丁解析（行分类/截断/空）、任务级时间线排列与排序、岗位映射与兜底、
//       文档泳道（.md/.mdx 过滤去重、增删值兜底、前 2 篇直出、同分钟多任务按行错开、不改入参）
import {
  GRAPH_STATUS,
  ctoStatusOf,
  sessionStatusOf,
  buildSessionGraph,
  attachFiles,
  normalizeFiles,
  durationOf,
  formatDuration,
  parseDiffPatch,
  buildTaskTimeline,
  TIMELINE_CARD_GAP,
  TIMELINE_CARD_WIDTH,
  TIMELINE_SLOT_WIDTH,
  TIMELINE_COMPACT_SLOT_WIDTH,
  TIMELINE_DAY_GAP,
  taskFailureReason,
  taskResultText,
  lastMessageOf,
  recentMessagesOf,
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
  pickDefaultRoleTask,
  projectNameOfDirectory,
  buildTaskActiveRoleMap,
  buildTaskLatestChildMap,
  taskSheetDescriptionOf,
  taskBriefOfRows,
  groupAgentsOfTask,
  agentKeyOf,
  UNASSIGNED_AGENT,
  docFilesOf,
  buildDocLane,
  DOC_MAX_SHOWN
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
assert(GRAPH_STATUS.executing.label === '执行中' && GRAPH_STATUS.dispatching.label === '下发任务执行中',
  '首席技术官复合状态元数据：执行中 / 下发任务执行中')

// ===== 用例 1b：首席技术官复合状态（2026-12-23 用户口径） =====
assert(ctoStatusOf('running', []) === 'executing', 'ctoStatusOf：当前 agent 执行中 → 执行中（即使无子任务）')
assert(ctoStatusOf('running', ['completed']) === 'executing', 'ctoStatusOf：当前 agent 执行中优先于子任务状态')
assert(ctoStatusOf('completed', []) === 'completed', 'ctoStatusOf：当前 agent 完成且无子任务 → 已完成')
assert(ctoStatusOf('completed', ['completed', 'completed']) === 'completed', 'ctoStatusOf：当前 agent 与全部子任务完成 → 已完成')
assert(ctoStatusOf('completed', ['completed', 'running']) === 'dispatching', 'ctoStatusOf：当前已完成、子任务运行中 → 下发任务执行中')
assert(ctoStatusOf('completed', ['waiting']) === 'dispatching', 'ctoStatusOf：当前已完成、子任务等待中 → 下发任务执行中')
assert(ctoStatusOf('completed', ['completed', 'failed']) === 'failed', 'ctoStatusOf：当前已完成但子任务有失败 → 不标已完成（失败）')
assert(ctoStatusOf('failed', ['running']) === 'failed', 'ctoStatusOf：当前 agent 失败保留失败状态')
assert(ctoStatusOf('waiting', []) === 'waiting', 'ctoStatusOf：当前 agent 等待中保留等待中')
assert(ctoStatusOf(['completed', 'running'], []) === 'executing', 'ctoStatusOf：多条根会话任一执行中 → 执行中')
assert(ctoStatusOf(['completed', 'completed'], ['running']) === 'dispatching', 'ctoStatusOf：多条根会话全完成、子任务处理中 → 下发任务执行中')
assert(ctoStatusOf(['completed', 'completed'], ['completed']) === 'completed', 'ctoStatusOf：多条根会话与子任务全部完成 → 已完成')
assert(ctoStatusOf([], []) === 'waiting', 'ctoStatusOf：无根会话 → 等待中（不崩溃）')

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
assert(graph.root.status === 'completed' && graph.root.ctoStatus === 'dispatching',
  '首席技术官根节点：自身已完成但子任务运行/等待中 → ctoStatus=dispatching（下发任务执行中）')
const ctoDoneGraph = buildSessionGraph({
  root: { id: 'root', agent: 'lizhengkai_skill', outcome: 'succeeded', time: { created: 500, idle: 9000 } },
  children: [{ id: 'c1', agent: 'frontend_dev', outcome: 'succeeded', time: { created: 600, idle: 9000 } }],
  now: 10000
})
assert(ctoDoneGraph.root.ctoStatus === 'completed', '首席技术官根节点：与子任务均完成 → ctoStatus=completed（已完成）')
const ctoBusyGraph = buildSessionGraph({
  root: { id: 'root', agent: 'lizhengkai_skill', time: { created: 500 } },
  children: [{ id: 'c1', agent: 'frontend_dev', outcome: 'succeeded', time: { created: 600, idle: 9000 } }],
  activeMap: { root: { type: 'running' } },
  now: 10000
})
assert(ctoBusyGraph.root.ctoStatus === 'executing', '首席技术官根节点：自身执行中 → ctoStatus=executing（执行中）')
// ===== 2026-12-25：首席技术官根节点展示状态按最新子会话状态显示（用户要求：与任务栏任务卡同口径） =====
assert(
  graph.root.latestChildStatus === 'running' && graph.root.displayStatus === 'running'
    && graph.root.ctoStatus === 'dispatching' && graph.root.status === 'completed',
  '首席技术官根节点展示状态取最新子会话状态（有运行中子会话 → running），ctoStatus 与自身 status 保留不变'
)
assert(
  ctoDoneGraph.root.latestChildStatus === 'completed' && ctoDoneGraph.root.displayStatus === 'completed',
  '首席技术官根节点：最新子会话已完成 → displayStatus=completed'
)
assert(
  ctoBusyGraph.root.latestChildStatus === 'completed' && ctoBusyGraph.root.displayStatus === 'executing',
  '首席技术官根节点：根自身执行中但最新子会话已完成 → 仍显示执行中（根会话运行中优先，不被已完成子会话覆盖）'
)
const ctoFailedGraph = buildSessionGraph({
  root: { id: 'root', agent: 'lizhengkai_skill', outcome: 'failed', time: { created: 500, idle: 600 } },
  children: [{ id: 'c1', agent: 'frontend_dev', outcome: 'succeeded', time: { created: 600, idle: 9000 } }],
  activeMap: {},
  now: 10000
})
assert(
  ctoFailedGraph.root.latestChildStatus === 'completed' && ctoFailedGraph.root.displayStatus === 'failed',
  '首席技术官根节点：根自身失败时保留失败状态，不被已完成子会话覆盖'
)
const ctoNoChildGraph = buildSessionGraph({
  root: { id: 'root', agent: 'lizhengkai_skill', time: { created: 500 } },
  activeMap: { root: { type: 'running' } },
  now: 10000
})
assert(
  ctoNoChildGraph.root.latestChildStatus === '' && ctoNoChildGraph.root.displayStatus === 'executing',
  '首席技术官根节点：无子会话回退复合状态（自身运行中 → executing 执行中）'
)
const ctoLatestOrderGraph = buildSessionGraph({
  root: { id: 'root', agent: 'lizhengkai_skill', outcome: 'succeeded', time: { created: 500, updated: 600 } },
  children: [
    { id: 'old', agent: 'backend_dev', outcome: 'failed', time: { created: 700, updated: 800 } },
    { id: 'new', agent: 'frontend_dev', outcome: 'succeeded', time: { created: 700, updated: 1200 } },
    { id: 'tie-b', agent: 'db_admin', outcome: 'failed', time: { created: 900, updated: 1000 } },
    { id: 'tie-a', agent: 'db_admin', outcome: 'succeeded', time: { created: 900, updated: 1000 } }
  ],
  now: 2000
})
assert(
  ctoLatestOrderGraph.root.latestChildStatus === 'completed' && ctoLatestOrderGraph.root.displayStatus === 'completed',
  '首席技术官根节点最新子会话按 updated 倒序选取（同值按 id 升序）'
)
const nonCtoGraph = buildSessionGraph({ root: { id: 'r2', agent: 'frontend_dev', outcome: 'succeeded' }, children: [], now: 10000 })
assert(nonCtoGraph.root.ctoStatus === undefined && nonCtoGraph.root.displayStatus === undefined, '非首席技术官根节点不写 ctoStatus 与 displayStatus')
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

// ===== 用例 7：任务级时间线（2026-12-22 用户要求：不按小时画网格，按任务数量与任务时间点实时排列）=====

const DAY_BASE = new Date(2026, 11, 21, 14, 0, 0).getTime()
const MIN = 60 * 1000
const HOUR = 60 * MIN

const timelineNode = (over = {}) => ({
  id: 'x', title: '任务', status: 'completed', roleKey: 'frontend', roleLabel: '前端工程师', color: '#409EFF',
  outcome: '', agent: 'frontend_dev', created: DAY_BASE + 8 * MIN, updated: DAY_BASE + 12 * MIN,
  durationMs: 5 * MIN, files: [], ...over
})

assert(TIMELINE_CARD_WIDTH === 188 && TIMELINE_CARD_GAP === 16 && TIMELINE_SLOT_WIDTH === 204,
  '时间线布局常量：卡片宽 188px、间距 16px、任务槽位 204px（不再有每小时像素常量）')

const tlEmpty = buildTaskTimeline([], { now: DAY_BASE })
assert(tlEmpty.items.length === 0 && tlEmpty.trackWidth === 0 && tlEmpty.defaultIndex === -1
  && tlEmpty.slotWidth === TIMELINE_SLOT_WIDTH && !('ticks' in tlEmpty) && !('nowMarker' in tlEmpty),
  '空子会话返回空时间线、无刻度无现在标记且默认选中 -1')
assert(buildTaskTimeline(null).items.length === 0 && buildTaskTimeline('x').items.length === 0
  && buildTaskTimeline(undefined).trackWidth === 0, '非法 children 按空集合处理不崩')
assert(buildTaskTimeline([null, 'x', 1]).items.length === 0, '数组内非对象元素被跳过')

// 任务按时间点排序后等距排列、上下交错，不按小时换算像素
const tlInput = [
  timelineNode({ id: 'a1', status: 'completed', created: DAY_BASE + 8 * MIN, updated: DAY_BASE + 12 * MIN }),
  timelineNode({ id: 'a2', status: 'failed', created: DAY_BASE + 12 * MIN, updated: DAY_BASE + 20 * MIN, outcome: 'failed' }),
  timelineNode({ id: 'a3', status: 'running', created: DAY_BASE + 15 * MIN, updated: DAY_BASE + 30 * MIN }),
  timelineNode({ id: 'a4', status: 'waiting', created: DAY_BASE + 40 * MIN, updated: DAY_BASE + 40 * MIN }),
  timelineNode({ id: 'a5', status: 'weird', created: null, updated: null })
]
const tlBefore = JSON.stringify(tlInput)
const tlView = buildTaskTimeline(tlInput, { now: DAY_BASE + 50 * MIN })
assert(JSON.stringify(tlInput) === tlBefore, 'buildTaskTimeline 不修改入参数组')
assert(tlView.items.length === 5 && tlView.items.every((it, i) => it.index === i),
  '时间线每个任务一个节点，输出按传入下标升序')
assert(tlView.items[0].x === 36 + 204 + 24 && tlView.items[1].x === 36 + 204 + 24 + 204
  && tlView.items[2].x === 36 + 204 + 24 + 2 * 204 && tlView.items[3].x === 36 + 204 + 24 + 3 * 204,
  '未记录时间任务占最前槽位后，当天任务按派发时刻排序等距排列（起点 36px、跨组 24px、槽位 204px）')
assert(tlView.items[4].x === 36 && tlView.items[4].timeLabel === '未记录时间' && tlView.items[4].seq === 0,
  '缺创建时间任务排在最左并标记未记录时间')
// 2026-12-25：时间线节点状态优先取 displayStatus（首席技术官根节点按最新子会话状态显示）
const tlDisplayView = buildTaskTimeline([
  timelineNode({ id: 'root', roleKey: 'cto', status: 'completed', displayStatus: 'running', created: DAY_BASE }),
  timelineNode({ id: 'child', status: 'failed', displayStatus: 'completed', created: DAY_BASE + MIN }),
  timelineNode({ id: 'plain', status: 'waiting', created: DAY_BASE + 2 * MIN })
], { now: DAY_BASE + 5 * MIN })
assert(
  tlDisplayView.items[0].status === 'running'
    && tlDisplayView.items[1].status === 'completed'
    && tlDisplayView.items[2].status === 'waiting',
  '时间线节点状态优先取 displayStatus，无 displayStatus 回退 node.status'
)
const tlExecView = buildTaskTimeline([
  timelineNode({ id: 'root', roleKey: 'cto', status: 'running', displayStatus: 'executing', created: DAY_BASE }),
  timelineNode({ id: 'root2', roleKey: 'cto', status: 'completed', ctoStatus: 'dispatching', displayStatus: 'dispatching', created: DAY_BASE + MIN })
], { now: DAY_BASE + 5 * MIN })
assert(
  tlExecView.items[0].status === 'running' && tlExecView.items[1].status === 'running',
  '时间线节点 executing、dispatching 统一归入 running（复用运行中样式、动效与气泡）'
)
const tlBySeq = tlView.items.slice().sort((a, b) => a.seq - b.seq)
assert(tlBySeq.map((it) => it.side).join(',') === 'down,up,down,up,down'
  && tlView.items.every((it) => it.lane === 1),
  '任务节点按排列顺序上下交错（第 1 条在下侧、第 2 条在上侧），同侧不相邻')
assert(tlView.items[0].timeLabel === '14:08' && tlView.items[3].timeLabel === '14:40',
  '任务时间标签按自然时间格式化 HH:mm 并跟随各自任务')
assert(tlView.trackWidth === 36 + 204 + 24 + 3 * 204 + 15 + TIMELINE_CARD_WIDTH + 36,
  '时间线总宽度只随任务节点与分组间距增长，首尾预留卡片半宽与内边距')

// 任务数量驱动宽度：1 条与 3 条、10 条宽度依次增大且不留小时网格空白
const oneWidth = buildTaskTimeline([timelineNode({ created: DAY_BASE })], { now: DAY_BASE }).trackWidth
const threeWidth = buildTaskTimeline([timelineNode({ created: DAY_BASE }), timelineNode({ created: DAY_BASE + 1 * HOUR }), timelineNode({ created: DAY_BASE + 30 * HOUR })], { now: DAY_BASE }).trackWidth
assert(oneWidth === 36 + 15 + TIMELINE_CARD_WIDTH + 36 && oneWidth < threeWidth,
  '单任务时间线宽度只容纳一张卡片，任务增加才变宽（跨 30 小时也不按小时拉伸）')
const tenInput = []
for (let i = 0; i < 10; i += 1) {
  tenInput.push(timelineNode({ id: 't' + i, created: DAY_BASE + i * HOUR + 5 * MIN, updated: DAY_BASE + i * HOUR + 10 * MIN }))
}
const tenView = buildTaskTimeline(tenInput, { now: DAY_BASE + 9 * HOUR + 20 * MIN })
assert(tenView.items.length === 10 && tenView.trackWidth === 36 + 9 * 204 + 15 + TIMELINE_CARD_WIDTH + 36,
  '10 个任务等距排成一列，总宽度按 9 个槽位计算并横向滚动')
assert(tenView.items.filter((it) => it.side === 'up').length === 5
  && tenView.items.filter((it) => it.side === 'down').length === 5,
  '10 个任务上下两侧各 5 个，交替均衡')

// 动态间距：当天任务 204px，过去天同一天任务紧凑 132px，跨天额外加 24px
const mixNow = new Date(2026, 11, 22, 15, 0, 0).getTime()
const mixInput = [
  timelineNode({ id: 'm1', created: new Date(2026, 11, 20, 8, 0, 0).getTime() }),
  timelineNode({ id: 'm2', created: new Date(2026, 11, 21, 8, 0, 0).getTime() }),
  timelineNode({ id: 'm3', created: new Date(2026, 11, 21, 9, 0, 0).getTime() }),
  timelineNode({ id: 'm4', created: new Date(2026, 11, 22, 9, 0, 0).getTime() }),
  timelineNode({ id: 'm5', created: new Date(2026, 11, 22, 10, 0, 0).getTime() })
]
const mixView = buildTaskTimeline(mixInput, { now: mixNow })
const mixX = mixInput.map((it) => mixView.items.find((x) => x.node.id === it.id))
assert(mixX[0].x === 36 && mixX[1].x === 36 + TIMELINE_SLOT_WIDTH + TIMELINE_DAY_GAP,
  '跨天时额外留出 TIMELINE_DAY_GAP，过去第一天起点为 36')
assert(mixX[2].x === mixX[1].x + TIMELINE_COMPACT_SLOT_WIDTH && mixX[2].compact === true,
  '过去天数同一天的任务按紧凑槽位 132px 排列')
assert(mixX[3].x === mixX[2].x + TIMELINE_SLOT_WIDTH + TIMELINE_DAY_GAP && mixX[3].compact === false,
  '从过去天进入当天时用当天槽位加跨天间隔')
assert(mixX[4].x === mixX[3].x + TIMELINE_SLOT_WIDTH && mixX[4].compact === false,
  '当天任务维持当前 204px 排列风格')
assert(mixView.trackWidth === Math.max(...mixView.items.map((it) => it.x)) + 15 + TIMELINE_CARD_WIDTH + 36,
  '总宽度按最右节点（最新任务）计算，含尾部卡片半宽与内边距')
assert(mixX[4].x > mixX[3].x && mixX[3].x > mixX[1].x && mixX[1].x > mixX[0].x,
  '时间线从左到右按时间升序，最右为最新任务')

// 过去两天的同一天紧凑 vs 当天密集：同 2 条任务，过去组占用更短
const twoPast = buildTaskTimeline([
  timelineNode({ id: 'q1', created: new Date(2026, 11, 20, 8, 0, 0).getTime() }),
  timelineNode({ id: 'q2', created: new Date(2026, 11, 20, 9, 0, 0).getTime() })
], { now: mixNow })
const twoToday = buildTaskTimeline([
  timelineNode({ id: 'w1', created: new Date(2026, 11, 22, 9, 0, 0).getTime() }),
  timelineNode({ id: 'w2', created: new Date(2026, 11, 22, 10, 0, 0).getTime() })
], { now: mixNow })
assert(twoToday.trackWidth - twoPast.trackWidth === TIMELINE_SLOT_WIDTH - TIMELINE_COMPACT_SLOT_WIDTH,
  '同样 2 条任务，过去同一天时间线比当天短 72px')

// 过去天同一天紧凑槽位：相邻任一为同分钟多任务簇时回退为当天槽距（204），避免卡片/气泡横向重叠
const compactDense = buildTaskTimeline([
  timelineNode({ id: 'cd1', created: new Date(2026, 11, 20, 8, 0, 0).getTime() }),
  timelineNode({ id: 'cd2', created: new Date(2026, 11, 20, 8, 0, 30).getTime() }),
  timelineNode({ id: 'cd3', created: new Date(2026, 11, 20, 8, 5, 0).getTime() }),
  timelineNode({ id: 'cd4', created: new Date(2026, 11, 20, 8, 10, 0).getTime() }),
  timelineNode({ id: 'cd5', created: new Date(2026, 11, 20, 8, 15, 0).getTime() }),
  timelineNode({ id: 'cd6', created: new Date(2026, 11, 20, 8, 15, 20).getTime() })
], { now: mixNow })
const cdById = Object.fromEntries(compactDense.items.map((it) => [it.node.id, it]))
assert(
  cdById.cd1.x === 36 && cdById.cd2.x === 36
    && cdById.cd3.x === 36 + TIMELINE_SLOT_WIDTH
    && cdById.cd4.x === cdById.cd3.x + TIMELINE_COMPACT_SLOT_WIDTH
    && cdById.cd5.x === cdById.cd4.x + TIMELINE_SLOT_WIDTH
    && cdById.cd6.x === cdById.cd5.x,
  '过去天同一天：多任务簇相邻槽位回退为当天槽距 204px，两个单任务簇之间仍保持紧凑 132px'
)
assert(
  cdById.cd3.compact === false && cdById.cd4.compact === true
    && cdById.cd5.compact === false && cdById.cd2.compact === false,
  '回退槽距的簇 compact 标记为 false，仅纯单任务相邻的紧凑槽位为 true'
)

// 同一分钟多个任务共享同一横坐标并沿纵轴上下两列叠加（2026-12-24 用户要求：同分钟任务横轴叠加纵轴）
const dense = [
  timelineNode({ id: 'd1', created: DAY_BASE }),
  timelineNode({ id: 'd2', created: DAY_BASE }),
  timelineNode({ id: 'd3', created: DAY_BASE }),
  timelineNode({ id: 'd4', created: DAY_BASE })
]
const denseView = buildTaskTimeline(dense, { now: DAY_BASE + 10 * MIN })
assert(
  denseView.items.every((it) => it.x === 36)
    && denseView.items.map((it) => it.seq).join(',') === '0,1,2,3'
    && denseView.trackWidth === 36 + 15 + TIMELINE_CARD_WIDTH + 36,
  '同一分钟的任务共享同一横坐标、只占一个时间点槽位（总宽按一张卡片计算）'
)
assert(
  denseView.items.map((it) => `${it.side}:${it.lane}`).join(',') === 'down:1,up:1,down:2,up:2',
  '同一分钟簇内上下两列交错叠加：第 1 个下 1 层、第 2 个上 1 层、第 3 个下 2 层、第 4 个上 2 层'
)
assert(
  denseView.items.every((it, i) => it.dotX === 36 + i * 10)
    && new Set(denseView.items.map((it) => it.dotX)).size === 4,
  '同一分钟簇内圆点沿轴向右依次错开（步距 10px），仍可逐个点选'
)
assert(
  denseView.items.filter((it) => it.isTimeLeader).length === 1 && denseView.items[0].isTimeLeader === true
    && denseView.items.every((it) => it.timeLabel === '14:00'),
  '同一时间点只由簇首显示一个时间标签，其余成员共用该时间'
)

// 同分钟按分钟粒度归簇：同分钟内秒级差异也合并；跨分钟边界（xx:59 → xx+1:00）分属两个时间点
const sameMinuteSecs = buildTaskTimeline([
  timelineNode({ id: 's1', created: DAY_BASE + 10 * 1000 }),
  timelineNode({ id: 's2', created: DAY_BASE + 55 * 1000 })
], { now: DAY_BASE + 2 * MIN })
assert(
  sameMinuteSecs.items.every((it) => it.x === 36)
    && sameMinuteSecs.items.map((it) => `${it.side}:${it.lane}`).join(',') === 'down:1,up:1',
  '同一分钟内不同秒的任务归入同一时间点并上下叠加'
)
const minuteEdge = buildTaskTimeline([
  timelineNode({ id: 'e1', created: DAY_BASE + 59 * 1000 }),
  timelineNode({ id: 'e2', created: DAY_BASE + 60 * 1000 })
], { now: DAY_BASE + 3 * MIN })
assert(
  minuteEdge.items[0].x === 36 && minuteEdge.items[1].x === 36 + TIMELINE_SLOT_WIDTH
    && minuteEdge.items.every((it) => it.lane === 1),
  '跨分钟边界的任务分属两个时间点，按槽位等距排列不叠加'
)

// 同分钟簇只占一个槽位：簇后下一个不同分钟从簇心 + slotWidth 开始；单任务簇按簇序号上下交替
const afterCluster = buildTaskTimeline([
  timelineNode({ id: 'a1', created: DAY_BASE }),
  timelineNode({ id: 'a2', created: DAY_BASE }),
  timelineNode({ id: 'a3', created: DAY_BASE }),
  timelineNode({ id: 'a4', created: DAY_BASE + 5 * MIN })
], { now: DAY_BASE + 10 * MIN })
const afterById = Object.fromEntries(afterCluster.items.map((it) => [it.node.id, it]))
assert(
  afterById.a1.x === 36 && afterById.a2.x === 36 && afterById.a3.x === 36
    && afterById.a4.x === 36 + TIMELINE_SLOT_WIDTH,
  '同分钟簇只占一个时间点槽位，下一个不同分钟接在其后一个槽位'
)
assert(
  afterById.a1.lane === 1 && afterById.a2.lane === 1 && afterById.a3.lane === 2
    && afterById.a4.side === 'up' && afterById.a4.lane === 1,
  '同分钟簇后不同分钟仍按时间点序号上下交替（簇序号为 1 的单任务在上侧 lane 1）'
)

// 大量同分钟任务：上下层数继续增大，圆点步距自适应限制总跨度
const manySame = []
for (let i = 0; i < 12; i += 1) manySame.push(timelineNode({ id: 'n' + i, created: DAY_BASE }))
const manyView = buildTaskTimeline(manySame, { now: DAY_BASE + 10 * MIN })
assert(
  manyView.items.every((it) => it.x === 36)
    && Math.max(...manyView.items.map((it) => it.lane)) === 6
    && manyView.items.filter((it) => it.side === 'up' && it.lane === 6).length === 1
    && manyView.items[11].dotX - manyView.items[0].dotX <= 100,
  '同分钟任务超过两层时 lane 继续递增（12 个任务到第 6 层），圆点总错开跨度不超过 100px'
)

// 默认选中：失败 > 运行中 > 等待中 > 已完成；同状态取创建时间最近
const defaultPick = buildTaskTimeline([
  timelineNode({ id: 'p1', status: 'completed', created: DAY_BASE + 5 * MIN }),
  timelineNode({ id: 'p2', status: 'waiting', created: DAY_BASE + 6 * MIN }),
  timelineNode({ id: 'p3', status: 'failed', created: DAY_BASE + 7 * MIN, outcome: 'failed' }),
  timelineNode({ id: 'p4', status: 'failed', created: DAY_BASE + 9 * MIN, outcome: 'failed' })
], { now: DAY_BASE + 20 * MIN })
assert(defaultPick.defaultIndex === 3, '默认选中失败任务中创建时间最近的一条')
const defaultRun = buildTaskTimeline([
  timelineNode({ id: 'r1', status: 'completed', created: DAY_BASE + 5 * MIN }),
  timelineNode({ id: 'r2', status: 'running', created: DAY_BASE + 6 * MIN }),
  timelineNode({ id: 'r3', status: 'waiting', created: DAY_BASE + 7 * MIN })
], { now: DAY_BASE + 20 * MIN })
assert(defaultRun.defaultIndex === 1, '无失败任务时默认选中运行中任务')

// 跨天任务时间标签带月-日；非法参数兜底
const crossDay = buildTaskTimeline([
  timelineNode({ created: new Date(2026, 11, 21, 23, 30, 0).getTime(), updated: new Date(2026, 11, 22, 0, 10, 0).getTime() }),
  timelineNode({ created: new Date(2026, 11, 22, 0, 10, 0).getTime(), updated: new Date(2026, 11, 22, 0, 20, 0).getTime() })
], { now: new Date(2026, 11, 22, 0, 20, 0).getTime() })
assert(crossDay.items[0].timeLabel === '12-21 23:30' && crossDay.items[1].timeLabel === '00:10',
  '跨天任务时间标签：非当日带月-日，当日仅 HH:mm')
const badTimeline = buildTaskTimeline([timelineNode({})], { now: NaN, slotWidth: 'x' })
assert(badTimeline.items.length === 1 && badTimeline.slotWidth === TIMELINE_SLOT_WIDTH,
  '非法 now / slotWidth 回退默认值不崩溃')
const wideSlot = buildTaskTimeline([
  timelineNode({ created: DAY_BASE }),
  timelineNode({ created: DAY_BASE + 1 * MIN })
], { now: DAY_BASE, slotWidth: 260 })
assert(wideSlot.slotWidth === 260 && wideSlot.items[0].x === 36 && wideSlot.items[1].x === 36 + 260,
  '自定义槽位间距按入参计算相邻不同分钟时间点坐标')

// 全部缺失时间：按原下标等距排列，标签均为未记录时间
const allUntimed = buildTaskTimeline([
  timelineNode({ created: null, updated: null }),
  timelineNode({ created: null, updated: null })
], { now: DAY_BASE + 10 * MIN })
assert(allUntimed.items.length === 2 && allUntimed.items[0].x === 36 && allUntimed.items[1].x === 240
  && allUntimed.items.every((it) => it.timeLabel === '未记录时间'),
  '全部缺失时间时按原下标等距排列并标记未记录时间')

// 失败原因文案
assert(taskFailureReason({ status: 'completed' }) === '' && taskFailureReason({ status: 'running' }) === '',
  '非失败状态无失败原因')
assert(taskFailureReason({ status: 'failed', outcome: 'interrupted' }) === '会话被中断，任务未完成',
  '失败原因为会话中断时给出中断文案')
assert(taskFailureReason({ status: 'failed', outcome: 'failed' }).includes('会话执行失败'),
  '失败原因为 outcome=failed 时给出执行失败文案')
assert(taskFailureReason({ status: 'failed', outcome: '', error: '  断言失败：金额为负  ' }) === '断言失败：金额为负',
  '节点带 error 文案时优先使用并去首尾空格')
assert(taskFailureReason({ status: 'failed' }) === '任务执行失败，会话未返回具体原因'
  && taskFailureReason(null) === '' && taskFailureReason('x') === '',
  '失败原因缺失或非法入参有兜底文案且不崩溃')

// 执行结果文案
assert(taskResultText({ status: 'running', durationMs: 5 * MIN }) === '正在执行，已运行 5 分', '运行中任务执行结果带已运行耗时')
assert(taskResultText({ status: 'waiting' }) === '尚未开始执行，等待执行', '等待中任务执行结果说明等待')
const failedRes = taskResultText({ status: 'failed', durationMs: 3 * MIN, files: [{ file: 'a' }] })
assert(failedRes.includes('执行失败') && failedRes.includes('耗时 3 分') && failedRes.includes('生成 1 个文件'),
  '失败任务执行结果包含失败、耗时与文件数')
assert(taskResultText({ status: 'completed', durationMs: 2 * MIN, files: [] }).includes('无文件变更'),
  '已完成且无文件的任务执行结果标注无文件变更')
assert(taskResultText({ status: 'completed', durationMs: 2 * MIN, files: [{ file: 'a' }, { file: 'b' }] }).includes('生成 2 个文件'),
  '已完成任务执行结果包含生成文件数')
assert(taskResultText(null) === '暂无执行结果' && taskResultText('x') === '暂无执行结果', '非法节点执行结果返回兜底文案')

// 列表时间格式化
assert(formatListTime(DAY_BASE + 12 * MIN, DAY_BASE + 30 * MIN) === '14:12', '同自然日格式化为 HH:mm')
const nextDay = new Date(2026, 11, 22, 0, 10, 0).getTime()
const prevLate = new Date(2026, 11, 21, 23, 50, 0).getTime()
assert(formatListTime(prevLate, nextDay) === '12-21 23:50', '跨自然日格式化为 MM-DD HH:mm')
assert(formatListTime(NaN) === '' && formatListTime(null, nextDay) === '', '非法时间返回空串')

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

// ===== 最后一次会话内容（2026-12-22 用户要求）=====

const msgOld = { id: 'm1', type: 'assistant', time: { created: 1000 }, content: [{ type: 'text', text: '旧回复' }] }
const msgTool = { id: 'm2', type: 'assistant', time: { created: 2000 }, content: [{ type: 'tool', id: 't1', name: 'bash' }] }
const msgNew = {
  id: 'm3',
  type: 'assistant',
  time: { created: 3000 },
  content: [
    { type: 'reasoning', text: '先想一想' },
    { type: 'text', text: '第一段' },
    { type: 'tool', id: 't2', name: 'read' },
    { type: 'text', text: '第二段' }
  ]
}
const lastRows = [msgOld, msgTool, msgNew]
const lastRowsBefore = JSON.stringify(lastRows)
const lastHit = lastMessageOf(lastRows)
assert(
  lastHit?.id === 'm3' && lastHit?.text === '第一段\n第二段',
  '最后一次会话取时间最新的带正文消息并拼接 text 段（跳过思考与工具段）'
)
assert(
  lastHit?.role === 'assistant' && lastHit?.roleLabel === '助手' && lastHit?.created === 3000,
  '最后一次会话返回角色、角色文案与时间'
)
assert(
  lastMessageOf([msgNew, msgOld])?.id === 'm3',
  '输入乱序时按 time.created 取最新消息'
)
assert(
  lastMessageOf([msgTool]) === null && lastMessageOf([]) === null && lastMessageOf(null) === null
    && lastMessageOf('bad') === null,
  '仅工具调用、空数组与非法入参返回 null'
)
assert(
  lastMessageOf([{ id: 'blank', type: 'assistant', time: { created: 1 }, content: [{ type: 'text', text: '   ' }] }]) === null,
  '空白文本消息不视为最后一次会话内容'
)
const lastUser = lastMessageOf([{ id: 'u1', type: 'user', time: { created: 10 }, content: [{ type: 'text', text: '  请处理  ' }] }])
assert(
  lastUser?.roleLabel === '用户' && lastUser?.text === '请处理',
  '用户消息角色文案为「用户」且正文去首尾空白'
)
const lastUnknownRole = lastMessageOf([{ id: 'x1', time: { created: 10 }, content: [{ type: 'text', text: '系统通知' }] }])
assert(
  lastUnknownRole?.role === '' && lastUnknownRole?.roleLabel === '会话',
  '未知角色文案兜底「会话」'
)
assert(
  lastMessageOf([{ id: 'n1', type: 'assistant', content: [{ type: 'text', text: '无时间' }] }])?.created === null,
  '时间缺失消息 created 归一为 null'
)
assert(
  lastMessageOf([
    { id: 'no-time', type: 'assistant', content: [{ type: 'text', text: '无时间' }] },
    msgOld
  ])?.id === 'm1',
  '时间缺失消息排在有效时间之后，不抢占最新'
)
assert(
  lastMessageOf([{ id: 'long', type: 'assistant', time: { created: 1 }, content: [{ type: 'text', text: '1234567890' }] }], 4)?.text === '1234…',
  '正文超过 maxChars 截断并附省略号'
)
assert(
  lastMessageOf([{ id: 'full', type: 'assistant', time: { created: 1 }, content: [{ type: 'text', text: '1234' }] }], 0)?.text === '1234',
  'maxChars 非法时不截断正文'
)
assert(
  JSON.stringify(lastRows) === lastRowsBefore,
  '最后一次会话内容选择不修改入参数组'
)

// ===== 项目名口径与任务活跃子会话岗位映射（2026-12-23 方案 A 追加需求） =====

assert(
  projectNameOfDirectory('/Users/lizhengkai/Desktop/WorkStation/AgentManangeUI') === 'AgentManangeUI'
    && projectNameOfDirectory('/Users/a/proj/') === 'proj'
    && projectNameOfDirectory('C:\\work\\bitex-otc') === 'bitex-otc',
  'projectNameOfDirectory 取目录末段名（兼容末尾斜杠与反斜杠）'
)
assert(
  projectNameOfDirectory('') === '' && projectNameOfDirectory(null) === ''
    && projectNameOfDirectory(123) === '' && projectNameOfDirectory('/') === ''
    && projectNameOfDirectory('/a/./b/..') === 'b',
  'projectNameOfDirectory 非法入参/根目录回退空串，忽略 . 与 .. 段'
)
const roleTaskWithDir = listAllRoleTasks(
  [{
    id: 't-dir',
    title: '带项目目录任务',
    agent: 'lizhengkai_skill',
    time: { created: 1000, updated: 2000 },
    location: { directory: '/Users/lizhengkai/Desktop/WorkStation/AgentManangeUI' }
  }],
  {},
  'lizhengkai_skill',
  5000
)
assert(
  roleTaskWithDir.length === 1 && roleTaskWithDir[0].directory === '/Users/lizhengkai/Desktop/WorkStation/AgentManangeUI',
  'listAllRoleTasks 任务项携带会话 location.directory'
)
const roleTaskNoDir = listAllRoleTasks(
  [{ id: 't-nodir', title: '无目录', agent: 'lizhengkai_skill', time: { created: 1000, updated: 2000 } }],
  {},
  'lizhengkai_skill',
  5000
)
assert(
  roleTaskNoDir.length === 1 && roleTaskNoDir[0].directory === '',
  '会话缺少 location 时 directory 归一为空串'
)

const activeRoleMap = buildTaskActiveRoleMap(
  [
    { id: 'p1', agent: 'lizhengkai_skill', time: { created: 100, updated: 100 } },
    { id: 'c-done', parentID: 'p1', agent: 'backend_dev', time: { created: 110, updated: 900 }, outcome: 'succeeded' },
    { id: 'c-run', parentID: 'p1', agent: 'frontend_dev', time: { created: 120, updated: 200 }, time2: null },
    { id: 'p2', agent: 'lizhengkai_skill', time: { created: 100, updated: 100 } },
    { id: 'c-old', parentID: 'p2', agent: 'db_admin', time: { created: 110, updated: 300 }, outcome: 'succeeded' },
    { id: 'c-new', parentID: 'p2', agent: 'penetration_test', time: { created: 120, updated: 800 }, outcome: 'succeeded' },
    { id: 'p3', agent: 'lizhengkai_skill', time: { created: 100, updated: 100 } },
    { id: 'c-tie-a', parentID: 'p3', agent: 'db_admin', time: { created: 400, updated: 500 }, outcome: 'succeeded' },
    { id: 'c-tie-b', parentID: 'p3', agent: 'git_admin', time: { created: 500 }, outcome: 'succeeded' },
    { id: 'self-parent', parentID: 'self-parent', agent: 'backend_dev', time: { created: 1, updated: 1 } },
    { id: 'no-parent', agent: 'backend_dev', time: { created: 1, updated: 1 } },
    null,
    'bad'
  ],
  { 'c-run': { type: 'running' } }
)
assert(
  activeRoleMap.p1 && activeRoleMap.p1.roleKey === 'frontend' && activeRoleMap.p1.sessionID === 'c-run',
  '同一任务多个子会话时运行中子会话优先取岗位'
)
assert(
  activeRoleMap.p2 && activeRoleMap.p2.roleKey === 'tester' && activeRoleMap.p2.sessionID === 'c-new',
  '无运行中子会话时取最新更新的子会话岗位'
)
assert(
  activeRoleMap.p3 && activeRoleMap.p3.sessionID === 'c-tie-a' && activeRoleMap.p3.roleKey === 'dba',
  '子会话活动时间相同时按 id 升序取第一条岗位'
)
assert(
  !Object.prototype.hasOwnProperty.call(activeRoleMap, 'self-parent')
    && !Object.prototype.hasOwnProperty.call(activeRoleMap, 'no-parent')
    && !Object.prototype.hasOwnProperty.call(activeRoleMap, ''),
  '自引用、缺 parentID 与非法项不进入岗位映射'
)
assert(
  Object.getPrototypeOf(activeRoleMap) === null,
  '岗位映射使用 null 原型对象，避免父任务 id 命中原型链键'
)
assert(
  JSON.stringify(buildTaskActiveRoleMap(null, null)) === '{}'
    && JSON.stringify(buildTaskActiveRoleMap([{ id: '', parentID: 'p' }], {})) === '{}',
  '岗位映射对非法入参安全兜底为空映射'
)
assert(
  buildTaskActiveRoleMap(
    [{ id: 'c1', parentID: 'p', agent: 'unknown_agent', time: { created: 1, updated: 2 } }],
    {}
  ).p.roleKey === '',
  '未识别 agent 的子会话岗位 key 回退空串（调用方再回退首席技术官）'
)
assert(
  listAllRoleTasks(
    [{ id: 'p', agent: 'lizhengkai_skill', time: { created: 1, updated: 2 } }],
    {},
    'lizhengkai_skill',
    10
  )[0].directory === '',
  '目录字段缺失不影响任务列表原有字段'
)

// ===== 2026-12-25：任务最新子会话映射（任务栏任务状态按最新子会话状态显示） =====
const latestChildMap = buildTaskLatestChildMap(
  [
    { id: 'p1', agent: 'lizhengkai_skill', time: { created: 100, updated: 100 } },
    { id: 'c-done', parentID: 'p1', agent: 'backend_dev', time: { created: 110, updated: 900 }, outcome: 'succeeded' },
    { id: 'c-run', parentID: 'p1', agent: 'frontend_dev', time: { created: 120, updated: 200 } },
    { id: 'p2', agent: 'lizhengkai_skill', time: { created: 100, updated: 100 } },
    { id: 'c-old', parentID: 'p2', agent: 'db_admin', time: { created: 110, updated: 300 }, outcome: 'succeeded' },
    { id: 'c-new', parentID: 'p2', agent: 'penetration_test', time: { created: 120, updated: 800 }, outcome: 'succeeded' },
    { id: 'p3', agent: 'lizhengkai_skill', time: { created: 100, updated: 100 } },
    { id: 'c-fail', parentID: 'p3', agent: 'git_admin', time: { created: 400, updated: 500 }, outcome: 'failed' },
    { id: 'p4', agent: 'lizhengkai_skill', time: { created: 100, updated: 100 } },
    { id: 'c-wait', parentID: 'p4', agent: 'backend_dev', time: { created: 400, updated: 500 } },
    { id: 'self-parent', parentID: 'self-parent', agent: 'backend_dev', time: { created: 1, updated: 1 } },
    { id: 'no-parent', agent: 'backend_dev', time: { created: 1, updated: 1 } },
    null,
    'bad'
  ],
  { 'c-run': { type: 'running' } },
  1000
)
assert(
  latestChildMap.p1 && latestChildMap.p1.sessionID === 'c-run' && latestChildMap.p1.status === 'running'
    && latestChildMap.p1.roleKey === 'frontend' && latestChildMap.p1.durationMs === 880,
  '最新子会话映射：运行中子会话优先，带状态与运行耗时'
)
assert(
  latestChildMap.p2 && latestChildMap.p2.sessionID === 'c-new' && latestChildMap.p2.status === 'completed',
  '最新子会话映射：无运行中时取最新更新子会话，状态为 completed'
)
assert(
  latestChildMap.p3 && latestChildMap.p3.status === 'failed'
    && latestChildMap.p4 && latestChildMap.p4.status === 'waiting',
  '最新子会话映射：失败与等待中状态分辨正确'
)
assert(
  !Object.prototype.hasOwnProperty.call(latestChildMap, 'self-parent')
    && !Object.prototype.hasOwnProperty.call(latestChildMap, 'no-parent')
    && JSON.stringify(buildTaskLatestChildMap(null, null)) === '{}'
    && Object.getPrototypeOf(buildTaskLatestChildMap([], {})) === null,
  '最新子会话映射：自引用/缺 parentID/非法入参不进入，null 原型且空入参安全'
)
assert(
  buildTaskActiveRoleMap(
    [{ id: 'c1', parentID: 'p', agent: 'unknown_agent', time: { created: 1, updated: 2 } }],
    {}
  ).p.sessionID === 'c1',
  '活跃子会话岗位映射复用最新子会话选取口径（行为不变）'
)

// ===== 用例：任务说明提取（根会话首条用户消息里的任务描述）=====

const taskSheet = [
  '请按下方任务单执行，队长负责拆解调度，队员按各自岗位职责承接子任务。',
  '',
  '# 任务单：会话关系图优化',
  '',
  '- 队员：lizhengkai_skill、frontend_dev',
  '',
  '## 任务描述',
  '',
  '把顶部任务说明改为当前任务本身的说明。',
  '第二行要求也要保留。',
  '',
  '## 执行建议',
  '',
  '- 队长负责拆解与调度'
].join('\n')

assert(
  taskSheetDescriptionOf(taskSheet) === '把顶部任务说明改为当前任务本身的说明。\n第二行要求也要保留。',
  '任务单「## 任务描述」段提取到下一个标题前（保留段内换行）'
)
assert(
  taskSheetDescriptionOf('## 任务描述\r\n\r\nWindows 换行也要识别\r\n\r\n## 执行建议\r\n- x') === 'Windows 换行也要识别',
  '任务描述提取兼容 CRLF 换行'
)
assert(
  taskSheetDescriptionOf('## 任务描述') === '' && taskSheetDescriptionOf('') === '' && taskSheetDescriptionOf(null) === '',
  '任务描述段为空/无段/非字符串返回空串'
)
assert(
  taskBriefOfRows([
    { id: 'a1', type: 'assistant', time: { created: 1 }, content: [{ type: 'text', text: '助手先说话' }] },
    { id: 'u1', type: 'user', time: { created: 2 }, content: [{ type: 'text', text: taskSheet }] },
    { id: 'u2', type: 'user', time: { created: 3 }, content: [{ type: 'text', text: '后续追问' }] }
  ]) === '把顶部任务说明改为当前任务本身的说明。\n第二行要求也要保留。',
  '任务说明取首条 user 消息的任务描述（跳过助手消息与后续用户追问）'
)
assert(
  taskBriefOfRows([{ id: 'u1', type: 'user', time: { created: 2 }, text: taskSheet }]) === '把顶部任务说明改为当前任务本身的说明。\n第二行要求也要保留。',
  '任务说明兼容新接口扁平 text 字段的消息形态'
)
assert(
  taskBriefOfRows([{ id: 'u1', type: 'user', time: { created: 2 }, content: [{ type: 'text', text: '直接提问没有任务单结构' }] }]) === '直接提问没有任务单结构',
  '首条用户消息没有任务描述段时回退整条正文'
)
assert(
  taskBriefOfRows([{ id: 'u1', type: 'user', time: { created: 2 }, content: [{ type: 'text', text: '## 任务描述\n\n## 执行建议\n- x' }] }]).startsWith('## 任务描述'),
  '任务描述段为空时回退整条首条消息正文'
)
assert(
  taskBriefOfRows([{ id: 'a1', type: 'assistant', content: [{ type: 'text', text: '只有助手消息' }] }]) === ''
    && taskBriefOfRows([{ id: 'u1', type: 'user', content: [{ type: 'text', text: '   ' }] }]) === ''
    && taskBriefOfRows([]) === '' && taskBriefOfRows(null) === '' && taskBriefOfRows('bad') === '',
  '无 user 消息/空白正文/非法入参的任务说明返回空串'
)
assert(
  lastMessageOf([{ id: 'm-v2', type: 'assistant', time: { created: 1 }, text: '新接口正文' }])?.text === '新接口正文',
  'lastMessageOf 兼容新接口扁平 text 字段'
)

// ===== groupAgentsOfTask（2026-12-24：任务时间线左上角各 agent 小头像与子任务数） =====
{
  const nodes = [
    { agent: 'frontend_dev', status: 'completed' },
    { agent: 'frontend_dev', status: 'running' },
    { agent: 'backend_dev', status: 'failed' },
    { agent: 'lizhengkai_skill', status: 'waiting' },
    { agent: '', status: 'completed' },
    { agent: 'unknown_agent', status: 'executing' }
  ]
  const before = JSON.stringify(nodes)
  const groups = groupAgentsOfTask(nodes)
  assert(JSON.stringify(nodes) === before, 'groupAgentsOfTask 不修改入参数组')
  assert(groups.length === 5 && groups[0].agent === 'frontend_dev' && groups[0].count === 2, 'groupAgentsOfTask 按 agent 分组计数并按数量降序')
  assert(groups[0].roleKey === 'frontend' && groups[0].running === 1, '分组带岗位 key 并统计运行中数量（running 计入）')
  assert(groups.find((g) => g.agent === 'backend_dev')?.failed === 1, '分组统计失败任务数')
  assert(groups.find((g) => g.agent === 'unknown_agent')?.roleKey === '', '未映射 agent 的 roleKey 为空串')
  assert(groups.find((g) => g.agent === UNASSIGNED_AGENT)?.count === 1, '空 agent 归入未指派分组')
  assert(groupAgentsOfTask([]).length === 0 && groupAgentsOfTask(null).length === 0 && groupAgentsOfTask('bad').length === 0, '空/非法入参返回空数组')
  assert(groupAgentsOfTask([{ agent: 'db_admin', status: 'executing' }])[0].running === 1, 'executing 状态计入运行中')
}

// ===== 首席技术官根会话划入时间线（2026-12-24 v1.2 用户确认：按创建时间排、计入统计） =====
{
  const root = { id: 'root', title: '根任务', agent: 'lizhengkai_skill', status: 'completed', created: 1000, updated: 1500 }
  const kids = [
    { id: 'c1', title: '子任务 1', agent: 'frontend_dev', status: 'completed', created: 61000, updated: 62000 },
    { id: 'c2', title: '子任务 2', agent: 'backend_dev', status: 'running', created: 121000, updated: 122000 }
  ]
  const tl = buildTaskTimeline([root, ...kids], { now: 180000 })
  const byId = Object.fromEntries(tl.items.map((it) => [it.node.id, it]))
  assert(
    tl.items.length === 3 && byId.root && byId.c1 && byId.c2,
    '根会话并入节点数组后出现在时间线中（共 3 个节点）'
  )
  assert(
    byId.root.x < byId.c1.x && byId.c1.x < byId.c2.x,
    '根会话按创建时间定位（最早创建，排在时间线最左）'
  )
  assert(
    byId.root.index === 0 && tl.items.some((it) => it.node.id === 'root' && it.status === 'completed'),
    '根会话节点保留原状态与下标，可被选中查看详情'
  )
  const groups = groupAgentsOfTask([root, ...kids])
  const cto = groups.find((g) => g.agent === 'lizhengkai_skill')
  assert(
    cto && cto.count === 1 && cto.roleKey === 'cto',
    '首席技术官根会话计入头像组统计（count 1，岗位 cto）'
  )
}

// ===== agentKeyOf（2026-12-24：头像筛选与分组共用归属口径） =====
assert(
  agentKeyOf({ agent: 'frontend_dev' }) === 'frontend_dev'
    && agentKeyOf({ agent: '' }) === UNASSIGNED_AGENT
    && agentKeyOf({ agent: '   ' }) === UNASSIGNED_AGENT
    && agentKeyOf({ agent: null }) === UNASSIGNED_AGENT
    && agentKeyOf(null) === UNASSIGNED_AGENT
    && agentKeyOf('bad') === UNASSIGNED_AGENT,
  'agentKeyOf 合法 agent 原样返回，空/空白/非字符串/非对象归入未指派'
)

// ===== recentMessagesOf（2026-12-24：详情卡右侧「最近会话」面板，最近 N 条带正文消息） =====
{
  const rows = [
    { id: 'm1', type: 'assistant', time: { created: 1000 }, content: [{ type: 'text', text: '  收到任务，开始定位相关文件  ' }] },
    { id: 'm2', type: 'user', time: { created: 3000 }, text: '把任务标题栏整栏去掉' },
    { id: 'm3', type: 'assistant', time: { created: 2000 }, content: [{ type: 'reasoning', text: '思考过程' }] },
    { id: 'm4', type: 'assistant', time: { created: 2500 }, content: [{ type: 'text', text: '正在分析组件依赖，准备修改代码并补充测试' }] },
    { id: 'm5', type: 'user' },
    { id: 'm6', type: 'assistant', time: { created: 3500 }, text: '最新一条' }
  ]
  const list = recentMessagesOf(rows, 10, 3)
  assert(list.length === 3, 'recentMessagesOf 按 limit 截取最近条数（默认最多 5 条）')
  assert(list[0].id === 'm6' && list[1].id === 'm2' && list[2].id === 'm4', 'recentMessagesOf 按 time.created 倒序排列（最新在前）')
  assert(list.every((m) => m.text), 'recentMessagesOf 跳过仅思考/工具调用与无正文消息')
  assert(list[0].role === 'assistant' && list[0].roleLabel === '助手' && list[1].roleLabel === '用户', 'recentMessagesOf 给出角色与中文角色文案')
  assert(list[2].text === '正在分析组件依赖，准…' && list[0].text === '最新一条', 'recentMessagesOf 超过 maxChars 截断并附省略号，未超不截断')
  assert(list[0].created === 3500 && list[1].created === 3000, 'recentMessagesOf 保留消息时间戳')
  assert(recentMessagesOf(rows).length === 4 && recentMessagesOf(rows)[0].id === 'm6', 'recentMessagesOf 默认最多返回 5 条且过滤无正文消息')
  const noTime = [
    { id: 't2', type: 'assistant', text: '有时间' },
    { id: 't0', type: 'user', text: '无时间一' },
    { id: 't1', type: 'user', text: '无时间二', time: { created: 500 } }
  ]
  const ordered = recentMessagesOf(noTime)
  assert(ordered[0].id === 't1' && ordered[1].id === 't2' && ordered[2].id === 't0', 'recentMessagesOf 时间缺失排最后，同为缺失按输入顺序稳定')
  assert(recentMessagesOf(null).length === 0 && recentMessagesOf('bad').length === 0 && recentMessagesOf([]).length === 0, 'recentMessagesOf 空/非法入参返回空数组')
  const badLimit = recentMessagesOf(rows, -1, -3)
  assert(badLimit.length === 4 && badLimit[0].text === '最新一条', 'recentMessagesOf 非法 maxChars 不截断、非法 limit 按 5')
  const before = JSON.stringify(rows)
  recentMessagesOf(rows, 10, 3)
  assert(JSON.stringify(rows) === before, 'recentMessagesOf 不修改入参数组')
}

// ===== 文档泳道（2026-12-24：时间线任务轴下方按任务对齐展示 .md/.mdx 产出文档） =====
// 文档泳道：过滤 .md/.mdx、去重、增删值兜底、前 2 篇直出、同分钟多任务按行错开、不修改入参
const docNode = {
  files: [
    { file: 'docs/specs/a.md', additions: 10, deletions: 2 },
    { file: 'src/x.vue', additions: 8, deletions: 0 },
    { file: 'docs/plans/p.MDX', additions: -1, deletions: 'x' },
    { file: 'docs/specs/a.md', additions: 1, deletions: 1 }
  ]
}
const docList = docFilesOf(docNode)
assert(docList.length === 2, 'docFilesOf 仅保留 .md/.mdx 并按 file 去重')
assert(docList[0].name === 'a.md' && docList[0].additions === 10 && docList[0].deletions === 2, 'docFilesOf 拆文件名并保留增删值')
assert(docList[1].name === 'p.MDX' && docList[1].additions === 0 && docList[1].deletions === 0, 'docFilesOf 非法增删值归 0')
const laneItems = [
  { index: 2, x: 36, seq: 0, node: docNode },
  { index: 0, x: 36, seq: 1, node: { files: [{ file: 'docs/b.md' }] } },
  { index: 1, x: 200, seq: 2, node: { files: [{ file: 'src/no.ts' }] } }
]
const laneSnapshot = JSON.stringify(laneItems)
const lane = buildDocLane(laneItems)
assert(lane.entries.length === 2 && lane.total === 3, 'buildDocLane 统计文档总数并跳过无文档任务')
assert(lane.entries[0].x === 21 && lane.entries[0].shown.length === 2 && lane.entries[0].more === 0, 'buildDocLane 左缘对齐卡片 (x-15) 且 <=2 篇无 more')
assert(lane.entries.find((e) => e.index === 0).row !== lane.entries.find((e) => e.index === 2).row, 'buildDocLane 同 x 文档组换行避让')
assert(lane.entries.find((e) => e.index === 0).row === 1 || lane.entries.find((e) => e.index === 2).row === 1, '同 x 两组占用第 0、1 行')
assert(JSON.stringify(laneItems) === laneSnapshot, 'buildDocLane 不修改入参')
assert(buildDocLane(null).entries.length === 0 && buildDocLane('x').rowCount === 0, 'buildDocLane 非法入参返回空结构')
assert(docFilesOf({ files: [{ file: 'a/b/c.md', additions: 3 }, {}, { file: 1 }, { file: '   ' }] }).length === 1, 'docFilesOf 非法条目跳过')
assert(DOC_MAX_SHOWN === 2, 'DOC_MAX_SHOWN 固定为 2')
console.log(`\n共 ${passCount} 项 PASS，${failCount} 项 FAIL`)
