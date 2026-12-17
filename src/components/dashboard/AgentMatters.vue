<!--
  AgentMatters：首页「员工事项」横排卡片 + 卡内任务列表 + 点击详细弹窗（2026-12-17 从 BriefingCard 拆出；同日改版：卡片横排 + 内嵌任务列表替代 hover 浮层，工作台页仍用旧版 BriefingCard）
  - 态势行：任务总数 / 运行中 / 完成 / 失败（失败 > 0 显示红色）
  - 时间范围切换：今日 / 近 7 天（el-radio-group，默认今日）+ 手动刷新
  - 卡片横排 .matter-grid（flex 不换行，一行等分宽度，容器 overflow-x:auto 兜底）：每员工一张 .matter-card-wrap（flex:1 1 0，min-width 约 220px）
    → .matter-card 卡片：头部 AvatarIcon(32, working) + 中文名（title 悬浮英文 id）+ 队长徽章（TOP_ADMIN）+ 岗位 tag
      + 状态灯 12px + 状态徽章（工作中=success / 空闲=info）+ 任务数 + 失败红徽章
      → 卡内任务列表 .matter-task-list（固定高度约 150px 内部滚动）：
        执行中任务全部（蓝色「执行中」tag + 呼吸点）+ 已完成任务按 time.updated 倒序最近 2 条（沿用 outcomeTag 完成/失败/中断配色）；
        两类合计为 0 时显示「暂无任务」小字；列表项点击 stopPropagation 只开 SessionConversationDrawer（不触发卡片弹窗）
    → 点击卡片本体 openDetail 打开 el-dialog 详细任务弹窗（宽 640px）：标题 = 员工中文名 + 岗位 tag + 工作状态；
      内容 = 该员工 rangeDays 内全部任务（待拍板优先 → 执行中 → 其余按 time.updated 倒序），任务项复用 session-card 结构与 openSession 行为（点击 stopPropagation）
  - 任务口径：「执行中」= usageStore.activeSessionMap 命中 running，或 无 outcome 且 time.updated 距今 < 90 秒（与 isWorkingAgent 同阈值，取并集）；
    「已完成」= outcome 有值（succeeded / failed / interrupted）
  - 排序规则（aggregateByAgent 纯函数，可注入 now）：TOP_ADMIN 置顶 → 工作中优先（isWorkingAgent）→ 任务数降序 → 最近活跃降序 → 名字升序兜底
  - 待拍板链路（仅首席技术官 TOP_ADMIN）：随 10 秒心跳拉取 client.permission.request.list()（兼容 r?.data ?? r），
    用 allSessions 建 sessionID→agent 映射筛出属于 TOP_ADMIN 会话的待审批请求（ctoPendingList / ctoPendingCount）；
    CTO 卡片在 N>0 时显示橙色「待拍板 N」徽章 + warning 边框高亮（.needs-confirm），徽章点击 stopPropagation 直接开详细弹窗；
    弹窗内待拍板任务项附橙色「需拍板」标识与 message/action 文案；接口失败 console.warn 静默降级不影响主列表
  - 数据链（复用既有 store，与旧版 BriefingCard 一致）：
      会话列表 ← opencode store 的 loadProjectSessions（directory 为空 = 全局视角，看全队）
      运行中   ← usage store 的 activeSessionMap（session.active 现成链路）
      岗位描述 ← opencode store 的 loadBuiltinAgents（GET /api/agent 的 description）
  - 聚合纯函数 aggregateByAgent / isWorkingAgent / TOP_ADMIN 从普通 <script> 块独立导出（校验脚本可直接 import）
  - 10 秒静默心跳 REFRESH_MS=10000（同时拉待拍板请求）+ defineExpose({ refresh }) 供 Dashboard 30 秒刷新定时器调用
  - 接口数据只经 Vue 插值 {{ }} 渲染，禁用 v-html；深色模式 / prefers-reduced-motion 保留
-->
<script>
// ===== 聚合纯函数（零依赖，从非 setup 块导出：校验脚本把本块源码写入临时 mjs 直接 import，
// 因此本块禁止 import 任何模块，本地日期逻辑在此自包含实现）=====

// 未指派分组名：session.agent 为 undefined/null/空串的会话全部归入该组
export const UNASSIGNED = '未指派'

// 最高管理员：置顶排序（export 供模板队长徽章复用同一常量；与任务栏的展示层硬编码口径一致）
export const TOP_ADMIN = 'lizhengkai_skill'

