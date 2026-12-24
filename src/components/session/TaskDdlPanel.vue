<!--
  TaskDdlPanel：DBA（db_admin）任务明细卡的「DDL 审计」二级入口（2026-12-23 用户确认）
  - 默认收起，点击按钮才调用 ddlList({ agent: 'db_admin', limit: 100 })（复用首页 DdlAuditCard 同一 RPC）
  - 按当前任务会话 id 精确匹配条目 sessionID；无精确命中时按任务时间窗（created ~ updated）兜底并标注「按时间窗匹配」
  - 列表展示状态点、语句摘要（复用 DdlAuditCard 导出的 firstMatchSnippet）、命中关键词与时间；
    点击行展开完整命令（服务层已做密码遮蔽）并可一键复制
  - 切换任务节点自动收起并清空旧数据，请求序号守卫丢弃晚到响应
-->
<template>
  <div class="tdp">
    <button
      type="button"
      class="tdp-toggle"
      :aria-expanded="expanded"
      :title="expanded ? '收起 DDL 审计' : '展开当前任务的 DDL 审计'"
      @click="onToggle"
    >
      <span class="tdp-arrow" :class="{ open: expanded }" aria-hidden="true">▾</span>
      <span class="tdp-toggle-label">DDL 审计</span>
      <span class="tdp-toggle-hint">{{ expanded ? '收起' : '点击查看当前任务执行的数据库变更语句' }}</span>
    </button>

    <div v-if="expanded" class="tdp-panel">
      <div class="tdp-toolbar">
        <span v-if="matched.length" class="tdp-count">
          {{ matched.length }} 条审计记录<template v-if="inferred"> · 按时间窗匹配</template>
        </span>
        <span v-else class="tdp-count">当前任务暂无 DDL 记录</span>
        <button type="button" class="tdp-refresh" :disabled="loading" @click="refresh">{{ loading ? '刷新中…' : '刷新' }}</button>
      </div>

      <div v-if="loadError" class="tdp-hint is-error">DDL 审计加载失败：{{ loadError }}</div>
      <div v-else-if="loading && matched.length === 0" class="tdp-hint">正在加载当前任务 DDL 审计…</div>
      <div v-else-if="matched.length === 0" class="tdp-hint">当前任务未记录数据库变更语句</div>
      <div v-else class="tdp-list">
        <div v-for="e in matched" :key="e.id" class="tdp-row">
          <div class="tdp-row-main" role="button" tabindex="0" @click="toggleRow(e.id)" @keydown.enter.prevent="toggleRow(e.id)">
            <span class="tdp-dot" :class="{ error: e.status === 'error' }" aria-hidden="true" />
            <div class="tdp-row-body">
              <div class="tdp-statement" :class="{ error: e.status === 'error' }">{{ ddlDisplaySummary(e) }}</div>
              <div class="tdp-meta">
                <span class="tdp-tag" :class="e.status === 'error' ? 'is-error' : 'is-ok'">{{ e.status === 'error' ? '失败' : '完成' }}</span>
                <span v-if="!ddlSqlStatements(e).length" class="tdp-matched">未执行 SQL</span>
                <span v-if="e.matched && e.matched.length" class="tdp-matched">{{ e.matched.join(' / ') }}</span>
                <span class="tdp-time">{{ formatTime(e.createdAt) }}</span>
              </div>
            </div>
            <span class="tdp-expand">{{ openId === e.id ? '收起' : '完整语句' }}</span>
          </div>
          <div v-if="openId === e.id" class="tdp-detail">
            <div class="tdp-detail-bar">
              <span class="tdp-detail-title">SQL 语句（从命令提取）</span>
              <button type="button" class="tdp-copy" @click="copySql(e)">复制 SQL</button>
            </div>
            <template v-if="ddlSqlStatements(e).length">
              <pre v-for="(s, i) in ddlSqlStatements(e)" :key="i" class="tdp-command tdp-sql">{{ s }}</pre>
            </template>
            <div v-else class="tdp-detail-hint">未执行 SQL（文件检索 / 文案命中，仅留档原始命令）</div>
            <div class="tdp-detail-bar">
              <span class="tdp-detail-title">原始命令（已做密码遮蔽）</span>
              <button type="button" class="tdp-copy" @click="copyCommand(e.command)">复制</button>
            </div>
            <pre class="tdp-command">{{ e.command || '（空命令）' }}</pre>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { getAmuiRpc } from '../../api/client.js'
