<template>
  <el-card class="token-stats-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">📊</span>
          <span class="header-title">Token 使用统计</span>
        </div>
        <div class="header-right">
          <!-- 今日三数（原欢迎栏数据迁入） -->
          <div class="today-stats">
            <span class="today-item"><span class="today-value">{{ sessionStats.sessions }}</span>今日会话</span>
            <span class="today-item"><span class="today-value">{{ sessionStats.tokens }}</span>今日 Token</span>
            <span class="today-item"><span class="today-value">{{ sessionStats.duration }}</span>今日时长</span>
          </div>
          <el-button text size="small" @click="refresh" :loading="loading">
            <el-icon><Refresh /></el-icon>
          </el-button>
        </div>
      </div>
    </template>

    <!-- 用量端点不可用：显示占位而非崩溃 -->
    <div v-if="usageStore.unavailable" class="error-state">
      <el-empty description="用量数据不可用" :image-size="60">
        <template #extra>
          <el-button size="small" @click="refresh">重试</el-button>
        </template>
      </el-empty>
    </div>

    <div v-else-if="loading && !usageStore.totals" class="loading-state">
      <el-skeleton :rows="4" animated />
    </div>

    <div v-else-if="!usageStore.latestSession" class="empty-state">
      <el-empty description="暂无会话数据" :image-size="60" />
    </div>

    <div v-else class="stats-content">
      <!-- 最近会话 -->
      <!-- 最近会话：点击查看对话上下文（共享对话框 SessionMessagesDialog，与项目页会话时间线同款） -->
      <div class="current-session current-session-click" v-if="latestUsage" title="点击查看对话上下文" @click="msgDialog = true">
        <div class="session-header">
          <span class="session-label">最近会话</span>
          <span class="model-badge">{{ latestUsage.model }}</span>
        </div>
        <div class="session-name" :title="latestSession.title">
          {{ latestSession.title || '未命名会话' }}
        </div>
        <el-progress
          :percentage="latestUsage.percent"
          :stroke-width="10"
          :color="getProgressColor(latestUsage.percent)"
          class="session-progress"
        />
        <div class="session-stats">
          <div class="stat-item">
            <span class="stat-label">本会话</span>
            <span class="stat-value">{{ formatTokens(latestUsage.used) }}</span>
          </div>
          <div class="stat-divider"></div>
          <div class="stat-item">
            <span class="stat-label">近 7 天</span>
            <span class="stat-value">{{ formatTokens(latestUsage.total) }}</span>
          </div>
        </div>
      </div>

      <!-- 总计统计 -->
      <div class="totals-section">
        <div class="total-item">
          <span class="total-icon">📝</span>
          <div class="total-info">
            <span class="total-value">{{ formatTokens(totalTokens) }}</span>
            <span class="total-label">总 Token</span>
          </div>
        </div>
        <div class="total-item">
          <span class="total-icon">📊</span>
          <div class="total-info">
            <span class="total-value">{{ usageStore.totals?.sessions || 0 }}</span>
            <span class="total-label">会话数</span>
          </div>
        </div>
      </div>

      <!-- 今日统计 -->
      <div class="today-section" v-if="todayStats">
        <div class="section-title">
          <span>📅 今日</span>
        </div>
        <div class="today-stats">
          <div class="today-item">
            <span class="today-label">输入</span>
            <span class="today-value">{{ formatTokens(todayStats.input) }}</span>
          </div>
          <div class="today-item">
            <span class="today-label">输出</span>
            <span class="today-value">{{ formatTokens(todayStats.output) }}</span>
          </div>
          <div class="today-item">
            <span class="today-label">会话</span>
            <span class="today-value">{{ todayStats.count }}</span>
          </div>
        </div>
      </div>

      <!-- 趋势图表 -->
      <div class="chart-section" v-if="recentDays.length > 0">
        <div class="section-title">
          <span>📈 最近 {{ recentDays.length }} 天趋势</span>
          <span class="chart-hint">（悬浮查看详情）</span>
        </div>
        <div class="chart-container">
          <TokenChart :data="recentDays" />
        </div>
      </div>
    </div>

    <!-- 最近会话上下文对话框（共享组件，与项目页会话时间线同款） -->
    <SessionMessagesDialog v-model="msgDialog" :session-id="latestSession?.id" :title="latestSession?.title" />
  </el-card>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useUsageStore } from '../../stores/usage'
import { formatTokens, sessionTotalTokens, sessionsOfDay, sessionDurationMinutes, localDate } from '../../utils/usageAgg'
import { Refresh } from '@element-plus/icons-vue'
import TokenChart from './TokenChart.vue'
import SessionMessagesDialog from '../project/SessionMessagesDialog.vue'

// 最近会话上下文对话框显隐
const msgDialog = ref(false)

// 今日三数（自 WelcomeSection 迁入——欢迎栏删除后数据保留在此）：会话数 / Token / 累计时长
const sessionStats = computed(() => {
  const todaySessions = sessionsOfDay(usageStore.sessions, localDate(Date.now()))
  if (todaySessions.length === 0) {
    return { sessions: 0, tokens: '0', duration: '0h' }
  }

  const tokens = todaySessions.reduce((sum, s) => sum + sessionTotalTokens(s), 0)
  const totalMinutes = todaySessions.reduce((sum, s) => sum + (sessionDurationMinutes(s) || 0), 0)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  let duration = '0h'
  if (hours > 0 && minutes > 0) duration = `${hours}h${minutes}m`
  else if (hours > 0) duration = `${hours}h`
  else if (minutes > 0) duration = `${minutes}m`

  return {
    sessions: todaySessions.length,
    tokens: formatTokens(tokens),
    duration
  }
})

