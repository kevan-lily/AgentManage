<!--
  TaskGitFlow：会话关系图任务明细卡中的「Git 提交流程」二级入口（2026-12-23 用户需求，先优化 git_admin 岗位）
  - 默认收起，点击「Git 提交流程」按钮展开当前项目的 git 提交历史轨迹
  - 数据与展示逻辑复用首页 Git 提交日志模块（GitAdminLog.vue 导出的纯函数 + gitlog.list RPC）：
    按当前项目目录过滤分组，展示汇总条（当前分支 / 最新 tag / 最新提交）与时间线
    （时间、分支、tag、推送状态、冲突说明、commit 列表与改动文件）
  - 展示的分支名称与 tag 支持点击自动复制（clipboard API，失败时提示手动复制）
  - 仅当选中任务节点属于 git_admin 岗位时由父组件渲染；父组件负责传当前项目目录与任务 id
-->
<template>
  <div class="tgf">
    <!-- 二级入口按钮：默认收起，点击展开/收起当前项目 Git 提交流程 -->
    <button
      type="button"
      class="tgf-toggle"
      :aria-expanded="expanded"
      :title="expanded ? '收起当前项目 Git 提交流程' : '展开当前项目 Git 提交流程'"
      @click="onToggle"
    >
      <span class="tgf-toggle-arrow" :class="{ open: expanded }" aria-hidden="true">▾</span>
      <span class="tgf-toggle-label">Git 提交流程</span>
      <span v-if="projectNameText" class="tgf-toggle-project">{{ projectNameText }}</span>
      <span class="tgf-toggle-hint">{{ expanded ? '收起' : '点击查看当前项目提交历史' }}</span>
    </button>

    <!-- 展开区：当前项目 git 提交历史轨迹 -->
    <div v-if="expanded" class="tgf-panel">
      <div class="tgf-toolbar">
        <el-radio-group v-model="filter" size="small" @change="refresh">
          <el-radio-button value="all">全部</el-radio-button>
          <el-radio-button value="today">今日</el-radio-button>
        </el-radio-group>
        <div class="tgf-toolbar-right">
          <span v-if="group" class="tgf-count">{{ group.recordCount }} 条记录 · {{ group.commitCount }} 次提交</span>
          <el-button size="small" text :loading="loading" @click="refresh">刷新</el-button>
        </div>
      </div>

      <div v-if="!projectKey" class="tgf-hint">当前会话未记录项目目录，无法定位项目 Git 提交流程</div>
      <div v-else-if="loadError" class="tgf-hint is-error">Git 提交流程加载失败：{{ loadError }}</div>
      <div v-else-if="loading && !group" class="tgf-hint">正在加载当前项目 Git 提交流程…</div>
      <div v-else-if="!group" class="tgf-hint">当前项目暂无 git_admin 提交记录</div>
      <template v-else>
        <!-- 项目摘要：当前分支 / 最新 tag / 最新提交（分支与 tag 点击复制） -->
        <div class="tgf-summary">
          <div class="tgf-summary-item">
            <span class="tgf-label">当前分支</span>
            <button
              v-if="group.currentBranch"
              type="button"
              class="tgf-copy is-branch"
              :title="'点击复制分支名：' + group.currentBranch"
              @click.stop="copyValue(group.currentBranch, '分支名')"
            >{{ group.currentBranch }}</button>
            <span v-else class="tgf-muted">—</span>
          </div>
          <div class="tgf-summary-item">
            <span class="tgf-label">最新 tag</span>
            <button
              v-if="group.latestTag"
              type="button"
              class="tgf-copy is-tag"
              :title="'点击复制 tag：' + group.latestTag"
              @click.stop="copyValue(group.latestTag, 'tag')"
            >{{ group.latestTag }}</button>
            <span v-else class="tgf-muted">暂无 tag</span>
          </div>
          <div class="tgf-summary-item tgf-summary-commit">
            <span class="tgf-label">最新提交</span>
            <template v-if="group.latestCommit">
              <span class="tgf-hash" :title="group.latestCommit.hash">{{ shortHash(group.latestCommit.hash) || '—' }}</span>
              <span class="tgf-commit-msg" :title="group.latestCommit.message">{{ group.latestCommit.message || '（无提交信息）' }}</span>
              <span class="tgf-files-count" :title="filesTitle(group.latestCommit.files)">{{ fileCount(group.latestCommit.files) }} 个文件</span>
            </template>
            <span v-else class="tgf-muted">暂无提交记录</span>
          </div>
        </div>

        <!-- 提交历史时间线 -->
        <div class="tgf-timeline">
          <div v-for="e in group.entries" :key="e.id" class="tgf-row">
            <div class="tgf-time">
              <span class="tgf-hm">{{ formatHm(e.time) }}</span>
              <span v-if="filter === 'all'" class="tgf-md">{{ formatMd(e.time) }}</span>
            </div>
            <div class="tgf-axis"><span class="tgf-dot" :class="{ conflict: e.conflict }" /></div>
            <div class="tgf-card">
              <div class="tgf-badges">
                <button
                  v-if="e.branch"
                  type="button"
                  class="tgf-copy is-branch"
                  :title="'点击复制分支名：' + e.branch"
                  @click.stop="copyValue(e.branch, '分支名')"
                >分支 {{ e.branch }}</button>
                <button
                  v-if="e.tag"
                  type="button"
                  class="tgf-copy is-tag"
                  :title="'点击复制 tag：' + e.tag"
                  @click.stop="copyValue(e.tag, 'tag')"
                >tag: {{ e.tag }}</button>
                <span v-if="e.pushed" class="tgf-tag is-pushed">已推送 → {{ e.pushBranch || '远端' }}</span>
                <span v-else class="tgf-tag is-unpushed">未推送</span>
                <span v-if="e.conflict" class="tgf-tag is-conflict">有冲突</span>
                <span v-if="e.conflict && e.conflictNote" class="tgf-conflict-note">{{ e.conflictNote }}</span>
              </div>
              <div v-if="e.commits && e.commits.length" class="tgf-commits">
                <div v-for="(c, idx) in e.commits" :key="(c.hash || 'commit') + '-' + idx" class="tgf-commit-row">
                  <span class="tgf-hash" :title="c.hash">{{ shortHash(c.hash) || '—' }}</span>
                  <span class="tgf-commit-msg" :title="c.message">{{ c.message || '（无提交信息）' }}</span>
                  <span class="tgf-files-count" :title="filesTitle(c.files)">{{ fileCount(c.files) }} 个文件</span>
                  <span v-if="previewFiles(c.files).length" class="tgf-file-chips">
                    <span v-for="(f, fi) in previewFiles(c.files)" :key="f + '-' + fi" class="tgf-file-chip" :title="f">{{ f }}</span>
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { getAmuiRpc } from '../../api/client.js'
import {
  buildProjectGroups,
  normalizeDirectory,
  projectName,
  shortHash,
  formatHm,
  formatMd,
  fileCount,
  previewFiles,
  filesTitle,
  localDateStr
} from '../dashboard/GitAdminLog.vue'