import { ddlDisplaySummary, ddlSqlStatements } from '../dashboard/DdlAuditCard.vue'
import { matchDdlEntries } from '../../utils/taskDetailPanels.js'
import { copyText } from '../../utils/clipboard.js'

const props = defineProps({
  // 当前选中任务会话 id（node.id）
  taskId: { type: String, default: '' },
  // 任务派发时间（node.created，毫秒）
  created: { type: Number, default: null },
  // 任务最后更新时间（node.updated，毫秒）
  updated: { type: Number, default: null }
})

// 二级入口开关：默认收起，不直接展示
const expanded = ref(false)
const loading = ref(false)
const loadError = ref('')
const entries = ref([])
// 当前展开完整语句的条目 id
const openId = ref('')

// 请求序号守卫：切换任务或重复刷新时丢弃晚到响应
let requestSeq = 0

// 按当前任务匹配出的 DDL 条目（精确 sessionID 优先，时间窗兜底）：
// matchDdlEntries 返回 { entries, inferred }，模板直接遍历数组并读 inferred，避免把对象当数组
const matchedResult = computed(() =>
  matchDdlEntries(entries.value, {
    sessionID: props.taskId,
    created: props.created,
    updated: props.updated
  })
)
const matched = computed(() => matchedResult.value.entries)
const inferred = computed(() => matchedResult.value.inferred)

