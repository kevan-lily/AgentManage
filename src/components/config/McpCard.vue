<template>
  <div class="mcp-card" :class="{ 'is-disabled': serverDisabled, 'is-bad': server.bad }">
    <!-- 配置异常指示器（形状非法，服务端会剥掉该条目） -->
    <div v-if="server.bad" class="bad-indicator">
      <el-icon><WarningFilled /></el-icon>
      配置异常
    </div>

    <div class="card-header">
      <div class="server-info">
        <span class="server-icon">{{ serverIcon }}</span>
        <div class="server-meta">
          <span class="server-name">{{ server.name }}</span>
          <div class="server-tags">
            <el-tag :type="typeTagType" size="small">{{ typeLabel }}</el-tag>
            <el-tag v-if="!server.bad" :type="serverDisabled ? 'info' : 'success'" size="small">
              {{ serverDisabled ? '已禁用' : '已启用' }}
            </el-tag>
          </div>
        </div>
      </div>
      <el-dropdown trigger="click" @command="handleCommand">
        <el-button size="small" circle>
          <el-icon><MoreFilled /></el-icon>
        </el-button>
        <template #dropdown>
          <el-dropdown-menu>
            <el-dropdown-item command="edit">编辑</el-dropdown-item>
            <el-dropdown-item v-if="!server.bad" command="toggle">
              {{ serverDisabled ? '启用' : '禁用' }}
            </el-dropdown-item>
            <el-dropdown-item command="delete" divided>删除</el-dropdown-item>
          </el-dropdown-menu>
        </template>
      </el-dropdown>
    </div>

    <div class="card-body">
      <!-- 配置异常条目：显示原因，不展示字段摘要 -->
      <div v-if="server.bad" class="config-item">
        <span class="config-label">异常原因</span>
        <span class="config-value error-text">{{ server.error }}</span>
      </div>

      <template v-else>
        <!-- local 条目：命令摘要（command 数组首项 + 其余参数） -->
        <div class="config-item" v-if="server.type === 'local'">
          <span class="config-label">命令</span>
          <span class="config-value mono">{{ commandSummary }}</span>
        </div>
        <!-- remote 条目：URL -->
        <div class="config-item" v-if="server.type === 'remote'">
          <span class="config-label">URL</span>
          <span class="config-value mono">{{ server.config.url }}</span>
        </div>
        <!-- 环境变量数量（local） -->
        <div class="config-item" v-if="envCount > 0">
          <span class="config-label">环境变量</span>
          <span class="config-value">{{ envCount }} 项</span>
        </div>
        <!-- 运行时连接状态（来自 GET /api/mcp；配置里没有的条目不显示） -->
        <div class="config-item" v-if="runtimeStatus">
          <span class="config-label">连接状态</span>
          <span class="config-value">
            <el-tag :type="runtimeTagType" size="small">{{ runtimeLabel }}</el-tag>
          </span>
        </div>
        <!-- 运行时失败原因 -->
        <div class="config-item" v-if="runtimeError">
          <span class="config-label">失败原因</span>
          <span class="config-value error-text">{{ runtimeError }}</span>
        </div>
      </template>
    </div>

    <div class="card-footer">
      <el-button size="small" text @click="handleCommand('edit')">
        <el-icon><Edit /></el-icon>
        编辑
      </el-button>
      <el-button
        v-if="!server.bad"
        size="small"
        text
        :type="serverDisabled ? 'success' : 'warning'"
        @click="handleCommand('toggle')"
      >
        {{ serverDisabled ? '启用' : '禁用' }}
      </el-button>
      <el-button size="small" text type="danger" @click="handleCommand('delete')">
        <el-icon><Delete /></el-icon>
        删除
      </el-button>
    </div>
  </div>
</template>

<script setup>
// 单个 MCP 服务器卡片（OpenCode 语义）：
// - server：store.mcpServersView 的规范化条目 { name, type, config, bad, error? }
// - runtime：GET /api/mcp 的运行时状态条目（{ name, status: { status, error? } }），没有则为 null
// - 保存统一走父组件的保存链路（store.saveMcpServers → saveConfigField），本组件只发事件
import { computed } from 'vue'
import { MoreFilled, Edit, Delete, WarningFilled } from '@element-plus/icons-vue'

