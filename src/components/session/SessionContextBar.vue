<!--
  SessionContextBar：会话上下文使用情况 + 压缩上下文按钮（会话抽屉消息流上方）
  - usage：contextUsageOf 产物 { used, limit, percent, level, exceeded, model }
    有窗口上限时展示已用 / 上限（百分比）与进度条；窗口未知时只展示已用 tokens
  - 进度条分档（level）：0 主色 / 1 橙 warning / 2 红 exception（与首页 40%/70% 分档同口径）
  - compacting：压缩请求发送中（按钮 loading 防重复点击）
  - canCompact=false（只读会话）：按钮禁用并在外层 title 说明原因
  - 点击按钮 emit('compact')，由抽屉调 client.session.compact
-->
<template>
  <div class="session-context-bar">
    <div class="context-main">
      <span class="context-title">上下文使用</span>
      <el-progress
        v-if="hasLimit"
        class="context-progress"
        :percentage="barPercent"
        :stroke-width="8"
        :show-text="false"
        :status="progressStatus"
      />
      <span class="context-text">{{ usageText }}</span>
      <span v-if="usage.exceeded" class="context-exceeded">已超出窗口</span>
    </div>
    <span class="compact-wrap" :title="compactHint">
      <el-button
        size="small"
        :loading="compacting"
        :disabled="!canCompact || compacting"
        @click="emit('compact')"
      >
        压缩上下文
      </el-button>
    </span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { formatContextTokens } from '../../utils/sessionContext.js'

const props = defineProps({
  // 上下文用量汇总（contextUsageOf 返回对象）
  usage: {
    type: Object,
    default: () => ({ used: 0, limit: 0, percent: 0, ratio: 0, level: 0, exceeded: false, model: '' })
  },
  // 压缩请求发送中
  compacting: { type: Boolean, default: false },
  // 是否允许压缩（默认允许；只读会话传 false 禁用按钮）
  canCompact: { type: Boolean, default: true }
})
const emit = defineEmits(['compact'])

// 窗口上限是否存在：未知时隐藏进度条与百分比
const hasLimit = computed(() => Number(props.usage?.limit) > 0)
// 进度条百分比钳制到 0~100（超出窗口时进度条满格，另由 exceeded 文案提示）
const barPercent = computed(() => Math.min(100, Math.max(0, Number(props.usage?.percent) || 0)))
// 进度条状态：超出窗口或 level 2 红（exception），level 1 橙（warning），否则主色
const progressStatus = computed(() => {
  if (props.usage?.exceeded) return 'exception'
  const level = Number(props.usage?.level) || 0
  if (level >= 2) return 'exception'
  if (level === 1) return 'warning'
  return undefined
})
// 用量文案：有上限展示「已用 / 上限（百分比）」，无上限只展示已用 tokens 并注明窗口未知
const usageText = computed(() => {
  const used = Number(props.usage?.used) || 0
  if (!hasLimit.value) return `${formatContextTokens(used)}（模型窗口未知）`
  const limit = Number(props.usage?.limit) || 0
  const percent = Number(props.usage?.percent) || 0
  return `${formatContextTokens(used)} / ${formatContextTokens(limit)}（${percent}%）`
})
// 压缩按钮悬浮提示：只读会话说明禁用原因
const compactHint = computed(() => {
  if (!props.canCompact) return '只读会话不可压缩上下文'
  return '压缩当前会话上下文，释放上下文窗口'
})
</script>

<style scoped>
.session-context-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 12px;
  padding: 6px 2px 8px;
  border-bottom: 1px dashed #e2e8f0;
  margin-bottom: 8px;
}
.context-main {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
  flex: 1;
}
.context-title {
  font-size: 12px;
  font-weight: 600;
  color: #475569;
  white-space: nowrap;
}
.context-progress {
  width: 140px;
  max-width: 40vw;
  flex-shrink: 0;
}
.context-text {
  font-size: 12px;
  color: #64748b;
  white-space: nowrap;
}
.context-exceeded {
  font-size: 12px;
  color: #dc2626;
  font-weight: 600;
  white-space: nowrap;
}
.compact-wrap {
  display: inline-flex;
  flex-shrink: 0;
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底与深色文字，白天原值不变 ===== */
html.dark .session-context-bar {
  border-bottom-color: var(--am-border-soft);
}
html.dark .context-title {
  color: var(--am-text-secondary);
}
html.dark .context-text {
  color: var(--am-text-muted);
}
html.dark .context-exceeded {
  color: #fca5a5;
}
</style>
