<!--
  SessionGraphCanvas：会话关系图画布（方案二卡片时间轴 + 方案 A 聚合泳道总览）
  - 子会话 ≤ 12 个：岗位泳道卡片时间轴（layoutSessionLanes），按创建时间落位、宽度按耗时映射
  - 子会话 > 12 个：自动切换聚合泳道总览（layoutAggregatedLanes，2026-12-21 用户选定方案 A）
    每岗位一行固高泳道、横轴 10 个时间桶、每桶堆叠柱展示四态数量；点击时间桶右侧显示明细
  - 顶部四态统计筛选：不匹配的状态段/泳道/明细条目变淡；切回数量较少的会话自动恢复卡片时间轴
  - 画布宽度跟随容器宽度（ResizeObserver 自适应）；卡片视图容器过窄时保持最小轨道横向滚动
  - 根节点（首席技术官会话）仍用 SessionGraphNode 渲染并支持点击查看抽屉与文件差异
  - 所有持续动画在 prefers-reduced-motion: reduce 下关闭
-->
<template>
  <div ref="wrapRef" class="sg-canvas-wrap">
    <div
      class="graph-board"
      :class="{ 'is-aggregated': isAggregated }"
      :style="!isAggregated && children.length > 0 ? { minWidth: layout.canvasWidth + 'px' } : null"
    >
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
        <div class="sg-empty-desc">首席技术官派发任务后，子会话会按派发时间实时落到对应岗位泳道上</div>
      </div>

      <!-- 子会话超过 12 个：自动切换聚合泳道总览（方案 A，2026-12-21 用户选定） -->
      <template v-else-if="isAggregated">
        <div class="sg-agg-wrap">
          <div class="sg-agg-main">
            <div class="sg-axis-row">
              <div class="sg-axis-spacer" :style="{ width: aggregated.labelWidth + 'px' }" />
              <div class="sg-axis" :style="{ width: aggregated.trackWidth + 'px' }">
                <span
                  v-for="(tick, i) in aggregated.ticks"
                  :key="'agg-tick-' + i"
                  class="sg-tick"
                  :class="'is-' + tick.align"
                  :style="{ left: tick.offset + 'px' }"
                >{{ tick.label }}</span>
              </div>
            </div>

            <div class="sg-agg-lanes" :style="{ height: aggregated.lanesHeight + 'px' }">
              <div
                v-for="lane in aggregated.lanes"
                :key="'agg-lane-' + lane.key"
                class="sg-agg-lane"
                :class="{ 'is-dim': aggLaneDim(lane) }"
                :style="{ height: lane.height + 'px' }"
              >
                <div class="sg-agg-label" :style="{ width: aggregated.labelWidth + 'px', '--lane-color': lane.color }">
                  <span class="sg-agg-mark" />
                  <span class="sg-agg-ava">{{ lane.short }}</span>
                  <span class="sg-agg-name-wrap">
                    <span class="sg-agg-name">{{ lane.roleLabel }}</span>
                    <span class="sg-agg-count">{{ lane.count }} 个子会话</span>
                  </span>
                </div>
                <div
                  class="sg-agg-track"
                  :style="{ gridTemplateColumns: 'repeat(' + aggregated.bucketCount + ', minmax(0, 1fr))' }"
                >
                  <button
                    v-for="cell in lane.cells"
                    :key="lane.key + '-b' + cell.bucket"
                    type="button"
                    class="sg-agg-cell"
                    :class="{ 'is-sel': isSelectedCell(lane.key, cell.bucket), 'is-dim': isCellDim(cell) }"
                    :disabled="cell.count === 0"
                    :aria-pressed="isSelectedCell(lane.key, cell.bucket)"
                    :aria-label="aggCellTitle(lane, cell)"
                    :title="aggCellTitle(lane, cell)"
                    @click="selectCell(lane, cell)"
                  >
                    <span v-if="cell.count > 0" class="sg-agg-bar" :style="{ height: aggBarHeight(cell) + 'px' }">
                      <span
                        v-if="cell.completed"
                        class="sg-agg-seg seg-completed"
                        :class="{ 'is-dim-seg': isDimStatus('completed') }"
                        :style="{ flex: cell.completed }"
                      />
                      <span
                        v-if="cell.running"
                        class="sg-agg-seg seg-running"
                        :class="{ 'is-dim-seg': isDimStatus('running') }"
                        :style="{ flex: cell.running }"
                      />
                      <span
                        v-if="cell.failed"
                        class="sg-agg-seg seg-failed"
                        :class="{ 'is-dim-seg': isDimStatus('failed') }"
                        :style="{ flex: cell.failed }"
                      />
                      <span
                        v-if="cell.waiting"
                        class="sg-agg-seg seg-waiting"
                        :class="{ 'is-dim-seg': isDimStatus('waiting') }"
                        :style="{ flex: cell.waiting }"
                      />
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- 时间桶明细面板：选中后面板内展示该岗位该时段子会话，窄屏自动排到泳道下方 -->
          <aside
            v-if="selectedCellData || measuredWidth >= 640"
            class="sg-drill"
            :class="{ 'is-placeholder': !selectedCellData }"
          >
            <template v-if="selectedCellData && selectedLane && selectedBucket">
              <div class="sg-drill-head">
                <span class="sg-drill-title">{{ selectedBucket.label }} · {{ selectedLane.roleLabel }} {{ selectedCellData.count }} 个</span>
                <button type="button" class="sg-drill-close" aria-label="关闭明细" @click="selectedCell = null">×</button>
              </div>
              <div class="sg-drill-list">
                <button
                  v-for="it in selectedItems"
                  :key="'drill-' + it.index"
                  type="button"
                  class="sg-drill-item"
                  :class="{ 'is-dim': isDimStatus(it.status) }"
                  @click="emit('open-node', it.node)"
                >
                  <span class="sg-drill-dot" :class="'dot-' + it.status" />
                  <span class="sg-drill-name">{{ itemTitle(it.node) }}</span>
                  <span class="sg-drill-meta">{{ itemMeta(it.node, it.status) }}</span>
                </button>
              </div>
            </template>
            <div v-else class="sg-drill-hint">点击任意时间柱，查看该岗位在该时段的子会话明细</div>
          </aside>
        </div>
      </template>

      <!-- 子会话 ≤ 12 个：原岗位泳道卡片时间轴（方案二） -->
      <template v-else>
        <div class="sg-axis-row">
          <div class="sg-axis-spacer" :style="{ width: layout.labelWidth + 'px' }" />
          <div class="sg-axis" :style="{ width: layout.trackWidth + 'px' }">
            <span
              v-for="(tick, i) in layout.ticks"
              :key="'tick-' + i"
              class="sg-tick"
              :class="'is-' + tick.align"
              :style="{ left: tick.offset + 'px' }"
            >{{ tick.label }}</span>
            <span class="sg-now-flag" :style="{ left: layout.nowOffset + 'px' }">现在 {{ layout.nowLabel }}</span>
          </div>
        </div>

        <div class="sg-lanes" :style="{ height: layout.lanesHeight + 'px' }">
          <!-- 岗位泳道：左列岗位色条/头像/岗位名与数量，右列时间轨道 -->
          <div
            v-for="lane in layout.lanes"
            :key="'lane-' + lane.key"
            class="sg-lane"
            :class="{ 'is-dim': laneDim(lane) }"
            :style="{ top: lane.top + 'px', height: lane.height + 'px' }"
          >
            <div class="sg-lane-label" :style="{ width: layout.labelWidth + 'px', '--lane-color': lane.color }">
              <span class="sg-lane-bar" />
              <span class="sg-lane-ava">{{ lane.short }}</span>
              <span class="sg-lane-name-wrap">
                <span class="sg-lane-name">{{ lane.roleLabel }}</span>
                <span class="sg-lane-count">{{ lane.count }} 个子会话</span>
              </span>
            </div>
            <div class="sg-lane-track" :style="{ width: layout.trackWidth + 'px' }" />
          </div>

          <!-- 子会话卡片：按创建时间映射横坐标，宽度映射耗时 -->
          <div
            v-for="card in layout.cards"
            :key="'card-' + card.index"
            class="sg-card-abs"
            :class="{ 'is-dim': isDimStatus(card.status) }"
            :style="{
              left: card.x + 'px',
              top: card.y + 'px',
              width: card.w + 'px',
              height: card.h + 'px',
              animationDelay: Math.min(card.index, 16) * 45 + 'ms'
            }"
          >
            <SessionGraphLaneCard :node="children[card.index]" @open="(n) => emit('open-node', n)" />
          </div>

          <!-- 「现在」时刻线：贯穿所有泳道 -->
          <div
            class="sg-now-line"
            :style="{ left: layout.nowX + 'px', height: layout.lanesHeight + 'px' }"
            aria-hidden="true"
          />
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import SessionGraphNode from './SessionGraphNode.vue'
import SessionGraphLaneCard from './SessionGraphLaneCard.vue'
import { layoutSessionLanes, layoutAggregatedLanes, LANE_AGGREGATE_THRESHOLD, GRAPH_STATUS, formatDuration } from '../../utils/sessionGraph.js'

