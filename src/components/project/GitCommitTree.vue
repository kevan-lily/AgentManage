<template>
  <div class="git-commit-tree">
    <div class="tree-header">
      <div class="header-left">
        <span class="tree-title">提交历史</span>
        <el-tag v-if="projectBranch" size="small" type="info">
          <el-icon><CollectionTag /></el-icon>
          {{ projectBranch }}
        </el-tag>
      </div>
      <el-button size="small" text @click="refresh" :loading="loading">
        <el-icon><Refresh /></el-icon>
        刷新
      </el-button>
    </div>
    
    <div class="tree-content" v-loading="loading">
      <template v-if="commits.length > 0">
        <div class="commit-timeline">
          <div 
            v-for="(commit, index) in commits" 
            :key="commit.hash"
            class="commit-item"
            :class="{ first: index === 0 }"
          >
            <div class="commit-connector">
              <div class="connector-line-top" v-if="index > 0"></div>
              <div class="connector-dot">
                <div class="dot-inner"></div>
              </div>
              <div class="connector-line-bottom" v-if="index < commits.length - 1"></div>
            </div>
            
            <div class="commit-card">
              <div class="commit-header">
                <div class="commit-hash-wrapper">
                  <span class="commit-hash">{{ commit.shortHash || commit.hash?.substring(0, 7) }}</span>
                  <el-tag v-if="index === 0" type="success" size="small" effect="dark">
                    <el-icon><Star /></el-icon>
                    最新
                  </el-tag>
                </div>
                <div class="commit-date">
                  <el-icon><Clock /></el-icon>
                  {{ formatDate(commit.date) }}
                </div>
              </div>
              
              <div class="commit-message">
                {{ commit.message }}
              </div>
              
              <div class="commit-footer">
                <div class="commit-author">
                  <el-avatar :size="24" class="author-avatar">
                    {{ commit.author?.charAt(0)?.toUpperCase() }}
                  </el-avatar>
                  <span class="author-name">{{ commit.author }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
      
      <el-empty v-else description="暂无提交记录" :image-size="80">
        <template #description>
          <p>该目录可能不是 Git 仓库</p>
          <p style="color: #909399; font-size: 12px; margin-top: 8px;">
            请确认项目路径是否正确
          </p>
        </template>
      </el-empty>
    </div>
  </div>
</template>

<script setup>
import { ref, onMounted, watch } from 'vue'
import { Refresh, CollectionTag, Clock, Star } from '@element-plus/icons-vue'
import { useOpenClawStore } from '../../stores/openclaw'

const props = defineProps({
  projectName: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['refresh'])

const store = useOpenClawStore()
const loading = ref(false)
const commits = ref([])
const projectBranch = ref('')

// 加载项目信息
async function loadProjectInfo() {
  if (!props.projectName) return
  
  try {
    // 获取项目路径
    const content = await store.loadProjectConfig(props.projectName)
    if (content) {
      const info = store.parseProjectMdBasic(content)
      const projectPath = info.path
      
      if (!projectPath) {
        commits.value = []
        return
      }
      
      // 调用真实 API 获取提交历史
      const response = await fetch(`/api/git/commits?path=${encodeURIComponent(projectPath)}&limit=20`)
      
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`)
      }
      
      const data = await response.json()
      commits.value = data
      projectBranch.value = info.branch || ''
    }
  } catch (e) {
    console.error('Failed to load git commits:', e)
    commits.value = []
  }
}

// 格式化日期
function formatDate(dateStr) {
  if (!dateStr) return '-'
  
  try {
    const date = new Date(dateStr)
    const now = new Date()
    const diff = now - date
    
    // 今天
    if (diff < 86400000 && date.getDate() === now.getDate()) {
      return '今天 ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    }
    
    // 昨天
    const yesterday = new Date(now)
    yesterday.setDate(yesterday.getDate() - 1)
    if (date.getDate() === yesterday.getDate()) {
      return '昨天 ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
    }
    
    // 一周内
    if (diff < 604800000) {
      const days = Math.floor(diff / 86400000)
      return `${days} 天前`
    }
    
    // 超过一周
    return date.toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
  } catch (e) {
    return dateStr
  }
}

// 刷新
function refresh() {
  loadProjectInfo()
}

watch(() => props.projectName, () => {
  loadProjectInfo()
}, { immediate: true })

onMounted(() => {
  loadProjectInfo()
})

defineExpose({ refresh })
</script>

<style scoped>
.git-commit-tree {
  background: #fff;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid #e5e7eb;
}

.tree-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 20px;
  border-bottom: 1px solid #f3f4f6;
  background: #fafbfc;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.tree-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}

.tree-content {
  padding: 20px;
  max-height: 600px;
  overflow-y: auto;
}

.commit-timeline {
  display: flex;
  flex-direction: column;
}

.commit-item {
  display: flex;
  gap: 20px;
  position: relative;
}

.commit-item.first .commit-card {
  background: linear-gradient(135deg, #eff6ff 0%, #f0f9ff 100%);
  border-color: #3b82f6;
}

.commit-connector {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
  width: 40px;
}

.connector-line-top,
.connector-line-bottom {
  width: 2px;
  background: linear-gradient(180deg, #e5e7eb 0%, #d1d5db 100%);
}

.connector-line-top {
  flex: 1;
}

.connector-line-bottom {
  flex: 1;
}

.connector-dot {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: white;
  border: 3px solid #d1d5db;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  z-index: 1;
}

.commit-item.first .connector-dot {
  border-color: #3b82f6;
  background: #eff6ff;
}

.dot-inner {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #d1d5db;
}

.commit-item.first .dot-inner {
  background: #3b82f6;
}

.commit-card {
  flex: 1;
  background: white;
  border-radius: 12px;
  padding: 16px;
  border: 1px solid #e5e7eb;
  transition: all 0.2s;
}

.commit-card:hover {
  border-color: #3b82f6;
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.15);
  transform: translateX(4px);
}

.commit-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.commit-hash-wrapper {
  display: flex;
  align-items: center;
  gap: 8px;
}

.commit-hash {
  font-size: 14px;
  font-family: 'SF Mono', Monaco, 'Courier New', monospace;
  font-weight: 600;
  color: #3b82f6;
  background: #eff6ff;
  padding: 4px 12px;
  border-radius: 6px;
}

.commit-date {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  color: #6b7280;
}

.commit-date .el-icon {
  font-size: 14px;
}

.commit-message {
  font-size: 14px;
  color: #374151;
  line-height: 1.6;
  margin-bottom: 12px;
  word-break: break-word;
}

.commit-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding-top: 12px;
  border-top: 1px solid #f3f4f6;
}

.commit-author {
  display: flex;
  align-items: center;
  gap: 8px;
}

.author-avatar {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  color: white;
  font-size: 11px;
  font-weight: 600;
}

.author-name {
  font-size: 13px;
  color: #6b7280;
  font-weight: 500;
}

/* 深色模式 */
@media (prefers-color-scheme: dark) {
  .git-commit-tree {
    background: #1f2937;
    border-color: #374151;
  }
  
  .tree-header {
    background: #111827;
    border-color: #374151;
  }
  
  .tree-title {
    color: #f9fafb;
  }
  
  .commit-card {
    background: #111827;
    border-color: #374151;
  }
  
  .commit-message {
    color: #e5e7eb;
  }
  
  .connector-dot {
    background: #1f2937;
  }
}

/* 滚动条美化 */
.tree-content::-webkit-scrollbar {
  width: 6px;
}

.tree-content::-webkit-scrollbar-track {
  background: #f3f4f6;
  border-radius: 3px;
}

.tree-content::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 3px;
}

.tree-content::-webkit-scrollbar-thumb:hover {
  background: #9ca3af;
}
</style>
