<template>
  <div class="provider-manager">
    <div class="section-header">
      <span class="section-icon">🏭</span>
      <span class="section-title">Provider 管理</span>
      <el-button size="small" type="primary" @click="openAddProvider">
        <el-icon><Plus /></el-icon>
        新增
      </el-button>
    </div>

    <el-alert
      type="info"
      :closable="false"
      style="margin-bottom: 12px"
      title="API Key 只写入用户配置文件，界面上永不显示真实值；输入框留空表示保持原有密钥不变。配置使用新版 providers 字段（若原文件只有旧版 provider 字段，首次保存会自动写入新字段，服务端以新字段为准）。"
    />

    <el-collapse v-model="activeProviders" class="provider-collapse">
      <el-collapse-item v-for="(p, id) in providersRaw" :key="id" :name="id">
        <template #title>
          <div class="provider-title">
            <span class="provider-name">{{ id }}</span>
            <el-tag size="small" type="info" class="provider-count">{{ modelCount(p) }} 个自定义模型</el-tag>
            <el-tag size="small" :type="hasKey(id) ? 'success' : 'danger'" class="provider-status">
              {{ hasKey(id) ? '密钥已配置' : '未配置密钥' }}
            </el-tag>
            <el-tag v-if="isKnownProvider(id)" size="small" type="warning">SDK 已识别</el-tag>
          </div>
        </template>

        <div class="provider-content">
          <!-- 基本信息：本地编辑副本，点保存才写入（apiKey 留空 = 继承原值） -->
          <div class="config-section">
            <div class="config-label">基本信息</div>
            <el-form label-width="110px" size="small">
              <el-form-item label="显示名称">
                <el-input v-model="editForms[id].name" placeholder="如 llmproxy（留空则用 providerID）" @change="markDirty(id)" />
              </el-form-item>
              <el-form-item label="npm 包">
                <el-input v-model="editForms[id].package" placeholder="如 aisdk:@ai-sdk/openai-compatible（高级，一般留空）" @change="markDirty(id)" />
              </el-form-item>
              <el-form-item label="Base URL">
                <el-input v-model="editForms[id].baseURL" placeholder="API Base URL，如 https://api.example.com/v1" @change="markDirty(id)" />
              </el-form-item>
              <el-form-item label="API Key">
                <el-input
                  v-model="editForms[id].apiKey"
                  type="password"
                  show-password
                  :placeholder="hasKey(id) ? '已配置（sk-***），留空保持不变' : '输入 API Key（明文只进配置文件，不回显）'"
                  @change="markDirty(id)"
                />
              </el-form-item>
              <el-form-item>
                <el-button type="primary" size="small" :loading="saving" :disabled="!dirty[id]" @click="saveProviderInfo(id)">
                  保存基本信息
                </el-button>
                <span v-if="dirty[id]" class="dirty-hint">有未保存修改</span>
              </el-form-item>
            </el-form>
          </div>

          <!-- 自定义模型列表（providers.<id>.models 字典） -->
          <div class="models-section">
            <div class="models-header">
              <span class="config-label">自定义模型</span>
              <el-button size="small" @click="openAddModel(id)">
                <el-icon><Plus /></el-icon>
                添加模型
              </el-button>
            </div>

            <div class="model-cards" v-if="modelCount(p) > 0">
              <ModelCard
                v-for="(entry, mid) in p.models"
                :key="mid"
                :model="entry"
                :model-id="mid"
                :provider-id="id"
                :is-default="isDefaultModel(id, mid)"
                @edit="openEditModel(id, mid, entry)"
                @delete="removeModel(id, mid)"
                @set-default="chooseDefault(id, mid)"
              />
            </div>
            <el-empty v-else description="该 Provider 暂无自定义模型" :image-size="60" />

            <p v-if="sdkModelCount(id) > 0" class="sdk-hint">
              SDK 运行时视图：该 Provider 下还有 {{ sdkModelCount(id) }} 个模型（含内置模型与合并结果，只读，详见快速切换区）
            </p>
          </div>

          <div class="danger-section">
            <el-button size="small" type="danger" plain @click="removeProvider(id)">删除 Provider</el-button>
          </div>
        </div>
      </el-collapse-item>
    </el-collapse>

    <el-empty v-if="providerIds.length === 0" description="暂无 Provider，点击右上角新增" :image-size="80">
      <el-button type="primary" @click="openAddProvider">新增 Provider</el-button>
    </el-empty>

    <!-- 新增 Provider 对话框 -->
    <el-dialog v-model="addDialogVisible" title="新增 Provider" width="480px" :close-on-click-modal="false">
      <el-form label-width="110px">
        <el-form-item label="Provider ID" required>
          <el-input v-model="addForm.id" placeholder="如 openai / zai（字母、数字、连字符）" />
        </el-form-item>
        <el-form-item label="Base URL">
          <el-input v-model="addForm.baseURL" placeholder="API Base URL（openai-compatible 一般必填）" />
        </el-form-item>
        <el-form-item label="API Key">
          <el-input v-model="addForm.apiKey" type="password" show-password placeholder="留空则不写入密钥字段" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="addDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveAddProvider" :disabled="!addForm.id.trim()">保存</el-button>
      </template>
    </el-dialog>

    <!-- 模型编辑对话框 -->
    <ModelEditDialog
      v-model="modelDialogVisible"
      :model="editingModel.entry"
      :model-id="editingModel.modelId"
      :provider-id="editingModel.providerId"
      @save="saveModelEntry"
    />
  </div>
