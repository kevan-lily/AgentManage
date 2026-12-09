<template>
  <el-card class="today-overview-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">📊</span>
        <span class="header-title">今日会话统计</span>
        <span class="progress-badge" :class="progressClass">{{ progressPercent }}%</span>
      </div>
    </template>

    <!-- 用量数据不可用占位 -->
    <div v-if="usageStore.unavailable" class="empty-hint">
      用量数据不可用
    </div>

    <template v-else>
      <div class="stats-container">
        <!-- 左侧：成功会话 -->
        <div class="stat-box completed">
          <div class="stat-header">
            <span class="stat-icon">✅</span>
            <span class="stat-label">成功会话</span>
            <span class="stat-count">{{ succeeded.length }}</span>
          </div>
          <div class="session-list" v-if="succeeded.length > 0">
            <div class="session-item" v-for="s in succeeded" :key="s.id">
              <el-icon class="done-icon"><Select /></el-icon>
              <span class="session-text">{{ s.title || '未命名会话' }}</span>
              <span class="session-time" v-if="s.time?.updated">{{ formatTime(s.time.updated) }}</span>
            </div>
          </div>
          <div class="empty-hint" v-else>今日暂无成功会话</div>
        </div>

        <!-- 右侧：失败/中断 -->
        <div class="stat-box pending">
          <div class="stat-header">
            <span class="stat-icon">⚠️</span>
            <span class="stat-label">失败 / 中断</span>
            <span class="stat-count">{{ problems.length }}</span>
          </div>
          <div class="session-list" v-if="problems.length > 0">
            <div class="session-item" v-for="s in problems" :key="s.id">
              <el-icon class="problem-icon"><WarningFilled /></el-icon>
              <span class="session-text">{{ s.title || '未命名会话' }}</span>
              <el-tag size="small" :type="s.outcome === 'failed' ? 'danger' : 'warning'" class="outcome-tag">
                {{ s.outcome === 'failed' ? '失败' : '中断' }}
              </el-tag>
            </div>
          </div>
          <div class="empty-hint" v-else>
            <template v-if="succeeded.length > 0">🎉 今日全部成功！</template>
            <template v-else>今日暂无会话</template>
          </div>
        </div>
      </div>

      <!-- 底部进度条：成功率 -->
      <div class="progress-section">
        <el-progress
          :percentage="progressPercent"
          :stroke-width="10"
          :color="progressColor"
        >
          <template #default="{ percentage }">
            <span class="progress-text">成功率 {{ percentage }}%</span>
          </template>
        </el-progress>
      </div>
    </template>
  </el-card>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import { useUsageStore } from '../../stores/usage'
import { sessionsOfDay, localDate } from '../../utils/usageAgg'
import { Select, WarningFilled } from '@element-plus/icons-vue'

const usageStore = useUsageStore()

onMounted(() => {
  usageStore.loadUsage()
})

// 今日会话（更新时间倒序）
const todaySessions = computed(() => sessionsOfDay(usageStore.sessions, localDate(Date.now())))

// 成功会话（outcome 缺失视为未标注，计入成功侧、不计入失败）
const succeeded = computed(() => todaySessions.value.filter(s => s.outcome === 'succeeded' || !s.outcome))

// 失败与中断会话
const problems = computed(() => todaySessions.value.filter(s => s.outcome === 'failed' || s.outcome === 'interrupted'))

// 成功率（无会话时 0%）
const progressPercent = computed(() => {
  const total = todaySessions.value.length
  if (total === 0) return 0
  return Math.round((succeeded.value.length / total) * 100)
})

// 进度条颜色
const progressColor = computed(() => {
  if (progressPercent.value >= 80) return '#10b981'
  if (progressPercent.value >= 50) return '#f59e0b'
  return '#ef4444'
})

// 进度徽章样式
const progressClass = computed(() => {
  if (progressPercent.value >= 80) return 'success'
  if (progressPercent.value >= 50) return 'warning'
  return 'danger'
})

// 时间戳 → 时:分
function formatTime(ts) {
  const d = new Date(ts)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

// 暴露加载方法供父组件自动刷新调用（数据在 store，父组件刷新 store 即可）
function loadData() {
  return usageStore.loadUsage()
}

defineExpose({ loadData })
</script>

<style scoped>
.today-overview-card {
  width: 100%;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 10px;
}

.header-icon {
  font-size: 18px;
}

.header-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
  flex: 1;
}

.progress-badge {
  font-size: 14px;
  font-weight: 700;
  padding: 4px 14px;
  border-radius: 12px;
  color: white;
}

.progress-badge.success {
  background: linear-gradient(135deg, #10b981, #059669);
}

.progress-badge.warning {
  background: linear-gradient(135deg, #f59e0b, #d97706);
}

.progress-badge.danger {
  background: linear-gradient(135deg, #ef4444, #dc2626);
}

/* 统计容器 */
.stats-container {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 20px;
  margin-bottom: 20px;
}

.stat-box {
  padding: 20px;
  border-radius: 12px;
  min-height: 150px;
}

.stat-box.completed {
  background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%);
  border: 1px solid #a7f3d0;
}

.stat-box.pending {
  background: linear-gradient(135deg, #fef3c7 0%, #fde68a 100%);
  border: 1px solid #fcd34d;
}

.stat-header {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 16px;
  padding-bottom: 12px;
  border-bottom: 1px solid rgba(0, 0, 0, 0.05);
}

.stat-icon {
  font-size: 22px;
}

.stat-label {
  font-size: 15px;
  font-weight: 600;
  color: #6b7280;
  flex: 1;
}

.stat-count {
  font-size: 28px;
  font-weight: 800;
  line-height: 1;
}

.stat-box.completed .stat-count {
  color: #059669;
}

.stat-box.pending .stat-count {
  color: #d97706;
}

/* 会话列表 */
.session-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 300px;
  overflow-y: auto;
}

.session-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.7);
  border-radius: 8px;
  transition: background 0.2s;
}

.session-item:hover {
  background: rgba(255, 255, 255, 0.9);
}

.done-icon {
  color: #10b981;
}

.problem-icon {
  color: #f59e0b;
}

.session-text {
  flex: 1;
  font-size: 13px;
  color: #374151;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-time {
  font-size: 11px;
  color: #9ca3af;
  font-family: 'SF Mono', monospace;
  background: rgba(0, 0, 0, 0.05);
  padding: 2px 6px;
  border-radius: 4px;
}

.outcome-tag {
  flex-shrink: 0;
}

.empty-hint {
  font-size: 14px;
  color: #9ca3af;
  text-align: center;
  padding: 30px 0;
}

/* 进度条 */
.progress-section {
  padding-top: 16px;
  border-top: 1px solid #f3f4f6;
}

.progress-text {
  font-size: 13px;
  font-weight: 600;
  color: #1f2937;
}

/* 滚动条样式 */
.session-list::-webkit-scrollbar {
  width: 4px;
}

.session-list::-webkit-scrollbar-track {
  background: transparent;
}

.session-list::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.1);
  border-radius: 2px;
}

/* 响应式 */
@media (max-width: 768px) {
  .stats-container {
    grid-template-columns: 1fr;
  }
}
</style>
