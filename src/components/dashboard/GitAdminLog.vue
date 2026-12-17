<!--
  GitAdminLog：首页「Git 提交日志」卡（2026-12-17 首页第三轮，位于员工事项与工作台之间整行）
  - 数据链：getAmuiRpc().gitLogList（gitlog.list RPC，time 倒序）
    入参：今日 { date: 本地时区 YYYY-MM-DD } / 全部 {}
    返回：{ version, entries: GitLogEntry[] }，兼容 r?.entries ?? r?.data?.entries ?? []
  - 卡头：🌿 标题「Git 提交日志」+ git_admin 标识 +「今日 / 全部」切换（默认今日）+ 记录数 + 刷新按钮
  - 汇总条：当前筛选下 记录数 / 提交数 / 已推送数 / 冲突数
  - 时间线：左侧 HH:mm（全部模式附 MM-DD）+ 竖向时间轴与节点圆点；右侧信息卡：
    分支 chip / tag 徽章 / 推送徽章（已推送 → pushBranch 或 未推送）/ 冲突徽章 + conflictNote 文案
    + commit 列表（短哈希 7 位 + 提交信息截断 + 改动文件数与文件名预览；commits 为空时不出 commit 区）
  - 三分支齐备：首载 v-loading（仅 loading && entries.length === 0，30 秒统一刷新不闪整卡）
    / el-empty 空态（今日/全部对应文案）/ el-alert 错误态
  - 纯函数（localDateStr / shortHash / formatHm / formatMd / previewFiles / fileCount）从普通 <script> 块导出，
    零依赖，校验脚本可直接 import 测行为
-->
<script>
// ===== 纯函数（零依赖，从非 setup 块导出：校验脚本把本块源码写入临时 mjs 直接 import，
// 因此本块禁止 import 任何模块，日期逻辑在此自包含实现）=====

/**
 * 本地时区日期字符串：YYYY-MM-DD（用于 gitlog.list 的 date 入参，避免 UTC 跨日错位）。
 * @param {Date|number} [input] 日期对象或毫秒时间戳（默认当前时刻）
 * @returns {string} 形如 2026-12-17；非法日期返回空串
 */
