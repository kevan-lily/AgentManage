<!--
  SessionMessageFlow：会话单条消息共享渲染组件（会话抽屉与项目页会话对话框共用）
  - 消息头：角色（用户/助手）与时间
  - 消息流 flow：reasoning 思考过程 / tool 工具调用行 / text 正文分段
    hideNoise 开启（默认）时跳过 reasoning 与 tool，只渲染正文
  - 正文分段：markdown（v-html）、mermaid（懒加载逐节点渲染，失败降级原始代码块）、
    openui-lang（解析成功走 OuNode 只读预览，失败折叠原文，内容不丢）
  - 选项区：单选点击即发送；多选勾选后点「发送已选（n）」发送；只读 / 过期 / 发送中禁用
-->
<template>
  <div ref="rootRef" class="session-msg-flow msg-item" :class="message?.role">
    <div class="msg-head">
      <span class="msg-role">{{ message?.role === 'user' ? '用户' : '助手' }}</span>
      <span class="msg-clock">{{ formatClock(message?.created) }}</span>
    </div>

    <template v-for="(step, fi) in visibleSteps" :key="(message?.id || 'msg') + '-step-' + fi">
      <!-- 思考过程：默认展开浅灰块 -->
      <details v-if="step.kind === 'reasoning'" class="seg-reasoning" open>
        <summary class="seg-reasoning-summary">💭 思考过程</summary>
        <div class="seg-reasoning-body">{{ step.text }}</div>
      </details>
      <!-- 工具调用行：名称 + 未执行红字 -->
      <div v-else-if="step.kind === 'tool'" class="seg-tool">
        🔧 {{ step.name }}<span v-if="!step.executed" class="seg-tool-une">（未执行）</span>
      </div>
      <!-- 正文分段：markdown / mermaid / openui-lang -->
      <template v-else>
        <template v-for="(seg, si) in step.parts" :key="(message?.id || 'msg') + '-seg-' + fi + '-' + si">
          <div v-if="seg.type === 'mermaid'" class="md-mermaid" :data-code="seg.code" />
          <div v-else-if="seg.type === 'openui'" class="md-openui">
            <template v-if="seg.tree">
              <div class="openui-head">UI 预览（openui-lang）</div>
              <div class="openui-body"><OuNode :node="seg.tree" /></div>
            </template>
            <details v-else class="openui-raw">
              <summary class="openui-raw-summary">openui-lang 程序（含未识别语法，点开展开原文）</summary>
              <pre class="openui-raw-code">{{ seg.code }}</pre>
            </details>
          </div>
          <div v-else class="md-body msg-markdown" v-html="seg.html" />
        </template>
      </template>
    </template>

    <!-- 可点选项：只读展示禁用；过期（canPick=false）或发送中禁用 -->
    <div v-if="showChoices && validOptions.length > 0" class="msg-choices">
      <div v-if="choicesQuestion" class="choices-question">{{ choicesQuestion }}</div>

      <!-- 多选：勾选后点「发送已选（n）」 -->
      <template v-if="isMultiple">
        <div v-for="item in validOptions" :key="(message?.id || 'msg') + '-opt-' + item.index" class="choice-multi-item">
          <el-checkbox
            :model-value="selectedIndexes.includes(item.index)"
            :disabled="locked"
            @change="(checked) => toggleSelect(item.index, checked)"
          >
            <span class="choice-label">{{ item.label }}</span>
            <span v-if="item.description" class="choice-desc">{{ item.description }}</span>
          </el-checkbox>
        </div>
        <div class="choices-actions">
          <el-button
            type="primary"
            size="small"
            :disabled="locked || selectedCount === 0"
            :title="locked ? lockedTip : '发送已勾选的选项'"
            @click="onSubmitMulti"
          >
            发送已选（{{ selectedCount }}）
          </el-button>
        </div>
        <div class="choices-hint">{{ hintText }}</div>
      </template>

      <!-- 单选：点击按钮即发送该选项文案 -->
      <template v-else>
        <button
          v-for="item in validOptions"
          :key="(message?.id || 'msg') + '-opt-' + item.index"
          type="button"
          class="choice-btn"
          :class="{ 'is-reco': item.recommended }"
          :disabled="locked"
          :title="locked ? lockedTip : '点击直接发送该选项'"
          @click="onPickSingle(item)"
        >
          <span class="choice-label">{{ item.label }}</span>
          <span v-if="item.description" class="choice-desc">{{ item.description }}</span>
        </button>
        <div class="choices-hint">{{ hintText }}</div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { buildChoiceReply } from '../../utils/sessionMarkdown.js'
