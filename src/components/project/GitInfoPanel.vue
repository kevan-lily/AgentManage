<template>
  <div class="git-info-container">
    <!-- 加载失败提示：目录不存在或服务端 VCS 出错（404 LocationNotFound 等） -->
    <el-alert
      v-if="loadError"
      :title="loadError"
      type="warning"
      show-icon
      :closable="false"
      class="git-load-error"
    >
      <el-button size="small" @click="refresh">重试</el-button>
    </el-alert>

    <!-- 仓库状态卡片：非 git 目录（branch 为空）显示空态 -->
    <div v-if="vcsInfo && !isGitRepo" class="not-git">
      <el-empty description="该目录不是 Git 仓库" :image-size="100">
        <template #description>
          <p>OpenCode 在该目录下没有检测到 git 仓库</p>
        </template>
      </el-empty>
    </div>

    <div class="git-status-card" v-else-if="vcsInfo && isGitRepo">
      <div class="status-header">
        <div class="status-title">
          <el-icon><Folder /></el-icon>
          <span>仓库状态</span>
        </div>
        <el-button size="small" text @click="refresh" :loading="loading">
          <el-icon><Refresh /></el-icon>
          刷新
        </el-button>
      </div>

      <div class="status-grid">
        <div class="status-item">
          <div class="status-label">
            <el-icon><CollectionTag /></el-icon>
            <span>当前分支</span>
          </div>
          <div class="status-value">
            <el-tag type="primary" size="large">{{ currentBranch || '-' }}</el-tag>
          </div>
        </div>

        <div class="status-item">
          <div class="status-label">
            <el-icon><CollectionTag /></el-icon>
            <span>默认分支</span>
          </div>
          <div class="status-value">
            <el-tag size="large" effect="plain">{{ defaultBranch || '-' }}</el-tag>
          </div>
        </div>

        <div class="status-item">
          <div class="status-label">
            <el-icon><Document /></el-icon>
            <span>分支列表（{{ branches.length }}）</span>
          </div>
          <div class="status-value">
            <div class="branch-list" v-if="branches.length > 0">
              <el-tag
                v-for="branch in branches"
                :key="branch"
                size="small"
                :type="branch === currentBranch ? 'primary' : 'info'"
                class="branch-tag"
              >
                {{ branch }}
              </el-tag>
            </div>
            <span v-else class="status-empty">-</span>
          </div>
        </div>

        <div class="status-item">
          <div class="status-label">
            <el-icon><Document /></el-icon>
            <span>工作区状态</span>
          </div>
          <div class="status-value">
            <div class="status-list" v-if="changes.length > 0">
              <div v-for="change in changes" :key="change.file" class="status-line">
                <el-tag :type="changeTagType(change.status)" size="small">
                  {{ changeLabel(change.status) }}
                </el-tag>
                <span class="status-file" :title="change.file">{{ change.file }}</span>
                <span class="change-nums">
                  <span class="num-add">+{{ change.additions ?? 0 }}</span>
                  <span class="num-del">-{{ change.deletions ?? 0 }}</span>
                </span>
              </div>
            </div>
            <el-tag v-else type="success" size="large">
              <el-icon><CircleCheck /></el-icon>
              工作区干净
            </el-tag>
          </div>
        </div>
      </div>
    </div>

    <!-- 初始加载态（还没有任何数据） -->
    <div v-else class="not-git" v-loading="loading">
      <el-empty v-if="!loading" description="暂无仓库信息" />
    </div>
  </div>
</template>

<script setup>
// 数据源：内置 /api/vcs、/api/vcs/status、/api/vcs/branch（SDK 直查模式）。
// 实测语义：非 git 目录 GET /api/vcs 返回 200 + { branch: {} }（不报错），据此判空态；
// 目录不存在返回 404 LocationNotFoundError，落到 loadError 警告条。
import { ref, computed, watch } from 'vue'
import { Folder, Refresh, CollectionTag, Document, CircleCheck } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../../stores/opencode.js'

const props = defineProps({
  // 项目目录绝对路径（VCS 查询的 location）
  directory: {
    type: String,
    default: ''
  }
})

const store = useOpenCodeStore()

const loading = ref(false)
const loadError = ref('')
const vcsInfo = ref(null)
const changes = ref([])
const branches = ref([])

// 是否 git 仓库：provider 为 git 且 branch.current 存在（实测非 git 目录 branch 是空对象）
const isGitRepo = computed(() => {
  const info = vcsInfo.value
  return !!(info && info.provider === 'git' && info.branch && info.branch.current)
})

