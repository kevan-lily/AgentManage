<template>
  <el-card v-if="visible" class="insight-stream-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">🧠</span>
        <span class="header-title">Agent 思维片段</span>
        <el-tag v-if="activeTag" size="small" closable class="filter-tag" @close="clearTagFilter">
          标签过滤：{{ activeTag }}
        </el-tag>
        <div class="header-actions">
          <!-- 视图切换：图谱（默认）/ 列表 -->
          <el-tooltip content="大脑关系图谱" placement="top">
            <el-button size="small" :type="viewMode === 'graph' ? 'primary' : ''" :plain="viewMode !== 'graph'" class="mode-btn" @click="viewMode = 'graph'">
              <el-icon><Connection /></el-icon>
            </el-button>
          </el-tooltip>
          <el-tooltip content="列表视图" placement="top">
            <el-button size="small" :type="viewMode === 'list' ? 'primary' : ''" :plain="viewMode !== 'list'" class="mode-btn" @click="viewMode = 'list'">
              <el-icon><Menu /></el-icon>
            </el-button>
          </el-tooltip>
          <el-tooltip content="关闭后首页不渲染此卡片，可随时恢复" placement="top">
            <div class="visible-switch">
              <span class="switch-label">展示</span>
              <el-switch size="small" :model-value="visible" @change="toggleVisible" />
            </div>
          </el-tooltip>
          <el-button size="small" type="primary" plain class="record-btn" @click="openCreateDialog">
            手动记录
          </el-button>
        </div>
      </div>
    </template>
    <!-- 加载失败提示（未连接服务时不炸页） -->
    <div v-if="loadError" class="empty-hint">思维片段加载失败：无法连接 OpenCode 服务</div>
    <!-- 空态：小高度提示行，不占大块空间 -->
    <div v-else-if="filteredEntries.length === 0" class="empty-hint">
      {{ hasEntries ? '该标签下暂无片段' : 'AI 工作中发现的重点会自动记录在这里' }}
    </div>
    <!-- 大脑思考式关系图谱（2026-12-22 用户确认设计）：片段按主标签聚成脑区，中央思维中枢，语义边带流动脉冲 -->
    <div v-else-if="viewMode === 'graph'" ref="graphWrapRef" class="graph-wrap">
      <!-- 标签 chips 行：全部 + 高频标签（默认只显示前 12，防长尾堆积），「更多」展开全量、可收起 -->
      <div class="tag-chips">
        <button class="chip" :class="{ active: !activeTag }" @click="clearTagFilter">全部 {{ totalCount }}</button>
        <button
          v-for="c in visibleTagChips"
          :key="c.tag"
          class="chip"
          :class="{ active: activeTag === c.tag }"
          @click="toggleTagFilter(c.tag)"
        ><span class="chip-dot" :style="{ background: c.color }"></span>{{ c.tag }} {{ c.count }}</button>
        <button
          v-if="hiddenTagCount > 0 || showAllTags"
          class="chip chip-toggle"
          @click="showAllTags = !showAllTags"
        >{{ showAllTags ? '收起 ▴' : '+' + hiddenTagCount + ' 更多 ▾' }}</button>
      </div>
      <!-- 顶部小字：语义边更新时间（服务未生成时整行不渲染） -->
      <div class="semantic-stamp" v-if="semanticUpdatedAt">语义边更新于 {{ semanticUpdatedAt }}</div>
      <div class="graph-canvas" :class="{ focusing: activeId }">
        <!-- 近一月窗口空态：全量有数据但窗口内无片段（图谱只看近一月，列表视图可回看全部） -->
        <div v-if="windowedEntries.length === 0" class="empty-hint graph-empty">近 30 天内暂无片段（图谱只展示近一月，列表视图可查看全部）</div>
        <svg v-else class="brain-graph" :viewBox="`0 0 ${brainView.width} ${brainView.height}`" preserveAspectRatio="xMidYMid meet" @click="onCanvasClick">
          <defs>
            <filter id="brain-glow" x="-120%" y="-120%" width="340%" height="340%">
              <feGaussianBlur stdDeviation="4" result="b" />
              <feMerge><feMergeNode in="b" /><feMergeNode in="SourceGraphic" /></feMerge>
            </filter>
            <radialGradient v-for="c in brainView.clusters" :key="'grad-' + c.key" :id="'brain-grad-' + c.index">
              <stop offset="0%" :stop-color="c.color" stop-opacity="0.18" />
              <stop offset="100%" :stop-color="c.color" stop-opacity="0" />
            </radialGradient>
          </defs>
          <!-- 星尘背景：确定性散射，按画布比例铺展 -->
          <g class="star-field" aria-hidden="true">
            <circle
              v-for="(s, si) in STARS"
              :key="si"
              :cx="(s.x * brainView.width).toFixed(1)"
              :cy="(s.y * brainView.height).toFixed(1)"
              :r="s.r"
              fill="#9fb4de"
              :fill-opacity="s.o"
            />
          </g>
          <!-- 脑区光晕、虚线环与标签 -->
          <g class="brain-clusters" aria-hidden="true">
            <template v-for="c in brainView.clusters" :key="c.key">
              <circle :cx="c.cx" :cy="c.cy" :r="c.r" :fill="'url(#brain-grad-' + c.index + ')'" />
              <circle class="cluster-ring" :cx="c.cx" :cy="c.cy" :r="c.r" :stroke="c.color" />
              <text class="cluster-label" :x="c.cx - c.r + 4" :y="c.cy - c.r - 4">{{ c.label }} · {{ c.count }}</text>
            </template>
          </g>
          <!-- 关系边：语义光丝 / 词面细丝；悬停点亮相邻回路 -->
          <g class="brain-edges" aria-hidden="true">
            <path
              v-for="l in brainView.links"
              :key="l.key"
              class="brain-edge"
              :class="[l.kind, { hot: isEdgeHot(l), dim: isEdgeDim(l) }]"
              :d="l.d"
              :style="{ strokeOpacity: edgeOpacity(l) }"
            />
          </g>
          <!-- 语义边流动脉冲（prefers-reduced-motion 下不渲染） -->
          <g v-if="!reduceMotion" class="brain-pulses" aria-hidden="true">
            <template v-for="l in brainView.pulses" :key="'pulse-' + l.key">
              <circle class="pulse-dot" r="2.2" fill="#cfe0ff" filter="url(#brain-glow)">
                <animateMotion :dur="pulseDur(l)" repeatCount="indefinite" :path="l.d" />
              </circle>
            </template>
          </g>
          <!-- 思维节点：簇内片段 + 中央思维中枢；悬停点亮回路，点击固定并浮出详情卡 -->
          <g class="brain-nodes">
            <g
              v-for="n in brainView.nodes"
              :key="n.id"
              class="brain-node"
              :class="{ dim: isNodeDim(n), hot: isNodeHot(n), sel: pinnedId === n.id, hub: n.isHub }"
              tabindex="0"
              role="button"
              :aria-label="n.fullTitle"
              @click.stop="togglePin(n.id)"
              @mouseenter="onNodeEnter(n.id)"
              @mouseleave="onNodeLeave"
              @focus="onNodeFocus(n.id)"
              @blur="onNodeBlur"
              @keydown.enter.prevent="togglePin(n.id)"
              @keydown.space.prevent="togglePin(n.id)"
              @keydown.esc.prevent="clearPin"
            >
              <circle class="node-halo" :cx="n.x" :cy="n.y" :r="n.r * 3" :fill="n.color" filter="url(#brain-glow)" />
              <circle class="node-ring" :cx="n.x" :cy="n.y" :r="n.r + 3.5" :stroke="n.color" />
              <circle class="node-core" :cx="n.x" :cy="n.y" :r="n.r" :fill="n.color" :style="{ animationDelay: (-n.delay * 1.8) + 's' }" />
              <text class="node-title" :class="{ show: showNodeTitle(n) }" :x="n.x" :y="n.y + n.labelDy">{{ n.shortTitle }}</text>
              <title>{{ n.fullTitle }}</title>
            </g>
          </g>
        </svg>
        <!-- 片段详情卡：点击节点后浮在画布右上 -->
        <div class="preview-card" :class="{ pinned: isPinned, show: !!activeEntry }" @click.stop>
          <template v-if="activeEntry">
            <div class="preview-inner" :key="activeId">
              <div class="preview-head">
                <div class="preview-title">{{ activeEntry.title || '（无标题）' }}</div>
                <span class="preview-pin" v-if="isPinned">已固定</span>
              </div>
              <div class="preview-meta">
                {{ (activeEntry.tags || []).join(' · ') }}<template v-if="activeEntry.updatedAt"> · {{ formatTime(activeEntry.updatedAt) }}</template>
              </div>
              <div class="preview-body" v-if="activeEntry.body">{{ activeEntry.body }}</div>
              <div class="preview-actions">
                <button class="preview-btn primary" @click.stop="openView(activeEntry)">查看原文</button>
                <button class="preview-btn" v-if="activeEntry.body" @click.stop="copyEntry(activeEntry)">复制正文</button>
                <button class="preview-btn" v-if="isPinned" @click.stop="clearPin">取消固定</button>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>
    <!-- 片段列表（列表视图；插件侧已按 updatedAt 倒序）；点条目查看原文全文 -->
    <div v-else class="entry-list">
      <div class="entry-item" v-for="e in filteredEntries" :key="e.id || e.title" @click="openView(e)">
        <div class="entry-head">
          <span class="entry-title">{{ e.title || '（无标题）' }}</span>
          <span class="entry-meta">
            <span class="entry-source" v-if="e.source">{{ e.source }}</span>
            <span class="entry-time">{{ formatTime(e.updatedAt) }}</span>
            <el-icon class="entry-delete" v-if="e.id" @click.stop="removeEntry(e)"><Delete /></el-icon>
          </span>
        </div>
        <div class="entry-tags" v-if="e.tags && e.tags.length > 0">
          <el-tag
            v-for="tag in e.tags"
            :key="tag"
            size="small"
            class="entry-tag"
            :class="{ active: tag === activeTag }"
            @click.stop="toggleTagFilter(tag)"
          >
            {{ tag }}
          </el-tag>
        </div>
        <div class="entry-body" v-if="e.body">{{ e.body }}</div>
        <div class="entry-expand-hint" v-if="e.body && isClamped(e.body)">点击查看原文</div>
      </div>
    </div>
    <!-- 查看原文对话框：完整正文不截断 -->
    <el-dialog v-model="viewVisible" :title="viewEntry?.title || '思维片段'" width="560px" append-to-body>
      <div class="view-meta" v-if="viewEntry">
        <el-tag v-for="tag in viewEntry.tags || []" :key="tag" size="small" class="view-tag">{{ tag }}</el-tag>
        <span class="view-time">{{ viewEntry.source ? viewEntry.source + ' · ' : '' }}{{ formatTime(viewEntry.updatedAt) }}</span>
      </div>
      <div class="view-body" v-if="viewEntry?.body">{{ viewEntry.body }}</div>
      <div v-else class="empty-hint">这条片段没有正文内容</div>
    </el-dialog>
    <!-- 手动记录对话框：标题 / 标签（逗号分隔）/ 内容 -->
    <el-dialog v-model="dialogVisible" title="手动记录思维片段" width="480px" append-to-body>
      <el-form label-position="top">
        <el-form-item label="标题" required>
          <el-input v-model="form.title" placeholder="一句话概括这个发现" maxlength="80" />
        </el-form-item>
        <el-form-item label="标签（逗号分隔，单个不超过 24 字，最多 8 个）">
          <el-input v-model="form.tagsText" placeholder="例如：踩坑, 环境事实" />
        </el-form-item>
        <el-form-item label="内容">
          <el-input v-model="form.body" type="textarea" :rows="4" placeholder="详细记录（可留空）" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="submitCreate">保存</el-button>
      </template>
    </el-dialog>
  </el-card>
  <!-- 关闭态：整卡不渲染，只留一行恢复条，保证随时可重新打开 -->
  <div v-else class="insight-hidden-bar">
    <span class="hidden-text">Agent 思维片段已隐藏</span>
    <el-button size="small" text type="primary" @click="toggleVisible(true)">显示</el-button>
  </div>
