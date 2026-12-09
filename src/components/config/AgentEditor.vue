<template>
  <div class="agent-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🤖 Agent 配置</span>
          <div class="header-actions">
            <el-button @click="refreshAll" :loading="loading">刷新</el-button>
            <el-button type="primary" @click="showCreateDialog">新建 Agent</el-button>
          </div>
        </div>
      </template>

      <el-empty v-if="!opencodeStore.agentsLoaded && !opencodeStore.agentFilesLoaded" description="连接 OpenCode 服务后加载 Agent 列表">
        <el-button type="primary" :loading="loading" @click="refreshAll">加载</el-button>
      </el-empty>

      <div v-else class="layout">
        <!-- 左列表：内置 agent（client.agent.list）+ 文件 agent（agents.list.files），内置项标「内置」不可删 -->
        <div class="left-list">
          <el-table
            :data="agentRows"
            highlight-current-row
            @current-change="onSelectAgent"
            empty-text="暂无 Agent"
            style="width: 100%"
          >
            <el-table-column prop="id" label="Agent" min-width="130">
              <template #default="{ row }">
                <span>{{ row.id }}</span>
                <el-tag v-if="row.hidden" size="small" type="info" style="margin-left: 6px">隐藏</el-tag>
              </template>
            </el-table-column>
            <el-table-column prop="mode" label="模式" width="90" />
            <el-table-column label="来源" width="90">
              <template #default="{ row }">
                <!-- 不在文件列表中的即内置 agent：定义由服务端提供，不可编辑/删除 -->
                <el-tag v-if="!row.isFile" size="small" type="warning">内置</el-tag>
                <el-tag v-else size="small" type="success">文件</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="70" align="center">
              <template #default="{ row }">
                <el-button
                  v-if="row.isFile"
                  size="small"
                  text
                  type="danger"
                  @click.stop="confirmRemoveAgent(row)"
                >删除</el-button>
              </template>
            </el-table-column>
          </el-table>
          <p class="list-hint">内置 Agent 由服务端提供；文件 Agent 存放于 ~/.config/opencode/agents/（兼容 agent/ 旧目录名）</p>
        </div>

        <!-- 右侧：内置只读对照 / 文件 agent 编辑器 -->
        <div class="right-editor">
          <el-empty v-if="!selected" description="左侧选择一个 Agent 查看" :image-size="70" />

          <!-- 内置 agent：只读展示（定义在服务端，编辑请用配置 agents.<id> 覆写，本页不做） -->
          <template v-else-if="!selected.isFile">
            <el-descriptions :column="2" border :title="`内置 Agent：${selected.id}`">
              <el-descriptions-item label="名称">{{ selected.name }}</el-descriptions-item>
              <el-descriptions-item label="模式">{{ selected.mode }}</el-descriptions-item>
              <el-descriptions-item label="描述" :span="2">{{ selected.description || '（无描述）' }}</el-descriptions-item>
            </el-descriptions>
            <el-alert
              type="info"
              :closable="false"
              style="margin-top: 12px"
              title="内置 Agent 的定义由服务端提供，不可编辑或删除；其生效权限如下。"
            />
            <div class="perm-section">
              <PermissionRulesTable :rules="selected.permissions || []" readonly />
            </div>
          </template>

          <!-- 文件 agent：结构化 frontmatter 编辑 + permissions 表格 + 正文 -->
          <template v-else>
            <div class="editor-head">
              <span class="editor-title">编辑文件 Agent：{{ selected.id }}</span>
              <el-tag size="small" type="info">{{ selected.path }}</el-tag>
            </div>

            <el-alert
              v-if="fileParseFailed"
              type="warning"
              :closable="false"
              style="margin: 12px 0"
              title="该文件的 frontmatter 含不受支持的结构（多行块标量/嵌套对象），对应字段已在下方禁用编辑以防覆盖丢失；如需修改请直接编辑原文（正文区外的字段保持原样写回）。"
            />

            <el-form label-width="100px" style="margin-top: 12px">
              <el-form-item label="mode">
                <el-select v-model="editForm.mode" :disabled="editUnsupported('mode')" style="width: 220px">
                  <el-option label="all（主对话与子任务）" value="all" />
                  <el-option label="primary（仅主对话）" value="primary" />
                  <el-option label="subagent（仅子任务）" value="subagent" />
                </el-select>
              </el-form-item>
              <el-form-item label="description">
                <el-input
                  v-model="editForm.description"
                  type="textarea"
                  :rows="2"
                  :disabled="editUnsupported('description')"
                  placeholder="用途描述（供大模型选择该 agent 时参考）"
                />
              </el-form-item>
              <el-form-item label="model">
                <el-input v-model="editForm.model" :disabled="editUnsupported('model')" placeholder="如 llmproxy/auto（留空用默认模型）" style="width: 320px" />
              </el-form-item>
              <el-form-item label="permissions">
                <div v-if="editUnsupported('permissions')" class="muted">
                  该文件的 permissions 字段格式不受支持（如嵌套对象），保持原文写回，不在表格中编辑。
                </div>
                <div v-else style="width: 100%">
                  <PermissionRulesTable ref="editRulesTable" :rules="editForm.permissions || []" />
                </div>
              </el-form-item>
              <el-form-item label="正文（提示词）">
                <el-input v-model="editForm.body" type="textarea" :rows="12" placeholder="agent 的系统提示词（Markdown）" />
              </el-form-item>
            </el-form>

            <div class="editor-actions">
              <el-button type="primary" :loading="saving" @click="saveAgentFile">保存 Agent</el-button>
              <el-button @click="reloadSelected">放弃修改</el-button>
              <span class="hint">保存写入 agents/目录下同名 .md 文件，服务端热加载后生效</span>
            </div>
          </template>
        </div>
      </div>
    </el-card>

    <!-- 新建 agent 对话框 -->
    <el-dialog v-model="createDialogVisible" title="新建 Agent" width="480px">
      <el-form label-width="100px">
        <el-form-item label="Agent 名称" required>
          <el-input v-model="createForm.name" placeholder="如 reviewer-test（字母、数字、下划线、连字符）" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="createForm.description" type="textarea" :rows="2" placeholder="用途描述" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createDialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="creating" @click="createAgent">创建</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