</template>

<script setup>
// Provider 管理组件（OpenCode 语义）：
// - 数据源：configParsed.providers（用户配置文件，可写）+ store.providerList（SDK 只读对照）
// - providers.<id>.{ name?, package?, settings: { baseURL, apiKey? }, models: { modelID: 条目 } }
// - 密钥安全：界面只见 maskSecrets 打码值；apiKey 输入留空 = 继承原值（mergeSecrets），永不回显真实密钥
// - 写路径：深拷贝 configParsed.providers → 修改 → mergeSecrets 补回密钥空值 → saveConfigField('providers', …)
import { ref, computed, watch } from 'vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus } from '@element-plus/icons-vue'
import { maskSecrets, mergeSecrets } from '../../utils/secretMask.js'
import ModelCard from './ModelCard.vue'
import ModelEditDialog from './ModelEditDialog.vue'

const store = useOpenCodeStore()

const saving = ref(false)
// 展开状态默认收起；首次加载到非空 providers 视图时自动展开第一个（见下方 watch，只做一次）
const activeProviders = ref([])

// 展示用打码副本（只读判断密钥状态，绝不参与写回）
const maskedProviders = computed(() => {
  if (!store.configParsed) return {}
  return maskSecrets({ providers: store.providersView }).providers || {}
})

// providers 统一视图（store 已做新旧字段归一化；写路径深拷贝它作为底版）
const providersRaw = computed(() => store.providersView || {})
// providerID 列表
const providerIds = computed(() => Object.keys(providersRaw.value))

// ===== 每个 provider 的本地编辑副本（基本信息四字段；apiKey 恒为输入态，空 = 不变）=====
const editForms = ref({})
// 各 provider 是否有未保存修改
const dirty = ref({})

function initForm(p) {
  const settings = p && p.settings && typeof p.settings === 'object' ? p.settings : {}
  return {
    name: (p && p.name) || '',
    package: (p && p.package) || '',
    baseURL: settings.baseURL || '',
    apiKey: ''
  }
}

// providers 视图变化时重建编辑副本：已有副本保留（未保存输入不丢），新 provider 初始化；
// 首次拿到非空视图时自动展开第一个 provider（只做一次，之后尊重用户手动收起/展开的状态）
let autoExpanded = false
watch(
  () => store.providersView,
  (providers) => {
    const next = {}
    for (const id of Object.keys(providers || {})) {
      next[id] = editForms.value[id] || initForm(providers[id])
    }
    editForms.value = next
    dirty.value = {}
    if (!autoExpanded && next && Object.keys(next).length > 0) {
      activeProviders.value = [Object.keys(next)[0]]
      autoExpanded = true
    }
  },
  { immediate: true, deep: true }
)

function markDirty(id) {
  dirty.value[id] = true
}

// ===== 展示辅助 =====

function modelCount(p) {
  return p && p.models && typeof p.models === 'object' ? Object.keys(p.models).length : 0
}

function hasKey(id) {
  const s = maskedProviders.value[id] && maskedProviders.value[id].settings
  return !!(s && s.apiKey)
}

