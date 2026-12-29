<!--
  TaskDocPreviewDialog：时间线输出文档泳道的 Markdown 预览弹窗（只读，2026-12-24）
  - 打开后按 client.file.read 读取文档字节并解码 UTF-8，renderMarkdown 渲染（与 SessionDocsBar 同一读取解码口径）
  - 弹窗占窗口 80%（宽 80vw、高 80vh，距顶 10vh），左侧文档列表（docs 多于 1 篇时显示）可切换；顶部显示文件名与完整相对路径，提供「复制路径」
  - 加载中 / 读取失败（显示原因）/ 空文档分别给出状态文案
  - 请求序号守卫：连续切换文档时旧响应丢弃，只接受最后一次响应（与 SessionDocsBar 同一做法）
  - 关闭时清空选中与已读内容；不写 localStorage、不落库
-->
<template>
  <el-dialog
    :model-value="modelValue"
    width="80vw"
    top="10vh"
    append-to-body
    destroy-on-close
    class="tdpd-dialog"
    aria-label="任务输出文档预览"
    @update:model-value="(v) => emit('update:modelValue', v)"
    @closed="onClosed"
  >
    <template #header>
      <div class="tdpd-head">
        <span class="tdpd-name" :title="activeDoc?.name || '文档预览'">{{ activeDoc?.name || '文档预览' }}</span>
        <span class="tdpd-path" :title="activeDoc?.file || ''">{{ activeDoc?.file || '' }}</span>
        <button
          type="button"
          class="tdpd-copy"
          :disabled="!activeDoc?.file"
          aria-label="复制文档完整路径"
          @click="copyPath"
        >复制路径</button>
      </div>
    </template>
    <div class="tdpd-body">
      <!-- 左侧文档列表：仅 docs 多于 1 篇时显示，点击切换预览 -->
      <ul v-if="docs.length > 1" class="tdpd-list" aria-label="输出文档列表">
        <li v-for="(d, i) in docs" :key="d.file || ('doc-' + i)">
          <button
            type="button"
            class="tdpd-item"
            :class="{ 'is-on': i === activeIdx }"
            :title="d.file"
            :aria-pressed="i === activeIdx"
            @click="openDoc(i)"
          >{{ d.name }}</button>
        </li>
      </ul>
      <!-- 右侧预览区：加载中 / 失败 / 空文档 / 正文四态 -->
      <div v-loading="loading" element-loading-text="加载中…" class="tdpd-view">
        <div v-if="error" class="tdpd-error">{{ error }}</div>
        <div v-else-if="!loading && !html" class="tdpd-empty">暂无文档</div>
        <!-- 预览正文沿用 renderMarkdown 既有口径（后端已消毒，与 SessionDocsBar 一致），不额外 v-html 原始文本 -->
        <div v-else class="tdpd-md" v-html="html" />
      </div>
    </div>
  </el-dialog>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { getOpencodeClient } from '../../api/client.js'
import { renderMarkdown } from '../../utils/sessionMarkdown.js'
import { copyText } from '../../utils/clipboard.js'

const props = defineProps({
  // 弹窗显隐（v-model）
  modelValue: { type: Boolean, default: false },
  // 项目目录：相对路径文档用它拼接读取用绝对路径
  directory: { type: String, default: '' },
  // 文档清单：[{ file, name, additions, deletions }]（docFilesOf 产出）
  docs: { type: Array, default: () => [] },
  // 初始打开的文档下标（越界或非法时兜底 0）
  initialIndex: { type: Number, default: 0 }
})
const emit = defineEmits(['update:modelValue'])

const activeIdx = ref(0)
const loading = ref(false)
const html = ref('')
const error = ref('')
// 预览请求序号：连续切换文档时旧响应丢弃，只接受最后一次响应
let previewSeq = 0

const activeDoc = computed(() => (Array.isArray(props.docs) ? props.docs[activeIdx.value] : null))

// 读取用绝对路径：file 已是绝对路径（/ 开头）直接用；否则 directory 去尾斜杠 + / + file
function absPathOf(file) {
  if (typeof file !== 'string' || !file) return ''
  if (file.startsWith('/')) return file
  const dir = (props.directory || '').replace(/\/+$/, '')
  return dir ? dir + '/' + file : file
}

