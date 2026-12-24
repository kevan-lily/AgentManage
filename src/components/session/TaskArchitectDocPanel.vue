<!--
  TaskArchitectDocPanel：架构师任务明细卡的「设计文档」二级入口（2026-12-23 用户确认）
  - 默认收起，展开后展示两块内容：
    1. 本次产出的 Markdown 文档（node.files 里的 .md/.mdx），从 patch 新增行提取标题大纲，
       点击文件打开差异弹窗
    2. 方案文档目录候选：调用 docs.tree（复用首页文档树同一 RPC），按当前项目目录末段名匹配
       「方案文档 / 项目文档」分组下的文档，点击「打开」走 docs.open 在本机 VSCode 打开
  - 切换任务节点自动收起并清空旧数据，请求序号守卫丢弃晚到响应
-->
<template>
  <div class="tap">
    <button
      type="button"
      class="tap-toggle"
      :aria-expanded="expanded"
      :title="expanded ? '收起设计文档' : '展开设计文档'"
      @click="onToggle"
    >
      <span class="tap-arrow" :class="{ open: expanded }" aria-hidden="true">▾</span>
      <span class="tap-toggle-label">设计文档</span>
      <span v-if="projectNameText" class="tap-toggle-project">{{ projectNameText }}</span>
      <span class="tap-toggle-hint">{{ expanded ? '收起' : '点击查看本次文档产出与方案文档目录' }}</span>
    </button>

    <div v-if="expanded" class="tap-panel">
      <div v-if="mdFiles.length === 0" class="tap-hint">本次任务无 Markdown 文档产出</div>
      <div v-else class="tap-docs">
        <button
          v-for="d in mdFiles"
          :key="d.file"
          type="button"
          class="tap-doc"
          :title="'查看文件差异：' + d.file"
          @click="emit('open-file', d.raw)"
        >
          <div class="tap-doc-head">
            <span class="tap-doc-name">{{ shortName(d.file) }}</span>
            <span class="tap-add">+{{ d.additions }}</span>
            <span class="tap-del">-{{ d.deletions }}</span>
          </div>
          <div class="tap-doc-path" :title="d.file">{{ d.file }}</div>
          <ul v-if="d.outline.length" class="tap-outline">
            <li v-for="(h, idx) in d.outline" :key="h + idx">{{ h }}</li>
          </ul>
        </button>
      </div>

      <div class="tap-section">
        <div class="tap-section-bar">
          <span class="tap-section-title">方案文档目录候选</span>
          <button type="button" class="tap-refresh" :disabled="loading" @click="loadDocs">{{ loading ? '加载中…' : '刷新' }}</button>
        </div>
        <div v-if="docsError" class="tap-hint is-error">文档目录加载失败：{{ docsError }}</div>
        <div v-else-if="loading && projectDocs.length === 0" class="tap-hint">正在匹配当前项目的方案文档…</div>
        <div v-else-if="!projectNameText" class="tap-hint">当前会话未记录项目目录，无法匹配方案文档</div>
        <div v-else-if="projectDocs.length === 0" class="tap-hint">方案文档目录未找到与「{{ projectNameText }}」匹配的文档</div>
        <div v-else class="tap-doc-links">
          <div v-for="doc in projectDocs" :key="doc.rootId + ':' + doc.path" class="tap-doc-link">
            <span class="tap-doc-link-name" :title="doc.path">{{ doc.label }}</span>
            <span class="tap-doc-link-path" :title="doc.path">{{ doc.path }}</span>
            <button type="button" class="tap-open" @click="openInVscode(doc)">本机打开</button>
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
import {
  extractMarkdownOutline,
  filterProjectDocs
} from '../../utils/taskDetailPanels.js'

const props = defineProps({
  // 当前选中任务会话 id（切换任务时收起面板）
  taskId: { type: String, default: '' },
  // 选中任务的生成文件列表（node.files：含 patch）
  files: { type: Array, default: () => [] },
  // 当前项目目录（根会话 location.directory）
  directory: { type: String, default: '' }
})

const emit = defineEmits(['open-file'])