// Agent 配置页：左列表 = 内置 agent（client.agent.list 的运行时视图）+ 文件 agent（agents.list.files）；
// 内置项标「内置」不可删，文件 agent 在右侧结构化编辑（mode/description/model/permissions/正文），
// 保存经插件 agents.write 整文件写回（新文件落 agents/ 目录，旧 agent/ 目录文件原位写回）。
// permissions 表格编辑的是 agent 定义文件 frontmatter 的 permissions 数组
// （Permission.Ruleset 形状，实测 openapi Config.AgentEncoded 支持，见 task-7-report）。
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { AGENT_NAME_RE, parseAgentFile, serializeAgentFile, newAgentTemplate } from '../../utils/agentfile.js'
import PermissionRulesTable from '../tools/PermissionRulesTable.vue'

const opencodeStore = useOpenCodeStore()

const loading = ref(false)
const saving = ref(false)
const creating = ref(false)

// 当前选中 agent：{ id, isFile, path?, permissions?, name?, mode?, description? }
const selected = ref(null)

// 文件 agent 的编辑表单状态（parseAgentFile 的结构化结果）
const editForm = ref({ mode: '', description: '', model: '', permissions: [], body: '', extraRaw: '', unsupportedKeys: [] })
const editRulesTable = ref(null)
// 原文快照（保存时与解析结果一起序列化，extraRaw 保真写回）
const originalText = ref('')

// 文件 agent 名集合（判定内置/文件来源）
const fileNames = computed(() => new Set(opencodeStore.agentFiles.map((f) => f.name)))

