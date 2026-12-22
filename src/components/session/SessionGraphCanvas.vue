<!--
  SessionGraphCanvas：会话关系图画布（方案 K 横向时间站点 + 下方明细面板，2026-12-22 用户确认）
  - 根会话行：SessionGraphNode 根节点 + 子会话完成进度分段条
  - 时间站点轨道：按子会话派发时间所在自然小时分站（每小时一个站点，2026-12-22 用户要求），圆点颜色表示该小时最需关注状态，
    站点下方展示时间标签与数量，末端固定「现在」标记；点击站点切换下方明细
  - 下方明细面板：显示选中站点的范围、数量、四态分布、上一站/下一站按钮与明细卡片网格；
    明细卡按失败→运行中→等待中→已完成排序，点击透传 open-node
  - 顶部四态统计筛选：不匹配状态的站点与明细卡变淡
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
        <div class="sg-empty-desc">首席技术官派发任务后，子会话会按派发时间所在小时排列到时间站点上</div>
      </div>

      <template v-else>
        <!-- 时间站点标题 -->
        <div class="sg-stations-hd">
          <span class="sg-stations-title">派发时间站点（按小时）</span>
          <span class="sg-stations-sub">{{ view.stations.length }} 个时间站点 · {{ stats.total }} 个子会话 · 点击站点查看该小时明细</span>
        </div>

        <!-- 横向时间站点轨道 -->
        <div class="sg-stations-scroll">
          <div class="sg-stations-track" role="tablist" aria-label="派发时间站点">
            <button
              v-for="st in view.stations"
              :key="'station-' + st.key"
              type="button"
              role="tab"
              class="sg-station"
              :class="['st-' + st.status, { 'is-active': st.key === activeKey, 'is-dim': isStationDim(st) }]"
              :aria-selected="st.key === activeKey"
              :title="stationLabel(st)"
              @click="selectStation(st.key)"
            >
              <span class="sg-station-dot" aria-hidden="true" />
              <span class="sg-station-time">{{ st.label }}</span>
              <span class="sg-station-count">{{ st.count }}</span>
            </button>
            <span class="sg-station-now" aria-hidden="true"><i />现在</span>
          </div>
        </div>

        <!-- 下方明细面板 -->
        <section v-if="selectedStation" class="sg-detail" aria-label="选中时间站点明细">
          <div class="sg-detail-head">
            <div class="sg-detail-title">
              <span class="sg-detail-range">{{ selectedStation.rangeLabel }}</span>
              <span class="sg-detail-count">{{ selectedStation.count }} 个子会话</span>
              <span class="sg-detail-dist">{{ stationDistText(selectedStation) }}</span>
            </div>
            <div class="sg-detail-nav">
              <button
                type="button"
                class="sg-detail-step"
                :disabled="!hasPrev"
                @click="goStation(-1)"
              >‹ 上一站</button>
              <button
                type="button"
                class="sg-detail-step"
                :disabled="!hasNext"
                @click="goStation(1)"
              >下一站 ›</button>
            </div>
          </div>
          <div class="sg-detail-grid">
            <button
              v-for="it in selectedStation.items"
              :key="'detail-' + it.index"
              type="button"
              class="sg-detail-card"
              :class="['status-' + it.status, { 'is-dim': isDimStatus(it.status) }]"
              :title="nodeTitle(it.node)"
              @click="emit('open-node', it.node)"
            >
              <span class="sg-detail-bar" aria-hidden="true" />
              <span class="sg-detail-main">
                <span class="sg-detail-name">{{ nodeTitle(it.node) }}</span>
                <span class="sg-detail-meta">{{ cardMeta(it) }}</span>
              </span>
            </button>
          </div>
        </section>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import SessionGraphNode from './SessionGraphNode.vue'
import { buildTimeStations, GRAPH_STATUS, formatDuration } from '../../utils/sessionGraph.js'

const props = defineProps({
  // 关系图数据（buildSessionGraph + attachFiles 产物）：{ root, children, stats }
  graph: { type: Object, default: null },
  // 顶部四态统计筛选：'all' | 'running' | 'completed' | 'failed' | 'waiting'
  statusFilter: { type: String, default: 'all' },
  // 页面轮询时间（毫秒时间戳）：用于时间站点标签格式化
  now: { type: Number, default: 0 }
})

const emit = defineEmits(['open-node', 'open-file'])

const children = computed(() => (Array.isArray(props.graph?.children) ? props.graph.children : []))
const rootNode = computed(() => props.graph?.root || null)
const nowMs = computed(() => (Number.isFinite(props.now) && props.now > 0 ? props.now : Date.now()))

// 时间站点数据：由纯函数计算，组件只负责选中态与展示
const view = computed(() => buildTimeStations(children.value, { now: nowMs.value }))

// 选中站点 key：用户点击后固定，轮询刷新时若站点仍存在则保持，否则回退默认站点
const selectedKey = ref('')

