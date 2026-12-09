<template>
  <el-card class="project-stats-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">🗂️</span>
          <span class="header-title">项目概览</span>
        </div>
        <div class="header-right">
          <span class="project-count">{{ projects.length }} 个目录</span>
          <el-button text size="small" @click="loadProjects" :loading="loading">
            <el-icon><Refresh /></el-icon>
          </el-button>
        </div>
      </div>
    </template>

    <!-- 用量数据不可用占位 -->
    <div v-if="usageStore.unavailable" class="empty-state">
      <el-empty description="用量数据不可用" :image-size="80" />
    </div>

    <div v-else-if="projects.length === 0" class="empty-state">
      <el-empty :description="loading ? '加载中…' : '暂无会话记录'" :image-size="80" />
    </div>

    <div v-else class="stats-content">
      <!-- 目录卡片列表（按最近活跃排序） -->
      <div class="project-list">
        <div
          v-for="project in projects"
          :key="project.directory"
          class="project-card"
        >
          <div class="project-header">
            <span class="project-icon">{{ getProjectIcon(project) }}</span>
            <div class="project-info">
              <div class="project-name" :title="project.directory">{{ dirName(project.directory) }}</div>
              <div class="project-meta">
                <el-tag size="small" type="info">{{ project.sessions }} 个会话</el-tag>
                <span class="tech-text">{{ formatTokens(project.tokens) }} tokens</span>
              </div>
            </div>
            <span class="last-active">{{ formatLastActive(project.lastActive) }}</span>
          </div>
          <div class="project-desc">
            {{ project.directory }}
          </div>
        </div>
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { computed, onMounted } from 'vue'
import { useUsageStore } from '../../stores/usage'
import { formatTokens } from '../../utils/usageAgg'
import { Refresh } from '@element-plus/icons-vue'

const usageStore = useUsageStore()
const loading = computed(() => usageStore.loading)

onMounted(() => {
  usageStore.loadUsage()
})

// 按目录聚合：取目录名最后一段做显示名
const projects = computed(() => usageStore.byProject)

// 目录显示名：路径最后一段
function dirName(directory) {
  const parts = (directory || '').split('/').filter(Boolean)
  return parts[parts.length - 1] || directory
}

// 项目图标：非用户目录显示工作台图标，家目录下的显示文件夹
function getProjectIcon(project) {
  const name = project.directory || ''
  return name.includes('Desktop') || name.includes('WorkStation') ? '🌿' : '📁'
}

// 最后活跃时间（当天显示时:分，否则显示月/日）
function formatLastActive(ts) {
  if (!ts) return ''
  const d = new Date(ts)
  const now = new Date()
  if (d.toDateString() === now.toDateString()) {
    return `今天 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  }
  return `${d.getMonth() + 1}/${d.getDate()}`
}

// 刷新（数据在 store，供父组件自动刷新调用）
function loadProjects() {
  return usageStore.loadUsage()
}

defineExpose({ loadProjects })
</script>

<style scoped>
.project-stats-card {
  height: 100%;
  transition: all 0.3s;
}

.project-stats-card:hover {
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}

.project-stats-card :deep(.el-card__body) {
  padding: 16px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header-icon {
  font-size: 18px;
}

.header-title {
  font-size: 15px;
  font-weight: 600;
  color: #1f2937;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.project-count {
  font-size: 13px;
  color: #6b7280;
  background: #f3f4f6;
  padding: 4px 12px;
  border-radius: 12px;
}

.empty-state {
  padding: 20px 0;
}

.stats-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

/* 目录卡片列表 */
.project-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 400px;
  overflow-y: auto;
}

.project-list::-webkit-scrollbar {
  width: 4px;
}

.project-list::-webkit-scrollbar-track {
  background: transparent;
}

.project-list::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 2px;
}

.project-card {
  padding: 12px 14px;
  background: #f9fafb;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  transition: all 0.2s;
}

.project-card:hover {
  background: #f3f4f6;
  border-color: #3b82f6;
}

.project-header {
  display: flex;
  align-items: center;
  gap: 10px;
}

.project-icon {
  font-size: 24px;
  flex-shrink: 0;
}

.project-info {
  flex: 1;
  min-width: 0;
}

.project-name {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
  margin-bottom: 4px;
}

.project-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}

.tech-text {
  font-size: 12px;
  color: #6b7280;
}

.last-active {
  font-size: 11px;
  color: #9ca3af;
  flex-shrink: 0;
}

.project-desc {
  margin-top: 8px;
  font-size: 12px;
  color: #6b7280;
  line-height: 1.5;
  padding-left: 34px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 响应式 */
@media (max-width: 768px) {
  .project-list {
    max-height: none;
  }
}
</style>
