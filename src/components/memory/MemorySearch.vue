<template>
  <div class="memory-search">
    <el-card>
      <template #header>
        <div class="card-header">
          <div>
            <span>🔍 搜索记忆与笔记</span>
            <div class="location-hint">记忆库 ~/.config/openchamber/memory.json · 每日笔记 ~/.config/opencode/amui/notes/</div>
          </div>
          <el-tag v-if="store.memoryEntriesLoaded" type="success">已加载 {{ store.memoryEntries.length }} 条记忆</el-tag>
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
      <div v-if="memoryHits.length > 0 || noteHits.length > 0" class="results-container">
        <!-- 记忆条目命中 -->
        <template v-if="memoryHits.length > 0">
          <div class="group-header">
            <span>记忆条目 · {{ memoryHits.length }} 条</span>
          </div>
          <div v-for="hit in memoryHits" :key="hit.entry.memoryId" class="result-item" @click="viewMemory(hit)">
            <div class="result-meta">
              <el-tag size="small" type="primary">{{ typeNameMap[hit.entry.type] ?? hit.entry.type }}</el-tag>
              <el-tag size="small" effect="plain" :type="hit.entry.scope === 'global' ? 'danger' : 'warning'">
                {{ scopeNameMap[hit.entry.scope] ?? hit.entry.scope }}
              </el-tag>
              <span class="result-title">{{ hit.entry.title }}</span>
            </div>
            <div class="result-content" v-html="highlightText(hit.entry.body, keyword)"></div>
          </div>
        </template>

        <!-- 每日笔记命中 -->
        <template v-if="noteHits.length > 0">
          <div class="group-header">
            <span>每日笔记 · {{ noteHits.length }} 条</span>
          </div>
          <div v-for="(hit, index) in noteHits" :key="'note-' + index" class="result-item" @click="viewNote(hit)">
            <div class="result-meta">
              <el-tag size="small" type="success">{{ hit.date }}</el-tag>
              <span v-if="hit.title" class="result-title">{{ hit.title }}</span>
            </div>
            <div class="result-content" v-html="hit.snippetHtml"></div>
          </div>
        </template>
      </div>

      <el-empty v-else-if="hasSearched" description="未找到匹配结果" />
      <el-empty v-else description="输入关键词，同时搜索长期记忆与每日笔记（子串匹配）" />
    </el-card>

    <!-- 记忆条目详情对话框 -->
    <el-dialog
      v-model="memoryDialogVisible"
      :title="currentMemory?.entry.title || '记忆详情'"
      width="70%"
      top="5vh"
    >
      <div class="detail-header">
        <el-tag size="small" type="primary">{{ typeNameMap[currentMemory?.entry.type] ?? currentMemory?.entry.type }}</el-tag>
        <el-tag size="small" effect="plain" :type="currentMemory?.entry.scope === 'global' ? 'danger' : 'warning'">
          {{ scopeNameMap[currentMemory?.entry.scope] ?? currentMemory?.entry.scope }}
        </el-tag>
        <span class="detail-line">更新于 {{ formatTime(currentMemory?.entry.updatedAt) }}</span>
      </div>
      <div class="detail-content detail-pre">{{ currentMemory?.entry.body }}</div>
    </el-dialog>

    <!-- 每日笔记详情对话框 -->
    <el-dialog
      v-model="noteDialogVisible"
      :title="currentNoteTitle"
      width="70%"
      top="5vh"
    >
      <div class="detail-header">
        <el-tag size="small" type="success">{{ currentNote?.date }}</el-tag>
      </div>
      <div class="detail-content" v-html="noteRendered"></div>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { ElMessage } from 'element-plus'
import { Search } from '@element-plus/icons-vue'
import { marked } from 'marked'

// 数据源：OpenChamber 记忆条目走 chamberMemory.list（拉全量后前端子串过滤），
// 每日笔记走插件 notes.search（服务端子串匹配 + snippet）。旧 MEMORY.md 按行搜索已退役
const store = useOpenCodeStore()

const query = ref('')
const keyword = ref('')
const searching = ref(false)
const hasSearched = ref(false)
const memoryHits = ref([])
const noteHits = ref([])
const memoryDialogVisible = ref(false)
const noteDialogVisible = ref(false)
const currentMemory = ref(null)
const currentNote = ref(null)

