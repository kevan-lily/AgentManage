<template>
  <div class="permission-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🛡️ 权限规则（permissions）</span>
          <div class="header-actions">
            <el-button @click="refreshAll" :loading="loading">刷新</el-button>
            <el-button type="primary" :disabled="!rulesChanged" :loading="saving" @click="saveRules">保存到配置文件</el-button>
          </div>
        </div>
      </template>

      <el-alert
        type="info"
        :closable="false"
        style="margin-bottom: 12px"
        title="permissions 是有序的工具权限规则（action / resource / effect），作用于 agent 工具使用，先命中的先生效。保存写入用户级 opencode.json 顶层 permissions 字段，服务端热加载后生效。"
      />

      <el-empty v-if="!opencodeStore.loaded" description="连接 OpenCode 服务后加载配置">
        <el-button type="primary" :loading="loading" @click="refreshAll">加载</el-button>
      </el-empty>

      <template v-else-if="configParseFailed">
        <el-alert type="error" :closable="false" title="用户级配置解析失败，无法编辑权限规则" />
        <p class="muted">请先到「基础配置」页修复 JSON 语法后重试。</p>
      </template>

      <template v-else>
        <PermissionRulesTable ref="rulesTable" :rules="currentRules" />
      </template>
    </el-card>

    <!-- 各 agent 的生效权限（只读对照）：来自 GET /api/agent 的服务端合成结果 -->
    <el-card style="margin-top: 16px">
      <template #header>
        <span>各 Agent 生效权限（只读对照）</span>
      </template>
      <el-alert
        type="info"
        :closable="false"
        style="margin-bottom: 12px"
        title="以下是服务端运行时合成的各 agent 权限视图（含内置 agent 与文件 agent）；文件 agent 的定义请在「Agent 配置」页编辑。"
      />
      <el-table v-if="opencodeStore.builtinAgents.length > 0" :data="opencodeStore.builtinAgents" style="width: 100%">
        <el-table-column type="expand">
          <template #default="{ row }">
            <div class="expand-body">
              <PermissionRulesTable v-if="(row.permissions || []).length > 0" :rules="row.permissions" readonly />
              <span v-else class="muted">（无权限规则）</span>
            </div>
          </template>
        </el-table-column>
        <el-table-column prop="id" label="ID" width="160" />
        <el-table-column prop="name" label="名称" width="140" />
        <el-table-column prop="mode" label="模式" width="110" />
        <el-table-column label="规则数" width="90">
          <template #default="{ row }">{{ (row.permissions || []).length }}</template>
        </el-table-column>
        <el-table-column prop="description" label="描述" min-width="220" show-overflow-tooltip />
      </el-table>
      <el-empty v-else description="尚未加载 agent 列表" :image-size="60" />
    </el-card>

    <!-- 策略规则（policies）：编辑顶层 policies 数组（自包含组件，数据直接来自 opencode store）。
         原挂在通道页（T7）；通道页重写为 MCP 管理后挪入本页，与 permissions 同属访问控制语义 -->
    <el-card style="margin-top: 16px">
      <template #header>
        <span>策略规则（policies）</span>
      </template>
      <BindingRules />
    </el-card>
  </div>
</template>

<script setup>
// 权限规则页：编辑用户级 opencode.json 顶层 permissions（Permission.Ruleset 数组）。
// 实测依据（OpenCode 2.3.2，见 task-7-report）：顶层 permissions 是合法配置字段
// （schema 描述「Ordered tool permission rules applied to agent tool use」），
// 形状 [{ action, resource, effect }]，effect 支持 allow/deny/ask；保存复用插件 config.write 写路径。
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { useOpenCodeStore } from '../../stores/opencode.js'
import PermissionRulesTable from './PermissionRulesTable.vue'
import BindingRules from '../config/BindingRules.vue'

const opencodeStore = useOpenCodeStore()

const rulesTable = ref(null)
const loading = ref(false)
// 保存中标记：保存按钮 loading 态（与 BindingRules 的保存行为一致）
const saving = ref(false)
// 加载时的规则快照：与表格当前内容比较判断是否有未保存改动
const savedSnapshot = ref('')

const configParseFailed = computed(() => opencodeStore.loaded && !opencodeStore.configParsed)

// 顶层 permissions 规则（配置里没有该字段时为空数组=新建态）
const currentRules = computed(() => {
  const parsed = opencodeStore.configParsed
  if (!parsed || !Array.isArray(parsed.permissions)) return []
  return parsed.permissions
})

watch(currentRules, (val) => {
  savedSnapshot.value = JSON.stringify(val)
}, { immediate: true })

const rulesChanged = computed(() => {
  if (!rulesTable.value) return false
  // 表格组件的确认方法同时做形状校验（空 action/resource 阻断）
  const check = rulesTable.value.confirmRules()
  if (!check.ok) return false
  return JSON.stringify(check.rules) !== savedSnapshot.value
})

// 刷新：重拉配置原文与 agent 生效权限
async function refreshAll() {
  loading.value = true
  try {
    await Promise.all([
      opencodeStore.loadConfig(),
      opencodeStore.loadBuiltinAgents().catch(() => {
        // agent 列表加载失败不阻断配置刷新（对照区降级为空）
        return null
      })
    ])
  } catch (e) {
    ElMessage.error('加载失败: ' + e.message)
  } finally {
    loading.value = false
  }
}

// 保存：经 store.saveConfigField 写顶层 permissions（复用 config.write 路径）
async function saveRules() {
  const check = rulesTable.value.confirmRules()
  if (!check.ok) {
    ElMessage.warning(check.message)
    return
  }
  saving.value = true
  try {
    await opencodeStore.saveConfigField('permissions', check.rules)
    ElMessage.success('权限规则已保存，服务端热加载后生效')
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  } finally {
    saving.value = false
  }
}
</script>

<style scoped>
.permission-editor {
  max-width: 1200px;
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

.expand-body {
  padding: 8px 16px;
}

.muted {
  color: #909399;
  font-size: 13px;
}
</style>
