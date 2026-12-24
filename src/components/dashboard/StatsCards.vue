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
import { useUsageStore } from '../../stores/usage'
import { CountUp } from 'countup.js'
const usageStore = useUsageStore()
const hoveredCard = ref(null)
const countRefs = ref([])

const setCountRef = (el, index) => {
  if (el) {
    countRefs.value[index] = el
  }
}

// 统计卡片：数据来自用量 store（服务端聚合 + 最近会话列表）
const stats = computed(() => [
  {
    key: 'sessions',
    icon: '💬',
    label: '会话总数',
    value: usageStore.totals?.sessions || 0,
    suffix: '个',
    gradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'
  },
  {
    key: 'tokens',
    icon: '📊',
    label: '总 Token',
    value: usageStore.totalTokens,
    suffix: '',
    gradient: 'linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)'
  },
  {
    key: 'activeDays',
    icon: '🔥',
    label: '活跃天数',
    value: usageStore.totals?.activeDays || 0,
    suffix: '天',
    gradient: 'linear-gradient(135deg, #fa709a 0%, #fee140 100%)'
  },
  {
    key: 'streak',
    icon: '⚡',
    label: '连续活跃',
    value: usageStore.totals?.streak || 0,
    suffix: '天',
    gradient: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)'
  },
  {
    key: 'model',
    icon: '🤖',
    label: '当前模型',
    value: usageStore.latestSession?.model?.id || '未知',
    suffix: '',
    gradient: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)'
  }
])

onMounted(async () => {
  // 独立使用时自取数据（与父组件的加载互斥，防重入）
  usageStore.loadUsage()
  await nextTick()
  // 初始化数字滚动动画（仅对数字类型的值生效）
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
  background: var(--am-mask);
  backdrop-filter: blur(10px);
  border: 1px solid var(--am-border-soft);
  box-shadow: 0 4px 16px var(--am-shadow);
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
  color: var(--am-text);
  line-height: 1.2;
  display: flex;
  align-items: baseline;
  gap: 2px;
}

.stat-suffix {
  font-size: 14px;
  font-weight: 500;
  color: var(--am-text-secondary);
}

.stat-label {
  font-size: 13px;
  color: var(--am-text-muted);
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
