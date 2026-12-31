<template>
  <el-card class="document-tree-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <el-icon class="header-icon"><FolderOpened /></el-icon>
          <span class="header-title">工作文档</span>
          <el-tag size="small" type="info" class="stats-tag">
            {{ stats.files }} 文件
          </el-tag>
        </div>
        <div class="header-actions">
          <el-input
            v-model="filterQuery"
            placeholder="搜索文件名…"
            clearable
            size="small"
            class="search-input"
            :prefix-icon="Search"
          />
          <el-tooltip content="展开全部" placement="top">
            <el-button text size="small" @click="expandAll">
              <el-icon><ArrowDown /></el-icon>
            </el-button>
          </el-tooltip>
          <el-tooltip content="折叠全部分组" placement="top">
            <el-button text size="small" @click="collapseAll">
              <el-icon><ArrowUp /></el-icon>
            </el-button>
          </el-tooltip>
          <el-tooltip content="刷新" placement="top">
            <el-button text size="small" @click="loadDocuments" :loading="loading">
              <el-icon><Refresh /></el-icon>
            </el-button>
          </el-tooltip>
        </div>
      </div>
    </template>

    <div class="tree-container" v-loading="loading">
      <el-scrollbar height="100%">
        <div class="tree-content">
          <!-- 分组卡片：每个白名单根一张卡，组头带色点/计数/路径提示 -->
          <section
            v-for="group in displayGroups"
            :key="group.id"
            class="doc-group"
            :data-root="group.rootId"
          >
            <div class="group-head" @click="toggleDir(group)">
              <el-icon class="group-arrow" :class="{ expanded: isGroupExpanded(group) }">
                <ArrowRight />
              </el-icon>
              <span class="group-dot" aria-hidden="true"></span>
              <span class="group-name">{{ group.label }}</span>
              <span class="group-badge">{{ group.fileCount ?? 0 }}</span>
              <span class="group-path">{{ rootTitleMap[group.rootId] || '' }}</span>
            </div>

            <div v-show="isGroupExpanded(group) || hasQuery" class="group-body">
              <template v-for="item in (groupRows[group.id] || [])" :key="item.id">
                <!-- 目录行 -->
                <div
                  v-if="item.isDir"
                  class="tree-dir"
                  :style="{ paddingLeft: item.level * 14 + 10 + 'px' }"
                  @click="toggleDir(item)"
                >
                  <el-icon class="dir-arrow" :class="{ expanded: item.expanded }">
                    <ArrowRight />
                  </el-icon>
                  <el-icon class="dir-icon">
                    <FolderOpened v-if="item.expanded" />
                    <Folder v-else />
                  </el-icon>
                  <span class="dir-name">{{ item.label }}</span>
                  <span class="dir-count" v-if="item.fileCount">{{ item.fileCount }}</span>
                </div>
                <!-- 文件行 -->
                <div
                  v-else-if="item.parentExpanded !== false"
                  class="tree-file"
                  :style="{ paddingLeft: item.level * 14 + 28 + 'px' }"
                  @click="openFile(item)"
                >
                  <el-icon class="file-icon" :class="getFileIconClass(item.label)">
                    <Document v-if="isMarkdown(item.label)" />
                    <DocumentCopy v-else-if="isText(item.label)" />
                    <Picture v-else-if="isImage(item.label)" />
                    <Files v-else />
                  </el-icon>
                  <span class="file-name" :title="item.mtime ? `${item.label}（${formatTime(item.mtime)}）` : item.label">{{ item.label }}</span>
                  <span class="file-ext" :class="extClass(item.label)" v-if="extOf(item.label)">{{ extOf(item.label) }}</span>
                  <!-- 方案文档组走 vscode://file 协议（openInVscode 内分支），其余组走 docs.open -->
                  <el-tooltip content="在 VSCode 打开" placement="top">
                    <el-icon class="file-action vscode-action" @click.stop="openInVscode(item)"><TopRight /></el-icon>
                  </el-tooltip>
                  <el-icon class="file-action"><View /></el-icon>
                </div>
              </template>

              <!-- 搜索无命中 -->
              <div v-if="hasQuery && (groupRows[group.id] || []).length === 0" class="group-empty">
                无匹配文件
              </div>
            </div>
          </section>

          <el-empty
            v-if="displayGroups.length === 0 && !loading"
            class="tree-empty"
            description="暂无文档"
            :image-size="60"
          >
            <template #description>
              <span class="empty-text">{{ hasQuery ? '没有匹配的文档' : '白名单目录内暂无文档' }}</span>
            </template>
          </el-empty>
        </div>
      </el-scrollbar>
    </div>

    <!-- 预览弹窗 -->
    <el-dialog
      v-model="previewVisible"
      :title="previewTitle"
      width="70%"
      top="5vh"
      destroy-on-close
      class="preview-dialog"
      :close-on-click-modal="true"
    >
      <el-scrollbar max-height="65vh">
        <div class="preview-content" v-html="renderedContent"></div>
      </el-scrollbar>
      <template #footer>
        <div class="preview-footer">
          <span class="file-path">{{ previewPath }}</span>
          <div class="preview-footer-actions">
            <el-button size="small" @click="openPreviewInVscode">
              <el-icon style="margin-right: 4px"><TopRight /></el-icon>VSCode 打开
            </el-button>
            <el-button @click="previewVisible = false">关闭</el-button>
          </div>
        </div>
      </template>
    </el-dialog>
  </el-card>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import {
  Refresh,
  ArrowRight,
  Folder,
  FolderOpened,
  Document,
  DocumentCopy,
  Picture,
  Files,
  View,
  ArrowDown,
  ArrowUp,
  Search,
  TopRight
} from '@element-plus/icons-vue'
import { marked } from 'marked'
import { ElMessage } from 'element-plus'
import { useOpenCodeStore } from '../../stores/opencode.js'

