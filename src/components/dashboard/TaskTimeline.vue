<template>
  <el-card class="task-timeline-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">📋</span>
          <span class="header-title">工作记录</span>
          <el-date-picker
            v-model="selectedDate"
            type="date"
            placeholder="选择日期"
            format="MM月DD日"
            value-format="YYYY-MM-DD"
            :clearable="false"
            :editable="false"
            size="small"
            class="date-picker"
            @change="onDateChange"
          />
        </div>
        <span class="task-count">✓ {{ completedCount }} 项</span>
      </div>
    </template>
    
    <div class="sections-wrapper" v-if="sections.length > 0">
      <el-collapse v-model="activeSections" class="sections-collapse">
        <el-collapse-item
          v-for="section in sections"
          :key="section.id"
          :name="section.id"
          :class="{ 'empty-section': section.tasks.length === 0 }"
        >
          <template #title>
            <div class="section-header">
              <div class="section-title-row">
                <span class="section-icon">{{ getSectionIcon(section.title) }}</span>
                <span class="section-title">{{ section.title }}</span>
              </div>
              <div class="section-stats">
                <span class="completed-badge" v-if="section.tasks.length > 0">
                  {{ section.tasks.length }} 项
                </span>
                <span class="empty-badge" v-else>无记录</span>
              </div>
            </div>
          </template>
          
          <div class="section-content" v-if="section.tasks.length > 0">
            <div 
              v-for="task in section.tasks" 
              :key="task.id"
              class="task-card"
            >
              <div class="task-checkbox">
                <el-icon class="check-icon"><Select /></el-icon>
              </div>
              <div class="task-body">
                <div class="task-title">{{ task.title }}</div>
                <div class="task-subtasks" v-if="task.subtasks && task.subtasks.length > 0">
                  <div 
                    v-for="(subtask, idx) in task.subtasks" 
                    :key="idx"
                    class="subtask-item"
                  >
                    {{ subtask }}
                  </div>
                </div>
              </div>
            </div>
          </div>
          
          <div class="empty-section-content" v-else>
            <p>该章节暂无已完成任务</p>
          </div>
        </el-collapse-item>
      </el-collapse>
    </div>
    
    <el-empty v-else description="暂无工作记录" :image-size="80">
      <template #description>
        <p>{{ emptyMessage }}</p>
      </template>
    </el-empty>
  </el-card>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { Select } from '@element-plus/icons-vue'

const openclawStore = useOpenClawStore()

// 日期选择器 - 初始化为今天
const today = new Date()
const selectedDate = ref(`${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`)

// 默认展开的章节
const activeSections = ref([])

// 从 memory 文件解析章节和任务
const sections = computed(() => {
  const dateStr = selectedDate.value
  const notes = openclawStore.workspaceFiles?.memory || {}
  const dateContent = notes[`${dateStr}.md`]
  
  if (!dateContent) return []
  
  return parseMemoryContent(dateContent)
})

// 空状态提示
const emptyMessage = computed(() => {
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  if (selectedDate.value === todayStr) {
    return '今天还没有工作记录'
  }
  const parts = selectedDate.value.split('-')
  return `${parseInt(parts[1])}月${parseInt(parts[2])}日暂无工作记录`
})

// 已完成任务总数
const completedCount = computed(() => {
  return sections.value.reduce((sum, section) => sum + section.tasks.length, 0)
})

// 日期变化处理
function onDateChange(val) {
  // 重置展开状态
  activeSections.value = []
}

// 解析 memory 文件内容
function parseMemoryContent(content) {
  const lines = content.split('\n')
  const sections = []
  let currentSection = null
  let currentTask = null
  let sectionIndex = 0
  let taskIndex = 0
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const trimmed = line.trim()
    
    // 跳过空行
    if (!trimmed) continue
    
    // 检测二级或三级标题（作为章节）
    if (trimmed.startsWith('## ') || trimmed.startsWith('### ')) {
      // 保存上一个任务
      if (currentTask && currentSection) {
        currentSection.tasks.push(currentTask)
        currentTask = null
      }
      
      // 创建新章节
      const level = trimmed.startsWith('### ') ? 3 : 2
      const title = trimmed.replace(/^#{2,3}\s+/, '')
      
      currentSection = {
        id: sectionIndex++,
        title,
        level,
        tasks: []
      }
      sections.push(currentSection)
      continue
    }
    
    // 检测已完成任务（- [x]）
    if (trimmed.startsWith('- [x]') && currentSection) {
      // 保存上一个任务
      if (currentTask) {
        currentSection.tasks.push(currentTask)
      }
      
      // 创建新任务
      const title = trimmed.substring(5).trim()
      currentTask = {
        id: taskIndex++,
        title,
        subtasks: []
      }
      continue
    }
    
    // 检测子任务（缩进的 - 开头，不是 [x] 或 [ ]）
    if (trimmed.startsWith('- ') && !trimmed.startsWith('- [x]') && !trimmed.startsWith('- [ ]') && currentTask) {
      const subtask = trimmed.substring(2).trim()
      if (subtask) {
        currentTask.subtasks.push(subtask)
      }
      continue
    }
    
    // 检测待办任务（- [ ]）- 忽略
    if (trimmed.startsWith('- [ ]')) {
      continue
    }
    
    // 如果不是特殊格式，可能是描述文本，跳过
  }
  
  // 保存最后一个任务
  if (currentTask && currentSection) {
    currentSection.tasks.push(currentTask)
  }
  
  // 过滤掉没有标题的章节
  return sections.filter(section => section.title)
}

