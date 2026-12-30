<template>
  <div class="project-list">
    <!-- 顶部：标题 + 搜索 + 记住项目入口 -->
    <div class="list-header">
      <div class="header-title">
        <span class="title-text">项目</span>
        <span class="title-hint">OpenCode 服务已见项目与本地最近项目记忆</span>
      </div>
      <el-input
        v-model="searchQuery"
        placeholder="搜索项目名称或路径..."
        clearable
        class="search-input"
      >
        <template #prefix>
          <el-icon><Search /></el-icon>
        </template>
      </el-input>
      <el-button type="primary" @click="openRememberDialog">
        <el-icon><Plus /></el-icon>
        记住项目目录
      </el-button>
      <el-button text @click="loadProjects" :loading="loading">
        <el-icon><Refresh /></el-icon>
        刷新
      </el-button>
    </div>

    <!-- 加载失败提示（连接不可用等）：占位条 + 重试，不阻塞页面结构 -->
    <el-alert
      v-if="loadError"
      :title="loadError"
      type="error"
      show-icon
      :closable="false"
      class="load-error"
    >
      <el-button size="small" @click="loadProjects">重试</el-button>
    </el-alert>

    <!-- 项目卡片网格：内置项目 + 记忆目录合并视图 -->
    <div class="list-content" v-loading="loading">
      <div class="project-grid" v-if="filteredCards.length > 0">
        <ProjectCard
          v-for="card in filteredCards"
          :key="card.directory"
          :project="card"
          @open="openProject"
          @forget="confirmForget"
        />
      </div>
      <el-empty v-else-if="!loading" description="暂无项目：OpenCode 服务还没有记录过任何项目目录">
        <el-button type="primary" @click="openRememberDialog">记住第一个项目目录</el-button>
      </el-empty>
    </div>

    <!-- 口径说明：会话数来自最近 200 条会话的本地分组 -->
    <div class="list-footer" v-if="filteredCards.length > 0">
      共 {{ filteredCards.length }} 个项目；会话数为最近 200 条会话内按项目分组的计数
    </div>

    <!-- 记住项目目录对话框：输入本地绝对路径 -->
    <el-dialog v-model="rememberDialogVisible" title="记住项目目录" width="520px">
      <el-form @submit.prevent>
        <el-form-item label="目录路径" required>
          <el-input
            v-model="rememberDirectory"
            placeholder="/Users/you/WorkStation/your-project"
            clearable
            @keyup.enter="submitRemember"
          />
        </el-form-item>
        <p class="remember-hint">
          目录将写入最近项目记忆（~/.config/opencode/amui/projects.json）。
          OpenCode 服务已见过的项目会自动出现在列表里，无需手动记忆。
        </p>
      </el-form>
      <template #footer>
        <el-button @click="rememberDialogVisible = false">取消</el-button>
        <el-button type="primary" :disabled="!rememberDirectory.trim()" :loading="remembering" @click="submitRemember">
          记住
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Search, Plus, Refresh } from '@element-plus/icons-vue'
import ProjectCard from './ProjectCard.vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { loadProjectDocsOverview, summarizeProjectDocs } from '../../utils/projectDocs.js'

const router = useRouter()
const store = useOpenCodeStore()

const loading = ref(false)
const loadError = ref('')
const searchQuery = ref('')
const rememberDialogVisible = ref(false)
const rememberDirectory = ref('')
const remembering = ref(false)

// 从路径取目录尾段作展示名（统一 POSIX 形态后切段；根目录回退路径本身）
function directoryName(directory) {
  const normalized = String(directory).replace(/\\/g, '/').replace(/\/+$/, '')
  const segments = normalized.split('/').filter(Boolean)
  return segments.length > 0 ? segments[segments.length - 1] : normalized || directory
}

// 卡片统一视图：内置项目（有 projectID/会话数）+ 记忆目录（不在内置列表的补默认值）
const cards = computed(() => {
  const rememberedDirs = new Set(store.rememberedProjects.map((e) => e.directory))
  const builtin = store.projects.map((p) => ({
    directory: p.canonical,
    name: directoryName(p.canonical),
    projectID: p.id,
    vcs: typeof p.vcs === 'string' ? p.vcs : null,
    sessionCount: store.sessionCounts[p.id] ?? null,
    remembered: rememberedDirs.has(p.canonical),
    lastActive: p.time?.active ?? null
  }))
  // 记忆目录不在内置列表的（服务端还没见过）：追加在后面
  const builtinDirs = new Set(builtin.map((c) => c.directory))
  const extra = store.rememberedProjects
    .filter((e) => !builtinDirs.has(e.directory))
    .map((e) => ({
      directory: e.directory,
      name: directoryName(e.directory),
      projectID: null,
      vcs: null,
      sessionCount: null,
      remembered: true,
      lastActive: null
    }))
  return [...builtin, ...extra]
})

