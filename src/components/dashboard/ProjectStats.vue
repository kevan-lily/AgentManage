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
      <!-- 统计卡片 -->
      <div class="stats-grid">
        <div class="stat-item git" @click.stop="goToProjectList">
          <div class="stat-icon">🌿</div>
          <div class="stat-info">
            <div class="stat-value">{{ gitProjectsCount }}</div>
            <div class="stat-label">Git 项目</div>
          </div>
        </div>
        <div class="stat-item configured" @click.stop="goToProjectList">
          <div class="stat-icon">⚙️</div>
          <div class="stat-info">
            <div class="stat-value">{{ configuredCount }}</div>
            <div class="stat-label">已配置</div>
          </div>
        </div>
        <div class="stat-item unconfigured" @click.stop="goToProjectList">
          <div class="stat-icon">📋</div>
          <div class="stat-info">
            <div class="stat-value">{{ unconfiguredCount }}</div>
            <div class="stat-label">待配置</div>
          </div>
        </div>
      </div>
      
      <!-- 技术栈分布 -->
      <div class="tech-section" v-if="techStackStats.length > 0" @click.stop>
        <div class="section-title">
          <span>🛠️ 技术栈分布</span>
        </div>
        <div class="tech-tags">
          <el-tag
            v-for="tech in techStackStats"
            :key="tech.name"
            :type="tech.type"
            size="small"
            class="tech-stat-tag"
            effect="light"
            @click.stop="filterByTech(tech.name)"
          >
            {{ tech.icon }} {{ tech.name }}
            <span class="tech-count">{{ tech.count }}</span>
          </el-tag>
        </div>
      </div>
      
      <!-- 最近项目 - 自动滚动 -->
      <div class="recent-section" v-if="recentProjects.length > 0" @click.stop>
        <div class="section-title">
          <span>🕐 最近项目</span>
          <span class="recent-count">{{ recentProjects.length }} 个</span>
        </div>
        <div 
          class="recent-scroll-wrapper"
          :class="{ 'can-scroll': shouldScroll }"
          @mouseenter="pauseScroll"
          @mouseleave="resumeScroll"
        >
          <div 
            class="recent-scroll-content"
            :class="{ 'scrolling': isScrolling && shouldScroll }"
            :style="scrollStyle"
          >
            <!-- 原始列表 -->
            <div 
              v-for="project in recentProjects" 
              :key="project.name"
              class="recent-item"
              @click.stop="openProject(project)"
            >
              <span class="recent-icon">{{ getProjectIcon(project) }}</span>
              <div class="recent-info">
                <div class="recent-name">{{ project.name }}</div>
                <div class="recent-meta">
                  <el-tag v-if="project.branch" size="small" type="success">
                    {{ project.branch }}
                  </el-tag>
                  <span v-else class="no-git">未关联 Git</span>
                </div>
              </div>
              <el-icon class="arrow-icon"><ArrowRight /></el-icon>
            </div>
            <!-- 复制一份实现无缝滚动 -->
            <div 
              v-for="project in recentProjects" 
              :key="`${project.name}-clone`"
              class="recent-item"
              @click.stop="openProject(project)"
            >
              <span class="recent-icon">{{ getProjectIcon(project) }}</span>
              <div class="recent-info">
                <div class="recent-name">{{ project.name }}</div>
                <div class="recent-meta">
                  <el-tag v-if="project.branch" size="small" type="success">
                    {{ project.branch }}
                  </el-tag>
                  <span v-else class="no-git">未关联 Git</span>
                </div>
              </div>
              <el-icon class="arrow-icon"><ArrowRight /></el-icon>
            </div>
          </div>
        </div>
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { useOpenClawStore } from '../../stores/openclaw'
import { Refresh, ArrowRight } from '@element-plus/icons-vue'

const router = useRouter()
const openclawStore = useOpenClawStore()

const projects = ref([])
const loading = ref(false)
const isScrolling = ref(true)  // 控制是否滚动

// Git 项目数量（有分支信息）
const gitProjectsCount = computed(() => 
  projects.value.filter(p => p.branch).length
)

// 已配置项目（有路径）
const configuredCount = computed(() => 
  projects.value.filter(p => p.path).length
)

// 未配置项目（无路径）
const unconfiguredCount = computed(() => 
  projects.value.filter(p => !p.path).length
)

// 技术栈统计
const techStackStats = computed(() => {
  const techMap = new Map()
  
  projects.value.forEach(project => {
    if (project.techStack) {
      const techs = project.techStack.split(',').map(t => t.trim()).filter(Boolean)
      techs.forEach(tech => {
        const key = tech.toLowerCase()
        if (techMap.has(key)) {
          techMap.get(key).count++
        } else {
          techMap.set(key, {
            name: tech,
            count: 1,
            icon: getTechIcon(tech),
            type: getTechType(tech)
          })
        }
      })
    }
  })
  
  return Array.from(techMap.values())
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
})

// 最近项目（显示前 10 个）
const recentProjects = computed(() => {
  return projects.value.slice(0, 10)
})

// 是否需要滚动（项目数超过 3 个）
const shouldScroll = computed(() => recentProjects.value.length > 3)

// 滚动动画时长（根据项目数计算，每个项目约 1.5 秒）
const scrollDuration = computed(() => recentProjects.value.length * 1.5)

// 滚动样式
const scrollStyle = computed(() => {
  if (!shouldScroll.value) return {}
  return {
    animationDuration: `${scrollDuration.value}s`
  }
})

