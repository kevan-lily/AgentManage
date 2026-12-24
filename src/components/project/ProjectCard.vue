<template>
  <el-card class="project-card" @click="emit('open', project)">
    <div class="card-content">
      <div class="project-header">
        <span class="project-icon">{{ icon }}</span>
        <div class="project-info">
          <div class="project-name">{{ project.name }}</div>
          <div class="project-path" :title="project.directory">{{ project.directory }}</div>
        </div>
        <div class="project-actions" @click.stop>
          <el-tooltip
            v-if="project.remembered"
            content="从最近项目记忆中移除（不影响服务端记录）"
            placement="top"
          >
            <el-button text size="small" type="danger" @click="emit('forget', project)">
              <el-icon><Delete /></el-icon>
            </el-button>
          </el-tooltip>
        </div>
      </div>

      <div class="project-meta">
        <el-tag v-if="project.vcs" type="success" size="small">git</el-tag>
        <el-tag v-if="project.sessionCount !== null" size="small" type="info">
          {{ project.sessionCount }} 个会话
        </el-tag>
        <el-tag v-if="project.remembered" size="small">最近</el-tag>
        <span v-if="relativeActive" class="meta-time">{{ relativeActive }}</span>
      </div>
    </div>
  </el-card>
</template>

<script setup>
import { computed } from 'vue'
import { Delete } from '@element-plus/icons-vue'

const props = defineProps({
  // 卡片统一视图：{ directory, name, projectID, vcs, sessionCount, remembered, lastActive }
  project: {
    type: Object,
    required: true
  }
})

const emit = defineEmits(['open', 'forget'])

// 项目图标：git 项目用分支图标形态，其他用目录图标（首字符方案语义弱，改用固定映射）
const icon = computed(() => (props.project.vcs ? '🌿' : '📁'))

// 最近活跃时间的相对展示（time.active 为毫秒时间戳；缺失/无效时不显示）
const relativeActive = computed(() => {
  const ts = props.project.lastActive
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return ''
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return ''
  const diff = Date.now() - ts
  if (diff < 0) return '刚刚'
  if (diff < 60000) return '刚刚活跃'
  if (diff < 3600000) return `${Math.floor(diff / 60000)} 分钟前活跃`
  if (diff < 86400000) return `${Math.floor(diff / 3600000)} 小时前活跃`
  if (diff < 2592000000) return `${Math.floor(diff / 86400000)} 天前活跃`
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
})
</script>

<style scoped>
.project-card {
  cursor: pointer;
  transition: all 0.3s;
  margin-bottom: 0;
}

.project-card:hover {
  transform: translateY(-4px);
  box-shadow: 0 8px 24px var(--am-shadow); /* 白天 0.12 统一为常规阴影 0.08（映射表 rgba(0,0,0,0.0x)→--am-shadow），夜间加深至 0.5 */
}

.card-content {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.project-header {
  display: flex;
  align-items: center;
  gap: 12px;
}

.project-icon {
  font-size: 32px;
  flex-shrink: 0;
}

.project-info {
  flex: 1;
  min-width: 0;
}

.project-name {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}

.project-path {
  font-size: 12px;
  color: #9ca3af;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  margin-top: 2px;
}

.project-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.project-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}

.meta-time {
  font-size: 12px;
  color: #9ca3af;
}

/* 夜间模式：主题由 html.dark 类驱动，引用 --am-* 语义变量 */
html.dark .project-name {
  color: var(--am-text);
}
</style>