</template>
<script setup>
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Connection, Menu } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { buildEdges } from '../../utils/graphEdges.js'
import { buildBrainLayout, BRAIN_WIDTH, BRAIN_HUB_ID, BRAIN_COLORS, BRAIN_MIN_LEXICAL_WEIGHT } from '../../utils/brainLayout.js'
const store = useOpenCodeStore()
const loadError = ref(false)
const saving = ref(false)
// 视图模式：graph 知识图谱（默认）/ list 列表
const viewMode = ref('graph')
// ===== 卡片展示开关：关闭后整卡不渲染（v-if），选择存 localStorage，默认开 =====
// 组件实例始终挂载（v-if 只作用于内部卡片 DOM），Dashboard 的轮询与 ref 调用不受影响
const INSIGHT_VISIBLE_KEY = 'amui.insight.visible'
const visible = ref(localStorage.getItem(INSIGHT_VISIBLE_KEY) !== '0')

function toggleVisible(val) {
  visible.value = val
  localStorage.setItem(INSIGHT_VISIBLE_KEY, val ? '1' : '0')
}
// 当前过滤标签（null = 不过滤）；点击条目标签切换，点右上角关闭按钮清除
const activeTag = ref(null)
// 过滤后的条目（插件已倒序，这里只做标签过滤）
const filteredEntries = computed(() => {
  if (!activeTag.value) return store.insightEntries
  return store.insightEntries.filter(e => (e.tags || []).includes(activeTag.value))
})
// 近一个月窗口（30 天滚动窗口）：时间线只展示窗口内片段。
// 红线边界：窗口只裁图谱展示层（布局输入与图谱节点）——buildEdges 仍吃全量
// （DF 阈值随输入漂移会误杀词面边），列表视图保持全量可回看旧片段。
const WINDOW_MS = 30 * 24 * 3600 * 1000
const windowedEntries = computed(() => {
  const min = Date.now() - WINDOW_MS
  return store.insightEntries.filter(e => (e.createdAt ?? 0) >= min)
})
// 是否存在任何片段（区分「该标签下暂无」与「完全没有数据」两种空态文案）
const hasEntries = computed(() => store.insightEntries.length > 0)
// 过滤即字面标签匹配（chips 行与列表视图共用）
function toggleTagFilter(tag) {
  activeTag.value = activeTag.value === tag ? null : tag
}
function clearTagFilter() {
  activeTag.value = null
}
// 加载（供父组件自动刷新调用；失败置错误态不炸页）
// 语义边与条目同频刷新（修复 Important 1：30 秒轮询后 edge.sh 产物不更新，原先只能 F5）
async function loadData() {
  try {
    await store.loadInsightEntries()
    loadError.value = false
  } catch {
    loadError.value = true
  }
  // 语义边内置静默降级（失败为空边不报错），与条目刷新同步，不参与错误态
  store.loadGraphEdges()
}
onMounted(() => {
  loadData()
})
// 手动记录表单
const dialogVisible = ref(false)
const form = ref({ title: '', tagsText: '', body: '' })
function openCreateDialog() {
  form.value = { title: '', tagsText: '', body: '' }
  dialogVisible.value = true
}
async function submitCreate() {
  const title = form.value.title.trim()
  if (!title) {
    ElMessage.warning('标题不能为空')
    return
  }
  // 标签按中英文逗号拆分，去掉空白项；服务层校验单标签长度与数量上限
  const tags = form.value.tagsText.split(/[，,]/).map(t => t.trim()).filter(Boolean)
  saving.value = true
  try {
    await store.saveInsightEntry({ title, tags, body: form.value.body, source: 'manual' })
    dialogVisible.value = false
    ElMessage.success('已记录')
  } catch (err) {
    ElMessage.error(err?.message || '保存失败')
  } finally {
    saving.value = false
  }
}
// 删除（agent 记录也可删；空 id 条目为残缺数据不提供删除）
async function removeEntry(entry) {
  try {
    await ElMessageBox.confirm(`确定删除「${entry.title}」？`, '删除思维片段', { type: 'warning' })
  } catch {
    return
  }
  try {
    await store.deleteInsightEntry(entry.id)
    ElMessage.success('已删除')
  } catch (err) {
    ElMessage.error(err?.message || '删除失败')
  }
}
// 查看原文：点条目弹出完整正文（卡片列表正文 3 行截断，原文在这里看全）
const viewVisible = ref(false)
const viewEntry = ref(null)
function openView(entry) {
  viewEntry.value = entry
  viewVisible.value = true
}
// 粗略估算正文是否超 3 行（约每行 40 字符 × 3 行 = 120 字符阈值），用于显示「点击查看原文」提示
function isClamped(body) {
  return typeof body === 'string' && body.length > 120
}
// ====== 大脑思考式关系图谱（2026-12-22 用户确认设计）======
// 画布宽度自适应（ResizeObserver 实测；下限 320 防可用宽为负），布局由纯函数 buildBrainLayout 计算
const canvasWidth = ref(BRAIN_WIDTH)
const graphWrapRef = ref(null)
let resizeObserver = null
watch(graphWrapRef, (el) => {
  if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null }
  if (el) {
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.round(entry.contentRect.width))
        if (w !== canvasWidth.value) canvasWidth.value = w
      }
    })
    resizeObserver.observe(el)
  }
})
onUnmounted(() => {
  if (resizeObserver) resizeObserver.disconnect()
})

