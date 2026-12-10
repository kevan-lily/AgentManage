<template>
  <div class="daily-notes">
    <!-- 统计卡片 -->
    <el-row :gutter="16" class="stats-cards">
      <el-col :span="6">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-icon" style="background: linear-gradient(135deg, #667eea 0%, #764ba2 100%)">
            <el-icon><Document /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value">{{ sortedNotes.length }}</div>
            <div class="stat-label">总笔记数</div>
          </div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-icon" style="background: linear-gradient(135deg, #f093fb 0%, #f5576c 100%)">
            <el-icon><ChatLineSquare /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value">{{ totalWords }}</div>
            <div class="stat-label">总字数</div>
          </div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-icon" style="background: linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)">
            <el-icon><Calendar /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value">{{ thisMonthCount }}</div>
            <div class="stat-label">本月笔记</div>
          </div>
        </el-card>
      </el-col>
      <el-col :span="6">
        <el-card shadow="hover" class="stat-card">
          <div class="stat-icon" style="background: linear-gradient(135deg, #43e97b 0%, #38f9d7 100%)">
            <el-icon><TrendCharts /></el-icon>
          </div>
          <div class="stat-info">
            <div class="stat-value">{{ recentDaysCount }}</div>
            <div class="stat-label">近7天</div>
          </div>
        </el-card>
      </el-col>
    </el-row>

    <el-card shadow="never" class="main-card" v-loading="loading">
      <template #header>
        <div class="card-header">
          <div class="header-left">
            <span class="title">📅 每日笔记</span>
            <span class="location-hint">存放于 ~/.config/opencode/amui/notes/</span>
            <el-tag v-if="filteredNotes.length !== sortedNotes.length" type="info" size="small">
              筛选: {{ filteredNotes.length }} / {{ sortedNotes.length }}
            </el-tag>
          </div>
          <div class="header-actions">
            <el-button @click="toggleViewMode">
              <el-icon><component :is="viewMode === 'table' ? 'Grid' : 'List'" /></el-icon>
              {{ viewMode === 'table' ? '卡片视图' : '列表视图' }}
            </el-button>
            <el-button type="primary" @click="createNewNote">
              <el-icon><Plus /></el-icon>
              新建笔记
            </el-button>
          </div>
        </div>
      </template>
      
      <!-- 筛选栏 -->
      <div class="filter-bar">
        <div class="filter-left">
          <el-input
            v-model="searchQuery"
            placeholder="搜索笔记内容..."
            clearable
            class="search-input"
            @input="filterNotes"
          >
            <template #prefix>
              <el-icon><Search /></el-icon>
            </template>
          </el-input>
          
          <el-date-picker
            v-model="dateRange"
            type="daterange"
            range-separator="~"
            start-placeholder="开始日期"
            end-placeholder="结束日期"
            format="YYYY-MM-DD"
            value-format="YYYY-MM-DD"
            class="date-picker"
            @change="filterNotes"
          />
          
          <el-select v-model="sortBy" placeholder="排序方式" class="sort-select" @change="filterNotes">
            <el-option label="日期 ↓" value="date-desc" />
            <el-option label="日期 ↑" value="date-asc" />
            <el-option label="字数 ↓" value="words-desc" />
            <el-option label="字数 ↑" value="words-asc" />
          </el-select>
          
          <el-button v-if="hasFilters" text @click="clearFilters">
            <el-icon><Close /></el-icon>
            清除筛选
          </el-button>
        </div>
      </div>
      
      <!-- 空状态 -->
      <el-empty v-if="filteredNotes.length === 0 && sortedNotes.length === 0" description="还没有每日笔记">
        <el-button type="primary" @click="createNewNote">
          <el-icon><Plus /></el-icon>
          创建第一条笔记
        </el-button>
      </el-empty>
      
      <el-empty v-else-if="filteredNotes.length === 0" description="没有匹配的笔记">
        <el-button @click="clearFilters">清除筛选</el-button>
      </el-empty>
      
      <!-- 列表视图 -->
      <template v-else-if="viewMode === 'table'">
        <el-table :data="filteredNotes" style="width: 100%" stripe>
          <el-table-column prop="date" label="日期" width="140" sortable>
            <template #default="{ row }">
              <div class="date-cell">
                <el-icon class="date-icon"><Calendar /></el-icon>
                <span class="date-text">{{ formatDate(row.date) }}</span>
                <el-tag v-if="isToday(row.date)" type="danger" size="small" effect="dark">今天</el-tag>
              </div>
            </template>
          </el-table-column>
          
          <el-table-column label="工作内容" min-width="280">
            <template #default="{ row }">
              <div class="tag-list">
                <el-tag 
                  v-for="tag in row.tags.slice(0, 4)" 
                  :key="tag" 
                  size="small" 
                  class="work-tag clickable"
                  :type="getTagType(tag)"
                  @click="viewNoteWithTag(row, tag)"
                >
                  {{ tag }}
                </el-tag>
                <el-tag 
                  v-if="row.tags.length > 4" 
                  size="small" 
                  type="info"
                  class="more-tag"
                >
                  +{{ row.tags.length - 4 }}
                </el-tag>
                <span v-if="row.tags.length === 0" class="no-tags">暂无标签</span>
              </div>
            </template>
          </el-table-column>
          
          <el-table-column label="统计" width="150">
            <template #default="{ row }">
              <div class="stats-cell">
                <span class="stat-item">
                  <el-icon><Document /></el-icon>
                  {{ row.words }} 字
                </span>
                <span class="stat-item">
                  <el-icon><Tickets /></el-icon>
                  {{ row.lines }} 行
                </span>
              </div>
            </template>
          </el-table-column>
          
          <el-table-column prop="size" label="大小" width="90">
            <template #default="{ row }">
              <el-tag size="small" type="info">{{ row.size }}</el-tag>
            </template>
          </el-table-column>
          
          <el-table-column label="操作" width="160" fixed="right">
            <template #default="{ row }">
              <el-button-group>
                <el-button size="small" @click="viewNote(row)" title="查看">
                  <el-icon><View /></el-icon>
                </el-button>
                <el-button size="small" type="primary" @click="editNote(row)" title="编辑">
                  <el-icon><Edit /></el-icon>
                </el-button>
                <el-button size="small" @click="copyContent(row)" title="复制内容">
                  <el-icon><CopyDocument /></el-icon>
                </el-button>
              </el-button-group>
            </template>
          </el-table-column>
        </el-table>
      </template>
      
      <!-- 卡片视图 -->
      <template v-else>
        <div class="card-grid">
          <el-card 
            v-for="note in filteredNotes" 
            :key="note.date" 
            class="note-card"
            shadow="hover"
            @click="viewNote(note)"
          >
            <div class="note-card-header">
              <div class="note-date">
                <el-icon><Calendar /></el-icon>
                <span>{{ formatDate(note.date) }}</span>
                <el-tag v-if="isToday(note.date)" type="danger" size="small" effect="dark">今天</el-tag>
              </div>
              <div class="note-stats">
                <span>{{ note.words }} 字</span>
                <span>{{ note.size }}</span>
              </div>
            </div>
            <div class="note-card-tags">
              <el-tag 
                v-for="tag in note.tags.slice(0, 3)" 
                :key="tag" 
                size="small"
                :type="getTagType(tag)"
              >
                {{ tag }}
              </el-tag>
            </div>
            <div class="note-card-preview">{{ note.preview }}</div>
            <div class="note-card-actions">
              <el-button size="small" text @click.stop="editNote(note)">
                <el-icon><Edit /></el-icon> 编辑
              </el-button>
              <el-button size="small" text @click.stop="copyContent(note)">
                <el-icon><CopyDocument /></el-icon> 复制
              </el-button>
            </div>
          </el-card>
        </div>
      </template>
    </el-card>
    
    <!-- 查看对话框 -->
    <el-dialog 
      v-model="viewDialogVisible" 
      :title="currentNote?.date || '笔记预览'"
      width="75%"
      top="3vh"
      class="preview-dialog"
    >
      <template #header>
        <div class="dialog-header">
          <span class="dialog-title">{{ formatDate(currentNote?.date) }}</span>
          <div class="dialog-actions">
            <el-button size="small" @click="editNote(currentNote)">
              <el-icon><Edit /></el-icon> 编辑
            </el-button>
            <el-button size="small" @click="copyContent(currentNote)">
              <el-icon><CopyDocument /></el-icon> 复制
            </el-button>
          </div>
        </div>
      </template>
      <div ref="previewRef" class="preview-content" v-html="renderedContent"></div>
    </el-dialog>
    
    <!-- 编辑对话框 -->
    <el-dialog 
      v-model="editDialogVisible" 
      :title="'编辑 - ' + formatDate(currentNote?.date)"
      width="75%"
      top="3vh"
      class="edit-dialog"
    >
      <div class="edit-toolbar">
        <el-button size="small" @click="insertTemplate('task')">插入任务</el-button>
        <el-button size="small" @click="insertTemplate('section')">插入章节</el-button>
        <el-button size="small" @click="insertTemplate('code')">插入代码块</el-button>
        <div class="edit-stats">
          <span>字数: {{ editContent.length }}</span>
          <span>行数: {{ editContent.split('\n').length }}</span>
        </div>
      </div>
      <el-input
        v-model="editContent"
        type="textarea"
        :rows="24"
        placeholder="笔记内容..."
        class="edit-textarea"
      />
      <template #footer>
        <div class="dialog-footer">
          <el-button @click="editDialogVisible = false">取消</el-button>
          <el-button type="primary" @click="saveNote">
            <el-icon><Check /></el-icon>
            保存
          </el-button>
        </div>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch, nextTick, onMounted } from 'vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { ElMessage } from 'element-plus'