// 类型与范围的中文映射（与记忆编辑页一致）
const typeNameMap = { fact: '事实', preference: '偏好', reference: '参考' }
const scopeNameMap = { global: '全局', project: '项目' }

const currentNoteTitle = computed(() => currentNote.value?.title || `笔记 ${currentNote.value?.date}`)

const noteRendered = computed(() => {
  return marked(currentNote.value?.text || '')
})

// 转义 HTML 特殊字符（snippet/highlight 先转义再包 <mark>，防注入）
function escapeHtml(text) {
  return String(text ?? '')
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
function highlightText(text, kw) {
  const safe = escapeHtml(text)
  if (!kw) return safe
  const regex = new RegExp(`(${escapeRegExp(escapeHtml(kw))})`, 'gi')
  return safe.replace(regex, '<mark class="highlight">$1</mark>')
}

// 时间格式化；字段残缺显示占位符
function formatTime(ms) {
  if (!ms || ms <= 0) return '—'
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}

// 搜索：记忆条目前端过滤 + 每日笔记服务端搜索
async function search() {
  const kw = query.value.trim()
  if (!kw) {
    ElMessage.warning('请输入搜索关键词')
    return
  }

  searching.value = true
  memoryHits.value = []
  noteHits.value = []

  try {
    keyword.value = kw

    // 记忆条目：确保已拉全量，前端对标题与正文做子串过滤（不区分大小写便于检索）
    if (!store.memoryEntriesLoaded) {
      try {
        await store.loadMemoryEntries()
      } catch (e) {
        ElMessage.warning('记忆加载失败，仅搜索每日笔记: ' + e.message)
      }
    }
    const kwLower = kw.toLowerCase()
    memoryHits.value = store.memoryEntries
      .filter((e) => e.title.toLowerCase().includes(kwLower) || e.body.toLowerCase().includes(kwLower))
      .map((entry) => ({ entry }))

    // 每日笔记：插件服务端搜索（snippet 含命中点前后 80 字符）
    const hits = await store.searchNotes(kw)
    noteHits.value = hits.map((hit) => ({
      ...hit,
      snippetHtml: highlightText(hit.snippet, kw)
    }))

    hasSearched.value = true

    if (memoryHits.value.length === 0 && noteHits.value.length === 0) {
      ElMessage.info('未找到匹配结果')
    }
  } catch (e) {
    ElMessage.error('搜索失败: ' + e.message)
  } finally {
    searching.value = false
  }
}

// 查看记忆条目详情
function viewMemory(hit) {
  currentMemory.value = hit
  memoryDialogVisible.value = true
}

// 查看每日笔记详情（按需拉全文）
async function viewNote(hit) {
  try {
    const res = await store.readNote(hit.date)
    currentNote.value = { ...hit, text: res.exists ? res.text : '（笔记内容不存在）' }
    noteDialogVisible.value = true
  } catch (e) {
    ElMessage.error('读取笔记失败: ' + e.message)
  }
}
</script>

<style scoped>
.memory-search {
  padding: 16px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.card-header > div:first-child {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.card-header span {
  font-size: 16px;
  font-weight: 600;
}

.location-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.search-form {
  margin-bottom: 12px;
}

.results-container {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.group-header {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
  margin: 12px 0 6px;
}

.result-item {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  padding: 10px 14px;
  margin-bottom: 8px;
  cursor: pointer;
  transition: box-shadow 0.2s;
}

.result-item:hover {
  box-shadow: var(--el-box-shadow-light);
}

.result-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}

.result-title {
  font-size: 13px;
  font-weight: 600;
}

.result-content {
  font-size: 13px;
  color: var(--el-text-color-regular);
  line-height: 1.6;
  word-break: break-word;
}

.result-content :deep(mark.highlight) {
  background: var(--el-color-warning-light-7);
  color: var(--el-color-warning-dark-2);
  padding: 0 2px;
  border-radius: 2px;
}

.detail-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.detail-line {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.detail-content {
  font-size: 14px;
  line-height: 1.7;
  word-break: break-word;
}

.detail-pre {
  white-space: pre-wrap;
}
</style>
