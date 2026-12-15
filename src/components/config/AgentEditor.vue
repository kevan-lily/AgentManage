<template>
  <div class="agent-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🤖 Agent 配置</span>
          <div class="header-actions">
            <el-button @click="refreshAll" :loading="loading">刷新</el-button>
            <!-- 新建按钮：打开 AgentWizard 三步向导；emit create 保留为契约信号（照 clone/remove 模式） -->
            <el-button type="primary" @click="onCreate">新建 Agent</el-button>
          </div>
        </div>
      </template>

      <el-empty v-if="!opencodeStore.agentsLoaded && !opencodeStore.agentFilesLoaded" description="连接 OpenCode 服务后加载 Agent 列表">
        <el-button type="primary" :loading="loading" @click="refreshAll">加载</el-button>
      </el-empty>

      <div v-else class="board-wrap">
        <!-- 工位卡片墙（mergeAgentView 合并文件事实 agents.list.files 与运行时视图 GET /api/agent）；
             未设岗 agent 默认隐藏（底部按钮展开）；点击卡片打开右侧抽屉查看/编辑；
             文件 agent 的快捷动作 hover 显现，内置 agent 标「内置」角标且不渲染动作区 -->
        <div class="board-grid">
          <div
            v-for="row in visibleCards"
            :key="row.id"
            class="agent-card"
            :class="{ 'is-builtin': row.source === 'builtin', 'is-selected': selected && selected.id === row.id }"
            draggable="true"
            @click="openDetail(row)"
            @dragstart="onCardDragStart($event, row.id)"
          >
            <!-- 角标：内置（服务端提供）/ 最高管理员（lizhengkai_skill，判定复用 crownVisible） -->
            <span v-if="row.source === 'builtin'" class="corner-badge">内置</span>
            <span v-else-if="crownVisible(row.id)" class="corner-badge crown">👑 最高管理员</span>

            <div class="card-top">
              <AvatarIcon :role-key="roleKeyOf(row)" :agent-name="row.id" :size="52" />
              <div class="card-name-line">
                <span class="card-name">{{ row.id }}</span>
                <el-tag v-if="row.hidden" size="small" type="info">隐藏</el-tag>
              </div>
            </div>

            <div class="card-tags">
              <el-tag size="small" :type="row.source === 'builtin' ? 'warning' : 'success'">{{ row.mode || '未加载' }}</el-tag>
              <el-tag size="small" effect="plain">{{ roleNameOf(row) }}</el-tag>
              <el-tag v-if="row.model" size="small" type="info">{{ row.model }}</el-tag>
            </div>

            <div class="card-desc" :title="row.description || ''">{{ row.description || '（无描述）' }}</div>

            <!-- 启停开关降级说明：实测 frontmatter enabled 字段不被 OpenCode 认账（2026-12-15 写入
                 enabled:false 后 GET /api/agent 照常收录、hidden 仍 false、无任何禁用标记，
                 enabled 仅透传进 request.body），按设计文档 5.2 砍掉开关、降级为只读运行态展示 -->
            <div class="card-runtime">运行态：{{ runtimeLabel(row) }}</div>

            <!-- 快捷动作：hover 显现；仅文件 agent（source=file）渲染，内置 agent 禁用编辑/克隆/删除 -->
            <div v-if="row.source === 'file'" class="card-actions">
              <el-button size="small" text type="primary" @click.stop="onEdit(row)">编辑</el-button>
              <el-button size="small" text @click.stop="cloneAgent(row.id)">克隆</el-button>
              <el-button size="small" text type="danger" @click.stop="confirmRemoveAgent(row)">删除</el-button>
            </div>
          </div>
        </div>

        <!-- 未设岗折叠条：未设岗 agent 默认不占卡片墙，需要时一键展开/收起 -->
        <div class="board-footer">
          <el-button v-if="unassignedCount > 0" size="small" text type="info" @click="showUnassigned = !showUnassigned">
            {{ showUnassigned ? '收起未设岗 Agent' : `更多：展开未设岗 Agent（${unassignedCount}）` }}
          </el-button>
          <p class="list-hint">内置 Agent 由服务端提供（不可编辑/克隆/删除）；文件 Agent 存放于 ~/.config/opencode/agents/（兼容 agent/ 旧目录名）；点击卡片查看与编辑</p>
        </div>
      </div>
    </el-card>

    <!-- 详情抽屉（换版 UI）：点击卡片打开，宽抽屉内完成查看与编辑——
         替代旧的「右栏编辑区」双栏布局（工作台窄栏里再分两栏导致查看界面被挤压，2026-12-15 用户反馈） -->
    <el-drawer v-model="detailVisible" size="620px" :with-header="true">
      <template #header>
        <div v-if="selected" class="drawer-head">
          <AvatarIcon :role-key="roleKeyOf(selected)" :agent-name="selected.id" :size="56" />
          <div class="drawer-head-info">
            <div class="drawer-title-line">
              <span class="drawer-title">{{ selected.id }}</span>
              <span v-if="selected.source === 'builtin'" class="corner-badge">内置</span>
              <span v-else-if="crownVisible(selected.id)" class="corner-badge crown">👑 最高管理员</span>
            </div>
            <div class="drawer-tags">
              <el-tag size="small" :type="selected.source === 'builtin' ? 'warning' : 'success'">{{ selected.mode || '未加载' }}</el-tag>
              <el-tag size="small" effect="plain">{{ roleNameOf(selected) }}</el-tag>
              <el-tag v-if="selected.model" size="small" type="info">{{ selected.model }}</el-tag>
              <el-tag v-if="selected.hidden" size="small" type="info">隐藏</el-tag>
            </div>
          </div>
        </div>
        <span v-else>Agent 详情</span>
      </template>

      <div v-if="selected" class="drawer-body">
        <!-- 内置 agent：只读展示（定义在服务端，编辑请用配置 agents.<id> 覆写，本页不做） -->
        <template v-if="!selected.isFile">
          <el-descriptions :column="1" border>
            <el-descriptions-item label="名称">{{ selected.name }}</el-descriptions-item>
            <el-descriptions-item label="模式">{{ selected.mode }}</el-descriptions-item>
            <el-descriptions-item label="描述">{{ selected.description || '（无描述）' }}</el-descriptions-item>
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

        <!-- 文件 agent：结构化 frontmatter 编辑（含岗位选择）+ permissions 表格 + 正文 -->
        <template v-else>
          <el-alert
            v-if="fileParseFailed"
            type="warning"
            :closable="false"
            style="margin-bottom: 12px"
            title="该文件的 frontmatter 含不受支持的结构（多行块标量/嵌套对象），对应字段已在下方禁用编辑以防覆盖丢失；如需修改请直接编辑原文（正文区外的字段保持原样写回）。"
          />

          <el-form label-width="88px">
            <!-- 岗位：从 description 前缀推导展示；选定岗位即套用该岗位模板描述（可再手动改写）。
                 岗位本身不落盘，最终由 description 的「岗位名：」前缀承载（matchRole 语义） -->
            <el-form-item label="岗位">
              <div class="role-line">
                <el-select :model-value="currentRoleKey" style="width: 220px" @change="onRoleChange">
                  <el-option v-for="opt in roleOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
                </el-select>
                <el-button
                  v-if="currentRoleKey"
                  size="small"
                  plain
                  type="primary"
                  @click="applyRolePrompt"
                >应用岗位提示词模板</el-button>
              </div>
              <div class="muted">岗位由描述开头的「岗位名：」前缀识别；选岗位会改写描述为该岗位的标准描述，可再手动调整</div>
            </el-form-item>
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
                placeholder="用途描述（供大模型选择该 agent 时参考，以「岗位名：」开头可亮岗位徽章）"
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
              <el-input v-model="editForm.body" type="textarea" :rows="14" placeholder="agent 的系统提示词（Markdown）" />
            </el-form-item>
          </el-form>

          <div class="editor-actions">
            <el-button type="primary" :loading="saving" @click="saveAgentFile">保存 Agent</el-button>
            <el-button @click="reloadSelected">放弃修改</el-button>
            <span class="hint">保存写入 agents/目录下同名 .md 文件，服务端热加载后生效</span>
          </div>
        </template>
      </div>
    </el-drawer>

    <!-- 新建 Agent 三步向导（Task 8）：独立抽屉，不与上方详情抽屉混用；
         落盘成功 emit created（store.saveAgentFile 内部已刷新文件清单，卡片墙自动更新） -->
    <AgentWizard v-model="wizardVisible" />
  </div>
