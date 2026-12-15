<template>
  <!-- 新建 Agent 三步向导：独立 el-drawer，不与 AgentEditor 的编辑抽屉混用 -->
  <el-drawer
    :model-value="modelValue"
    title="新建 Agent"
    size="660px"
    :close-on-click-modal="false"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <el-steps :active="step" align-center finish-status="success" class="wizard-steps">
      <el-step title="选岗位" />
      <el-step title="基础信息" />
      <el-step title="预览落盘" />
    </el-steps>

    <!-- 第 1 步：岗位卡片单选（AvatarIcon 头像 + 岗位名 + duty 一句话），默认选中 DEFAULT_ROLE -->
    <div v-show="step === 0" class="role-grid">
      <div
        v-for="role in AGENT_ROLES"
        :key="role.key"
        class="role-card"
        :class="{ 'is-active': roleKey === role.key }"
        @click="roleKey = role.key"
      >
        <AvatarIcon :role-key="role.key" :agent-name="''" :size="44" />
        <div class="role-name">
          <span>{{ role.name }}</span>
          <span class="role-icon">{{ role.icon }}</span>
        </div>
        <div class="role-duty" :title="role.duty">{{ role.duty }}</div>
      </div>
    </div>

    <!-- 第 2 步：基础信息（名字实时校验 + 重名检测 / mode 单选 / model 下拉可自填） -->
    <el-form v-show="step === 1" label-width="100px" class="wizard-form">
      <el-form-item label="名称" required>
        <el-input
          v-model="name"
          placeholder="如 my_worker（字母、数字、下划线、连字符）"
          maxlength="64"
          @blur="touched = true"
        />
        <div v-if="nameError" class="field-error">{{ nameError }}</div>
        <div v-else class="field-hint">落盘为 agents/目录下同名 .md 文件；内置 agent 同名会被拒</div>
      </el-form-item>
      <el-form-item label="mode">
        <el-radio-group v-model="mode">
          <el-radio value="all">all（主对话与子任务）</el-radio>
          <el-radio value="primary">primary（仅主对话）</el-radio>
          <el-radio value="subagent">subagent（仅子任务）</el-radio>
        </el-radio-group>
      </el-form-item>
      <el-form-item label="model">
        <el-select
          v-model="model"
          filterable
          allow-create
          default-first-option
          clearable
          placeholder="选择或直接输入，如 llmproxy/auto（留空用服务默认模型）"
          style="width: 100%"
          :loading="modelLoading"
        >
          <el-option v-for="opt in modelOptions" :key="opt.value" :label="opt.label" :value="opt.value" />
        </el-select>
        <div class="field-hint">候选来自服务运行时模型列表，可直接输入清单外的模型标识</div>
      </el-form-item>
    </el-form>

    <!-- 第 3 步：预览落盘（buildAgentMd 产文可编辑，确认走既有 agents 写链） -->
    <div v-show="step === 2" class="preview-pane">
      <el-alert
        type="info"
        :closable="false"
        class="preview-tip"
        title="以下为将写入 agents/ 目录的 .md 全文（frontmatter + 提示词正文），可直接修改后再落盘。"
      />
      <el-input
        v-model="previewMd"
        type="textarea"
        :rows="18"
        class="preview-textarea"
        placeholder="Agent 文件内容预览"
      />
    </div>

    <template #footer>
      <div class="wizard-footer">
        <el-button v-if="step > 0" :disabled="saving" @click="step--">上一步</el-button>
        <el-button v-if="step < 2" type="primary" @click="next">下一步</el-button>
        <el-button v-else type="primary" :loading="saving" @click="confirmCreate">创建 Agent</el-button>
      </div>
    </template>
  </el-drawer>
</template>

<script>
// 纯函数零依赖导出（普通 <script> 块）：供本组件与 scripts/verify-wizard-sfc.mjs 共用。
// 块内不得 import——verify 脚本把本块写入临时 mjs 动态导入，相对 import 会失效。

/**
 * 校验新建 agent 的名称：仅允许字母、数字、下划线、连字符（/^[\w-]+$/）。
 * 空串、路径穿越（../x）、空格（a b）、带扩展名（.md）等一律拒绝。
 * @param {string} name 待校验名称
 * @returns {boolean} 通过返回 true，否则 false
 */
export function validateAgentName(name) {
  return /^[\w-]+$/.test(name)
}

/**
 * 按岗位模板拼出 agent 的 .md 全文：`---` 包裹的 frontmatter（name/mode/model/description）+ 正文 promptBody。
 * 纯函数，不读 DOM 不发请求；description 取 role.frontmatter.description（以岗位名开头）。
 * @param {{ name: string, frontmatter: { mode: string, model: string, description: string }, promptBody: string }} role 岗位模板
 * @param {{ name: string, mode: string, model: string }} fields 用户填写的基础信息
 * @returns {string} 完整 .md 文件内容
 */
