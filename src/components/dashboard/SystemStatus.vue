<template>
  <el-card class="system-status-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">🟢</span>
        <span class="header-title">系统状态</span>
        <el-button text size="small" @click="refreshStatus" :loading="loading">
          <el-icon><Refresh /></el-icon>
        </el-button>
      </div>
    </template>
    
    <div class="status-grid" v-loading="loading">
      <!-- Gateway 状态 -->
      <div class="status-item">
        <div class="status-icon" :class="status.gateway === 'running' ? 'success' : 'error'">
          {{ status.gateway === 'running' ? '●' : '○' }}
        </div>
        <div class="status-info">
          <div class="status-label">Gateway</div>
          <div class="status-value" :class="status.gateway === 'running' ? 'success' : 'error'">
            {{ status.gateway === 'running' ? '运行中' : '已停止' }}
          </div>
        </div>
      </div>
      
      <!-- 当前模型 -->
      <div class="status-item">
        <div class="status-icon model">🤖</div>
        <div class="status-info">
          <div class="status-label">当前模型</div>
          <div class="status-value">{{ status.model || '未设置' }}</div>
        </div>
      </div>
      
      <!-- 活跃会话 -->
      <div class="status-item">
        <div class="status-icon session">💬</div>
        <div class="status-info">
          <div class="status-label">活跃会话</div>
          <div class="status-value">{{ status.activeSessions }} 个</div>
        </div>
      </div>
      
      <!-- Token 消耗 -->
      <div class="status-item">
        <div class="status-icon token">📊</div>
        <div class="status-info">
          <div class="status-label">今日 Token</div>
          <div class="status-value">{{ formatNumber(status.todayTokens) }}</div>
        </div>
      </div>
    </div>
    
    <!-- 快速操作 -->
    <div class="quick-actions">
      <el-button size="small" @click="openTerminal">
        <el-icon><Monitor /></el-icon>
        终端
      </el-button>
      <el-button size="small" @click="viewLogs">
        <el-icon><Document /></el-icon>
        日志
      </el-button>
      <el-button size="small" @click="openConfig">
        <el-icon><Setting /></el-icon>
        配置
      </el-button>
    </div>
  </el-card>
</template>

<script setup>
import { ref, onMounted, onUnmounted } from 'vue'
import { useRouter } from 'vue-router'
import { Refresh, Monitor, Document, Setting } from '@element-plus/icons-vue'
import { useOpenClawStore } from '../../stores/openclaw'

const router = useRouter()
const store = useOpenClawStore()

const loading = ref(false)

const status = ref({
  gateway: 'running',
  model: 'zai/glm5',
  activeSessions: 3,
  todayTokens: 12450
})

// 刷新状态
async function refreshStatus() {
  loading.value = true
  
  try {
    // 从 store 获取配置信息
    if (store.loaded) {
      status.value.model = store.defaultModel || '未设置'
    }
    
    // 模拟获取状态（实际应该调用 openclaw status）
    await new Promise(resolve => setTimeout(resolve, 500))
    
    // 这里可以接入实际的状态检查
    // const result = await window.api?.getSystemStatus()
  } catch (err) {
    console.error('获取系统状态失败:', err)
  } finally {
    loading.value = false
  }
}

// 格式化数字
function formatNumber(num) {
  if (!num) return '0'
  if (num >= 1000000) return (num / 1000000).toFixed(1) + 'M'
  if (num >= 1000) return (num / 1000).toFixed(1) + 'K'
  return num.toString()
}

// 打开终端
function openTerminal() {
  // 可以触发打开终端的操作
  console.log('打开终端')
}

// 查看日志
function viewLogs() {
  console.log('查看日志')
}

// 打开配置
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
  font-size: 14px;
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
  background: #f9fafb;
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
  background: #e5e7eb;
}

.status-icon.success {
  color: #10b981;
  background: #d1fae5;
}

.status-icon.error {
  color: #ef4444;
  background: #fee2e2;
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
  color: #9ca3af;
  margin-bottom: 2px;
}

.status-value {
  font-size: 13px;
  font-weight: 600;
  color: #374151;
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

.quick-actions {
  display: flex;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid #f3f4f6;
}

.quick-actions .el-button {
  flex: 1;
}
</style>
