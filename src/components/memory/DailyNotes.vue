<template>
  <div class="daily-notes">
    <!-- 紧凑统计条：一行四组数字+标签（去掉大图标渐变卡，风格对齐 BriefingCard stats-row） -->
    <div class="stats-row">
      <div class="stat">
        <span class="stat-num">{{ sortedNotes.length }}</span>
        <span class="stat-label">总笔记数</span>
      </div>
      <div class="stat">
        <span class="stat-num" :class="{ success: todayLogged }">{{ todayLogged ? '✓' : '—' }}</span>
        <span class="stat-label">今日已记</span>
      </div>
      <div class="stat">
        <span class="stat-num">{{ thisMonthCount }}</span>
        <span class="stat-label">本月笔记</span>
      </div>
      <div class="stat">
        <span class="stat-num">{{ recentDaysCount }}</span>
        <span class="stat-label">近7天</span>
      </div>
    </div>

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
        <el-table :data="filteredNotes" :row-class-name="rowClass" style="width: 100%" stripe>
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
              <!-- 正文已拉取：显示标签；未拉取：显示待加载占位 -->
              <div v-if="row.loaded" class="tag-list">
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
              <el-tag v-else size="small" type="info" class="pending-tag">待加载</el-tag>
            </template>
          </el-table-column>
          
          <el-table-column label="统计" width="150">
            <template #default="{ row }">
              <div v-if="row.loaded" class="stats-cell">
                <span class="stat-item">
                  <el-icon><Document /></el-icon>
                  {{ row.words }} 字
                </span>
                <span class="stat-item">
                  <el-icon><Tickets /></el-icon>
                  {{ row.lines }} 行
                </span>
              </div>
              <span v-else class="pending-hint">—</span>
            </template>
          </el-table-column>
          
          <el-table-column prop="size" label="大小" width="90">
            <template #default="{ row }">
              <el-tag v-if="row.loaded" size="small" type="info">{{ row.size }}</el-tag>
              <span v-else class="pending-hint">—</span>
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
                <template v-if="note.loaded">
                  <span>{{ note.words }} 字</span>
                  <span>{{ note.size }}</span>
                </template>
                <span v-else class="pending-hint">待加载</span>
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
            <!-- 正文已拉取显示预览；未拉取显示待加载提示 -->
            <div v-if="note.loaded" class="note-card-preview">{{ note.preview }}</div>
            <div v-else class="note-card-preview pending">正文待加载，点击查看</div>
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

      <!-- 加载更多：正文分页拉取，每页 PAGE_SIZE 篇 -->
      <div v-if="sortedNotes.length > 0" class="load-more">
        <el-button v-if="hasMore" :loading="loadingMore" @click="loadMore">
          加载更多（已加载 {{ loadedCount }} / {{ sortedNotes.length }} 篇）
        </el-button>
        <span v-else-if="sortedNotes.length > PAGE_SIZE" class="load-more-done">
          已加载全部 {{ sortedNotes.length }} 篇正文
        </span>
      </div>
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
      <!-- 正文未拉取时单篇现拉现显，loading 态由 noteLoadingDate 驱动 -->
      <div 
        ref="previewRef" 
        class="preview-content" 
        v-html="renderedContent" 
        v-loading="isNoteLoading"
        element-loading-text="正文加载中..."
      />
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
  CopyDocument, Tickets, Check,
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

// 首屏加载中标记（只拉清单 + 第一页正文）
const loading = ref(false)

// 分页懒加载：正文按页拉取，避免日记积累后首屏并行读全部导致卡顿
const PAGE_SIZE = 14
// 清单顺序中「正文窗口」已推进到的篇数（前 N 篇已尝试拉取）
const loadedCount = ref(0)
// 加载更多进行中
const loadingMore = ref(false)
// 详情弹窗单篇正文加载中的日期
const noteLoadingDate = ref(null)

// 笔记正文缓存：date → content（首屏只拉第一页，其余按页/按需补充，保存后按篇更新）
const contentMap = ref({})

// 计算所有笔记：列表来自插件 notes.list（只有 date/title），
// 正文从 contentMap 补充统计字段；未拉正文的行 loaded=false，只展示日期+标题
const sortedNotes = computed(() => {
  const notes = (store.notesList || []).map(({ date, title }) => {
    const loaded = contentMap.value[date] !== undefined
    const content = loaded ? contentMap.value[date] : ''
    return {
      date,
      title,
      loaded,
      tags: loaded ? extractTags(content) : [],
      preview: loaded ? getPreview(content) : '',
      size: loaded ? formatSize(content.length) : '—',
      words: loaded ? countWords(content) : 0,
      lines: loaded ? content.split('\n').length : 0,
      content
    }
  })
  return notes
})