import { marked } from 'marked'
import { 
  Search, Plus, Close, Calendar, Document, Edit, View, 
  CopyDocument, ChatLineSquare, TrendCharts, Tickets, Check,
  Grid, List
} from '@element-plus/icons-vue'

// 数据源：OpenCode 插件 RPC（notes.list / notes.read / notes.write），
// 文件为 ~/.config/opencode/amui/notes/YYYY-MM-DD.md
const store = useOpenCodeStore()

// 视图模式
const viewMode = ref('table') // table | card

// 筛选和排序
const searchQuery = ref('')
const dateRange = ref(null)
const sortBy = ref('date-desc')

// 对话框
const viewDialogVisible = ref(false)
const editDialogVisible = ref(false)
const currentNote = ref(null)
const editContent = ref('')
const previewRef = ref(null)
const scrollToTag = ref(null)

// 首屏加载中标记（列表 + 全部正文并行拉取）
const loading = ref(false)

// 笔记正文缓存：date → content（列表加载后并行拉取，保存后按篇更新）
const contentMap = ref({})

// 计算所有笔记：列表来自插件 notes.list（已是日期倒序），正文从 contentMap 补充统计字段
const sortedNotes = computed(() => {
  const notes = (store.notesList || []).map(({ date, title }) => {
    const content = contentMap.value[date] ?? ''
    return {
      date,
      title,
      tags: extractTags(content),
      preview: getPreview(content),
      size: formatSize(content.length),
      words: countWords(content),
      lines: content.split('\n').length,
      content
    }
  })
  return notes
})

