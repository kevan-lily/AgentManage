<template>
  <el-card class="project-stats-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <span class="header-icon">🗂️</span>
          <span class="header-title">项目概览</span>
          <span class="project-count">{{ projects.length }} 个项目</span>
        </div>
        <el-button text size="small" @click="loadProjects" :loading="loading">
          <el-icon><Refresh /></el-icon>
        </el-button>
      </div>
    </template>

    <div class="stats-content" v-loading="loading">
      <!-- 项目列表：读 ~/Desktop/WorkStation 一级与二级目录（含 rc/ 下的项目），按修改时间倒序 -->
      <div class="project-list" v-if="projects.length > 0">
        <div
          v-for="project in projects"
          :key="project.path"
          class="project-item"
          :title="`${project.name}（${formatMtime(project.mtime)}）`"
          @click="openProject(project)"
        >
          <span class="project-dot" aria-hidden="true"></span>
          <span class="project-name">{{ project.name }}</span>
          <span class="project-time">{{ relativeTime(project.mtime) }}</span>
          <el-tooltip content="在 VSCode 打开" placement="top">
            <el-icon class="project-open" @click.stop="openProject(project)"><TopRight /></el-icon>
          </el-tooltip>
        </div>
      </div>

      <el-empty
        v-else-if="!loading"
        description="暂无项目目录"
        :image-size="60"
      />
    </div>

    <div class="root-hint">{{ projectRootHint }}</div>

    <!-- 下半区：项目文档（docs.tree project 根，两级列表；点击在 VSCode 打开，完整预览在左栏工作文档树） -->
    <div class="doc-section" v-loading="docLoading">
      <div class="doc-section-head">
        <span class="doc-section-title">项目文档</span>
        <span class="doc-section-count">{{ docFileCount }} 个文件</span>
      </div>
      <div class="doc-list" v-if="docRows.length > 0">
        <div
          v-for="row in docRows"
          :key="row.id"
          class="doc-row"
          :class="{ 'is-dir': row.isDir }"
          :style="{ paddingLeft: 8 + row.level * 18 + 'px' }"
          :title="row.isDir ? (row.expanded ? '点击收起 ' + row.label : '点击展开 ' + row.label) : '点击在 VSCode 打开 ' + row.label"
          @click="row.isDir ? toggleDocDir(row) : openDocItem(row)"
        >
          <span class="doc-arrow" v-if="row.isDir">{{ row.expanded ? '▾' : '▸' }}</span>
          <span class="doc-dot" v-else aria-hidden="true"></span>
          <span class="doc-name">{{ row.label }}</span>
          <el-tooltip v-if="!row.isDir" content="在 VSCode 打开" placement="top">
            <el-icon class="doc-open" @click.stop="openDocItem(row)"><TopRight /></el-icon>
          </el-tooltip>
        </div>
      </div>
      <el-empty v-else-if="!docLoading" description="项目文档暂无内容" :image-size="50" />
    </div>
  </el-card>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { ElMessage } from 'element-plus'
import { Refresh, TopRight } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'

// 数据源：插件 workspace.projects（~/Desktop/WorkStation 一级与二级项目目录，修改时间倒序）；
// 点击项目 → docs.open 在本机 VSCode 打开整个项目目录。
// 响应式红线：必须 computed 包装——setup 顶层直接解包 store ref 只会拿到当时的数组引用，
// loadWorkspaceProjects 整体替换 .value 后旧引用断链（曾导致首屏偶发永远空列表）
const store = useOpenCodeStore()
const projects = computed(() => store.workspaceProjects)
// 项目根提示（2026-12-31）：从目录配置取项目根缩写，未加载时回退默认文案
const projectRootHint = computed(() => {
  const item = store.directoryItem('project')
  return item ? store.abbreviateHome(item.path) : '~/Desktop/WorkStation'
})
const loading = ref(false)

async function loadProjects() {
  loading.value = true
  try {
    await store.loadWorkspaceProjects()
  } catch (err) {
    console.error('加载项目列表失败:', err)
    ElMessage.error('加载项目列表失败: ' + (err?.message ?? err))
  } finally {
    loading.value = false
  }
}

// 相对时间（列表展示）：分钟/小时/天/月
function relativeTime(ms) {
  if (!ms || ms <= 0) return ''
  const diff = Date.now() - ms
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  if (day < 30) return `${day} 天前`
  const month = Math.floor(day / 30)
  if (month < 12) return `${month} 个月前`
  return `${Math.floor(month / 12)} 年前`
}

// 悬浮提示用完整时间
function formatMtime(ms) {
  if (!ms || ms <= 0) return ''
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}

// 在本机 VSCode 打开整个项目目录（docs.open 白名单校验 project 根）
// （曾试改 jetbrains:// 协议唤起 IDEA：命令行实测可用，但浏览器内点击未生效，已按用户要求改回 VSCode）
async function openProject(project) {
  try {
    const res = await store.openDoc('project', project.path)
    if (res.ok) {
      ElMessage.success(`已在 VSCode 打开 ${project.name}`)
    } else {
      ElMessage.error(res.message || '打开失败')
    }
  } catch (err) {
    console.error('VSCode 打开失败:', err)
    ElMessage.error('打开失败: ' + (err?.message ?? err))
  }
}

// ====== 项目文档（卡内下半区）：docs.tree 的 project 根，两级列表（目录可展开一层） ======
// 响应式红线：docsGroups 同样必须 computed 读 store（顶层解包断链坑不重犯）
const docsGroups = computed(() => store.docsGroups)
const docLoading = ref(false)
const docExpand = ref(new Set()) // 目录 id → 展开态（一层）

