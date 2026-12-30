# 首页仪表盘「员工任务量占比」模块实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 在首页仪表盘「员工事项」上方新增「员工任务量占比」卡片：占比堆叠条 + 两列图例（固定最大高度 150px，内部滚动），头部三档切换（今日 / 近 7 天 / 全部）。

**Architecture:** 新增 `src/components/dashboard/AgentTaskChart.vue`，自治拉数（`store.loadProjectSessions('', 500)` + 3s/10s 定时器，与 AgentMatters 同款）；纯函数 `buildTaskStats` 从普通 `<script>` 块导出，供校验脚本直接导入；`Dashboard.vue` 在 InsightStream 行与 AgentMatters 行之间插入 `.taskchart-row` 容器。不改后端、不改插件、不引图表库。

**Tech Stack:** Vue 3 `<script setup>`、Element Plus（`el-radio-group` / `el-radio-button` / `el-button` / `v-loading`）、RoleAvatar（`round` 模式）、`@vue/compiler-sfc` 校验脚本、无头 Chrome CDP 实测。

**Spec:** `docs/superpowers/specs/2026-12-30-dashboard-agent-task-chart-design.md`（v1.1）

## Global Constraints

- 全程简体中文；代码注释优先中文；代码关键字、变量名、API 原名保留英文。
- 不新增后端接口、不改插件、不写任何存储、不改数据库。
- 日期边界用本机时区自然日（`setHours(0,0,0,0)`），禁止用 `toISOString()` 取日。
- 纯函数 `buildTaskStats` 所在普通 `<script>` 块不得 import 任何模块（校验脚本会把该块源码单独写成临时 mjs 导入）。
- 颜色只用岗位色（`matchRole(desc)?.color`）与主题变量（`--am-*`），兜底色 `#94A3B8`；浅色与深色主题都要可读。
- 图例区必须固定最大高度 150px + `overflow-y: auto`。
- 不改 `AgentMatters.vue`；不执行 git 写操作；不重启 5173 dev server 与 opencode-server。

## Review Focus

1. 三档切换值：今日 = 1、近 7 天 = 7、全部 = 0；`el-radio-group` 的 `v-model` 初值为 1。
2. 全部维度：所有 `time.created` 有效的会话都纳入，不再判区间与 running。
3. 今日 / 近 7 天纳入条件与 `aggregateByAgent` 一致：`created >= 起点` 或 `updated >= 起点` 或 runningMap 命中，三者满足其一。
4. `time.created` 缺失或非有限数字的会话丢弃；`agent` 为空归「未指派」。
5. 失败时保留旧图，只显示错误行；首次加载无数据时整卡 loading。
6. 定时器在卸载时清理；`loading` 中静默刷新跳过本轮。
7. 组件内名称解析：中文人格名（`store.agentPersonaNameMap`）→ `FALLBACK_PERSONA_NAMES` → agent 原文；未指派显示「未指派」。

---

### Task 1: 纯函数 `buildTaskStats` 与校验脚本（先红后绿）

**Files:**
- Create: `scripts/verify-agent-task-chart-sfc.mjs`
- Create: `src/components/dashboard/AgentTaskChart.vue`（先写普通 `<script>` 块）

**Interfaces:**
- Produces: `export const UNASSIGNED = '未指派'`、`export const DEFAULT_COLOR = '#94A3B8'`、`export function buildTaskStats(sessions, range, now = Date.now(), runningMap = {}) => { total: number, groups: Array<{ agent: string, count: number, pct: number }> }`。

- [x] **Step 1: 写校验脚本（编译 + 纯函数 + 模板契约三段）**

`scripts/verify-agent-task-chart-sfc.mjs` 结构（照抄 `scripts/verify-memory-sfc.mjs` 的 parse/compileScript/compileTemplate 写法与 `scripts/verify-briefing-sfc.mjs` 的 PASS/FAIL 断言工具）：

