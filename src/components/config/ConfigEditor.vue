<template>
  <div class="config-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>📋 配置管理（~/.config/opencode/opencode.json）</span>
          <div>
            <el-button :loading="store.loading" @click="loadConfig">连接并加载</el-button>
            <el-button :disabled="!store.loaded || !editorValid" @click="validateConfig">验证</el-button>
            <el-button type="primary" :disabled="!store.loaded || !editorValid || saving" :loading="saving" @click="saveConfig">保存</el-button>
          </div>
        </div>
      </template>

      <el-alert
        v-if="!store.loaded"
        type="info"
        :closable="false"
        title="尚未加载配置"
        description="点击「连接并加载」读取用户级 opencode 配置文件原文与合并后的生效配置。"
        show-icon
        style="margin-bottom: 16px"
      />
      <el-alert
        v-else-if="!store.configExists"
        type="warning"
        :closable="false"
        title="配置文件不存在（~/.config/opencode/ 下无 opencode.json / opencode.jsonc）"
        description="可直接在下方编辑内容后保存，系统会自动创建目录与文件。"
        show-icon
        style="margin-bottom: 16px"
      />

      <el-input
        v-model="editorText"
        type="textarea"
        :rows="20"
        class="json-editor"
        placeholder="此处编辑 opencode 配置原文（支持 // 注释与尾逗号）"
        spellcheck="false"
      />

      <el-alert
        v-if="store.loaded && !editorValid"
        type="error"
        :closable="false"
        title="JSON 语法错误，修正后才能保存"
        style="margin-top: 16px"
      />
      <el-alert
        v-else-if="validationErrors.length > 0"
        type="error"
        :closable="false"
        style="margin-top: 16px"
      >
        <div v-for="error in validationErrors" :key="error">
          {{ error }}
        </div>
      </el-alert>

      <!-- 合并生效配置对照（内置 GET /api/config 结果，只读） -->
      <template v-if="store.loaded && store.serverConfig">
        <el-divider content-position="left">合并生效配置（内置 /api/config 对照，只读）</el-divider>
        <div class="oc-server-config">
          <div v-for="(entry, idx) in store.serverConfig" :key="idx" class="oc-server-entry">
            <div class="oc-server-path">{{ entry.path || '(内存默认)' }}</div>
            <pre class="json-editor">{{ JSON.stringify(entry.info, null, 2) }}</pre>
          </div>
          <el-empty v-if="store.serverConfig.length === 0" description="服务未返回任何配置文档" :image-size="60" />
        </div>
      </template>
    </el-card>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useOpenCodeStore } from '@/stores/opencode.js'
import { parseJsonc } from '@/utils/jsonc.js'
import { ElMessage } from 'element-plus'

const store = useOpenCodeStore()

// 编辑区文本：加载后取 store 原文；保存成功后由 store 回填
const editorText = ref('')
const saving = ref(false)
const validationErrors = ref([])

// 编辑区本地校验（按钮可用性与错误提示条的唯一依据）：
// 必须基于编辑区文本而非磁盘原文——文件不存在或磁盘内容非法时，
// 用户在编辑区写出的合法内容也必须能保存（插件侧 parseJsonc 是最终闸门）
const editorValid = computed(() => {
  if (!editorText.value.trim()) return false
  try {
    parseJsonc(editorText.value)
    return true
  } catch {
    return false
  }
})

// store 加载完成后把原文同步进编辑区（只在原文变化时覆盖编辑区）
watch(() => store.configText, (text) => {
  editorText.value = text
}, { immediate: true })

// 「连接并加载」：内部先探活连接，再取内置合并结果与文件原文
const loadConfig = async () => {
  validationErrors.value = []
  try {
    await store.loadConfig()
    editorText.value = store.configText
    ElMessage.success(store.configExists ? '配置加载成功' : '连接成功；配置文件尚不存在，保存后将创建')
  } catch (error) {
    ElMessage.error('加载失败: ' + error.message)
  }
}

// 本地校验：JSONC 解析 + 必须是 JSON 对象（opencode.json 顶层应为对象）
const validateConfig = () => {
  validationErrors.value = []
  let parsed
  try {
    parsed = parseJsonc(editorText.value)
  } catch (error) {
    validationErrors.value.push('JSON 语法错误: ' + error.message)
    return false
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    validationErrors.value.push('配置顶层必须是 JSON 对象')
    return false
  }
  ElMessage.success('配置校验通过')
  return true
}

// 保存：本地校验通过才发起 RPC；插件侧会再次校验并原子写用户级文件
const saveConfig = async () => {
  if (!validateConfig()) return
  saving.value = true
  try {
    await store.saveConfig(editorText.value)
    editorText.value = store.configText
    ElMessage.success('配置已保存（服务会自动热加载）')
  } catch (error) {
    ElMessage.error('保存失败: ' + error.message)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.config-editor {
  max-width: 1000px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.json-editor {
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
  font-size: 13px;
}

.oc-server-path {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-bottom: 4px;
}

.oc-server-entry {
  margin-bottom: 12px;
}
</style>
