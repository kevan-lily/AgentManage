<!--
  SubSessionDialog：会话详情抽屉（只读；2026-12-21 用户要求由小弹窗改为右侧宽抽屉，整屏高度展示消息流）
  - 头部：岗位头像 + 装饰动效 + 标题 + 状态徽章 + 元信息（岗位 / 创建时间 / 耗时 / 会话 ID）
  - 生成文件清单 chips：点击打开 FileDiffDialog 查看差异
  - 「隐藏思考与工具」开关（默认开）+ 消息条数 + 刷新消息按钮
  - 消息流：打开或切换节点时拉最近 50 条（message.list order desc）→ 按 time.created 升序
    → extractMessages → buildMessageFlow → SessionMessageFlow（只读，不可点选项）
  - 布局：抽屉 body 改 flex 纵向，消息区 flex:1 自撑剩余高度内部滚动（不再写死 calc 高度）
  - 请求序号守卫：连续切换节点时旧响应丢弃；加载失败显示错误与重试
  - 注意：el-drawer 内部节点拿不到组件 scope id，body 的 flex 布局写在文件末尾非 scoped 块，
    用专属 class .sg-sub-drawer 限定，避免影响其它抽屉
-->
<template>
  <el-drawer
    :model-value="props.modelValue"
    direction="rtl"
    size="86%"
    append-to-body
    destroy-on-close
    class="sg-sub-drawer"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <template #header>
      <div class="sub-head">
        <div class="sub-head-avatar">
          <RoleAvatar
            :role-key="node?.roleKey || ''"
            :agent-name="node?.agent || ''"
            :size="40"
            :working="status === 'running'"
          />
          <AgentRoleFx :fx="node?.fx || 'generic'" :color="nodeColor" :active="status === 'running'" />
        </div>
        <div class="sub-head-main">
          <div class="sub-title-row">
            <span class="sub-title" :title="titleText">{{ titleText }}</span>
            <span class="sub-status" :class="'st-' + status">
              <span v-if="status === 'running'" class="st-dot" />
              <span v-else class="st-icon" aria-hidden="true">{{ statusIcon }}</span>
              {{ statusLabel }}
            </span>
          </div>
          <div class="sub-meta">
            <span class="sub-role">{{ node?.roleLabel || '通用代理' }}</span>
            <span>创建 {{ clockText(node?.created) }}</span>
            <span>耗时 {{ durationText }}</span>
            <span>最近活动 {{ clockText(node?.updated) }}</span>
            <span class="sub-id" :title="node?.id || ''">会话 {{ shortId }}</span>
          </div>
        </div>
      </div>
    </template>

    <div class="sub-body">
      <!-- 生成文件清单 -->
      <div v-if="files.length > 0" class="sub-files">
        <span class="sub-section-label">生成文件（{{ files.length }}）</span>
        <div class="sub-file-chips">
          <button
            v-for="f in files"
            :key="f.file + '-' + f.status"
            type="button"
            class="sub-file-chip"
            :title="'查看差异：' + f.file"
            @click="openDiff(f)"
          >
            <span class="sub-file-dot" :class="'sd-' + f.status" />
            <span class="sub-file-name">{{ shortName(f.file) }}</span>
          </button>
        </div>
      </div>

      <!-- 消息工具条 -->
      <div class="sub-toolbar">
        <label class="hide-noise-toggle" title="默认隐藏思考过程与工具调用行，关闭开关可查看完整内容">
          <el-switch v-model="hideNoise" size="small" />
          <span>隐藏思考与工具</span>
        </label>
        <span class="sub-count">{{ visibleMessages.length }} 条消息</span>
        <el-button size="small" :loading="loading" @click="loadMessages">刷新消息</el-button>
      </div>

      <!-- 只读消息流 -->
      <div v-loading="loading" class="sub-msgs">
        <div v-if="error" class="sub-error">
          <span>{{ error }}</span>
          <el-button size="small" @click="loadMessages">重试</el-button>
        </div>
        <template v-else-if="messages.length > 0">
          <SessionMessageFlow
            v-for="m in visibleMessages"
            :key="m.id"
            :message="m"
            :hide-noise="hideNoise"
            :readonly="true"
            :can-pick="false"
            :show-choices="false"
          />
          <div v-if="visibleMessages.length === 0" class="sub-empty">思考过程与工具调用已隐藏，关闭上方开关可查看完整内容</div>
        </template>
        <el-empty v-else-if="!loading" description="暂无消息" :image-size="56" />
      </div>
    </div>

    <!-- 文件差异弹窗（嵌套在本抽屉内） -->
    <FileDiffDialog v-model="diffVisible" :file="diffFile" />
  </el-drawer>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import RoleAvatar from '../workbench/RoleAvatar.vue'
