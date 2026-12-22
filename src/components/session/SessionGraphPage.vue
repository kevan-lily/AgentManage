<!--
  SessionGraphPage：会话全屏关系流程图页（路由 /session-graph?sessionId=xxx）
  - 结构：顶部栏（返回 · 标题与根会话信息 · 首席技术官会话按钮 · 可点击四态统计 · 刷新状态 · 手动刷新）+
    关系图画布（SessionGraphCanvas 任务级时间线：根会话行 + 每个任务一个时间节点 + 下方任务详情卡）+ 状态图例
  - 状态筛选：顶部四态统计为可点击按钮，点击只看该状态子会话，其余时间站点/明细卡变淡；
    点击「子会话 N」或再次点击已选状态恢复全部
  - 数据：全部走 OpenCode 只读接口（前端 getOpencodeClient）：
    session.get（根会话）/ session.list({ parentID, limit: 100 })（子会话）/
    session.active（运行中映射）/ session.diff（每个子会话的生成文件差异，按 time.updated 缓存）/
    message.list（根会话最新一条带正文消息，随轮询实时更新根会话行；运行中子会话最新消息，供时间线气泡实时展示）
  - 实时性：每 5 秒轮询一次（用户 2026-12-18 拍板，不用事件流）；document.hidden 时跳过；
    请求序号守卫丢弃晚到旧响应；轮询失败保留旧图并在顶部提示「刷新失败，将自动重试」
  - 抽屉：点击子会话节点打开 SubSessionDialog 只读抽屉（消息流 + 文件清单）；
    点击首席技术官根节点或顶部「首席技术官会话」按钮打开 SessionConversationDrawer 续聊抽屉
    （2026-12-22 用户要求：与首页卡片会话抽屉保持一致，支持消息流、自动刷新、续聊输入与可点选项）；
    点文件 chip 弹出 FileDiffDialog
  - 筛选：图谱头顶胶囊按钮直接点击切换首席技术官全部任务（2026-12-22 用户要求：时间线看的是这个任务的所有时间轨迹，
    不只是今日任务；不用下拉，不区分是否运行，按最后运行时间倒序；默认展示最近更新的 10 条，其余点击「点击更多」展开）
  - 边界：无 sessionId 自动定位默认任务（今日任务优先），无结果显示空态；首屏失败显示错误态 + 重试；无子会话由画布显示空态提示
