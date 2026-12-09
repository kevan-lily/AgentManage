// useUsageStore 行为断言：正常加载 / stats 端点 404 → unavailable / 服务未连接 三个场景
// 在 Node 中直接跑 Pinia store（mock localStorage，patch client 方法模拟端点失败）
// 运行方式：OPENCODE_PW=... node scripts/verify-usage-store.mjs

// Pinia 的 connection store 依赖 localStorage，Node 环境先补齐
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {}
}

const assert = (cond, name) => {
  if (!cond) {
    console.error(`FAIL: ${name}`)
    process.exitCode = 1
  } else {
    console.log(`PASS: ${name}`)
  }
}

const { createPinia, setActivePinia } = await import('pinia')
const { useUsageStore } = await import('../src/stores/usage.js')
const { useConnectionStore } = await import('../src/stores/connection.js')
const { getOpencodeClient } = await import('../src/api/client.js')

setActivePinia(createPinia())
const store = useUsageStore()
const connection = useConnectionStore()

// ===== 场景 1：服务未连接 → error 置位，不崩溃 =====
connection.status = 'error'
await store.loadUsage()
assert(store.error.includes('服务未连接'), '场景1：未连接时 error 置位')
assert(store.loading === false, '场景1：loading 复位')
assert(store.sessions.length === 0, '场景1：无会话数据')

// ===== 场景 2：正常加载 =====
// 给 connection store 填入真实凭据（getOpencodeClient 据此带鉴权头）
connection.status = 'connected'
connection.basicPass = process.env.OPENCODE_PW
const client = await getOpencodeClient()
// 用真实服务数据驱动（patch 前先探真实端点一次）
const realList = await client.session.list({ limit: '50' })
const realStats = await client.experimental.session.stats({})
await store.loadUsage()
assert(store.unavailable === false, '场景2：unavailable 为 false')
assert(store.totals?.sessions === realStats.sessions, `场景2：totals 来自服务端聚合（${store.totals?.sessions} 个会话）`)
assert(store.sessions.length === realList.data.length, `场景2：sessions 与服务端一致（${store.sessions.length} 条）`)
assert(store.dailyStats.length > 0, `场景2：dailyStats 已聚合（${store.dailyStats.length} 天）`)
assert(store.info?.version, `场景2：info 有版本号（${store.info?.version}）`)
assert(store.latency !== null && store.latency >= 0, `场景2：latency 已测量（${store.latency}ms）`)
assert(store.error === '', '场景2：无错误')
assert(store.totalTokens > 0, `场景2：totalTokens 大于 0（${store.totalTokens}）`)

// ===== 场景 3：stats 端点 404 → unavailable=true，其余数据不受影响 =====
const originalStats = client.experimental.session.stats.bind(client.experimental.session)
client.experimental.session.stats = () => Promise.reject(Object.assign(new Error('HTTP 404'), { status: 404 }))
await store.loadUsage()
assert(store.unavailable === true, '场景3：stats 404 → unavailable=true')
assert(store.totals === null, '场景3：totals 清空（组件显示占位）')
assert(store.sessions.length === realList.data.length, '场景3：会话列表保留（列表端点正常）')
assert(store.info?.version, '场景3：info 保留')
assert(store.error === '', '场景3：stats 失败不算整体错误')
client.experimental.session.stats = originalStats

// ===== 场景 4：恢复后 unavailable 复位 =====
await store.loadUsage()
assert(store.unavailable === false && store.totals !== null, '场景4：端点恢复后 unavailable 复位')

console.log(process.exitCode ? '\n存在失败断言' : '\nstore 四个场景全部通过')
