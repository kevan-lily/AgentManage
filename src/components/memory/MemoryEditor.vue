<template>
  <div class="memory-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <div>
            <span>📚 长期记忆（OpenChamber）</span>
            <div class="memory-location">记忆库：~/.config/openchamber/memory.json（与 AI 助手共用）</div>
          </div>
          <div>
            <el-button @click="loadEntries" :loading="loading">刷新</el-button>
            <el-button type="primary" @click="openCreate">新建记忆</el-button>
          </div>
        </div>
      </template>

      <!-- 统计条 -->
      <div class="memory-stats-bar" v-if="filteredEntries.length > 0">
        <el-tag>共 {{ entries.length }} 条记忆</el-tag>
        <el-tag v-for="(count, type) in typeCounts" :key="type" size="small" :type="typeTagMap[type] ?? 'info'" class="stat-tag">
          {{ typeNameMap[type] ?? type }} {{ count }}
        </el-tag>
      </div>

      <!-- 条目卡片列表：按更新时间倒序 -->
      <div v-if="filteredEntries.length > 0" class="entry-list">
        <div v-for="entry in filteredEntries" :key="entry.memoryId || entry.title" class="entry-card">
          <div class="entry-header">
            <span class="entry-title">{{ entry.title || '（无标题）' }}</span>
            <div class="entry-badges">
              <el-tag size="small" :type="typeTagMap[entry.type] ?? 'info'">{{ typeNameMap[entry.type] ?? entry.type }}</el-tag>
              <el-tag size="small" :type="entry.scope === 'global' ? 'danger' : 'warning'" effect="plain">
                {{ scopeNameMap[entry.scope] ?? entry.scope }}
              </el-tag>
            </div>
          </div>
          <div class="entry-body">{{ entry.body }}</div>
          <div class="entry-footer">
            <span class="entry-time">{{ formatTime(entry.updatedAt) }}</span>
            <div class="entry-actions">
              <el-button text size="small" type="primary" :disabled="!entry.memoryId" @click="openEdit(entry)">编辑</el-button>
              <el-button text size="small" type="danger" :disabled="!entry.memoryId" @click="removeEntry(entry)">删除</el-button>
            </div>
          </div>
        </div>
      </div>

      <!-- 空态引导 -->
      <el-empty v-else-if="!loading" description="还没有记忆条目">
        <template #description>
          <div class="empty-guide">
            <p>AI 助手在协作中会自动沉淀三类记忆：</p>
            <p><el-tag size="small" type="primary">事实</el-tag> 客观成立的事 · <el-tag size="small" type="warning">偏好</el-tag> 你的工作习惯 · <el-tag size="small" type="success">参考</el-tag> 难找的资源</p>
            <p>也可以在这里手动维护，保存后 AI 下次会话即可读到。</p>
          </div>
        </template>
        <el-button type="primary" @click="openCreate">新建第一条记忆</el-button>
      </el-empty>

      <!-- 新建/编辑对话框 -->
      <el-dialog
        v-model="dialogVisible"
        :title="editingId ? '编辑记忆' : '新建记忆'"
        width="560px"
        destroy-on-close
      >
        <el-form label-width="72px">
          <el-form-item label="标题" required>
            <el-input v-model="form.title" placeholder="一句话说明这条记忆存的是什么" maxlength="60" show-word-limit />
          </el-form-item>
          <el-form-item label="类型">
            <el-select v-model="form.type" style="width: 100%">
              <el-option label="事实（fact）— 客观成立的事" value="fact" />
              <el-option label="偏好（preference）— 你的工作习惯" value="preference" />
              <el-option label="参考（reference）— 难以再次找到的资源" value="reference" />
            </el-select>
          </el-form-item>
          <el-form-item label="范围">
            <el-select v-model="form.scope" style="width: 100%">
              <el-option label="项目（project）— 仅当前代码库" value="project" />
              <el-option label="全局（global）— 所有项目生效" value="global" />
            </el-select>
          </el-form-item>
          <el-form-item label="正文">
            <el-input v-model="form.body" type="textarea" :rows="6" placeholder="记忆内容，建议 2000 字以内，写清楚上下文让脱离本次对话也能看懂" />
          </el-form-item>
        </el-form>
        <template #footer>
          <el-button @click="dialogVisible = false">取消</el-button>
          <el-button type="primary" @click="submitForm" :loading="saving">保存</el-button>
        </template>
      </el-dialog>
    </el-card>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { ElMessage, ElMessageBox } from 'element-plus'