const props = defineProps({
  server: {
    type: Object,
    required: true
  },
  runtime: {
    type: Object,
    default: null
  }
})

const emit = defineEmits(['edit', 'toggle', 'delete'])

// 启用状态：官方字段是 disabled（可选布尔，缺省 = 启用）
const serverDisabled = computed(() => props.server.bad ? false : !!props.server.config.disabled)

// 类型标签
const typeLabel = computed(() => {
  if (props.server.bad) return '异常'
  return props.server.type === 'local' ? '本地 stdio' : props.server.type === 'remote' ? '远程 HTTP' : props.server.type
})
const typeTagType = computed(() => {
  if (props.server.bad) return 'danger'
  return props.server.type === 'local' ? 'primary' : props.server.type === 'remote' ? 'warning' : 'info'
})

// 卡片图标：按类型区分，异常条目统一警告色
const serverIcon = computed(() => {
  if (props.server.bad) return '⚠️'
  return props.server.type === 'remote' ? '🌐' : '🖥️'
})

// local 命令摘要：首项是可执行命令，其余为参数（command: string[]，官方 schema）
const commandSummary = computed(() => {
  const command = Array.isArray(props.server.config.command) ? props.server.config.command : []
  return command.join(' ') || '（空命令）'
})

// 环境变量数量（local 条目的 environment: Record<string, string>）
const envCount = computed(() => {
  const env = props.server.config.environment
  return env && typeof env === 'object' && !Array.isArray(env) ? Object.keys(env).length : 0
})

// 运行时状态映射（GET /api/mcp 的 status 联合：connected/pending/disabled/failed/needs_auth）
const runtimeStatus = computed(() => (props.runtime && props.runtime.status ? props.runtime.status.status : ''))
const runtimeError = computed(() => (props.runtime && props.runtime.status ? props.runtime.status.error || '' : ''))
const runtimeLabel = computed(() => {
  const labels = {
    connected: '已连接',
    pending: '连接中',
    disabled: '已停用',
    failed: '失败',
    needs_auth: '需要认证'
  }
  return labels[runtimeStatus.value] || runtimeStatus.value
})
const runtimeTagType = computed(() => {
  const types = { connected: 'success', pending: 'info', disabled: 'info', failed: 'danger', needs_auth: 'warning' }
  return types[runtimeStatus.value] || 'info'
})

function handleCommand(command) {
  if (command === 'edit') emit('edit', props.server)
  else if (command === 'toggle') emit('toggle', props.server)
  else if (command === 'delete') emit('delete', props.server)
}
</script>

<style scoped>
.mcp-card {
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-light);
  border-radius: 12px;
  transition: all 0.2s ease;
  position: relative;
}

.mcp-card:hover {
  border-color: var(--el-color-primary-light-5);
  box-shadow: var(--el-box-shadow-light);
}

.mcp-card.is-disabled {
  opacity: 0.6;
}

.mcp-card.is-bad {
  border-color: var(--el-color-danger-light-5);
}

/* 配置异常指示器 */
.bad-indicator {
  position: absolute;
  top: 0;
  right: 0;
  background: var(--el-color-danger);
  color: #fff;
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
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.server-info {
  display: flex;
  align-items: center;
  gap: 12px;
}

.server-icon {
  font-size: 26px;
}

.server-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.server-name {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  font-family: var(--el-font-family, monospace);
}

.server-tags {
  display: flex;
  gap: 6px;
}

.card-body {
  padding: 8px 16px;
  min-height: 52px;
}

.config-item {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  padding: 8px 0;
  border-bottom: 1px solid var(--el-fill-color-lighter);
}

.config-item:last-child {
  border-bottom: none;
}

.config-label {
  font-size: 13px;
  color: var(--el-text-color-secondary);
  flex-shrink: 0;
}

.config-value {
  font-size: 13px;
  color: var(--el-text-color-primary);
  font-weight: 500;
  text-align: right;
  word-break: break-all;
}

.config-value.mono {
  font-family: var(--el-font-family, monospace);
}

.error-text {
  color: var(--el-color-danger);
}

.card-footer {
  display: flex;
  gap: 8px;
  padding: 10px 16px;
  border-top: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-lighter);
  border-radius: 0 0 12px 12px;
}
</style>