1. 编译 `AgentTaskChart.vue`：`compileScript` 与 `compileTemplate` 零错误。
2. 把普通 `<script>` 块源码写入临时 mjs 并动态 import，断言：
   - `buildTaskStats(undefined, 1)` → `{ total: 0, groups: [] }`；`buildTaskStats([], 0)` → `{ total: 0, groups: [] }`（不抛错）。
   - 固定 `now = new Date(2026, 11, 30, 12, 0, 0).getTime()`（本机时区）。
   - 今日（1）：今天 created 纳入；昨天 created 且无 updated 不纳入；昨天 created 但 updated 为今天纳入；created 为 3 天前且 runningMap 命中纳入；`created` 缺失 / `NaN` / 字符串丢弃。
   - 近 7 天（7）：6 天前 0 点纳入；7 天前 0 点减 1 毫秒（无 updated 无运行）不纳入；昨天纳入。
   - 全部（0）：30 天前 created 纳入；`created` 缺失仍丢弃。
   - 未指派：`agent` 为空串 / 空格 / undefined 全部归入「未指派」，计数累计。
   - 排序：数量降序；数量相同按 agent 字符串升序（用例：`b` 与 `a` 各 1 个 → `a` 在前）。
   - 占比：12/53 → `22.6`；总数 0 时 groups 为空；百分比之和在 99.7~100.3 之间。
3. 模板契约断言（读源文件字符串）：
   - 含 `el-radio-group` 与三档 `:value="1"` / `:value="7"` / `:value="0"`，文案 `今日`、`近 7 天`、`全部`。
   - 含 `stack-bar`、`stack-seg`、`legend`、`legend-item`、`legend-dot`、`legend-val`。
   - 图例固定高度滚动：样式中存在 `.legend` 规则含 `max-height: 150px` 与 `overflow-y: auto`。
   - 含空态文案「该时间范围内暂无任务」与失败文案「员工任务量加载失败」。
   - 含 `defineExpose({ refresh })`、`loadProjectSessions('', 500)`、`setInterval`、`clearInterval`。
   - 含 `round` 传给 `RoleAvatar`、`matchRole`、`FALLBACK_PERSONA_NAMES`。
   - 无 `toISOString().slice(0, 10)` 取日。
4. 脚本末尾按 `failedCount` 决定退出码，全部通过打印「AgentTaskChart 全部契约断言通过」。

- [x] **Step 2: 跑脚本确认红灯**

Run: `node scripts/verify-agent-task-chart-sfc.mjs`
Expected: 报错文件不存在或断言 FAIL，退出码非 0。

- [x] **Step 3: 建 `AgentTaskChart.vue` 的普通 `<script>` 块**

仅写纯函数区（零 import），实现：

```js
export const UNASSIGNED = '未指派'
export const DEFAULT_COLOR = '#94A3B8'

function startOfLocalDay(ts) {
  const d = new Date(ts)
  d.setHours(0, 0, 0, 0)
  return d.getTime()
}

export function buildTaskStats(sessions, range, now = Date.now(), runningMap = {}) {
  const list = Array.isArray(sessions) ? sessions : []
  const mode = range === 0 ? 'all' : Number(range) === 7 ? 7 : 1
  let start = -Infinity
  if (mode !== 'all') start = startOfLocalDay(now) - (mode - 1) * 24 * 3600 * 1000
  const map = new Map()
  let total = 0
  for (const s of list) {
    const created = s?.time?.created
    if (typeof created !== 'number' || !Number.isFinite(created)) continue
    if (mode !== 'all') {
      const updated = s?.time?.updated
      const updatedIn = typeof updated === 'number' && Number.isFinite(updated) && updated >= start
      const running = runningMap?.[s?.id]?.type === 'running'
      if (created < start && !updatedIn && !running) continue
    }
    const name = typeof s?.agent === 'string' && s.agent.trim() !== '' ? s.agent : UNASSIGNED
    map.set(name, (map.get(name) || 0) + 1)
    total++
  }
  const groups = [...map.entries()].map(([agent, count]) => ({ agent, count }))
  groups.sort((a, b) => b.count - a.count || (a.agent < b.agent ? -1 : a.agent > b.agent ? 1 : 0))
  for (const g of groups) g.pct = total > 0 ? Math.round((g.count * 1000) / total) / 10 : 0
  return { total, groups }
}
```