// 数据源：OpenChamber 记忆文件 ~/.config/openchamber/memory.json（与 AI 助手共用的记忆库），
// 经插件 chamberMemory.list / save / delete 读写；旧 MEMORY.md 单文件模式已退役
const store = useOpenCodeStore()

const loading = ref(false)
const saving = ref(false)
const dialogVisible = ref(false)
const editingId = ref(null)
const form = ref({ title: '', body: '', type: 'fact', scope: 'project' })

// 类型与范围的中文映射（OpenChamber memory 工具语义）
const typeNameMap = { fact: '事实', preference: '偏好', reference: '参考' }
const scopeNameMap = { global: '全局', project: '项目' }
const typeTagMap = { fact: 'primary', preference: 'warning', reference: 'success' }

const entries = computed(() => store.memoryEntries)

// 按类型统计（统计条展示）
const typeCounts = computed(() => {
  const counts = {}
  for (const e of entries.value) {
    counts[e.type] = (counts[e.type] || 0) + 1
  }
  return counts
})

// 列表已是 updatedAt 倒序（插件侧保证），直接展示
const filteredEntries = computed(() => entries.value)

// 时间格式化；字段残缺（0/缺省）显示占位符
function formatTime(ms) {
  if (!ms || ms <= 0) return '—'
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}

// 加载条目列表（服务端已按更新时间倒序）
async function loadEntries() {
  loading.value = true
  try {
    await store.loadMemoryEntries()
  } catch (e) {
    ElMessage.error('加载记忆失败: ' + e.message)
  } finally {
    loading.value = false
  }
}

// 打开新建对话框（表单复位为默认值）
function openCreate() {
  editingId.value = null
  form.value = { title: '', body: '', type: 'fact', scope: 'project' }
  dialogVisible.value = true
}

// 打开编辑对话框（回填条目内容）
function openEdit(entry) {
  editingId.value = entry.memoryId
  form.value = { title: entry.title, body: entry.body, type: entry.type, scope: entry.scope }
  dialogVisible.value = true
}

// 保存（新建/更新同一入口；类型与范围由表单下拉约束）
async function submitForm() {
  if (!form.value.title.trim()) {
    ElMessage.warning('请填写记忆标题')
    return
  }
  saving.value = true
  try {
    const input = {
      title: form.value.title,
      body: form.value.body,
      type: form.value.type,
      scope: form.value.scope
    }
    if (editingId.value) input.memoryId = editingId.value
    await store.saveMemoryEntry(input)
    ElMessage.success(editingId.value ? '记忆已更新' : '记忆已保存')
    dialogVisible.value = false
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  } finally {
    saving.value = false
  }
}

// 删除（二次确认；插件侧对已消失的条目幂等成功）
async function removeEntry(entry) {
  try {
    await ElMessageBox.confirm(
      `确定删除记忆「${entry.title}」吗？删除后 AI 助手将不再读取该条内容。`,
      '删除确认',
      { confirmButtonText: '删除', cancelButtonText: '取消', type: 'warning' }
    )
  } catch {
    return
  }
  try {
    await store.deleteMemoryEntry(entry.memoryId)
    ElMessage.success('记忆已删除')
  } catch (e) {
    ElMessage.error('删除失败: ' + e.message)
  }
}

onMounted(() => {
  loadEntries()
})
</script>

<style scoped>
.memory-editor {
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

.memory-location {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.memory-stats-bar {
  display: flex;
  gap: 8px;
  margin-bottom: 12px;
}

.stat-tag {
  font-weight: normal;
}

.entry-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.entry-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  padding: 12px 16px;
  transition: box-shadow 0.2s;
}

.entry-card:hover {
  box-shadow: var(--el-box-shadow-light);
}

.entry-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 8px;
}

.entry-title {
  font-size: 14px;
  font-weight: 600;
}

.entry-badges {
  display: flex;
  gap: 6px;
}

.entry-body {
  font-size: 13px;
  color: var(--el-text-color-regular);
  white-space: pre-wrap;
  word-break: break-word;
  line-height: 1.6;
  max-height: 120px;
  overflow-y: auto;
  margin-bottom: 8px;
}

.entry-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.entry-time {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.entry-actions {
  display: flex;
  gap: 4px;
}

.empty-guide {
  line-height: 2;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}

.empty-guide p {
  margin: 0;
}
</style>
