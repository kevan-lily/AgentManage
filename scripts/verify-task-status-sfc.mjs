// 任务生命周期状态契约（2026-12-29）：
//   1. 前端纯函数 taskStatus.js：关联会话收集、状态推导全分支、全量对账差异规划
//   2. 事件流 opencodeEventStream.js：首事件握手、事件回调、错误首事件重连、空闲看门狗重连、stop 清理
//   3. 插件与前端契约：taskboard.status 在 rpc/handlers/taskboard 服务层/client 门面/store 对账链路齐全
//   4. TaskCard / TaskBoard 组件编译零错误，状态徽章与事件流挂载点存在
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

let passed = 0
let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => { passed++; console.log('PASS ' + msg) }
const check = (ok, msg) => (ok ? pass(msg) : fail(msg))

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

const taskStatus = await import(pathToFileURL(join(root, 'src/utils/taskStatus.js')).href)
const eventStream = await import(pathToFileURL(join(root, 'src/utils/opencodeEventStream.js')).href)

// ---------- 1. taskStatus.js 行为断言 ----------
const cardWithSessions = (ids) => ({ id: 'c1', sessions: ids.map((sid) => ({ sessionID: sid })) })
const activeRunning = (ids) => Object.fromEntries(ids.map((id) => [id, { type: 'running' }]))

check(taskStatus.isValidTaskStatus('todo') && taskStatus.isValidTaskStatus('blocked') && !taskStatus.isValidTaskStatus('canceled'), 'isValidTaskStatus 只认四态枚举')
check(taskStatus.taskStatusLabel('done') === '已完成' && taskStatus.taskStatusLabel('unknown') === '待办', 'taskStatusLabel 中文标签与未知回落')

// 无关联会话 → todo
check(
  JSON.stringify(taskStatus.deriveTaskStatus({ id: 'c1', sessions: [] }, [], {})) === JSON.stringify({ status: 'todo', reason: '' }),
  '无关联会话 → 待办'
)

// 会话被删/查不到 → null（无法判定，不写盘）
check(taskStatus.deriveTaskStatus(cardWithSessions(['ghost']), [{ id: 'other' }], {}) === null, '关联会话查不到 → 返回 null 不写盘')

// 任一运行中 → doing（即便另有已完成）
{
  const sessions = [
    { id: 's1', outcome: 'succeeded', title: 'A' },
    { id: 's2', title: 'B' }
  ]
  const d = taskStatus.deriveTaskStatus(cardWithSessions(['s1', 's2']), sessions, activeRunning(['s2']))
  check(d.status === 'doing' && d.reason === '', '任一关联会话运行中 → 进行中')
}

// 全部 succeeded → done
{
  const sessions = [
    { id: 's1', outcome: 'succeeded', title: 'A' },
    { id: 's2', outcome: 'succeeded', title: 'B' }
  ]
  const d = taskStatus.deriveTaskStatus(cardWithSessions(['s1', 's2']), sessions, {})
  check(d.status === 'done' && d.reason === '', '全部关联会话 succeeded → 已完成')
}

// 任一 failed → blocked + 原因含标题（最多 3 个）
{
  const sessions = [
    { id: 's1', outcome: 'succeeded', title: 'A' },
    { id: 's2', outcome: 'failed', title: '任务二' },
    { id: 's3', outcome: 'interrupted', title: '任务三' },
    { id: 's4', outcome: 'failed', title: '任务四' },
    { id: 's5', outcome: 'failed', title: '任务五' }
  ]
  const d = taskStatus.deriveTaskStatus(cardWithSessions(['s1', 's2', 's3', 's4', 's5']), sessions, {})
  check(d.status === 'blocked' && d.reason.includes('任务二') && d.reason.includes('任务三') && d.reason.includes('任务四') && !d.reason.includes('任务五'), '任一失败/中断 → 阻塞，原因最多列 3 个会话标题')
  const dup = taskStatus.deriveTaskStatus(
    cardWithSessions(['s1', 's2']),
    [{ id: 's1', outcome: 'failed', title: '同名任务' }, { id: 's2', outcome: 'failed', title: '同名任务' }],
    {}
  )
  check(dup.reason === '关联会话失败：同名任务', '阻塞原因对同名失败会话去重')
}

// 等待态（无 outcome、无时间）归进行中
{
  const sessions = [{ id: 's1', title: 'A' }]
  const d = taskStatus.deriveTaskStatus(cardWithSessions(['s1']), sessions, {})
  check(d.status === 'doing' && d.reason === '', '关联会话等待态（无 outcome/time）→ 进行中')
}