const props = defineProps({
  // 关系图数据（buildSessionGraph + attachFiles 产物）：{ root, children, stats }
  graph: { type: Object, default: null },
  // 顶部四态统计筛选：'all' | 'running' | 'completed' | 'failed' | 'waiting'
  statusFilter: { type: String, default: 'all' },
  // 页面轮询时间（毫秒时间戳）：驱动运行中卡片延伸到「现在」；0 按当前时间兜底
  now: { type: Number, default: 0 }
})

const emit = defineEmits(['open-node', 'open-file'])

const wrapRef = ref(null)
const measuredWidth = ref(0)
let resizeObserver = null

const children = computed(() => (Array.isArray(props.graph?.children) ? props.graph.children : []))
const rootNode = computed(() => props.graph?.root || null)
const nowMs = computed(() => (Number.isFinite(props.now) && props.now > 0 ? props.now : Date.now()))

// 画布布局：容器宽度由 ResizeObserver 实时测量，初始兜底 1440
const layout = computed(() => layoutSessionLanes(children.value, {
  containerWidth: measuredWidth.value > 0 ? measuredWidth.value : 1440,
  now: nowMs.value
}))

// 子会话数量超过阈值时自动切换为聚合泳道总览
const isAggregated = computed(() => children.value.length > LANE_AGGREGATE_THRESHOLD)

