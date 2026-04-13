<template>
  <div class="project-detail">
    <div class="detail-header">
      <el-button text @click="goBack">
        <el-icon><ArrowLeft /></el-icon>
        返回列表
      </el-button>
      <span class="project-title">{{ formData.name || '项目详情' }}</span>
      <div class="header-actions">
        <el-button size="small" @click="handleCommand('export')">
          <el-icon><Download /></el-icon>
          导出
        </el-button>
        <el-button size="small" type="danger" @click="handleCommand('delete')">
          <el-icon><Delete /></el-icon>
          删除
        </el-button>
      </div>
    </div>
    
    <div class="detail-content" v-loading="loading">
      <el-alert
        v-if="hasChanges"
        title="有未保存的修改"
        type="warning"
        :closable="false"
        show-icon
        class="change-alert"
      >
        <template #default>
          <span>您修改了项目配置，请记得保存</span>
        </template>
      </el-alert>
      
      <el-tabs v-model="activeTab" @tab-change="handleTabChange">
        <el-tab-pane label="基本信息" name="basic">
          <el-form 
            ref="basicFormRef"
            :model="formData" 
            :rules="formRules"
            label-width="120px"
            @change="markChanged"
          >
            <el-form-item label="项目名称" prop="name">
              <el-input v-model="formData.name" disabled>
                <template #append>
                  <el-tag type="info" size="small">不可修改</el-tag>
                </template>
              </el-input>
            </el-form-item>
            
            <el-form-item label="项目路径" prop="path">
              <el-input v-model="formData.path" placeholder="选择或输入项目路径">
                <template #append>
                  <el-button @click="selectPath">
                    <el-icon><FolderOpened /></el-icon>
                    选择
                  </el-button>
                </template>
              </el-input>
            </el-form-item>
            
            <el-form-item label="技术栈">
              <el-select 
                v-model="techStackList" 
                multiple 
                filterable 
                allow-create
                default-first-option
                placeholder="选择或输入技术栈"
                style="width: 100%"
              >
                <el-option label="Java" value="Java" />
                <el-option label="Spring Boot" value="Spring Boot" />
                <el-option label="Vue" value="Vue" />
                <el-option label="React" value="React" />
                <el-option label="TypeScript" value="TypeScript" />
                <el-option label="JavaScript" value="JavaScript" />
                <el-option label="Python" value="Python" />
                <el-option label="Go" value="Go" />
                <el-option label="Rust" value="Rust" />
              </el-select>
            </el-form-item>
            
            <el-form-item label="项目描述">
              <el-input 
                v-model="formData.description" 
                type="textarea" 
                :rows="3"
                maxlength="200"
                show-word-limit
                placeholder="简要描述项目的用途和功能"
              />
            </el-form-item>
          </el-form>
        </el-tab-pane>
        
        <el-tab-pane label="代码规范" name="rules">
          <el-form :model="formData" label-width="120px" @change="markChanged">
            <el-form-item label="Commit 格式">
              <el-input 
                v-model="formData.commitFormat" 
                placeholder="PRxxxxx:类型:描述"
              >
                <template #append>
                  <el-button @click="showFormatHelp('commit')">示例</el-button>
                </template>
              </el-input>
              <div class="form-help">
                <el-tag size="small" type="info">例如: PR2263:feat:添加新功能</el-tag>
              </div>
            </el-form-item>
            
            <el-form-item label="分支命名">
              <el-input 
                v-model="formData.branchPattern" 
                placeholder="BRANCH_PRxxxx"
              >
                <template #append>
                  <el-button @click="showFormatHelp('branch')">示例</el-button>
                </template>
              </el-input>
              <div class="form-help">
                <el-tag size="small" type="info">例如: BRANCH_PR2263_lzk</el-tag>
              </div>
            </el-form-item>
            
            <el-form-item label="Tag 格式">
              <el-input 
                v-model="formData.tagFormat" 
                placeholder="RC_PRxxxx_N"
              >
                <template #append>
                  <el-button @click="showFormatHelp('tag')">示例</el-button>
                </template>
              </el-input>
              <div class="form-help">
                <el-tag size="small" type="info">例如: RC_PR2263_1</el-tag>
              </div>
            </el-form-item>
            
            <el-form-item label="特殊规则">
              <el-checkbox-group v-model="formData.specialRules">
                <el-checkbox label="修改后必须编译验证" />
                <el-checkbox label="等待用户确认后提交" />
                <el-checkbox label="自动扫描代码获取最新逻辑" />
                <el-checkbox label="禁止添加不必要的依赖" />
                <el-checkbox label="提交前运行测试" />
                <el-checkbox label="需要代码审查" />
                <el-checkbox label="强制代码风格检查" />
                <el-checkbox label="禁止直接修改核心模块" />
                <el-checkbox label="接口变更需同步文档" />
                <el-checkbox label="数据库变更需审批" />
                <el-checkbox label="敏感信息禁止硬编码" />
                <el-checkbox label="新功能需添加单元测试" />
              </el-checkbox-group>
            </el-form-item>
            
            <el-form-item label="编译要求">
              <el-checkbox-group v-model="formData.compileRules">
                <el-checkbox label="每次修改后编译" />
                <el-checkbox label="编译失败自动修复" />
                <el-checkbox label="编译警告视为错误" />
                <el-checkbox label="指定编译命令" />
              </el-checkbox-group>
            </el-form-item>
            
            <el-form-item label="提交限制">
              <el-checkbox-group v-model="formData.commitRules">
                <el-checkbox label="禁止空提交消息" />
                <el-checkbox label="必须关联 Issue" />
                <el-checkbox label="单次提交限制文件数" />
                <el-checkbox label="禁止大文件提交" />
              </el-checkbox-group>
            </el-form-item>
            
            <el-form-item label="分支策略">
              <el-checkbox-group v-model="formData.branchRules">
                <el-checkbox label="禁止直接提交 master" />
                <el-checkbox label="必须从 master 创建分支" />
                <el-checkbox label="分支需定期同步 master" />
                <el-checkbox label="合并前需 Squash" />
              </el-checkbox-group>
            </el-form-item>
          </el-form>
        </el-tab-pane>
        
        <el-tab-pane label="Git 信息" name="git">
          <GitInfoPanel 
            v-if="gitInfo"
            :git-info="gitInfo"
            :project-name="formData.name"
            @refresh="refreshGit"
            @select-path="selectPath"
          />
          
          <el-empty v-else description="该目录不是 Git 仓库">
            <el-button type="primary" @click="selectPath">
              <el-icon><FolderOpened /></el-icon>
              选择项目目录
            </el-button>
          </el-empty>
        </el-tab-pane>
        
        <el-tab-pane label="相关链接" name="links">
          <el-form :model="formData" label-width="120px" @change="markChanged">
            <el-form-item label="Jenkins">
              <el-input 
                v-model="formData.jenkinsUrl" 
                placeholder="https://jenkins.example.com/job/project"
              >
                <template #prepend>
                  <el-icon><Link /></el-icon>
                </template>
                <template #append>
                  <el-button 
                    v-if="formData.jenkinsUrl" 
                    @click="openUrl(formData.jenkinsUrl)"
                  >
                    打开
                  </el-button>
                </template>
              </el-input>
            </el-form-item>
            
            <el-form-item label="GitLab">
              <el-input 
                v-model="formData.gitlabUrl" 
                placeholder="https://gitlab.example.com/group/project"
              >
                <template #prepend>
                  <el-icon><Link /></el-icon>
                </template>
                <template #append>
                  <el-button 
                    v-if="formData.gitlabUrl" 
                    @click="openUrl(formData.gitlabUrl)"
                  >
                    打开
                  </el-button>
                </template>
              </el-input>
            </el-form-item>
            
            <el-form-item label="其他链接">
              <el-input 
                v-model="formData.otherLinks" 
                type="textarea" 
                :rows="3"
                placeholder="每行一个链接"
              />
            </el-form-item>
          </el-form>
        </el-tab-pane>
        
        <el-tab-pane label="预览" name="preview">
          <div class="preview-content">
            <pre>{{ previewMd }}</pre>
            <div class="preview-actions">
              <el-button @click="copyMd">
                <el-icon><CopyDocument /></el-icon>
                复制
              </el-button>
              <el-button @click="downloadMd">
                <el-icon><Download /></el-icon>
                下载
              </el-button>
            </div>
          </div>
        </el-tab-pane>
      </el-tabs>
    </div>
    
    <div class="detail-footer">
      <el-button @click="handleCommand('reset')" :disabled="!hasChanges">
        <el-icon><RefreshRight /></el-icon>
        重置
      </el-button>
      <el-button type="primary" @click="save" :disabled="!hasChanges" :loading="saving">
        <el-icon><Check /></el-icon>
        保存修改
      </el-button>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage, ElMessageBox } from 'element-plus'
