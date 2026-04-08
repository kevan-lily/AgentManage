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
    
    <!-- 搜索栏 -->
    <div class="search-bar">
      <el-input
        v-model="searchQuery"
        placeholder="搜索文档..."
        size="small"
        clearable
        :prefix-icon="Search"
      />
    </div>
    
    <div class="tree-container" v-loading="loading">
      <el-scrollbar height="100%">
        <div class="tree-content">
          <template v-for="item in filteredFlatTree" :key="item.id">
            <!-- 目录 -->
            <div 
              v-if="item.isDir" 
              class="tree-dir"
              :class="{ 'is-today': item.isToday, 'is-match': item.isMatch }"
              :style="{ paddingLeft: item.level * 16 + 8 + 'px' }"
              @click="toggleDir(item)"
            >
              <div class="dir-content">
                <el-icon class="dir-arrow" :class="{ expanded: item.expanded }">
                  <ArrowRight />
                </el-icon>
                <el-icon class="dir-icon" :class="{ 'today-icon': item.isToday }">
                  <FolderOpened v-if="item.expanded" />
                  <Folder v-else />
                </el-icon>
                <span class="dir-name" :class="{ 'today-text': item.isToday }">
                  {{ item.label }}
                  <span v-if="item.isToday" class="today-badge">今天</span>
                </span>
                <span class="dir-count" v-if="item.fileCount">{{ item.fileCount }}</span>
              </div>
            </div>
            <!-- 文件 -->
            <div 
              v-if="!item.isDir && item.parentExpanded"
              class="tree-file"
              :class="{ 'is-match': item.isMatch }"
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
                <span class="file-name" :title="item.label">{{ item.label }}</span>
                <el-icon class="file-action"><View /></el-icon>
              </div>
            </div>
          </template>
          
          <el-empty 
            v-if="filteredFlatTree.length === 0 && !loading" 
            description="暂无文档" 
            :image-size="60"
          >
            <template #description>
              <span class="empty-text">暂无文档</span>
            </template>
          </el-empty>
          
          <div v-if="searchQuery && filteredFlatTree.length === 0 && !loading" class="no-search-result">
            <el-icon><Search /></el-icon>
            <span>未找到匹配的文档</span>
          </div>
        </div>
      </el-scrollbar>
    </div>
    
    <!-- 底部工具栏 -->
    <div class="toolbar-footer">
      <el-tooltip content="今日目录" placement="top">
        <el-button text size="small" @click="scrollToToday">
          <el-icon><Calendar /></el-icon>
          <span>今天</span>
        </el-button>
      </el-tooltip>
      <el-tooltip content="打开工作目录" placement="top">
        <el-button text size="small" @click="openWorkDir">
          <el-icon><FolderOpened /></el-icon>
          <span>打开目录</span>
        </el-button>
      </el-tooltip>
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
import { ref, computed, onMounted, nextTick } from 'vue'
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
  Search,
  Calendar,
  ArrowDown,
  ArrowUp
} from '@element-plus/icons-vue'
import { marked } from 'marked'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage } from 'element-plus'

const store = useOpenClawStore()

const loading = ref(false)
const treeData = ref([])
const expandedDirs = ref(new Set())
const previewVisible = ref(false)
const previewTitle = ref('')
const previewPath = ref('')
const previewContent = ref('')
const searchQuery = ref('')

const stats = ref({
  folders: 0,
  files: 0
})

// 获取今天的日期字符串
const todayStr = computed(() => {
  return new Date().toISOString().split('T')[0]
})

// 扁平化树结构（带搜索过滤）
const flatTree = computed(() => {
  const result = []
  
  function flatten(items, level = 0, parentExpanded = true, parentMatch = false) {
    for (const item of items) {
      const isExpanded = expandedDirs.value.has(item.id)
      const isToday = item.isDir && item.label === todayStr.value
      const isMatch = parentMatch || (searchQuery.value && item.label.toLowerCase().includes(searchQuery.value.toLowerCase()))
      
      result.push({
        ...item,
        level,
        expanded: isExpanded,
        parentExpanded,
        isToday,
        isMatch: isMatch && searchQuery.value
      })
      
      if (item.isDir && item.children && isExpanded) {
        flatten(item.children, level + 1, true, isMatch)
      }
    }
  }
  
  flatten(treeData.value)
  return result
})

