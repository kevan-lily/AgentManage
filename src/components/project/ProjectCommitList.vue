<template>
  <div class="commit-list">
    <div class="list-header">
      <div class="list-title">
        <el-icon><Clock /></el-icon>
        <span>最近提交（{{ commits.length }}）</span>
      </div>
      <el-button size="small" text @click="loadCommits" :loading="loading">
        <el-icon><Refresh /></el-icon>
        刷新
      </el-button>
    </div>

    <!-- 读取失败：提示 + 重试 -->
    <el-alert
      v-if="!loading && loadError"
      :title="'提交记录读取失败: ' + loadError"
      type="warning"
      show-icon
      :closable="false"
      class="commit-load-error"
    >
      <el-button size="small" @click="loadCommits">重试</el-button>
    </el-alert>

    <!-- 提交列表 -->
    <div class="commit-items" v-if="commits.length > 0">
      <div v-for="commit in commits" :key="commit.hash" class="commit-row">
        <el-tag size="small" effect="plain" class="commit-hash">{{ commit.shortHash }}</el-tag>
        <span class="commit-message" :title="commit.message">{{ commit.message }}</span>
        <span class="commit-author" :title="commit.author">{{ commit.author }}</span>
        <span class="commit-date">{{ formatDate(commit.date) }}</span>
      </div>
    </div>

    <!-- 空态：目录没有提交记录（非 git 仓库等） -->
    <el-empty v-else-if="!loading && !loadError" description="暂无提交记录" :image-size="80" />
  </div>
</template>

<script setup>
// 数据源：git.commits RPC（{ directory, limit } → { directory, commits }），目录变化时自动重读（带请求序号防竞态）。
// 非 git 目录 / git 不可用由插件侧抛错，前端落到 loadError 警告条（可重试）。
import { ref, watch } from 'vue'
import { Clock, Refresh } from '@element-plus/icons-vue'
import dayjs from 'dayjs'
import { getAmuiRpc } from '../../api/client.js'

const props = defineProps({
  // 项目目录绝对路径
  directory: {
    type: String,
    default: ''
  },
  // 拉取条数（默认最近 20 条）
  limit: {
    type: Number,
    default: 20
  }
})

const loading = ref(false)
const loadError = ref('')
const commits = ref([])
let requestSeq = 0 // 请求序号：目录快速切换时旧响应直接丢弃

// 提交日期格式化：YYYY-MM-DD HH:mm；无效日期原样兜底展示
function formatDate(date) {
  const d = dayjs(date)
  return d.isValid() ? d.format('YYYY-MM-DD HH:mm') : String(date ?? '')
}

// 拉取最近提交
async function loadCommits() {
  if (!props.directory) {
    commits.value = []
    loadError.value = ''
    return
  }
  const seq = ++requestSeq
  loading.value = true
  loadError.value = ''
  try {
    const rpc = await getAmuiRpc()
    const res = await rpc.gitCommits(props.directory, props.limit)
    if (seq !== requestSeq) return // 过期响应（目录已切换），直接丢弃
    commits.value = Array.isArray(res?.commits) ? res.commits : []
  } catch (e) {
    if (seq !== requestSeq) return
    commits.value = []
    loadError.value = e?.message || String(e)
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

// 挂载与目录变化时自动读取
watch(
  () => props.directory,
  () => {
    loadCommits()
  },
  { immediate: true }
)
</script>

<style scoped>
.commit-list {
  border: 1px solid var(--am-border-soft);
  border-radius: 8px;
  padding: 14px 16px;
  background: var(--am-bg-card);
}

.list-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 10px;
}

.list-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--am-text);
}

.list-title .el-icon {
  color: var(--am-text-muted);
}

.commit-load-error {
  margin-bottom: 8px;
}

.commit-items {
  display: flex;
  flex-direction: column;
  max-height: 320px;
  overflow-y: auto;
}

.commit-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 7px 8px;
  border-radius: 6px;
  font-size: 13px;
}

.commit-row:hover {
  background: var(--am-bg-hover);
}

.commit-row + .commit-row {
  border-top: 1px solid var(--am-border-soft);
}

.commit-hash {
  font-family: 'SF Mono', Monaco, monospace;
  flex-shrink: 0;
}

.commit-message {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--am-text);
}

.commit-author {
  flex-shrink: 0;
  max-width: 140px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--am-text-secondary);
}

.commit-date {
  flex-shrink: 0;
  font-family: 'SF Mono', Monaco, monospace;
  font-size: 12px;
  color: var(--am-text-muted);
}
</style>
