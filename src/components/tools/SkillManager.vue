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
      
      <el-empty v-if="!openclawStore.loaded" description="请先加载 OpenClaw 配置">
        <el-button type="primary" @click="$router.push('/dashboard')">前往仪表盘</el-button>
      </el-empty>
      
      <template v-else>
        <!-- 统计信息 -->
        <div class="stats-bar">
          <el-tag type="success">已安装: {{ installedSkills.length }}</el-tag>
          <el-tag type="info">可用: {{ availableSkills.length }}</el-tag>
          <el-tag>总计: {{ filteredSkills.length }} / {{ allSkills.length }}</el-tag>
        </div>
        
        <!-- 已安装的 Skills -->
        <div v-if="installedFiltered.length > 0" class="skill-section">
          <h3 class="section-title">✅ 已安装</h3>
          <el-table :data="installedFiltered" style="width: 100%">
            <el-table-column label="技能名称" min-width="180">
              <template #default="{ row }">
                <div class="skill-name">
                  <span class="name">{{ row.name }}</span>
                  <el-tag v-if="row.hasContent" size="small" type="success">有内容</el-tag>
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="description" label="描述" min-width="250" />
            <el-table-column prop="category" label="类别" width="100">
              <template #default="{ row }">
                <el-tag size="small">{{ row.category }}</el-tag>
              </template>
            </el-table-column>
            <el-table-column label="操作" width="120">
              <template #default="{ row }">
                <el-button size="small" @click="viewSkill(row)">查看</el-button>
              </template>
            </el-table-column>
          </el-table>
        </div>
        
        <!-- 可用的 Skills -->
        <div v-if="availableFiltered.length > 0" class="skill-section">
          <h3 class="section-title">📚 可用技能</h3>
          <el-table :data="availableFiltered" style="width: 100%">
            <el-table-column label="技能名称" min-width="180">
              <template #default="{ row }">
                <div class="skill-name">
                  <span class="name">{{ row.name }}</span>
                </div>
              </template>
            </el-table-column>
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
          <el-button @click="showClawHubDialog">从 ClawHub 安装</el-button>
        </div>
      </template>
    </el-card>
    
    <!-- Skill 详情对话框 -->
    <el-dialog v-model="skillDialogVisible" :title="currentSkill?.name" width="800px" top="5vh">
      <el-descriptions :column="2" border>
        <el-descriptions-item label="名称">{{ currentSkill?.name }}</el-descriptions-item>
        <el-descriptions-item label="类别">{{ currentSkill?.category }}</el-descriptions-item>
        <el-descriptions-item label="描述" :span="2">{{ currentSkill?.description }}</el-descriptions-item>
        <el-descriptions-item label="状态">
          <el-tag :type="currentSkill?.installed ? 'success' : 'info'">
            {{ currentSkill?.installed ? '已安装' : '未安装' }}
          </el-tag>
        </el-descriptions-item>
        <el-descriptions-item label="内容">
          <el-tag :type="currentSkill?.hasContent ? 'success' : 'warning'">
            {{ currentSkill?.hasContent ? '有内容' : '无内容' }}
          </el-tag>
        </el-descriptions-item>
      </el-descriptions>
      
      <div v-if="currentSkill?.content" class="skill-content-preview">
        <h4>SKILL.md 内容预览</h4>
        <pre class="content-box">{{ currentSkill?.content?.slice(0, 2000) }}{{ currentSkill?.content?.length > 2000 ? '\n\n... (内容已截断)' : '' }}</pre>
      </div>
      
      <template #footer>
        <el-button @click="skillDialogVisible = false">关闭</el-button>
      </template>
    </el-dialog>
    
    <!-- 创建 Skill 对话框 -->
    <el-dialog v-model="createDialogVisible" title="新建 Skill" width="600px">
      <el-form :model="createForm" label-width="100px">
        <el-form-item label="Skill 名称" required>
          <el-input v-model="createForm.name" placeholder="my-skill-name（使用小写字母和连字符）" />
        </el-form-item>
        <el-form-item label="描述">
          <el-input v-model="createForm.description" type="textarea" :rows="2" placeholder="Skill 的功能描述" />
        </el-form-item>
        <el-form-item label="类别">
          <el-select v-model="createForm.category" style="width: 100%">
            <el-option label="开发" value="开发" />
            <el-option label="自动化" value="自动化" />
            <el-option label="文档" value="文档" />
            <el-option label="系统" value="系统" />
            <el-option label="文本" value="文本" />
            <el-option label="研究" value="研究" />
            <el-option label="飞书" value="飞书" />
            <el-option label="其他" value="其他" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="doCreateSkill" :loading="creating">创建</el-button>
      </template>
    </el-dialog>
    
    <!-- ClawHub 安装对话框 -->
    <el-dialog v-model="clawhubDialogVisible" title="从 ClawHub 安装" width="600px">
      <el-form :model="clawhubForm" label-width="100px">
        <el-form-item label="Skill 名称" required>
          <el-input v-model="clawhubForm.name" placeholder="输入 Skill 名称" />
        </el-form-item>
        <el-alert type="info" :closable="false" style="margin-bottom: 15px">
          <p>ClawHub 是 OpenClaw 的 Skills 市场。</p>
          <p style="margin-top: 8px; color: #909399;">
            访问 <a href="https://clawhub.com" target="_blank">clawhub.com</a> 浏览可用的 Skills
          </p>
        </el-alert>
        <el-form-item label="安装命令">
          <el-input :value="installCommand" readonly>
            <template #append>
              <el-button @click="copyInstallCommand">复制</el-button>
            </template>
          </el-input>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="clawhubDialogVisible = false">关闭</el-button>
        <el-button type="primary" @click="markInstalledFromClawHub" :loading="installing">
          我已安装，刷新列表
        </el-button>
      </template>
    </el-dialog>
    
    <!-- 安装提示对话框 -->
    <el-dialog v-model="installTipVisible" title="安装 Skill" width="550px">
      <el-alert type="info" :closable="false" style="margin-bottom: 15px">
        <template #title>
          <strong>{{ selectedSkill?.name }}</strong> - {{ selectedSkill?.description }}
        </template>
      </el-alert>
      
      <p style="margin-bottom: 12px; color: #606266;">在终端运行以下命令安装：</p>
      
      <div class="install-commands">
        <div class="command-item">
          <span class="command-label">方式 1 - ClawHub：</span>
          <code class="command-code">clawhub install {{ selectedSkill?.name }}</code>
          <el-button size="small" @click="copyCmd(`clawhub install ${selectedSkill?.name}`)">复制</el-button>
        </div>
        <div class="command-item">
          <span class="command-label">方式 2 - Python 脚本：</span>
          <code class="command-code">python3 ~/.openclaw/workspace/tools/skill-manager.py install {{ selectedSkill?.name }}</code>
          <el-button size="small" @click="copyCmd(`python3 ~/.openclaw/workspace/tools/skill-manager.py install ${selectedSkill?.name}`)">复制</el-button>
        </div>
        <div class="command-item">
          <span class="command-label">方式 3 - 手动创建：</span>
          <code class="command-code">mkdir -p ~/.openclaw/skills/{{ selectedSkill?.name }}</code>
          <el-button size="small" @click="copyCmd(`mkdir -p ~/.openclaw/skills/${selectedSkill?.name}`)">复制</el-button>
        </div>
      </div>
      
      <template #footer>
        <el-button @click="installTipVisible = false">关闭</el-button>
        <el-button type="primary" @click="markAsInstalled">我已安装，刷新列表</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage } from 'element-plus'