const props = defineProps({
  // 当前会话所属项目目录（完整路径，来自根会话 location.directory）
  directory: { type: String, default: '' },
  // 当前选中任务节点 id：切换任务时收起并重拉，防止旧任务数据串台
  taskId: { type: String, default: '' }
})

// 二级入口开关：默认收起，不直接展示 Git 流程
const expanded = ref(false)
// 时间范围：全部（任务详情默认，便于查看历史提交）/ 今日
const filter = ref('all')
const loading = ref(false)
const loadError = ref('')
const entries = ref([])

// 请求序号守卫：晚到的旧响应（切任务/切筛选/刷新）直接丢弃
let requestSeq = 0

// 当前项目规范化目录键（去末尾斜杠）；空串表示会话未记录项目目录
const projectKey = computed(() => normalizeDirectory(props.directory))

// 入口按钮上展示的项目名；目录为空时不展示
const projectNameText = computed(() => (projectKey.value ? projectName(projectKey.value) : ''))

// 按首页 Git 提交日志同一分组逻辑分组，再取当前项目对应的分组
const groups = computed(() => buildProjectGroups(entries.value))
const group = computed(() => {
  const key = projectKey.value
  if (!key) return null
  return groups.value.find((g) => normalizeDirectory(g.directory) === key) || null
})

