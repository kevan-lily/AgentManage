<template>
  <el-card class="today-overview-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">📊</span>
        <span class="header-title">今日任务统计</span>
        <span class="progress-badge" :class="progressClass">{{ progressPercent }}%</span>
      </div>
    </template>
    
    <div class="stats-container">
      <!-- 左侧：已完成 -->
      <div class="stat-box completed">
        <div class="stat-header">
          <span class="stat-icon">✅</span>
          <span class="stat-label">已完成</span>
          <span class="stat-count">{{ stats.completed }}</span>
        </div>
        <div class="stat-tasks" v-if="completedTasks.length > 0">
          <div class="task-item" v-for="task in completedTasks" :key="task.id">
            <el-checkbox :model-value="true" disabled size="small" />
            <span class="task-text">{{ task.title }}</span>
            <span class="task-time" v-if="task.startTime">{{ task.startTime }}</span>
          </div>
        </div>
        <div class="empty-hint" v-else>暂无已完成任务</div>
      </div>
      
      <!-- 右侧：待处理 -->
      <div class="stat-box pending">
        <div class="stat-header">
          <span class="stat-icon">📋</span>
          <span class="stat-label">待处理</span>
          <span class="stat-count">{{ stats.pending }}</span>
        </div>
        <div class="stat-tasks" v-if="pendingTasks.length > 0">
          <div class="task-item" v-for="task in pendingTasks" :key="task.id">
            <el-checkbox disabled size="small" />
            <span class="task-text">{{ task.title }}</span>
          </div>
        </div>
        <div class="empty-hint" v-else>
          <template v-if="stats.completed > 0">🎉 任务全部完成！</template>
          <template v-else>暂无待办任务</template>
        </div>
      </div>
    </div>
    
    <!-- 底部进度条 -->
    <div class="progress-section">
      <el-progress 
        :percentage="progressPercent" 
        :stroke-width="10"
        :color="progressColor"
      >
        <template #default="{ percentage }">
          <span class="progress-text">总进度 {{ percentage }}%</span>
        </template>
      </el-progress>
    </div>
  </el-card>
</template>

<script setup>
import { computed } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'

const openclawStore = useOpenClawStore()

// 从 memory 文件解析今日任务
const todayTasks = computed(() => {
  const today = new Date().toISOString().split('T')[0]
  const memoryFiles = openclawStore.workspaceFiles?.memory || {}
  const todayContent = memoryFiles[`${today}.md`]
  if (!todayContent) return []
  return parseTasks(todayContent)
})

// 统计数据
const stats = computed(() => {
  const completed = todayTasks.value.filter(t => t.completed).length
  const pending = todayTasks.value.filter(t => !t.completed).length
  return { completed, pending, total: todayTasks.value.length }
})

// 已完成任务
const completedTasks = computed(() => 
  todayTasks.value.filter(t => t.completed)
)

// 待办任务
const pendingTasks = computed(() => 
  todayTasks.value.filter(t => !t.completed)
)

// 进度百分比
const progressPercent = computed(() => {
  if (stats.value.total === 0) return 0
  return Math.round((stats.value.completed / stats.value.total) * 100)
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

// 解析任务
function parseTasks(content) {
  const lines = content.split('\n')
  const tasks = []
  let taskIndex = 0
  
  lines.forEach(line => {
    const trimmed = line.trim()
    if (trimmed.startsWith('- [ ]') || trimmed.startsWith('- [x]')) {
      const isCompleted = trimmed.startsWith('- [x]')
      const rawTitle = trimmed.replace(/- \[[x ]\]\s*/, '')
      const parsed = parseTimeFromTitle(rawTitle)
      
      taskIndex++
      tasks.push({
        id: taskIndex,
        title: parsed.title,
        completed: isCompleted,
        startTime: parsed.startTime
      })
    }
  })
  return tasks
}

// 解析时间
function parseTimeFromTitle(title) {
  const timeRangeMatch = title.match(/^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})\s+(.+)$/)
  const timeMatch = title.match(/^(\d{1,2}:\d{2})\s+(.+)$/)
  
  if (timeRangeMatch) {
    return { startTime: timeRangeMatch[1], title: timeRangeMatch[3] }
  } else if (timeMatch) {
    return { startTime: timeMatch[1], title: timeMatch[2] }
  }
  return { startTime: null, title }
}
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

/* 任务列表 */
.stat-tasks {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 300px;
  overflow-y: auto;
}

.task-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: rgba(255, 255, 255, 0.7);
  border-radius: 8px;
  transition: background 0.2s;
}

.task-item:hover {
  background: rgba(255, 255, 255, 0.9);
}

.task-text {
  flex: 1;
  font-size: 13px;
  color: #374151;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.task-time {
  font-size: 11px;
  color: #9ca3af;
  font-family: 'SF Mono', monospace;
  background: rgba(0, 0, 0, 0.05);
  padding: 2px 6px;
  border-radius: 4px;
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
.stat-tasks::-webkit-scrollbar {
  width: 4px;
}

.stat-tasks::-webkit-scrollbar-track {
  background: transparent;
}

.stat-tasks::-webkit-scrollbar-thumb {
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
