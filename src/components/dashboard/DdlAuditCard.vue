<!--
  DdlAuditCard：db_admin DDL 审计卡（挂 Dashboard side-col 的 ProjectStats 之后，接替原会话记录槽位与尺寸）
  - 数据链：getAmuiRpc().ddlList（ddl.list RPC，createdAt 倒序，command 已在服务层做密码遮蔽，前端直接展示）
    + taskboardList().cards + opencode store 的 loadProjectSessions('', 200)（与 BriefingCard 同源，含 parentID）
  - 卡头：🗄️ db_admin DDL 审计 + 今日 N 徽章（tone=success）+ 全部 N + 刷新按钮
  - 列表：最近 limit 条（默认 5）：状态点（绿=完成/红=失败）+ statement 摘要
    （firstMatchSnippet：matched 关键词大小写不敏感定位首个命中语句片段起约 60 字符，
    未命中回退开头 60 字符——多语句命令摘要与关键词不错位，review Important 2 口径）
    + resolveTaskTitle 反查任务标题 + 相对时间；点击行开 el-drawer 看完整命令
  - 抽屉：完整 command（等宽可复制）/ matched 命中关键词 / status / 执行者 / 时间 / sessionID / 任务标题
  - 三分支齐备：v-loading 首载（仅「加载中且列表为空」出遮罩，30 秒统一刷新不闪整卡，
    对照 BriefingCard 首载口径，review Important 1）/ el-empty 空态（暂无 DDL 记录）/ el-alert 错误态
  - resolveTaskTitle / firstMatchSnippet 纯函数从非 setup 块导出（零依赖，校验脚本可直接 import 测行为）
-->
<script>
// ===== 纯函数（零依赖，从非 setup 块导出：校验脚本把本块源码写入临时 mjs 直接 import，
// 因此本块禁止 import 任何模块）=====

/**
 * 摘要截断：取文本压缩空白后截断约 60 字符。
 * @param {string} text 已规范化的命令文本
 * @returns {string} 展示摘要（超长以「…」结尾）
 */
function snippet60(text) {
  if (!text) return '（空命令）'
  return text.length > 60 ? `${text.slice(0, 60)}…` : text
}

/**
 * statement 摘要（review Important 2 口径）：优先取 command 中首个命中语句片段——
 * 用 matched 关键词做大小写不敏感定位，从最早命中位置起约 60 字符（含关键词本身），
 * 多语句命令时摘要与 matched 关键词不再错位；全部未命中或 command 为空时
 * 回退开头 60 字符（review 前的摘要口径，现由 snippet60 内部实现）。
 * @param {string} command 已遮蔽密码的完整命令文本（最长 2000 字符）
 * @param {string[]} matched 命中的 DDL 关键词大写形态，如 ["ALTER TABLE"]
 * @returns {string} 展示摘要（超长以「…」结尾）
 */
export function firstMatchSnippet(command, matched) {
  const text = typeof command === 'string' ? command.replace(/\s+/g, ' ').trim() : ''
  if (!text) return '（空命令）'
  const upper = text.toUpperCase()
  // 遍历 matched 取最早命中位置（大小写不敏感；关键词同样规范化空白）
  let best = -1
  if (Array.isArray(matched)) {
    for (const kw of matched) {
      if (typeof kw !== 'string' || kw === '') continue
      const idx = upper.indexOf(kw.toUpperCase().replace(/\s+/g, ' '))
      if (idx !== -1 && (best === -1 || idx < best)) best = idx
    }
  }
  // 命中：从关键词位置起截 60 字符（含关键词本身）；未命中：回退开头
  return best === -1 ? snippet60(text) : snippet60(text.slice(best))
}

/**
 * 任务关联反查：把 DDL 条目的 sessionID 反查为所属任务卡标题。
 * @param {{ sessionID?: string }} entry DdlEntry 形态（只消费 sessionID）
 * @param {Array<{ title: string, sessions?: Array<{ sessionID: string }> }>} cards taskboardList().cards（含 sessions[]）
 * @param {Array<{ id: string, parentID?: string }>} sessions store 会话列表（含 id/parentID）
 * @returns {{ title: string, indirect: boolean }}
 *   直接命中 sessionID → indirect=false；经 parentID 命中 → indirect=true；
 *   均未命中 → { title: '未关联任务', indirect: false }
 */