// 「项目文档」分组（rootId==='project'，即 WorkStation 下各项目目录）
const projectDocItems = computed(() => {
  const group = (docsGroups.value || []).find((g) => g.rootId === 'project')
  return group?.children || []
})

// 递归扁平化为可见行：目录按 docExpand 展开态决定是否下钻（层级不限，二级及以上目录均可展开）
const docRows = computed(() => {
  const rows = []
  function walk(items, level) {
    for (const it of items || []) {
      const expanded = docExpand.value.has(it.id)
      rows.push({ ...it, level, expanded })
      if (it.isDir && it.children && expanded) walk(it.children, level + 1)
    }
  }
  walk(projectDocItems.value, 0)
  return rows
})

// 递归数项目文档组的文件数（组头小字）
const docFileCount = computed(() => {
  let n = 0
  function count(items) {
    for (const it of items || []) {
      if (it.isDir) count(it.children)
      else n++
    }
  }
  count(projectDocItems.value)
  return n
})

// 首次挂载补拉文档数据（store.docsLoaded 已有数据时跳过，避免与 DocumentTree 双拉）
async function ensureDocs() {
  if (store.docsLoaded) return
  docLoading.value = true
  try {
    await store.loadDocs()
  } catch (err) {
    console.error('加载项目文档失败:', err)
  } finally {
    docLoading.value = false
  }
}

function toggleDocDir(item) {
  const next = new Set(docExpand.value)
  if (next.has(item.id)) next.delete(item.id)
  else next.add(item.id)
  docExpand.value = next
}

// 点击文档条目 → VSCode 打开（完整预览走左栏工作文档树）
async function openDocItem(item) {
  try {
    const res = await store.openDoc('project', item.path)
    if (res.ok) {
      ElMessage.success(`已在 VSCode 打开 ${item.label}`)
    } else {
      ElMessage.error(res.message || '打开失败')
    }
  } catch (err) {
    console.error('文档打开失败:', err)
    ElMessage.error('打开失败: ' + (err?.message ?? err))
  }
}

onMounted(() => {
  loadProjects()
  // 项目根提示依赖目录配置（失败不阻塞项目列表）
  if (!store.directoriesLoaded) store.loadDirectories().catch(() => {})
  ensureDocs()
})
</script>

<style scoped>
.project-stats-card {
  height: 100%;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  overflow: hidden;
}

.project-stats-card :deep(.el-card__header) {
  padding: 0;
  border-bottom: 1px solid var(--am-border);
}

.project-stats-card :deep(.el-card__body) {
  flex: 1;
  display: flex;
  flex-direction: column;
  padding: 0;
  overflow: hidden;
}

.card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 16px;
  background: linear-gradient(135deg, var(--am-bg-soft) 0%, var(--am-bg-hover) 100%);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.header-icon {
  font-size: 16px;
}

.header-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--am-text);
}

.project-count {
  font-size: 11px;
  color: var(--am-text-muted);
  background: var(--am-border);
  padding: 2px 8px;
  border-radius: 10px;
  font-weight: 500;
}

.stats-content {
  flex: 1;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.project-list {
  flex: 1;
  overflow-y: auto;
  padding: 6px 8px;
}

/* 紧凑行：色点 + 项目名 + 相对时间 + hover 打开按钮 */
.project-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: 6px;
  cursor: pointer;
  user-select: none;
  transition: background 0.15s ease;
}

.project-item:hover {
  background: var(--am-bg-hover);
}

.project-item:hover .project-open {
  opacity: 1;
}

.project-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #14b8a6;
  flex-shrink: 0;
}

.project-name {
  flex: 1;
  font-size: 12px;
  font-weight: 500;
  color: var(--am-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.project-time {
  font-size: 10px;
  color: var(--am-text-muted);
  flex-shrink: 0;
}

.project-open {
  font-size: 13px;
  color: #0891b2;
  opacity: 0;
  transition: opacity 0.15s ease;
  flex-shrink: 0;
}

.root-hint {
  padding: 8px 14px;
  font-size: 10px;
  color: var(--am-text-muted);
  border-top: 1px solid var(--am-border-soft);
  font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
}

/* ====== 下半区：项目文档列表 ====== */
.doc-section {
  border-top: 1px solid var(--am-border-soft);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.doc-section-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 10px 14px 4px;
}

.doc-section-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--am-text-secondary);
}

.doc-section-count {
  font-size: 11px;
  color: var(--am-text-muted);
}

/* 列表限高内滚：防止概览卡过长把右栏（及左栏文档持平高度）顶得过长 */
.doc-list {
  max-height: 260px;
  overflow-y: auto;
  padding: 2px 8px 10px;
}

.doc-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 8px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.15s;
}

.doc-row:hover {
  background: var(--am-bg-soft);
}

.doc-row.is-dir {
  font-weight: 600;
}

.doc-arrow {
  width: 14px;
  font-size: 10px;
  color: var(--am-text-muted);
  text-align: center;
  flex-shrink: 0;
}

.doc-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #cbd5e1;
  flex-shrink: 0;
  margin: 0 4px;
}

.doc-name {
  flex: 0 1 auto;
  min-width: 0;
  font-size: 12px;
  color: var(--am-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.doc-open {
  margin-left: auto;
  color: var(--am-text-muted);
  font-size: 14px;
  opacity: 0;
  transition: opacity 0.15s, color 0.15s;
}

.doc-row:hover .doc-open {
  opacity: 1;
  color: #3b82f6;
}
</style>
