<template>
  <el-card class="active-sessions-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">⚡</span>
          <span class="header-title">活跃会话</span>
          <span class="session-count" v-if="runningList.length > 0">{{ runningList.length }} 个运行中</span>
        </div>
        <el-button text size="small" @click="refresh" :loading="loading">
          <el-icon><Refresh /></el-icon>
        </el-button>
      </div>
    </template>

    <div class="session-list" v-if="runningList.length > 0">
      <div
        v-for="item in runningList"
        :key="item.id"
        class="session-row"
        :title="item.title || '未命名会话'"
        @click="openContext(item)"
      >
        <span class="run-dot" aria-hidden="true"></span>
        <span class="session-name">{{ item.title || '未命名会话' }}</span>
        <span class="session-time">{{ relativeTime(item.time?.created) }}</span>
        <el-tooltip content="点击查看对话上下文" placement="top">
          <el-icon class="session-open"><TopRight /></el-icon>
        </el-tooltip>
      </div>
    </div>
    <!-- 空态区分「加载失败」与「确实没有」，错误信息亮出来便于诊断 -->
    <div class="empty-hint is-error" v-else-if="loadError">加载失败：{{ loadError }}</div>
    <div class="empty-hint" v-else-if="!loading">当前没有运行中的会话</div>
    <div class="empty-hint" v-else>加载中…</div>

    <!-- 点击会话复用共享对话框看对话上下文 -->
    <SessionMessagesDialog v-model="dialogVisible" :session-id="activeId" :title="activeTitle" />
  </el-card>
</template>

<script setup>
// 活跃会话监控：client.session.active() 实时 running 列表（{sesId:{type}}），
// 标题/时间从 usageStore.sessions（session.list 数据）按 id 联查；点击复用 SessionMessagesDialog。
import { computed, onMounted, ref } from 'vue'
import { Refresh, TopRight } from '@element-plus/icons-vue'
import { useUsageStore } from '../../stores/usage'
import SessionMessagesDialog from '../project/SessionMessagesDialog.vue'

const usageStore = useUsageStore()
const loading = ref(false)
const loadError = ref('')
const dialogVisible = ref(false)
const activeId = ref('')
const activeTitle = ref('')

// 运行中会话 → 联查会话元数据（session.active 的键是 sesId，type==='running' 才算）
const runningList = computed(() => {
  const map = usageStore.activeSessionMap || {}
  const all = usageStore.sessions || []
  return Object.entries(map)
    .filter(([, state]) => state?.type === 'running')
    .map(([id]) => {
      const meta = all.find((s) => s.id === id)
      return { id, title: meta?.title || '', time: meta?.time || null }
    })
})

async function refresh() {
  loading.value = true
  loadError.value = ''
  try {
    // 存在性守卫：浏览器若缓存了旧版 usage store（无此方法），TypeError 会被捕获并显示，而非渲染中断
    if (typeof usageStore.loadActiveSessions !== 'function') {
      loadError.value = 'store 版本过旧（请硬刷新页面）'
      return
    }
    const err = await usageStore.loadActiveSessions()
    if (err) loadError.value = err
  } catch (err) {
    loadError.value = err?.message ?? String(err)
  } finally {
    loading.value = false
  }
}

function openContext(item) {
  activeId.value = item.id
  activeTitle.value = item.title
  dialogVisible.value = true
}

// 相对时间（对齐 ProjectStats 口径：刚刚/N 分钟前/N 小时前/N 天前）
function relativeTime(ms) {
  if (!ms || ms <= 0) return ''
  const diff = Date.now() - ms
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  return `${Math.floor(hour / 24)} 天前`
}

onMounted(() => {
  refresh()
})

defineExpose({ refresh })
</script>

<style scoped>
.active-sessions-card {
  border-radius: 12px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
}

.header-icon {
  font-size: 16px;
}

.header-title {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
}

.session-count {
  font-size: 11px;
  color: #16a34a;
  background: #f0fdf4;
  border: 1px solid #bbf7d0;
  border-radius: 10px;
  padding: 1px 8px;
}

.session-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-height: 220px;
  overflow-y: auto;
}

.session-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s;
}

.session-row:hover {
  background: #f8fafc;
}

.run-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #22c55e;
  flex-shrink: 0;
  animation: pulse 1.6s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { box-shadow: 0 0 0 0 rgba(34, 197, 94, 0.4); }
  50% { box-shadow: 0 0 0 5px rgba(34, 197, 94, 0); }
}

.session-name {
  flex: 0 1 auto;
  min-width: 0;
  font-size: 13px;
  color: #1f2937;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.session-time {
  margin-left: auto;
  font-size: 11px;
  color: #94a3b8;
  white-space: nowrap;
}

.session-open {
  color: #94a3b8;
  font-size: 14px;
  opacity: 0;
  transition: opacity 0.15s, color 0.15s;
}

.session-row:hover .session-open {
  opacity: 1;
  color: #3b82f6;
}

.empty-hint {
  padding: 18px 0;
  text-align: center;
  font-size: 12px;
  color: #94a3b8;
}

.empty-hint.is-error {
  color: #dc2626;
}
</style>
