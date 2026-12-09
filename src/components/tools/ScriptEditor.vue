<template>
  <div class="command-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <div class="header-text">
            <span>⌨️ 命令模板（slash 命令）</span>
            <span class="header-hint">
              存放于 ~/.config/opencode/commands/*.md；在 OpenCode 会话里以 /命令名 调用
            </span>
          </div>
          <div class="header-actions">
            <el-button size="small" text @click="loadCommands" :loading="loading">
              <el-icon><Refresh /></el-icon>
              刷新
            </el-button>
            <el-button type="primary" size="small" @click="openCreate">
              <el-icon><Plus /></el-icon>
              新建命令
            </el-button>
          </div>
        </div>
      </template>

      <!-- 加载失败提示：连接不可用等 -->
      <el-alert
        v-if="loadError"
        :title="loadError"
        type="error"
        show-icon
        :closable="false"
        class="load-error"
      >
        <el-button size="small" @click="loadCommands">重试</el-button>
      </el-alert>

      <el-table :data="store.commandsList" v-loading="loading" empty-text="还没有命令模板">
        <el-table-column label="命令名" width="200">
          <template #default="{ row }">
            <span class="command-name">/{{ row.name }}</span>
          </template>
        </el-table-column>
        <el-table-column label="描述" min-width="220">
          <template #default="{ row }">
            <span :class="{ 'desc-empty': !row.description }">{{ row.description || '（无描述）' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="模板正文" min-width="280">
          <template #default="{ row }">
            <span class="command-template" :title="row.template">{{ row.template || '（空）' }}</span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="140" fixed="right">
          <template #default="{ row }">
            <el-button text size="small" @click="openEdit(row)">编辑</el-button>
            <el-button text size="small" type="danger" @click="confirmRemove(row)">删除</el-button>
          </template>
        </el-table-column>
      </el-table>

      <p class="usage-hint">
        命令正文里可用 $ARGUMENTS 占位用户输入；frontmatter 的 description 会展示在命令补全列表里。
      </p>
    </el-card>

    <!-- 新建/编辑对话框 -->
    <el-dialog
      v-model="dialogVisible"
      :title="editingName ? `编辑命令 /${editingName}` : '新建命令'"
      width="640px"
    >
      <el-form label-width="90px" @submit.prevent>
        <el-form-item label="命令名" required>
          <el-input
            v-model="form.name"
            :disabled="!!editingName"
            placeholder="字母、数字、下划线、连字符（如 review-helper）"
          />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="form.description" placeholder="展示在命令补全列表里的说明" />
        </el-form-item>
        <el-form-item label="模板正文">
          <el-input
            v-model="form.body"
            type="textarea"
            :rows="8"
            placeholder="发给模型的提示词模板，可用 $ARGUMENTS 占位用户输入"
            spellcheck="false"
          />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :disabled="!form.name.trim()" :loading="saving" @click="submitForm">
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
// 命令模板管理：数据走插件 RPC（configHome/commands/*.md 的 frontmatter description + 正文 template）。
// 旧「脚本工具」占位页按计划替换为真实现。
import { ref, onMounted } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Refresh, Plus } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'

const store = useOpenCodeStore()

const loading = ref(false)
const loadError = ref('')
const dialogVisible = ref(false)
const saving = ref(false)
// 编辑中的命令名（新建时为空串）；name 保存后不可改（文件名即命令名）
const editingName = ref('')
const form = ref({ name: '', description: '', body: '' })

// 加载命令列表
async function loadCommands() {
  loading.value = true
  loadError.value = ''
  try {
    await store.loadCommands()
  } catch (e) {
    loadError.value = '加载命令模板失败: ' + (e?.message || e)
  } finally {
    loading.value = false
  }
}

// 打开新建对话框
function openCreate() {
  editingName.value = ''
  form.value = { name: '', description: '', body: '' }
  dialogVisible.value = true
}

// 打开编辑对话框（回填当前值；template 即正文）
function openEdit(row) {
  editingName.value = row.name
  form.value = { name: row.name, description: row.description, body: row.template }
  dialogVisible.value = true
}

// 保存（新建或覆盖）；成功后 store 已重拉列表
async function submitForm() {
  saving.value = true
  try {
    await store.saveCommand(form.value.name.trim(), form.value.description, form.value.body)
    dialogVisible.value = false
    ElMessage.success(editingName.value ? '命令已更新' : '命令已创建')
  } catch (e) {
    // name 白名单外等插件侧拒绝会把错误透出
    ElMessage.error('保存失败: ' + (e?.message || e))
  } finally {
    saving.value = false
  }
}

// 删除命令（幂等）
async function confirmRemove(row) {
  try {
    await ElMessageBox.confirm(`删除命令 /${row.name}？`, '删除确认', {
      type: 'warning',
      confirmButtonText: '删除',
      cancelButtonText: '取消'
    })
    await store.removeCommand(row.name)
    ElMessage.success('命令已删除')
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error('删除失败: ' + (e?.message || e))
    }
  }
}

onMounted(() => {
  loadCommands()
})
</script>

<style scoped>
.command-editor {
  height: 100%;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.header-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-weight: 600;
}

.header-hint {
  font-size: 12px;
  font-weight: 400;
  color: #9ca3af;
}

.header-actions {
  display: flex;
  gap: 8px;
  flex-shrink: 0;
}

.load-error {
  margin-bottom: 16px;
}

.command-name {
  font-family: 'SF Mono', Monaco, monospace;
  font-weight: 600;
  color: #3b82f6;
}

.desc-empty {
  color: #c0c4cc;
}

.command-template {
  font-family: 'SF Mono', Monaco, monospace;
  font-size: 12px;
  color: #6b7280;
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.usage-hint {
  font-size: 12px;
  color: #9ca3af;
  margin: 12px 0 0;
}
</style>
