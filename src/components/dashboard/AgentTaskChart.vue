<!--
  AgentTaskChart：首页仪表盘「员工任务量占比」模块（2026-12-30 方案 D）
  - 位置：Agent 思维片段下方、员工事项上方（Dashboard.vue 的 .taskchart-row 独占整行）
  - 形态：一条 14px 占比堆叠条（每员工一段，岗位色，段宽按任务数比例）+ 两列图例（色点 + 圆形头像 + 名称 + 数量 · 占比%）
  - 图例固定最大高度 150px，条目超出内部纵向滚动，不撑高卡片
  - 时间三档：今日（1）/ 近 7 天（7）/ 全部（0），默认今日；口径与 AgentMatters 的 aggregateByAgent 一致
  - 数据：复用 store.loadProjectSessions('', 500)（GET /api/session 全局视角）；岗位描述 matchRole；中文名 personaNameOf 规则
  - 刷新：首拉 + 3s/10s 自治心跳（activeSessionCount>0 取 3s，否则 10s），Dashboard 全局定时器不调它
  - 空态：所选维度无任务显示一行小字；失败显示错误行并保留旧图
-->
<script>
// ===== 聚合纯函数（零依赖，从非 setup 块导出：校验脚本把本块源码写入临时 mjs 直接 import，
// 因此本块禁止 import 任何模块，本地日期逻辑在此自包含实现）=====
export const UNASSIGNED = '未指派'
// 未命中岗位色与「未指派」的兜底色（中性灰蓝，与岗位色区分）
export const DEFAULT_COLOR = '#94A3B8'