// 是否还有未拉正文的篇目（决定「加载更多」按钮显隐）
const hasMore = computed(() => loadedCount.value < (store.notesList || []).length)

// 详情弹窗当前笔记正文是否加载中（v-loading 驱动）
const isNoteLoading = computed(() =>
  !!currentNote.value && noteLoadingDate.value === currentNote.value.date
)

// 列表视图未拉正文行降透明度（与已加载行视觉区分）
function rowClass({ row }) {
  return row.loaded ? '' : 'row-unloaded'
}

// 首屏加载：只拉清单，再拉第一页正文（PAGE_SIZE 篇），不再并行读全部
async function loadAll() {
  loading.value = true
  try {
    await store.loadNotes()
    // 关键：初始加载后必须重建筛选快照——filteredNotes 是 ref 非 computed，
    // 不调这里列表永远为空（此前页面打开始终显示「没有匹配的笔记」的根因）
    filterNotes()
    await loadMore()
  } catch (e) {
    ElMessage.error('笔记加载失败: ' + e.message)
  } finally {
    loading.value = false
  }
}

// 加载更多：按清单顺序拉下一页正文（每页 PAGE_SIZE 篇），追加进 contentMap
async function loadMore() {
  if (loadingMore.value) return
  const list = store.notesList || []
  const batch = list.slice(loadedCount.value, loadedCount.value + PAGE_SIZE)
  if (batch.length === 0) return
  loadingMore.value = true
  try {
    const results = await Promise.allSettled(
      batch.map(({ date }) => store.readNote(date))
    )
    const patch = {}
    batch.forEach(({ date }, i) => {
      const r = results[i]
      if (r.status === 'fulfilled' && r.value.exists) patch[date] = r.value.text
    })
    contentMap.value = { ...contentMap.value, ...patch }
    loadedCount.value += batch.length
    filterNotes()
  } catch (e) {
    ElMessage.error('笔记正文加载失败: ' + e.message)
  } finally {
    loadingMore.value = false
  }
}

// 详情/编辑按需拉单篇正文：正文未拉取时现拉现显（弹窗 loading 态）
async function ensureNoteLoaded(note) {
  if (!note || note.loaded || noteLoadingDate.value) return
  noteLoadingDate.value = note.date
  try {
    const r = await store.readNote(note.date)
    const text = r.exists ? r.text : ''
    contentMap.value = { ...contentMap.value, [note.date]: text }
    // 重建筛选快照：filteredNotes 里的对象持有旧字段，正文必须进新快照
    filterNotes()
    // 弹窗持有的 currentNote 是旧快照对象，替换成含正文的新快照对象
    if (currentNote.value?.date === note.date) {
      currentNote.value = filteredNotes.value.find(n => n.date === note.date) || currentNote.value
    }
  } catch (e) {
    ElMessage.error('笔记正文加载失败: ' + e.message)
  } finally {
    noteLoadingDate.value = null
  }
}

onMounted(loadAll)

// 是否有筛选条件
const hasFilters = computed(() => {
  return searchQuery.value.trim() || (dateRange.value && dateRange.value.length === 2)
})

// 筛选后的笔记（本地过滤 + 排序；数据已在插件侧按日期倒序）
const filteredNotes = ref([])

