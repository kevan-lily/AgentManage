import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { useOpenClawStore } from './openclaw'

export const useTokenStatsStore = defineStore('tokenStats', () => {
  // ========== State ==========

  // 当前会话数据
  const currentSession = ref(null)
  
  // 所有会话数据
  const allSessions = ref([])
  
  // 统计数据（从 sessions 计算）
  const dailyStats = ref([])
  const totals = ref(null)
  const statsLoading = ref(false)
  const statsError = ref(null)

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

  // 最近 7 天统计（按日期升序，最早的在前）
  const recentDays = computed(() => {
    return dailyStats.value.slice(0, 7).reverse() // 反转后最早的在前
  })

  // 总 Token
  const monthlyTokens = computed(() => {
    return totals.value?.totalTokens || 0
  })

  // 格式化的总费用（暂无数据）
  const formattedTotalCost = computed(() => {
    if (!totals.value?.totalCost) return '-'
    return `$${totals.value.totalCost.toFixed(2)}`
  })

  // 今日数据
  const todayStats = computed(() => {
    if (dailyStats.value.length === 0) return null
    return dailyStats.value[0]
  })

  // ========== Actions ==========

  // 从本地文件读取会话数据
  async function loadSessionsFromLocal() {
    statsLoading.value = true
    statsError.value = null

    try {
      const openclawStore = useOpenClawStore()
      
      // 检查是否已加载配置
      if (!openclawStore.loaded) {
        statsError.value = '请先加载配置目录'
        statsLoading.value = false
        return
      }

      // 获取目录句柄
      const dirHandle = openclawStore.getDirHandle()
      if (!dirHandle) {
        statsError.value = '无法访问配置目录'
        statsLoading.value = false
        return
      }

      // 读取 sessions.json
      try {
        const agentsDir = await dirHandle.getDirectoryHandle('agents', { create: false })
        const mainDir = await agentsDir.getDirectoryHandle('main', { create: false })
        const sessionsDir = await mainDir.getDirectoryHandle('sessions', { create: false })
        const sessionsFile = await sessionsDir.getFileHandle('sessions.json', { create: false })
        const file = await sessionsFile.getFile()
        const content = await file.text()
        const data = JSON.parse(content)
        
        // sessions.json 是对象格式：{ "agent:main:xxx": { ... }, ... }
        // 转换为数组
        const sessionsArray = Object.entries(data || {}).map(([key, session]) => ({
          key,
          ...session
        }))
        
        allSessions.value = sessionsArray
        
        // 按更新时间排序，获取最新会话
        if (allSessions.value.length > 0) {
          const sorted = [...allSessions.value].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
          currentSession.value = sorted[0]
        }
        
        // 计算统计数据
        calculateStats()
        
      } catch (e) {
        console.warn('Failed to read sessions.json:', e)
        statsError.value = '无法读取会话数据'
      }
      
    } catch (err) {
      statsError.value = err.message
      console.error('Failed to load sessions:', err)
    } finally {
      statsLoading.value = false
    }
  }

  // 计算统计数据
  function calculateStats() {
    if (allSessions.value.length === 0) return
    
    // 按日期分组
    const byDate = new Map()
    let totalInput = 0
    let totalOutput = 0
    let totalTokens = 0
    
    allSessions.value.forEach(session => {
      const timestamp = session.updatedAt
      if (timestamp) {
        const date = new Date(timestamp).toISOString().split('T')[0]
        if (!byDate.has(date)) {
          byDate.set(date, { date, input: 0, output: 0, totalTokens: 0, count: 0 })
        }
        const dayData = byDate.get(date)
        dayData.input += session.inputTokens || 0
        dayData.output += session.outputTokens || 0
        dayData.totalTokens += session.totalTokens || session.inputTokens || 0
        dayData.count++
        
        totalInput += session.inputTokens || 0
        totalOutput += session.outputTokens || 0
        totalTokens += session.totalTokens || session.inputTokens || 0
      }
    })
    
    // 转换为数组并排序
    dailyStats.value = Array.from(byDate.values())
      .sort((a, b) => b.date.localeCompare(a.date))
    
    // 总计
    totals.value = {
      input: totalInput,
      output: totalOutput,
      totalTokens,
      sessions: allSessions.value.length
    }
  }

  // 初始化
  async function initialize() {
    await loadSessionsFromLocal()
  }

  // 刷新数据
  async function refresh() {
    await loadSessionsFromLocal()
  }

  return {
    // State
    currentSession,
    allSessions,
    dailyStats,
    totals,
    statsLoading,
    statsError,

    // Getters
    currentSessionUsage,
    recentDays,
    monthlyTokens,
    formattedTotalCost,
    todayStats,

    // Actions
    loadSessionsFromLocal,
    initialize,
    refresh
  }
})
