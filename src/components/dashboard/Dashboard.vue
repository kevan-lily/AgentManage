<template>
  <div class="dashboard" ref="dashboardRef">
    <!-- 顶部细状态条：健康检测全在这里（服务状态/版本/主机/延迟/活跃会话数） -->
    <StatusBar />

    <!-- 第一行：Agent 思维片段（挪到员工简报上方，2026-12-17 用户要求思维片段上移；原顶部欢迎栏与 TokenStats 均已从首页移除） -->
    <div class="insight-row">
      <InsightStream ref="insightStreamRef" />
    </div>

    <!-- 员工事项行：首页员工事项卡片网格独占整行（容器复用 insight-row 的网格独占模式，单卡自然占满） -->
    <div class="briefing-row">
      <AgentMatters ref="briefingCardRef" />
    </div>

    <!-- 第二行：Git 提交日志（第三轮新增，整行，位于员工事项下方） -->
    <div class="gitlog-row">
      <GitAdminLog ref="gitLogRef" />
    </div>

    <!-- 第三行：文档工作台——左工作文档全高主导，右栏堆叠其余模块（TokenStats 已从首页移除，右栏为 ProjectStats / TaskTimeline / DdlAuditCard） -->
    <div class="workbench-row">
      <DocumentTree class="doc-widget" ref="documentTreeRef" />
      <div class="side-col">
        <ProjectStats class="project-stats-widget" ref="projectStatsRef" />
        <TaskTimeline class="timeline-widget" ref="taskTimelineRef" />
        <DdlAuditCard ref="ddlAuditRef" />
      </div>
    </div>

    <!-- 快捷操作行：从右栏移到底部独占整行（原 DDL 审计位置，样式沿用网格独占模式） -->
    <div class="quick-row">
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
import StatusBar from './StatusBar.vue'
import TaskTimeline from './TaskTimeline.vue'
import QuickActions from './QuickActions.vue'
import InsightStream from './InsightStream.vue'
import DocumentTree from './DocumentTree.vue'
import ProjectStats from './ProjectStats.vue'
import DdlAuditCard from './DdlAuditCard.vue'
import AgentMatters from './AgentMatters.vue'
import GitAdminLog from './GitAdminLog.vue'

const usageStore = useUsageStore()

const dashboardRef = ref(null)
const insightStreamRef = ref(null)
const documentTreeRef = ref(null)
const taskTimelineRef = ref(null)
const quickActionsRef = ref(null)
const projectStatsRef = ref(null)
const briefingCardRef = ref(null) // 员工事项卡（自带首拉，refresh 供统一刷新回调调用）
const ddlAuditRef = ref(null) // DDL 审计卡（自带首拉，refresh 供统一刷新回调调用）
const gitLogRef = ref(null) // Git 提交日志卡（自带首拉，refresh 供统一刷新回调调用）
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
  // 1. 刷新用量数据（会话列表、服务端聚合、服务信息）+ 运行中会话
  await usageStore.loadUsage()
  usageStore.loadActiveSessions()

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
  // 5. 刷新快捷操作（最近访问等）
  if (quickActionsRef.value?.loadRecentItems) {
    quickActionsRef.value.loadRecentItems()
  }
  // 6. 刷新员工事项卡（并入既有 30 秒定时器，未新建定时器）
  if (briefingCardRef.value?.refresh) {
    briefingCardRef.value.refresh()
  }
  // 7. 刷新 DDL 审计卡（与简报卡同模式：ref.refresh() 由卡片内部拉数，内部有防重入锁）
  if (ddlAuditRef.value?.refresh) {
    ddlAuditRef.value.refresh()
  }
  // 8. 刷新 Git 提交日志卡（同模式：ref.refresh() 内部拉数，内部有防重入锁）
  if (gitLogRef.value?.refresh) {
    gitLogRef.value.refresh()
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
  usageStore.loadActiveSessions()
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

/* 简报卡行：每日简报独占整行（样式与 insight-row 既有模式一致，auto-fit 单卡自然占满） */
.briefing-row {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr));
  gap: 16px;
  align-items: start;
}

/* Git 提交日志行：员工事项下方整行（复用 briefing-row 的网格独占模式） */
.gitlog-row {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr));
  gap: 16px;
  align-items: start;
}

/* 快捷操作行：从右栏移到底部独占整行（复用 briefing-row 的网格独占模式） */
.quick-row {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr));
  gap: 16px;
  align-items: start;
}

/* 第二行：文档工作台——左工作文档、右栏堆叠其余模块；
   默认 stretch：左栏高度自动与右栏堆叠总高持平（用户要求），内部滚动 */
.workbench-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(0, 1.35fr);
  gap: 16px;
}

.doc-widget {
  /* 高度交给 grid stretch 与右栏总高对齐，不设固定高；DocumentTree 卡片 height:100% 跟随 */
  min-width: 0;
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

/* 响应式：1100px 以下回落单列——工作文档先全宽（给视口比例的最低高度），右栏模块依次铺开 */
@media (max-width: 1100px) {
  .workbench-row {
    grid-template-columns: 1fr;
  }

  .doc-widget {
    min-height: 60vh;
  }
}
</style>
