<!--
  SessionGraphCanvas：会话关系时间线画布（SVG 连线 + 绝对定位节点）
  - 布局来自纯函数 layoutSessionGraph：根节点与子节点按创建时间升序排入蛇形网格，
    画布宽度跟随容器宽度（ResizeObserver 自适应），卡片宽度均分铺满整行
  - 连线跟随状态：running（蓝色虚线流动 + 3 枚光点）/ completed（绿色实线 + 2 枚慢流光）/
    failed（红虚线 + 1 枚红光点）/ waiting（灰虚线 + 1 枚灰光点）
  - 节点按时间顺序错峰入场；无子会话时画布右侧提示空态
  - 所有持续动画在 prefers-reduced-motion: reduce 下关闭（光点隐藏、动画停止）
-->
<template>
  <div ref="wrapRef" class="sg-canvas-wrap">
    <div class="graph-canvas" :style="{ width: layout.canvasWidth + 'px', height: layout.canvasHeight + 'px' }">
      <svg
        class="graph-edges"
        :width="layout.canvasWidth"
        :height="layout.canvasHeight"
        :viewBox="`0 0 ${layout.canvasWidth} ${layout.canvasHeight}`"
        aria-hidden="true"
      >
        <g v-for="edge in layout.edges" :key="'edge-g-' + edge.index">
          <path
            :id="'sg-edge-' + edge.index"
            class="edge-path"
            :class="'edge-' + edgeStatus(edge.index)"
            :d="edge.d"
            fill="none"
          />
          <!-- 运行中：3 枚错峰流光点快速沿时间线推进 -->
          <template v-if="edgeStatus(edge.index) === 'running'">
            <circle class="flow-dot flow-dot-1" r="3.6">
              <animateMotion dur="1.5s" repeatCount="indefinite" begin="0s">
                <mpath :href="'#sg-edge-' + edge.index" />
              </animateMotion>
            </circle>
            <circle class="flow-dot flow-dot-2" r="2.8">
              <animateMotion dur="1.5s" repeatCount="indefinite" begin="0.5s">
                <mpath :href="'#sg-edge-' + edge.index" />
              </animateMotion>
            </circle>
            <circle class="flow-dot flow-dot-3" r="2.2">
              <animateMotion dur="1.5s" repeatCount="indefinite" begin="1s">
                <mpath :href="'#sg-edge-' + edge.index" />
              </animateMotion>
            </circle>
          </template>
          <!-- 已完成：2 枚慢流光点沿时间线漂移 -->
          <template v-else-if="edgeStatus(edge.index) === 'completed'">
            <circle class="flow-dot flow-dot-done" r="2.4">
              <animateMotion dur="3.6s" repeatCount="indefinite" begin="0s">
                <mpath :href="'#sg-edge-' + edge.index" />
              </animateMotion>
            </circle>
            <circle class="flow-dot flow-dot-done-2" r="2">
              <animateMotion dur="3.6s" repeatCount="indefinite" begin="1.8s">
                <mpath :href="'#sg-edge-' + edge.index" />
              </animateMotion>
            </circle>
          </template>
          <!-- 失败：单枚红光点 -->
          <template v-else-if="edgeStatus(edge.index) === 'failed'">
            <circle class="flow-dot flow-dot-fail" r="2.6">
              <animateMotion dur="2.8s" repeatCount="indefinite" begin="0s">
                <mpath :href="'#sg-edge-' + edge.index" />
              </animateMotion>
            </circle>
          </template>
          <!-- 等待中：单枚灰光点慢速 -->
          <template v-else>
            <circle class="flow-dot flow-dot-wait" r="2">
              <animateMotion dur="4.6s" repeatCount="indefinite" begin="0s">
                <mpath :href="'#sg-edge-' + edge.index" />
              </animateMotion>
            </circle>
          </template>
        </g>
      </svg>

      <!-- 根节点（时间线起点）：2026-12-21 起可点击查看首席技术官会话 -->
      <div v-if="rootNode" class="sg-abs" :style="{ ...boxStyle(layout.root), animationDelay: '0ms' }">
        <SessionGraphNode
          :node="rootNode"
          :is-root="true"
          @open="(n) => emit('open-node', n)"
          @open-file="(f, n) => emit('open-file', f, n)"
        />
      </div>

      <!-- 子节点：按 created 升序沿蛇形时间线铺开 -->
      <div
        v-for="(child, i) in children"
        :key="child.id || ('child-' + i)"
        class="sg-abs sg-child-abs"
        :style="{ ...boxStyle(layout.children[i]), animationDelay: Math.min(i, 16) * 45 + 'ms' }"
      >
        <SessionGraphNode
          :node="child"
          @open="(n) => emit('open-node', n)"
          @open-file="(f, n) => emit('open-file', f, n)"
        />
      </div>
    </div>

    <!-- 无子会话空态提示 -->
    <div v-if="children.length === 0" class="sg-empty-hint">
      <div class="sg-empty-title">当前会话暂未派发子会话</div>
      <div class="sg-empty-desc">首席技术官派发任务后，子会话会按创建时间实时出现在时间线上</div>
    </div>
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import SessionGraphNode from './SessionGraphNode.vue'
import { layoutSessionGraph, GRAPH_STATUS } from '../../utils/sessionGraph.js'

