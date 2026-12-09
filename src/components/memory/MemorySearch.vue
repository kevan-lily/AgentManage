<template>
  <div class="memory-search">
    <el-card>
      <template #header>
        <div class="card-header">
          <div>
            <span>🔍 搜索记忆与笔记</span>
            <div class="location-hint">记忆库（存放于 ~/.config/opencode/amui/）</div>
          </div>
          <el-tag v-if="store.notesLoaded" type="success">已加载 {{ store.notesList.length }} 篇笔记</el-tag>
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
      </el-form>
      
      <!-- 搜索结果 -->
      <div v-if="results.length > 0" class="results-container">
        <div class="results-header">
          <span>找到 <strong>{{ results.length }}</strong> 条结果</span>
        </div>
        
        <div v-for="(result, index) in results" :key="index" class="result-item" @click="viewResult(result)">
          <div class="result-meta">
            <el-tag size="small" :type="result.kind === 'memory' ? 'primary' : 'success'">
              {{ result.kind === 'memory' ? '长期记忆 MEMORY.md' : result.date }}
            </el-tag>
            <span v-if="result.kind === 'memory'" class="result-line">第 {{ result.lineNumber }} 行</span>
            <span v-else-if="result.title" class="result-line">{{ result.title }}</span>
          </div>
          <div class="result-content" v-html="result.kind === 'memory' ? result.highlight : result.snippetHtml"></div>
        </div>
      </div>
      
      <el-empty v-else-if="hasSearched" description="未找到匹配结果" />
      <el-empty v-else description="输入关键词搜索长期记忆与每日笔记（精确子串匹配）" />
    </el-card>
    
    <!-- 查看详情对话框 -->
    <el-dialog 
      v-model="detailDialogVisible" 
      :title="detailTitle"
      width="70%"
      top="5vh"
    >
      <div class="detail-header">
        <el-tag>{{ currentResult?.kind === 'memory' ? '长期记忆 MEMORY.md' : currentResult?.date }}</el-tag>
        <span v-if="currentResult?.kind === 'memory'" class="detail-line">匹配位置：第 {{ currentResult?.lineNumber }} 行</span>
      </div>
      <div class="detail-content" v-html="detailRendered"></div>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import { marked } from 'marked'

// 数据源：每日笔记走插件 notes.search（服务端子串匹配 + snippet），
// 长期记忆文件小，在 store.memoryText 上本地按行过滤
const store = useOpenCodeStore()

const query = ref('')
const searching = ref(false)
const hasSearched = ref(false)
const results = ref([])
const detailDialogVisible = ref(false)
const currentResult = ref(null)

const detailTitle = computed(() => {
  if (!currentResult.value) return ''
  return currentResult.value.kind === 'memory' ? '长期记忆 MEMORY.md' : `笔记 ${currentResult.value.date}`
})

// 转义 HTML 特殊字符（snippet/highlight 先转义再包 <mark>，防注入）
function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// 转义正则特殊字符
function escapeRegExp(string) {
  return string.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

// 给纯文本包上关键词高亮（先转义 HTML 再替换，保证 <mark> 是唯一新增标签）
function highlightText(text, keyword) {
  const safe = escapeHtml(text)
  const regex = new RegExp(`(${escapeRegExp(escapeHtml(keyword))})`, 'g')
  return safe.replace(regex, '<mark class="highlight">$1</mark>')
}

// 搜索：长期记忆本地按行过滤 + 每日笔记走插件 RPC
async function search() {
  if (!query.value.trim()) {
    ElMessage.warning('请输入搜索关键词')
    return
  }
  
  searching.value = true
  results.value = []
  
  try {
    const keyword = query.value
    
    // 长期记忆：本地按行子串过滤（区分大小写，与插件子串匹配语义一致）
    if (!store.memoryExists) {
      // 记忆尚未加载过则拉一次（新建态为空文本，不会命中）
      try {
        await store.loadMemory()
      } catch (e) {
        ElMessage.warning('长期记忆加载失败，仅搜索每日笔记: ' + e.message)
      }
    }
    store.memoryText.split('\n').forEach((line, index) => {
      if (line.includes(keyword)) {
        results.value.push({
          kind: 'memory',
          lineNumber: index + 1,
          highlight: highlightText(line.trim(), keyword)
        })
      }
    })
    
    // 每日笔记：插件服务端搜索（snippet 含命中点前后 80 字符）
    const hits = await store.searchNotes(keyword)
    for (const hit of hits) {
      results.value.push({
        kind: 'note',
        date: hit.date,
        title: hit.title,
        snippetHtml: highlightText(hit.snippet, keyword)
      })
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

// 查看结果详情：笔记按需读全文，长期记忆用已加载原文
async function viewResult(result) {
  currentResult.value = result
  detailDialogVisible.value = true
  if (result.kind === 'note' && !result.fullContent) {
    try {
      const res = await store.readNote(result.date)
      result.fullContent = res.exists ? res.text : ''
    } catch (e) {
      result.fullContent = ''
      ElMessage.error('笔记内容读取失败: ' + e.message)
    }
  }
}

// 详情渲染：长期记忆用 store 原文，笔记用按需读回的全文
const detailRendered = computed(() => {
  if (!currentResult.value) return ''
  const content = currentResult.value.kind === 'memory'
    ? store.memoryText
    : currentResult.value.fullContent || ''
  return marked(content)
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

/* 记忆库路径提示（去 OpenClaw 化） */
.location-hint {
  font-size: 12px;
  color: #909399;
  margin-top: 4px;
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

.result-content :deep(.highlight),
.result-content :deep(mark) {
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