// 聚合泳道布局：仅超过阈值时计算；容器宽度与「现在」时间与卡片时间轴同源
const aggregated = computed(() => (isAggregated.value
  ? layoutAggregatedLanes(children.value, {
    containerWidth: measuredWidth.value > 0 ? measuredWidth.value : 1440,
    now: nowMs.value
  })
  : null))

// 聚合视图选中的时间桶单元格：{ laneKey, bucket }
const selectedCell = ref(null)
const selectedLane = computed(() => {
  const sel = selectedCell.value
  if (!sel || !aggregated.value) return null
  return aggregated.value.lanes.find((lane) => lane.key === sel.laneKey) || null
})
const selectedBucket = computed(() => {
  const sel = selectedCell.value
  if (!sel || !aggregated.value) return null
  return aggregated.value.buckets[sel.bucket] || null
})
const selectedCellData = computed(() => {
  const sel = selectedCell.value
  if (!sel || !selectedLane.value) return null
  const cell = selectedLane.value.cells[sel.bucket]
  return cell && cell.count > 0 ? cell : null
})
const selectedItems = computed(() => {
  const cell = selectedCellData.value
  if (!cell) return []
  return cell.items
    .map((index) => {
      const node = children.value[index]
      const raw = node ? node.status : ''
      return { index, node, status: GRAPH_STATUS[raw] ? raw : 'waiting' }
    })
    .filter((it) => it.node && typeof it.node === 'object')
})

// 子会话降到阈值以下时清空时间桶选中态，避免下次进入聚合视图恢复旧选择
watch(isAggregated, (value) => {
  if (!value) selectedCell.value = null
})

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

