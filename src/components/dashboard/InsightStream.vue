<template>
  <el-card class="insight-stream-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">💡</span>
        <span class="header-title">Agent 思维片段</span>
        <el-tag v-if="activeTag" size="small" closable class="filter-tag" @close="clearTagFilter">
          标签过滤：{{ activeTag }}
        </el-tag>
        <el-button size="small" type="primary" plain class="record-btn" @click="openCreateDialog">
          手动记录
        </el-button>
      </div>
    </template>
    <!-- 加载失败提示（未连接服务时不炸页） -->
    <div v-if="loadError" class="empty-hint">思维片段加载失败：无法连接 OpenCode 服务</div>
    <!-- 空态：小高度提示行，不占大块空间 -->
    <div v-else-if="filteredEntries.length === 0" class="empty-hint">
      {{ hasEntries ? '该标签下暂无片段' : 'AI 工作中发现的重点会自动记录在这里' }}
    </div>
    <!-- 片段列表（插件侧已按 updatedAt 倒序）；点条目查看原文全文 -->
    <div v-else class="entry-list">
      <div class="entry-item" v-for="e in filteredEntries" :key="e.id || e.title" @click="openView(e)">
        <div class="entry-head">
          <span class="entry-title">{{ e.title || '（无标题）' }}</span>
          <span class="entry-meta">
            <span class="entry-source" v-if="e.source">{{ e.source }}</span>
            <span class="entry-time">{{ formatTime(e.updatedAt) }}</span>
            <el-icon class="entry-delete" v-if="e.id" @click.stop="removeEntry(e)"><Delete /></el-icon>
          </span>
        </div>
        <div class="entry-tags" v-if="e.tags && e.tags.length > 0">
          <el-tag
            v-for="tag in e.tags"
            :key="tag"
            size="small"
            class="entry-tag"
            :class="{ active: tag === activeTag }"
            @click.stop="toggleTagFilter(tag)"
          >
            {{ tag }}
          </el-tag>
        </div>
        <div class="entry-body" v-if="e.body">{{ e.body }}</div>
        <div class="entry-expand-hint" v-if="e.body && isClamped(e.body)">点击查看原文</div>
      </div>
    </div>
    <!-- 查看原文对话框：完整正文不截断 -->
    <el-dialog v-model="viewVisible" :title="viewEntry?.title || '思维片段'" width="560px" append-to-body>
      <div class="view-meta" v-if="viewEntry">
        <el-tag v-for="tag in viewEntry.tags || []" :key="tag" size="small" class="view-tag">{{ tag }}</el-tag>
        <span class="view-time">{{ viewEntry.source ? viewEntry.source + ' · ' : '' }}{{ formatTime(viewEntry.updatedAt) }}</span>
      </div>
      <div class="view-body" v-if="viewEntry?.body">{{ viewEntry.body }}</div>
      <div v-else class="empty-hint">这条片段没有正文内容</div>
    </el-dialog>
    <!-- 手动记录对话框：标题 / 标签（逗号分隔）/ 内容 -->
    <el-dialog v-model="dialogVisible" title="手动记录思维片段" width="480px" append-to-body>
      <el-form label-position="top">
        <el-form-item label="标题" required>
          <el-input v-model="form.title" placeholder="一句话概括这个发现" maxlength="80" />
        </el-form-item>
        <el-form-item label="标签（逗号分隔，单个不超过 24 字，最多 8 个）">
          <el-input v-model="form.tagsText" placeholder="例如：踩坑, 环境事实" />
        </el-form-item>
        <el-form-item label="内容">
          <el-input v-model="form.body" type="textarea" :rows="4" placeholder="详细记录（可留空）" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submitCreate">保存</el-button>
      </template>
    </el-dialog>
  </el-card>