// 读取字节并解码为 UTF-8 文本（兼容 Uint8Array / ArrayBuffer / { data } 包装，与 SessionDocsBar 同一口径）
function decodeFileResponse(res) {
  const raw = res?.data ?? res
  if (raw instanceof Uint8Array) return new TextDecoder().decode(raw)
  if (raw instanceof ArrayBuffer) return new TextDecoder().decode(new Uint8Array(raw))
  // 兼容按数字键排列的类数组对象（Object.values 取字节序列）
  return new TextDecoder().decode(Uint8Array.from(Object.values(raw ?? {})))
}

// 打开指定下标的文档：读取前清空旧内容，读完后 renderMarkdown 渲染
async function openDoc(index) {
  const docs = Array.isArray(props.docs) ? props.docs : []
  const i = Math.min(Math.max(0, index), Math.max(0, docs.length - 1))
  activeIdx.value = i
  const seq = ++previewSeq
  loading.value = true
  html.value = ''
  error.value = ''
  try {
    const absPath = absPathOf(docs[i]?.file)
    if (!absPath) throw new Error('缺少文件路径')
    const client = await getOpencodeClient()
    const res = await client.file.read({ path: absPath })
    if (seq !== previewSeq) return
    const text = decodeFileResponse(res)
    if (seq !== previewSeq) return
    html.value = text ? renderMarkdown(text) : ''
  } catch (e) {
    if (seq !== previewSeq) return
    error.value = '读取失败：' + (e?.message || e)
  } finally {
    if (seq === previewSeq) loading.value = false
  }
}

// 复制完整相对路径：复用 utils/clipboard.js（clipboard API 优先，失败降级），复制失败提示手动复制
async function copyPath() {
  const file = activeDoc.value?.file
  if (!file) return
  const ok = await copyText(file)
  if (ok) ElMessage.success('已复制路径')
  else ElMessage.warning('复制失败，请手动复制：' + file)
}

// 关闭时清空选中与已读内容
function onClosed() {
  activeIdx.value = 0
  html.value = ''
  error.value = ''
  loading.value = false
}

// 打开时按 initialIndex（非法兜底 0）定位并读取；文档列表或显隐变化时同步
watch(
  [() => props.modelValue, () => props.initialIndex, () => props.docs],
  ([visible, idx]) => {
    if (!visible) return
    const i = Number.isFinite(idx) && idx >= 0 ? idx : 0
    openDoc(i)
  },
  { immediate: true }
)
</script>