</template>

<script>
// ===== 卡片墙数据纯函数（零依赖，从非 setup 块导出：校验脚本把本块源码写入临时 mjs 直接 import，
// 因此本块禁止 import 任何模块，置顶判定在此自包含实现）=====
// mergeAgentView(fileAgents, builtinAgents)：文件事实（agents.list.files 的 [{ name, path }]）
// 与运行时视图（GET /api/agent 的 [{ id, name, mode, description, model?, hidden, permissions }]）合并：
// - 同名（文件 name === 运行时 id）只保留一行且 source 标 'file'（文件事实优先：可编辑/克隆/删除）
// - 仅运行时视图有的标 'builtin'（服务端内置，禁用三个快捷动作）
// - 仅文件列表有的（内置加载失败/热加载延迟）兜底标 'file'，展示字段置空、带 path
// - lizhengkai_skill（最高管理员）恒排首位
const TOP_AGENT_ID = 'lizhengkai_skill'

export function mergeAgentView(fileAgents, builtinAgents) {
  const files = Array.isArray(fileAgents) ? fileAgents : []
  const builtins = Array.isArray(builtinAgents) ? builtinAgents : []
  const runtimeById = new Map(builtins.map((a) => [a.id, a]))
  const rows = files.map((f) => {
    const rt = runtimeById.get(f.name)
    return {
      id: f.name,
      name: rt?.name ?? f.name,
      mode: rt?.mode ?? '',
      description: rt?.description ?? '',
      model: rt?.model ?? '',
      hidden: rt?.hidden ?? false,
      permissions: rt?.permissions ?? [],
      path: f.path,
      isFile: true,
      source: 'file'
    }
  })
  const seen = new Set(rows.map((r) => r.id))
  for (const a of builtins) {
    if (seen.has(a.id)) continue
    rows.push({
      id: a.id,
      name: a.name,
      mode: a.mode,
      description: a.description,
      model: a.model ?? '',
      hidden: a.hidden ?? false,
      permissions: a.permissions ?? [],
      path: '',
      isFile: false,
      source: 'builtin'
    })
  }
  // 最高管理员置顶：其余保持「运行时视图优先、文件兜底补充」的既有顺序
  const topIndex = rows.findIndex((r) => r.id === TOP_AGENT_ID)
  if (topIndex > 0) rows.unshift(...rows.splice(topIndex, 1))
  return rows
}
</script>