const usageStore = useUsageStore()
// 模板引用的加载态（修复 T4 遗留的未定义绑定警告：模板 :loading / v-else-if 用了它但未定义）
const loading = computed(() => usageStore.loading)

// 最近会话及其 Token 占近 7 天总量的比例（无上下文窗口数据，改用占比口径）
const latestSession = computed(() => usageStore.latestSession)
const latestUsage = computed(() => {
  const session = latestSession.value
  if (!session) return null
  const used = sessionTotalTokens(session)
  const total = usageStore.recentDays.reduce((sum, d) => sum + d.totalTokens, 0)
  return {
    used,
    total,
    percent: total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0,
    model: session.model?.id || '-'
  }
})

// 今日聚合
const todayStats = computed(() => usageStore.today)
// 全量 Token 总和（服务端口径）
const totalTokens = computed(() => usageStore.totalTokens)
// 最近 7 天趋势（升序）
const recentDays = computed(() => usageStore.recentDays)

// 刷新数据
const refresh = () => usageStore.loadUsage()

// 进度条颜色
function getProgressColor(percent) {
  if (percent < 50) return '#10b981'
  if (percent < 80) return '#f59e0b'
  return '#ef4444'
}

onMounted(() => {
  usageStore.loadUsage()
})

// 暴露刷新方法供父组件自动刷新调用
defineExpose({ refresh })
</script>

<style scoped>
.token-stats-card {
  border-radius: 12px;
}

.token-stats-card :deep(.el-card__header) {
  padding: 12px 16px;
  border-bottom: 1px solid var(--am-border);
}

.token-stats-card :deep(.el-card__body) {
  padding: 16px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

/* 今日三数（原欢迎栏迁入）：紧凑内联排布在卡头右侧 */
.today-stats {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-right: 8px;
}

.today-item {
  font-size: 12px;
  color: var(--am-text-muted);
  display: inline-flex;
  align-items: baseline;
  gap: 4px;
}

.today-value {
  font-size: 14px;
  font-weight: 600;
  color: var(--am-text);
  font-variant-numeric: tabular-nums;
}

.header-icon {
  font-size: 18px;
}

.header-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--am-text);
}

.header-right {
  display: flex;
  align-items: center;
  gap: 8px;
}

.loading-state,
.error-state,
.empty-state {
  padding: 20px 0;
}

.stats-content {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* 最近会话卡：可点击查看对话上下文 */
.current-session-click {
  cursor: pointer;
}
.current-session-click:hover {
  border-color: #3b82f6;
  box-shadow: 0 2px 8px rgba(59, 130, 246, 0.12);
}
/* 最近会话 */
.current-session {
  padding: 12px;
  background: var(--am-bg-soft);
  border-radius: 8px;
}

.session-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}

.session-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--am-text-secondary);
}

.model-badge {
  font-size: 11px;
  color: #3b82f6;
  background: #dbeafe;
  padding: 2px 8px;
  border-radius: 4px;
  font-weight: 500;
}

.session-name {
  font-size: 12px;
  color: var(--am-text-secondary);
  margin-bottom: 8px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-progress {
  margin-bottom: 8px;
}

.session-stats {
  display: flex;
  align-items: center;
  gap: 12px;
}

.stat-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.stat-label {
  font-size: 11px;
  color: var(--am-text-muted);
}

.stat-value {
  font-size: 14px;
  font-weight: 600;
  color: var(--am-text);
}

.stat-divider {
  width: 1px;
  height: 24px;
  background: var(--am-border);
}

/* 总计统计 */
.totals-section {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
}

.total-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  background: linear-gradient(135deg, var(--am-bg-soft) 0%, var(--am-bg-hover) 100%);
  border-radius: 8px;
}

.total-icon {
  font-size: 24px;
}

.total-info {
  display: flex;
  flex-direction: column;
}

.total-value {
  font-size: 16px;
  font-weight: 700;
  color: var(--am-text);
}

.total-label {
  font-size: 11px;
  color: var(--am-text-secondary);
}

/* 今日统计 */
.today-section {
  padding-top: 12px;
  border-top: 1px solid var(--am-border-soft);
}

.section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--am-text-secondary);
  margin-bottom: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.chart-hint {
  font-size: 11px;
  font-weight: normal;
  color: var(--am-text-muted);
}

.today-stats {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 8px;
}

.today-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 10px;
  background: var(--am-bg-soft);
  border-radius: 6px;
}

.today-label {
  font-size: 11px;
  color: var(--am-text-muted);
  margin-bottom: 4px;
}

.today-value {
  font-size: 14px;
  font-weight: 600;
  color: var(--am-text);
}

/* 图表 */
.chart-section {
  padding-top: 12px;
  border-top: 1px solid var(--am-border-soft);
}

.chart-container {
  height: 120px;
}

/* 夜间模式：模型徽章蓝系浅底转半透明蓝底，文字转浅蓝（html.dark 由 src/utils/theme.js 驱动） */
html.dark .model-badge {
  color: #93c5fd;
  background: rgba(59, 130, 246, 0.16);
}
</style>