// 某时刻所在本机时区自然日的零点毫秒值（时区感知，防 UTC 跨日错位）
function startOfLocalDay(ts) {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

/**
 * 按员工聚合任务数并计算占比。
 * @param {Array} sessions 会话数组（GET /api/session 返回）
 * @param {number} range 时间档位：1=今日 / 7=近 7 天（含今日）/ 0=全部
 * @param {number} now 当前毫秒时间戳（可注入便于校验当日边界）
 * @param {Object} [runningMap={}] 运行中会话映射（{ [sessionID]: { type: 'running' } }）
 * @returns {{ total: number, groups: Array<{ agent: string, count: number, pct: number }> }}
 *   纳入条件（与 AgentMatters 的 aggregateByAgent 同口径）：time.created 为有限数字；
 *   今日/近 7 天需 created 在区间内，或 updated 在区间内，或运行中；全部维度不限时间。
 *   排序：任务数降序，数量相同按 agent 字符编码升序；占比保留一位小数。
 */
export function buildTaskStats(sessions, range, now = Date.now(), runningMap = {}) {
  const list = Array.isArray(sessions) ? sessions : []
  const mode = range === 0 ? 'all' : Number(range) === 7 ? 7 : 1
  let start = -Infinity
  if (mode !== 'all') start = startOfLocalDay(now) - (mode - 1) * 24 * 3600 * 1000
  const counts = new Map()
  let total = 0
  for (const s of list) {
    const created = s?.time?.created
    // created 缺失或非有限数字：丢弃（保持与员工事项同口径）
    if (typeof created !== 'number' || !Number.isFinite(created)) continue
    if (mode !== 'all') {
      const updated = s?.time?.updated
      const updatedIn = typeof updated === 'number' && Number.isFinite(updated) && updated >= start
      const running = runningMap?.[s?.id]?.type === 'running'
      if (created < start && !updatedIn && !running) continue
    }
    const name = typeof s?.agent === 'string' && s.agent.trim() !== '' ? s.agent : UNASSIGNED
    counts.set(name, (counts.get(name) || 0) + 1)
    total++
  }
  const groups = [...counts.entries()].map(([agent, count]) => ({ agent, count }))
  groups.sort((a, b) => b.count - a.count || (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0))
  for (const g of groups) g.pct = total > 0 ? Math.round((g.count * 1000) / total) / 10 : 0
  return { total, groups }
}
</script>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { useUsageStore } from '../../stores/usage.js'
import { matchRole } from '../../constants/agentRoles.js'
import { FALLBACK_PERSONA_NAMES } from '../../utils/agentfile.js'
import RoleAvatar from '../workbench/RoleAvatar.vue'

const store = useOpenCodeStore()
const usageStore = useUsageStore()

const range = ref(1) // 1=今日 / 7=近 7 天 / 0=全部
const sessions = ref([])
const loading = ref(false)
const loadError = ref('')
const tickNow = ref(Date.now()) // 驱动「今日/近 7 天」边界随时间推进

const runningMap = computed(() => usageStore.activeSessionMap || {})
const stats = computed(() => buildTaskStats(sessions.value, range.value, tickNow.value, runningMap.value))

// 岗位匹配：session.agent 存的是 agent id，到 GET /api/agent 列表找 description 再过 matchRole
function agentDesc(name) {
  const a = (store.builtinAgents || []).find((x) => x.id === name || x.name === name)
  return a?.description ?? ''
}
function roleKeyOf(name) {
  return matchRole(agentDesc(name))?.key ?? ''
}
// 段色 = 岗位色；未指派或岗位未命中用中性兜底色
function colorOf(agent) {
  if (agent === UNASSIGNED) return DEFAULT_COLOR
  return matchRole(agentDesc(agent))?.color || DEFAULT_COLOR
}
// 显示名与员工事项卡同规则：中文人格名 → 兜底表 → agent 原文
function nameOf(agent) {
  if (agent === UNASSIGNED) return UNASSIGNED
  return store.agentPersonaNameMap.get(agent) || FALLBACK_PERSONA_NAMES[agent] || agent
}

// 拉数共用体：会话列表 + 岗位清单（未加载才拉），失败由调用方各自处理
async function loadData() {
  sessions.value = await store.loadProjectSessions('', 500)
  if (!store.agentsLoaded) await store.loadBuiltinAgents()
}

// 手动刷新：失败置错误行，保留旧图不闪空
async function refresh() {
  loading.value = true
  loadError.value = ''
  try {
    await loadData()
    tickNow.value = Date.now()
    loadError.value = ''
  } catch (e) {
    loadError.value = e?.message ?? String(e)
  } finally {
    loading.value = false
  }
}

// 静默刷新：不碰 loading；进行中跳过；失败只留控制台痕迹
async function refreshSilent() {
  if (loading.value) return
  try {
    await loadData()
    tickNow.value = Date.now()
    loadError.value = ''
  } catch (e) {
    console.warn('[AgentTaskChart] 静默刷新失败:', e?.message ?? e)
  }
}

// 中文人格名预拉（失败静默，不进定时器）
async function loadPersonaNames() {
  try {
    if (!store.agentFilesLoaded) await store.loadAgentFiles()
    if (store.agentFileDetails.size === 0) await store.loadAgentFileDetails()
  } catch (e) {
    console.warn('[AgentTaskChart] 文件 Agent 人格名预拉失败:', e?.message ?? e)
  }
}

// ===== 动态静默心跳（3s/10s 与 AgentMatters 同款）=====
let refreshTimer = null
const refreshIntervalMs = computed(() => (usageStore.activeSessionCount > 0 ? 3000 : 10000))
// 唯一定时器入口：先清旧定时器再按新周期启动（禁止叠加定时器）
function restartRefreshTimer(ms = refreshIntervalMs.value) {
  if (refreshTimer) clearInterval(refreshTimer)
  refreshTimer = setInterval(refreshSilent, ms)
}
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

defineExpose({ refresh })
</script>

<template>
  <div class="task-chart-root" v-loading="loading && sessions.length === 0">
    <div class="task-chart-header">
      <div class="header-left">
        <span class="chart-title">📊 员工任务量占比</span>
        <span v-if="stats.total > 0" class="chart-total">共 {{ stats.total }} 个任务</span>
        <el-radio-group v-model="range" size="small">
          <el-radio-button :value="1">今日</el-radio-button>
          <el-radio-button :value="7">近 7 天</el-radio-button>
          <el-radio-button :value="0">全部</el-radio-button>
        </el-radio-group>
      </div>
      <div class="header-actions">
        <el-button size="small" text @click="refresh" :loading="loading">刷新</el-button>
      </div>
    </div>

    <!-- 加载失败：只提示不炸图，保留上一次数据 -->
    <div v-if="loadError" class="error-hint">员工任务量加载失败：{{ loadError }}</div>

    <div class="task-chart-body">
      <div v-if="stats.total === 0" class="empty-hint">该时间范围内暂无任务</div>
      <template v-else>
        <div class="stack-bar">
          <span
            v-for="g in stats.groups"
            :key="g.agent"
            class="stack-seg"
            :style="{ flexGrow: g.count, background: colorOf(g.agent) }"
            :title="`${nameOf(g.agent)} ${g.count} · ${g.pct}%`"
          ></span>
        </div>
        <div class="legend">
          <div v-for="g in stats.groups" :key="g.agent" class="legend-item">
            <span class="legend-dot" :style="{ background: colorOf(g.agent) }"></span>
            <RoleAvatar :role-key="roleKeyOf(g.agent)" :agent-name="g.agent" :size="16" round />
            <span class="legend-name" :title="g.agent">{{ nameOf(g.agent) }}</span>
            <span class="legend-val">{{ g.count }} · {{ g.pct }}%</span>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* 外层容器：外观对齐员工事项卡（圆角 + 边框 + 主题变量） */
.task-chart-root {
  background: var(--am-bg-card);
  border-radius: 12px;
  border: 1px solid var(--am-border);
}
.task-chart-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 20px;
  border-bottom: 1px solid var(--am-border-soft);
  background: #fafbfc;
  border-radius: 12px 12px 0 0;
}
.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.chart-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--am-text);
}
.chart-total {
  font-size: 12px;
  color: var(--am-text-muted);
}
.header-actions {
  display: flex;
  align-items: center;
  gap: 12px;
}
.task-chart-body {
  padding: 14px 20px 16px;
}

