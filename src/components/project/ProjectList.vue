<template>
  <div class="project-list">
    <!-- 过滤标签提示 -->
    <div v-if="techFilter" class="filter-banner">
      <el-alert type="info" :closable="false">
        <template #title>
          <div class="filter-info">
            <span>正在过滤: 技术栈包含 "{{ techFilter }}"</span>
            <el-button type="primary" link size="small" @click="clearTechFilter">
              清除过滤
            </el-button>
          </div>
        </template>
      </el-alert>
    </div>
    
    <!-- 未授权提示 -->
    <div v-if="!hasGranted" class="empty-state">
      <el-empty 
        description="需要授权访问 workspace 目录才能加载项目配置"
        :image-size="120"
      >
        <template #description>
          <p>点击下方按钮，选择 <strong>/Users/mac/.openclaw/workspace</strong> 目录</p>
          <p style="margin-top: 12px; color: #909399; font-size: 13px;">
            授权后页面将自动加载项目列表
          </p>
        </template>
        
        <el-button type="primary" @click="grantAccess">
          <el-icon><FolderOpened /></el-icon>
          授权访问
        </el-button>
      </el-empty>
    </div>
    
    <!-- 已授权，显示列表 -->
    <div v-else>
      <div class="list-header">
        <el-input
          v-model="searchQuery"
          placeholder="搜索项目..."
          clearable
          class="search-input"
        >
          <template #prefix>
            <el-icon><Search /></el-icon>
          </template>
        </el-input>
        
        <el-button type="primary" @click="createProject">
          <el-icon><Plus /></el-icon>
          新增项目
        </el-button>
      </div>
      
      <div class="list-content" v-loading="loading">
        <div class="project-grid" v-if="filteredProjects.length > 0">
          <ProjectCard
            v-for="project in filteredProjects"
            :key="project.name"
            :project="project"
            @click="openProject(project)"
            @edit="editProject(project)"
            @delete="confirmDelete(project)"
          />
        </div>
        
        <el-empty v-else description="暂无项目配置">
          <el-button type="primary" @click="createProject">创建第一个项目</el-button>
        </el-empty>
      </div>
    </div>
    
    <!-- 新增/编辑对话框 -->
    <el-dialog
      v-model="dialogVisible"
      :title="editingProject ? '编辑项目' : '新增项目'"
      width="500px"
    >
      <el-form :model="formData" label-width="100px">
        <el-form-item label="项目名称" required>
          <el-input v-model="formData.name" placeholder="如: rc" :disabled="!!editingProject" />
        </el-form-item>
        
        <el-form-item label="项目路径" required>
          <el-input v-model="formData.path" placeholder="/path/to/project">
            <template #append>
              <el-button @click="selectDirectory">选择</el-button>
            </template>
          </el-input>
        </el-form-item>
        
        <el-form-item label="技术栈">
          <el-input v-model="formData.techStack" placeholder="Java, Vue, Python" />
        </el-form-item>
        
        <el-form-item label="描述">
          <el-input v-model="formData.description" type="textarea" :rows="2" placeholder="项目描述" />
        </el-form-item>
      </el-form>
      
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveProject" :disabled="!formData.name || !formData.path">
          保存
        </el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Search, Plus, More, Upload, Download, UploadFilled, FolderOpened } from '@element-plus/icons-vue'
import ProjectCard from './ProjectCard.vue'
import { useOpenClawStore } from '../../stores/openclaw'

const router = useRouter()
const route = useRoute()
const store = useOpenClawStore()

const loading = ref(false)
const searchQuery = ref('')
const techFilter = ref('')  // 技术栈过滤条件
const dialogVisible = ref(false)
const editingProject = ref(null)
const projects = ref([])
const hasGranted = ref(false)

const formData = ref({
  name: '',
  path: '',
  techStack: '',
  description: ''
})

// 过滤后的项目列表
const filteredProjects = computed(() => {
  let result = projects.value
  
  // 技术栈过滤
  if (techFilter.value) {
    const tech = techFilter.value.toLowerCase()
    result = result.filter(p => 
      p.techStack?.toLowerCase().includes(tech)
    )
  }
  
  // 搜索关键词过滤
  if (searchQuery.value) {
    const query = searchQuery.value.toLowerCase()
    result = result.filter(p => 
      p.name?.toLowerCase().includes(query) ||
      p.path?.toLowerCase().includes(query) ||
      p.description?.toLowerCase().includes(query)
    )
  }
  
  return result
})

