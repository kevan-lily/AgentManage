<template>
  <div class="skill-manager">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>📦 Skills 技能管理</span>
          <div class="header-actions">
            <el-input
              v-model="searchQuery"
              placeholder="搜索技能..."
              style="width: 200px"
              clearable
            >
              <template #prefix>
                <el-icon><Search /></el-icon>
              </template>
            </el-input>
            <el-button @click="refreshSkills" :loading="refreshing">
              <el-icon><Refresh /></el-icon>
              刷新
            </el-button>
          </div>
        </div>
      </template>

      <el-empty v-if="!opencodeStore.skillsLoaded" description="连接 OpenCode 服务后加载技能列表">
        <el-button type="primary" :loading="refreshing" @click="refreshSkills">加载技能</el-button>
      </el-empty>

      <template v-else>
        <!-- 统计信息 -->
        <div class="stats-bar">
          <el-tag type="success">已安装: {{ installedSkills.length }}</el-tag>
          <el-tag type="info">可用: {{ availableSkills.length }}</el-tag>
          <el-tag>搜索命中: {{ filteredSkills.length }} / {{ allSkills.length }}</el-tag>
        </div>

        <!-- 已安装的 Skills -->
        <div v-if="installedFiltered.length > 0" class="skill-section">
          <h3 class="section-title">✅ 已安装</h3>
          <el-table :data="installedFiltered" style="width: 100%">
            <el-table-column prop="name" label="技能名称" min-width="160" />
            <el-table-column prop="description" label="描述" min-width="250" />
            <el-table-column label="状态" width="90">
              <template #default>
                <!-- enabled 无启停配置源恒为 true（见 skills.ts listSkills 注释），只显启用 -->
                <el-tag size="small" type="success">启用</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="160">
              <template #default="{ row }">
                <el-button size="small" @click="viewSkill(row)">查看</el-button>
                <el-button size="small" type="danger" @click="confirmRemove(row)">删除</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>

        <!-- 可用的 Skills（known-skills 元数据中尚未安装的） -->
        <div v-if="availableFiltered.length > 0" class="skill-section">
          <h3 class="section-title">📚 可用技能</h3>
          <el-table :data="availableFiltered" style="width: 100%">
            <el-table-column prop="name" label="技能名称" min-width="160" />
            <el-table-column prop="description" label="描述" min-width="250" />
            <el-table-column prop="category" label="类别" width="100">
              <template #default="{ row }">
                <el-tag size="small" type="info">{{ row.category }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="120">
              <template #default="{ row }">
                <el-button size="small" type="primary" @click="showInstallDialog(row)">安装</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>

        <el-empty v-if="filteredSkills.length === 0" description="没有匹配的技能" />

        <!-- 安装新 Skill 按钮 -->
        <div class="install-actions">
          <el-button type="primary" @click="showCreateDialog">+ 新建 Skill</el-button>
        </div>
      </template>
    </el-card>

    <!-- Skill 详情对话框 -->
    <el-dialog v-model="skillDialogVisible" :title="currentSkill?.name" width="700px" top="5vh">
      <el-descriptions :column="2" border>
        <el-descriptions-item label="名称">{{ currentSkill?.name }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <!-- enabled 无启停配置源恒为 true（见 skills.ts listSkills 注释），只显启用 -->
          <el-tag type="success">启用</el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="描述" :span="2">{{ currentSkill?.description || '（无描述）' }}</el-descriptions-item>
        <el-descriptions-item label="目录" :span="2">
          <code class="path-code">{{ currentSkill?.path }}</code>
        </el-descriptions-item>
      </el-descriptions>

      <template #footer>
        <el-button @click="skillDialogVisible = false">关闭</el-button>
      </template>
    </el-dialog>

    <!-- 新建 / 安装 Skill 对话框（两种方式：表单新建 upsert / 导入本地 SKILL.md importFile） -->
    <el-dialog v-model="createDialogVisible" :title="installTarget ? `安装技能 ${installTarget.id}` : '新建 Skill'" width="600px">
      <el-radio-group v-model="installMode" style="margin-bottom: 16px">
        <el-radio-button value="form">表单新建</el-radio-button>
        <el-radio-button value="file">导入本地 SKILL.md</el-radio-button>
      </el-radio-group>

      <el-form v-if="installMode === 'form'" :model="createForm" label-width="100px">
        <el-form-item label="Skill 名称" required>
          <el-input v-model="createForm.name" placeholder="my-skill-name（使用小写字母、数字和连字符）" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="createForm.description" type="textarea" :rows="2" placeholder="Skill 的功能描述" />
        </el-form-item>
      </el-form>

      <template v-else>
        <el-alert type="info" :closable="false" style="margin-bottom: 15px">
          选择本地 SKILL.md 文件，内容将原样导入为技能
          <strong>{{ installTarget?.id || createForm.name || '（请在下方填写名称）' }}</strong>
        </el-alert>
        <el-form label-width="100px">
          <el-form-item v-if="!installTarget" label="Skill 名称" required>
            <el-input v-model="createForm.name" placeholder="my-skill-name（导入目标的技能 id）" />
          </el-form-item>
          <el-form-item label="本地文件">
            <input type="file" accept=".md,text/markdown" @change="onFileChange" />
          </el-form-item>
          <el-form-item v-if="importFileName">
            <el-tag type="success">已读取：{{ importFileName }}（{{ importFileContent.length }} 字符）</el-tag>
          </el-form-item>
        </el-form>
      </template>

      <template #footer>
        <el-button @click="createDialogVisible = false">取消</el-button>
        <el-button
          v-if="installMode === 'form'"
          type="primary"
          @click="doCreateSkill"
          :loading="creating"
        >创建</el-button>
        <el-button
          v-else
          type="primary"
          @click="doImportFile"
          :loading="creating"
          :disabled="!importFileContent"
        >导入</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useOpenCodeStore } from '../../stores/opencode'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Search, Refresh } from '@element-plus/icons-vue'