function measure() {
  const el = wrapRef.value
  const w = el && typeof el.clientWidth === 'number' ? el.clientWidth : 0
  if (w > 0) measuredWidth.value = Math.floor(w)
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && wrapRef.value) {
    resizeObserver = new ResizeObserver(() => measure())
    resizeObserver.observe(wrapRef.value)
  } else if (typeof window !== 'undefined') {
    window.addEventListener('resize', measure)
  }
})

onBeforeUnmount(() => {
  if (resizeObserver) {
    resizeObserver.disconnect()
    resizeObserver = null
  } else if (typeof window !== 'undefined') {
    window.removeEventListener('resize', measure)
  }
})

// 不匹配状态筛选的卡片置灰：筛选为 all 或非法值时不置灰
function isDimStatus(status) {
  const filter = props.statusFilter
  if (filter === 'all' || !GRAPH_STATUS[filter]) return false
  return status !== filter
}

// 泳道内没有匹配当前筛选的卡片时整条泳道变淡
function laneDim(lane) {
  return !layout.value.cards.some((c) => c.laneKey === lane.key && !isDimStatus(c.status))
}

// 是否选中某个岗位时间桶
function isSelectedCell(laneKey, bucket) {
  const sel = selectedCell.value
  return Boolean(sel && sel.laneKey === laneKey && sel.bucket === bucket)
}

// 点击时间桶切换选中；空桶忽略，再次点击取消选中
function selectCell(lane, cell) {
  if (!lane || !cell || cell.count === 0) return
  if (isSelectedCell(lane.key, cell.bucket)) {
    selectedCell.value = null
    return
  }
  selectedCell.value = { laneKey: lane.key, bucket: cell.bucket }
}

// 堆叠柱总高度：按最大单桶数量缩放，上限 26px、下限 4px
function aggBarHeight(cell) {
  if (!cell || cell.count <= 0) return 0
  const max = aggregated.value?.maxCount || 1
  return Math.max(4, Math.round((cell.count / max) * 26))
}

// 时间桶悬浮与读屏提示文案
function aggCellTitle(lane, cell) {
  if (!lane || !cell) return ''
  if (cell.count <= 0) return `${lane.roleLabel} 该时段无子会话`
  const bucket = aggregated.value?.buckets[cell.bucket]
  return `${lane.roleLabel} · ${bucket ? bucket.label : ''} · ${cell.count} 个（完成 ${cell.completed}、运行 ${cell.running}、失败 ${cell.failed}、等待 ${cell.waiting}）`
}

// 聚合泳道内没有匹配当前筛选的状态时整条泳道变淡
function aggLaneDim(lane) {
  const filter = props.statusFilter
  if (filter === 'all' || !GRAPH_STATUS[filter]) return false
  return !lane.cells.some((cell) => cell[filter] > 0)
}

// 单个时间桶没有任何匹配筛选的状态时该格变淡
function isCellDim(cell) {
  const filter = props.statusFilter
  if (filter === 'all' || !GRAPH_STATUS[filter]) return false
  return !cell || !(cell[filter] > 0)
}

function itemTitle(node) {
  const title = node && node.title
  return typeof title === 'string' && title.trim() ? title : '未命名任务'
}

