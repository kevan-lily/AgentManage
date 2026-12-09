<template>
  <div class="quick-switch">
    <div class="section-header">
      <span class="section-icon">⚡</span>
      <span class="section-title">快速切换默认模型</span>
      <span class="current-hint" v-if="currentLabel">当前默认：{{ currentLabel }}</span>
      <el-button size="small" text @click="showAddDialog = true">
        <el-icon><Plus /></el-icon>
        添加
      </el-button>
    </div>

    <el-alert
      v-if="!store.modelListLoaded"
      type="info"
      :closable="false"
      style="margin-bottom: 12px"
      title="模型候选来自 OpenCode 服务的运行时模型列表，点击页面顶部「刷新」加载。"
    />

    <div class="model-cards" v-if="quickModels.length > 0">
      <div
        v-for="(model, index) in quickModels"
        :key="model.key"
        class="model-card"
        :class="{
          'is-default': isCurrent(model),
          'dragging': dragIndex === index
        }"
        draggable="true"
        @click="selectModel(model)"
        @dragstart="onDragStart(index, $event)"
        @dragover.prevent="onDragOver(index)"
        @drop="saveQuickModels"
        @dragend="dragIndex = -1"
      >
        <!-- current 可能为 null（用户文件无顶层 model 字段，schema 允许）：判空由 isCurrent 统一处理 -->
        <div class="card-badge" v-if="isCurrent(model)">默认</div>
        <div class="card-name">{{ model.name || model.modelID }}</div>
        <div class="card-id">{{ model.providerID }}/{{ model.modelID }}</div>
        <el-button
          class="card-remove"
          size="small"
          circle
          @click.stop="removeQuickModel(index)"
          v-if="quickModels.length > 1"
        >
          <el-icon><Close /></el-icon>
        </el-button>
      </div>
    </div>

    <el-empty v-else description="暂无常用模型，点击「添加」从服务模型列表选择" :image-size="60" />

    <!-- 添加常用模型对话框：候选 = SDK model.list（运行时合并视图，只读） -->
    <el-dialog v-model="showAddDialog" title="添加常用模型" width="520px">
      <el-input v-model="searchQuery" placeholder="按模型 ID 或名称搜索…" clearable style="margin-bottom: 16px" />

      <div class="model-list">
        <div
          v-for="model in filteredModels"
          :key="model.key"
          class="model-option"
          :class="{ 'is-added': isAdded(model.key) }"
          @click="toggleModel(model)"
        >
          <div class="option-info">
            <span class="option-name">{{ model.name || model.modelID }}</span>
            <span class="option-id">{{ model.providerID }}/{{ model.modelID }}</span>
          </div>
          <el-icon v-if="isAdded(model.key)" class="option-check"><Check /></el-icon>
        </div>
        <el-empty v-if="filteredModels.length === 0" description="无匹配模型（请先刷新加载模型列表）" :image-size="50" />
      </div>

      <template #footer>
        <el-button @click="showAddDialog = false">完成</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
// 快速切换默认模型（OpenCode 语义）：
// - 候选 = client.model.list（服务运行时模型列表，含内置与用户自定义，只读）
// - 切换 = 写用户配置文件顶层 model 字段（store.setDefaultModel；形态跟随原值：字符串或对象）
// - 常用列表存 localStorage（纯界面偏好，键 quickModels，值为 "providerID/modelID" 数组，支持拖拽排序）
import { ref, computed, watch } from 'vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { ElMessage } from 'element-plus'
import { Plus, Close, Check } from '@element-plus/icons-vue'

const store = useOpenCodeStore()

const showAddDialog = ref(false)
const searchQuery = ref('')
const quickModels = ref([]) // [{ key, providerID, modelID, name }]
const dragIndex = ref(-1)

// 当前默认模型（顶层 model 字段归一化：{ providerID, model } 或 null——无 model 字段时为 null）
const current = computed(() => store.normalizeModelField(store.configParsed ? store.configParsed.model : undefined))

// 该候选是否为当前默认模型；current 为 null（未配置默认模型）时没有任何卡片命中
function isCurrent(model) {
  return !!current.value && model.providerID === current.value.providerID && model.modelID === current.value.model
}

const currentLabel = computed(() => (current.value ? `${current.value.providerID}/${current.value.model}` : ''))

// SDK 模型列表 → 候选条目（key = providerID/modelID 唯一标识）
const allModels = computed(() =>
  store.modelList.map((m) => ({
    key: `${m.providerID}/${m.modelID}`,
    providerID: m.providerID,
    modelID: m.modelID,
    name: m.name
  }))
)