-->
<template>
  <div class="sg-page">
    <!-- 顶部栏 -->
    <div class="sg-topbar">
      <div class="sg-topbar-left">
        <el-button size="small" class="sg-back-btn" @click="goBack">
          <el-icon><ArrowLeft /></el-icon>
          <span>返回</span>
        </el-button>
        <div class="sg-title-block">
          <div class="sg-title-row">
            <span class="sg-page-title">会话关系图</span>
            <span
              v-if="rootNode"
              class="sg-root-role"
              :style="{ '--role-color': rootNode.color }"
            >{{ rootNode.roleLabel }}</span>
          </div>
          <span v-if="rootNode" class="sg-root-meta" :title="rootNode.title">
            {{ rootNode.title }}<template v-if="rootDirName"> · {{ rootDirName }}</template>
          </span>
          <span v-else class="sg-root-meta">子会话关系与实时任务流转</span>
        </div>
        <el-button
          size="small"
          class="sg-cto-chat-btn"
          :disabled="!ctoChatSessionId"
          :title="ctoChatSessionId ? '打开首席技术官会话，可续聊与点选选项' : '当前根会话不是首席技术官会话'"
          @click="openCtoChat"
        >
          <el-icon><ChatDotRound /></el-icon>
          <span>首席技术官会话</span>
        </el-button>
      </div>

      <div class="sg-topbar-right">
        <div v-if="hasLoaded" class="sg-stats" role="group" aria-label="按状态筛选子会话">
          <button
            type="button"
            class="sg-stat sg-stat-total"
            :class="{ 'is-active': statusFilter === 'all' }"
            :aria-pressed="statusFilter === 'all'"
            @click="setStatusFilter('all')"
          >子会话 {{ stats.total }}</button>
          <button
            type="button"
            class="sg-stat st-running"
            :class="{ 'is-active': statusFilter === 'running' }"
            :aria-pressed="statusFilter === 'running'"
            @click="toggleStatusFilter('running')"
          >
            <i class="sg-stat-dot" />{{ GRAPH_STATUS.running.label }} {{ stats.running }}
          </button>
          <button
            type="button"
            class="sg-stat st-completed"
            :class="{ 'is-active': statusFilter === 'completed' }"
            :aria-pressed="statusFilter === 'completed'"
            @click="toggleStatusFilter('completed')"
          >
            <i class="sg-stat-dot" />{{ GRAPH_STATUS.completed.label }} {{ stats.completed }}
          </button>
          <button
            type="button"
            class="sg-stat st-failed"
            :class="{ 'is-active': statusFilter === 'failed' }"
            :aria-pressed="statusFilter === 'failed'"
            @click="toggleStatusFilter('failed')"
          >
            <i class="sg-stat-dot" />{{ GRAPH_STATUS.failed.label }} {{ stats.failed }}
          </button>
          <button
            type="button"
            class="sg-stat st-waiting"
            :class="{ 'is-active': statusFilter === 'waiting' }"
            :aria-pressed="statusFilter === 'waiting'"
            @click="toggleStatusFilter('waiting')"
          >
            <i class="sg-stat-dot" />{{ GRAPH_STATUS.waiting.label }} {{ stats.waiting }}
          </button>
        </div>
        <span class="sg-refresh-info" :class="{ 'is-error': !!refreshError }">
          <template v-if="refreshError">{{ refreshError }}</template>
          <template v-else>
            每 5 秒自动刷新<template v-if="lastRefreshAt"> · 最近 {{ clockOf(lastRefreshAt) }}</template>
          </template>
        </span>
        <el-button
          size="small"
          :loading="refreshing"
          :disabled="!sessionId || loading"
          @click="onManualRefresh"
        >刷新</el-button>
      </div>
    </div>

    <!-- 缺少会话标识：自动定位默认任务（运行中首席技术官任务优先，其次最近创建的首席技术官会话） -->
    <div v-if="!sessionId" class="sg-state-card">
      <el-icon v-if="resolving" class="is-loading" :size="24"><Loading /></el-icon>
      <div v-else class="sg-state-icon"><el-icon :size="28"><Connection /></el-icon></div>
      <div class="sg-state-title">
        {{ resolving ? '正在定位首席技术官任务…' : (resolveError ? '默认会话加载失败' : '暂无可查看的首席技术官会话') }}
      </div>
      <div v-if="resolveError && !resolving" class="sg-state-desc">{{ resolveError }}</div>
      <div v-else-if="!resolving" class="sg-state-desc">请先在员工事项中发起或查看首席技术官任务</div>
      <el-button v-if="resolveError && !resolving" size="small" type="primary" @click="resolveDefaultSession">重试</el-button>
      <el-button v-if="!resolving" size="small" @click="goBack">返回上一页</el-button>
    </div>

    <!-- 首屏加载中 -->
    <div v-else-if="!hasLoaded && loading" class="sg-state-card">
      <el-icon class="is-loading" :size="24"><Loading /></el-icon>
      <div class="sg-state-title">正在加载会话关系…</div>
    </div>

    <!-- 首屏加载失败 -->
    <div v-else-if="!hasLoaded && error" class="sg-state-card is-error">
      <div class="sg-state-title">会话关系加载失败</div>
      <div class="sg-state-desc">{{ error }}</div>
      <el-button size="small" type="primary" @click="loadGraph({ initial: true })">重试</el-button>
    </div>

    <!-- 关系流程画布 -->
    <template v-else-if="hasLoaded">
      <!-- 岗位任务筛选（2026-12-21 用户要求，2026-12-22 改为全部时间轨迹）：图谱头顶直接点击切换首席技术官全部任务（不区分是否运行，按最后运行时间倒序） -->
      <div class="sg-task-filter">
        <div class="sg-task-filter-head">
          <i class="sg-task-filter-dot" :style="{ background: CTO_COLOR }" />
          <span class="sg-task-filter-title">首席技术官 · 全部任务</span>
          <span class="sg-task-filter-count">{{ roleTasks.length }}</span>
        </div>
        <div v-if="taskOptions.length > 0" class="sg-task-chips" role="group" aria-label="首席技术官全部任务">
          <button
            v-for="t in visibleTaskOptions"
            :key="t.id"
            type="button"
            class="sg-task-chip"
            :class="{ 'is-active': t.id === selectedTaskId, 'is-running': t.running }"
            :aria-pressed="t.id === selectedTaskId"
            :title="t.title + ' · ' + t.metaText + '（点击切换关系图）'"
            @click="onPickTask(t.id)"
          >
            <span v-if="t.running" class="sg-task-chip-dot" aria-hidden="true" />
            <span class="sg-task-chip-title">{{ t.title }}</span>
            <span class="sg-task-chip-meta">{{ t.metaText }}</span>
          </button>
          <button
            v-if="taskOptions.length > TASK_VISIBLE_LIMIT"
            type="button"
            class="sg-task-more"
            :aria-expanded="taskExpanded"
            :title="taskExpanded ? '收起任务列表' : '展开其余 ' + (taskOptions.length - TASK_VISIBLE_LIMIT) + ' 条任务'"
            @click="toggleTaskMore"
          >{{ taskExpanded ? '收起' : '点击更多（还有 ' + (taskOptions.length - TASK_VISIBLE_LIMIT) + ' 条）' }}</button>
        </div>
        <span v-else class="sg-task-filter-hint">暂无首席技术官任务</span>
      </div>

      <div class="sg-canvas-scroll">
        <SessionGraphCanvas
          :graph="graph"
          :status-filter="statusFilter"
          :now="nowTs"
          :root-latest-message="rootLatestMessage"
          :task-latest-messages="taskLatestMessages"
          @open-node="openNode"
          @open-file="openFile"
        />
      </div>
      <div class="sg-legend">
        <span class="sg-legend-item"><i class="lg-dot lg-running" />运行中</span>
        <span class="sg-legend-item"><i class="lg-dot lg-completed" />已完成</span>
        <span class="sg-legend-item"><i class="lg-dot lg-failed" />失败 · 节点上下分层排列，头像为执行岗位</span>
        <span class="sg-legend-item"><i class="lg-dot lg-waiting" />等待中</span>
        <span class="sg-legend-item sg-legend-tip">点击任务节点或时间点查看下方任务详情；「查看任务会话」打开子会话；顶部状态统计可筛选并置灰</span>
      </div>
    </template>

    <!-- 首席技术官会话抽屉（2026-12-22 用户要求）：复用工作台会话抽屉，支持续聊输入与可点选项 -->
    <SessionConversationDrawer
      v-model="ctoChatVisible"
      :session-id="ctoChatSessionId"
      :session-title="rootNode ? rootNode.title : ''"
      :session-time="rootNode ? (rootNode.created || 0) : 0"
      :directory="rootDirectory"
      leader-name="首席技术官"
      :leader-agent-id="CTO_AGENT_ID"
      @session-activity="onCtoActivity"
    />
    <!-- 子会话详情弹窗（只读消息流 + 文件清单）；node 取打开时快照，轮询不再扰动弹窗 -->
    <SubSessionDialog v-model="dialogVisible" :node="dialogNode" />
    <!-- 文件差异弹窗（节点文件 chips 触发） -->
    <FileDiffDialog v-model="diffVisible" :file="diffFile" />
  </div>
