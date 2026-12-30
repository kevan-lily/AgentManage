<!--
  BriefingCard：每日 Agent 简报卡（设计文档 5.1，Task 5 紧凑化改造）
  - 态势行：任务总数 / 运行中 / 完成 / 失败（失败 > 0 显示红色）
  - 时间范围切换：今日 / 近 7 天（el-radio-group，默认今日）
  - 员工小工位卡：横向 flex wrap 紧凑排布（约 150×64px），卡通头像 32 + 工作/空闲状态灯 8px + 名字 + 任务数 + 失败红徽章
  - 状态灯判定：isWorkingAgent（全部会话最新 time.updated 距今 < 90 秒 → 工作中绿点呼吸动画，否则灰点）
  - 明细抽屉 el-drawer：点击小卡打开，任务清单复用 SessionTimeline 的会话卡片样式，点击卡片开 SessionMessagesDialog
  - 数据链（复用既有 store，不另起炉灶）：
      会话列表 ← opencode store 的 loadProjectSessions（directory 为空 = 全局视角，看全队）
      运行中   ← usage store 的 activeSessionCount（session.active 现成链路）
      岗位描述 ← opencode store 的 loadBuiltinAgents（GET /api/agent 的 description）
  - 聚合纯函数 aggregateByAgent 从普通 <script> 块独立导出（零依赖，校验脚本可直接 import）
  - 空态：无任何会话时显示引导文案，不崩溃
-->
<script>
// ===== 聚合纯函数（零依赖，从非 setup 块导出：校验脚本把本块源码写入临时 mjs 直接 import，
// 因此本块禁止 import 任何模块，本地日期逻辑在此自包含实现）=====

// 未指派分组名：session.agent 为 undefined/null/空串的会话全部归入该组
export const UNASSIGNED = '未指派'

// 最高管理员：置顶排序（与工位卡/任务栏的展示层硬编码口径一致）
const TOP_ADMIN = 'lizhengkai_skill'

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
 * @returns {Array<{agent, count, failed, latestTitle, latestTs, sessions}>}
 *   排序：lizhengkai_skill 置顶，其余按最近活跃倒序（同时间按任务数降序、名字升序）；
 *   组内 sessions 按创建时间倒序；缺 time.created 的会话直接过滤。
 */