// 本会话内已删除的文件 agent 名：删除后立即从列表剔除。
// 服务端热加载有延迟，删除后 builtinAgents 短暂仍含该 agent，若不剔除会被
// 误标成「内置」（isFile 翻转误导）；手动刷新时清空，重新对齐服务端真实状态。
const removedNames = ref([])

// 左列表行：内置运行时视图为主（client.agent.list 含文件 agent），文件列表兜底补充。
// 补充条件是「运行时视图里没有该 name」（而非文件集合自检——那恒真，是死代码），
// 覆盖两个场景：builtinAgents 加载失败/为空时文件 agent 仍可见；新建文件后
// 服务端尚未热加载时，新 agent 立即出现在列表并可进入编辑器。
const agentRows = computed(() => {
  const rows = opencodeStore.builtinAgents
    .filter((a) => !removedNames.value.includes(a.id))
    .map((a) => ({
      id: a.id,
      name: a.name,
      mode: a.mode,
      hidden: a.hidden,
      description: a.description,
      permissions: a.permissions || [],
      isFile: fileNames.value.has(a.id),
      path: (opencodeStore.agentFiles.find((f) => f.name === a.id) || {}).path
    }))
  for (const f of opencodeStore.agentFiles) {
    if (removedNames.value.includes(f.name)) continue
    if (rows.some((r) => r.id === f.name)) continue
    rows.push({ id: f.name, name: f.name, mode: '-', hidden: false, description: '', permissions: [], isFile: true, path: f.path })
  }
  return rows
})

// 结构化字段是否被禁编辑（unsupportedKeys：多行块标量/嵌套对象等降级 raw 的键）
function editUnsupported(key) {
  return editForm.value.unsupportedKeys.includes(key)
}

// 刷新：内置列表 + 文件列表（编辑中的选中项重读原文）；清空本会话删除标记，重新对齐真实状态
async function refreshAll() {
  loading.value = true
  removedNames.value = []
  try {
    await Promise.all([opencodeStore.loadBuiltinAgents(), opencodeStore.loadAgentFiles()])
    if (selected.value) {
      const stillThere = agentRows.value.find((r) => r.id === selected.value.id)
      if (stillThere) await loadIntoEditor(stillThere)
      else selected.value = null
    }
  } catch (e) {
    ElMessage.error('加载失败: ' + e.message)
  } finally {
    loading.value = false
  }
}

// 选中切换：文件 agent 读文件进编辑器；内置 agent 直接用运行时数据展示
async function onSelectAgent(row) {
  if (!row) {
    selected.value = null
    return
  }
  if (!row.isFile) {
    selected.value = row
    return
  }
  await loadIntoEditor(row)
}

// 读文件 agent 原文并解析进编辑表单
async function loadIntoEditor(row) {
  try {
    const res = await opencodeStore.readAgentFile(row.id)
    if (!res.exists) {
      ElMessage.warning(`文件 ${row.id}.md 不存在（可能已被删除）`)
      await opencodeStore.loadAgentFiles()
      selected.value = null
      return
    }
    const parsed = parseAgentFile(res.text)
    selected.value = row
    originalText.value = res.text
    editForm.value = {
      mode: parsed.mode || '',
      description: parsed.description || '',
      model: parsed.model || '',
      // permissions 形状不受支持时为 null：表格区显示「保持原文」提示
      permissions: parsed.permissions === null ? null : parsed.permissions || [],
      body: parsed.body,
      extraRaw: parsed.extraRaw,
      unsupportedKeys: parsed.unsupportedKeys || []
    }
  } catch (e) {
    ElMessage.error('读取 Agent 文件失败: ' + e.message)
  }
}

// 放弃修改：重读原文
function reloadSelected() {
  if (selected.value) loadIntoEditor(selected.value)
}

