<template>
  <div class="quick-switch">
    <div class="section-header">
      <span class="section-icon">⚡</span>
      <span class="section-title">快速切换</span>
      <el-button size="small" text @click="showAddDialog = true">
        <el-icon><Plus /></el-icon>
        添加
      </el-button>
    </div>
    
    <div class="model-cards" v-if="quickModels.length > 0">
      <div
        v-for="(model, index) in quickModels"
        :key="model.id"
        class="model-card"
        :class="{ 
          'is-default': model.id === currentModel,
          'dragging': dragIndex === index
        }"
        draggable="true"
        @click="selectModel(model.id)"
        @dragstart="onDragStart(index, $event)"
        @dragover.prevent="onDragOver(index)"
        @drop="onDrop(index)"
        @dragend="onDragEnd"
      >
        <div class="card-badge" v-if="model.id === currentModel">默认</div>
        <div class="card-name">{{ model.alias || model.name || model.id.split('/').pop() }}</div>
        <div class="card-id">{{ model.id }}</div>
        <el-button 
          class="card-remove" 
          size="small" 
          circle 
          @click.stop="removeModel(index)"
          v-if="quickModels.length > 1"
        >
          <el-icon><Close /></el-icon>
        </el-button>
      </div>
    </div>
    
    <el-empty v-else description="暂无常用模型，请添加" :image-size="60" />
    
    <!-- 添加模型对话框 -->
    <el-dialog v-model="showAddDialog" title="添加常用模型" width="500px">
      <el-input
        v-model="searchQuery"
        placeholder="搜索模型..."
        prefix-icon="Search"
        clearable
        style="margin-bottom: 16px"
      />
      
      <div class="model-list">
        <div
          v-for="model in filteredModels"
          :key="model.id"
          class="model-option"
          :class="{ 'is-added': isAdded(model.id) }"
          @click="toggleModel(model)"
        >
          <div class="option-info">
            <span class="option-name">{{ model.name || model.id.split('/').pop() }}</span>
            <span class="option-id">{{ model.id }}</span>
          </div>
          <el-icon v-if="isAdded(model.id)" class="option-check"><Check /></el-icon>
        </div>
      </div>
      
      <template #footer>
        <el-button @click="showAddDialog = false">完成</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage } from 'element-plus'
import { Plus, Close, Check } from '@element-plus/icons-vue'