// SDK 是否识别该 providerID（内置已知 provider）
function isKnownProvider(id) {
  return store.providerList.some((x) => x.id === id)
}

// SDK 运行时视图里该 provider 的模型数（只读对照提示）
function sdkModelCount(id) {
  return store.modelList.filter((m) => m.providerID === id).length
}

const currentModel = computed(() => store.normalizeModelField(store.configParsed ? store.configParsed.model : undefined))

function isDefaultModel(providerId, modelId) {
  const c = currentModel.value
  return !!c && c.providerID === providerId && c.model === modelId
}

async function chooseDefault(providerId, modelId) {
  try {
    await store.setDefaultModel(providerId, modelId)
    ElMessage.success(`默认模型已切换为 ${providerId}/${modelId}`)
  } catch (e) {
    ElMessage.error('切换失败：' + (e && e.message))
  }
}

// ===== 保存基本信息：深拷贝 → 覆盖表单字段 → mergeSecrets 补密钥 → 整体保存 =====

async function saveProviderInfo(id) {
  const f = editForms.value[id]
  if (!f) return
  saving.value = true
  try {
    const nextProviders = JSON.parse(JSON.stringify(providersRaw.value))
    const p = nextProviders[id] || (nextProviders[id] = {})
    if (f.name) p.name = f.name
    else delete p.name
    if (f.package) p.package = f.package
    else delete p.package
    if (!p.settings || typeof p.settings !== 'object') p.settings = {}
    if (f.baseURL) p.settings.baseURL = f.baseURL
    else delete p.settings.baseURL
    // 输入态塞回 apiKey：空串 = mergeSecrets 继承原值，非空 = 用新值（prev 用视图形态，旧字段里的密钥也能继承）
    p.settings.apiKey = f.apiKey
    const merged = mergeSecrets(nextProviders, { providers: providersRaw.value })
    await store.saveConfigField('providers', merged.providers)
    dirty.value[id] = false
    // 保存成功后重置该 provider 的编辑副本（apiKey 输入归空）：
    // 避免用户刚输入的真实密钥残留在组件状态里；watch 对「已存在的副本」不会自动重置，需显式处理
    editForms.value[id] = initForm(providersRaw.value[id])
    if (store.providersFieldIsNew) {
      ElMessage.success(`Provider ${id} 已保存`)
    } else {
      // 用户文件原本只有旧 provider 字段（deprecated）：本次保存新增了 providers 键，服务端以它为准
      ElMessage.success(`Provider ${id} 已保存（已写入新版 providers 字段；旧 provider 字段不再生效，可自行清理）`)
    }
  } catch (e) {
    ElMessage.error('保存失败：' + (e && e.message))
  } finally {
    saving.value = false
  }
}

// ===== 新增 Provider =====

const addDialogVisible = ref(false)
const addForm = ref({ id: '', baseURL: '', apiKey: '' })

function openAddProvider() {
  addForm.value = { id: '', baseURL: '', apiKey: '' }
  addDialogVisible.value = true
}

async function saveAddProvider() {
  const id = addForm.value.id.trim()
  // providerID 是配置键名，限制为安全字符集，防止写坏配置结构
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]*$/.test(id)) {
    ElMessage.warning('Provider ID 只能包含字母、数字、连字符、下划线，且以字母或数字开头')
    return
  }
  if (providersRaw.value[id]) {
    ElMessage.warning(`Provider ${id} 已存在`)
    return
  }
  saving.value = true
  try {
    const nextProviders = JSON.parse(JSON.stringify(providersRaw.value))
    const p = { settings: {} }
    if (addForm.value.baseURL) p.settings.baseURL = addForm.value.baseURL
    // apiKey 可能是空串（未填）——mergeSecrets 会把无原值的空字段删掉，不写空串进文件
    p.settings.apiKey = addForm.value.apiKey
    nextProviders[id] = p
    const merged = mergeSecrets(nextProviders, { providers: providersRaw.value })
    await store.saveConfigField('providers', merged.providers)
    addDialogVisible.value = false
    activeProviders.value = [...activeProviders.value, id]
    // 新增成功后用刷新后的数据初始化副本并清空对话框输入，密钥不残留在组件状态
    editForms.value[id] = initForm(providersRaw.value[id])
    addForm.value = { id: '', baseURL: '', apiKey: '' }
    ElMessage.success(`Provider ${id} 已新增${store.providersFieldIsNew ? '' : '（已写入新版 providers 字段）'}`)
  } catch (e) {
    ElMessage.error('新增失败：' + (e && e.message))
  } finally {
    saving.value = false
  }
}