</template>

<script setup>
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ArrowLeft, ChatDotRound, Connection, Loading } from '@element-plus/icons-vue'
import { getOpencodeClient } from '../../api/client.js'
import {
  GRAPH_STATUS,
  ROLE_COLORS,
  CTO_AGENT_ID,
  buildSessionGraph,
  attachFiles,
  normalizeFiles,
  toSessionList,
  listAllRoleTasks,
  pickDefaultRoleTask,
  lastMessageOf,
  sessionStatusOf,
  formatDuration
} from '../../utils/sessionGraph.js'
import SessionGraphCanvas from './SessionGraphCanvas.vue'
import SubSessionDialog from './SubSessionDialog.vue'
import FileDiffDialog from './FileDiffDialog.vue'
import SessionConversationDrawer from '../workbench/SessionConversationDrawer.vue'

const route = useRoute()
const router = useRouter()

// 轮询周期：用户 2026-12-18 拍板每 5 秒刷新一次
const POLL_MS = 5000
// 子会话拉取上限
const CHILD_LIMIT = 100
// 根会话最新消息拉取：最近 8 条里取最新带正文的一条（与 LastMessageDialog 同口径）
const ROOT_MSG_LIMIT = '8'
const ROOT_MSG_MAX_CHARS = 600
// 运行中任务气泡最新消息：最近 8 条里取最新带正文一条，正文限 160 字（气泡最多展示 3 行）
const RUNNING_MSG_LIMIT = '8'
const RUNNING_MSG_MAX_CHARS = 160
// 任务列表拉取上限：与首页员工事项 loadProjectSessions(500) 同口径，覆盖首席技术官全部任务的时间轨迹
const SESSION_LIMIT = 500
// 子会话 diff 并发受控上限
const DIFF_CONCURRENCY = 6
// 首席技术官岗位主色（筛选条圆点）
const CTO_COLOR = ROLE_COLORS.cto
// 任务胶囊默认展示条数：最近更新的 10 条，其余需点击「点击更多」展开（2026-12-22 用户要求）
const TASK_VISIBLE_LIMIT = 10

// 当前会话标识：query.sessionId（非字符串按缺失处理）
const sessionId = computed(() => {
  const s = route.query.sessionId
  return typeof s === 'string' && s.trim() ? s.trim() : ''
})