export function buildAgentMd(role, { name, mode, model }) {
  // 与 utils/agentfile.js quoteIfNeeded 同规则：含换行/引号/反斜杠的值转义后加双引号
  const quoteIfNeeded = (value) => {
    if (!/[\n"\\]/.test(value)) return value
    const escaped = value
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/\n/g, '\\n')
      .replace(/\t/g, '\\t')
    return `"${escaped}"`
  }
  const fmLines = [
    `name: ${quoteIfNeeded(name)}`,
    `mode: ${quoteIfNeeded(mode)}`,
    `model: ${quoteIfNeeded(model)}`,
    `description: ${quoteIfNeeded(role.frontmatter.description)}`
  ]
  return `---\n${fmLines.join('\n')}\n---\n\n${role.promptBody}\n`
}

/**
 * 从 .md 全文的 frontmatter 段（`---` 包裹部分）提取 name 行的值，供 confirmCreate 落盘前校验
 * 「预览 name 与文件名是否脱节」。只取 frontmatter 段内的 name 行，正文中的 `name: ` 冒充行不误取。
 * 与 buildAgentMd 的 quoteIfNeeded 对称：双引号包裹的值去引号并反转义（\" 还原为 "、\n 还原为换行等）。
 * @param {string} md 完整 .md 文件内容
 * @returns {string | null} name 值；无 frontmatter 或无 name 行返回 null（视为一致，不拦截落盘）
 */
export function extractFrontmatterName(md) {
  const fmMatch = /^---\n([\s\S]*?)\n---\n/.exec(md)
  if (!fmMatch) return null
  const nameLine = fmMatch[1].split('\n').find((line) => /^name:[ \t]*/.test(line))
  if (!nameLine) return null
  let value = nameLine.replace(/^name:[ \t]*/, '').trim()
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    // 单趟正则反转义：\\n → 换行、\\t → 制表、\\" → "、\\\\ → \，其余 \c 还原为 c
    value = value
      .slice(1, -1)
      .replace(/\\(.)/g, (_, c) => (c === 'n' ? '\n' : c === 't' ? '\t' : c))
  }
  return value
}
</script>

<script setup>
// 新建向导三步流：选岗位（预填角色模板）→ 基础信息（校验/重名/预填）→ 预览落盘（可改全文后写 agents/）。
// 落盘走 store.saveAgentFile（agents.write 写链，内部自带 loadAgentFiles 刷新卡片墙），
// 成功后 emit created 完成信号并关闭向导；失败 ElMessage.error toast，向导保持打开可重试。
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { AGENT_ROLES, DEFAULT_ROLE } from '../../constants/agentRoles.js'
import AvatarIcon from '../workbench/AvatarIcon.vue'

const props = defineProps({
  // v-model 显隐开关（AgentEditor 接 create 事件置 true）
  modelValue: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue', 'created'])

const opencodeStore = useOpenCodeStore()

// 三步游标：0 选岗位 / 1 基础信息 / 2 预览落盘
const step = ref(0)
// 第 1 步：选中岗位 key（默认 DEFAULT_ROLE）
const roleKey = ref(DEFAULT_ROLE.key)
// 第 2 步：基础信息表单
const name = ref('')
const mode = ref(DEFAULT_ROLE.frontmatter.mode)
const model = ref(DEFAULT_ROLE.frontmatter.model)
// name 失焦后才显示错误提示（避免一打开就报错吓人）
const touched = ref(false)
// 第 3 步：预览全文（可编辑，用户改动原样落盘）
const previewMd = ref('')
// 上次生成的模板值：进入第 3 步重建前与 previewMd 比对，二者不一致说明用户手改过预览，
// 重建前需弹确认，防止「上一步 → 下一步」来回切时手改内容被静默覆盖
const lastGeneratedMd = ref('')
// 落盘进行中标记（按钮 loading + 防重复提交）
const saving = ref(false)
// modelList 懒加载进行中标记
const modelLoading = ref(false)

// 选中岗位对象
const currentRole = computed(() => AGENT_ROLES.find((r) => r.key === roleKey.value) ?? DEFAULT_ROLE)

// 重名集合：文件 agent 名（agentFiles.name）+ 内置 agent 名（builtinAgents.id）。
// 内置 agent 同名文件会遮蔽内置定义（服务端同名取文件侧），创建时直接拦截。
const takenNames = computed(
  () =>
    new Set([
      ...opencodeStore.agentFiles.map((f) => f.name),
      ...opencodeStore.builtinAgents.map((a) => a.id)
    ])
)

// 名称实时校验：空名 / validateAgentName 不过 / 重名，三类各给一句人话提示
const nameError = computed(() => {
  const n = name.value
  if (n === '') return touched.value ? '请输入 Agent 名称' : ''
  if (!validateAgentName(n)) return '名称仅允许字母、数字、下划线、连字符（不含空格、点、斜杠）'
  if (takenNames.value.has(n)) return '该名称已被占用（已有文件 agent 或内置 agent 同名）'
  return ''
})

// model 下拉候选：store.modelList（client.model.list）拼 providerID/modelID 引用格式
const modelOptions = computed(() =>
  opencodeStore.modelList.map((m) => ({
    value: `${m.providerID}/${m.modelID}`,
    label: `${m.name || m.modelID}（${m.providerID}/${m.modelID}）`
  }))
)

// 切换岗位：mode/model 重置为该岗位 frontmatter 预填值（预填角色是向导的核心卖点）
watch(roleKey, () => {
  mode.value = currentRole.value.frontmatter.mode
  model.value = currentRole.value.frontmatter.model
})

// 向导打开：全量重置到第 1 步默认态 + 懒加载 modelList（模型下拉数据源）
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    step.value = 0
    roleKey.value = DEFAULT_ROLE.key
    name.value = ''
    mode.value = DEFAULT_ROLE.frontmatter.mode
    model.value = DEFAULT_ROLE.frontmatter.model
    touched.value = false
    previewMd.value = ''
    lastGeneratedMd.value = ''
    saving.value = false
    if (!opencodeStore.modelListLoaded && !modelLoading.value) {
      modelLoading.value = true
      opencodeStore
        .loadModels()
        .catch(() => ElMessage.warning('模型列表加载失败，可直接手填模型标识'))
        .finally(() => {
          modelLoading.value = false
        })
    }
  }
)

