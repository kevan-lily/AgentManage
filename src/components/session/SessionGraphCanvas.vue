<!--
  SessionGraphCanvas：会话关系图画布（任务级时间线，2026-12-22 用户确认设计稿）
  - 根会话行：SessionGraphNode 根节点 + 子会话完成进度分段条
  - 任务时间线：每个子会话任务按派发时刻 created 定位在时间轴上，节点在时间轴上下各两层交错排列，
    节点头像复用 AvatarIcon（首页员工卡片同款卡通头像缩小版，运行中带打字动效），圆点颜色表示任务状态；
    时间轴不按小时画网格：任务按派发时刻排序后等距排列，每个任务圆点下方标出自身时间点，总宽度随任务数量伸缩
  - 任务详情卡：点击任务节点或时间点，下方展示任务全名称、岗位、任务状态（失败附失败原因）、
    执行结果、生成的文件（点击文件 chip 打开差异弹窗）、最后一次会话内容（2026-12-22 用户要求：
    拉取该任务会话最新一条带正文的消息，展示角色/时间/正文，超过阈值折叠可展开，失败可重试）
    与「查看任务会话」按钮（透传 open-node）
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
          <div class="sg-timeline" :style="{ width: view.trackWidth + 'px' }">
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
            </template>
          </div>
        </div>

        <!-- 下方任务详情卡 -->
        <section v-if="selectedItem" class="sg-task-detail" aria-label="选中任务详情">
          <div class="sg-detail-head">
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

          <!-- 最后一次会话内容（2026-12-22 用户要求）：该任务会话最新一条带正文的消息 -->
          <div class="sg-last-msg" aria-label="最后一次会话内容">
            <div class="sg-last-head">
              <span class="sg-last-title">最后一次会话</span>
              <span v-if="lastMessage" class="sg-last-meta">
                <span class="sg-last-role" :class="'is-' + lastMessage.role">{{ lastMessage.roleLabel }}</span>
                <span v-if="lastMessageTime" class="sg-last-time">{{ lastMessageTime }}</span>
              </span>
            </div>
            <template v-if="lastMessage">
              <p class="sg-last-text" :class="{ 'is-clamped': !lastExpanded && lastMessageClamped }">{{ lastMessage.text }}</p>
              <button
                v-if="lastMessageClamped"
                type="button"
                class="sg-last-toggle"
                :aria-expanded="lastExpanded"
                @click="lastExpanded = !lastExpanded"
              >{{ lastExpanded ? '收起' : '展开全文' }}</button>
            </template>
            <div v-else-if="lastMsgError" class="sg-last-hint is-error">
              <span>{{ lastMsgError }}</span>
              <button type="button" class="sg-last-retry" @click="retryLastMessage">重试</button>
            </div>
            <div v-else-if="lastMsgLoading" class="sg-last-hint">正在读取最新会话内容…</div>
            <div v-else class="sg-last-hint">暂无会话消息</div>
          </div>

          <div class="sg-detail-foot">
            <button type="button" class="sg-open-session" @click="emit('open-node', selectedItem.node)">查看任务会话</button>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import SessionGraphNode from './SessionGraphNode.vue'
import AvatarIcon from '../workbench/AvatarIcon.vue'
import { getOpencodeClient } from '../../api/client.js'
import {
  buildTaskTimeline,
  taskFailureReason,
  taskResultText,
  lastMessageOf,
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
  now: { type: Number, default: 0 }
})

const emit = defineEmits(['open-node', 'open-file'])

// 时间线布局常量（与模板样式保持一致）
const AXIS_Y = 150
const CARD_H = 40
const LANE_STEP = 46
const STEM_GAP = 12
const CARD_OFFSET_X = 15
// 最后一次会话内容：拉取最近消息条数与正文折叠阈值（超出才显示「展开全文」）
const LAST_MSG_LIMIT = '8'
const LAST_MSG_MAX_CHARS = 600
const LAST_MSG_CLAMP_CHARS = 160

const children = computed(() => (Array.isArray(props.graph?.children) ? props.graph.children : []))
const rootNode = computed(() => props.graph?.root || null)
const nowMs = computed(() => (Number.isFinite(props.now) && props.now > 0 ? props.now : Date.now()))

// 任务级时间线数据：由纯函数计算位置、轨道、刻度与默认选中任务
const view = computed(() => buildTaskTimeline(children.value, { now: nowMs.value }))

// 用户选中的任务索引：切换根会话时清空，轮询刷新时若仍存在则保持
const selectedIndex = ref(null)

// 最后一次会话内容（2026-12-22 用户要求）：展示选中任务会话最新一条带正文的消息
const lastMessage = ref(null)
const lastMsgLoading = ref(false)
const lastMsgError = ref('')
// 当前展示内容所属会话 id：切节点时清空旧内容，避免短暂串到上一个任务
const lastMsgSid = ref('')
// 正文是否展开（超出阈值默认折叠 3 行）
const lastExpanded = ref(false)
// 已拉取消息缓存：sessionID -> { updated, message }（节点 updated 未变时复用，减少轮询请求）
const lastMsgCache = new Map()
// 请求序号守卫：切换节点后丢弃晚到的旧响应
let lastMsgSeq = 0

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