<script setup>
// Agent 配置页（2026-12-15 换版 UI）：工位卡片墙 + 详情抽屉——
// 旧版「左卡片墙 + 右编辑区」双栏在工作台窄栏里查看界面被挤压，改为点击卡片打开 620px 宽抽屉。
// 卡片墙：未设岗 agent（matchRole 未命中）默认隐藏，底部按钮展开；
// 抽屉：内置项只读，文件 agent 结构化编辑（新增岗位选择：选定岗位套用模板描述，可一键套用岗位提示词）。
// permissions 表格编辑的是 agent 定义文件 frontmatter 的 permissions 数组
// （Permission.Ruleset 形状，实测 openapi Config.AgentEncoded 支持，见 task-7-report）。
// 卡片四动作 emit 契约：edit(name) / clone(name) / remove(name) / create——create 已由本组件消费
// （Task 8 接入 AgentWizard 向导抽屉），edit/clone/remove 在本组件内部执行动作的同时 emit 作为契约信号。
import { computed, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { parseAgentFile, serializeAgentFile } from '../../utils/agentfile.js'
import { AGENT_ROLES, matchRole } from '../../constants/agentRoles.js'
import AvatarIcon, { crownVisible } from '../workbench/AvatarIcon.vue'
import PermissionRulesTable from '../tools/PermissionRulesTable.vue'
import AgentWizard from './AgentWizard.vue'

const emit = defineEmits(['edit', 'clone', 'remove', 'create'])

const opencodeStore = useOpenCodeStore()

const loading = ref(false)
const saving = ref(false)

// 当前选中 agent：mergeAgentView 的行 { id, name, mode, description, model, hidden, permissions, path, isFile, source }
const selected = ref(null)

// 详情抽屉开关（换版 UI：卡片点击打开，替代旧右栏编辑区）
const detailVisible = ref(false)

// 文件 agent 的编辑表单状态（parseAgentFile 的结构化结果）
const editForm = ref({ mode: '', description: '', model: '', permissions: [], body: '', extraRaw: '', unsupportedKeys: [] })
const editRulesTable = ref(null)
// 原文快照（保存时与解析结果一起序列化，extraRaw 保真写回）
const originalText = ref('')

// 该文件的 frontmatter 含不受支持结构（模板 alert 提示用）
const fileParseFailed = computed(() => editForm.value.unsupportedKeys.length > 0)

// 文件 agent 名集合（克隆重名判定用）
const fileNames = computed(() => new Set(opencodeStore.agentFiles.map((f) => f.name)))

// 本会话内已删除的文件 agent 名：删除后立即从卡片墙剔除。
// 服务端热加载有延迟，删除后 builtinAgents 短暂仍含该 agent，若不剔除会被
// 误标成「内置」（source 翻转误导）；手动刷新时清空，重新对齐服务端真实状态。
const removedNames = ref([])

// 卡片墙行：mergeAgentView 纯函数产出（同名文件优先、source 标记、最高管理员置顶），
// 先滤掉本会话已删除的名字再合并。
const agentView = computed(() =>
  mergeAgentView(
    opencodeStore.agentFiles.filter((f) => !removedNames.value.includes(f.name)),
    opencodeStore.builtinAgents.filter((a) => !removedNames.value.includes(a.id))
  )
)

// 未设岗折叠（2026-12-15 用户要求）：未设岗 agent 默认不展示，底部按钮展开
const showUnassigned = ref(false)

// 卡片墙可见行：默认只展示已设岗（matchRole 命中）的 agent；展开后全部可见
const visibleCards = computed(() =>
  showUnassigned.value ? agentView.value : agentView.value.filter((row) => matchRole(row.description))
)

// 未设岗数量（折叠按钮文案用；已展开时按钮文案变为「收起」）
const unassignedCount = computed(() => agentView.value.filter((row) => !matchRole(row.description)).length)

// 岗位徽章：description 命中内置岗位名返回岗位，未命中回退「未设岗」
function roleKeyOf(row) {
  return matchRole(row.description)?.key ?? ''
}

// 拖拽出卡：把 agent 名写进 dataTransfer（类型 text/agent-name，与 TaskBoard 任务栏 drop 端一致），
// effectAllowed='copy' 表示复制语义——拖去组队不会把工位卡从卡片墙移走
function onCardDragStart(e, name) {
  e.dataTransfer.setData('text/agent-name', name)
  e.dataTransfer.effectAllowed = 'copy'
}

function roleNameOf(row) {
  return matchRole(row.description)?.name ?? '未设岗'
}

// 只读运行态文案（启停开关降级后的展示位）：
// 实测 frontmatter enabled 字段不被 OpenCode 认账（写入 enabled:false 后 GET /api/agent 照常收录、
// 无禁用标记，enabled 仅透传进 request.body），按设计文档 5.2 砍掉 el-switch，降级为本只读展示。
function runtimeLabel(row) {
  const base = row.source === 'builtin' ? '服务端内置定义' : '文件定义，热加载生效'
  return row.hidden ? `${base} · 已隐藏` : base
}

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
      const stillThere = agentView.value.find((r) => r.id === selected.value.id)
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

// 打开详情抽屉（换版 UI 统一入口：卡片点击与「编辑」快捷动作都走这里）
function openDetail(row) {
  onSelectAgent(row)
  detailVisible.value = true
}

// 编辑快捷动作：emit edit(name) 契约信号 + 打开详情抽屉（编辑与查看同抽屉）
function onEdit(row) {
  emit('edit', row.id)
  openDetail(row)
}

// 新建快捷动作：打开 AgentWizard 三步向导；emit create 保留为契约信号（照 clone/remove 模式）
const wizardVisible = ref(false)
function onCreate() {
  emit('create')
  wizardVisible.value = true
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

// ===== 岗位编辑（2026-12-15 新增）：岗位由 description 前缀推导，选岗位套用模板描述 =====

// 岗位下拉选项：10 个内置岗位 + 未设岗（自定义描述，value 空串）
const roleOptions = [
  ...AGENT_ROLES.map((r) => ({ value: r.key, label: `${r.icon} ${r.name}` })),
  { value: '', label: '未设岗（自定义描述）' }
]

// 当前岗位（展示用）：从编辑表单描述实时推导
const currentRoleKey = computed(() => matchRole(editForm.value.description)?.key ?? '')

// 选岗位：套用该岗位模板的标准描述（整体替换，用户可再手动改写）；选「未设岗」不动描述
function onRoleChange(key) {
  if (!key) {
    ElMessage.info('已选择未设岗：描述保持不变，可自行编辑（以「岗位名：」开头可亮岗位徽章）')
    return
  }
  const role = AGENT_ROLES.find((r) => r.key === key)
  if (!role) return
  editForm.value.description = role.frontmatter.description
  ElMessage.success(`已套用「${role.name}」岗位描述，可继续手动调整`)
}

// 一键套用岗位提示词模板：覆盖正文（二次确认，防误覆盖手写提示词）
async function applyRolePrompt() {
  const role = AGENT_ROLES.find((r) => r.key === currentRoleKey.value)
  if (!role) return
  try {
    await ElMessageBox.confirm(`用「${role.name}」岗位提示词模板覆盖正文？当前正文将被替换。`, '应用岗位模板', { type: 'warning' })
  } catch {
    return
  }
  editForm.value.body = role.promptBody
  ElMessage.success(`已应用「${role.name}」岗位提示词模板，保存后生效`)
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

// 克隆文件 agent：读原文 → 生成 -copy 系列新名 → 整文件落盘（agents.write）。
// 重名递增序号：-copy、-copy2、-copy3…；同时 emit clone(name) 作为契约信号。
async function cloneAgent(id) {
  try {
    const res = await opencodeStore.readAgentFile(id)
    if (!res.exists) {
      ElMessage.warning(`文件 ${id}.md 不存在（可能已被删除）`)
      await opencodeStore.loadAgentFiles()
      return
    }
    const taken = (n) => fileNames.value.has(n) || opencodeStore.builtinAgents.some((a) => a.id === n)
    let name = `${id}-copy`
    let seq = 2
    while (taken(name)) name = `${id}-copy${seq++}`
    await opencodeStore.saveAgentFile(name, res.text)
    emit('clone', name)
    ElMessage.success(`已克隆为 ${name}，服务端热加载后生效`)
  } catch (e) {
    ElMessage.error('克隆失败: ' + e.message)
  }
}

// 删除文件 agent（内置 agent 不渲染删除按钮，进入不到这里）
async function confirmRemoveAgent(row) {
  try {
    await ElMessageBox.confirm(`确定删除文件 Agent「${row.id}」？该操作删除 agents/${row.id}.md，不可恢复。`, '确认删除', { type: 'warning' })
  } catch {
    return
  }
  try {
    await opencodeStore.removeAgentFile(row.id)
    // 本会话删除标记：热加载延迟期防止该 agent 被误标成「内置」
    removedNames.value.push(row.id)
    if (selected.value?.id === row.id) {
      selected.value = null
      detailVisible.value = false
    }
    emit('remove', row.id)
    ElMessage.success(`已删除 ${row.id}`)
  } catch (e) {
    ElMessage.error('删除失败: ' + e.message)
  }
}
</script>

<style scoped>
.agent-editor {
  height: 100%;
}
.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.header-actions {
  display: flex;
  gap: 8px;
}
.board-wrap {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.board-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(240px, 1fr));
  gap: 12px;
}
.agent-card {
  position: relative;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
  padding: 14px;
  cursor: grab;
  display: flex;
  flex-direction: column;
  gap: 8px;
  background: var(--el-bg-color);
  transition: box-shadow 0.2s, border-color 0.2s;
}
.agent-card:hover {
  border-color: var(--el-color-primary-light-5);
  box-shadow: var(--el-box-shadow-light);
}
.agent-card.is-builtin {
  background: var(--el-fill-color-lighter);
}
.agent-card.is-selected {
  border-color: var(--el-color-primary);
}
.corner-badge {
  position: absolute;
  top: 8px;
  right: 8px;
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 10px;
  background: var(--el-color-warning-light-8);
  color: var(--el-color-warning-dark-2);
}
.corner-badge.crown {
  background: var(--el-color-primary-light-8);
  color: var(--el-color-primary-dark-2);
}
.card-top {
  display: flex;
  align-items: center;
  gap: 10px;
}
.card-name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.card-name {
  font-weight: 600;
  font-size: 15px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.card-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.card-desc {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  min-height: 36px;
}
.card-runtime {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
.card-actions {
  display: flex;
  gap: 4px;
  opacity: 0;
  transition: opacity 0.2s;
}
.agent-card:hover .card-actions {
  opacity: 1;
}
.board-footer {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 4px;
}
.list-hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
  margin: 0;
}
/* 详情抽屉 */
.drawer-head {
  display: flex;
  align-items: center;
  gap: 12px;
}
.drawer-head-info {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
}
.drawer-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
}
.drawer-title {
  font-size: 17px;
  font-weight: 600;
}
.drawer-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.drawer-body {
  display: flex;
  flex-direction: column;
}
.role-line {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
}
.muted {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
  width: 100%;
  line-height: 1.5;
  margin-top: 4px;
}
.perm-section {
  margin-top: 12px;
}
.editor-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  flex-wrap: wrap;
}
.hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
</style>
