<template>
  <div class="model-card" :class="{ 'is-default': isDefault, 'is-disabled': model.disabled }">
    <div class="card-header">
      <div class="model-info">
        <span class="model-name">{{ model.name || modelId }}</span>
        <el-tag v-if="isDefault" size="small" type="success">默认</el-tag>
        <el-tag v-if="model.disabled" size="small" type="danger">已停用</el-tag>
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

    <div class="model-id">{{ providerId }}/{{ modelId }}</div>

    <div class="model-stats">
      <div class="stat-item" v-if="model.limit && model.limit.context">
        <span class="stat-label">上下文</span>
        <span class="stat-value">{{ formatTokens(model.limit.context) }}</span>
      </div>
      <div class="stat-item" v-if="model.limit && model.limit.output">
        <span class="stat-label">最大输出</span>
        <span class="stat-value">{{ formatTokens(model.limit.output) }}</span>
      </div>
    </div>

    <div class="card-actions">
      <el-button v-if="!isDefault" size="small" type="primary" text @click="$emit('set-default')">
        设为默认
      </el-button>
    </div>
  </div>
</template>

<script setup>
// 模型卡片（展示组件，不依赖 store）：展示 provider.models 字典里的单个模型条目。
// OpenCode 语义：models 是 { modelID: 条目 } 对象字典，条目形状见官方 Config.ModelEncoded
// （本卡片只展示常用字段 name / disabled / limit.context / limit.output）。
// 编辑副本由父组件传入，本组件只发事件不动数据。
import { MoreFilled } from '@element-plus/icons-vue'

const props = defineProps({
  // 模型条目对象（Config.ModelEncoded 的用户子集；表单外字段由编辑对话框原样保留）
  model: { type: Object, required: true },
  // 模型 ID（providers.<id>.models 字典的键名）
  modelId: { type: String, required: true },
  // 所属 providerID（展示 providerID/modelID 完整路径用）
  providerId: { type: String, default: '' },
  // 是否为当前默认模型（顶层 model 字段归一化后比对）
  isDefault: { type: Boolean, default: false }
})

const emit = defineEmits(['edit', 'delete', 'set-default'])

// token 数格式化：万级以上用 K/M 缩写
function formatTokens(num) {
  if (num >= 1000000) return `${(num / 1000000).toFixed(1)}M`
  if (num >= 1000) return `${(num / 1000).toFixed(0)}K`
  return num
}

function handleCommand(command) {
  if (command === 'edit') emit('edit')
  else if (command === 'default') emit('set-default')
  else if (command === 'delete') emit('delete')
}
</script>

<style scoped>
.model-card {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  padding: 14px;
  transition: border-color 0.2s ease, box-shadow 0.2s ease;
}

.model-card:hover {
  border-color: var(--el-color-primary-light-5);
  box-shadow: var(--el-box-shadow-light);
}

.model-card.is-default {
  border-color: var(--el-color-success-light-5);
  background: var(--el-color-success-light-9);
}

.model-card.is-disabled {
  opacity: 0.55;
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
  min-width: 0;
}

.model-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.model-id {
  font-size: 11px;
  color: var(--el-text-color-secondary);
  font-family: var(--el-font-family, monospace);
  margin-bottom: 8px;
}

.model-stats {
  display: flex;
  gap: 16px;
  min-height: 20px;
}

.stat-item {
  display: flex;
  flex-direction: column;
}

.stat-label {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.stat-value {
  font-size: 13px;
  color: var(--el-text-color-primary);
}

.card-actions {
  min-height: 24px;
  display: flex;
  justify-content: flex-end;
}
</style>