export function resolveTaskTitle(entry, cards, sessions) {
  const UNLINKED = { title: '未关联任务', indirect: false }
  const sid = entry && typeof entry.sessionID === 'string' ? entry.sessionID : ''
  if (!sid) return UNLINKED
  const cardList = Array.isArray(cards) ? cards : []
  const sessionList = Array.isArray(sessions) ? sessions : []
  // 分支一：任务卡 sessions 里直接命中 sessionID
  for (const card of cardList) {
    const hit = Array.isArray(card?.sessions) && card.sessions.some((s) => s?.sessionID === sid)
    if (hit) return { title: card.title ?? '未命名任务', indirect: false }
  }
  // 分支二：经 parentID 间接命中——会话列表里找该会话的 parentID，再看哪张卡的 sessions 含它
  const parent = sessionList.find((s) => s?.id === sid)?.parentID
  if (typeof parent === 'string' && parent !== '') {
    for (const card of cardList) {
      const hit = Array.isArray(card?.sessions) && card.sessions.some((s) => s?.sessionID === parent)
      if (hit) return { title: card.title ?? '未命名任务', indirect: true }
    }
  }
  // 分支三：均未命中
  return UNLINKED
}
</script>
<script setup>
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { getAmuiRpc } from '../../api/client.js'

const props = defineProps({
  // 列表展示条数（默认最近 5 条；数据拉取窗口固定 100 条以保证今日计数准确）
  limit: { type: Number, default: 5 }
})

const store = useOpenCodeStore()
const loading = ref(false)
const loadError = ref('') // 错误态文案（el-alert 展示，失败时列表置空）
const entries = ref([]) // DdlEntry 列表（createdAt 倒序，handler 保证，无需再排）
const cards = ref([]) // 任务卡列表（resolveTaskTitle 反查用）
const sessions = ref([]) // 会话列表（resolveTaskTitle 的 parentID 反查用）
const drawerVisible = ref(false) // 详情抽屉显隐
const activeEntry = ref(null) // 抽屉当前展示的 DDL 条目
const activeTitle = ref('') // 抽屉内反查出的任务标题

// 今日计数：本机时区自然日内产生的条目数（拉取窗口 100 条内的口径）
const todayCount = computed(() => {
  const startOfToday = new Date()
  startOfToday.setHours(0, 0, 0, 0)
  return entries.value.filter((e) => (e?.createdAt ?? 0) >= startOfToday.getTime()).length
})
// 最近列表：entries 已倒序，按 props.limit 截取
const recent = computed(() => entries.value.slice(0, props.limit))

// 相对时间：今天显示 时:分，昨天前缀「昨天」，更早显示 月-日 时:分（照 InsightStream 口径）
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

// 状态文案与色值辅助
function statusText(status) {
  return status === 'error' ? '失败' : '完成'
}

// 刷新（幂等可重入）：busy 锁合并并发触发（手动点击 + 30 秒定时器同时到达时只跑一次）
let refreshBusy = false
async function refresh() {
  if (refreshBusy) return
  refreshBusy = true
  loading.value = true
  loadError.value = ''
  try {
    const rpc = await getAmuiRpc()
    // 拉取窗口 100 条：覆盖「今日计数 + 最近 5 条」两个用途（审计文件有 FIFO 容量淘汰，上限远大于 100）
    const res = await rpc.ddlList({ limit: 100 })
    entries.value = Array.isArray(res?.entries) ? res.entries : []
    // 任务卡与会话列表（resolveTaskTitle 另外两参；会话与 BriefingCard 同源：全局视角 200 条）
    const cardsRes = await rpc.taskboardList()
    cards.value = Array.isArray(cardsRes?.cards) ? cardsRes.cards : []
    sessions.value = await store.loadProjectSessions('', 200)
  } catch (e) {
    loadError.value = e?.message ?? String(e)
    entries.value = []
  } finally {
    refreshBusy = false
    loading.value = false
  }
}

// 点击行开抽屉：反查任务标题存 activeTitle（resolveTaskTitle 纯函数来自普通 <script> 块）
function openDrawer(entry) {
  activeEntry.value = entry
  activeTitle.value = resolveTaskTitle(entry, cards.value, sessions.value).title
  drawerVisible.value = true
}

// 复制完整命令（本地 dev 为 localhost，clipboard API 可用）
async function copyCommand() {
  try {
    await navigator.clipboard.writeText(activeEntry.value?.command ?? '')
    ElMessage.success('已复制完整命令')
  } catch {
    ElMessage.error('复制失败，请手动选中文本复制')
  }
}

// 首拉：自带首拉，refresh 同时供 Dashboard 统一刷新回调调用
refresh()

defineExpose({ refresh })
</script>