import AgentRoleFx from './AgentRoleFx.vue'
import FileDiffDialog from './FileDiffDialog.vue'
import SessionMessageFlow from '../session/SessionMessageFlow.vue'
import { getOpencodeClient } from '../../api/client.js'
import { extractMessages } from '../../utils/sessionmessage.js'
import { buildMessageFlow, isMessageVisible } from '../../utils/sessionMarkdown.js'
import { GRAPH_STATUS, ROLE_COLORS, formatDuration } from '../../utils/sessionGraph.js'

const props = defineProps({
  // 弹窗显隐（v-model）
  modelValue: { type: Boolean, default: false },
  // 子会话节点（图谱节点对象，抽屉内只读展示）
  node: { type: Object, default: null }
})

const emit = defineEmits(['update:modelValue'])

// 消息条数上限：最近 50 条（只读查看足够）
const MESSAGE_LIMIT = '50'

const loading = ref(false)
const error = ref('')
// 默认隐藏思考过程与工具调用行
const hideNoise = ref(true)
// 消息列表（buildMessageFlow 产物）
const messages = ref([])
// 文件差异弹窗状态
const diffVisible = ref(false)
const diffFile = ref(null)
// 请求序号：切换节点后旧响应丢弃
let reqSeq = 0

const status = computed(() => {
  const s = props.node?.status
  return GRAPH_STATUS[s] ? s : 'waiting'
})
const statusLabel = computed(() => GRAPH_STATUS[status.value]?.label || '等待中')
const statusIcon = computed(() => {
  if (status.value === 'completed') return '✓'
  if (status.value === 'failed') return '✕'
  return '◌'
})

const titleText = computed(() => {
  const t = props.node?.title
  return typeof t === 'string' && t.trim() ? t : '未命名任务'
})

const nodeColor = computed(() => {
  const c = props.node?.color
  if (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)) return c
  return ROLE_COLORS.generic
})

const durationText = computed(() => formatDuration(props.node?.durationMs) || '—')

const shortId = computed(() => {
  const id = typeof props.node?.id === 'string' ? props.node.id : ''
  return id ? id.slice(0, 12) : '—'
})

const files = computed(() => (Array.isArray(props.node?.files) ? props.node.files : []))

const visibleMessages = computed(() => messages.value.filter((m) => isMessageVisible(m, hideNoise.value)))

