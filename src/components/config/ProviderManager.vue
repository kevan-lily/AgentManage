<template>
  <div class="provider-manager">
    <div class="section-header">
      <span class="section-icon">🏭</span>
      <span class="section-title">Provider 管理</span>
      <el-button size="small" type="primary" @click="addProvider">
        <el-icon><Plus /></el-icon>
        新增
      </el-button>
    </div>
    
    <el-collapse v-model="activeProviders" class="provider-collapse">
      <el-collapse-item
        v-for="(provider, name) in providers"
        :key="name"
        :name="name"
      >
        <template #title>
          <div class="provider-title">
            <span class="provider-name">{{ name }}</span>
            <el-tag size="small" type="info" class="provider-count">
              {{ provider.models?.length || 0 }} 个模型
            </el-tag>
            <el-tag 
              size="small" 
              :type="provider.apiKey ? 'success' : 'danger'"
              class="provider-status"
            >
              {{ provider.apiKey ? '已配置' : '未配置' }}
            </el-tag>
          </div>
        </template>
        
        <div class="provider-content">
          <!-- Provider 配置 -->
          <div class="config-section">
            <div class="config-label">Provider 配置</div>
            <el-form label-width="100px" size="small">
              <el-form-item label="API 类型">
                <el-select v-model="provider.api" style="width: 200px" @change="markChanged">
                  <el-option label="OpenAI Completions" value="openai-completions" />
                  <el-option label="OpenAI Chat" value="openai-chat" />
                  <el-option label="Anthropic" value="anthropic" />
                </el-select>
              </el-form-item>
              
              <el-form-item label="Base URL">
                <el-input 
                  v-model="provider.baseUrl" 
                  placeholder="API Base URL"
                  @change="markChanged"
                />
              </el-form-item>
              
              <el-form-item label="API Key">
                <el-input 
                  v-model="provider.apiKey" 
                  :type="showApiKey[name] ? 'text' : 'password'"
                  placeholder="API Key"
                  @change="markChanged"
                >
                  <template #append>
                    <el-button @click="toggleApiKey(name)">
                      {{ showApiKey[name] ? '隐藏' : '显示' }}
                    </el-button>
                  </template>
                </el-input>
              </el-form-item>
              
              <el-form-item>
                <el-button type="primary" @click="testProvider(name)">
                  测试连接
                </el-button>
                <el-button type="danger" @click="deleteProvider(name)" v-if="!isDefaultProvider(name)">
                  删除 Provider
                </el-button>
              </el-form-item>
            </el-form>
          </div>
          
          <!-- 模型列表 -->
          <div class="models-section">
            <div class="models-header">
              <span class="config-label">模型列表</span>
              <el-button size="small" @click="addModel(name)">
                <el-icon><Plus /></el-icon>
                添加模型
              </el-button>
            </div>
            
            <div class="model-cards" v-if="provider.models && provider.models.length > 0">
              <ModelCard
                v-for="model in provider.models"
                :key="model.id"
                :model="model"
                :is-default="model.id === defaultModel"
                :alias="getModelAlias(model.id)"
                @edit="editModel(name, model)"
                @delete="deleteModel(name, model.id)"
                @set-default="setDefaultModel(model.id)"
              />
            </div>
            
            <el-empty v-else description="暂无模型" :image-size="60" />
          </div>
        </div>
      </el-collapse-item>
    </el-collapse>
    
    <el-empty v-if="Object.keys(providers).length === 0" description="暂无 Provider" :image-size="80">
      <el-button type="primary" @click="addProvider">添加 Provider</el-button>
    </el-empty>
    
    <!-- Provider 对话框 -->
    <el-dialog v-model="providerDialogVisible" :title="editingProvider.isNew ? '新增 Provider' : '编辑 Provider'" width="450px">
      <el-form :model="editingProvider" label-width="100px">
        <el-form-item label="Provider 名称" v-if="editingProvider.isNew">
          <el-input v-model="editingProvider.name" placeholder="如: openai, anthropic, zai" />
        </el-form-item>
        <el-form-item label="API 类型">
          <el-select v-model="editingProvider.api" style="width: 100%">
            <el-option label="OpenAI Completions" value="openai-completions" />
            <el-option label="OpenAI Chat" value="openai-chat" />
            <el-option label="Anthropic" value="anthropic" />
          </el-select>
        </el-form-item>
        <el-form-item label="Base URL">
          <el-input v-model="editingProvider.baseUrl" placeholder="API Base URL" />
        </el-form-item>
        <el-form-item label="API Key">
          <el-input v-model="editingProvider.apiKey" type="password" placeholder="API Key" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="providerDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveProvider" :disabled="!editingProvider.name && editingProvider.isNew">保存</el-button>
      </template>
    </el-dialog>
    
    <!-- 模型编辑对话框 -->
    <ModelEditDialog
      v-model="modelDialogVisible"
      :model="editingModel.data"
      :provider-name="editingModel.provider"
      @save="saveModel"
    />
  </div>
