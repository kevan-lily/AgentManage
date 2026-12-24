<template>
  <el-card class="system-status-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon" :class="serviceStatusClass">●</span>
        <span class="header-title">系统状态</span>
        <el-button text size="small" @click="refreshStatus" :loading="loading">
          <el-icon><Refresh /></el-icon>
        </el-button>
      </div>
    </template>

    <div class="status-grid" v-loading="loading">
      <!-- 服务状态 -->
      <div class="status-item">
        <div class="status-icon" :class="serviceStatusClass">
          {{ connectionStore.isConnected ? '●' : '○' }}
        </div>
        <div class="status-info">
          <div class="status-label">服务状态</div>
          <div class="status-value" :class="serviceStatusClass">
            {{ serviceStatusText }}
          </div>
        </div>
      </div>

      <!-- 服务版本 -->
      <div class="status-item">
        <div class="status-icon model">🏷️</div>
        <div class="status-info">
          <div class="status-label">服务版本</div>
          <div class="status-value">{{ usageStore.info?.version || '未知' }}</div>
        </div>
      </div>

      <!-- 活跃会话 -->
      <div class="status-item">
        <div class="status-icon session">💬</div>
        <div class="status-info">
          <div class="status-label">活跃会话（24h）</div>
          <div class="status-value">{{ usageStore.activeCount }} 个</div>
        </div>
      </div>

      <!-- 今日 Token -->
      <div class="status-item">
        <div class="status-icon token">📊</div>
        <div class="status-info">
          <div class="status-label">今日 Token</div>
          <div class="status-value">{{ todayTokens }}</div>
        </div>
      </div>
    </div>

    <!-- 主机信息 -->
    <div class="host-bar" v-if="usageStore.info">
      <span class="host-label">主机</span>
      <span class="host-value">{{ usageStore.info.hostname }} · PID {{ usageStore.info.pid }}</span>
    </div>

    <!-- 连接延迟 -->
    <div class="latency-bar" v-if="usageStore.latency !== null">
      <span class="latency-label">响应延迟</span>
      <span class="latency-value" :class="latencyClass">{{ usageStore.latency }}ms</span>
    </div>

    <!-- 快速操作 -->
    <div class="quick-actions">
      <el-button size="small" @click="refreshStatus" :loading="loading">
        <el-icon><RefreshRight /></el-icon>
        刷新
      </el-button>
      <el-button size="small" @click="openConfig">
        <el-icon><Setting /></el-icon>
        配置
      </el-button>
    </div>
  </el-card>
</template>

<script setup>
import { computed, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { Refresh, RefreshRight, Setting } from '@element-plus/icons-vue'
import { useUsageStore } from '../../stores/usage'
import { useConnectionStore } from '../../stores/connection'
import { formatTokens } from '../../utils/usageAgg'

const router = useRouter()
const usageStore = useUsageStore()
const connectionStore = useConnectionStore()

const loading = computed(() => usageStore.loading)

// 今日 Token：服务端 activity 只有 steps 无按天 Token，故用最近会话按天聚合的今日值
const todayTokens = computed(() => formatTokens(usageStore.today?.totalTokens || 0))

// 服务状态样式与文案
const serviceStatusClass = computed(() => {
  if (connectionStore.isConnected) return 'success'
  if (connectionStore.status === 'connecting') return 'warning'
  return 'error'
})

const serviceStatusText = computed(() => {
  if (connectionStore.isConnected) return '运行中'
  if (connectionStore.status === 'connecting') return '连接中'
  if (connectionStore.status === 'auth_error') return '凭据错误'
  return '未连接'
})

// 延迟样式
const latencyClass = computed(() => {
  const latency = usageStore.latency
  if (!latency) return ''
  if (latency < 100) return 'fast'
  if (latency < 300) return 'normal'
  return 'slow'
})

// 刷新状态（用量 store 同时拉取 info 与延迟）
async function refreshStatus() {
  await usageStore.loadUsage()
}

// 打开配置页
function openConfig() {
  router.push('/config-basic')
}

// 自动刷新
let refreshInterval = null

onMounted(() => {
  refreshStatus()
  // 每 30 秒刷新一次
  refreshInterval = setInterval(refreshStatus, 30000)
})

onUnmounted(() => {
  if (refreshInterval) {
    clearInterval(refreshInterval)
  }
})
</script>

<style scoped>
.system-status-card {
  height: 100%;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header-icon {
  font-size: 12px;
  transition: color 0.3s;
}

.header-icon.success {
  color: #10b981;
}

.header-icon.error {
  color: #ef4444;
}

.header-icon.warning {
  color: #f59e0b;
}

.header-title {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
  flex: 1;
}

.status-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
  margin-bottom: 12px;
}

.status-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px;
  background: var(--am-bg-soft);
  border-radius: 8px;
}

.status-icon {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 18px;
  background: var(--am-border);
}

.status-icon.success {
  color: #10b981;
  background: #d1fae5;
}

.status-icon.error {
  color: #ef4444;
  background: #fee2e2;
}

.status-icon.warning {
  color: #f59e0b;
  background: #fef3c7;
}

.status-icon.model {
  background: #dbeafe;
}

.status-icon.session {
  background: #fef3c7;
}

.status-icon.token {
  background: #ede9fe;
}

.status-info {
  flex: 1;
  min-width: 0;
}

.status-label {
  font-size: 11px;
  color: var(--am-text-muted);
  margin-bottom: 2px;
}

.status-value {
  font-size: 13px;
  font-weight: 600;
  color: var(--am-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-value.success {
  color: #10b981;
}

.status-value.error {
  color: #ef4444;
}

/* 主机信息 */
.host-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: var(--am-bg-soft);
  border-radius: 6px;
  margin-bottom: 12px;
  font-size: 12px;
}

.host-label {
  color: var(--am-text-muted);
}

.host-value {
  color: var(--am-text-secondary);
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 延迟条 */
.latency-bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 12px;
  background: var(--am-bg-soft);
  border-radius: 6px;
  margin-bottom: 12px;
  font-size: 12px;
}

.latency-label {
  color: var(--am-text-muted);
}

.latency-value {
  font-weight: 600;
  font-family: 'SF Mono', monospace;
}

.latency-value.fast {
  color: #10b981;
}

.latency-value.normal {
  color: #f59e0b;
}

.latency-value.slow {
  color: #ef4444;
}

.quick-actions {
  display: flex;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--am-border-soft);
}

.quick-actions .el-button {
  flex: 1;
}

/* 夜间模式：状态图标彩色浅底转半透明同色底（html.dark 由 src/utils/theme.js 驱动），
   图标饱和色（#10b981/#ef4444/#f59e0b）昼夜一致保留 */
html.dark .status-icon.success {
  background: rgba(34, 197, 94, 0.16);
}

html.dark .status-icon.error {
  background: rgba(239, 68, 68, 0.16);
}

html.dark .status-icon.warning {
  background: rgba(245, 158, 11, 0.16);
}

html.dark .status-icon.model {
  background: rgba(59, 130, 246, 0.16);
}

html.dark .status-icon.session {
  background: rgba(245, 158, 11, 0.16);
}

html.dark .status-icon.token {
  background: rgba(139, 92, 246, 0.16);
}

html.dark .header-title {
  color: var(--am-text);
}
</style>
