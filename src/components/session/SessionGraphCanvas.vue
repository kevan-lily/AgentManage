<!--
  SessionGraphCanvas：会话关系图画布（方案 D 岗位树形折叠清单 + 异常置顶，2026-12-22 用户确认）
  - 根会话行：SessionGraphNode 根节点 + 子会话完成进度分段条
  - 异常置顶区：失败与运行中子会话固定列在岗位清单上方，点击打开详情
  - 岗位清单：按固定岗位顺序折叠/展开；岗位行展示四态分布迷你条、四态数量与最近活动时间；
    展开后子会话按失败→运行中→等待中→已完成排序，默认最多 5 条并支持展开其余/收起
  - 顶部四态统计筛选：不匹配状态的岗位、异常卡与子会话行变淡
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
        <div class="sg-empty-desc">首席技术官派发任务后，子会话会按岗位收纳到下方清单</div>
      </div>

      <template v-else>
        <!-- 异常置顶区：失败与运行中始终置顶显示 -->
        <section v-if="view.focus.length > 0" class="sg-focus" aria-label="需处理与运行中">
          <div class="sg-focus-head">
            <span class="sg-focus-title">需处理与运行中</span>
            <span class="sg-focus-sub">失败 {{ stats.failed }} · 运行中 {{ stats.running }} · 始终置顶显示</span>
          </div>
          <div class="sg-focus-grid">
            <button
              v-for="it in view.focus"
              :key="'focus-' + it.index"
              type="button"
              class="sg-focus-card"
              :class="['status-' + it.status, { 'is-dim': isDimStatus(it.status) }]"
              :title="nodeTitle(it.node)"
              @click="emit('open-node', it.node)"
            >
              <span class="sg-focus-bar" aria-hidden="true" />
              <span class="sg-focus-main">
                <span class="sg-focus-name">{{ nodeTitle(it.node) }}</span>
                <span class="sg-focus-meta">{{ focusMeta(it) }}</span>
              </span>
            </button>
          </div>
        </section>

        <!-- 岗位树形折叠清单 -->
        <div class="sg-tree-hd">
          <span class="sg-tree-title">按岗位查看子会话</span>
          <span class="sg-tree-sub">{{ view.groups.length }} 个岗位 · {{ stats.total }} 个子会话 · 点击岗位展开或收起</span>
        </div>

        <div class="sg-groups">
          <section
            v-for="g in view.groups"
            :key="'group-' + g.key"
            class="sg-group"
            :class="{ 'is-open': isOpen(g.key), 'is-dim': isGroupDim(g) }"
          >
            <button
              type="button"
              class="sg-group-head"
              :aria-expanded="isOpen(g.key)"
              :title="isOpen(g.key) ? '点击收起该岗位子会话' : '点击展开该岗位子会话'"
              @click="toggleGroup(g.key)"
            >
              <span class="sg-group-caret" aria-hidden="true">{{ isOpen(g.key) ? '▾' : '▸' }}</span>
              <span class="sg-group-bar" :style="{ background: g.color }" aria-hidden="true" />
              <span class="sg-group-ava" :style="{ background: g.color }" aria-hidden="true">{{ g.short }}</span>
              <span class="sg-group-name">{{ g.roleLabel }}</span>
              <span class="sg-group-count">{{ g.count }} 个子会话</span>
              <span class="sg-dist" role="img" :aria-label="distLabel(g)">
                <i
                  v-for="seg in distSegs(g)"
                  :key="seg.key"
                  :class="{ 'is-dim-seg': isDimStatus(seg.key) }"
                  :style="{ flex: seg.count, background: STATUS_BAR_COLORS[seg.key] }"
                />
              </span>
              <span class="sg-group-dcount">{{ groupCountsText(g) }}</span>
              <span v-if="g.latestLabel" class="sg-group-time">最近 {{ g.latestLabel }}</span>
            </button>

            <div v-if="isOpen(g.key)" class="sg-group-body">
              <button
                v-for="it in visibleRows(g)"
                :key="'row-' + it.index"
                type="button"
                class="sg-row"
                :class="['status-' + it.status, { 'is-dim': isDimStatus(it.status) }]"
                :title="nodeTitle(it.node)"
                @click="emit('open-node', it.node)"
              >
                <span class="sg-row-dot" :class="'dot-' + it.status" aria-hidden="true" />
                <span class="sg-row-title">{{ nodeTitle(it.node) }}</span>
                <span v-if="statusFlag(it.status)" class="sg-row-flag" :class="'flag-' + it.status">{{ statusFlag(it.status) }}</span>
                <span class="sg-row-meta">{{ rowMeta(it) }}</span>
              </button>
              <button
                v-if="g.count > view.visibleLimit"
                type="button"
                class="sg-expand"
                @click="toggleShowAll(g.key)"
              >{{ isShowAll(g.key) ? '收起子会话 ▴' : '展开其余 ' + (g.count - view.visibleLimit) + ' 个子会话 ▾' }}</button>
            </div>
          </section>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import SessionGraphNode from './SessionGraphNode.vue'