// 切换根会话时清空选中站点
watch(
  () => rootNode.value?.id || '',
  () => {
    selectedKey.value = ''
  }
)

// 站点列表变化时校正选中站点：失效回退 defaultKey（默认最后一个站点）
watch(
  () => view.value.stations,
  (list) => {
    if (!Array.isArray(list) || !list.some((st) => st.key === selectedKey.value)) {
      selectedKey.value = view.value.defaultKey
    }
  },
  { immediate: true }
)

// 当前生效站点 key：selectedKey 有效用 selectedKey，否则用 defaultKey
const activeKey = computed(() => {
  const list = view.value.stations
  if (list.some((st) => st.key === selectedKey.value)) return selectedKey.value
  return view.value.defaultKey
})

const selectedIndex = computed(() => view.value.stations.findIndex((st) => st.key === activeKey.value))
const selectedStation = computed(() => view.value.stations[selectedIndex.value] || null)
const hasPrev = computed(() => selectedIndex.value > 0)
const hasNext = computed(() => selectedIndex.value >= 0 && selectedIndex.value < view.value.stations.length - 1)

// 点击站点切换选中
function selectStation(key) {
  if (typeof key !== 'string' || !key) return
  if (!view.value.stations.some((st) => st.key === key)) return
  selectedKey.value = key
}