export function localDateStr(input = new Date()) {
  const d = input instanceof Date ? input : new Date(input)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * 短哈希：取前 7 位（git 默认短哈希口径）；非字符串或空串返回空串。
 * @param {string} hash 完整提交哈希
 * @returns {string}
 */
export function shortHash(hash) {
  const s = typeof hash === 'string' ? hash.trim() : ''
  return s.length > 7 ? s.slice(0, 7) : s
}

/**
 * 时分格式化：HH:mm；非法时间返回「—」。
 * @param {number} ts 毫秒时间戳
 * @returns {string}
 */
export function formatHm(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '—'
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return '—'
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * 月日格式化：MM-DD（全部模式时间列附日期）；非法时间返回空串。
 * @param {number} ts 毫秒时间戳
 * @returns {string}
 */
export function formatMd(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return ''
  const d = new Date(ts)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/**
 * 改动文件数：非数组按 0 处理。
 * @param {string[]} files 提交改动文件路径列表
 * @returns {number}
 */
export function fileCount(files) {
  return Array.isArray(files) ? files.length : 0
}

/**
 * 文件预览：最多取前 max 个文件名（默认 3），非数组返回空数组。
 * @param {string[]} files 提交改动文件路径列表
 * @param {number} [max] 最多展示个数
 * @returns {string[]}
 */
export function previewFiles(files, max = 3) {
  if (!Array.isArray(files)) return []
  const n = Number.isFinite(max) && max > 0 ? Math.floor(max) : 3
  return files.filter((f) => typeof f === 'string' && f !== '').slice(0, n)
}

/**
 * 文件清单悬浮完整文案：换行拼接全部文件路径。
 * @param {string[]} files 提交改动文件路径列表
 * @returns {string}
 */
export function filesTitle(files) {
  if (!Array.isArray(files)) return ''
  return files.filter((f) => typeof f === 'string' && f !== '').join('\n')
}
</script>

<script setup>
import { computed, ref } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { getAmuiRpc } from '../../api/client.js'

// 筛选：today=今日（默认）/ all=全部
const filter = ref('today')
const loading = ref(false)
const loadError = ref('') // 错误态文案（el-alert 展示，失败时列表置空）
const entries = ref([]) // GitLogEntry 列表（按接口返回顺序，time 倒序）

// 空态文案：区分今日 / 全部
const emptyText = computed(() =>
  filter.value === 'today' ? '今日暂无 git_admin 提交记录' : '暂无 git_admin 提交记录'
)

// 汇总条：当前筛选下的记录数 / 提交数 / 已推送数 / 冲突数
const stats = computed(() => {
  let commits = 0
  let pushed = 0
  let conflicts = 0
  for (const e of entries.value) {
    commits += Array.isArray(e?.commits) ? e.commits.length : 0
    if (e?.pushed) pushed++
    if (e?.conflict) conflicts++
  }
  return { records: entries.value.length, commits, pushed, conflicts }
})

// 刷新（防重入）：30 秒统一刷新与手动刷新并发时只跑一次；中途切换筛选会在本轮结束后补拉一次
let refreshBusy = false
let pendingRefresh = false
async function refresh() {
  if (refreshBusy) {
    pendingRefresh = true
    return
  }
  refreshBusy = true
  loading.value = true
  loadError.value = ''
  const filterSnapshot = filter.value
  try {
    const rpc = await getAmuiRpc()
    const input = filterSnapshot === 'today' ? { date: localDateStr(new Date()) } : {}
    const r = await rpc.gitLogList(input)
    // 请求期间筛选已切换：丢弃旧筛选结果，待 finally 补拉新筛选
    if (filter.value !== filterSnapshot) {
      pendingRefresh = true
      return
    }
    const list = r?.entries ?? r?.data?.entries ?? []
    entries.value = Array.isArray(list) ? list : []
  } catch (e) {
    if (filter.value !== filterSnapshot) {
      pendingRefresh = true
      return
    }
    loadError.value = e?.message ?? String(e)
    entries.value = []
  } finally {
    refreshBusy = false
    loading.value = false
    if (pendingRefresh) {
      pendingRefresh = false
      refresh()
    }
  }
}

// 首拉：自带首拉，refresh 同时供 Dashboard 统一刷新回调调用
refresh()

defineExpose({ refresh })
</script>

<template>
  <el-card class="git-log-card" v-loading="loading && entries.length === 0" element-loading-text="加载 Git 提交日志中...">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">🌿</span>
          <span class="header-title">Git 提交日志</span>
          <el-tag size="small" type="info" effect="plain" class="agent-badge">git_admin</el-tag>
          <el-radio-group v-model="filter" size="small" @change="refresh">
            <el-radio-button value="today">今日</el-radio-button>
            <el-radio-button value="all">全部</el-radio-button>
          </el-radio-group>
        </div>
        <div class="header-actions">
          <span class="record-count">{{ entries.length }} 条记录</span>
          <el-button size="small" text :icon="Refresh" class="refresh-btn" :loading="loading" @click="refresh">刷新</el-button>
        </div>
      </div>
    </template>

    <!-- 错误态 -->
    <el-alert
      v-if="loadError"
      :title="'Git 提交日志加载失败：' + loadError"
      type="error"
      :closable="false"
      show-icon
      class="error-alert"
    />
    <!-- 空态：今日 / 全部对应文案 -->
    <el-empty v-else-if="entries.length === 0" :description="emptyText" :image-size="60" />
    <!-- 汇总条 + 时间线 -->
    <div v-else class="git-log-body">
      <div class="stats-row">
        <div class="stat">
          <span class="stat-num">{{ stats.records }}</span>
          <span class="stat-label">记录数</span>
        </div>
        <div class="stat">
          <span class="stat-num">{{ stats.commits }}</span>
          <span class="stat-label">提交数</span>
        </div>
        <div class="stat">
          <span class="stat-num success">{{ stats.pushed }}</span>
          <span class="stat-label">已推送</span>
        </div>
        <div class="stat">
          <span class="stat-num" :class="{ danger: stats.conflicts > 0 }">{{ stats.conflicts }}</span>
          <span class="stat-label">冲突数</span>
        </div>
      </div>

      <div class="timeline">
        <div v-for="e in entries" :key="e.id" class="tl-row">
          <!-- 左侧时间列：HH:mm（全部模式附 MM-DD） -->
          <div class="tl-time">
            <span class="tl-hm">{{ formatHm(e.time) }}</span>
            <span v-if="filter === 'all'" class="tl-md">{{ formatMd(e.time) }}</span>
          </div>
          <!-- 时间轴竖线与节点圆点 -->
          <div class="tl-axis">
            <span class="tl-dot" :class="{ conflict: e.conflict }" />
          </div>
          <!-- 右侧信息卡 -->
          <div class="tl-card">
            <div class="tl-badges">
              <el-tag v-if="e.branch" size="small" type="primary" effect="plain" class="branch-chip">分支 {{ e.branch }}</el-tag>
              <el-tag v-if="e.tag" size="small" type="warning" effect="plain">tag: {{ e.tag }}</el-tag>
              <el-tag v-if="e.pushed" size="small" type="success">已推送 → {{ e.pushBranch || '远端' }}</el-tag>
              <el-tag v-else size="small" type="info" effect="plain">未推送</el-tag>
              <el-tag v-if="e.conflict" size="small" type="danger">有冲突</el-tag>
              <span v-if="e.conflict && e.conflictNote" class="conflict-note">{{ e.conflictNote }}</span>
            </div>
            <!-- commit 列表：commits 为空时不渲染该区 -->
            <div v-if="e.commits && e.commits.length" class="commit-list">
              <div v-for="(c, idx) in e.commits" :key="(c.hash || 'commit') + '-' + idx" class="commit-row">
                <span class="commit-hash" :title="c.hash">{{ shortHash(c.hash) || '—' }}</span>
                <span class="commit-msg" :title="c.message">{{ c.message || '（无提交信息）' }}</span>
                <span class="commit-files-count" :title="filesTitle(c.files)">{{ fileCount(c.files) }} 个文件</span>
                <span v-if="previewFiles(c.files).length" class="file-chips">
                  <span v-for="(f, fi) in previewFiles(c.files)" :key="f + '-' + fi" class="file-chip" :title="f">{{ f }}</span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </el-card>
</template>

<style scoped>
.git-log-card {
  width: 100%;
}
.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.header-icon {
  font-size: 16px;
}
.header-title {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
}
.header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.record-count {
  font-size: 12px;
  color: #9ca3af;
}
.error-alert {
  margin-bottom: 8px;
}

/* 汇总条 */
.stats-row {
  display: flex;
  flex-wrap: wrap;
  gap: 20px;
  padding: 0 0 12px;
  margin-bottom: 12px;
  border-bottom: 1px solid #f3f4f6;
}
.stat {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  min-width: 56px;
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
.stat-num.danger {
  color: #dc2626;
}
.stat-label {
  font-size: 12px;
  color: #9ca3af;
  margin-top: 2px;
}

/* 时间线 */
.timeline {
  display: flex;
  flex-direction: column;
}
.tl-row {
  display: flex;
  align-items: stretch;
  gap: 10px;
}
.tl-time {
  width: 52px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  padding-top: 12px;
}
.tl-hm {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 13px;
  font-weight: 600;
  color: #374151;
  line-height: 1.2;
}
.tl-md {
  font-size: 11px;
  color: #9ca3af;
  margin-top: 2px;
  line-height: 1.2;
}
.tl-axis {
  position: relative;
  width: 16px;
  flex-shrink: 0;
}
.tl-axis::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 0;
  bottom: 0;
  width: 1px;
  background: #e5e7eb;
  transform: translateX(-50%);
}
.tl-row:first-child .tl-axis::before {
  top: 16px;
}
.tl-row:last-child .tl-axis::before {
  bottom: calc(100% - 16px);
}
.tl-dot {
  position: absolute;
  left: 50%;
  top: 12px;
  width: 9px;
  height: 9px;
  border-radius: 50%;
  background: #22c55e;
  border: 2px solid #fff;
  box-shadow: 0 0 0 1px #d1d5db;
  transform: translateX(-50%);
  z-index: 1;
}
.tl-dot.conflict {
  background: #ef4444;
  box-shadow: 0 0 0 1px #fca5a5;
}
.tl-card {
  flex: 1;
  min-width: 0;
  margin-bottom: 10px;
  padding: 10px 12px;
  background: #fafbfc;
  border: 1px solid #eef0f4;
  border-radius: 8px;
}
.tl-row:last-child .tl-card {
  margin-bottom: 0;
}
.tl-badges {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.branch-chip {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
}
.conflict-note {
  font-size: 12px;
  color: #b91c1c;
  word-break: break-all;
}

/* commit 列表 */
.commit-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin-top: 8px;
}
.commit-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px dashed #eef0f4;
  font-size: 12px;
}
.commit-row:first-child {
  border-top: none;
  padding-top: 0;
}
.commit-hash {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 12px;
  color: #2563eb;
  background: #eff6ff;
  border-radius: 4px;
  padding: 1px 5px;
  flex-shrink: 0;
  cursor: default;
}
.commit-msg {
  flex: 1;
  min-width: 140px;
  color: #374151;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.commit-files-count {
  color: #9ca3af;
  flex-shrink: 0;
  cursor: default;
}
.file-chips {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}
.file-chip {
  font-family: 'SF Mono', Menlo, Consolas, monospace;
  font-size: 11px;
  color: #6b7280;
  background: #f3f4f6;
  border-radius: 4px;
  padding: 1px 5px;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 窄屏：时间列收窄，commit 信息换行显示 */
@media (max-width: 720px) {
  .tl-time {
    width: 42px;
  }
  .commit-msg {
    flex-basis: 100%;
    white-space: normal;
    word-break: break-all;
  }
}
</style>
