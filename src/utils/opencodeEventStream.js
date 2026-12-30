// OpenCode 服务端事件流连接管理器（2026-12-29 任务生命周期状态）
// 封装 client.event.subscribe（GET /api/event SSE）：首事件必须是 server.connected 才算建链成功；
// 空闲超过 idleMs 判连接停滞主动断开重连；失败按指数退避重连（1 秒起，上限 30 秒）；
// 连接成功（含重连成功）回调 onConnected 做全量对账，事件到达回调 onEvent，节流由调用方做。
// 纯 JS 无 Vue 依赖，假 subscribe 可直接在 Node 校验脚本里测。

// 任务状态相关事件：只订会话创建/删除与执行生命周期，不订流式增量（避免事件风暴）
export const TASK_EVENT_TYPES = [
  'session.created',
  'session.deleted',
  'session.execution.started',
  'session.execution.succeeded',
  'session.execution.failed',
  'session.execution.interrupted',
  'session.status',
  'session.idle'
]

// 空闲判停滞阈值：45 秒无任何活动即主动断开重连（与官方连接器语义一致）
export const EVENT_STREAM_IDLE_MS = 45000
// 重连退避起点与上限
export const EVENT_STREAM_MIN_RETRY_MS = 1000
export const EVENT_STREAM_MAX_RETRY_MS = 30000

/**
 * 创建事件流连接管理器
 * @param {object} options
 * @param {(input: object, opts: object) => AsyncIterable} options.subscribe 底层订阅函数（client.event.subscribe）
 * @param {string[]} [options.types] 订阅事件类型，缺省 TASK_EVENT_TYPES
 * @param {(ev: object) => void} [options.onEvent] 收到业务事件回调（握手事件除外）
 * @param {() => void} [options.onConnected] 建链成功（含重连成功）回调
 * @param {(err: unknown) => void} [options.onError] 连接出错回调（重连仍会继续）
 * @param {number} [options.idleMs] 空闲看门狗阈值
 * @param {number} [options.minRetryMs] 重连退避起点
 * @param {number} [options.maxRetryMs] 重连退避上限
 * @returns {{ start: () => void, stop: () => void, isRunning: () => boolean }}
 */
export function createEventStream(options) {
  if (!options || typeof options.subscribe !== 'function') {
    throw new Error('createEventStream 缺少 subscribe 函数')
  }
  const types = Array.isArray(options.types) && options.types.length > 0 ? options.types : TASK_EVENT_TYPES
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {}
  const onConnected = typeof options.onConnected === 'function' ? options.onConnected : () => {}
  const onError = typeof options.onError === 'function' ? options.onError : () => {}
  const idleMs = typeof options.idleMs === 'number' && options.idleMs > 0 ? options.idleMs : EVENT_STREAM_IDLE_MS
  const minRetryMs = typeof options.minRetryMs === 'number' && options.minRetryMs > 0 ? options.minRetryMs : EVENT_STREAM_MIN_RETRY_MS
  const maxRetryMs = typeof options.maxRetryMs === 'number' && options.maxRetryMs > 0 ? options.maxRetryMs : EVENT_STREAM_MAX_RETRY_MS

  let running = false
  let stopped = false
  let controller = null
  let idleTimer = null
  let retryTimer = null
  let retryDelay = minRetryMs
  let generation = 0

  function clearIdle() {
    if (idleTimer !== null) { clearTimeout(idleTimer); idleTimer = null }
  }

  // 看门狗：重置空闲计时，超时主动中止当前连接（中止后走统一的重连分支）
  function armIdle(gen) {
    clearIdle()
    idleTimer = setTimeout(() => {
      idleTimer = null
      if (!running || gen !== generation) return
      if (controller) controller.abort()
    }, idleMs)
  }

  function scheduleReconnect() {
    if (stopped) return
    const wait = retryDelay
    retryDelay = Math.min(retryDelay * 2, maxRetryMs)
    retryTimer = setTimeout(() => {
      retryTimer = null
      if (!stopped) run()
    }, wait)
  }

  async function run() {
    if (stopped) return
    const gen = ++generation
    controller = new AbortController()
    const signal = controller.signal
    let connected = false
    armIdle(gen)
    try {
      // subscribe 允许返回 Promise<AsyncIterable>（例如内部先异步取客户端）
      const iterable = await options.subscribe({ types }, { signal, onActivity: () => { if (gen === generation) armIdle(gen) } })
      for await (const ev of iterable) {
        if (stopped || gen !== generation) break
        armIdle(gen)
        if (!connected) {
          // 首事件必须是 server.connected：握手成功记一次对账；其它首事件判链路异常，断开重连
          if (ev && ev.type === 'server.connected') {
            connected = true
            retryDelay = minRetryMs
            onConnected()
            continue
          }
          if (controller) controller.abort()
          break
        }
        if (ev && ev.type && ev.type !== 'server.connected') onEvent(ev)
      }
    } catch (error) {
      if (!stopped && gen === generation) onError(error)
    }
    clearIdle()
    if (controller) controller.abort()
    controller = null
    if (stopped || gen !== generation) return
    scheduleReconnect()
  }

  function start() {
    if (running) return
    stopped = false
    running = true
    retryDelay = minRetryMs
    run()
  }

  function stop() {
    stopped = true
    running = false
    generation++
    clearIdle()
    if (retryTimer !== null) { clearTimeout(retryTimer); retryTimer = null }
    if (controller) { controller.abort(); controller = null }
  }

  return {
    start,
    stop,
    isRunning: () => running
  }
}
