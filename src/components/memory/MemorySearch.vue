<template>
  <div class="memory-search">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🔍 搜索记忆</span>
          <el-tag v-if="store.loaded" type="success">已加载 {{ totalFiles }} 个文件</el-tag>
        </div>
      </template>
      
      <el-form :inline="true" @submit.prevent="search" class="search-form">
        <el-input
          v-model="query"
          placeholder="输入搜索关键词..."
          style="width: 500px"
          clearable
          @keyup.enter="search"
        >
          <template #prefix>
            <el-icon><Search /></el-icon>
          </template>
        </el-input>
        <el-button type="primary" @click="search" :loading="searching">
          搜索
        </el-button>
        <el-checkbox v-model="caseSensitive" style="margin-left: 10px">区分大小写</el-checkbox>
      </el-form>
      
      <!-- 搜索结果 -->
      <div v-if="results.length > 0" class="results-container">
        <div class="results-header">
          <span>找到 <strong>{{ results.length }}</strong> 条结果</span>
        </div>
        
        <div v-for="(result, index) in results" :key="index" class="result-item" @click="viewResult(result)">
          <div class="result-meta">
            <el-tag size="small" :type="getTagType(result.source)">
              {{ result.source }}
            </el-tag>
            <span class="result-line">第 {{ result.lineNumber }} 行</span>
          </div>
          <div class="result-content" v-html="result.highlight"></div>
        </div>
      </div>
      
      <el-empty v-else-if="hasSearched" description="未找到匹配结果" />
      <el-empty v-else description="输入关键词搜索 MEMORY.md 和每日笔记" />
    </el-card>
    
    <!-- 查看详情对话框 -->
    <el-dialog 
      v-model="detailDialogVisible" 
      :title="currentResult?.source"
      width="70%"
      top="5vh"
    >
      <div class="detail-header">
        <el-tag>{{ currentResult?.source }}</el-tag>
        <span class="detail-line">匹配位置：第 {{ currentResult?.lineNumber }} 行</span>
      </div>
      <div class="detail-content" v-html="detailRendered"></div>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import { marked } from 'marked'

const store = useOpenClawStore()

const query = ref('')
const caseSensitive = ref(false)
const searching = ref(false)
const hasSearched = ref(false)
const results = ref([])
const detailDialogVisible = ref(false)
const currentResult = ref(null)

// 统计文件数量
const totalFiles = computed(() => {
  let count = 0
  if (store.memory) count++
  if (store.dailyNotes) count += Object.keys(store.dailyNotes).length
  return count
})

// 获取标签类型
function getTagType(source) {
  if (source === 'MEMORY.md') return 'primary'
  if (source.includes('-')) return 'success' // 日期格式的文件
  return 'info'
}

// 搜索函数
async function search() {
  if (!query.value.trim()) {
    ElMessage.warning('请输入搜索关键词')
    return
  }
  
  if (!store.loaded) {
    ElMessage.warning('请先加载配置目录')
    return
  }
  
  searching.value = true
  results.value = []
  
  try {
    const keyword = caseSensitive.value ? query.value : query.value.toLowerCase()
    
    // 搜索 MEMORY.md
    if (store.memory) {
      searchInContent('MEMORY.md', store.memory, keyword)
    }
    
    // 搜索每日笔记
    if (store.dailyNotes) {
      for (const [filename, content] of Object.entries(store.dailyNotes)) {
        searchInContent(filename, content, keyword)
      }
    }
    
    hasSearched.value = true
    
    if (results.value.length === 0) {
      ElMessage.info('未找到匹配结果')
    } else {
      ElMessage.success(`找到 ${results.value.length} 条结果`)
    }
  } catch (e) {
    ElMessage.error('搜索失败: ' + e.message)
  } finally {
    searching.value = false
  }
}

// 在内容中搜索
function searchInContent(source, content, keyword) {
  const lines = content.split('\n')
  const isCaseSensitive = caseSensitive.value
  
  lines.forEach((line, index) => {
    const searchText = isCaseSensitive ? line : line.toLowerCase()
    
    if (searchText.includes(keyword)) {
      // 高亮匹配部分
      const regex = new RegExp(
        `(${escapeRegExp(keyword)})`, 
        isCaseSensitive ? 'g' : 'gi'
      )
      const highlight = line.replace(regex, '<mark class="highlight">$1</mark>')
      
      // 获取上下文（前后各2行）
      const startLine = Math.max(0, index - 2)
      const endLine = Math.min(lines.length - 1, index + 2)
      const context = lines.slice(startLine, endLine + 1).join('\n')
      
      results.value.push({
        source,
        lineNumber: index + 1,
        line: line.trim(),
        highlight,
        context,
        fullContent: content
      })
    }
  })
}

// 转义正则特殊字符
function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// 查看结果详情
function viewResult(result) {
  currentResult.value = result
  detailDialogVisible.value = true
}

// 详情渲染
const detailRendered = computed(() => {
  if (!currentResult.value) return ''
  return marked(currentResult.value.fullContent)
})
</script>

<style scoped>
.memory-search {
  max-width: 1000px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.search-form {
  margin-bottom: 20px;
}

.results-container {
  margin-top: 20px;
}

.results-header {
  margin-bottom: 15px;
  color: #606266;
}

.result-item {
  padding: 15px;
  border: 1px solid #e4e7ed;
  border-radius: 8px;
  margin-bottom: 12px;
  cursor: pointer;
  transition: all 0.2s;
}

.result-item:hover {
  background: #f5f7fa;
  border-color: #409eff;
  box-shadow: 0 2px 8px rgba(64, 158, 255, 0.1);
}

.result-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.result-line {
  font-size: 12px;
  color: #909399;
}

.result-content {
  font-size: 14px;
  color: #606266;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
}

.result-content :deep(.highlight) {
  background: #fef3cd;
  color: #856404;
  padding: 2px 4px;
  border-radius: 3px;
  font-weight: 600;
}

.detail-header {
  display: flex;
  align-items: center;
  gap: 15px;
  margin-bottom: 20px;
  padding-bottom: 15px;
  border-bottom: 1px solid #eee;
}

.detail-line {
  color: #909399;
  font-size: 14px;
}

.detail-content {
  padding: 20px;
  background: #fafafa;
  border-radius: 8px;
  max-height: 60vh;
  overflow-y: auto;
}

.detail-content :deep(h1),
.detail-content :deep(h2),
.detail-content :deep(h3) {
  margin-top: 20px;
}

.detail-content :deep(h1) {
  font-size: 22px;
  border-bottom: 1px solid #eee;
  padding-bottom: 10px;
}

.detail-content :deep(code) {
  background: #f0f0f0;
  padding: 2px 6px;
  border-radius: 4px;
  font-family: monospace;
}

.detail-content :deep(ul),
.detail-content :deep(ol) {
  padding-left: 20px;
}
</style>
