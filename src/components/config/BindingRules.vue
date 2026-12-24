<template>
  <div class="binding-rules">
    <div class="section-header">
      <span class="section-title">策略规则（policies）</span>
      <span class="section-desc">对 provider / 工具 / 集成访问的有序 allow|deny 策略，先命中的先生效</span>
    </div>

    <el-alert
      v-if="configParseFailed"
      type="error"
      :closable="false"
      style="margin-bottom: 12px"
      title="用户级配置解析失败，无法编辑策略规则；请先到「基础配置」页修复 JSON 语法"
    />

    <template v-if="!configParseFailed">
      <PermissionRulesTable
        ref="rulesTable"
        :rules="currentRules"
        :effect-options="policyEffectOptions"
        :action-options="policyActionOptions"
      />

      <div class="save-row">
        <el-button type="primary" :disabled="!rulesChanged" :loading="saving" @click="saveRules">
          保存到配置文件
        </el-button>
        <span class="hint">写入用户级 opencode.json 顶层 policies 字段，服务端热加载后生效</span>
      </div>
    </template>
  </div>
</template>

<script setup>
// 策略规则页：编辑用户级 opencode.json 顶层 policies 数组（action/resource/effect 表格）。
// 实测依据（OpenCode 2.3.2 oc-schema.json，见 task-7-report）：顶层 policies 是合法配置字段
// （「Ordered policies controlling access to providers, tools, and integrations」），
// action 为 11 个枚举、effect 仅 allow/deny（不含 ask，与 agent permissions 不同）；
// 保存复用插件 config.write 写路径。
// 改造说明：本组件旧版编辑的是旧客户端「channel→agent 路由规则」（OpenCode 无此概念），
// 现改为自包含组件（数据直接来自 opencode store）。原挂在通道页（T7）；
// 通道页重写为 MCP 管理后（T9）挪入 PermissionEditor 页，与 permissions 同属访问控制语义。
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { POLICY_ACTION_OPTIONS, POLICY_EFFECT_OPTIONS } from '../../utils/agentfile.js'
import PermissionRulesTable from '../tools/PermissionRulesTable.vue'

const opencodeStore = useOpenCodeStore()

const policyActionOptions = POLICY_ACTION_OPTIONS
const policyEffectOptions = POLICY_EFFECT_OPTIONS

const rulesTable = ref(null)
const saving = ref(false)
// 加载时的规则快照：与表格当前内容比较判断是否有未保存改动
const savedSnapshot = ref('')

const configParseFailed = computed(() => opencodeStore.loaded && !opencodeStore.configParsed)

// 顶层 policies 规则（配置里没有该字段时为空数组=新建态）
const currentRules = computed(() => {
  const parsed = opencodeStore.configParsed
  if (!parsed || !Array.isArray(parsed.policies)) return []
  return parsed.policies
})

watch(currentRules, (val) => {
  savedSnapshot.value = JSON.stringify(val)
}, { immediate: true })

const rulesChanged = computed(() => {
  if (!rulesTable.value) return false
  const check = rulesTable.value.confirmRules()
  if (!check.ok) return false
  return JSON.stringify(check.rules) !== savedSnapshot.value
})

// 保存：经 store.saveConfigField 写顶层 policies（复用 config.write 路径）
async function saveRules() {
  const check = rulesTable.value.confirmRules()
  if (!check.ok) {
    ElMessage.warning(check.message)
    return
  }
  saving.value = true
  try {
    await opencodeStore.saveConfigField('policies', check.rules)
    ElMessage.success('策略规则已保存，服务端热加载后生效')
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.binding-rules {
  margin-top: 8px;
}

.section-header {
  display: flex;
  align-items: baseline;
  gap: 8px;
  margin-bottom: 12px;
}

.section-title {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
}

.section-desc {
  font-size: 13px;
  color: #9ca3af;
}

.save-row {
  margin-top: 12px;
  display: flex;
  align-items: center;
  gap: 12px;
}

.hint {
  color: var(--am-text-muted);
  font-size: 12px;
}
</style>
