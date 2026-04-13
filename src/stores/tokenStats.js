import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { gatewayClient } from '../utils/gateway'

export const useTokenStatsStore = defineStore('tokenStats', () => {
  // ========== State ==========

  // 当前会话数据
  const currentSession = ref(null)
  
  // Gateway 统计数据
  const dailyStats = ref([])
  const totals = ref(null)
  const statsLoading = ref(false)
  const statsError = ref(null)
  const lastUpdated = ref(null)

  // WebSocket 连接状态
  const wsConnected = ref(false)

  // ========== Getters ==========

  // 当前会话 Token 使用率
  const currentSessionUsage = computed(() => {
    if (!currentSession.value) return null
    const session = currentSession.value
    const used = session.totalTokens || session.inputTokens || 0
    const total = session.contextTokens || 200000
    return {
      used,
      total,
      percent: Math.round((used / total) * 100),
      model: session.model || '-'
    }
  })

  // 最近 7 天统计
  const recentDays = computed(() => {
    return dailyStats.value.slice(0, 7).reverse()
  })

  // 最近 30 天总 Token
  const monthlyTokens = computed(() => {
    return totals.value?.totalTokens || 0
  })

  // 格式化的总费用
  const formattedTotalCost = computed(() => {
    if (!totals.value) return '$0.00'
    return `$${totals.value.totalCost.toFixed(2)}`
  })

  // 今日数据
  const todayStats = computed(() => {
    if (dailyStats.value.length === 0) return null
    return dailyStats.value[0]
  })

  // ========== Actions ==========

  // 从 Gateway 获取当前会话数据
  async function fetchCurrentSession() {
    try {
      const result = await gatewayClient.callMethod('sessions', {})
      if (result && result.sessions && result.sessions.length > 0) {
        // 返回最新的会话
        const sorted = [...result.sessions].sort((a, b) => b.updatedAt - a.updatedAt)
        currentSession.value = sorted[0]
      }
    } catch (err) {
      console.error('Failed to fetch sessions:', err)
    }
  }

  // 从 Gateway 获取统计数据
  async function fetchStatsFromGateway() {
    statsLoading.value = true
    statsError.value = null

    try {
      const result = await gatewayClient.callMethod('usage-cost', { days: 30 })
      dailyStats.value = result.daily || []
      totals.value = result.totals || null
      lastUpdated.value = result.updatedAt
      wsConnected.value = true
      
      // 同时获取当前会话
      await fetchCurrentSession()
    } catch (err) {
      statsError.value = err.message
      wsConnected.value = false
      console.error('Failed to fetch stats:', err)
    } finally {
      statsLoading.value = false
    }
  }

  // 初始化
  async function initialize() {
    await fetchStatsFromGateway()
  }

  // 刷新数据
  async function refresh() {
    await fetchStatsFromGateway()
  }

  return {
    // State
    currentSession,
    dailyStats,
    totals,
    statsLoading,
    statsError,
    lastUpdated,
    wsConnected,

    // Getters
    currentSessionUsage,
    recentDays,
    monthlyTokens,
    formattedTotalCost,
    todayStats,

    // Actions
    fetchStatsFromGateway,
    initialize,
    refresh
  }
})
