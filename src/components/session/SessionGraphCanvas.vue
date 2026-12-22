<!--
  SessionGraphCanvas：会话关系图画布（任务级时间线，2026-12-22 用户确认设计稿）
  - 根会话行：SessionGraphNode 根节点 + 子会话完成进度分段条
  - 任务时间线：每个子会话任务按派发时刻 created 定位在时间轴上，节点在时间轴上下各两层交错排列，
    节点头像复用 AvatarIcon（首页员工卡片同款卡通头像缩小版，运行中带打字动效），圆点颜色表示任务状态；
    时间轴不按小时画网格：任务按派发时刻排序后等距排列，每个任务圆点下方标出自身时间点，总宽度随任务数量伸缩
  - 任务详情卡：点击任务节点或时间点，下方展示任务全名称、岗位、任务状态（失败附失败原因）、
    执行结果、生成的文件（点击文件 chip 打开差异弹窗）与「查看任务会话」按钮（透传 open-node）；
    详情卡头部右侧小眼睛按钮打开 LastMessageDialog 查看最后一次会话内容（2026-12-22 用户要求：
    不直接展示在卡片上，点击小眼睛弹窗查看最新一条带正文的消息）
  - 根会话行（首席技术官那一行）：展示根会话最新一条带正文消息（角色 + 时间 + 正文两行截断），
    随页面每 5 秒轮询与续聊发送后刷新实时更新（2026-12-22 用户要求）
  - 运行中任务气泡（2026-12-22 用户要求）：时间线上状态为运行中的任务节点旁渲染会话气泡，
    实时展示该 agent 会话最新一条带正文消息（节点上侧气泡在上方、下侧气泡在下方）；
    气泡宽度随正文长度自适应，限制最大宽度 240px、最窄 88px 与最大三行（45px）
  - 顶部四态统计筛选：不匹配状态的任务节点与圆点变淡
  - 根节点（首席技术官会话）支持点击打开详情抽屉与文件差异弹窗
  - 所有持续动画在 prefers-reduced-motion: reduce 下关闭
