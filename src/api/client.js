import { OpenCode } from '@opencode/client'
import { useConnectionStore } from '@/stores/connection.js'

// 已创建的客户端单例及其构建参数指纹（地址或凭据变化时重建）
let cachedClient = null
let cachedKey = ''

// 创建（或复用）OpenCode 客户端：读取 connection store 的服务地址与 Basic 凭据
export async function getOpencodeClient() {
  const store = useConnectionStore()
  const key = `${store.baseUrl}|${store.basicUser}|${store.basicPass}`
  if (cachedClient && cachedKey === key) return cachedClient
  const headers = {}
  if (store.authHeader) headers.Authorization = store.authHeader
  cachedClient = OpenCode.make({ baseUrl: store.baseUrl, headers })
  cachedKey = key
  return cachedClient
}

// 调用 amui 插件的 RPC 方法（走 POST /api/rpc/amui/<method>，返回 payload）
async function amuiCall(method, input = {}) {
  const client = await getOpencodeClient()
  const res = await client.rpc.call({ rpcID: 'amui', method, input })
  return res.output
}

// amui 插件 RPC 的前端门面：后续任务的数据方法统一加在这里
export async function getAmuiRpc() {
  await getOpencodeClient()
  return {
    // 连通性探活：{} → { pong: boolean }
    ping: (input = {}) => amuiCall('ping', input),
    // 读用户级 opencode 配置原文：{} → { text, exists }
    configRead: () => amuiCall('config.read', {}),
    // 写用户级 opencode 配置：{ text } → { ok }；非法 JSON 由插件侧拒绝
    configWrite: (text) => amuiCall('config.write', { text })
  }
}
