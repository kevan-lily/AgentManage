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
        <el-divider content-position="left">默认模型</el-divider>
        
        <el-form-item label="默认模型">
          <el-select v-model="form.defaultModel" style="width: 100%">
            <el-option 
              v-for="model in availableModels" 
              :key="model.id" 
              :label="model.label" 
              :value="model.id"
            />
          </el-select>
        </el-form-item>
        
        <el-divider content-position="left">模型别名</el-divider>
        
        <el-table :data="modelAliasList" style="width: 100%">
          <el-table-column prop="alias" label="别名" width="150" />
          <el-table-column prop="modelId" label="模型 ID" />
          <el-table-column label="操作" width="100">
            <template #default="{ row }">
              <el-button size="small" @click="editAlias(row)">编辑</el-button>
            </template>
          </el-table-column>
        </el-table>
        
        <el-divider content-position="left">Provider 配置</el-divider>
        
        <el-tabs v-model="activeProvider">
          <el-tab-pane 
            v-for="(provider, name) in providers" 
            :key="name" 
            :label="name"
            :name="name"
          >
            <el-form-item label="Base URL">
              <el-input v-model="provider.baseUrl" @change="markChanged" />
            </el-form-item>
            
            <el-form-item label="API Key">
              <el-input 
                v-model="provider.apiKey" 
                type="password" 
                show-password 
                @change="markChanged"
              />
            </el-form-item>
            
            <el-form-item label="API 类型">
              <el-select v-model="provider.api" style="width: 100%" @change="markChanged">
                <el-option label="OpenAI Completions" value="openai-completions" />
                <el-option label="Anthropic" value="anthropic" />
              </el-select>
            </el-form-item>
            
            <el-form-item label="可用模型">
              <el-tag 
                v-for="model in provider.models" 
                :key="model.id" 
                style="margin-right: 8px"
              >
                {{ model.name || model.id }}
              </el-tag>
            </el-form-item>
          </el-tab-pane>
        </el-tabs>
      </el-form>
    </el-card>
    
    <!-- 编辑别名对话框 -->
    <el-dialog v-model="aliasDialogVisible" title="编辑模型别名" width="400px">
      <el-form :model="editingAlias">
        <el-form-item label="别名">
          <el-input v-model="editingAlias.alias" />
        </el-form-item>
        <el-form-item label="模型 ID">
          <el-input v-model="editingAlias.modelId" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="aliasDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveAlias">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage } from 'element-plus'

const store = useOpenClawStore()

const form = ref({
  defaultModel: ''
})

const activeProvider = ref('')
const hasChanges = ref(false)
const aliasDialogVisible = ref(false)
const editingAlias = ref({ alias: '', modelId: '' })

// 计算属性
const providers = computed(() => store.providers)
const availableModels = computed(() => {
  const models = []
  for (const [providerName, provider] of Object.entries(store.providers)) {
    if (provider.models) {
      provider.models.forEach(m => {
        models.push({
          id: m.id,
          label: `${m.name || m.id} (${providerName})`
        })
      })
    }
  }
  return models
})

const modelAliasList = computed(() => {
  const aliases = store.modelAliases
  return Object.entries(aliases).map(([modelId, config]) => ({
    modelId,
    alias: config.alias || modelId
  }))
})

// 加载数据
onMounted(() => {
  if (store.config) {
    form.value.defaultModel = store.defaultModel
    
    // 设置默认 provider
    const providerNames = Object.keys(store.providers)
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

// 编辑别名
function editAlias(row) {
  editingAlias.value = { ...row }
  aliasDialogVisible.value = true
}

// 保存别名
async function saveAlias() {
  const newAliases = { ...store.modelAliases }
  newAliases[editingAlias.value.modelId] = { alias: editingAlias.value.alias }
  
  await store.updateConfig('agents.defaults.models', newAliases)
  aliasDialogVisible.value = false
  ElMessage.success('别名已更新')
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
</style>