import { 
  ArrowLeft, MoreFilled, Download, Delete, FolderOpened,
  Refresh, Link, CopyDocument, Check, RefreshRight
} from '@element-plus/icons-vue'
import GitCommitTree from './GitCommitTree.vue'
import GitInfoPanel from './GitInfoPanel.vue'

const router = useRouter()
const route = useRoute()
const store = useOpenClawStore()

const loading = ref(false)
const saving = ref(false)
const hasChanges = ref(false)
const activeTab = ref('basic')
const gitInfo = ref(null)
const basicFormRef = ref(null)

const formData = ref({
  name: '',
  path: '',
  techStack: '',
  description: '',
  commitFormat: '',
  branchPattern: '',
  tagFormat: '',
  specialRules: [],
  compileRules: [],
  commitRules: [],
  branchRules: [],
  jenkinsUrl: '',
  gitlabUrl: '',
  otherLinks: ''
})

// 原始数据（用于重置）
const originalData = ref({})

// 原始文件内容（用于预览完整文件）
const originalFileContent = ref('')

// 表单验证规则
const formRules = {
  name: [
    { required: true, message: '请输入项目名称', trigger: 'blur' }
  ],
  path: [
    { required: true, message: '请输入项目路径', trigger: 'blur' }
  ]
}

// 技术栈列表
const techStackList = computed({
  get: () => formData.value.techStack ? formData.value.techStack.split(',').map(t => t.trim()) : [],
  set: (val) => {
    formData.value.techStack = val.join(', ')
    markChanged()
  }
})

