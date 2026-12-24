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
    <!-- 知识图谱视图：时间主轴 + 上下枝干（思维导图式，黑白范式：默认低对比，hover 提亮） -->
    <div v-else-if="viewMode === 'graph'" ref="graphWrapRef" class="graph-wrap">
      <div class="graph-canvas" :class="{ focusing: activeId }">
        <!-- 标签 chips 行：按使用频次倒序，默认只显示前 12（防长尾标签堆积），「更多」展开全量、可收起；点击硬过滤（只裁剪展示，不影响布局） -->
        <div class="tag-chips">
          <button
            v-for="c in visibleTagChips"
            :key="c"
            class="chip"
            :class="{ active: c === activeTag }"
            @click="toggleTagFilter(c)"
          >{{ c }}</button>
          <button
            v-if="hiddenTagCount > 0 || showAllTags"
            class="chip chip-toggle"
            @click="showAllTags = !showAllTags"
          >{{ showAllTags ? '收起 ▴' : '+' + hiddenTagCount + ' 更多 ▾' }}</button>
        </div>
        <!-- 顶部小字：语义边更新时间（服务未生成时整行不渲染） -->
        <div class="semantic-stamp" v-if="semanticUpdatedAt">语义边更新于 {{ semanticUpdatedAt }}</div>
        <!-- 近一月窗口空态：全量有数据但窗口内无片段（时间线只看近一月，列表视图可回看全部） -->
        <div v-if="windowedEntries.length === 0" class="empty-hint">近 30 天内暂无片段（时间线只展示近一月，列表视图可查看全部）</div>
        <svg v-else class="brain-graph" :viewBox="`0 0 ${canvasWidth} 380`" preserveAspectRatio="xMidYMid meet" @click="onCanvasClick">
          <!-- 星点装饰：固定坐标按画布宽度比例横向铺展 -->
          <g class="star-field">
            <circle v-for="(s, si) in STARS" :key="si" :cx="s[0] * widthScale" :cy="s[1]" :r="s[2]" class="star-dot" :fill-opacity="s[3] * 0.6" />
          </g>
          <!-- 时间主轴：横向单色细线，左旧右新；刻度 HH:mm 置于轴下方（描边垫底防枝干穿字） -->
          <line class="trunk-line" :x1="trunk.x1" :y1="trunk.y" :x2="trunk.x2" :y2="trunk.y" />
          <!-- 跨天分隔：相邻簇跨本地日期时画淡虚线，线右上方标注后簇进入的日期（几何全部来自布局输出） -->
          <g v-for="(s, si) in daySplits" :key="'ds' + si" class="day-split">
            <line :x1="s.x" y1="45" :x2="s.x" y2="215" />
            <text class="day-split-label" :x="s.x + 6" y="38">{{ s.label }}</text>
          </g>
          <g v-for="(t, ti) in ticks" :key="'tk' + ti" class="tick">
            <line :x1="t.x" :y1="trunk.y - 3" :x2="t.x" :y2="trunk.y + 3" />
            <text class="tick-label" :x="t.x" :y="trunk.y + 18" text-anchor="middle">{{ t.label }}</text>
          </g>
          <!-- 语义边层：虚线弧常态可见（透明度克制），悬停端点提亮并显示 reason 边签（多条错行防叠印） -->
          <g
            v-for="l in renderedSemanticLinks"
            :key="l.key"
            class="semantic-link"
            :class="{ hot: isEdgeHot(l) }"
          >
            <path
              class="link-line"
              :d="l.d"
              stroke-width="0.6"
              stroke-dasharray="3 3"
              :stroke-opacity="linkOpacity(l)"
              fill="none"
            />
            <text :x="l.mx" :y="signY(l)" text-anchor="middle" class="link-tag">{{ l.sign }}</text>
          </g>
          <!-- 词面边层：仅悬停节点时浮现其关联边（细实线），移出即隐；不挂边签防海量签炸版面 -->
          <line
            v-for="l in hoveredLexicalLinks"
            :key="'lx' + l.key"
            class="hover-lexical"
            :x1="l.x1" :y1="l.y1" :x2="l.x2" :y2="l.y2"
          />
          <!-- 节点层：主轴圆点 + 枝干 + 枝干末端内容行（标题/标签叶）；点击弹原文，悬停提亮枝干与关联边 -->
          <g
            v-for="(n, ni) in renderedNodes"
            :key="n.id"
            class="entry-node"
            :class="{ dim: activeId && activeId !== n.id && !isRelated(n.id), rel: activeId && activeId !== n.id && isRelated(n.id), pinned: pinnedId === n.id }"
            :style="{ animationDelay: ni * 35 + 'ms' }"
            tabindex="0"
            role="button"
            :aria-label="n.titleText"
            @click.stop="togglePin(n.id)"
            @mouseenter="onNodeEnter(n.id)"
            @mouseleave="onNodeLeave"
            @focus="onNodeFocus(n.id)"
            @blur="onNodeBlur"
            @keydown.enter.prevent="openView(n.entry)"
            @keydown.space.prevent="togglePin(n.id)"
            @keydown.esc.prevent="clearPin"
          >
            <!-- 波纹扩散：悬停/聚焦时从圆点向外扩散两圈同心涟漪（纯装饰，pointer-events:none） -->
            <circle class="node-ripple ripple-a" :cx="n.dotX" :cy="n.trunkY" :r="n.dotR" />
            <circle class="node-ripple ripple-b" :cx="n.dotX" :cy="n.trunkY" :r="n.dotR" />
            <!-- 主轴圆点 + 透明热区：dot 在簇内横向错开（每条成员的圆点独立可见） -->
            <circle :cx="n.dotX" :cy="n.trunkY" :r="n.dotR" class="entry-dot" />
            <circle :cx="n.dotX" :cy="n.trunkY" :r="n.dotR + 6" fill="transparent" />
            <!-- 枝干热区：透明宽线 + 末端透明圆（每条成员的枝干走廊独立可命中，同簇不再只有最顶层可点） -->
            <line
              class="branch-hit"
              :x1="n.dotX" :y1="n.trunkY"
              :x2="n.branchEnd.x" :y2="n.branchEnd.y"
            />
            <circle class="branch-end-hit" :cx="n.branchEnd.x" :cy="n.branchEnd.y" r="7" />
            <!-- 枝干：发丝级细线，亮度随层级递减（tier 档位内联绑定） -->
            <line
              class="branch-line"
              :x1="n.dotX" :y1="n.trunkY"
              :x2="n.branchEnd.x" :y2="n.branchEnd.y"
              :stroke-opacity="branchOpacity(n.tier)"
            />
            <!-- 标题：布局产出锚点/基线/方向，组件按可用宽截断 -->
            <text :x="n.title.x" :y="n.title.y" :text-anchor="n.title.anchor" class="entry-label">{{ n.titleText }}</text>
            <!-- 标签叶：枝干末端内容行内的短文本；点击 = 同 chips 的标签过滤（与列表行为对齐） -->
            <g v-for="(t, ti) in n.tags" :key="'lf' + ti" class="leaf leaf-click" @click.stop="toggleTagFilter(t.text)">
              <circle class="leaf-dot" :cx="t.x + (t.anchor === 'start' ? -3.5 : 3.5)" :cy="t.y - 3" r="1.5" />
              <text class="leaf-text" :x="t.x" :y="t.y" :text-anchor="t.anchor">{{ t.shown }}</text>
            </g>
          </g>
        </svg>
        <!-- 预览卡：常驻 DOM，靠 show 类淡入淡出（避免每次重建重播动画）；
             切换节点时卡位置平滑滑过去、内容单独淡入；单击固定后移出不消失，
             点空白/取消固定关闭；指针移入卡片暂停关闭 -->
        <div
          class="preview-card"
          :class="{ pinned: isPinned, show: !!activeEntry }"
          :style="previewPos"
          @mouseenter="onPreviewEnter"
          @mouseleave="onPreviewLeave"
        >
          <template v-if="activeEntry">
            <div class="preview-inner" :key="activeId">
              <div class="preview-head">
                <div class="preview-title">{{ activeEntry.title || '（无标题）' }}</div>
                <span class="preview-pin" v-if="isPinned">已固定</span>
              </div>
              <div class="preview-meta">{{ (activeEntry.tags || []).join(' · ') }} · {{ formatTime(activeEntry.updatedAt) }}</div>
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
import { computed, onMounted, onUnmounted, ref, watch, watchEffect } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Connection, Menu } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { buildEdges } from '../../utils/graphEdges.js'
import { timelineLayout, truncateToWidth } from '../../utils/timelineLayout.js'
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
// ====== 时间主轴图谱（思维导图式：主轴 + 上下枝干 + 标签叶）======
// 黑白范式：默认低对比，hover 节点提亮其枝干与关联边，其余变淡
// 星点装饰（固定伪随机坐标 [x, y, r, opacity]，适配 520×380 画布）
const STARS = [
  [46, 47, 1.2, 0.5], [121, 95, 0.8, 0.35], [197, 43, 1, 0.4], [324, 55, 1.3, 0.5],
  [405, 103, 0.9, 0.3], [474, 55, 1.1, 0.45], [497, 158, 0.8, 0.3], [69, 253, 1, 0.35],
  [35, 340, 1.2, 0.4], [145, 348, 0.8, 0.3], [260, 361, 1, 0.35], [370, 340, 1.2, 0.45],
  [457, 317, 0.9, 0.3], [495, 270, 1, 0.4], [301, 24, 0.7, 0.3], [98, 24, 0.9, 0.35],
]
// 语义边（无词面权重）的常态透明度基准
const SEMANTIC_BASE_OPACITY = 0.2
// 主轴节点统一半径（时间轴形态节点等权，不再随度数缩放）
const NODE_R = 3.5
// 画布参数：与 timelineLayout 默认一致（高 380，主轴 y=190，聚簇阈值 30，层距 30，叶距 12）；
// 宽度来自 ResizeObserver 实测（响应式画布：独占整行后节点横向铺开，不再随卡片宽等比放大）
// 实测画布宽度（初始 520 与 timelineLayout 默认一致；下限 320 防可用宽为负：40+40 边距 + minTextPx 22 保底）
const canvasWidth = ref(520)
const tlOpts = computed(() => ({
  width: canvasWidth.value,
  leftMargin: 40, rightMargin: 40, trunkY: 190, clusterGap: 30, laneSpacing: 30, leafSpacing: 12,
}))
// 星点 x 铺展系数：STARS 固定坐标适配旧 520 宽，画布变宽后按比例铺满新画布
const widthScale = computed(() => canvasWidth.value / 520)
// 模板 ref：图谱视图容器（v-else-if 内，随视图切换挂载/卸载）
const graphWrapRef = ref(null)
let resizeObserver = null
// 容器实测宽度驱动布局：ref 挂载时新建 observer，卸载时断开（切回图谱视图自动重绑）
watch(graphWrapRef, (el) => {
  if (resizeObserver) { resizeObserver.disconnect(); resizeObserver = null }
  if (el) {
    resizeObserver = new ResizeObserver((entries) => {
      for (const entry of entries) {
        // 同值短路：viewBox 宽度不变时不再赋值，减少回环通知
        const w = Math.max(320, Math.round(entry.contentRect.width))
        if (w !== canvasWidth.value) canvasWidth.value = w
      }
    })
    resizeObserver.observe(el)
  }
})
onUnmounted(() => {
  if (resizeObserver) resizeObserver.disconnect()
  // 卸载时清掉悬停/关闭定时器，防组件销毁后仍写 ref
  clearTimeout(hoverTimer)
  clearTimeout(closeTimer)
})
// 悬浮节点 id（首次进入延迟生效：70ms 内扫过不弹卡，防密集节点误触闪烁）
const hoverId = ref(null)
// 单击固定的节点 id（预览卡钉住不随鼠标移出消失；再次单击同一节点或点画布空白取消）
const pinnedId = ref(null)
// 生效焦点 = 悬停优先，鼠标移开后回落到固定节点（所有高亮/预览计算统一读它）
const activeId = computed(() => hoverId.value ?? pinnedId.value)
const HOVER_DELAY = 70
// 移出后的关闭延迟：留出鼠标从节点滑进预览卡的时间，卡内按钮可点
const CLOSE_DELAY = 180
let hoverTimer = null
let closeTimer = null
function onNodeEnter(id) {
  clearTimeout(hoverTimer)
  clearTimeout(closeTimer)
  // 已经在图谱里浏览：直接跟随到新节点，切换零延迟（卡片位置与内容由 CSS 平滑过渡）
  if (hoverId.value || pinnedId.value) {
    hoverId.value = id
    return
  }
  hoverTimer = setTimeout(() => { hoverId.value = id }, HOVER_DELAY)
}
function onNodeLeave() {
  clearTimeout(hoverTimer)
  clearTimeout(closeTimer)
  closeTimer = setTimeout(() => {
    if (!pinnedId.value) hoverId.value = null
  }, CLOSE_DELAY)
}
// 键盘聚焦：不做延迟，聚焦即呈现（Tab 浏览要即时反馈）
function onNodeFocus(id) {
  clearTimeout(hoverTimer)
  clearTimeout(closeTimer)
  hoverId.value = id
}
function onNodeBlur() {
  clearTimeout(closeTimer)
  if (!pinnedId.value) hoverId.value = null
}
// 单击节点：切换固定预览（固定立即生效，不等待悬停延迟）
function togglePin(id) {
  clearTimeout(hoverTimer)
  clearTimeout(closeTimer)
  pinnedId.value = pinnedId.value === id ? null : id
  hoverId.value = pinnedId.value ? null : id
}
// 取消固定（点画布空白 / 预览卡按钮 / Esc）
function clearPin() {
  clearTimeout(hoverTimer)
  clearTimeout(closeTimer)
  pinnedId.value = null
  hoverId.value = null
}
// 鼠标进入预览卡：取消待关闭（未固定时也能从容点击卡内按钮）
function onPreviewEnter() {
  clearTimeout(closeTimer)
}
function onPreviewLeave() {
  if (pinnedId.value) return
  clearTimeout(closeTimer)
  closeTimer = setTimeout(() => { hoverId.value = null }, CLOSE_DELAY)
}
// 预览卡：当前生效焦点对应条目（graph 视图内绝对定位浮层）
const activeEntry = computed(() => renderedNodes.value.find(n => n.id === activeId.value)?.entry ?? null)
// 当前预览是否为固定态（卡片加视觉标记）
const isPinned = computed(() => !!pinnedId.value && activeId.value === pinnedId.value)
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
// 点击画布空白：清除固定预览与标签过滤（节点/叶的点击已 stop，不会走到这里）
function onCanvasClick(e) {
  if (e.target.closest?.('.entry-node, .leaf, .preview-card')) return
  activeTag.value = null
  clearPin()
}
// 图数据。规格红线：边计算永远基于全量 insightEntries（buildEdges 不吃过滤子集，
// 防 DF 阈值随过滤漂移）；activeTag 只在 renderedNodes/renderedSemanticLinks 里裁剪展示。
// 词面边（buildEdges 本地计算）与语义边（store.graphEdgesFile，服务端 edge.list）
// 按片段对合并：同对并存 → both；仅词面 → lexical；仅语义 → semantic
const graphData = computed(() => {
  const entries = store.insightEntries
  const { edges } = buildEdges(entries)
  // 节点 = 近一月窗口内片段（buildEdges 上行仍吃全量）；无 id 条目给索引兜底 id
  // （与布局输入同规则、同源同序，保证仍可入图、可点击、可对齐布局；兜底 id 不参与边匹配）
  const nodes = windowedEntries.value.map((e, i) => ({ id: e.id || `e:${i}`, entry: e }))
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
  return { nodes, links: [...linkMap.values()] }
})
// 时间主轴布局（确定性纯函数）：近一月窗口内条目按 createdAt 落轴，近邻聚簇、簇内上下枝干
// 布局输入的兜底 id 规则与 graphData 一致（e:${i}，窗口内下标、同源同序），两条数据通道节点可互查
const layoutInput = computed(() => windowedEntries.value.map((e, i) => ({ ...e, id: e.id || `e:${i}` })))
const layout = computed(() => timelineLayout(layoutInput.value, tlOpts.value))
const trunk = computed(() => layout.value.trunk)
const ticks = computed(() => layout.value.ticks)
// 跨天分隔（几何来自布局输出）：相邻簇跨本地日期时画淡虚线 + MM-DD 小字
const daySplits = computed(() => layout.value.daySplits)
// 展示节点：activeTag 硬过滤只影响这里（位置来自全量布局，过滤后不漂移）
// 几何（dot 错开、斜向枝干、内容行锚点/可用宽）全部来自布局输出；组件只做截断与渲染
const renderedNodes = computed(() => {
  const posById = new Map(layout.value.nodes.map(n => [n.id, n]))
  const out = []
  for (const n of graphData.value.nodes) {
    const tags = n.entry.tags || []
    if (activeTag.value && !tags.includes(activeTag.value)) continue
    const pos = posById.get(n.id)
    if (!pos) continue
    out.push({
      id: n.id,
      clusterX: pos.clusterX,
      dotX: pos.dotX,
      trunkY: pos.trunkY,
      side: pos.side,
      tier: pos.tier,
      branchEnd: pos.branchEnd,
      // 标题与标签按布局可用宽截断（estimateTextWidth 口径与布局一致，渲染宽即预算宽）
      title: pos.title,
      titleText: truncateToWidth(n.entry.title || '（无标题）', pos.title.maxPx, 11),
      tags: pos.tags.map(t => ({ ...t, shown: truncateToWidth(t.text, t.maxPx, 10) })),
      dotR: NODE_R,
      entry: n.entry,
    })
  }
  return out
})
// 预览卡定位：水平锚枝干末端 x（右缘 72% 之外翻转到锚点左侧），垂直侧别翻转（up 枝干卡片放轴下、down 放轴上）
// 统一用 top 定位（down 用 translateY(-100%) 贴轴上），左右/上下切换时位置可连续过渡，卡不会跳
const previewPos = ref({})
watchEffect(() => {
  const n = renderedNodes.value.find(m => m.id === activeId.value)
  if (!n) return
  const flipX = n.branchEnd.x > canvasWidth.value * 0.72
  const dx = flipX ? 'calc(-100% - 10px)' : '10px'
  previewPos.value = n.side === 'up'
    // up 枝干占据轴上方：卡片放主轴下方（top 从 trunkY 往下）
    ? { left: n.branchEnd.x + 'px', top: n.trunkY + 14 + 'px', transform: `translateX(${dx})` }
    // down 枝干占据轴下方：卡片底边贴轴上（top 减 14，再整体上移自身高度）
    : { left: n.branchEnd.x + 'px', top: n.trunkY - 14 + 'px', transform: `translateY(-100%) translateX(${dx})` }
})
// 展示语义弧：两端节点都在展示集内才画（悬空边与标签裁剪在此完成），再算弧几何与边签
// 弧统一朝上弯（控制点在主轴上方）；端点取各成员 dot（簇内错开、互不相同，同簇弧不再退化）
// 常态克制可见，悬停端点提亮 0.7、无关 0.04
const renderedSemanticLinks = computed(() => {
  const posById = new Map(renderedNodes.value.map(n => [n.id, n]))
  const out = []
  for (const l of graphData.value.links) {
    if (l.kind === 'lexical') continue // 纯词面边仅悬停显示（hoveredLexicalLinks）；both 走语义弧通道
    const na = posById.get(l.a)
    const nb = posById.get(l.b)
    if (!na || !nb) continue
    const x1 = na.dotX
    const y1 = na.trunkY
    const x2 = nb.dotX
    const y2 = nb.trunkY
    const dist = Math.abs(x2 - x1)
    // 弧高：距离的 30%，钳在 [24, 46]（同簇短弧也抬离主轴）
    const cy = y1 - Math.max(24, Math.min(46, dist * 0.3))
    const mx = (x1 + x2) / 2
    // Q 曲线 t=0.5 的 y = (y1 + 2*cy + y2) / 4；同轴 y1 === y2
    const my = (y1 + y2) / 4 + cy / 2
    // 常态透明度：纯语义取基准；both（带词面权重）在词面映射区间上再 +0.05
    const base = l.weight == null ? SEMANTIC_BASE_OPACITY : 0.12 + ((l.weight - 0.4) / 0.6) * 0.18 + 0.05
    out.push({
      key: `${l.a}|${l.b}`,
      a: l.a,
      b: l.b,
      d: `M ${x1} ${y1} Q ${mx} ${cy} ${x2} ${y2}`,
      mx,
      my: my - 8,
      baseOpacity: base,
      sign: edgeSign(l),
    })
  }
  return out
})
// 悬停词面边：hover 节点时才浮现其关联纯词面边（细实线连各自 dot，簇内端点互异不退化），
// 移出即隐；不挂边签（防海量签炸版面）
const hoveredLexicalLinks = computed(() => {
  const h = activeId.value
  if (!h) return []
  const posById = new Map(renderedNodes.value.map(n => [n.id, n]))
  const out = []
  for (const l of graphData.value.links) {
    if (l.kind !== 'lexical') continue
    if (l.a !== h && l.b !== h) continue
    const na = posById.get(l.a)
    const nb = posById.get(l.b)
    if (!na || !nb) continue
    out.push({ key: `${l.a}|${l.b}`, x1: na.dotX, y1: na.trunkY, x2: nb.dotX, y2: nb.trunkY })
  }
  return out
})
// 悬浮邻接表（nodeId → 相邻节点集合），供 dim 高亮判定（词面 + 语义全部边）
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
// 边透明度：常态克制隐现；悬浮节点时其直接连边点亮 0.7、无关边 0.04
function linkOpacity(l) {
  if (!activeId.value) return l.baseOpacity
  return l.a === activeId.value || l.b === activeId.value ? 0.7 : 0.04
}
// 边签显隐：悬停边端点节点时显示 reason 边签
function isEdgeHot(l) {
  return !!activeId.value && (l.a === activeId.value || l.b === activeId.value)
}
// 边签 y：常态挂弧顶点上方；悬停时同一节点的多条边签按序逐条错行 12px（防同点叠印）
function signY(l) {
  if (!activeId.value) return l.my
  const hot = renderedSemanticLinks.value.filter(x => isEdgeHot(x))
  const idx = hot.indexOf(l)
  return idx > 0 ? l.my + idx * 12 : l.my
}
// 悬浮关联判定：hover 节点与其相邻节点保持可见，其余淡出
function isRelated(nodeId) {
  return !!related.value.get(activeId.value)?.has(nodeId)
}
// 枝干亮度：层级越深越暗（0.5 起步，每层 -0.08，下限 0.15）
function branchOpacity(tier) {
  return Math.max(0.15, 0.5 - tier * 0.08)
}
// 标签 chips：全量片段标签聚合去重（数据源与过滤裁剪解耦，过滤不影响图计算）
// 标签频次统计（倒序排序依据）——边聚合边计数，避免二次遍历
const tagChips = computed(() => {
  const freq = new Map()
  for (const e of store.insightEntries) for (const t of e.tags || []) freq.set(t, (freq.get(t) || 0) + 1)
  return [...freq.keys()].sort((a, b) => {
    const d = (freq.get(b) || 0) - (freq.get(a) || 0)
    return d !== 0 ? d : a.localeCompare(b, 'zh')
  })
})

