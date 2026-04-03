<template>
  <div class="config-models">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🤖 模型配置</span>
          <el-button type="primary" @click="saveConfig" :disabled="!hasChanges">保存</el-button>
        </div>
      </template>
      
      <el-form :model="form" label-width="120px">
        <!-- 默认模型选择 -->
        <el-divider content-position="left">默认模型</el-divider>
        
        <el-form-item label="主模型">
          <el-select v-model="form.defaultModel" style="width: 100%" @change="markChanged">
            <el-option-group
              v-for="(provider, providerName) in providers"
              :key="providerName"
              :label="providerName"
            >
              <el-option 
                v-for="model in provider.models" 
                :key="model.id" 
                :label="model.name || model.id" 
                :value="model.id"
              />
            </el-option-group>
          </el-select>
          <div class="form-hint">当前: {{ form.defaultModel || '未设置' }}</div>
        </el-form-item>
        
        <!-- 模型提供商 -->
        <el-divider content-position="left">模型提供商</el-divider>
        
        <el-tabs v-model="activeProvider" type="border-card">
          <el-tab-pane
            v-for="(provider, providerName) in providers"
            :key="providerName"
            :label="providerName"
            :name="providerName"
          >
            <el-descriptions :column="1" border>
              <el-descriptions-item label="API 类型">{{ provider.api || 'openai' }}</el-descriptions-item>
              <el-descriptions-item label="Base URL">{{ provider.baseURL || '默认' }}</el-descriptions-item>
            </el-descriptions>
            
            <div class="model-list">
              <div class="model-list-header">
                <span>可用模型 ({{ provider.models?.length || 0 }})</span>
              </div>
              <el-tag 
                v-for="model in provider.models" 
                :key="model.id"
                :type="model.id === form.defaultModel ? 'success' : 'info'"
                class="model-tag"
                @click="selectModel(model.id)"
              >
                {{ model.name || model.id }}
                <el-icon v-if="model.id === form.defaultModel"><Check /></el-icon>
              </el-tag>
            </div>
          </el-tab-pane>
        </el-tabs>
        
        <!-- 模型别名 -->
        <el-divider content-position="left">模型别名</el-divider>
        
        <div class="aliases-section">
          <el-table :data="aliasList" style="width: 100%">
            <el-table-column prop="alias" label="别名" width="150" />
            <el-table-column prop="modelId" label="模型 ID" />
            <el-table-column label="操作" width="120">
              <template #default="{ row }">
                <el-button size="small" text @click="editAlias(row)">编辑</el-button>
                <el-button size="small" text type="danger" @click="deleteAlias(row)">删除</el-button>
              </template>
            </el-table-column>
          </el-table>
          
          <el-button class="add-alias-btn" @click="addAlias">
            <el-icon><Plus /></el-icon>
            添加别名
          </el-button>
        </div>
      </el-form>
    </el-card>
    
    <!-- 编辑别名对话框 -->
    <el-dialog v-model="aliasDialogVisible" :title="editingAlias.isNew ? '添加别名' : '编辑别名'" width="400px">
      <el-form :model="editingAlias" label-width="80px">
        <el-form-item label="别名">
          <el-input v-model="editingAlias.alias" placeholder="如: G5, G46" />
        </el-form-item>
        <el-form-item label="模型 ID">
          <el-select v-model="editingAlias.modelId" style="width: 100%" filterable>
            <el-option-group
              v-for="(provider, providerName) in providers"
              :key="providerName"
              :label="providerName"
            >
              <el-option 
                v-for="model in provider.models" 
                :key="model.id" 
                :label="model.name || model.id" 
                :value="model.id"
              />
            </el-option-group>
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="aliasDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveAlias" :disabled="!editingAlias.alias || !editingAlias.modelId">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Check, Plus } from '@element-plus/icons-vue'

const store = useOpenClawStore()

const form = ref({
  defaultModel: ''
})

const hasChanges = ref(false)
const activeProvider = ref('')
const aliasDialogVisible = ref(false)
const editingAlias = ref({
  alias: '',
  modelId: '',
  isNew: false
})

// 获取 providers
const providers = computed(() => store.providers)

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

.add-alias-btn {
  margin-top: 12px;
  width: 100%;
  border-style: dashed;
}
</style>
