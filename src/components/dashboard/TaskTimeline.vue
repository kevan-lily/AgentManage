<template>
  <el-card class="task-timeline-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">📍</span>
          <span class="header-title">工作轨迹</span>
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
            @change="onDateChange"
          />
        </div>
        <span class="task-count">已完成 {{ completedCount }} 项</span>
      </div>
    </template>
    
    <div class="timeline-wrapper" v-if="tasks.length > 0">
      <div class="timeline">
        <div 
          v-for="task in tasks" 
          :key="task.id"
          class="task-item"
          @click="showTaskDetail(task)"
        >
          <div class="task-time">
            <span class="time-start">{{ task.startTime }}</span>
            <span v-if="task.endTime" class="time-end">→ {{ task.endTime }}</span>
          </div>
          <div class="task-connector">
            <div class="connector-dot"></div>
            <div class="connector-line"></div>
          </div>
          <div class="task-card">
            <div class="task-header">
              <span class="task-title">{{ task.title }}</span>
              <span class="task-duration" v-if="task.durationText">{{ task.durationText }}</span>
            </div>
            <div class="task-section" v-if="task.section">{{ task.section }}</div>
          </div>
        </div>
      </div>
    </div>
    
    <el-empty v-else description="暂无工作记录" :image-size="80">
      <template #description>
        <p>{{ emptyMessage }}</p>
      </template>
    </el-empty>

    <!-- 任务详情弹窗 -->
    <el-dialog 
      v-model="dialogVisible" 
      :title="currentTask?.title"
      width="520px"
      class="task-detail-dialog"
      :close-on-click-modal="true"
    >
      <div class="task-detail" v-if="currentTask">
        <div class="detail-row">
          <span class="detail-icon">⏱</span>
          <div class="detail-content">
            <div class="detail-label">执行时间</div>
            <div class="detail-value time-value">
              {{ currentTask.startTime }}{{ currentTask.endTime ? ' → ' + currentTask.endTime : '' }}
            </div>
          </div>
        </div>
        <div class="detail-row" v-if="currentTask.durationText">
          <span class="detail-icon">⏰</span>
          <div class="detail-content">
            <div class="detail-label">耗时</div>
            <div class="detail-value highlight">{{ currentTask.durationText }}</div>
          </div>
        </div>
        <div class="detail-row" v-if="currentTask.section">
          <span class="detail-icon">📂</span>
          <div class="detail-content">
            <div class="detail-label">所属章节</div>
            <div class="detail-value">{{ currentTask.section }}</div>
          </div>
        </div>
        <div class="detail-row" v-if="currentTask.description">
          <span class="detail-icon">📝</span>
          <div class="detail-content">
            <div class="detail-label">任务描述</div>
            <div class="detail-value desc-value">{{ currentTask.description }}</div>
          </div>
        </div>
        <div class="detail-row">
          <span class="detail-icon">✅</span>
          <div class="detail-content">
            <div class="detail-label">完成状态</div>
            <div class="detail-value">
              <el-tag type="success" size="small">已完成</el-tag>
            </div>
          </div>
        </div>
      </div>
      <template #footer>
        <el-button @click="dialogVisible = false">关闭</el-button>
      </template>
    </el-dialog>
  </el-card>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'

const openclawStore = useOpenClawStore()
const dialogVisible = ref(false)
const currentTask = ref(null)

