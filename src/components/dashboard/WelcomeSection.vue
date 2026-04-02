<template>
  <el-card class="welcome-card">
    <div class="welcome-content">
      <!-- 问候语 -->
      <div class="greeting-row">
        <span class="greeting-emoji">{{ greetingEmoji }}</span>
        <div class="greeting-text">
          <span class="greeting-main">{{ greeting }}，铠哥</span>
          <span class="greeting-date">{{ shortDate }}</span>
        </div>
      </div>
      
      <!-- 统计卡片 -->
      <div class="stats-row">
        <div class="stat-item">
          <span class="stat-icon">💬</span>
          <div class="stat-data">
            <span class="stat-value">{{ sessionStats.messages }}</span>
            <span class="stat-label">消息</span>
          </div>
        </div>
        <div class="stat-item">
          <span class="stat-icon">⚡</span>
          <div class="stat-data">
            <span class="stat-value">{{ sessionStats.tasks }}</span>
            <span class="stat-label">任务</span>
          </div>
        </div>
        <div class="stat-item">
          <span class="stat-icon">⏱️</span>
          <div class="stat-data">
            <span class="stat-value">{{ sessionStats.duration }}</span>
            <span class="stat-label">时长</span>
          </div>
        </div>
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { computed } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'

dayjs.locale('zh-cn')

const openclawStore = useOpenClawStore()

// 会话统计
const sessionStats = computed(() => {
  return calculateSessionStats()
})

function calculateSessionStats() {
  const today = dayjs().format('YYYY-MM-DD')
  const memoryFiles = openclawStore.workspaceFiles?.memory || {}
  const todayContent = memoryFiles[`${today}.md`]
  
  if (!todayContent) {
    return { messages: 0, tasks: 0, duration: '0h' }
  }
  
  const result = parseTodayStats(todayContent)
  result.messages = estimateMessages(result.tasks)
  
  return result
}

function parseTodayStats(content) {
  const lines = content.split('\n')
  let taskCount = 0
  let totalMinutes = 0
  
  lines.forEach(line => {
    const trimmed = line.trim()
    
    if (trimmed.startsWith('- [x]')) {
      const rawTitle = trimmed.substring(5).trim()
      const parsed = parseTimeFromTitle(rawTitle)
      
      if (parsed.startTime) {
        taskCount++
        
        if (parsed.startTime && parsed.endTime) {
          const [sh, sm] = parsed.startTime.split(':').map(Number)
          const [eh, em] = parsed.endTime.split(':').map(Number)
          const diff = (eh * 60 + em) - (sh * 60 + sm)
          if (diff > 0) {
            totalMinutes += diff
          }
        } else if (parsed.startTime) {
          totalMinutes += 30
        }
      }
    }
  })
  
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  let duration = ''
  if (hours > 0 && minutes > 0) {
    duration = `${hours}h${minutes}m`
  } else if (hours > 0) {
    duration = `${hours}h`
  } else if (minutes > 0) {
    duration = `${minutes}m`
  } else {
    duration = '0h'
  }
  
  return {
    tasks: taskCount,
    duration: duration
  }
}

function parseTimeFromTitle(title) {
  const timeRangeMatch = title.match(/^(\d{1,2}:\d{2})-(\d{1,2}:\d{2})\s+(.+)$/)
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

function estimateMessages(taskCount) {
  if (taskCount === 0) return 0
  return taskCount * 4 + Math.floor(Math.random() * 3)
}

// 问候语
const greeting = computed(() => {
  const hour = dayjs().hour()
  if (hour >= 5 && hour < 12) return '早上好'
  if (hour >= 12 && hour < 14) return '中午好'
  if (hour >= 14 && hour < 18) return '下午好'
  if (hour >= 18 && hour < 22) return '晚上好'
  return '夜深了'
})

const greetingEmoji = computed(() => {
  const hour = dayjs().hour()
  if (hour >= 5 && hour < 12) return '☀️'
  if (hour >= 12 && hour < 18) return '🌤️'
  if (hour >= 18 && hour < 22) return '🌙'
  return '😴'
})

// 短日期
const shortDate = computed(() => {
  const weekdays = ['日', '一', '二', '三', '四', '五', '六']
  const d = dayjs()
  return `${d.month() + 1}月${d.date()}日 周${weekdays[d.day()]}`
})
</script>

<style scoped>
.welcome-card {
  height: 100%;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border: none;
}

.welcome-card :deep(.el-card__body) {
  padding: 20px;
  height: 100%;
}

.welcome-content {
  display: flex;
  flex-direction: column;
  gap: 20px;
  height: 100%;
}

.greeting-row {
  display: flex;
  align-items: center;
  gap: 12px;
  color: white;
}

.greeting-emoji {
  font-size: 36px;
  animation: bounce 2s ease-in-out infinite;
}

@keyframes bounce {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
}

.greeting-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.greeting-main {
  font-size: 20px;
  font-weight: 600;
}

.greeting-date {
  font-size: 13px;
  opacity: 0.85;
}

.stats-row {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}

.stat-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 12px;
  background: rgba(255, 255, 255, 0.15);
  backdrop-filter: blur(10px);
  border-radius: 10px;
  transition: transform 0.2s, background 0.2s;
}

.stat-item:hover {
  transform: translateY(-2px);
  background: rgba(255, 255, 255, 0.2);
}

.stat-icon {
  font-size: 20px;
}

.stat-data {
  display: flex;
  flex-direction: column;
  color: white;
}

.stat-value {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.2;
}

.stat-label {
  font-size: 11px;
  opacity: 0.8;
}
</style>
