<template>
  <el-card class="task-timeline-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">📋</span>
          <span class="header-title">会话记录</span>
          <el-date-picker
            v-model="selectedDate"
            type="date"
            placeholder="选择日期"
            format="MM月DD日"
            value-format="YYYY-MM-DD"
            :clearable="false"
            :editable="false"
            size="small"
            class="date-picker"
            :disabled-date="disableFutureDate"
          />
        </div>
        <span class="task-count">✓ {{ daySessions.length }} 个会话</span>
      </div>
    </template>

    <!-- 用量数据不可用占位 -->
    <div v-if="usageStore.unavailable" class="empty-hint">
      用量数据不可用
    </div>

    <div class="sections-wrapper" v-else-if="daySessions.length > 0">
      <div class="session-flow">
        <div
          v-for="s in daySessions"
          :key="s.id"
          class="session-card"
        >
          <div class="session-marker" :class="markerClass(s)">
            <el-icon><Clock /></el-icon>
          </div>
          <div class="session-body">
            <div class="session-title">{{ s.title || '未命名会话' }}</div>
            <div class="session-meta">
              <el-tag size="small" :type="outcomeTagType(s.outcome)" v-if="s.outcome">
                {{ outcomeText(s.outcome) }}
              </el-tag>
              <span class="meta-item meta-model" v-if="s.model?.id" :title="s.model.id">{{ s.model.id }}</span>
              <span class="meta-item" v-if="tokensOf(s)">{{ formatTokens(tokensOf(s)) }} tokens</span>
              <span class="meta-item" v-if="durationText(s)">{{ durationText(s) }}</span>
            </div>
          </div>
          <span class="session-time">{{ formatTime(s.time?.updated) }}</span>
        </div>
      </div>
    </div>

    <el-empty v-else :image-size="80">
      <template #description>
        <p>{{ emptyMessage }}</p>
      </template>
    </el-empty>
  </el-card>
</template>

<script setup>
import { computed, onMounted, ref } from 'vue'
import { useUsageStore } from '../../stores/usage'
import { formatTokens, sessionDurationMinutes, sessionTotalTokens, sessionsOfDay } from '../../utils/usageAgg'
import { Clock } from '@element-plus/icons-vue'

const usageStore = useUsageStore()

onMounted(() => {
  usageStore.loadUsage()
})

// 日期选择器 - 初始化为今天
const now = new Date()
const selectedDate = ref(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`)

// 禁选未来日期
function disableFutureDate(date) {
  return date.getTime() > Date.now()
}

// 选中日期的会话（更新时间倒序）
const daySessions = computed(() => sessionsOfDay(usageStore.sessions, selectedDate.value))

// 空状态提示
const emptyMessage = computed(() => {
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  if (selectedDate.value === todayStr) {
    return '今天还没有会话记录'
  }
  const parts = selectedDate.value.split('-')
  return `${parseInt(parts[1])}月${parseInt(parts[2])}日暂无会话记录`
})

// 会话 Token 总量
function tokensOf(s) {
  return sessionTotalTokens(s)
}

// 时长文案（分钟数 → 人类可读）
function durationText(s) {
  const minutes = sessionDurationMinutes(s)
  if (minutes === null) return ''
  if (minutes < 1) return '<1 分钟'
  if (minutes < 60) return `${minutes} 分钟`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m > 0 ? `${h}h${m}m` : `${h}h`
}

// 时间线节点样式按结果着色
function markerClass(s) {
  if (s.outcome === 'failed') return 'failed'
  if (s.outcome === 'interrupted') return 'interrupted'
  return 'succeeded'
}

function outcomeTagType(outcome) {
  if (outcome === 'failed') return 'danger'
  if (outcome === 'interrupted') return 'warning'
  return 'success'
}

function outcomeText(outcome) {
  if (outcome === 'failed') return '失败'
  if (outcome === 'interrupted') return '中断'
  return '成功'
}

// 时间戳 → 时:分
function formatTime(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
</script>

<style scoped>
.task-timeline-card {
  height: 100%;
  min-height: 400px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.header-icon {
  font-size: 18px;
}

.header-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}

.date-picker {
  width: 130px;
}

.task-count {
  font-size: 13px;
  color: #10b981;
  background: #ecfdf5;
  padding: 4px 12px;
  border-radius: 12px;
  font-weight: 500;
}

.sections-wrapper {
  padding: 8px 0;
  max-height: 500px;
  overflow-y: auto;
}

.empty-hint {
  text-align: center;
  padding: 40px 0;
  color: #9ca3af;
  font-size: 13px;
}

/* 会话时间线 */
.session-flow {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.session-card {
  display: flex;
  gap: 10px;
  padding: 10px;
  background: white;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  transition: all 0.2s ease;
}

.session-card:hover {
  background: #f9fafb;
  border-color: #d1d5db;
}

.session-marker {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  margin-top: 2px;
}

.session-marker.succeeded {
  background: #d1fae5;
  color: #10b981;
}

.session-marker.failed {
  background: #fee2e2;
  color: #ef4444;
}

.session-marker.interrupted {
  background: #fef3c7;
  color: #f59e0b;
}

.session-body {
  flex: 1;
  min-width: 0;
}

.session-title {
  font-size: 13px;
  color: #1f2937;
  font-weight: 500;
  line-height: 1.5;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-meta {
  margin-top: 5px;
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  min-width: 0;
}

.meta-item {
  font-size: 11px;
  color: #6b7280;
}

/* model id 可能很长（providerID/modelID）：窄列下单行截断，悬浮看全名 */
.meta-model {
  max-width: 130px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-family: 'SF Mono', 'Monaco', monospace;
  font-size: 10px;
}

.session-time {
  font-size: 11px;
  color: #9ca3af;
  font-family: 'SF Mono', monospace;
  flex-shrink: 0;
}

/* 滚动条 */
.sections-wrapper::-webkit-scrollbar {
  width: 4px;
}

.sections-wrapper::-webkit-scrollbar-track {
  background: transparent;
}

.sections-wrapper::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 2px;
}
</style>