// 当前选中任务会话 id 与 updated：驱动最后一次会话内容拉取
const selectedSessionId = computed(() => {
  const id = selectedItem.value?.node?.id
  return typeof id === 'string' ? id : ''
})
const selectedSessionUpdated = computed(() => {
  const updated = selectedItem.value?.node?.updated
  return typeof updated === 'number' && Number.isFinite(updated) ? updated : null
})

const lastMessageTime = computed(() => {
  const ts = lastMessage.value?.created
  return typeof ts === 'number' && Number.isFinite(ts) && ts > 0 ? formatListTime(ts, nowMs.value) : ''
})

// 正文超过阈值时默认折叠，提供展开/收起
const lastMessageClamped = computed(() => {
  const text = lastMessage.value?.text
  return typeof text === 'string' && text.length > LAST_MSG_CLAMP_CHARS
})

// 拉取选中任务会话最新消息（message.list 倒序取最近几条 → lastMessageOf 选最新带正文的消息）：
// 同会话 updated 未变时复用缓存；切换节点后旧响应按请求序号丢弃；失败保留已有内容并给重试
async function loadLastMessage(sid, updated) {
  const seq = ++lastMsgSeq
  if (!sid) {
    lastMsgSid.value = ''
    lastMessage.value = null
    lastMsgLoading.value = false
    lastMsgError.value = ''
    return
  }
  const cached = lastMsgCache.get(sid)
  if (cached && cached.updated === updated) {
    lastMsgSid.value = sid
    lastMessage.value = cached.message
    lastMsgLoading.value = false
    lastMsgError.value = ''
    return
  }
  // 同一会话刷新时保留旧内容避免闪烁；切到别的会话先清空，避免串内容
  const sameSession = lastMsgSid.value === sid
  const keep = sameSession ? lastMessage.value : null
  lastMsgSid.value = sid
  if (!sameSession) lastMessage.value = null
  lastMsgLoading.value = true
  lastMsgError.value = ''
  try {
    const client = await getOpencodeClient()
    const r = await client.message.list({ sessionID: sid, limit: LAST_MSG_LIMIT, order: 'desc' })
    if (seq !== lastMsgSeq) return
    const rows = Array.isArray(r?.data) ? r.data : []
    const message = lastMessageOf(rows, LAST_MSG_MAX_CHARS)
    lastMsgCache.set(sid, { updated, message })
    lastMessage.value = message
    lastMsgLoading.value = false
  } catch (e) {
    if (seq !== lastMsgSeq) return
    lastMessage.value = keep
    lastMsgError.value = '最新会话读取失败：' + (e?.message || e)
    lastMsgLoading.value = false
  }
}

// 读取失败重试：清当前会话缓存后重新拉取
function retryLastMessage() {
  const sid = selectedSessionId.value
  if (!sid) return
  lastMsgCache.delete(sid)
  loadLastMessage(sid, selectedSessionUpdated.value)
}

// 选中任务变化（含轮询 updated 变化）时同步最后一次会话内容；切换节点时收起展开态
watch(
  [selectedSessionId, selectedSessionUpdated],
  (next, prev) => {
    const sid = next[0]
    const updated = next[1]
    const prevSid = Array.isArray(prev) ? prev[0] : ''
    if (sid !== prevSid) lastExpanded.value = false
    loadLastMessage(sid, updated)
  },
  { immediate: true }
)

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
/* 最后一次会话内容（2026-12-22 用户要求）：独立区块，最新一条带正文的消息 */
.sg-last-msg {
  margin-top: 10px;
  padding: 9px 10px;
  border: 1px solid #eef2f7;
  border-radius: 10px;
  background: #f8fafc;
}
.sg-last-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 5px;
}
.sg-last-title {
  font-size: 12px;
  font-weight: 600;
  color: #475569;
}
.sg-last-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: #94a3b8;
}
.sg-last-role {
  padding: 0 6px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
  font-weight: 600;
}
.sg-last-role.is-assistant {
  background: #e0f2fe;
  color: #0369a1;
}
.sg-last-role.is-user {
  background: #fef3c7;
  color: #92400e;
}
.sg-last-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.65;
  color: #1f2937;
  white-space: pre-wrap;
  word-break: break-word;
}
.sg-last-text.is-clamped {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
}
.sg-last-toggle,
.sg-last-retry {
  margin-top: 5px;
  padding: 0;
  border: none;
  background: none;
  color: #2563eb;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}
.sg-last-toggle:hover,
.sg-last-toggle:focus-visible,
.sg-last-retry:hover,
.sg-last-retry:focus-visible {
  text-decoration: underline;
}
.sg-last-hint {
  font-size: 12px;
  line-height: 1.5;
  color: #94a3b8;
}
.sg-last-hint.is-error {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  color: #b91c1c;
}
.sg-last-hint.is-error .sg-last-retry {
  margin-top: 0;
  color: #b91c1c;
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
  .sg-task-node {
    transition: none !important;
  }
}
</style>