// 日期选择器 - 初始化为今天，格式为 YYYY-MM-DD 字符串
const today = new Date()
const selectedDate = ref(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`)

// 从 memory 文件解析已完成的任务
const tasks = computed(() => {
  const dateStr = selectedDate.value
  const notes = openclawStore.workspaceFiles?.memory || {}
  const dateContent = notes[`${dateStr}.md`]
  
  console.log('DateStr:', dateStr)
  console.log('Available files:', Object.keys(notes))
  console.log('Content:', dateContent ? dateContent.substring(0, 200) : 'NOT FOUND')
  
  if (!dateContent) return []
  
  return parseCompletedTasks(dateContent)
})

// 空状态提示
const emptyMessage = computed(() => {
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  if (selectedDate.value === todayStr) {
    return '今天还没有完成任务记录'
  }
  const parts = selectedDate.value.split('-')
  return `${parseInt(parts[1])}月${parseInt(parts[2])}日暂无工作记录`
})

// 已完成任务数量
const completedCount = computed(() => tasks.value.length)

// 日期变化处理
function onDateChange(val) {
  console.log('Date changed to:', val)
}

// 解析已完成的任务（只要 - [x] 的，不包括 - [ ] 待办）
function parseCompletedTasks(content) {
  const lines = content.split('\n')
  const completedTasks = []
  let currentSection = ''
  let taskIndex = 0
  let currentDescription = []
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    
    // 记录当前章节
    if (trimmed.startsWith('## ')) {
      currentSection = trimmed.replace('## ', '')
      currentDescription = []
    } else if (trimmed.startsWith('### ')) {
      currentSection = trimmed.replace('### ', '')
      currentDescription = []
    } 
    // 只解析已完成的任务（必须是 - [x] 开头，带时间的）
    else if (trimmed.startsWith('- [x]')) {
      // 保存上一个任务的描述
      if (taskIndex > 0 && completedTasks.length > 0) {
        const lastTask = completedTasks[completedTasks.length - 1]
        if (currentDescription.length > 0) {
          lastTask.description = currentDescription.join('\n').trim()
        }
      }
      
      const rawTitle = trimmed.substring(5).trim() // 去掉 '- [x]'
      const parsed = parseTimeFromTitle(rawTitle)
      
      // 必须有时间才显示（过滤掉没有时间的已完成项）
      if (parsed.startTime) {
        taskIndex++
        currentDescription = []
        
        completedTasks.push({
          id: taskIndex,
          startTime: parsed.startTime,
          endTime: parsed.endTime,
          title: parsed.title,
          durationText: calculateDuration(parsed.startTime, parsed.endTime),
          section: currentSection,
          description: null
        })
      }
    }
    // 收集任务下方的描述内容（缩进的文本）
    else if (trimmed.startsWith('- ') && !trimmed.startsWith('- [ ]') && !trimmed.startsWith('- [x]') && taskIndex > 0) {
      // 这是任务下的子项描述
      const descLine = trimmed.substring(2).trim()
      if (descLine && completedTasks.length > 0) {
        currentDescription.push('• ' + descLine)
      }
    }
  }
  
  // 保存最后一个任务的描述
  if (taskIndex > 0 && completedTasks.length > 0 && currentDescription.length > 0) {
    const lastTask = completedTasks[completedTasks.length - 1]
    lastTask.description = currentDescription.join('\n').trim()
  }
  
  // 按开始时间倒序排序（最新的在上面）
  completedTasks.sort((a, b) => {
    const [ah, am] = a.startTime.split(':').map(Number)
    const [bh, bm] = b.startTime.split(':').map(Number)
    return (bh * 60 + bm) - (ah * 60 + am)
  })
  
  return completedTasks
}

// 解析时间格式
function parseTimeFromTitle(title) {
  // 匹配 "09:00-10:30 任务内容" 或 "09:40-10:05 任务内容"
  const timeRangeMatch = title.match(/^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})\s+(.+)$/)
  // 匹配 "09:00 任务内容"
  const timeMatch = title.match(/^(\d{1,2}:\d{2})\s+(.+)$/)
  
  if (timeRangeMatch) {
    return {
      startTime: timeRangeMatch[1],
      endTime: timeRangeMatch[2],
      title: timeRangeMatch[3]
    }
  } else if (timeMatch) {
    return {
      startTime: timeMatch[1],
      endTime: null,
      title: timeMatch[2]
    }
  }
  
  return { startTime: null, endTime: null, title }
}

// 计算时长
function calculateDuration(startTime, endTime) {
  if (!startTime || !endTime) return ''
  
  const [sh, sm] = startTime.split(':').map(Number)
  const [eh, em] = endTime.split(':').map(Number)
  const diff = (eh * 60 + em) - (sh * 60 + sm)
  
  if (diff <= 0) return ''
  
  const hours = Math.floor(diff / 60)
  const minutes = diff % 60
  
  if (hours > 0 && minutes > 0) return `${hours}h ${minutes}min`
  if (hours > 0) return `${hours}h`
  return `${minutes}min`
}

// 显示任务详情
function showTaskDetail(task) {
  currentTask.value = task
  dialogVisible.value = true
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

.header-title{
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
}

.timeline-wrapper {
  padding: 8px 0;
  max-height: 500px;
  overflow-y: auto;
}

.task-item {
  display: flex;
  gap: 16px;
  padding: 12px 0;
  cursor: pointer;
  transition: all 0.2s ease;
}

.task-item:hover .task-card {
  background: #f0f9ff;
  border-color: #3b82f6;
  transform: translateX(4px);
}

.task-time {
  width: 80px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  padding-top: 4px;
}

.time-start {
  font-size: 15px;
  font-weight: 600;
  color: #374151;
  font-family: 'SF Mono', Monaco, monospace;
}

.time-end {
  font-size: 12px;
  color: #9ca3af;
  margin-top: 2px;
}

.task-connector {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
}

.connector-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.2);
  flex-shrink: 0;
}

.connector-line {
  width: 2px;
  flex: 1;
  min-height: 24px;
  background: linear-gradient(to bottom, #e5e7eb, transparent);
}

.task-item:last-child .connector-line {
  display: none;
}

.task-card {
  flex: 1;
  background: #f9fafb;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 12px 16px;
  transition: all 0.2s ease;
}

.task-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}

.task-title {
  font-size: 14px;
  font-weight: 500;
  color: #1f2937;
  flex: 1;
}

.task-duration {
  font-size: 12px;
  color: #6366f1;
  background: #eef2ff;
  padding: 2px 8px;
  border-radius: 4px;
  font-weight: 500;
}

.task-section {
  font-size: 12px;
  color: #9ca3af;
  margin-top: 4px;
}

/* 任务详情弹窗 */
.task-detail {
  padding: 8px 0;
}

.detail-row {
  display: flex;
  gap: 16px;
  padding: 16px 0;
  border-bottom: 1px solid #f3f4f6;
}

.detail-row:last-child {
  border-bottom: none;
}

.detail-icon {
  font-size: 20px;
  width: 32px;
  text-align: center;
  flex-shrink: 0;
}

.detail-content {
  flex: 1;
}

.detail-label {
  font-size: 12px;
  color: #9ca3af;
  margin-bottom: 4px;
}

.detail-value {
  font-size: 14px;
  color: #1f2937;
  font-weight: 500;
}

.detail-value.highlight {
  color: #6366f1;
  font-size: 16px;
}

.detail-value.time-value {
  font-family: 'SF Mono', Monaco, monospace;
}

.detail-value.desc-value {
  font-weight: 400;
  line-height: 1.6;
  white-space: pre-wrap;
}

/* 滚动条 */
.timeline-wrapper::-webkit-scrollbar {
  width: 4px;
}

.timeline-wrapper::-webkit-scrollbar-track {
  background: transparent;
}

.timeline-wrapper::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 2px;
}
</style>