// 获取技术栈图标
function getTechIcon(tech) {
  const t = tech.toLowerCase()
  if (t.includes('java')) return '☕'
  if (t.includes('vue')) return '💚'
  if (t.includes('react')) return '⚛️'
  if (t.includes('python')) return '🐍'
  if (t.includes('go')) return '🔵'
  if (t.includes('rust')) return '🦀'
  if (t.includes('typescript')) return '💙'
  if (t.includes('javascript')) return '🟨'
  if (t.includes('spring')) return '🌱'
  if (t.includes('node')) return '🟢'
  return '🔧'
}

// 获取技术栈标签类型
function getTechType(tech) {
  const t = tech.toLowerCase()
  if (t.includes('java') || t.includes('spring')) return 'danger'
  if (t.includes('vue') || t.includes('javascript')) return 'success'
  if (t.includes('python')) return 'warning'
  if (t.includes('go') || t.includes('typescript')) return 'primary'
  return 'info'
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

// 跳转到项目列表（卡片整体点击）
function goToProjectList() {
  router.push('/project')
}

// 按技术栈过滤跳转
function filterByTech(techName) {
  router.push({
    path: '/project',
    query: { tech: techName }
  })
}

// 跳转到项目列表（创建项目按钮）
function goToProject() {
  router.push('/project')
}

// 打开项目详情
function openProject(project) {
  router.push(`/project/${project.name}`)
}

// 暂停滚动（鼠标进入）
function pauseScroll() {
  isScrolling.value = false
}

// 恢复滚动（鼠标离开）
function resumeScroll() {
  isScrolling.value = true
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
  gap: 16px;
}

/* 统计网格 */
.stats-grid {
  display: grid;
  grid-template-columns: repeat(3, 1fr);
  gap: 12px;
}

.stat-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  background: #f9fafb;
  transition: all 0.2s;
  cursor: pointer;
}

.stat-item:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.08);
}

.stat-item.git {
  background: linear-gradient(135deg, #ecfdf5 0%, #d1fae5 100%);
}

.stat-item.configured {
  background: linear-gradient(135deg, #eff6ff 0%, #dbeafe 100%);
}

.stat-item.unconfigured {
  background: linear-gradient(135deg, #fef3c7 0%, #fde68a 100%);
}

.stat-icon {
  font-size: 24px;
}

.stat-info {
  flex: 1;
}

.stat-value {
  font-size: 20px;
  font-weight: 700;
  color: #1f2937;
  line-height: 1.2;
}

.stat-label {
  font-size: 12px;
  color: #6b7280;
  margin-top: 2px;
}

/* 技术栈分布 */
.tech-section {
  padding-top: 12px;
  border-top: 1px solid #f3f4f6;
}

.section-title {
  font-size: 13px;
  font-weight: 600;
  color: #374151;
  margin-bottom: 10px;
  display: flex;
  align-items: center;
  gap: 6px;
}

.tech-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.tech-stat-tag {
  font-size: 12px;
  padding: 4px 10px;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.2s;
}

.tech-stat-tag:hover {
  transform: scale(1.05);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.15);
}

.tech-count {
  margin-left: 4px;
  font-weight: 600;
  opacity: 0.8;
}

/* 最近项目 - 滚动区域 */
.recent-section {
  padding-top: 12px;
  border-top: 1px solid #f3f4f6;
}

.recent-count {
  font-size: 12px;
  color: #9ca3af;
  font-weight: normal;
  margin-left: auto;
}

/* 滚动容器 - 固定高度，允许手动滚动 */
.recent-scroll-wrapper {
  height: 180px; /* 固定高度显示 3 个项目 */
  overflow-y: auto; /* 允许手动滚动 */
  position: relative;
}

/* 隐藏滚动条但保留功能 */
.recent-scroll-wrapper::-webkit-scrollbar {
  width: 4px;
}

.recent-scroll-wrapper::-webkit-scrollbar-track {
  background: transparent;
}

.recent-scroll-wrapper::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 2px;
}

.recent-scroll-wrapper::-webkit-scrollbar-thumb:hover {
  background: #9ca3af;
}

/* 滚动内容 */
.recent-scroll-content {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* 自动滚动动画 */
.recent-scroll-content.scrolling {
  animation: scroll-up linear infinite;
}

@keyframes scroll-up {
  0% {
    transform: translateY(0);
  }
  100% {
    transform: translateY(-50%); /* 滚动到复制列表的顶部 */
  }
}

/* 暂停动画（鼠标悬停时） */
.recent-scroll-wrapper:hover .recent-scroll-content.scrolling {
  animation-play-state: paused;
}

.recent-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  background: #f9fafb;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s;
  flex-shrink: 0;
}

.recent-item:hover {
  background: #f3f4f6;
  transform: translateX(4px);
}

.recent-icon {
  font-size: 20px;
}

.recent-info {
  flex: 1;
  min-width: 0;
}

.recent-name {
  font-size: 13px;
  font-weight: 500;
  color: #1f2937;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.recent-meta {
  margin-top: 2px;
}

.no-git {
  font-size: 11px;
  color: #9ca3af;
}

.arrow-icon {
  color: #9ca3af;
  font-size: 14px;
}

/* 响应式 */
@media (max-width: 768px) {
  .stats-grid {
    grid-template-columns: 1fr;
  }
}
</style>
