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
        @click="handleAlert(alert)"
      >
        <span class="alert-icon">{{ getAlertIcon(alert.type) }}</span>
        <div class="alert-content">
          <div class="alert-title">{{ alert.title }}</div>
          <div class="alert-desc">{{ alert.desc }}</div>
        </div>
        <el-button 
          v-if="alert.action" 
          text 
          size="small" 
          @click.stop="handleAlertAction(alert)"
        >
          {{ alert.actionText || '处理' }}
        </el-button>
      </div>
    </div>
    
    <el-empty v-else description="一切正常 ✨" :image-size="60" />
  </el-card>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useOpenClawStore } from '../../stores/openclaw'
import dayjs from 'dayjs'

const router = useRouter()
const store = useOpenClawStore()

const alerts = ref([])

// 获取提醒图标
function getAlertIcon(type) {
  const icons = {
    info: '💡',
    warning: '⚠️',
    error: '🚨',
    time: '⏰',
    success: '✅'
  }
  return icons[type] || '📌'
}

// 检查提醒
function checkAlerts() {
  const newAlerts = []
  
  // 检查今日是否创建笔记
  const today = dayjs().format('YYYY-MM-DD')
  const memoryFiles = store.workspaceFiles?.memory || {}
  const todayContent = memoryFiles[`${today}.md`]
  
  if (!todayContent) {
    newAlerts.push({
      type: 'info',
      title: '今日还未创建工作笔记',
      desc: '点击创建今日的第一条记录',
      actionText: '立即创建',
      action: { route: '/memory-daily' }
    })
  }
  
  // 检查待办任务
  if (todayContent) {
    const pendingCount = (todayContent.match(/- \[ \]/g) || []).length
    if (pendingCount > 3) {
      newAlerts.push({
        type: 'warning',
        title: `有 ${pendingCount} 项待办任务`,
        desc: '今日还有一些任务等待完成',
        action: null
      })
    }
  }
  
  // 时段提醒
  const now = dayjs()
  const hour = now.hour()
  
  if (hour === 9 || hour === 14) {
    newAlerts.push({
      type: 'time',
      title: hour === 9 ? '早安，新的一天！' : '下午好，注意休息',
      desc: hour === 9 ? '保持高效工作状态' : '适当休息保持精力',
      action: null
    })
  }
  
  // 模拟系统检查
  const gatewayRunning = Math.random() > 0.1
  if (!gatewayRunning) {
    newAlerts.push({
      type: 'error',
      title: 'Gateway 连接异常',
      desc: '建议检查网络连接或重启服务',
      action: null
    })
  }
  
  alerts.value = newAlerts
}

// 处理提醒点击
function handleAlert(alert) {
  if (alert.action?.route) {
    router.push(alert.action.route)
  }
}

// 处理提醒操作
function handleAlertAction(alert) {
  if (alert.action?.route) {
    router.push(alert.action.route)
  }
}

onMounted(() => {
  checkAlerts()
})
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

.alert-badge {
  margin-left: auto;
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
  background: #fafafa;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s;
  border-left: 3px solid #e5e7eb;
}

.alert-item:hover {
  background: #f3f4f6;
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

.alert-item.alert-time {
  border-left-color: #8b5cf6;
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
  color: #374151;
  margin-bottom: 2px;
}

.alert-desc {
  font-size: 11px;
  color: #9ca3af;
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
  background: #e5e7eb;
  border-radius: 2px;
}
</style>