// 某时刻所在本机时区自然日的零点毫秒值（时区感知，防 UTC 跨日错位）
function startOfLocalDay(ts) {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * 按员工（agent）聚合会话列表。
 * @param {Array} sessions session.list 返回的会话数组
 * @param {number} rangeDays 时间范围：1=仅本机时区当日；其余=近 N 天（含今日）
 * @param {number} now 当前毫秒时间戳（默认 Date.now()，可注入便于校验排序与当日边界）
 * @returns {Array<{agent, count, failed, latestTitle, latestTs, sessions}>}
 *   排序（2026-12-17 改版）：TOP_ADMIN 置顶 → 工作中优先（isWorkingAgent）→ 任务数降序 → 最近活跃降序 → 名字升序兜底；
 *   组内 sessions 按创建时间倒序；缺 time.created 的会话直接过滤。
 */
export function aggregateByAgent(sessions, rangeDays, now = Date.now()) {
  const days = Number(rangeDays) > 0 ? Math.floor(Number(rangeDays)) : 1
  const start = startOfLocalDay(now) - (days - 1) * 24 * 3600 * 1000
  const groups = new Map()
  for (const s of sessions || []) {
    const created = s?.time?.created
    if (typeof created !== 'number' || !Number.isFinite(created) || created < start) continue
    const name = typeof s.agent === 'string' && s.agent.trim() !== '' ? s.agent : UNASSIGNED
    let g = groups.get(name)
    if (!g) {
      g = { agent: name, count: 0, failed: 0, latestTitle: '', latestTs: 0, sessions: [] }
      groups.set(name, g)
    }
    g.count++
    if (s.outcome === 'failed') g.failed++
    if (created > g.latestTs) {
      g.latestTs = created
      g.latestTitle = s.title || ''
    }
    g.sessions.push(s)
  }
  const out = [...groups.values()]
  // 组内会话按创建时间倒序（最新在前）
  for (const g of out) g.sessions.sort((a, b) => (b.time?.created ?? 0) - (a.time?.created ?? 0))
  // 组间排序（2026-12-17 改版）：TOP_ADMIN 置顶 → 工作中优先 → 任务数降序 → 最近活跃降序 → 名字升序（稳定兜底）
  out.sort((a, b) => {
    const aTop = a.agent === TOP_ADMIN ? 1 : 0
    const bTop = b.agent === TOP_ADMIN ? 1 : 0
    if (aTop !== bTop) return bTop - aTop
    const aWorking = isWorkingAgent(a.sessions, now) ? 1 : 0
    const bWorking = isWorkingAgent(b.sessions, now) ? 1 : 0
    if (aWorking !== bWorking) return bWorking - aWorking
    if (a.count !== b.count) return b.count - a.count
    if (a.latestTs !== b.latestTs) return b.latestTs - a.latestTs
    return a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0
  })
  return out
}

/**
 * 状态灯判定（Task 5 紧凑化）：该员工全部会话最新 time.updated 距 now 不足 thresholdMs → true（工作中）。
 * @param {Array} sessions 该员工的会话数组（aggregateByAgent 输出的 g.sessions）
 * @param {number} now 当前毫秒时间戳（默认 Date.now()，可注入便于测试）
 * @param {number} thresholdMs 工作中判定阈值毫秒数（默认 90_000 = 90 秒）
 * @returns {boolean} true=工作中（绿点呼吸）/ false=空闲（灰点）
 */
export function isWorkingAgent(sessions, now = Date.now(), thresholdMs = 90_000) {
  let latest = 0
  for (const s of sessions || []) {
    const u = s?.time?.updated
    if (typeof u === 'number' && Number.isFinite(u) && u > latest) latest = u
  }
  // 无任何有效 time.updated → 空闲；未来时间（now - latest 为负）视为活跃，与「刚刚」文案口径一致
  return latest > 0 && now - latest < thresholdMs
}
</script>

<script setup>
// 界面与数据链：rangeDays 切换重新聚合（computed），refresh() 供 Dashboard 定时器与工作台页调用；
// 组件内另有 REFRESH_MS 10 秒静默心跳跟踪工作状态 + 待拍板请求（用户要求，与 Dashboard 30 秒全家桶刷新并存）
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { Clock } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { useUsageStore } from '../../stores/usage.js'
import { matchRole } from '../../constants/agentRoles.js'
import { FALLBACK_PERSONA_NAMES } from '../../utils/agentfile.js'
import { getOpencodeClient } from '../../api/client.js'
import AvatarIcon from '../workbench/AvatarIcon.vue'
import SessionConversationDrawer from '../workbench/SessionConversationDrawer.vue'

// props 无必填：directory 为空（默认）= 全局视角（全队会话）；传入则只看该项目
const props = defineProps({
  directory: { type: String, default: '' }
})

const store = useOpenCodeStore()
const usageStore = useUsageStore()

const loading = ref(false)
const allSessions = ref([]) // 最近会话原始列表（refresh 时拉取）
const rangeDays = ref(1) // 1=今日 / 7=近 7 天
const msgDialog = ref(false) // 会话详情对话框显隐
const dialogSession = ref(null) // 对话框对应的会话
const loadError = ref('') // 加载失败提示（失败时展示旧值清空后的空态，不崩溃）
const tickNow = ref(Date.now()) // 「执行中」90 秒窗口的判定基准：随每轮拉数推进，驱动任务分类 computed 重算
const pendingPermissions = ref([]) // 待审批权限请求（待拍板提示数据源；接口失败保留旧值静默降级）
const detailVisible = ref(false) // 员工详细任务弹窗显隐
const detailAgent = ref('') // 详细任务弹窗对应的员工 id

// 聚合：aggregateByAgent 来自普通 <script> 块（双块合并同一模块作用域，setup 直接可用）
const grouped = computed(() => aggregateByAgent(allSessions.value, rangeDays.value))

// 工作状态预计算：每个员工区块只判一次 isWorkingAgent，模板直接读 g.working
// （状态灯 class / 文字徽章 type 与文案 / AvatarIcon 的 working prop 共用同一份结果，口径不漂移）
const groupedWithStatus = computed(() =>
  grouped.value.map((g) => ({ ...g, working: isWorkingAgent(g.sessions) }))
)

// 态势行：总数 / 运行中（全局实时数，session.active 口径）/ 完成 / 失败
const stats = computed(() => {
  let done = 0
  for (const g of grouped.value) for (const s of g.sessions) if (s.outcome === 'succeeded') done++
  return {
    total: grouped.value.reduce((sum, g) => sum + g.count, 0),
    running: usageStore.activeSessionCount,
    done,
    failed: grouped.value.reduce((sum, g) => sum + g.failed, 0)
  }
})

// 单会话「执行中」判定（2026-12-17 口径）：activeSessionMap 命中 running（并集去重优先），
// 或 无 outcome 且 time.updated 距今 < 90 秒（与 isWorkingAgent 同阈值）
function isSessionRunning(s, now = tickNow.value) {
  const active = usageStore.activeSessionMap[s.id]
  if (active && active.type === 'running') return true
  if (s.outcome) return false
  const u = s?.time?.updated
  return typeof u === 'number' && Number.isFinite(u) && now - u < 90_000
}

// 状态 tag：执行中 = 蓝色「执行中」（模板配呼吸点）；其余沿用 outcomeTag 配色（完成/失败/中断）；无 outcome 返回 null
function taskTag(s) {
  if (isSessionRunning(s)) return { text: '执行中', type: 'primary', running: true }
  return outcomeTag(s)
}

// 卡内任务列表口径（2026-12-17）：执行中全部（time.updated 倒序）+ 已完成（outcome 有值）取最近 2 条
function cardTaskList(g) {
  const now = tickNow.value
  const running = []
  const done = []
  for (const s of g.sessions || []) {
    if (isSessionRunning(s, now)) running.push(s)
    else if (s.outcome) done.push(s)
  }
  running.sort((a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0))
  done.sort((a, b) => (b.time?.updated ?? 0) - (a.time?.updated ?? 0))
  return [...running, ...done.slice(0, 2)]
}

// 详细弹窗当前员工分组（随 allSessions / rangeDays 实时刷新）
const detailGroup = computed(() => groupedWithStatus.value.find((g) => g.agent === detailAgent.value) || null)

// 详细弹窗任务列表：该员工 rangeDays 内全部会话，
// 排序：待拍板优先（该会话有待审批请求）→ 执行中 → 其余按 time.updated 倒序（同层并列按 time.updated 倒序）
const detailTasks = computed(() => {
  const now = tickNow.value
  const list = [...(detailGroup.value?.sessions ?? [])]
  list.sort((a, b) => {
    const aPending = pendingRequestsOf(a.id).length > 0 ? 1 : 0
    const bPending = pendingRequestsOf(b.id).length > 0 ? 1 : 0
    if (aPending !== bPending) return bPending - aPending
    const aRun = isSessionRunning(a, now) ? 1 : 0
    const bRun = isSessionRunning(b, now) ? 1 : 0
    if (aRun !== bRun) return bRun - aRun
    return (b.time?.updated ?? 0) - (a.time?.updated ?? 0)
  })
  return list
})

// sessionID → agent 映射（空值归入「未指派」组，与 aggregateByAgent 口径一致）：用于判定待审批请求归属
const sessionAgentMap = computed(() => {
  const map = new Map()
  for (const s of allSessions.value) {
    if (!s?.id) continue
    map.set(s.id, typeof s.agent === 'string' && s.agent.trim() !== '' ? s.agent : UNASSIGNED)
  }
  return map
})

// 首席技术官（TOP_ADMIN）会话的待审批请求 = 待拍板列表；本版只做提示，不代批
const ctoPendingList = computed(() =>
  pendingPermissions.value.filter((p) => sessionAgentMap.value.get(p.sessionID) === TOP_ADMIN)
)
const ctoPendingCount = computed(() => ctoPendingList.value.length)

// sessionID → 待审批请求数组（详细弹窗内按任务项挂「需拍板」标识与文案）
const pendingBySession = computed(() => {
  const map = new Map()
  for (const p of pendingPermissions.value) {
    if (!p?.sessionID) continue
    const arr = map.get(p.sessionID) || []
    arr.push(p)
    map.set(p.sessionID, arr)
  }
  return map
})
function pendingRequestsOf(sessionId) {
  return pendingBySession.value.get(sessionId) || []
}
// 待拍板文案：有 message 显示 message，否则显示 action（都缺失兜底「待拍板」）
function pendingText(p) {
  return p?.message || p?.action || '待拍板'
}

// 拉取待审批权限请求（10 秒心跳一并触发）：兼容 SDK 端点形状不统一（r?.data ?? r），
// 失败仅 console.warn 并保留旧值，静默降级不影响员工事项主列表；内部防重入避免 10 秒重入叠加
let pendingLoading = false
async function loadPendingPermissions() {
  if (pendingLoading) return
  pendingLoading = true
  try {
    const client = await getOpencodeClient()
    const r = await client.permission.request.list()
    const list = Array.isArray(r?.data) ? r.data : Array.isArray(r) ? r : []
    pendingPermissions.value = list
  } catch (e) {
    console.warn('[AgentMatters] 待拍板请求拉取失败:', e?.message ?? e)
  } finally {
    pendingLoading = false
  }
}

// 拉数共用体：全量库通常远小于 200（实测 105），limit 200 一次拿够近 7 天数据。
// refresh（有声）与 refreshSilent（静默心跳）都走它，失败语义由调用方各自决定
async function loadData() {
  allSessions.value = await store.loadProjectSessions(props.directory, 200)
  // 岗位描述（matchRole 的输入）：未加载过才拉，避免重复请求
  if (!store.agentsLoaded) await store.loadBuiltinAgents()
  // 运行中计数：内部有防重入与异常吞并，不阻塞主列表
  usageStore.loadActiveSessions()
  // 判定基准推进 + 待拍板请求（内部吞异常，不拖垮主列表）
  tickNow.value = Date.now()
  await loadPendingPermissions()
}

// 对外刷新：Dashboard 刷新定时器（30 秒全家桶）与工作台页均调它；失败置 loadError 并清空列表（空态兜底）
async function refresh() {
  loading.value = true
  loadError.value = ''
  try {
    await loadData()
  } catch (e) {
    loadError.value = e?.message ?? String(e)
    allSessions.value = []
  } finally {
    loading.value = false
  }
}

// ===== 内建 10 秒心跳（用户要求 10s 跟踪工作状态）=====
const REFRESH_MS = 10000 // 用户要求 10s 跟踪工作状态
let refreshTimer = null
// 静默刷新：不碰 loading（不闪刷新按钮转圈）、失败只留控制台痕迹（不打扰，保留旧数据下一轮再试）；
// 手动刷新进行中则跳过本轮，防止并发交错
async function refreshSilent() {
  if (loading.value) return
  try {
    await loadData()
  } catch (e) {
    console.warn('[AgentMatters] 10 秒静默刷新失败:', e?.message ?? e)
  }
}
onMounted(() => {
  refresh()
  refreshTimer = setInterval(refreshSilent, REFRESH_MS)
  loadPersonaNames()
})
onBeforeUnmount(() => {
  if (refreshTimer) {
    clearInterval(refreshTimer)
    refreshTimer = null
  }
})

// 对外暴露 refresh：Dashboard 刷新定时器（briefingCardRef.value?.refresh()）与工作台页调用
defineExpose({ refresh })

// 点击任务项打开会话详情对话框
function openSession(s) {
  dialogSession.value = s
  msgDialog.value = true
}

// 点击卡片/待拍板徽章打开员工详细任务弹窗
function openDetail(g) {
  detailAgent.value = g.agent
  detailVisible.value = true
}

// 岗位匹配：session.agent 存的是 agent id，到 GET /api/agent 列表找 description 再过 matchRole
function agentDesc(name) {
  const a = store.builtinAgents.find((x) => x.id === name || x.name === name)
  return a?.description ?? ''
}
function roleKeyOf(name) {
  return matchRole(agentDesc(name))?.key ?? ''
}
function roleNameOf(name) {
  return matchRole(agentDesc(name))?.name ?? '未设岗'
}

// agent id → 中文人格名（store 快照映射，键 = 文件名去 .md 后缀 = 运行时 id）：
// 映射未命中（explore/general/lizhengkai_skill 等内置无文件人格）返回空串，模板 `|| name` 兜底显示 id
// 快照映射未命中或预拉失败（RPC 异常、文件拒载）时，回退写死兜底表（2026-12-17）：
// 动态解析结果优先，兜底表只补空值；lizhengkai_skill 等无映射 id 仍返回空串，模板回退显示英文 id
function personaNameOf(id) {
  return store.agentPersonaNameMap.get(id) || FALLBACK_PERSONA_NAMES[id] || ''
}

// 文件 agent 人格名快照预拉（员工区块中文名显示的数据源）：进卡后静默拉一次，失败不打扰
// （服务端 agents.list.files 500 期间员工区块回退显示 id；不进 10 秒心跳循环，避免高频重试）
async function loadPersonaNames() {
  try {
    if (!store.agentFilesLoaded) await store.loadAgentFiles()
    if (store.agentFileDetails.size === 0) await store.loadAgentFileDetails()
  } catch (e) {
    console.warn('[AgentMatters] 文件 Agent 人格名预拉失败:', e?.message ?? e)
  }
}

// 相对时间展示（与 SessionTimeline 同语义；缺失/无效返回 '-'，未来时间兜底「刚刚」）
function formatTime(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '-'
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return '-'
  const diff = Date.now() - ts
  if (diff < 0) return '刚刚'
  if (diff < 60 * 1000) return '刚刚'
  if (diff < 3600 * 1000) return `${Math.floor(diff / 60000)} 分钟前`
  if (diff < 24 * 3600 * 1000) return `${Math.floor(diff / 3600000)} 小时前`
  if (diff < 7 * 24 * 3600 * 1000) return `${Math.floor(diff / 86400000)} 天前`
  const p = (x) => String(x).padStart(2, '0')
  return `${date.getMonth() + 1}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`
}

// 模型展示名："providerID/modelID" 短形态（与 SessionTimeline 同语义）
function modelName(model) {
  if (!model || !model.providerID || !model.id) return ''
  return `${model.providerID}/${model.id}`
}

// 单会话 token 汇总文案：入/出（含推理时标注）；全 0 返回空串不展示
function formatTokenCount(n) {
  if (!Number.isFinite(n)) return '0'
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`
  return String(n)
}
function tokenSummary(session) {
  const tokens = session.tokens
  if (!tokens || typeof tokens !== 'object') return ''
  const input = tokens.input || 0
  const output = tokens.output || 0
  const reasoning = tokens.reasoning || 0
  if (input === 0 && output === 0 && reasoning === 0) return ''
  const base = `${formatTokenCount(input)} 入 / ${formatTokenCount(output)} 出`
  return reasoning > 0 ? `${base} / ${formatTokenCount(reasoning)} 推理` : base
}

// 会话结果标签：失败红 / 中断橙 / 成功绿；未知（undefined）不显示标签
function outcomeTag(s) {
  if (s.outcome === 'failed') return { text: '失败', type: 'danger' }
  if (s.outcome === 'interrupted') return { text: '中断', type: 'warning' }
  if (s.outcome === 'succeeded') return { text: '完成', type: 'success' }
  return null
}
</script>

<template>
  <div class="matter-card-root" v-loading="loading && allSessions.length === 0">
    <!-- 卡头：标题 + 时间范围切换 + 手动刷新 -->
    <div class="briefing-header">
      <div class="header-left">
        <span class="briefing-title">📋 员工事项</span>
        <el-radio-group v-model="rangeDays" size="small">
          <el-radio-button :value="1">今日</el-radio-button>
          <el-radio-button :value="7">近 7 天</el-radio-button>
        </el-radio-group>
      </div>
      <el-button size="small" text @click="refresh" :loading="loading">
        刷新
      </el-button>
    </div>

    <!-- 加载失败提示（列表清空走空态，不崩溃） -->
    <div v-if="loadError" class="error-hint">员工事项加载失败：{{ loadError }}</div>

    <!-- 空态：无任何会话 -->
    <el-empty
      v-else-if="!loading && allSessions.length === 0"
      description="在 OpenCode 里发起会话后，这里会出现员工事项"
      :image-size="80"
    />

    <template v-else>
      <!-- 态势行：失败数 > 0 时红色告警 -->
      <div class="stats-row">
        <div class="stat">
          <span class="stat-num">{{ stats.total }}</span>
          <span class="stat-label">任务总数</span>
        </div>
        <div class="stat">
          <span class="stat-num running">{{ stats.running }}</span>
          <span class="stat-label">运行中</span>
        </div>
        <div class="stat">
          <span class="stat-num success">{{ stats.done }}</span>
          <span class="stat-label">完成</span>
        </div>
        <div class="stat">
          <span class="stat-num" :class="{ danger: stats.failed > 0 }">{{ stats.failed }}</span>
          <span class="stat-label">失败</span>
        </div>
      </div>

      <!-- 员工事项横排卡片：flex 不换行一行等分（容器横向滚动兜底），点击卡片本体打开详细任务弹窗 -->
      <div class="matter-grid">
        <div
          v-for="g in groupedWithStatus"
          :key="g.agent"
          class="matter-card-wrap"
          :class="{ 'needs-confirm': g.agent === TOP_ADMIN && ctoPendingCount > 0 }"
          @click="openDetail(g)"
        >
          <div class="matter-card">
            <div class="matter-card-head">
              <AvatarIcon :role-key="roleKeyOf(g.agent)" :agent-name="g.agent" :size="32" :working="g.working" />
              <div class="matter-info">
                <div class="matter-name-row">
                  <!-- 中文名优先：映射有人格名显示中文人名，title 悬浮保留英文 id 便于对照 -->
                  <span class="agent-name" :title="g.agent">{{ personaNameOf(g.agent) || g.agent }}</span>
                  <!-- 队长徽章：复用普通 script 块导出常量 TOP_ADMIN -->
                  <el-tag v-if="g.agent === TOP_ADMIN" size="small" type="warning">队长</el-tag>
                </div>
                <div class="matter-meta">
                  <el-tag size="small" type="info">{{ roleNameOf(g.agent) }}</el-tag>
                  <span class="status-dot" :class="g.working ? 'working' : 'idle'" :title="g.working ? '工作中' : '空闲'" />
                  <el-tag size="small" :type="g.working ? 'success' : 'info'" class="status-tag">
                    {{ g.working ? '工作中' : '空闲' }}
                  </el-tag>
                </div>
              </div>
              <div class="matter-count">
                <span class="agent-count">{{ g.count }} 个任务</span>
                <el-tag v-if="g.failed > 0" size="small" type="danger">失败 {{ g.failed }}</el-tag>
              </div>
            </div>
            <!-- CTO 待拍板徽章：点击 stopPropagation 直接打开首席技术官详细任务弹窗 -->
            <el-tag
              v-if="g.agent === TOP_ADMIN && ctoPendingCount > 0"
              size="small"
              type="warning"
              class="pending-badge"
              @click.stop="openDetail(g)"
            >
              待拍板 {{ ctoPendingCount }}
            </el-tag>
            <!-- 卡内任务列表：执行中全部 + 已完成最近 2 条（固定高度内部滚动）；点击任务项只开对话抽屉 -->
            <div class="matter-task-list">
              <template v-if="cardTaskList(g).length > 0">
                <div
                  v-for="s in cardTaskList(g)"
                  :key="s.id"
                  class="matter-task-item"
                  title="点击查看对话上下文"
                  @click.stop="openSession(s)"
                >
                  <span class="matter-task-title" :title="s.title">{{ s.title || '（无标题会话）' }}</span>
                  <el-tag
                    v-if="taskTag(s)"
                    size="small"
                    :type="taskTag(s).type"
                    class="matter-task-tag"
                    :class="{ running: taskTag(s).running }"
                  >
                    <span v-if="taskTag(s).running" class="task-dot" />
                    {{ taskTag(s).text }}
                  </el-tag>
                </div>
              </template>
              <div v-else class="matter-task-empty">暂无任务</div>
            </div>
          </div>
        </div>
      </div>
    </template>

    <!-- 员工详细任务弹窗（点击卡片打开）：标题 = 中文名 + 岗位 tag + 工作状态；
         内容 = 该员工全部任务（待拍板优先 → 执行中 → 其余按 time.updated 倒序），待拍板任务带橙色「需拍板」标识 -->
    <el-dialog v-model="detailVisible" width="640px" append-to-body>
      <template #title>
        <div class="detail-title">
          <span class="detail-name" :title="detailAgent">{{ personaNameOf(detailAgent) || detailAgent }}</span>
          <el-tag size="small" type="info">{{ roleNameOf(detailAgent) }}</el-tag>
          <span class="status-dot" :class="detailGroup?.working ? 'working' : 'idle'" />
          <el-tag size="small" :type="detailGroup?.working ? 'success' : 'info'">
            {{ detailGroup?.working ? '工作中' : '空闲' }}
          </el-tag>
        </div>
      </template>
      <div class="detail-body">
        <el-empty v-if="detailTasks.length === 0" description="暂无任务" :image-size="60" />
        <template v-else>
          <div
            v-for="s in detailTasks"
            :key="s.id"
            class="session-card detail-task"
            title="点击查看对话上下文"
            @click.stop="openSession(s)"
          >
            <div class="session-header">
              <span class="session-title" :title="s.title">{{ s.title || '（无标题会话）' }}</span>
              <div class="session-time">
                <el-icon><Clock /></el-icon>
                {{ formatTime(s.time?.created) }}
              </div>
            </div>
            <!-- 待拍板任务：橙色「需拍板」标识 + message/action 文案 -->
            <div v-if="pendingRequestsOf(s.id).length > 0" class="pending-info">
              <el-tag size="small" type="warning">需拍板</el-tag>
              <span v-for="p in pendingRequestsOf(s.id)" :key="p.id || pendingText(p)" class="pending-text">
                {{ pendingText(p) }}
              </span>
            </div>
            <div class="session-footer">
              <el-tag v-if="taskTag(s)" size="small" :type="taskTag(s).type" :class="{ running: taskTag(s).running }">
                <span v-if="taskTag(s).running" class="task-dot" />
                {{ taskTag(s).text }}
              </el-tag>
              <el-tag v-if="modelName(s.model)" size="small">{{ modelName(s.model) }}</el-tag>
              <span v-if="tokenSummary(s)" class="session-tokens">{{ tokenSummary(s) }}</span>
              <span v-if="typeof s.cost === 'number' && s.cost > 0" class="session-cost">
                ${{ s.cost.toFixed(4) }}
              </span>
            </div>
          </div>
        </template>
      </div>
    </el-dialog>

    <!-- 会话详情抽屉（工作台已验证组件：markdown+mermaid 渲染、10 秒自动刷新、续聊输入、可点选项）。
         leaderName/leaderAgentId 不传：事项会话对象无队长映射，Drawer 内 alignSessionAgent 拿到空串直接跳过，
         不会误切会话执行者；directory 传会话自带的项目目录，头部展示目录名 -->
    <SessionConversationDrawer
      v-model="msgDialog"
      :session-id="dialogSession?.id"
      :session-title="dialogSession?.title"
      :session-time="dialogSession?.time?.created ?? 0"
      :directory="dialogSession?.location?.directory ?? ''"
    />
  </div>
</template>

<style scoped>
/* 外层容器：圆角与边框由外层承担（不设 overflow:hidden，横向滚动由 .matter-grid 自己承担） */
.matter-card-root {
  background: #fff;
  border-radius: 12px;
  border: 1px solid #e5e7eb;
}
.briefing-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 20px;
  border-bottom: 1px solid #f3f4f6;
  background: #fafbfc;
  border-radius: 12px 12px 0 0; /* 外层不裁溢出时由卡头自身承担顶部圆角 */
}
.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
.briefing-title {
  font-size: 15px;
  font-weight: 600;
  color: #1f2937;
}
.error-hint {
  padding: 12px 20px;
  color: #dc2626;
  font-size: 13px;
}

/* 态势行：数字大、标签小 */
.stats-row {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  padding: 12px 20px;
  border-bottom: 1px solid #f3f4f6;
}
.stat {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 60px;
}
.stat-num {
  font-size: 18px;
  font-weight: 700;
  color: #1f2937;
  font-family: 'SF Mono', Monaco, monospace;
  line-height: 1.2;
}
.stat-num.success {
  color: #16a34a;
}
.stat-num.running {
  color: #2563eb;
}
.stat-num.danger {
  color: #dc2626;
}
.stat-label {
  font-size: 12px;
  color: #9ca3af;
  margin-top: 2px;
}

/* 员工事项卡片：一行横排不换行，每卡 flex:1 1 0 等分 + min-width 兜底，容器横向滚动（2026-12-17 改版） */
.matter-grid {
  display: flex;
  flex-wrap: nowrap;
  gap: 12px;
  padding: 14px 20px;
  overflow-x: auto;
  scrollbar-width: thin;
  scrollbar-color: #c7cdd6 transparent;
}
/* 卡片包裹层：flex 等分宽度 + 最小宽度；点击卡片本体打开详细任务弹窗 */
.matter-card-wrap {
  position: relative;
  flex: 1 1 0;
  min-width: 220px;
  max-width: 100%;
  outline: none;
  cursor: pointer;
}
.matter-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding: 10px 12px;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 12px;
  transition: border-color 0.2s, box-shadow 0.2s;
}
.matter-card-wrap:hover .matter-card {
  border-color: #3b82f6;
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.15);
}
/* 首席技术官有待拍板事项：warning 边框高亮（写在 hover 之后，保证橙色不被 hover 蓝色覆盖） */
.matter-card-wrap.needs-confirm .matter-card {
  border-color: #f59e0b;
  box-shadow: 0 0 0 2px rgba(245, 158, 11, 0.16);
}
.matter-card-head {
  display: flex;
  align-items: center;
  gap: 10px;
}
.matter-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
  flex: 1;
}
.matter-name-row {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.matter-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.matter-count {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  flex-shrink: 0;
}
.agent-name {
  min-width: 0;
  max-width: 120px;
  font-size: 13px;
  font-weight: 600;
  color: #1f2937;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agent-count {
  font-size: 11px;
  color: #9ca3af;
  white-space: nowrap;
}
.status-tag {
  flex-shrink: 0;
}

/* CTO 待拍板徽章（卡片内独立一行） */
.pending-badge {
  align-self: flex-start;
  flex-shrink: 0;
  cursor: pointer;
}

/* 卡内任务列表：固定高度约 150px 内部滚动（2026-12-17 改版：替代 hover 浮层） */
.matter-task-list {
  height: 150px;
  overflow-y: auto;
  padding-top: 6px;
  border-top: 1px solid #f3f4f6;
  scrollbar-width: thin;
  scrollbar-color: #c7cdd6 transparent;
}
.matter-task-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 6px;
  border-radius: 6px;
  cursor: pointer;
  transition: background-color 0.15s;
}
.matter-task-item:hover {
  background: #f3f4f6;
}
.matter-task-title {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: #374151;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.matter-task-tag {
  flex-shrink: 0;
}
.matter-task-empty {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 130px;
  font-size: 12px;
  color: #9ca3af;
}
/* 执行中 tag 内的呼吸点（沿用 status-dot working 的 dot-pulse 呼吸动画思路） */
.task-dot {
  display: inline-block;
  width: 6px;
  height: 6px;
  margin-right: 4px;
  border-radius: 50%;
  background: #2563eb;
  vertical-align: middle;
  animation: dot-pulse 2s infinite;
}

/* 状态灯：working=绿点呼吸（工作中）/ idle=灰点（空闲），12px */
.status-dot {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  flex-shrink: 0;
}
.status-dot.working {
  background: #16a34a;
  animation: dot-pulse 2s infinite;
}
.status-dot.idle {
  background: #9ca3af;
}
@keyframes dot-pulse {
  0%,
  100% {
    opacity: 1;
    transform: scale(1);
  }
  50% {
    opacity: 0.45;
    transform: scale(1.35);
  }
}
/* 系统开了「减少动态效果」时关掉呼吸动画（与 AvatarIcon 同一无障碍约束） */
@media (prefers-reduced-motion: reduce) {
  .status-dot.working {
    animation: none;
  }
  .task-dot {
    animation: none;
  }
}

/* 详细任务弹窗（点击卡片打开） */
.detail-title {
  display: flex;
  align-items: center;
  gap: 8px;
}
.detail-name {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}
.detail-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 60vh;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #c7cdd6 transparent;
}
/* 待拍板任务项：橙色「需拍板」标识 + message/action 文案 */
.pending-info {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 6px;
}
.pending-text {
  font-size: 12px;
  color: #b45309;
  word-break: break-all;
}

.session-card {
  background: #fff;
  border-radius: 12px;
  padding: 12px 16px;
  border: 1px solid #e5e7eb;
  transition: all 0.2s;
  cursor: pointer;
}
.session-card:hover {
  border-color: #3b82f6;
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.15);
  transform: translateX(4px);
}
.session-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
}
.session-title {
  font-size: 14px;
  color: #374151;
  font-weight: 500;
  word-break: break-word;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}
.session-time {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: #9ca3af;
  flex-shrink: 0;
}
.session-footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 6px;
}
.session-tokens,
.session-cost {
  font-size: 12px;
  color: #9ca3af;
  font-family: 'SF Mono', Monaco, monospace;
}

/* 深色模式（与 SessionTimeline 同思路） */
@media (prefers-color-scheme: dark) {
  .matter-card-root {
    background: #1f2937;
    border-color: #374151;
  }
  .briefing-header {
    background: #111827;
    border-color: #374151;
  }
  .briefing-title {
    color: #e5e7eb;
  }
  .stats-row {
    border-color: #374151;
  }
  .stat-num {
    color: #e5e7eb;
  }
  .matter-card {
    background: #111827;
    border-color: #374151;
  }
  .matter-task-list {
    border-top-color: #374151;
  }
  .matter-task-title {
    color: #e5e7eb;
  }
  .matter-task-item:hover {
    background: #1f2937;
  }
  .matter-grid,
  .matter-task-list,
  .detail-body {
    scrollbar-color: #4b5563 transparent;
  }
  .agent-name {
    color: #e5e7eb;
  }
  .session-card {
    background: #111827;
    border-color: #374151;
  }
  .session-title {
    color: #e5e7eb;
  }
  .detail-name {
    color: #e5e7eb;
  }
  .pending-text {
    color: #fbbf24;
  }
}
</style>
