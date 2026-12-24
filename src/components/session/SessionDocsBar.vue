<!--
  SessionDocsBar：会话文档清单与格式化预览（会话抽屉消息流上方）
  - docs 为空时不渲染
  - 逐个展示文件名按钮（悬浮 title 显示完整路径）
  - 点击调用 OpenCode 客户端 client.file.read({ path: absPath }) 读取字节并解码 UTF-8 文本，
    弹窗用既有 renderMarkdown 格式化展示；读取失败在弹窗内显示原因
-->
<template>
  <div v-if="docs.length > 0" class="session-docs-bar">
    <span class="docs-title">会话文档（{{ docs.length }}）</span>
    <div class="docs-list">
      <el-button
        v-for="doc in docs"
        :key="doc.absPath || doc.path"
        size="small"
        class="doc-btn"
        :title="doc.absPath || doc.path"
        @click="openPreview(doc)"
      >
        {{ doc.label }}
      </el-button>
    </div>

    <el-dialog
      v-model="previewVisible"
      :title="previewTitle"
      width="720px"
      append-to-body
      destroy-on-close
    >
      <div v-loading="previewLoading" class="doc-preview-box">
        <div v-if="previewError" class="doc-preview-error">{{ previewError }}</div>
        <div v-else class="doc-preview" v-html="previewHtml" />
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { getOpencodeClient } from '../../api/client.js'
import { renderMarkdown } from '../../utils/sessionMarkdown.js'

const props = defineProps({
  // 文档清单：[{ path, absPath, label }]（collectSessionDocs 产出）
  docs: { type: Array, default: () => [] },
  // 会话目录（当前清单读取使用 absPath，目录保留供展示/后续扩展）
  directory: { type: String, default: '' }
})

const previewVisible = ref(false)
const previewLoading = ref(false)
const previewTitle = ref('')
const previewHtml = ref('')
const previewError = ref('')
// 预览请求序号：连续点击多个文档时只接受最后一次响应
let previewSeq = 0

// 读取字节并解码为 UTF-8 文本（兼容 Uint8Array / ArrayBuffer / { data } 包装）
function decodeFileResponse(res) {
  const raw = res?.data ?? res
  if (raw instanceof Uint8Array) return new TextDecoder().decode(raw)
  if (raw instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(raw))
  // 兼容按数字键排列的类数组对象（Object.values 取字节序列）
  return new TextDecoder().decode(Uint8Array.from(Object.values(raw ?? {})))
}

async function openPreview(doc) {
  const seq = ++previewSeq
  previewTitle.value = doc?.path || doc?.label || '文档预览'
  previewVisible.value = true
  previewLoading.value = true
  previewHtml.value = ''
  previewError.value = ''
  try {
    if (!doc?.absPath) throw new Error('缺少文件路径')
    const client = await getOpencodeClient()
    const res = await client.file.read({ path: doc.absPath })
    if (seq !== previewSeq) return
    previewHtml.value = renderMarkdown(decodeFileResponse(res))
  } catch (e) {
    if (seq !== previewSeq) return
    previewError.value = '读取失败：' + (e?.message || e)
  } finally {
    if (seq === previewSeq) previewLoading.value = false
  }
}
</script>

<style scoped>
.session-docs-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 10px;
  padding: 6px 2px 8px;
  border-bottom: 1px dashed #e2e8f0;
  margin-bottom: 8px;
}
.docs-title {
  font-size: 12px;
  font-weight: 600;
  color: #475569;
  white-space: nowrap;
}
.docs-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.doc-btn {
  max-width: 100%;
}
.doc-preview-box {
  min-height: 120px;
  max-height: 60vh;
  overflow: auto;
}
.doc-preview {
  font-size: 13px;
  line-height: 1.7;
  color: #334155;
  overflow-wrap: break-word;
  word-break: break-word;
}
.doc-preview :deep(p) {
  margin: 0 0 6px;
}
.doc-preview :deep(h1),
.doc-preview :deep(h2),
.doc-preview :deep(h3),
.doc-preview :deep(h4) {
  margin: 10px 0 6px;
  font-size: 14px;
  font-weight: 600;
  color: #1e293b;
}
.doc-preview :deep(code) {
  background: #eef1f5;
  border-radius: 4px;
  padding: 1px 4px;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
}
.doc-preview :deep(pre) {
  background: #1f2430;
  color: #e6e6e6;
  border-radius: 8px;
  padding: 8px 10px;
  overflow-x: auto;
}
.doc-preview :deep(table) {
  border-collapse: collapse;
  width: 100%;
  font-size: 12px;
}
.doc-preview :deep(th),
.doc-preview :deep(td) {
  border: 1px solid #e2e8f0;
  padding: 3px 6px;
  text-align: left;
}
.doc-preview :deep(th) {
  background: #f1f5f9;
  font-weight: 600;
}
.doc-preview-error {
  font-size: 13px;
  color: #dc2626;
  padding: 8px 0;
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底与深色文字，白天原值不变；
   doc-preview pre 深底代码块（#1f2430 底 #e6e6e6 字）保留不动 ===== */
html.dark .session-docs-bar {
  border-bottom-color: var(--am-border-soft);
}
html.dark .docs-title {
  color: var(--am-text-secondary);
}
html.dark .doc-preview {
  color: var(--am-text);
}
html.dark .doc-preview :deep(h1),
html.dark .doc-preview :deep(h2),
html.dark .doc-preview :deep(h3),
html.dark .doc-preview :deep(h4) {
  color: var(--am-text);
}
html.dark .doc-preview :deep(code) {
  background: var(--am-bg-hover);
}
html.dark .doc-preview :deep(th),
html.dark .doc-preview :deep(td) {
  border-color: var(--am-border-soft);
}
html.dark .doc-preview :deep(th) {
  background: var(--am-bg-hover);
}
html.dark .doc-preview-error {
  color: #fca5a5;
}
</style>