// 拉取 DDL 审计条目（与首页 DdlAuditCard 同一 RPC，只拉 db_admin）
async function refresh() {
  if (!props.taskId) return
  const seq = ++requestSeq
  loading.value = true
  loadError.value = ''
  try {
    const rpc = await getAmuiRpc()
    const r = await rpc.ddlList({ agent: 'db_admin', limit: 100 })
    if (seq !== requestSeq) return
    entries.value = Array.isArray(r?.entries) ? r.entries : []
  } catch (e) {
    if (seq !== requestSeq) return
    loadError.value = e?.message ?? String(e)
    entries.value = []
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

// 点击二级按钮：展开后才拉取，收起不请求
async function onToggle() {
  expanded.value = !expanded.value
  if (expanded.value) await refresh()
}

// 点击行：展开/收起该条完整命令
function toggleRow(id) {
  openId.value = openId.value === id ? '' : id
}

// 复制从命令提取的 SQL 语句（多条以分号换行连接；无 SQL 时回退复制原始命令）
async function copySql(e) {
  const statements = ddlSqlStatements(e)
  const text = statements.length
    ? statements.map((s) => (/;\s*$/.test(s) ? s : `${s};`)).join('\n')
    : (e.command || '')
  const ok = await copyText(text)
  if (ok) {
    ElMessage.success(statements.length ? '已复制 SQL 语句' : '已复制原始命令')
  } else {
    ElMessage.error('复制失败，请手动选中语句复制')
  }
}

// 复制完整 DDL 命令（clipboard API + textarea 降级）
async function copyCommand(command) {
  const ok = await copyText(command)
  if (ok) {
    ElMessage.success('已复制完整 DDL 命令')
  } else {
    ElMessage.error('复制失败，请手动选中语句复制')
  }
}

// 时间格式：MM-DD HH:mm:ss
function formatTime(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return '—'
  const d = new Date(ts)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}

// 切换任务节点：收起面板并清空旧数据，晚到响应按序号丢弃
watch(() => props.taskId, () => {
  requestSeq += 1
  expanded.value = false
  entries.value = []
  openId.value = ''
  loadError.value = ''
  loading.value = false
})
</script>

<style scoped>
.tdp {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid #f1f5f9;
}
.tdp-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 4px 10px;
  border: 1px solid var(--am-border);
  border-radius: 8px;
  background: #f8fafc;
  color: #334155;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.tdp-toggle:hover,
.tdp-toggle:focus-visible {
  border-color: #cbd5e1;
  background: #f1f5f9;
}
.tdp-arrow {
  display: inline-block;
  font-size: 11px;
  color: #94a3b8;
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
}
.tdp-arrow.open {
  transform: rotate(0deg);
}
.tdp-toggle-label {
  font-weight: 600;
  color: #1f2937;
}
.tdp-toggle-hint {
  font-size: 11px;
  color: #94a3b8;
}
.tdp-panel {
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid var(--am-border);
  border-radius: 10px;
  background: #fcfdff;
}
.tdp-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.tdp-count {
  font-size: 11.5px;
  color: #64748b;
}
.tdp-refresh {
  padding: 2px 8px;
  border: 1px solid var(--am-border);
  border-radius: 6px;
  background: var(--am-bg-card);
  color: #475569;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.tdp-refresh:disabled {
  opacity: 0.6;
  cursor: default;
}
.tdp-hint {
  padding: 8px 0;
  font-size: 12px;
  color: #94a3b8;
}
.tdp-hint.is-error {
  color: #b91c1c;
}
.tdp-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tdp-row {
  border: 1px solid #eef2f7;
  border-radius: 8px;
  background: var(--am-bg-card);
}
.tdp-row-main {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  padding: 7px 9px;
  cursor: pointer;
  outline: none;
}
.tdp-row-main:focus-visible {
  box-shadow: 0 0 0 2px rgba(37, 99, 235, 0.25);
  border-radius: 8px;
}
.tdp-dot {
  flex: none;
  width: 8px;
  height: 8px;
  margin-top: 4px;
  border-radius: 50%;
  background: #22c55e;
}
.tdp-dot.error {
  background: #ef4444;
}
.tdp-row-body {
  flex: 1 1 auto;
  min-width: 0;
}
.tdp-statement {
  font-size: 12px;
  color: #1f2937;
  word-break: break-word;
}
.tdp-statement.error {
  color: #b91c1c;
}
.tdp-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 3px;
  font-size: 11px;
  color: #64748b;
}
.tdp-tag {
  padding: 0 6px;
  border-radius: 5px;
  font-size: 10.5px;
}
.tdp-tag.is-ok {
  background: #dcfce7;
  color: #15803d;
}
.tdp-tag.is-error {
  background: #fee2e2;
  color: #b91c1c;
}
.tdp-matched {
  color: #475569;
}
.tdp-time {
  color: #94a3b8;
}
.tdp-expand {
  flex: none;
  font-size: 11px;
  color: #2563eb;
}
.tdp-detail {
  padding: 0 9px 8px;
}
.tdp-detail-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.tdp-detail-title {
  font-size: 11px;
  color: #94a3b8;
}
.tdp-copy {
  padding: 1px 8px;
  border: 1px solid var(--am-border);
  border-radius: 5px;
  background: #f8fafc;
  color: #334155;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.tdp-command {
  margin: 0 0 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: #f1f5f9;
  color: #1e293b;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 180px;
  overflow: auto;
}
.tdp-sql {
  background: #ecfdf5;
  color: #065f46;
}
.tdp-detail-hint {
  margin-bottom: 8px;
  font-size: 11.5px;
  color: #94a3b8;
}
@media (prefers-reduced-motion: reduce) {
  .tdp-toggle,
  .tdp-arrow {
    transition: none;
  }
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底与深色文字，白天原值不变 ===== */
html.dark .tdp {
  border-top-color: var(--am-border-soft);
}
html.dark .tdp-toggle {
  background: var(--am-bg-soft);
  color: var(--am-text);
}
html.dark .tdp-toggle:hover,
html.dark .tdp-toggle:focus-visible {
  border-color: var(--am-border);
  background: var(--am-bg-hover);
}
html.dark .tdp-arrow,
html.dark .tdp-toggle-hint,
html.dark .tdp-hint,
html.dark .tdp-time,
html.dark .tdp-detail-title,
html.dark .tdp-detail-hint,
html.dark .tdp-count,
html.dark .tdp-meta {
  color: var(--am-text-muted);
}
html.dark .tdp-toggle-label,
html.dark .tdp-statement,
html.dark .tdp-copy {
  color: var(--am-text);
}
html.dark .tdp-panel {
  background: var(--am-bg-soft);
}
html.dark .tdp-refresh {
  color: var(--am-text-secondary);
}
html.dark .tdp-hint.is-error,
html.dark .tdp-statement.error {
  color: #fca5a5;
}
html.dark .tdp-row {
  border-color: var(--am-border-soft);
}
/* DDL 结果标签转半透明暗色 */
html.dark .tdp-tag.is-ok {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
}
html.dark .tdp-tag.is-error {
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
}
html.dark .tdp-matched {
  color: var(--am-text-secondary);
}
html.dark .tdp-expand {
  color: #93c5fd;
}
html.dark .tdp-command {
  background: var(--am-bg-soft);
  color: var(--am-text);
}
/* SQL 展示块：绿系浅底转半透明暗色 */
html.dark .tdp-sql {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
}
</style>