const opencodeStore = useOpenCodeStore()

// 搜索和刷新
const searchQuery = ref('')
const refreshing = ref(false)

// 对话框状态
const skillDialogVisible = ref(false)
const createDialogVisible = ref(false)

// 当前选中的数据（详情对话框）
const currentSkill = ref(null)
// 安装目标：从「可用技能」行进入时携带 known 元数据（id 预填且不可改），从「新建」进入时为 null
const installTarget = ref(null)
// 安装方式：form 表单新建 / file 导入本地 SKILL.md
const installMode = ref('form')

// 新建表单
const creating = ref(false)
const createForm = ref({
  name: '',
  description: ''
})

// 本地文件导入状态
const importFileContent = ref('')
const importFileName = ref('')

// 已安装技能（items 原样；拼上 known 里的 category 便于搜索与展示）
const installedSkills = computed(() => {
  const categoryById = new Map(opencodeStore.knownSkills.map((k) => [k.id, k.category]))
  return opencodeStore.skillsItems.map((item) => ({
    ...item,
    category: categoryById.get(item.id) || '其他',
    installed: true
  }))
})

// 可用技能（known 中尚未安装的）
const availableSkills = computed(() => {
  const installedIds = new Set(opencodeStore.skillsItems.map((item) => item.id))
  return opencodeStore.knownSkills
    .filter((k) => !installedIds.has(k.id))
    .map((k) => ({ ...k, installed: false }))
})

// 合并列表（搜索范围）
const allSkills = computed(() => [...installedSkills.value, ...availableSkills.value])

// 搜索过滤
const filteredSkills = computed(() => {
  if (!searchQuery.value.trim()) {
    return allSkills.value
  }
  const q = searchQuery.value.toLowerCase()
  return allSkills.value.filter((skill) =>
    skill.name.toLowerCase().includes(q) ||
    (skill.description || '').toLowerCase().includes(q) ||
    (skill.category || '').toLowerCase().includes(q)
  )
})

// 筛选后的已安装技能
const installedFiltered = computed(() =>
  filteredSkills.value.filter((s) => s.installed)
)

// 筛选后的可用技能
const availableFiltered = computed(() =>
  filteredSkills.value.filter((s) => !s.installed)
)

// 刷新技能列表
async function refreshSkills() {
  refreshing.value = true
  try {
    await opencodeStore.loadSkills()
    ElMessage.success(`已刷新，已安装 ${installedSkills.value.length} 个技能`)
  } catch (e) {
    ElMessage.error('刷新失败: ' + e.message)
  } finally {
    refreshing.value = false
  }
}

// 查看技能详情
function viewSkill(skill) {
  currentSkill.value = skill
  skillDialogVisible.value = true
}

// 从「可用技能」行进入安装（id 预填为 known 元数据的 id）
function showInstallDialog(skill) {
  installTarget.value = skill
  installMode.value = 'form'
  createForm.value = { name: skill.id, description: skill.description || '' }
  resetImportFile()
  createDialogVisible.value = true
}

