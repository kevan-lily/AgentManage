<!--
  TaskReceiptPanel：测试工程师 / 前端工程师任务明细卡的二级入口（2026-12-23 用户确认）
  - 默认收起，点击按钮后才拉取该任务会话最近 20 条消息（client.message.list，只读），
    取最新一条助手正文作为验证回执，不展示原始对话
  - 回执解析（parseReceiptText）：统计 PASS / FAIL 项数、汇总计数与失败条目摘要；解析不到信号时退回原文摘录
  - 前端模式（mode='frontend'）额外列出本次改动的组件（*.vue）与校验脚本（verify-*.mjs），点击打开文件差异
  - 切换任务节点自动收起并清空旧数据，请求序号守卫丢弃晚到响应
-->
<template>
  <div class="trp">
    <button
      type="button"
      class="trp-toggle"
      :aria-expanded="expanded"
      :title="expanded ? `收起${panelTitle}` : `展开${panelTitle}`"
      @click="onToggle"
    >
      <span class="trp-arrow" :class="{ open: expanded }" aria-hidden="true">▾</span>
      <span class="trp-toggle-label">{{ panelTitle }}</span>
      <span class="trp-toggle-hint">{{ expanded ? '收起' : toggleHint }}</span>
    </button>

    <div v-if="expanded" class="trp-panel">
      <!-- 前端模式：本次改动的组件与校验脚本 -->
      <template v-if="mode === 'frontend'">
        <div class="trp-files">
          <div class="trp-files-row">
            <span class="trp-files-label">改动组件</span>
            <template v-if="componentFiles.length">
              <button
                v-for="f in componentFiles"
                :key="f.file"
                type="button"
                class="trp-file-chip"
                :title="`查看文件差异：${f.file}`"
                @click="openFile(f)"
              >{{ shortName(f.file) }}</button>
            </template>
            <span v-else class="trp-muted">本次任务未改动组件文件</span>
          </div>
          <div class="trp-files-row">
            <span class="trp-files-label">校验脚本</span>
            <template v-if="scriptFiles.length">
              <button
                v-for="f in scriptFiles"
                :key="f.file"
                type="button"
                class="trp-file-chip is-script"
                :title="`查看文件差异：${f.file}`"
                @click="openFile(f)"
              >{{ shortName(f.file) }}</button>
            </template>
            <span v-else class="trp-muted">本次任务未改动校验脚本</span>
          </div>
        </div>
      </template>

      <!-- 验证回执：最新一条助手正文的 PASS/FAIL 统计与原文摘录 -->
      <div class="trp-receipt-wrap">
        <div class="trp-receipt-bar">
          <span class="trp-receipt-title">验证回执</span>
          <span v-if="parsed.hasSignal" class="trp-badges">
            <span class="trp-badge is-pass">PASS {{ parsed.passCount }}</span>
            <span class="trp-badge" :class="parsed.failCount > 0 ? 'is-fail' : 'is-zero'">FAIL {{ parsed.failCount }}</span>
          </span>
          <button v-if="receiptText" type="button" class="trp-copy" @click="copyReceipt">复制回执</button>
          <button type="button" class="trp-refresh" :disabled="loading" @click="refresh">{{ loading ? '刷新中…' : '刷新' }}</button>
        </div>

        <div v-if="loadError" class="trp-hint is-error">回执加载失败：{{ loadError }}</div>
        <div v-else-if="loading && !receiptText" class="trp-hint">正在读取该任务的助手回执…</div>
        <div v-else-if="!receiptText" class="trp-hint">未找到该任务的助手回执消息</div>
        <template v-else>
          <div v-if="parsed.hasSignal" class="trp-summary">{{ parsed.summary }}</div>
          <ul v-if="parsed.failures.length" class="trp-failures">
            <li v-for="(line, idx) in parsed.failures" :key="idx">{{ line }}</li>
          </ul>
          <pre class="trp-receipt">{{ receiptExcerpt }}</pre>
        </template>
      </div>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { getOpencodeClient } from '../../api/client.js'