// 预览 Markdown - 显示完整的原始文件内容
const previewMd = computed(() => {
  // 如果有修改，显示合并后的内容（原始内容 + 表单修改部分）
  if (hasChanges.value) {
    return generateFullMd()
  }
  // 否则显示原始文件内容
  return originalFileContent.value || generateProjectMd()
})

// 从路由获取项目名称
const projectName = route.params.name

// 返回列表
function goBack() {
  if (hasChanges.value) {
    ElMessageBox.confirm('有未保存的修改，确定离开？', '确认', {
      type: 'warning'
    }).then(() => {
      router.push('/project')
    }).catch(() => {})
  } else {
    router.push('/project')
  }
}

// 标记为已修改
function markChanged() {
  hasChanges.value = true
}

// 加载项目详情
async function loadProject() {
  loading.value = true
  try {
    console.log('Loading project:', projectName)
    const content = await store.loadProjectConfig(projectName)
    
    if (!content) {
      ElMessage.error('项目不存在')
      router.push('/project')
      return
    }
    
    // 保存原始文件内容
    originalFileContent.value = content
    
    console.log('Project content loaded, parsing...')
    parseProjectMd(content)
    
    console.log('Parsed data:', formData.value)
    
    originalData.value = JSON.parse(JSON.stringify(formData.value))
    hasChanges.value = false
    
    // 加载 Git 信息
    await loadGitInfo()
  } catch (e) {
    console.error('Failed to load project:', e)
    ElMessage.error('加载失败: ' + e.message)
  } finally {
    loading.value = false
  }
}