// ===== 删除 Provider =====

async function removeProvider(id) {
  try {
    await ElMessageBox.confirm(`确定删除 Provider "${id}"？该 Provider 下的自定义模型定义将一并删除。`, '确认删除', { type: 'warning' })
  } catch {
    return
  }
  try {
    const nextProviders = JSON.parse(JSON.stringify(providersRaw.value))
    delete nextProviders[id]
    await store.saveConfigField('providers', nextProviders)
    ElMessage.success(`Provider ${id} 已删除`)
  } catch (e) {
    ElMessage.error('删除失败：' + (e && e.message))
  }
}

// ===== 模型条目编辑（providers.<id>.models 字典）=====

const modelDialogVisible = ref(false)
const editingModel = ref({ providerId: '', modelId: '', entry: null })

function openAddModel(providerId) {
  editingModel.value = { providerId, modelId: '', entry: null }
  modelDialogVisible.value = true
}

function openEditModel(providerId, modelId, entry) {
  editingModel.value = { providerId, modelId, entry }
  modelDialogVisible.value = true
}

async function saveModelEntry({ modelId, entry }) {
  const { providerId } = editingModel.value
  saving.value = true
  try {
    const nextProviders = JSON.parse(JSON.stringify(providersRaw.value))
    const p = nextProviders[providerId] || (nextProviders[providerId] = {})
    if (!p.models || typeof p.models !== 'object') p.models = {}
    p.models[modelId] = entry
    await store.saveConfigField('providers', nextProviders)
    modelDialogVisible.value = false
    ElMessage.success(`模型 ${providerId}/${modelId} 已保存`)
  } catch (e) {
    ElMessage.error('保存失败：' + (e && e.message))
  } finally {
    saving.value = false
  }
}

async function removeModel(providerId, modelId) {
  try {
    await ElMessageBox.confirm(`确定删除模型 "${providerId}/${modelId}"？`, '确认删除', { type: 'warning' })
  } catch {
    return
  }
  try {
    const nextProviders = JSON.parse(JSON.stringify(providersRaw.value))
    const p = nextProviders[providerId]
    if (p && p.models) delete p.models[modelId]
    await store.saveConfigField('providers', nextProviders)
    // 若删除的是当前默认模型，提示用户重新选择（顶层 model 不自动改写）
    const c = currentModel.value
    if (c && c.providerID === providerId && c.model === modelId) {
      ElMessage.warning('删除的是当前默认模型，请在「快速切换」区重新选择默认模型')
    }
    ElMessage.success(`模型 ${providerId}/${modelId} 已删除`)
  } catch (e) {
    ElMessage.error('删除失败：' + (e && e.message))
  }
}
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
  color: var(--el-text-color-primary);
  flex: 1;
}

.provider-collapse {
  border: none;
}

.provider-collapse :deep(.el-collapse-item__header) {
  height: auto;
  min-height: 48px;
  padding: 12px 16px;
  background: var(--el-fill-color-light);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  margin-bottom: 8px;
}

.provider-collapse :deep(.el-collapse-item__header.is-active) {
  border-bottom-left-radius: 0;
  border-bottom-right-radius: 0;
  margin-bottom: 0;
}

.provider-collapse :deep(.el-collapse-item__wrap) {
  border: none;
}

.provider-collapse :deep(.el-collapse-item__content) {
  padding: 16px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-top: none;
  border-radius: 0 0 8px 8px;
  margin-bottom: 8px;
}

.provider-title {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
}

.provider-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.provider-count {
  margin-left: auto;
}

.provider-status {
  margin-left: 8px;
}

.provider-content {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.config-section,
.models-section {
  background: var(--el-fill-color-lighter);
  border-radius: 8px;
  padding: 16px;
}

.config-label {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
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
  grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
  gap: 12px;
}

.dirty-hint {
  margin-left: 12px;
  font-size: 12px;
  color: var(--el-color-warning);
}

.sdk-hint {
  margin-top: 10px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.danger-section {
  display: flex;
  justify-content: flex-end;
}
</style>