// 明细行状态与耗时文案
function itemMeta(node, status) {
  const dur = formatDuration(node && node.durationMs)
  if (status === 'failed') return dur ? `需处理 · ${dur}` : '需处理'
  if (status === 'running') return dur ? `运行中 · ${dur}` : '运行中'
  if (status === 'waiting') return '等待中'
  return dur || '已完成'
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

/* 时间刻度轴 */
.sg-axis-row {
  display: flex;
  align-items: stretch;
}
.sg-axis-spacer {
  flex-shrink: 0;
}
.sg-axis {
  position: relative;
  flex-shrink: 0;
  height: 30px;
}
.sg-tick {
  position: absolute;
  top: 14px;
  transform: translateX(-50%);
  font-size: 11px;
  color: #9ca3af;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.sg-tick.is-start { transform: translateX(0); }
.sg-tick.is-end { transform: translateX(-100%); }
.sg-now-flag {
  position: absolute;
  top: -2px;
  transform: translateX(-50%);
  padding: 1px 7px;
  border: 1px solid #bfdbfe;
  border-radius: 99px;
  font-size: 10.5px;
  font-weight: 600;
  color: #2563eb;
  background: #eff6ff;
  white-space: nowrap;
  z-index: 5;
}

/* 岗位泳道 */
.sg-lanes {
  position: relative;
  margin-top: 2px;
}
.sg-lane {
  position: absolute;
  left: 0;
  right: 0;
  display: flex;
  align-items: stretch;
  transition: opacity 0.2s ease;
}
.sg-lane.is-dim { opacity: 0.4; }
.sg-lane-label {
  flex-shrink: 0;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 0 8px 0 14px;
  min-width: 0;
}
.sg-lane-bar {
  flex-shrink: 0;
  width: 4px;
  height: 34px;
  border-radius: 4px;
  background: var(--lane-color);
}
.sg-lane-ava {
  flex-shrink: 0;
  width: 26px;
  height: 26px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  font-weight: 600;
  color: #fff;
  background: var(--lane-color);
}
.sg-lane-name-wrap {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sg-lane-name {
  font-size: 12.5px;
  font-weight: 600;
  color: #374151;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-lane-count {
  font-size: 10.5px;
  color: #9ca3af;
  white-space: nowrap;
}
.sg-lane-track {
  flex-shrink: 0;
  box-sizing: border-box;
  border-top: 1px solid #f1f5f9;
  background-image: linear-gradient(to right, #f1f5f9 1px, transparent 1px);
  background-size: 20% 100%;
}

/* 聚合泳道总览（方案 A） */
.sg-agg-wrap {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 0 14px;
}
.sg-agg-main {
  flex: 1;
  min-width: 0;
}
.sg-agg-lanes {
  border: 1px solid #eef2f7;
  border-radius: 10px;
  overflow: hidden;
  margin-top: 2px;
}
.sg-agg-lane {
  display: flex;
  align-items: stretch;
  border-top: 1px solid #f1f5f9;
  transition: opacity 0.2s ease;
}
.sg-agg-lane:first-child { border-top: 0; }
.sg-agg-lane.is-dim { opacity: 0.4; }
.sg-agg-label {
  flex-shrink: 0;
  box-sizing: border-box;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px 0 10px;
  min-width: 0;
}
.sg-agg-mark {
  flex-shrink: 0;
  width: 3px;
  height: 22px;
  border-radius: 3px;
  background: var(--lane-color);
}
.sg-agg-ava {
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 10px;
  font-weight: 600;
  color: #fff;
  background: var(--lane-color);
}
.sg-agg-name-wrap {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}
.sg-agg-name {
  font-size: 11px;
  font-weight: 600;
  color: #374151;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-agg-count {
  font-size: 9.5px;
  color: #9ca3af;
  white-space: nowrap;
}
.sg-agg-track {
  flex: 1;
  min-width: 0;
  display: grid;
  gap: 3px;
  align-items: center;
  padding: 4px 8px 4px 4px;
  box-sizing: border-box;
}
.sg-agg-cell {
  height: 32px;
  box-sizing: border-box;
  border: 0;
  background: transparent;
  padding: 0;
  display: flex;
  align-items: flex-end;
  justify-content: center;
  border-radius: 5px;
  cursor: pointer;
  transition: background 0.15s ease, opacity 0.2s ease;
}
.sg-agg-cell:hover:not(:disabled) { background: #f1f5f9; }
.sg-agg-cell:focus-visible {
  outline: 2px solid #93c5fd;
  outline-offset: 1px;
}
.sg-agg-cell:disabled { cursor: default; }
.sg-agg-cell.is-sel {
  background: #eff6ff;
  box-shadow: inset 0 0 0 1px #93c5fd;
}
.sg-agg-cell.is-dim { opacity: 0.32; }
.sg-agg-bar {
  width: 10px;
  max-width: 72%;
  display: flex;
  flex-direction: column-reverse;
  gap: 1px;
  border-radius: 3px;
  overflow: hidden;
  background: #f1f5f9;
}
.sg-agg-seg {
  flex-basis: 0;
  min-height: 2px;
  border-radius: 1px;
  transition: opacity 0.2s ease;
}
.sg-agg-seg.seg-completed { background: #22c55e; }
.sg-agg-seg.seg-running { background: #3b82f6; }
.sg-agg-seg.seg-failed { background: #ef4444; }
.sg-agg-seg.seg-waiting { background: #cbd5e1; }
.sg-agg-seg.is-dim-seg { opacity: 0.18; }

/* 时间桶明细面板 */
.sg-drill {
  flex: 0 0 200px;
  max-width: 100%;
  box-sizing: border-box;
  border: 1px solid #bfdbfe;
  border-radius: 10px;
  background: #f8fbff;
  padding: 8px;
}
.sg-drill.is-placeholder {
  border-color: #e5e7eb;
  background: #f8fafc;
}
.sg-drill-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  margin-bottom: 5px;
}
.sg-drill-title {
  font-size: 11px;
  font-weight: 600;
  color: #1d4ed8;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sg-drill-close {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  line-height: 16px;
  border: 1px solid #bfdbfe;
  border-radius: 50%;
  background: #fff;
  color: #2563eb;
  font-size: 12px;
  padding: 0;
  cursor: pointer;
}
.sg-drill-list {
  max-height: 232px;
  overflow-y: auto;
}
.sg-drill-item {
  display: flex;
  align-items: center;
  gap: 5px;
  width: 100%;
  box-sizing: border-box;
  padding: 4px 2px;
  border: 0;
  border-top: 1px dashed #dbeafe;
  background: transparent;
  font-family: inherit;
  font-size: 10px;
  color: #475569;
  text-align: left;
  cursor: pointer;
  transition: opacity 0.2s ease, background 0.15s ease;
}
.sg-drill-item:first-child { border-top: 0; }
.sg-drill-item:hover { background: rgba(37, 99, 235, 0.06); }
.sg-drill-item:focus-visible {
  outline: 2px solid #93c5fd;
  outline-offset: -1px;
}
.sg-drill-item.is-dim { opacity: 0.35; }
.sg-drill-dot {
  flex-shrink: 0;
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.sg-drill-dot.dot-completed { background: #22c55e; }
.sg-drill-dot.dot-running { background: #3b82f6; }
.sg-drill-dot.dot-failed { background: #ef4444; }
.sg-drill-dot.dot-waiting { background: #94a3b8; }
.sg-drill-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #334155;
}
.sg-drill-meta {
  flex-shrink: 0;
  color: #94a3b8;
  white-space: nowrap;
  font-size: 9.5px;
}
.sg-drill-hint {
  font-size: 10.5px;
  line-height: 1.55;
  color: #94a3b8;
}

@media (max-width: 640px) {
  .sg-agg-wrap {
    flex-direction: column;
    padding: 0 10px;
  }
  .sg-drill {
    flex: 1 1 auto;
    width: 100%;
  }
}

/* 子会话卡片绝对定位层 */
.sg-card-abs {
  position: absolute;
  z-index: 3;
  animation: sg-node-in 0.42s cubic-bezier(0.22, 0.8, 0.3, 1) both;
  transition: opacity 0.2s ease;
}
.sg-card-abs:hover,
.sg-card-abs:focus-within {
  z-index: 4;
}
.sg-card-abs.is-dim {
  opacity: 0.22;
  pointer-events: none;
}

/* 「现在」时刻线 */
.sg-now-line {
  position: absolute;
  top: 0;
  width: 0;
  border-left: 1.5px dashed #60a5fa;
  pointer-events: none;
  z-index: 2;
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
@keyframes sg-node-in {
  from { opacity: 0; transform: translateY(8px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

@media (prefers-reduced-motion: reduce) {
  .sg-seg.seg-running,
  .sg-card-abs {
    animation: none !important;
    transition: none !important;
  }
  .sg-agg-lane,
  .sg-agg-cell,
  .sg-agg-seg,
  .sg-drill-item {
    transition: none !important;
  }
}
</style>