// 拉取 gitlog.list（与首页 GitAdminLog 同一 RPC 与入参口径）
async function refresh() {
  if (!projectKey.value) return
  const seq = ++requestSeq
  loading.value = true
  loadError.value = ''
  const filterSnapshot = filter.value
  try {
    const rpc = await getAmuiRpc()
    const input = filterSnapshot === 'today' ? { date: localDateStr(new Date()) } : {}
    const r = await rpc.gitLogList(input)
    if (seq !== requestSeq) return
    const list = r?.entries ?? r?.data?.entries ?? []
    entries.value = Array.isArray(list) ? list : []
  } catch (e) {
    if (seq !== requestSeq) return
    loadError.value = e?.message ?? String(e)
    entries.value = []
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

// 点击二级按钮：展开后才拉取数据（收起不请求）
async function onToggle() {
  expanded.value = !expanded.value
  if (expanded.value) await refresh()
}

// 切换任务节点：收起面板并清空旧任务数据，晚到的旧响应按序号丢弃
watch(() => props.taskId, () => {
  requestSeq += 1
  expanded.value = false
  entries.value = []
  loadError.value = ''
  loading.value = false
})

// 项目目录变化（切换根会话）且面板已展开：按新目录重拉
watch(() => props.directory, () => {
  if (expanded.value) refresh()
})

// 降级复制：clipboard API 不可用时用临时 textarea + execCommand
function copyByTextarea(text) {
  const ta = document.createElement('textarea')
  ta.value = text
  ta.setAttribute('readonly', '')
  ta.style.position = 'fixed'
  ta.style.top = '-1000px'
  ta.style.opacity = '0'
  document.body.appendChild(ta)
  try {
    ta.select()
    if (!document.execCommand('copy')) throw new Error('copy failed')
  } finally {
    document.body.removeChild(ta)
  }
}

// 点击分支名 / tag 自动复制到剪贴板（空值不处理，失败提示手动复制）
async function copyValue(value, label) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
    } else {
      copyByTextarea(text)
    }
    ElMessage.success(`已复制${label}：${text}`)
  } catch {
    ElMessage.error(`复制失败，请手动复制${label}：${text}`)
  }
}
</script>

<style scoped>
.tgf {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid #f1f5f9;
}
.tgf-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 4px 10px;
  border: 1px solid var(--am-border);
  border-radius: 8px;
  background: #f8fafc;
  color: #334155;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.tgf-toggle:hover,