// 子会话按 parentID 递归关联：子会话失败也阻断任务
{
  const sessions = [
    { id: 'root', outcome: 'succeeded', title: '根' },
    { id: 'child', parentID: 'root', outcome: 'failed', title: '子任务' }
  ]
  const { related } = taskStatus.collectTaskSessions(cardWithSessions(['root']), sessions)
  check(related.length === 2 && related.some((s) => s.id === 'child'), 'collectTaskSessions 按 parentID 递归收集子孙会话')
  const d = taskStatus.deriveTaskStatus(cardWithSessions(['root']), sessions, {})
  check(d.status === 'blocked' && d.reason.includes('子任务'), '子孙会话失败阻断任务并写原因')
}

// planTaskStatusUpdates：只返回有差异项；缺 status 的旧卡推导 todo 不写盘
{
  const cards = [
    { id: 'a', sessions: [], status: 'todo', statusReason: '' },
    { id: 'b', sessions: [{ sessionID: 's1' }], status: 'todo', statusReason: '' },
    { id: 'c', sessions: [{ sessionID: 's2' }], status: 'doing', statusReason: '' },
    { id: 'd', sessions: [] }
  ]
  const sessions = [
    { id: 's1', outcome: 'succeeded', title: 'A' },
    { id: 's2', outcome: 'failed', title: 'B' }
  ]
  const updates = taskStatus.planTaskStatusUpdates(cards, sessions, {})
  const map = Object.fromEntries(updates.map((u) => [u.id, u]))
  check(updates.length === 2, 'planTaskStatusUpdates 只返回有差异的更新项（2 项）')
  check(map.b?.status === 'done', '旧卡待办 + 会话成功 → 计划更新为已完成')
  check(map.c?.status === 'blocked' && map.c?.reason.includes('B'), '进行中卡 + 会话失败 → 计划更新为阻塞并带原因')
  check(!map.a && !map.d, '无会话重置后的待办卡与旧卡缺省待办不产生写盘更新')
}

// ---------- 2. 事件流连接管理 ----------
// 假订阅：按脚本逐次返回异步生成器，脚本耗尽后复用最后一段；尊重 abort 信号
function makeFakeSubscribe(scripts) {
  const calls = []
  const subscribe = (input, opts) => {
    calls.push({ input, opts })
    const list = scripts[Math.min(calls.length - 1, scripts.length - 1)]
    return (async function* () {
      for (const ev of list) {
        if (opts.signal.aborted) return
        yield ev
      }
      await new Promise((resolve) => {
        if (opts.signal.aborted) resolve()
        else opts.signal.addEventListener('abort', resolve, { once: true })
      })
    })()
  }
  return { subscribe, calls }
}

// 2.1 握手成功 + 事件回调
{
  const { subscribe, calls } = makeFakeSubscribe([
    [{ type: 'server.connected' }, { type: 'session.execution.succeeded' }, { type: 'session.idle' }]
  ])
  let connected = 0
  const seen = []
  const stream = eventStream.createEventStream({
    subscribe,
    onConnected: () => connected++,
    onEvent: (ev) => seen.push(ev.type)
  })
  stream.start()
  await sleep(30)
  stream.stop()
  check(calls.length === 1 && connected === 1, '首事件 server.connected 握手成功回调一次 onConnected')
  check(seen.join(',') === 'session.execution.succeeded,session.idle', '握手事件不外送，后续业务事件依次回调 onEvent')
  check(calls[0].input.types.includes('session.execution.failed') && calls[0].input.types.includes('session.deleted'), '订阅类型含会话执行生命周期与创建删除事件')
}

// 2.2 首事件不是 server.connected：判失败并退避重连
{
  const { subscribe, calls } = makeFakeSubscribe([
    [{ type: 'session.created' }],
    [{ type: 'server.connected' }]
  ])
  let connected = 0
  const stream = eventStream.createEventStream({
    subscribe,
    minRetryMs: 10,
    maxRetryMs: 20,
    onConnected: () => connected++
  })
  stream.start()
  await sleep(80)
  stream.stop()
  check(calls.length >= 2 && connected === 1, '错误首事件触发重连，重连握手成功后回调 onConnected')
}

// 2.3 空闲看门狗：连接静默超时主动断开重连
{
  const { subscribe, calls } = makeFakeSubscribe([[{ type: 'server.connected' }]])
  let connected = 0
  const stream = eventStream.createEventStream({
    subscribe,
    idleMs: 20,
    minRetryMs: 10,
    maxRetryMs: 20,
    onConnected: () => connected++
  })
  stream.start()
  await sleep(90)
  stream.stop()
  check(calls.length >= 2, '空闲超时后看门狗中止连接并重连（subscribe 被再次调用）')
}