<style scoped>
/* 头部：文件名 + 完整相对路径 + 复制路径 */
.tdpd-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.tdpd-name {
  flex: none;
  max-width: 38%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 15px;
  font-weight: 600;
  color: #1e293b;
}
.tdpd-path {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: #94a3b8;
}
.tdpd-copy {
  flex: none;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  background: #fff;
  padding: 3px 10px;
  font-size: 12px;
  color: #475569;
  cursor: pointer;
}
.tdpd-copy:hover {
  border-color: #b8860b;
  color: #b8860b;
}
.tdpd-copy:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
/* 弹窗整体占窗口 80%：宽 80vw、高 80vh（距顶 10vh），主体区撑满并在内部滚动 */
:global(.tdpd-dialog) {
  display: flex;
  flex-direction: column;
  height: 80vh;
  max-height: 80vh;
  margin-bottom: 0;
}
:global(.tdpd-dialog .el-dialog__header) {
  flex: none;
}
:global(.tdpd-dialog .el-dialog__body) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
/* 主体：左侧文档列表 + 右侧预览区 */
.tdpd-body {
  display: flex;
  gap: 14px;
  flex: 1;
  min-height: 0;
  height: 100%;
  overflow: hidden;
}
.tdpd-list {
  flex: none;
  width: 200px;
  height: 100%;
  box-sizing: border-box;
  max-height: none;
  overflow: auto;
  margin: 0;
  padding: 0 12px 0 0;
  list-style: none;
  border-right: 1px dashed #e2e8f0;
}
.tdpd-item {
  display: block;
  width: 100%;
  text-align: left;
  padding: 6px 10px;
  margin-bottom: 4px;
  border: 1px solid transparent;
  border-radius: 8px;
  background: transparent;
  font-size: 12px;
  color: #334155;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tdpd-item:hover {
  background: #f1f5f9;
}
.tdpd-item.is-on {
  border-color: #b8860b;
  background: #fdf6e3;
  color: #92670a;
  font-weight: 600;
}
.tdpd-view {
  flex: 1;
  min-width: 0;
  height: 100%;
  max-height: none;
  overflow: auto;
  font-size: 14px;
  line-height: 1.7;
  color: #334155;
}
.tdpd-error {
  color: #b91c1c;
  font-size: 13px;
}
.tdpd-empty {
  color: #94a3b8;
  font-size: 13px;
  text-align: center;
  padding: 48px 0;
}
/* Markdown 正文排版（沿用 SessionDocsBar 的 .doc-preview 口径） */
.tdpd-md {
  overflow-wrap: break-word;
  word-break: break-word;
}
.tdpd-md :deep(p) {
  margin: 0 0 8px;
}
.tdpd-md :deep(h1),
.tdpd-md :deep(h2),
.tdpd-md :deep(h3),
.tdpd-md :deep(h4) {
  margin: 14px 0 8px;
  font-size: 14px;
  font-weight: 600;
  color: #1e293b;
}
.tdpd-md :deep(code) {
  background: #eef1f5;
  border-radius: 4px;
  padding: 1px 5px;
  font-size: 12px;
}
.tdpd-md :deep(pre) {
  background: #eef1f5;
  border-radius: 8px;
  padding: 10px 12px;
  overflow: auto;
}
.tdpd-md :deep(pre code) {
  background: transparent;
  padding: 0;
}
.tdpd-md :deep(ul),
.tdpd-md :deep(ol) {
  margin: 0 0 8px;
  padding-left: 20px;
}
.tdpd-md :deep(table) {
  border-collapse: collapse;
}
.tdpd-md :deep(th),
.tdpd-md :deep(td) {
  border: 1px solid #e2e8f0;
  padding: 4px 8px;
  font-size: 12px;
}
.tdpd-md :deep(blockquote) {
  margin: 0 0 8px;
  padding: 4px 12px;
  border-left: 3px solid #e2e8f0;
  color: #64748b;
}
/* ===== 夜间模式覆盖（html.dark 变量驱动，白天原值不变） ===== */
html.dark .tdpd-name {
  color: var(--am-text);
}
html.dark .tdpd-path {
  color: var(--am-text-muted);
}
html.dark .tdpd-copy {
  border-color: var(--am-border-soft);
  background: var(--am-bg-soft);
  color: var(--am-text-secondary);
}
html.dark .tdpd-copy:hover {
  border-color: rgba(245, 158, 11, 0.35);
  color: rgba(245, 158, 11, 0.9);
}
html.dark .tdpd-list {
  border-right-color: var(--am-border-soft);
}
html.dark .tdpd-item {
  color: var(--am-text-secondary);
}
html.dark .tdpd-item:hover {
  background: var(--am-bg-hover);
}
html.dark .tdpd-item.is-on {
  border-color: rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.16);
  color: var(--am-text);
}
html.dark .tdpd-view {
  color: var(--am-text-secondary);
}
html.dark .tdpd-error {
  color: #f87171;
}
html.dark .tdpd-empty {
  color: var(--am-text-muted);
}
html.dark .tdpd-md :deep(h1),
html.dark .tdpd-md :deep(h2),
html.dark .tdpd-md :deep(h3),
html.dark .tdpd-md :deep(h4) {
  color: var(--am-text);
}
html.dark .tdpd-md :deep(code),
html.dark .tdpd-md :deep(pre) {
  background: var(--am-bg-soft);
}
html.dark .tdpd-md :deep(th),
html.dark .tdpd-md :deep(td) {
  border-color: var(--am-border-soft);
}
html.dark .tdpd-md :deep(blockquote) {
  border-left-color: var(--am-border-soft);
  color: var(--am-text-muted);
}
</style>
