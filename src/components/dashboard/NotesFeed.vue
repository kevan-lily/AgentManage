<template>
  <el-card class="notes-feed-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">📔</span>
          <span class="header-title">工作日记</span>
        </div>
        <el-button text size="small" @click="refresh" :loading="loading">
          <el-icon><Refresh /></el-icon>
        </el-button>
      </div>
    </template>

    <div class="notes-list" v-if="recentNotes.length > 0">
      <div
        v-for="note in recentNotes"
        :key="note.date"
        class="note-row"
        :title="'查看 ' + note.date + ' 日记'"
        @click="openNote(note)"
      >
        <span class="note-date">{{ note.date }}</span>
        <span class="note-title">{{ note.title }}</span>
        <el-icon class="note-open"><View /></el-icon>
      </div>
    </div>
    <!-- 空态区分「加载失败」与「确实没有」，错误信息亮出来便于诊断 -->
    <div class="empty-hint is-error" v-else-if="loadError">加载失败：{{ loadError }}</div>
    <div class="empty-hint" v-else-if="!loading">还没有工作日记</div>
    <div class="empty-hint" v-else>加载中…</div>

    <!-- 日记全文对话框 -->
    <el-dialog v-model="dialogVisible" :title="activeNote?.title || '工作日记'" width="640px" append-to-body>
      <div class="note-body" v-loading="noteLoading">{{ activeText }}</div>
    </el-dialog>
  </el-card>
</template>

<script setup>
// 工作日记流：notes.list → [{date, title}]（output 顶层数组，按 date 倒序取最近 5 条）；
// 点击 → notes.read({date}) 全文对话框（正文 pre-wrap 展示，markdown 源码可读）
import { computed, onMounted, ref } from 'vue'
import { Refresh, View } from '@element-plus/icons-vue'
import { getAmuiRpc } from '../../api/client.js'

const loading = ref(false)
const loadError = ref('')
const notes = ref([])
const dialogVisible = ref(false)
const noteLoading = ref(false)
const activeNote = ref(null)
const activeText = ref('')

// 最近 5 条（date 倒序）
const recentNotes = computed(() => {
  return [...notes.value].sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5)
})

async function refresh() {
  loading.value = true
  loadError.value = ''
  try {
    const rpc = await getAmuiRpc()
    const r = await rpc.notesList()
    notes.value = Array.isArray(r) ? r : r?.dates || []
  } catch (err) {
    console.error('加载日记列表失败:', err)
    loadError.value = err?.message ?? String(err)
    notes.value = []
  } finally {
    loading.value = false
  }
}

async function openNote(note) {
  activeNote.value = note
  activeText.value = ''
  dialogVisible.value = true
  noteLoading.value = true
  try {
    const rpc = await getAmuiRpc()
    const r = await rpc.notesRead(note.date)
    activeText.value = r?.text ?? r?.content ?? ''
  } catch (err) {
    console.error('读取日记失败:', err)
    activeText.value = '> 读取失败：' + (err?.message ?? err)
  } finally {
    noteLoading.value = false
  }
}

onMounted(() => {
  refresh()
})

defineExpose({ refresh })
</script>

<style scoped>
.notes-feed-card {
  border-radius: 12px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header-icon {
  font-size: 16px;
}

.header-title {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
}

.notes-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.note-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s;
}

.note-row:hover {
  background: #f8fafc;
}

.note-date {
  font-size: 12px;
  color: #2563eb;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  flex-shrink: 0;
}

.note-title {
  flex: 0 1 auto;
  min-width: 0;
  font-size: 12px;
  color: #475569;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.note-open {
  margin-left: auto;
  color: #94a3b8;
  font-size: 14px;
  opacity: 0;
  transition: opacity 0.15s;
}

.note-row:hover .note-open {
  opacity: 1;
}

.empty-hint {
  padding: 18px 0;
  text-align: center;
  font-size: 12px;
  color: #94a3b8;
}

.empty-hint.is-error {
  color: #dc2626;
}

.note-body {
  min-height: 120px;
  max-height: 60vh;
  overflow: auto;
  font-size: 13px;
  color: #334155;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