-->
<template>
  <div class="sg-canvas-wrap">
    <div class="graph-board">
      <!-- 根会话行：根节点卡片 + 子会话完成进度 -->
      <div class="sg-root-row">
        <div class="sg-root-node">
          <SessionGraphNode
            v-if="rootNode"
            :node="rootNode"
            :is-root="true"
            @open="(n) => emit('open-node', n)"
            @open-file="(f, n) => emit('open-file', f, n)"
          />
        </div>
        <div class="sg-root-side">
          <div class="sg-root-side-head">
            <span>子会话进度</span>
            <span><b>{{ stats.completed }}</b> / {{ stats.total }} 已完成</span>
          </div>
          <div class="sg-segbar" role="img" :aria-label="progressLabel">
            <span
              v-for="seg in progressSegs"
              :key="seg.key"
              class="sg-seg"
              :class="'seg-' + seg.key"
              :style="{ flex: seg.count }"
            />
          </div>
        </div>
        <!-- 根会话最新一条会话内容（2026-12-22 用户要求：首席技术官那一行实时更新最新会话） -->
        <div v-if="rootLatest" class="sg-root-latest" :title="rootLatestTitle">
          <div class="sg-root-latest-meta">
            <span class="sg-root-latest-label">最新会话</span>
            <span class="sg-root-latest-role" :class="'is-' + rootLatest.role">{{ rootLatest.roleLabel }}</span>
            <span v-if="rootLatestTime" class="sg-root-latest-time">{{ rootLatestTime }}</span>
          </div>
          <p class="sg-root-latest-text">{{ rootLatest.text }}</p>
        </div>
      </div>

      <!-- 无子会话空态提示 -->
      <div v-if="children.length === 0" class="sg-empty-hint">
        <div class="sg-empty-title">当前会话暂未派发子会话</div>
        <div class="sg-empty-desc">首席技术官派发任务后，每个任务会按派发时刻显示在时间线上</div>
      </div>

      <template v-else>
        <!-- 任务时间线标题 -->
        <div class="sg-timeline-hd">
          <span class="sg-timeline-title">任务时间线</span>
          <span class="sg-timeline-sub">{{ view.items.length }} 个任务 · 右侧为最新任务，当天与历史任务按日期动态排布 · 点击任务或时间点查看详情</span>
        </div>

        <!-- 横向任务时间线（每个任务一个节点，最右为最新时间点） -->
        <div ref="scrollerRef" class="sg-timeline-scroll">
          <div class="sg-timeline" :class="{ 'has-bubbles': hasTaskBubbles }" :style="{ width: view.trackWidth + 'px' }">
            <div class="sg-axis" aria-hidden="true" />

            <template v-for="it in view.items" :key="'task-' + it.index">
              <div class="sg-stem" :style="stemStyle(it)" aria-hidden="true" />
              <div class="sg-dot-time" :style="{ left: it.x + 'px' }">{{ it.timeLabel }}</div>
              <button
                type="button"
                class="sg-dot"
                :class="['st-' + it.status, { 'is-active': it.index === activeIndex, 'is-dim': isDimStatus(it.status) }]"
                :style="{ left: it.x + 'px' }"
                :aria-label="nodeLabel(it)"
                :title="nodeLabel(it)"
                @click="selectTask(it.index)"
              />
              <button
                type="button"
                class="sg-task-node"
                :class="['st-' + it.status, { 'is-active': it.index === activeIndex, 'is-dim': isDimStatus(it.status) }]"
                :style="cardStyle(it)"
                :aria-pressed="it.index === activeIndex"
                :title="nodeLabel(it)"
                @click="selectTask(it.index)"
              >
                <span class="sg-task-avatar">
                  <AvatarIcon
                    :role-key="it.node.roleKey"
                    :agent-name="it.node.agent"
                    :size="26"
                    :working="it.status === 'running'"
                  />
                </span>
                <span class="sg-task-name">{{ nodeTitle(it.node) }}</span>
                <span class="sg-task-status" aria-hidden="true" />
              </button>
              <!-- 运行中任务会话气泡（2026-12-22 用户要求：节点旁实时展示 agent 最新会话内容） -->
              <div
                v-if="it.status === 'running' && taskLatestOf(it.node)"
                class="sg-task-bubble"
                :class="it.side === 'up' ? 'is-up' : 'is-down'"
                :style="bubbleStyle(it)"
                :title="bubbleTitle(it.node)"
              >
                <div class="sg-bubble-meta">
                  <span class="sg-bubble-role" :class="'is-' + taskLatestOf(it.node).role">{{ taskLatestOf(it.node).roleLabel }}</span>
                  <span v-if="bubbleTime(it)" class="sg-bubble-time">{{ bubbleTime(it) }}</span>
                </div>
                <p class="sg-bubble-text">{{ taskLatestOf(it.node).text }}</p>
              </div>
            </template>
          </div>
        </div>

        <!-- 下方任务详情卡 -->
        <section v-if="selectedItem" class="sg-task-detail" aria-label="选中任务详情">
          <div class="sg-detail-head">
            <!-- 最后一次会话入口（2026-12-22 用户要求：放在卡片左侧，小眼睛点击弹窗查看） -->
            <button
              type="button"
              class="sg-last-eye"
              title="查看最后一次会话内容"
              aria-label="查看最后一次会话内容"
              @click="openLastMessage"
            >
              <el-icon><View /></el-icon>
            </button>
            <span class="sg-detail-avatar">
              <AvatarIcon
                :role-key="selectedItem.node.roleKey"
                :agent-name="selectedItem.node.agent"
                :size="40"
                :working="selectedItem.status === 'running'"
              />
            </span>
            <div class="sg-detail-title-wrap">
              <div class="sg-detail-title">{{ nodeTitle(selectedItem.node) }}</div>
              <div class="sg-detail-tags">
                <span class="sg-badge" :class="'is-' + selectedItem.status">{{ statusText(selectedItem.status) }}</span>
                <span class="sg-badge is-role">{{ roleLabelOf(selectedItem.node) }}</span>
                <span class="sg-detail-meta">
                  派发 {{ selectedItem.timeLabel }}<template v-if="selectedDuration"> · 耗时 {{ selectedDuration }}</template>
                </span>
              </div>
            </div>
          </div>

          <dl class="sg-detail-grid">
            <dt>任务状态</dt>
            <dd>
              {{ statusText(selectedItem.status) }}
              <div v-if="selectedFailureReason" class="sg-failure">失败原因：{{ selectedFailureReason }}</div>
            </dd>
            <dt>执行结果</dt>
            <dd>{{ selectedResultText }}</dd>
            <dt>生成的文件</dt>
            <dd class="sg-detail-files">
              <template v-if="selectedFiles.length > 0">
                <button
                  v-for="f in selectedFiles"
                  :key="f.file"
                  type="button"
                  class="sg-file-chip"
                  :title="'查看文件差异：' + f.file"
                  @click="emit('open-file', f, selectedItem.node)"
                >{{ f.file }}</button>
              </template>
              <span v-else class="sg-detail-empty">暂无生成文件</span>
            </dd>
          </dl>

          <div class="sg-detail-foot">
            <button type="button" class="sg-open-session" @click="emit('open-node', selectedItem.node)">查看任务会话</button>
          </div>
        </section>
      </template>
    </div>

    <!-- 最后一次会话内容弹窗：小眼睛按钮打开，按选中任务会话拉取最新消息 -->
    <LastMessageDialog
      v-model="lastDialogVisible"
      :node="selectedItem ? selectedItem.node : null"
      :now="nowMs"
      @open-session="(n) => emit('open-node', n)"
    />
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { View } from '@element-plus/icons-vue'
import SessionGraphNode from './SessionGraphNode.vue'
import AvatarIcon from '../workbench/AvatarIcon.vue'
import LastMessageDialog from './LastMessageDialog.vue'
import {
  buildTaskTimeline,
  taskFailureReason,
  taskResultText,
  GRAPH_STATUS,
  ROLE_LABELS,
  formatDuration,
  formatListTime
} from '../../utils/sessionGraph.js'

