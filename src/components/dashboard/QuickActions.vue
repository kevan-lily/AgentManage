<template>
  <el-card class="quick-actions-card">
    <template #header>
      <div class="card-header">
        <span class="header-title">⚡ 快捷操作</span>
      </div>
    </template>
    
    <div class="actions-grid">
      <div 
        v-for="action in actions" 
        :key="action.key"
        class="action-card"
        :style="{ '--gradient': action.gradient }"
        @click="handleAction(action)"
      >
        <div class="action-icon-wrapper">
          <span class="action-icon">{{ action.icon }}</span>
        </div>
        <div class="action-info">
          <div class="action-title">{{ action.title }}</div>
          <div class="action-desc">{{ action.desc }}</div>
        </div>
        <div class="action-arrow">
          <el-icon><ArrowRight /></el-icon>
        </div>
      </div>
    </div>
    
    <!-- 创建今日笔记大按钮 -->
    <div class="create-note-btn" @click="$router.push('/memory-daily')">
      <span class="note-icon">📅</span>
      <div class="note-content">
        <div class="note-title">创建今日笔记</div>
        <div class="note-desc">记录今天的工作与思考</div>
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { useRouter } from 'vue-router'
import { useOpenClawStore } from '../../stores/openclaw'
import { ArrowRight } from '@element-plus/icons-vue'

const router = useRouter()
const openclawStore = useOpenClawStore()

const actions = [
  {
    key: 'memory',
    icon: '📝',
    title: '记忆管理',
    desc: `${getMemoryCount()} 条记忆`,
    route: '/memory-long',
    gradient: 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)'
  },
  {
    key: 'identity',
    icon: '🎭',
    title: '身份设定',
    desc: getIdentityName(),
    route: '/soul',
    gradient: 'linear-gradient(135deg, #fa709a 0%, #fee140 100%)'
  },
  {
    key: 'skills',
    icon: '🔧',
    title: '技能管理',
    desc: `${openclawStore.skills?.length || 0} 个技能`,
    route: '/skills',
    gradient: 'linear-gradient(135deg, #f093fb 0%, #f5576c 100%)'
  },
  {
    key: 'config',
    icon: '⚙️',
    title: '配置中心',
    desc: '系统配置',
    route: '/config-basic',
    gradient: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)'
  }
]

function getMemoryCount() {
  const memory = openclawStore.workspaceFiles['MEMORY.md']
  if (!memory) return 0
  return memory.split('\n').filter(line => {
    const trimmed = line.trim()
    return trimmed && !trimmed.startsWith('#') && !trimmed.startsWith('---')
  }).length
}

function getIdentityName() {
  const soul = openclawStore.workspaceFiles['SOUL.md']
  if (!soul) return '未设置'
  const nameMatch = soul.match(/\*\*名称\*\*[：:]\s*(.+)/)
  if (nameMatch) return nameMatch[1].trim()
  return '小小怪'
}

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
}

.header-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}

.actions-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 12px;
  margin-bottom: 16px;
}

.action-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 16px;
  background: rgba(255, 255, 255, 0.8);
  border-radius: 12px;
  border: 1px solid #f3f4f6;
  cursor: pointer;
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  position: relative;
  overflow: hidden;
}

.action-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.1);
  border-color: transparent;
}

.action-card:hover .action-icon-wrapper {
  transform: scale(1.1);
}

.action-card:hover .action-arrow {
  opacity: 1;
  transform: translateX(0);
}

.action-icon-wrapper {
  width: 44px;
  height: 44px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: var(--gradient);
  flex-shrink: 0;
  transition: transform 0.3s ease;
}

.action-icon {
  font-size: 22px;
}

.action-info {
  flex: 1;
  min-width: 0;
}

.action-title {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
  margin-bottom: 2px;
}

.action-desc {
  font-size: 12px;
  color: #9ca3af;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.action-arrow {
  opacity: 0;
  transform: translateX(-8px);
  transition: all 0.3s ease;
  color: #9ca3af;
}

/* 创建笔记大按钮 */
.create-note-btn {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 20px;
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-radius: 12px;
  cursor: pointer;
  transition: all 0.3s ease;
  color: white;
}

.create-note-btn:hover {
  transform: translateY(-2px);
  box-shadow: 0 8px 24px rgba(102, 126, 234, 0.3);
}

.note-icon {
  font-size: 32px;
  animation: bounce 2s ease-in-out infinite;
}

@keyframes bounce {
  0%, 100% { transform: translateY(0); }
  50% { transform: translateY(-4px); }
}

.note-content {
  flex: 1;
}

.note-title {
  font-size: 16px;
  font-weight: 600;
  margin-bottom: 4px;
}

.note-desc {
  font-size: 13px;
  opacity: 0.9;
}

/* 响应式 */
@media (max-width: 640px) {
  .actions-grid {
    grid-template-columns: 1fr;
  }
}
</style>
