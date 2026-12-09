<template>
  <div class="memory-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <div>
            <span>📝 长期记忆 - MEMORY.md</span>
            <div class="memory-location">记忆库（存放于 ~/.config/opencode/amui/）</div>
          </div>
          <div>
            <el-button @click="addSection">添加分类</el-button>
            <el-button type="primary" @click="saveMemory" :loading="saving">保存</el-button>
          </div>
        </div>
      </template>
      
      <el-tabs v-model="activeTab">
        <el-tab-pane label="可视化编辑" name="visual">
          <div class="memory-sections">
            <div 
              v-for="(section, index) in sections" 
              :key="index" 
              class="memory-section"
            >
              <div class="section-header">
                <el-input 
                  v-model="section.title" 
                  placeholder="分类名称"
                  class="section-title"
                >
                  <template #prepend>
                    <span class="section-emoji">{{ section.icon }}</span>
                  </template>
                </el-input>
                <el-button 
                  type="danger" 
                  :icon="Delete"
                  circle
                  @click="removeSection(index)"
                />
              </div>
              
              <el-input
                v-model="section.content"
                type="textarea"
                :rows="4"
                placeholder="记忆内容..."
              />
            </div>
            
            <el-empty v-if="sections.length === 0" description="暂无记忆">
              <el-button type="primary" @click="addSection">添加第一条记忆</el-button>
            </el-empty>
          </div>
        </el-tab-pane>
        
        <el-tab-pane label="源码编辑" name="source">
          <el-input
            v-model="rawContent"
            type="textarea"
            :rows="25"
            placeholder="直接编辑 MEMORY.md 源码..."
            class="raw-editor"
          />
        </el-tab-pane>
        
        <el-tab-pane label="预览" name="preview">
          <div class="preview-content" v-html="renderedContent"></div>
        </el-tab-pane>
      </el-tabs>
      
      <div class="memory-stats">
        <el-tag>总行数: {{ lineCount }}</el-tag>
        <el-tag type="success">分类数: {{ sections.length }}</el-tag>
        <el-tag type="warning">字符数: {{ charCount }}</el-tag>
      </div>
    </el-card>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { ElMessage } from 'element-plus'
import { Delete } from '@element-plus/icons-vue'
import { marked } from 'marked'

// 数据源：OpenCode 插件 RPC（memory.read / memory.write），文件为 amui/memory/MEMORY.md
const store = useOpenCodeStore()

const activeTab = ref('visual')
const rawContent = ref('')
const sections = ref([])
const saving = ref(false)

// 计算属性
const lineCount = computed(() => {
  return rawContent.value.split('\n').length
})

const charCount = computed(() => {
  return rawContent.value.length
})

const renderedContent = computed(() => {
  return marked(rawContent.value)
})

// 解析 MEMORY.md 为结构化数据
function parseMemory(content) {
  sections.value = []
  const lines = content.split('\n')
  let currentSection = null
  let currentContent = []
  
  for (const line of lines) {
    // 检测标题
    const headerMatch = line.match(/^##\s+(.+)/)
    if (headerMatch) {
      // 保存前一个 section
      if (currentSection) {
        sections.value.push({
          title: currentSection,
          content: currentContent.join('\n').trim(),
          icon: getIconForTitle(currentSection)
        })
      }
      currentSection = headerMatch[1]
      currentContent = []
    } else if (currentSection) {
      currentContent.push(line)
    }
  }
  
  // 保存最后一个 section
  if (currentSection) {
    sections.value.push({
      title: currentSection,
      content: currentContent.join('\n').trim(),
      icon: getIconForTitle(currentSection)
    })
  }
}

// 根据标题获取图标
function getIconForTitle(title) {
  const iconMap = {
    '身份信息': '🆔',
    '用户信息': '👤',
    '用户偏好': '⚙️',
    '重要决策': '📌',
    '项目': '📁',
    '开发规范': '🏗️',
    '其他重要信息': '📋',
    '系统增强功能': '🔧'
  }
  return iconMap[title] || '📝'
}

// 生成 MEMORY.md 内容
function generateMemory() {
  let content = `# MEMORY.md - 长期记忆

这是我的长期记忆文件。记录重要事件、决策、用户偏好、以及其他值得长期保留的信息。

---

`
  
  for (const section of sections.value) {
    content += `## ${section.title}\n\n`
    content += `${section.content}\n\n`
    content += `---\n\n`
  }
  
  return content.trim()
}

// 添加新分类
function addSection() {
  sections.value.push({
    title: '新分类',
    content: '',
    icon: '📝'
  })
}

// 删除分类
function removeSection(index) {
  sections.value.splice(index, 1)
}

// 保存：经插件 RPC 覆盖写 amui/memory/MEMORY.md
async function saveMemory() {
  const content = generateMemory()
  rawContent.value = content
  saving.value = true
  try {
    await store.saveMemory(content)
    ElMessage.success('记忆已保存')
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  } finally {
    saving.value = false
  }
}

// 监听 sections 变化，更新 rawContent
watch(sections, () => {
  if (activeTab.value === 'visual') {
    rawContent.value = generateMemory()
  }
}, { deep: true })

// 监听 rawContent 变化，解析为 sections
watch(rawContent, () => {
  if (activeTab.value === 'source') {
    parseMemory(rawContent.value)
  }
})

// 初始化：从插件拉取长期记忆（目录缺失即空内容，新建态）
onMounted(async () => {
  try {
    await store.loadMemory()
  } catch (e) {
    ElMessage.error('记忆加载失败: ' + e.message)
    return
  }
  rawContent.value = store.memoryText
  parseMemory(store.memoryText)
})

// store 的记忆快照变化时（本组件外保存的场景）同步到编辑器
watch(
  () => store.memoryText,
  (memory) => {
    if (memory !== rawContent.value) {
      rawContent.value = memory
      parseMemory(memory)
    }
  }
)
</script>

<style scoped>
.memory-editor {
  max-width: 1000px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

/* 记忆库路径提示（去 OpenClaw 化：数据存放于 OpenCode 自管理目录） */
.memory-location {
  font-size: 12px;
  color: #909399;
  margin-top: 4px;
}

.memory-sections {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.memory-section {
  border: 1px solid #e4e7ed;
  border-radius: 8px;
  padding: 16px;
  background: #fafafa;
}

.section-header {
  display: flex;
  gap: 10px;
  margin-bottom: 10px;
}

.section-title {
  flex: 1;
}

.section-emoji {
  font-size: 20px;
}

.raw-editor {
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
  font-size: 13px;
}

.preview-content {
  padding: 20px;
  background: #fff;
  border: 1px solid #e4e7ed;
  border-radius: 8px;
  max-height: 600px;
  overflow-y: auto;
}

.memory-stats {
  margin-top: 20px;
  display: flex;
  gap: 10px;
}
</style>