import { latestAssistantReceipt, parseReceiptText } from '../../utils/taskDetailPanels.js'
import { copyText } from '../../utils/clipboard.js'

const props = defineProps({
  // 当前选中任务会话 id（node.id）
  taskId: { type: String, default: '' },
  // 面板模式：tester 只展示验证回执；frontend 额外展示改动组件与校验脚本
  mode: { type: String, default: 'tester' },
  // 选中任务的生成文件列表（前端模式列组件与校验脚本用）
  files: { type: Array, default: () => [] }
})

const emit = defineEmits(['open-file'])

// 回执原文最多展示的字符数（复制时仍复制完整回执）
const EXCERPT_LIMIT = 1500

const expanded = ref(false)
const loading = ref(false)
const loadError = ref('')
const receiptText = ref('')

// 请求序号守卫：切换任务或重复刷新时丢弃晚到响应
let requestSeq = 0

const panelTitle = computed(() => (props.mode === 'frontend' ? '校验与组件' : '验证回执'))
const toggleHint = computed(() =>
  props.mode === 'frontend' ? '点击查看改动组件与校验回执' : '点击查看该任务的验证回执'
)

// 回执解析结果（PASS/FAIL 计数与失败条目）
const parsed = computed(() => parseReceiptText(receiptText.value))

// 回执展示摘录：超长截断
const receiptExcerpt = computed(() => {
  const text = receiptText.value
  return text.length > EXCERPT_LIMIT ? `${text.slice(0, EXCERPT_LIMIT)}…` : text
})