// 解析 md 内容
function parseProjectMd(content) {
  const lines = content.split('\n')
  let currentSection = ''
  
  for (const line of lines) {
    const trimmed = line.trim()
    
    // 检测章节
    if (trimmed.startsWith('## ')) {
      currentSection = trimmed.replace('## ', '').trim()
      continue
    }
    
    // 解析键值对
    if (trimmed.startsWith('- **')) {
      const colonIndex = trimmed.indexOf(':')
      if (colonIndex === -1) continue
      
      const key = trimmed.substring(2, colonIndex).trim() // 去掉 `- **`
      const value = trimmed.substring(colonIndex + 1).trim()
      
      // 根据键名设置值
      if (key.includes('项目名称')) {
        formData.value.name = value
      } else if (key.includes('项目路径')) {
        formData.value.path = value
      } else if (key.includes('技术栈')) {
        formData.value.techStack = value
      } else if (key.includes('描述') && !key.includes('项目')) {
        formData.value.description = value
      } else if (key.includes('Commit 格式')) {
        formData.value.commitFormat = value
      } else if (key.includes('分支命名')) {
        formData.value.branchPattern = value
      } else if (key.includes('Tag 格式')) {
        formData.value.tagFormat = value
      } else if (key.includes('Jenkins')) {
        formData.value.jenkinsUrl = value
      } else if (key.includes('GitLab')) {
        formData.value.gitlabUrl = value
      }
    } else if (trimmed.startsWith('- ') && !trimmed.startsWith('- **')) {
      // 解析列表项规则
      const rule = trimmed.substring(2).trim()
      if (!rule) continue
      
      // 根据当前章节归类规则
      if (currentSection.includes('特殊规则')) {
        if (!formData.value.specialRules.includes(rule)) {
          formData.value.specialRules.push(rule)
        }
      } else if (currentSection.includes('编译要求')) {
        if (!formData.value.compileRules.includes(rule)) {
          formData.value.compileRules.push(rule)
        }
      } else if (currentSection.includes('提交限制')) {
        if (!formData.value.commitRules.includes(rule)) {
          formData.value.commitRules.push(rule)
        }
      } else if (currentSection.includes('分支策略')) {
        if (!formData.value.branchRules.includes(rule)) {
          formData.value.branchRules.push(rule)
        }
      }
    }
  }
}

// 加载 Git 信息（从真实 API）
async function loadGitInfo() {
  if (!formData.value.path) {
    gitInfo.value = null
    return
  }
  
  try {
    // 调用真实 API 获取 Git 信息
    const response = await fetch(`/api/git/info?path=${encodeURIComponent(formData.value.path)}`)
    
    if (!response.ok) {
      throw new Error(`HTTP error! status: ${response.status}`)
    }
    
    const data = await response.json()
    
    gitInfo.value = {
      branch: data.branch || '',
      lastCommit: data.lastCommit || '',
      status: data.status || '',
      updated: new Date().toLocaleString('zh-CN', {
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit'
      })
    }
  } catch (e) {
    console.error('Failed to load git info:', e)
    gitInfo.value = null
  }
}

// 刷新 Git 信息
async function refreshGit() {
  await loadGitInfo()
  ElMessage.success('Git 信息已刷新')
}

// 选择路径
async function selectPath() {
  try {
    const handle = await window.showDirectoryPicker({ mode: 'read' })
    
    // File System API 只返回目录名，不返回完整路径
    // 需要用户手动补充完整路径
    const dirName = handle.name
    
    ElMessageBox.prompt(
      '请输入完整的项目路径（File System API 只能获取目录名）',
      '项目路径',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        inputValue: formData.value.path || `/Users/mac/WorkStation/${dirName}`,
        inputPlaceholder: '/Users/mac/WorkStation/your-project'
      }
    ).then(({ value }) => {
      formData.value.path = value
      markChanged()
      loadGitInfo()
    }).catch(() => {
      // 取消
    })
  } catch (e) {
    if (e.name !== 'AbortError') {
      ElMessage.info('选择取消')
    }
  }
}

// Tab 切换处理
function handleTabChange(tab) {
  if (tab === 'git') {
    loadGitInfo()
  }
}

// 显示格式帮助
function showFormatHelp(type) {
  const helps = {
    commit: '格式: PRxxxx:类型:描述\n类型: feat(新功能)/fix(修复)/docs(文档)/refactor(重构)',
    branch: '格式: BRANCH_PRxxxx_后缀\n示例: BRANCH_PR2263_lzk',
    tag: '格式: RC_PRxxxx_N\nN 为版本序号，从 1 开始'
  }
  ElMessage.info(helps[type])
}

// 打开 URL
function openUrl(url) {
  if (url) {
    window.open(url, '_blank')
  }
}

