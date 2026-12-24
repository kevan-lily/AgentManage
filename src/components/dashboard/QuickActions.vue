<template>
  <el-card class="quick-actions-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">⚡</span>
        <span class="header-title">快捷操作</span>
      </div>
    </template>
    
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
</template>

<script setup>
import { ref, onMounted, watch } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage } from 'element-plus'

const router = useRouter()

// 最近访问记录
const recentItems = ref([])

// 快捷操作列表
const actions = ref([
  { key: 'memory', icon: '📝', title: '记忆管理', route: '/memory-long', active: false },
  { key: 'identity', icon: '📝', title: '全局指令', route: '/agents-md', active: false },
  { key: 'skills', icon: '🔧', title: '技能管理', route: '/skills', active: false },
  { key: 'config', icon: '⚙️', title: '配置中心', route: '/config-basic', active: false }
])

// 最近访问记录的 localStorage 键
const RECENT_KEY = 'amui_recent_items'

// 加载最近访问
function loadRecentItems() {
  const saved = localStorage.getItem(RECENT_KEY)
  if (saved) {
    try {
      recentItems.value = JSON.parse(saved)
    } catch {
      recentItems.value = []
    }
  }
}

// 保存最近访问
function saveRecentItem(item) {
  const items = recentItems.value.filter(i => i.path !== item.path)
  items.unshift(item)
  recentItems.value = items.slice(0, 5) // 最多保留5条
  localStorage.setItem(RECENT_KEY, JSON.stringify(recentItems.value))
}

// 清空最近访问
function clearRecent() {
  recentItems.value = []
  localStorage.removeItem(RECENT_KEY)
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
    '/agents-md': '全局指令',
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

// 监听路由变化，记录访问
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

// 暴露方法供父组件调用
defineExpose({
  loadRecentItems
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

/* 最近访问 */
.recent-section {
  margin-bottom: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--am-border-soft);
}

.section-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12px;
  color: var(--am-text-muted);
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
  background: var(--am-bg-hover);
  border-radius: 6px;
  cursor: pointer;
  font-size: 12px;
  color: var(--am-text-secondary);
  transition: all 0.2s;
}

.recent-item:hover {
  background: var(--am-border);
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
  background: var(--am-bg-soft);
  border: 1px solid var(--am-border-soft);
  border-radius: 10px;
  cursor: pointer;
  transition: all 0.2s;
}

.action-card:hover {
  transform: translateY(-2px);
  background: var(--am-bg-hover);
  border-color: var(--am-border);
  box-shadow: 0 4px 12px var(--am-shadow);
}

.action-card.active {
  transform: scale(0.95);
}

.action-icon {
  font-size: 24px;
}

.action-title {
  font-size: 12px;
  color: var(--am-text-secondary);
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

/* 响应式 */
@media (max-width: 768px) {
  .actions-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}
</style>