先只写这块 + 占位 `<script setup>` 与最小 `<template>`，跑脚本时纯函数断言全绿、模板契约断言仍红。

---

### Task 2: 组件模板、逻辑与样式

**Files:**
- Modify: `src/components/dashboard/AgentTaskChart.vue`

**Interfaces:**
- Consumes: `useOpenCodeStore()`（`loadProjectSessions(directory, limit)`、`loadBuiltinAgents()`、`agentsLoaded`、`builtinAgents`、`agentPersonaNameMap`、`agentFilesLoaded`、`loadAgentFiles()`、`loadAgentFileDetails()`、`agentFileDetails`）；`useUsageStore()`（`activeSessionCount`、`activeSessionMap`）；`matchRole(desc)`；`FALLBACK_PERSONA_NAMES`；`RoleAvatar`（props：`roleKey`、`agentName`、`size`、`round`）。
- Produces: 模板与样式；`defineExpose({ refresh })`。

- [x] **Step 1: 组件头注释与 `<script setup>`**

文件头注释说明：位置（仪表盘思维片段与员工事项之间）、方案 D（占比堆叠条 + 两列固定高度滚动图例）、三档口径、数据源与刷新节拍、失败与空态。

`<script setup>` 引入与状态：

```js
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
const tickNow = ref(Date.now())

const runningMap = computed(() => usageStore.activeSessionMap || {})
const stats = computed(() => buildTaskStats(sessions.value, range.value, tickNow.value, runningMap.value))

function agentDesc(name) {
  const a = (store.builtinAgents || []).find((x) => x.id === name || x.name === name)
  return a?.description ?? ''
}
function roleKeyOf(name) {
  return matchRole(agentDesc(name))?.key ?? ''
}
function colorOf(agent) {
  if (agent === UNASSIGNED) return DEFAULT_COLOR
  return matchRole(agentDesc(agent))?.color || DEFAULT_COLOR
}
function nameOf(agent) {
  if (agent === UNASSIGNED) return UNASSIGNED
  return store.agentPersonaNameMap.get(agent) || FALLBACK_PERSONA_NAMES[agent] || agent
}

async function loadData() {
  sessions.value = await store.loadProjectSessions('', 500)
  if (!store.agentsLoaded) await store.loadBuiltinAgents()
}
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

async function loadPersonaNames() {
  try {
    if (!store.agentFilesLoaded) await store.loadAgentFiles()
    if (store.agentFileDetails.size === 0) await store.loadAgentFileDetails()
  } catch (e) {
    console.warn('[AgentTaskChart] 文件 Agent 人格名预拉失败:', e?.message ?? e)
  }
}

const refreshIntervalMs = computed(() => (usageStore.activeSessionCount > 0 ? 3000 : 10000))
let refreshTimer = null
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
```

- [x] **Step 2: 模板**

```html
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
```

- [x] **Step 3: 样式（scoped）**

外壳与卡头对齐 AgentMatters（浅色 `#fafbfc`，深色 `var(--am-bg-soft)`；`--am-bg-card`、`--am-border`、`--am-border-soft`、`--am-text`、`--am-text-secondary`、`--am-text-muted`）；关键规则：

