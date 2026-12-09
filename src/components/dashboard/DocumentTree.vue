<template>
  <el-card class="document-tree-card">
    <template #header>
      <div class="card-header">
        <div class="header-left">
          <el-icon class="header-icon"><FolderOpened /></el-icon>
          <span class="header-title">工作文档</span>
          <el-tag size="small" type="info" class="stats-tag">
            {{ stats.folders }} 目录 / {{ stats.files }} 文件
          </el-tag>
        </div>
        <div class="header-actions">
          <el-tooltip content="展开全部" placement="top">
            <el-button text size="small" @click="expandAll">
              <el-icon><ArrowDown /></el-icon>
            </el-button>
          </el-tooltip>
          <el-tooltip content="折叠全部" placement="top">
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
          <template v-for="item in flatTree" :key="item.id">
            <!-- 目录 -->
            <div 
              v-if="item.isDir" 
              class="tree-dir"
              :style="{ paddingLeft: item.level * 16 + 8 + 'px' }"
              @click="toggleDir(item)"
            >
              <div class="dir-content">
                <el-icon class="dir-arrow" :class="{ expanded: item.expanded }">
                  <ArrowRight />
                </el-icon>
                <el-icon class="dir-icon">
                  <FolderOpened v-if="item.expanded" />
                  <Folder v-else />
                </el-icon>
                <span class="dir-name" :title="item.rootId ? rootTitleMap[item.rootId] : ''">
                  {{ item.label }}
                </span>
                <span class="dir-count" v-if="item.fileCount">{{ item.fileCount }}</span>
              </div>
            </div>
            <!-- 文件 -->
            <div 
              v-if="!item.isDir && item.parentExpanded"
              class="tree-file"
              :style="{ paddingLeft: item.level * 16 + 28 + 'px' }"
              @click="openFile(item)"
            >
              <div class="file-content">
                <el-icon class="file-icon" :class="getFileIconClass(item.label)">
                  <Document v-if="isMarkdown(item.label)" />
                  <DocumentCopy v-else-if="isText(item.label)" />
                  <Picture v-else-if="isImage(item.label)" />
                  <Files v-else />
                </el-icon>
                <span class="file-name" :title="item.mtime ? `${item.label}（${formatTime(item.mtime)}）` : item.label">{{ item.label }}</span>
                <el-icon class="file-action"><View /></el-icon>
              </div>
            </div>
          </template>
          
          <el-empty 
            v-if="flatTree.length === 0 && !loading" 
            description="暂无文档" 
            :image-size="60"
          >
            <template #description>
              <span class="empty-text">白名单目录内暂无文档</span>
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
          <el-button @click="previewVisible = false">关闭</el-button>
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
  ArrowUp
} from '@element-plus/icons-vue'
import { marked } from 'marked'
import { ElMessage } from 'element-plus'
import { useOpenCodeStore } from '../../stores/opencode.js'

// 数据源：插件 docs.tree / docs.read（白名单根：全局配置 ~/.config/opencode、
// 接口文档 ~/Desktop/HttpFile、项目文档 ~/Desktop/WorkStation/AgentManangeUI）。
// 旧版内置演示数据已退役；符号链接不跟随，白名单外文件不展示
const store = useOpenCodeStore()

const loading = ref(false)
const treeData = ref([])
const expandedDirs = ref(new Set())
const previewVisible = ref(false)
const previewTitle = ref('')
const previewPath = ref('')
const previewContent = ref('')
// 非 Markdown 文件按纯文本预览（接口 .http 文件需保留换行，不走 Markdown 渲染）
const previewIsMarkdown = ref(true)

const stats = ref({
  folders: 0,
  files: 0
})

// 分组根 id 的中文标题（顶层分组节点的悬浮提示）
const rootTitleMap = {
  global: '全局配置 ~/.config/opencode',
  httpfile: '接口文档 ~/Desktop/HttpFile',
  project: '项目文档 ~/Desktop/WorkStation/AgentManangeUI'
}

// 扁平化树结构（目录在前、展开才下钻，与树形交互逻辑解耦）
const flatTree = computed(() => {
  const result = []
  
  function flatten(items, level = 0, parentExpanded = true) {
    for (const item of items) {
      const isExpanded = expandedDirs.value.has(item.id)
      
      result.push({
        ...item,
        level,
        expanded: isExpanded,
        parentExpanded
      })
      
      if (item.isDir && item.children && isExpanded) {
        flatten(item.children, level + 1, true)
      }
    }
  }
  
  flatten(treeData.value)
  return result
})

// 切换目录展开
function toggleDir(item) {
  if (expandedDirs.value.has(item.id)) {
    expandedDirs.value.delete(item.id)
  } else {
    expandedDirs.value.add(item.id)
  }
  expandedDirs.value = new Set(expandedDirs.value)
}

// 展开全部
function expandAll() {
  function addAllDirs(items) {
    for (const item of items) {
      if (item.isDir) {
        expandedDirs.value.add(item.id)
        if (item.children) {
          addAllDirs(item.children)
        }
      }
    }
  }
  addAllDirs(treeData.value)
  expandedDirs.value = new Set(expandedDirs.value)
}

// 折叠全部
function collapseAll() {
  expandedDirs.value.clear()
}