const loading = ref(false)
const refreshing = ref(false)
// 无 sessionId 时自动定位默认任务的加载态与失败信息（首页员工事项入口进入）
const resolving = ref(false)
const resolveError = ref('')
const hasLoaded = ref(false)
const error = ref('')
const refreshError = ref('')
const lastRefreshAt = ref(0)
const rootInfo = ref(null)
// 根会话（首席技术官）最新一条带正文消息：随每轮轮询更新，展示在根会话行
const rootLatestMessage = ref(null)
// 运行中子会话最新一条带正文消息映射：{ [sessionID]: message|null }，随轮询实时更新时间线气泡
const taskLatestMessages = ref({})
const childrenRaw = ref([])
const allSessions = ref([])
const activeMap = ref({})
const filesById = ref({})
const nowTs = ref(Date.now())
// 子会话状态筛选（顶部四态统计点击切换）：'all' | 'running' | 'completed' | 'failed' | 'waiting'
const statusFilter = ref('all')

// 弹窗状态
const dialogVisible = ref(false)
const dialogNode = ref(null)
const diffVisible = ref(false)
const diffFile = ref(null)
// 首席技术官会话抽屉开关（2026-12-22 用户要求：复用工作台续聊抽屉）
const ctoChatVisible = ref(false)
// 任务胶囊是否展开全部（默认只展示最近更新的 10 条）
const taskExpanded = ref(false)

// 请求序号守卫：切会话或新请求发出后，旧响应丢弃
let reqSeq = 0
// 当前是否有请求在途（防止轮询与手动刷新叠加）
let busy = false
// 轮询定时器
let pollTimer = null
// 子会话文件差异缓存：id -> { updated, files }（仅成功结果入缓存，失败下次重试）
const filesCache = new Map()

// 关系图数据：根节点 + 子节点（含状态、耗时、文件）
const graph = computed(() => {
  const base = buildSessionGraph({
    root: rootInfo.value,
    children: childrenRaw.value,
    activeMap: activeMap.value,
    now: nowTs.value
  })
  return attachFiles(base, filesById.value)
})

const rootNode = computed(() => graph.value.root)
const stats = computed(() => graph.value.stats || { total: 0, running: 0, completed: 0, failed: 0, waiting: 0 })

// 首席技术官全部任务（2026-12-22 用户要求：时间线看的是这个任务的所有时间轨迹，不只是今日任务）：
// 不限时间范围，不区分是否运行，只按最后运行时间（updated 优先，回退 created）倒序
const roleTasks = computed(() => listAllRoleTasks(
  allSessions.value,
  activeMap.value,
  CTO_AGENT_ID,
  nowTs.value
))

// 任务胶囊候选：全部首席技术官任务按最后运行时间倒序；当前查看的任务不在列表时也按活动时间并入，避免选中项空白
const taskOptions = computed(() => {
  const options = roleTasks.value.map((t) => ({
    id: t.id,
    title: t.title,
    running: t.status === 'running',
    activityAt: t.activityAt,
    metaText: t.status === 'running'
      ? (t.durationMs !== null ? `执行中 · 已运行 ${formatDuration(t.durationMs)}` : '执行中')
      : `${t.statusLabel} · ${formatTaskTime(t.activityAt)}`
  }))
  const root = rootNode.value
  const rootId = root && typeof root.id === 'string' ? root.id : ''
  if (root && rootId && root.roleKey === 'cto' && !options.some((o) => o.id === rootId)) {
    const statusLabel = GRAPH_STATUS[root.status]?.label || '等待中'
    const activityAt = typeof root.updated === 'number' && Number.isFinite(root.updated)
      ? root.updated
      : (typeof root.created === 'number' && Number.isFinite(root.created) ? root.created : 0)
    options.push({
      id: rootId,
      title: root.title,
      running: root.status === 'running',
      activityAt,
      metaText: `当前查看 · ${statusLabel}`
    })
    options.sort((a, b) => {
      if (a.activityAt !== b.activityAt) return b.activityAt - a.activityAt
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })
  }
  return options
})

// 默认只展示最近更新的 10 条任务胶囊，其余点击「点击更多」展开（2026-12-22 用户要求）
// 当前查看的任务不在前 10 条时，保留它并替换最后一条，保证选中项始终可见
const visibleTaskOptions = computed(() => {
  const list = taskOptions.value
  if (taskExpanded.value || list.length <= TASK_VISIBLE_LIMIT) return list
  const head = list.slice(0, TASK_VISIBLE_LIMIT)
  const sid = selectedTaskId.value
  if (!sid || head.some((o) => o.id === sid)) return head
  const active = list.find((o) => o.id === sid)
  return active ? head.slice(0, TASK_VISIBLE_LIMIT - 1).concat(active) : head
})

// 切换任务胶囊展开 / 收起
function toggleTaskMore() {
  taskExpanded.value = !taskExpanded.value
}

