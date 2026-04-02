<template>
  <el-card class="today-overview-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">🎯</span>
        <span class="header-title">今日概览</span>
      </div>
    </template>
    
    <!-- 统计数字 -->
    <div class="stats-row">
      <div class="stat-item">
        <span class="stat-value completed">{{ stats.completed }}</span>
        <span class="stat-label">已完成</span>
      </div>
      <div class="stat-divider"></div>
      <div class="stat-item">
        <span class="stat-value pending">{{ stats.pending }}</span>
        <span class="stat-label">待办</span>
      </div>
      <div class="stat-divider"></div>
      <div class="stat-item">
        <span class="stat-value total">{{ stats.total }}</span>
        <span class="stat-label">总计</span>
      </div>
    </div>
    
    <!-- 进度条 -->
    <div class="progress-section">
      <div class="progress-header">
        <span>完成进度</span>
        <span class="progress-percent">{{ progressPercent }}%</span>
      </div>
      <el-progress 
        :percentage="progressPercent" 
        :stroke-width="10"
        :color="progressColor"
        :show-text="false"
      />
    </div>
    
    <!-- 已完成列表 -->
    <div class="task-list-section" v-if="completedTasks.length > 0">
      <div class="list-header">
        <span class="list-icon">✅</span>
        <span>已完成 ({{ completedTasks.length }})</span>
      </div>
      <div class="task-list completed-list">
        <div 
          v-for="task in completedTasks" 
          :key="task.id"
          class="task-item completed"
        >
          <el-checkbox :model-value="true" disabled />
          <span class="task-title">{{ task.title }}</span>
          <span class="task-time" v-if="task.startTime">{{ task.startTime }}</span>
        </div>
      </div>
    </div>
    
    <!-- 待办列表 -->
    <div class="task-list-section" v-if="pendingTasks.length > 0">
      <div class="list-header">
        <span class="list-icon">📋</span>
        <span>待办 ({{ pendingTasks.length }})</span>
      </div>
      <div class="task-list pending-list">
        <div 
          v-for="task in pendingTasks" 
          :key="task.id"
          class="task-item pending"
        >
          <el-checkbox disabled />
          <span class="task-title">{{ task.title }}</span>
        </div>
      </div>
    </div>
    
    <el-empty v-else-if="stats.total === 0" description="暂无今日任务" :image-size="60" />
    <div v-else class="all-done">
      <span class="done-icon">🎉</span>
      <span class="done-text">今日任务已全部完成！</span>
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

// 已完成任务列表
const completedTasks = computed(() => todayTasks.value.filter(t => t.completed))

// 待办列表
const pendingTasks = computed(() => todayTasks.value.filter(t => !t.completed))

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
  height: 100%;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border: none;
  color: #fff;
}

.today-overview-card :deep(.el-card__header) {
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
  padding: 16px 20px;
}

.today-overview-card :deep(.el-card__body) {
  padding: 20px;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header-icon { font-size: 20px; }
.header-title { font-size: 16px; font-weight: 600; }

/* 统计行 */
.stats-row {
  display: flex;
  align-items: center;
  justify-content: space-around;
  padding: 20px 0;
  margin-bottom: 20px;
  background: rgba(255, 255, 255, 0.1);
  border-radius: 12px;
}

.stat-item {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
}

.stat-value {
  font-size: 32px;
  font-weight: 700;
  line-height: 1;
}

.stat-value.completed { color: #a7f3d0; }
.stat-value.pending { color: #fcd34d; }
.stat-value.total { color: #fff; }

.stat-label { font-size: 13px; opacity: 0.8; }

.stat-divider {
  width: 1px;
  height: 40px;
  background: rgba(255, 255, 255, 0.2);
}

/* 进度条 */
.progress-section { margin-bottom: 20px; }
.progress-header {
  display: flex;
  justify-content: space-between;
  margin-bottom: 8px;
  font-size: 14px;
  opacity: 0.9;
}
.progress-percent { font-weight: 600; }

/* 任务列表 */
.task-list-section { margin-bottom: 16px; }
.list-header {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 500;
  margin-bottom: 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}
.list-icon { font-size: 16px; }

.task-list {
  max-height: 150px;
  overflow-y: auto;
}

.task-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  margin-bottom: 6px;
  background: rgba(255, 255, 255, 0.1);
  border-radius: 6px;
  transition: background 0.2s;
}

.task-item:hover { background: rgba(255, 255, 255, 0.15); }
.task-item .task-title { flex: 1; font-size: 13px; }
.task-item.completed .task-title { opacity: 0.8; }
.task-item .task-time {
  font-size: 11px;
  opacity: 0.6;
  font-family: 'SF Mono', monospace;
}

/* 全部完成 */
.all-done {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  padding: 20px 0;
}
.done-icon { font-size: 40px; }
.done-text { font-size: 14px; opacity: 0.9; }

/* 空状态 */
:deep(.el-empty__description p) { color: rgba(255, 255, 255, 0.7); }

/* 滚动条 */
.task-list::-webkit-scrollbar { width: 4px; }
.task-list::-webkit-scrollbar-track { background: transparent; }
.task-list::-webkit-scrollbar-thumb { 
  background: rgba(255, 255, 255, 0.3); 
  border-radius: 2px; 
}
</style>
