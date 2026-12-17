<!--
  SessionConversationDrawer：任务卡会话抽屉（Task 5，平台内闭环；2026-12-16 改版）
  - 结构：默认 76% 宽 el-drawer（可一键全屏）+ #header 信息区（标题 / 队长 / 目录 / 自动刷新状态 /
    刷新、全屏按钮）+ 消息流 flex 自撑剩余高度内部滚动 + #footer 输入区（附件 chips + textarea + 发送）
  - 数据：抽屉打开（或切换会话）时经 client.message.list({ sessionID, limit: '200', order: 'desc' })
    自拉最新 200 条（倒序取最新一页，再按 time.created 升序排回来——长会话也不会只看到最早那 200 条）；
    打开期间每 10 秒自动增量拉最新 30 条并按 id 归并；快速切换会话时旧响应按请求序号丢弃
  - 渲染：正文走 marked（gfm + breaks）渲染 markdown；```mermaid 代码块交给 mermaid 懒加载画图
    （库加载失败降级成原始代码块）；```openui-lang 围栏解析成组件树渲染成只读 UI 预览
    （Stack/Row/Card/Badge/Callout/KeyValue/Table/Steps/Progress/Stat/Details 等有映射，
    Button/未知组件显示灰色只读摘要标签；解析失败或含未知语法回落可折叠原文，内容不丢）；
    消息按 segments 原顺序渲染「思考过程 → 工具调用 → 正文」：reasoning 渲染成默认展开的浅灰
    思考块（💭 思考过程），tool 逐行显示 🔧 名称与未执行红字，text 走既有 markdown/mermaid/openui 分段；
    过滤条件按 m.segments.length > 0（只有 reasoning 或只有 tool 的消息也显示）
  - 只读门禁（2026-12-17 用户拍板）：会话指令统一由首席技术官（CTO_AGENT_ID='lizhengkai_skill'）发起。
    打开抽屉时 session.get 读回实际执行者：为空则 switchAgent 到首席技术官可续聊；是首席技术官可续聊；
    其它 agent 只读（隐藏输入区与可点选项、头部显示「只读」标记），onSend / onPickOption 首行 double guard
  - 可点选项：助手消息里的 ```options 围栏（JSON 或「标签|说明」行）渲染成按钮；
    没有围栏时兜底解析消息结尾的短列表（2~6 项、每项 ≤ 60 字）。点按钮即把该选项文案发送出去，
    之后更早的选项按钮置灰（只认最后一条用户消息之后的那批，避免误点历史问题）
  - 附件：选文件 / 拖入 / 粘贴图片，前端读成 data URL 后随 session.prompt 的 files 一起发送
    （服务端支持 data: URI，单文件上限 20MB，前端拦 10MB 留出 base64 膨胀余量）
  - 续聊：client.session.prompt({ sessionID, text, files? })，不带 agents
    （SessionPromptInput.agents 是 agent 附件语义，不决定执行者）；执行者门禁由 alignSessionAgent 判定
    （仅首席技术官会话可发送）；
    发送中按钮 :loading + 输入 :disabled 防重复提交，成功后清空输入与附件并重拉消息流
-->
<template>
  <el-drawer
    :model-value="props.modelValue"
    :size="drawerSize"
    class="conv-drawer"
    :with-header="true"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <!-- 头部信息区：标题 + 队长 / 目录 / 发起时间 + 自动刷新状态 + 刷新 / 全屏按钮 -->
    <template #header>
      <div class="drawer-head">
        <div class="drawer-head-info">
          <span class="drawer-title">{{ props.sessionTitle || '（无标题会话）' }}</span>
          <span class="drawer-meta">
            队长：{{ props.leaderName || '未知' }} · {{ directoryName(props.directory) }}
            <template v-if="props.sessionTime"> · 发起：{{ formatClock(props.sessionTime) }}</template>
          </span>
        </div>
        <div class="drawer-head-tools">
          <el-tag v-if="!canSend" size="small" type="info" class="readonly-tag" title="该会话执行者非首席技术官，仅展示操作轨迹与思考过程">只读</el-tag>
          <span class="auto-chip" :title="autoRefreshTitle">
            <i class="auto-dot" />{{ sending ? '发送中暂停刷新' : '10 秒自动刷新' }}
          </span>
          <span class="msg-count">{{ messages.length }} 条对话</span>
          <el-button size="small" :loading="loading" :disabled="sending" @click="loadMessages">刷新</el-button>
          <el-button size="small" @click="toggleFullscreen">{{ fullscreen ? '还原' : '全屏' }}</el-button>
        </div>
      </div>
    </template>

    <!-- 消息流：flex 自撑剩余高度内部滚动；滚动位置由用户掌控（不在底部时不强行拉回） -->
    <div ref="msgsBox" v-loading="loading" class="drawer-msgs" @scroll="onScroll">
      <template v-if="messages.length > 0">
        <div v-for="(m, mi) in messages" :key="m.id" class="msg-item" :class="m.role">
          <div class="msg-head">
            <span class="msg-role">{{ m.role === 'user' ? '用户' : '助手' }}</span>
            <span class="msg-clock">{{ formatClock(m.created) }}</span>
          </div>
          <!-- 消息按 segments 原顺序渲染有序流（思考过程 → 工具调用 → 正文）：
               reasoning 默认展开浅灰思考块；tool 逐行名称+未执行红字；text 走既有分段渲染
               （mermaid 单独画 / openui 只读预览 / 其余 md html；失败回落折叠原文，内容不丢） -->
          <template v-for="(step, fi) in m.flow" :key="m.id + '-step-' + fi">
            <details v-if="step.kind === 'reasoning'" class="seg-reasoning" open>
              <summary class="seg-reasoning-summary">💭 思考过程</summary>
              <div class="seg-reasoning-body">{{ step.text }}</div>
            </details>
            <div v-else-if="step.kind === 'tool'" class="seg-tool">
              🔧 {{ step.name }}<span v-if="!step.executed" class="seg-tool-une">（未执行）</span>
            </div>
            <template v-else>
              <template v-for="(seg, si) in step.parts" :key="m.id + '-seg-' + fi + '-' + si">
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
          <!-- 可点选项：仅首席技术官会话可发送；点击即发送该选项文案；历史选项（之后已有用户发言）置灰 -->
          <div v-if="canSend && m.choices && m.choices.options.length > 0" class="msg-choices">
            <div v-if="m.choices.question" class="choices-question">{{ m.choices.question }}</div>
            <button
              v-for="(opt, oi) in m.choices.options"
              :key="m.id + '-opt-' + oi"
              type="button"
              class="choice-btn"
              :class="{ 'is-reco': opt.recommended }"
              :disabled="!canPick(mi)"
              :title="canPick(mi) ? '点击直接发送该选项' : '该选项已过期（后面已有新对话）'"
              @click="onPickOption(opt)"
            >
              <span class="choice-label">{{ opt.label }}</span>
              <span v-if="opt.description" class="choice-desc">{{ opt.description }}</span>
            </button>
            <div class="choices-hint">点击即发送该选项，也可以在下方输入框补充条件</div>
          </div>
        </div>
      </template>
      <el-empty v-else-if="!loading" description="暂无消息" :image-size="70" />
    </div>

    <!-- 输入区置底（仅首席技术官会话渲染）：附件 chips + 文件选择 + textarea（Ctrl+Enter 发送） + 发送按钮 -->
    <template v-if="canSend" #footer>
      <div class="drawer-send" @dragover.prevent="dragging = true" @dragleave="dragging = false" @drop.prevent="onDrop">
        <div v-if="draftFiles.length" class="file-chips">
          <span v-for="(f, fi) in draftFiles" :key="f.name + '-' + fi" class="file-chip">
            <span class="file-name" :title="f.name">{{ f.name }}</span>
            <span class="file-size">{{ formatSize(f.size) }}</span>
            <button type="button" class="file-remove" title="移除附件" @click="removeFile(fi)">×</button>
          </span>
        </div>
        <div class="drawer-input" :class="{ 'is-dragover': dragging }">
          <input ref="fileInputRef" class="hidden-file-input" type="file" multiple @change="onFilesPicked" />
          <el-button text class="attach-btn" :disabled="sending" title="添加附件（也可粘贴或拖入文件）" @click="pickFiles">
            📎
          </el-button>
          <el-input
            v-model="draft"
            type="textarea"
            :rows="3"
            :disabled="sending"
            placeholder="输入续聊内容（Ctrl+Enter 发送，可粘贴图片或拖入文件）"
            @keydown.ctrl.enter="onSend"
            @paste="onPaste"
          />
          <el-button type="primary" :loading="sending" :disabled="sending || (!draft.trim() && !draftFiles.length)" @click="onSend">
            发送
          </el-button>
        </div>
      </div>
    </template>
  </el-drawer>
</template>

<script setup>
import { computed, h, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import {
  ElAlert,
  ElCollapse,
  ElCollapseItem,
  ElDescriptions,
  ElDescriptionsItem,
  ElProgress,
  ElStep,
  ElSteps,
  ElTable,
  ElTableColumn,
  ElTag
} from 'element-plus'
import { getOpencodeClient } from '../../api/client.js'
import { extractMessages } from '../../utils/sessionmessage.js'
import { buildMessageContent, isOpenuiNode, renderMarkdown } from '../../utils/sessionMarkdown.js'

const props = defineProps({
  // v-model 开关：抽屉显示隐藏
  modelValue: { type: Boolean, default: false },
  // 会话 id：抽屉据此拉消息流 / 发续聊消息。
  // 名字必须是小写 d 的 sessionId，不能写成 sessionID：模板侧 TaskCard 用 kebab 写法
  // :session-id 绑定，Vue 把 "session-id" 驼峰化成 "sessionId" 后再匹配声明；
  // 声明写成 sessionID 时两者比较不相等（大小写敏感），值静默落进 attrs，
  // props.sessionId 恒为空串 → loadMessages / onSend 首行守卫直接 return，
  // 抽屉永远「暂无消息」、发送按钮点了没反应（2026-12-16 用户反馈的就是这个）。
  sessionId: { type: String, default: '' },
  // 头部展示：会话标题 / 项目目录 / 队长 agent 名（TaskCard 侧已完成 id→name 映射）/ 发起时间
  sessionTitle: { type: String, default: '' },
  directory: { type: String, default: '' },
  leaderName: { type: String, default: '' },
  // 队长的 agent id（= GET /api/agent 的 Agent.ID，工位 id）。display 用 leaderName（可能是昵称），
  // 切会话执行者（session.switchAgent）必须用 id，两者不能混用；缺省时退回 leaderName
  leaderAgentId: { type: String, default: '' },
  // 会话发起时间（毫秒时间戳，TaskCard 会话记录的 createdAt）：头部展示；0 时不展示该段
  sessionTime: { type: Number, default: 0 }
})
const emit = defineEmits(['update:modelValue', 'session-activity'])

// 自动刷新周期：用户 2026-12-16 指定 10 秒
const AUTO_REFRESH_MS = 10000
// 首次 / 手动刷新拉最新 200 条（服务端上限 200）；自动刷新只拉最新 30 条做增量归并
const FULL_LIMIT = '200'
const RECENT_LIMIT = '30'
// 附件上限：服务端单文件 20MB（含 base64 膨胀），前端拦 10MB；一次最多 5 个
const MAX_FILE_BYTES = 10 * 1024 * 1024
const MAX_FILE_COUNT = 5
// 会话指令统一由首席技术官岗位发起（2026-12-17 用户拍板）：只有该执行者的会话可续聊发送
const CTO_AGENT_ID = 'lizhengkai_skill'

const loading = ref(false)
const sending = ref(false)
const fullscreen = ref(false)
const messages = ref([]) // 渲染用消息：[{ id, role, created, texts, tools, segments, flow, choices }]
// 会话实际执行者：加载前为空串（保守只读）；仅等于 CTO_AGENT_ID 时可发送
const sessionAgent = ref('')
const canSend = computed(() => sessionAgent.value === CTO_AGENT_ID)
const draft = ref('')
const draftFiles = ref([]) // 待发送附件：[{ name, size, dataUrl }]
const dragging = ref(false)
const msgsBox = ref(null) // 消息流容器：滚底 / 滚动位置判断
const fileInputRef = ref(null)
const lastRefreshAt = ref(0) // 最近一次拉取成功的时间（头部 chip 的 title 提示）

// 服务端原始消息（按 id 归并、时间升序）：增量刷新只补这一层，渲染层每次重建
let rawRows = []
// 消息拉取请求序号：快速切换会话（A→B）时 A 的慢响应晚到不得覆盖 B 的消息流
let msgReqSeq = 0
// 自动刷新定时器：抽屉关闭即清，避免后台空转
let refreshTimer = null
// 用户是否停在消息流底部：不在底部时增量刷新不抢滚动位置
let stickToBottom = true

// 抽屉宽度：默认 76%（用户 2026-12-16 拍板），全屏时占满
const drawerSize = computed(() => (fullscreen.value ? '100%' : '76%'))

// 自动刷新状态提示（鼠标悬停 chip 时看最近一次拉取时间）
const autoRefreshTitle = computed(() =>
  lastRefreshAt.value ? '最近刷新：' + formatClock(lastRefreshAt.value) : '打开抽屉后每 10 秒自动拉取新消息'
)

// 最后一条用户消息下标：只有它之后的助手选项可点（历史选项置灰，防误点旧问题）
const lastUserIndex = computed(() => {
  for (let i = messages.value.length - 1; i >= 0; i -= 1) {
    if (messages.value[i].role === 'user') return i
  }
  return -1
})

function canPick(index) {
  return !sending.value && index > lastUserIndex.value
}

// 原始消息按 time.created 升序：created 缺失（非数值）排最后；双缺失返回 0 防 NaN
function sortRows(rows) {
  return rows.sort((a, b) => {
    const va = typeof a?.time?.created === 'number' ? a.time.created : Infinity
    const vb = typeof b?.time?.created === 'number' ? b.time.created : Infinity
    if (va === Infinity && vb === Infinity) return 0
    return va - vb
  })
}

// 增量归并：同 id 以新数据覆盖（服务端会补全执行中的工具状态），新 id 追加
function mergeRows(rows) {
  const map = new Map(rawRows.map((r) => [r.id, r]))
  for (const r of rows) {
    if (r && r.id) map.set(r.id, r)
  }
  rawRows = [...map.values()]
}

// 重建渲染层：排序 → extractMessages → 过滤空气泡 → 按 segments 原顺序构造有序流 flow + choices。
// 过滤空气泡：m.segments.length > 0（只有 reasoning 或只有 tool 的消息也显示，不再被过滤成空气泡）。
// flow 步骤：reasoning → 思考块；tool → 工具行（名称 + executed 状态）；text → 该段走既有
// buildMessageContent 展开成 markdown/mermaid/openui 分段（选项解析仍按整条消息 text 段 join）
function rebuildMessages() {
  const rows = sortRows([...rawRows])
  messages.value = extractMessages(rows)
    .filter((m) => m.segments.length > 0)
    .map((m) => {
      const flow = []
      for (const seg of m.segments) {
        if (seg.type === 'reasoning') {
          if (seg.text) flow.push({ kind: 'reasoning', text: seg.text })
        } else if (seg.type === 'tool') {
          flow.push({ kind: 'tool', name: seg.name || '工具', executed: seg.executed !== false })
        } else if (seg.type === 'text') {
          const { segments: parts } = buildMessageContent(seg.text)
          flow.push({ kind: 'text', parts })
        }
      }
      const { choices } = buildMessageContent(m.texts.join('\n\n'))
      return { ...m, flow, choices: m.role === 'assistant' ? choices : null }
    })
}

// 滚到底（keepIfNearBottom：用户没停在底部时不动，避免抢滚动位置）
function scrollToBottom(force = false) {
  const box = msgsBox.value
  if (!box) return
  if (!force && !stickToBottom) return
  box.scrollTop = box.scrollHeight
  stickToBottom = true
}

// 滚动监听：距底部 80px 内视为「在看最新」，之后增量刷新才自动滚底
function onScroll() {
  const box = msgsBox.value
  if (!box) return
  stickToBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80
}

// 拉消息流：client.message.list（倒序取最新一页）→ 归并 → 重建 → 画流程图 → 滚底。
// 写回 / 报错降级 / 复位 loading 三出口全按请求序号守卫。
// 返回布尔值：成功拉到并写回 messages 返回 true；sessionID 缺失、stale 丢弃（seq 不匹配）、
// catch 失败均返回 false（watch 调用处不消费返回值；onSend 靠它判断是否回传 session-activity）
async function loadMessages() {
  if (!props.sessionId) return false
  const seq = ++msgReqSeq
  loading.value = true
  try {
    const client = await getOpencodeClient()
    const r = await client.message.list({ sessionID: props.sessionId, limit: FULL_LIMIT, order: 'desc' })
    if (seq !== msgReqSeq) return false // 响应回来时已有更新的请求在途，丢弃本次结果
    const rows = Array.isArray(r?.data) ? r.data : []
    rawRows = []
    mergeRows(rows)
    rebuildMessages()
    await nextTick()
    renderMermaidBlocks()
    scrollToBottom(true)
    lastRefreshAt.value = Date.now()
    return true
  } catch (e) {
    if (seq !== msgReqSeq) return false // stale 响应不弹错（用户已切到别的会话）
    ElMessage.error('拉取会话消息失败: ' + (e.message || e))
    return false
  } finally {
    if (seq === msgReqSeq) loading.value = false // stale 响应不复位新请求的 loading
  }
}

// 10 秒自动刷新：只拉最新 30 条做增量归并；发送中跳过（发送完成后 onSend 自己会全量重拉）
async function refreshLatest() {
  if (!props.sessionId || sending.value) return
  const seq = ++msgReqSeq
  try {
    const client = await getOpencodeClient()
    const r = await client.message.list({ sessionID: props.sessionId, limit: RECENT_LIMIT, order: 'desc' })
    if (seq !== msgReqSeq) return
    const rows = Array.isArray(r?.data) ? r.data : []
    if (rows.length === 0) return
    mergeRows(rows)
    rebuildMessages()
    await nextTick()
    renderMermaidBlocks()
    scrollToBottom()
    lastRefreshAt.value = Date.now()
  } catch (e) {
    // 自动刷新失败不打扰用户（不弹 toast），只在控制台留痕；下一轮会再试
    console.warn('[SessionConversationDrawer] 自动刷新失败:', e?.message || e)
  } finally {
    if (seq === msgReqSeq) loading.value = false
  }
}

function stopAutoRefresh() {
  if (refreshTimer) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
}

function startAutoRefresh() {
  stopAutoRefresh()
  refreshTimer = setInterval(refreshLatest, AUTO_REFRESH_MS)
}

// 会话执行者只读门禁（2026-12-17 用户拍板）：会话指令统一由首席技术官发起。
// 打开抽屉时读 session.get 记录实际执行者 sessionAgent：
// - info.agent 为空（历史未指定执行者的旧会话）→ switchAgent 到 CTO_AGENT_ID 并置可发送；
// - info.agent 已是 CTO_AGENT_ID → 可发送；
// - info.agent 是其它 agent → 不切换，只读（不再按 leaderAgentId/leaderName 切人）；
// - 失败保持 sessionAgent 空串 → 只读，只 console.warn 不弹 toast。
async function alignSessionAgent() {
  if (!props.sessionId) return
  const sid = props.sessionId
  try {
    const client = await getOpencodeClient()
    const info = await client.session.get({ sessionID: sid })
    if (props.sessionId !== sid) return // 切会话后旧响应丢弃，防串台
    sessionAgent.value = info?.agent || ''
    if (!info?.agent) {
      await client.session.switchAgent({ sessionID: props.sessionId, agent: CTO_AGENT_ID })
      if (props.sessionId !== sid) return
      sessionAgent.value = CTO_AGENT_ID
    }
  } catch (e) {
    console.warn('[SessionConversationDrawer] 会话执行者读取失败（保持只读）:', e?.message || e)
  }
}

// 打开 / 切换会话时重置状态并首拉（抽成函数，让 watch 回调保持短小）
function resetAndLoad() {
  rawRows = []
  messages.value = []
  sessionAgent.value = '' // 切会话保守只读：等新会话 session.get 回来再判定
  draftFiles.value = []
  stickToBottom = true
  loadMessages()
  alignSessionAgent()
  startAutoRefresh()
}

// 抽屉打开（或切换会话）时拉取消息。
// immediate 必须有：TaskCard 用 v-if="conversationSession" 懒挂载本组件，用户点会话行时
// conversationSession 与 conversationVisible 在同一次更新里置值，组件创建时 modelValue 已经是 true、
// sessionId 已定值——非 immediate 的 watch 只在「之后」变化时回调，首次挂载不会执行 loadMessages，
// 抽屉就一直停在「暂无消息」。
watch(
  () => [props.modelValue, props.sessionId],
  ([visible, sid]) => {
    stopAutoRefresh()
    if (visible && sid) resetAndLoad()
  },
  { immediate: true }
)

// 关闭抽屉时停掉定时器，避免后台持续请求
onBeforeUnmount(stopAutoRefresh)

// ===== 流程图渲染（mermaid 懒加载：独立分块，不进首屏） =====
let mermaidPromise = null

function loadMermaid() {
  if (!mermaidPromise) {
    mermaidPromise = import('mermaid')
      .then((mod) => {
        const mermaid = mod.default
        // startOnLoad false：由我们按节点手动 render；securityLevel strict 防脚本注入
        mermaid.initialize({ startOnLoad: false, theme: 'default', securityLevel: 'strict' })
        return mermaid
      })
      .catch((e) => {
        console.warn('[SessionConversationDrawer] 流程图库加载失败:', e?.message || e)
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
  const box = msgsBox.value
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
        const { svg } = await mermaid.render('mermaid-' + Date.now() + '-' + index, code)
        node.innerHTML = svg
      } catch (e) {
        node.innerHTML = '<pre class="mermaid-fallback">' + escapeHtml(code) + '</pre>'
        console.warn('[SessionConversationDrawer] 流程图渲染失败:', e?.message || e)
      }
    }
    index += 1
    node.dataset.rendered = '1'
    delete node.dataset.rendering
  }
}

// ===== openui-lang UI 预览 =====
// 把 parseOpenuiProgram 解析出的组件树渲染成只读 VNode 树。原则：
//   - 只读预览：Button / Choice / Input 一律不可交互，只显示组件名与参数摘要；
//   - 内容安全：除 Text 正文走与消息正文同一套 marked 渲染（信任级别与既有 v-html 段一致）外，
//     其余用户字符串全部走文本插值（Vue 自动转义），绝不当 HTML 插入；
//   - 内容不丢：未知组件、缺参数、结构怪一律回落灰色只读小标签（ouUnknown），不报错不吞内容。
// ouRenderNode 递归产出 VNode；OuNode 只是模板入口的函数式组件（props: ['node']）。
const OU_TAG_TYPES = { success: 'success', warning: 'warning', error: 'danger', danger: 'danger', info: 'info', primary: 'primary' } // el-tag 的 type（error 在 el-tag 里叫 danger）
const OU_ALERT_TYPES = { success: 'success', warning: 'warning', error: 'error', danger: 'error', info: 'info', primary: 'info' } // el-alert 的 type（原生认 error）
const OU_STEP_STATUS = new Set(['wait', 'process', 'finish', 'error', 'success']) // el-step 合法 status，非法省略交给默认

// 参数值摘要（灰标签与悬浮提示用）：浅层字符串化，节点显示为 Component(参数…)，嵌套超一层折叠
function ouBrief(value, depth = 0) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (isOpenuiNode(value)) return ouSummarize(value)
  if (Array.isArray(value)) return depth > 0 ? '[…]' : '[' + value.map((v) => ouBrief(v, depth + 1)).join(', ') + ']'
  if (typeof value === 'object') return depth > 0 ? '{…}' : '{' + Object.entries(value).map(([k, v]) => k + ': ' + ouBrief(v, depth + 1)).join(', ') + '}'
  return String(value)
}

// 节点 → `组件名(参数摘要)`；limit 截断展示长度（title 用大一点的额度看全文）
function ouSummarize(node, limit = 90) {
  const inner = (node.args || []).map((a) => ouBrief(a)).join(', ')
  const text = node.component + '(' + inner + ')'
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text
}

// 取 args 里第一个字符串（Text/Card 标题、Badge 文案等）；skipSet 里的词（如 tone）跳过
function ouFirstString(args, skipSet) {
  for (const a of args) {
    if (typeof a === 'string' && (!skipSet || !skipSet.has(a.trim().toLowerCase()))) return a
  }
  return ''
}

// 拆出 tone 字符串（命中 toneMap 的第一个）与其余参数：Badge/Callout 两种参数写法都兼容
// （tone 在前在后都行：Badge("文本","success") 与 Badge("success","文本")）
function ouSplitTone(args, toneMap) {
  let tone = ''
  const rest = []
  for (const a of args) {
    const key = typeof a === 'string' ? a.trim().toLowerCase() : ''
    if (!tone && key && Object.prototype.hasOwnProperty.call(toneMap, key)) {
      tone = toneMap[key]
      continue
    }
    rest.push(a)
  }
  return { tone, rest }
}

function ouFirstArray(args) {
  for (const a of args) if (Array.isArray(a)) return a
  return null
}

// 第一个「用户写的普通对象参数」（排除组件节点本身）
function ouFirstObject(args) {
  for (const a of args) {
    if (a !== null && typeof a === 'object' && !Array.isArray(a) && !isOpenuiNode(a)) return a
  }
  return null
}

function ouFirstNumber(args) {
  for (const a of args) if (typeof a === 'number' && Number.isFinite(a)) return a
  return null
}

// KeyValue 数据源：对象参数的键值对，或数组参数里的对象 / [标签, 值] 二元项；最多收 30 对
function ouKeyValuePairs(args) {
  const pairs = []
  const push = (label, value) => {
    const l = String(label ?? '').trim()
    if (!l) return
    pairs.push({ label: l, value: typeof value === 'string' ? value : JSON.stringify(value) ?? '' })
  }
  for (const a of args) {
    if (a !== null && typeof a === 'object' && !Array.isArray(a) && !isOpenuiNode(a)) {
      for (const [k, v] of Object.entries(a)) push(k, v)
    } else if (Array.isArray(a)) {
      for (const item of a) {
        if (Array.isArray(item) && item.length >= 2) push(item[0], item[1])
        else if (item !== null && typeof item === 'object' && !isOpenuiNode(item)) {
          for (const [k, v] of Object.entries(item)) push(k, v)
        }
      }
    }
  }
  return pairs.slice(0, 30)
}

// Table 数据源：columns 取第一个字符串数组（或对象 columns/headers 字段），rows 取
// 「数组的数组」（或对象 rows 字段）；行与列数对齐（缺补空串），列≤12、行≤50 防撑爆
function ouTableData(args) {
  let columns = null
  let rows = null
  for (const a of args) {
    if (Array.isArray(a)) {
      if (!columns && a.length > 0 && a.every((x) => typeof x === 'string')) columns = a
      else if (!rows && a.length > 0 && a.every((x) => Array.isArray(x))) rows = a
    } else if (a !== null && typeof a === 'object' && !isOpenuiNode(a)) {
      if (!columns && Array.isArray(a.columns)) columns = a.columns.filter((x) => typeof x === 'string')
      if (!columns && Array.isArray(a.headers)) columns = a.headers.filter((x) => typeof x === 'string')
      if (!rows && Array.isArray(a.rows)) rows = a.rows
    }
  }
  if (!rows) return null
  if (!columns || columns.length === 0) {
    const width = rows.reduce((w, r) => Math.max(w, Array.isArray(r) ? r.length : 1), 0)
    columns = Array.from({ length: width || 1 }, (_v, i) => '列' + (i + 1))
  }
  const data = rows.map((r) => {
    const cells = Array.isArray(r) ? r : [r]
    const row = {}
    columns.forEach((_c, i) => {
      row['ouc' + i] = cells[i] === undefined || cells[i] === null ? '' : String(cells[i])
    })
    return row
  })
  return { columns: columns.slice(0, 12), rows: data.slice(0, 50) }
}

// Button / 未知组件：灰色只读小标签（组件名 + 参数摘要），title 给更长额度看全文
function ouUnknown(node) {
  const text = ouSummarize(node, 90)
  return h('span', { class: 'ou-unknown', title: ouSummarize(node, 400) }, text)
}

// 递归渲染：openui 节点 → VNode（children 由解析器展平过，这里只按 component 分发）
function ouRenderNode(node) {
  if (!isOpenuiNode(node)) {
    return h('span', { class: 'ou-unknown' }, String(node ?? '')) // 防御：children 理论上只有节点
  }
  const children = node.children || []
  switch (node.component) {
    case 'Stack': // 纵向 flex
      return h('div', { class: 'ou-stack' }, children.map(ouRenderNode))
    case 'Row': // 横向 flex，可换行
      return h('div', { class: 'ou-row' }, children.map(ouRenderNode))
    case 'Card': { // 第一个字符串参数为标题
      const title = ouFirstString(node.args)
      return h('div', { class: 'ou-card' }, [
        title ? h('div', { class: 'ou-card-head' }, title) : null,
        h('div', { class: 'ou-card-body' }, children.map(ouRenderNode))
      ].filter(Boolean))
    }
    case 'Text': { // 正文按 markdown 渲染（breaks 保留换行）；无字符串参数回落灰标签
      const body = ouFirstString(node.args)
      if (!body) return ouUnknown(node)
      return h('div', { class: 'ou-text', innerHTML: renderMarkdown(body) })
    }
    case 'Badge': { // tone 映射 el-tag type；缺省 tone 不传 type（默认样式）
      const { tone, rest } = ouSplitTone(node.args, OU_TAG_TYPES)
      const label = rest.find((a) => typeof a === 'string' || typeof a === 'number')
      const type = tone || undefined
      return h(ElTag, { type, size: 'small' }, () => (label === undefined ? node.component : String(label)))
    }
    case 'Callout': { // el-alert；children 优先当正文，没有就用第二个字符串参数
      const { tone, rest } = ouSplitTone(node.args, OU_ALERT_TYPES)
      const strings = rest.filter((a) => typeof a === 'string')
      const slot = children.length > 0 ? () => children.map(ouRenderNode) : undefined
      return h(
        ElAlert,
        {
          type: tone || 'info',
          title: strings[0] || node.component,
          description: slot ? undefined : strings[1] || undefined,
          closable: false,
          showIcon: true
        },
        slot
      )
    }
    case 'KeyValue': { // el-descriptions（单列带边框）
      const pairs = ouKeyValuePairs(node.args)
      if (pairs.length === 0) return ouUnknown(node)
      return h(ElDescriptions, { column: 1, border: true, size: 'small' }, () =>
        pairs.map((p, i) => h(ElDescriptionsItem, { key: i, label: p.label }, () => p.value))
      )
    }
    case 'Table': { // el-table（列名 + 行数据）
      const table = ouTableData(node.args)
      if (!table) return ouUnknown(node)
      return h(ElTable, { data: table.rows, size: 'small', class: 'ou-table' }, () =>
        table.columns.map((label, i) => h(ElTableColumn, { key: i, prop: 'ouc' + i, label }))
      )
    }
    case 'Steps': { // el-steps（气泡偏窄用纵向）；items 的 title/description/status，
      // status 只认合法值，非法省略；markdown 字段按派单约定当 description 展示
      const items = ouFirstArray(node.args) || ouFirstObject(node.args)?.items
      if (!Array.isArray(items) || items.length === 0) return ouUnknown(node)
      const steps = items.map((it) => {
        const o = it !== null && typeof it === 'object' && !Array.isArray(it) ? it : { title: String(it ?? '') }
        const step = { title: String(o.title ?? o.label ?? '').trim() }
        const desc = String(o.description ?? o.markdown ?? o.text ?? '').trim()
        if (desc) step.description = desc
        const st = String(o.status ?? '').trim().toLowerCase()
        if (OU_STEP_STATUS.has(st)) step.status = st
        return step
      })
      return h(ElSteps, { direction: 'vertical', class: 'ou-steps' }, () =>
        steps.map((s, i) => h(ElStep, { key: i, ...s }))
      )
    }
    case 'Progress': { // el-progress：数字参数（或对象 value/percentage），clamp 到 0~100
      const obj = ouFirstObject(node.args)
      let pct = ouFirstNumber(node.args)
      if (pct === null && obj) {
        pct = typeof obj.value === 'number' ? obj.value : typeof obj.percentage === 'number' ? obj.percentage : null
      }
      if (pct === null) return ouUnknown(node)
      return h(ElProgress, { percentage: Math.min(100, Math.max(0, pct)) })
    }
    case 'Stat': { // 数字卡：第一个字符串是标签，第一个数字（或对象 value）是数值
      const obj = ouFirstObject(node.args)
      let label = ouFirstString(node.args)
      let value = ouFirstNumber(node.args)
      if (obj) {
        label = label || String(obj.label ?? obj.title ?? obj.name ?? '')
        if (value === null && obj.value !== undefined) value = obj.value
      }
      if (!label && (value === null || value === undefined)) return ouUnknown(node)
      return h('div', { class: 'ou-stat' }, [
        h('div', { class: 'ou-stat-label' }, label),
        h('div', { class: 'ou-stat-value' }, value === null || value === undefined ? '—' : String(value))
      ])
    }
    case 'Details': { // el-collapse 单项：第一个字符串参数是标题，children 是内容
      const title = ouFirstString(node.args) || '详情'
      if (children.length === 0) return ouUnknown(node)
      return h(ElCollapse, { class: 'ou-details' }, () => h(ElCollapseItem, { title }, () => children.map(ouRenderNode)))
    }
    default: // Button / Choice / Input / DateInput / Slider / Series / 未知组件：只读灰标签
      return ouUnknown(node)
  }
}

// 模板入口（函数式组件）：整个 openui 段渲染成一颗 VNode 树
const OuNode = (props) => ouRenderNode(props.node)
OuNode.props = ['node']

// ===== 可点选项 =====
// 点选项 = 把该选项文案发出去：写进 draft 后直接走 onSend（发送/清空/重拉/回传全流程复用一条路径）
function onPickOption(option) {
  if (!canSend.value) return
  if (sending.value) return
  const label = String(option?.value || option?.label || '').trim()
  if (!label) return
  draft.value = label
  onSend()
}

// ===== 附件 =====
function pickFiles() {
  fileInputRef.value?.click()
}

async function onFilesPicked(ev) {
  const files = [...(ev.target.files || [])]
  ev.target.value = '' // 清空选择：同一个文件连续选两次也能触发 change
  await addFiles(files)
}

function onDrop(ev) {
  dragging.value = false
  const files = [...(ev.dataTransfer?.files || [])]
  if (files.length > 0) addFiles(files)
}

function onPaste(ev) {
  const files = [...(ev.clipboardData?.files || [])]
  if (files.length === 0) return
  // 粘贴图片：阻止默认，避免把图片同时插进 textarea（textarea 插不进二进制，只是保险）
  ev.preventDefault()
  addFiles(files)
}

function readAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(reader.error || new Error('读取失败'))
    reader.readAsDataURL(file)
  })
}

async function addFiles(files) {
  for (const file of files) {
    if (draftFiles.value.length >= MAX_FILE_COUNT) {
      ElMessage.warning('一次最多发送 ' + MAX_FILE_COUNT + ' 个附件')
      break
    }
    if (file.size > MAX_FILE_BYTES) {
      ElMessage.warning(file.name + ' 超过 10MB，未添加')
      continue
    }
    try {
      const dataUrl = await readAsDataUrl(file)
      draftFiles.value.push({ name: file.name, size: file.size, dataUrl })
    } catch (e) {
      ElMessage.error('读取附件失败：' + (e?.message || e))
    }
  }
}

function removeFile(index) {
  draftFiles.value.splice(index, 1)
}

// ===== 发送 =====
// 发送续聊：session.prompt（附件走 files: data URL；不带 agents——执行者由会话自身 agent 决定，
// 见 alignSessionAgent）→ 成功清空输入与附件并自动重拉
// → 重拉成功才 emit session-activity（最新消息服务端时间回传任务卡刷新 lastMessageAt，失败不回传不伪造）；
// sending 防重复：入口直接 return，finally 复位
async function onSend() {
  if (!canSend.value) return
  const text = draft.value.trim()
  const files = draftFiles.value.map((f) => ({ uri: f.dataUrl, name: f.name, source: { type: 'inline' } }))
  if ((!text && files.length === 0) || sending.value || !props.sessionId) return
  sending.value = true
  try {
    const client = await getOpencodeClient()
    await client.session.prompt({
      sessionID: props.sessionId,
      // 只有附件没有正文时补一句说明，避免服务端收到空文本
      text: text || '请查收附件：' + draftFiles.value.map((f) => f.name).join('、'),
      // 不传 agents：SessionPromptInput.agents 是 agent 附件语义，不决定执行者（2026-12-16 实测），
      // 执行者由会话自身的 agent 决定，打开抽屉时已由 alignSessionAgent 判定只读门禁（canSend）
      ...(files.length > 0 ? { files } : {})
    })
    draft.value = ''
    draftFiles.value = []
    ElMessage.success('消息已发送')
    // 发送成功后自动重拉消息流；重拉成功（ok 为 true）且消息列表非空、末条时间为数值时，
    // 才把最新一条消息的服务端时间回传任务卡（emit session-activity，由 TaskCard 刷新
    // 会话记录的 lastMessageAt）。重拉失败不回传——时间不更新好过更新错，
    // 禁止用 Date.now() 兜底伪造服务端时间；消息已按 created 升序排序，最后一条即最新
    const ok = await loadMessages()
    const last = messages.value[messages.value.length - 1]
    if (ok && last && typeof last.created === 'number') {
      emit('session-activity', { sessionID: props.sessionId, lastMessageAt: last.created })
    }
  } catch (e) {
    ElMessage.error('发送失败: ' + (e.message || e))
  } finally {
    sending.value = false
  }
}

// 全屏切换：76%（默认） ↔ 100%
function toggleFullscreen() {
  fullscreen.value = !fullscreen.value
}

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

// 附件大小展示（B / KB / MB）
function formatSize(size) {
  const bytes = Number(size) || 0
  if (bytes < 1024) return bytes + 'B'
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(0) + 'KB'
  return (bytes / 1024 / 1024).toFixed(1) + 'MB'
}

// 目录路径 → 末段短名（照 TaskCard 的 directoryName 口径）
function directoryName(directory) {
  const normalized = String(directory || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const segments = normalized.split('/').filter(Boolean)
  return segments.length > 0 ? segments[segments.length - 1] : normalized || '未知目录'
}
</script>

<style scoped>
/* 头部信息区（AgentEditor 抽屉头部同款结构） */
.drawer-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
}
.drawer-head-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.drawer-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.drawer-meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.drawer-head-tools {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
/* 自动刷新状态：绿点 + 文案，发送中显示暂停 */
.auto-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  background: var(--el-fill-color-lighter);
  border-radius: 10px;
  padding: 2px 8px;
  white-space: nowrap;
}
.auto-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: var(--el-color-success);
}
.msg-count {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
  white-space: nowrap;
}

/* el-drawer body 改 flex column：消息流以 flex 自撑剩余高度，替代 100vh 减魔法数的硬编码
   （标题换行或小屏下不再遮挡、不出现双滚动条）；头部/输入区在 el-drawer header/footer 插槽，
   不受 body 布局影响。body 自身不再滚动（overflow hidden），滚动收口到 .drawer-msgs。
   注意这条规则不在 scoped 块里：scoped 的 :deep() 会编译成 [data-v-xxx] .el-drawer__body，
   而 el-drawer 的抽屉容器实测不带本组件 scope id，选择器匹配不上（现象是 body 仍是
   display:block + overflow:auto，消息流被内容撑到 1.8 万像素高，输入框被推出视口点不到），
   所以改用下方非 scoped 的 .conv-drawer 限定块。 */

/* 消息流：flex 自撑剩余高度内部滚动 */
.drawer-msgs {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 2px;
}

/* 气泡：assistant 左侧灰白、user 右侧蓝底（照 SessionMessagesDialog 配色口径） */
.msg-item {
  padding: 10px 12px;
  border-radius: 10px;
  margin-bottom: 10px;
  border: 1px solid #e5e7eb;
  background: #f9fafb;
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
  background: #fff;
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
  background: #fff;
  overflow-x: auto;
  min-height: 40px;
}
.md-mermaid :deep(svg) {
  max-width: 100%;
  height: auto;
}
.mermaid-fallback {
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
@media (prefers-color-scheme: dark) {
  .seg-reasoning {
    background: #111827;
    border-left-color: #374151;
    color: #94a3b8;
  }
  .seg-tool {
    color: #9ca3af;
  }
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
  background: #fff;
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
.choices-hint {
  font-size: 11px;
  color: var(--el-text-color-placeholder);
}

/* 输入区：附件 chips + 📎 + textarea + 发送按钮 */
.drawer-send {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.file-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.file-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  padding: 2px 8px;
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
  border: 1px solid var(--el-border-color-lighter);
  max-width: 100%;
}
.file-name {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-regular);
}
.file-size {
  color: var(--el-text-color-placeholder);
}
.file-remove {
  border: none;
  background: transparent;
  color: var(--el-text-color-placeholder);
  cursor: pointer;
  font-size: 13px;
  line-height: 1;
  padding: 0;
}
.file-remove:hover {
  color: var(--el-color-danger);
}
.drawer-input {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  border-radius: 8px;
}
/* 拖入高亮：整块输入区描边提示可放文件 */
.drawer-input.is-dragover {
  box-shadow: 0 0 0 1px var(--el-color-primary) inset;
}
.drawer-input .el-textarea {
  flex: 1;
}
.attach-btn {
  font-size: 16px;
  padding: 0 6px;
}
.hidden-file-input {
  display: none;
}
</style>

<style>
/* 非 scoped：见上方 scoped 块注释。el-drawer 内部节点拿不到组件 scope id，body 的 flex
   布局只能靠组件专属 class .conv-drawer 限定，避免影响其它抽屉 */
.conv-drawer .el-drawer__body {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* openui-lang UI 预览：容器根 .md-openui 在模板里，但其内部节点由渲染函数（h()）产出、
   不带本组件 scope id，所以整组样式放非 scoped 块并用 .conv-drawer .md-openui 限定，
   避免泄漏到其它页面 */
.conv-drawer .md-openui {
  margin: 6px 0;
  padding: 8px 10px;
  border: 1px dashed #cbd5e1;
  border-radius: 8px;
  background: #fff;
  overflow-x: auto;
}
.conv-drawer .openui-head {
  font-size: 11px;
  color: #94a3b8;
  letter-spacing: 0.5px;
  margin-bottom: 6px;
}
.conv-drawer .openui-body {
  font-size: 13px;
  color: #334155;
}
.conv-drawer .md-openui .ou-stack {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
.conv-drawer .md-openui .ou-row {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}
.conv-drawer .md-openui .ou-card {
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 8px 10px;
  background: #f8fafc;
}
.conv-drawer .md-openui .ou-card-head {
  font-size: 13px;
  font-weight: 600;
  color: #1e293b;
  margin-bottom: 6px;
}
.conv-drawer .md-openui .ou-card-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.conv-drawer .md-openui .ou-text {
  line-height: 1.7;
  overflow-wrap: break-word;
  word-break: break-word;
}
.conv-drawer .md-openui .ou-text p {
  margin: 0 0 4px;
}
.conv-drawer .md-openui .ou-text p:last-child {
  margin-bottom: 0;
}
.conv-drawer .md-openui .ou-text ul,
.conv-drawer .md-openui .ou-text ol {
  margin: 0 0 4px;
  padding-left: 20px;
}
.conv-drawer .md-openui .ou-text code {
  background: #eef1f5;
  border-radius: 4px;
  padding: 1px 4px;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 12px;
}
.conv-drawer .md-openui .ou-stat {
  display: inline-flex;
  flex-direction: column;
  gap: 2px;
  border: 1px solid #e2e8f0;
  border-radius: 8px;
  padding: 6px 12px;
  background: #f8fafc;
  min-width: 110px;
}
.conv-drawer .md-openui .ou-stat-label {
  font-size: 11px;
  color: #94a3b8;
}
.conv-drawer .md-openui .ou-stat-value {
  font-size: 18px;
  font-weight: 600;
  color: #1e293b;
  font-variant-numeric: tabular-nums;
}
.conv-drawer .md-openui .ou-unknown {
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
.conv-drawer .md-openui .ou-table.el-table {
  font-size: 12px;
}
.conv-drawer .md-openui .ou-table .el-table__cell {
  padding: 4px 0;
}
.conv-drawer .md-openui .ou-steps .el-step__main {
  margin-bottom: 8px;
}
/* 解析失败的原文回落：可折叠 details（summary 可点，pre 原文转义展示） */
.conv-drawer .openui-raw-summary {
  font-size: 12px;
  color: #64748b;
  cursor: pointer;
  user-select: none;
}
.conv-drawer .openui-raw-code {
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
</style>
