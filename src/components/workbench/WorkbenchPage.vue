<!--
  WorkbenchPage：工作台页（Task 9 布局 + Task 10 任务栏落地；2026-12-16 三轮返工恢复整页滚动）
  - 四区布局（2026-12-23 改版）：顶部 BriefingCard 紧凑员工简报通栏 → 会话关系图（嵌入 SessionGraphPage）→
    下方左右两栏——左 AgentEditor 工位卡片墙（可拖出）、右 TaskBoard 组队任务栏（摘要卡单列列表 + 编辑抽屉）
  - 会话关系图嵌入工作台：默认展示当前/最近的首席技术官任务，任务切换只改 /workbench 的 sessionId 查询参数
  - 左栏直接复用 AgentEditor 整组件（自带数据加载与编辑抽屉，零 props；与 App.vue「Agent 配置」菜单各挂独立实例，互不干扰）
  - 右栏 TaskBoard 传工位 agent 清单（mergeAgentView 合并文件事实与运行时视图），供任务单岗位识别与队员头像配色
  - 布局样式照抄 Dashboard 既有模式：容器 flex column + grid 分栏，断点沿用项目统一 1100px；
    页面自然高度整页滚动，任务栏随内容加长，无高度裁切
-->
<script setup>
import { computed, onMounted } from 'vue'
// 每日简报卡（Task 5）：自带数据加载与 30 秒内建刷新，页面级无需额外逻辑；2026-12-23 改为紧凑条
import BriefingCard from './BriefingCard.vue'
// 会话关系图（2026-12-23 集成工作台）：embedded 模式隐藏返回按钮，默认展示员工简报下方
import SessionGraphPage from '../session/SessionGraphPage.vue'
// Agent 工位卡片墙（Task 7/8）：整组件复用（自带加载与抽屉）；mergeAgentView 供右栏合并同一份 agent 清单
import AgentEditor, { mergeAgentView } from '../config/AgentEditor.vue'
// 组队任务栏（Task 10）：接收左侧拖入的 agent 卡片，任务卡增删改查走 taskboard RPC
import TaskBoard from './TaskBoard.vue'
import { useOpenCodeStore } from '../../stores/opencode.js'

const store = useOpenCodeStore()

// 工位 agent 清单：与 AgentEditor 卡片墙同口径（文件事实 + 运行时视图合并，文件详情快照兜底拒载行），
// 响应式跟随 store 更新
const agents = computed(() => mergeAgentView(store.agentFiles, store.builtinAgents, store.agentFileDetails))

// 页面级兜底加载：AgentEditor 内部也会拉取，这里 allSettled 兜底确保右栏岗位识别数据可用（只读、幂等）；
// 文件详情快照跟随文件清单之后刷新（内部 allSettled 静默降级，失败不阻塞页面）
onMounted(async () => {
  const results = await Promise.allSettled([store.loadAgentFiles(), store.loadBuiltinAgents()])
  for (const r of results) {
    if (r.status === 'rejected') console.warn('工作台 agent 清单兜底加载失败', r.reason)
  }
  await store.loadAgentFileDetails()
})
</script>

<template>
  <div class="workbench-page">
    <!-- 顶部：紧凑员工简报通栏（容器复用 Dashboard briefing-row 的网格独占模式，单卡自然占满） -->
    <div class="briefing-row">
      <BriefingCard />
    </div>

    <!-- 会话关系图（2026-12-23 集成工作台）：放在员工简报下面，嵌入模式隐藏返回按钮 -->
    <div class="graph-row">
      <SessionGraphPage embedded />
    </div>

    <!-- 下方：左工位卡片墙（4 份宽）+ 右组队任务栏（5 份宽），两列随内容自然生长 -->
    <div class="workbench-row">
      <!-- 左栏：Agent 工位卡片墙（整组件复用，自带加载与抽屉，卡片可拖出组队） -->
      <div class="agents-col">
        <AgentEditor />
      </div>

      <!-- 右栏：组队任务栏（摘要卡单列列表 + 编辑抽屉；拖 agent 落摘要卡入队） -->
      <div class="tasks-col">
        <TaskBoard :agents="agents" />
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 页面容器：照抄 .dashboard 既有模式（零内边距、限宽居中、纵向排列）。
   高度策略沿革：曾长期整页滚动 → 2026-12-16 二轮改限高一屏（左右栏各自内部滚动，
   但大卡被压、任务栏限高滚动体验差）→ 同日三轮返工恢复整页滚动（用户拍板），
   两栏随内容自然生长；分栏比例维持左 4 右 5（左窄右宽） */
.workbench-page {
  padding: 0;
  max-width: 1680px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
  position: relative;
  /* 2026-12-16 第三轮返工：取消一屏锁定（原 height: calc(100vh - 96px) + overflow: hidden 已移除），
     恢复自然文档流整页滚动，任务栏随内容自然加长，无高度裁切 */
}

/* 顶部简报通栏：与 Dashboard .briefing-row 同款（auto-fit 单卡自然占满） */
.briefing-row {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr));
  gap: 16px;
  align-items: start;
}

/* 会话关系图区：单列通栏，允许内部画布横向滚动 */
.graph-row {
  width: 100%;
  min-width: 0;
}

/* 下方分栏：左卡片墙 4 份、右任务栏 5 份（左窄右宽：大卡 240px 起步在 4fr 下仍可排两列，
   右栏摘要卡单列更宽阅读舒适；minmax(0, nfr) 防内容撑破列宽）。
   取消一屏锁定后不再限高拉伸：列高随各自内容自然增长 */
.workbench-row {
  display: grid;
  grid-template-columns: minmax(0, 4fr) minmax(0, 5fr);
  gap: 16px;
  align-items: start; /* 两列各自顶部对齐、随内容生长 */
}

.agents-col {
  min-width: 0; /* 允许内部卡片墙正常收缩换行 */
}

.tasks-col {
  min-width: 0;
  display: flex;
  flex-direction: column;
}

/* 响应式：1100px 以下回落单列（照抄 Dashboard 既有断点）；
   整页滚动改版后单列/双列都是自然高度，无需再对任务栏做固定高度兜底 */
@media (max-width: 1100px) {
  .workbench-row {
    grid-template-columns: 1fr;
  }
}
</style>