import { OuNode } from '../../utils/openuiRender.js'
import { isDarkNow, onThemeChange } from '../../utils/theme.js'

const props = defineProps({
  // 单条消息（buildMessageFlow 产物：含 flow 与 choices）
  message: { type: Object, required: true },
  // 是否隐藏思考过程与工具调用行（默认隐藏）
  hideNoise: { type: Boolean, default: true },
  // 只读模式（会话对话框使用）：选项按钮禁用展示，不触发发送
  readonly: { type: Boolean, default: false },
  // 当前选项是否可点（过期或发送中由调用方传 false）
  canPick: { type: Boolean, default: false },
  // 发送中：禁用选项按钮
  sending: { type: Boolean, default: false },
  // 是否展示选项区（抽屉在只读会话下传 false 隐藏可点选项）
  showChoices: { type: Boolean, default: true }
})
const emit = defineEmits(['pick-choice'])

const rootRef = ref(null)

// 可见步骤：开启隐藏时跳过 reasoning 与 tool，只保留 text 正文步骤
const visibleSteps = computed(() => {
  const flow = Array.isArray(props.message?.flow) ? props.message.flow : []
  return props.hideNoise ? flow.filter((step) => step.kind === 'text') : flow
})

// 可展示选项：取 value || label 并修剪，空值不渲染为可点选项
const validOptions = computed(() => {
  const list = props.message?.choices?.options
  if (!Array.isArray(list)) return []
  const result = []
  list.forEach((opt, index) => {
    const label = String(opt?.label || opt?.value || '').trim()
    const value = String(opt?.value || opt?.label || '').trim()
    if (!label || !value) return
    result.push({
      index,
      opt,
      label,
      value,
      description: String(opt?.description || '').trim(),
      recommended: opt?.recommended === true
    })
  })
  return result
})

const isMultiple = computed(() => props.message?.choices?.multiple === true)
const choicesQuestion = computed(() => String(props.message?.choices?.question || '').trim())

// 禁用态：只读 / 不可点（过期） / 发送中
const locked = computed(() => props.readonly || !props.canPick || props.sending)
const lockedTip = computed(() => {
  if (props.readonly) return '只读会话，选项不可点击'
  if (props.sending) return '正在发送中，请稍候'
  return '该选项已过期（后面已有新对话）'
})
const hintText = computed(() => {
  if (props.readonly) return '只读会话，仅展示选项不可发送'
  if (props.sending) return '发送中，请稍候…'
  if (!props.canPick) return '该选项已过期（后面已有新对话）'
  return isMultiple.value ? '可勾选多项，确认后点击「发送已选」' : '点击即发送该选项，也可以在下方输入框补充条件'
})

// 多选本地选中状态（按选项下标记录）
const selectedIndexes = ref([])
const selectedCount = computed(() => selectedIndexes.value.length)
const selectedOptions = computed(() =>
  selectedIndexes.value
    .map((index) => validOptions.value.find((item) => item.index === index))
    .filter(Boolean)
    .map((item) => item.opt)
)

// 可发送状态变成不可发送（过期 / 发送中 / 只读）时清空多选选中
const canSubmit = computed(() => !props.readonly && props.canPick && !props.sending)
watch(canSubmit, (value) => {
  if (!value) selectedIndexes.value = []
})
// 切换到另一条消息时清空选中
watch(
  () => props.message?.id,
  () => {
    selectedIndexes.value = []
  }
)

