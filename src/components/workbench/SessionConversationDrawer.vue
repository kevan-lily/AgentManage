<!--
  SessionConversationDrawer：任务卡会话抽屉（Task 5，平台内闭环；2026-12-16 改版）
  - 结构：默认 76% 宽 el-drawer（2026-12-18 用户拍板：全屏按钮改为跳转独立关系图页 /session-graph，
    不再做 76% ↔ 100% 宽度切换）+ #header 信息区（标题 / 队长 / 目录 / 自动刷新状态 / 刷新、全屏按钮）+
    消息流 flex 自撑剩余高度内部滚动 + #footer 输入区（附件 chips + textarea + 发送）
  - 数据：抽屉打开（或切换会话）时经 client.message.list({ sessionID, limit: '200', order: 'desc' })
    自拉最新 200 条（倒序取最新一页，再按 time.created 升序排回来——长会话也不会只看到最早那 200 条）；
    打开期间每 10 秒自动增量拉最新 30 条并按 id 归并；快速切换会话时旧响应按请求序号丢弃
  - 渲染（2026-12-18 统一渲染）：消息流改用共享组件 SessionMessageFlow（Markdown / Mermaid /
    openui-lang / 选项单选与多选），消息流构建走共享纯函数 extractMessages → buildMessageFlow；
    默认隐藏思考过程与工具调用行（头部「隐藏思考与工具」开关可恢复），标题区显示可见条数与已隐藏条数；
    顶部 SessionDocsBar 展示本次会话生成或改造的 Markdown 文档，点击弹窗格式化预览
    顶部 SessionContextBar 展示当前上下文窗口用量与「压缩上下文」按钮（会话指令走 session.compact）
  - 只读门禁（2026-12-17 用户拍板）：会话指令统一由首席技术官（CTO_AGENT_ID='lizhengkai_skill'）发起。
    打开抽屉时 session.get 读回实际执行者：为空则 switchAgent 到首席技术官可续聊；是首席技术官可续聊；
    其它 agent 只读（隐藏输入区与可点选项、头部显示「只读」标记），onSend / onPickChoice 首行 double guard
  - 可点选项：助手消息里的 ```options 围栏（JSON 或「标签|说明」行）渲染成按钮，
    围栏语言名后带 multiple/multi 或 JSON multiple:true 时为多选（勾选后点「发送已选」）；
    没有围栏时兜底解析消息结尾的短列表（2~6 项、每项 ≤ 60 字，固定单选）。
    点选即把选项文案写进 draft 走 onSend 发送；之后更早的选项按钮置灰（只认最后一条用户消息之后的那批，避免误点历史问题）
  - 附件：选文件 / 拖入 / 粘贴图片，前端读成 data URL 后随 session.prompt 的 files 一起发送
    （服务端支持 data: URI，单文件上限 20MB，前端拦 10MB 留出 base64 膨胀余量）
  - 续聊：client.session.prompt({ sessionID, text, files? })，不带 agents
    （SessionPromptInput.agents 是 agent 附件语义，不决定执行者）；执行者门禁由 alignSessionAgent 判定
    （仅首席技术官会话可发送）；
    发送中按钮 :loading + 输入 :disabled 防重复提交，成功后清空输入与附件并重拉消息流
  - 任务卡内容眼睛（2026-12-18 用户需求）：标题旁小眼睛切换只读展示任务卡编辑内容
    （标题 / 小任务执行 / 描述 / 附件 / 队长与队员，taskCard 快照由 TaskCardEditor 以当前草稿实时传入），
    默认隐藏，切换会话或重新打开抽屉自动收起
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
          <div class="drawer-title-row">
            <span class="drawer-title">{{ props.sessionTitle || '（无标题会话）' }}</span>
            <button
              v-if="props.taskCard"
              type="button"
              class="taskcard-eye-btn"
              :class="{ 'is-open': showTaskCard }"
              :title="showTaskCard ? '隐藏任务卡内容' : '查看任务卡编辑内容'"
              :aria-expanded="showTaskCard"
              aria-label="切换任务卡内容"
              @click="showTaskCard = !showTaskCard"
            >
              <el-icon :size="15"><Hide v-if="showTaskCard" /><View v-else /></el-icon>
            </button>
          </div>
          <span class="drawer-meta">
            队长：{{ props.leaderName || '未知' }} · {{ directoryName(props.directory) }}
            <template v-if="props.sessionTime"> · 发起：{{ formatClock(props.sessionTime) }}</template>
          </span>
        </div>
        <div class="drawer-head-tools">
          <el-tag v-if="!canSend" size="small" type="info" class="readonly-tag" title="该会话执行者非首席技术官，仅展示操作轨迹与思考过程">只读</el-tag>
          <label class="hide-noise-toggle" title="默认隐藏思考过程与工具调用行，关闭开关可查看完整内容">
            <el-switch v-model="hideNoise" size="small" />
            <span>隐藏思考与工具</span>
          </label>
          <span class="auto-chip" :title="autoRefreshTitle">
            <i class="auto-dot" />{{ sending ? '发送中暂停刷新' : '10 秒自动刷新' }}
          </span>
          <span class="msg-count">
            {{ visibleMessages.length }} 条对话<template v-if="hiddenCount > 0">（已隐藏 {{ hiddenCount }} 条）</template>
          </span>
          <el-button size="small" :loading="loading" :disabled="sending" @click="loadMessages">刷新</el-button>
          <el-button size="small" title="在新页面查看子会话关系图" @click="openGraphPage">全屏</el-button>
        </div>
      </div>
    </template>

    <!-- 任务卡编辑内容（标题旁小眼睛切换，默认隐藏）：只读展示 TaskCardEditor 当前草稿，
         未保存改动同样实时同步；不占高度时完全不渲染 -->
    <div v-if="showTaskCard && props.taskCard" class="taskcard-panel">
      <div class="taskcard-panel-head">
        <span class="taskcard-panel-title">任务卡编辑内容（只读）</span>
        <el-button text size="small" @click="showTaskCard = false">收起</el-button>
      </div>
      <div class="taskcard-panel-body">
        <div class="taskcard-row">
          <span class="taskcard-label">标题</span>
          <span class="taskcard-value">{{ props.taskCard.title || '（未填写标题）' }}</span>
        </div>
        <div class="taskcard-row">
          <span class="taskcard-label">执行方式</span>
          <el-tag v-if="props.taskCard.quickTrack" size="small" type="warning">⚡ 小任务（快优先）</el-tag>
          <span v-else class="taskcard-muted">常规任务</span>
        </div>
        <div class="taskcard-row is-block">
          <span class="taskcard-label">任务描述</span>
          <!-- Markdown 预览与编辑抽屉同口径（renderMarkdown：marked breaks + gfm）；
               数据只来自本地任务卡草稿，沿用 TaskCardEditor 既有信任边界不做额外净化 -->
          <div v-if="taskCardDescHtml" class="taskcard-desc md-body" v-html="taskCardDescHtml" />
          <span v-else class="taskcard-muted">暂无描述</span>
        </div>
        <div class="taskcard-row is-block">
          <span class="taskcard-label">附件（{{ (props.taskCard.attachments || []).length }}）</span>
          <div v-if="props.taskCard.attachments && props.taskCard.attachments.length" class="taskcard-chips">
            <span
              v-for="(att, ai) in props.taskCard.attachments"
              :key="(att.id || att.name || 'att') + '-' + ai"
              class="taskcard-chip"
              :title="att.name"
            >
              📎 {{ att.name }}<span class="taskcard-chip-size">{{ formatSize(att.size) }}</span>
            </span>
          </div>
          <span v-else class="taskcard-muted">暂无附件</span>
        </div>
        <div class="taskcard-row">
          <span class="taskcard-label">队长</span>
          <span v-if="props.taskCard.leaderName" class="taskcard-value">
            {{ props.taskCard.leaderName }}
            <el-tag v-if="props.taskCard.leaderRole" size="small" effect="plain">{{ props.taskCard.leaderRole }}</el-tag>
          </span>
          <span v-else class="taskcard-muted">未指定</span>
        </div>
        <div class="taskcard-row is-block">
          <span class="taskcard-label">队员（{{ (props.taskCard.members || []).length }}）</span>
          <div v-if="props.taskCard.members && props.taskCard.members.length" class="taskcard-chips">
            <span v-for="m in props.taskCard.members" :key="m.id" class="taskcard-chip">
              {{ m.name || m.id }}
              <el-tag v-if="m.role" size="small" effect="plain">{{ m.role }}</el-tag>
              <span v-if="m.id === props.taskCard.leader" class="taskcard-leader-mark">👑 队长</span>
            </span>
          </div>
          <span v-else class="taskcard-muted">暂无队员</span>
        </div>
      </div>
    </div>

    <!-- 上下文使用情况 + 压缩上下文按钮（只读会话禁用压缩按钮） -->
    <SessionContextBar
      :usage="contextUsage"
      :compacting="compacting"
      :can-compact="canSend"
      @compact="onCompact"
    />

    <!-- 会话文档清单：本次会话生成或改造的 Markdown 文档，点击格式化预览（空清单不渲染） -->
    <SessionDocsBar :docs="sessionDocs" :directory="props.directory" />

    <!-- 消息流：flex 自撑剩余高度内部滚动；滚动位置由用户掌控（不在底部时不强行拉回） -->
    <div ref="msgsBox" v-loading="loading" class="drawer-msgs" @scroll="onScroll">
      <template v-if="visibleMessages.length > 0">
        <SessionMessageFlow
          v-for="m in visibleMessages"
          :key="m.id"
          :message="m"
          :hide-noise="hideNoise"
          :can-pick="canSend && canPick(messages.indexOf(m))"
          :sending="sending"
          :show-choices="canSend"
          @pick-choice="onPickChoice"
        />
      </template>
      <el-empty
        v-else-if="!loading"
        :description="messages.length > 0 ? '思考过程与工具调用已全部隐藏，关闭上方「隐藏思考与工具」开关可查看' : '暂无消息'"
        :image-size="70"
      >
        <el-button v-if="messages.length > 0" size="small" @click="hideNoise = false">显示全部消息</el-button>
      </el-empty>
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
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { View, Hide } from '@element-plus/icons-vue'
import { getOpencodeClient } from '../../api/client.js'
import { extractMessages } from '../../utils/sessionmessage.js'
import { buildMessageFlow, isMessageVisible, renderMarkdown } from '../../utils/sessionMarkdown.js'
import { collectSessionDocs } from '../../utils/sessionDocs.js'
import { contextUsageOf } from '../../utils/sessionContext.js'
import SessionMessageFlow from '../session/SessionMessageFlow.vue'
import SessionDocsBar from '../session/SessionDocsBar.vue'
import SessionContextBar from '../session/SessionContextBar.vue'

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
  sessionTime: { type: Number, default: 0 },
  // 任务卡编辑内容只读快照（TaskCardEditor 以当前草稿实时传入）：
  // { title, quickTrack, description, attachments:[{id,name,size}], leader, leaderName, leaderRole, members:[{id,name,role}] }
  // 为 null 时不显示标题旁小眼睛；内容默认隐藏，点眼睛展开
  taskCard: { type: Object, default: null }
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
const router = useRouter()
const messages = ref([]) // 渲染用消息：[{ id, role, created, texts, tools, segments, snapshot, flow, choices }]
// 默认隐藏思考过程与工具调用行（用户 2026-12-18 确认），开关可随时恢复完整内容
const hideNoise = ref(true)
// 任务卡编辑内容面板开关（用户 2026-12-18 需求：标题旁小眼睛切换，默认隐藏）
const showTaskCard = ref(false)
// 任务卡描述 Markdown 渲染：复用共享 renderMarkdown（marked breaks + gfm），空描述返回空串
const taskCardDescHtml = computed(() => renderMarkdown(props.taskCard?.description || ''))
// 本次会话生成或改造的 Markdown 文档清单（collectSessionDocs 产出，抽屉顶部展示与预览）
const sessionDocs = ref([])
// 上下文用量汇总（contextUsageOf 产出：used / limit / percent / level / exceeded）
const contextUsage = ref({ used: 0, limit: 0, percent: 0, ratio: 0, exceeded: false, level: 0, model: '' })
// 压缩上下文请求发送中（按钮 loading 防重复点击）
const compacting = ref(false)
// 会话模型（session.get 返回的 model 字段）：消息缺 model 时的窗口上限回退来源
const sessionModel = ref(null)
// 模型列表（client.model.list）：按模型查 limit.context 作为窗口上限
const modelList = ref([])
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

// 抽屉宽度固定 76%（2026-12-16 拍板；2026-12-18 全屏改为跳独立关系图页，不再切换 100%）
const drawerSize = '76%'

// 自动刷新状态提示（鼠标悬停 chip 时看最近一次拉取时间）
const autoRefreshTitle = computed(() =>
  lastRefreshAt.value ? '最近刷新：' + formatClock(lastRefreshAt.value) : '打开抽屉后每 10 秒自动拉取新消息'
)

// 可见消息：按隐藏开关过滤（开启隐藏时剔除纯思考 / 纯工具消息）
const visibleMessages = computed(() => messages.value.filter((m) => isMessageVisible(m, hideNoise.value)))
// 被隐藏的消息条数（标题区提示「已隐藏 N 条」）
const hiddenCount = computed(() => messages.value.length - visibleMessages.value.length)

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

// 重建渲染层：排序 → extractMessages → 过滤空气泡 → buildMessageFlow（共享 flow/choices 构造）
// → collectSessionDocs（会话文档清单）。flow 与选项解析统一由 sessionMarkdown.js 纯函数负责，
// 隐藏思考与工具由 visibleMessages + SessionMessageFlow 共同处理。
function rebuildMessages() {
  const rows = sortRows([...rawRows])
  const list = extractMessages(rows)
    .filter((m) => m.segments.length > 0)
    .map((m) => buildMessageFlow(m))
  messages.value = list
  sessionDocs.value = collectSessionDocs(list, props.directory)
  recomputeContextUsage()
}

// 重算上下文用量：rawRows（最近助手消息 tokens）+ 会话/消息模型 + model.list 窗口上限
function recomputeContextUsage() {
  contextUsage.value = contextUsageOf(rawRows, sessionModel.value, modelList.value)
}

// 加载模型列表（全局缓存，抽屉内只拉一次）：失败保持空列表 → 窗口未知只展示已用 tokens
async function loadModelList() {
  if (modelList.value.length > 0) return
  try {
    const client = await getOpencodeClient()
    const r = await client.model.list()
    const list = Array.isArray(r?.data) ? r.data : []
    if (list.length > 0) {
      modelList.value = list
      recomputeContextUsage()
    }
  } catch (e) {
    console.warn('[SessionConversationDrawer] 模型列表读取失败（上下文窗口未知）:', e?.message || e)
  }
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
    sessionModel.value = info?.model || null
    recomputeContextUsage()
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
  sessionModel.value = null
  contextUsage.value = { used: 0, limit: 0, percent: 0, ratio: 0, exceeded: false, level: 0, model: '' }
  compacting.value = false
  draftFiles.value = []
  stickToBottom = true
  loadMessages()
  alignSessionAgent()
  loadModelList()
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
    // 任务卡编辑内容默认隐藏：每次打开抽屉或切换会话自动收起
    showTaskCard.value = false
    if (visible && sid) resetAndLoad()
  },
  { immediate: true }
)

// 关闭抽屉时停掉定时器，避免后台持续请求
onBeforeUnmount(stopAutoRefresh)

// ===== 可点选项（共享组件 SessionMessageFlow 触发） =====
// 选中（单选点击 / 多选发送已选）后把回传文本写进 draft 并走既有 onSend 发送路径；
// 首行门禁防止只读会话或发送中重复触发。
function onPickChoice(text) {
  if (!canSend.value || sending.value) return
  const label = String(text || '').trim()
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

// 压缩上下文：调 client.session.compact（异步排入会话收件箱，在下个步边界执行）；
// 只读会话 / 压缩中 / 缺 sessionId 直接拦截，切会话后旧响应不弹提示；
// 压缩完成后由 10 秒自动刷新带回新消息与用量
async function onCompact() {
  if (!canSend.value || compacting.value || !props.sessionId) return
  const sid = props.sessionId
  compacting.value = true
  try {
    const client = await getOpencodeClient()
    await client.session.compact({ sessionID: sid })
    if (props.sessionId !== sid) return
    ElMessage.success('已提交压缩上下文请求，压缩完成后将自动刷新')
  } catch (e) {
    if (props.sessionId !== sid) return
    ElMessage.error('压缩上下文失败: ' + (e?.message || e))
  } finally {
    if (props.sessionId === sid) compacting.value = false
  }
}

// 全屏按钮（2026-12-18 用户拍板）：跳转独立关系图页展示子会话关系；会话标识缺失不跳转
function openGraphPage() {
  if (!props.sessionId) return
  router.push({ path: '/session-graph', query: { sessionId: props.sessionId } })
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
.drawer-title-row {
  display: flex;
  align-items: center;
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
/* 小眼睛：标题旁低调图标按钮，展开状态用主色提示 */
.taskcard-eye-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  width: 22px;
  height: 22px;
  padding: 0;
  border: none;
  border-radius: 4px;
  background: transparent;
  color: var(--el-text-color-secondary);
  cursor: pointer;
}
.taskcard-eye-btn:hover,
.taskcard-eye-btn.is-open {
  color: var(--el-color-primary);
  background: var(--el-fill-color-light);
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
.hide-noise-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}

/* el-drawer body 改 flex column：消息流以 flex 自撑剩余高度，替代 100vh 减魔法数的硬编码
   （标题换行或小屏下不再遮挡、不出现双滚动条）；头部/输入区在 el-drawer header/footer 插槽，
   不受 body 布局影响。body 自身不再滚动（overflow hidden），滚动收口到 .drawer-msgs。
   注意这条规则不在 scoped 块里：scoped 的 :deep() 会编译成 [data-v-xxx] .el-drawer__body，
   而 el-drawer 的抽屉容器实测不带本组件 scope id，选择器匹配不上（现象是 body 仍是
   display:block + overflow:auto，消息流被内容撑到 1.8 万像素高，输入框被推出视口点不到），
   所以改用下方非 scoped 的 .conv-drawer 限定块。 */

/* 任务卡编辑内容面板：默认隐藏，展开后置于消息流上方并限高内部滚动，不挤扁消息区 */
.taskcard-panel {
  flex-shrink: 0;
  margin-bottom: 8px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}
.taskcard-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 4px;
}
.taskcard-panel-title {
  font-size: 12px;
  font-weight: 600;
  color: var(--el-text-color-regular);
}
.taskcard-panel-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: min(320px, 38vh);
  overflow-y: auto;
  padding-right: 2px;
}
.taskcard-row {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  line-height: 1.5;
  min-width: 0;
}
.taskcard-row.is-block {
  flex-direction: column;
  align-items: flex-start;
  gap: 2px;
}
.taskcard-label {
  flex-shrink: 0;
  width: 72px;
  color: var(--el-text-color-secondary);
}
.taskcard-row.is-block .taskcard-label {
  width: auto;
}
.taskcard-value {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
  color: var(--el-text-color-primary);
  min-width: 0;
  overflow-wrap: break-word;
}
.taskcard-muted {
  color: var(--el-text-color-placeholder);
}
.taskcard-desc {
  width: 100%;
  padding: 4px 6px;
  border-radius: 6px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
}
.taskcard-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  min-width: 0;
}
.taskcard-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 1px 6px;
  border-radius: 4px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  color: var(--el-text-color-regular);
  overflow-wrap: break-word;
}
.taskcard-chip-size {
  color: var(--el-text-color-placeholder);
}
.taskcard-leader-mark {
  color: var(--el-color-warning);
  white-space: nowrap;
}

/* Markdown 预览排版：与 TaskCardEditor 描述区同口径（标题 / 列表 / 代码 / 引用 / 表格） */
.md-body {
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-regular);
  overflow-wrap: break-word;
  word-break: break-word;
}
.md-body :deep(h1),
.md-body :deep(h2),
.md-body :deep(h3),
.md-body :deep(h4) {
  margin: 0 0 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.md-body :deep(p) {
  margin: 0 0 4px;
}
.md-body :deep(p:last-child) {
  margin-bottom: 0;
}
.md-body :deep(ul),
.md-body :deep(ol) {
  margin: 0 0 4px;
  padding-left: 18px;
}
.md-body :deep(li) {
  margin: 1px 0;
}
.md-body :deep(code) {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--el-fill-color);
  font-family: var(--el-font-family, monospace);
  font-size: 11px;
}
.md-body :deep(pre) {
  margin: 0 0 4px;
  padding: 6px;
  border-radius: 6px;
  background: var(--el-fill-color);
  overflow-x: auto;
}
.md-body :deep(pre code) {
  padding: 0;
  background: none;
}
.md-body :deep(blockquote) {
  margin: 0 0 4px;
  padding-left: 8px;
  border-left: 3px solid var(--el-border-color);
  color: var(--el-text-color-secondary);
}
.md-body :deep(a) {
  color: var(--el-color-primary);
}
.md-body :deep(table) {
  border-collapse: collapse;
  font-size: 11px;
}
.md-body :deep(th),
.md-body :deep(td) {
  padding: 2px 6px;
  border: 1px solid var(--el-border-color-lighter);
}

/* 消息流：flex 自撑剩余高度内部滚动 */
.drawer-msgs {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 4px 2px;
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

</style>
