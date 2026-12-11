<template>
  <div class="dashboard" ref="dashboardRef">
    <!-- 第一行：Agent 思维片段（独占整行；原顶部欢迎栏已删，今日三数并入 TokenStats 卡头） -->
    <div class="insight-row">
      <InsightStream ref="insightStreamRef" />
    </div>

    <!-- 第二行：文档工作台——左工作文档全高主导，右栏堆叠其余模块 -->
    <div class="workbench-row">
      <DocumentTree class="doc-widget" ref="documentTreeRef" />
      <div class="side-col">
        <ProjectStats class="project-stats-widget" ref="projectStatsRef" />
        <TaskTimeline class="timeline-widget" ref="taskTimelineRef" />
        <TokenStats ref="tokenStatsRef" />
        <QuickActions ref="quickActionsRef" />
      </div>
    </div>

    <!-- 自动刷新提示 -->
    <div class="auto-refresh-hint">
      <el-icon class="refresh-icon"><Refresh /></el-icon>
      <span>自动刷新: {{ countdown }}s</span>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { useUsageStore } from '../../stores/usage'
import TaskTimeline from './TaskTimeline.vue'
import QuickActions from './QuickActions.vue'
import InsightStream from './InsightStream.vue'
import DocumentTree from './DocumentTree.vue'
import ProjectStats from './ProjectStats.vue'
import TokenStats from './TokenStats.vue'

const usageStore = useUsageStore()

const dashboardRef = ref(null)
const insightStreamRef = ref(null)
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
      refreshAllComponents()
      countdown.value = 30
    }
  }, 1000)
}

// 刷新所有组件
async function refreshAllComponents() {
  // 1. 刷新用量数据（会话列表、服务端聚合、服务信息）
  await usageStore.loadUsage()

  // 2. 刷新思维片段
  if (insightStreamRef.value?.loadData) {
    insightStreamRef.value.loadData()
  }
  // 3. 刷新项目概览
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
  usageStore.loadUsage()
  startAutoRefresh()
})

onUnmounted(() => {
  stopAutoRefresh()
})
</script>

<style scoped>
.dashboard {
  padding: 0;
  max-width: 1680px; /* 原 1400：宽屏下工作文档与思维片段同步加宽（+20%） */
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  position: relative;
}

/* 第一行：思维片段独占整行（auto-fit 单卡自然占满，保留以兼容窄容器回落） */
.insight-row {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr));
  gap: 16px;
  align-items: start;
}

/* 第二行：文档工作台——左工作文档全高（视口减去顶栏 56px、app-main 上下 padding 40px、
   思维片段卡约 430px 与 gap 16px），右栏堆叠其余模块自然高度 */
.workbench-row {
  display: grid;
  grid-template-columns: minmax(0, 1.35fr) minmax(0, 1fr);
  gap: 16px;
  align-items: start;
}

.doc-widget {
  /* 550px = 56(顶栏) + 40(主区内边距) + 约436(思维片段卡) + 16(gap) + 余量；
     矮视口由 min-height 兜底 640px（原 480，确定性加大），高视口随公式自动更高 */
  height: calc(100vh - 550px);
  min-height: 640px;
}

.side-col {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
}

.project-stats-widget {
  min-height: 300px;
}

.timeline-widget {
  min-height: 320px;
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

/* 响应式：1100px 以下回落单列——工作文档先全宽（高度改视口比例），右栏模块依次铺开 */
@media (max-width: 1100px) {
  .workbench-row {
    grid-template-columns: 1fr;
  }

  .doc-widget {
    height: auto;
    min-height: 60vh;
  }
}
</style>
