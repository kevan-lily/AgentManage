<template>
  <div class="git-info-container">
    <!-- 仓库状态卡片 -->
    <div class="git-status-card" v-if="gitInfo">
      <div class="status-header">
        <div class="status-title">
          <el-icon><Folder /></el-icon>
          <span>仓库状态</span>
        </div>
        <el-button size="small" text @click="handleRefresh">
          <el-icon><Refresh /></el-icon>
          刷新
        </el-button>
      </div>
      
      <div class="status-grid">
        <div class="status-item">
          <div class="status-label">
            <el-icon><CollectionTag /></el-icon>
            <span>当前分支</span>
          </div>
          <div class="status-value">
            <el-tag type="primary" size="large">
              {{ gitInfo.branch || '-' }}
            </el-tag>
          </div>
        </div>
        
        <div class="status-item">
          <div class="status-label">
            <el-icon><Timer /></el-icon>
            <span>最近提交</span>
          </div>
          <div class="status-value commit-message">
            {{ gitInfo.lastCommit || '-' }}
          </div>
          <div class="status-meta" v-if="gitInfo.updated">
            <el-icon><Clock /></el-icon>
            <span>{{ formatTime(gitInfo.updated) }}</span>
          </div>
        </div>
        
        <div class="status-item">
          <div class="status-label">
            <el-icon><Document /></el-icon>
            <span>工作区状态</span>
          </div>
          <div class="status-value">
            <!-- 有修改时显示文件列表 -->
            <div class="status-list" v-if="gitInfo.status && statusLines.length > 0">
              <div 
                v-for="(line, index) in statusLines" 
                :key="index"
                class="status-line"
              >
                <el-tag :type="getStatusType(line)" size="small">
                  {{ getStatusIcon(line) }}
                </el-tag>
                <span class="status-file">{{ getStatusFile(line) }}</span>
              </div>
            </div>
            <!-- 没有修改时显示"干净" -->
            <el-tag v-else type="success" size="large">
              <el-icon><CircleCheck /></el-icon>
              工作区干净
            </el-tag>
          </div>
        </div>
      </div>
    </div>
    
    <!-- 提交历史 -->
    <GitCommitTree 
      v-if="gitInfo"
      :project-name="projectName"
      @refresh="handleRefresh"
    />
    
    <el-empty v-else description="该目录不是 Git 仓库">
      <el-button type="primary" @click="handleSelectPath">
        <el-icon><FolderOpened /></el-icon>
        选择项目目录
      </el-button>
    </el-empty>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { 
  Folder, Refresh, CollectionTag, Timer, 
  Clock, Document, FolderOpened, CircleCheck 
} from '@element-plus/icons-vue'
import GitCommitTree from './GitCommitTree.vue'

const props = defineProps({
  gitInfo: {
    type: Object,
    default: null
  },
  projectName: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['refresh', 'selectPath'])

// 计算状态行
const statusLines = computed(() => {
  if (!props.gitInfo?.status) return []
  return props.gitInfo.status.split('\n').filter(Boolean)
})

// 获取状态类型
function getStatusType(line) {
  if (line.startsWith('M ')) return 'warning'    // 已修改
  if (line.startsWith('A ')) return 'success'    // 已暂存
  if (line.startsWith('D ')) return 'danger'     // 已删除
  if (line.startsWith('??')) return 'info'       // 未跟踪
  if (line.startsWith('R ')) return 'info'       // 已重命名
  if (line.startsWith('C ')) return 'info'       // 已复制
  return 'info'
}

// 获取状态图标/文本
function getStatusIcon(line) {
  if (line.startsWith('M ')) return '已修改'
  if (line.startsWith('A ')) return '已暂存'
  if (line.startsWith('D ')) return '已删除'
  if (line.startsWith('??')) return '未跟踪'
  if (line.startsWith('R ')) return '已重命名'
  if (line.startsWith('C ')) return '已复制'
  return '其他'
}

// 获取文件路径
function getStatusFile(line) {
  // git status --short 格式: "XY PATH"
  // 例如: "M src/main.rs"
  // 例如: "?? new-file.txt"
  const match = line.match(/^\s*\S+\s+(.+)$/)
  return match ? match[1] : line
}

// 刷新
function handleRefresh() {
  emit('refresh')
}

// 选择路径
function handleSelectPath() {
  emit('selectPath')
}

// 格式化时间
function formatTime(timeStr) {
  if (!timeStr) return '-'
  
  try {
    const date = new Date(timeStr)
    const now = new Date()
    const diff = now - date
    
    if (diff < 60000) return '刚刚'
    if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前`
    if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前`
    if (diff < 2592000000) return `${Math.floor(diff / 86400000)} 天前`
    
    return date.toLocaleDateString('zh-CN', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    })
  } catch (e) {
    return timeStr
  }
}
</script>

<style scoped>
.git-info-container {
  height: 100%;
  overflow-y: auto;
}

.git-status-card {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-radius: 12px;
  padding: 20px;
  margin-bottom: 20px;
  color: white;
}

.status-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
}

.status-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 18px;
  font-weight: 600;
}

.status-title .el-icon {
  font-size: 20px;
}

.status-header .el-button {
  color: white;
  background: rgba(255, 255, 255, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.3);
}

.status-header .el-button:hover {
  background: rgba(255, 255, 255, 0.3);
}

.status-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 16px;
}

.status-item {
  background: rgba(255, 255, 255, 0.15);
  border-radius: 8px;
  padding: 16px;
  backdrop-filter: blur(10px);
}

.status-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  opacity: 0.9;
  margin-bottom: 8px;
}

.status-label .el-icon {
  font-size: 14px;
}

.status-value {
  font-size: 15px;
  font-weight: 500;
}

.status-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.status-line {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  background: rgba(0, 0, 0, 0.1);
  border-radius: 6px;
}

.status-file {
  font-family: 'SF Mono', Monaco, monospace;
  font-size: 13px;
  word-break: break-all;
}

.commit-message {
  font-family: 'SF Mono', Monaco, monospace;
  word-break: break-all;
  line-height: 1.5;
}

.status-meta {
  display: flex;
  align-items: center;
  gap: 4px;
  margin-top: 8px;
  font-size: 12px;
  opacity: 0.7;
}

.status-meta .el-icon {
  font-size: 12px;
}

/* 深色模式适配 */
@media (prefers-color-scheme: dark) {
  .git-status-card {
    background: linear-gradient(135deg, #2d3748 0%, #1a202c 100%);
  }
  
  .status-item {
    background: rgba(255, 255, 255, 0.1);
  }
}
</style>
