<template>
  <div class="model-card" :class="{ 'is-default': isDefault }">
    <div class="card-header">
      <div class="model-info">
        <span class="model-name">{{ alias || model.name || model.id.split('/').pop() }}</span>
        <el-tag v-if="isDefault" size="small" type="success">默认</el-tag>
      </div>
      <el-dropdown trigger="click" @command="handleCommand">
        <el-button size="small" circle>
          <el-icon><MoreFilled /></el-icon>
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="edit">编辑</el-dropdown-item>
            <el-dropdown-item command="default" v-if="!isDefault">设为默认</el-dropdown-item>
            <el-dropdown-item command="delete" divided>删除</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>
    
    <div class="model-id">{{ model.id }}</div>
    
    <div class="model-tags">
      <el-tag v-if="model.reasoning" size="small" type="warning">
        <el-icon><Cpu /></el-icon>
        Reasoning
      </el-tag>
      <el-tag v-if="hasCache" size="small" type="info">
        <el-icon><Coin /></el-icon>
        缓存
      </el-tag>
      <el-tag v-if="model.contextWindow" size="small">
        {{ formatContext(model.contextWindow) }}
      </el-tag>
    </div>
    
    <div class="model-stats">
      <div class="stat-item" v-if="model.contextWindow">
        <span class="stat-label">上下文</span>
        <span class="stat-value">{{ formatNumber(model.contextWindow) }}</span>
      </div>
      <div class="stat-item" v-if="model.maxTokens">
        <span class="stat-label">最大输出</span>
        <span class="stat-value">{{ formatNumber(model.maxTokens) }}</span>
      </div>
    </div>
    
    <div class="card-actions" v-if="!isDefault">
      <el-button size="small" type="primary" text @click="$emit('set-default')">
        设为默认
      </el-button>
    </div>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { MoreFilled, Cpu, Coin } from '@element-plus/icons-vue'

const props = defineProps({
  model: {
    type: Object,
    required: true
  },
  isDefault: {
    type: Boolean,
    default: false
  },
  alias: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['edit', 'delete', 'set-default'])

// 是否有缓存配置
const hasCache = computed(() => {
  const cost = props.model.cost
  return cost && (cost.cacheRead > 0 || cost.cacheWrite > 0)
})

// 格式化上下文大小
function formatContext(tokens) {
  if (tokens >= 1000000) {
    return `${(tokens / 1000000).toFixed(1)}M`
  } else if (tokens >= 1000) {
    return `${(tokens / 1000).toFixed(0)}K`
  }
  return tokens
}

// 格式化数字
function formatNumber(num) {
  if (num >= 1000000) {
    return `${(num / 1000000).toFixed(1)}M`
  } else if (num >= 1000) {
    return `${(num / 1000).toFixed(0)}K`
  }
  return num
}

// 处理命令
function handleCommand(command) {
  switch (command) {
    case 'edit':
      emit('edit')
      break
    case 'default':
      emit('set-default')
      break
    case 'delete':
      emit('delete')
      break
  }
}
</script>

<style scoped>
.model-card {
  background: white;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 14px;
  transition: all 0.2s ease;
}

.model-card:hover {
  border-color: #3b82f6;
  box-shadow: 0 2px 8px rgba(59, 130, 246, 0.1);
}

.model-card.is-default {
  border-color: #10b981;
  background: linear-gradient(135deg, #f0fdf4 0%, #ecfdf5 100%);
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  margin-bottom: 6px;
}

.model-info {
  display: flex;
  align-items: center;
  gap: 8px;
}

.model-name {
  font-size: 15px;
  font-weight: 600;
  color: #1f2937;
}

.model-id {
  font-size: 11px;
  color: #9ca3af;
  font-family: 'SF Mono', Monaco, monospace;
  margin-bottom: 8px;
}

.model-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}

.model-tags .el-tag {
  display: flex;
  align-items: center;
  gap: 4px;
}

.model-stats {
  display: flex;
  gap: 16px;
  padding-top: 10px;
  border-top: 1px solid #f3f4f6;
}

.stat-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.stat-label {
  font-size: 11px;
  color: #9ca3af;
}

.stat-value {
  font-size: 13px;
  font-weight: 600;
  color: #374151;
  font-family: 'SF Mono', Monaco, monospace;
}

.card-actions {
  display: flex;
  justify-content: flex-end;
  padding-top: 10px;
  border-top: 1px solid #f3f4f6;
  margin-top: 10px;
}
</style>