function toggleSelect(index, checked) {
  if (locked.value) return
  const has = selectedIndexes.value.includes(index)
  if (checked && !has) selectedIndexes.value = [...selectedIndexes.value, index]
  else if (!checked && has) selectedIndexes.value = selectedIndexes.value.filter((i) => i !== index)
}

function onPickSingle(item) {
  if (!canSubmit.value) return
  const text = String(item?.value || item?.label || '').trim()
  if (!text) return
  emit('pick-choice', text)
}

function onSubmitMulti() {
  if (!canSubmit.value) return
  const reply = buildChoiceReply(props.message?.choices, selectedOptions.value)
  if (!reply) return
  emit('pick-choice', reply)
}

// ===== mermaid 懒加载与逐节点渲染（失败降级原始代码块，不吞内容） =====
// mermaid 主题跟随 html.dark：mermaid 自身读不到 CSS 变量，按 isDarkNow() 动态取值（夜间 dark、白天 default）
function mermaidTheme() {
  return isDarkNow() ? 'dark' : 'default'
}
// 按当前主题初始化 mermaid：首次加载与主题切换重画前都走这里
function applyMermaidTheme(mermaid) {
  // startOnLoad false：由我们按节点手动 render；securityLevel strict 防脚本注入
  mermaid.initialize({ startOnLoad: false, theme: mermaidTheme(), securityLevel: 'strict' })
}
let mermaidPromise = null

function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid')
      .then((mod) => {
        const mermaid = mod.default
        applyMermaidTheme(mermaid)
        return mermaid
      })
      .catch((e) => {
        console.warn('[SessionMessageFlow] 流程图库加载失败:', e?.message || e)
        return null
      })
  }
  return mermaidPromise
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
}

// 把还没画过的 .md-mermaid 节点逐个渲染成 svg；失败降级成原始代码块（不吞内容）
async function renderMermaidBlocks() {
  const box = rootRef.value
  if (!box) return
  const nodes = [...box.querySelectorAll('.md-mermaid')].filter(
    (node) => node.dataset.rendered !== '1' && node.dataset.rendering !== '1'
  )
  if (nodes.length === 0) return
  const mermaid = await loadMermaid()
  let index = 0
  for (const node of nodes) {
    const code = node.dataset.code || ''
    node.dataset.rendering = '1'
    if (!mermaid) {
      node.innerHTML = '<pre class="mermaid-fallback">' + escapeHtml(code) + '</pre>'
    } else {
      try {
        // id 只需唯一：mermaid.render 会按 id 生成临时节点
        const renderId = 'mermaid-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + '-' + index
        const { svg } = await mermaid.render(renderId, code)
        node.innerHTML = svg
      } catch (e) {
        node.innerHTML = '<pre class="mermaid-fallback">' + escapeHtml(code) + '</pre>'
        console.warn('[SessionMessageFlow] 流程图渲染失败:', e?.message || e)
      }
    }
    index += 1
    node.dataset.rendered = '1'
    delete node.dataset.rendering
  }
}

// 主题切换后按新主题重画：重新 initialize，清空已画节点的 dataset.rendered，再整体重跑渲染（失败降级逻辑不变）
async function rerenderMermaidWithTheme() {
  const box = rootRef.value
  if (!box) return
  const mermaid = await loadMermaid()
  if (!mermaid) return
  applyMermaidTheme(mermaid)
  for (const node of box.querySelectorAll('.md-mermaid')) {
    if (node.dataset.rendered === '1') delete node.dataset.rendered
  }
  renderMermaidBlocks()
}
// 订阅系统明暗切换：mermaid 图实时跟随重画（组件卸载时清理订阅，防止泄漏）
let disposeThemeChange = null
onMounted(() => {
  nextTick(renderMermaidBlocks)
  disposeThemeChange = onThemeChange(() => {
    rerenderMermaidWithTheme()
  })
})
onBeforeUnmount(() => {
  if (typeof disposeThemeChange === 'function') disposeThemeChange()
  disposeThemeChange = null
})

// 消息内容或隐藏开关变化后补画新出现的 mermaid 节点
watch(
  () => [props.message, props.hideNoise],
  () => {
    nextTick(renderMermaidBlocks)
  }
)

