<template>
  <div class="binding-rules">
    <div class="section-header">
      <span class="section-title">路由规则</span>
      <span class="section-desc">将消息路由到指定的 Agent</span>
    </div>
    
    <div class="rules-list" v-if="safeBindings.length > 0">
      <div 
        v-for="(binding, index) in safeBindings" 
        :key="index"
        class="rule-card"
        :class="{ 'is-active': activeRule === index }"
      >
        <div class="rule-header">
          <div class="rule-info">
            <span class="rule-channel">{{ binding.match.channel }}</span>
            <span class="rule-arrow">→</span>
            <span class="rule-target">{{ getAgentName(binding.agentId) }}</span>
            <el-tag :type="getRuleType(binding)" size="small">
              {{ getRuleTypeLabel(binding.type) }}
            </el-tag>
          </div>
          <div class="rule-actions">
            <el-button size="small" text @click="editRule(index)">编辑</el-button>
            <el-button size="small" text type="danger" @click="deleteRule(index)">删除</el-button>
          </div>
        </div>
      </div>
    </div>
    
    <el-empty v-else description="暂无路由规则" :image-size="60">
      <el-button type="primary" @click="addRule">添加规则</el-button>
    </el-empty>
    
    <el-button v-if="safeBindings.length > 0" class="add-button" @click="addRule">
      <el-icon><Plus /></el-icon>
      添加规则
    </el-button>
    
    <!-- 添加规则对话框 -->
    <el-dialog v-model="addDialogVisible" title="添加路由规则" width="500px">
      <el-form :model="newRule" label-width="100px">
        <el-form-item label="规则类型">
          <el-select v-model="newRule.type" style="width: 100%">
            <el-option label="路由 (默认)" value="route" />
            <el-option label="直接回复" value="reply" />
          </el-select>
        </el-form-item>
        
        <el-form-item label="匹配条件">
          <div class="match-conditions">
            <el-form-item label="通道">
              <el-select v-model="newRule.match.channel" style="width: 100%">
                <el-option
                  v-for="c in availableChannels"
                  :key="c.name"
                  :label="c.label"
                  :value="c.name"
                />
              </el-select>
            </el-form-item>
          </div>
        </el-form-item>
        
        <el-form-item label="目标 Agent">
          <el-select v-model="newRule.agentId" style="width: 100%">
            <el-option
              v-for="agent in availableAgents"
              :key="agent.id"
              :label="agent.name || agent.id"
              :value="agent.id"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="addDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveRule" :disabled="!newRule.type || !newRule.match.channel || !newRule.agentId">
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Edit, Delete, Rank } from '@element-plus/icons-vue'

const props = defineProps({
  bindings: {
    type: Array,
    default: () => []
  },
  agents: {
    type: Array,
    default: () => []
  },
  channels: {
    type: Array,
    default: () => []
  }
})

const emit = defineEmits(['update', 'change'])

const store = useOpenClawStore()

const activeRule = ref(null)
const addDialogVisible = ref(false)
const editingIndex = ref(-1)
const newRule = ref({
  type: 'route',
  match: { channel: '' },
  agentId: ''
})

// 安全获取 bindings
const safeBindings = computed(() => props.bindings || [])

// 可用的 agents
const availableAgents = computed(() => props.agents || [])

// 可用的 channels
const availableChannels = computed(() => {
  return props.channels.map(c => ({
    name: c.name,
    label: getChannelDisplayName(c.name)
  }))
})

// 添加规则
function addRule() {
  newRule.value = {
    type: 'route',
    match: { channel: '' },
    agentId: ''
  }
  editingIndex.value = -1
  addDialogVisible.value = true
}

// 编辑规则
function editRule(index) {
  const binding = safeBindings.value[index]
  newRule.value = {
    type: binding.type || 'route',
    match: { ...binding.match },
    agentId: binding.agentId
  }
  editingIndex.value = index
  addDialogVisible.value = true
}

// 删除规则
async function deleteRule(index) {
  try {
    await ElMessageBox.confirm('确定删除该规则？', '确认', {
      type: 'warning'
    })
    const newBindings = [...safeBindings.value]
    newBindings.splice(index, 1)
    emit('update', newBindings)
    ElMessage.success('规则已删除')
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error('删除失败: ' + e.message)
    }
  }
}

// 获取规则类型
function getRuleType(binding) {
  return binding.type === 'reply' ? 'success' : 'primary'
}

// 获取规则类型标签
function getRuleTypeLabel(type) {
  const labels = {
    'route': '路由',
    'reply': '直接回复'
  }
  return labels[type] || type
}

// 获取通道显示名称
function getChannelDisplayName(name) {
  const names = {
    'feishu': '飞书',
    'openclaw-weixin': '微信',
    'telegram': 'Telegram',
    'discord': 'Discord',
    'slack': 'Slack'
  }
  return names[name] || name
}

// 获取 Agent 名称
function getAgentName(agentId) {
  const agent = props.agents.find(a => a.id === agentId)
  return agent?.name || agentId
}

// 保存规则
async function saveRule() {
  if (!newRule.value.type || !newRule.value.match.channel) {
    ElMessage.warning('请选择匹配通道')
    return
  }
  
  if (!newRule.value.agentId) {
    ElMessage.warning('请选择目标 Agent')
    return
  }
  
  try {
    const newBindings = [...safeBindings.value]
    if (editingIndex.value === -1) {
      // 新增
      newBindings.push({ ...newRule.value })
    } else {
      // 编辑
      newBindings[editingIndex.value] = { ...newRule.value }
    }
    
    emit('update', newBindings)
    addDialogVisible.value = false
    ElMessage.success(editingIndex.value === -1 ? '规则已添加' : '规则已更新')
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}
</script>

<style scoped>
.binding-rules {
  margin-top: 8px;
}

.section-header {
  display: flex;
  align-items: center;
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
  margin-left: 8px;
}

.rules-list {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.rule-card {
  background: white;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 12px;
  transition: all 0.2s;
}

.rule-card.is-active {
  border-color: #3b82f6;
  background: #eff6ff;
}

.rule-card:hover {
  border-color: #d1d5db;
}

.rule-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.rule-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rule-channel {
  font-size: 14px;
  font-weight: 500;
  color: #3b82f6;
}

.rule-arrow {
  color: #9ca3af;
}

.rule-target {
  font-size: 14px;
  color: #6b7280;
}

.rule-actions {
  display: flex;
  gap: 4px;
}

.add-button {
  width: 100%;
  border-style: dashed;
  margin-top: 12px;
}

.match-conditions {
  width: 100%;
}
</style>