// 处理命令
async function handleCommand(command) {
  switch (command) {
    case 'export':
      await exportProject()
      break
    case 'reset':
      await resetProject()
      break
    case 'delete':
      await deleteProject()
      break
  }
}

// 导出
async function exportProject() {
  const md = generateProjectMd()
  downloadFile(md, `${formData.value.name}.md`)
  ElMessage.success('导出成功')
}

// 重置
async function resetProject() {
  try {
    await ElMessageBox.confirm('确定重置所有修改？', '重置确认')
    
    formData.value = JSON.parse(JSON.stringify(originalData.value))
    hasChanges.value = false
    ElMessage.success('已重置')
  } catch (e) {
    // 取消重置
  }
}

// 删除
async function deleteProject() {
  try {
    await ElMessageBox.confirm(
      `确定删除项目 "${formData.value.name}"？此操作不可恢复。`,
      '删除确认',
      { type: 'warning' }
    )
    
    await store.deleteProjectConfig(formData.value.name)
    ElMessage.success('删除成功')
    router.push('/project')
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error('删除失败: ' + e.message)
    }
  }
}

// 保存
async function save() {
  // 检查表单引用
  if (!basicFormRef.value) {
    ElMessage.warning('表单未初始化')
    return
  }
  
  // 验证表单
  try {
    await basicFormRef.value.validate()
  } catch (e) {
    activeTab.value = 'basic'
    ElMessage.warning('请填写必填项')
    return
  }
  
  // 检查必填字段
  if (!formData.value.name || !formData.value.path) {
    activeTab.value = 'basic'
    ElMessage.warning('项目名称和路径为必填项')
    return
  }
  
  saving.value = true
  try {
    // 使用完整内容（保留其他章节）
    const md = generateFullMd()
    console.log('Saving project config:', formData.value.name)
    console.log('Generated MD:', md)
    
    await store.saveProjectConfig(formData.value.name, md)
    
    // 更新原始内容，避免下次预览显示旧内容
    originalFileContent.value = md
    
    originalData.value = JSON.parse(JSON.stringify(formData.value))
    hasChanges.value = false
    ElMessage.success('保存成功')
  } catch (e) {
    console.error('Save failed:', e)
    ElMessage.error('保存失败: ' + e.message)
  } finally {
    saving.value = false
  }
}

// 生成 md 内容
function generateProjectMd() {
  let md = `# 项目配置 - ${formData.value.name}

## 基本信息

- **项目名称**: ${formData.value.name}
- **项目路径**: ${formData.value.path}
- **技术栈**: ${formData.value.techStack || '未设置'}
- **描述**: ${formData.value.description || '未设置'}

## 代码规范

- **Commit 格式**: ${formData.value.commitFormat || '未设置'}
- **分支命名**: ${formData.value.branchPattern || '未设置'}
- **Tag 格式**: ${formData.value.tagFormat || '未设置'}

## 特殊规则
${formData.value.specialRules.length > 0 
  ? formData.value.specialRules.map(r => `- ${r}`).join('\n') 
  : '- 暂无特殊规则'}

## 编译要求
${formData.value.compileRules.length > 0 
  ? formData.value.compileRules.map(r => `- ${r}`).join('\n') 
  : '- 暂无特殊要求'}

## 提交限制
${formData.value.commitRules.length > 0 
  ? formData.value.commitRules.map(r => `- ${r}`).join('\n') 
  : '- 暂无特殊限制'}

## 分支策略
${formData.value.branchRules.length > 0 
  ? formData.value.branchRules.map(r => `- ${r}`).join('\n') 
  : '- 暂无特殊策略'}

## 相关链接
- **Jenkins**: ${formData.value.jenkinsUrl || '未设置'}
- **GitLab**: ${formData.value.gitlabUrl || '未设置'}
- **其他**: ${formData.value.otherLinks || '未设置'}
`
  return md
}

