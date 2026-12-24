<template>
  <div class="project-config">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🔄 项目级配置</span>
        </div>
      </template>
      
      <el-form :model="project" label-width="120px">
        <el-form-item label="项目路径">
          <el-input v-model="project.path" placeholder="/path/to/project">
            <template #append>
              <el-button @click="selectProject">选择目录</el-button>
            </template>
          </el-input>
        </el-form-item>
        
        <el-form-item label="项目名称">
          <el-input v-model="project.name" placeholder="项目名称" />
        </el-form-item>
        
        <el-form-item label="项目描述">
          <el-input v-model="project.description" type="textarea" :rows="3" placeholder="项目背景和业务说明" />
        </el-form-item>
        
        <el-form-item label="技术栈">
          <el-checkbox-group v-model="project.techStack">
            <el-checkbox label="Java" />
            <el-checkbox label="Python" />
            <el-checkbox label="JavaScript" />
            <el-checkbox label="TypeScript" />
            <el-checkbox label="Go" />
            <el-checkbox label="Rust" />
          </el-checkbox-group>
        </el-form-item>
        
        <el-form-item label="Commit 格式">
          <el-input v-model="project.commitFormat" placeholder="PRxxxxx:类型:描述" />
        </el-form-item>
        
        <el-form-item label="分支命名">
          <el-input v-model="project.branchPattern" placeholder="BRANCH_PRxxxx" />
        </el-form-item>
        
        <el-form-item label="特殊规则">
          <el-checkbox-group v-model="project.rules">
            <el-checkbox label="修改后必须编译验证" />
            <el-checkbox label="等待用户确认后提交" />
            <el-checkbox label="自动扫描代码获取最新逻辑" />
            <el-checkbox label="禁止添加不必要的依赖" />
          </el-checkbox-group>
        </el-form-item>
        
        <el-form-item>
          <el-button @click="previewClaudeMd">预览 CLAUDE.md</el-button>
          <el-button type="primary" @click="generateClaudeMd">生成文件</el-button>
        </el-form-item>
      </el-form>
      
      <el-dialog v-model="showPreview" title="CLAUDE.md 预览" width="60%">
        <pre class="claude-preview">{{ claudeMdContent }}</pre>
      </el-dialog>
    </el-card>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { ElMessage } from 'element-plus'

const project = ref({
  path: '/Users/mac/WorkStation/rc',
  name: 'rc',
  description: '法币实时对账系统，支持多渠道对账和风控熔断',
  techStack: ['Java'],
  commitFormat: 'PRxxxxx:类型:描述',
  branchPattern: 'BRANCH_PRxxxx',
  rules: ['修改后必须编译验证', '等待用户确认后提交']
})

const showPreview = ref(false)

const claudeMdContent = computed(() => {
  return `# Project Instructions - ${project.value.name}

## 项目背景
${project.value.description}

## 技术栈
${project.value.techStack.map(t => `- ${t}`).join('\n')}

## 代码规范
### Commit 格式
${project.value.commitFormat}

### 分支命名
${project.value.branchPattern}

### 特殊规则
${project.value.rules.map(r => `- ${r}`).join('\n')}
`
})

const selectProject = () => {
  ElMessage.info('使用 File System Access API 选择目录')
}

const previewClaudeMd = () => {
  showPreview.value = true
}

const generateClaudeMd = () => {
  ElMessage.success('CLAUDE.md 文件已生成')
}
</script>

<style scoped>
.project-config {
  max-width: 800px;
}

.card-header {
  font-weight: 600;
}

.claude-preview {
  background: var(--am-bg-hover); /* 白天 #f5f7fa 与原值一致，夜间随主题切换 */
  padding: 16px;
  border-radius: 4px;
  font-size: 13px;
  line-height: 1.6;
  overflow-x: auto;
}
</style>
