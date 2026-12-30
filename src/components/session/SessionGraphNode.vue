<!--
  SessionGraphNode：会话关系图节点卡片（根会话大卡 / 子会话常规卡共用）
  - 左列：RoleAvatar 岗位色头像卡片（运行中 working 弹跳）+ AgentRoleFx（岗位专属装饰动效）
  - 中列：标题、岗位名标签、状态徽章（运行中脉动点 / 已完成对勾 / 失败叉 / 等待中时钟）、耗时
  - 底部：生成文件 chips（最多展示 4 个，其余 +N；点击 stopPropagation 触发 open-file）
  - 根节点与子节点整卡均可点击（role=button，点击 / Enter / Space 触发 open，查看会话抽屉）
-->
<template>
  <div
    class="sg-node"
    :class="[isRoot ? 'is-root' : 'is-child', 'status-' + displayStatus, { 'fx-host': true }]"
    :style="{ '--role-color': roleColor }"
    role="button"
    tabindex="0"
    :title="isRoot ? '点击查看首席技术官会话详情' : '点击查看子会话详情'"
    @click="onOpen"
    @keydown.enter.prevent="onOpen"
    @keydown.space.prevent="onOpen"
  >
    <!-- 根会话卡整卡进度条（2026-12-29 用户要求）：宽度 = 上下文百分比，按使用分档渐变铺底 -->
    <span
      v-if="isRoot && contextKnown"
      class="sg-context-fill"
      :class="'lv-' + contextLevel"
      :style="{ width: contextFillWidth }"
      aria-hidden="true"
    />
    <!-- 左侧岗位色竖条（主色标识） -->
    <span class="sg-node-bar" />

    <div class="sg-node-avatar" :class="{ 'is-root-avatar': isRoot }">
      <RoleAvatar
        :role-key="node?.roleKey || ''"
        :agent-name="node?.agent || ''"
        :size="isRoot ? 56 : 34"
        :working="isWorkingLike"
      />
      <AgentRoleFx :fx="node?.fx || 'generic'" :color="roleColor" :active="isWorkingLike" />
    </div>

    <div class="sg-node-main">
      <div class="sg-node-head">
        <span class="sg-node-title" :title="titleText">{{ titleText }}</span>
        <span v-if="timeText" class="sg-time" title="创建时间">{{ timeText }}</span>
      </div>
      <div class="sg-node-meta">
        <span class="sg-role-tag">{{ roleLabelText }}</span>
        <span class="sg-status" :class="'st-' + displayStatus">
          <span v-if="isWorkingLike" class="st-dot" />
          <span v-else class="st-icon" aria-hidden="true">{{ statusIcon }}</span>
          <span class="st-text">{{ statusLabel }}</span>
        </span>
        <span class="sg-duration" title="会话耗时">{{ durationText }}</span>
        <span
          v-if="isRoot && contextKnown"
          class="sg-context-text"
          :class="'lv-' + contextLevel"
          :title="contextTitle"
        >上下文 {{ contextPercent }}%</span>
      </div>
      <div v-if="files.length > 0" class="sg-files">
        <button
          v-for="f in visibleFiles"
          :key="f.file + '-' + f.status"
          type="button"
          class="sg-file-chip"
          :title="'查看差异：' + f.file"
          @click.stop="onFile(f)"
        >
          <span class="sg-file-dot" :class="'sd-' + f.status" />
          <span class="sg-file-name">{{ shortName(f.file) }}</span>
        </button>
        <span v-if="extraFileCount > 0" class="sg-file-more" :title="'另有 ' + extraFileCount + ' 个文件'">+{{ extraFileCount }}</span>
      </div>
    </div>

    <!-- 状态标识装饰：运行中顶部扫光条（不改结构，不参与交互）；根卡改用柔和呼吸光不扫光 -->
    <span v-if="isWorkingLike && !isRoot" class="sg-running-sheen" aria-hidden="true" />
  </div>
</template>

