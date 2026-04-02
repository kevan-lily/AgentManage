<template>
  <el-card class="quick-actions-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">⚡</span>
        <span class="header-title">快捷操作</span>
        <el-button text size="small" @click="showSearchDialog">
          <el-icon><Search /></el-icon>
          搜索
        </el-button>
      </div>
    </template>
    
    <!-- 快速搜索 -->
    <div class="search-box">
      <el-input
        v-model="searchQuery"
        placeholder="快速搜索文档、记忆..."
        @keyup.enter="handleSearch"
        clearable
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
    </div>
    
    <!-- 最近访问 -->
    <div class="recent-section" v-if="recentItems.length > 0">
      <div class="section-title">
        <span>🕐 最近访问</span>
        <el-button text size="small" @click="clearRecent">清空</el-button>
      </div>
      <div class="recent-list">
        <div 
          v-for="item in recentItems" 
          :key="item.path"
          class="recent-item"
          @click="goTo(item.path)"
        >
          <span class="recent-icon">{{ item.icon }}</span>
          <span class="recent-name">{{ item.name }}</span>
        </div>
      </div>
    </div>
    
    <!-- 快捷操作网格 -->
    <div class="actions-grid">
      <div 
        v-for="action in actions" 
        :key="action.key"
        class="action-card"
        :class="{ active: action.active }"
        @click="handleAction(action)"
      >
        <span class="action-icon">{{ action.icon }}</span>
        <span class="action-title">{{ action.title }}</span>
      </div>
      
      <!-- 创建笔记大卡片 -->
      <div class="action-card create-note" @click="createTodayNote">
        <span class="action-icon">📝</span>
        <span class="action-title">创建今日笔记</span>
      </div>
    </div>
  </el-card>
  
  <!-- 全局搜索对话框 -->
  <el-dialog
    v-model="searchDialogVisible"
    title="全局搜索"
    width="500px"
    class="search-dialog"
  >
    <el-input
      v-model="globalSearchQuery"
      placeholder="搜索记忆、文档、配置..."
      size="large"
      @input="performGlobalSearch"
    >
      <template #prefix>
        <el-icon><Search /></el-icon>
      </template>
    </el-input>
    
    <div class="search-results" v-if="searchResults.length > 0">
      <div 
        v-for="result in searchResults" 
        :key="result.path"
        class="search-result-item"
        @click="goToSearchResult(result)"
      >
        <span class="result-icon">{{ result.icon }}</span>
        <div class="result-content">
          <div class="result-title">{{ result.title }}</div>
          <div class="result-path">{{ result.path }}</div>
        </div>
      </div>
    </div>
    
    <el-empty v-else-if="globalSearchQuery" description="未找到匹配结果" :image-size="60" />
  </el-dialog>
</template>

