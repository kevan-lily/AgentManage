import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { discoverOpencodeUrl } from '../utils/opencodeDiscover.js'

// localStorage 持久化键名
const STORAGE_KEY = 'amui.connection.v1'
// 历史服务地址最多保留条数
const HISTORY_LIMIT = 5

// 从 localStorage 读取上次保存的连接信息（损坏或不存在时回退到空对象）
function loadPersisted() {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {}
  } catch {
    return {}
  }
}

// OpenCode 服务连接状态：地址、Basic 凭据、探活与状态机
export const useConnectionStore = defineStore('connection', () => {
  const saved = loadPersisted()

  // 连接状态：disconnected 未连接 / connecting 连接中 / connected 已连接 / auth_error 凭据错误 / error 无法连接
  const status = ref('disconnected')
  // OpenCode 服务地址（OpenChamber 启动的本机服务，默认 127.0.0.1；端口随 OpenChamber 重启轮换，过期时以 ps aux | grep serve.mjs 实际监听为准）
  const baseUrl = ref(saved.baseUrl || 'http://127.0.0.1:52899')
  // Basic 鉴权用户名（OpenCode 服务端固定接受 opencode）
  const basicUser = ref(saved.basicUser || 'opencode')
  // Basic 鉴权密码（OpenChamber 注入的 OPENCODE_PASSWORD 环境变量）
  const basicPass = ref(saved.basicPass || '')
  // 历史服务地址列表（去重、最新在前）
  const baseUrlHistory = ref(Array.isArray(saved.baseUrlHistory) ? saved.baseUrlHistory : [])

  // 是否已连接
  const isConnected = computed(() => status.value === 'connected')
  // Authorization 头的值（Basic 形态：btoa(user:pass)），密码为空时不发鉴权头
  const authHeader = computed(() => {
    if (!basicPass.value) return ''
    return `Basic ${btoa(`${basicUser.value}:${basicPass.value}`)}`
  })

  // 把当前连接信息持久化到 localStorage（本机管理场景，密码与旧客户端同等保存）
  function persist() {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        baseUrl: baseUrl.value,
        basicUser: basicUser.value,
        basicPass: basicPass.value,
        baseUrlHistory: baseUrlHistory.value
      })
    )
  }

  // 记录服务地址到历史列表（去重、最新在前、超出上限裁掉旧条目）
  function rememberBaseUrl(url) {
    baseUrlHistory.value = [url, ...baseUrlHistory.value.filter((u) => u !== url)].slice(0, HISTORY_LIMIT)
  }

  // 探活单个地址：返回 'ok' | 'auth_error' | 'error'（不直接改状态，供自动发现重试复用）
  async function probe(url) {
    try {
      const headers = {}
      if (authHeader.value) headers.Authorization = authHeader.value
      const res = await fetch(`${url}/api/info`, { headers })
      if (res.status === 401) return 'auth_error'
      if (!res.ok) return 'error'
      return 'ok'
    } catch {
      return 'error'
    }
  }

  // 探活并建立连接：GET /api/info，401 → auth_error，网络失败 → error
  // 2026-12-22 用户要求：OpenChamber 重启端口轮换后，旧地址不可达时自动发现本机 OpenCode 当前地址并重试
  async function connect() {
    status.value = 'connecting'
    let url = baseUrl.value.replace(/\/+$/, '')
    let result = await probe(url)
    if (result === 'error') {
      const found = await discoverOpencodeUrl()
      if (found && found !== url) {
        url = found
        // 发现到新端口即更新地址并持久化：即使凭据失效，用户也只需补密码
        baseUrl.value = url
        rememberBaseUrl(url)
        persist()
        result = await probe(url)
      }
    }
    if (result === 'auth_error') {
      status.value = 'auth_error'
      return false
    }
    if (result !== 'ok') {
      status.value = 'error'
      return false
    }
    status.value = 'connected'
    baseUrl.value = url
    rememberBaseUrl(url)
    persist()
    return true
  }

  // 确保已连接：已连接直接成功，否则先探活一次
  async function ensureConnected() {
    if (isConnected.value) return true
    return connect()
  }

  // 回到未连接状态（修改地址或凭据后触发重连）
  function disconnect() {
    status.value = 'disconnected'
  }

  return {
    status,
    baseUrl,
    basicUser,
    basicPass,
    baseUrlHistory,
    isConnected,
    authHeader,
    connect,
    ensureConnected,
    disconnect
  }
})
