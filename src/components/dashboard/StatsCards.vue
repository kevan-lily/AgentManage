<template>
  <div class="stats-cards">
    <el-row :gutter="16">
      <el-col :xs="24" :sm="12" :md="8" :lg="4.8" v-for="(stat, index) in stats" :key="stat.key">
        <div 
          class="stat-card" 
          :style="{ '--gradient': stat.gradient }"
          @mouseenter="hoveredCard = index"
          @mouseleave="hoveredCard = null"
        >
          <div class="stat-icon-wrapper">
            <span class="stat-icon">{{ stat.icon }}</span>
            <div class="stat-icon-bg"></div>
          </div>
          <div class="stat-content">
            <div class="stat-value">
              <span :ref="el => setCountRef(el, index)">{{ stat.value }}</span>
              <span v-if="stat.suffix" class="stat-suffix">{{ stat.suffix }}</span>
            </div>
            <div class="stat-label">{{ stat.label }}</div>
          </div>
          <div class="stat-glow"></div>
        </div>
      </el-col>
    </el-row>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, nextTick } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { CountUp } from 'countup.js'

const openclawStore = useOpenClawStore()
const hoveredCard = ref(null)
const countRefs = ref([])

const setCountRef = (el, index) => {
  if (el) {
    countRefs.value[index] = el
  }
}

// 统计数据
const stats = computed(() => [
  {
    key: 'memory',
    icon: '💾',
    label: '记忆库',
    value: getMemoryCount(),
    suffix: '条',
    gradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'
  },
  {
    key: 'notes',
    icon: '📝',
    label: '今日笔记',
    value: getTodayNotesCount(),
    suffix: '条',
    gradient: 'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)'
  },
  {
    key: 'identity',
    icon: '🎭',
    label: 'Agent 身份',
    value: getIdentityName(),
    suffix: '',
    gradient: 'linear-gradient(135deg, #fa709a 0%, #fee140 100%)'
  },
  {
    key: 'skills',
    icon: '🔧',
    label: '已装技能',
    value: openclawStore.skills?.length || 0,
    suffix: '个',
    gradient: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)'
  },
  {
    key: 'active',
    icon: '⏱️',
    label: '活跃时长',
    value: getActiveHours(),
    suffix: 'h',
    gradient: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)'
  }
])

function getMemoryCount() {
  const memory = openclawStore.workspaceFiles['MEMORY.md']
  if (!memory) return 0
  // 统计非空、非标题的行数
  return memory.split('\n').filter(line => {
    const trimmed = line.trim()
    return trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('---')
  }).length
}

function getTodayNotesCount() {
  const today = new Date().toISOString().split('T')[0]
  const notes = openclawStore.workspaceFiles.memory || {}
  const todayFile = notes[`${today}.md`]
  if (!todayFile) return 0
  return todayFile.split('\n').filter(line => {
    const trimmed = line.trim()
    return trimmed && (trimmed.startsWith('-') || trimmed.startsWith('*'))
  }).length
}

function getIdentityName() {
  const soul = openclawStore.workspaceFiles['SOUL.md']
  if (!soul) return '未设置'
  // 尝试从 SOUL.md 提取名称
  const nameMatch = soul.match(/\*\*名称\*\*[：:]\s*(.+)/)
  if (nameMatch) return nameMatch[1].trim()
  return '小小怪'
}

function getActiveHours() {
  // 简化处理，基于今日笔记条数估算
  const notesCount = getTodayNotesCount()
  return Math.max(0.5, Math.round(notesCount * 0.5 * 10) / 10)
}

onMounted(async () => {
  await nextTick()
  // 初始化数字滚动动画
  countRefs.value.forEach((el, index) => {
    if (el && typeof stats.value[index].value === 'number') {
      new CountUp(el, stats.value[index].value, {
        duration: 1.5,
        useEasing: true,
        useGrouping: true
      })
    }
  })
})
</script>

<style scoped>
.stats-cards {
  margin-bottom: 24px;
}

.el-col {
  margin-bottom: 16px;
}

.stat-card {
  position: relative;
  padding: 20px;
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.85);
  backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.3);
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.08);
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  overflow: hidden;
  height: 120px;
  display: flex;
  align-items: center;
  gap: 16px;
}

.stat-card:hover {
  transform: translateY(-8px) scale(1.02);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.12);
}

.stat-icon-wrapper {
  position: relative;
  width: 56px;
  height: 56px;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.stat-icon {
  font-size: 32px;
  position: relative;
  z-index: 1;
  animation: pulse 2s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.1); }
}

.stat-icon-bg {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: var(--gradient);
  border-radius: 12px;
  opacity: 0.15;
}

.stat-content {
  flex: 1;
  min-width: 0;
}

.stat-value {
  font-size: 24px;
  font-weight: 700;
  color: #1f2937;
  line-height: 1.2;
  display: flex;
  align-items: baseline;
  gap: 2px;
}

.stat-suffix {
  font-size: 14px;
  font-weight: 500;
  color: #6b7280;
}

.stat-label {
  font-size: 13px;
  color: #9ca3af;
  margin-top: 4px;
}

.stat-glow {
  position: absolute;
  top: -50%;
  right: -50%;
  width: 100%;
  height: 100%;
  background: var(--gradient);
  opacity: 0;
  filter: blur(40px);
  transition: opacity 0.3s ease;
  pointer-events: none;
}

.stat-card:hover .stat-glow {
  opacity: 0.1;
}

/* 响应式调整 */
@media (max-width: 768px) {
  .stat-card {
    height: 100px;
    padding: 16px;
  }
  
  .stat-icon-wrapper {
    width: 48px;
    height: 48px;
  }
  
  .stat-icon {
    font-size: 26px;
  }
  
  .stat-value {
    font-size: 20px;
  }
}
</style>