// 最后运行时间展示（MM-DD HH:mm）
function formatTaskTime(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return ''
  const d = new Date(ts)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// 当前选中的任务标识：仅当路由会话命中候选时才回显，否则显示占位提示
const selectedTaskId = computed(() => {
  const sid = sessionId.value
  if (!sid) return ''
  return taskOptions.value.some((o) => o.id === sid) ? sid : ''
})

// 切换筛选任务：写入路由 query（replace 不污染返回历史），由 watch(sessionId) 重置并重载关系图
function onPickTask(id) {
  if (typeof id !== 'string' || !id || id === sessionId.value) return
  router.replace({ path: '/session-graph', query: { sessionId: id } })
}
// 状态筛选：点击某状态只看该状态子会话，再次点击已选状态恢复全部
function toggleStatusFilter(status) {
  if (!GRAPH_STATUS[status]) return
  statusFilter.value = statusFilter.value === status ? 'all' : status
}

// 恢复显示全部子会话
function setStatusFilter(status) {
  statusFilter.value = GRAPH_STATUS[status] ? status : 'all'
}
// 根会话项目目录（完整路径，兼容字符串与对象两种 location 形状）
const rootDirectory = computed(() => {
  const loc = rootInfo.value?.location
  const dir = typeof loc === 'string' ? loc : (loc && typeof loc === 'object' ? (loc.directory || '') : '')
  return typeof dir === 'string' ? dir : ''
})
const rootDirName = computed(() => directoryName(rootDirectory.value))

// 首席技术官会话按钮可用的根会话 id：仅根节点为首席技术官且 id 非空时可用
const ctoChatSessionId = computed(() => {
  const r = rootNode.value
  if (!r || r.roleKey !== 'cto' || typeof r.id !== 'string' || !r.id) return ''
  return r.id
})

// 打开首席技术官会话抽屉
function openCtoChat() {
  if (!ctoChatSessionId.value) return
  ctoChatVisible.value = true
}

// 续聊抽屉发送成功并重拉消息后立刻刷新根会话最新消息，不必等下一轮 5 秒轮询
function onCtoActivity(payload) {
  if (!payload || payload.sessionID !== ctoChatSessionId.value) return
  loadGraph()
}

// 弹窗绑定节点：打开时保存快照，避免每 5 秒轮询替换 node 引用影响弹窗内容与滚动位置
function snapshotNode(node) {
  if (!node || typeof node !== 'object') return node
  return {
    ...node,
    files: Array.isArray(node.files) ? [...node.files] : []
  }
}

function directoryName(dir) {
  const normalized = String(dir || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : ''
}

function clockOf(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return ''
  return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false })
}

// 返回上一页：无历史时回工作台
function goBack() {
  if (window.history.length > 1) router.back()
  else router.push('/workbench')
}

// 拉取单个子会话文件差异：time.updated 未变且已有缓存时复用；失败保留旧缓存并在下次重试
async function fetchChildFiles(client, child) {
  const id = child.id
  const updated = child?.time?.updated
  const cached = filesCache.get(id)
  if (cached && cached.updated === updated) return cached.files
  try {
    const res = await client.session.diff({ sessionID: id })
    const files = normalizeFiles(res)
    filesCache.set(id, { updated, files })
    return files
  } catch (e) {
    console.warn('[SessionGraphPage] 子会话文件差异读取失败:', id, e?.message || e)
    return cached ? cached.files : []
  }
}

// 并发受控拉取全部子会话文件差异（最多 DIFF_CONCURRENCY 路）
async function loadChildFiles(client, children, seq) {
  const target = children.filter((c) => c && typeof c.id === 'string' && c.id)
  const map = {}
  let cursor = 0
  const workerCount = Math.min(DIFF_CONCURRENCY, target.length)
  const workers = []
  for (let w = 0; w < workerCount; w += 1) {
    workers.push((async () => {
      while (cursor < target.length) {
        const child = target[cursor]
        cursor += 1
        const files = await fetchChildFiles(client, child)
        if (seq !== reqSeq) return
        map[child.id] = files
      }
    })())
  }
  await Promise.all(workers)
  return map
}

// 并发拉取运行中子会话的最新一条会话内容（时间线气泡用）：
// 每任务拉最近 8 条倒序消息 → lastMessageOf 选最新带正文一条；单任务失败保留上一轮内容，下次轮询重试
async function loadRunningTaskMessages(client, runningChildren, seq) {
  const map = {}
  const targets = runningChildren.filter((c) => c && typeof c.id === 'string' && c.id)
  if (targets.length === 0) return map
  await Promise.all(targets.map(async (child) => {
    try {
      const r = await client.message.list({ sessionID: child.id, limit: RUNNING_MSG_LIMIT, order: 'desc' })
      if (seq !== reqSeq) return
      const rows = Array.isArray(r?.data) ? r.data : (Array.isArray(r) ? r : [])
      map[child.id] = lastMessageOf(rows, RUNNING_MSG_MAX_CHARS)
    } catch (e) {
      console.warn('[SessionGraphPage] 运行中任务最新消息读取失败:', child.id, e?.message || e)
      const prev = taskLatestMessages.value ? taskLatestMessages.value[child.id] : null
      if (prev) map[child.id] = prev
    }
  }))
  return map
}