```css
.task-chart-root { background: var(--am-bg-card); border-radius: 12px; border: 1px solid var(--am-border); }
.task-chart-header { display: flex; justify-content: space-between; align-items: center; padding: 12px 20px; border-bottom: 1px solid var(--am-border-soft); background: #fafbfc; border-radius: 12px 12px 0 0; }
.header-left { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.chart-title { font-size: 15px; font-weight: 600; color: var(--am-text); }
.chart-total { font-size: 12px; color: var(--am-text-muted); }
.header-actions { display: flex; align-items: center; gap: 12px; }
.task-chart-body { padding: 14px 20px 16px; }
.stack-bar { display: flex; gap: 2px; height: 14px; }
.stack-seg { min-width: 2px; border-radius: 3px; }
.stack-seg:first-child { border-radius: 7px 3px 3px 7px; }
.stack-seg:last-child { border-radius: 3px 7px 7px 3px; }
.stack-seg:only-child { border-radius: 7px; }
.legend { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 6px 20px; margin-top: 12px; max-height: 150px; overflow-y: auto; padding-right: 4px; }
.legend-item { display: flex; align-items: center; gap: 5px; height: 18px; font-size: 12px; min-width: 0; }
.legend-dot { width: 9px; height: 9px; border-radius: 3px; flex: none; }
.legend-name { flex: 1; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--am-text); }
.legend-val { flex: none; color: var(--am-text-secondary); font-variant-numeric: tabular-nums; }
.empty-hint { font-size: 13px; color: var(--am-text-muted); }
.error-hint { padding: 10px 20px 0; color: #dc2626; font-size: 13px; }
html.dark .task-chart-root { border-color: var(--am-border); background: var(--am-bg-card); }
html.dark .task-chart-header { background: var(--am-bg-soft); border-color: var(--am-border); }
```

- [x] **Step 4: 跑校验脚本转绿**

Run: `node scripts/verify-agent-task-chart-sfc.mjs`
Expected: 全部 PASS，退出码 0。

---

### Task 3: 接入 Dashboard 并同步校验

**Files:**
- Modify: `src/components/dashboard/Dashboard.vue`
- Modify: `scripts/verify-dashboard-sfc.mjs`

- [x] **Step 1: Dashboard.vue 模板与脚本**

在 `InsightStream` 的 `.insight-row` 之后、`AgentMatters` 的 `.briefing-row` 之前插入：

```html
<!-- 员工任务量占比行：位于 Agent 思维片段下方、员工事项上方（方案 D） -->
<div class="taskchart-row">
  <AgentTaskChart />
</div>
```

`<script setup>` 加 `import AgentTaskChart from './AgentTaskChart.vue'`；样式加：

```css
/* 员工任务量占比行：员工事项上方整行（复用 briefing-row 的网格独占模式） */
.taskchart-row {
  width: 100%;
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(420px, 100%), 1fr));
  gap: 16px;
  align-items: start;
}
```

不进入 `refreshAllComponents`（组件 3s/10s 自治，与 AgentMatters 同理，注释说明）。

- [x] **Step 2: verify-dashboard-sfc.mjs 同步**

1. `taskFiles` 数组加 `'AgentTaskChart.vue'`。
2. 断言区（`exit` 之前）加：
   - `import AgentTaskChart from './AgentTaskChart.vue'` 存在。
   - `insightIdx < taskchartIdx < briefingIdx`（模板里三行的顺序：`class="insight-row"` → `class="taskchart-row"` → `class="briefing-row"`）且 `<AgentTaskChart` 出现在 `taskchart-row` 之后、`briefing-row` 之前。
   - 样式含 `.taskchart-row { ... display: grid ... }`。
   - `refreshAllComponents` 不含 `agentTaskChartRef`（或 `AgentTaskChart`），注释含「自治」。

- [x] **Step 3: 跑两个校验脚本**

Run: `node scripts/verify-dashboard-sfc.mjs && node scripts/verify-agent-task-chart-sfc.mjs`
Expected: 全部 PASS。

---

### Task 4: 回归、构建与 CDP 实测

- [x] **Step 1: 回归与构建**

Run: `node scripts/verify-dashboard-sfc.mjs && node scripts/verify-agent-task-chart-sfc.mjs && node scripts/verify-agentmatters-sfc.mjs && node scripts/verify-briefing-sfc.mjs && node scripts/verify-workbench-sfc.mjs && npm run build`
Expected: 各脚本 PASS，build 成功。

- [x] **Step 2: CDP 实测（无头 Chrome 1400x1300，注入连接与主题）**

