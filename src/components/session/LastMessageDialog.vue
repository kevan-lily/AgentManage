<!--
  LastMessageDialog：最后一次会话内容弹窗（2026-12-22 用户要求：详情卡不直接展示内容，改小眼睛按钮点击查看）
  - 头部：标题「最后一次会话」+ 任务标题
  - 数据：打开时拉取 client.message.list({ sessionID, limit: '8', order: 'desc' })
    → lastMessageOf 选最新一条带正文的消息（跳过思考与工具段）
  - 状态：加载中 / 暂无会话消息 / 读取失败（重试）；请求序号守卫丢弃旧响应
  - 正文：完整展示（pre-wrap 保留换行，限高内滚动），角色徽章 + 时间
  - 底部：「查看任务会话」透传 open-session（由画布转 open-node 打开子会话抽屉）
-->
<template>
  <el-dialog
    :model-value="props.modelValue"
    width="720px"
    append-to-body
    destroy-on-close
    class="sg-last-dialog"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <template #header>
      <div class="last-dialog-head">
        <span class="last-dialog-title">最后一次会话</span>
        <span class="last-dialog-task" :title="taskTitle">{{ taskTitle }}</span>
      </div>
    </template>

    <div class="last-dialog-body">
      <div v-if="loading" class="last-dialog-hint">正在读取最新会话内容…</div>
      <div v-else-if="error" class="last-dialog-hint is-error">
        <span>{{ error }}</span>
        <el-button size="small" @click="load">重试</el-button>
      </div>
      <template v-else-if="message">
        <div class="last-dialog-meta">
          <span class="last-dialog-role" :class="'is-' + message.role">{{ message.roleLabel }}</span>
          <span v-if="messageTime" class="last-dialog-time">{{ messageTime }}</span>
        </div>
        <p class="last-dialog-text">{{ message.text }}</p>
      </template>
      <div v-else class="last-dialog-hint">暂无会话消息</div>
    </div>

    <template #footer>
      <div class="last-dialog-foot">
        <el-button size="small" @click="emit('update:modelValue', false)">关闭</el-button>
        <el-button size="small" type="primary" :disabled="!sessionId" @click="openSession">查看任务会话</el-button>
      </div>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { getOpencodeClient } from '../../api/client.js'
import { lastMessageOf, formatListTime } from '../../utils/sessionGraph.js'

const props = defineProps({
  // 弹窗显隐（v-model）
  modelValue: { type: Boolean, default: false },
  // 当前任务节点（详情卡选中的子会话节点）
  node: { type: Object, default: null },
  // 页面轮询时间（毫秒时间戳）：用于时间标签口径与关系图一致
  now: { type: Number, default: 0 }
})

const emit = defineEmits(['update:modelValue', 'open-session'])

// 最新消息拉取条数：最近 8 条里选最新带正文的一条
const MSG_LIMIT = '8'
// 正文展示上限：超长截断，避免弹窗一次渲染过重
const MSG_MAX_CHARS = 4000

const loading = ref(false)
const error = ref('')
const message = ref(null)
// 请求序号守卫：关闭弹窗或切换节点后丢弃晚到的旧响应
let reqSeq = 0

const sessionId = computed(() => {
  const id = props.node?.id
  return typeof id === 'string' ? id : ''
})

const taskTitle = computed(() => {
  const title = props.node?.title
  return typeof title === 'string' && title.trim() ? title : '未命名任务'
})

const messageTime = computed(() => {
  const ts = message.value?.created
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return ''
  const now = typeof props.now === 'number' && Number.isFinite(props.now) && props.now > 0 ? props.now : Date.now()
  return formatListTime(ts, now)
})

// 拉取最新会话内容：message.list 倒序取最近几条 → lastMessageOf 选最新带正文消息
async function load() {
  const sid = sessionId.value
  const seq = ++reqSeq
  error.value = ''
  message.value = null
  if (!sid) {
    loading.value = false
    return
  }
  loading.value = true
  try {
    const client = await getOpencodeClient()
    const r = await client.message.list({ sessionID: sid, limit: MSG_LIMIT, order: 'desc' })
    if (seq !== reqSeq) return
    const rows = Array.isArray(r?.data) ? r.data : []
    message.value = lastMessageOf(rows, MSG_MAX_CHARS)
  } catch (e) {
    if (seq !== reqSeq) return
    error.value = '最新会话读取失败：' + (e?.message || e)
  } finally {
    if (seq === reqSeq) loading.value = false
  }
}

function openSession() {
  if (!sessionId.value) return
  emit('open-session', props.node)
  emit('update:modelValue', false)
}

// 打开弹窗或切换节点时拉取最新内容；关闭时作废在途请求
// watch 回调在 immediate 首轮 oldValue 为 undefined，解构前先做数组判定
watch(
  [() => props.modelValue, () => props.node?.id],
  (next, prev) => {
    const visible = next[0]
    const sid = next[1]
    const prevVisible = Array.isArray(prev) ? prev[0] : false
    const prevSid = Array.isArray(prev) ? prev[1] : ''
    if (!visible) {
      reqSeq += 1
      loading.value = false
      return
    }
    if (!prevVisible || sid !== prevSid) load()
  },
  { immediate: true }
)
</script>

<style scoped>
.last-dialog-head {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.last-dialog-title {
  flex: none;
  font-size: 15px;
  font-weight: 600;
  color: #8a6508;
}
.last-dialog-task {
  font-size: 13px;
  color: #475569;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.last-dialog-body {
  min-height: 120px;
}
.last-dialog-meta {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
  font-size: 12px;
  color: #94a3b8;
}
.last-dialog-role {
  padding: 1px 8px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
  font-weight: 600;
}
.last-dialog-role.is-assistant {
  background: #e0f2fe;
  color: #0369a1;
}
.last-dialog-role.is-user {
  background: #fef3c7;
  color: #92400e;
}
.last-dialog-text {
  margin: 0;
  max-height: 52vh;
  overflow: auto;
  padding: 10px 12px;
  border: 1px solid #eef2f7;
  border-radius: 10px;
  background: #f8fafc;
  font-size: 13px;
  line-height: 1.7;
  color: #1f2937;
  white-space: pre-wrap;
  word-break: break-word;
}
.last-dialog-hint {
  padding: 18px 0;
  text-align: center;
  font-size: 13px;
  color: #94a3b8;
}
.last-dialog-hint.is-error {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  color: #b91c1c;
}
.last-dialog-foot {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底与深色文字，白天原值不变 ===== */
html.dark .last-dialog-title {
  color: #fcd34d;
}
html.dark .last-dialog-task {
  color: var(--am-text-secondary);
}
html.dark .last-dialog-meta,
html.dark .last-dialog-hint {
  color: var(--am-text-muted);
}
html.dark .last-dialog-role {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .last-dialog-role.is-assistant {
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
}
html.dark .last-dialog-role.is-user {
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
html.dark .last-dialog-text {
  border-color: var(--am-border-soft);
  background: var(--am-bg-soft);
  color: var(--am-text);
}
html.dark .last-dialog-hint.is-error {
  color: #fca5a5;
}
</style>