// 生成完整的 md 内容（保留原始文件中的其他章节）
function generateFullMd() {
  if (!originalFileContent.value) {
    return generateProjectMd()
  }
  
  // 需要被替换的章节列表
  const editableSections = [
    '## 基本信息',
    '## 代码规范', 
    '## 特殊规则',
    '## 编译要求',
    '## 提交限制',
    '## 分支策略',
    '## 相关链接'
  ]
  
  // 生成新的可编辑部分
  const newEditablePart = generateProjectMd()
  
  // 解析原始文件，找到非编辑章节
  const lines = originalFileContent.value.split('\n')
  const otherSections = []
  let currentSection = null
  let currentContent = []
  
  for (const line of lines) {
    // 检测章节标题
    if (line.startsWith('## ')) {
      // 保存上一个章节
      if (currentSection !== null && !editableSections.includes(currentSection)) {
        otherSections.push({
          title: currentSection,
          content: currentContent.join('\n')
        })
      }
      
      currentSection = line.trim()
      currentContent = [line]
      
      // 如果是可编辑章节，跳过
      if (editableSections.includes(currentSection)) {
        currentSection = 'skip'
      }
    } else if (currentSection !== 'skip' && currentSection !== null) {
      currentContent.push(line)
    }
  }
  
  // 保存最后一个非编辑章节
  if (currentSection !== 'skip' && currentSection !== null && !editableSections.includes(currentSection)) {
    otherSections.push({
      title: currentSection,
      content: currentContent.join('\n')
    })
  }
  
  // 合并：新的可编辑部分 + 保留的其他章节
  let result = newEditablePart
  
  for (const section of otherSections) {
    result += '\n' + section.content
  }
  
  return result
}

// 复制 MD
function copyMd() {
  navigator.clipboard.writeText(previewMd.value)
  ElMessage.success('已复制到剪贴板')
}

// 下载 MD
function downloadMd() {
  downloadFile(previewMd.value, `${formData.value.name}.md`)
}

// 下载文件
function downloadFile(content, filename) {
  const blob = new Blob([content], { type: 'text/markdown' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

// 监听表单变化
watch(formData, () => {
  hasChanges.value = JSON.stringify(formData.value) !== JSON.stringify(originalData.value)
}, { deep: true })

onMounted(() => {
  loadProject()
})
</script>

<style scoped>
.project-detail {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.detail-header {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-bottom: 20px;
  flex-shrink: 0;
}

.project-title {
  font-size: 20px;
  font-weight: 600;
  color: #1f2937;
  flex: 1;
}

.header-actions {
  display: flex;
  gap: 8px;
}

.detail-content {
  flex: 1;
  background: #fff;
  border-radius: 8px;
  padding: 20px;
  overflow-y: auto;
}

.change-alert {
  margin-bottom: 16px;
}

.git-info {
  margin-bottom: 20px;
}

.info-card {
  background: #f9fafb;
  border-radius: 8px;
  padding: 16px;
  margin-bottom: 16px;
}

.info-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid #e5e7eb;
}

.info-title {
  font-size: 14px;
  font-weight: 500;
  color: #1f2937;
}

.info-row {
  display: flex;
  align-items: center;
  padding: 8px 0;
}

.info-row:not(:last-child) {
  border-bottom: 1px solid #e5e7eb;
}

.info-label {
  width: 100px;
  font-size: 13px;
  color: #6b7280;
  flex-shrink: 0;
}

.info-value {
  font-size: 13px;
  color: #1f2937;
  flex: 1;
}

.info-value.branch {
  color: #3b82f6;
  background: #eff6ff;
  padding: 2px 8px;
  border-radius: 4px;
  font-family: 'SF Mono', Monaco, monospace;
}

.info-value.commit {
  font-family: 'SF Mono', Monaco, monospace;
  color: #6b7280;
}

.form-help {
  margin-top: 8px;
}

.preview-content {
  background: #f9fafb;
  border-radius: 8px;
  padding: 16px;
}

.preview-content pre {
  margin: 0;
  white-space: pre-wrap;
  word-wrap: break-word;
  font-family: 'SF Mono', Monaco, monospace;
  font-size: 12px;
  color: #374151;
}

.preview-actions {
  display: flex;
  gap: 8px;
  margin-top: 16px;
  padding-top: 16px;
  border-top: 1px solid #e5e7eb;
}

.detail-footer {
  display: flex;
  justify-content: flex-end;
  gap: 12px;
  padding-top: 20px;
  border-top: 1px solid #e5e7eb;
  flex-shrink: 0;
}

:deep(.el-tabs__content) {
  padding: 20px 0;
}

:deep(.el-checkbox-group) {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
</style>
