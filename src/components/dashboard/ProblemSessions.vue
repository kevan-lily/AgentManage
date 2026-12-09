<template>
  <!-- 失败/中断会话为空（含用量数据不可用）时整卡隐藏，不占展示位置 -->
  <el-card v-if="visible" class="problem-sessions-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">⚠️</span>
        <span class="header-title">失败 / 中断会话</span>
        <span class="count-badge">{{ problems.length }}</span>
      </div>
    </template>
    <div class="session-list">
      <div class="session-item" v-for="s in problems" :key="s.id">
        <el-tag size="small" :type="s.outcome === 'failed' ? 'danger' : 'warning'" class="outcome-tag">
          {{ s.outcome === 'failed' ? '失败' : '中断' }}
        </el-tag>
        <span class="session-text" :title="s.title || '未命名会话'">{{ s.title || '未命名会话' }}</span>
        <span class="session-time">{{ formatTime(s.time?.updated) }}</span>
      </div>
    </div>
  </el-card>
</template>
<script setup>
import { computed } from 'vue'
import { useUsageStore } from '../../stores/usage'
import { sessionsOfDay, localDate } from '../../utils/usageAgg'
const usageStore = useUsageStore()
// 今日会话（更新时间倒序）
const todaySessions = computed(() => sessionsOfDay(usageStore.sessions, localDate(Date.now())))
// 失败与中断会话（outcome 缺失视为未标注，计入成功侧、不计入这里）
const problems = computed(() =>
  todaySessions.value.filter(s => s.outcome === 'failed' || s.outcome === 'interrupted')
)
// 展示可见性：无问题会话或用量数据不可用时整卡隐藏（数据由 usageStore 驱动，跟随其现有语义）
const visible = computed(() => !usageStore.unavailable && problems.value.length > 0)
// 相对时间：今天显示 时:分，昨天前缀「昨天」，更早显示 月-日 时:分
function formatTime(ts) {
  if (!ts) return '—'
  const d = new Date(ts)
  const hm = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfYesterday = startOfToday - 24 * 3600 * 1000
  if (ts >= startOfToday) return hm
  if (ts >= startOfYesterday) return `昨天 ${hm}`
  const md = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return `${md} ${hm}`
}
</script>
<style scoped>
.problem-sessions-card {
  width: 100%;
}
.card-header {
  display: flex;
  align-items: center;
  gap: 10px;
}
.header-icon {
  font-size: 18px;
}
.header-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
  flex: 1;
}
.count-badge {
  font-size: 14px;
  font-weight: 700;
  color: #d97706;
  background: #fef3c7;
  padding: 2px 12px;
  border-radius: 12px;
}
.session-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 300px;
  overflow-y: auto;
}
.session-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 12px;
  background: rgba(254, 243, 199, 0.35);
  border: 1px solid #fde68a;
  border-radius: 8px;
  transition: background 0.2s;
}
.session-item:hover {
  background: rgba(254, 243, 199, 0.6);
}
.outcome-tag {
  flex-shrink: 0;
}
.session-text {
  flex: 1;
  font-size: 13px;
  color: #374151;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-time {
  flex-shrink: 0;
  font-size: 11px;
  color: #9ca3af;
  font-family: 'SF Mono', monospace;
  background: rgba(0, 0, 0, 0.05);
  padding: 2px 6px;
  border-radius: 4px;
}
/* 滚动条样式 */
.session-list::-webkit-scrollbar {
  width: 4px;
}
.session-list::-webkit-scrollbar-track {
  background: transparent;
}
.session-list::-webkit-scrollbar-thumb {
  background: rgba(0, 0, 0, 0.1);
  border-radius: 2px;
}
</style>