const props = defineProps({
  // 关系图数据（buildSessionGraph + attachFiles 产物）：{ root, children, stats }
  graph: { type: Object, default: null },
  // 顶部四态统计筛选：'all' | 'running' | 'completed' | 'failed' | 'waiting'
  statusFilter: { type: String, default: 'all' },
  // 页面轮询时间（毫秒时间戳）：用于时间标签与「现在」标记
  now: { type: Number, default: 0 },
  // 根会话（首席技术官）最新一条带正文消息：{ id, role, roleLabel, created, text } 或 null
  rootLatestMessage: { type: Object, default: null },
  // 运行中子会话最新一条带正文消息映射：{ [sessionID]: { id, role, roleLabel, created, text } }（时间线气泡用）
  taskLatestMessages: { type: Object, default: () => ({}) }
})

const emit = defineEmits(['open-node', 'open-file'])

// 时间线布局常量（与模板样式保持一致）
const AXIS_Y = 150
const CARD_H = 40
const LANE_STEP = 46
const STEM_GAP = 12
const CARD_OFFSET_X = 15

const children = computed(() => (Array.isArray(props.graph?.children) ? props.graph.children : []))
const rootNode = computed(() => props.graph?.root || null)
const nowMs = computed(() => (Number.isFinite(props.now) && props.now > 0 ? props.now : Date.now()))

// 任务级时间线数据：由纯函数计算位置、轨道、刻度与默认选中任务
const view = computed(() => buildTaskTimeline(children.value, { now: nowMs.value }))

// 用户选中的任务索引：切换根会话时清空，轮询刷新时若仍存在则保持
const selectedIndex = ref(null)

// 根会话最新一条消息：只展示含正文文本的对象（无消息或格式异常时不渲染该区块）
const rootLatest = computed(() => {
  const msg = props.rootLatestMessage
  if (!msg || typeof msg !== 'object') return null
  if (typeof msg.text !== 'string' || !msg.text.trim()) return null
  return {
    role: typeof msg.role === 'string' ? msg.role : '',
    roleLabel: typeof msg.roleLabel === 'string' && msg.roleLabel ? msg.roleLabel : '会话',
    created: msg.created,
    text: msg.text
  }
})

