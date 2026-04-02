<template>
  <div class="dashboard">
    <!-- 未加载状态 -->
    <el-empty v-if="!openclawStore.loaded" description="请先加载 OpenClaw 配置" :image-size="120">
      <el-button type="primary" @click="$emit('load')" size="large">
        <el-icon><FolderOpened /></el-icon>
        加载配置
      </el-button>
    </el-empty>
    
    <!-- 已加载状态 -->
    <template v-else>
      <!-- 第一行：今日任务统计 -->
      <div class="top-section">
        <TodayOverview class="stats-widget" />
      </div>
      
      <!-- 第二行：工作文档 + 工作轨迹 -->
      <div class="middle-section">
        <DocumentTree class="doc-widget" />
        <TaskTimeline class="timeline-widget" />
      </div>
      
      <!-- 第三行：快捷操作 -->
      <div class="bottom-section">
        <QuickActions />
      </div>
    </template>
  </div>
</template>

<script setup>
import { useOpenClawStore } from '../../stores/openclaw'
import { FolderOpened } from '@element-plus/icons-vue'
import TaskTimeline from './TaskTimeline.vue'
import QuickActions from './QuickActions.vue'
import TodayOverview from './TodayOverview.vue'
import DocumentTree from './DocumentTree.vue'

const openclawStore = useOpenClawStore()

defineEmits(['load'])
</script>

<style scoped>
.dashboard {
  padding: 0;
  max-width: 1400px;
  margin: 0 auto;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

/* 第一行：今日任务统计 */
.top-section {
  /* 单列全宽 */
}

.stats-widget {
  width: 100%;
}

/* 第二行：工作文档 + 工作轨迹 */
.middle-section {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
}

.doc-widget, .timeline-widget {
  min-height: 400px;
}

/* 第三行：快捷操作 */
.bottom-section {
  /* 自动高度 */
}

/* 响应式 */
@media (max-width: 1200px) {
  .middle-section {
    grid-template-columns: 1fr;
  }
}
</style>
