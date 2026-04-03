<template>
  <el-card class="document-tree-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">📁</span>
        <span class="header-title">工作文档</span>
        <el-button text size="small" @click="loadDocuments" :loading="loading">
          <el-icon><Refresh /></el-icon>
        </el-button>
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
              :style="{ paddingLeft: item.level * 12 + 'px' }"
              @click="toggleDir(item)"
            >
              <span class="dir-arrow" :class="{ expanded: item.expanded }">▶</span>
              <span class="dir-icon">{{ item.expanded ? '📂' : '📁' }}</span>
              <span class="dir-name">{{ item.label }}</span>
              <span class="dir-count" v-if="item.fileCount">{{ item.fileCount }}</span>
            </div>
            <!-- 文件 -->
            <div 
              v-if="!item.isDir && item.parentExpanded"
              class="tree-file"
              :style="{ paddingLeft: item.level * 12 + 20 + 'px' }"
              @click="openFile(item)"
            >
              <span class="file-icon">📄</span>
              <span class="file-name">{{ item.label }}</span>
            </div>
          </template>
          
          <el-empty v-if="flatTree.length === 0 && !loading" description="暂无文档" :image-size="50" />
        </div>
      </el-scrollbar>
    </div>
    
    <!-- 统计 -->
    <div class="stats-footer">
      <span class="stat">📂 {{ stats.folders }} 个目录</span>
      <span class="stat">📄 {{ stats.files }} 个文件</span>
    </div>
    
    <!-- 预览弹窗 -->
    <el-dialog
      v-model="previewVisible"
      :title="previewTitle"
      width="70%"
      top="5vh"
      destroy-on-close
      class="preview-dialog"
    >
      <el-scrollbar max-height="65vh">
        <div class="preview-content" v-html="renderedContent"></div>
      </el-scrollbar>
    </el-dialog>
  </el-card>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { Refresh } from '@element-plus/icons-vue'
import { marked } from 'marked'
import { useOpenClawStore } from '../../stores/openclaw'

const store = useOpenClawStore()

const loading = ref(false)
const treeData = ref([])
const expandedDirs = ref(new Set())
const previewVisible = ref(false)
const previewTitle = ref('')
const previewContent = ref('')

const stats = ref({
  folders: 0,
  files: 0
})

// 扁平化树结构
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

// 加载文档
async function loadDocuments() {
  loading.value = true
  
  try {
    // 读取实际目录
    const docs = await store.loadWorkDocs()
    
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
    
    // 默认展开最近两天
    const today = new Date().toISOString().split('T')[0]
    const yesterday = new Date(Date.now() - 86400000).toISOString().split('T')[0]
    expandedDirs.value.add(today)
    expandedDirs.value.add(yesterday)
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

// 打开文件
async function openFile(item) {
  previewVisible.value = true
  previewTitle.value = item.label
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
  gap: 8px;
  padding: 14px 16px;
  border-bottom: 1px solid #f3f4f6;
}

.header-icon {
  font-size: 16px;
}

.header-title {
  font-size: 15px;
  font-weight: 600;
  color: #1f2937;
  flex: 1;
}

.tree-container {
  flex: 1;
  overflow: hidden;
  padding: 8px 0;
  max-height: 350px;
}

.tree-content {
  padding: 0 8px;
}

.tree-dir {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 6px 10px;
  border-radius: 6px;
  cursor: pointer;
  transition: all 0.2s;
  margin-bottom: 1px;
}

.tree-dir:hover {
  background: #f3f4f6;
}

.dir-arrow {
  font-size: 8px;
  color: #9ca3af;
  transition: transform 0.2s;
  width: 10px;
}

.dir-arrow.expanded {
  transform: rotate(90deg);
}

.dir-icon {
  font-size: 13px;
}

.dir-name {
  flex: 1;
  font-size: 12px;
  font-weight: 500;
  color: #374151;
}

.dir-count {
  font-size: 10px;
  color: #9ca3af;
  background: #f3f4f6;
  padding: 1px 5px;
  border-radius: 8px;
}

.tree-file {
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 4px;
  cursor: pointer;
  transition: all 0.2s;
  margin-bottom: 1px;
}

.tree-file:hover {
  background: #eff6ff;
}

.file-icon {
  font-size: 12px;
}

.file-name {
  flex: 1;
  font-size: 11px;
  color: #6b7280;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.stats-footer {
  display: flex;
  justify-content: center;
  gap: 20px;
  padding: 10px 16px;
  border-top: 1px solid #f3f4f6;
  background: #fafafa;
}

.stat {
  font-size: 11px;
  color: #9ca3af;
}

/* 预览弹窗 */
:deep(.preview-dialog) {
  border-radius: 12px;
}

:deep(.preview-dialog .el-dialog__header) {
  border-bottom: 1px solid #f3f4f6;
  padding: 14px 20px;
  margin: 0;
}

:deep(.preview-dialog .el-dialog__title) {
  font-weight: 600;
  font-size: 15px;
}

:deep(.preview-dialog .el-dialog__body) {
  padding: 0;
}

.preview-content {
  padding: 24px;
  font-size: 14px;
  line-height: 1.8;
  color: #1f2937;
}

.preview-content :deep(.md-h1) {
  font-size: 24px;
  margin: 0 0 16px 0;
  padding-bottom: 12px;
  border-bottom: 2px solid #e5e7eb;
  color: #1f2937;
}

.preview-content :deep(.md-h2) {
  font-size: 18px;
  margin: 24px 0 12px 0;
  color: #3b82f6;
  padding-left: 12px;
  border-left: 4px solid #3b82f6;
}

.preview-content :deep(.md-h3) {
  font-size: 16px;
  margin: 20px 0 10px 0;
}

.preview-content :deep(ul), .preview-content :deep(ol) {
  padding-left: 24px;
  margin: 12px 0;
}

.preview-content :deep(li) {
  margin: 4px 0;
}

.preview-content :deep(code) {
  background: #f3f4f6;
  padding: 2px 6px;
  border-radius: 4px;
  font-size: 13px;
  font-family: 'Monaco', 'Menlo', monospace;
}

.preview-content :deep(pre) {
  background: #1f2937;
  color: #e5e7eb;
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
}

.preview-content :deep(th), .preview-content :deep(td) {
  border: 1px solid #e5e7eb;
  padding: 8px 12px;
  text-align: left;
}

.preview-content :deep(th) {
  background: #f9fafb;
  font-weight: 600;
}

.preview-content :deep(hr) {
  border: none;
  border-top: 1px solid #e5e7eb;
  margin: 24px 0;
}
</style>