// 根会话最新消息时间：当天只显示时:分，跨天带月-日（与弹窗口径一致）
const rootLatestTime = computed(() => formatListTime(rootLatest.value?.created, nowMs.value))

// 根会话最新消息悬浮全文：角色 + 完整正文
const rootLatestTitle = computed(() => {
  const msg = rootLatest.value
  return msg ? `${msg.roleLabel}：${msg.text}` : ''
})

// 运行中任务最新一条会话消息（时间线气泡）：按节点 id 从映射中取，非法或空正文返回 null
function taskLatestOf(node) {
  const map = props.taskLatestMessages
  const id = node && typeof node.id === 'string' ? node.id : ''
  if (!id || !map || typeof map !== 'object') return null
  const msg = map[id]
  if (!msg || typeof msg !== 'object') return null
  if (typeof msg.text !== 'string' || !msg.text.trim()) return null
  return {
    role: typeof msg.role === 'string' ? msg.role : '',
    roleLabel: typeof msg.roleLabel === 'string' && msg.roleLabel ? msg.roleLabel : '会话',
    created: msg.created,
    text: msg.text
  }
}

// 气泡悬浮全文：角色 + 完整正文
function bubbleTitle(node) {
  const msg = taskLatestOf(node)
  return msg ? `${msg.roleLabel}：${msg.text}` : ''
}

// 气泡时间：当天只显示时:分，跨天带月-日（与弹窗口径一致）
function bubbleTime(item) {
  const msg = taskLatestOf(item?.node)
  return formatListTime(msg?.created, nowMs.value)
}

// 时间线上是否有运行中任务气泡：有气泡时时间线容器加高，给下侧气泡留出空间
const hasTaskBubbles = computed(() =>
  view.value.items.some((it) => it.status === 'running' && !!taskLatestOf(it.node))
)

// 气泡相对任务节点的位置：上侧节点气泡贴在卡片上方（底边距 8px），下侧节点气泡贴在卡片下方 8px
function bubbleStyle(item) {
  const left = (item.x - CARD_OFFSET_X) + 'px'
  const top = cardTop(item)
  if (item.side === 'up') {
    return { left, top: (top - 8) + 'px', transform: 'translateY(-100%)' }
  }
  return { left, top: (top + CARD_H + 8) + 'px' }
}

// 最后一次会话内容弹窗显隐（2026-12-22 用户要求：详情卡小眼睛按钮点击查看，不直接展示内容）
const lastDialogVisible = ref(false)

// 横向滚动容器：最右为最新时间节点，进入/切换会话时默认滚到最新节点
const scrollerRef = ref(null)

function scrollToLatest() {
  const el = scrollerRef.value
  if (!el) return
  el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
}

function scrollToItem(index) {
  const el = scrollerRef.value
  if (!el) return
  const item = view.value.items.find((it) => it.index === index)
  if (!item) return
  const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth)
  const target = Math.min(maxLeft, Math.max(0, item.x - el.clientWidth / 2))
  if (typeof el.scrollTo === 'function') el.scrollTo({ left: target, behavior: 'smooth' })
  else el.scrollLeft = target
}

onMounted(() => {
  nextTick(scrollToLatest)
})

watch(
  () => rootNode.value?.id || '',
  () => {
    selectedIndex.value = null
    nextTick(scrollToLatest)
  }
)

watch(
  () => view.value.items.length,
  (len, oldLen) => {
    if (len > 0 && len !== oldLen) nextTick(scrollToLatest)
  }
)

const activeIndex = computed(() => {
  const items = view.value.items
  if (!Array.isArray(items) || items.length === 0) return -1
  if (selectedIndex.value !== null && items.some((it) => it.index === selectedIndex.value)) {
    return selectedIndex.value
  }
  const def = view.value.defaultIndex
  return items.some((it) => it.index === def) ? def : items[0].index
})