const props = defineProps({
  currentModel: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['update:currentModel', 'change'])

const store = useOpenClawStore()

const showAddDialog = ref(false)
const searchQuery = ref('')
const quickModels = ref([])
const dragIndex = ref(-1)

// 所有可用模型
const allModels = computed(() => {
  const models = []
  const providers = store.providers || {}
  
  for (const [providerName, provider] of Object.entries(providers)) {
    if (provider.models) {
      provider.models.forEach(model => {
        models.push({
          ...model,
          provider: providerName,
          alias: store.modelAliases?.[model.id]?.alias || ''
        })
      })
    }
  }
  
  return models
})

// 过滤后的模型列表
const filteredModels = computed(() => {
  if (!searchQuery.value) return allModels.value
  
  const query = searchQuery.value.toLowerCase()
  return allModels.value.filter(model => 
    model.id.toLowerCase().includes(query) ||
    (model.name && model.name.toLowerCase().includes(query)) ||
    (model.alias && model.alias.toLowerCase().includes(query))
  )
})

// 检查模型是否已添加
function isAdded(modelId) {
  return quickModels.value.some(m => m.id === modelId)
}

// 切换模型添加状态
function toggleModel(model) {
  const index = quickModels.value.findIndex(m => m.id === model.id)
  if (index >= 0) {
    quickModels.value.splice(index, 1)
  } else {
    quickModels.value.push(model)
  }
}

// 选择模型
async function selectModel(modelId) {
  if (modelId === props.currentModel) return
  
  emit('update:currentModel', modelId)
  emit('change', modelId)
}

// 移除模型
function removeModel(index) {
  const model = quickModels.value[index]
  if (model.id === props.currentModel && quickModels.value.length > 1) {
    // 如果移除的是当前默认模型，切换到第一个
    const newIndex = index === 0 ? 1 : 0
    emit('update:currentModel', quickModels.value[newIndex].id)
  }
  quickModels.value.splice(index, 1)
  saveQuickModels()
}

// 拖拽相关
function onDragStart(index, event) {
  dragIndex.value = index
  event.dataTransfer.effectAllowed = 'move'
}

function onDragOver(index) {
  if (dragIndex.value === index) return
  
  const models = [...quickModels.value]
  const draggedModel = models[dragIndex.value]
  models.splice(dragIndex.value, 1)
  models.splice(index, 0, draggedModel)
  quickModels.value = models
  dragIndex.value = index
}

function onDrop(index) {
  saveQuickModels()
}

function onDragEnd() {
  dragIndex.value = -1
}

// 保存常用模型列表
async function saveQuickModels() {
  const modelIds = quickModels.value.map(m => m.id)
  localStorage.setItem('quickModels', JSON.stringify(modelIds))
}

// 加载常用模型列表
function loadQuickModels() {
  try {
    const saved = localStorage.getItem('quickModels')
    if (saved) {
      const modelIds = JSON.parse(saved)
      quickModels.value = modelIds
        .map(id => allModels.value.find(m => m.id === id))
        .filter(Boolean)
    }
  } catch (e) {
    console.error('Failed to load quick models:', e)
  }
  
  // 如果没有保存的模型，使用当前默认模型
  if (quickModels.value.length === 0 && props.currentModel) {
    const currentModelData = allModels.value.find(m => m.id === props.currentModel)
    if (currentModelData) {
      quickModels.value = [currentModelData]
    }
  }
  
  // 如果还是没有，添加所有模型
  if (quickModels.value.length === 0 && allModels.value.length > 0) {
    quickModels.value = allModels.value.slice(0, 4)
  }
}

// 监听对话框关闭，保存配置
watch(showAddDialog, (newVal) => {
  if (!newVal) {
    saveQuickModels()
  }
})

// 初始化
onMounted(() => {
  // 等待 store 加载完成
  watch(() => store.providers, () => {
    loadQuickModels()
  }, { immediate: true, deep: true })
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
  color: #1f2937;
  flex: 1;
}

.model-cards {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.model-card {
  position: relative;
  min-width: 120px;
  padding: 16px 20px;
  background: white;
  border: 2px solid #e5e7eb;
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.2s ease;
  text-align: center;
}

.model-card:hover {
  border-color: #3b82f6;
  transform: translateY(-2px);
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.15);
}

.model-card.is-default {
  border-color: #10b981;
  background: linear-gradient(135deg, #ecfdf5 0%, #f0fdf4 100%);
}

.model-card.dragging {
  opacity: 0.5;
  transform: scale(0.95);
}

.card-badge {
  position: absolute;
  top: -8px;
  right: -8px;
  background: #10b981;
  color: white;
  font-size: 11px;
  font-weight: 600;
  padding: 2px 8px;
  border-radius: 10px;
}

.card-name {
  font-size: 18px;
  font-weight: 700;
  color: #1f2937;
  margin-bottom: 4px;
}

.card-id {
  font-size: 11px;
  color: #9ca3af;
  font-family: 'SF Mono', Monaco, monospace;
}

.card-remove {
  position: absolute;
  top: -6px;
  left: -6px;
  width: 20px;
  height: 20px;
  background: white;
  border: 1px solid #e5e7eb;
  opacity: 0;
  transition: opacity 0.2s;
}

.model-card:hover .card-remove {
  opacity: 1;
}

.card-remove:hover {
  background: #fee2e2;
  border-color: #ef4444;
  color: #ef4444;
}

/* 对话框样式 */
.model-list {
  max-height: 400px;
  overflow-y: auto;
}

.model-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  margin-bottom: 8px;
  cursor: pointer;
  transition: all 0.2s;
}

.model-option:hover {
  background: #f9fafb;
  border-color: #3b82f6;
}

.model-option.is-added {
  background: #eff6ff;
  border-color: #3b82f6;
}

.option-info {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.option-name {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
}

.option-id {
  font-size: 12px;
  color: #9ca3af;
  font-family: 'SF Mono', Monaco, monospace;
}

.option-check {
  color: #3b82f6;
  font-size: 18px;
}

/* 响应式 */
@media (max-width: 768px) {
  .model-cards {
    flex-direction: column;
  }
  
  .model-card {
    min-width: auto;
  }
}
</style>
