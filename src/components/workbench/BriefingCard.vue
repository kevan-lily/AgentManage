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
import { Clock } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { useUsageStore } from '../../stores/usage.js'
import { matchRole } from '../../constants/agentRoles.js'
import AvatarIcon from './AvatarIcon.vue'
import SessionMessagesDialog from '../project/SessionMessagesDialog.vue'

// props 无必填：directory 为空（默认）= 全局视角（全队会话）；传入则只看该项目
const props = defineProps({
  directory: { type: String, default: '' }
})

const store = useOpenCodeStore()
const usageStore = useUsageStore()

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
    <!-- 卡头：标题 + 时间范围切换 + 手动刷新 -->
    <div class="briefing-header">
      <div class="header-left">
        <span class="briefing-title">📋 员工简报</span>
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
    <div v-if="loadError" class="error-hint">简报加载失败：{{ loadError }}</div>

    <!-- 空态：无任何会话 -->
    <el-empty
      v-else-if="!loading && allSessions.length === 0"
      description="在 OpenCode 里发起会话后，这里会出现员工战报"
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

      <!-- 员工小工位卡：横向 flex wrap 紧凑排布（Task 5），点击开明细抽屉；
           状态灯 = isWorkingAgent（全部会话最新 time.updated 距今 < 90 秒 → 工作中绿点呼吸，否则灰点） -->
      <div class="agent-grid">
        <div
          v-for="g in grouped"
          :key="g.agent"
          class="agent-card"
          title="点击查看任务明细"
          @click="openDrawer(g.agent)"
        >
          <div class="agent-card-top">
            <AvatarIcon :role-key="roleKeyOf(g.agent)" :agent-name="g.agent" :size="32" />
            <span
              class="status-dot"
              :class="isWorkingAgent(g.sessions) ? 'working' : 'idle'"
              :title="isWorkingAgent(g.sessions) ? '工作中' : '空闲'"
            />
          </div>
          <div class="agent-card-meta">
            <span class="agent-name" :title="g.agent">{{ g.agent }}</span>
            <span class="agent-count">{{ g.count }} 个任务</span>
          </div>
          <el-tag v-if="g.failed > 0" class="agent-failed" size="small" type="danger">失败 {{ g.failed }}</el-tag>
        </div>
      </div>
    </template>

    <!-- 员工明细抽屉（Task 5：原行内展开的任务清单整体迁入，保留时间/标题/outcome/model） -->
    <el-drawer :model-value="drawerAgent !== ''" @closed="drawerAgent = ''" size="440px">
      <template #header>
        <div v-if="drawerGroup" class="drawer-header">
          <AvatarIcon :role-key="roleKeyOf(drawerAgent)" :agent-name="drawerAgent" :size="32" />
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

    <!-- 会话详情对话框（与项目页会话时间线同款共享组件） -->
    <SessionMessagesDialog v-model="msgDialog" :session-id="dialogSession?.id" :title="dialogSession?.title" />
  </div>
</template>

<style scoped>
.briefing-card {
  background: #fff;
  border-radius: 12px;
  border: 1px solid #e5e7eb;
  overflow: hidden;
}
.briefing-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 20px;
  border-bottom: 1px solid #f3f4f6;
  background: #fafbfc;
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

/* 态势行：数字大、标签小（设计文档 5.1；Task 5 紧凑化整体收窄，给工位卡让空间） */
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

/* 员工小工位卡：横向 flex wrap 紧凑排布（Task 5，约 150×64px） */
.agent-grid {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  padding: 14px 20px;
}
.agent-card {
  position: relative;
  width: 150px;
  height: 64px;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 10px;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.15s;
}
.agent-card:hover {
  border-color: #3b82f6;
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.15);
}
.agent-card-top {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}
/* 状态灯：working=绿点呼吸（工作中）/ idle=灰点（空闲）；颜色取自既有色板（success 绿 / 标签灰） */
.status-dot {
  width: 8px;
  height: 8px;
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
.agent-card-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0; /* 名字超长时省略号截断 */
}
.agent-name {
  font-size: 13px;
  font-weight: 600;
  color: #1f2937;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  max-width: 88px;
}
.agent-count {
  font-size: 11px;
  color: #9ca3af;
}
.agent-failed {
  position: absolute;
  top: 6px;
  right: 6px;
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
  background: #fff;
  border-radius: 12px;
  padding: 12px 16px;
  border: 1px solid #e5e7eb;
  transition: all 0.2s;
  cursor: pointer; /* 点击查看对话上下文 */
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
  .briefing-card {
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
  .agent-card {
    background: #111827;
    border-color: #374151;
  }
  .agent-card:hover {
    background: #111827;
  }
  .agent-name {
    color: #e5e7eb;
  }
  .drawer-name {
    color: #e5e7eb;
  }
  .session-card {
    background: #111827;
    border-color: #374151;
  }
  .session-title {
    color: #e5e7eb;
  }
}
</style>