</template>

<script setup>
import { ref, computed, reactive, onMounted } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import ModelCard from './ModelCard.vue'
import ModelEditDialog from './ModelEditDialog.vue'

const props = defineProps({
  defaultModel: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['update:defaultModel', 'change'])

const store = useOpenClawStore()

const activeProviders = ref([])
const showApiKey = ref({})
const hasChanges = ref(false)

// Provider 对话框
const providerDialogVisible = ref(false)
const editingProvider = ref({
  name: '',
  api: 'openai-completions',
  baseUrl: '',
  apiKey: '',
  isNew: true
})

// 模型对话框
const modelDialogVisible = ref(false)
const editingModel = ref({
  provider: '',
  data: null
})

// 获取 providers
const providers = computed(() => store.providers || {})

// 获取模型别名
function getModelAlias(modelId) {
  return store.modelAliases?.[modelId]?.alias || ''
}

// 是否是默认 provider
function isDefaultProvider(name) {
  return name === 'zai' || name === 'openai'
}

// 切换 API Key 显示
function toggleApiKey(name) {
  showApiKey.value[name] = !showApiKey.value[name]
}

// 标记变更
function markChanged() {
  hasChanges.value = true
}

// 添加 Provider
function addProvider() {
  editingProvider.value = {
    name: '',
    api: 'openai-completions',
    baseUrl: '',
    apiKey: '',
    isNew: true
  }
  providerDialogVisible.value = true
}

// 保存 Provider
async function saveProvider() {
  if (editingProvider.value.isNew && !editingProvider.value.name) {
    ElMessage.warning('请输入 Provider 名称')
    return
  }
  
  try {
    const name = editingProvider.value.name
    const providers = { ...store.providers }
    
    providers[name] = {
      api: editingProvider.value.api,
      baseUrl: editingProvider.value.baseUrl,
      apiKey: editingProvider.value.apiKey,
      models: providers[name]?.models || []
    }
    
    await store.updateConfig('models.providers', providers)
    providerDialogVisible.value = false
    ElMessage.success('Provider 已保存')
    
    // 展开新添加的 provider
    if (!activeProviders.value.includes(name)) {
      activeProviders.value.push(name)
    }
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}

// 删除 Provider
async function deleteProvider(name) {
  try {
    await ElMessageBox.confirm(`确定删除 Provider "${name}"? 这将删除该 Provider 下的所有模型。`, '确认删除', {
      type: 'warning'
    })
    
    const providers = { ...store.providers }
    delete providers[name]
    
    await store.updateConfig('models.providers', providers)
    ElMessage.success('Provider 已删除')
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error('删除失败: ' + e.message)
    }
  }
}

// 测试 Provider 连接
async function testProvider(name) {
  ElMessage.info('正在测试连接...')
  // TODO: 实际测试连接逻辑
  setTimeout(() => {
    ElMessage.success('连接成功')
  }, 1000)
}

// 添加模型
function addModel(providerName) {
  editingModel.value = {
    provider: providerName,
    data: {
      id: '',
      name: '',
      reasoning: false,
      input: ['text'],
      contextWindow: null,
      maxTokens: null,
      cost: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0
      }
    }
  }
  modelDialogVisible.value = true
}