import { Search, Refresh } from '@element-plus/icons-vue'

const openclawStore = useOpenClawStore()

// 搜索和刷新
const searchQuery = ref('')
const refreshing = ref(false)

// 对话框状态
const skillDialogVisible = ref(false)
const createDialogVisible = ref(false)
const clawhubDialogVisible = ref(false)
const installTipVisible = ref(false)

// 当前选中的数据
const currentSkill = ref(null)
const selectedSkill = ref(null)

// 创建表单
const creating = ref(false)
const createForm = ref({
  name: '',
  description: '',
  category: '其他'
})

// ClawHub 表单
const installing = ref(false)
const clawhubForm = ref({
  name: ''
})

// 安装命令
const installCommand = computed(() => 
  `clawhub install ${clawhubForm.value.name || 'skill-name'}`
)

// 所有技能
const allSkills = computed(() => openclawStore.skills || [])

// 已安装的技能
const installedSkills = computed(() => allSkills.value.filter(s => s.installed))

// 可用的技能（未安装）
const availableSkills = computed(() => allSkills.value.filter(s => !s.installed))

// 筛选后的技能
const filteredSkills = computed(() => {
  if (!searchQuery.value.trim()) {
    return allSkills.value
  }
  const q = searchQuery.value.toLowerCase()
  return allSkills.value.filter(skill => 
    skill.name.toLowerCase().includes(q) ||
    (skill.description || '').toLowerCase().includes(q) ||
    (skill.category || '').toLowerCase().includes(q)
  )
})

