<!--
  SessionGraphCanvas：会话关系图画布（方案二「岗位泳道时间轴」，2026-12-21 用户确认）
  - 布局来自纯函数 layoutSessionLanes：根会话行（根节点卡 + 完成进度分段条）+
    时间刻度轴 + 按岗位分泳道 + 子会话卡按创建时间落位、宽度按耗时映射
  - 运行中子会话卡从创建时间一直延伸到「现在」时刻线并带底部流光；
    失败带「需处理」标记；等待中虚线占位；「现在」时刻线贯穿所有泳道
  - 顶部四态统计点击筛选：statusFilter 不匹配的卡片置灰，对应泳道同步变淡
  - 画布宽度跟随容器宽度（ResizeObserver 自适应）；容器过窄时轨道保持最小宽度由外层横向滚动
  - 根节点（首席技术官会话）仍用 SessionGraphNode 渲染并支持点击查看抽屉与文件差异
  - 所有持续动画在 prefers-reduced-motion: reduce 下关闭
-->
<template>
  <div ref="wrapRef" class="sg-canvas-wrap">
    <div class="graph-board" :style="{ minWidth: layout.canvasWidth + 'px' }">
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

      <!-- 有子会话：时间刻度轴 + 岗位泳道 + 子会话卡 + 「现在」时刻线 -->
      <template v-if="children.length > 0">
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

      <!-- 无子会话空态提示 -->
      <div v-else class="sg-empty-hint">
        <div class="sg-empty-title">当前会话暂未派发子会话</div>
        <div class="sg-empty-desc">首席技术官派发任务后，子会话会按派发时间实时落到对应岗位泳道上</div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import SessionGraphNode from './SessionGraphNode.vue'
import SessionGraphLaneCard from './SessionGraphLaneCard.vue'
import { layoutSessionLanes, GRAPH_STATUS } from '../../utils/sessionGraph.js'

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
}
</style>