// 从「新建 Skill」按钮进入（无预填，名称可自由填写）
function showCreateDialog() {
  installTarget.value = null
  installMode.value = 'form'
  createForm.value = { name: '', description: '' }
  resetImportFile()
  createDialogVisible.value = true
}

// 重置文件导入状态
function resetImportFile() {
  importFileContent.value = ''
  importFileName.value = ''
}

// 名称前置校验：与旧客户端同一规则（小写字母数字连字符）；插件侧另有 ^[\w-]+$ 兜底
function assertSkillName(name) {
  if (!name) {
    ElMessage.warning('请输入 Skill 名称')
    return false
  }
  if (!/^[a-z0-9-]+$/.test(name)) {
    ElMessage.warning('名称只能包含小写字母、数字和连字符')
    return false
  }
  return true
}

// 表单新建（upsert）：frontmatter 携带 name/description，body 用统一中文模板
async function doCreateSkill() {
  const name = createForm.value.name.trim()
  if (!assertSkillName(name)) return

  creating.value = true
  try {
    const body = `## 使用场景

${createForm.value.description || '（补充这个技能的使用场景）'}

## 用法

（补充具体用法与示例）
`
    await opencodeStore.upsertSkill(
      name,
      { name, description: createForm.value.description || '' },
      body
    )
    createDialogVisible.value = false
    ElMessage.success(`Skill "${name}" 创建成功`)
  } catch (e) {
    ElMessage.error('创建失败: ' + e.message)
  } finally {
    creating.value = false
  }
}

// 选择本地 SKILL.md 后用 FileReader 读出全文（不落盘，等「导入」按钮统一提交）
function onFileChange(event) {
  const file = event.target.files?.[0]
  if (!file) {
    resetImportFile()
    return
  }
  const reader = new FileReader()
  reader.onload = () => {
    importFileContent.value = String(reader.result || '')
    importFileName.value = file.name
  }
  reader.onerror = () => {
    ElMessage.error('读取文件失败')
    resetImportFile()
  }
  reader.readAsText(file)
}

// 导入本地 SKILL.md（importFile）：内容原样落盘为 skills/<id>/SKILL.md
async function doImportFile() {
  // 从「可用技能」行进入时 id 固定为 known.id；从「新建」进入时取表单名称
  const id = installTarget.value?.id || createForm.value.name.trim()
  if (!assertSkillName(id)) return
  if (!importFileContent.value) {
    ElMessage.warning('请先选择本地 SKILL.md 文件')
    return
  }

  creating.value = true
  try {
    await opencodeStore.importSkillFile(id, importFileContent.value)
    createDialogVisible.value = false
    ElMessage.success(`Skill "${id}" 导入成功`)
  } catch (e) {
    ElMessage.error('导入失败: ' + e.message)
  } finally {
    creating.value = false
  }
}

// 删除技能（二次确认；列表由 store 自动重拉）
async function confirmRemove(skill) {
  try {
    await ElMessageBox.confirm(
      `确定删除技能 "${skill.name}" 吗？将移除其目录及 SKILL.md 文件。`,
      '删除确认',
      { type: 'warning', confirmButtonText: '删除', cancelButtonText: '取消' }
    )
  } catch {
    return // 用户取消
  }
  try {
    await opencodeStore.removeSkill(skill.id)
    ElMessage.success(`Skill "${skill.name}" 已删除`)
  } catch (e) {
    ElMessage.error('删除失败: ' + e.message)
  }
}
</script>

<style scoped>
.skill-manager {
  max-width: 1200px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.header-actions {
  display: flex;
  gap: 10px;
  align-items: center;
}

.stats-bar {
  display: flex;
  gap: 10px;
  margin-bottom: 20px;
}

.skill-section {
  margin-bottom: 24px;
}

.section-title {
  margin: 0 0 10px;
  font-size: 15px;
}

.skill-name {
  display: flex;
  align-items: center;
  gap: 8px;
}

.install-actions {
  display: flex;
  gap: 10px;
  margin-top: 10px;
}

.path-code {
  word-break: break-all;
  padding: 2px 6px;
  font-size: 12px;
  color: #c7254e;
  background: #f9f2f4;
  border-radius: 3px;
}

/* 夜间模式：路径代码红系浅底转半透明红底，文字转浅红（html.dark 由 src/utils/theme.js 驱动） */
html.dark .path-code {
  color: #fca5a5;
  background: rgba(239, 68, 68, 0.16);
}
</style>