<script setup>
import { computed } from 'vue'
import RoleAvatar from '../workbench/RoleAvatar.vue'
import AgentRoleFx from './AgentRoleFx.vue'
import { GRAPH_STATUS, ROLE_COLORS, formatDuration } from '../../utils/sessionGraph.js'
import { formatContextTokens } from '../../utils/sessionContext.js'

const props = defineProps({
  // 图谱节点（buildSessionGraph 产物）：
  // { id, title, agent, status, roleKey, fx, roleLabel, color, created, updated, durationMs, files: [] }
  node: { type: Object, default: () => ({}) },
  // 是否根会话卡片（根节点不可点击、尺寸更大）
  isRoot: { type: Boolean, default: false },
  // 根会话上下文用量（2026-12-29）：{ used, limit, percent, ratio, level, exceeded, model }，根卡整卡进度条用
  contextUsage: { type: Object, default: () => ({ used: 0, limit: 0, percent: 0, ratio: 0, level: 0, exceeded: false, model: '' }) }
})

const emit = defineEmits(['open', 'open-file'])

const status = computed(() => {
  const s = props.node?.status
  return GRAPH_STATUS[s] ? s : 'waiting'
})

// 展示状态：首席技术官根节点优先用 displayStatus（最新子会话状态，无子会话回退复合状态 ctoStatus），其余用自身状态
const displayStatus = computed(() => {
  if (!props.isRoot) return status.value
  const d = props.node?.displayStatus
  if (typeof d === 'string' && GRAPH_STATUS[d]) return d
  const c = props.node?.ctoStatus
  if (typeof c === 'string' && GRAPH_STATUS[c]) return c
  return status.value
})

// 运行中动效判定：子节点 running 与首席技术官根节点 executing 都展示打字动效与扫光
const isWorkingLike = computed(() => displayStatus.value === 'running' || displayStatus.value === 'executing')

const statusLabel = computed(() => (GRAPH_STATUS[displayStatus.value]?.label || '等待中'))
const statusIcon = computed(() => {
  if (displayStatus.value === 'completed') return '✓'
  if (displayStatus.value === 'failed') return '✕'
  if (displayStatus.value === 'dispatching') return '↻'
  return '◌'
})

const titleText = computed(() => {
  const t = props.node?.title
  return typeof t === 'string' && t.trim() ? t : '未命名任务'
})

const roleLabelText = computed(() => {
  const l = props.node?.roleLabel
  return typeof l === 'string' && l ? l : '通用代理'
})

const roleColor = computed(() => {
  const c = props.node?.color
  if (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)) return c
  return ROLE_COLORS.generic
})

const durationText = computed(() => formatDuration(props.node?.durationMs) || '—')

// 根卡上下文进度（2026-12-29）：窗口上限已知才展示；进度条宽度钳制 0~100，文案保留真实百分比（可超 100）
const contextLimit = computed(() => Number(props.contextUsage?.limit) || 0)
const contextKnown = computed(() => contextLimit.value > 0)
const contextPercent = computed(() => {
  const p = Number(props.contextUsage?.percent)
  return Number.isFinite(p) ? Math.max(0, Math.round(p)) : 0
})
const contextFillWidth = computed(() => Math.min(100, Math.max(0, contextPercent.value)) + '%')
const contextLevel = computed(() => {
  if (props.contextUsage?.exceeded) return 2
  const lv = Number(props.contextUsage?.level) || 0
  if (lv >= 2) return 2
  if (lv >= 1) return 1
  return 0
})
const contextTitle = computed(() => {
  const used = Number(props.contextUsage?.used) || 0
  return `上下文已用 ${formatContextTokens(used)} / ${formatContextTokens(contextLimit.value)}（${contextPercent.value}%）`
})

// 创建时间标识（时间线顺序依据）：月-日 时:分
function clockText(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return ''
  const d = new Date(ts)
  const p2 = (n) => String(n).padStart(2, '0')
  return `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`
}

const timeText = computed(() => clockText(props.node?.created))

const files = computed(() => (Array.isArray(props.node?.files) ? props.node.files : []))
const visibleFiles = computed(() => files.value.slice(0, 4))
const extraFileCount = computed(() => Math.max(0, files.value.length - 4))