// 添加对话框里按关键字过滤
const filteredModels = computed(() => {
  const q = searchQuery.value.trim().toLowerCase()
  if (!q) return allModels.value
  return allModels.value.filter(
    (m) => m.key.toLowerCase().includes(q) || (m.name && m.name.toLowerCase().includes(q))
  )
})

function isAdded(key) {
  return quickModels.value.some((m) => m.key === key)
}

function toggleModel(model) {
  const i = quickModels.value.findIndex((m) => m.key === model.key)
  if (i >= 0) quickModels.value.splice(i, 1)
  else quickModels.value.push({ ...model })
}

// 切换默认模型：写顶层 model 字段（复用 store 写路径），成功后提示
async function selectModel(model) {
  if (current.value && model.providerID === current.value.providerID && model.modelID === current.value.model) return
  try {
    await store.setDefaultModel(model.providerID, model.modelID)
    ElMessage.success(`默认模型已切换为 ${model.providerID}/${model.modelID}`)
  } catch (e) {
    ElMessage.error('切换失败：' + (e && e.message))
  }
}

function removeQuickModel(index) {
  quickModels.value.splice(index, 1)
  saveQuickModels()
}

// 拖拽排序
function onDragStart(index, event) {
  dragIndex.value = index
  event.dataTransfer.effectAllowed = 'move'
}

function onDragOver(index) {
  if (dragIndex.value === index || dragIndex.value < 0) return
  const models = [...quickModels.value]
  const dragged = models[dragIndex.value]
  models.splice(dragIndex.value, 1)
  models.splice(index, 0, dragged)
  quickModels.value = models
  dragIndex.value = index
}

function saveQuickModels() {
  localStorage.setItem('quickModels', JSON.stringify(quickModels.value.map((m) => m.key)))
}

// 常用列表恢复：localStorage 里有存档就用它；否则取当前默认模型；再否则取列表前 4 个
function loadQuickModels() {
  let keys = []
  try {
    const saved = localStorage.getItem('quickModels')
    if (saved) keys = JSON.parse(saved) || []
  } catch (e) {
    console.warn('常用模型存档解析失败，忽略：', e)
  }
  const found = keys.map((k) => allModels.value.find((m) => m.key === k)).filter(Boolean)
  if (found.length > 0) {
    quickModels.value = found
    return
  }
  if (current.value) {
    const c = allModels.value.find((m) => m.providerID === current.value.providerID && m.modelID === current.value.model)
    if (c) {
      quickModels.value = [c]
      return
    }
  }
  quickModels.value = allModels.value.slice(0, 4)
}

// 模型列表或默认模型变化时重建常用列表（保持常用卡片信息最新）
watch([allModels, current], () => loadQuickModels(), { immediate: true })

// 添加对话框关闭时存档
watch(showAddDialog, (open) => {
  if (!open) saveQuickModels()
})
</script>

<style scoped>
.quick-switch {
  margin-bottom: 20px;
}

.section-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 12px;
}

.section-icon {
  font-size: 18px;
}

.section-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  flex: 1;
}

.current-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-right: 8px;
}

.model-cards {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.model-card {
  position: relative;
  min-width: 130px;
  padding: 14px 18px;
  background: var(--el-bg-color);
  border: 2px solid var(--el-border-color-lighter);
  border-radius: 12px;
  cursor: pointer;
  transition: border-color 0.2s ease, transform 0.2s ease, box-shadow 0.2s ease;
  text-align: center;
}

.model-card:hover {
  border-color: var(--el-color-primary-light-5);
  transform: translateY(-2px);
  box-shadow: var(--el-box-shadow-light);
}

.model-card.is-default {
  border-color: var(--el-color-success);
  background: var(--el-color-success-light-9);
}

.model-card.dragging {
  opacity: 0.5;
  transform: scale(0.95);
}

.card-badge {
  position: absolute;
  top: -8px;
  right: -8px;
  background: var(--el-color-success);
  color: #fff;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 10px;
}

.card-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  margin-bottom: 4px;
}

.card-id {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  font-family: var(--el-font-family, monospace);
}

.card-remove {
  position: absolute;
  top: -8px;
  left: -8px;
}

.model-list {
  max-height: 320px;
  overflow-y: auto;
}

.model-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-radius: 6px;
  cursor: pointer;
}

.model-option:hover {
  background: var(--el-fill-color-light);
}

.model-option.is-added {
  opacity: 0.55;
}

.option-info {
  display: flex;
  flex-direction: column;
}

.option-name {
  font-size: 13px;
  color: var(--el-text-color-primary);
}

.option-id {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  font-family: var(--el-font-family, monospace);
}

.option-check {
  color: var(--el-color-success);
}
</style>
