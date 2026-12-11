<template>
  <el-card class="project-stats-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">🗂️</span>
          <span class="header-title">项目概览</span>
          <span class="project-count">{{ projects.length }} 个项目</span>
        </div>
        <el-button text size="small" @click="loadProjects" :loading="loading">
          <el-icon><Refresh /></el-icon>
        </el-button>
      </div>
    </template>

    <div class="stats-content" v-loading="loading">
      <!-- 项目列表：读 ~/Desktop/WorkStation 一级目录，按修改时间倒序 -->
      <div class="project-list" v-if="projects.length > 0">
        <div
          v-for="project in projects"
          :key="project.path"
          class="project-item"
          :title="`${project.name}（${formatMtime(project.mtime)}）`"
          @click="openProject(project)"
        >
          <span class="project-dot" aria-hidden="true"></span>
          <span class="project-name">{{ project.name }}</span>
          <span class="project-time">{{ relativeTime(project.mtime) }}</span>
          <el-tooltip content="在 VSCode 打开" placement="top">
            <el-icon class="project-open" @click.stop="openProject(project)"><TopRight /></el-icon>
          </el-tooltip>
        </div>
      </div>

      <el-empty
        v-else-if="!loading"
        description="暂无项目目录"
        :image-size="60"
      />
    </div>

    <div class="root-hint">~/Desktop/WorkStation</div>
  </el-card>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, TopRight } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'

// 数据源：插件 workspace.projects（~/Desktop/WorkStation 一级项目目录，修改时间倒序）；
// 点击项目 → docs.open 在本机 VSCode 打开整个项目目录。
// 响应式红线：必须 computed 包装——setup 顶层直接解包 store ref 只会拿到当时的数组引用，
// loadWorkspaceProjects 整体替换 .value 后旧引用断链（曾导致首屏偶发永远空列表）
const store = useOpenCodeStore()
const projects = computed(() => store.workspaceProjects)
const loading = ref(false)

async function loadProjects() {
  loading.value = true
  try {
    await store.loadWorkspaceProjects()
  } catch (err) {
    console.error('加载项目列表失败:', err)
    ElMessage.error('加载项目列表失败: ' + (err?.message ?? err))
  } finally {
    loading.value = false
  }
}

// 相对时间（列表展示）：分钟/小时/天/月
function relativeTime(ms) {
  if (!ms || ms <= 0) return ''
  const diff = Date.now() - ms
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  if (day < 30) return `${day} 天前`
  const month = Math.floor(day / 30)
  if (month < 12) return `${month} 个月前`
  return `${Math.floor(month / 12)} 年前`
}

// 悬浮提示用完整时间
function formatMtime(ms) {
  if (!ms || ms <= 0) return ''
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}

// 在本机 VSCode 打开整个项目目录（docs.open 白名单校验 project 根）
// （曾试改 jetbrains:// 协议唤起 IDEA：命令行实测可用，但浏览器内点击未生效，已按用户要求改回 VSCode）
async function openProject(project) {
  try {
    const res = await store.openDoc('project', project.path)
    if (res.ok) {
      ElMessage.success(`已在 VSCode 打开 ${project.name}`)
    } else {
      ElMessage.error(res.message || '打开失败')
    }
  } catch (err) {
    console.error('VSCode 打开失败:', err)
    ElMessage.error('打开失败: ' + (err?.message ?? err))
  }
}

onMounted(() => {
  loadProjects()
})
</script>

<style scoped>
.project-stats-card {
  height: 100%;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  overflow: hidden;
}

.project-stats-card :deep(.el-card__header) {
  padding: 0;
  border-bottom: 1px solid #e5e7eb;
}

.project-stats-card :deep(.el-card__body) {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.header-icon {
  font-size: 16px;
}

.header-title {
  font-size: 15px;
  font-weight: 600;
  color: #1e293b;
}

.project-count {
  font-size: 11px;
  color: #64748b;
  background: #e2e8f0;
  padding: 2px 8px;
  border-radius: 10px;
  font-weight: 500;
}

.stats-content {
  flex: 1;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.project-list {
  flex: 1;
  overflow-y: auto;
  padding: 6px 8px;
}

/* 紧凑行：色点 + 项目名 + 相对时间 + hover 打开按钮 */
.project-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s ease;
}

.project-item:hover {
  background: #f0f9ff;
}

.project-item:hover .project-open {
  opacity: 1;
}

.project-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #14b8a6;
  flex-shrink: 0;
}

.project-name {
  flex: 1;
  font-size: 12px;
  font-weight: 500;
  color: #334155;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-time {
  font-size: 10px;
  color: #94a3b8;
  flex-shrink: 0;
}

.project-open {
  font-size: 13px;
  color: #0891b2;
  opacity: 0;
  transition: opacity 0.15s ease;
  flex-shrink: 0;
}

.root-hint {
  padding: 8px 14px;
  font-size: 10px;
  color: #94a3b8;
  border-top: 1px solid #f1f5f9;
  font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
}
</style>