<script setup>
import { ref, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { Search } from '@element-plus/icons-vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage } from 'element-plus'

const router = useRouter()
const store = useOpenClawStore()

const searchQuery = ref('')
const searchDialogVisible = ref(false)
const globalSearchQuery = ref('')
const searchResults = ref([])

// 最近访问记录
const recentItems = ref([])

// 快捷操作列表
const actions = ref([
  { key: 'memory', icon: '📝', title: '记忆管理', route: '/memory-long', active: false },
  { key: 'identity', icon: '🎭', title: '身份设定', route: '/soul', active: false },
  { key: 'skills', icon: '🔧', title: '技能管理', route: '/skills', active: false },
  { key: 'config', icon: '⚙️', title: '配置中心', route: '/config-basic', active: false }
])

// 加载最近访问
function loadRecentItems() {
  const saved = localStorage.getItem('openclaw_recent_items')
  if (saved) {
    recentItems.value = JSON.parse(saved)
  }
}

// 保存最近访问
function saveRecentItem(item) {
  const items = recentItems.value.filter(i => i.path !== item.path)
  items.unshift(item)
  recentItems.value = items.slice(0, 5) // 最多保留5条
  localStorage.setItem('openclaw_recent_items', JSON.stringify(recentItems.value))
}

// 清空最近访问
function clearRecent() {
  recentItems.value = []
  localStorage.removeItem('openclaw_recent_items')
  ElMessage.success('已清空最近访问')
}

// 跳转
function goTo(path) {
  saveRecentItem({ path, name: getPageName(path), icon: '📄' })
  router.push(path)
}

// 获取页面名称
function getPageName(path) {
  const names = {
    '/memory-long': '记忆管理',
    '/memory-daily': '每日笔记',
    '/soul': '身份设定',
    '/skills': '技能管理',
    '/config-basic': '配置中心'
  }
  return names[path] || path
}

// 处理操作点击
function handleAction(action) {
  action.active = true
  setTimeout(() => action.active = false, 300)
  goTo(action.route)
}

// 创建今日笔记
function createTodayNote() {
  goTo('/memory-daily')
}

// 显示搜索对话框
function showSearchDialog() {
  searchDialogVisible.value = true
  globalSearchQuery.value = ''
  searchResults.value = []
}

// 执行全局搜索
function performGlobalSearch() {
  const query = globalSearchQuery.value.toLowerCase().trim()
  if (!query) {
    searchResults.value = []
    return
  }
  
  const results = []
  
  // 搜索记忆文件
  const memoryFiles = store.workspaceFiles?.memory || {}
  Object.entries(memoryFiles).forEach(([filename, content]) => {
    if (content.toLowerCase().includes(query)) {
      results.push({
        icon: '📄',
        title: filename,
        path: `/memory-daily`,
        type: 'memory'
      })
    }
  })
  
  // 搜索 MEMORY.md
  const memory = store.workspaceFiles?.['MEMORY.md']
  if (memory?.toLowerCase().includes(query)) {
    results.push({
      icon: '🧠',
      title: '长期记忆',
      path: '/memory-long',
      type: 'memory'
    })
  }
  
  searchResults.value = results.slice(0, 10)
}

// 跳转到搜索结果
function goToSearchResult(result) {
  searchDialogVisible.value = false
  goTo(result.path)
}

// 处理搜索
function handleSearch() {
  if (searchQuery.value.trim()) {
    globalSearchQuery.value = searchQuery.value
    showSearchDialog()
    performGlobalSearch()
  }
}

// 监听路由变化， 记录访问
watch(() => router.currentRoute.value.path, (path) => {
  if (path !== '/' && path !== '/dashboard') {
    saveRecentItem({
      path,
      name: getPageName(path),
      icon: '📄'
    })
  }
})

onMounted(() => {
  loadRecentItems()
})
</script>

<style scoped>
.quick-actions-card {
  height: 100%;
}

.card-header {
  display: flex;
  align-items: center;
  gap: 8px;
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

/* 搜索框 */
.search-box {
  margin-bottom: 12px;
}

/* 最近访问 */
.recent-section {
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid #f3f4f6;
}

.section-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: #9ca3af;
  margin-bottom: 8px;
}

.recent-list {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}

.recent-item {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 10px;
  background: #f3f4f6;
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  color: #6b7280;
  transition: all 0.2s;
}

.recent-item:hover {
  background: #e5e7eb;
}

.recent-icon {
  font-size: 12px;
}

/* 快捷操作网格 */
.actions-grid {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 12px;
}

.action-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 16px 12px;
  background: #f9fafb;
  border: 1px solid #f3f4f6;
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s;
}

.action-card:hover {
  transform: translateY(-2px);
  background: #f3f4f6;
  border-color: #e5e7eb;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);
}

.action-card.active {
  transform: scale(0.95);
}

.action-icon {
  font-size: 24px;
}

.action-title {
  font-size: 12px;
  color: #6b7280;
  font-weight: 500;
  text-align: center;
}

.action-card.create-note {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border: none;
}

.action-card.create-note:hover {
  transform: translateY(-2px);
  box-shadow: 0 4px 16px rgba(102, 126, 234, 0.3);
}

.action-card.create-note .action-icon {
  animation: bounce 2s ease-in-out infinite;
}

.action-card.create-note .action-title {
  color: white;
  font-weight: 600;
}

@keyframes bounce {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-3px); }
}

/* 搜索对话框 */
.search-dialog :deep(.el-dialog__body) {
  padding: 16px 20px;
}

.search-results {
  margin-top: 16px;
  max-height: 300px;
  overflow-y: auto;
}

.search-result-item {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px;
  border-radius: 8px;
  cursor: pointer;
  transition: background 0.2s;
}

.search-result-item:hover {
  background: #f3f4f6;
}

.result-icon {
  font-size: 20px;
}

.result-content {
  flex: 1;
  min-width: 0;
}

.result-title {
  font-size: 14px;
  font-weight: 500;
  color: #374151;
}

.result-path {
  font-size: 11px;
  color: #9ca3af;
}

/* 响应式 */
@media (max-width: 768px) {
  .actions-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}
</style>
