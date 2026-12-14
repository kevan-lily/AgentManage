import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import { getOpencodeClient } from '@/api/client.js'
import { useConnectionStore } from '@/stores/connection.js'
import {
  activeSessions,
  aggregateByProject,
  aggregateDailyStats,
  recentTrend,
  sessionsByOutcome,
  statsTotalTokens,
  todayEntry
} from '@/utils/usageAgg.js'

// 会话与用量 store：服务端聚合（GET /api/experimental/session/stats）+ 最近会话列表（session.list）
// + 服务信息（server.info）。experimental 端点失败时 unavailable=true，组件据此显示占位而非崩溃。
export const useUsageStore = defineStore('usage', () => {
  const connectionStore = useConnectionStore()

  // 服务端聚合结果（stats 响应的 data：range/sessions/prompts/steps/tokens/activeDays/streak 等）
  const totals = ref(null)
  // 最近会话列表（session.list limit=50，更新时间倒序由服务端保证）
  const sessions = ref([])
  // 按本地日期聚合的用量（由 sessions 在前端计算）
  const dailyStats = ref([])
  // 服务信息（GET /api/info：版本/主机/进程）
  const info = ref(null)
  // 信息接口往返延迟（毫秒，探测失败为 null）
  const latency = ref(null)
  // 服务端用量端点不可用（404/500/网络错误）
  const unavailable = ref(false)
  // 加载中与错误信息
  const loading = ref(false)
  const error = ref('')

  // 全量 Token 总和（输入+输出+推理+缓存，服务端口径）
  const totalTokens = computed(() => statsTotalTokens(totals.value?.tokens))
  // 最近 7 天趋势（升序，最早在前），供 TokenChart：[{date, totalTokens}]
  const recentDays = computed(() => recentTrend(dailyStats.value, 7))
  // 今日聚合条目 {date, input, output, totalTokens, count}（无则 null）
  const today = computed(() => todayEntry(dailyStats.value))
  // 失败会话（outcome=failed，最近在前，最多 5 条）
  const failed = computed(() => sessionsByOutcome(sessions.value, 'failed'))
  // 中断会话（outcome=interrupted，最多 5 条）
  const interrupted = computed(() => sessionsByOutcome(sessions.value, 'interrupted'))
  // 近 24 小时有更新的会话数
  const activeCount = computed(() => activeSessions(sessions.value).length)

  // 当前运行中会话（session.active 实时：{sesId: {type:'running'}}）——顶部状态条读数量（健康检测收归状态条，ActiveSessions 卡已删）
  const activeSessionMap = ref({})
  const activeSessionCount = computed(() => Object.keys(activeSessionMap.value).length)

  // 拉取运行中会话（不打断刷新链）。返回错误消息（null=成功）供组件显示；
  // 注意：session.active 返回无 .data 包装（顶层即 {sesId:{type}}），session.list 才有——SDK 端点形状不统一，兼容取值
  async function loadActiveSessions() {
    try {
      const client = await getOpencodeClient()
      const r = await client.session.active()
      activeSessionMap.value = (r?.data ?? r) || {}
      return null
    } catch (err) {
      console.error('加载活跃会话失败:', err)
      return err?.message ?? String(err)
    }
  }
  // 按工作目录聚合的项目统计
  const byProject = computed(() => aggregateByProject(sessions.value))
  // 最近一条会话（无则 null）
  const latestSession = computed(() => sessions.value[0] || null)

  // 逐项加载（互不拖累）：stats 失败置 unavailable，列表与 info 失败保持旧值
  // 已在加载中时直接返回，避免父组件自动刷新与子组件刷新叠加造成重复请求
  async function loadUsage() {
    if (loading.value) return
    loading.value = true
    error.value = ''
    try {
      const ok = await connectionStore.ensureConnected()
      if (!ok) throw new Error('服务未连接，请检查地址与凭据')
      const client = await getOpencodeClient()
      // info 单独计时，延迟只反映 /api/info 的往返
      const infoStart = Date.now()
      const [rStats, rList, rInfo] = await Promise.allSettled([
        client.experimental.session.stats({}),
        client.session.list({ limit: '50' }),
        client.server.info().then((info) => {
          latency.value = Date.now() - infoStart
          return info
        })
      ])

      // 服务端聚合：失败（含 404/500）→ unavailable，组件显示「用量数据不可用」
      if (rStats.status === 'fulfilled') {
        totals.value = rStats.value
        unavailable.value = false
      } else {
        totals.value = null
        unavailable.value = true
      }

      // 最近会话列表：失败时保留旧数据（列表不影响占位逻辑）
      if (rList.status === 'fulfilled') {
        sessions.value = rList.value.data || []
        dailyStats.value = aggregateDailyStats(sessions.value)
      }

      // 服务信息：失败时保留旧值（延迟在 .then 内已更新）
      if (rInfo.status === 'fulfilled') {
        info.value = rInfo.value
      }
    } catch (e) {
      error.value = e?.message || String(e)
    } finally {
      loading.value = false
    }
  }

  return {
    // 状态
    totals,
    sessions,
    dailyStats,
    info,
    latency,
    unavailable,
    loading,
    error,
    // 计算属性
    totalTokens,
    recentDays,
    today,
    failed,
    interrupted,
    activeCount,
    activeSessionMap,
    activeSessionCount,
    loadActiveSessions,
    byProject,
    latestSession,
    // 动作
    loadUsage
  }
})