// 消息时间展示（毫秒时间戳 →「MM-DD HH:mm」，消息可能跨天故带日期）
function formatClock(ts) {
  if (!ts) return ''
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}
</script>

<style scoped>
/* 气泡：assistant 左侧灰白、user 右侧蓝底（与会话对话框原配色口径一致） */
.msg-item {
  padding: 10px 12px;
  border-radius: 10px;
  margin-bottom: 10px;
  border: 1px solid var(--am-border);
  background: var(--am-bg-soft);
}
.msg-item.user {
  background: #eff6ff;
  border-color: #bfdbfe;
  margin-left: 48px;
}
.msg-item.assistant {
  margin-right: 24px;
}
.msg-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}
.msg-role {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
}
.msg-item.user .msg-role {
  color: #2563eb;
}
.msg-clock {
  font-size: 11px;
  color: #94a3b8;
}

/* markdown 正文排版（v-html 内容需 :deep 才能命中） */
.msg-markdown {
  font-size: 13px;
  line-height: 1.7;
  color: #334155;
  overflow-wrap: break-word;
  word-break: break-word;
}
.msg-markdown :deep(p) {
  margin: 0 0 6px;
}
.msg-markdown :deep(p:last-child) {
  margin-bottom: 0;
}
.msg-markdown :deep(h1),
.msg-markdown :deep(h2),
.msg-markdown :deep(h3),
.msg-markdown :deep(h4) {
  margin: 10px 0 6px;
  font-size: 14px;
  font-weight: 600;
  color: #1e293b;
}
.msg-markdown :deep(ul),
.msg-markdown :deep(ol) {
  margin: 0 0 6px;
  padding-left: 20px;
}
.msg-markdown :deep(li) {
  margin-bottom: 2px;
}
.msg-markdown :deep(code) {
  background: #eef1f5;
  border-radius: 4px;
  padding: 1px 4px;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
}
.msg-markdown :deep(pre) {
  background: #1f2430;
  color: #e6e6e6;
  border-radius: 8px;
  padding: 8px 10px;
  overflow-x: auto;
  margin: 0 0 6px;
}
.msg-markdown :deep(pre code) {
  background: transparent;
  padding: 0;
  color: inherit;
}
.msg-markdown :deep(blockquote) {
  margin: 0 0 6px;
  padding: 4px 10px;
  border-left: 3px solid #cbd5e1;
  color: #64748b;
  background: var(--am-bg-card);
}
.msg-markdown :deep(table) {
  border-collapse: collapse;
  width: 100%;
  margin: 0 0 6px;
  font-size: 12px;
}
.msg-markdown :deep(th),
.msg-markdown :deep(td) {
  border: 1px solid #e2e8f0;
  padding: 3px 6px;
  text-align: left;
}
.msg-markdown :deep(th) {
  background: #f1f5f9;
  font-weight: 600;
}
.msg-markdown :deep(a) {
  color: #2563eb;
}
.msg-markdown :deep(img) {
  max-width: 100%;
  border-radius: 6px;
}

/* 流程图容器：浅底虚线框，加载中留最小高度避免塌陷 */
.md-mermaid {
  margin: 6px 0;
  padding: 6px;
  border: 1px dashed #cbd5e1;
  border-radius: 8px;
  background: var(--am-bg-card);
  overflow-x: auto;
  min-height: 40px;
}
.md-mermaid :deep(svg) {
  max-width: 100%;
  height: auto;
}
.md-mermaid :deep(.mermaid-fallback) {
  margin: 0;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
  color: #475569;
  white-space: pre-wrap;
}