import { buildRoleGroups, GRAPH_STATUS, formatDuration, formatListTime } from '../../utils/sessionGraph.js'

const props = defineProps({
  // 关系图数据（buildSessionGraph + attachFiles 产物）：{ root, children, stats }
  graph: { type: Object, default: null },
  // 顶部四态统计筛选：'all' | 'running' | 'completed' | 'failed' | 'waiting'
  statusFilter: { type: String, default: 'all' },
  // 页面轮询时间（毫秒时间戳）：用于列表时间与「最近」标签格式化
  now: { type: Number, default: 0 }
})

const emit = defineEmits(['open-node', 'open-file'])

// 岗位分布迷你条四态颜色（顺序：完成、运行中、失败、等待中）
const STATUS_BAR_COLORS = {
  completed: '#22c55e',
  running: '#3b82f6',
  failed: '#ef4444',
  waiting: '#cbd5e1'
}
const DIST_KEYS = ['completed', 'running', 'failed', 'waiting']

const children = computed(() => (Array.isArray(props.graph?.children) ? props.graph.children : []))
const rootNode = computed(() => props.graph?.root || null)
const nowMs = computed(() => (Number.isFinite(props.now) && props.now > 0 ? props.now : Date.now()))

// 岗位树形折叠清单数据：由纯函数计算，组件只负责展开态与展示
const view = computed(() => buildRoleGroups(children.value, { now: nowMs.value }))

// 已展开岗位 key 列表与「展开全部」集合（默认展开首个异常岗位，用户手动切换后不被轮询覆盖）
const expandedKeys = ref([])
const showAllMap = ref({})
let expandedInitialized = false

function applyDefaultExpanded() {
  if (expandedInitialized) return
  const key = view.value.defaultExpandedKey
  if (!key) return
  expandedKeys.value = [key]
  expandedInitialized = true
}

// 切换根会话时重置展开态并重新应用默认展开
watch(
  () => rootNode.value?.id || '',
  () => {
    expandedInitialized = false
    expandedKeys.value = []
    showAllMap.value = {}
    applyDefaultExpanded()
  },
  { immediate: true }
)

// 首次拿到子会话数据时补一次默认展开（空集合阶段 defaultExpandedKey 为空串）
watch(() => view.value.defaultExpandedKey, () => applyDefaultExpanded(), { immediate: true })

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

// 岗位是否展开
function isOpen(key) {
  return expandedKeys.value.includes(key)
}

// 点击岗位行切换展开/收起
function toggleGroup(key) {
  if (typeof key !== 'string' || !key) return
  expandedInitialized = true
  expandedKeys.value = isOpen(key)
    ? expandedKeys.value.filter((k) => k !== key)
    : [...expandedKeys.value, key]
}

// 该岗位是否已展开全部子会话
function isShowAll(key) {
  return showAllMap.value[key] === true
}

// 切换某岗位「展开其余 / 收起子会话」
function toggleShowAll(key) {
  if (typeof key !== 'string' || !key) return
  showAllMap.value = { ...showAllMap.value, [key]: !isShowAll(key) }
}

// 当前可见子会话行：未展开全部时截取到默认上限
function visibleRows(group) {
  if (!group || !Array.isArray(group.items)) return []
  return isShowAll(group.key) ? group.items : group.items.slice(0, view.value.visibleLimit)
}

// 不匹配状态筛选的岗位/卡片/子会话行置灰：筛选为 all 或非法值时不置灰
function isDimStatus(status) {
  const filter = props.statusFilter
  if (filter === 'all' || !GRAPH_STATUS[filter]) return false
  return status !== filter
}

// 岗位四态分布中没有匹配当前筛选的状态时整行变淡
function isGroupDim(group) {
  const filter = props.statusFilter
  if (filter === 'all' || !GRAPH_STATUS[filter]) return false
  return !(group && group.distribution && group.distribution[filter] > 0)
}

// 四态分布迷你条分段（过滤数量为 0 的状态）
function distSegs(group) {
  const d = group && group.distribution ? group.distribution : {}
  return DIST_KEYS
    .map((key) => ({ key, count: d[key] > 0 ? d[key] : 0 }))
    .filter((seg) => seg.count > 0)
}

// 分布迷你条读屏文案
function distLabel(group) {
  const d = group && group.distribution ? group.distribution : {}
  return `完成 ${d.completed || 0} · 运行中 ${d.running || 0} · 失败 ${d.failed || 0} · 等待中 ${d.waiting || 0}`
}