// 今日是否已记（清单即可判断，不依赖正文）
const todayLogged = computed(() => 
  sortedNotes.value.some(n => isToday(n.date))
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
  // 兜底用 primary：el-tag 的 type 拒绝空串，空串会触发校验警告洪水（dev 下拖慢页面进入）
  return typeMap[tag] || 'primary'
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

// 查看笔记：正文未拉取时单篇现拉现显
function viewNote(note) {
  currentNote.value = note
  scrollToTag.value = null
  viewDialogVisible.value = true
  if (!note.loaded) ensureNoteLoaded(note)
}

// 查看笔记并跳转到标签位置：正文未拉取时同样现拉现显
async function viewNoteWithTag(note, tag) {
  currentNote.value = note
  scrollToTag.value = tag
  viewDialogVisible.value = true
  
  if (!note.loaded) {
    await ensureNoteLoaded(note)
  }
  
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

// 编辑笔记：正文未拉取时先单篇拉取再填编辑框，防止空正文误保存
async function editNote(note) {
  currentNote.value = note
  viewDialogVisible.value = false
  editDialogVisible.value = true
  if (!note.loaded) {
    await ensureNoteLoaded(note)
  }
  editContent.value = currentNote.value?.content || ''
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

// 复制内容：正文未拉取时先单篇拉取再复制
async function copyContent(note) {
  if (!note) return
  try {
    if (!note.loaded) {
      await ensureNoteLoaded(note)
    }
    const content = note.loaded ? note.content : currentNote.value?.content
    if (!content) {
      ElMessage.warning('该笔记暂无内容可复制')
      return
    }
    await navigator.clipboard.writeText(content)
    ElMessage.success('已复制到剪贴板')
  } catch (e) {
    ElMessage.error('复制失败')
  }
}

// 保存笔记：经插件 RPC 覆盖写 amui/notes/<date>.md，成功后同步本地正文缓存
async function saveNote() {
  if (!currentNote.value) return
  // 正文仍在按需加载中时禁止保存，防止空内容覆盖原文
  if (noteLoadingDate.value === currentNote.value.date) {
    ElMessage.warning('正文仍在加载中，请稍候再保存')
    return
  }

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
/* 紧凑统计条：一行四组数字+标签（风格对齐 BriefingCard stats-row） */
.stats-row {
  display: flex;
  flex-wrap: wrap;
  gap: 28px;
  padding: 12px 16px;
  margin-bottom: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
}

.stat {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 72px;
}

.stat-num {
  font-size: 22px;
  font-weight: 700;
  color: #1f2937;
  font-family: 'SF Mono', Monaco, monospace;
  line-height: 1.2;
}

.stat-num.success {
  color: #16a34a;
}

.stat-label {
  font-size: 12px;
  color: #9ca3af;
  margin-top: 2px;
}

/* 主卡片 */
.main-card {
  border-radius: 12px;
}

/* 数据存放路径提示 */
.location-hint {
  font-size: 12px;
  color: var(--am-text-muted);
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
  color: var(--am-text);
}

.header-actions {
  display: flex;
  gap: 10px;
}

/* 筛选栏 */
.filter-bar {
  margin-bottom: 20px;
  padding-bottom: 16px;
  border-bottom: 1px solid var(--am-border-soft);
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
  color: var(--am-text-muted);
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
  box-shadow: 0 2px 8px var(--am-shadow); /* 白天 0.1 统一为常规阴影 0.08（映射表 rgba(0,0,0,0.0x)→--am-shadow），夜间加深 */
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
  color: var(--am-text-muted);
}

/* 卡片视图 */
.card-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 16px;
}

/* 加载更多区 */
.load-more {
  display: flex;
  justify-content: center;
  padding: 16px 0 4px;
}

.load-more-done {
  font-size: 12px;
  color: #c0c4cc;
}

/* 待加载占位与未拉正文行的视觉区分 */
.pending-hint {
  color: #c0c4cc;
  font-size: 12px;
}

.pending-tag {
  opacity: 0.7;
}

/* 未拉正文行整体降透明度（列表视图） */
:deep(.row-unloaded) {
  opacity: 0.55;
}

:deep(.row-unloaded:hover) {
  opacity: 0.85;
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
  color: var(--am-text);
}

.note-stats {
  display: flex;
  gap: 12px;
  font-size: 12px;
  color: var(--am-text-muted);
}

.note-card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}

.note-card-preview {
  color: var(--am-text-secondary);
  font-size: 13px;
  line-height: 1.6;
  margin-bottom: 12px;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 未拉正文卡片的待加载提示 */
.note-card-preview.pending {
  color: #c0c4cc;
  font-style: italic;
}

.note-card-actions {
  display: flex;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--am-border-soft);
}

/* 预览对话框 */
.preview-dialog :deep(.el-dialog__header) {
  padding: 16px 20px;
  border-bottom: 1px solid var(--am-border-soft);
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
  background: var(--am-bg-hover); /* 白天 #f5f7fa 与原值一致，夜间随主题切换 */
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
  border-bottom: 1px solid var(--am-border-soft);
}

.edit-stats {
  margin-left: auto;
  display: flex;
  gap: 16px;
  font-size: 13px;
  color: var(--am-text-muted);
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

/* 夜间模式：锚点高亮闪烁动画改用琥珀半透明底，避免夜间亮黄块刺眼
   （html.dark 由 src/utils/theme.js 驱动；白天 highlight-fade 原值不变） */
html.dark .preview-content :deep(.highlight-section) {
  animation-name: highlight-fade-dark;
}

@keyframes highlight-fade-dark {
  0% { background-color: rgba(245, 158, 11, 0.2); }
  100% { background-color: transparent; }
}
</style>
