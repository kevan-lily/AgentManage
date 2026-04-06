<template>
  <div class="binding-rules">
    <div class="section-header">
      <span class="section-title">路由规则</span>
      <span class="section-desc">将消息路由到指定的 Agent</span>
    </div>
    
    <div class="rules-list" v-if="bindings.length > 0">
      <div 
        v-for="(binding, index) in bindings" 
        :key="index"
        class="rule-card"
        :class="{ 'is-active': activeRule === index }"
      >
        <div class="rule-header">
          <div class="rule-info">
            <span class="rule-channel">{{ binding.match.channel }}</span>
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
      </el-collapse-item>
    </el-collapse>
    
    <el-empty v-else description="暂无路由规则" :image-size="60">
      <el-button type="primary" @click="$emit('add')">添加规则</el-button>
    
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
                  :label="c.name"
                  :value="c.name"
                />
              </el-select>
            </el-form-item>
          </el-form-item>
            <el-select v-model="newRule.match.agentId" style="width: 100%">
                <el-option
                  v-for="agent in availableAgents"
                  :key="agent.id"
                  :label="agent.name || agent.id"
                  :value="agent.id"
                />
              </el-select>
            </el-form-item>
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
import { ref, computed, from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { Plus, Edit, Delete, Rank, from '@element-plus/icons-vue'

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

const addDialogVisible = ref(false)
const newRule = ref({
  type: 'route',
  match: { channel: '' },
  agentId: '',
  editBinding.value = ref(-1)

// 初始化
if (props.bindings.length > 0) {
  editBinding.value = props.bindings[0]
}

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
  addDialogVisible.value = true
}

// 获取规则类型标签
function getRuleTypeLabel(type) {
  const labels = {
    'route': '路由到指定 Agent',
    'reply': '直接回复'
  }
  return labels[type] || type
}

// 获取通道显示名称
function getChannelDisplayName(name) {
  const names = {
    'feishu': '飞书',
    'openclaw-weixin': '微信'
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
    const newBindings = [...props.bindings]
    if (editingBinding.value !== -1) {
      newBindings.push(newRule.value)
    } else {
      const index = newBindings.findIndex(b => 
        b.match.channel === newRule.value.match.channel && 
        b.agentId === newRule.value.agentId
      )
      if (index >= 0) {
        newBindings[index] = newRule.value
      } else {
        newBindings.push(newRule.value)
      }
    }
    
    emit('update', newBindings)
    addDialogVisible.value = false
    ElMessage.success('规则已添加')
  } catch (e) {
    ElMessage.error('添加失败: ' + e.message)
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

.section-icon {
  font-size: 18px;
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
  margin-bottom: 8px;
}

.rule-channel {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rule-channel-name {
  font-size: 14px;
  font-weight: 500;
  color: #3b82f6;
}

.rule-arrow {
  color: #9ca3af;
}

.rule-target {
  display: flex;
  align-items: center;
  gap: 8px;
}

.rule-target-name {
  font-size: 14px;
  color: #6b7280;
}

.rule-type {
  font-size: 12px;
  padding: 4px 8px;
  background: #dbeafe;
  color: #3b82f6;
  border-radius: 4px;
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
</style>