// 搜索过滤：按展示名与路径子串（大小写不敏感）
const filteredCards = computed(() => {
  const query = searchQuery.value.trim().toLowerCase()
  if (!query) return cards.value
  return cards.value.filter(
    (c) => c.name.toLowerCase().includes(query) || c.directory.toLowerCase().includes(query)
  )
})

// 加载项目列表（内置 + 记忆 + 会话计数）
async function loadProjects() {
  loading.value = true
  loadError.value = ''
  try {
    await store.loadProjects()
  } catch (e) {
    loadError.value = '加载项目失败: ' + (e?.message || e)
  } finally {
    loading.value = false
  }
}

// 打开记住对话框
function openRememberDialog() {
  rememberDirectory.value = ''
  rememberDialogVisible.value = true
}

// 提交记住：重复目录（已记住）提示后直接关闭（幂等，不重复预读）；
// 新记住成功后后台预读项目文档与最近提交（读取失败只追加提示，不当作记住失败）
async function submitRemember() {
  const dir = rememberDirectory.value.trim()
  if (!dir) return
  remembering.value = true
  try {
    const already = store.rememberedProjects.some((e) => e.directory === dir)
    await store.rememberProject(dir)
    rememberDialogVisible.value = false
    if (already) {
      ElMessage.success('该目录已在最近项目里（已置顶）')
      return
    }
    // 记住体验不被预读拖慢：对话框先关、成功即提示，预读放后台完成后再补 toast
    const name = directoryName(dir)
    ElMessage.success(`已记住 ${name}，正在后台读取文档与提交记录...`)
    readAfterRemember(dir, name)
  } catch (e) {
    ElMessage.error('记住失败: ' + (e?.message || e))
  } finally {
    remembering.value = false
  }
}

// 记住成功后的文档与提交预读：loadProjectDocsOverview 单路失败降级不抛错；
// 全部成功一条 toast 汇总读取结果，部分失败追加 warning 提示（可稍后在详情页查看）
async function readAfterRemember(dir, name) {
  const overview = await loadProjectDocsOverview(dir)
  const docsFailed = !!overview.error?.docs
  const commitsFailed = !!overview.error?.commits
  if (docsFailed && commitsFailed) {
    // 两路都失败：记住本身仍成功，只追加读取失败提示
    ElMessage.success(`已记住 ${name}`)
    ElMessage.warning('项目文档与提交记录读取失败，可稍后在项目详情页查看')
    return
  }
  const stats = summarizeProjectDocs(overview.docs)
  const parts = []
  if (!commitsFailed) parts.push(`提交 ${overview.commits.length} 条`)
  if (!docsFailed) {
    parts.push(`接口文档 ${stats.apiFiles} 个`)
    parts.push(`项目文档 ${stats.projectFiles} 个`)
    parts.push(`Apollo 配置 ${stats.apolloFiles} 个`)
  }
  ElMessage.success(`已记住 ${name} 并读取：${parts.join(' · ')}`)
  if (docsFailed || commitsFailed) {
    const failedNames = [docsFailed ? '项目文档' : '', commitsFailed ? '提交记录' : '']
      .filter(Boolean)
      .join('与')
    ElMessage.warning(`${failedNames}读取失败，可稍后在项目详情页查看`)
  }
}

// 打开项目详情：详情页只依赖 directory（会话时间线/VCS/项目配置都以目录定位）
function openProject(card) {
  router.push({ path: '/project/detail', query: { directory: card.directory } })
}

// 忘记项目记忆（只删本地记忆条目，不影响服务端项目记录）
async function confirmForget(card) {
  try {
    await ElMessageBox.confirm(
      `从最近项目记忆中移除 "${card.name}"？（不影响 OpenCode 服务端的项目记录）`,
      '移除确认',
      { type: 'warning', confirmButtonText: '移除', cancelButtonText: '取消' }
    )
    await store.forgetProject(card.directory)
    ElMessage.success('已从最近项目移除')
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error('移除失败: ' + (e?.message || e))
    }
  }
}

onMounted(() => {
  loadProjects()
})
</script>

<style scoped>
.project-list {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.list-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
  flex-shrink: 0;
}

.header-title {
  display: flex;
  flex-direction: column;
  margin-right: auto;
}

.title-text {
  font-size: 20px;
  font-weight: 600;
  color: #1f2937;
}

.title-hint {
  font-size: 12px;
  color: #9ca3af;
  margin-top: 2px;
}

.search-input {
  width: 260px;
}

.load-error {
  margin-bottom: 16px;
}

.list-content {
  flex: 1;
  overflow-y: auto;
}

.project-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(340px, 1fr));
  gap: 16px;
}

.list-footer {
  padding-top: 12px;
  font-size: 12px;
  color: #9ca3af;
  flex-shrink: 0;
}

.remember-hint {
  font-size: 12px;
  color: #9ca3af;
  line-height: 1.6;
  margin: 0;
}
</style>