/* 占比堆叠条：段宽按任务数比例（flex-grow），首尾圆角 */
.stack-bar {
  display: flex;
  gap: 2px;
  height: 14px;
}
.stack-seg {
  min-width: 2px;
  border-radius: 3px;
}
.stack-seg:first-child {
  border-radius: 7px 3px 3px 7px;
}
.stack-seg:last-child {
  border-radius: 3px 7px 7px 3px;
}
.stack-seg:only-child {
  border-radius: 7px;
}

/* 图例：宽屏固定两列、窄屏一列；固定最大高度 150px 内部滚动，不撑高卡片 */
.legend {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px 20px;
  margin-top: 12px;
  max-height: 150px;
  overflow-y: auto;
  padding-right: 4px;
}
@media (max-width: 640px) {
  .legend {
    grid-template-columns: minmax(0, 1fr);
  }
}
.legend-item {
  display: flex;
  align-items: center;
  gap: 5px;
  height: 18px;
  font-size: 12px;
  min-width: 0;
}
.legend-dot {
  width: 9px;
  height: 9px;
  border-radius: 3px;
  flex: none;
}
.legend-name {
  flex: 1;
  min-width: 0;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--am-text);
}
.legend-val {
  flex: none;
  color: var(--am-text-secondary);
  font-variant-numeric: tabular-nums;
}
.empty-hint {
  font-size: 13px;
  color: var(--am-text-muted);
}
.error-hint {
  padding: 10px 20px 0;
  color: #dc2626;
  font-size: 13px;
}

/* 深色模式：与员工事项卡一致的深色底与描边 */
html.dark .task-chart-root {
  border-color: var(--am-border);
  background: var(--am-bg-card);
}
html.dark .task-chart-header {
  background: var(--am-bg-soft);
  border-color: var(--am-border);
}
</style>
