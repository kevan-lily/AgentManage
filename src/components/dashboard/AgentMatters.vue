<!--
  AgentMatters：首页「员工事项」横排卡片 + 卡内任务列表 + 点击卡片放大查看全量任务（2026-12-17 从 BriefingCard 拆出；同日改版：卡片横排 + 内嵌任务列表替代 hover 浮层，工作台页仍用旧版 BriefingCard；
  同日晚间再改版：参考 GitAdminLog 点击放大交互，点击卡片放大（expanded flex 放大）、其余卡按比例收缩，原 el-dialog 详细任务弹窗移除、内容搬进放大卡内）
  - 态势行：任务总数 / 运行中 / 完成 / 失败（失败 > 0 显示红色）；失败数量隔壁为「当前任务项目」列表（2026-12-17）：
    项目名取当前时间范围内会话的 projectNameOf（去重排序），点击项目筛选所有员工卡上的任务（重算卡内任务数/失败数，无匹配任务的卡隐藏），再点取消回「全部」
  - 时间范围切换：今日 / 近 7 天（el-radio-group，默认今日）+ 手动刷新 + 「＋ 新建任务卡」跨页入口（跳工作台自动开新建抽屉）
  - 「查看全部」（2026-12-18 Task 2）：头部按钮切换 showAllSessions 展开态，卡内展开 .all-sessions-panel 全量会话任务列表
    （跨全部员工、全部时间，allSessionsByActivity 按最近活动倒序：updated 优先、回退 created、无效记 0、相同按 String(id) 升序），
    列表项点击 openSession 打开会话抽屉；展开态隐藏态势行/项目筛选/卡片网格与时间范围切换，列表区限高 60vh 内部滚动；
    loadData 拉取上限 200 → 500（实测服务端接受 limit 500，当前会话总数 298 条）
  - 卡片横排 .matter-grid（flex 不换行，一行等分宽度，容器 overflow-x:auto 兜底）：每员工一张 .matter-card-wrap（flex:1 1 0，min-width 约 220px）
    （2026-12-17 用户要求：点击放大时改为横向扩展，其余卡片换到下面一排——放大态 .matter-grid 加 has-expanded 开启换行，放大卡 order:-1 + flex:1 0 100% 占满整行，其余卡在下一排等分）
    → .matter-card 卡片：头部 AvatarIcon(32, working) + 中文名（title 悬浮英文 id）+ 队长徽章（TOP_ADMIN）+ 岗位 tag
      （2026-12-17 状态收敛：岗位 tag 承载全部工作状态色——空闲恒 info 灰；working 下上下文 ≥140K 红 danger / ≥80K 橙 warning /
      否则绿 success；橙红仅在执行任务时判断、空闲一律灰（用户口径），title 悬浮状态原因）+ 任务数 + 失败红徽章
      → 卡内任务列表 .matter-task-list（固定高度约 180px 内部滚动）：
        执行中任务全部（蓝色「执行中」tag + 呼吸点）+ 已完成任务按 time.updated 倒序最近 4 条（沿用 outcomeTag 完成/失败/中断配色）；
        两类合计为 0 时显示「暂无任务」小字；列表项点击 stopPropagation 只开 SessionConversationDrawer（不触发卡片放大）
    → 点击卡片 toggleExpand 放大（同一时刻只放大一张，同键再点收起、异键切换）：
      放大卡 .expanded 横向占满整行（flex:1 0 100% + order:-1），.matter-grid.has-expanded 开启换行，其余卡片移到下面一排，卡内收起态任务列表替换为全量任务详情
      （待拍板优先 → 执行中 → 其余按 time.updated 倒序），任务项复用 session-card 结构与 openSession 行为（点击 stopPropagation）
  - 任务口径：「执行中」= usageStore.activeSessionMap 命中 running，或 无 outcome 且 time.updated 距今 < 90 秒（与 isWorkingAgent 同阈值，取并集）；
    「已完成」= outcome 有值（succeeded / failed / interrupted）
  - 卡片头部展示最近活动时间：aggregateByAgent 每组输出 lastActiveTs（组内会话 time.updated ?? time.created 的最大值），
    纯函数 formatRelativeTime(ts, now) 按 tickNow（10 秒心跳推进）格式化为「刚刚 / N 分钟前 / N 小时前 / N 天前 / M-D HH:mm」
  - 排序规则（aggregateByAgent 纯函数，可注入 now）：TOP_ADMIN 置顶 → 工作中优先（isWorkingAgent）→ 任务数降序 → 最近活跃降序 → 名字升序兜底；
    纳入口径（2026-12-18 修正）：created 在区间内，或 updated 在区间内，或 runningMap（session.active 运行中映射）命中运行中；
    缺 time.created 的会话直接过滤（保持原规则）；旧创建旧更新且未运行的会话不纳入
  - 待拍板链路（permission 请求 + 表单，仅首席技术官 TOP_ADMIN）：随 10 秒心跳拉取 client.permission.request.list() 与 client.form.list()（兼容 r?.data ?? r），
    用 allSessions 建 sessionID→agent 映射筛出属于 TOP_ADMIN 会话的待拍板项（ctoPendingList / ctoFormsList，计数 ctoPendingCount = 两者之和）；
    CTO 卡片在 N>0 时显示橙色「待拍板 N」徽章 + warning 边框高亮（.needs-confirm），徽章点击 stopPropagation 直接放大该卡；
    放大卡内待拍板任务项附橙色标识与文案：permission 项提供「批准」（decision='once'）/「拒绝」（decision='reject'）按钮调用 client.permission.reply；
    表单项显示标题与字段数，可展开填写（string 支持 options 用 el-select / number/integer 用 el-input-number / boolean 用 el-switch /
    multiselect 用 el-select multiple / external 只读；hidden 与未知类型不渲染），提交调 client.session.form.reply、取消调 client.session.form.cancel；
    每请求/表单独立 busy 防重入，成功后重新拉取待拍板列表并 ElMessage 提示；接口失败 console.warn 静默降级保留旧值不影响主列表
  - 数据链（复用既有 store，与旧版 BriefingCard 一致）：
      会话列表 ← opencode store 的 loadProjectSessions（directory 为空 = 全局视角，看全队）
      运行中   ← usage store 的 activeSessionMap（session.active 现成链路）
      岗位描述 ← opencode store 的 loadBuiltinAgents（GET /api/agent 的 description）
  - 聚合纯函数 aggregateByAgent / isWorkingAgent / TOP_ADMIN 从普通 <script> 块独立导出（校验脚本可直接 import）
  - 动态静默心跳 refreshIntervalMs（2026-12-17 刷新分级：有运行中会话 3s / 无 10s，随 usageStore.activeSessionCount 切换，
    同时拉待拍板请求）+ defineExpose({ refresh }) 供 Dashboard 全局刷新定时器调用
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
 * @param {Object} [runningMap={}] 运行中会话映射（session.active 返回值，形状 { [sessionID]: { type: 'running' } }）；
 *   缺省为空对象，旧调用保持兼容（2026-12-18 口径修正新增）
 * @returns {Array<{agent, count, failed, latestTitle, latestTs, lastActiveTs, sessions}>}
 *   排序（2026-12-17 改版）：TOP_ADMIN 置顶 → 工作中优先（isWorkingAgent）→ 任务数降序 → 最近活跃降序 → 名字升序兜底；
 *   组内 sessions 按创建时间倒序；
 *   纳入条件（2026-12-18 口径修正）：created 在区间内，或 updated 在区间内，或 runningMap 命中运行中；
 *   缺 time.created 的会话直接过滤（保持原规则）。
 */
