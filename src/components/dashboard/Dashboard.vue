<template>
  <div class="dashboard" ref="dashboardRef">
    <!-- 未加载状态 -->
    <el-empty v-if="!openclawStore.loaded" description="请先加载 OpenClaw 配置" :image-size="120">
      <el-button type="primary" @click="$emit('load')" size="large">
        <el-icon><FolderOpened /></el-icon>
        加载配置
      </el-button>
    </el-empty>
    
    <!-- 工作文档预览（无配置时显示示例数据） -->
    <div v-if="!openclawStore.loaded" class="doc-preview-row">
      <DocumentTree ref="documentTreeRef" />
    </div>
    
    <!-- 已加载状态 -->
    <template v-if="openclawStore.loaded">
      <!-- 第一行：今日任务统计 -->
      <div class="task-row">
        <TodayOverview ref="todayOverviewRef" />
      </div>
      
      <!-- 第二行：项目概览 + 工作文档 + 工作轨迹 -->
      <div class="middle-row three-columns">
        <ProjectStats class="project-stats-widget" ref="projectStatsRef" />
        <DocumentTree class="doc-widget" ref="documentTreeRef" />
        <TaskTimeline class="timeline-widget" ref="taskTimelineRef" />
      </div>
      
      <!-- 第三行：Token 统计 -->
      <div class="token-row">
        <TokenStats ref="tokenStatsRef" />
      </div>
      
      <!-- 第四行：快捷操作 -->
      <div class="bottom-row">
        <QuickActions ref="quickActionsRef" />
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
import TaskTimeline from './TaskTimeline.vue'
import QuickActions from './QuickActions.vue'
import TodayOverview from './TodayOverview.vue'
import DocumentTree from './DocumentTree.vue'
import ProjectStats from './ProjectStats.vue'
import TokenStats from './TokenStats.vue'

const openclawStore = useOpenClawStore()
const emit = defineEmits(['load'])

const dashboardRef = ref(null)
const todayOverviewRef = ref(null)
const documentTreeRef = ref(null)
const taskTimelineRef = ref(null)
const quickActionsRef = ref(null)
const projectStatsRef = ref(null)
const tokenStatsRef = ref(null)
const countdown = ref(30)
let refreshTimer = null

// 自动刷新（每30秒刷新所有组件数据）
function startAutoRefresh() {
  countdown.value = 30
  
  refreshTimer = setInterval(() => {
    countdown.value--
    
    if (countdown.value <= 0) {
      // 刷新所有组件数据
      refreshAllComponents()
      countdown.value = 30
    }
  }, 1000)
}

// 刷新所有组件
async function refreshAllComponents() {
  // 1. 刷新工作区文件（memory 数据）- 这样 TaskTimeline 会自动更新
  await openclawStore.loadWorkspaceFiles()
  
  // 2. 刷新今日概览
  if (todayOverviewRef.value?.loadData) {
    todayOverviewRef.value.loadData()
  }
  // 3. 刷新项目统计
  if (projectStatsRef.value?.loadProjects) {
    projectStatsRef.value.loadProjects()
  }
  // 4. 刷新工作文档
  if (documentTreeRef.value?.loadDocuments) {
    documentTreeRef.value.loadDocuments()
  }
  // 5. 刷新 Token 统计
  if (tokenStatsRef.value?.refresh) {
    tokenStatsRef.value.refresh()
  }
  // 6. 刷新快捷操作（最近访问等）
  if (quickActionsRef.value?.loadRecentItems) {
    quickActionsRef.value.loadRecentItems()
  }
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

/* 第一行：任务统计 */
.task-row {
  width: 100%;
}

/* 第二行：文档 + 轨迹 */
.middle-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.middle-row.three-columns {
  grid-template-columns: 1fr 1fr 1fr;
}

.project-stats-widget {
  min-height: 480px;
}

.doc-widget, .timeline-widget {
  min-height: 480px;
}

/* 第三行：Token 统计 */
.token-row {
  width: 100%;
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

/* 文档预览行 */
.doc-preview-row {
  width: 100%;
  max-width: 800px;
  margin: 0 auto;
  min-height: 400px;
}

/* 响应式 */
@media (max-width: 1400px) {
  .middle-row.three-columns {
    grid-template-columns: 1fr 1fr;
  }
  
  .project-stats-widget {
    grid-column: span 2;
  }
}

@media (max-width: 1200px) {
  .middle-row {
    grid-template-columns: 1fr;
  }
  
  .middle-row.three-columns {
    grid-template-columns: 1fr;
  }
  
  .project-stats-widget {
    grid-column: span 1;
  }
}
</style>