// 进入第 3 步前：name 复核 + 用 buildAgentMd 生成预览全文（此后以用户编辑的 previewMd 为准）。
// 回改防护：previewMd 与 lastGeneratedMd（上次生成值）不一致 = 用户手改过预览，
// 重建前弹中文确认，取消则留在第 2 步不覆盖；一致（含首次进入）直接静默重建无感。
async function next() {
  if (step.value === 1) {
    touched.value = true
    if (nameError.value) {
      ElMessage.warning(nameError.value)
      return
    }
    const regenerated = buildAgentMd(currentRole.value, {
      name: name.value.trim(),
      mode: mode.value,
      model: model.value
    })
    if (previewMd.value !== lastGeneratedMd.value) {
      try {
        await ElMessageBox.confirm(
          '检测到你手动修改过预览内容，重新生成将覆盖这些修改，是否继续？',
          '重新生成确认',
          { confirmButtonText: '重新生成', cancelButtonText: '取消', type: 'warning' }
        )
      } catch {
        return // 用户取消：留在第 2 步，手改内容原样保留
      }
    }
    previewMd.value = regenerated
    lastGeneratedMd.value = regenerated
  }
  step.value++
}

// 确认落盘：走既有 agents 写链（store.saveAgentFile），成功 emit created 并关闭。
// 落盘前校验 frontmatter name 行与文件名一致性：用户手改过 name 行时文件名仍取输入框值，
// 弹中文确认防止「文件名 Y / 内容 name X」脱节，取消则留在第 3 步回去修改。
async function confirmCreate() {
  touched.value = true
  if (nameError.value) {
    ElMessage.warning(nameError.value)
    return
  }
  if (!previewMd.value.trim()) {
    ElMessage.warning('预览内容为空，无法落盘')
    return
  }
  const fmName = extractFrontmatterName(previewMd.value)
  if (fmName !== null && fmName !== name.value.trim()) {
    try {
      await ElMessageBox.confirm(
        `预览内容中的 agent 名称（${fmName}）与文件名（${name.value.trim()}）不一致，是否仍按文件名 ${name.value.trim()} 落盘？`,
        '名称一致性确认',
        { confirmButtonText: '仍按文件名落盘', cancelButtonText: '取消，回去修改', type: 'warning' }
      )
    } catch {
      return // 用户取消：留在第 3 步，回去改 name 行或名称输入框
    }
  }
  saving.value = true
  try {
    await opencodeStore.saveAgentFile(name.value.trim(), previewMd.value)
    ElMessage.success(`Agent ${name.value.trim()} 已创建，服务端热加载后生效`)
    emit('created', name.value.trim())
    emit('update:modelValue', false)
  } catch (e) {
    ElMessage.error('创建失败: ' + e.message)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
/* 三步导航与内容区间距 */
.wizard-steps {
  margin-bottom: 20px;
}

/* 第 1 步：岗位卡片网格（两列，选中态描边高亮） */
.role-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
}

.role-card {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 12px;
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
}

.role-card:hover {
  border-color: var(--el-color-primary-light-5);
}

.role-card.is-active {
  border-color: var(--el-color-primary);
  box-shadow: 0 0 0 1px var(--el-color-primary) inset;
}

.role-name {
  margin-top: 8px;
  font-weight: 600;
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.role-icon {
  font-size: 14px;
}

.role-duty {
  margin-top: 6px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 第 2 步：字段提示与错误文案 */
.wizard-form {
  padding-top: 8px;
}

.field-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.6;
  margin-top: 4px;
}

.field-error {
  font-size: 12px;
  color: var(--el-color-danger);
  line-height: 1.6;
  margin-top: 4px;
}

/* 第 3 步：预览全文编辑区 */
.preview-pane {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.preview-tip {
  --el-alert-font-size: 12px;
}

.preview-textarea :deep(textarea) {
  font-family: var(--el-font-family, monospace);
  font-size: 12px;
  line-height: 1.6;
}

/* 底部按钮右对齐 */
.wizard-footer {
  display: flex;
  justify-content: flex-end;
}
</style>