// 上一站 / 下一站切换：越界不动作
function goStation(step) {
  const next = selectedIndex.value + (step < 0 ? -1 : 1)
  if (next < 0 || next >= view.value.stations.length) return
  selectedKey.value = view.value.stations[next].key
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

// 不匹配状态筛选的明细卡置灰：筛选为 all 或非法值时不置灰
function isDimStatus(status) {
  const filter = props.statusFilter
  if (filter === 'all' || !GRAPH_STATUS[filter]) return false
  return status !== filter
}

// 站点四态分布中没有匹配当前筛选的状态时整站变淡
function isStationDim(station) {
  const filter = props.statusFilter
  if (filter === 'all' || !GRAPH_STATUS[filter]) return false
  return !(station && station.distribution && station.distribution[filter] > 0)
}

// 状态中文文案：失败显示「需处理」
function statusText(status) {
  if (status === 'failed') return '需处理'
  return GRAPH_STATUS[status]?.label || '等待中'
}

// 站点读屏与悬浮文案：时间 · 数量 · 最需关注状态
function stationLabel(station) {
  const st = station || {}
  return `${st.label || '未记录时间'}，${st.count || 0} 个子会话，最需关注：${statusText(st.status)}`
}

// 站点四态分布文案：仅拼接非零项
function stationDistText(station) {
  const d = station && station.distribution ? station.distribution : {}
  const parts = []
  for (const key of ['failed', 'running', 'waiting', 'completed']) {
    const n = d[key] > 0 ? d[key] : 0
    if (n > 0) parts.push(`${GRAPH_STATUS[key].label} ${n}`)
  }
  return parts.join(' · ')
}

// 子会话标题：空标题兜底
function nodeTitle(node) {
  const title = node && node.title
  return typeof title === 'string' && title.trim() ? title : '未命名任务'
}

// 明细卡片副文案：岗位 · 状态 · 耗时
function cardMeta(it) {
  const node = it?.node || {}
  const status = it?.status || 'waiting'
  const role = typeof node.roleLabel === 'string' && node.roleLabel ? node.roleLabel : '通用代理'
  const parts = [role, statusText(status)]
  const dur = formatDuration(node.durationMs)
  if (dur) parts.push(dur)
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

/* 时间站点标题 */
.sg-stations-hd {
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
.sg-stations-title {
  font-size: 12px;
  font-weight: 600;
  color: #374151;
}

/* 横向时间站点轨道 */
.sg-stations-scroll {
  overflow-x: auto;
  padding: 0 14px 8px;
}
.sg-stations-track {
  position: relative;
  display: inline-flex;
  align-items: flex-start;
  gap: 8px;
  min-width: 100%;
  padding: 8px 4px 2px;
  box-sizing: border-box;
}
.sg-stations-track::before {
  content: '';
  position: absolute;
  left: 14px;
  right: 14px;
  top: 16px;
  height: 2px;
  border-radius: 2px;
  background: #e2e8f0;
}
.sg-station {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  min-width: 72px;
  padding: 0 6px 4px;
  border: 0;
  border-radius: 8px;
  background: transparent;
  font: inherit;
  cursor: pointer;
  transition: opacity 0.2s ease, background 0.16s ease;
}
.sg-station:hover,
.sg-station:focus-visible {
  background: #f8fbff;
}
.sg-station-dot {
  width: 14px;
  height: 14px;
  border-radius: 50%;
  border: 3px solid #fff;
  background: #94a3b8;
  box-shadow: 0 0 0 1px #cbd5e1;
  transition: box-shadow 0.16s ease, transform 0.16s ease;
}
.sg-station.st-failed .sg-station-dot { background: #ef4444; }
.sg-station.st-running .sg-station-dot { background: #3b82f6; }
.sg-station.st-waiting .sg-station-dot { background: #94a3b8; }
.sg-station.st-completed .sg-station-dot { background: #22c55e; }
.sg-station.is-active .sg-station-dot {
  box-shadow: 0 0 0 2px #2563eb;
  transform: scale(1.12);
}
.sg-station.is-dim {
  opacity: 0.4;
}
.sg-station-time {
  font-size: 11px;
  color: #64748b;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.sg-station-count {
  min-width: 18px;
  padding: 0 5px;
  border-radius: 99px;
  background: #f1f5f9;
  font-size: 9.5px;
  line-height: 15px;
  color: #64748b;
  text-align: center;
}
.sg-station.is-active .sg-station-time {
  color: #1d4ed8;
  font-weight: 600;
}
.sg-station.is-active .sg-station-count {
  background: #dbeafe;
  color: #1d4ed8;
}
.sg-station-now {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  margin-left: auto;
  padding: 4px 6px 0;
  font-size: 10px;
  color: #64748b;
  white-space: nowrap;
}
.sg-station-now i {
  width: 10px;
  height: 10px;
  border-radius: 50%;
  border: 2px solid #3b82f6;
  background: #fff;
}

/* 下方明细面板 */
.sg-detail {
  margin: 0 14px 4px;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  background: #fbfcfe;
  overflow: hidden;
}
.sg-detail-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 6px 10px;
  padding: 8px 10px;
  border-bottom: 1px solid #eef2f7;
  background: #fff;
}
.sg-detail-title {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 8px;
  min-width: 0;
}
.sg-detail-range {
  font-size: 12px;
  font-weight: 600;
  color: #374151;
  font-variant-numeric: tabular-nums;
}
.sg-detail-count {
  font-size: 10.5px;
  color: #6b7280;
}
.sg-detail-dist {
  font-size: 10px;
  color: #94a3b8;
}
.sg-detail-nav {
  display: flex;
  gap: 6px;
}
.sg-detail-step {
  padding: 3px 8px;
  border: 1px solid #d1d5db;
  border-radius: 7px;
  background: #fff;
  font: inherit;
  font-size: 10.5px;
  color: #475569;
  white-space: nowrap;
  cursor: pointer;
  transition: color 0.14s ease, border-color 0.14s ease, opacity 0.14s ease;
}
.sg-detail-step:hover:not(:disabled),
.sg-detail-step:focus-visible:not(:disabled) {
  color: #2563eb;
  border-color: #93c5fd;
}
.sg-detail-step:disabled {
  opacity: 0.4;
  cursor: default;
}
.sg-detail-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  gap: 7px;
  padding: 10px;
}
.sg-detail-card {
  display: flex;
  align-items: center;
  gap: 7px;
  min-width: 0;
  padding: 7px 8px;
  border: 1px solid #e5e7eb;
  border-radius: 9px;
  background: #fff;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: box-shadow 0.16s ease, border-color 0.16s ease, opacity 0.16s ease;
}
.sg-detail-card:hover,
.sg-detail-card:focus-visible {
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.08);
}
.sg-detail-card.status-failed {
  border-color: #fecaca;
  background: #fff8f8;
}
.sg-detail-card.status-running {
  border-color: #bfdbfe;
  background: #f7fbff;
}
.sg-detail-card.is-dim {
  opacity: 0.35;
}
.sg-detail-bar {
  flex-shrink: 0;
  align-self: stretch;
  width: 3px;
  border-radius: 2px;
  background: #94a3b8;
}
.sg-detail-card.status-failed .sg-detail-bar { background: #ef4444; }
.sg-detail-card.status-running .sg-detail-bar { background: #3b82f6; }
.sg-detail-card.status-completed .sg-detail-bar { background: #22c55e; }
.sg-detail-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sg-detail-name {
  font-size: 11.5px;
  font-weight: 600;
  color: #334155;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-detail-meta {
  font-size: 10px;
  color: #6b7280;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-detail-card.status-failed .sg-detail-name { color: #b91c1c; }
.sg-detail-card.status-failed .sg-detail-meta { color: #b91c1c; }
.sg-detail-card.status-running .sg-detail-meta { color: #1d4ed8; }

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
  .sg-station {
    min-width: 62px;
    padding: 0 4px 4px;
  }
  .sg-detail-dist {
    display: none;
  }
  .sg-detail-grid {
    grid-template-columns: 1fr;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sg-seg.seg-running {
    animation: none !important;
  }
  .sg-station,
  .sg-station-dot,
  .sg-detail-step,
  .sg-detail-card {
    transition: none !important;
  }
}
</style>
