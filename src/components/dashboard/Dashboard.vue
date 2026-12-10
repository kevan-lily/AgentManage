<template>
  <div class="dashboard" ref="dashboardRef">
    <!-- 顶部欢迎区（连接状态由各卡片内部处理） -->
    <div class="welcome-row">
      <WelcomeSection />
    </div>

    <!-- 第一行：Agent 思维片段 + 失败/中断会话（后者无数据时整卡隐藏，栅格自动收回） -->
    <div class="insight-row">
      <InsightStream ref="insightStreamRef" />
      <ProblemSessions />
    </div>

    <!-- 第二行：项目概览 + 工作文档 + 最近会话 -->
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
  </div>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { useUsageStore } from '../../stores/usage'
import WelcomeSection from './WelcomeSection.vue'
import TaskTimeline from './TaskTimeline.vue'
import QuickActions from './QuickActions.vue'
import InsightStream from './InsightStream.vue'
import ProblemSessions from './ProblemSessions.vue'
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
  // 1. 刷新用量数据（会话列表、服务端聚合、服务信息；失败/中断卡片随 store 自动更新）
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
  max-width: 1400px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  position: relative;
}

/* 顶部欢迎区 */
.welcome-row {
  width: 100%;
}

/* 第一行：思维片段 + 失败/中断会话（auto-fit：单卡隐藏时另一卡自动占满整行） */
.insight-row {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr));
  gap: 16px;
  align-items: start;
}

/* 第二行：项目 + 文档 + 会话 */
.middle-row {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.middle-row.three-columns {
  /* DOM 顺序 = 项目概览 / 工作文档 / 会话记录：项目小卡(17.5%)、工作文档主导(57.5%)、会话记录收窄(25%) */
  /* minmax(0,x) 解除 grid 默认 min-content 约束：长文件名/长标题不再撑破列宽 */
  grid-template-columns: minmax(0, 0.7fr) minmax(0, 2.3fr) minmax(0, 1fr);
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

/* 响应式（原 1400px 断点与容器 max-width 重叠导致三列布局过早降级，下移到 1100px） */
@media (max-width: 1100px) {
  /* 两列：项目概览整行置顶（横向列表更合理），工作文档仍与三列时同为主导 */
  .middle-row.three-columns {
    grid-template-columns: minmax(0, 1.7fr) minmax(0, 1fr);
  }

  .project-stats-widget {
    grid-column: 1 / -1;
    min-height: auto;
  }
}

@media (max-width: 700px) {
  .middle-row,
  .middle-row.three-columns {
    grid-template-columns: 1fr;
  }

  .project-stats-widget {
    grid-column: span 1;
  }
}
</style>
