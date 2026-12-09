<template>
  <div class="profile-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>👤 用户画像（~/.config/opencode/user.md）</span>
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
        title="尚未加载用户画像"
        description="点击「连接并加载」读取 ~/.config/opencode/user.md 原文。该文件记录你的个人信息供 OpenCode 参考。"
        show-icon
        style="margin-bottom: 16px"
      />
      <el-alert
        v-else-if="!exists"
        type="warning"
        :closable="false"
        title="user.md 尚不存在（新建态）"
        description="可直接在下方编辑内容后保存，系统会自动创建目录与文件。"
        show-icon
        style="margin-bottom: 16px"
      />

      <el-input
        v-model="editorText"
        type="textarea"
        :rows="24"
        class="md-editor"
        placeholder="编辑用户画像（Markdown），例如：姓名、称呼、时区、偏好与备注"
        spellcheck="false"
      />

      <el-alert
        v-if="loaded"
        type="success"
        :closable="false"
        title="instructions 自动维护"
        description="保存后系统会自动把 ~/.config/opencode/user.md 加入全局配置 instructions 数组（幂等，重复保存不产生重复条目）。"
        show-icon
        style="margin-top: 16px"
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

// 「连接并加载」：读 ~/.config/opencode/user.md 原文（缺失为新建态，不报错）
const loadFile = async () => {
  try {
    const res = await store.loadIdentity('user.md')
    editorText.value = store.identityText['user.md']
    loaded.value = true
    exists.value = res.exists
    ElMessage.success(res.exists ? '用户画像加载成功' : '连接成功；user.md 尚不存在，保存后将创建')
  } catch (error) {
    ElMessage.error('加载失败: ' + error.message)
  }
}

// 保存：经插件 RPC 原子写；插件侧同时幂等维护全局配置 instructions（store 会刷新配置原文快照）
const saveFile = async () => {
  saving.value = true
  try {
    await store.saveIdentity('user.md', editorText.value)
    exists.value = true
    ElMessage.success('用户画像已保存；user.md 已加入全局配置 instructions')
  } catch (error) {
    ElMessage.error('保存失败: ' + error.message)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.profile-editor {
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
