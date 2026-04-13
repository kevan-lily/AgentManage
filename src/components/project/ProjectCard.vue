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
          <el-button text size="small" @click.stop="loadAndShowPreview" title="预览">
            <el-icon><View /></el-icon>
          </el-button>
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
  
  <!-- 预览对话框 -->
  <el-dialog
    v-model="showPreview"
    :title="`${project.name} - 配置预览`"
    width="800px"
    class="preview-dialog"
  >
    <div class="preview-container" v-loading="previewLoading">
      <div class="md-preview" v-html="previewHtml"></div>
    </div>
    <template #footer>
      <el-button @click="copyPreview">
        <el-icon><CopyDocument /></el-icon>
        复制
      </el-button>
      <el-button @click="downloadPreview">
        <el-icon><Download /></el-icon>
        下载
      </el-button>
      <el-button type="primary" @click="goToEdit">
        <el-icon><Edit /></el-icon>
        编辑
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { MoreFilled, Edit, Delete, Download, View, CopyDocument } from '@element-plus/icons-vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { marked } from 'marked'

const router = useRouter()
const store = useOpenClawStore()

const props = defineProps({
  project: {
    type: Object,
    required: true
  }
})

const emit = defineEmits(['click', 'edit', 'delete', 'export'])

// 预览相关
const showPreview = ref(false)
const previewLoading = ref(false)
const previewContent = ref('')

// 渲染后的 HTML
const previewHtml = computed(() => {
  if (!previewContent.value) return ''
  return marked(previewContent.value)
})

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

// 加载并显示预览
async function loadAndShowPreview() {
  showPreview.value = true
  previewLoading.value = true
  previewContent.value = ''
  
  try {
    const content = await store.loadProjectConfig(props.project.name)
    if (content) {
      previewContent.value = content
    } else {
      previewContent.value = '# 项目配置文件不存在\n\n请先编辑项目生成配置文件。'
    }
  } catch (e) {
    console.error('Failed to load project config:', e)
    previewContent.value = `# 加载失败\n\n错误: ${e.message}`
  } finally {
    previewLoading.value = false
  }
}

// 复制预览内容
function copyPreview() {
  navigator.clipboard.writeText(previewContent.value)
  ElMessage.success('已复制到剪贴板')
}

// 下载预览内容
function downloadPreview() {
  const blob = new Blob([previewContent.value], { type: 'text/markdown' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `${props.project.name}.md`
  a.click()
  URL.revokeObjectURL(url)
  ElMessage.success('下载成功')
}

// 跳转到编辑页面
function goToEdit() {
  showPreview.value = false
  router.push(`/project/${props.project.name}`)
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

.preview-dialog .preview-container {
  max-height: 60vh;
  overflow-y: auto;
}

.md-preview {
  background: #f8fafc;
  padding: 20px;
  border-radius: 8px;
  font-size: 14px;
  line-height: 1.8;
  color: #1e293b;
}

/* Markdown 渲染样式 */
.md-preview :deep(h1) {
  font-size: 24px;
  font-weight: 600;
  margin: 0 0 16px 0;
  padding-bottom: 12px;
  border-bottom: 2px solid #e5e7eb;
  color: #111827;
}

.md-preview :deep(h2) {
  font-size: 18px;
  font-weight: 600;
  margin: 24px 0 12px 0;
  padding-bottom: 8px;
  border-bottom: 1px solid #e5e7eb;
  color: #1f2937;
}

.md-preview :deep(h3) {
  font-size: 16px;
  font-weight: 600;
  margin: 20px 0 10px 0;
  color: #374151;
}

.md-preview :deep(p) {
  margin: 8px 0;
}

.md-preview :deep(ul) {
  margin: 8px 0;
  padding-left: 24px;
}

.md-preview :deep(li) {
  margin: 4px 0;
}

.md-preview :deep(code) {
  background: #e2e8f0;
  padding: 2px 6px;
  border-radius: 4px;
  font-family: 'SF Mono', Monaco, monospace;
  font-size: 13px;
}

.md-preview :deep(pre) {
  background: #1e293b;
  color: #e2e8f0;
  padding: 16px;
  border-radius: 8px;
  overflow-x: auto;
  margin: 12px 0;
}

.md-preview :deep(pre code) {
  background: transparent;
  padding: 0;
  color: inherit;
}

.md-preview :deep(a) {
  color: #3b82f6;
  text-decoration: none;
}

.md-preview :deep(a:hover) {
  text-decoration: underline;
}

.md-preview :deep(blockquote) {
  border-left: 4px solid #3b82f6;
  padding-left: 16px;
  margin: 12px 0;
  color: #6b7280;
}

.md-preview :deep(strong) {
  font-weight: 600;
  color: #111827;
}

.md-preview :deep(hr) {
  border: none;
  border-top: 1px solid #e5e7eb;
  margin: 20px 0;
}

.md-preview :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 12px 0;
}

.md-preview :deep(th),
.md-preview :deep(td) {
  border: 1px solid #e5e7eb;
  padding: 8px 12px;
  text-align: left;
}

.md-preview :deep(th) {
  background: #f3f4f6;
  font-weight: 600;
}
</style>