// 拉取关系图数据（首屏 / 轮询 / 手动刷新共用）：失败时首屏展示错误态，轮询保留旧图
async function loadGraph({ initial = false, manual = false } = {}) {
  const sid = sessionId.value
  if (!sid) return
  if (busy && !initial) return
  const seq = ++reqSeq
  busy = true
  if (initial) {
    loading.value = true
    error.value = ''
  }
  if (manual) refreshing.value = true
  try {
    const client = await getOpencodeClient()
    // 全局会话列表供「首席技术官 · 全部任务」筛选使用：失败时保留上一轮结果，不拖垮关系图
    const sessionsPromise = client.session.list({ limit: SESSION_LIMIT }).catch((e) => {
      console.warn('[SessionGraphPage] 任务筛选会话列表读取失败:', e?.message || e)
      return null
    })
    // 根会话最新消息：失败时保留上一轮结果，不拖垮关系图
    const rootMsgPromise = client.message.list({ sessionID: sid, limit: ROOT_MSG_LIMIT, order: 'desc' }).catch((e) => {
      console.warn('[SessionGraphPage] 根会话最新消息读取失败:', e?.message || e)
      return null
    })
    const [rootRes, childrenRes, activeRes, sessionsRes, rootMsgRes] = await Promise.all([
      client.session.get({ sessionID: sid }),
      client.session.list({ parentID: sid, limit: CHILD_LIMIT }),
      client.session.active(),
      sessionsPromise,
      rootMsgPromise
    ])
    if (seq !== reqSeq || sessionId.value !== sid) return
    const root = rootRes?.data ?? rootRes
    const children = Array.isArray(childrenRes?.data)
      ? childrenRes.data
      : (Array.isArray(childrenRes) ? childrenRes : [])
    const active = activeRes?.data ?? activeRes

    // 文件差异：并发受控 + 缓存复用（根会话与子会话都挂差异，根节点点击查看时可见文件清单）
    const rootForFiles = root && typeof root === 'object' && typeof root.id === 'string' ? root : { id: sid }
    // 运行中子会话（与图谱节点状态同一 sessionStatusOf 口径）：拉取最新消息供时间线气泡实时展示
    const runningChildren = children.filter((c) => c && typeof c.id === 'string' && c.id && sessionStatusOf(c, active) === 'running')
    const [nextFiles, nextTaskMsgs] = await Promise.all([
      loadChildFiles(client, [rootForFiles, ...children], seq),
      loadRunningTaskMessages(client, runningChildren, seq)
    ])
    if (seq !== reqSeq || sessionId.value !== sid) return

    rootInfo.value = root && typeof root === 'object' ? root : null
    // 根会话最新消息：本轮成功才更新（失败保留上一轮，避免闪空）；解析口径与弹窗一致
    if (rootMsgRes !== null) {
      const msgRows = Array.isArray(rootMsgRes?.data)
        ? rootMsgRes.data
        : (Array.isArray(rootMsgRes) ? rootMsgRes : [])
      rootLatestMessage.value = lastMessageOf(msgRows, ROOT_MSG_MAX_CHARS)
    }
    childrenRaw.value = children
    if (sessionsRes !== null) allSessions.value = toSessionList(sessionsRes)
    activeMap.value = active && typeof active === 'object' ? active : {}
    filesById.value = nextFiles
    taskLatestMessages.value = nextTaskMsgs
    nowTs.value = Date.now()
    lastRefreshAt.value = nowTs.value
    refreshError.value = ''
    error.value = ''
    hasLoaded.value = true
  } catch (e) {
    if (seq !== reqSeq || sessionId.value !== sid) return
    const msg = '关系图加载失败：' + (e?.message || e)
    if (initial || !hasLoaded.value) {
      error.value = msg
    } else {
      refreshError.value = '刷新失败，将自动重试'
    }
  } finally {
    if (seq === reqSeq) {
      busy = false
      loading.value = false
      if (manual) refreshing.value = false
    }
  }
}