<template>
  <el-card class="ddl-audit-card" v-loading="loading && entries.length === 0" element-loading-text="加载 DDL 审计中...">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">🗄️</span>
          <span class="header-title">db_admin DDL 审计</span>
        </div>
        <div class="header-actions">
          <el-tag v-if="todayCount > 0" size="small" type="success" class="today-badge">今日 {{ todayCount }}</el-tag>
          <span class="total-count">全部 {{ entries.length }}</span>
          <el-button size="small" text :icon="Refresh" class="refresh-btn" @click="refresh">刷新</el-button>
        </div>
      </div>
    </template>

    <!-- 错误态 -->
    <el-alert
      v-if="loadError"
      :title="'DDL 审计加载失败：' + loadError"
      type="error"
      :closable="false"
      show-icon
      class="error-alert"
    />
    <!-- 空态 -->
    <el-empty v-else-if="entries.length === 0" description="暂无 DDL 记录" :image-size="60" />
    <!-- 最近列表：状态点 + command 摘要 + 任务标题 + 相对时间，点击行开抽屉 -->
    <div v-else class="ddl-list">
      <div v-for="e in recent" :key="e.id" class="ddl-row" @click="openDrawer(e)">
        <span class="status-dot" :class="e.status === 'error' ? 'dot-error' : 'dot-ok'" />
        <div class="ddl-main">
          <div class="ddl-statement" :class="{ statementError: e.status === 'error' }">{{ firstMatchSnippet(e.command, e.matched) }}</div>
          <div class="ddl-meta">
            <el-tag size="small" :type="e.status === 'error' ? 'danger' : 'success'">{{ statusText(e.status) }}</el-tag>
            <span v-if="e.matched && e.matched.length" class="meta-item matched-item">{{ e.matched.join(' / ') }}</span>
            <span class="meta-item task-item">{{ resolveTaskTitle(e, cards, sessions).title }}</span>
            <span class="meta-item time-item">{{ formatTime(e.createdAt) }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 详情抽屉：完整命令（等宽可复制）/ matched / status / 执行者 / 时间 / sessionID / 任务标题 -->
    <el-drawer v-model="drawerVisible" title="DDL 审计详情" size="480px" append-to-body>
      <div v-if="activeEntry" class="detail-body">
        <div class="detail-item">
          <span class="detail-label">状态</span>
          <el-tag size="small" :type="activeEntry.status === 'error' ? 'danger' : 'success'">{{ statusText(activeEntry.status) }}</el-tag>
        </div>
        <div class="detail-item">
          <span class="detail-label">命中关键词</span>
          <span class="detail-value">{{ activeEntry.matched && activeEntry.matched.length ? activeEntry.matched.join('、') : '—' }}</span>
        </div>
        <div class="detail-item">
          <span class="detail-label">执行者</span>
          <span class="detail-value">{{ activeEntry.agent || '—' }}</span>
        </div>
        <div class="detail-item">
          <span class="detail-label">时间</span>
          <span class="detail-value">{{ formatTime(activeEntry.createdAt) }}</span>
        </div>
        <div class="detail-item">
          <span class="detail-label">任务标题</span>
          <span class="detail-value">{{ activeTitle }}</span>
        </div>
        <div class="detail-item">
          <span class="detail-label">sessionID</span>
          <span class="detail-value mono">{{ activeEntry.sessionID || '—' }}</span>
        </div>
        <div class="detail-item detail-command">
          <div class="detail-label">
            完整命令
            <el-button size="small" text type="primary" class="copy-btn" @click="copyCommand">复制</el-button>
          </div>
          <pre class="command-pre">{{ activeEntry.command }}</pre>
        </div>
      </div>
    </el-drawer>
  </el-card>
</template>

<style scoped>
.ddl-audit-card {
  width: 100%;
  height: 100%;
  min-height: 400px;
}
.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.header-left {
  display: flex;
  align-items: center;
  gap: 6px;
}
.header-icon {
  font-size: 16px;
}
.header-title {
  font-size: 14px;
  font-weight: 600;
}
.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.total-count {
  font-size: 12px;
  color: #9ca3af;
}
.error-alert {
  margin-bottom: 8px;
}
.ddl-list {
  display: flex;
  flex-direction: column;
  max-height: 500px;
  overflow-y: auto;
}
.ddl-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 10px 4px;
  border-bottom: 1px solid #f3f4f6;
  cursor: pointer;
  transition: background 0.15s;
}
.ddl-row:last-child {
  border-bottom: none;
}
.ddl-row:hover {
  background: #f9fafb;
}
.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  margin-top: 6px;
  flex-shrink: 0;
}
.dot-ok {
  background: #22c55e;
}
.dot-error {
  background: #ef4444;
}
.ddl-main {
  min-width: 0;
  flex: 1;
}
.ddl-statement {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  color: #374151;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.statementError {
  color: #b91c1c;
}
.ddl-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 4px;
  flex-wrap: wrap;
}
.meta-item {
  font-size: 12px;
  color: #9ca3af;
}
.matched-item {
  color: #6b7280;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
}
.task-item {
  color: #2563eb;
}
/* ===== 抽屉详情 ===== */
.detail-body {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.detail-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.detail-label {
  font-size: 12px;
  color: #9ca3af;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.copy-btn {
  margin-left: 0;
}
.detail-value {
  font-size: 13px;
  color: #374151;
  word-break: break-all;
}
.mono {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
}
.command-pre {
  margin: 0;
  padding: 12px;
  background: #1f2937;
  color: #e5e7eb;
  border-radius: 8px;
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 320px;
  overflow: auto;
}
</style>