// 岗位行四态数量文案
function groupCountsText(group) {
  const d = group && group.distribution ? group.distribution : {}
  return `运行 ${d.running || 0} · 完成 ${d.completed || 0} · 失败 ${d.failed || 0} · 等待 ${d.waiting || 0}`
}

// 子会话标题：空标题兜底
function nodeTitle(node) {
  const title = node && node.title
  return typeof title === 'string' && title.trim() ? title : '未命名任务'
}

// 异常卡副文案：岗位 · 状态 · 耗时
function focusMeta(it) {
  const node = it?.node || {}
  const status = it?.status || 'waiting'
  const label = status === 'failed' ? '需处理' : (GRAPH_STATUS[status]?.label || status)
  const role = typeof node.roleLabel === 'string' && node.roleLabel ? node.roleLabel : '通用代理'
  const parts = [role, label]
  const dur = formatDuration(node.durationMs)
  if (dur) parts.push(dur)
  return parts.join(' · ')
}

// 子会话行状态标记：失败「需处理」、运行中「运行中」
function statusFlag(status) {
  if (status === 'failed') return '需处理'
  if (status === 'running') return '运行中'
  return ''
}

// 子会话行副文案：耗时（等待中显示状态）· 文件数 · 最近活动时间
function rowMeta(it) {
  const node = it?.node || {}
  const status = it?.status || 'waiting'
  const parts = []
  if (status === 'waiting') {
    parts.push('等待中')
  } else {
    const dur = formatDuration(node.durationMs)
    if (dur) parts.push(dur)
  }
  const fileCount = Array.isArray(node.files) ? node.files.length : 0
  if (fileCount > 0) parts.push(`${fileCount} 文件`)
  const activityAt = it?.activityAt
  if (typeof activityAt === 'number' && Number.isFinite(activityAt)) {
    const time = formatListTime(activityAt, nowMs.value)
    if (time) parts.push(time)
  }
  return parts.join(' · ')
}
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