function onManualRefresh() {
  loadGraph({ manual: true })
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function startPolling() {
  stopPolling()
  if (!sessionId.value) return
  pollTimer = setInterval(() => {
    if (document.hidden) return
    loadGraph()
  }, POLL_MS)
}

// 无会话标识时自动定位默认会话：优先运行中的首席技术官任务，其次最近创建的首席技术官会话；
// 命中后用 router.replace 写入 sessionId（不污染返回历史），由 watch(sessionId) 触发正常加载
async function resolveDefaultSession() {
  if (sessionId.value || resolving.value) return
  resolving.value = true
  resolveError.value = ''
  const seq = ++reqSeq
  try {
    const client = await getOpencodeClient()
    const [sessionsRes, activeRes] = await Promise.all([
      client.session.list({ limit: SESSION_LIMIT }),
      client.session.active()
    ])
    if (seq !== reqSeq || sessionId.value) return
    const sessions = toSessionList(sessionsRes)
    const active = activeRes?.data ?? activeRes
    const map = active && typeof active === 'object' ? active : {}
    allSessions.value = sessions
    activeMap.value = map
    const picked = pickDefaultRoleTask(sessions, map, CTO_AGENT_ID, Date.now())
    if (seq !== reqSeq || !picked) return
    router.replace({ path: '/session-graph', query: { sessionId: picked } })
  } catch (e) {
    if (seq !== reqSeq) return
    resolveError.value = '默认会话加载失败：' + (e?.message || e)
  } finally {
    if (seq === reqSeq) resolving.value = false
  }
}

// 重置页面状态（切会话或离开）
function resetState() {
  stopPolling()
  reqSeq += 1
  busy = false
  loading.value = false
  refreshing.value = false
  resolving.value = false
  resolveError.value = ''
  hasLoaded.value = false
  error.value = ''
  refreshError.value = ''
  lastRefreshAt.value = 0
  statusFilter.value = 'all'
  rootInfo.value = null
  rootLatestMessage.value = null
  taskLatestMessages.value = {}
  childrenRaw.value = []
  activeMap.value = {}
  filesById.value = {}
  filesCache.clear()
  dialogVisible.value = false
  dialogNode.value = null
  diffVisible.value = false
  diffFile.value = null
  ctoChatVisible.value = false
  taskExpanded.value = false
}

function openNode(node) {
  if (!node) return
  // 首席技术官根节点：与首页卡片会话抽屉保持一致，打开同款续聊抽屉
  const root = rootNode.value
  if (root && node.id && node.id === root.id && ctoChatSessionId.value) {
    openCtoChat()
    return
  }
  dialogNode.value = snapshotNode(node)
  dialogVisible.value = true
}

function openFile(file) {
  if (!file) return
  diffFile.value = file
  diffVisible.value = true
}

watch(
  sessionId,
  (sid) => {
    resetState()
    if (!sid) {
      resolveDefaultSession()
      return
    }
    loadGraph({ initial: true })
    startPolling()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  stopPolling()
  reqSeq += 1
})
</script>

<style scoped>
.sg-page {
  width: 100%;
  padding: 0 0 24px;
}

/* 顶部栏 */
.sg-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 16px;
  padding: 12px 16px;
  margin-bottom: 14px;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}
