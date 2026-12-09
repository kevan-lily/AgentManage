<template>
  <div class="agents-md-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>📝 全局指令（~/.config/opencode/AGENTS.md）</span>
          <div>
            <el-button @click="loadFile">连接并加载</el-button>
            <el-button type="primary" :disabled="!editorText.trim() || saving" :loading="saving" @click="saveFile">保存</el-button>
          </div>
        </div>
      </template>

      <el-alert
        v-if="!loaded"
        type="info"
        :closable="false"
        title="尚未加载全局指令"
        description="点击「连接并加载」读取 ~/.config/opencode/AGENTS.md 原文。该文件对所有 OpenCode 会话生效。"
        show-icon
        style="margin-bottom: 16px"
      />
      <el-alert
        v-else-if="!exists"
        type="warning"
        :closable="false"
        title="AGENTS.md 尚不存在（新建态）"
        description="可直接在下方编辑内容后保存，系统会自动创建目录与文件。"
        show-icon
        style="margin-bottom: 16px"
      />

      <el-input
        v-model="editorText"
        type="textarea"
        :rows="24"
        class="md-editor"
        placeholder="编辑全局指令（Markdown），例如：回复使用简体中文；修改前先说明计划"
        spellcheck="false"
      />
    </el-card>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useOpenCodeStore } from '@/stores/opencode.js'
import { ElMessage } from 'element-plus'

const store = useOpenCodeStore()

// 编辑区文本：加载后取 store 原文；保存成功后由 store 回填
const editorText = ref('')
const loaded = ref(false)
const exists = ref(false)
const saving = ref(false)

// 「连接并加载」：读 ~/.config/opencode/AGENTS.md 原文（缺失为新建态，不报错）
const loadFile = async () => {
  try {
    const res = await store.loadIdentity('AGENTS.md')
    editorText.value = store.identityText['AGENTS.md']
    loaded.value = true
    exists.value = res.exists
    ElMessage.success(res.exists ? '全局指令加载成功' : '连接成功；AGENTS.md 尚不存在，保存后将创建')
  } catch (error) {
    ElMessage.error('加载失败: ' + error.message)
  }
}

// 保存：经插件 RPC 原子写（白名单校验在插件侧，路径穿越会被拒绝）
const saveFile = async () => {
  saving.value = true
  try {
    await store.saveIdentity('AGENTS.md', editorText.value)
    exists.value = true
    ElMessage.success('全局指令已保存')
  } catch (error) {
    ElMessage.error('保存失败: ' + error.message)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.agents-md-editor {
  max-width: 1000px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.md-editor {
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
  font-size: 13px;
}
</style>