/* 异常置顶区 */
.sg-focus {
  margin: 0 14px 10px;
  padding: 8px 10px;
  border: 1px solid #eef2f7;
  border-radius: 12px;
  background: #fbfcfe;
}
.sg-focus-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 8px;
  margin-bottom: 7px;
  font-size: 11px;
  color: #6b7280;
}
.sg-focus-title {
  font-size: 12px;
  font-weight: 600;
  color: #374151;
}
.sg-focus-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 7px;
}
.sg-focus-card {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 6px 8px;
  border: 1px solid #e5e7eb;
  border-radius: 9px;
  background: #fff;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: box-shadow 0.16s ease, border-color 0.16s ease, opacity 0.16s ease;
}
.sg-focus-card:hover,
.sg-focus-card:focus-visible {
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
}
.sg-focus-card.status-failed {
  border-color: #fecaca;
  background: #fff8f8;
}
.sg-focus-card.status-running {
  border-color: #bfdbfe;
  background: #f7fbff;
}
.sg-focus-card.is-dim {
  opacity: 0.35;
}
.sg-focus-bar {
  flex-shrink: 0;
  align-self: stretch;
  width: 3px;
  border-radius: 2px;
  background: #94a3b8;
}
.sg-focus-card.status-failed .sg-focus-bar { background: #ef4444; }
.sg-focus-card.status-running .sg-focus-bar { background: #3b82f6; }
.sg-focus-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sg-focus-name {
  font-size: 11.5px;
  font-weight: 600;
  color: #334155;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-focus-meta {
  font-size: 10px;
  color: #6b7280;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-focus-card.status-failed .sg-focus-meta { color: #b91c1c; }
.sg-focus-card.status-running .sg-focus-meta { color: #1d4ed8; }

/* 岗位清单标题 */
.sg-tree-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 0 16px;
  margin-bottom: 7px;
  font-size: 11px;
  color: #6b7280;
}
.sg-tree-title {
  font-size: 12px;
  font-weight: 600;
  color: #374151;
}

/* 岗位树形折叠清单 */
.sg-groups {
  padding: 0 14px;
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.sg-group {
  border: 1px solid #e5e7eb;
  border-radius: 11px;
  background: #fff;
  overflow: hidden;
  transition: opacity 0.2s ease, border-color 0.2s ease, box-shadow 0.2s ease;
}
.sg-group.is-open {
  border-color: #bfdbfe;
  box-shadow: 0 2px 9px rgba(37, 99, 235, 0.08);
}
.sg-group.is-dim {
  opacity: 0.45;
}
.sg-group-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 7px;
  width: 100%;
  min-height: 40px;
  padding: 6px 10px;
  border: 0;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
}
.sg-group-head:hover,
.sg-group-head:focus-visible {
  background: #f8fbff;
}
.sg-group.is-open .sg-group-head {
  background: #f8fbff;
}
.sg-group-caret {
  flex-shrink: 0;
  width: 12px;
  font-size: 11px;
  color: #9ca3af;
  text-align: center;
}
.sg-group-bar {
  flex-shrink: 0;
  width: 3px;
  height: 22px;
  border-radius: 2px;
}
.sg-group-ava {
  flex-shrink: 0;
  width: 24px;
  height: 24px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 600;
  color: #fff;
}
.sg-group-name {
  font-size: 12px;
  font-weight: 600;
  color: #374151;
  white-space: nowrap;
}
.sg-group-count {
  font-size: 10.5px;
  color: #9ca3af;
  white-space: nowrap;
}
.sg-dist {
  display: flex;
  flex-shrink: 0;
  width: 72px;
  height: 5px;
  gap: 1px;
  border-radius: 99px;
  overflow: hidden;
  background: #f1f5f9;
}
.sg-dist i {
  display: block;
  border-radius: 99px;
  transition: opacity 0.2s ease;
}
.sg-dist i.is-dim-seg {
  opacity: 0.18;
}
.sg-group-dcount {
  margin-left: auto;
  font-size: 10.5px;
  color: #6b7280;
  white-space: nowrap;
}
.sg-group-time {
  flex-shrink: 0;
  min-width: 56px;
  font-size: 10px;
  color: #9ca3af;
  white-space: nowrap;
  text-align: right;
  font-variant-numeric: tabular-nums;
}

/* 展开展示区：左侧引导线 + 子会话行 */
.sg-group-body {
  position: relative;
  padding: 2px 10px 8px 38px;
  border-top: 1px solid #eef2f7;
  background: #fbfcfe;
}
.sg-group-body::before {
  content: '';
  position: absolute;
  left: 23px;
  top: 0;
  bottom: 24px;
  width: 1px;
  background: #e2e8f0;
}
.sg-row {
  display: flex;
  align-items: center;
  gap: 7px;
  width: 100%;
  min-height: 32px;
  padding: 3px 5px;
  border: 0;
  border-bottom: 1px solid #f1f5f9;
  border-radius: 6px;
  background: transparent;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background 0.14s ease, opacity 0.14s ease;
}
.sg-row:hover,
.sg-row:focus-visible {
  background: #fff;
}
.sg-row.is-dim {
  opacity: 0.32;
}
.sg-row-dot {
  flex-shrink: 0;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #94a3b8;
}
.sg-row-dot.dot-completed { background: #22c55e; }
.sg-row-dot.dot-running { background: #3b82f6; }
.sg-row-dot.dot-failed { background: #ef4444; }
.sg-row-dot.dot-waiting { background: #94a3b8; }
.sg-row-title {
  flex: 1;
  min-width: 0;
  font-size: 11.5px;
  color: #334155;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-row.status-failed .sg-row-title { color: #b91c1c; }
.sg-row.status-waiting .sg-row-title { color: #64748b; }
.sg-row-flag {
  flex-shrink: 0;
  padding: 0 5px;
  border-radius: 4px;
  font-size: 9.5px;
  font-weight: 600;
  line-height: 16px;
  white-space: nowrap;
}
.sg-row-flag.flag-failed {
  color: #b91c1c;
  background: #fee2e2;
  border: 1px solid #fecaca;
}
.sg-row-flag.flag-running {
  color: #1d4ed8;
  background: #dbeafe;
  border: 1px solid #bfdbfe;
}
.sg-row-meta {
  flex-shrink: 0;
  font-size: 10px;
  color: #94a3b8;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.sg-expand {
  display: block;
  width: 100%;
  margin-top: 7px;
  padding: 5px 8px;
  border: 1px dashed #cbd5e1;
  border-radius: 7px;
  background: #fff;
  font: inherit;
  font-size: 10.5px;
  color: #64748b;
  cursor: pointer;
  text-align: center;
}
.sg-expand:hover,
.sg-expand:focus-visible {
  color: #2563eb;
  border-color: #93c5fd;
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
  .sg-group-time {
    display: none;
  }
  .sg-group-dcount {
    flex: 1 1 100%;
    margin-left: 0;
    padding-left: 52px;
  }
  .sg-group-body {
    padding-left: 28px;
  }
  .sg-group-body::before {
    left: 17px;
  }
  .sg-row-meta {
    display: none;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sg-seg.seg-running {
    animation: none !important;
  }
  .sg-group,
  .sg-focus-card,
  .sg-row,
  .sg-dist i {
    transition: none !important;
  }
}
</style>
