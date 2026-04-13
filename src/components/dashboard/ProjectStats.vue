<template>
  <el-card class="project-stats-card" @click="goToProjectList">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">🗂️</span>
          <span class="header-title">项目概览</span>
        </div>
        <div class="header-right">
          <span class="project-count">{{ projects.length }} 个项目</span>
          <el-button text size="small" @click.stop="loadProjects" :loading="loading">
            <el-icon><Refresh /></el-icon>
          </el-button>
        </div>
      </div>
    </template>
    
    <div v-if="!openclawStore.loaded" class="empty-state">
      <el-empty description="请先加载配置" :image-size="80" />
    </div>
    
    <div v-else-if="projects.length === 0" class="empty-state" @click.stop>
      <el-empty description="暂无项目配置" :image-size="80">
        <el-button type="primary" size="small" @click="goToProject">创建项目</el-button>
      </el-empty>
    </div>
    
    <div v-else class="stats-content" @click.stop>
      <!-- 项目卡片列表 -->
      <div class="project-list">
        <div 
          v-for="project in projects" 
          :key="project.name"
          class="project-card"
          @click.stop="openProject(project)"
        >
          <div class="project-header">
            <span class="project-icon">{{ getProjectIcon(project) }}</span>
            <div class="project-info">
              <div class="project-name">{{ project.name }}</div>
              <div class="project-meta">
                <el-tag v-if="project.branch" size="small" type="success">
                  {{ project.branch }}
                </el-tag>
                <span v-if="project.techStack" class="tech-text">{{ project.techStack }}</span>
              </div>
            </div>
            <el-icon class="arrow-icon"><ArrowRight /></el-icon>
          </div>
          <div class="project-desc" v-if="project.description">
            {{ truncateDesc(project.description) }}
          </div>
        </div>
      </div>
      
      <!-- 添加项目按钮 -->
      <div class="add-project-btn" @click.stop="goToProject">
        <el-icon><Plus /></el-icon>
        <span>添加新项目</span>
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { ref, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useOpenClawStore } from '../../stores/openclaw'
import { Refresh, ArrowRight, Plus } from '@element-plus/icons-vue'

const router = useRouter()
const openclawStore = useOpenClawStore()

const projects = ref([])
const loading = ref(false)

// 截断描述
function truncateDesc(desc) {
  if (!desc) return ''
  return desc.length > 50 ? desc.substring(0, 50) + '...' : desc
}

// 获取项目图标
function getProjectIcon(project) {
  if (project.techStack) {
    const techs = project.techStack.split(',').map(t => t.trim().toLowerCase())
    if (techs.some(t => t.includes('java'))) return '☕'
    if (techs.some(t => t.includes('vue'))) return '💚'
    if (techs.some(t => t.includes('python'))) return '🐍'
    if (techs.some(t => t.includes('go'))) return '🔵'
    if (techs.some(t => t.includes('react'))) return '⚛️'
  }
  return project.branch ? '🌿' : '📁'
}

// 加载项目列表
async function loadProjects() {
  if (!openclawStore.loaded) return
  
  loading.value = true
  try {
    const data = await openclawStore.loadProjectConfigs()
    projects.value = data || []
  } catch (e) {
    console.error('Failed to load projects:', e)
  } finally {
    loading.value = false
  }
}

// 跳转到项目列表（创建项目按钮）
function goToProject() {
  router.push('/project')
}

// 打开项目详情
function openProject(project) {
  router.push(`/project/${project.name}`)
}

onMounted(() => {
  loadProjects()
})

// 暴露加载方法供父组件调用
defineExpose({
  loadProjects
})
</script>

<style scoped>
.project-stats-card {
  height: 100%;
  cursor: pointer;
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

/* 项目卡片列表 */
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
  cursor: pointer;
  transition: all 0.2s;
}

.project-card:hover {
  background: #f3f4f6;
  border-color: #3b82f6;
  transform: translateX(4px);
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

.arrow-icon {
  color: #9ca3af;
  font-size: 16px;
  flex-shrink: 0;
}

.project-desc {
  margin-top: 8px;
  font-size: 12px;
  color: #6b7280;
  line-height: 1.5;
  padding-left: 34px;
}

/* 添加项目按钮 */
.add-project-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 12px;
  border: 2px dashed #d1d5db;
  border-radius: 10px;
  color: #6b7280;
  font-size: 14px;
  cursor: pointer;
  transition: all 0.2s;
}

.add-project-btn:hover {
  border-color: #3b82f6;
  color: #3b82f6;
  background: #eff6ff;
}

/* 响应式 */
@media (max-width: 768px) {
  .stats-grid {
    grid-template-columns: 1fr;
  }
}
</style>