const expanded = ref(false)
const loading = ref(false)
const docsError = ref('')
// docs.tree 分组（展开后才拉取）
const docGroups = ref([])

// 请求序号守卫：切换任务或重复刷新时丢弃晚到响应
let requestSeq = 0

// 当前项目名：目录末段（兼容正反斜杠）
const projectNameText = computed(() => {
  const dir = typeof props.directory === 'string' ? props.directory.trim() : ''
  if (!dir) return ''
  const normalized = dir.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : ''
})

// 本次产出的 Markdown 文档：文件名 + 增删行数 + 标题大纲
const mdFiles = computed(() =>
  (Array.isArray(props.files) ? props.files : [])
    .filter((f) => f && typeof f.file === 'string' && /\.(md|mdx)$/i.test(f.file))
    .map((raw) => ({
      raw,
      file: raw.file,
      additions: typeof raw.additions === 'number' && raw.additions > 0 ? raw.additions : 0,
      deletions: typeof raw.deletions === 'number' && raw.deletions > 0 ? raw.deletions : 0,
      outline: extractMarkdownOutline(raw.patch || '')
    }))
)

// 方案文档目录中与当前项目名匹配的文档
const projectDocs = computed(() => filterProjectDocs(docGroups.value, projectNameText.value))

function shortName(file) {
  const normalized = String(file || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : normalized || '文件'
}

// 拉取文档树（与首页文档树同一 RPC），只在展开时请求
async function loadDocs() {
  if (!projectNameText.value) return
  const seq = ++requestSeq
  loading.value = true
  docsError.value = ''
  try {
    const rpc = await getAmuiRpc()
    const r = await rpc.docsTree()
    if (seq !== requestSeq) return
    docGroups.value = Array.isArray(r?.groups) ? r.groups : []
  } catch (e) {
    if (seq !== requestSeq) return
    docsError.value = e?.message ?? String(e)
    docGroups.value = []
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

// 点击二级按钮：展开后才拉取文档树
async function onToggle() {
  expanded.value = !expanded.value
  if (expanded.value) await loadDocs()
}

// 本机 VSCode 打开方案文档（docs.open 白名单校验在插件侧）
async function openInVscode(doc) {
  try {
    const rpc = await getAmuiRpc()
    const r = await rpc.docsOpen(doc.rootId, doc.path)
    if (r?.ok) {
      ElMessage.success(`已在本机打开：${doc.label}`)
    } else {
      ElMessage.error(r?.message || '打开失败，请检查文档路径')
    }
  } catch (e) {
    ElMessage.error('打开失败：' + (e?.message ?? String(e)))
  }
}

// 切换任务节点：收起面板并清空旧数据，晚到响应按序号丢弃
watch(() => props.taskId, () => {
  requestSeq += 1
  expanded.value = false
  docGroups.value = []
  docsError.value = ''
  loading.value = false
})

// 项目目录变化且面板展开：按新项目名重新匹配
watch(() => props.directory, () => {
  if (expanded.value) loadDocs()
})
</script>

<style scoped>
.tap {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid #f1f5f9;
}
.tap-toggle {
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
.tap-toggle:hover,
.tap-toggle:focus-visible {
  border-color: #cbd5e1;
  background: #f1f5f9;
}
.tap-arrow {
  display: inline-block;
  font-size: 11px;
  color: #94a3b8;
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
}
.tap-arrow.open {
  transform: rotate(0deg);
}
.tap-toggle-label {
  font-weight: 600;
  color: #1f2937;
}
.tap-toggle-project {
  padding: 0 6px;
  border-radius: 999px;
  background: #ede9fe;
  color: #5b21b6;
  font-size: 11px;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tap-toggle-hint {
  font-size: 11px;
  color: #94a3b8;
}
.tap-panel {
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid var(--am-border);
  border-radius: 10px;
  background: #fcfdff;
}
.tap-hint {
  padding: 6px 0;
  font-size: 12px;
  color: #94a3b8;
}
.tap-hint.is-error {
  color: #b91c1c;
}
.tap-docs {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.tap-doc {
  display: block;
  width: 100%;
  padding: 7px 9px;
  border: 1px solid #eef2f7;
  border-radius: 8px;
  background: var(--am-bg-card);
  text-align: left;
  cursor: pointer;
  font: inherit;
}
.tap-doc:hover,
.tap-doc:focus-visible {
  border-color: #c4b5fd;
  background: #faf8ff;
}
.tap-doc-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.tap-doc-name {
  font-weight: 600;
  color: #1f2937;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tap-add {
  margin-left: auto;
  color: #15803d;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
}
.tap-del {
  color: #b91c1c;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
}
.tap-doc-path {
  margin-top: 2px;
  font-size: 11px;
  color: #94a3b8;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tap-outline {
  margin: 5px 0 0;
  padding-left: 16px;
  font-size: 11px;
  color: #475569;
  line-height: 1.6;
}
.tap-section {
  margin-top: 10px;
  padding-top: 8px;
  border-top: 1px dashed #e2e8f0;
}
.tap-section-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.tap-section-title {
  font-size: 11.5px;
  color: #64748b;
}
.tap-refresh {
  padding: 2px 8px;
  border: 1px solid var(--am-border);
  border-radius: 6px;
  background: var(--am-bg-card);
  color: #475569;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
.tap-refresh:disabled {
  opacity: 0.6;
  cursor: default;
}
.tap-doc-links {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tap-doc-link {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border: 1px solid #eef2f7;
  border-radius: 7px;
  background: var(--am-bg-card);
  font-size: 11.5px;
}
.tap-doc-link-name {
  flex: none;
  color: #1f2937;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tap-doc-link-path {
  flex: 1 1 auto;
  min-width: 0;
  color: #94a3b8;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tap-open {
  flex: none;
  padding: 1px 8px;
  border: 1px solid #ddd6fe;
  border-radius: 6px;
  background: #f5f3ff;
  color: #5b21b6;
  font: inherit;
  font-size: 11px;
  cursor: pointer;
}
@media (prefers-reduced-motion: reduce) {
  .tap-toggle,
  .tap-arrow {
    transition: none;
  }
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底与深色文字，白天原值不变 ===== */
html.dark .tap {
  border-top-color: var(--am-border-soft);
}
html.dark .tap-toggle {
  background: var(--am-bg-soft);
  color: var(--am-text);
}
html.dark .tap-toggle:hover,
html.dark .tap-toggle:focus-visible {
  border-color: var(--am-border);
  background: var(--am-bg-hover);
}
html.dark .tap-arrow,
html.dark .tap-toggle-hint,
html.dark .tap-hint,
html.dark .tap-doc-path,
html.dark .tap-doc-link-path {
  color: var(--am-text-muted);
}
html.dark .tap-toggle-label,
html.dark .tap-doc-name,
html.dark .tap-doc-link-name {
  color: var(--am-text);
}
/* 项目名 pill：紫系转半透明暗色 */
html.dark .tap-toggle-project {
  background: rgba(139, 92, 246, 0.16);
  color: #c4b5fd;
}
html.dark .tap-panel {
  background: var(--am-bg-soft);
}
html.dark .tap-hint.is-error,
html.dark .tap-del {
  color: #fca5a5;
}
html.dark .tap-doc,
html.dark .tap-doc-link {
  border-color: var(--am-border-soft);
}
html.dark .tap-doc:hover,
html.dark .tap-doc:focus-visible {
  border-color: rgba(139, 92, 246, 0.35);
  background: rgba(139, 92, 246, 0.16);
}
html.dark .tap-add {
  color: #86efac;
}
html.dark .tap-outline {
  color: var(--am-text-secondary);
}
html.dark .tap-section {
  border-top-color: var(--am-border-soft);
}
html.dark .tap-section-title {
  color: var(--am-text-muted);
}
html.dark .tap-refresh {
  color: var(--am-text-secondary);
}
/* 打开按钮：紫系转半透明暗色 */
html.dark .tap-open {
  border-color: rgba(139, 92, 246, 0.35);
  background: rgba(139, 92, 246, 0.16);
  color: #c4b5fd;
}
</style>