function clockText(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return '—'
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

function shortName(file) {
  const normalized = String(file || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : normalized || '文件'
}

// 原始消息按 time.created 升序：非法时间排最后，双非法保持原序
function sortRows(rows) {
  return [...rows].sort((a, b) => {
    const va = typeof a?.time?.created === 'number' ? a.time.created : Infinity
    const vb = typeof b?.time?.created === 'number' ? b.time.created : Infinity
    if (va === Infinity && vb === Infinity) return 0
    return va - vb
  })
}

// 拉取子会话最近消息并重建渲染列表：请求序号守卫，失败给错误块与重试
async function loadMessages() {
  const sid = typeof props.node?.id === 'string' ? props.node.id : ''
  if (!sid) return
  const seq = ++reqSeq
  loading.value = true
  error.value = ''
  try {
    const client = await getOpencodeClient()
    const r = await client.message.list({ sessionID: sid, limit: MESSAGE_LIMIT, order: 'desc' })
    if (seq !== reqSeq) return
    const rows = Array.isArray(r?.data) ? r.data : []
    messages.value = extractMessages(sortRows(rows))
      .filter((m) => m.segments.length > 0)
      .map((m) => buildMessageFlow(m))
  } catch (e) {
    if (seq !== reqSeq) return
    error.value = '消息加载失败：' + (e?.message || e)
    messages.value = []
  } finally {
    if (seq === reqSeq) loading.value = false
  }
}

function openDiff(f) {
  diffFile.value = f
  diffVisible.value = true
}

// 打开抽屉或切换节点时重置隐藏开关并加载消息
// 注意：多源数组 watch（每个来源独立比较），不能用 () => [a, b] 返回新数组，
// 否则父级轮询替换 node 引用时（即便 id 不变）也会触发回调、重置消息与滚动位置
watch(
  [() => props.modelValue, () => props.node?.id],
  ([visible, id], [prevVisible, prevId]) => {
    if (!visible || !id) {
      reqSeq += 1
      loading.value = false
      return
    }
    // 同一节点重复触发不重复拉取，避免定时刷新影响已打开的会话窗口
    if (visible === prevVisible && id === prevId) return
    hideNoise.value = true
    error.value = ''
    messages.value = []
    loadMessages()
  },
  { immediate: true }
)
</script>

<style scoped>
.sub-head {
  display: flex;
  align-items: center;
  gap: 12px;
  padding-right: 24px;
  min-width: 0;
}
.sub-head-avatar {
  position: relative;
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
}
.sub-head-avatar :deep(.role-fx) {
  inset: -10px;
  width: auto;
  height: auto;
}
.sub-head-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.sub-title-row {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}
.sub-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sub-status {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}
.sub-status.st-running { color: #2563eb; }
.sub-status.st-completed { color: #16a34a; }
.sub-status.st-failed { color: #dc2626; }
.sub-status.st-waiting { color: #6b7280; }
.sub-status .st-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #2563eb;
  animation: sub-pulse 1.4s ease-out infinite;
}
.sub-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 12px;
  font-size: 12px;
  color: #6b7280;
}
.sub-role {
  color: #409eff;
  font-weight: 500;
}
.sub-id {
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}

.sub-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.sub-files {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.sub-section-label {
  flex-shrink: 0;
  padding-top: 2px;
  font-size: 12px;
  color: #6b7280;
}
.sub-file-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.sub-file-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border: 1px solid var(--am-border);
  border-radius: 6px;
  background: var(--am-bg-soft);
  color: #374151;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  transition: background 0.15s ease, border-color 0.15s ease;
}
.sub-file-chip:hover {
  background: var(--am-bg-card);
  border-color: #409eff;
}
.sub-file-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
}
.sub-file-dot.sd-added { background: #16a34a; }
.sub-file-dot.sd-modified { background: #2563eb; }
.sub-file-dot.sd-deleted { background: #dc2626; }

.sub-toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 10px;
  border-radius: 8px;
  background: #f8fafc;
  border: 1px solid #eef2f7;
}
.hide-noise-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: #4b5563;
  cursor: pointer;
}
.sub-count {
  margin-left: auto;
  font-size: 12px;
  color: #6b7280;
}

.sub-msgs {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 6px 4px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.sub-error {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 20px 0;
  font-size: 13px;
  color: #dc2626;
}
.sub-empty {
  padding: 20px 0;
  text-align: center;
  font-size: 12px;
  color: var(--am-text-muted);
}

@keyframes sub-pulse {
  0% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.55); }
  70% { box-shadow: 0 0 0 6px rgba(37, 99, 235, 0); }
  100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0); }
}

@media (prefers-reduced-motion: reduce) {
  .sub-head *,
  .sub-body * {
    animation: none !important;
  }
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底与深色文字，白天原值不变 ===== */
html.dark .sub-status.st-running {
  color: #93c5fd;
}
html.dark .sub-status.st-completed {
  color: #86efac;
}
html.dark .sub-status.st-failed {
  color: #fca5a5;
}
html.dark .sub-status.st-waiting,
html.dark .sub-meta,
html.dark .sub-section-label,
html.dark .sub-count {
  color: var(--am-text-muted);
}
html.dark .sub-file-chip {
  color: var(--am-text);
}
html.dark .sub-toolbar {
  background: var(--am-bg-soft);
  border-color: var(--am-border-soft);
}
html.dark .hide-noise-toggle {
  color: var(--am-text-secondary);
}
html.dark .sub-error {
  color: #fca5a5;
}
</style>

<style>
/* 非 scoped：el-drawer 抽屉容器拿不到组件 scope id，body 的 flex 布局用专属 class .sg-sub-drawer 限定，
   避免影响其它抽屉；消息区以 flex 自撑整屏高度，去掉旧的 calc 高度魔法数 */
.sg-sub-drawer .el-drawer__header {
  margin-bottom: 0;
  padding: 14px 20px;
  border-bottom: 1px solid var(--am-border);
}
.sg-sub-drawer .el-drawer__body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
  padding: 14px 20px 18px;
  min-height: 0;
}
</style>
