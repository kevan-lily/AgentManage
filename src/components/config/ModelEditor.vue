<template>
  <div class="config-models">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🤖 模型配置</span>
          <el-button type="primary" @click="saveConfig" :disabled="!hasChanges">保存</el-button>
        </div>
      </template>
      
      <!-- 快速切换 -->
      <QuickModelSwitch 
        v-model:current-model="form.defaultModel"
        @change="onModelChange"
      />
      
      <!-- Provider 管理 -->
      <ProviderManager 
        v-model:default-model="form.defaultModel"
        @change="onModelChange"
      />
      
      <!-- 模型别名（简化版) -->
      <div class="aliases-section">
        <div class="section-header">
          <span class="section-icon">🏷️</span>
          <span class="section-title">模型别名</span>
          <el-button size="small" @click="showAliasManager = true">管理</el-button>
        </div>
        
        <el-table :data="aliasList" style="width: 100%" size="small">
          <el-table-column prop="alias" label="别名" width="120">
            <template #default="{ row }">
              <el-tag size="small">{{ row.alias }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="modelId" label="模型 ID">
            <template #default="{ row }">
              <code class="model-id-text">{{ row.modelId }}</code>
            </template>
          </el-table-column>
          <el-table-column label="操作" width="120" fixed="right">
            <template #default="{ row }">
              <el-button size="small" text @click="editAlias(row)">编辑</el-button>
              <el-button size="small" text type="danger" @click="deleteAlias(row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
      </div>
    </el-card>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Check, Plus } from '@element-plus/icons-vue'
import QuickModelSwitch from './QuickModelSwitch.vue'
import ProviderManager from './ProviderManager.vue'
import ModelCard from './ModelCard.vue'
import ModelEditDialog from './ModelEditDialog.vue'

const store = useOpenClawStore()

const form = ref({
  defaultModel: ''
})

const hasChanges = ref(false)
const activeProvider = ref('')
const showAliasManager = ref(false)
const aliasDialogVisible = ref(false)
const editingAlias = ref({
  alias: '',
  modelId: '',
  isNew: false
})

// 获取 providers
const providers = computed(() => store.providers || {})

// 别名列表
const aliasList = computed(() => {
  const aliases = store.modelAliases || {}
  return Object.entries(aliases).map(([modelId, data]) => ({
    modelId,
    alias: data.alias || modelId
  }))
})

// 加载数据
onMounted(() => {
  if (store.config) {
    form.value.defaultModel = store.defaultModel
    
    // 设置默认 provider
    const providerNames = Object.keys(providers.value)
    if (providerNames.length > 0) {
      activeProvider.value = providerNames[0]
    }
  }
})

// 监听配置变化
watch(() => store.config, () => {
  if (store.config) {
    form.value.defaultModel = store.defaultModel
  }
}, { deep: true })

// 标记变更
function markChanged() {
  hasChanges.value = true
}

// 模型变更
function onModelChange() {
  markChanged()
}

// 选择模型
function selectModel(modelId) {
  form.value.defaultModel = modelId
  markChanged()
}

// 编辑别名
function editAlias(row) {
  editingAlias.value = {
    alias: row.alias,
    modelId: row.modelId,
    isNew: false
  }
  aliasDialogVisible.value = true
}

// 添加别名
function addAlias() {
  editingAlias.value = {
    alias: '',
    modelId: '',
    isNew: true
  }
  aliasDialogVisible.value = true
}

// 删除别名
async function deleteAlias(row) {
  try {
    await ElMessageBox.confirm(`确定删除别名 "${row.alias}"?`, '确认', {
      type: 'warning'
    })
    
    const newAliases = { ...store.modelAliases }
    delete newAliases[row.modelId]
    
    await store.updateConfig('agents.defaults.models', newAliases)
    aliasDialogVisible.value = false
    ElMessage.success('别名已删除')
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error('删除失败: ' + e.message)
    }
  }
}

// 保存别名
async function saveAlias() {
  const newAliases = { ...store.modelAliases }
  newAliases[editingAlias.value.modelId] = { alias: editingAlias.value.alias }
  
  try {
    await store.updateConfig('agents.defaults.models', newAliases)
    aliasDialogVisible.value = false
    ElMessage.success(editingAlias.value.isNew ? '别名已添加' : '别名已更新')
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}

// 保存配置
async function saveConfig() {
  try {
    await store.updateConfig('agents.defaults.model.primary', form.value.defaultModel)
    hasChanges.value = false
    ElMessage.success('配置已保存')
  } catch (error) {
    ElMessage.error('保存失败: ' + error.message)
  }
}
</script>

<style scoped>
.config-models {
  max-width: 1200px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.header-actions {
  display: flex;
  gap: 8px;
}

.form-hint {
  font-size: 12px;
  color: #9ca3af;
  margin-top: 4px;
}

.model-list {
  margin-top: 16px;
}

.model-list-header {
  font-size: 13px;
  color: #6b7280;
  margin-bottom: 10px;
}

.model-tag {
  margin: 4px;
  cursor: pointer;
  transition: all 0.2s;
}

.model-tag:hover {
  transform: scale(1.05);
}

.aliases-section {
  margin-top: 16px;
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
}

.add-alias-btn {
  margin-top: 12px;
  width: 100%;
  border-style: dashed;
}

.model-id-text {
  font-size: 12px;
  background: #f3f4f6;
  padding: 2px 6px;
  border-radius: 4px;
}
</style>