// 首屏加载：拉列表后并行读全部正文（笔记为逐日小文件，本地 RPC 毫秒级）
async function loadAll() {
  loading.value = true
  try {
    const list = await store.loadNotes()
    const results = await Promise.allSettled(
      list.map(({ date }) => store.readNote(date))
    )
    const map = {}
    list.forEach(({ date }, i) => {
      const r = results[i]
      if (r.status === 'fulfilled' && r.value.exists) map[date] = r.value.text
    })
    contentMap.value = map
    // 关键：初始加载后必须重建筛选快照——filteredNotes 是 ref 非 computed，
    // 不调这里列表永远为空（此前页面打开始终显示「没有匹配的笔记」的根因）
    filterNotes()
  } catch (e) {
    ElMessage.error('笔记加载失败: ' + e.message)
  } finally {
    loading.value = false
  }
}

onMounted(loadAll)

// 是否有筛选条件
const hasFilters = computed(() => {
  return searchQuery.value.trim() || (dateRange.value && dateRange.value.length === 2)
})

// 筛选后的笔记（本地过滤 + 排序；数据已在插件侧按日期倒序）
const filteredNotes = ref([])

// 统计数据
const totalWords = computed(() => 
  sortedNotes.value.reduce((sum, note) => sum + note.words, 0)
)