// 数据源：插件 docs.tree / docs.read（白名单根：接口文档 ~/Documents/Project/api_doc、
// Apollo 配置 ~/Documents/Project/apollo_config，支持 .xml；
// 全局配置 ~/.config/opencode 分组界面已撤销、项目文档 ~/Desktop/WorkStation 归项目概览卡）。
// 旧版内置演示数据已退役；符号链接不跟随，白名单外文件不展示
const store = useOpenCodeStore()

// ====== 方案文档组（前端独立数据源） ======
// 方案文档目录走 OpenCode server 文件 API（client.file.list 列任意绝对路径 + client.file.read 读内容）；
// 根路径不再写死，从目录配置（directories.read 的 projectDoc 项）读取，2026-12-31 改造。
// 该组条目预览可用；VSCode 打开依赖 amui docs.open 白名单（projectdoc 不在其中）故不提供。
import { getOpencodeClient } from '../../api/client.js'

// 递归列目录构建树（深度限 4 防失控）；file.list 返回 {path 相对 Users 根, type}，label 取末段。
// rootPath 为该组的根绝对路径，用于截出根内相对路径（对齐 docs.tree 节点 id 形状）。
// 字段形状对齐 docs.tree 原生节点（id = rootId:根内相对路径，节点冗余带 rootId——openFile 预览分支依赖它）
async function listDirTree(dirPath, depth, rootPath) {
  const client = await getOpencodeClient()
  const res = await client.file.list({ path: dirPath })
  const entries = res?.data || []
  const nodes = []
  for (const entry of entries) {
    const label = entry.path.replace(/\/$/, '').split('/').pop()
    const isDir = entry.type === 'directory'
    const relPath = dirPath.slice(rootPath.length + 1) + '/' + label
    const node = {
      id: 'projectdoc:' + relPath.replace(/^\//, ''),
      label,
      path: dirPath + '/' + label,
      rootId: 'projectdoc',
      isDir,
      children: []
    }
    if (isDir && depth < 4) node.children = await listDirTree(node.path, depth + 1, rootPath)
    nodes.push(node)
  }
  // 目录在前、同类型按名称排序，与 docs.tree 组观感一致
  nodes.sort((a, b) => (a.isDir === b.isDir ? a.label.localeCompare(b.label) : a.isDir ? -1 : 1))
  return nodes
}

function countDocFiles(items) {
  let n = 0
  for (const it of items || []) {
    if (it.isDir) n += countDocFiles(it.children)
    else n++
  }
  return n
}

// 组形状对齐 docs.tree（id/label/path/rootId/isDir/fileCount/children——缺 id 组头展开态失效、缺 label 组头无名）
async function loadProjectDocGroup() {
  // 方案文档根从目录配置取（未加载/未配置时跳过该组）
  const root = store.directoryItem('projectDoc')?.path || ''
  if (!root) return null
  try {
    const children = await listDirTree(root, 0, root)
    return {
      id: 'projectdoc',
      label: '方案文档',
      path: '',
      rootId: 'projectdoc',
      isDir: true,
      fileCount: countDocFiles(children),
      children
    }
  } catch (err) {
    console.error('加载方案文档目录失败:', err)
    return null
  }
}

const loading = ref(false)
const treeData = ref([])
const expandedDirs = ref(new Set())
const filterQuery = ref('')
const previewVisible = ref(false)
const previewTitle = ref('')
const previewPath = ref('')
const previewContent = ref('')
// 当前预览项所属根（VSCode 打开按钮复用 rootId + path 定位）
const previewRootId = ref('')
// 非 Markdown 文件按纯文本预览（接口 .http 文件需保留换行，不走 Markdown 渲染）
const previewIsMarkdown = ref(true)

const stats = ref({
  folders: 0,
  files: 0
})

// 分组根 id 的路径提示（组头右侧小字，路径从目录配置缩写显示）；project 根已移入项目概览卡，不在本树展示
const rootTitleMap = computed(() => ({
  httpfile: store.abbreviateHome(store.directoryItem('api')?.path) || '~/Documents/Project/api_doc',
  apollo: store.abbreviateHome(store.directoryItem('apollo')?.path) || '~/Documents/Project/apollo_config',
  projectdoc: store.abbreviateHome(store.directoryItem('projectDoc')?.path) || '~/Documents/Project/project_doc'
}))

// 是否处于搜索态（搜索时分组与子目录强制全展开）
const hasQuery = computed(() => filterQuery.value.trim().length > 0)

// 搜索过滤：保留命中文件名/目录名的节点及其祖先链（目录名命中时整棵保留）
function filterTree(items, q) {
  const out = []
  for (const item of items) {
    const hit = item.label.toLowerCase().includes(q)
    if (item.isDir) {
      if (hit) {
        out.push(item)
      } else if (item.children) {
        const kids = filterTree(item.children, q)
        if (kids.length) out.push({ ...item, children: kids })
      }
    } else if (hit) {
      out.push(item)
    }
  }
  return out
}

// 展示用分组列表（搜索时替换为过滤后的树）
const displayGroups = computed(() => {
  const q = filterQuery.value.trim().toLowerCase()
  if (!q) return treeData.value
  return filterTree(treeData.value, q)
})

// 分组 → 组内扁平行（分组头单独渲染，这里只 flatten children；搜索态强制展开）
const groupRows = computed(() => {
  const map = {}
  const forceExpand = hasQuery.value
  function flatten(items, level, out) {
    for (const item of items) {
      const expanded = forceExpand || expandedDirs.value.has(item.id)
      out.push({ ...item, level, expanded })
      if (item.isDir && item.children && expanded) {
        flatten(item.children, level + 1, out)
      }
    }
  }
  for (const group of displayGroups.value) {
    const rows = []
    if (group.children) flatten(group.children, 0, rows)
    map[group.id] = rows
  }
  return map
})

// 分组展开态：搜索态恒展开
function isGroupExpanded(group) {
  return hasQuery.value || expandedDirs.value.has(group.id)
}

// 切换目录/分组展开
function toggleDir(item) {
  if (expandedDirs.value.has(item.id)) {
    expandedDirs.value.delete(item.id)
  } else {
    expandedDirs.value.add(item.id)
  }
  expandedDirs.value = new Set(expandedDirs.value)
}

// 展开全部（作用在展示树上的可见目录）
function expandAll() {
  function addAllDirs(items) {
    for (const item of items) {
      if (item.isDir) {
        expandedDirs.value.add(item.id)
        if (item.children) addAllDirs(item.children)
      }
    }
  }
  addAllDirs(displayGroups.value)
  expandedDirs.value = new Set(expandedDirs.value)
}

// 折叠全部（含搜索态解除）
function collapseAll() {
  expandedDirs.value.clear()
  filterQuery.value = ''
}

// 加载文档树：插件 docs.tree 返回白名单分组树，默认展开全部分组
async function loadDocuments() {
  loading.value = true

  try {
    // 先确保目录配置已加载：方案文档组根路径与分组提示都依赖它（失败降级为默认，不阻塞文档树）
    if (!store.directoriesLoaded) await store.loadDirectories().catch(() => {})
    const res = await store.loadDocs()
    // 撤销「全局配置」分组界面（2026-12-21 用户要求）：仅界面不展示，插件白名单与 store.docsGroups
    // 保持完整；项目文档分组（rootId==='project'）已移入首页项目概览卡下半区展示，不再重复显示
    const groups = res.groups.filter((g) => g.rootId !== 'project' && g.rootId !== 'global')

    // 「方案文档」组（根路径取目录配置 projectDoc 项，fileAPI 独立数据源；失败降级为无该组）
    // 插到「接口文档」组之后：两列网格中同处第一行水平对齐（接口文档左 / 方案文档右）
    const pdGroup = await loadProjectDocGroup()
    if (pdGroup) {
      const httpIndex = groups.findIndex((g) => g.rootId === 'httpfile')
      groups.splice(httpIndex >= 0 ? httpIndex + 1 : 0, 0, pdGroup)
    }
    treeData.value = groups

    // 真实统计：递归计数目录与文件
    let folders = 0
    let files = 0
    function count(items) {
      for (const item of items) {
        if (item.isDir) {
          folders++
          if (item.children) count(item.children)
        } else {
          files++
        }
      }
    }
    count(treeData.value)
    stats.value = { folders, files }

    // 默认展开全部顶层分组
    expandedDirs.value = new Set(treeData.value.map((g) => g.id))
  } catch (err) {
    console.error('加载文档树失败:', err)
    ElMessage.error('加载文档树失败: ' + (err?.message ?? err))
    treeData.value = []
    stats.value = { folders: 0, files: 0 }
  } finally {
    loading.value = false
  }
}

// 文件类型判断
function isMarkdown(filename) {
  return filename.endsWith('.md')
}

function isText(filename) {
  return /\.(txt|json|js|ts|vue|py|java|go|rs|cpp|c|h|sql|yaml|yml|xml|properties|sh|bash|zsh|http)$/.test(filename)
}

function isImage(filename) {
  return /\.(png|jpg|jpeg|gif|svg|webp|bmp|ico)$/.test(filename)
}

function getFileIconClass(filename) {
  if (isMarkdown(filename)) return 'md-icon'
  if (isText(filename)) return 'text-icon'
  if (isImage(filename)) return 'img-icon'
  return 'file-icon'
}

// 文件后缀标签：提取展示用后缀（无后缀返回空串不渲染）
function extOf(filename) {
  const m = filename.match(/\.([A-Za-z0-9]+)$/)
  return m ? m[1].toUpperCase() : ''
}

// 后缀标签配色（按常见类型分组着色）
function extClass(filename) {
  const lower = filename.toLowerCase()
  if (lower.endsWith('.http')) return 'ext-http'
  if (lower.endsWith('.md')) return 'ext-md'
  if (/\.(yml|yaml)$/.test(lower)) return 'ext-yml'
  if (lower.endsWith('.properties')) return 'ext-properties'
  if (lower.endsWith('.sql')) return 'ext-sql'
  if (lower.endsWith('.xml')) return 'ext-xml'
  if (lower.endsWith('.json')) return 'ext-json'
  if (/\.(py|ts|js|vue|sh)$/.test(lower)) return 'ext-code'
  return 'ext-other'
}

// 修改时间格式化（文件悬浮提示用）
function formatTime(ms) {
  if (!ms || ms <= 0) return ''
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}

// 打开文件：插件 docs.read 读白名单内真实文件（rootId + 根内相对路径定位）
// 方案文档组（projectdoc）不在 docs 白名单内，走 OpenCode server fileAPI 读内容
async function openFile(item) {
  previewVisible.value = true
  previewTitle.value = item.label
  previewPath.value = item.path
  previewRootId.value = item.rootId
  previewContent.value = ''
  previewIsMarkdown.value = isMarkdown(item.label)
  try {
    if (item.rootId === 'projectdoc') {
      // file.read 返回字节序数对象（{0:105,1:110,...}），转回 UTF-8 文本
      const res = await (await getOpencodeClient()).file.read({ path: item.path })
      const bytes = res?.data ?? res
      previewContent.value = new TextDecoder().decode(Uint8Array.from(Object.values(bytes)))
      return
    }
    const res = await store.readDoc(item.rootId, item.path)
    if (!res.exists) {
      previewContent.value = `> 文件不存在（可能已被移动或删除）：${item.path}`
      return
    }
    let text = res.text
    if (res.truncated) {
      text += `\n\n> 内容超过 256KB，已截断展示前 256KB。`
    }
    previewContent.value = text
  } catch (err) {
    console.error('读取文档失败:', err)
    previewContent.value = `> 读取失败：${err?.message ?? err}`
  }
}

// 在本机 VSCode 打开文件（文件行快捷按钮；白名单组走插件 docs.open 双门校验）
// 方案文档组（projectdoc）不在 docs.open 白名单内 → 走 VSCode 官方 vscode://file 协议
// （shell 侧实测协议 handler 在；浏览器首次点击会弹「允许打开 Visual Studio Code」授权框）
function openInVscode(item) {
  if (item.rootId === 'projectdoc') {
    window.location.href = 'vscode://file/' + encodeURI(item.path)
    ElMessage.success('已请求 VSCode 打开（若浏览器弹授权框请点允许）')
    return
  }
  openInVscodeWhitelisted(item)
}

async function openInVscodeWhitelisted(item) {
  try {
    const res = await store.openDoc(item.rootId, item.path)
    if (res.ok) {
      ElMessage.success('已在 VSCode 打开')
    } else {
      ElMessage.error(res.message || '打开失败')
    }
  } catch (err) {
    console.error('VSCode 打开失败:', err)
    ElMessage.error('打开失败: ' + (err?.message ?? err))
  }
}

// 预览对话框内跳转 VSCode 打开当前文件
function openPreviewInVscode() {
  openInVscode({ rootId: previewRootId.value, path: previewPath.value })
}

// 渲染预览内容：Markdown 走 marked；纯文本（如 .http）先转义再包 pre 保留换行
const renderedContent = computed(() => {
  if (!previewContent.value) return ''

  if (!previewIsMarkdown.value) {
    return `<pre class="raw-text">${escapeHtml(previewContent.value)}</pre>`
  }

  marked.setOptions({
    breaks: true,
    gfm: true
  })

  let html = marked(previewContent.value)

  // 给标题添加样式
  html = html.replace(/<h1>/g, '<h1 class="md-h1">')
  html = html.replace(/<h2>/g, '<h2 class="md-h2">')
  html = html.replace(/<h3>/g, '<h3 class="md-h3">')

  return html
})

// 转义 HTML 特殊字符（纯文本预览防注入）
function escapeHtml(text) {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

onMounted(() => {
  loadDocuments()
})
</script>

<style scoped>
.document-tree-card {
  height: 100%;
  display: flex;
  flex-direction: column;
  border-radius: 12px;
  overflow: hidden;
}

.document-tree-card :deep(.el-card__header) {
  padding: 0;
  border-bottom: 1px solid var(--am-border);
}

.document-tree-card :deep(.el-card__body) {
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
  gap: 10px;
  padding: 12px 16px;
  background: linear-gradient(135deg, var(--am-bg-soft) 0%, var(--am-bg-hover) 100%);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.header-icon {
  font-size: 18px;
  color: #3b82f6;
}

.header-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--am-text);
}

.stats-tag {
  font-size: 11px;
  font-weight: 500;
}

.header-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.search-input {
  width: 150px;
  margin-right: 4px;
}

.header-actions :deep(.el-button) {
  padding: 6px;
  height: 28px;
  width: 28px;
}

.tree-container {
  flex: 1;
  overflow: hidden;
  /* 原 max-height:450px 是三列窄卡时代的硬顶，导致卡片加高后滚动区不跟随、下方大片空白——已删 */
}

/* 两列网格：接口文档与方案文档并排水平对齐（2026-12-21 用户要求），其余分组顺次排后续行 */
.tree-content {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
  align-items: start;
  padding: 10px 10px 12px;
}

.tree-empty {
  grid-column: 1 / -1;
}

@media (max-width: 720px) {
  .tree-content {
    grid-template-columns: minmax(0, 1fr);
  }
}

/* ====== 分组卡片 ====== */
.doc-group {
  border: 1px solid var(--am-border);
  border-radius: 10px;
  min-width: 0;
  overflow: hidden;
  background: var(--am-bg-card);
  transition: box-shadow 0.2s ease, border-color 0.2s ease;
}

.doc-group:hover {
  border-color: #cbd5e1;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.06);
}

/* 分组 accent 色：data-root 区色点与组头左侧条 */
.doc-group[data-root='httpfile'] { --group-accent: #f59e0b; }
.doc-group[data-root='apollo']   { --group-accent: #14b8a6; }
.doc-group[data-root='projectdoc'] { --group-accent: #8b5cf6; }

.group-head {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  cursor: pointer;
  user-select: none;
  background: var(--am-bg-soft);
  border-left: 3px solid var(--group-accent, var(--am-text-muted));
  transition: background 0.2s ease;
}

.group-head:hover {
  background: var(--am-bg-hover);
}

.group-arrow {
  font-size: 12px;
  color: var(--am-text-muted);
  transition: transform 0.2s ease;
  flex-shrink: 0;
}

.group-arrow.expanded {
  transform: rotate(90deg);
  color: var(--group-accent, #3b82f6);
}

.group-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background: var(--group-accent, var(--am-text-muted));
  flex-shrink: 0;
}

.group-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--am-text);
  flex-shrink: 0;
}

.group-badge {
  font-size: 11px;
  font-weight: 600;
  color: var(--group-accent, var(--am-text-muted));
  background: var(--am-bg-card);
  border: 1px solid var(--am-border);
  padding: 1px 8px;
  border-radius: 10px;
  flex-shrink: 0;
}

.group-path {
  font-size: 11px;
  color: var(--am-text-muted);
  margin-left: auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.group-body {
  border-top: 1px solid var(--am-border-soft);
  padding: 4px 6px 6px;
}

.group-empty {
  padding: 10px 12px;
  font-size: 12px;
  color: var(--am-text-muted);
  text-align: center;
}

/* ====== 组内目录行 ====== */
.tree-dir {
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.15s ease;
  margin-bottom: 1px;
  user-select: none;
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
}

.tree-dir:hover {
  background: var(--am-bg-hover);
}

.dir-arrow {
  font-size: 11px;
  color: var(--am-text-muted);
  transition: transform 0.2s ease;
  flex-shrink: 0;
}

.dir-arrow.expanded {
  transform: rotate(90deg);
  color: #3b82f6;
}

.dir-icon {
  font-size: 14px;
  color: #f59e0b;
  flex-shrink: 0;
}

.dir-name {
  flex: 1;
  font-size: 12px;
  font-weight: 500;
  color: var(--am-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.dir-count {
  font-size: 10px;
  color: var(--am-text-muted);
  background: var(--am-bg-hover);
  padding: 1px 7px;
  border-radius: 9px;
  font-weight: 500;
  flex-shrink: 0;
}

/* ====== 组内文件行 ====== */
.tree-file {
  border-radius: 6px;
  cursor: pointer;
  transition: background 0.15s ease;
  margin-bottom: 1px;
  user-select: none;
  display: flex;
  align-items: center;
  gap: 7px;
  padding: 4px 8px;
}

.tree-file:hover {
  background: var(--am-bg-hover);
}

.tree-file:hover .file-action {
  opacity: 1;
}

.file-icon {
  font-size: 14px;
  flex-shrink: 0;
}

.file-icon.md-icon {
  color: #3b82f6;
}

.file-icon.text-icon {
  color: #10b981;
}

.file-icon.img-icon {
  color: #8b5cf6;
}

.file-icon.file-icon {
  color: var(--am-text-muted);
}

.file-name {
  /* 不放大只收缩：短名紧贴后缀徽章（原 flex:1 撑满整行导致名后大片空白），长名仍省略号截断 */
  flex: 0 1 auto;
  min-width: 0;
  font-size: 12px;
  color: var(--am-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 后缀标签：按类型着色的小徽章 */
.file-ext {
  font-size: 9px;
  font-weight: 700;
  letter-spacing: 0.3px;
  padding: 1px 5px;
  border-radius: 4px;
  flex-shrink: 0;
  font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
}

.file-ext.ext-http {
  color: #b45309;
  background: #fef3c7;
}

.file-ext.ext-md {
  color: #1d4ed8;
  background: #dbeafe;
}

.file-ext.ext-yml {
  color: #047857;
  background: #d1fae5;
}

.file-ext.ext-properties {
  color: #0f766e;
  background: #ccfbf1;
}

.file-ext.ext-sql {
  color: #6d28d9;
  background: #ede9fe;
}

.file-ext.ext-xml {
  color: #9a3412;
  background: #ffedd5;
}

.file-ext.ext-json {
  color: #a16207;
  background: #fef9c3;
}

.file-ext.ext-code {
  color: #4338ca;
  background: #e0e7ff;
}

.file-ext.ext-other {
  color: var(--am-text-muted);
  background: var(--am-bg-hover);
}

.file-action {
  font-size: 13px;
  color: #3b82f6;
  opacity: 0;
  transition: opacity 0.15s ease;
  flex-shrink: 0;
}

/* VSCode 打开按钮：与预览按钮区分色（VSCode 品牌蓝） */
.vscode-action {
  color: #0891b2;
}

.vscode-action:hover {
  color: #0e7490;
}

.preview-footer-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.empty-text {
  font-size: 12px;
  color: var(--am-text-muted);
}

/* ====== 预览弹窗 ====== */
.preview-dialog :deep(.el-dialog__header) {
  border-bottom: 1px solid var(--am-border);
  margin-right: 0;
  padding: 16px 20px;
}

.preview-dialog :deep(.el-dialog__title) {
  font-size: 15px;
  font-weight: 600;
  color: var(--am-text);
}

.preview-dialog :deep(.el-dialog__body) {
  padding: 16px 20px;
}

.preview-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.file-path {
  font-size: 12px;
  color: var(--am-text-muted);
  font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-content {
  font-size: 14px;
  line-height: 1.7;
  color: var(--am-text-secondary);
  word-break: break-word;
}

.preview-content .raw-text {
  background: var(--am-bg-soft);
  border: 1px solid var(--am-border);
  padding: 14px;
  border-radius: 8px;
  font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
  font-size: 13px;
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-all;
  margin: 0;
}

.preview-content :deep(.md-h1) {
  font-size: 20px;
  font-weight: 700;
  color: var(--am-text);
  margin: 20px 0 12px;
  padding-bottom: 8px;
  border-bottom: 2px solid var(--am-border);
}

.preview-content :deep(.md-h2) {
  font-size: 17px;
  font-weight: 600;
  color: var(--am-text);
  margin: 18px 0 10px;
}

.preview-content :deep(.md-h3) {
  font-size: 15px;
  font-weight: 600;
  color: var(--am-text-secondary);
  margin: 14px 0 8px;
}

.preview-content :deep(p) {
  margin: 8px 0;
}

.preview-content :deep(ul),
.preview-content :deep(ol) {
  padding-left: 22px;
  margin: 8px 0;
}

.preview-content :deep(li) {
  margin: 6px 0;
}

.preview-content :deep(code) {
  background: var(--am-bg-hover);
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 13px;
  font-family: 'Monaco', 'Menlo', 'Consolas', monospace;
  color: #e11d48;
}

.preview-content :deep(pre) {
  background: #1e293b;
  color: #e2e8f0;
  padding: 16px;
  border-radius: 8px;
  overflow-x: auto;
  margin: 16px 0;
}

.preview-content :deep(pre code) {
  background: transparent;
  padding: 0;
  color: inherit;
}

.preview-content :deep(blockquote) {
  border-left: 4px solid #3b82f6;
  padding: 12px 16px;
  margin: 16px 0;
  background: #eff6ff;
  border-radius: 0 8px 8px 0;
  color: #1e40af;
}

.preview-content :deep(table) {
  width: 100%;
  border-collapse: collapse;
  margin: 16px 0;
  border-radius: 8px;
  overflow: hidden;
}

.preview-content :deep(th),
.preview-content :deep(td) {
  border: 1px solid var(--am-border);
  padding: 10px 14px;
  text-align: left;
}

.preview-content :deep(th) {
  background: var(--am-bg-soft);
  font-weight: 600;
  color: var(--am-text-secondary);
}

.preview-content :deep(tr:nth-child(even)) {
  background: #fafbfc;
}

.preview-content :deep(hr) {
  border: none;
  border-top: 1px solid var(--am-border);
  margin: 24px 0;
}

.preview-content :deep(a) {
  color: #3b82f6;
  text-decoration: none;
}

.preview-content :deep(a:hover) {
  text-decoration: underline;
}

.preview-content :deep(strong) {
  color: var(--am-text);
  font-weight: 600;
}

/* 夜间模式：后缀徽章彩色浅底转半透明同色底，深色文字转同色系浅色
   （html.dark 由 src/utils/theme.js 驱动；.ext-other 已走 --am-* 变量无需覆盖） */
html.dark .file-ext.ext-http {
  color: #fcd34d;
  background: rgba(245, 158, 11, 0.16);
}

html.dark .file-ext.ext-md {
  color: #93c5fd;
  background: rgba(59, 130, 246, 0.16);
}

html.dark .file-ext.ext-yml {
  color: #86efac;
  background: rgba(34, 197, 94, 0.16);
}

html.dark .file-ext.ext-properties {
  color: #5eead4;
  background: rgba(20, 184, 166, 0.16);
}

html.dark .file-ext.ext-sql {
  color: #c4b5fd;
  background: rgba(139, 92, 246, 0.16);
}

html.dark .file-ext.ext-xml {
  color: #fcd34d;
  background: rgba(245, 158, 11, 0.16);
}

html.dark .file-ext.ext-json {
  color: #fcd34d;
  background: rgba(245, 158, 11, 0.16);
}

html.dark .file-ext.ext-code {
  color: #c4b5fd;
  background: rgba(139, 92, 246, 0.16);
}
</style>