const selectedItem = computed(() => {
  const items = view.value.items
  return items.find((it) => it.index === activeIndex.value) || null
})

// 点击任务节点或时间点切换下方详情卡，并把该节点滚到可视区
function selectTask(index) {
  if (typeof index !== 'number') return
  if (!view.value.items.some((it) => it.index === index)) return
  selectedIndex.value = index
  nextTick(() => scrollToItem(index))
}

// 点击详情卡小眼睛按钮：打开最后一次会话内容弹窗（弹窗内按选中任务节点拉取最新消息）
function openLastMessage() {
  if (!selectedItem.value) return
  lastDialogVisible.value = true
}

// 任务卡片纵向位置：上侧 lane 1 近轴、lane 2 远轴；下侧同理
function cardTop(item) {
  const step = (item.lane - 1) * LANE_STEP
  return item.side === 'up'
    ? AXIS_Y - STEM_GAP - CARD_H - step
    : AXIS_Y + STEM_GAP + step
}

function cardStyle(item) {
  return {
    left: (item.x - CARD_OFFSET_X) + 'px',
    top: cardTop(item) + 'px'
  }
}

// 连接卡片与时间轴圆点的虚线
function stemStyle(item) {
  const top = cardTop(item)
  if (item.side === 'up') {
    return { left: item.x + 'px', top: (top + CARD_H) + 'px', height: Math.max(0, AXIS_Y - top - CARD_H) + 'px' }
  }
  return { left: item.x + 'px', top: AXIS_Y + 'px', height: Math.max(0, top - AXIS_Y) + 'px' }
}

// 子会话统计：缺字段兜底 0；进度分段条按四态数量分配宽度
const stats = computed(() => {
  const raw = props.graph?.stats && typeof props.graph.stats === 'object' ? props.graph.stats : {}
  const count = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
  return {
    total: count(raw.total) || children.value.length,
    running: count(raw.running),
    completed: count(raw.completed),
    failed: count(raw.failed),
    waiting: count(raw.waiting)
  }
})

const progressSegs = computed(() => {
  const s = stats.value
  return [
    { key: 'completed', count: s.completed },
    { key: 'running', count: s.running },
    { key: 'failed', count: s.failed },
    { key: 'waiting', count: s.waiting }
  ].filter((seg) => seg.count > 0)
})

const progressLabel = computed(() => {
  const s = stats.value
  return `子会话 ${s.total}：已完成 ${s.completed}，运行中 ${s.running}，失败 ${s.failed}，等待中 ${s.waiting}`
})

// 不匹配状态筛选的任务节点置灰：筛选为 all 或非法值时不置灰
function isDimStatus(status) {
  const filter = props.statusFilter
  if (filter === 'all' || !GRAPH_STATUS[filter]) return false
  return status !== filter
}

// 状态中文文案：失败显示「需处理」
function statusText(status) {
  if (status === 'failed') return '需处理'
  return GRAPH_STATUS[status]?.label || '等待中'
}

// 子会话标题：空标题兜底
function nodeTitle(node) {
  const title = node && node.title
  return typeof title === 'string' && title.trim() ? title : '未命名任务'
}

// 岗位中文名：优先节点已有 roleLabel，其次岗位 key 映射
function roleLabelOf(node) {
  if (node && typeof node.roleLabel === 'string' && node.roleLabel) return node.roleLabel
  const key = node && node.roleKey
  return (key && ROLE_LABELS[key]) || ROLE_LABELS.generic
}

// 节点读屏与悬浮文案：标题 · 岗位 · 状态
function nodeLabel(item) {
  if (!item) return ''
  return `${nodeTitle(item.node)} · ${roleLabelOf(item.node)} · ${statusText(item.status)}`
}

// 详情卡派生字段
const selectedDuration = computed(() => formatDuration(selectedItem.value?.node?.durationMs))
const selectedFailureReason = computed(() => taskFailureReason(selectedItem.value?.node))
const selectedResultText = computed(() => taskResultText(selectedItem.value?.node))
const selectedFiles = computed(() => {
  const files = selectedItem.value?.node?.files
  return Array.isArray(files) ? files.filter((f) => f && typeof f.file === 'string' && f.file) : []
})
</script>

