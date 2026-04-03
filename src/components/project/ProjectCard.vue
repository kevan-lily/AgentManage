<template>
  <el-card class="project-card" @click="handleCardClick">
    <div class="card-content">
      <div class="project-header">
        <span class="project-icon">{{ techIcon }}</span>
        <div class="project-info">
          <div class="project-name">{{ project.name }}</div>
          <div class="project-path">{{ project.path || '未配置路径' }}</div>
        </div>
        <div class="project-actions">
          <el-tag :type="statusType" size="small">{{ statusText }}</el-tag>
          <el-dropdown trigger="click" @click.stop @command="handleCommand">
            <el-button text size="small" @click.stop>
              <el-icon><MoreFilled /></el-icon>
            </el-button>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="edit">
                  <el-icon><Edit /></el-icon>
                  编辑
                </el-dropdown-item>
                <el-dropdown-item command="export">
                  <el-icon><Download /></el-icon>
                  导出
                </el-dropdown-item>
                <el-dropdown-item command="delete" divided>
                  <el-icon><Delete /></el-icon>
                  删除
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </div>
      
      <div class="project-desc" v-if="project.description">
        {{ project.description }}
      </div>
      
      <div class="project-git" v-if="project.branch || project.path">
        <div class="git-item" v-if="project.branch">
          <span class="git-label">分支</span>
          <span class="git-value branch">{{ project.branch }}</span>
        </div>
        <div class="git-item" v-if="project.lastCommit">
          <span class="git-label">最近提交</span>
          <span class="git-value commit" :title="project.lastCommit">
            {{ project.lastCommit }}
          </span>
        </div>
      </div>
      
      <div class="project-tech" v-if="project.techStack">
        <el-tag 
          v-for="tech in techList" 
          :key="tech" 
          size="small" 
          type="info"
          class="tech-tag"
        >
          {{ tech }}
        </el-tag>
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { computed } from 'vue'
import { MoreFilled, Edit, Delete, Download } from '@element-plus/icons-vue'

const props = defineProps({
  project: {
    type: Object,
    required: true
  }
})

const emit = defineEmits(['click', 'edit', 'delete', 'export'])

// 技术栈图标映射
const techIcon = computed(() => {
  const tech = props.project.techStack?.toLowerCase() || ''
  if (tech.includes('java')) return '☕'
  if (tech.includes('vue') || tech.includes('javascript')) return '💚'
  if (tech.includes('python')) return '🐍'
  if (tech.includes('go')) return '🔵'
  if (tech.includes('rust')) return '🦀'
  if (tech.includes('typescript')) return '💙'
  if (tech.includes('react')) return '⚛️'
  return '📁'
})

// 技术栈列表
const techList = computed(() => {
  if (!props.project.techStack) return []
  return props.project.techStack.split(',').map(t => t.trim()).filter(Boolean)
})

// 状态
const statusType = computed(() => {
  if (!props.project.path) return 'info'
  if (props.project.branch) return 'success'
  return 'warning'
})

const statusText = computed(() => {
  if (!props.project.path) return '未配置'
  if (props.project.branch) return 'Git'
  return '已配置'
})

// 处理卡片点击
function handleCardClick(event) {
  if (event.target.closest('.project-actions')) {
    return
  }
  emit('click', props.project)
}

// 处理命令
function handleCommand(command) {
  switch (command) {
    case 'edit':
      emit('edit', props.project)
      break
    case 'export':
      emit('export', props.project)
      break
    case 'delete':
      emit('delete', props.project)
      break
  }
}
</script>

<style scoped>
.project-card {
  cursor: pointer;
  transition: all 0.3s;
  margin-bottom: 0;
}

.project-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.12);
}

.card-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.project-header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.project-icon {
  font-size: 32px;
  flex-shrink: 0;
}

.project-info {
  flex: 1;
  min-width: 0;
}

.project-name {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}

.project-path {
  font-size: 12px;
  color: #9ca3af;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
}

.project-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.project-desc {
  font-size: 13px;
  color: #6b7280;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.project-git {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 10px;
  background: #f9fafb;
  border-radius: 6px;
}

.git-item {
  display: flex;
  align-items: center;
  gap: 8px;
}

.git-label {
  font-size: 11px;
  color: #9ca3af;
  width: 60px;
  flex-shrink: 0;
}

.git-value {
  font-size: 12px;
  font-family: 'SF Mono', Monaco, monospace;
}

.git-value.branch {
  color: #3b82f6;
  background: #eff6ff;
  padding: 2px 8px;
  border-radius: 4px;
}

.git-value.commit {
  color: #6b7280;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 200px;
}

.project-tech {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.tech-tag {
  font-size: 11px;
}
</style>