.tgf-toggle:focus-visible {
  border-color: #cbd5e1;
  background: #f1f5f9;
}
.tgf-toggle-arrow {
  display: inline-block;
  font-size: 11px;
  color: #94a3b8;
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
}
.tgf-toggle-arrow.open {
  transform: rotate(0deg);
}
.tgf-toggle-label {
  font-weight: 600;
  color: #1f2937;
}
.tgf-toggle-project {
  padding: 0 6px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
  font-size: 11px;
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tgf-toggle-hint {
  font-size: 11px;
  color: #94a3b8;
}
.tgf-panel {
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid var(--am-border);
  border-radius: 10px;
  background: #fcfdff;
}
.tgf-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.tgf-toolbar-right {
  display: flex;
  align-items: center;
  gap: 8px;
}
.tgf-count {
  font-size: 11.5px;
  color: #64748b;
}
.tgf-hint {
  padding: 10px 0;
  font-size: 12px;
  color: #94a3b8;
}
.tgf-hint.is-error {
  color: #b91c1c;
}
.tgf-summary {
  display: flex;
  align-items: center;
  gap: 14px;
  flex-wrap: wrap;
  padding: 8px 10px;
  border: 1px solid #eef2f7;
  border-radius: 8px;
  background: var(--am-bg-card);
  font-size: 12px;
}
.tgf-summary-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}
.tgf-summary-commit {
  flex: 1 1 220px;
  min-width: 0;
}
.tgf-label {
  flex: none;
  color: #94a3b8;
  font-size: 11.5px;
}
.tgf-muted {
  color: #94a3b8;
}
.tgf-copy {
  display: inline-flex;
  align-items: center;
  max-width: 260px;
  padding: 1px 7px;
  border: 1px solid transparent;
  border-radius: 6px;
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  transition: filter 0.15s ease, border-color 0.15s ease;
}
.tgf-copy:hover,
.tgf-copy:focus-visible {
  border-color: #93c5fd;
  filter: brightness(0.98);
}
.tgf-copy.is-branch {
  background: #e0f2fe;
  color: #0369a1;
}
.tgf-copy.is-tag {
  background: #fef3c7;
  color: #92400e;
}
.tgf-hash {
  flex: none;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11.5px;
  color: #2563eb;
}
.tgf-commit-msg {
  min-width: 0;
  color: #374151;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tgf-files-count {
  flex: none;
  color: #94a3b8;
  font-size: 11px;
  white-space: nowrap;
}
.tgf-timeline {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.tgf-row {
  display: flex;
  align-items: flex-start;
  gap: 8px;
}
.tgf-time {
  flex: none;
  width: 42px;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.35;
  font-variant-numeric: tabular-nums;
}
.tgf-hm {
  font-size: 11.5px;
  color: #475569;
}
.tgf-md {
  font-size: 10.5px;
  color: #94a3b8;
}
.tgf-axis {
  flex: none;
  position: relative;
  width: 10px;
  align-self: stretch;
}
.tgf-axis::before {
  content: '';
  position: absolute;
  left: 50%;
  top: 4px;
  bottom: -12px;
  width: 1px;
  background: #e2e8f0;
  transform: translateX(-50%);
}
.tgf-row:last-child .tgf-axis::before {
  bottom: 0;
}
.tgf-dot {
  position: absolute;
  left: 50%;
  top: 5px;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: #22c55e;
  transform: translateX(-50%);
}
.tgf-dot.conflict {
  background: #ef4444;
}
.tgf-card {
  flex: 1 1 auto;
  min-width: 0;
  padding: 7px 9px;
  border: 1px solid #eef2f7;
  border-radius: 8px;
  background: var(--am-bg-card);
}
.tgf-badges {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}
.tgf-tag {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 6px;
  font-size: 11px;
  white-space: nowrap;
}
.tgf-tag.is-pushed {
  background: #dcfce7;
  color: #15803d;
}
.tgf-tag.is-unpushed {
  background: #f1f5f9;
  color: #475569;
}
.tgf-tag.is-conflict {
  background: #fee2e2;
  color: #b91c1c;
}
.tgf-conflict-note {
  font-size: 11px;
  color: #b91c1c;
  word-break: break-word;
}
.tgf-commits {
  margin-top: 6px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tgf-commit-row {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  font-size: 11.5px;
}
.tgf-file-chips {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  flex-wrap: wrap;
  min-width: 0;
}
.tgf-file-chip {
  max-width: 160px;
  padding: 0 5px;
  border-radius: 4px;
  background: #f1f5f9;
  color: #475569;
  font-size: 10.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
@media (prefers-reduced-motion: reduce) {
  .tgf-toggle,
  .tgf-toggle-arrow,
  .tgf-copy {
    transition: none;
  }
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底与深色文字，白天原值不变 ===== */
html.dark .tgf {
  border-top-color: var(--am-border-soft);
}
html.dark .tgf-toggle {
  background: var(--am-bg-soft);
  color: var(--am-text);
}
html.dark .tgf-toggle:hover,
html.dark .tgf-toggle:focus-visible {
  border-color: var(--am-border);
  background: var(--am-bg-hover);
}
html.dark .tgf-toggle-arrow,
html.dark .tgf-toggle-hint,
html.dark .tgf-hint,
html.dark .tgf-label,
html.dark .tgf-muted,
html.dark .tgf-files-count,
html.dark .tgf-md,
html.dark .tgf-count {
  color: var(--am-text-muted);
}
html.dark .tgf-toggle-label,
html.dark .tgf-commit-msg {
  color: var(--am-text);
}
html.dark .tgf-toggle-project {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .tgf-panel {
  background: var(--am-bg-soft);
}
html.dark .tgf-hint.is-error,
html.dark .tgf-conflict-note {
  color: #fca5a5;
}
html.dark .tgf-summary {
  border-color: var(--am-border-soft);
}
/* 分支/标签 chip 转半透明暗色 */
html.dark .tgf-copy.is-branch {
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
}
html.dark .tgf-copy.is-tag {
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
html.dark .tgf-hash {
  color: #93c5fd;
}
html.dark .tgf-hm {
  color: var(--am-text-secondary);
}
html.dark .tgf-axis::before {
  background: var(--am-border);
}
html.dark .tgf-card {
  border-color: var(--am-border-soft);
}
/* 推送状态标签转半透明暗色 */
html.dark .tgf-tag.is-pushed {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
}
html.dark .tgf-tag.is-unpushed {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .tgf-tag.is-conflict {
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
}
html.dark .tgf-file-chip {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
</style>