// 过滤后的树（搜索时显示所有匹配项）
const filteredFlatTree = computed(() => {
  if (!searchQuery.value) {
    return flatTree.value
  }
  
  // 搜索时显示所有匹配项及其父级
  return flatTree.value.filter(item => {
    const matches = item.label.toLowerCase().includes(searchQuery.value.toLowerCase())
    const hasVisibleChildren = item.isDir && item.children?.some(child => 
      child.label.toLowerCase().includes(searchQuery.value.toLowerCase())
    )
    return matches || hasVisibleChildren || item.parentExpanded
  })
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

// 滚动到今天
function scrollToToday() {
  // 展开今天
  expandedDirs.value.add(todayStr.value)
  expandedDirs.value = new Set(expandedDirs.value)
  
  nextTick(() => {
    const todayEl = document.querySelector('.is-today')
    if (todayEl) {
      todayEl.scrollIntoView({ behavior: 'smooth', block: 'center' })
      todayEl.classList.add('highlight-pulse')
      setTimeout(() => todayEl.classList.remove('highlight-pulse'), 2000)
    } else {
      ElMessage.info('未找到今日目录')
    }
  })
}

// 打开工作目录
async function openWorkDir() {
  try {
    await store.openWorkDir()
  } catch (err) {
    ElMessage.warning('无法打开工作目录')
  }
}

// 加载文档
async function loadDocuments() {
  loading.value = true
  
  try {
    // 读取实际目录（如果有配置）
    let docs = null
    if (store.loaded) {
      try {
        docs = await store.loadWorkDocs()
      } catch (e) {
        console.warn('无法加载实际工作文档:', e)
      }
    }
    
    if (docs && Object.keys(docs).length > 0) {
      const result = buildTreeFromDocs(docs)
      treeData.value = result.tree
      stats.value = result.stats
    } else {
      // 使用静态数据
      const result = generateStaticData()
      treeData.value = result.tree
      stats.value = result.stats
    }
    
    // 默认只展开当天目录
    expandedDirs.value.clear()
    const today = todayStr.value
    expandedDirs.value.add(today)
    
    // 高亮今天的目录
    nextTick(() => {
      const todayEl = document.querySelector('.is-today')
      if (todayEl) {
        todayEl.classList.add('highlight-pulse')
        setTimeout(() => todayEl.classList.remove('highlight-pulse'), 2000)
      }
    })
  } catch (err) {
    console.error('加载文档失败:', err)
  } finally {
    loading.value = false
  }
}

// 从 docs 构建树
function buildTreeFromDocs(docs) {
  const tree = []
  const dirMap = new Map()
  let totalFiles = 0
  let totalDirs = 0
  
  // 按路径组织
  Object.keys(docs).sort().reverse().forEach(path => {
    const parts = path.split('/')
    totalFiles++
    
    // 根文件
    if (parts.length === 1) {
      tree.push({
        id: path,
        label: parts[0],
        isDir: false,
        path
      })
      return
    }
    
    // 目录文件
    const dirName = parts[0]
    
    if (!dirMap.has(dirName)) {
      dirMap.set(dirName, [])
      totalDirs++
    }
    
    dirMap.get(dirName).push({
      id: path,
      label: parts.slice(1).join('/'),
      isDir: false,
      path
    })
  })
  
  // 构建目录树
  dirMap.forEach((files, dirName) => {
    tree.push({
      id: dirName,
      label: dirName,
      isDir: true,
      fileCount: files.length,
      children: files
    })
  })
  
  // 排序：目录在前，按名称倒序
  tree.sort((a, b) => {
    if (a.isDir !== b.isDir) return a.isDir ? -1 : 1
    return b.label.localeCompare(a.label)
  })
  
  return { tree, stats: { folders: totalDirs, files: totalFiles } }
}

// 生成静态数据（基于实际目录结构）
function generateStaticData() {
  const tree = []
  let totalFiles = 0
  
  // 根文件
  tree.push({
    id: 'Agent 记忆.md',
    label: 'Agent 记忆.md',
    isDir: false,
    path: 'Agent 记忆.md'
  })
  totalFiles++
  
  // 日期目录
  const dateDirs = [
    { name: '2026-04-08', files: ['工作日报.md', '系统优化方案.md'] },
    { name: '2026-04-02', files: ['系统增强功能测试报告.md'] },
    { name: '2026-04-01', files: [
      'claw-code提示词与运行机制详解.md',
      'claw-code项目分析报告.md',
      'AgentManageUI开发完成报告.md',
      'OpenClaw系统增强报告.md',
      '仪表盘重新设计方案.md',
      '工作日报.md'
    ]},
    { name: '2026-03-31', files: [
      '2026-03-31工作日报.md',
      '法币熔断评估-新增最大单笔异常金额统计方案.md',
      '虚拟币充币流水对账逻辑.md',
      'VA充币流水二次补偿匹配优化方案.md'
    ]},
    { name: '2026-03-30', files: ['工作日报.md'] },
    { name: '2026-03-27', files: ['工作日报.md'] },
    { name: '2026-03-26', files: ['工作日报.md'] },
    { name: '2026-03-25', files: ['工作日报.md'] },
    { name: '2026-03-24', files: ['工作日报-2026-03-24.md', '流水对账目录整理说明.md', 'OpenClaw命令参考手册.md'] },
    { name: '2026-03-23', files: ['工作日报-2026-03-23.md'] },
    { name: '2026-03-22', files: ['工作日报-2026-03-22.md', '任务报告_2026-03-22.md'] },
    { name: '2026-03-20', files: ['工作日报-2026-03-20.md'] },
    { name: '2026-03-18', files: ['工作日报-2026-03-18.md'] },
    { name: '2026-03-17', files: ['工作日报.md'] },
    { name: '2026-03-16', files: ['法币流水对账实现方案.md', '法币流水对账业务文档.md'] },
    { name: '2026-03-13', files: ['法币熔断历史接口文档.md', '工作日报.md'] },
    { name: '2026-03-11', files: [
      'rc-fuse-法币流水对账业务文档.md',
      '法币熔断处理技术方案.md',
      '工作日报.md',
      'rc-fuse-法币与币币熔断业务对比.md',
      '法币流水对账V2技术方案.md',
      '法币异常流水表设计.md',
      'rc-fuse-币币熔断对账业务文档.md'
    ]},
    { name: '2026-03-10', files: ['工作日报.md'] },
    { name: '2026-03-09', files: [
      'rc-fuse-法币模块改造方案.md',
      'rc-fuse-流水对账业务文档.md',
      'Openclaw-模型使用指南.md'
    ]}
  ]
  
  dateDirs.forEach(dir => {
    const children = dir.files.map(f => ({
      id: `${dir.name}/${f}`,
      label: f,
      isDir: false,
      path: `${dir.name}/${f}`
    }))
    
    totalFiles += dir.files.length
    
    tree.push({
      id: dir.name,
      label: dir.name,
      isDir: true,
      fileCount: dir.files.length,
      children
    })
  })
  
  return { tree, stats: { folders: dateDirs.length, files: totalFiles } }
}

// 文件类型判断
function isMarkdown(filename) {
  return filename.endsWith('.md')
}

function isText(filename) {
  return /\.(txt|json|js|ts|vue|py|java|go|rs|cpp|c|h|sql|yaml|yml|xml|sh|bash|zsh)$/.test(filename)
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

// 打开文件
async function openFile(item) {
  previewVisible.value = true
  previewTitle.value = item.label
  previewPath.value = item.path
  previewContent.value = '加载中...'
  
  try {
    const content = await store.readWorkDocFile(item.path)
    if (content) {
      previewContent.value = content
    } else {
      previewContent.value = `# ${item.label}\n\n无法读取文件内容。\n\n请确保已正确加载配置目录。`
    }
  } catch (err) {
    previewContent.value = `# ${item.label}\n\n读取失败: ${err.message}`
  }
}

// 渲染 Markdown
const renderedContent = computed(() => {
  if (!previewContent.value) return ''
  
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

/* 搜索栏 */
.search-bar {
  padding: 10px 12px;
  border-bottom: 1px solid #f1f5f9;
  background: #fafbfc;
}

.search-bar :deep(.el-input__wrapper) {
  border-radius: 8px;
  box-shadow: 0 1px 2px rgba(0,0,0,0.05);
}

.tree-container {
  flex: 1;
  overflow: hidden;
  max-height: 300px;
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

.tree-dir.is-today {
  background: linear-gradient(90deg, #eff6ff 0%, #f0f9ff 100%);
  border: 1px solid #bfdbfe;
}

.tree-dir.is-today:hover {
  background: linear-gradient(90deg, #dbeafe 0%, #e0f2fe 100%);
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

.dir-icon.today-icon {
  color: #3b82f6;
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

.dir-name.today-text {
  color: #1e40af;
  font-weight: 600;
}

.today-badge {
  font-size: 10px;
  color: #3b82f6;
  background: #dbeafe;
  padding: 2px 6px;
  border-radius: 10px;
  font-weight: 600;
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

/* 底部工具栏 */
.toolbar-footer {
  display: flex;
  justify-content: space-between;
  padding: 10px 12px;
  border-top: 1px solid #f1f5f9;
  background: #fafbfc;
}

.toolbar-footer :deep(.el-button) {
  color: #64748b;
  font-size: 12px;
  padding: 5px 10px;
}

.toolbar-footer :deep(.el-button:hover) {
  color: #3b82f6;
  background: #eff6ff;
}

.toolbar-footer :deep(.el-icon) {
  margin-right: 4px;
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

/* 高亮动画 */
@keyframes pulse {
  0%, 100% { 
    box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.4);
    background: linear-gradient(90deg, #eff6ff 0%, #f0f9ff 100%);
  }
  50% { 
    box-shadow: 0 0 0 6px rgba(59, 130, 246, 0);
    background: linear-gradient(90deg, #dbeafe 0%, #e0f2fe 100%);
  }
}

.highlight-pulse {
  animation: pulse 1s ease-in-out 2;
}

/* 预览弹窗 */
.preview-dialog :deep(.el-dialog) {
  border-radius: 12px;
  overflow: hidden;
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
