<template>
  <div class="welcome-section">
    <div class="welcome-bg"></div>
    <div class="welcome-content">
      <div class="greeting">
        <span class="greeting-emoji">{{ greetingEmoji }}</span>
        <span class="greeting-text">{{ greeting }}，铠哥！</span>
      </div>
      <div class="date-info">
        <span class="date-main">{{ fullDate }}</span>
        <span class="date-lunar">{{ lunarDate }}</span>
      </div>
      <div class="weather-info">
        <span class="weather-icon">{{ weatherIcon }}</span>
        <span class="weather-text">{{ weatherText }}</span>
      </div>
      
      <!-- 会话统计卡片 -->
      <div class="session-stats">
        <div class="stats-title">📊 今日会话</div>
        <div class="stats-grid">
          <div class="stat-card">
            <div class="stat-icon">💬</div>
            <div class="stat-info">
              <div class="stat-value">{{ sessionStats.messages }}</div>
              <div class="stat-label">消息数</div>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon">⚡</div>
            <div class="stat-info">
              <div class="stat-value">{{ sessionStats.tasks }}</div>
              <div class="stat-label">任务数</div>
            </div>
          </div>
          <div class="stat-card">
            <div class="stat-icon">⏱️</div>
            <div class="stat-info">
              <div class="stat-value">{{ sessionStats.duration }}</div>
              <div class="stat-label">活跃时长</div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, onMounted } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'

dayjs.locale('zh-cn')

const openclawStore = useOpenClawStore()

const weather = ref({
  icon: '☀️',
  text: '晴 · 22°C · 空气质量优'
})

// 会话统计（从 memory 文件实时计算）
const sessionStats = computed(() => {
  return calculateSessionStats()
})

// 计算会话统计
function calculateSessionStats() {
  const today = dayjs().format('YYYY-MM-DD')
  const memoryFiles = openclawStore.workspaceFiles?.memory || {}
  const todayContent = memoryFiles[`${today}.md`]
  
  if (!todayContent) {
    return { messages: 0, tasks: 0, duration: '0h' }
  }
  
  const result = parseTodayStats(todayContent)
  
  // 消息数暂时用模拟值（需要接入实际会话记录）
  result.messages = estimateMessages(result.tasks)
  
  return result
}

// 解析今日统计
function parseTodayStats(content) {
  const lines = content.split('\n')
  let taskCount = 0
  let totalMinutes = 0
  
  lines.forEach(line => {
    const trimmed = line.trim()
    
    // 只统计已完成的任务
    if (trimmed.startsWith('- [x]')) {
      const rawTitle = trimmed.substring(5).trim()
      const parsed = parseTimeFromTitle(rawTitle)
      
      if (parsed.startTime) {
        taskCount++
        
        // 计算时长
        if (parsed.startTime && parsed.endTime) {
          const [sh, sm] = parsed.startTime.split(':').map(Number)
          const [eh, em] = parsed.endTime.split(':').map(Number)
          const diff = (eh * 60 + em) - (sh * 60 + sm)
          if (diff > 0) {
            totalMinutes += diff
          }
        } else if (parsed.startTime) {
          // 单时间点，默认计 30 分钟
          totalMinutes += 30
        }
      }
    }
  })
  
  // 格式化时长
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

// 解析时间格式
function parseTimeFromTitle(title) {
  // 匹配 "09:00-10:30 任务内容"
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

// 估算消息数（基于任务数，每个任务大约 3-5 条消息交互）
function estimateMessages(taskCount) {
  if (taskCount === 0) return 0
  return taskCount * 4 + Math.floor(Math.random() * 3)
}

// 动态问候语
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
  if (hour >= 5 && hour < 12) return '👋'
  if (hour >= 12 && hour < 18) return '🌤️'
  if (hour >= 18 && hour < 22) return '🌙'
  return '😴'
})

// 完整日期
const fullDate = computed(() => {
  const weekdays = ['日', '一', '二', '三', '四', '五', '六']
  const d = dayjs()
  return `${d.year()}年${d.month() + 1}月${d.date()}日 星期${weekdays[d.day()]}`
})

// 农历日期（简化版）
const lunarDate = computed(() => {
  return '农历三月初五'
})

const weatherIcon = computed(() => weather.value.icon)
const weatherText = computed(() => weather.value.text)

onMounted(async () => {
  // 可接入天气 API
})
</script>

<style scoped>
.welcome-section {
  position: relative;
  padding: 24px 28px;
  border-radius: 16px;
  overflow: hidden;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  height: 100%;
}

.welcome-bg {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: url("data:image/svg+xml,%3Csvg width='60' height='60' viewBox='0 0 60 60' xmlns='http://www.w3.org/2000/svg'%3E%3Cg fill='none' fill-rule='evenodd'%3E%3Cg fill='%23ffffff' fill-opacity='0.06'%3E%3Cpath d='M36 34v-4h-2v4h-4v2h4v4h2v-4h4v-2h-4zm0-30V0h-2v4h-4v2h4v4h2V6h4V4h-4zM6 34v-4H4v4H0v2h4v4h2v-4h4v-2H6zM6 4V0H4v4H0v2h4v4h2V6h4V4H6z'/%3E%3C/g%3E%3C/g%3E%3C/svg%3E");
  animation: bgMove 20s linear infinite;
}

@keyframes bgMove {
  0% { background-position: 0 0; }
  100% { background-position: 60px 60px; }
}

.welcome-content {
  position: relative;
  z-index: 1;
  color: white;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.greeting {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.greeting-emoji {
  font-size: 28px;
  animation: wave 2s ease-in-out infinite;
}

@keyframes wave {
  0%, 100% { transform: rotate(0deg); }
  25% { transform: rotate(20deg); }
  75% { transform: rotate(-20deg); }
}

.greeting-text {
  font-size: 22px;
  font-weight: 600;
  text-shadow: 0 2px 4px rgba(0, 0, 0, 0.1);
}

.date-info {
  display: flex;
  gap: 12px;
  margin-bottom: 6px;
}

.date-main {
  font-size: 14px;
  opacity: 0.95;
}

.date-lunar {
  font-size: 13px;
  opacity: 0.8;
  padding: 2px 8px;
  background: rgba(255, 255, 255, 0.15);
  border-radius: 4px;
}

.weather-info {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 16px;
}

.weather-icon {
  font-size: 18px;
}

.weather-text {
  font-size: 13px;
  opacity: 0.9;
}

/* 会话统计 */
.session-stats {
  margin-top: auto;
  background: rgba(255, 255, 255, 0.1);
  backdrop-filter: blur(10px);
  border-radius: 12px;
  padding: 16px;
}

.stats-title {
  font-size: 13px;
  font-weight: 500;
  margin-bottom: 12px;
  opacity: 0.9;
}

.stats-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}

.stat-card {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  background: rgba(255, 255, 255, 0.1);
  border-radius: 8px;
  transition: transform 0.2s, background 0.2s;
}

.stat-card:hover {
  transform: translateY(-2px);
  background: rgba(255, 255, 255, 0.15);
}

.stat-icon {
  font-size: 20px;
}

.stat-info {
  display: flex;
  flex-direction: column;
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
