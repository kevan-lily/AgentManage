<template>
  <div class="directory-config">
    <el-card>
      <template #header>
        <div class="card-header">
          <div class="header-title">
            <span class="header-name">目录配置</span>
            <span class="config-path" :title="configPath">配置文件：{{ configPath }}</span>
          </div>
          <div class="header-actions">
            <el-button :loading="loading" @click="reload">刷新</el-button>
            <el-button type="primary" :loading="saving" :disabled="!loaded" @click="save">保存</el-button>
          </div>
        </div>
      </template>

      <el-alert
        v-if="loadError"
        type="error"
        :closable="false"
        show-icon
        :title="'读取目录配置失败：' + loadError"
        description="如果插件刚更新，请先重启 opencode server 再点刷新。"
        style="margin-bottom: 16px"
      />

      <div v-if="loaded" class="dir-list" v-loading="loading">
        <div
          v-for="item in items"
          :key="item.key"
          class="dir-row"
          :class="{ 'is-readonly': !item.editable }"
        >
          <div class="dir-title-line">
            <span class="dir-label">{{ item.label }}</span>
            <el-tag v-if="!item.editable" size="small" type="info">只读</el-tag>
            <el-tag v-else-if="item.exists" size="small" type="success">存在</el-tag>
            <el-tag v-else size="small" type="warning">不存在</el-tag>
          </div>
          <div class="dir-usage">{{ item.usage }}</div>

          <div v-if="item.editable" class="dir-editor">
            <el-input
              v-model="form[item.key]"
              size="small"
              clearable
              :placeholder="'留空使用默认：' + item.defaultPath"
              @keyup.enter="save"
            />
            <el-button size="small" @click="resetItem(item)">恢复默认</el-button>
          </div>
          <div v-else class="dir-readonly-path">{{ item.path }}</div>

          <div class="dir-meta">
            <span>当前生效：{{ shorten(item.path) }}</span>
            <span v-if="item.editable" class="dir-default">默认：{{ shorten(item.defaultPath) }}</span>
          </div>
        </div>
      </div>

      <el-empty v-else-if="!loading && !loadError" description="暂无目录配置" :image-size="60" />

      <div class="dir-foot">
        保存后插件立即按新路径读取，无需重启。输入框留空表示恢复默认路径，路径支持以 ~/ 开头；
        全局配置目录与记忆文件是插件自身数据位置，只读展示。
      </div>
    </el-card>
  </div>
</template>

<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { useOpenCodeStore } from '@/stores/opencode.js'

const store = useOpenCodeStore()

// 可编辑的 4 个目录键（与插件 directories.write 入参一致）
const EDITABLE_KEYS = ['api', 'projectDoc', 'apollo', 'project']

const loading = ref(false)
const saving = ref(false)
const loadError = ref('')
// 表单值：可编辑项的输入框内容；空串表示恢复默认（不落盘该键）
const form = reactive({ api: '', projectDoc: '', apollo: '', project: '' })

const items = computed(() => store.directories?.items || [])
const configPath = computed(() => store.directories?.configPath || '~/.config/opencode/amui/directories.json')
const loaded = computed(() => Boolean(store.directories))

// 把当前生效路径填回输入框
function fillForm() {
  for (const key of EDITABLE_KEYS) {
    const item = store.directoryItem(key)
    form[key] = item?.path || ''
  }
}

// 路径缩写：home 前缀替换为 ~（由插件返回的 home 决定）
function shorten(path) {
  return store.abbreviateHome(path)
}

async function reload() {
  loading.value = true
  loadError.value = ''
  try {
    await store.loadDirectories()
    fillForm()
  } catch (err) {
    loadError.value = err?.message ?? String(err)
  } finally {
    loading.value = false
  }
}

// 恢复默认：清空输入框，保存时该键不落盘，读取回退默认路径
function resetItem(item) {
  form[item.key] = ''
}

async function save() {
  if (saving.value) return
  saving.value = true
  try {
    await store.saveDirectories({
      api: (form.api || '').trim(),
      projectDoc: (form.projectDoc || '').trim(),
      apollo: (form.apollo || '').trim(),
      project: (form.project || '').trim()
    })
    ElMessage.success('已保存，立即生效')
    await store.loadDirectories()
    fillForm()
    // 刷新文档树缓存：回到首页或工作台时按新路径展示（失败不阻塞本页保存提示）
    store.loadDocs().catch(() => {})
  } catch (err) {
    ElMessage.error(err?.message ?? String(err))
  } finally {
    saving.value = false
  }
}

onMounted(reload)
</script>

<style scoped>
.directory-config {
  max-width: 1000px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}

.header-title {
  display: flex;
  align-items: baseline;
  gap: 12px;
  flex-wrap: wrap;
}

.header-name {
  font-size: 15px;
  font-weight: 600;
}

.config-path {
  font-size: 12px;
  color: var(--am-text-muted);
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
}

.dir-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.dir-row {
  border: 1px solid var(--am-border-soft);
  border-radius: 8px;
  padding: 12px 14px;
  background: var(--am-bg-card);
}

.dir-row.is-readonly {
  background: var(--am-bg-soft);
}

.dir-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
}

.dir-label {
  font-size: 14px;
  font-weight: 600;
}

.dir-usage {
  margin-top: 4px;
  font-size: 12px;
  color: var(--am-text-secondary);
  line-height: 1.5;
}

.dir-editor {
  display: flex;
  gap: 8px;
  margin-top: 10px;
}

.dir-editor .el-input {
  flex: 1;
}

.dir-readonly-path {
  margin-top: 10px;
  font-size: 13px;
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
  word-break: break-all;
}

.dir-meta {
  display: flex;
  gap: 16px;
  flex-wrap: wrap;
  margin-top: 8px;
  font-size: 12px;
  color: var(--am-text-muted);
}

.dir-default {
  color: var(--am-text-muted);
}

.dir-foot {
  margin-top: 16px;
  font-size: 12px;
  color: var(--am-text-muted);
  line-height: 1.6;
}
</style>
