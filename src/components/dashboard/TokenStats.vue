<template>
  <el-card class="token-stats-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">📊</span>
          <span class="header-title">Token 使用统计</span>
        </div>
        <div class="header-right">
          <el-button text size="small" @click="refresh" :loading="statsLoading">
            <el-icon><Refresh /></el-icon>
          </el-button>
        </div>
      </div>
    </template>
    
    <div v-if="statsLoading && !totals" class="loading-state">
      <el-skeleton :rows="4" animated />
    </div>
    
    <div v-else-if="statsError && !totals" class="error-state">
      <el-empty :description="statsError" :image-size="60">
        <template #extra>
          <el-button size="small" @click="refresh">重试</el-button>
        </template>
      </el-empty>
    </div>
    
    <div v-else-if="!currentSession" class="empty-state">
      <el-empty description="暂无会话数据" :image-size="60" />
    </div>
    
    <div v-else class="stats-content">
      <!-- 当前会话 -->
      <div class="current-session" v-if="currentSessionUsage">
        <div class="session-header">
          <span class="session-label">当前会话</span>
          <span class="model-badge">{{ currentSessionUsage.model }}</span>
        </div>
        <div class="session-name" :title="currentSession.key">
          {{ getSessionDisplayName(currentSession.key) }}
        </div>
        <el-progress 
          :percentage="currentSessionUsage.percent"
          :stroke-width="10"
          :color="getProgressColor(currentSessionUsage.percent)"
          class="session-progress"
        />
        <div class="session-stats">
          <div class="stat-item">
            <span class="stat-label">已用</span>
            <span class="stat-value">{{ formatTokens(currentSessionUsage.used) }}</span>
          </div>
          <div class="stat-divider"></div>
          <div class="stat-item">
            <span class="stat-label">总量</span>
            <span class="stat-value">{{ formatTokens(currentSessionUsage.total) }}</span>
          </div>
        </div>
      </div>
      
      <!-- 总计统计 -->
      <div class="totals-section">
        <div class="total-item">
          <span class="total-icon">📝</span>
          <div class="total-info">
            <span class="total-value">{{ formatTokens(monthlyTokens) }}</span>
            <span class="total-label">总 Token</span>
          </div>
        </div>
        <div class="total-item">
          <span class="total-icon">📊</span>
          <div class="total-info">
            <span class="total-value">{{ totals?.sessions || 0 }}</span>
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
  </el-card>
</template>

<script setup>
import { onMounted, computed } from 'vue'
import { useTokenStatsStore } from '../../stores/tokenStats'
import { Refresh } from '@element-plus/icons-vue'
import TokenChart from './TokenChart.vue'

const tokenStatsStore = useTokenStatsStore()

// Getters
const statsLoading = computed(() => tokenStatsStore.statsLoading)
const statsError = computed(() => tokenStatsStore.statsError)
const totals = computed(() => tokenStatsStore.totals)
const currentSession = computed(() => tokenStatsStore.currentSession)
const currentSessionUsage = computed(() => tokenStatsStore.currentSessionUsage)
const monthlyTokens = computed(() => tokenStatsStore.monthlyTokens)
const todayStats = computed(() => tokenStatsStore.todayStats)
const recentDays = computed(() => tokenStatsStore.recentDays)

// Methods
const refresh = () => tokenStatsStore.refresh()

// 获取会话显示名称
function getSessionDisplayName(key) {
  if (!key) return '未知会话'
  
  // key 格式: agent:main:channel:type:id 或 agent:main:main
  const parts = key.split(':')
  
  if (parts.length === 3 && parts[2] === 'main') {
    return '本地调试会话'
  }
  
  // 提取渠道和类型
  const channel = parts[2] || ''
  const chatType = parts[3] || ''
  
  if (channel === 'openclaw-weixin') {
    return '微信会话'
  }
  if (channel === 'feishu') {
    return chatType === 'direct' ? '飞书私聊' : '飞书群聊'
  }
  if (channel === 'telegram') {
    return 'Telegram'
  }
  
  // 截取最后一段作为短名称
  const lastPart = parts[parts.length - 1]
  if (lastPart && lastPart.length > 20) {
    return lastPart.substring(0, 20) + '...'
  }
  
  return lastPart || key
}

// Token 数量格式化
function formatTokens(num) {
  if (!num) return '0'
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`
  if (num >= 1000) return `${(num / 1000).toFixed(1)}K`
  return num.toString()
}

// 进度条颜色
function getProgressColor(percent) {
  if (percent < 50) return '#10b981'
  if (percent < 80) return '#f59e0b'
  return '#ef4444'
}

onMounted(() => {
  tokenStatsStore.initialize()
})
</script>

<style scoped>
.token-stats-card {
  border-radius: 12px;
}

.token-stats-card :deep(.el-card__header) {
  padding: 12px 16px;
  border-bottom: 1px solid #e5e7eb;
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

.header-icon {
  font-size: 18px;
}

.header-title {
  font-size: 15px;
  font-weight: 600;
  color: #1f2937;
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

/* 当前会话 */
.current-session {
  padding: 12px;
  background: #f9fafb;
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
  color: #374151;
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
  color: #6b7280;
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
  color: #9ca3af;
}

.stat-value {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
}

.stat-divider {
  width: 1px;
  height: 24px;
  background: #e5e7eb;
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
  background: linear-gradient(135deg, #f0f9ff 0%, #e0f2fe 100%);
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
  color: #1f2937;
}

.total-label {
  font-size: 11px;
  color: #6b7280;
}

/* 今日统计 */
.today-section {
  padding-top: 12px;
  border-top: 1px solid #f3f4f6;
}

.section-title {
  font-size: 13px;
  font-weight: 600;
  color: #374151;
  margin-bottom: 10px;
  display: flex;
  align-items: center;
  gap: 8px;
}

.chart-hint {
  font-size: 11px;
  font-weight: normal;
  color: #9ca3af;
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
  background: #f9fafb;
  border-radius: 6px;
}

.today-label {
  font-size: 11px;
  color: #9ca3af;
  margin-bottom: 4px;
}

.today-value {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
}

/* 图表 */
.chart-section {
  padding-top: 12px;
  border-top: 1px solid #f3f4f6;
}

.chart-container {
  height: 120px;
}
</style>
