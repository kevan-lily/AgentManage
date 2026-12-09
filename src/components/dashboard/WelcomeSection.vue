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

      <!-- 今日统计卡片 -->
      <div class="stats-row">
        <div class="stat-item">
          <span class="stat-icon">💬</span>
          <div class="stat-data">
            <span class="stat-value">{{ sessionStats.sessions }}</span>
            <span class="stat-label">今日会话</span>
          </div>
        </div>
        <div class="stat-item">
          <span class="stat-icon">📊</span>
          <div class="stat-data">
            <span class="stat-value">{{ sessionStats.tokens }}</span>
            <span class="stat-label">今日 Token</span>
          </div>
        </div>
        <div class="stat-item">
          <span class="stat-icon">⏱️</span>
          <div class="stat-data">
            <span class="stat-value">{{ sessionStats.duration }}</span>
            <span class="stat-label">今日时长</span>
          </div>
        </div>
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import { useUsageStore } from '../../stores/usage'
import { formatTokens, sessionDurationMinutes, sessionsOfDay, localDate } from '../../utils/usageAgg'
import dayjs from 'dayjs'
import 'dayjs/locale/zh-cn'

dayjs.locale('zh-cn')

const usageStore = useUsageStore()

// 今日会话统计：会话数 / Token / 累计时长（created → updated 求和）
const sessionStats = computed(() => {
  const todaySessions = sessionsOfDay(usageStore.sessions, localDate(Date.now()))
  if (todaySessions.length === 0) {
    return { sessions: 0, tokens: '0', duration: '0h' }
  }

  const tokens = todaySessions.reduce((sum, s) => {
    const t = s.tokens
    return sum + (t ? (t.input || 0) + (t.output || 0) + (t.reasoning || 0) + (t.cache?.read || 0) + (t.cache?.write || 0) : 0)
  }, 0)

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

// 问候语（按当前时段）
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

onMounted(() => {
  usageStore.loadUsage()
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