</template>
<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
const store = useOpenCodeStore()
const loadError = ref(false)
const saving = ref(false)
// 当前过滤标签（null = 不过滤）；点击条目标签切换，点右上角关闭按钮清除
const activeTag = ref(null)
// 过滤后的条目（插件已倒序，这里只做标签过滤）
const filteredEntries = computed(() => {
  if (!activeTag.value) return store.insightEntries
  return store.insightEntries.filter(e => (e.tags || []).includes(activeTag.value))
})
// 是否存在任何片段（区分「该标签下暂无」与「完全没有数据」两种空态文案）
const hasEntries = computed(() => store.insightEntries.length > 0)
function toggleTagFilter(tag) {
  activeTag.value = activeTag.value === tag ? null : tag
}
function clearTagFilter() {
  activeTag.value = null
}
// 加载（供父组件自动刷新调用；失败置错误态不炸页）
async function loadData() {
  try {
    await store.loadInsightEntries()
    loadError.value = false
  } catch {
    loadError.value = true
  }
}
onMounted(() => {
  loadData()
})
// 手动记录表单
const dialogVisible = ref(false)
const form = ref({ title: '', tagsText: '', body: '' })
function openCreateDialog() {
  form.value = { title: '', tagsText: '', body: '' }
  dialogVisible.value = true
}
async function submitCreate() {
  const title = form.value.title.trim()
  if (!title) {
    ElMessage.warning('标题不能为空')
    return
  }
  // 标签按中英文逗号拆分，去掉空白项；服务层校验单标签长度与数量上限
  const tags = form.value.tagsText.split(/[，,]/).map(t => t.trim()).filter(Boolean)
  saving.value = true
  try {
    await store.saveInsightEntry({ title, tags, body: form.value.body, source: 'manual' })
    dialogVisible.value = false
    ElMessage.success('已记录')
  } catch (err) {
    ElMessage.error(err?.message || '保存失败')
  } finally {
    saving.value = false
  }
}
// 删除（agent 记录也可删；空 id 条目为残缺数据不提供删除）
async function removeEntry(entry) {
  try {
    await ElMessageBox.confirm(`确定删除「${entry.title}」？`, '删除思维片段', { type: 'warning' })
  } catch {
    return
  }
  try {
    await store.deleteInsightEntry(entry.id)
    ElMessage.success('已删除')
  } catch (err) {
    ElMessage.error(err?.message || '删除失败')
  }
}
// 查看原文：点条目弹出完整正文（卡片列表正文 3 行截断，原文在这里看全）
const viewVisible = ref(false)
const viewEntry = ref(null)
function openView(entry) {
  viewEntry.value = entry
  viewVisible.value = true
}
// 粗略估算正文是否超 3 行（约每行 40 字符 × 3 行 = 120 字符阈值），用于显示「点击查看原文」提示
function isClamped(body) {
  return typeof body === 'string' && body.length > 120
}
// 相对时间：今天显示 时:分，昨天前缀「昨天」，更早显示 月-日 时:分
function formatTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfYesterday = startOfToday - 24 * 3600 * 1000
  if (ts >= startOfToday) return hm
  if (ts >= startOfYesterday) return `昨天 ${hm}`
  const md = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${md} ${hm}`
}
defineExpose({ loadData })
</script>
<style scoped>
.insight-stream-card {
  width: 100%;
}
.card-header {
  display: flex;
  align-items: center;
  gap: 10px;
}
.header-icon {
  font-size: 18px;
}
.header-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
  flex: 1;
}
.filter-tag {
  margin-right: 4px;
}
.entry-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  max-height: 320px;
  overflow-y: auto;
}
.entry-item {
  padding: 10px 14px;
  background: #f9fafb;
  border: 1px solid #f3f4f6;
  border-radius: 8px;
  transition: background 0.2s;
}
.entry-item:hover {
  background: #f3f4f6;
}
.entry-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.entry-title {
  flex: 1;
  font-size: 13px;
  font-weight: 600;
  color: #374151;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.entry-source {
  font-size: 11px;
  color: #8b5cf6;
  background: rgba(139, 92, 246, 0.08);
  padding: 2px 8px;
  border-radius: 10px;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry-time {
  font-size: 11px;
  color: #9ca3af;
  font-family: 'SF Mono', monospace;
}
.entry-delete {
  color: #c0c4cc;
  cursor: pointer;
  font-size: 14px;
}
.entry-delete:hover {
  color: #ef4444;
}
.entry-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
}
.entry-tag {
  cursor: pointer;
}
.entry-tag.active {
  font-weight: 700;
}
.entry-expand-hint {
  margin-top: 4px;
  font-size: 11px;
  color: #8b5cf6;
}
.view-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 12px;
}
.view-tag {
  cursor: default;
}
.view-time {
  font-size: 12px;
  color: #9ca3af;
  font-family: 'SF Mono', monospace;
}
.view-body {
  font-size: 13px;
  color: #374151;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 60vh;
  overflow-y: auto;
}
.entry-body {
  margin-top: 6px;
  font-size: 12px;
  color: #6b7280;
  line-height: 1.6;
  /* 最多 3 行，超出省略 */
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.empty-hint {
  font-size: 13px;
  color: #9ca3af;
  text-align: center;
  padding: 14px 0;
}
/* 滚动条样式 */
.entry-list::-webkit-scrollbar {
  width: 4px;
}
.entry-list::-webkit-scrollbar-track {
  background: transparent;
}
.entry-list::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.1);
  border-radius: 2px;
}
</style>