<style scoped>
.sg-canvas-wrap {
  position: relative;
  width: 100%;
  padding-bottom: 4px;
}

.graph-board {
  box-sizing: border-box;
  padding: 12px 0 14px;
  border: 1px solid #e5e7eb;
  border-radius: 16px;
  background: #fff;
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
  overflow: hidden;
}

/* 根会话行 */
.sg-root-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 18px;
  margin: 0 14px 10px;
  padding: 10px 12px;
  border: 1px solid #f0e2be;
  border-radius: 12px;
  background: linear-gradient(135deg, #fffdf7 0%, #fff 60%);
}
.sg-root-node {
  flex: 1 1 360px;
  min-width: 280px;
  max-width: 640px;
}
.sg-root-side {
  flex: 0 1 240px;
  width: 240px;
  max-width: 100%;
  margin-left: auto;
}
.sg-root-side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
  font-size: 11px;
  color: #6b7280;
  white-space: nowrap;
}
.sg-root-side-head b {
  font-weight: 600;
  color: #15803d;
}
.sg-segbar {
  display: flex;
  height: 8px;
  border-radius: 99px;
  overflow: hidden;
  gap: 2px;
  background: #f1f5f9;
}
.sg-seg {
  display: block;
  height: 100%;
  border-radius: 99px;
}
.sg-seg.seg-completed { background: #22c55e; }
.sg-seg.seg-running {
  background: repeating-linear-gradient(45deg, #3b82f6 0 6px, #60a5fa 6px 12px);
  background-size: 16px 16px;
  animation: sg-seg-stripes 1s linear infinite;
}
.sg-seg.seg-failed { background: #ef4444; }
.sg-seg.seg-waiting { background: #cbd5e1; }

/* 根会话行：最新一条会话内容（2026-12-22 用户要求：首席技术官那一行实时更新最新会话） */
.sg-root-latest {
  flex: 1 1 100%;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid #f1e4c3;
  border-radius: 10px;
  background: #fffdf7;
}
.sg-root-latest-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 4px;
  font-size: 11px;
  color: #6b7280;
}
.sg-root-latest-label {
  font-weight: 600;
  color: #8a6508;
}
.sg-root-latest-role {
  padding: 1px 7px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
  font-weight: 600;
}
.sg-root-latest-role.is-assistant {
  background: #e0f2fe;
  color: #0369a1;
}
.sg-root-latest-role.is-user {
  background: #fef3c7;
  color: #92400e;
}
.sg-root-latest-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: #374151;
  white-space: pre-wrap;
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 任务时间线标题 */
.sg-timeline-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 0 16px;
  margin-bottom: 4px;
  font-size: 11px;
  color: #6b7280;
}
.sg-timeline-title {
  font-size: 12px;
  font-weight: 600;
  color: #374151;
}

/* 横向任务时间线轨道 */
.sg-timeline-scroll {
  overflow-x: auto;
  padding: 0 14px 8px;
}
.sg-timeline {
  position: relative;
  height: 238px;
  margin: 0 auto;
}
/* 有运行中任务气泡时加高时间线：下侧气泡（卡片下方 8px 起）与时间标签留出空间 */
.sg-timeline.has-bubbles {
  height: 316px;
}
.sg-axis {
  position: absolute;
  left: 21px;
  right: 21px;
  top: 150px;
  height: 2px;
  border-radius: 2px;
  background: #e2e8f0;
}
.sg-dot-time {
  position: absolute;
  bottom: 4px;
  transform: translateX(-50%);
  font-size: 11px;
  line-height: 14px;
  color: #64748b;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}
.sg-stem {
  position: absolute;
  width: 0;
  border-left: 1px dashed #cbd5e1;
  pointer-events: none;
}
.sg-dot {
  position: absolute;
  top: 145px;
  width: 10px;
  height: 10px;
  padding: 0;
  transform: translateX(-50%);
  border: 2px solid #fff;
  border-radius: 50%;
  background: #94a3b8;
  box-shadow: 0 0 0 1px rgba(15, 23, 42, 0.08);
  cursor: pointer;
  transition: box-shadow 0.16s ease, opacity 0.16s ease;
}
.sg-dot.st-completed { background: #22c55e; }
.sg-dot.st-running { background: #3b82f6; }
.sg-dot.st-failed { background: #ef4444; }
.sg-dot.st-waiting { background: #94a3b8; }
.sg-dot.is-active {
  box-shadow: 0 0 0 2px #b8860b;
  z-index: 2;
}
.sg-dot.is-dim {
  opacity: 0.35;
}

/* 任务节点卡片（复用缩小版 Agent 头像） */
.sg-task-node {
  position: absolute;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 5px;
  max-width: 178px;
  height: 40px;
  padding: 0 9px 0 4px;
  border: 1px solid #e5e7eb;
  border-radius: 20px 10px 10px 20px;
  background: #fff;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease, opacity 0.16s ease;
}
.sg-task-node:hover,
.sg-task-node:focus-visible {
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.1);
}
.sg-task-node.st-failed {
  border-color: #fecaca;
  background: #fff8f8;
}
.sg-task-node.st-running {
  border-color: #bfdbfe;
  background: #f7fbff;
}
.sg-task-node.is-active {
  border-color: #b8860b;
  background: #fdf6e3;
  box-shadow: 0 2px 8px rgba(184, 134, 11, 0.25);
  z-index: 3;
}
.sg-task-node.is-dim {
  opacity: 0.4;
}
.sg-task-avatar {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 30px;
  height: 30px;
  border: 1px solid #eef2f7;
  border-radius: 50%;
  background: #f8fafc;
  overflow: hidden;
}
.sg-task-name {
  font-size: 12px;
  color: #374151;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-task-node.st-failed .sg-task-name { color: #b91c1c; }
.sg-task-node.st-running .sg-task-name { color: #1d4ed8; }
.sg-task-status {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #94a3b8;
}
.sg-task-node.st-completed .sg-task-status { background: #22c55e; }
.sg-task-node.st-running .sg-task-status { background: #3b82f6; }
.sg-task-node.st-failed .sg-task-status { background: #ef4444; }
.sg-task-node.st-waiting .sg-task-status { background: #94a3b8; }

/* 运行中任务会话气泡（2026-12-22 用户要求：节点旁实时展示 agent 最新会话内容） */
.sg-task-bubble {
  position: absolute;
  z-index: 3;
  /* 宽度随正文长度自适应：短文本收窄、长文本到上限换行（2026-12-22 用户要求：限制最大长度与宽度） */
  width: max-content;
  min-width: 88px;
  max-width: 240px;
  box-sizing: border-box;
  padding: 6px 8px;
  border: 1px solid #bfdbfe;
  border-radius: 10px;
  background: #fff;
  box-shadow: 0 4px 14px rgba(37, 99, 235, 0.14);
  pointer-events: none;
}
.sg-task-bubble::after {
  content: '';
  position: absolute;
  left: 50%;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  background: #fff;
  border: 1px solid #bfdbfe;
  transform: rotate(45deg);
}
/* 上侧节点：气泡在节点上方，小尾巴朝下指向节点 */
.sg-task-bubble.is-up::after {
  bottom: -5px;
  border-top: none;
  border-left: none;
}
/* 下侧节点：气泡在节点下方，小尾巴朝上指向节点 */
.sg-task-bubble.is-down::after {
  top: -5px;
  border-bottom: none;
  border-right: none;
}
.sg-bubble-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 2px;
  font-size: 10.5px;
  color: #94a3b8;
}
.sg-bubble-role {
  padding: 0 6px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
  font-weight: 600;
}
.sg-bubble-role.is-assistant {
  background: #e0f2fe;
  color: #0369a1;
}
.sg-bubble-role.is-user {
  background: #fef3c7;
  color: #92400e;
}
.sg-bubble-time {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.sg-bubble-text {
  margin: 0;
  font-size: 11.5px;
  line-height: 15px;
  /* 最大长度：最多展示三行（3 × 15px = 45px），超出省略 */
  max-height: 45px;
  color: #374151;
  white-space: pre-wrap;
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 下方任务详情卡 */
.sg-task-detail {
  margin: 12px 14px 4px;
  padding: 12px 14px;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  background: #fff;
}
.sg-detail-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.sg-detail-avatar {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 46px;
  height: 46px;
  border: 1px solid #eef2f7;
  border-radius: 50%;
  background: #f8fafc;
  overflow: hidden;
}
.sg-detail-title-wrap {
  min-width: 0;
}
.sg-detail-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
  color: #1f2937;
  word-break: break-word;
}
.sg-detail-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 5px;
}
.sg-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.sg-badge.is-completed { background: #dcfce7; color: #15803d; }
.sg-badge.is-running { background: #dbeafe; color: #1d4ed8; }
.sg-badge.is-failed { background: #fee2e2; color: #b91c1c; }
.sg-badge.is-waiting { background: #f1f5f9; color: #475569; }
.sg-badge.is-role { background: #f1f5f9; color: #475569; }
.sg-detail-meta {
  font-size: 11px;
  color: #94a3b8;
}
.sg-detail-grid {
  display: grid;
  grid-template-columns: 88px 1fr;
  gap: 8px 10px;
  margin: 10px 0 0;
  font-size: 12px;
}
.sg-detail-grid dt {
  color: #94a3b8;
}
.sg-detail-grid dd {
  margin: 0;
  line-height: 1.6;
  color: #374151;
  word-break: break-word;
}
.sg-failure {
  margin-top: 4px;
  padding: 6px 9px;
  border: 1px solid #fecaca;
  border-radius: 8px;
  background: #fef2f2;
  color: #b91c1c;
}
.sg-detail-files {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.sg-file-chip {
  padding: 2px 8px;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #f1f5f9;
  color: #475569;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  cursor: pointer;
}
.sg-file-chip:hover,
.sg-file-chip:focus-visible {
  border-color: #93c5fd;
  color: #1d4ed8;
}
.sg-detail-empty {
  color: #94a3b8;
}
/* 最后一次会话小眼睛按钮（2026-12-22 用户要求：放在详情卡左侧，点击按钮弹窗查看） */
.sg-last-eye {
  flex: none;
  align-self: center;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  padding: 0;
  border: 1px solid #e2e8f0;
  border-radius: 50%;
  background: #f8fafc;
  color: #64748b;
  font-size: 16px;
  cursor: pointer;
  transition: color 0.15s, border-color 0.15s, background 0.15s;
}
.sg-last-eye:hover,
.sg-last-eye:focus-visible {
  border-color: #93c5fd;
  background: #eff6ff;
  color: #1d4ed8;
}
.sg-detail-foot {
  display: flex;
  justify-content: flex-end;
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid #f1f5f9;
}
.sg-open-session {
  height: 30px;
  padding: 0 12px;
  border: 1px solid #b8860b;
  border-radius: 8px;
  background: #b8860b;
  color: #fff;
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
}
.sg-open-session:hover,
.sg-open-session:focus-visible {
  background: #a2760a;
  border-color: #a2760a;
}

/* 无子会话空态 */
.sg-empty-hint {
  margin: 14px;
  padding: 28px 20px;
  border: 1px dashed #cbd5e1;
  border-radius: 12px;
  background: #f8fafc;
  text-align: center;
}
.sg-empty-title {
  font-size: 13.5px;
  font-weight: 600;
  color: #334155;
}
.sg-empty-desc {
  margin-top: 6px;
  font-size: 12px;
  line-height: 1.5;
  color: #64748b;
}

@keyframes sg-seg-stripes {
  from { background-position: 0 0; }
  to { background-position: 16px 0; }
}

@media (max-width: 560px) {
  .sg-timeline-sub {
    display: none;
  }
  .sg-detail-grid {
    grid-template-columns: 72px 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sg-seg.seg-running {
    animation: none !important;
  }
  .sg-dot,
  .sg-task-node,
  .sg-last-eye {
    transition: none !important;
  }
}
</style>