const thisMonthCount = computed(() => {
  const now = new Date()
  const thisMonth = now.toISOString().slice(0, 7)
  return sortedNotes.value.filter(n => n.date.startsWith(thisMonth)).length
})

const recentDaysCount = computed(() => {
  const weekAgo = new Date()
  weekAgo.setDate(weekAgo.getDate() - 7)
  const weekAgoStr = weekAgo.toISOString().slice(0, 10)
  return sortedNotes.value.filter(n => n.date >= weekAgoStr).length
})

// 提取标签
function extractTags(content) {
  if (!content) return []
  const tags = []
  const lines = content.split('\n')
  
  for (const line of lines) {
    const match = line.match(/^##\s+(.+)$/)
    if (match) {
      const title = match[1].trim()
      if (title.length <= 20) {
        tags.push(title)
      }
    }
    if (tags.length >= 6) break
  }
  return tags
}

// 获取预览文本
function getPreview(content) {
  if (!content) return ''
  const lines = content.split('\n')
    .filter(l => l.trim() && !l.startsWith('#') && !l.startsWith('---') && !l.startsWith('_'))
    .slice(0, 3)
  return lines.join(' ').slice(0, 120) || '（空笔记）'
}

// 统计字数（中文按字符，英文按单词）
function countWords(content) {
  if (!content) return 0
  // 移除 markdown 标记
  const text = content
    .replace(/```[\s\S]*?```/g, '')
    .replace(/`[^`]+`/g, '')
    .replace(/[#*_~>\-]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
  return text.length
}

// 格式化文件大小
function formatSize(bytes) {
  if (bytes < 1024) return bytes + ' B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB'
  return (bytes / 1024 / 1024).toFixed(1) + ' MB'
}

// 格式化日期
function formatDate(dateStr) {
  if (!dateStr) return ''
  const date = new Date(dateStr)
  const weekdays = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
  return `${dateStr} ${weekdays[date.getDay()]}`
}

// 是否是今天
function isToday(dateStr) {
  return dateStr === new Date().toISOString().slice(0, 10)
}

// 标签类型
function getTagType(tag) {
  const typeMap = {
    '今日重点': 'danger',
    '完成事项': 'success',
    '明日计划': 'warning',
    '关键决策': 'primary',
    '重要': 'danger',
    '待办': 'warning',
    '问题': 'danger'
  }
  return typeMap[tag] || ''
}

// 切换视图
function toggleViewMode() {
  viewMode.value = viewMode.value === 'table' ? 'card' : 'table'
}

// 筛选笔记
function filterNotes() {
  let notes = [...sortedNotes.value]
  
  // 搜索
  if (searchQuery.value.trim()) {
    const query = searchQuery.value.toLowerCase()
    notes = notes.filter(note => 
      note.content?.toLowerCase().includes(query) ||
      note.tags.some(t => t.toLowerCase().includes(query))
    )
  }
  
  // 日期范围
  if (dateRange.value && dateRange.value.length === 2) {
    const [start, end] = dateRange.value
    notes = notes.filter(note => note.date >= start && note.date <= end)
  }
  
  // 排序
  switch (sortBy.value) {
    case 'date-asc':
      notes.sort((a, b) => new Date(a.date) - new Date(b.date))
      break
    case 'words-desc':
      notes.sort((a, b) => b.words - a.words)
      break
    case 'words-asc':
      notes.sort((a, b) => a.words - b.words)
      break
    default:
      notes.sort((a, b) => new Date(b.date) - new Date(a.date))
  }
  
  filteredNotes.value = notes
}

// 清除筛选
function clearFilters() {
  searchQuery.value = ''
  dateRange.value = null
  sortBy.value = 'date-desc'
  filterNotes()
}

// 渲染的 Markdown
const renderedContent = computed(() => {
  if (!currentNote.value?.content) return ''
  
  let html = marked(currentNote.value.content)
  
  // 给标题添加 id
  html = html.replace(/<h2>(.+?)<\/h2>/g, (match, title) => {
    const id = title.trim().replace(/\s+/g, '-')
    return `<h2 id="${id}">${title}</h2>`
  })
  
  return html
})

// 查看笔记
function viewNote(note) {
  currentNote.value = note
  scrollToTag.value = null
  viewDialogVisible.value = true
}

// 查看笔记并跳转到标签位置
async function viewNoteWithTag(note, tag) {
  currentNote.value = note
  scrollToTag.value = tag
  viewDialogVisible.value = true
  
  await nextTick()
  
  // 滚动到对应标题
  setTimeout(() => {
    if (previewRef.value) {
      const id = tag.replace(/\s+/g, '-')
      const element = previewRef.value.querySelector(`#${CSS.escape(id)}`)
      if (element) {
        element.scrollIntoView({ behavior: 'smooth', block: 'start' })
        element.classList.add('highlight-section')
        setTimeout(() => element.classList.remove('highlight-section'), 2000)
      }
    }
  }, 100)
}

