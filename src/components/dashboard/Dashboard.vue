<template>
  <div class="dashboard" ref="dashboardRef">
    <!-- 未加载状态 -->
    <el-empty v-if="!openclawStore.loaded" description="请先加载 OpenClaw 配置" :image-size="120">
      <el-button type="primary" @click="$emit('load')" size="large">
        <el-icon><FolderOpened /></el-icon>
        加载配置
      </el-button>
    </el-empty>
    
    <!-- 已加载状态 -->
    <template v-else>
      <!-- 第一行：系统状态 + 智能提醒 -->
      <div class="top-row">
        <SystemStatus />
        <AlertsPanel />
      </div>
      
      <!-- 第二行：今日任务统计 -->
      <div class="task-row">
        <TodayOverview />
      </div>
      
      <!-- 第三行：工作文档 + 工作轨迹 -->
      <div class="middle-row">
        <DocumentTree class="doc-widget" />
        <TaskTimeline class="timeline-widget" />
      </div>
      
      <!-- 第四行：快捷操作 -->
      <div class="bottom-row">
        <QuickActions />
      </div>
      
      <!-- 自动刷新提示 -->
      <div class="auto-refresh-hint">
        <el-icon class="refresh-icon"><Refresh /></el-icon>
        <span>自动刷新: {{ countdown }}s</span>
      </div>
    </template>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { FolderOpened, Refresh } from '@element-plus/icons-vue'
import SystemStatus from './SystemStatus.vue'
import AlertsPanel from './AlertsPanel.vue'
import TaskTimeline from './TaskTimeline.vue'
import QuickActions from './QuickActions.vue'
import TodayOverview from './TodayOverview.vue'
import DocumentTree from './DocumentTree.vue'

const openclawStore = useOpenClawStore()
const emit = defineEmits(['load'])

const dashboardRef = ref(null)
const countdown = ref(30)
let refreshTimer = null

// 自动刷新（每30秒）
function startAutoRefresh() {
  countdown.value = 30
  
  refreshTimer = setInterval(() => {
    countdown.value--
    
    if (countdown.value <= 0) {
      // 触发子组件刷新
      if (dashboardRef.value) {
        const event = new CustomEvent('dashboard-refresh')
        dashboardRef.value.dispatchEvent(event)
      }
      countdown.value = 30
    }
  }, 1000)
}

// 停止自动刷新
function stopAutoRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
}

onMounted(() => {
  startAutoRefresh()
})

onUnmounted(() => {
  stopAutoRefresh()
})
</script>

<style scoped>
.dashboard {
  padding: 0;
  max-width: 1400px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  position: relative;
}

/* 第一行：状态 + 提醒 */
.top-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

/* 第二行：任务统计 */
.task-row {
  width: 100%;
}

/* 第三行：文档 + 轨迹 */
.middle-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.doc-widget, .timeline-widget {
  min-height: 400px;
}

/* 第四行：快捷操作 */
.bottom-row {
  width: 100%;
}

/* 自动刷新提示 */
.auto-refresh-hint {
  position: fixed;
  bottom: 20px;
  right: 20px;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 14px;
  background: rgba(255, 255, 255, 0.95);
  border: 1px solid #e5e7eb;
  border-radius: 20px;
  font-size: 12px;
  color: #9ca3af;
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.05);
  z-index: 1000;
}

.refresh-icon {
  animation: spin 2s linear infinite;
}

@keyframes spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

/* 响应式 */
@media (max-width: 1200px) {
  .top-row {
    grid-template-columns: 1fr;
  }
  
  .middle-row {
    grid-template-columns: 1fr;
  }
}
</style>
