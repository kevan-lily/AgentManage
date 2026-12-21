<!--
  SessionGraphLaneCard：岗位泳道时间轴上的子会话胶囊卡（方案二，2026-12-21）
  - 第一行：状态圆标 + 标题（失败带「需处理」标记）
  - 第二行：状态文案 + 耗时 + 生成文件数
  - 运行中：蓝色描边 + 底部流光条，卡片宽度已由画布按「到现在」的时长计算
  - 点击 / Enter / Space 触发 open，打开子会话详情抽屉
-->
<template>
  <div
    class="lane-card"
    :class="'status-' + status"
    role="button"
    tabindex="0"
    :title="titleText + ' · ' + statusLabel"
    @click="onOpen"
    @keydown.enter.prevent="onOpen"
    @keydown.space.prevent="onOpen"
  >
    <div class="lane-card-top">
      <span class="lane-card-state" aria-hidden="true">
        <span v-if="status === 'running'" class="lane-card-pulse" />
        <template v-else>{{ statusIcon }}</template>
      </span>
      <span class="lane-card-title">{{ titleText }}</span>
      <span v-if="status === 'failed'" class="lane-card-flag">需处理</span>
    </div>
    <div class="lane-card-meta">
      <span class="lane-card-status">{{ statusLabel }}</span>
      <span v-if="durationText">· {{ durationText }}</span>
      <span v-if="fileCount > 0">· {{ fileCount }} 文件</span>
    </div>
    <!-- 运行中底部流光：右端圆点落在卡片右缘（即「现在」时刻线） -->
    <span v-if="status === 'running'" class="lane-card-shimmer" aria-hidden="true" />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { GRAPH_STATUS, formatDuration } from '../../utils/sessionGraph.js'

const props = defineProps({
  // 图谱子会话节点（buildSessionGraph + attachFiles 产物）
  node: { type: Object, default: () => ({}) }
})

const emit = defineEmits(['open'])

// 非法状态按 waiting 兜底（与画布布局口径一致）
const status = computed(() => {
  const s = props.node?.status
  return GRAPH_STATUS[s] ? s : 'waiting'
})

const statusLabel = computed(() => GRAPH_STATUS[status.value]?.label || '等待中')

const statusIcon = computed(() => {
  if (status.value === 'completed') return '✓'
  if (status.value === 'failed') return '!'
  return '◌'
})

const titleText = computed(() => {
  const t = props.node?.title
  return typeof t === 'string' && t.trim() ? t : '未命名任务'
})

const durationText = computed(() => formatDuration(props.node?.durationMs))

const fileCount = computed(() => (Array.isArray(props.node?.files) ? props.node.files.length : 0))

function onOpen() {
  emit('open', props.node)
}
</script>

<style scoped>
.lane-card {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 3px;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 6px 10px 6px 12px;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  background: #fff;
  overflow: hidden;
  cursor: pointer;
  transition: transform 0.15s ease, box-shadow 0.15s ease, opacity 0.2s ease;
}
.lane-card::before {
  content: '';
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 3px;
  background: #cbd5e1;
}
.lane-card:hover,
.lane-card:focus-visible {
  transform: translateY(-2px);
  box-shadow: 0 8px 18px rgba(15, 23, 42, 0.12);
  z-index: 3;
  outline: none;
}

.lane-card-top {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}
.lane-card-state {
  flex-shrink: 0;
  width: 15px;
  height: 15px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 9.5px;
  font-weight: 700;
  line-height: 1;
  background: #f1f5f9;
  color: #64748b;
}
.lane-card-pulse {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #2563eb;
  animation: lane-card-pulse 1.4s ease-out infinite;
}
.lane-card-title {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 600;
  color: #1f2937;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lane-card-flag {
  flex-shrink: 0;
  padding: 0 5px;
  border: 1px solid #fecaca;
  border-radius: 5px;
  font-size: 10px;
  font-weight: 600;
  line-height: 16px;
  color: #b91c1c;
  background: #fee2e2;
  white-space: nowrap;
}
.lane-card-meta {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 10.5px;
  color: #6b7280;
  white-space: nowrap;
  overflow: hidden;
}
.lane-card-status {
  font-weight: 500;
}

/* 四态配色：已完成 / 运行中 / 失败 / 等待中 */
.lane-card.status-completed {
  border-color: #bbf7d0;
  background: #f6fef9;
}
.lane-card.status-completed::before { background: #22c55e; }
.lane-card.status-completed .lane-card-state { background: #dcfce7; color: #16a34a; }
.lane-card.status-completed .lane-card-status { color: #15803d; }

.lane-card.status-running {
  border-color: #3b82f6;
  background: linear-gradient(180deg, #ffffff 0%, #eff6ff 100%);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.12), 0 4px 12px rgba(59, 130, 246, 0.14);
}
.lane-card.status-running::before { background: #3b82f6; }
.lane-card.status-running .lane-card-state { background: #dbeafe; color: #2563eb; }
.lane-card.status-running .lane-card-status { color: #1d4ed8; }

.lane-card.status-failed {
  border-color: #fca5a5;
  background: #fff7f7;
}
.lane-card.status-failed::before { background: #ef4444; }
.lane-card.status-failed .lane-card-state { background: #fee2e2; color: #dc2626; }
.lane-card.status-failed .lane-card-status { color: #b91c1c; }

.lane-card.status-waiting {
  border-style: dashed;
  border-color: #cbd5e1;
  background: #fbfcfe;
}
.lane-card.status-waiting::before { background: transparent; }
.lane-card.status-waiting .lane-card-title { color: #64748b; font-weight: 500; }
.lane-card.status-waiting .lane-card-status { color: #64748b; }

/* 运行中底部流光条 */
.lane-card-shimmer {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 3px;
  background: linear-gradient(90deg, #93c5fd, #2563eb, #93c5fd);
  background-size: 200% 100%;
  pointer-events: none;
  animation: lane-card-shimmer 1.6s linear infinite;
}
.lane-card-shimmer::after {
  content: '';
  position: absolute;
  right: -1px;
  top: -4px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #2563eb;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.22);
}

@keyframes lane-card-pulse {
  0% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.5); }
  70% { box-shadow: 0 0 0 6px rgba(37, 99, 235, 0); }
  100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0); }
}
@keyframes lane-card-shimmer {
  from { background-position: 200% 0; }
  to { background-position: 0 0; }
}

@media (prefers-reduced-motion: reduce) {
  .lane-card,
  .lane-card * {
    animation: none !important;
    transition: none !important;
  }
}
</style>