// 防堆积：默认只展示频次前 12 的标签（高频常用永远在前排），其余收进「更多」；展开后可收起
const TAG_VISIBLE_LIMIT = 12
const showAllTags = ref(false)
const visibleTagChips = computed(() => {
  const base = showAllTags.value ? tagChips.value : tagChips.value.slice(0, TAG_VISIBLE_LIMIT)
  // 被选中的过滤标签即使不在可见集里也强制显示（防收起后选中标签消失；过滤提示条仍在兜底）
  if (activeTag.value && !base.includes(activeTag.value)) base.push(activeTag.value)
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
  color: var(--am-text);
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
  color: var(--am-text-muted);
}
/* 关闭态恢复条：一行浅色细条，占位极小 */
.insight-hidden-bar {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 14px;
  border: 1px dashed var(--am-border);
  border-radius: 4px;
  background: var(--am-bg-soft);
}
.insight-hidden-bar .hidden-text {
  font-size: 12px;
  color: var(--am-text-muted);
}
.empty-hint {
  text-align: center;
  padding: 28px 0;
  color: var(--am-text-muted);
  font-size: 13px;
}
/* ====== 时间主轴图谱视图 ====== */
.graph-wrap {
  position: relative; /* 预览卡的绝对定位上下文 */
  padding: 4px 0 0;
}
/* 白底画布：与首页主题统一的浅色面板（黑白替换：底白、数据黑） */
.graph-canvas {
  border-radius: 12px;
  overflow: hidden;
  background:
    radial-gradient(ellipse at 50% 42%, rgba(0, 0, 0, 0.02), transparent 62%),
    linear-gradient(160deg, var(--am-bg-card) 0%, var(--am-bg-soft) 55%, var(--am-bg-hover) 100%);
}
.brain-graph {
  width: 100%;
  /* 高度固定 380px（与 viewBox 高一致，缩放恒 1:1）：断掉「宽度变化→SVG 高度变化→容器高度变化」的 ResizeObserver 回环 */
  height: 380px;
  display: block;
  user-select: none;
}
/* 星点整组压暗 */
.star-field {
  opacity: 0.6;
  transition: opacity 0.18s ease;
}
/* 悬停聚焦时装饰星点同步退后，不与数据争夺注意力 */
.graph-canvas.focusing .star-field {
  opacity: 0.15;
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
  color: var(--am-text);
  border: 1px solid var(--am-border-soft);
  cursor: pointer;
  font-family: inherit;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
/* 「更多/收起」按钮：虚线边框与数据 chips 区分（行为是切换视图而非过滤） */
.chip.chip-toggle {
  border-style: dashed;
  color: var(--am-text-secondary);
}
.chip:hover {
  border-color: var(--am-text-muted);
}
.chip.active {
  background: #09090b;
  color: #ffffff;
  border-color: #09090b;
  font-weight: 600;
}
/* 顶部小字：语义边更新时间 */
.semantic-stamp {
  padding: 6px 12px 2px;
  text-align: right;
  font-size: 11px;
  color: var(--am-text-secondary);
}
/* 时间主轴：单色细线横向贯穿 */
/* 跨天分隔：淡虚线只做「跨天了」的边界提示（mockup 同款视觉），标签描边垫底防枝干穿字 */
.day-split line {
  stroke: var(--am-border);
  stroke-dasharray: 4 4;
  pointer-events: none;
}
.day-split-label {
  font-size: 10px;
  fill: var(--am-text-secondary);
  pointer-events: none;
  paint-order: stroke;
  /* 垫底描边随主题反转：白天白垫底、夜间深垫底，保证细线穿字可读 */
  stroke: var(--am-mask);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.trunk-line {
  stroke: var(--am-text-muted);
  stroke-width: 1;
  pointer-events: none;
}
/* 时间刻度：小竖线 + HH:mm 淡字，置于主轴下方 */
.tick line {
  stroke: var(--am-border);
  stroke-width: 1;
  pointer-events: none;
}
.tick-label {
  font-size: 10px;
  fill: var(--am-text-muted);
  pointer-events: none;
  /* 描边垫底：刻度落在下侧枝干走廊内，防细线穿字（同 entry-label 处理） */
  paint-order: stroke;
  stroke: var(--am-mask);
  stroke-width: 3px;
  stroke-linejoin: round;
}
/* 语义弧：虚线二次贝塞尔，透明度走属性绑定（常态克制） */
/* 星点装饰：主色小点，夜间自动变亮 */
.star-dot {
  fill: var(--am-text);
}
.semantic-link .link-line {
  stroke: var(--am-text);
  transition: stroke-opacity 0.18s ease;
}
/* 语义弧悬浮签：悬停端点节点时浮现；深描边垫底保证穿过发丝线可读 */
.link-tag {
  font-size: 11px;
  fill: var(--am-text);
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.18s ease;
  paint-order: stroke;
  stroke: var(--am-mask);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.semantic-link.hot .link-tag {
  opacity: 1;
}
/* 悬停词面边：细实线浮现（仅 hover 节点期间存在；亮度对齐语义弧悬停档 0.7） */
/* hover 词面边：细实线浮现（仅 hover 节点期间存在，黑白范式主色，夜间自动反转） */
.hover-lexical {
  stroke: var(--am-text);
  stroke-width: 0.6;
  stroke-opacity: 0.7;
  pointer-events: none;
}
/* 悬停聚焦：无关节点深度渐隐至 0.06（保留一丝存在感），目标与关联保持清晰，聚光灯式对比 */
.entry-dot {
  fill: var(--am-text);
}
.entry-node {
  cursor: pointer;
  transition: opacity 0.18s ease;
  animation: node-in 0.45s ease both;
  outline: none;
}
/* 键盘聚焦：去掉浏览器默认矩形框，用圆点外环表达（Tab 可达 + 方向键前移后移由浏览器自带） */
.entry-node:focus-visible .entry-dot {
  stroke: var(--am-text);
  stroke-width: 1.2px;
  paint-order: stroke;
}
/* 固定预览的节点：圆点实心加重 + 细环，提示预览已钉住 */
.entry-node.pinned .entry-dot {
  /* 钉住强调走主色，夜间自动反转 */
  fill: var(--am-text);
  stroke: var(--am-text);
  stroke-width: 1.2px;
  paint-order: stroke;
}
@keyframes node-in {
  from { opacity: 0; }
}
.entry-node.dim {
  opacity: 0.06;
}
/* 关联节点：文字提到近实色，与目标同处「清晰层」，和隐没的无关层形成两级分组 */
.entry-node.rel .entry-label {
  opacity: 0.9;
}
.entry-node.rel .leaf-text {
  opacity: 1;
}
/* hover：圆点明显放大定位（不变色不加装饰），带过渡避免瞬跳 */
.entry-node .entry-dot {
  transform-box: fill-box;
  transform-origin: center;
  transition: transform 0.18s cubic-bezier(0.22, 0.61, 0.36, 1);
}
.entry-node:hover .entry-dot {
  transform: scale(1.9);
}
/* 波纹扩散：悬停/键盘聚焦时两圈同心涟漪从圆点向外扩散（周期 1.5s，第二圈错开半拍），
   细线低对比，只做「焦点在这」的呼吸感，不抢内容 */
.node-ripple {
  fill: none;
  stroke: var(--am-text-secondary);
  stroke-width: 0.8;
  opacity: 0;
  pointer-events: none;
  transform-box: fill-box;
  transform-origin: center;
}
.entry-node:hover .node-ripple,
.entry-node:focus-visible .node-ripple,
.entry-node.pinned .node-ripple {
  animation: ripple-out 1.4s cubic-bezier(0.22, 0.61, 0.36, 1) infinite;
}
.entry-node:hover .ripple-b,
.entry-node:focus-visible .ripple-b,
.entry-node.pinned .ripple-b {
  animation-delay: 0.7s;
}
@keyframes ripple-out {
  0% {
    opacity: 0.55;
    transform: scale(1);
  }
  65% {
    opacity: 0.14;
  }
  100% {
    opacity: 0;
    transform: scale(7);
  }
}
/* 枝干热区：透明宽线 + 末端透明圆（每条成员的枝干走廊独立可命中，视觉零存在） */
.branch-hit {
  stroke: transparent;
  stroke-width: 7;
  fill: none;
  pointer-events: stroke;
}
.branch-end-hit {
  fill: transparent;
  pointer-events: all;
}
/* 枝干：发丝级细线，亮度随层级递减（stroke-opacity 按 tier 内联绑定） */
.branch-line {
  stroke: var(--am-text);
  stroke-width: 0.7;
  pointer-events: none;
  transition: stroke-opacity 0.18s ease;
}
/* 条目标题：贴近枝干末端，默认低对比，悬停提亮；深描边垫底保证细线穿过可读 */
.entry-label {
  font-size: 11px;
  fill: var(--am-text);
  pointer-events: none;
  opacity: 0.5;
  transition: opacity 0.18s ease;
  paint-order: stroke;
  stroke: var(--am-mask);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.entry-node:hover .entry-label {
  opacity: 1;
  fill: var(--am-text);
}
/* 标签叶：枝干末端外延的小圆点 + 短文本，默认淡一级 */
.leaf-dot {
  fill: var(--am-text-secondary);
  pointer-events: none;
}
.leaf-text {
  font-size: 10px;
  fill: var(--am-text-secondary);
  pointer-events: none;
  opacity: 0.55;
  transition: opacity 0.18s ease;
  paint-order: stroke;
  stroke: var(--am-mask);
  stroke-width: 3px;
  stroke-linejoin: round;
}
.entry-node:hover .leaf-text {
  opacity: 1;
}
/* 可点击标签叶：命中区开启在 text 字形上（click.stop 与 chips/列表过滤同口径），hover 提亮提示可点 */
.leaf-click text {
  pointer-events: auto;
  cursor: pointer;
}
.leaf-click:hover .leaf-text {
  opacity: 1;
  fill: var(--am-text);
}
/* 预览卡：绝对定位浮层。常驻 DOM，靠 show 类淡入（不重建不重播动画）；
   切换节点时 left/top/transform 连续过渡，卡片平滑滑到新位置 */
.preview-card {
  position: absolute;
  max-width: 260px;
  padding: 9px 11px;
  background: var(--am-bg-elevated);
  border: 1px solid var(--am-border-soft);
  border-radius: 8px;
  box-shadow: 0 4px 14px var(--am-shadow);
  pointer-events: none;
  opacity: 0;
  z-index: 5;
  transition:
    left 0.22s cubic-bezier(0.22, 0.61, 0.36, 1),
    top 0.22s cubic-bezier(0.22, 0.61, 0.36, 1),
    transform 0.22s cubic-bezier(0.22, 0.61, 0.36, 1),
    opacity 0.12s ease,
    box-shadow 0.2s ease,
    border-color 0.2s ease;
  will-change: left, top, transform, opacity;
}
.preview-card.show {
  pointer-events: auto;
  opacity: 1;
}
/* 固定态：描边加深 + 阴影抬高，与悬停态一眼区分 */
.preview-card.pinned {
  border-color: var(--am-text-muted);
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
}
/* 内容随节点切换淡入（卡片外壳不动，只有内容换） */
.preview-inner {
  animation: preview-swap 0.18s ease both;
}
@keyframes preview-swap {
  from {
    opacity: 0;
    transform: translateY(2px);
  }
}
.preview-head {
  display: flex;
  align-items: center;
  gap: 6px;
}
.preview-pin {
  flex-shrink: 0;
  font-size: 9px;
  line-height: 1;
  padding: 2px 5px;
  border-radius: 4px;
  background: #09090b;
  color: #ffffff;
}
.preview-title {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--am-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.preview-meta {
  margin-top: 3px;
  font-size: 10px;
  color: var(--am-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.preview-body {
  margin-top: 5px;
  font-size: 11px;
  line-height: 1.5;
  color: var(--am-text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
/* 卡内操作：黑白范式小按钮（主操作反色，次操作描边） */
.preview-actions {
  display: flex;
  gap: 6px;
  margin-top: 8px;
}
.preview-btn {
  font-size: 11px;
  line-height: 1;
  padding: 5px 9px;
  border-radius: 6px;
  border: 1px solid var(--am-border);
  background: transparent;
  color: var(--am-text);
  cursor: pointer;
  font-family: inherit;
  transition: background 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}
.preview-btn:hover {
  border-color: var(--am-text-muted);
}
.preview-btn.primary {
  background: #09090b;
  border-color: #09090b;
  color: #ffffff;
}
/* 尊重系统「减弱动态效果」设置 */
@media (prefers-reduced-motion: reduce) {
  .entry-node {
    animation: none;
  }
  .preview-card {
    animation: none;
  }
  .link-line,
  .link-tag,
  .branch-line,
  .entry-label,
  .leaf-text,
  .entry-node,
  .entry-node .entry-dot,
  .node-ripple,
  .preview-card,
  .preview-inner {
    transition: none;
    animation: none;
  }
}
/* ====== 列表视图 ====== */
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
  border: 1px solid var(--am-border);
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
  color: var(--am-text);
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
  color: var(--am-text-muted);
}
.entry-time {
  font-size: 11px;
  color: var(--am-text-muted);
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
  color: var(--am-text-muted);
  line-height: 1.6;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}
.entry-expand-hint {
  margin-top: 4px;
  font-size: 11px;
  color: var(--am-text-muted);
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
  color: var(--am-text-muted);
}
.view-body {
  font-size: 13px;
  color: var(--am-text-secondary);
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
}
</style>
