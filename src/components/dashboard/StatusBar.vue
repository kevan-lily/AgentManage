<template>
  <!-- 顶部细状态条：一眼确认系统活着（服务状态/版本/主机/延迟/活跃会话数） -->
  <div class="status-bar" :class="{ 'is-down': isDown }">
    <div class="bar-left">
      <span class="status-dot" :class="isDown ? 'down' : 'up'"></span>
      <span class="status-text">{{ isDown ? '服务异常' : '服务正常' }}</span>
      <span class="bar-sep">·</span>
      <span class="bar-item">v{{ usageStore.info?.version || '?' }}</span>
      <span class="bar-sep">·</span>
      <span class="bar-item" v-if="usageStore.info">{{ usageStore.info.hostname }}</span>
    </div>
    <div class="bar-right">
      <span class="bar-item" v-if="usageStore.latency !== null" :class="latencyClass">延迟 {{ usageStore.latency }}ms</span>
      <span class="bar-sep" v-if="usageStore.latency !== null">·</span>
      <span class="bar-item">活跃会话 {{ activeSessionCount }}</span>
    </div>
  </div>
</template>

<script setup>
// 数据全部来自 usage store 现成字段（server.info / 延迟 / activeCount），无新接口。
// 连接状态参考 connection store：断开时条子转红提示去连接页处理。
import { computed } from 'vue'
import { useUsageStore } from '../../stores/usage'
import { useConnectionStore } from '../../stores/connection'

const usageStore = useUsageStore()
const connectionStore = useConnectionStore()

// 断连或用量数据不可用都视为「异常」态
const isDown = computed(() => !connectionStore.isConnected || usageStore.unavailable)

// 活跃会话数：session.active 由 Dashboard 刷新链写入 usageStore.activeSessionCount
const activeSessionCount = computed(() => usageStore.activeSessionCount ?? 0)

// 延迟分级着色（复用 SystemStatus 的阈值口径：<300 绿 / <800 橙 / 其余红）
const latencyClass = computed(() => {
  const ms = usageStore.latency
  if (ms === null || ms === undefined) return ''
  if (ms < 300) return 'latency-good'
  if (ms < 800) return 'latency-warn'
  return 'latency-bad'
})
</script>

<style scoped>
.status-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 16px;
  background: var(--am-bg-card);
  border: 1px solid var(--am-border);
  border-radius: 10px;
  font-size: 12px;
  color: var(--am-text-muted);
}

.status-bar.is-down {
  border-color: #fecaca;
  background: #fef2f2;
}

.bar-left,
.bar-right {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
}

.status-dot.up {
  background: #22c55e;
  box-shadow: 0 0 0 3px rgba(34, 197, 94, 0.15);
}

.status-dot.down {
  background: #ef4444;
  box-shadow: 0 0 0 3px rgba(239, 68, 68, 0.15);
}

.status-text {
  font-weight: 600;
  color: var(--am-text-secondary);
}

.is-down .status-text {
  color: #b91c1c;
}

.bar-sep {
  color: #cbd5e1;
}

.bar-item {
  white-space: nowrap;
}

.latency-good {
  color: #16a34a;
}

.latency-warn {
  color: #d97706;
}

.latency-bad {
  color: #dc2626;
}

/* 夜间模式：异常态红系浅底转半透明红底，文字转浅红（html.dark 由 src/utils/theme.js 驱动） */
html.dark .status-bar.is-down {
  border-color: rgba(239, 68, 68, 0.35);
  background: rgba(239, 68, 68, 0.16);
}

html.dark .is-down .status-text {
  color: #fca5a5;
}
</style>