打开 `/`（仪表盘）：断言 `.taskchart-row` 在 `.insight-row` 之后、`.briefing-row` 之前；顶部「员工任务量占比」卡出现；`共 N 个任务` 的 N 等于图例数量之和；图例条数为员工组数；`document.documentElement.scrollWidth === clientWidth`。
依次点击「近 7 天」「全部」「今日」，读总数与图例数变化，全部维度总数 ≥ 今日。
悬浮条段检查 `title` 文本含 `数量 · 占比%`。
浅色 / 深色各截一张图，读 `.legend-name` 计算颜色（深色下非黑、浅色下非白）。
图例固定高度：读 `.legend` 的 `clientHeight ≤ 150` 且 `scrollHeight > clientHeight` 时 `overflow-y` 为 `auto`。

- [x] **Step 3: 失败分支（不实际改代码）**

校验脚本已断言模板含错误行与空态文案；CDP 仅确认 `stats.total === 0` 时（可临时切换到一个无任务场景若能构造）显示空态；否则在 plan 中记录靠断言覆盖。

- [x] **Step 4: 清理临时脚本与 Chrome profile**

---

### Task 5: 文档与记录

- [x] **Step 1:** spec 状态改「已实施待验收（2026-12-30）」；plan 全部勾选并追加实施记录。
- [x] **Step 2:** 两份文档复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] **Step 3:** 追加 `~/.config/opencode/amui/notes/2026-12-30.md` 日记（段标题带 `[AgentManangeUI]`）；调用 insight.sh 记录（标题以 `[AgentManangeUI]` 开头）。
- [x] **Step 4:** 临时脚本、截图与 chrome profile 清理。

## 实施记录（2026-12-30）

- Task 1 完成：`scripts/verify-agent-task-chart-sfc.mjs` 与 `AgentTaskChart.vue` 普通 `<script>` 块（`buildTaskStats`）同步落地，校验脚本先红后绿；校验脚本的「禁止 import」检查先剥注释再匹配（普通块注释里提到 import 造成误报，已修正）。
- Task 2 完成：`AgentTaskChart.vue` 组件模板、逻辑、样式全部落地：三档切换（今日/近 7 天/全部）、堆叠条、两列图例、空态、错误行、刷新按钮、3s/10s 自治心跳、`defineExpose({ refresh })`。
- Task 3 完成：`Dashboard.vue` 在 insight-row 与 briefing-row 之间插入 `.taskchart-row` + `<AgentTaskChart />`，不进 `refreshAllComponents`；`verify-dashboard-sfc.mjs` 加入编译清单与 4 条顺序/样式/自治断言。
- 回归：verify-dashboard-sfc（24 组件全 PASS）、verify-agent-task-chart-sfc、verify-agentmatters-sfc、verify-briefing-sfc、verify-workbench-sfc、verify-session-graph-sfc（297/0）、verify-memory-sfc 均 exit=0；`npm run build` 成功（built in 1.47s）。
- CDP 实测（1400×1300 浅色/深色）：卡在 insight-row 与 briefing-row 之间（top 176 / 740 / 882）；今日「共 3 个任务」2 段 2 图例；切近 7 天「共 59 个任务」8 项；切全部「共 204 个任务」11 项；切回今日与首次一致；点刷新数据不变；浅色文字 rgb(48,49,51)、深色 rgb(229,234,243)，深色卡头 rgb(26,26,26)；`scrollWidth === clientWidth === 1400`。
- 图例滚动实测：全部维度 11 项时 2 列 clientHeight 138；注入克隆项到 21 项时 clientHeight 封顶 150、scrollHeight 258、overflow-y auto；390 宽单列、无横向滚动（scrollWidth 390）。
- 偏差修正：初版 `repeat(auto-fit, minmax(180px, 1fr))` 在 1400 宽下排成 5 列，与方案 D 两列图例不符，改为 `repeat(2, minmax(0, 1fr))` + `@media (max-width: 640px)` 单列，并同步校验断言与 spec 4.6。
- 「失败保留旧图」分支由校验脚本模板断言覆盖（错误行 + 旧数据不被清空逻辑）；CDP 未构造网络失败场景。