// 根据章节标题返回图标
function getSectionIcon(title) {
  if (title.includes('修复') || title.includes('问题')) return '🔧'
  if (title.includes('功能') || title.includes('实现')) return '✨'
  if (title.includes('优化') || title.includes('改进')) return '⚡'
  if (title.includes('测试') || title.includes('验证')) return '🧪'
  if (title.includes('计划') || title.includes('任务')) return '📋'
  if (title.includes('会议') || title.includes('沟通')) return '💬'
  if (title.includes('文档') || title.includes('记录')) return '📝'
  if (title.includes('部署') || title.includes('发布')) return '🚀'
  if (title.includes('学习') || title.includes('研究')) return '📚'
  if (title.includes('紧急') || title.includes('重要')) return '🔴'
  return '📌'
}

// 初始化时默认展开第一个有内容的章节
sections.value.forEach((section, index) => {
  if (section.tasks.length > 0 && activeSections.value.length === 0) {
    activeSections.value.push(section.id)
  }
})
</script>

<style scoped>
.task-timeline-card {
  height: 100%;
  min-height: 400px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.header-icon {
  font-size: 18px;
}

.header-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}

.date-picker {
  width: 130px;
}

.task-count {
  font-size: 13px;
  color: #10b981;
  background: #ecfdf5;
  padding: 4px 12px;
  border-radius: 12px;
  font-weight: 500;
}

.sections-wrapper {
  padding: 8px 0;
  max-height: 500px;
  overflow-y: auto;
}

/* 折叠面板样式 */
.sections-collapse {
  border: none;
}

.sections-collapse :deep(.el-collapse-item__header) {
  height: auto;
  min-height: 48px;
  padding: 12px 16px;
  background: #f9fafb;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  margin-bottom: 8px;
  font-size: 14px;
  transition: all 0.2s ease;
}

.sections-collapse :deep(.el-collapse-item__header:hover) {
  background: #f3f4f6;
  border-color: #d1d5db;
}

.sections-collapse :deep(.el-collapse-item__header.is-active) {
  background: #eff6ff;
  border-color: #3b82f6;
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
  margin-bottom: 0;
}

.sections-collapse :deep(.el-collapse-item__wrap) {
  border: none;
  background: transparent;
}

.sections-collapse :deep(.el-collapse-item__content) {
  padding: 12px 16px;
  background: #fafafa;
  border: 1px solid #e5e7eb;
  border-top: none;
  border-radius: 0 0 8px 8px;
  margin-bottom: 8px;
}

.empty-section :deep(.el-collapse-item__header) {
  opacity: 0.6;
}

.empty-section :deep(.el-collapse-item__content) {
  padding: 8px 16px;
}

/* 章节头部 */
.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  gap: 12px;
}

.section-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
}

.section-icon {
  font-size: 16px;
}

.section-title {
  font-weight: 600;
  color: #1f2937;
}

.section-stats {
  display: flex;
  align-items: center;
  gap: 8px;
}

.completed-badge {
  font-size: 12px;
  color: #3b82f6;
  background: #dbeafe;
  padding: 2px 8px;
  border-radius: 4px;
  font-weight: 500;
}

.empty-badge {
  font-size: 12px;
  color: #9ca3af;
  background: #f3f4f6;
  padding: 2px 8px;
  border-radius: 4px;
}

/* 任务卡片 */
.section-content {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.task-card {
  display: flex;
  gap: 12px;
  padding: 12px;
  background: white;
  border: 1px solid #e5e7eb;
  border-radius: 6px;
  transition: all 0.2s ease;
}

.task-card:hover {
  background: #f9fafb;
  border-color: #d1d5db;
}

.task-checkbox {
  flex-shrink: 0;
  width: 20px;
  height: 20px;
  border-radius: 50%;
  background: #10b981;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-top: 2px;
}

.check-icon {
  color: white;
  font-size: 12px;
  font-weight: bold;
}

.task-body {
  flex: 1;
  min-width: 0;
}

.task-title {
  font-size: 14px;
  color: #1f2937;
  font-weight: 500;
  line-height: 1.5;
}

.task-subtasks {
  margin-top: 8px;
  padding-left: 8px;
  border-left: 2px solid #e5e7eb;
}

.subtask-item {
  font-size: 13px;
  color: #6b7280;
  line-height: 1.6;
  padding: 2px 0;
}

/* 空章节内容 */
.empty-section-content {
  text-align: center;
  padding: 8px 0;
  color: #9ca3af;
  font-size: 13px;
}

/* 滚动条 */
.sections-wrapper::-webkit-scrollbar {
  width: 4px;
}

.sections-wrapper::-webkit-scrollbar-track {
  background: transparent;
}

.sections-wrapper::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 2px;
}

/* 响应式 */
@media (max-width: 768px) {
  .section-header {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }
  
  .section-stats {
    width: 100%;
    justify-content: flex-end;
  }
}
</style>
