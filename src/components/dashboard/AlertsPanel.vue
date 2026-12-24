<template>
  <el-card class="alerts-panel-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">🔔</span>
        <span class="header-title">智能提醒</span>
        <el-badge :value="alerts.length" :max="99" :hidden="alerts.length === 0" />
      </div>
    </template>

    <div class="alerts-list" v-if="alerts.length > 0">
      <div
        v-for="(alert, index) in alerts"
        :key="index"
        class="alert-item"
        :class="'alert-' + alert.type"
      >
        <span class="alert-icon">{{ getAlertIcon(alert.type) }}</span>
        <div class="alert-content">
          <div class="alert-title">{{ alert.title }}</div>
          <div class="alert-desc">{{ alert.desc }}</div>
        </div>
      </div>
    </div>

    <el-empty v-else description="一切正常 ✨" :image-size="60" />
  </el-card>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import { useUsageStore } from '../../stores/usage'
import { useConnectionStore } from '../../stores/connection'

const usageStore = useUsageStore()
const connectionStore = useConnectionStore()

onMounted(() => {
  usageStore.loadUsage()
})

// 提醒来源：连接状态 + 最近失败/中断会话 + 用量数据可用性
const alerts = computed(() => {
  const list = []

  // 服务未连接（含凭据错误与网络失败）
  if (!connectionStore.isConnected) {
    const descMap = {
      auth_error: 'Basic 凭据被拒绝，请检查用户名与密码',
      connecting: '正在连接 OpenCode 服务…',
      error: '无法连接服务，请检查地址是否正确'
    }
    list.push({
      type: connectionStore.status === 'auth_error' || connectionStore.status === 'error' ? 'error' : 'info',
      title: 'OpenCode 服务未连接',
      desc: descMap[connectionStore.status] || '请在连接设置中配置服务地址'
    })
  }

  // 用量端点不可用
  if (usageStore.unavailable) {
    list.push({
      type: 'warning',
      title: '用量数据不可用',
      desc: '服务端统计接口暂不可用，用量卡片已显示占位'
    })
  }

  // 最近失败的会话
  for (const s of usageStore.failed) {
    list.push({
      type: 'error',
      title: `会话失败：${s.title || '未命名会话'}`,
      desc: `最后活跃于 ${formatTime(s.time?.updated)}`
    })
  }

  // 最近被中断的会话
  for (const s of usageStore.interrupted) {
    list.push({
      type: 'warning',
      title: `会话被中断：${s.title || '未命名会话'}`,
      desc: `最后活跃于 ${formatTime(s.time?.updated)}`
    })
  }

  return list
})

// 提醒图标
function getAlertIcon(type) {
  const icons = {
    info: '💡',
    warning: '⚠️',
    error: '🚨',
    success: '✅'
  }
  return icons[type] || '📌'
}

// 时间戳 → 简短时间描述（当天显示时:分，否则显示月/日）
function formatTime(ts) {
  if (!ts) return '未知时间'
  const d = new Date(ts)
  const now = new Date()
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (d.toDateString() === now.toDateString()) return `今天 ${hm}`
  return `${d.getMonth() + 1}/${d.getDate()} ${hm}`
}
</script>

<style scoped>
.alerts-panel-card {
  height: 100%;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header-icon {
  font-size: 14px;
}

.header-title {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
  flex: 1;
}

.alerts-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 180px;
  overflow-y: auto;
}

.alert-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: var(--am-bg-soft);
  border-radius: 8px;
  border-left: 3px solid var(--am-border);
}

.alert-item.alert-info {
  border-left-color: #3b82f6;
}

.alert-item.alert-warning {
  border-left-color: #f59e0b;
}

.alert-item.alert-error {
  border-left-color: #ef4444;
}

.alert-icon {
  font-size: 16px;
  flex-shrink: 0;
}

.alert-content {
  flex: 1;
  min-width: 0;
}

.alert-title {
  font-size: 12px;
  font-weight: 500;
  color: var(--am-text-secondary);
  margin-bottom: 2px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.alert-desc {
  font-size: 11px;
  color: var(--am-text-muted);
}

:deep(.el-empty__description p) {
  font-size: 12px;
  color: #10b981;
}

/* 滚动条 */
.alerts-list::-webkit-scrollbar {
  width: 4px;
}

.alerts-list::-webkit-scrollbar-track {
  background: transparent;
}

.alerts-list::-webkit-scrollbar-thumb {
  background: var(--am-border);
  border-radius: 2px;
}
</style>