// 加载文档树：插件 docs.tree 返回白名单分组树，默认展开全部顶层分组
async function loadDocuments() {
  loading.value = true

  try {
    const res = await store.loadDocs()
    treeData.value = res.groups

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

    // 默认只展开顶层分组（目录多了逐层展开反而难找）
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
  return /\.(txt|json|js|ts|vue|py|java|go|rs|cpp|c|h|sql|yaml|yml|xml|sh|bash|zsh|http)$/.test(filename)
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

// 修改时间格式化（文件悬浮提示用）
function formatTime(ms) {
  if (!ms || ms <= 0) return ''
  return new Date(ms).toLocaleString('zh-CN', { hour12: false })
}

// 打开文件：插件 docs.read 读白名单内真实文件（rootId + 根内相对路径定位）
async function openFile(item) {
  previewVisible.value = true
  previewTitle.value = item.label
  previewPath.value = item.path
  previewContent.value = ''
  previewIsMarkdown.value = isMarkdown(item.label)
  try {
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
  border-bottom: 1px solid #e5e7eb;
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
  padding: 12px 16px;
  background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 10px;
}

.header-icon {
  font-size: 18px;
  color: #3b82f6;
}

.header-title {
  font-size: 15px;
  font-weight: 600;
  color: #1e293b;
}

.stats-tag {
  font-size: 11px;
  font-weight: 500;
}

.header-actions {
  display: flex;
  gap: 4px;
}

.header-actions :deep(.el-button) {
  padding: 6px;
  height: 28px;
  width: 28px;
}

.tree-container {
  flex: 1;
  overflow: hidden;
  max-height: 450px;
}

.tree-content {
  padding: 6px 8px;
}

/* 目录样式 */
.tree-dir {
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s ease;
  margin-bottom: 2px;
  user-select: none;
}

.tree-dir:hover {
  background: #f1f5f9;
}

.tree-dir.is-match {
  background: #fef3c7;
}

.dir-content {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
}

.dir-arrow {
  font-size: 12px;
  color: #94a3b8;
  transition: transform 0.2s ease;
  flex-shrink: 0;
}

.dir-arrow.expanded {
  transform: rotate(90deg);
  color: #3b82f6;
}

.dir-icon {
  font-size: 16px;
  color: #f59e0b;
  flex-shrink: 0;
}

.dir-name {
  flex: 1;
  font-size: 13px;
  font-weight: 500;
  color: #334155;
  display: flex;
  align-items: center;
  gap: 6px;
}

.dir-count {
  font-size: 11px;
  color: #64748b;
  background: #f1f5f9;
  padding: 2px 8px;
  border-radius: 10px;
  font-weight: 500;
}

/* 文件样式 */
.tree-file {
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.2s ease;
  margin-bottom: 1px;
  user-select: none;
}

.tree-file:hover {
  background: #f0f9ff;
}

.tree-file:hover .file-action {
  opacity: 1;
}

.tree-file.is-match {
  background: #fef3c7;
}

.file-content {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
}

.file-icon {
  font-size: 15px;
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
  color: #64748b;
}

.file-name {
  flex: 1;
  font-size: 12px;
  color: #475569;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.file-action {
  font-size: 14px;
  color: #3b82f6;
  opacity: 0;
  transition: opacity 0.2s;
}

/* 空状态 */
.empty-text {
  color: #94a3b8;
  font-size: 13px;
}

.no-search-result {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 40px 20px;
  color: #94a3b8;
  font-size: 13px;
  gap: 8px;
}

.no-search-result .el-icon {
  font-size: 24px;
}

/* 预览弹窗 */
.preview-dialog :deep(.el-dialog) {
  border-radius: 12px;
  overflow: hidden;
}

/* 纯文本预览（.http 等非 Markdown 文件）：等宽字体保留换行 */
.preview-content :deep(pre.raw-text) {
  font-family: var(--el-font-family, monospace);
  font-size: 13px;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-all;
  margin: 0;
}

.preview-dialog :deep(.el-dialog__header) {
  border-bottom: 1px solid #e5e7eb;
  padding: 16px 20px;
  margin: 0;
  background: linear-gradient(135deg, #f8fafc 0%, #f1f5f9 100%);
}

.preview-dialog :deep(.el-dialog__title) {
  font-weight: 600;
  font-size: 15px;
  color: #1e293b;
}

.preview-dialog :deep(.el-dialog__body) {
  padding: 0;
}

.preview-dialog :deep(.el-dialog__footer) {
  border-top: 1px solid #e5e7eb;
  padding: 12px 20px;
  background: #fafbfc;
}

.preview-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.file-path {
  font-size: 12px;
  color: #94a3b8;
}

.preview-content {
  padding: 24px;
  font-size: 14px;
  line-height: 1.8;
  color: #1e293b;
}

.preview-content :deep(.md-h1) {
  font-size: 26px;
  margin: 0 0 20px 0;
  padding-bottom: 12px;
  border-bottom: 2px solid #e2e8f0;
  color: #0f172a;
  font-weight: 700;
}

.preview-content :deep(.md-h2) {
  font-size: 20px;
  margin: 28px 0 14px 0;
  color: #3b82f6;
  padding-left: 12px;
  border-left: 4px solid #3b82f6;
  font-weight: 600;
}

.preview-content :deep(.md-h3) {
  font-size: 16px;
  margin: 20px 0 10px 0;
  color: #475569;
  font-weight: 600;
}

.preview-content :deep(p) {
  margin: 12px 0;
}

.preview-content :deep(ul), .preview-content :deep(ol) {
  padding-left: 24px;
  margin: 12px 0;
}

.preview-content :deep(li) {
  margin: 6px 0;
}

.preview-content :deep(code) {
  background: #f1f5f9;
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

.preview-content :deep(th), .preview-content :deep(td) {
  border: 1px solid #e2e8f0;
  padding: 10px 14px;
  text-align: left;
}

.preview-content :deep(th) {
  background: #f8fafc;
  font-weight: 600;
  color: #475569;
}

.preview-content :deep(tr:nth-child(even)) {
  background: #fafbfc;
}

.preview-content :deep(hr) {
  border: none;
  border-top: 1px solid #e2e8f0;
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
  color: #0f172a;
  font-weight: 600;
}
</style>