// 星尘背景装饰（确定性伪随机，按画布宽高比例铺展）
const STARS = (() => {
  let seed = 7
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280 }
  return Array.from({ length: 46 }, () => ({
    x: rnd(),
    y: rnd(),
    r: +((rnd() * 1.1 + 0.3).toFixed(2)),
    o: +((rnd() * 0.35 + 0.08).toFixed(2))
  }))
})()

// 动效偏好：减少动态效果时关闭呼吸与流动脉冲
const reduceMotion = typeof window !== 'undefined' && typeof window.matchMedia === 'function'
  ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
  : false

// 图数据。规格红线：边计算永远基于全量 insightEntries（buildEdges 不吃过滤子集，
// 防 DF 阈值随过滤漂移）；activeTag 只在 rendered 展示层裁剪。
// 词面边（buildEdges 本地计算）与语义边（store.graphEdgesFile，服务端 edge.list）
// 按片段对合并：同对并存 → both；仅词面 → lexical；仅语义 → semantic
const graphData = computed(() => {
  const entries = store.insightEntries
  const { edges } = buildEdges(entries)
  // 节点 = 近一月窗口内片段（buildEdges 上行仍吃全量）；无 id 条目给索引兜底 id
  const nodes = windowedEntries.value.map((e, i) => ({ id: e.id || `e:${i}`, entry: e }))
  const idSet = new Set(nodes.map(n => n.id))
  // 同一对片段合并为一条边（键与方向无关，取字典序小者在前）
  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`)
  const linkMap = new Map()
  for (const e of edges) {
    if (e.weight < BRAIN_MIN_LEXICAL_WEIGHT) continue // 词面弱边不上脑图，防上万条连线成毛线球
    if (!idSet.has(e.a) || !idSet.has(e.b)) continue
    linkMap.set(pairKey(e.a, e.b), { a: e.a, b: e.b, kind: 'lexical', weight: e.weight, shared: e.shared, reason: '' })
  }
  for (const s of store.graphEdgesFile?.edges || []) {
    if (s.a === s.b) continue
    if (!idSet.has(s.a) || !idSet.has(s.b)) continue // 悬空语义边不入图
    const key = pairKey(s.a, s.b)
    const exist = linkMap.get(key)
    if (exist) {
      exist.kind = 'both'
      exist.reason = s.reason || ''
    } else {
      linkMap.set(key, { a: s.a, b: s.b, kind: 'semantic', weight: null, shared: [], reason: s.reason || '' })
    }
  }
  return { nodes, links: [...linkMap.values()] }
})

// 大脑布局（全量窗口节点 + 全量边；含脑区簇、簇内节点、中央思维中枢与弧线边）
const brain = computed(() => buildBrainLayout(graphData.value.nodes, graphData.value.links, { width: canvasWidth.value }))

// 展示层裁剪：activeTag 为空时显示全部；有过滤时只留匹配节点及其相连边，脑区按可见条数保留
const brainView = computed(() => {
  const full = brain.value
  if (!full || !Array.isArray(full.clusters)) {
    return { width: BRAIN_WIDTH, height: 380, clusters: [], nodes: [], links: [], pulses: [] }
  }
  const tag = activeTag.value
  const nodes = tag
    ? full.nodes.filter(n => n.isHub || (n.tags || []).includes(tag))
    : full.nodes
  const visible = new Set(nodes.map(n => n.id))
  const links = full.links.filter(l => visible.has(l.a) && visible.has(l.b))
  const clusters = tag
    ? full.clusters
      .map(c => ({ ...c, count: nodes.filter(n => !n.isHub && n.cluster === c.tag).length }))
      .filter(c => c.count > 0)
    : full.clusters
  return {
    width: full.width,
    height: full.height,
    clusters,
    nodes,
    links,
    pulses: links.filter(l => l.pulse)
  }
})

// 悬浮节点 id / 点击固定节点 id（固定后详情卡常驻；取消固定或点空白关闭）
const hoverId = ref(null)
const pinnedId = ref(null)
const activeId = computed(() => hoverId.value ?? pinnedId.value)
function onNodeEnter(id) { hoverId.value = id }
function onNodeLeave() { hoverId.value = null }
function onNodeFocus(id) { hoverId.value = id }
function onNodeBlur() { hoverId.value = null }
function togglePin(id) {
  pinnedId.value = pinnedId.value === id ? null : id
  hoverId.value = null
}
function clearPin() {
  pinnedId.value = null
  hoverId.value = null
}
const isPinned = computed(() => !!pinnedId.value)
// 切换标签过滤时收起固定详情卡，防卡片还停在已被过滤掉的节点上
watch(activeTag, () => clearPin())
// 少量节点时直接显示全部标题；大数据集默认只显示中枢标题，悬停/固定时亮出焦点及邻居标题
const showAllLabels = computed(() => brainView.value.nodes.length <= 14)
function showNodeTitle(n) {
  if (n.isHub) return true
  if (showAllLabels.value) return true
  const focus = activeId.value
  if (!focus) return false
  return n.id === focus || !!related.value.get(focus)?.has(n.id)
}

// 详情卡对应节点（固定态）与条目（思维中枢没有真实 entry，用虚拟条目展示说明）
const activeNode = computed(() => {
  if (!pinnedId.value) return null
  return brain.value.nodes.find(n => n.id === pinnedId.value) || null
})
const activeEntry = computed(() => {
  const n = activeNode.value
  if (!n) return null
  if (n.entry) return n.entry
  if (n.isHub) {
    return { id: BRAIN_HUB_ID, title: '思维中枢', tags: ['全部片段'], body: n.body, updatedAt: null }
  }
  return null
})

// 邻接表：节点 id → 相邻节点集合（用于悬停时点亮脑回路）
const related = computed(() => {
  const map = new Map()
  for (const l of brainView.value.links) {
    if (!map.has(l.a)) map.set(l.a, new Set())
    if (!map.has(l.b)) map.set(l.b, new Set())
    map.get(l.a).add(l.b)
    map.get(l.b).add(l.a)
  }
  return map
})

function isNodeHot(n) {
  const focus = activeId.value
  return !!focus && n.id !== focus && !!related.value.get(focus)?.has(n.id)
}
function isNodeDim(n) {
  const focus = activeId.value
  if (!focus) return false
  if (n.id === focus) return false
  return !related.value.get(focus)?.has(n.id)
}
function isEdgeHot(l) {
  const focus = activeId.value
  return !!focus && (l.a === focus || l.b === focus)
}
function isEdgeDim(l) {
  const focus = activeId.value
  return !!focus && !isEdgeHot(l)
}
// 边透明度：常态克制（语义 0.5、词面 0.3）；悬停时相邻边点亮、其余退暗
function edgeOpacity(l) {
  const focus = activeId.value
  if (!focus) return l.opacity
  return isEdgeHot(l) ? 0.95 : 0.07
}
// 脉冲时长：悬停相关边加速流动
function pulseDur(l) {
  return (isEdgeHot(l) ? '1.1s' : '2.6s')
}

// 复制正文（标题 + 空行 + 正文），便于粘到别的文档里
// 剪贴板 API 依赖安全上下文与权限，内嵌面板可能被拒；失败时回退到隐藏 textarea + execCommand
async function copyEntry(entry) {
  const text = [entry.title, entry.body].filter(Boolean).join('\n\n')
  try {
    await navigator.clipboard.writeText(text)
    ElMessage.success('已复制到剪贴板')
    return
  } catch {}
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    if (ok) {
      ElMessage.success('已复制到剪贴板')
      return
    }
  } catch {}
  ElMessage.error('复制失败，请打开原文手动选择')
}

// 点击画布空白：只收起固定详情卡（节点/详情卡点击已 stop，不会走到这里）
function onCanvasClick(e) {
  if (e.target.closest?.('.brain-node, .preview-card')) return
  clearPin()
}
// 标签 chips：全量片段标签聚合去重 + 频次 + 脑区配色（过滤不影响图计算）
// 取色优先用脑区色，非脑区标签用稳定哈希配色
const totalCount = computed(() => store.insightEntries.length)
function colorOfTag(tag) {
  const cluster = brain.value?.clusters?.find(c => c.tag === tag)
  if (cluster) return cluster.color
  let h = 0
  for (let i = 0; i < tag.length; i++) h = (h * 31 + tag.charCodeAt(i)) % 100000
  return BRAIN_COLORS[h % BRAIN_COLORS.length]
}
const tagChips = computed(() => {
  const freq = new Map()
  for (const e of store.insightEntries) for (const t of e.tags || []) freq.set(t, (freq.get(t) || 0) + 1)
  return [...freq.keys()]
    .sort((a, b) => {
      const d = (freq.get(b) || 0) - (freq.get(a) || 0)
      return d !== 0 ? d : a.localeCompare(b, 'zh')
    })
    .map(tag => ({ tag, count: freq.get(tag) || 0, color: colorOfTag(tag) }))
})
// 防堆积：默认只展示频次前 12 的标签（高频常用永远在前排），其余收进「更多」；展开后可收起
const TAG_VISIBLE_LIMIT = 12
const showAllTags = ref(false)
const visibleTagChips = computed(() => {
  const base = (showAllTags.value ? tagChips.value : tagChips.value.slice(0, TAG_VISIBLE_LIMIT)).slice()
  // 被选中的过滤标签即使不在可见集里也强制显示（防收起后选中标签消失）
  if (activeTag.value && !base.some(c => c.tag === activeTag.value)) {
    const found = tagChips.value.find(c => c.tag === activeTag.value)
    base.push(found || { tag: activeTag.value, count: 0, color: colorOfTag(activeTag.value) })
  }
  return base
})
const hiddenTagCount = computed(() => Math.max(0, tagChips.value.length - TAG_VISIBLE_LIMIT))
// 语义边文件生成时间（YYYY-MM-DD HH:mm）；generatedAt 为 0/falsy 返回 null，模板整行不渲染
const semanticUpdatedAt = computed(() => {
  const ts = store.graphEdgesFile?.generatedAt
  if (!ts) return null
  const d = new Date(ts)
  const p = (x) => String(x).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
})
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
defineExpose({ loadData })
</script>
<style scoped>
.insight-stream-card {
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
  font-size: 15px;
  font-weight: 600;
  color: #1e293b;
}
.filter-tag {
  margin-left: 2px;
}
.header-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  gap: 6px;
}
.mode-btn {
  padding: 6px 8px;
}
.record-btn {
  margin-left: 2px;
}
/* 展示开关：文字 + 小开关，弱化不抢手动记录按钮的焦点 */
.visible-switch {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 4px;
}
.visible-switch .switch-label {
  font-size: 12px;
  color: #94a3b8;
}
/* 关闭态恢复条：一行浅色细条，占位极小 */
.insight-hidden-bar {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 14px;
  border: 1px dashed #dcdfe6;
  border-radius: 4px;
  background: #fafafa;
}
.insight-hidden-bar .hidden-text {
  font-size: 12px;
  color: #94a3b8;
}
.empty-hint {
  text-align: center;
  padding: 28px 0;
  color: #94a3b8;
  font-size: 13px;
}
/* ====== 大脑思考式关系图谱（深色脑网络画布） ====== */
.graph-wrap {
  position: relative;
}
.graph-canvas {
  position: relative;
  border-radius: 12px;
  overflow: hidden;
  background: radial-gradient(circle at 28% 18%, #17233f 0%, #0b1224 45%, #070b16 100%);
}
.graph-canvas .graph-empty {
  color: #8fa3c8;
  padding: 150px 0;
}
.brain-graph {
  width: 100%;
  height: 380px;
  display: block;
  user-select: none;
}
.star-field {
  opacity: 0.75;
  transition: opacity 0.18s ease;
  pointer-events: none;
}
.graph-canvas.focusing .star-field {
  opacity: 0.5;
}
.cluster-ring {
  fill: none;
  stroke-width: 1;
  stroke-dasharray: 2 6;
  opacity: 0.24;
  pointer-events: none;
}
.cluster-label {
  font-size: 10px;
  letter-spacing: 1px;
  fill: #8fa3c8;
  opacity: 0.85;
  pointer-events: none;
  paint-order: stroke;
  stroke: #070b16;
  stroke-width: 2.5px;
  stroke-linejoin: round;
}
.brain-edge {
  fill: none;
  stroke-linecap: round;
  transition: stroke-opacity 0.18s ease, filter 0.18s ease;
  pointer-events: none;
}
.brain-edge.semantic {
  stroke: #7aa7ff;
  stroke-width: 1.4;
}
.brain-edge.lexical {
  stroke: #4b6a9b;
  stroke-width: 1;
}
.brain-edge.hot {
  stroke: #bcd4ff;
  filter: drop-shadow(0 0 4px rgba(122, 167, 255, 0.85));
}
.brain-edge.dim {
  stroke-opacity: 0.07 !important;
}
.pulse-dot {
  pointer-events: none;
}
.brain-node {
  cursor: pointer;
  transition: opacity 0.18s ease;
  outline: none;
}
.brain-node.dim {
  opacity: 0.14;
}
.brain-node .node-halo {
  opacity: 0.35;
  transition: opacity 0.18s ease;
  pointer-events: none;
}
.brain-node:hover .node-halo,
.brain-node.hot .node-halo,
.brain-node.sel .node-halo {
  opacity: 0.9;
}
.brain-node .node-ring {
  fill: none;
  stroke-width: 1.6;
  stroke-opacity: 0.65;
  pointer-events: none;
}
.brain-node .node-core {
  pointer-events: none;
  transform-box: fill-box;
  transform-origin: center;
  animation: brain-breathe 4.6s ease-in-out infinite;
}
.brain-node.hub .node-core {
  animation-duration: 3.2s;
}
.brain-node .node-title {
  font-size: 10.5px;
  fill: #dbe6ff;
  text-anchor: middle;
  pointer-events: none;
  paint-order: stroke;
  stroke: #070b16;
  stroke-width: 3px;
  stroke-linejoin: round;
  opacity: 0;
  transition: opacity 0.18s ease, fill 0.18s ease;
}
.brain-node .node-title.show {
  opacity: 1;
}
.brain-node:hover .node-title,
.brain-node.hot .node-title,
.brain-node.sel .node-title {
  fill: #ffffff;
  font-weight: 700;
}
.brain-node:focus-visible .node-ring {
  stroke-opacity: 1;
  stroke-width: 2.2;
}
.brain-node.dim .node-title {
  opacity: 0.12;
}
@keyframes brain-breathe {
  0%, 100% { transform: scale(1); }
  50% { transform: scale(1.16); }
}
/* 标签 chips 行：白底卡片上的浅色胶囊过滤（与设计稿一致） */
.tag-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  margin-bottom: 8px;
}
.chip {
  display: inline-flex;
  align-items: center;
  font-size: 11px;
  line-height: 1;
  padding: 5px 10px;
  border-radius: 999px;
  background: #fafbfc;
  color: #606266;
  border: 1px solid #e5e7eb;
  cursor: pointer;
  font-family: inherit;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.chip-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  border-radius: 50%;
  margin-right: 4px;
  flex: none;
}
.chip.chip-toggle {
  border-style: dashed;
  color: #94a3b8;
}
.chip:hover {
  border-color: #c6e2ff;
  color: #409eff;
}
.chip.active {
  background: #ecf5ff;
  color: #409eff;
  border-color: #a0cfff;
  font-weight: 600;
}
.semantic-stamp {
  padding: 0 2px 6px;
  text-align: right;
  font-size: 11px;
  color: #94a3b8;
}
/* 片段详情卡：深色玻璃，点击节点后浮在画布右上 */
.preview-card {
  position: absolute;
  top: 12px;
  right: 12px;
  width: 236px;
  max-width: calc(100% - 24px);
  background: rgba(15, 23, 42, 0.88);
  border: 1px solid rgba(122, 167, 255, 0.35);
  border-radius: 10px;
  padding: 12px 12px 10px;
  color: #dbe6ff;
  backdrop-filter: blur(10px);
  box-shadow: 0 10px 30px rgba(0, 0, 0, 0.45);
  opacity: 0;
  transform: translateX(10px);
  pointer-events: none;
  transition: opacity 0.2s ease, transform 0.2s ease;
  z-index: 3;
}
.preview-card.show {
  opacity: 1;
  transform: translateX(0);
  pointer-events: auto;
}
.preview-inner {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.preview-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 6px;
}
.preview-title {
  font-size: 13px;
  font-weight: 700;
  line-height: 1.4;
  color: #f1f5ff;
  word-break: break-word;
}
.preview-pin {
  flex: none;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(64, 158, 255, 0.24);
  color: #93c5fd;
}
.preview-meta {
  font-size: 10.5px;
  color: #8fa3c8;
  line-height: 1.5;
  word-break: break-word;
}
.preview-body {
  font-size: 11.5px;
  line-height: 1.65;
  color: #b6c4e0;
  max-height: 132px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-break: break-word;
}
.preview-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}
.preview-btn {
  height: 25px;
  padding: 0 10px;
  border-radius: 6px;
  border: 1px solid rgba(147, 197, 253, 0.3);
  background: transparent;
  color: #93a5c4;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.preview-btn:hover {
  border-color: rgba(147, 197, 253, 0.7);
  color: #dbe6ff;
}
.preview-btn.primary {
  background: rgba(96, 165, 250, 0.2);
  border-color: rgba(147, 197, 253, 0.5);
  color: #bfdbfe;
  font-weight: 600;
}
@media (prefers-reduced-motion: reduce) {
  .brain-node .node-core {
    animation: none;
  }
}
.entry-list {
  max-height: 420px;
  overflow-y: auto;
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 8px;
  align-items: start; /* 条目高度不齐：矮条目不被拉伸到行高 */
  padding: 2px;
}
.entry-item {
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  padding: 10px 12px;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.entry-item:hover {
  border-color: #c7d2fe;
  box-shadow: 0 2px 8px rgba(99, 102, 241, 0.08);
}
.entry-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}
.entry-title {
  font-size: 13px;
  font-weight: 600;
  color: #1e293b;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.entry-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.entry-source {
  font-size: 11px;
  color: #94a3b8;
}
.entry-time {
  font-size: 11px;
  color: #94a3b8;
  font-family: 'SF Mono', monospace;
}
.entry-delete {
  font-size: 13px;
  color: #cbd5e1;
  cursor: pointer;
  transition: color 0.15s ease;
}
.entry-delete:hover {
  color: #ef4444;
}
.entry-tags {
  margin-top: 6px;
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.entry-tag {
  cursor: pointer;
}
.entry-tag.active {
  font-weight: 700;
}
.entry-body {
  margin-top: 6px;
  font-size: 12px;
  color: #64748b;
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.entry-expand-hint {
  margin-top: 4px;
  font-size: 11px;
  color: #94a3b8;
}
.view-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 10px;
}
.view-time {
  font-size: 12px;
  color: #94a3b8;
}
.view-body {
  font-size: 13px;
  color: #334155;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
