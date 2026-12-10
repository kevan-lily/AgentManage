<template>
  <el-card class="insight-stream-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">🧠</span>
        <span class="header-title">Agent 思维片段</span>
        <el-tag v-if="activeTag" size="small" closable class="filter-tag" @close="clearTagFilter">
          标签过滤：{{ activeTag }}
        </el-tag>
        <div class="header-actions">
          <!-- 视图切换：图谱（默认）/ 列表 -->
          <el-tooltip content="知识图谱视图" placement="top">
            <el-button size="small" :type="viewMode === 'graph' ? 'primary' : ''" :plain="viewMode !== 'graph'" class="mode-btn" @click="viewMode = 'graph'">
              <el-icon><Connection /></el-icon>
            </el-button>
          </el-tooltip>
          <el-tooltip content="列表视图" placement="top">
            <el-button size="small" :type="viewMode === 'list' ? 'primary' : ''" :plain="viewMode !== 'list'" class="mode-btn" @click="viewMode = 'list'">
              <el-icon><Menu /></el-icon>
            </el-button>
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
    <!-- 知识图谱视图：片段直连力导向发丝网（黑白范式：默认纯节点+发丝线，hover 浮现文字） -->
    <div v-else-if="viewMode === 'graph'" class="graph-wrap">
      <div class="graph-canvas">
        <!-- 标签 chips 行：全量片段标签聚合去重；点击硬过滤（只裁剪展示，不影响边计算） -->
        <div class="tag-chips">
          <button
            v-for="c in tagChips"
            :key="c"
            class="chip"
            :class="{ active: c === activeTag }"
            @click="toggleTagFilter(c)"
          >{{ c }}</button>
        </div>
        <!-- 顶部小字：语义边更新时间（服务未生成时整行不渲染） -->
        <div class="semantic-stamp" v-if="semanticUpdatedAt">语义边更新于 {{ semanticUpdatedAt }}</div>
        <svg class="brain-graph" viewBox="0 0 520 380" preserveAspectRatio="xMidYMid meet">
          <!-- 星点装饰：固定坐标 -->
          <g class="star-field">
            <circle v-for="(s, si) in STARS" :key="si" :cx="s[0]" :cy="s[1]" :r="s[2]" fill="#ffffff" :fill-opacity="s[3]" />
          </g>
          <!-- 轨道装饰：极淡虚线同心圆 -->
          <g class="orbit-rings">
            <circle cx="260" cy="190" r="61" />
            <circle cx="260" cy="190" r="99" />
            <circle cx="260" cy="190" r="136" />
          </g>
          <!-- 边层：词面实线 / 语义虚线；透明宽线做 hover 热区；悬浮浮现关联签 -->
          <g v-for="l in renderedLinks" :key="l.key" class="graph-link">
            <line
              class="link-line"
              :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2"
              stroke="#ffffff"
              stroke-width="0.6"
              :stroke-dasharray="l.dash"
              :stroke-opacity="linkOpacity(l)"
              stroke-linecap="round"
            />
            <line class="link-hit" :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2" />
            <text :x="l.mx" :y="l.my - 8" text-anchor="middle" class="link-tag">{{ l.sign }}</text>
          </g>
          <!-- 节点层：片段圆点（半径随度数），悬浮浮现标题+标签行，点击弹原文 -->
          <g
            v-for="(n, ni) in renderedNodes"
            :key="n.id"
            class="entry-node"
            :class="{ dim: hoverId && hoverId !== n.id && !isRelated(n.id) }"
            :style="{ animationDelay: ni * 35 + 'ms' }"
            @click="openView(n.entry)"
            @mouseenter="hoverId = n.id"
            @mouseleave="hoverId = null"
          >
            <circle :cx="n.x" :cy="n.y" :r="n.r" class="entry-dot" />
            <circle :cx="n.x" :cy="n.y" :r="n.r + 6" fill="transparent" />
            <text :x="n.labelX" :y="n.titleY" :text-anchor="n.labelAnchor" class="entry-label">{{ n.title }}</text>
            <text v-if="n.tagsText" :x="n.labelX" :y="n.tagsY" :text-anchor="n.labelAnchor" class="node-tags-line">{{ n.tagsText }}</text>
          </g>
        </svg>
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
</template>
<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Connection, Menu } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { buildEdges } from '../../utils/graphEdges.js'
import { forceLayout } from '../../utils/graphLayout.js'
const store = useOpenCodeStore()
const loadError = ref(false)
const saving = ref(false)
// 视图模式：graph 知识图谱（默认）/ list 列表
const viewMode = ref('graph')
// 当前过滤标签（null = 不过滤）；点击条目标签切换，点右上角关闭按钮清除
const activeTag = ref(null)
// 过滤后的条目（插件已倒序，这里只做标签过滤）
const filteredEntries = computed(() => {
  if (!activeTag.value) return store.insightEntries
  return store.insightEntries.filter(e => (e.tags || []).includes(activeTag.value))
})
// 是否存在任何片段（区分「该标签下暂无」与「完全没有数据」两种空态文案）
const hasEntries = computed(() => store.insightEntries.length > 0)
// 过滤即字面标签匹配（chips 行与列表视图共用）；旧星形图的「未分类」伪簇已随重做移除，无需特判
function toggleTagFilter(tag) {
  activeTag.value = activeTag.value === tag ? null : tag
}
function clearTagFilter() {
  activeTag.value = null
}
// 加载（供父组件自动刷新调用；失败置错误态不炸页）；语义边加载内置静默降级，不参与错误态
async function loadData() {
  try {
    await store.loadInsightEntries()
    loadError.value = false
  } catch {
    loadError.value = true
  }
}
onMounted(() => {
  loadData()
  // 语义边与片段列表并行拉取；失败时 store 已静默降级为空语义边
  store.loadGraphEdges()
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
// ====== 片段直连图谱（力导向发丝网）======
// 黑白范式：全图单色，默认零文字（chips 行除外），hover 浮现文字
// 星点装饰（固定伪随机坐标 [x, y, r, opacity]，适配 520×380 画布）
const STARS = [
  [46, 47, 1.2, 0.5], [121, 95, 0.8, 0.35], [197, 43, 1, 0.4], [324, 55, 1.3, 0.5],
  [405, 103, 0.9, 0.3], [474, 55, 1.1, 0.45], [497, 158, 0.8, 0.3], [69, 253, 1, 0.35],
  [35, 340, 1.2, 0.4], [145, 348, 0.8, 0.3], [260, 361, 1, 0.35], [370, 340, 1.2, 0.45],
  [457, 317, 0.9, 0.3], [495, 270, 1, 0.4], [301, 24, 0.7, 0.3], [98, 24, 0.9, 0.35],
]
// 语义边（无词面权重）的常态透明度基准：取词面映射区间中段
const SEMANTIC_BASE_OPACITY = 0.2
// 悬浮节点 id（高亮其直接连边与相邻节点，其余淡出）
const hoverId = ref(null)
// 图谱数据。规格红线：边计算永远基于全量 insightEntries（buildEdges 不吃过滤子集，
// 防 DF 阈值随过滤漂移）；activeTag 只在 renderedNodes/renderedLinks 里裁剪展示。
// 词面边（buildEdges 本地计算）与语义边（store.graphEdgesFile，服务端 edge.list）
// 按片段对合并：同对并存 → both；仅词面 → lexical；仅语义 → semantic
const graphData = computed(() => {
  const entries = store.insightEntries
  const { edges } = buildEdges(entries)
  // 节点 = 片段全量；无 id 条目给索引兜底 id，保证仍可入图与点击
  const nodes = entries.map((e, i) => ({ id: e.id || `e:${i}`, entry: e, r: 3.5, degree: 0 }))
  const idSet = new Set(nodes.map(n => n.id))
  // 同一对片段合并为一条边（键与方向无关，取字典序小者在前）
  const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`)
  const linkMap = new Map()
  for (const e of edges) {
    if (!idSet.has(e.a) || !idSet.has(e.b)) continue
    linkMap.set(pairKey(e.a, e.b), { a: e.a, b: e.b, kind: 'lexical', weight: e.weight, shared: e.shared, reason: '' })
  }
  for (const s of store.graphEdgesFile?.edges || []) {
    if (s.a === s.b) continue
    if (!idSet.has(s.a) || !idSet.has(s.b)) continue // 悬空语义边不入图（服务端已过滤一次，此处双保险）
    const key = pairKey(s.a, s.b)
    const exist = linkMap.get(key)
    if (exist) {
      exist.kind = 'both'
      exist.reason = s.reason || ''
    } else {
      linkMap.set(key, { a: s.a, b: s.b, kind: 'semantic', weight: null, shared: [], reason: s.reason || '' })
    }
  }
  const links = [...linkMap.values()]
  // 度数 → 节点半径：3.5 + min(4, 度数) * 0.8
  const degreeOf = new Map(nodes.map(n => [n.id, 0]))
  for (const l of links) {
    degreeOf.set(l.a, (degreeOf.get(l.a) ?? 0) + 1)
    degreeOf.set(l.b, (degreeOf.get(l.b) ?? 0) + 1)
  }
  for (const n of nodes) {
    n.degree = degreeOf.get(n.id) ?? 0
    n.r = 3.5 + Math.min(4, n.degree) * 0.8
  }
  return { nodes, links }
})
// 力导向布局（确定性：固定初始圆环，无随机项；画布与 viewBox 一致 520×380）
const layout = computed(() => forceLayout(graphData.value.nodes, graphData.value.links))
// 悬浮邻接表（nodeId → 相邻节点集合），供 dim 高亮判定
const related = computed(() => {
  const map = new Map()
  for (const l of graphData.value.links) {
    if (!map.has(l.a)) map.set(l.a, new Set())
    if (!map.has(l.b)) map.set(l.b, new Set())
    map.get(l.a).add(l.b)
    map.get(l.b).add(l.a)
  }
  return map
})
// 文本宽度粗估：中文/全角按字号 11.5px，ASCII 按 6.5px（略微高估，用于 hover 标签防裁切）
function estimateTextWidth(text) {
  let w = 0
  for (const ch of text) w += /[\u0000-\u00ff]/.test(ch) ? 6.5 : 11.5
  return w
}
// 节点悬浮文字布局：按节点位置自适应挂载方向，保证画布任意位置都完整可见
// 横向：右侧放得下 → 左对齐(a start)挂节点右侧；否则左侧放得下 → 右对齐(end)挂左侧；
//       两侧都放不下（居中且文字过宽）→ 左对齐后整体平移，右缘钳进画布内边距
// 纵向：节点太靠上（y < 36，上沿放不下标题）时两行改挂节点下方，否则常规挂上方
function layoutNodeLabel(x, y, r, title, tagsText) {
  const pad = 8
  const w = Math.max(estimateTextWidth(title), estimateTextWidth(tagsText))
  const rightRoom = 520 - pad - (x + r + pad)
  const leftRoom = (x - r - pad) - pad
  let anchor
  let labelX
  if (rightRoom >= w) {
    anchor = 'start'
    labelX = x + r + pad
  } else if (leftRoom >= w) {
    anchor = 'end'
    labelX = x - r - pad
  } else {
    anchor = 'start'
    labelX = 520 - pad - w
  }
  const below = y < 36
  return {
    anchor,
    labelX,
    titleY: below ? y + r + 28 : y - r - 16,
    tagsY: below ? y + r + 16 : y - r - 4,
  }
}
// 展示节点：activeTag 硬过滤只影响这里（节点位置来自全量布局，过滤后不漂移）
const renderedNodes = computed(() => {
  const out = []
  for (const n of graphData.value.nodes) {
    const tags = n.entry.tags || []
    if (activeTag.value && !tags.includes(activeTag.value)) continue
    const pos = layout.value.get(n.id)
    if (!pos) continue
    const title = n.entry.title || '（无标题）'
    const shortTitle = title.length > 14 ? title.slice(0, 13) + '…' : title
    // 标签行与边签同尺度截断（30 字），防长标签横向溢出
    const tagsRaw = tags.join('、')
    const tagsText = tagsRaw.length > 30 ? tagsRaw.slice(0, 30) + '…' : tagsRaw
    const label = layoutNodeLabel(pos.x, pos.y, n.r, shortTitle, tagsText)
    out.push({
      id: n.id,
      x: pos.x,
      y: pos.y,
      r: n.r,
      entry: n.entry,
      title: shortTitle,
      tagsText,
      labelAnchor: label.anchor,
      labelX: label.labelX,
      titleY: label.titleY,
      tagsY: label.tagsY,
    })
  }
  return out
})
// 展示边：两端节点都在展示集内才画（同时完成悬空语义边双保险过滤与标签裁剪），再算几何与悬浮签
const renderedLinks = computed(() => {
  const shownIds = new Set(renderedNodes.value.map(n => n.id))
  const out = []
  for (const l of graphData.value.links) {
    if (!shownIds.has(l.a) || !shownIds.has(l.b)) continue
    const pa = layout.value.get(l.a)
    const pb = layout.value.get(l.b)
    if (!pa || !pb) continue
    // 常态透明度：词面按 weight 映射 [0.12, 0.3]；语义/both 在其基础上 +0.05
    const base = l.weight == null ? SEMANTIC_BASE_OPACITY : 0.12 + ((l.weight - 0.4) / 0.6) * 0.18
    out.push({
      key: `${l.a}|${l.b}`,
      a: l.a,
      b: l.b,
      x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y,
      mx: (pa.x + pb.x) / 2,
      my: (pa.y + pb.y) / 2,
      dash: l.kind === 'lexical' ? null : '3 3',
      baseOpacity: base + (l.kind === 'lexical' ? 0 : 0.05),
      sign: edgeSign(l),
    })
  }
  return out
})
// 边悬浮签文案：词面「共享：词1、词2」；语义取 reason；both 两者用「；」并列
// 超长截断（共享词最多列 4 个、reason 最多 30 字），防签横穿 520 宽画布
function edgeSign(l) {
  const parts = []
  if (l.shared && l.shared.length > 0) {
    const words = l.shared.slice(0, 4).join('、')
    parts.push(l.shared.length > 4 ? `共享：${words} 等${l.shared.length}词` : `共享：${words}`)
  }
  if (l.reason) {
    parts.push(l.reason.length > 30 ? l.reason.slice(0, 30) + '…' : l.reason)
  }
  return parts.join('；')
}
// 边透明度：常态发丝级隐现；悬浮节点时其直接连边点亮 0.7、无关边 0.04
function linkOpacity(l) {
  if (!hoverId.value) return l.baseOpacity
  return l.a === hoverId.value || l.b === hoverId.value ? 0.7 : 0.04
}
// 悬浮关联判定：hover 节点与其相邻节点保持可见，其余淡出
function isRelated(nodeId) {
  return !!related.value.get(hoverId.value)?.has(nodeId)
}
// 标签 chips：全量片段标签聚合去重（数据源与过滤裁剪解耦，过滤不影响图计算）
const tagChips = computed(() => {
  const set = new Set()
  for (const e of store.insightEntries) for (const t of e.tags || []) set.add(t)
  return [...set].sort((a, b) => a.localeCompare(b, 'zh'))
})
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
.empty-hint {
  text-align: center;
  padding: 28px 0;
  color: #94a3b8;
  font-size: 13px;
}
/* ====== 知识图谱视图 ====== */
.graph-wrap {
  padding: 4px 0 0;
}
/* 黑白画布：嵌在浅色卡片里的深色面板 */
.graph-canvas {
  border-radius: 12px;
  overflow: hidden;
  background:
    radial-gradient(ellipse at 50% 42%, rgba(255, 255, 255, 0.05), transparent 62%),
    linear-gradient(160deg, #09090b 0%, #17171a 55%, #0c0c0f 100%);
}
.brain-graph {
  width: 100%;
  height: auto;
  display: block;
  user-select: none;
}
/* 背景轨道装饰：极淡白虚线同心圆 */
.orbit-rings circle {
  fill: none;
  stroke: rgba(255, 255, 255, 0.07);
  stroke-width: 0.8;
  stroke-dasharray: 2 8;
}
/* 星点整组压暗 */
.star-field {
  opacity: 0.6;
}
/* 标签 chips 行：黑白过滤控件，激活反色（白底黑字） */
.tag-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding: 10px 12px 0;
}
.chip {
  font-size: 11px;
  line-height: 1;
  padding: 5px 10px;
  border-radius: 999px;
  background: transparent;
  color: #d4d4d8;
  border: 1px solid rgba(255, 255, 255, 0.25);
  cursor: pointer;
  font-family: inherit;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.chip:hover {
  border-color: rgba(255, 255, 255, 0.55);
}
.chip.active {
  background: #ffffff;
  color: #09090b;
  border-color: #ffffff;
  font-weight: 600;
}
/* 顶部小字：语义边更新时间 */
.semantic-stamp {
  padding: 6px 12px 2px;
  text-align: right;
  font-size: 11px;
  color: #71717a;
}
/* 边组：常态发丝隐现（透明度走属性绑定），hover 整条边时浮现关联签 */
.link-line {
  transition: stroke-opacity 0.18s ease;
}
/* 透明宽线做 hover 热区（不占视觉） */
.link-hit {
  stroke: transparent;
  stroke-width: 4;
  fill: none;
  pointer-events: stroke;
}
/* 边悬浮签：深描边垫底保证穿过发丝线可读 */
.link-tag {
  font-size: 11px;
  fill: #d4d4d8;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.18s ease;
  paint-order: stroke;
  stroke: rgba(0, 0, 0, 0.9);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.graph-link:hover .link-tag {
  opacity: 1;
}
/* 节点错峰淡入（to 缺省=回到自然值，结束后 dim 等类仍可生效） */
.entry-node {
  cursor: pointer;
  animation: node-in 0.45s ease both;
}
@keyframes node-in {
  from { opacity: 0; }
}
/* 条目点：浅灰微光（半径随度数由绑定决定） */
.entry-dot {
  fill: #d4d4d8;
  filter: drop-shadow(0 0 3px rgba(255, 255, 255, 0.3));
}
.entry-node.dim {
  opacity: 0.15;
}
/* hover：圆点放大 + 整组提亮 */
.entry-node:hover {
  filter: brightness(1.6);
}
.entry-node:hover circle:first-child {
  transform: scale(1.6);
  transform-box: fill-box;
  transform-origin: center;
}
/* 条目标题：悬浮圆点才浮现；深描边垫底保证细线穿过可读 */
.entry-label {
  font-size: 11px;
  fill: #d4d4d8;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.18s ease;
  paint-order: stroke;
  stroke: rgba(0, 0, 0, 0.9);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.entry-node:hover .entry-label {
  opacity: 1;
}
/* 节点悬浮标签行：比标题淡一级 */
.node-tags-line {
  font-size: 10px;
  fill: #a1a1aa;
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.18s ease;
  paint-order: stroke;
  stroke: rgba(0, 0, 0, 0.9);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.entry-node:hover .node-tags-line {
  opacity: 1;
}
/* 尊重系统「减弱动态效果」设置 */
@media (prefers-reduced-motion: reduce) {
  .entry-node {
    animation: none;
  }
  .link-line,
  .link-tag,
  .entry-label,
  .node-tags-line {
    transition: none;
  }
}
/* ====== 列表视图 ====== */
.entry-list {
  max-height: 420px;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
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