// 筛选后的已安装技能
const installedFiltered = computed(() => 
  filteredSkills.value.filter(s => s.installed)
)

// 筛选后的可用技能
const availableFiltered = computed(() => 
  filteredSkills.value.filter(s => !s.installed)
)

// 刷新技能列表
async function refreshSkills() {
  refreshing.value = true
  try {
    await openclawStore.loadSkills()
    ElMessage.success(`已刷新，共 ${allSkills.value.length} 个技能`)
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

// 显示安装提示对话框
function showInstallDialog(skill) {
  selectedSkill.value = skill
  installTipVisible.value = true
}

// 显示创建对话框
function showCreateDialog() {
  createForm.value = { name: '', description: '', category: '其他' }
  createDialogVisible.value = true
}

// 显示 ClawHub 对话框
function showClawHubDialog() {
  clawhubForm.value = { name: '' }
  clawhubDialogVisible.value = true
}

// 复制命令
async function copyCmd(cmd) {
  try {
    await navigator.clipboard.writeText(cmd)
    ElMessage.success('已复制到剪贴板')
  } catch (e) {
    ElMessage.error('复制失败')
  }
}

// 复制安装命令
async function copyInstallCommand() {
  await copyCmd(installCommand.value)
}

// 创建新 Skill
async function doCreateSkill() {
  if (!createForm.value.name) {
    ElMessage.warning('请输入 Skill 名称')
    return
  }
  
  if (!/^[a-z0-9-]+$/.test(createForm.value.name)) {
    ElMessage.warning('名称只能包含小写字母、数字和连字符')
    return
  }
  
  creating.value = true
  try {
    const skillName = createForm.value.name
    const skillContent = `# ${skillName}

## Description

${createForm.value.description || '这是一个新的 Skill'}

## Usage

使用场景说明...

## Examples

\`\`\`
示例代码
\`\`\`

## Notes

注意事项...

---
Created at: ${new Date().toISOString()}
`
    
    await openclawStore.saveSkillFile(`${skillName}/SKILL.md`, skillContent)
    
    createDialogVisible.value = false
    ElMessage.success(`Skill "${skillName}" 创建成功`)
    await refreshSkills()
  } catch (e) {
    ElMessage.error('创建失败: ' + e.message)
  } finally {
    creating.value = false
  }
}

// 从 ClawHub 标记为已安装
async function markInstalledFromClawHub() {
  clawhubDialogVisible.value = false
  ElMessage.info(`请在终端运行: ${installCommand.value}`)
  await refreshSkills()
}

// 标记为已安装
async function markAsInstalled() {
  installTipVisible.value = false
  await refreshSkills()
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
}

.stats-bar {
  display: flex;
  gap: 12px;
  margin-bottom: 20px;
}

.skill-section {
  margin-bottom: 30px;
}

.section-title {
  font-size: 16px;
  font-weight: 600;
  color: #303133;
  margin-bottom: 12px;
  padding-bottom: 8px;
  border-bottom: 2px solid #409eff;
}

.skill-name {
  display: flex;
  align-items: center;
  gap: 8px;
}

.skill-name .name {
  font-weight: 600;
  font-size: 14px;
}

.skill-content-preview {
  margin-top: 20px;
}

.skill-content-preview h4 {
  font-size: 14px;
  color: #606266;
  margin-bottom: 10px;
}

.content-box {
  background: #f5f7fa;
  padding: 16px;
  border-radius: 8px;
  font-size: 12px;
  line-height: 1.6;
  max-height: 400px;
  overflow-y: auto;
  white-space: pre-wrap;
  word-wrap: break-word;
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
}

.install-actions {
  margin-top: 20px;
  padding-top: 20px;
  border-top: 1px solid #e4e7ed;
  display: flex;
  gap: 12px;
}

.install-commands {
  margin-top: 15px;
}

.command-item {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 10px;
  padding: 10px;
  background: #f5f7fa;
  border-radius: 6px;
}

.command-label {
  font-weight: 600;
  color: #606266;
  min-width: 120px;
}

.command-code {
  flex: 1;
  background: #e9ecef;
  padding: 8px 12px;
  border-radius: 4px;
  font-family: 'Monaco', 'Menlo', monospace;
  font-size: 13px;
}
</style>
