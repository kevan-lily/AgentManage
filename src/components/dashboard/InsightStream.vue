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
    <!-- 知识图谱视图：深色宇宙画布 + 发光节点（Obsidian graph view 范式） -->
    <div v-else-if="viewMode === 'graph'" class="graph-wrap">
      <div class="graph-canvas">
        <svg class="brain-graph" viewBox="0 0 900 480" preserveAspectRatio="xMidYMid meet">
          <defs>
            <!-- 中心呼吸光晕 -->
            <radialGradient id="coreGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stop-color="#a78bfa" stop-opacity="0.5" />
              <stop offset="55%" stop-color="#8b5cf6" stop-opacity="0.16" />
              <stop offset="100%" stop-color="#8b5cf6" stop-opacity="0" />
            </radialGradient>
            <!-- 中心球体：左上光源的径向渐变（立体感核心） -->
            <radialGradient id="coreBall" cx="38%" cy="30%" r="80%">
              <stop offset="0%" stop-color="#c4b5fd" />
              <stop offset="45%" stop-color="#8b5cf6" />
              <stop offset="100%" stop-color="#3b1583" />
            </radialGradient>
          </defs>
          <!-- 星点装饰：固定坐标，避开中心区 -->
          <g class="star-field">
            <circle v-for="(s, si) in STARS" :key="si" :cx="s[0]" :cy="s[1]" :r="s[2]" fill="#cbd5e1" :fill-opacity="s[3]" />
          </g>
          <!-- 轨道装饰：极淡虚线同心圆 -->
          <g class="orbit-rings">
            <circle cx="450" cy="240" r="105" />
            <circle cx="450" cy="240" r="172" />
            <circle cx="450" cy="240" r="236" />
          </g>
          <!-- 连线层：发丝细线（主干 0.9 / 枝干 0.55），簇色低透明 -->
          <g class="link-layer">
            <path
              v-for="l in graphLayout.links"
              :key="l.id"
              :d="l.d"
              fill="none"
              :stroke="l.color"
              :stroke-width="l.major ? 0.9 : 0.55"
              :stroke-opacity="linkOpacity(l)"
              stroke-linecap="round"
            />
          </g>
          <!-- 中心大脑：呼吸光晕 + 双层反向慢转虚线环 + 渐变球体 + 左上高光 -->
          <g class="center-node">
            <circle class="core-glow" cx="450" cy="240" r="78" fill="url(#coreGlow)" />
            <circle class="core-ring" cx="450" cy="240" r="52" fill="none" stroke="#7c6cf0" stroke-width="1" stroke-dasharray="3 9" />
            <circle class="core-ring2" cx="450" cy="240" r="62" fill="none" stroke="#8b5cf6" stroke-width="0.8" stroke-dasharray="1 7" />
            <circle class="core-ball" cx="450" cy="240" r="30" fill="url(#coreBall)" />
            <ellipse cx="440" cy="229" rx="11" ry="6.5" fill="#ffffff" fill-opacity="0.32" />
            <text x="450" y="318" text-anchor="middle" class="center-count">{{ filteredEntries.length }} 条片段</text>
          </g>
          <!-- 标签节点：深色玻璃胶囊（白 7% 填充 + 簇色描边 + 亮字） -->
          <g
            v-for="(t, ti) in graphLayout.tagNodes"
            :key="t.id"
            class="tag-node"
            :class="{ dim: hoverId && hoverId !== t.id && !isRelated(t.id) }"
            :style="{ animationDelay: ti * 60 + 'ms' }"
            @click="toggleTagFilter(t.tag)"
            @mouseenter="hoverId = t.id"
            @mouseleave="hoverId = null"
          >
            <rect
              :x="t.x - t.w / 2" :y="t.y - 14" :width="t.w" height="28" rx="14"
              fill="rgba(255,255,255,0.07)"
              :stroke="t.color" stroke-width="1"
            />
            <text :x="t.x" :y="t.y + 4.5" text-anchor="middle" class="tag-label" :fill="t.textColor">
              {{ t.label }} · {{ t.count }}
            </text>
          </g>
          <!-- 条目节点：发光图钉圆点 + 亮灰标题（深描边垫底） -->
          <g
            v-for="(n, ni) in graphLayout.entryNodes"
            :key="n.id"
            class="entry-node"
            :class="{ dim: hoverId && hoverId !== n.id && !isRelated(n.id) }"
            :style="{ animationDelay: 200 + ni * 35 + 'ms' }"
            @click="openView(n.entry)"
            @mouseenter="hoverId = n.id"
            @mouseleave="hoverId = null"
          >
            <circle :cx="n.x" :cy="n.y" r="4" :fill="n.color" :style="{ filter: `drop-shadow(0 0 5px ${n.color})` }" />
            <circle :cx="n.x" :cy="n.y" r="12" fill="transparent" />
            <text
              :x="n.tx" :y="n.ty + 4"
              :text-anchor="n.anchor"
              class="entry-label"
            >{{ n.short }}</text>
          </g>
        </svg>
      </div>
      <div class="graph-hint">点击条目看原文 · 点击标签过滤 · 悬浮高亮关联</div>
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
function toggleTagFilter(tag) {
  if (tag === '未分类') return
  activeTag.value = activeTag.value === tag ? null : tag
}
function clearTagFilter() {
  activeTag.value = null
}
// 加载（供父组件自动刷新调用；失败置错误态不炸页）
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
// ====== 知识图谱布局计算 ======
// 簇色板（深底发光范式）：line=连线/描边/圆点色，text=胶囊亮字色（300 色阶保证深底可读）
const PALETTES = [
  { line: '#60a5fa', text: '#93c5fd' },
  { line: '#a78bfa', text: '#c4b5fd' },
  { line: '#2dd4bf', text: '#5eead4' },
  { line: '#fbbf24', text: '#fcd34d' },
  { line: '#f472b6', text: '#f9a8d4' },
  { line: '#34d399', text: '#6ee7b7' },
  { line: '#fb923c', text: '#fdba74' },
  { line: '#22d3ee', text: '#67e8f9' },
]
// 星点装饰（固定伪随机坐标 [x, y, r, opacity]，避开中心 250 半径区）
const STARS = [
  [80, 60, 1.2, 0.5], [210, 120, 0.8, 0.35], [340, 55, 1, 0.4], [560, 70, 1.3, 0.5],
  [700, 130, 0.9, 0.3], [820, 70, 1.1, 0.45], [860, 200, 0.8, 0.3], [120, 320, 1, 0.35],
  [60, 430, 1.2, 0.4], [250, 440, 0.8, 0.3], [450, 455, 1, 0.35], [640, 430, 1.2, 0.45],
  [790, 400, 0.9, 0.3], [855, 340, 1, 0.4], [520, 30, 0.7, 0.3], [170, 30, 0.9, 0.35],
]
// 悬浮节点 id（高亮自身连线与相邻节点，其余淡出）
const hoverId = ref(null)
// 布局：中心(450,240) → 标签胶囊(R1=140 圆周均分) → 条目(R2=80 扇形朝外)
// 条目只挂主标签（第一个标签；多标签的其余标签在详情里可见），无标签归入「未分类」伪簇
const graphLayout = computed(() => {
  const entries = filteredEntries.value
  const clusters = new Map()
  const untagged = []
  for (const e of entries) {
    const tags = e.tags || []
    if (tags.length > 0) {
      const t = tags[0]
      if (!clusters.has(t)) clusters.set(t, [])
      clusters.get(t).push(e)
    } else {
      untagged.push(e)
    }
  }
  const tagNames = [...clusters.keys()]
  if (untagged.length > 0) tagNames.push('未分类')
  const CX = 450
  const CY = 240
  const R1 = 140
  const R2 = 80
  const tagNodes = []
  const entryNodes = []
  const links = []
  const related = new Map()
  // 二次贝塞尔连线：中点沿法线偏移（统一顺时针弯），曲线比直线柔和有机
  const curve = (x1, y1, x2, y2, color, highlightId, major) => {
    const mx = (x1 + x2) / 2
    const my = (y1 + y2) / 2
    const dx = x2 - x1
    const dy = y2 - y1
    const len = Math.hypot(dx, dy) || 1
    const bend = major ? 30 : 16
    const cx2 = mx + (-dy / len) * bend
    const cy2 = my + (dx / len) * bend
    links.push({
      id: `${x1},${y1}-${x2},${y2}`,
      d: `M ${x1} ${y1} Q ${cx2} ${cy2} ${x2} ${y2}`,
      color,
      highlightId,
      major,
    })
  }
  const relate = (a, b) => {
    if (!related.has(a)) related.set(a, new Set())
    if (!related.has(b)) related.set(b, new Set())
    related.get(a).add(b)
    related.get(b).add(a)
  }
  tagNames.forEach((tag, i) => {
    const isPseudo = tag === '未分类'
    const pal = isPseudo ? { line: '#64748b', text: '#94a3b8' } : PALETTES[i % PALETTES.length]
    const items = isPseudo ? untagged : clusters.get(tag)
    const ang = -Math.PI / 2 + (2 * Math.PI * i) / tagNames.length
    const tx = CX + R1 * Math.cos(ang)
    const ty = CY + R1 * Math.sin(ang)
    // 胶囊宽：标签名 + 计数徽章的粗估（中文 13px/字，数字 8px/字 + 内边距）
    const w = tag.length * 13 + String(items.length).length * 9 + 30
    tagNodes.push({ id: `tag:${tag}`, tag, label: tag, x: tx, y: ty, w, color: pal.line, textColor: pal.text, count: items.length })
    curve(CX, CY, tx, ty, pal.line, `tag:${tag}`, true)
    relate(`tag:${tag}`, 'center')
    // 条目在标签外侧扇形分布（朝远离中心方向），间隔自适应数量
    const step = Math.min(0.55, Math.PI / 2.2 / Math.max(items.length - 1, 1))
    items.forEach((e, j) => {
      const a2 = ang + Math.PI + (j - (items.length - 1) / 2) * step
      const ex = tx + R2 * Math.cos(a2)
      const ey = ty + R2 * Math.sin(a2)
      const title = e.title || '（无标题）'
      const eid = e.id || `e:${i}:${j}`
      // 文本放圆点朝外一侧，按位置决定对齐方向
      const anchor = Math.cos(a2) >= 0 ? 'start' : 'end'
      const txOff = Math.cos(a2) >= 0 ? 10 : -10
      entryNodes.push({
        id: eid,
        x: ex,
        y: ey,
        tx: ex + txOff,
        ty: ey,
        anchor,
        color: pal.line,
        short: title.length > 14 ? title.slice(0, 13) + '…' : title,
        entry: e,
      })
      curve(tx, ty, ex, ey, pal.line, eid, false)
      relate(eid, `tag:${tag}`)
    })
  })
  return { tagNodes, entryNodes, links, related }
})
// 连线透明度：常态主干 0.42/枝干 0.30；悬浮时相关连线点亮、无关连线淡出
function linkOpacity(l) {
  if (!hoverId.value) return l.major ? 0.42 : 0.3
  return l.highlightId === hoverId.value || isRelated(l.highlightId) ? 0.95 : 0.07
}
// 悬浮关联判定：hover 节点与其相邻节点保持高亮，其余淡出
function isRelated(nodeId) {
  return !!graphLayout.value.related.get(hoverId.value)?.has(nodeId)
}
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
/* 深色宇宙画布：嵌在浅色卡片里的可视化面板（对比出立体感） */
.graph-canvas {
  border-radius: 12px;
  overflow: hidden;
  background:
    radial-gradient(ellipse at 50% 42%, rgba(124, 108, 240, 0.16), transparent 62%),
    linear-gradient(160deg, #10132b 0%, #181b3a 55%, #131035 100%);
}
.brain-graph {
  width: 100%;
  height: auto;
  display: block;
  user-select: none;
}
/* 背景轨道装饰：极淡虚线同心圆 */
.orbit-rings circle {
  fill: none;
  stroke: rgba(148, 163, 184, 0.14);
  stroke-width: 0.8;
  stroke-dasharray: 2 8;
}
.center-node {
  cursor: default;
}
/* 球体发光（立体感主要来源之一） */
.core-ball {
  filter: drop-shadow(0 0 14px rgba(139, 92, 246, 0.55));
}
/* 中心呼吸光晕 + 双层反向慢转虚线环 */
.core-glow {
  animation: breathe 4.5s ease-in-out infinite;
  transform-box: fill-box;
  transform-origin: center;
}
.core-ring {
  animation: spin 36s linear infinite;
  transform-box: fill-box;
  transform-origin: center;
  opacity: 0.8;
}
.core-ring2 {
  animation: spin-rev 24s linear infinite;
  transform-box: fill-box;
  transform-origin: center;
  opacity: 0.5;
}
@keyframes breathe {
  0%, 100% { transform: scale(1); opacity: 0.8; }
  50% { transform: scale(1.1); opacity: 1; }
}
@keyframes spin {
  to { transform: rotate(360deg); }
}
@keyframes spin-rev {
  to { transform: rotate(-360deg); }
}
.center-count {
  font-size: 12px;
  fill: #a5b4fc;
  font-weight: 600;
  letter-spacing: 1px;
}
/* 节点错峰淡入（to 缺省=回到自然值，结束后 dim 等类仍可生效） */
.tag-node,
.entry-node {
  cursor: pointer;
  animation: node-in 0.45s ease both;
}
@keyframes node-in {
  from { opacity: 0; }
}
/* 深色玻璃胶囊：hover 提高填充亮度 */
.tag-node:hover rect {
  fill: rgba(255, 255, 255, 0.14);
}
.tag-node.dim {
  opacity: 0.22;
}
/* 胶囊亮字色由模板按簇绑定（fill 属性），CSS 不再覆盖 */
.tag-label {
  font-size: 12px;
  font-weight: 600;
  pointer-events: none;
  letter-spacing: 0.3px;
}
.entry-node.dim {
  opacity: 0.18;
}
/* hover：圆点放大 + 整组提亮（圆点自身发光由内联 drop-shadow 承担） */
.entry-node:hover {
  filter: brightness(1.5);
}
.entry-node:hover circle:first-child {
  transform: scale(1.6);
  transform-box: fill-box;
  transform-origin: center;
}
/* 条目亮灰文字 + 深色描边垫底：细线穿过仍可读 */
.entry-label {
  font-size: 11px;
  fill: #94a3b8;
  pointer-events: none;
  paint-order: stroke;
  stroke: rgba(2, 6, 23, 0.85);
  stroke-width: 3px;
  stroke-linejoin: round;
}
/* 尊重系统「减弱动态效果」设置 */
@media (prefers-reduced-motion: reduce) {
  .core-glow,
  .core-ring,
  .core-ring2,
  .tag-node,
  .entry-node {
    animation: none;
  }
}
.graph-hint {
  text-align: center;
  font-size: 11px;
  color: #94a3b8;
  padding: 6px 0 4px;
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