.sg-topbar-left {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}
.sg-back-btn {
  flex-shrink: 0;
}
/* 首席技术官会话按钮：金色岗位主色，放在标题区右侧 */
.sg-cto-chat-btn {
  flex-shrink: 0;
  margin-left: 6px;
  border-color: #e6cf8f;
  color: #8a6508;
  background: #fffaf0;
}
.sg-cto-chat-btn:hover:not(.is-disabled),
.sg-cto-chat-btn:focus-visible:not(.is-disabled) {
  border-color: #b8860b;
  color: #7a5906;
  background: #fff4dc;
}
.sg-title-block {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.sg-title-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.sg-page-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}
.sg-root-role {
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11.5px;
  font-weight: 500;
  color: var(--role-color, #b8860b);
  background: color-mix(in srgb, var(--role-color, #b8860b) 12%, #fff);
  border: 1px solid color-mix(in srgb, var(--role-color, #b8860b) 35%, #fff);
}
.sg-root-meta {
  max-width: 560px;
  font-size: 12px;
  color: #6b7280;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.sg-topbar-right {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
}

/* 四态统计徽章 */
.sg-stats {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.sg-stat {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  line-height: 18px;
  font-family: inherit;
  white-space: nowrap;
  background: #f3f4f6;
  color: #4b5563;
  border: 1px solid #e5e7eb;
  cursor: pointer;
  transition: box-shadow 0.15s ease, border-color 0.15s ease, filter 0.15s ease;
}
.sg-stat:hover {
  filter: brightness(0.98);
}
.sg-stat:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 1px;
}
.sg-stat.is-active {
  font-weight: 600;
  border-color: currentColor;
  box-shadow: 0 0 0 2px color-mix(in srgb, currentColor 22%, transparent);
}
.sg-stat-total {
  background: #fff;
  color: #374151;
}
.sg-stat.st-running {
  background: #eff6ff;
  color: #1d4ed8;
  border-color: #bfdbfe;
}
.sg-stat.st-completed {
  background: #ecfdf3;
  color: #15803d;
  border-color: #bbf7d0;
}
.sg-stat.st-failed {
  background: #fef2f2;
  color: #b91c1c;
  border-color: #fecaca;
}
.sg-stat.st-waiting {
  background: #f9fafb;
  color: #6b7280;
  border-color: #e5e7eb;
}
.sg-stat-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

.sg-refresh-info {
  font-size: 12px;
  color: #6b7280;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.sg-refresh-info.is-error {
  color: #b45309;
}

/* 状态卡片（缺参 / 加载中 / 首屏失败） */
.sg-state-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 56px 24px;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  text-align: center;
}
.sg-state-icon {
  color: #909399;
}
.sg-state-title {
  font-size: 15px;
  font-weight: 600;
  color: #1f2937;
}
.sg-state-desc {
  max-width: 520px;
  font-size: 13px;
  line-height: 1.6;
  color: #6b7280;
  word-break: break-word;
}
.sg-state-card.is-error .sg-state-title {
  color: #b91c1c;
}

/* 岗位任务筛选条（图谱头顶）：直接点击切换首席技术官全部任务 */
.sg-task-filter {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: 8px 14px;
  padding: 10px 14px;
  margin-bottom: 12px;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}
.sg-task-filter-head {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  font-size: 13px;
  font-weight: 600;
  color: #374151;
  white-space: nowrap;
}
.sg-task-filter-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.sg-task-filter-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: #92400e;
  background: #fef3c7;
}
.sg-task-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  min-width: 0;
  flex: 1 1 320px;
}
.sg-task-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  height: 30px;
  padding: 0 10px;
  border: 1px solid #e5e7eb;
  border-radius: 999px;
  background: #f9fafb;
  color: #4b5563;
  font-size: 12px;
  line-height: 18px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease, box-shadow 0.15s ease;
}
.sg-task-chip:hover {
  border-color: #d4b25c;
  background: #fffbeb;
  color: #374151;
}
.sg-task-chip:focus-visible {
  outline: 2px solid #b8860b;
  outline-offset: 1px;
}
.sg-task-chip.is-active {
  border-color: #b8860b;
  background: #fdf6e3;
  color: #7c5c08;
  font-weight: 600;
  box-shadow: 0 1px 3px rgba(184, 134, 11, 0.18);
}
.sg-task-more {
  display: inline-flex;
  align-items: center;
  height: 30px;
  padding: 0 10px;
  border: 1px dashed #d1c090;
  border-radius: 999px;
  background: #fffdf7;
  color: #92400e;
  font-size: 12px;
  line-height: 18px;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}
.sg-task-more:hover,
.sg-task-more:focus-visible {
  border-color: #b8860b;
  background: #fdf6e3;
  color: #7c5c08;
}
.sg-task-chip-dot {
  flex-shrink: 0;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #2563eb;
  animation: sg-chip-pulse 1.4s ease-out infinite;
}
.sg-task-chip-title {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.sg-task-chip-meta {
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 400;
  color: #9ca3af;
  white-space: nowrap;
}
.sg-task-chip.is-running .sg-task-chip-meta {
  color: #2563eb;
}
.sg-task-chip.is-active .sg-task-chip-meta {
  color: #92702a;
}
.sg-task-filter-hint {
  display: inline-flex;
  align-items: center;
  height: 30px;
  font-size: 12px;
  color: #9ca3af;
}
@keyframes sg-chip-pulse {
  0% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.45); }
  70% { box-shadow: 0 0 0 5px rgba(37, 99, 235, 0); }
  100% { box-shadow: 0 0 0 0 rgba(37, 99, 235, 0); }
}

/* 画布滚动区 */
.sg-canvas-scroll {
  overflow-x: auto;
  padding: 4px 2px 10px;
}

/* 状态图例 */
.sg-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  padding: 8px 4px 0;
  font-size: 12px;
  color: #6b7280;
}
.sg-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.lg-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.lg-running { background: #3b82f6; }
.lg-completed { background: #22c55e; }
.lg-failed { background: #ef4444; }
.lg-waiting { background: #c0c4cc; }

@media (max-width: 1100px) {
  .sg-topbar {
    align-items: flex-start;
  }
  .sg-root-meta {
    max-width: 100%;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sg-page .is-loading {
    animation: none !important;
  }
  .sg-task-chip-dot {
    animation: none !important;
  }
}
</style>
