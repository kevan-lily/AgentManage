<template>
  <div class="rules-table">
    <el-table :data="localRules" size="small" style="width: 100%" empty-text="暂无规则">
      <el-table-column label="action" min-width="180">
        <template #default="{ row }">
          <!-- actionOptions 提供时用下拉（policies 的 11 个枚举，固定枚举不放开自建）；
               permissions 场景（actionOptions 为空）用「合法动作清单 + 可自建」下拉：
               实测 frontmatter permissions 含清单外 action 时 OpenCode 服务端会拒载该 agent
               （如 skill_creator 的非法 action 值导致运行时视图缺失、卡片墙岗位丢失，2026-12-16），
               故默认从合法清单选，allow-create 保留以兼容特殊值，选清单外值时警示 -->
          <el-select
            v-if="actionOptions.length > 0"
            v-model="row.action"
            size="small"
            filterable
            :disabled="readonly"
            style="width: 100%"
          >
            <el-option v-for="a in actionOptions" :key="a" :label="a" :value="a" />
          </el-select>
          <el-select
            v-else
            v-model="row.action"
            size="small"
            filterable
            allow-create
            default-first-option
            :disabled="readonly"
            style="width: 100%"
            placeholder="从合法动作清单选择，特殊值可直接输入"
          >
            <el-option v-for="a in agentPermissionActions" :key="a" :label="a" :value="a" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column label="resource" min-width="180">
        <template #default="{ row }">
          <el-input v-model="row.resource" size="small" :disabled="readonly" placeholder="资源通配模式，如 *.env 或 *" />
        </template>
      </el-table-column>
      <el-table-column label="effect" width="120">
        <template #default="{ row }">
          <el-select v-model="row.effect" size="small" :disabled="readonly" style="width: 100%">
            <el-option v-for="e in effectOptions" :key="e" :label="e" :value="e" />
          </el-select>
        </template>
      </el-table-column>
      <el-table-column v-if="!readonly" label="操作" width="70" align="center">
        <template #default="{ $index }">
          <el-button size="small" text type="danger" @click="removeRow($index)">删除</el-button>
        </template>
      </el-table-column>
    </el-table>
    <div v-if="!readonly" class="table-actions">
      <el-button size="small" @click="addRow">+ 添加规则</el-button>
      <span class="hint">规则按顺序匹配：先命中的先生效</span>
    </div>
  </div>
</template>

<script setup>
// action/resource/effect 规则表格（Permission.Ruleset 形状）的编辑组件。
// 被两个页面复用：
// - PermissionEditor：编辑用户级 opencode.json 顶层 permissions（effect 含 ask，action 自由输入）
// - BindingRules：编辑顶层 policies（effect 仅 allow/deny，action 为 11 个枚举）
// 数据流：外部 rules 进来拷贝为本地副本（避免未保存的编辑污染 store 快照），
// 用户点「确定」时才 emit('confirm', rules) 把副本交回父组件保存。
import { ref, watch } from 'vue'
import { ElMessage } from 'element-plus'

const props = defineProps({
  // 规则数组 [{ action, resource, effect }]
  rules: { type: Array, default: () => [] },
  // effect 可选值：permissions 用 ['allow','deny','ask']，policies 用 ['allow','deny']
  effectOptions: { type: Array, default: () => ['allow', 'deny', 'ask'] },
  // action 可选枚举；空数组表示自由输入
  actionOptions: { type: Array, default: () => [] },
  // true 时只展示不可编辑（内置 agent 的 permissions 查看用）
  readonly: { type: Boolean, default: false }
})

const emit = defineEmits(['confirm'])

// permissions 场景（actionOptions 为空）的合法动作清单（OpenCode Permission.Action 枚举，* 通配全部）。
// 拒载实测：frontmatter permissions 含清单外 action 时服务端不加载该 agent（运行时视图缺失），
// 故 agent/顶层 permissions 的 action 默认从本清单选；allow-create 仍保留，特殊值可自建但会被警示。
const agentPermissionActions = ['*', 'read', 'edit', 'bash', 'webfetch', 'doom_loop', 'question', 'plan_enter', 'plan_exit', 'external_directory', 'artifact_publish']

// 本地编辑副本：外部 rules 变化（加载/保存后刷新）时重新拷贝
const localRules = ref([])
watch(
  () => props.rules,
  (val) => {
    localRules.value = (val || []).map((r) => ({ action: r.action || '', resource: r.resource || '', effect: r.effect || 'allow' }))
  },
  { immediate: true, deep: true }
)

function addRow() {
  localRules.value.push({ action: '', resource: '*', effect: props.effectOptions.includes('ask') ? 'ask' : 'deny' })
}

function removeRow(index) {
  localRules.value.splice(index, 1)
}

// 校验提示：存在不合法行（action/resource 为空）时弹一次性 warning，
// 说明保存按钮为什么处于禁用态（rulesChanged 校验不通过时静默禁用的问题）。
// 同一条消息只弹一次；修正后清空记录，再次出现不合法行时允许重新提示。
const lastValidationMessage = ref('')
watch(localRules, (rules) => {
  if (props.readonly) return
  const bad = rules.findIndex((r) => !r.action || !r.resource)
  const msg = bad >= 0 ? `第 ${bad + 1} 条规则的 action 或 resource 为空，补全后才能保存` : ''
  if (msg && msg !== lastValidationMessage.value) {
    lastValidationMessage.value = msg
    ElMessage.warning(msg)
  } else if (!msg) {
    lastValidationMessage.value = ''
  }
}, { deep: true })

// 非清单 action 值警示（仅 permissions 自由模式；policies 固定枚举不放开自建，无需提示）：
// 选了合法清单外的值不阻断保存（allow-create 兼容特殊值），但提示 OpenCode 服务端可能拒载该 agent。
// 同一条消息只弹一次；改成合法值后清空记录，再次出现清单外值时允许重新提示。
const lastUnknownActionMessage = ref('')
watch(localRules, (rules) => {
  if (props.readonly || props.actionOptions.length > 0) return
  const bad = rules.findIndex((r) => r.action && !agentPermissionActions.includes(r.action))
  const msg = bad >= 0
    ? `第 ${bad + 1} 条规则的 action「${rules[bad].action}」不在合法动作清单内，OpenCode 服务端可能拒载该 agent（合法值：${agentPermissionActions.join('、')}）`
    : ''
  if (msg && msg !== lastUnknownActionMessage.value) {
    lastUnknownActionMessage.value = msg
    ElMessage.warning(msg)
  } else if (!msg) {
    lastUnknownActionMessage.value = ''
  }
}, { deep: true })

// 交回编辑结果；存在未填 action 的行时阻断（action 是规则的必要字段）
function confirmRules() {
  const invalid = localRules.value.some((r) => !r.action || !r.resource)
  if (invalid) return { ok: false, message: '存在 action 或 resource 为空的规则，请补全后再保存' }
  return { ok: true, rules: localRules.value.map((r) => ({ ...r })) }
}

defineExpose({ confirmRules })
</script>

<style scoped>
.rules-table {
  width: 100%;
}

.table-actions {
  margin-top: 8px;
  display: flex;
  align-items: center;
  gap: 12px;
}

.hint {
  color: #909399;
  font-size: 12px;
}
</style>