export function aggregateByAgent(sessions, rangeDays, now = Date.now(), runningMap = {}) {
  const days = Number(rangeDays) > 0 ? Math.floor(Number(rangeDays)) : 1
  const start = startOfLocalDay(now) - (days - 1) * 24 * 3600 * 1000
  const groups = new Map()
  for (const s of sessions || []) {
    const created = s?.time?.created
    // created 缺失/非有限数值：保持原规则直接过滤（即使 updated 在区间内或运行中也不纳入）
    if (typeof created !== 'number' || !Number.isFinite(created)) continue
    const updated = s?.time?.updated
    const updatedInRange = typeof updated === 'number' && Number.isFinite(updated) && updated >= start
    const isRunning = runningMap?.[s?.id]?.type === 'running'
    // 纳入条件（2026-12-18 口径修正）：created 在区间内，或 updated 在区间内，或 runningMap 命中运行中；否则过滤
    if (created < start && !updatedInRange && !isRunning) continue
    const name = typeof s.agent === 'string' && s.agent.trim() !== '' ? s.agent : UNASSIGNED
    let g = groups.get(name)
    if (!g) {
      g = { agent: name, count: 0, failed: 0, latestTitle: '', latestTs: 0, lastActiveTs: 0, sessions: [] }
      groups.set(name, g)
    }
    g.count++
    if (s.outcome === 'failed') g.failed++
    if (created > g.latestTs) {
      g.latestTs = created
      g.latestTitle = s.title || ''
    }
    // 最近活动时间：组内会话 time.updated ?? time.created 的最大值（缺失/非有限数跳过）
    const activeTs = s?.time?.updated ?? s?.time?.created
    if (typeof activeTs === 'number' && Number.isFinite(activeTs) && activeTs > g.lastActiveTs) {
      g.lastActiveTs = activeTs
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

/**
 * 相对时间格式化（卡片头部「最近活动」展示）：
 * invalid → '-'；未来或 <60 秒 → 「刚刚」；<60 分钟 → 「N 分钟前」；<24 小时 → 「N 小时前」；
 * <7 天 → 「N 天前」；更早 → 「M-D HH:mm」。
 * @param {number} ts 毫秒时间戳
 * @param {number} now 当前毫秒时间戳（默认 Date.now()，可注入便于校验）
 * @returns {string}
 */
export function formatRelativeTime(ts, now = Date.now()) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '-'
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return '-'
  const diff = now - ts
  if (diff < 0 || diff < 60 * 1000) return '刚刚'
  if (diff < 60 * 60 * 1000) return `${Math.floor(diff / 60000)} 分钟前`
  if (diff < 24 * 60 * 60 * 1000) return `${Math.floor(diff / 3600000)} 小时前`
  if (diff < 7 * 24 * 60 * 60 * 1000) return `${Math.floor(diff / 86400000)} 天前`
  const p = (x) => String(x).padStart(2, '0')
  return `${date.getMonth() + 1}-${p(date.getDate())} ${p(date.getHours())}:${p(date.getMinutes())}`
}

// ===== 上下文分档阈值（2026-12-17 岗位 tag 状态色，用户拍板绝对阈值）=====
// 参照主流 200K 窗口的 70%/40%：≥140K 红（danger）/ ≥80K 橙（warning）/ 否则按工作中/空闲着色；
// 小窗口模型报警偏晚、大窗口偏早，内网管理台可接受（用户已知并选择）
export const CONTEXT_WARN_TOKENS = 80_000
export const CONTEXT_DANGER_TOKENS = 140_000

/**
 * 会话所属项目名：location.directory 取末段非空 basename（如 …/WorkStation/AgentManangeUI → AgentManangeUI）。
 * 无 location/directory、空串、undefined 返回 ''（模板 v-if 不渲染，兼容全局会话/旧数据）。
 * @param {Object} s 会话对象
 * @returns {string}
 */
export function projectNameOf(s) {
  const dir = s?.location?.directory
  if (typeof dir !== 'string' || dir.trim() === '') return ''
  const segs = dir.split('/').filter((p) => p !== '')
  return segs.length > 0 ? segs[segs.length - 1] : ''
}

/**
 * 员工上下文占用（tokens）：运行中会话（isRunning 谓词，setup 注入 isSessionRunning 包装）优先，
 * 否则取 time.updated 最大的会话；累计选中会话 tokens.input + output + reasoning；无 tokens 返回 0。
 * 多个运行中会话时取其中 time.updated 最大者（与「最近活跃」口径一致）。
 * 纯函数零依赖：isRunning 由调用方注入（普通 script 块禁止 import，无法直接引用 setup 内 store 判定）。
 * @param {Array} sessions 会话数组
 * @param {Function} isRunning (s) => boolean 运行中判定谓词
 * @returns {number}
 */
export function contextTokensOf(sessions, isRunning) {
  let runningPick = null // 运行中会话里 time.updated 最大者
  let runningLatest = -Infinity
  let idlePick = null // 非运行中会话里 time.updated 最大者
  let idleLatest = -Infinity
  for (const s of sessions || []) {
    const u = s?.time?.updated
    const uValid = typeof u === 'number' && Number.isFinite(u)
    const isRun = typeof isRunning === 'function' && isRunning(s)
    if (isRun && (!runningPick || (uValid && u > runningLatest))) {
      runningPick = s
      if (uValid) runningLatest = u
    }
    if (!isRun && uValid && u > idleLatest) {
      idlePick = s
      idleLatest = u
    }
  }
  const pick = runningPick ?? idlePick
  if (!pick) return 0
  const t = pick.tokens
  if (!t || typeof t !== 'object') return 0
  return (t.input || 0) + (t.output || 0) + (t.reasoning || 0)
}

/**
 * 会话最近活动时间戳：「查看全部」列表排序依据（2026-12-18 Task 2）。
 * time.updated 为有限数值则取之；否则回退有效的 time.created；都无效返回 0（排序时自然排最后）。
 * @param {Object} s 会话对象
 * @returns {number} 活动时间毫秒值（无效为 0）
 */
export function activityTsOf(s) {
  const u = s?.time?.updated
  if (typeof u === 'number' && Number.isFinite(u)) return u
  const c = s?.time?.created
  if (typeof c === 'number' && Number.isFinite(c)) return c
  return 0
}

/**
 * 全量会话按最近活动倒序：「查看全部」列表数据源（2026-12-18 Task 2）。
 * 浅拷贝入参后排序（不修改原数组）；活动时间（activityTsOf 口径：updated 优先、回退 created、无效记 0）
 * 倒序，相同按 String(id) 升序稳定兜底，活动时间都无效的会话自然排最后。
 * 零依赖纯函数：空数组/undefined/null 一律返回 [] 不抛错。
 * @param {Array} sessions 会话数组（allSessions）
 * @returns {Array} 排序后的新数组
 */
export function allSessionsByActivity(sessions) {
  const list = Array.isArray(sessions) ? [...sessions] : []
  list.sort((a, b) => {
    const ta = activityTsOf(a)
    const tb = activityTsOf(b)
    if (ta !== tb) return tb - ta
    const ia = String(a?.id ?? '')
    const ib = String(b?.id ?? '')
    return ia < ib ? -1 : ia > ib ? 1 : 0
  })
  return list
}
</script>

<script setup>
// 界面与数据链：rangeDays 切换重新聚合（computed），refresh() 供 Dashboard 全局定时器与工作台页调用；
// 组件内另有动态静默心跳（2026-12-17 刷新分级：有运行中会话 3s / 无 10s，随 activeSessionCount 切换）跟踪工作状态 + 待拍板请求
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'
import { Clock } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { useUsageStore } from '../../stores/usage.js'
import { matchRole } from '../../constants/agentRoles.js'
import { FALLBACK_PERSONA_NAMES } from '../../utils/agentfile.js'
import { GRAPH_STATUS, ctoStatusOf, sessionStatusOf } from '../../utils/sessionGraph.js'
import { getOpencodeClient } from '../../api/client.js'
import RoleAvatar from '../workbench/RoleAvatar.vue'
import SessionConversationDrawer from '../workbench/SessionConversationDrawer.vue'
import SessionDeleteButton from '../session/SessionDeleteButton.vue'

// props 无必填：directory 为空（默认）= 全局视角（全队会话）；传入则只看该项目
const props = defineProps({
  directory: { type: String, default: '' }
})

const store = useOpenCodeStore()
const usageStore = useUsageStore()
const router = useRouter()

// 跳工作台新建任务卡：置位跨页请求标志后导航，工作台 TaskBoard 挂载时消费标志自动开新建抽屉
function goNewTaskCard() {
  store.requestNewTaskCard()
  router.push('/workbench')
}

// 跳会话关系图（2026-12-21 用户要求入口放首页员工事项头部）：无会话标识由关系图页自动定位运行中/最近的首席技术官任务
function goSessionGraph() {
  router.push('/session-graph')
}


const loading = ref(false)
const allSessions = ref([]) // 最近会话原始列表（refresh 时拉取）
const rangeDays = ref(1) // 1=今日 / 7=近 7 天
const msgDialog = ref(false) // 会话详情对话框显隐
const dialogSession = ref(null) // 对话框对应的会话
const loadError = ref('') // 加载失败提示（失败时展示旧值清空后的空态，不崩溃）
const tickNow = ref(Date.now()) // 「执行中」90 秒窗口的判定基准：随每轮拉数推进，驱动任务分类 computed 重算
const pendingPermissions = ref([]) // 待审批权限请求（待拍板提示数据源；接口失败保留旧值静默降级）
const pendingForms = ref([]) // 待填写表单（与权限请求同节奏拉取；接口失败保留旧值静默降级）
const busyPermissionIds = ref({}) // 每个权限请求独立 busy（防重复点击批准/拒绝）
const busyFormKeys = ref({}) // 每个表单独立 busy（防重复提交/取消）
const expandedFormKeys = ref({}) // 展开状态：sessionID+formID 映射
const formAnswers = ref({}) // 表单填写值：sessionID+formID → { 字段key: 值 }
const expandedKey = ref(null) // 当前放大的员工卡键（agent id；null = 全部收起，同一时刻只放大一张）
const showAllSessions = ref(false) // 「查看全部」展开态开关（2026-12-18 Task 2）：true 时卡内展开全量会话列表、隐藏卡片网格与时间范围切换

// 聚合（未按项目筛选，供项目列表与态势统计口径）：aggregateByAgent 来自普通 <script> 块（双块合并同一模块作用域，setup 直接可用）；
// 第 4 参传 usageStore.activeSessionMap：旧创建但区间内有更新或仍在运行的会话纳入当前范围（2026-12-18 口径修正），activeSessionMap 成为响应式依赖
const rangeGrouped = computed(() => aggregateByAgent(allSessions.value, rangeDays.value, Date.now(), usageStore.activeSessionMap))

// 项目筛选（2026-12-17）：当前时间范围内任务涉及的项目列表（去重排序），点击项目筛选所有员工卡上的任务
const selectedProject = ref('') // '' = 全部项目
const projectOptions = computed(() => {
  const set = new Set()
  for (const g of rangeGrouped.value) for (const s of g.sessions) { const p = projectNameOf(s); if (p) set.add(p) }
  return [...set].sort((a, b) => a.localeCompare(b, 'zh-CN'))
})

// 按选中项目过滤所有员工卡上的任务（重算每卡任务数与失败数，无匹配任务的卡片隐藏）
const grouped = computed(() => {
  if (!selectedProject.value) return rangeGrouped.value
  const out = []
  for (const g of rangeGrouped.value) {
    const sessions = g.sessions.filter((s) => projectNameOf(s) === selectedProject.value)
    if (sessions.length === 0) continue
    out.push({ ...g, sessions, count: sessions.length, failed: sessions.filter((s) => s.outcome === 'failed').length })
  }
  return out
})

// 项目选项随刷新变化时，选中项若已消失则回到「全部」
watch(projectOptions, (list) => {
  if (selectedProject.value && !list.includes(selectedProject.value)) selectedProject.value = ''
})

// 工作状态预计算：每个员工区块只判一次 isWorkingAgent，模板直接读 g.working
// （岗位 tag 状态色 / AvatarIcon 的 working prop 共用同一份结果，口径不漂移）；
// 上下文占用预计算：contextTokensOf 运行中会话优先（isRunning 注入 isSessionRunning 包装，随 tickNow/运行中计数重算），
// 分档阈值见普通 script 块导出常量（≥140K→2 红 / ≥80K→1 橙 / 否则 0）
const groupedWithStatus = computed(() =>
  grouped.value.map((g) => {
    const contextTokens = contextTokensOf(g.sessions, (s) => isSessionRunning(s))
    const contextLevel = contextTokens >= CONTEXT_DANGER_TOKENS ? 2 : contextTokens >= CONTEXT_WARN_TOKENS ? 1 : 0
    // 首席技术官复合状态（2026-12-23）：当前会话执行中 → 执行中；已完成但子任务处理中 → 下发任务执行中；两边都完成 → 已完成
    const ctoStatus = g.agent === TOP_ADMIN
      ? ctoStatusOf(
        g.sessions.map((s) => sessionStatusForCto(s)),
        ctoChildrenOf(g.sessions).map((s) => sessionStatusForCto(s))
      )
      : ''
    return { ...g, working: isWorkingAgent(g.sessions), contextTokens, contextLevel, ctoStatus }
  })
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

// 首页会话状态归一（CTO 复合状态输入）：执行中口径复用 isSessionRunning，其余回退 sessionGraph.sessionStatusOf
function sessionStatusForCto(s, now = tickNow.value) {
  if (isSessionRunning(s, now)) return 'running'
  return sessionStatusOf(s, usageStore.activeSessionMap)
}

// CTO 下发的子任务会话：parentID 命中 CTO 会话 id 的全部会话（会话列表含 parentID）
function ctoChildrenOf(roots) {
  const ids = new Set((roots || []).map((s) => s?.id).filter(Boolean))
  if (ids.size === 0) return []
  return (allSessions.value || []).filter((s) => s && typeof s.parentID === 'string' && ids.has(s.parentID))
}

// CTO 状态标签配色（el-tag type）：执行中蓝 / 下发任务执行中橙 / 已完成绿 / 失败红 / 等待灰
function ctoStatusTagType(code) {
  if (code === 'executing') return 'primary'
  if (code === 'dispatching') return 'warning'
  if (code === 'completed') return 'success'
  if (code === 'failed') return 'danger'
  return 'info'
}

// CTO 状态文案：复用 GRAPH_STATUS 元数据（未知状态返回空串不渲染）
function ctoStatusLabel(code) {
  return GRAPH_STATUS[code]?.label || ''
}

// CTO 状态标签悬浮说明
function ctoStatusTitle(code) {
  if (code === 'executing') return '首席技术官正在执行任务'
  if (code === 'dispatching') return '首席技术官已完成当前任务，下发的子任务仍在处理'
  if (code === 'completed') return '首席技术官与下发的子任务全部完成'
  if (code === 'failed') return '首席技术官或其下发的子任务存在失败'
  return '首席技术官任务等待执行'
}

// 状态 tag：执行中 = 蓝色「执行中」（模板配呼吸点）；其余沿用 outcomeTag 配色（完成/失败/中断）；无 outcome 返回 null
function taskTag(s) {
  if (isSessionRunning(s)) return { text: '执行中', type: 'primary', running: true }
  return outcomeTag(s)
}

// 卡内任务列表口径（2026-12-17 第二轮）：执行中全部（time.updated 倒序）+ 已完成（outcome 有值）取最近 4 条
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
  return [...running, ...done.slice(0, 4)]
}

// 放大卡全量任务列表（原详细弹窗 detailTasks 逻辑参数化，随 allSessions / rangeDays 实时刷新）：
// 该员工 rangeDays 内全部会话，排序：待拍板优先（该会话有待审批请求或待填写表单）→ 执行中 → 其余按 time.updated 倒序
function fullTasksOf(g) {
  const now = tickNow.value
  const list = [...(g?.sessions ?? [])]
  list.sort((a, b) => {
    const aPending = pendingRequestsOf(a.id).length > 0 || pendingFormsOf(a.id).length > 0 ? 1 : 0
    const bPending = pendingRequestsOf(b.id).length > 0 || pendingFormsOf(b.id).length > 0 ? 1 : 0
    if (aPending !== bPending) return bPending - aPending
    const aRun = isSessionRunning(a, now) ? 1 : 0
    const bRun = isSessionRunning(b, now) ? 1 : 0
    if (aRun !== bRun) return bRun - aRun
    return (b.time?.updated ?? 0) - (a.time?.updated ?? 0)
  })
  return list
}

// sessionID → agent 映射（空值归入「未指派」组，与 aggregateByAgent 口径一致）：用于判定待审批请求归属
const sessionAgentMap = computed(() => {
  const map = new Map()
  for (const s of allSessions.value) {
    if (!s?.id) continue
    map.set(s.id, typeof s.agent === 'string' && s.agent.trim() !== '' ? s.agent : UNASSIGNED)
  }
  return map
})

// 首席技术官（TOP_ADMIN）会话的待拍板项 = 待审批权限请求 + 待填写表单
const ctoPendingList = computed(() =>
  pendingPermissions.value.filter((p) => sessionAgentMap.value.get(p.sessionID) === TOP_ADMIN)
)
// CTO 会话的待填写表单
const ctoFormsList = computed(() =>
  pendingForms.value.filter((f) => sessionAgentMap.value.get(f.sessionID) === TOP_ADMIN)
)
// CTO 计数 = permission 请求数 + 表单数
const ctoPendingCount = computed(() => ctoPendingList.value.length + ctoFormsList.value.length)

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
// sessionID → 待填写表单数组（弹窗内按会话归属展示表单条目）
const pendingFormsBySession = computed(() => {
  const map = new Map()
  for (const f of pendingForms.value) {
    if (!f?.sessionID) continue
    const arr = map.get(f.sessionID) || []
    arr.push(f)
    map.set(f.sessionID, arr)
  }
  return map
})
function pendingFormsOf(sessionId) {
  return pendingFormsBySession.value.get(sessionId) || []
}
// 待拍板文案：有 message 显示 message，否则显示 action（都缺失兜底「待拍板」）
function pendingText(p) {
  return p?.message || p?.action || '待拍板'
}

// ===== 一键批准/拒绝 permission 请求 =====
// 每个请求独立 busy（busyPermissionIds[p.id]），忙时按钮 loading/disabled，成功/失败后恢复
async function replyPermission(p, decision) {
  if (!p?.id || !p?.sessionID) return
  const key = p.id
  if (busyPermissionIds.value[key]) return
  busyPermissionIds.value = { ...busyPermissionIds.value, [key]: true }
  try {
    const client = await getOpencodeClient()
    await client.permission.reply({ sessionID: p.sessionID, requestID: p.id, decision })
    ElMessage.success(decision === 'once' ? '已批准' : '已拒绝')
    await loadPendingPermissions()
  } catch (e) {
    ElMessage.error(`操作失败：${e?.message ?? e}`)
  } finally {
    const next = { ...busyPermissionIds.value }
    delete next[key]
    busyPermissionIds.value = next
  }
}

// ===== 表单链路（展开/填写/提交/取消）=====
function formKey(sessionID, formID) {
  return `${sessionID}::${formID}`
}
function isFormExpanded(sessionID, formID) {
  return !!expandedFormKeys.value[formKey(sessionID, formID)]
}
function toggleFormExpand(sessionID, form) {
  const key = formKey(sessionID, form?.id)
  if (!form?.id) return
  ensureFormAnswers(form)
  expandedFormKeys.value = { ...expandedFormKeys.value, [key]: !expandedFormKeys.value[key] }
}
// 字段默认值：boolean=false / multiselect=[] / 其余取 field.default
function formDefaultValue(field) {
  if (field?.type === 'boolean') return typeof field.default === 'boolean' ? field.default : false
  if (field?.type === 'multiselect') return Array.isArray(field.default) ? [...field.default] : []
  if (field?.type === 'number' || field?.type === 'integer') {
    return typeof field.default === 'number' && Number.isFinite(field.default) ? field.default : undefined
  }
  if (field?.type === 'string') {
    if (field.default !== undefined && field.default !== null) return field.default
    return ''
  }
  return undefined
}
// 初始化某表单的填写值（已存在则保留用户输入）
function ensureFormAnswers(form) {
  if (!form?.id || !form?.sessionID) return
  const key = formKey(form.sessionID, form.id)
  if (formAnswers.value[key]) return
  const ans = {}
  for (const field of form.fields || []) {
    if (!field?.key) continue
    ans[field.key] = formDefaultValue(field)
  }
  formAnswers.value = { ...formAnswers.value, [key]: ans }
}
// 可见字段：hidden:true、未知类型不渲染
const FORM_FIELD_TYPES = ['string', 'number', 'integer', 'boolean', 'multiselect', 'external']
function visibleFields(form) {
  return (form?.fields || []).filter((f) => f && f.key && f.hidden !== true && FORM_FIELD_TYPES.includes(f.type))
}
// 提交表单：先校验 required（空则 ElMessage.warning 不提交）→ reply；独立 busy 防重入
async function submitForm(sessionID, form) {
  const key = formKey(sessionID, form?.id)
  if (!form?.id || busyFormKeys.value[key]) return
  ensureFormAnswers(form)
  const answers = formAnswers.value[key] || {}
  const answer = {}
  for (const field of visibleFields(form)) {
    if (field.type === 'external') continue
    const val = answers[field.key]
    if (field.required) {
      const empty =
        val === undefined ||
        val === null ||
        (typeof val === 'string' && val.trim() === '') ||
        (Array.isArray(val) && val.length === 0)
      if (empty) {
        ElMessage.warning(`请填写必填项：${field.title || field.key}`)
        return
      }
    }
    answer[field.key] = val
  }
  busyFormKeys.value = { ...busyFormKeys.value, [key]: true }
  try {
    const client = await getOpencodeClient()
    await client.session.form.reply({ sessionID, formID: form.id, answer })
    ElMessage.success('表单已提交')
    await loadPendingForms()
  } catch (e) {
    ElMessage.error(`提交失败：${e?.message ?? e}`)
  } finally {
    const next = { ...busyFormKeys.value }
    delete next[key]
    busyFormKeys.value = next
  }
}
// 取消表单：直接调 session.form.cancel；独立 busy 防重入
async function cancelForm(sessionID, form) {
  const key = formKey(sessionID, form?.id)
  if (!form?.id || busyFormKeys.value[key]) return
  busyFormKeys.value = { ...busyFormKeys.value, [key]: true }
  try {
    const client = await getOpencodeClient()
    await client.session.form.cancel({ sessionID, formID: form.id })
    ElMessage.success('表单已取消')
    await loadPendingForms()
  } catch (e) {
    ElMessage.error(`取消失败：${e?.message ?? e}`)
  } finally {
    const next = { ...busyFormKeys.value }
    delete next[key]
    busyFormKeys.value = next
  }
}

// 拉取待审批权限请求（定时心跳一并触发）：兼容 SDK 端点形状不统一（r?.data ?? r），
// 失败仅 console.warn 并保留旧值，静默降级不影响员工事项主列表；内部防重入避免心跳周期重入叠加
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

// 拉取待填写表单（与权限请求同节奏：定时心跳一并触发）：
// 兼容 r?.data 与裸数组；失败仅 console.warn 并保留旧值，静默降级不影响员工事项主列表；内部防重入
let pendingFormsLoading = false
async function loadPendingForms() {
  if (pendingFormsLoading) return
  pendingFormsLoading = true
  try {
    const client = await getOpencodeClient()
    const r = await client.form.list()
    const list = Array.isArray(r?.data) ? r.data : Array.isArray(r) ? r : []
    pendingForms.value = list
    for (const f of list) ensureFormAnswers(f)
  } catch (e) {
    console.warn('[AgentMatters] 待填报表单拉取失败:', e?.message ?? e)
  } finally {
    pendingFormsLoading = false
  }
}

// 拉数共用体：实测服务端接受 limit 500（当前会话总数 298 条），2026-12-18 由 200 升 500——
// 「查看全部」展示跨全部员工、全部时间的全量会话任务列表，500 一次尽量拿够（超出部分分页留作后续事项）。
// refresh（有声）与 refreshSilent（静默心跳）都走它，失败语义由调用方各自决定
async function loadData() {
  allSessions.value = await store.loadProjectSessions(props.directory, 500)
  // 岗位描述（matchRole 的输入）：未加载过才拉，避免重复请求
  if (!store.agentsLoaded) await store.loadBuiltinAgents()
  // 运行中计数：内部有防重入与异常吞并，不阻塞主列表
  usageStore.loadActiveSessions()
  // 判定基准推进 + 待拍板请求（内部吞异常，不拖垮主列表）
  tickNow.value = Date.now()
  await loadPendingPermissions()
  await loadPendingForms()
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

// ===== 动态静默心跳（2026-12-17 刷新分级：有运行中会话 3s 快速跟踪 / 无 10s 常态轮询）=====
let refreshTimer = null
// 静默刷新：不碰 loading（不闪刷新按钮转圈）、失败只留控制台痕迹（不打扰，保留旧数据下一轮再试）；
// 手动刷新进行中则跳过本轮，防止并发交错
async function refreshSilent() {
  if (loading.value) return
  try {
    await loadData()
  } catch (e) {
    console.warn('[AgentMatters] 静默刷新失败:', e?.message ?? e)
  }
}
// 刷新周期：activeSessionCount 与态势行「运行中」同口径（session.active 现成链路）
const refreshIntervalMs = computed(() => (usageStore.activeSessionCount > 0 ? 3000 : 10000))
// 唯一定时器入口：先 clearInterval 旧定时器再按新周期启动（watch 档位切换与 onMounted 启动都走这里，禁止叠加定时器）
function restartRefreshTimer(ms = refreshIntervalMs.value) {
  if (refreshTimer) clearInterval(refreshTimer)
  refreshTimer = setInterval(refreshSilent, ms)
}
// 运行中计数抖动（0→1 / 1→0）：档位切换重设定时器，同一路径先清后启
watch(refreshIntervalMs, (v) => restartRefreshTimer(v))
onMounted(() => {
  refresh()
  restartRefreshTimer()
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

// 会话任务删除成功回调（SessionDeleteButton 调完 remove RPC 后触发）：
// 本地列表即时剔除（三处列表同源 allSessions，一次过滤全同步），关掉同会话详情抽屉，
// 清掉该会话的待拍板缓存，并后台刷新运行中映射与用量统计（失败静默，内部已吞异常）
function onSessionDeleted(id) {
  allSessions.value = allSessions.value.filter((s) => s.id !== id)
  if (dialogSession.value?.id === id) {
    msgDialog.value = false
    dialogSession.value = null
  }
  pendingPermissions.value = pendingPermissions.value.filter((p) => p?.sessionID !== id)
  pendingForms.value = pendingForms.value.filter((f) => f?.sessionID !== id)
  usageStore.loadActiveSessions()
  usageStore.loadUsage()
}

// 点击卡片/待拍板徽章切换放大：同键收起、异键切换（同一时刻只放大一张，对齐 GitAdminLog 交互）
function toggleExpand(agent) {
  expandedKey.value = expandedKey.value === agent ? null : agent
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
// （服务端 agents.list.files 500 期间员工区块回退显示 id；不进定时心跳循环，避免高频重试）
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
    <!-- 卡头：标题 + 时间范围切换（展开态隐藏，避免与全量列表的「跨全部时间」口径混淆）+ 手动刷新 -->
    <div class="briefing-header">
      <div class="header-left">
        <span class="briefing-title">📋 员工事项</span>
        <el-radio-group v-if="!showAllSessions" v-model="rangeDays" size="small">
          <el-radio-button :value="1">今日</el-radio-button>
          <el-radio-button :value="7">近 7 天</el-radio-button>
        </el-radio-group>
      </div>
      <!-- 主页新建任务卡入口：跨页跳工作台并自动开新建抽屉（与工作台卡内放置位入口互不替代）；
           「查看全部」切换卡内全量会话列表展开态（2026-12-18 Task 2），展开后文案变「收起全部」 -->
      <div class="header-actions">
        <el-button type="primary" plain size="small" @click="goNewTaskCard">
          ＋ 新建任务卡
        </el-button>
        <el-button size="small" text @click="showAllSessions = !showAllSessions">
          {{ showAllSessions ? '收起全部' : '查看全部' }}
        </el-button>
        <!-- 会话关系图入口（2026-12-21 用户要求）：位于「查看全部」与「刷新」之间，替代原抽屉全屏按钮 -->
        <el-button size="small" text @click="goSessionGraph">
          会话关系图
        </el-button>
        <el-button size="small" text @click="refresh" :loading="loading">
          刷新
        </el-button>
      </div>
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
      <!-- 卡片态（2026-12-18 Task 2）：showAllSessions 为 true 时整个切换为 .all-sessions-panel 全量列表 -->
      <template v-if="!showAllSessions">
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
        <!-- 当前任务项目列表（2026-12-17）：位于失败数量隔壁，点击项目筛选所有员工卡上的任务 -->
        <div class="project-filter">
          <span class="project-filter-label">当前任务项目</span>
          <div class="project-chips">
            <button
              type="button"
              class="project-chip"
              :class="{ active: selectedProject === '' }"
              @click="selectedProject = ''"
            >全部</button>
            <button
              v-for="p in projectOptions"
              :key="p"
              type="button"
              class="project-chip"
              :class="{ active: selectedProject === p }"
              :title="p"
              @click="selectedProject = selectedProject === p ? '' : p"
            >{{ p }}</button>
          </div>
        </div>
      </div>

      <!-- 员工事项卡片：默认一行横排等分（容器横向滚动兜底），点击卡片本体 toggleExpand 放大；
           放大态（.has-expanded）开启换行：放大卡横向占满整行，其余卡片移到下面一排等分 -->
      <div class="matter-grid" :class="{ 'has-expanded': !!expandedKey && groupedWithStatus.some((g) => g.agent === expandedKey) }">
        <div
          v-for="g in groupedWithStatus"
          :key="g.agent"
          class="matter-card-wrap"
          :class="{ 'needs-confirm': g.agent === TOP_ADMIN && ctoPendingCount > 0, expanded: expandedKey === g.agent }"
          @click="toggleExpand(g.agent)"
        >
          <div class="matter-card">
            <div class="matter-card-head">
              <RoleAvatar :role-key="roleKeyOf(g.agent)" :agent-name="g.agent" :size="32" :working="g.working" />
              <div class="matter-info">
                <div class="matter-name-row">
                  <!-- 中文名优先：映射有人格名显示中文人名，title 悬浮保留英文 id 便于对照 -->
                  <span class="agent-name" :title="g.agent">{{ personaNameOf(g.agent) || g.agent }}</span>
                  <!-- 队长徽章：复用普通 script 块导出常量 TOP_ADMIN -->
                  <el-tag v-if="g.agent === TOP_ADMIN" size="small" type="warning">队长</el-tag>
                </div>
                <div class="matter-meta">
                  <!-- 岗位 tag 承载全部工作状态色（2026-12-17 状态收敛）：空闲（!g.working）恒灰 info；
                       working 下上下文 ≥140K 红 danger / ≥80K 橙 warning / 否则绿 success（橙红仅在执行任务时判断）；
                       title 悬浮状态原因（上下文用量用 formatTokenCount 缩写，如「上下文 92K tokens」） -->
                  <el-tag
                    size="small"
                    :type="!g.working ? 'info' : g.contextLevel === 2 ? 'danger' : g.contextLevel === 1 ? 'warning' : 'success'"
                    :title="!g.working ? '空闲' : g.contextLevel > 0 ? `上下文 ${formatTokenCount(g.contextTokens)} tokens` : '工作中'"
                  >{{ roleNameOf(g.agent) }}</el-tag>
                  <!-- 首席技术官复合状态标签（2026-12-23）：执行中 / 下发任务执行中 / 已完成（当前与子任务都完成才算已完成） -->
                  <el-tag
                    v-if="g.agent === TOP_ADMIN && g.ctoStatus"
                    size="small"
                    :type="ctoStatusTagType(g.ctoStatus)"
                    class="cto-state-tag"
                    :title="ctoStatusTitle(g.ctoStatus)"
                  >{{ ctoStatusLabel(g.ctoStatus) }}</el-tag>
                </div>
                <div class="matter-last-active">最近活动 {{ formatRelativeTime(g.lastActiveTs, tickNow) }}</div>
              </div>
              <div class="matter-count">
                <span class="agent-count">{{ g.count }} 个任务</span>
                <el-tag v-if="g.failed > 0" size="small" type="danger">失败 {{ g.failed }}</el-tag>
              </div>
            </div>
            <!-- CTO 待拍板徽章：点击 stopPropagation 直接放大该卡看拍板操作 -->
            <el-tag
              v-if="g.agent === TOP_ADMIN && ctoPendingCount > 0"
              size="small"
              type="warning"
              class="pending-badge"
              @click.stop="toggleExpand(g.agent)"
            >
              待拍板 {{ ctoPendingCount }}
            </el-tag>
            <!-- 收起态卡内任务列表：执行中全部 + 已完成最近 4 条（固定高度内部滚动）；点击任务项只开对话抽屉 -->
            <div v-if="expandedKey !== g.agent" class="matter-task-list">
              <template v-if="cardTaskList(g).length > 0">
                <div
                  v-for="s in cardTaskList(g)"
                  :key="s.id"
                  class="matter-task-item"
                  title="点击查看对话上下文"
                  @click.stop="openSession(s)"
                >
                  <span class="matter-task-title" :title="s.title">{{ s.title || '（无标题会话）' }}</span>
                  <!-- 项目标识：location.directory 末段 basename，空不渲染（全局会话/旧数据无目录） -->
                  <span v-if="projectNameOf(s)" class="matter-task-project" :title="projectNameOf(s)">{{ projectNameOf(s) }}</span>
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
                  <!-- 删除会话任务：hover 行尾显形小垃圾桶，点击二次确认（默认取消） -->
                  <SessionDeleteButton
                    :session-id="s.id"
                    :session-title="s.title || ''"
                    :running="isSessionRunning(s)"
                    @deleted="onSessionDeleted"
                  />
                </div>
              </template>
              <div v-else class="matter-task-empty">暂无任务</div>
            </div>
            <!-- 放大态全量任务详情（原详细弹窗内容搬入卡内）：全部任务按待拍板优先 → 执行中 → 其余倒序，
                 待拍板任务带橙色标识与批准/拒绝、待填表可展开填写；点击任务项 stopPropagation 只开对话抽屉 -->
            <div v-else class="matter-expand-body">
              <el-empty v-if="fullTasksOf(g).length === 0" description="暂无任务" :image-size="60" />
              <template v-else>
                <div
                  v-for="s in fullTasksOf(g)"
                  :key="s.id"
                  class="session-card detail-task"
                  title="点击查看对话上下文"
                  @click.stop="openSession(s)"
                >
                  <div class="session-header">
                    <span class="session-title" :title="s.title">{{ s.title || '（无标题会话）' }}</span>
                    <!-- 项目标识：时间左侧 plain 小 tag，空不渲染（全局会话/旧数据无目录） -->
                    <el-tag v-if="projectNameOf(s)" size="small" effect="plain" class="task-project-tag" :title="projectNameOf(s)">{{ projectNameOf(s) }}</el-tag>
                    <div class="session-time">
                      <el-icon><Clock /></el-icon>
                      {{ formatTime(s.time?.created) }}
                    </div>
                    <!-- 删除会话任务：hover 卡片显形小垃圾桶，点击二次确认（默认取消） -->
                    <SessionDeleteButton
                      :session-id="s.id"
                      :session-title="s.title || ''"
                      :running="isSessionRunning(s)"
                      @deleted="onSessionDeleted"
                    />
                  </div>
                  <!-- 待拍板任务：permission 请求（需拍板标识 + 文案 + 批准/拒绝）+ 待填写表单（标题 + 字段数 + 展开填写/提交/取消） -->
                  <div v-if="pendingRequestsOf(s.id).length > 0 || pendingFormsOf(s.id).length > 0" class="pending-info" @click.stop>
                    <template v-if="pendingRequestsOf(s.id).length > 0">
                      <el-tag size="small" type="warning">需拍板</el-tag>
                      <div v-for="p in pendingRequestsOf(s.id)" :key="p.id || pendingText(p)" class="pending-permission">
                        <span class="pending-text">{{ pendingText(p) }}</span>
                        <el-button
                          size="small"
                          type="success"
                          :loading="!!busyPermissionIds[p.id]"
                          :disabled="!!busyPermissionIds[p.id]"
                          @click.stop="replyPermission(p, 'once')"
                        >批准</el-button>
                        <el-button
                          size="small"
                          type="danger"
                          :loading="!!busyPermissionIds[p.id]"
                          :disabled="!!busyPermissionIds[p.id]"
                          @click.stop="replyPermission(p, 'reject')"
                        >拒绝</el-button>
                      </div>
                    </template>
                    <template v-if="pendingFormsOf(s.id).length > 0">
                      <div v-for="f in pendingFormsOf(s.id)" :key="f.id" class="pending-form">
                        <div class="pending-form-head">
                          <el-tag size="small" type="warning">待填表</el-tag>
                          <span class="pending-text">{{ f.title || '未命名表单' }}</span>
                          <span class="pending-form-count">{{ visibleFields(f).length }} 个字段</span>
                          <el-button size="small" @click.stop="toggleFormExpand(f.sessionID, f)">
                            {{ isFormExpanded(f.sessionID, f.id) ? '收起' : '填写' }}
                          </el-button>
                        </div>
                        <div v-if="isFormExpanded(f.sessionID, f.id)" class="pending-form-body">
                          <div v-for="field in visibleFields(f)" :key="field.key" class="form-field">
                            <label class="form-field-label">
                              {{ field.title || field.key }}<span v-if="field.required" class="form-required">*</span>
                            </label>
                            <el-input
                              v-if="field.type === 'string' && !(field.options && field.options.length)"
                              v-model="formAnswers[formKey(f.sessionID, f.id)][field.key]"
                              size="small"
                            />
                            <el-select
                              v-else-if="field.type === 'string' && field.options && field.options.length"
                              v-model="formAnswers[formKey(f.sessionID, f.id)][field.key]"
                              size="small"
                            >
                              <el-option v-for="opt in field.options" :key="opt.value" :label="opt.label || opt.value" :value="opt.value" />
                            </el-select>
                            <el-input-number
                              v-else-if="field.type === 'number' || field.type === 'integer'"
                              v-model="formAnswers[formKey(f.sessionID, f.id)][field.key]"
                            />
                            <el-switch
                              v-else-if="field.type === 'boolean'"
                              v-model="formAnswers[formKey(f.sessionID, f.id)][field.key]"
                            />
                            <el-select
                              v-else-if="field.type === 'multiselect'"
                              v-model="formAnswers[formKey(f.sessionID, f.id)][field.key]"
                              multiple
                              size="small"
                            >
                              <el-option v-for="opt in field.options || []" :key="opt.value" :label="opt.label || opt.value" :value="opt.value" />
                            </el-select>
                            <span v-else-if="field.type === 'external'" class="form-field-external">
                              {{ field.description || field.default || '' }}
                            </span>
                          </div>
                          <div class="form-field-actions">
                            <el-button
                              size="small"
                              type="primary"
                              :loading="!!busyFormKeys[formKey(f.sessionID, f.id)]"
                              :disabled="!!busyFormKeys[formKey(f.sessionID, f.id)]"
                              @click.stop="submitForm(f.sessionID, f)"
                            >提交</el-button>
                            <el-button
                              size="small"
                              :loading="!!busyFormKeys[formKey(f.sessionID, f.id)]"
                              :disabled="!!busyFormKeys[formKey(f.sessionID, f.id)]"
                              @click.stop="cancelForm(f.sessionID, f)"
                            >取消表单</el-button>
                          </div>
                        </div>
                      </div>
                    </template>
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
          </div>
        </div>
      </div>
      </template>

      <!-- 展开态（2026-12-18 Task 2）：全量会话任务列表，跨全部员工、全部时间，按最近活动倒序；
           列表项复用 session-card 视觉，点击打开会话抽屉；列表区内部滚动限高 60vh -->
      <template v-else>
        <div class="all-sessions-panel">
          <div class="all-sessions-head">
            <span class="all-sessions-title">全部会话任务</span>
            <span class="all-sessions-meta">{{ allSessions.length }} 条 · 按最近活动倒序</span>
          </div>
          <el-empty v-if="allSessions.length === 0" description="暂无会话" :image-size="60" />
          <div v-else class="all-sessions-list">
            <div
              v-for="s in allSessionsByActivity(allSessions)"
              :key="s.id"
              class="session-card all-session-item"
              title="点击查看对话上下文"
              @click.stop="openSession(s)"
            >
              <div class="session-header">
                <span class="session-title" :title="s.title">{{ s.title || '（无标题会话）' }}</span>
                <!-- 项目标识：location.directory 末段 basename，空不渲染（全局会话/旧数据无目录） -->
                <el-tag v-if="projectNameOf(s)" size="small" effect="plain" class="task-project-tag" :title="projectNameOf(s)">{{ projectNameOf(s) }}</el-tag>
                <div class="session-time">
                  <el-icon><Clock /></el-icon>
                  最近活动 {{ formatTime(activityTsOf(s)) }}
                </div>
                <!-- 删除会话任务：hover 卡片显形小垃圾桶，点击二次确认（默认取消） -->
                <SessionDeleteButton
                  :session-id="s.id"
                  :session-title="s.title || ''"
                  :running="isSessionRunning(s)"
                  @deleted="onSessionDeleted"
                />
              </div>
              <div class="all-session-item-footer">
                <!-- 员工：人格中文名优先，映射未命中回退 agent id，再兜底「未指派」 -->
                <span class="all-session-agent" :title="s.agent || '未指派'">{{ personaNameOf(s.agent) || s.agent || '未指派' }}</span>
                <el-tag v-if="taskTag(s)" size="small" :type="taskTag(s).type" :class="{ running: taskTag(s).running }">
                  <span v-if="taskTag(s).running" class="task-dot" />
                  {{ taskTag(s).text }}
                </el-tag>
              </div>
            </div>
          </div>
        </div>
      </template>
    </template>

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
  background: var(--am-bg-card);
  border-radius: 12px;
  border: 1px solid var(--am-border);
}
.briefing-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 20px;
  border-bottom: 1px solid var(--am-border-soft);
  background: #fafbfc;
  border-radius: 12px 12px 0 0; /* 外层不裁溢出时由卡头自身承担顶部圆角 */
}
.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}
/* 头部右侧操作区：新建任务卡 + 刷新并排（新建为主操作，刷新保持次级 text 态） */
.header-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
/* element-plus 相邻按钮自带 margin-left，与 flex gap 叠加会变 24px，归零由 gap 统一控制 */
.header-actions :deep(.el-button + .el-button) {
  margin-left: 0;
}
.briefing-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--am-text);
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
  border-bottom: 1px solid var(--am-border-soft);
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
  color: var(--am-text);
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
  color: var(--am-text-muted);
  margin-top: 2px;
}

/* 当前任务项目列表：态势行内、失败数量隔壁，自动靠右铺开 */
.project-filter {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  margin-left: auto;
  flex-wrap: wrap;
  min-width: 0;
}
.project-filter-label {
  font-size: 12px;
  color: var(--am-text-muted);
  line-height: 22px;
  white-space: nowrap;
}
.project-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}
.project-chip {
  height: 22px;
  line-height: 20px;
  padding: 0 10px;
  border: 1px solid var(--am-border);
  border-radius: 11px;
  background: var(--am-bg-card);
  color: var(--am-text-secondary);
  font-size: 12px;
  cursor: pointer;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: all 0.15s;
}
.project-chip:hover {
  border-color: #3b82f6;
  color: #2563eb;
}
.project-chip.active {
  background: #2563eb;
  border-color: #2563eb;
  color: #fff;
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
/* 卡片包裹层：flex 等分宽度 + 最小宽度；点击卡片本体 toggleExpand 放大（对齐 GitAdminLog 交互） */
.matter-card-wrap {
  position: relative;
  flex: 1 1 0;
  min-width: 220px;
  max-width: 100%;
  outline: none;
  cursor: pointer;
}
/* 放大态：开启换行，其余卡片移到放大卡下方一排等分（2026-12-17 用户要求横向扩展） */
.matter-grid.has-expanded {
  flex-wrap: wrap;
  overflow-x: visible;
}
/* 放大卡：占满整行（横向扩展）+ order:-1 置顶到第一排，蓝色高亮边框呼应 hover；
   写在 hover 之后保证放大边框不被 hover 覆盖（与 needs-confirm 的覆盖顺序同理，needs-confirm 仍最高优先） */
.matter-card-wrap.expanded {
  order: -1;
  flex: 1 0 100%;
  max-width: 100%;
}
.matter-card-wrap.expanded .matter-card {
  border-color: #3b82f6;
  box-shadow: 0 4px 14px rgba(59, 130, 246, 0.2);
}
.matter-card {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding: 10px 12px;
  background: var(--am-bg-card);
  border: 1px solid var(--am-border);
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
/* 首席技术官复合状态标签：与岗位标签同排展示，文字保持中等字重便于扫读 */
.cto-state-tag {
  font-weight: 500;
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
  color: var(--am-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.agent-count {
  font-size: 11px;
  color: var(--am-text-muted);
  white-space: nowrap;
}

/* CTO 待拍板徽章（卡片内独立一行） */
.pending-badge {
  align-self: flex-start;
  flex-shrink: 0;
  cursor: pointer;
}

/* 卡内任务列表：固定高度约 180px 内部滚动（2026-12-17 第二轮：最近任务改 4 条后加高） */
.matter-task-list {
  height: 180px;
  overflow-y: auto;
  padding-top: 6px;
  border-top: 1px solid var(--am-border-soft);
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
  background: var(--am-bg-hover);
}
/* 会话任务删除按钮：任务项 hover 时从透明显形（默认隐藏规则在 SessionDeleteButton 内） */
.matter-task-item:hover :deep(.session-delete-btn),
.session-card:hover :deep(.session-delete-btn) {
  opacity: 1;
}
.matter-task-title {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--am-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 收起态任务项项目标识小字（标题行尾）：11px 灰、不压缩、超长省略号（2026-12-17 项目标识） */
.matter-task-project {
  flex-shrink: 0;
  max-width: 88px;
  font-size: 11px;
  color: var(--am-text-muted);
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
  color: var(--am-text-muted);
}
/* 执行中 tag 内的呼吸点（dot-pulse 呼吸动画，状态灯删除后动画只服务任务呼吸点） */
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
  .task-dot {
    animation: none;
  }
}

/* 放大态全量任务详情区（原详细弹窗内容搬入卡内）：列布局 + 卡内限高滚动（弹窗时代的 60vh 改为固定卡内高度，
   避免放大卡把横排一行的其余卡撑得过高） */
.matter-expand-body {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 420px;
  overflow-y: auto;
  scrollbar-width: thin;
  scrollbar-color: #c7cdd6 transparent;
}
/* 待拍板任务项：橙色「需拍板」标识 + message/action 文案 */
.pending-info {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 6px;
  padding-top: 6px;
}
.pending-permission {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.pending-text {
  font-size: 12px;
  color: #b45309;
  word-break: break-all;
}
/* 卡片最近活动时间 */
.matter-last-active {
  font-size: 11px;
  color: var(--am-text-muted);
  white-space: nowrap;
}
/* 弹窗内表单条目：标题 + 字段数 + 展开表单 */
.pending-form {
  border: 1px solid #fde68a;
  border-radius: 8px;
  padding: 6px 8px;
  background: #fffbeb;
}
.pending-form-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.pending-form-count {
  font-size: 12px;
  color: var(--am-text-muted);
}
.pending-form-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed #fde68a;
}
.form-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.form-field-label {
  font-size: 12px;
  color: var(--am-text-secondary);
}
.form-required {
  color: #dc2626;
  margin-left: 2px;
}
.form-field-external {
  font-size: 12px;
  color: var(--am-text-secondary);
  word-break: break-all;
}
.form-field-actions {
  display: flex;
  gap: 8px;
  justify-content: flex-end;
}

.session-card {
  background: var(--am-bg-card);
  border-radius: 12px;
  padding: 12px 16px;
  border: 1px solid var(--am-border);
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
  color: var(--am-text-secondary);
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
  color: var(--am-text-muted);
  flex-shrink: 0;
}
/* 放大态任务项项目标识 tag（session-header 时间前）：plain 灰、不压缩（2026-12-17 项目标识） */
.task-project-tag {
  flex-shrink: 0;
  max-width: 160px;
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
  color: var(--am-text-muted);
  font-family: 'SF Mono', Monaco, monospace;
}

/* 2026-12-17 放大态任务列表按比例缩小（弹窗尺寸 → 卡内紧凑尺寸）：
   覆盖通用 .session-card 的大尺寸，整体缩小约 30%，与收起态紧凑列表（字号 12px、圆角 6px）靠近 */
.session-card.detail-task {
  padding: 8px 10px;
  border-radius: 8px;
}
.session-card.detail-task:hover {
  transform: translateX(2px);
}
.detail-task .session-header {
  /* 间距 6px：项目标识 tag 与时间间距控制在 6px 内（2026-12-17 项目标识） */
  gap: 6px;
}
.detail-task .session-title {
  font-size: 12px;
}
.detail-task .session-time {
  font-size: 11px;
}
.detail-task .session-footer {
  gap: 6px;
  padding-top: 4px;
}

/* ===== 「查看全部」展开态全量会话面板（2026-12-18 Task 2）===== */
.all-sessions-panel {
  padding: 12px 20px 16px;
}
.all-sessions-head {
  display: flex;
  align-items: baseline;
  gap: 10px;
  margin-bottom: 10px;
}
.all-sessions-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--am-text);
}
.all-sessions-meta {
  font-size: 12px;
  color: var(--am-text-muted);
}
/* 列表区内部滚动：max-height 约 60vh，避免全量长列表把页面撑得过长 */
.all-sessions-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 60vh;
  overflow-y: auto;
}
.all-session-item {
  cursor: pointer;
  transition: transform 0.15s ease;
}
.all-session-item:hover {
  transform: translateX(2px);
}
.all-session-item-footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 6px;
}
.all-session-agent {
  font-size: 12px;
  color: var(--am-text-secondary);
  max-width: 200px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 深色模式：html.dark 类驱动（src/utils/theme.js 跟随系统切换），颜色统一引用 --am-* 主题变量 */
html.dark .matter-card-root {
  background: var(--am-bg-card);
  border-color: var(--am-border);
}
html.dark .briefing-header {
  background: var(--am-bg-soft);
  border-color: var(--am-border);
}
html.dark .briefing-title {
  color: var(--am-text);
}
html.dark .stats-row {
  border-color: var(--am-border);
}
html.dark .stat-num {
  color: var(--am-text);
}
html.dark .project-chip {
  background: var(--am-bg-soft);
  border-color: var(--am-border);
  color: var(--am-text);
}
html.dark .project-chip.active {
  /* 品牌蓝底白字为彩色状态样式，昼夜一致，不随主题变量 */
  background: #2563eb;
  border-color: #2563eb;
  color: #fff;
}
html.dark .matter-card {
  background: var(--am-bg-soft);
  border-color: var(--am-border);
}
html.dark .matter-task-list {
  border-top-color: var(--am-border);
}
html.dark .matter-task-title {
  color: var(--am-text);
}
html.dark .matter-task-item:hover {
  background: var(--am-bg-hover);
}
html.dark .matter-grid,
html.dark .matter-task-list,
html.dark .matter-expand-body {
  scrollbar-color: var(--am-border) transparent;
}
html.dark .agent-name {
  color: var(--am-text);
}
html.dark .session-card {
  background: var(--am-bg-soft);
  border-color: var(--am-border);
}
html.dark .session-title {
  color: var(--am-text);
}
html.dark .pending-text {
  /* 警示黄为状态色，昼夜一致 */
  color: #fbbf24;
}
html.dark .pending-form {
  background: var(--am-bg-soft);
  border-color: #92400e;
}
html.dark .pending-form-body {
  border-top-color: #92400e;
}
html.dark .form-field-label {
  color: var(--am-text);
}
/* 「查看全部」面板配色（2026-12-18 Task 2，与 .matter-card 同色系） */
html.dark .all-sessions-panel {
  background: var(--am-bg-soft);
}
html.dark .all-sessions-title {
  color: var(--am-text);
}
html.dark .all-session-agent {
  color: var(--am-text-muted);
}
html.dark .all-session-item:hover {
  background: var(--am-bg-hover);
}
html.dark .all-sessions-list {
  scrollbar-color: var(--am-border) transparent;
}
</style>