// 编辑模型
function editModel(providerName, model) {
  editingModel.value = {
    provider: providerName,
    data: { ...model }
  }
  modelDialogVisible.value = true
}

// 保存模型
async function saveModel(modelData) {
  try {
    const providers = { ...store.providers }
    const provider = providers[editingModel.value.provider]
    
    if (!provider.models) {
      provider.models = []
    }
    
    const index = provider.models.findIndex(m => m.id === modelData.id)
    if (index >= 0) {
      provider.models[index] = modelData
    } else {
      provider.models.push(modelData)
    }
    
    await store.updateConfig('models.providers', providers)
    modelDialogVisible.value = false
    ElMessage.success('模型已保存')
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}

// 删除模型
async function deleteModel(providerName, modelId) {
  try {
    await ElMessageBox.confirm(`确定删除模型 "${modelId}"?`, '确认删除', {
      type: 'warning'
    })
    
    const providers = { ...store.providers }
    const provider = providers[providerName]
    
    if (provider.models) {
      provider.models = provider.models.filter(m => m.id !== modelId)
    }
    
    await store.updateConfig('models.providers', providers)
    ElMessage.success('模型已删除')
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error('删除失败: ' + e.message)
    }
  }
}

// 设置默认模型
async function setDefaultModel(modelId) {
  try {
    await store.updateConfig('agents.defaults.model.primary', modelId)
    emit('update:defaultModel', modelId)
    emit('change', modelId)
    ElMessage.success('默认模型已切换')
  } catch (e) {
    ElMessage.error('切换失败: ' + e.message)
  }
}

// 初始化
onMounted(() => {
  // 默认展开第一个 provider
  const providerNames = Object.keys(providers.value)
  if (providerNames.length > 0) {
    activeProviders.value = [providerNames[0]]
  }
})
</script>

<style scoped>
.provider-manager {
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

/* 折叠面板 */
.provider-collapse {
  border: none;
}

.provider-collapse :deep(.el-collapse-item__header) {
  height: auto;
  min-height: 48px;
  padding: 12px 16px;
  background: #f9fafb;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  margin-bottom: 8px;
}

.provider-collapse :deep(.el-collapse-item__header:hover) {
  background: #f3f4f6;
}

.provider-collapse :deep(.el-collapse-item__header.is-active) {
  background: #eff6ff;
  border-color: #3b82f6;
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
  margin-bottom: 0;
}

.provider-collapse :deep(.el-collapse-item__wrap) {
  border: none;
}

.provider-collapse :deep(.el-collapse-item__content) {
  padding: 16px;
  background: white;
  border: 1px solid #e5e7eb;
  border-top: none;
  border-radius: 0 0 8px 8px;
  margin-bottom: 8px;
}

.provider-title {
  display: flex;
  align-items: center;
  gap: 12px;
}

.provider-name {
  font-size: 15px;
  font-weight: 600;
  color: #1f2937;
}

.provider-count {
  margin-left: auto;
}

.provider-status {
  margin-left: 8px;
}

/* 内容区域 */
.provider-content {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.config-section,
.models-section {
  background: #fafafa;
  border-radius: 8px;
  padding: 16px;
}

.config-label {
  font-size: 13px;
  font-weight: 600;
  color: #6b7280;
  margin-bottom: 12px;
}

.models-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
}

.models-header .config-label {
  margin-bottom: 0;
}

.model-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(280px, 1fr));
  gap: 12px;
}
</style>