// 清除技术栈过滤
function clearTechFilter() {
  techFilter.value = ''
  // 清除 URL 参数
  router.replace({ path: '/project', query: {} })
}

// 授权访问
async function grantAccess() {
  try {
    await store.loadConfig()
    hasGranted.value = true
    ElMessage.success('授权成功')
    // 授权后自动加载项目
    await loadProjects()
  } catch (e) {
    console.error('授权失败:', e)
    if (e.name === 'AbortError') {
      ElMessage.info('已取消授权')
    } else {
      ElMessage.error('授权失败: ' + e.message)
    }
  }
}

// 加载项目列表
async function loadProjects() {
  if (!hasGranted.value) {
    ElMessage.warning('请先授权访问')
    return
  }
  
  loading.value = true
  try {
    const projectFiles = await store.loadProjectConfigs()
    projects.value = projectFiles || []
    console.log('Loaded projects:', projects.value.length)
  } catch (e) {
    console.error('Failed to load projects:', e)
    ElMessage.error('加载项目失败: ' + e.message)
    projects.value = []
  } finally {
    loading.value = false
  }
}

// 创建项目
function createProject() {
  editingProject.value = null
  formData.value = {
    name: '',
    path: '',
    techStack: '',
    description: ''
  }
  dialogVisible.value = true
}

// 编辑项目
function editProject(project) {
  editingProject.value = project
  formData.value = {
    name: project.name,
    path: project.path,
    techStack: project.techStack,
    description: project.description
  }
  dialogVisible.value = true
}

// 保存项目
async function saveProject() {
  try {
    const md = `# 项目配置 - ${formData.value.name}

## 基本信息

- **项目名称**: ${formData.value.name}
- **项目路径**: ${formData.value.path}
- **技术栈**: ${formData.value.techStack || '未设置'}
- **描述**: ${formData.value.description || '未设置'}
`
    
    await store.saveProjectConfig(formData.value.name, md)
    ElMessage.success('保存成功')
    dialogVisible.value = false
    loadProjects()
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}

// 删除项目
async function confirmDelete(project) {
  try {
    await ElMessageBox.confirm(`确定删除项目 "${project.name}"？`, '删除确认', { type: 'warning' })
    await store.deleteProjectConfig(project.name)
    ElMessage.success('删除成功')
    loadProjects()
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error('删除失败: ' + e.message)
    }
  }
}

// 打开项目详情
function openProject(project) {
  router.push(`/project/${project.name}`)
}

// 选择目录
async function selectDirectory() {
  try {
    const handle = await window.showDirectoryPicker()
    
    // File System API 只返回目录名，不返回完整路径
    // 需要用户手动补充完整路径
    const dirName = handle.name
    
    ElMessageBox.prompt(
      '请输入完整的项目路径（File System API 只能获取目录名）',
      '项目路径',
      {
        confirmButtonText: '确定',
        cancelButtonText: '取消',
        inputValue: `/Users/mac/WorkStation/${dirName}`,
        inputPlaceholder: '/Users/mac/WorkStation/your-project'
      }
    ).then(({ value }) => {
      formData.value.path = value
      if (!formData.value.name) {
        formData.value.name = dirName
      }
    }).catch(() => {
      // 取消
    })
  } catch (e) {
    if (e.name !== 'AbortError') {
      console.error(e)
    }
  }
}

onMounted(() => {
  // 检查是否已授权
  hasGranted.value = store.loaded
  if (hasGranted.value) {
    loadProjects()
  }
  
  // 从 URL 参数读取技术栈过滤条件
  if (route.query.tech) {
    techFilter.value = route.query.tech
  }
})

// 监听路由参数变化
watch(() => route.query.tech, (newTech) => {
  if (newTech) {
    techFilter.value = newTech
  } else {
    techFilter.value = ''
  }
})
</script>

<style scoped>
.project-list {
  height: 100%;
  display: flex;
  flex-direction: column;
}

.filter-banner {
  margin-bottom: 16px;
}

.filter-info {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.empty-state {
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
}

.list-header {
  display: flex;
  gap: 12px;
  margin-bottom: 20px;
  flex-shrink: 0;
}

.search-input {
  width: 300px;
}

.list-content {
  flex: 1;
  overflow-y: auto;
}

.project-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(350px, 1fr));
  gap: 16px;
}
</style>