const props = defineProps({
  // 关系图数据（buildSessionGraph + attachFiles 产物）：{ root, children, stats }
  graph: { type: Object, default: null }
})

const emit = defineEmits(['open-node', 'open-file'])

const wrapRef = ref(null)
const measuredWidth = ref(0)
let resizeObserver = null

const children = computed(() => (Array.isArray(props.graph?.children) ? props.graph.children : []))
const rootNode = computed(() => props.graph?.root || null)

// 画布宽度跟随容器宽度：初始兜底 1440，挂载后由 ResizeObserver 实时校正
const layout = computed(() => layoutSessionGraph(children.value.length, {
  canvasWidth: measuredWidth.value > 0 ? measuredWidth.value : 1440
}))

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

// 子节点状态：非法值按 waiting 处理（与节点组件口径一致）
function edgeStatus(index) {
  const s = children.value[index]?.status
  return GRAPH_STATUS[s] ? s : 'waiting'
}

function boxStyle(box) {
  if (!box) return {}
  return {
    left: box.x + 'px',
    top: box.y + 'px',
    width: box.w + 'px',
    height: box.h + 'px'
  }
}
</script>

<style scoped>
.sg-canvas-wrap {
  position: relative;
  width: 100%;
  padding-bottom: 4px;
}

.graph-canvas {
  position: relative;
  box-sizing: border-box;
  border: 1px solid #e5e7eb;
  border-radius: 16px;
  background:
    radial-gradient(circle, #d5dbe6 1px, transparent 1px) 0 0 / 18px 18px,
    linear-gradient(180deg, #fbfcff 0%, #f5f8fd 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.9);
}

.graph-edges {
  position: absolute;
  left: 0;
  top: 0;
  pointer-events: none;
  overflow: visible;
}

.edge-path {
  stroke-width: 2;
}
.edge-running {
  stroke: #3b82f6;
  stroke-width: 2.4;
  stroke-dasharray: 10 6;
  filter: drop-shadow(0 0 4px rgba(59, 130, 246, 0.35));
  animation: sg-edge-flow 0.7s linear infinite;
}
.edge-completed {
  stroke: #22c55e;
  stroke-width: 2;
}
.edge-failed {
  stroke: #ef4444;
  stroke-dasharray: 6 4;
  stroke-width: 2;
  animation: sg-edge-alert 2.8s ease-in-out infinite;
}
.edge-waiting {
  stroke: #c0c4cc;
  stroke-dasharray: 3 3;
  stroke-width: 1.6;
}

/* 流动光点：沿时间线边路径循环移动 */
.flow-dot {
  stroke-width: 1.6;
}
.flow-dot-1 {
  fill: #ffffff;
  stroke: #3b82f6;
  filter: drop-shadow(0 0 3px rgba(59, 130, 246, 0.8));
}
.flow-dot-2 {
  fill: #3b82f6;
  stroke: #ffffff;
  opacity: 0.9;
}
.flow-dot-3 {
  fill: #93c5fd;
  stroke: #ffffff;
}
.flow-dot-done {
  fill: #bbf7d0;
  stroke: #16a34a;
  filter: drop-shadow(0 0 2px rgba(34, 197, 94, 0.55));
}
.flow-dot-done-2 {
  fill: #22c55e;
  stroke: #ffffff;
  opacity: 0.7;
}
.flow-dot-fail {
  fill: #fecaca;
  stroke: #dc2626;
  filter: drop-shadow(0 0 2px rgba(220, 38, 38, 0.55));
}
.flow-dot-wait {
  fill: #e5e7eb;
  stroke: #9ca3af;
  opacity: 0.85;
}

.sg-abs {
  position: absolute;
  animation: sg-node-in 0.42s cubic-bezier(0.22, 0.8, 0.3, 1) both;
}

.sg-empty-hint {
  position: absolute;
  right: 24px;
  top: 50%;
  transform: translateY(-50%);
  max-width: 300px;
  padding: 18px 20px;
  border: 1px dashed #cbd5e1;
  border-radius: 12px;
  background: #f8fafc;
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

@keyframes sg-edge-flow {
  from { stroke-dashoffset: 0; }
  to { stroke-dashoffset: -16; }
}
@keyframes sg-edge-alert {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.55; }
}
@keyframes sg-node-in {
  from { opacity: 0; transform: translateY(8px) scale(0.98); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}

@media (prefers-reduced-motion: reduce) {
  .edge-path,
  .sg-abs {
    animation: none !important;
  }
  .flow-dot {
    display: none;
  }
}
</style>