// 2.4 stop 后不再重连
{
  const { subscribe, calls } = makeFakeSubscribe([[{ type: 'server.connected' }]])
  const stream = eventStream.createEventStream({ subscribe, idleMs: 15, minRetryMs: 10, maxRetryMs: 20 })
  stream.start()
  await sleep(25)
  stream.stop()
  const cntAfterStop = calls.length
  await sleep(60)
  check(calls.length === cntAfterStop && stream.isRunning() === false, 'stop 后不再重连且 isRunning 为 false')
}

// ---------- 3. 插件与前端契约 ----------
const rpcTs = readFileSync(join(root, 'plugin/src/rpc.ts'), 'utf8')
check(
  rpcTs.includes('"taskboard.status"') && rpcTs.includes('task_status_invalid') && rpcTs.includes('task_not_found'),
  'rpc.ts 声明 taskboard.status 契约与两个业务错误码'
)
const handlersTs = readFileSync(join(root, 'plugin/src/handlers.ts'), 'utf8')
check(
  handlersTs.includes('"taskboard.status"') && handlersTs.includes('TaskStatusError') && handlersTs.includes('updateTaskStatus'),
  'handlers.ts 注册 taskboard.status 并转业务错误码'
)
const taskboardTs = readFileSync(join(root, 'plugin/src/services/taskboard.ts'), 'utf8')
check(
  taskboardTs.includes('export async function updateTaskStatus') &&
    taskboardTs.includes('MAX_STATUS_HISTORY') &&
    taskboardTs.includes('normalizeStatusHistory') &&
    taskboardTs.includes('status: isTaskStatus(obj.status) ? obj.status : "todo"'),
  'taskboard.ts 实现状态归一、历史截断与 updateTaskStatus'
)
const taskboardTest = readFileSync(join(root, 'plugin/test/taskboard.test.ts'), 'utf8')
check(
  taskboardTest.includes('updateTaskStatus / taskboard.status：任务生命周期状态（2026-12-29）') &&
    taskboardTest.includes('任务卡不存在抛 TaskStatusError'),
  '插件测试覆盖状态归一/更新/幂等/截断/错误码'
)
const clientJs = readFileSync(join(root, 'src/api/client.js'), 'utf8')
check(/taskboardStatus: \(input\) => amuiCall\('taskboard\.status', input\)/.test(clientJs), 'client.js 门面新增 taskboardStatus')
const storeJs = readFileSync(join(root, 'src/stores/opencode.js'), 'utf8')
check(
  storeJs.includes('async function syncTaskStatuses') &&
    storeJs.includes('function startTaskEventStream') &&
    storeJs.includes('function stopTaskEventStream') &&
    storeJs.includes("by: 'auto'") &&
    storeJs.includes('planTaskStatusUpdates'),
  'store 实现状态对账、事件流启停与 auto 触发'
)

// ---------- 4. 组件编译零错误与挂载点 ----------
function compileOne(relPath, label) {
  const source = readFileSync(join(root, relPath), 'utf-8')
  const { descriptor, errors } = parse(source, { filename: label })
  const fileErrors = [...errors]
  if (descriptor.scriptSetup || descriptor.script) {
    try { compileScript(descriptor, { id: label }) } catch (e) { fileErrors.push(e) }
  }
  if (descriptor.template) {
    const tpl = compileTemplate({ id: label, filename: label, source: descriptor.template.content, compilerOptions: { mode: 'module' } })
    fileErrors.push(...tpl.errors)
  }
  check(fileErrors.length === 0, label + ' SFC 编译零错误')
  return descriptor
}
const taskCard = compileOne('src/components/workbench/TaskCard.vue', 'TaskCard.vue')
compileOne('src/components/workbench/TaskBoard.vue', 'TaskBoard.vue')
const cardTpl = taskCard.template?.content || ''
check(
  /class="summary-status"/.test(cardTpl) && /is-\$\{taskStatus\}/.test(cardTpl) && /detail-label">状态</.test(cardTpl),
  'TaskCard 摘要行有状态徽章，批量明细有状态行'
)
const boardTpl = readFileSync(join(root, 'src/components/workbench/TaskBoard.vue'), 'utf8')
check(
  boardTpl.includes('store.startTaskEventStream()') &&
    boardTpl.includes('store.stopTaskEventStream()') &&
    /onBeforeUnmount\(\(\) => \{\s*store\.stopTaskEventStream\(\)/.test(boardTpl),
  'TaskBoard 挂载启动事件流与初始对账，卸载停止'
)

console.log(`\n共 ${passed} 项 PASS，${failed} 项 FAIL`)
process.exit(failed > 0 ? 1 : 0)