const currentBranch = computed(() => vcsInfo.value?.branch?.current || '')
const defaultBranch = computed(() => vcsInfo.value?.branch?.default || '')

// 加载全部 VCS 数据：概览必须成功（决定 git 与否），状态与分支失败不阻塞概览展示
async function loadVcs() {
  if (!props.directory) {
    vcsInfo.value = null
    changes.value = []
    branches.value = []
    loadError.value = ''
    return
  }
  loading.value = true
  loadError.value = ''
  try {
    vcsInfo.value = await store.loadVcsInfo(props.directory)
    // 概览拿到后并发拉工作区状态与分支列表；任一失败只留空不报错（概览仍是核心展示）
    const results = await Promise.allSettled([
      store.loadVcsStatus(props.directory),
      store.loadVcsBranches(props.directory)
    ])
    changes.value = results[0].status === 'fulfilled' ? results[0].value || [] : []
    if (results[0].status === 'rejected') console.warn('加载工作区状态失败:', results[0].reason)
    branches.value = results[1].status === 'fulfilled' ? results[1].value || [] : []
    if (results[1].status === 'rejected') console.warn('加载分支列表失败:', results[1].reason)
  } catch (e) {
    vcsInfo.value = null
    changes.value = []
    branches.value = []
    loadError.value = '仓库信息加载失败: ' + (e?.message || e)
  } finally {
    loading.value = false
  }
}

// 工作区变更状态 → 标签类型（实测 status 取值 added/modified/deleted 等，未知值兜底 info）
function changeTagType(status) {
  if (status === 'modified') return 'warning'
  if (status === 'added') return 'success'
  if (status === 'deleted') return 'danger'
  return 'info'
}

// 工作区变更状态 → 中文标签
function changeLabel(status) {
  const labels = {
    added: '新增',
    modified: '已修改',
    deleted: '已删除',
    renamed: '已重命名'
  }
  return labels[status] || status || '变更'
}

// 刷新
function refresh() {
  loadVcs()
}

// 目录变化时重新加载
watch(
  () => props.directory,
  () => {
    loadVcs()
  },
  { immediate: true }
)

defineExpose({ refresh })
</script>

<style scoped>
.git-info-container {
  height: 100%;
  overflow-y: auto;
}

.git-load-error {
  margin-bottom: 16px;
}

.not-git {
  padding: 20px 0;
}

.git-status-card {
  background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
  border-radius: 12px;
  padding: 20px;
  color: white;
}

.status-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 20px;
}

.status-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 18px;
  font-weight: 600;
}

.status-title .el-icon {
  font-size: 20px;
}

.status-header .el-button {
  color: white;
  background: rgba(255, 255, 255, 0.2);
  border: 1px solid rgba(255, 255, 255, 0.3);
}

.status-header .el-button:hover {
  background: rgba(255, 255, 255, 0.3);
}

.status-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
  gap: 16px;
}

.status-item {
  background: rgba(255, 255, 255, 0.15);
  border-radius: 8px;
  padding: 16px;
  backdrop-filter: blur(10px);
}

.status-label {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  opacity: 0.9;
  margin-bottom: 8px;
}

.status-label .el-icon {
  font-size: 14px;
}

.status-value {
  font-size: 15px;
  font-weight: 500;
}

.status-empty {
  opacity: 0.6;
}

.branch-list {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 120px;
  overflow-y: auto;
}

.branch-tag {
  font-size: 11px;
}

.status-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  max-height: 200px;
  overflow-y: auto;
}

.status-line {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 6px 12px;
  background: rgba(0, 0, 0, 0.1);
  border-radius: 6px;
}

.status-file {
  font-family: 'SF Mono', Monaco, monospace;
  font-size: 13px;
  word-break: break-all;
  flex: 1;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.change-nums {
  font-family: 'SF Mono', Monaco, monospace;
  font-size: 12px;
  flex-shrink: 0;
}

.num-add {
  color: #a7f3d0;
  margin-right: 6px;
}

.num-del {
  color: #fca5a5;
}

/* 夜间模式：主题由 html.dark 类驱动；状态卡为彩色渐变体系（深色渐变 + 半透明白覆盖），
   按设计约定不在 --am-* 语义变量层内，夜间专属值原样保留，仅切换触发方式 */
html.dark .git-status-card {
  background: linear-gradient(135deg, #2d3748 0%, #1a202c 100%);
}

html.dark .status-item {
  background: rgba(255, 255, 255, 0.1);
}
</style>