// 保存文件 agent：编辑表单 + 原文 extraRaw 重新序列化整文件写回
async function saveAgentFile() {
  if (!selected.value) return
  // permissions 表格校验取值（不被支持时跳过表格、原 raw 保真写回）
  let permissions = editForm.value.permissions
  if (Array.isArray(permissions) && editRulesTable.value) {
    const check = editRulesTable.value.confirmRules()
    if (!check.ok) {
      ElMessage.warning(check.message)
      return
    }
    permissions = check.rules
  }
  saving.value = true
  try {
    const text = serializeAgentFile({
      mode: editForm.value.mode || undefined,
      description: editForm.value.description || undefined,
      model: editForm.value.model || undefined,
      permissions,
      extraRaw: editForm.value.extraRaw,
      unsupportedKeys: editForm.value.unsupportedKeys,
      body: editForm.value.body
    })
    await opencodeStore.saveAgentFile(selected.value.id, text)
    ElMessage.success('Agent 已保存，服务端热加载后生效')
    await loadIntoEditor(selected.value)
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  } finally {
    saving.value = false
  }
}

// 新建 agent 对话框
const createDialogVisible = ref(false)
const createForm = ref({ name: '', description: '' })

function showCreateDialog() {
  createForm.value = { name: '', description: '' }
  createDialogVisible.value = true
}

// 创建：name 白名单校验 + 与现有文件/内置 agent 重名检查 → 模板落盘 → 打开编辑
async function createAgent() {
  const name = createForm.value.name.trim()
  if (!AGENT_NAME_RE.test(name)) {
    ElMessage.warning('名称仅允许字母、数字、下划线、连字符（不允许路径分隔符与点号）')
    return
  }
  if (fileNames.value.has(name) || opencodeStore.builtinAgents.some((a) => a.id === name)) {
    ElMessage.warning(`名称 ${name} 已存在（内置或文件 agent 同名）`)
    return
  }
  creating.value = true
  try {
    await opencodeStore.saveAgentFile(name, newAgentTemplate(name, createForm.value.description.trim()))
    createDialogVisible.value = false
    ElMessage.success(`Agent ${name} 已创建`)
    // 选中新创建的 agent 进入编辑器
    const row = agentRows.value.find((r) => r.id === name)
    if (row) await loadIntoEditor(row)
  } catch (e) {
    ElMessage.error('创建失败: ' + e.message)
  } finally {
    creating.value = false
  }
}

// 删除文件 agent（内置 agent 无删除按钮，进入不到这里）
async function confirmRemoveAgent(row) {
  try {
    await ElMessageBox.confirm(`确定删除文件 Agent「${row.id}」？该操作删除 agents/${row.id}.md，不可恢复。`, '确认删除', { type: 'warning' })
  } catch {
    return
  }
  try {
    await opencodeStore.removeAgentFile(row.id)
    // 记入本会话删除标记：热加载延迟期间 builtinAgents 仍含该 id，
    // 不剔除会被 isFile 判定误标成「内置」（文件已删，标记翻转误导）
    removedNames.value.push(row.id)
    ElMessage.success(`Agent ${row.id} 已删除`)
    if (selected.value && selected.value.id === row.id) selected.value = null
  } catch (e) {
    ElMessage.error('删除失败: ' + e.message)
  }
}
</script>

<style scoped>
.agent-editor {
  max-width: 1400px;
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

.layout {
  display: flex;
  gap: 16px;
  align-items: flex-start;
}

.left-list {
  flex: 0 0 420px;
}

.list-hint {
  color: #909399;
  font-size: 12px;
  margin-top: 8px;
}

.right-editor {
  flex: 1;
  min-width: 0;
}

.editor-head {
  display: flex;
  align-items: center;
  gap: 10px;
}

.editor-title {
  font-size: 15px;
  font-weight: 600;
}

.perm-section {
  margin-top: 12px;
}

.editor-actions {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-top: 4px;
}

.hint {
  color: #909399;
  font-size: 12px;
}

.muted {
  color: #909399;
  font-size: 13px;
}
</style>
