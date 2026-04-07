<template>
  <div class="channel-card" :class="{ 'is-disabled': !isEnabled }">
    <!-- 当前使用指示器 -->
    <div v-if="isCurrent" class="current-indicator">
      <el-icon><Connection /></el-icon>
      当前使用
    </div>
    
    <div class="card-header">
      <div class="channel-info">
        <span class="channel-icon">{{ getChannelIcon(channel.name) }}</span>
        <div class="channel-meta">
          <span class="channel-name">{{ getChannelDisplayName(channel.name) }}</span>
          <el-tag :type="isEnabled ? 'success' : 'info'" size="small">
            {{ isEnabled ? '已启用' : '已禁用' }}
          </el-tag>
        </div>
      </div>
      <el-dropdown trigger="click" @command="handleCommand">
        <el-button size="small" circle>
          <el-icon><MoreFilled /></el-icon>
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="edit">编辑</el-dropdown-item>
            <el-dropdown-item command="toggle">
              {{ isEnabled ? '禁用' : '启用' }}
            </el-dropdown-item>
            <el-dropdown-item command="test">测试连接</el-dropdown-item>
            <el-dropdown-item command="delete" divided>删除</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
    
    <div class="card-body">
      <!-- 飞书配置 -->
      <template v-if="channel.name === 'feishu'">
        <div class="config-item">
          <span class="config-label">App ID</span>
          <span class="config-value">{{ maskSecret(channel.appId, 8) }}</span>
        </div>
        <div class="config-item">
          <span class="config-label">连接模式</span>
          <span class="config-value">{{ channel.connectionMode || 'websocket' }}</span>
        </div>
        <div class="config-item">
          <span class="config-label">私聊策略</span>
          <span class="config-value">{{ getPolicyLabel(channel.dmPolicy) }}</span>
        </div>
        <div class="config-item">
          <span class="config-label">群聊策略</span>
          <span class="config-value">{{ getPolicyLabel(channel.groupPolicy) }}</span>
        </div>
      </template>
      
      <!-- 微信配置 -->
      <template v-else-if="channel.name === 'openclaw-weixin'">
        <div class="config-item">
          <span class="config-label">通道类型</span>
          <span class="config-value">微信机器人</span>
        </div>
        <div class="config-item">
          <span class="config-label">配置状态</span>
          <span class="config-value">{{ channel.channelConfigUpdatedAt ? '已配置' : '待配置' }}</span>
        </div>
      </template>
      
      <!-- 通用配置 -->
      <div class="config-item">
        <span class="config-label">需要 @ 提及</span>
        <el-tag :type="channel.requireMention ? 'success' : 'info'" size="small">
          {{ channel.requireMention ? '是' : '否' }}
        </el-tag>
      </div>
      <div class="config-item" v-if="channel.typingIndicator !== undefined">
        <span class="config-label">输入指示器</span>
        <el-tag :type="channel.typingIndicator ? 'success' : 'info'" size="small">
          {{ channel.typingIndicator ? '开启' : '关闭' }}
        </el-tag>
      </div>
    </div>
    
    <div class="card-footer">
      <el-button size="small" text @click="$emit('edit', channel)">
        <el-icon><Edit /></el-icon>
        编辑
      </el-button>
      <el-button 
        size="small" 
        text 
        :type="isEnabled ? 'warning' : 'success'"
        @click="$emit('toggle', channel)"
      >
        {{ isEnabled ? '禁用' : '启用' }}
      </el-button>
      <el-button 
        size="small" 
        text 
        type="primary"
        @click="$emit('test', channel)"
      >
        <el-icon><Connection /></el-icon>
        测试
      </el-button>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { MoreFilled, Edit, Connection } from '@element-plus/icons-vue'

const props = defineProps({
  channel: {
    type: Object,
    required: true
  },
  plugin: {
    type: Object,
    default: null
  },
  isCurrent: {
    type: Boolean,
    default: false
  }
})

const emit = defineEmits(['edit', 'toggle', 'test', 'delete'])

// 优先使用 plugin.enabled，其次使用 channel.enabled
const isEnabled = computed(() => {
  return props.plugin?.enabled ?? props.channel.enabled ?? true
})

// 获取通道图标
function getChannelIcon(name) {
  const icons = {
    'feishu': '📌',
    'openclaw-weixin': '💬',
    'telegram': '✈️',
    'discord': '🎮',
    'slack': '💼'
  }
  return icons[name] || '📡'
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

// 策略标签
function getPolicyLabel(policy) {
  const labels = {
    'pairing': '需配对',
    'allowlist': '白名单',
    'allow': '允许所有',
    'deny': '拒绝',
    'open': '开放'
  }
  return labels[policy] || policy
}

// 遮罩敏感信息
function maskSecret(str, showChars = 8) {
  if (!str) return '未设置'
  if (str.length <= showChars) return str
  return str.substring(0, showChars) + '•••'
}

// 处理命令
function handleCommand(command) {
  switch (command) {
    case 'edit':
      emit('edit', props.channel)
      break
    case 'toggle':
      emit('toggle', props.channel)
      break
    case 'test':
      emit('test', props.channel)
      break
    case 'delete':
      emit('delete', props.channel)
      break
  }
}
</script>

<style scoped>
.channel-card {
  background: white;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  transition: all 0.2s ease;
  position: relative;
}

.channel-card:hover {
  border-color: #3b82f6;
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.1);
}

.channel-card.is-disabled {
  opacity: 0.6;
  background: #fafafa;
}

/* 当前使用指示器 */
.current-indicator {
  position: absolute;
  top: 0;
  right: 0;
  background: linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%);
  color: white;
  font-size: 12px;
  padding: 4px 12px;
  border-radius: 0 12px 0 8px;
  display: flex;
  align-items: center;
  gap: 4px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  padding: 16px 16px 12px;
  border-bottom: 1px solid #f3f4f6;
}

.channel-info {
  display: flex;
  align-items: center;
  gap: 12px;
}

.channel-icon {
  font-size: 28px;
}

.channel-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.channel-name {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}

.card-body {
  padding: 12px 16px;
}

.config-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid #f9fafb;
}

.config-item:last-child {
  border-bottom: none;
}

.config-label {
  font-size: 13px;
  color: #6b7280;
}

.config-value {
  font-size: 13px;
  color: #1f2937;
  font-weight: 500;
}

.card-footer {
  display: flex;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid #f3f4f6;
  background: #fafafa;
  border-radius: 0 0 12px 12px;
}
</style>
