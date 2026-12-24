<template>
  <div class="token-chart">
    <svg :viewBox="`0 0 ${chartWidth} ${chartHeight}`" class="chart-svg">
      <!-- Y 轴网格线 -->
      <g class="grid-lines">
        <line 
          v-for="i in 4" 
          :key="'grid-' + i"
          :x1="paddingLeft"
          :y1="paddingTop + (chartHeight - paddingTop - paddingBottom) * (i - 1) / 3"
          :x2="chartWidth - paddingRight"
          :y2="paddingTop + (chartHeight - paddingTop - paddingBottom) * (i - 1) / 3"
          stroke-dasharray="3,3"
        />
      </g>
      
      <!-- Y 轴标签 -->
      <g class="y-labels">
        <text 
          v-for="(label, i) in yLabels" 
          :key="'y-' + i"
          :x="paddingLeft - 8"
          :y="paddingTop + (chartHeight - paddingTop - paddingBottom) * i / 3 + 4"
          text-anchor="end"
          font-size="10"
        >
          {{ label }}
        </text>
      </g>
      
      <!-- 区域填充 -->
      <path 
        :d="areaPath" 
        fill="url(#areaGradient)"
        opacity="0.3"
      />
      
      <!-- 折线 -->
      <path 
        :d="linePath" 
        fill="none"
        stroke="#3b82f6"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
      
      <!-- 数据点 -->
      <g class="data-points">
        <g 
          v-for="(point, i) in points" 
          :key="'point-' + i"
          class="point-group"
        >
          <circle 
            :cx="point.x"
            :cy="point.y"
            r="4"
            fill="#3b82f6"
            stroke-width="2"
            class="data-point"
          />
          <!-- 悬浮提示 -->
          <title>{{ point.date }}: {{ formatTokens(point.value) }}</title>
        </g>
      </g>
      
      <!-- 渐变定义 -->
      <defs>
        <linearGradient id="areaGradient" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#3b82f6" />
          <stop offset="100%" stop-color="#3b82f6" stop-opacity="0" />
        </linearGradient>
      </defs>
    </svg>
    
    <!-- X 轴标签 -->
    <div class="x-labels">
      <span 
        v-for="(day, i) in data" 
        :key="'x-' + i"
        class="x-label"
      >
        {{ formatDate(day.date) }}
      </span>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  data: {
    type: Array,
    default: () => []
  }
})

// 图表尺寸
const chartWidth = 300
const chartHeight = 100
const paddingLeft = 35
const paddingRight = 10
const paddingTop = 10
const paddingBottom = 10

// 计算最大值
const maxValue = computed(() => {
  if (props.data.length === 0) return 1000000
  return Math.max(...props.data.map(d => d.totalTokens || 0))
})

// Y 轴标签
const yLabels = computed(() => {
  const max = maxValue.value
  return [
    formatTokens(max),
    formatTokens(max * 2 / 3),
    formatTokens(max / 3),
    '0'
  ]
})

// 计算数据点
const points = computed(() => {
  if (props.data.length === 0) return []
  
  const width = chartWidth - paddingLeft - paddingRight
  const height = chartHeight - paddingTop - paddingBottom
  const max = maxValue.value || 1
  
  return props.data.map((day, i) => {
    const x = paddingLeft + (width / (props.data.length - 1 || 1)) * i
    const value = day.totalTokens || 0
    const y = paddingTop + height - (value / max) * height
    
    return { x, y, value, date: day.date }
  })
})

// 折线路径
const linePath = computed(() => {
  if (points.value.length === 0) return ''
  
  return points.value
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
    .join(' ')
})

// 区域填充路径
const areaPath = computed(() => {
  if (points.value.length === 0) return ''
  
  const height = chartHeight - paddingBottom
  
  const linePart = points.value
    .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`)
    .join(' ')
  
  const closePath = ` L ${points.value[points.value.length - 1].x} ${height} L ${points.value[0].x} ${height} Z`
  
  return linePart + closePath
})

// 格式化日期 - 显示月/日
function formatDate(dateStr) {
  const parts = dateStr.split('-')
  return `${parseInt(parts[1])}/${parseInt(parts[2])}`
}

// 格式化 Token 数量
function formatTokens(num) {
  if (!num) return '0'
  if (num >= 1000000) return `${(num / 1000000).toFixed(0)}M`
  if (num >= 1000) return `${(num / 1000).toFixed(0)}K`
  return num.toString()
}
</script>

<style scoped>
.token-chart {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.chart-svg {
  flex: 1;
  width: 100%;
}

/* 网格线与坐标文字走主题变量：白天浅灰、夜间随 --am-* 自动适配 */
.grid-lines line {
  stroke: var(--am-border);
}

.y-labels text {
  fill: var(--am-text-muted);
}

.data-point {
  transition: r 0.2s;
  cursor: pointer;
  /* 数据点外描边用卡片底色，夜间不再出现刺眼白圈 */
  stroke: var(--am-bg-card);
}

.data-point:hover {
  r: 6;
}

.point-group:hover .data-point {
  r: 6;
}

.x-labels {
  display: flex;
  justify-content: space-between;
  padding-left: 35px;
  padding-right: 10px;
  margin-top: 4px;
}

.x-label {
  font-size: 10px;
  color: var(--am-text-secondary);
  text-align: center;
  min-width: 30px;
}
</style>