// 编辑笔记
function editNote(note) {
  currentNote.value = note
  editContent.value = note.content || ''
  viewDialogVisible.value = false
  editDialogVisible.value = true
}

// 插入模板
function insertTemplate(type) {
  const templates = {
    task: '\n- [ ] 新任务\n',
    section: '\n## 新章节\n\n内容...\n',
    code: '\n```language\ncode here\n```\n'
  }
  editContent.value += templates[type] || ''
}

// 复制内容
async function copyContent(note) {
  if (!note?.content) return
  try {
    await navigator.clipboard.writeText(note.content)
    ElMessage.success('已复制到剪贴板')
  } catch (e) {
    ElMessage.error('复制失败')
  }
}

// 保存笔记：经插件 RPC 覆盖写 amui/notes/<date>.md，成功后同步本地正文缓存
async function saveNote() {
  if (!currentNote.value) return

  try {
    await store.saveNote(currentNote.value.date, editContent.value)
    contentMap.value[currentNote.value.date] = editContent.value
    // 重建筛选快照：filteredNotes 里的 note 对象持有旧 content，不重建的话保存后再查看仍是旧文
    filterNotes()
    editDialogVisible.value = false
    ElMessage.success('笔记已保存')
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}

// 新建（或打开当日）笔记：写入今日模板后进入编辑
async function createNewNote() {
  const today = new Date().toISOString().slice(0, 10)

  const existed = sortedNotes.value.find(n => n.date === today)
  if (existed) {
    editNote(existed)
    return
  }
  
  const content = `# ${today} 工作记录

## 今日重点

- 

## 完成事项

- 

## 明日计划

- 

## 问题与思考

- 

---
_更新时间：${new Date().toLocaleString('zh-CN')}_`
  
  try {
    await store.saveNote(today, content)
    contentMap.value[today] = content
    ElMessage.success('新建笔记成功')
    const note = sortedNotes.value.find(n => n.date === today)
    if (note) editNote(note)
  } catch (e) {
    ElMessage.error('创建失败: ' + e.message)
  }
}

// store 列表刷新时重算筛选视图（保存后 loadNotes 会触发）
watch(() => store.notesList, () => filterNotes(), { deep: true, immediate: true })
</script>

<style scoped>
/* 统计卡片 */
.stats-cards {
  margin-bottom: 16px;
}

.stat-card {
  display: flex;
  align-items: center;
  padding: 16px;
}

.stat-card :deep(.el-card__body) {
  display: flex;
  align-items: center;
  width: 100%;
  padding: 16px;
}

.stat-icon {
  width: 50px;
  height: 50px;
  border-radius: 12px;
  display: flex;
  align-items: center;
  justify-content: center;
  margin-right: 14px;
}

.stat-icon .el-icon {
  font-size: 24px;
  color: white;
}

.stat-info {
  flex: 1;
}

.stat-value {
  font-size: 24px;
  font-weight: 700;
  color: #303133;
  line-height: 1.2;
}

.stat-label {
  font-size: 13px;
  color: #909399;
  margin-top: 4px;
}

/* 主卡片 */
.main-card {
  border-radius: 12px;
}

/* 数据存放路径提示 */
.location-hint {
  font-size: 12px;
  color: #909399;
  margin-left: 10px;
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

.title {
  font-size: 18px;
  font-weight: 600;
  color: #303133;
}

.header-actions {
  display: flex;
  gap: 10px;
}

/* 筛选栏 */
.filter-bar {
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 1px solid #ebeef5;
}

.filter-left {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.search-input {
  width: 260px;
}

.date-picker {
  width: 260px;
}

.sort-select {
  width: 130px;
}

/* 日期单元格 */
.date-cell {
  display: flex;
  align-items: center;
  gap: 8px;
}

.date-icon {
  color: #909399;
}

.date-text {
  font-weight: 500;
}

/* 标签列表 */
.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.work-tag {
  cursor: pointer;
  transition: all 0.2s;
}

.work-tag.clickable:hover {
  transform: translateY(-1px);
  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
}

.more-tag {
  cursor: default;
}

.no-tags {
  color: #c0c4cc;
  font-size: 12px;
  font-style: italic;
}

/* 统计单元格 */
.stats-cell {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.stat-item {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: #909399;
}

/* 卡片视图 */
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 16px;
}

.note-card {
  cursor: pointer;
  transition: all 0.3s;
}

.note-card:hover {
  transform: translateY(-4px);
}

.note-card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.note-date {
  display: flex;
  align-items: center;
  gap: 6px;
  font-weight: 600;
  color: #303133;
}

.note-stats {
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: #909399;
}

.note-card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}

.note-card-preview {
  color: #606266;
  font-size: 13px;
  line-height: 1.6;
  margin-bottom: 12px;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.note-card-actions {
  display: flex;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid #ebeef5;
}

/* 预览对话框 */
.preview-dialog :deep(.el-dialog__header) {
  padding: 16px 20px;
  border-bottom: 1px solid #ebeef5;
}

.dialog-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
}

.dialog-title {
  font-size: 18px;
  font-weight: 600;
}

.preview-content {
  padding: 24px;
  max-height: 70vh;
  overflow-y: auto;
  line-height: 1.8;
}

.preview-content :deep(h1) {
  font-size: 26px;
  border-bottom: 2px solid #409eff;
  padding-bottom: 12px;
  margin-bottom: 20px;
}

.preview-content :deep(h2) {
  font-size: 20px;
  color: #409eff;
  margin-top: 28px;
  margin-bottom: 14px;
  padding-left: 12px;
  border-left: 4px solid #409eff;
}

.preview-content :deep(h3) {
  font-size: 17px;
  margin-top: 20px;
}

.preview-content :deep(code) {
  background: #f5f7fa;
  padding: 2px 8px;
  border-radius: 4px;
  font-family: 'Monaco', 'Menlo', monospace;
  font-size: 13px;
}

.preview-content :deep(pre) {
  background: #2d2d2d;
  color: #ccc;
  padding: 16px;
  border-radius: 8px;
  overflow-x: auto;
  margin: 16px 0;
}

.preview-content :deep(pre code) {
  background: none;
  padding: 0;
  color: inherit;
}

.preview-content :deep(ul),
.preview-content :deep(ol) {
  padding-left: 24px;
  margin: 12px 0;
}

.preview-content :deep(li) {
  margin: 6px 0;
}

.preview-content :deep(.highlight-section) {
  animation: highlight-fade 2s ease-out;
}

@keyframes highlight-fade {
  0% { background-color: #fef3cd; }
  100% { background-color: transparent; }
}

/* 编辑对话框 */
.edit-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid #ebeef5;
}

.edit-stats {
  margin-left: auto;
  display: flex;
  gap: 16px;
  font-size: 13px;
  color: #909399;
}

.edit-textarea {
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
  font-size: 14px;
  line-height: 1.6;
}

.edit-textarea :deep(textarea) {
  border-radius: 8px;
}

.dialog-footer {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