function shortName(file) {
  const normalized = String(file || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : normalized || '文件'
}

function onOpen() {
  emit('open', props.node)
}

function onFile(f) {
  emit('open-file', f, props.node)
}
</script>

<style scoped>
.sg-node {
  position: relative;
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  height: 100%;
  box-sizing: border-box;
  padding: 12px 14px 12px 16px;
  background: var(--am-bg-card);
  border: 1px solid var(--am-border);
  border-radius: 12px;
  overflow: hidden;
  transition: box-shadow 0.2s ease, transform 0.2s ease, border-color 0.2s ease;
}
.sg-node {
  cursor: pointer;
}
.sg-node:hover,
.sg-node:focus-visible {
  transform: translateY(-1px);
  box-shadow: 0 6px 18px rgba(15, 23, 42, 0.1);
  border-color: var(--role-color);
  outline: none;
}

/* 根卡整卡进度条（2026-12-29）：渐变铺底宽度按上下文百分比，位于内容之下不挡文字 */
.sg-context-fill {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  z-index: 0;
  pointer-events: none;
  transition: width 0.45s ease;
  background: linear-gradient(90deg, rgba(59, 130, 246, 0.08) 0%, rgba(59, 130, 246, 0.26) 100%);
}
.sg-context-fill.lv-1 {
  background: linear-gradient(90deg, rgba(245, 158, 11, 0.09) 0%, rgba(245, 158, 11, 0.28) 100%);
}
.sg-context-fill.lv-2 {
  background: linear-gradient(90deg, rgba(239, 68, 68, 0.1) 0%, rgba(239, 68, 68, 0.3) 100%);
}

/* 岗位色竖条 */
.sg-node-bar {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  width: 4px;
  background: var(--role-color);
  z-index: 1;
}

/* 头像容器：装饰动效外圈铺在头像周围 */
.sg-node-avatar {
  position: relative;
  z-index: 1;
  flex-shrink: 0;
  width: 34px;
  height: 34px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.sg-node-avatar.is-root-avatar {
  width: 56px;
  height: 56px;
}
.sg-node-avatar :deep(.role-fx) {
  inset: -10px;
  width: auto;
  height: auto;
}

.sg-node-main {
  position: relative;
  z-index: 1;
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.sg-node-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.sg-node-title {
  flex: 1;
  min-width: 0;
  font-size: 13.5px;
  font-weight: 600;
  color: #1f2937;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.is-root .sg-node-title {
  font-size: 15px;
}

.sg-time {
  flex-shrink: 0;
  font-size: 10.5px;
  color: #9ca3af;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.sg-node-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 11.5px;
  color: #6b7280;
}

.sg-role-tag {
  flex-shrink: 0;
  padding: 1px 7px;
  border-radius: 999px;
  background: color-mix(in srgb, var(--role-color) 12%, #fff);
  color: var(--role-color);
  border: 1px solid color-mix(in srgb, var(--role-color) 35%, #fff);
  font-weight: 500;
  white-space: nowrap;
}

/* 状态徽章：四态色 */
.sg-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  white-space: nowrap;
  font-weight: 500;
}
.sg-status.st-running { color: #2563eb; }
.sg-status.st-executing { color: #2563eb; }
.sg-status.st-dispatching { color: #d97706; }
.sg-status.st-completed { color: #16a34a; }
.sg-status.st-failed { color: #dc2626; }
.sg-status.st-waiting { color: #6b7280; }
.st-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #2563eb;
  box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.55);
  animation: sg-pulse 1.4s ease-out infinite;
}
.st-icon {
  font-size: 11px;
  line-height: 1;
}
.st-text {
  font-size: 11.5px;
}

.sg-duration {
  flex-shrink: 0;
  margin-left: auto;
  color: #9ca3af;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* 根卡上下文百分比文案（2026-12-29）：与进度条分档同色 */
.sg-context-text {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 600;
  color: #2563eb;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.sg-context-text.lv-1 { color: #d97706; }
.sg-context-text.lv-2 { color: #dc2626; }

/* 文件 chips 行 */
.sg-files {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
  overflow: hidden;
}
.sg-file-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 6px;
  border: 1px solid var(--am-border);
  border-radius: 6px;
  background: var(--am-bg-soft);
  color: #374151;
  font-size: 11px;
  line-height: 18px;
  cursor: pointer;
  max-width: 120px;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.sg-file-chip:hover {
  background: var(--am-bg-card);
  border-color: var(--role-color);
  color: #111827;
}
.sg-file-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sg-file-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  flex-shrink: 0;
}
.sg-file-dot.sd-added { background: #16a34a; }
.sg-file-dot.sd-modified { background: #2563eb; }
.sg-file-dot.sd-deleted { background: #dc2626; }
.sg-file-more {
  flex-shrink: 0;
  font-size: 11px;
  color: #6b7280;
}

/* 状态动效：运行中边框描边 + 扫光；失败入场抖动一次；等待虚线慢呼吸 */
.sg-node.status-running,
.sg-node.status-executing {
  border-color: rgba(37, 99, 235, 0.55);
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.08);
}
.sg-node.status-dispatching {
  border-color: rgba(217, 119, 6, 0.5);
  box-shadow: 0 0 0 3px rgba(217, 119, 6, 0.08);
}
.sg-node.status-completed {
  border-color: rgba(22, 163, 74, 0.45);
}
.sg-node.status-failed {
  border-color: rgba(220, 38, 38, 0.55);
  animation: sg-shake 0.4s ease 1;
}
.sg-node.status-waiting {
  border-style: dashed;
  border-color: #cbd5e1;
  animation: sg-wait-breathe 2.6s ease-in-out infinite;
}

.sg-running-sheen {
  position: absolute;
  top: 0;
  left: -40%;
  width: 40%;
  height: 100%;
  z-index: 1;
  pointer-events: none;
  background: linear-gradient(100deg, transparent 0%, rgba(59, 130, 246, 0.12) 50%, transparent 100%);
  animation: sg-sheen 2.2s linear infinite;
}

/* 根卡运行中特效（2026-12-29 用户要求换一种、不要太明显）：去掉扫光，改为缓慢柔和的边框呼吸光 */
.sg-node.is-root.status-running,
.sg-node.is-root.status-executing {
  border-color: rgba(37, 99, 235, 0.4);
  animation: sg-root-breathe 3.2s ease-in-out infinite;
}
@keyframes sg-root-breathe {
  0%,
  100% {
    box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.05);
  }
  50% {
    box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.12), 0 4px 14px rgba(37, 99, 235, 0.08);
  }
}
/* 根卡头像弹跳收敛为轻微（2026-12-29：卡片整体特效不要太明显，区别于时间线小头像的明显跳动） */
.sg-node.is-root :deep(.role-avatar.is-working) {
  animation: sg-root-avatar-bounce 1.6s ease-in-out infinite;
}
@keyframes sg-root-avatar-bounce {
  0%,
  100% {
    transform: translateY(0) scale(1);
  }
  50% {
    transform: translateY(-2px) scale(1.03);
  }
}

@keyframes sg-pulse {
  0% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.55); }
  70% { box-shadow: 0 0 0 6px rgba(37, 99, 235, 0); }
  100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0); }
}
@keyframes sg-sheen {
  from { left: -40%; }
  to { left: 120%; }
}
@keyframes sg-shake {
  0%, 100% { transform: translateX(0); }
  25% { transform: translateX(-4px); }
  75% { transform: translateX(4px); }
}
@keyframes sg-wait-breathe {
  0%, 100% { box-shadow: 0 0 0 0 rgba(148, 163, 184, 0); }
  50% { box-shadow: 0 0 0 3px rgba(148, 163, 184, 0.15); }
}

@media (prefers-reduced-motion: reduce) {
  .sg-node,
  .sg-node *,
  .sg-node-avatar :deep(.role-fx) {
    animation: none !important;
    transition: none !important;
  }
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：等待态浅灰虚线边转变量色，白天原值不变 ===== */
html.dark .sg-node.status-waiting {
  border-color: var(--am-border-soft);
}
</style>
