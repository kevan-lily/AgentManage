<template>
  <el-card class="quick-actions-card">
    <template #header>
      <div class="card-header">
        <span class="header-icon">⚡</span>
        <span class="header-title">快捷操作</span>
      </div>
    </template>
    
    <div class="actions-grid">
      <div 
        v-for="action in actions" 
        :key="action.key"
        class="action-card"
        @click="handleAction(action)"
      >
        <span class="action-icon">{{ action.icon }}</span>
        <span class="action-title">{{ action.title }}</span>
      </div>
      
      <!-- 创建笔记大卡片 -->
      <div class="action-card create-note" @click="$router.push('/memory-daily')">
        <span class="action-icon">📝</span>
        <span class="action-title">创建今日笔记</span>
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { useRouter } from 'vue-router'
import { useOpenClawStore } from '../../stores/openclaw'

const router = useRouter()
const openclawStore = useOpenClawStore()

const actions = [
  { key: 'memory', icon: '📝', title: '记忆管理', route: '/memory-long' },
  { key: 'identity', icon: '🎭', title: '身份设定', route: '/soul' },
  { key: 'skills', icon: '🔧', title: '技能管理', route: '/skills' },
  { key: 'config', icon: '⚙️', title: '配置中心', route: '/config-basic' }
]

function handleAction(action) {
  if (action.route) {
    router.push(action.route)
  }
}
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
}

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

/* 响应式 */
@media (max-width: 768px) {
  .actions-grid {
    grid-template-columns: repeat(3, 1fr);
  }
}
</style>