// 路径末段文件名
function shortName(file) {
  const normalized = String(file || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : normalized || '文件'
}

// 前端模式：改动组件（.vue）与校验脚本（verify-*.mjs）
const componentFiles = computed(() =>
  (Array.isArray(props.files) ? props.files : []).filter((f) => f && typeof f.file === 'string' && /\.vue$/i.test(f.file))
)
const scriptFiles = computed(() =>
  (Array.isArray(props.files) ? props.files : []).filter(
    (f) => f && typeof f.file === 'string' && /(^|\/)verify-[^/]+\.mjs$/i.test(f.file)
  )
)

function openFile(f) {
  emit('open-file', f)
}

// 拉取该任务会话最近消息，取最新一条助手正文作为验证回执
async function refresh() {
  const sid = props.taskId
  if (!sid) return
  const seq = ++requestSeq
  loading.value = true
  loadError.value = ''
  try {
    const client = await getOpencodeClient()
    const r = await client.message.list({ sessionID: sid, limit: '20', order: 'desc' })
    if (seq !== requestSeq) return
    const rows = Array.isArray(r?.data) ? r.data : []
    receiptText.value = latestAssistantReceipt(rows)
  } catch (e) {
    if (seq !== requestSeq) return
    loadError.value = e?.message ?? String(e)
    receiptText.value = ''
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

// 点击二级按钮：展开后才拉取
async function onToggle() {
  expanded.value = !expanded.value
  if (expanded.value) await refresh()
}

// 复制完整回执文本
async function copyReceipt() {
  const ok = await copyText(receiptText.value)
  if (ok) {
    ElMessage.success('已复制验证回执')
  } else {
    ElMessage.error('复制失败，请手动选中回执复制')
  }
}

// 切换任务节点：收起面板并清空旧数据，晚到响应按序号丢弃
watch(() => props.taskId, () => {
  requestSeq += 1
  expanded.value = false
  receiptText.value = ''
  loadError.value = ''
  loading.value = false
})
</script>

<style scoped>
.trp {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid #f1f5f9;
}
.trp-toggle {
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
.trp-toggle:hover,
.trp-toggle:focus-visible {
  border-color: #cbd5e1;
  background: #f1f5f9;
}
.trp-arrow {
  display: inline-block;
  font-size: 11px;
  color: #94a3b8;
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
}
.trp-arrow.open {
  transform: rotate(0deg);
}
.trp-toggle-label {
  font-weight: 600;
  color: #1f2937;
}
.trp-toggle-hint {
  font-size: 11px;
  color: #94a3b8;
}
.trp-panel {
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid var(--am-border);
  border-radius: 10px;
  background: #fcfdff;
}
.trp-files {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-bottom: 10px;
}
.trp-files-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11.5px;
}
.trp-files-label {
  flex: none;
  color: #64748b;
}
.trp-file-chip {
  max-width: 220px;
  padding: 1px 8px;
  border: 1px solid #dbeafe;
  border-radius: 6px;
  background: #eff6ff;
  color: #1d4ed8;
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.trp-file-chip.is-script {
  border-color: #fde68a;
  background: #fffbeb;
  color: #92400e;
}
.trp-muted {
  color: #94a3b8;
  font-size: 11.5px;
}
.trp-receipt-bar {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 6px;
}
.trp-receipt-title {
  font-size: 12px;
  font-weight: 600;
  color: #334155;
}
.trp-badges {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.trp-badge {
  padding: 1px 7px;
  border-radius: 6px;
  font-size: 11px;
  white-space: nowrap;
}
.trp-badge.is-pass {
  background: #dcfce7;
  color: #15803d;
}
.trp-badge.is-fail {
  background: #fee2e2;
  color: #b91c1c;
}
.trp-badge.is-zero {
  background: #f1f5f9;
  color: #475569;
}
.trp-copy,
.trp-refresh {
  padding: 2px 8px;
  border: 1px solid var(--am-border);
  border-radius: 6px;
  background: var(--am-bg-card);
  color: #475569;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.trp-refresh {
  margin-left: auto;
}
.trp-refresh:disabled {
  opacity: 0.6;
  cursor: default;
}
.trp-hint {
  padding: 8px 0;
  font-size: 12px;
  color: #94a3b8;
}
.trp-hint.is-error {
  color: #b91c1c;
}
.trp-summary {
  font-size: 12px;
  color: #334155;
  margin-bottom: 6px;
}
.trp-failures {
  margin: 0 0 6px;
  padding-left: 18px;
  color: #b91c1c;
  font-size: 11.5px;
  line-height: 1.6;
  word-break: break-word;
}
.trp-receipt {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px solid #eef2f7;
  color: #334155;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  max-height: 240px;
  overflow: auto;
}
@media (prefers-reduced-motion: reduce) {
  .trp-toggle,
  .trp-arrow {
    transition: none;
  }
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底与深色文字，白天原值不变 ===== */
html.dark .trp {
  border-top-color: var(--am-border-soft);
}
html.dark .trp-toggle {
  background: var(--am-bg-soft);
  color: var(--am-text);
}
html.dark .trp-toggle:hover,
html.dark .trp-toggle:focus-visible {
  border-color: var(--am-border);
  background: var(--am-bg-hover);
}
html.dark .trp-arrow,
html.dark .trp-toggle-hint,
html.dark .trp-muted,
html.dark .trp-hint {
  color: var(--am-text-muted);
}
html.dark .trp-toggle-label,
html.dark .trp-receipt-title,
html.dark .trp-summary {
  color: var(--am-text);
}
html.dark .trp-panel {
  background: var(--am-bg-soft);
}
html.dark .trp-files-label {
  color: var(--am-text-muted);
}
/* 文件 chip：蓝系与琥珀系转半透明暗色 */
html.dark .trp-file-chip {
  border-color: rgba(59, 130, 246, 0.35);
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
}
html.dark .trp-file-chip.is-script {
  border-color: rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
/* 回执状态 pill 转半透明暗色 */
html.dark .trp-badge.is-pass {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
}
html.dark .trp-badge.is-fail {
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
}
html.dark .trp-badge.is-zero {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .trp-copy,
html.dark .trp-refresh {
  color: var(--am-text-secondary);
}
html.dark .trp-hint.is-error,
html.dark .trp-failures {
  color: #fca5a5;
}
html.dark .trp-receipt {
  background: var(--am-bg-soft);
  border-color: var(--am-border-soft);
  color: var(--am-text);
}
</style>
