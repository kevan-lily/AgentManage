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
      <!-- 欢迎区域 + 今日概览 -->
      <el-row :gutter="20">
        <el-col :xs="24" :lg="10">
          <WelcomeSection />
        </el-col>
        <el-col :xs="24" :lg="14">
          <TodayOverview />
        </el-col>
      </el-row>
      
      <!-- 任务时间轴 + 快捷操作 -->
      <el-row :gutter="20" class="main-content">
        <el-col :xs="24" :lg="16">
          <TaskTimeline />
        </el-col>
        <el-col :xs="24" :lg="8">
          <QuickActions />
        </el-col>
      </el-row>
    </template>
  </div>
</template>

<script setup>
import { useOpenClawStore } from '../../stores/openclaw'
import { FolderOpened } from '@element-plus/icons-vue'
import WelcomeSection from './WelcomeSection.vue'
import TaskTimeline from './TaskTimeline.vue'
import QuickActions from './QuickActions.vue'
import TodayOverview from './TodayOverview.vue'

const openclawStore = useOpenClawStore()

defineEmits(['load'])
</script>

<style scoped>
.dashboard {
  padding: 0;
  max-width: 1400px;
  margin: 0 auto;
}

.main-content {
  margin-top: 20px;
}

/* 响应式调整 */
@media (max-width: 992px) {
  .main-content .el-col {
    margin-bottom: 20px;
  }
}
</style>
