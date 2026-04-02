<template>
  <el-card class="alerts-panel-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">🔔</span>
        <span class="header-title">智能提醒</span>
        <el-badge :value="alerts.length" :max="99" class="alert-badge" v-if="alerts.length > 0">
          <template #default>
            <span class="badge-text">{{ alerts.length }}</span>
          </template>
        </el-badge>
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
        <span class="alert-action" v-if="alert.action">
          <el-button text size="small" @click.stop="handleAlertAction(alert)">
            {{ alert.action.text }}
          </el-button>
        </span>
      </div>
    </div>
    
    <el-empty v-else description="一切正常 ✨" :image-size="60">
      <template #image>
        <span style="font-size: 40px">✨</span>
      </template>
    </el-empty>
  </el-card>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'

const store = useOpenClawStore()
const alerts = ref([])

// 检查提醒
function checkAlerts() {
  const newAlerts = []
  
  // 检查今日是否创建笔记
  const today = new Date().toISOString().split('T')[0]
  const memoryFiles = store.workspaceFiles?.memory || {}
  const todayContent = memoryFiles[`${today}.md`]
  
  if (!todayContent) {
    newAlerts.push({
      type: 'info',
      title: '今日还未创建工作笔记',
      desc: '点击创建今日的第一条记录',
      action: { text: '立即创建', route: '/memory-daily' }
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
  const hour = new Date().getHours()
  if (hour === 14) {
    newAlerts.push({
      type: 'time',
      title: '下午茶时间',
      desc: '休息一下，保持精力充沛',
      action: null
    })
  }
  
  alerts.value = newAlerts
}

// 获取提醒图标
function getAlertIcon(type) {
  const icons = {
    info: '💡',
    warning: '⚠️',
    error: '❌',
    time: '⏰'
  }
  return icons[type] || '📌'
}

// 处理提醒点击
function handleAlert(alert) {
  if (alert.action?.route) {
    window.location.href = '#' + alert.action.route.replace('/', '')
  }
}

// 处理提醒操作
function handleAlertAction(alert) {
  if (alert.action?.route) {
    window.location.href = '#' + alert.action.route.replace('/', '')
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
  font-size: 16px;
}

.header-title {
  font-size: 15px;
  font-weight: 600;
  color: #1f2937;
  flex: 1;
}

.alert-badge {
  margin-left: auto;
}

.badge-text {
  font-size: 12px;
  background: #fef2f2;
  color: #ef4444;
  padding: 2px 8px;
  border-radius: 10px;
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
  gap: 10px;
  padding: 10px 12px;
  background: #fafafa;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s;
}

.alert-item:hover {
  background: #f3f4f6;
}

.alert-item.alert-info {
  border-left: 3px solid #3b82f6;
}

.alert-item.alert-warning {
  border-left: 3px solid #f59e0b;
}

.alert-item.alert-error {
  border-left: 3px solid #ef4444;
}

.alert-item.alert-time {
  border-left: 3px solid #8b5cf6;
}

.alert-icon {
  font-size: 18px;
  flex-shrink: 0;
}

.alert-content {
  flex: 1;
  min-width: 0;
}

.alert-title {
  font-size: 13px;
  font-weight: 500;
  color: #374151;
  margin-bottom: 2px;
}

.alert-desc {
  font-size: 11px;
  color: #9ca3af;
}

.alert-action {
  flex-shrink: 0;
}

.alert-action .el-button {
  padding: 4px 8px;
  font-size: 11px;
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