/* 思考过程（reasoning）：默认展开浅灰块 + 左竖线，小字阅读 */
.seg-reasoning {
  margin: 6px 0;
  padding: 6px 10px;
  border-left: 2px solid #cbd5e1;
  border-radius: 6px;
  background: #f8fafc;
  font-size: 12px;
  color: #64748b;
}
.seg-reasoning-summary {
  cursor: pointer;
  user-select: none;
  outline: none;
}
.seg-reasoning-body {
  margin-top: 4px;
  white-space: pre-wrap;
  word-break: break-word;
}
/* 工具调用轨迹：逐行等宽展示名称，未执行红字 */
.seg-tool {
  margin: 4px 0;
  font-size: 12px;
  color: #6b7280;
  font-family: 'SF Mono', Monaco, ui-monospace, monospace;
  white-space: pre-wrap;
  word-break: break-word;
}
.seg-tool-une {
  color: #dc2626;
}
/* 夜间适配改由 html.dark 类驱动（不再依赖系统媒体查询），与全局主题口径一致 */
html.dark .seg-reasoning {
  background: #111827;
  border-left-color: #374151;
  color: #94a3b8;
}
html.dark .seg-tool {
  color: #9ca3af;
}

/* 可点选项：按钮式卡片，推荐项左侧蓝条 */
.msg-choices {
  margin-top: 8px;
  border-top: 1px dashed #dbe3ec;
  padding-top: 8px;
}
.choices-question {
  font-size: 13px;
  font-weight: 600;
  color: #1d4ed8;
  margin-bottom: 6px;
}
.choice-btn {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
  width: 100%;
  text-align: left;
  margin-bottom: 6px;
  padding: 7px 10px;
  border: 1px solid #d8e6fb;
  border-radius: 8px;
  background: var(--am-bg-card);
  color: var(--el-text-color-primary);
  cursor: pointer;
  transition: border-color 0.2s, box-shadow 0.2s;
}
.choice-btn:hover:not(:disabled) {
  border-color: var(--el-color-primary);
  box-shadow: var(--el-box-shadow-lighter);
}
.choice-btn.is-reco {
  border-color: var(--el-color-primary);
  box-shadow: inset 3px 0 0 var(--el-color-primary);
}
.choice-btn:disabled {
  cursor: not-allowed;
  opacity: 0.55;
}
.choice-label {
  font-size: 13px;
  font-weight: 600;
}
.choice-desc {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
/* 多选选项行 */
.choice-multi-item {
  display: flex;
  align-items: center;
  margin-bottom: 4px;
}
.choices-actions {
  margin-top: 6px;
}
.choices-hint {
  font-size: 11px;
  color: var(--el-text-color-placeholder);
  margin-top: 4px;
}

/* ===== 夜间模式补充覆盖（html.dark 类驱动）：处理残余浅色底，白天原值不变；
   深底代码块 pre/openui-raw-code 的 #1f2430 底与 #e6e6e6 浅字为固定深色区，保留不动 ===== */
/* 用户消息气泡：蓝系浅底转半透明暗色 */
html.dark .msg-item.user {
  background: rgba(59, 130, 246, 0.16);
  border-color: rgba(59, 130, 246, 0.35);
}
html.dark .msg-markdown :deep(code) {
  background: var(--am-bg-hover);
}
html.dark .msg-markdown :deep(blockquote) {
  border-left-color: var(--am-border-soft);
  color: var(--am-text-muted);
}
html.dark .msg-markdown :deep(th),
html.dark .msg-markdown :deep(td) {
  border-color: var(--am-border-soft);
}
html.dark .msg-markdown :deep(th) {
  background: var(--am-bg-hover);
}
html.dark .msg-markdown :deep(a) {
  color: #93c5fd;
}
html.dark .md-mermaid {
  border-color: var(--am-border-soft);
}
html.dark .choice-btn {
  border-color: rgba(59, 130, 246, 0.35);
}
</style>

<style>
/* 非 scoped：openui 内部节点由 openuiRender.js 的渲染函数（h()）产出、不带本组件 scope id，
   所以整组样式用 .session-msg-flow 根类限定，既命中共享组件内容又避免影响其它页面 */
.session-msg-flow .md-openui {
  margin: 6px 0;
  padding: 8px 10px;
  border: 1px dashed #cbd5e1;
  border-radius: 8px;
  background: var(--am-bg-card);
  overflow-x: auto;
}
.session-msg-flow .openui-head {
  font-size: 11px;
  color: #94a3b8;
  letter-spacing: 0.5px;
  margin-bottom: 6px;
}
.session-msg-flow .openui-body {
  font-size: 13px;
  color: #334155;
}
.session-msg-flow .md-openui .ou-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.session-msg-flow .md-openui .ou-row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.session-msg-flow .md-openui .ou-card {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 8px 10px;
  background: #f8fafc;
}
.session-msg-flow .md-openui .ou-card-head {
  font-size: 13px;
  font-weight: 600;
  color: #1e293b;
  margin-bottom: 6px;
}
.session-msg-flow .md-openui .ou-card-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.session-msg-flow .md-openui .ou-text {
  line-height: 1.7;
  overflow-wrap: break-word;
  word-break: break-word;
}
.session-msg-flow .md-openui .ou-text p {
  margin: 0 0 4px;
}
.session-msg-flow .md-openui .ou-text p:last-child {
  margin-bottom: 0;
}
.session-msg-flow .md-openui .ou-text ul,
.session-msg-flow .md-openui .ou-text ol {
  margin: 0 0 4px;
  padding-left: 20px;
}
.session-msg-flow .md-openui .ou-text code {
  background: #eef1f5;
  border-radius: 4px;
  padding: 1px 4px;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
}
.session-msg-flow .md-openui .ou-stat {
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 6px 12px;
  background: #f8fafc;
  min-width: 110px;
}
.session-msg-flow .md-openui .ou-stat-label {
  font-size: 11px;
  color: #94a3b8;
}
.session-msg-flow .md-openui .ou-stat-value {
  font-size: 18px;
  font-weight: 600;
  color: #1e293b;
  font-variant-numeric: tabular-nums;
}
.session-msg-flow .md-openui .ou-unknown {
  display: inline-block;
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  vertical-align: middle;
  font-size: 11px;
  line-height: 1.6;
  color: #64748b;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  border-radius: 6px;
  padding: 1px 8px;
  font-family: ui-monospace, Menlo, monospace;
}
/* el-table / el-steps 在预览里收紧尺寸（聊天气泡空间有限） */
.session-msg-flow .md-openui .ou-table.el-table {
  font-size: 12px;
}
.session-msg-flow .md-openui .ou-table .el-table__cell {
  padding: 4px 0;
}
.session-msg-flow .md-openui .ou-steps .el-step__main {
  margin-bottom: 8px;
}
/* 解析失败的原文回落：可折叠 details（summary 可点，pre 原文转义展示） */
.session-msg-flow .openui-raw-summary {
  font-size: 12px;
  color: #64748b;
  cursor: pointer;
  user-select: none;
}
.session-msg-flow .openui-raw-code {
  margin: 8px 0 0;
  padding: 8px 10px;
  background: #1f2430;
  color: #e6e6e6;
  border-radius: 8px;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
  white-space: pre-wrap;
  word-break: break-word;
}

/* ===== 夜间模式覆盖（html.dark 类驱动）：openui 预览区残余浅色底，白天原值不变；
   openui-raw-code 深底代码块保留不动 ===== */
html.dark .session-msg-flow .md-openui {
  border-color: var(--am-border-soft);
}
html.dark .session-msg-flow .openui-head,
html.dark .session-msg-flow .md-openui .ou-stat-label,
html.dark .session-msg-flow .openui-raw-summary {
  color: var(--am-text-muted);
}
html.dark .session-msg-flow .openui-body,
html.dark .session-msg-flow .md-openui .ou-card-head,
html.dark .session-msg-flow .md-openui .ou-stat-value {
  color: var(--am-text);
}
html.dark .session-msg-flow .md-openui .ou-card,
html.dark .session-msg-flow .md-openui .ou-stat {
  border-color: var(--am-border-soft);
  background: var(--am-bg-soft);
}
html.dark .session-msg-flow .md-openui .ou-text code {
  background: var(--am-bg-hover);
}
html.dark .session-msg-flow .md-openui .ou-unknown {
  background: var(--am-bg-hover);
  border-color: var(--am-border-soft);
  color: var(--am-text-muted);
}
</style>