export function aggregateByAgent(sessions, rangeDays) {
  const days = Number(rangeDays) > 0 ? Math.floor(Number(rangeDays)) : 1
  const start = startOfLocalDay(Date.now()) - (days - 1) * 24 * 3600 * 1000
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
  // 组间排序：最高管理员置顶 → 最近活跃倒序 → 任务数降序 → 名字升序（稳定兜底）
  out.sort((a, b) => {
    const aTop = a.agent === TOP_ADMIN ? 1 : 0
    const bTop = b.agent === TOP_ADMIN ? 1 : 0
    if (aTop !== bTop) return bTop - aTop
    if (a.latestTs !== b.latestTs) return b.latestTs - a.latestTs
    if (a.count !== b.count) return b.count - a.count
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
// 界面与数据链：rangeDays 切换重新聚合（computed），refresh() 供 Dashboard 定时器与工作台页调用
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { Calendar, Clock } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { useUsageStore } from '../../stores/usage.js'
import { matchRole } from '../../constants/agentRoles.js'
import { renderMarkdown } from '../../utils/sessionMarkdown.js'
import RoleAvatar from './RoleAvatar.vue'
import SessionMessagesDialog from '../project/SessionMessagesDialog.vue'
import SessionDeleteButton from '../session/SessionDeleteButton.vue'

// props 无必填：directory 为空（默认）= 全局视角（全队会话）；传入则只看该项目
const props = defineProps({
  directory: { type: String, default: '' }
})

const store = useOpenCodeStore()
const usageStore = useUsageStore()
const router = useRouter()

const loading = ref(false)
const allSessions = ref([]) // 最近会话原始列表（refresh 时拉取）
const rangeDays = ref(1) // 1=今日 / 7=近 7 天
const drawerAgent = ref('') // 明细抽屉当前展示的员工名（空串=抽屉关闭，Task 5 由行内展开改为抽屉）
const msgDialog = ref(false) // 会话详情对话框显隐
const dialogSession = ref(null) // 对话框对应的会话
const loadError = ref('') // 加载失败提示（失败时展示旧值清空后的空态，不崩溃）

// 聚合：aggregateByAgent 来自普通 <script> 块（双块合并同一模块作用域，setup 直接可用）
const grouped = computed(() => aggregateByAgent(allSessions.value, rangeDays.value))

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

// 对外刷新：Dashboard 刷新定时器与工作台页均调它；失败置 loadError 并清空列表（空态兜底）
async function refresh() {
  loading.value = true
  loadError.value = ''
  try {
    // 全量库通常远小于 200（实测 105），limit 200 一次拿够近 7 天数据
    allSessions.value = await store.loadProjectSessions(props.directory, 200)
    // 岗位描述（matchRole 的输入）：未加载过才拉，避免重复请求
    if (!store.agentsLoaded) await store.loadBuiltinAgents()
    // 运行中计数：内部有防重入与异常吞并，不阻塞主列表
    usageStore.loadActiveSessions()
  } catch (e) {
    loadError.value = e?.message ?? String(e)
    allSessions.value = []
  } finally {
    loading.value = false
  }
}
onMounted(refresh)

// ===== 当日笔记（工作台快捷入口）=====
// 日期按本机时区生成（YYYY-MM-DD），避免 UTC 跨日错位
function todayLocalDate() {
  const d = new Date()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}
const todayNoteDate = ref(todayLocalDate())
const todayNoteVisible = ref(false)
const todayNoteText = ref('')
const todayNoteExists = ref(false)
const todayNoteLoading = ref(false)
const todayNoteError = ref('')
// 按钮状态点：今日在笔记清单里即视为「今日已记」
const todayNoteHasToday = computed(() => (store.notesList || []).some((n) => n.date === todayNoteDate.value))
// 当日正文 Markdown 渲染（复用现有 renderMarkdown）
const todayNoteHtml = computed(() => renderMarkdown(todayNoteText.value))

// 静默刷新笔记清单（只用于状态点；连接失败不影响按钮与正文）
function refreshNotesListSilently() {
  Promise.resolve().then(() => store.loadNotes()).catch(() => {})
}

async function loadTodayNote() {
  todayNoteDate.value = todayLocalDate()
  todayNoteLoading.value = true
  todayNoteError.value = ''
  try {
    const r = await store.readNote(todayNoteDate.value)
    todayNoteText.value = r?.text || ''
    todayNoteExists.value = !!r?.exists
  } catch (e) {
    todayNoteError.value = e?.message || '读取失败'
  } finally {
    todayNoteLoading.value = false
  }
}

function openTodayNote() {
  todayNoteDate.value = todayLocalDate()
  todayNoteVisible.value = true
  loadTodayNote()
  refreshNotesListSilently()
}

function refreshTodayNote() {
  loadTodayNote()
  refreshNotesListSilently()
}

function goDailyNotesPage() {
  todayNoteVisible.value = false
  router.push('/memory-daily')
}

// 挂载时拉一次笔记清单，给「今日笔记」按钮状态点用
onMounted(refreshNotesListSilently)

// 对外暴露 refresh：Dashboard 刷新定时器（briefingCardRef.value?.refresh()）与工作台页调用
defineExpose({ refresh })

// 点击小工位卡打开该员工的明细抽屉（关闭由 el-drawer @closed 事件清空 drawerAgent）
function openDrawer(agent) {
  drawerAgent.value = agent
}

// 明细抽屉内容：当前员工对应的聚合组（已关闭或名字不存在时为 null）
const drawerGroup = computed(() => grouped.value.find((g) => g.agent === drawerAgent.value) ?? null)

// 点击任务卡打开会话详情对话框
function openSession(s) {
  dialogSession.value = s
  msgDialog.value = true
}

// 执行中判定（仅用于删除确认文案提示）：session.active 实时映射命中 running
function isSessionRunning(s) {
  return usageStore.activeSessionMap?.[s.id]?.type === 'running'
}

// 会话任务删除成功回调（SessionDeleteButton 调完 remove RPC 后触发）：
// 本地列表即时剔除，关掉同会话详情对话框，被删空的员工明细抽屉一并收起，
// 并后台刷新运行中映射与用量统计（内部吞异常，不打扰主流程）
function onSessionDeleted(id) {
  allSessions.value = allSessions.value.filter((s) => s.id !== id)
  if (dialogSession.value?.id === id) {
    msgDialog.value = false
    dialogSession.value = null
  }
  if (!drawerGroup.value) drawerAgent.value = ''
  usageStore.loadActiveSessions()
  usageStore.loadUsage()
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

// 一句话总结：「今日 N 个任务，最近：{标题}」；有失败追加「，失败 M 个」（模板里红色展示）
function summaryOf(g) {
  if (g.count === 0) return rangeDays.value === 1 ? '今天还没有任务' : '近 7 天还没有任务'
  const rangeWord = rangeDays.value === 1 ? '今日' : '近 7 天'
  const base = `${rangeWord} ${g.count} 个任务，最近：${g.latestTitle || '（无标题）'}`
  return g.failed > 0 ? `${base}，失败 ${g.failed} 个` : base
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
  <div class="briefing-card" v-loading="loading && allSessions.length === 0">
    <!-- 紧凑员工简报条（2026-12-23 改版）：标题 + 时间切换 + 四态小胶囊 + 迷你头像行 + 刷新，单行展示 -->
    <div class="briefing-bar">
      <span class="briefing-title">📋 员工简报</span>
      <el-radio-group v-model="rangeDays" size="small">
        <el-radio-button :value="1">今日</el-radio-button>
        <el-radio-button :value="7">近 7 天</el-radio-button>
      </el-radio-group>

      <!-- 态势行：失败数 > 0 时红色告警；有数据时与标题同行展示 -->
      <template v-if="!loading && allSessions.length > 0">
        <div class="stats-inline">
          <span class="stat-chip">总数 {{ stats.total }}</span>
          <span class="stat-chip running">运行中 {{ stats.running }}</span>
          <span class="stat-chip success">完成 {{ stats.done }}</span>
          <span class="stat-chip" :class="{ danger: stats.failed > 0 }">失败 {{ stats.failed }}</span>
        </div>

        <!-- 迷你头像：24px 岗位头像 + 工作/空闲状态灯，失败时右上角红点数字；点击开原员工明细抽屉 -->
        <div class="mini-agent-strip" aria-label="员工迷你头像">
          <button
            v-for="g in grouped"
            :key="g.agent"
            type="button"
            class="mini-agent"
            :title="`${g.agent} · ${g.count} 个任务${g.failed > 0 ? ` · 失败 ${g.failed}` : ''}`"
            :aria-label="`${g.agent}，${g.count} 个任务${g.failed > 0 ? `，失败 ${g.failed}` : ''}`"
            @click="openDrawer(g.agent)"
          >
            <RoleAvatar :role-key="roleKeyOf(g.agent)" :agent-name="g.agent" :size="24" />
            <span
              class="status-dot"
              :class="isWorkingAgent(g.sessions) ? 'working' : 'idle'"
            />
            <span v-if="g.failed > 0" class="mini-agent-failed">{{ g.failed }}</span>
          </button>
        </div>
      </template>

      <div class="briefing-bar-right">
        <el-button
          size="small"
          text
          class="today-note-btn"
          :title="todayNoteHasToday ? '今日已记' : '今日未记'"
          @click="openTodayNote"
        >
          <el-icon><Calendar /></el-icon>
          今日笔记
          <span v-if="todayNoteHasToday" class="today-note-dot" aria-hidden="true" />
        </el-button>
        <el-button size="small" text @click="refresh" :loading="loading">
          刷新
        </el-button>
      </div>
    </div>

    <!-- 加载失败提示（列表清空走空态，不崩溃） -->
    <div v-if="loadError" class="error-hint">简报加载失败：{{ loadError }}</div>

    <!-- 空态：无任何会话 -->
    <el-empty
      v-else-if="!loading && allSessions.length === 0"
      description="在 OpenCode 里发起会话后，这里会出现员工战报"
      :image-size="48"
    />

    <!-- 员工明细抽屉（Task 5：原行内展开的任务清单整体迁入，保留时间/标题/outcome/model） -->
    <el-drawer :model-value="drawerAgent !== ''" @closed="drawerAgent = ''" size="440px">
      <template #header>
        <div v-if="drawerGroup" class="drawer-header">
          <RoleAvatar :role-key="roleKeyOf(drawerAgent)" :agent-name="drawerAgent" :size="32" />
          <span class="drawer-name">{{ drawerAgent }}</span>
          <el-tag size="small" type="info">{{ roleNameOf(drawerAgent) }}</el-tag>
          <el-tag v-if="drawerGroup.failed > 0" size="small" type="danger">失败 {{ drawerGroup.failed }}</el-tag>
        </div>
      </template>
      <div v-if="drawerGroup">
        <div class="drawer-summary">{{ summaryOf(drawerGroup) }}</div>
        <!-- 任务清单（SessionTimeline 同款卡片样式），点卡片看对话上下文 -->
        <div class="task-list">
          <div
            v-for="s in drawerGroup.sessions"
            :key="s.id"
            class="session-card"
            title="点击查看对话上下文"
            @click="openSession(s)"
          >
            <div class="session-header">
              <span class="session-title" :title="s.title">{{ s.title || '（无标题会话）' }}</span>
              <div class="session-time">
                <el-icon><Clock /></el-icon>
                {{ formatTime(s.time?.created) }}
              </div>
              <!-- 删除会话任务：悬停卡片显形小垃圾桶，点击二次确认（默认取消） -->
              <SessionDeleteButton
                :session-id="s.id"
                :session-title="s.title || ''"
                :running="isSessionRunning(s)"
                @deleted="onSessionDeleted"
              />
            </div>
            <div class="session-footer">
              <el-tag v-if="outcomeTag(s)" size="small" :type="outcomeTag(s).type">{{ outcomeTag(s).text }}</el-tag>
              <el-tag v-if="modelName(s.model)" size="small">{{ modelName(s.model) }}</el-tag>
              <span v-if="tokenSummary(s)" class="session-tokens">{{ tokenSummary(s) }}</span>
              <span v-if="typeof s.cost === 'number' && s.cost > 0" class="session-cost">
                ${{ s.cost.toFixed(4) }}
              </span>
            </div>
          </div>
        </div>
      </div>
    </el-drawer>

    <!-- 当日笔记抽屉：展示 ~/.config/opencode/amui/notes/YYYY-MM-DD.md（只读） -->
    <el-drawer v-model="todayNoteVisible" :size="'min(560px, 92vw)'" class="today-note-drawer">
      <template #header>
        <div class="today-note-header">
          <span class="today-note-title">今日笔记 · {{ todayNoteDate }}</span>
          <div class="today-note-actions">
            <el-button size="small" text :loading="todayNoteLoading" @click="refreshTodayNote">刷新</el-button>
            <el-button size="small" text @click="goDailyNotesPage">打开每日笔记页</el-button>
          </div>
        </div>
      </template>
      <div class="today-note-body" v-loading="todayNoteLoading">
        <div v-if="todayNoteError" class="today-note-error">
          <span>读取失败：{{ todayNoteError }}</span>
          <el-button size="small" @click="loadTodayNote">重试</el-button>
        </div>
        <el-empty
          v-else-if="!todayNoteLoading && (!todayNoteExists || !todayNoteText.trim())"
          description="今日还没有笔记"
          :image-size="64"
        >
          <el-button type="primary" size="small" @click="goDailyNotesPage">去每日笔记页</el-button>
        </el-empty>
        <div v-else-if="todayNoteHtml" class="today-note-markdown docs-markdown" v-html="todayNoteHtml"></div>
      </div>
    </el-drawer>

    <!-- 会话详情对话框（与项目页会话时间线同款共享组件） -->
    <SessionMessagesDialog v-model="msgDialog" :session-id="dialogSession?.id" :title="dialogSession?.title" />
  </div>
</template>

<style scoped>
.briefing-card {
  background: var(--am-bg-card); /* 白天 #fff，夜间随主题切换 */
  border-radius: 12px;
  border: 1px solid var(--am-border);
  overflow: hidden;
}
/* 紧凑员工简报条（2026-12-23）：高度约 46px，单行排布给下方关系图让出空间 */
.briefing-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  padding: 8px 14px;
}
.briefing-title {
  font-size: 13px;
  font-weight: 600;
  color: #1f2937;
  white-space: nowrap;
}
.error-hint {
  padding: 0 14px 8px;
  color: #dc2626;
  font-size: 12px;
}

/* 四态统计：一行小胶囊（替代原大数字态势行） */
.stats-inline {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.stat-chip {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 18px;
  color: #4b5563;
  background: #f3f4f6;
  white-space: nowrap;
}
.stat-chip.running {
  color: #2563eb;
  background: #eff6ff;
}
.stat-chip.success {
  color: #16a34a;
  background: #f0fdf4;
}
.stat-chip.danger {
  color: #dc2626;
  background: #fef2f2;
}

/* 迷你头像行：30px 圆按钮内嵌 24px 岗位头像，状态灯贴右下角，失败红徽章贴右上角 */
.mini-agent-strip {
  flex: 1 1 240px;
  min-width: 0;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.mini-agent {
  position: relative;
  width: 30px;
  height: 30px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--am-border);
  border-radius: 50%;
  background: var(--am-bg-card);
  cursor: pointer;
  transition: border-color 0.15s, box-shadow 0.15s;
}
.mini-agent:hover,
.mini-agent:focus-visible {
  border-color: #3b82f6;
  box-shadow: 0 2px 8px rgba(59, 130, 246, 0.18);
}
.mini-agent:focus-visible {
  outline: 2px solid #3b82f6;
  outline-offset: 1px;
}
/* 状态灯：working=绿点呼吸（工作中）/ idle=灰点（空闲）；颜色取自既有色板（success 绿 / 标签灰） */
.status-dot {
  position: absolute;
  right: -1px;
  bottom: -1px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1px solid var(--am-bg-card); /* 描边与头像圆钮底同色，夜间随主题变深不扎眼 */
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
.mini-agent-failed {
  position: absolute;
  top: -5px;
  right: -6px;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 999px;
  background: #dc2626;
  color: #fff;
  font-size: 10px;
  line-height: 14px;
  font-weight: 600;
  text-align: center;
}
.briefing-bar-right {
  margin-left: auto;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
/* 当日笔记入口：今日已记时文字后显示绿色小圆点 */
.today-note-dot {
  width: 6px;
  height: 6px;
  margin-left: 4px;
  border-radius: 50%;
  background: #22c55e;
  display: inline-block;
}

/* 当日笔记抽屉 */
.today-note-header {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
}
.today-note-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--am-text);
}
.today-note-actions {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
}
.today-note-body {
  min-height: 160px;
}
.today-note-error {
  display: flex;
  align-items: center;
  gap: 10px;
  font-size: 13px;
  color: var(--am-text-secondary);
}

/* 明细抽屉头部与一句话总结 */
.drawer-header {
  display: flex;
  align-items: center;
  gap: 10px;
}
.drawer-name {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}
.drawer-summary {
  font-size: 12px;
  color: #6b7280;
  margin-bottom: 12px;
}

/* 任务清单（Task 5 起展示在 el-drawer 内，抽屉自带内边距，不再做行内缩进） */
.task-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.session-card {
  background: var(--am-bg-card);
  border-radius: 12px;
  padding: 12px 16px;
  border: 1px solid var(--am-border);
  transition: all 0.2s;
  cursor: pointer; /* 点击查看对话上下文 */
}
.session-card:hover {
  border-color: #3b82f6;
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.15);
  transform: translateX(4px);
}
/* 会话任务删除按钮：悬停任务卡时显形（默认隐藏规则在 SessionDeleteButton 内） */
.session-card:hover :deep(.session-delete-btn) {
  opacity: 1;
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

/* 夜间模式（与 SessionTimeline 同思路）：主题由 html.dark 类驱动，引用 --am-* 语义变量；
   卡片/头像底与边框已在上文变量化，夜间自动切换，此处只补文字与胶囊差异项 */
html.dark .briefing-title {
  color: var(--am-text);
}
html.dark .stat-chip {
  color: var(--am-text-secondary);
  background: var(--am-bg-soft);
}
html.dark .drawer-name {
  color: var(--am-text);
}
html.dark .session-title {
  color: var(--am-text-secondary);
}
/* 彩色状态胶囊：转半透明同色底 + 同色系浅字（须在上方基础规则之后，否则被基础底色覆盖失去状态语义） */
html.dark .stat-chip.running {
  color: #93c5fd;
  background: rgba(59, 130, 246, 0.16);
}
html.dark .stat-chip.success {
  color: #86efac;
  background: rgba(34, 197, 94, 0.16);
}
html.dark .stat-chip.danger {
  color: #fca5a5;
  background: rgba(239, 68, 68, 0.16);
}
/* 当日笔记 Markdown 排版：沿用项目文档预览的 .docs-markdown 样式 */
.docs-markdown {
  font-size: 13px;
  line-height: 1.65;
  color: var(--am-text);
  overflow-wrap: break-word;
  word-break: break-word;
}

.docs-markdown :deep(h1),
.docs-markdown :deep(h2),
.docs-markdown :deep(h3),
.docs-markdown :deep(h4) {
  margin: 14px 0 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--am-text);
  line-height: 1.4;
}

.docs-markdown :deep(h1) {
  font-size: 16px;
}

.docs-markdown :deep(h2) {
  font-size: 15px;
}

.docs-markdown :deep(p) {
  margin: 0 0 8px;
}

.docs-markdown :deep(ul),
.docs-markdown :deep(ol) {
  margin: 0 0 8px;
  padding-left: 20px;
}

.docs-markdown :deep(li) {
  margin: 2px 0;
}

.docs-markdown :deep(blockquote) {
  margin: 0 0 8px;
  padding: 4px 10px;
  border-left: 3px solid var(--am-border);
  color: var(--am-text-secondary);
  background: var(--am-bg-card);
}

.docs-markdown :deep(code) {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--am-bg-hover);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

.docs-markdown :deep(pre) {
  margin: 0 0 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--am-bg-hover);
  overflow-x: auto;
}

.docs-markdown :deep(pre code) {
  padding: 0;
  background: transparent;
}

.docs-markdown :deep(table) {
  margin: 0 0 8px;
  border-collapse: collapse;
  width: 100%;
  font-size: 12px;
}

.docs-markdown :deep(th),
.docs-markdown :deep(td) {
  padding: 4px 8px;
  border: 1px solid var(--am-border-soft);
  text-align: left;
}

.docs-markdown :deep(th) {
  background: var(--am-bg-hover);
  font-weight: 600;
}

.docs-markdown :deep(hr) {
  margin: 12px 0;
  border: none;
  border-top: 1px solid var(--am-border-soft);
}

.docs-markdown :deep(a) {
  color: var(--el-color-primary);
}


</style>
