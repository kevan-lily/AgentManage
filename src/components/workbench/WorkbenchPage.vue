<!--
  WorkbenchPage：工作台页（Task 9）
  - 三区布局：顶部 BriefingCard 每日简报通栏；下方左右两栏——左 AgentEditor 工位卡片墙、右「组队任务栏」占位
  - 左栏直接复用 AgentEditor 整组件（自带数据加载与编辑抽屉，零 props；与 App.vue「Agent 配置」菜单各挂独立实例，互不干扰）
  - 右栏为 TaskBoard（Task 10）预留占位：标题 + 空态文案，TaskBoard 实现后原位替换
  - 布局样式照抄 Dashboard 既有模式：容器 flex column + grid 分栏，断点沿用项目统一 1100px
-->
<script setup>
// 每日简报卡（Task 5）：自带数据加载与 30 秒内建刷新，页面级无需额外逻辑
import BriefingCard from './BriefingCard.vue'
// Agent 工位卡片墙（Task 7/8）：整组件复用，编辑抽屉与新建向导均在其内部闭环
import AgentEditor from '../config/AgentEditor.vue'
</script>

<template>
  <div class="workbench-page">
    <!-- 顶部：每日简报通栏（容器复用 Dashboard briefing-row 的网格独占模式，单卡自然占满） -->
    <div class="briefing-row">
      <BriefingCard />
    </div>

    <!-- 下方：左工位卡片墙（约 5 份宽）+ 右组队任务栏占位（约 4 份宽） -->
    <div class="workbench-row">
      <!-- 左栏：Agent 工位卡片墙（整组件复用，自带加载与抽屉） -->
      <div class="agents-col">
        <AgentEditor />
      </div>

      <!-- 右栏：组队任务栏占位（TaskBoard 未实现，先给标题 + 空态友好文案） -->
      <div class="tasks-col">
        <div class="tasks-card">
          <div class="tasks-head">
            <span class="tasks-title">组队任务栏</span>
            <span class="tasks-badge">建设中</span>
          </div>
          <div class="tasks-empty">
            <div class="tasks-empty-icon">🚀</div>
            <p class="tasks-empty-text">任务卡开发中，敬请期待</p>
            <p class="tasks-empty-sub">Agent 组队派单与任务流转将在这里展示</p>
          </div>
        </div>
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

/* 任务栏占位卡：填充整栏高度，空态文案垂直居中 */
.tasks-card {
  flex: 1;
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  padding: 16px;
}

.tasks-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.tasks-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.tasks-badge {
  font-size: 12px;
  line-height: 20px;
  padding: 0 8px;
  border-radius: 10px;
  color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}

/* 空态区：占满剩余高度并居中 */
.tasks-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 32px 16px;
}

.tasks-empty-icon {
  font-size: 40px;
  line-height: 1;
}

.tasks-empty-text {
  margin: 0;
  font-size: 14px;
  color: var(--el-text-color-secondary);
}

.tasks-empty-sub {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

/* 响应式：1100px 以下回落单列（照抄 Dashboard 既有断点），任务栏占位退回固定高度 */
@media (max-width: 1100px) {
  .workbench-row {
    grid-template-columns: 1fr;
  }

  .tasks-card {
    min-height: 320px;
  }
}
</style>
