<!--
  WorkbenchPage：工作台页（Task 9 布局 + Task 10 任务栏落地）
  - 三区布局：顶部 BriefingCard 每日简报通栏；下方左右两栏——左 AgentEditor 工位卡片墙（可拖出）、右 TaskBoard 组队任务栏（接收拖入）
  - 左栏直接复用 AgentEditor 整组件（自带数据加载与编辑抽屉，零 props；与 App.vue「Agent 配置」菜单各挂独立实例，互不干扰）
  - 右栏 TaskBoard 传工位 agent 清单（mergeAgentView 合并文件事实与运行时视图），供任务单岗位识别与队员头像配色
  - 布局样式照抄 Dashboard 既有模式：容器 flex column + grid 分栏，断点沿用项目统一 1100px
-->
<script setup>
import { computed, onMounted } from 'vue'
// 每日简报卡（Task 5）：自带数据加载与 30 秒内建刷新，页面级无需额外逻辑
import BriefingCard from './BriefingCard.vue'
// Agent 工位卡片墙（Task 7/8）：整组件复用（自带加载与抽屉）；mergeAgentView 供右栏合并同一份 agent 清单
import AgentEditor, { mergeAgentView } from '../config/AgentEditor.vue'
// 组队任务栏（Task 10）：接收左侧拖入的 agent 卡片，任务卡增删改查走 taskboard RPC
import TaskBoard from './TaskBoard.vue'
import { useOpenCodeStore } from '../../stores/opencode.js'

const store = useOpenCodeStore()

// 工位 agent 清单：与 AgentEditor 卡片墙同口径（文件事实 + 运行时视图合并），响应式跟随 store 更新
const agents = computed(() => mergeAgentView(store.agentFiles, store.builtinAgents))

// 页面级兜底加载：AgentEditor 内部也会拉取，这里 allSettled 兜底确保右栏岗位识别数据可用（只读、幂等）
onMounted(async () => {
  const results = await Promise.allSettled([store.loadAgentFiles(), store.loadBuiltinAgents()])
  for (const r of results) {
    if (r.status === 'rejected') console.warn('工作台 agent 清单兜底加载失败', r.reason)
  }
})
</script>

<template>
  <div class="workbench-page">
    <!-- 顶部：每日简报通栏（容器复用 Dashboard briefing-row 的网格独占模式，单卡自然占满） -->
    <div class="briefing-row">
      <BriefingCard />
    </div>

    <!-- 下方：左工位卡片墙（约 5 份宽）+ 右组队任务栏（约 4 份宽） -->
    <div class="workbench-row">
      <!-- 左栏：Agent 工位卡片墙（整组件复用，自带加载与抽屉，卡片可拖出组队） -->
      <div class="agents-col">
        <AgentEditor />
      </div>

      <!-- 右栏：组队任务栏（Task 10，拖入 agent 组队 + 任务卡管理） -->
      <div class="tasks-col">
        <TaskBoard :agents="agents" />
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 页面容器：照抄 .dashboard 既有模式（零内边距、限宽居中、纵向排列） */
.workbench-page {
  padding: 0;
  max-width: 1680px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  position: relative;
}

/* 顶部简报通栏：与 Dashboard .briefing-row 同款（auto-fit 单卡自然占满） */
.briefing-row {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr));
  gap: 16px;
  align-items: start;
}

/* 下方分栏：左卡片墙 5 份、右任务栏 4 份（minmax(0, nfr) 防内容撑破列宽） */
.workbench-row {
  display: grid;
  grid-template-columns: minmax(0, 5fr) minmax(0, 4fr);
  gap: 16px;
  align-items: stretch; /* 右栏占位卡跟随左栏高度拉伸，视觉上整栏填充 */
}

.agents-col {
  min-width: 0; /* 允许内部卡片墙正常收缩换行 */
}

.tasks-col {
  min-width: 0;
  display: flex;
  flex-direction: column;
}

/* 响应式：1100px 以下回落单列（照抄 Dashboard 既有断点），任务栏退回固定高度 */
@media (max-width: 1100px) {
  .workbench-row {
    grid-template-columns: 1fr;
  }

  .tasks-col :deep(.task-board) {
    min-height: 360px;
  }
}
</style>
