<template>
  <div class="config-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>📋 配置管理 - openclaw.json</span>
          <div>
            <el-button @click="resetConfig">重置</el-button>
            <el-button @click="validateConfig" :disabled="!isValid">验证</el-button>
            <el-button type="primary" @click="saveConfig" :disabled="!isValid">保存</el-button>
          </div>
        </div>
      </template>
      
      <el-tabs v-model="activeTab">
        <el-tab-pane label="可视化编辑" name="visual">
          <el-form :model="configForm" label-width="120px">
            <el-form-item label="工作空间目录">
              <el-input v-model="configForm.workspace" />
            </el-form-item>
            
            <el-form-item label="默认模型">
              <el-select v-model="configForm.defaultModel" style="width: 100%">
                <el-option label="G5 (zai/glm5)" value="zai/glm5" />
                <el-option label="G46 (zai/glm-4-6)" value="zai/glm-4-6" />
                <el-option label="G4F (zai/glm-4-flash)" value="zai/glm-4-flash" />
              </el-select>
            </el-form-item>
            
            <el-form-item label="最大并发数">
              <el-input-number v-model="configForm.maxConcurrent" :min="1" :max="10" />
            </el-form-item>
          </el-form>
        </el-tab-pane>
        
        <el-tab-pane label="JSON 编辑" name="json">
          <el-input
            v-model="jsonContent"
            type="textarea"
            :rows="20"
            class="json-editor"
          />
        </el-tab-pane>
      </el-tabs>
      
      <el-alert 
        v-if="validationErrors.length > 0" 
        type="error" 
        :closable="false"
        style="margin-top: 20px"
      >
        <div v-for="error in validationErrors" :key="error">
          {{ error }}
        </div>
      </el-alert>
    </el-card>
  </div>
</template>

<script setup>
import { ref, computed, watch } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage } from 'element-plus'

const store = useOpenClawStore()
const activeTab = ref('visual')

const configForm = ref({
  workspace: '',
  defaultModel: 'zai/glm5',
  maxConcurrent: 4
})

const jsonContent = computed({
  get: () => JSON.stringify(configForm.value, null, 2),
  set: (val) => {
    try {
      configForm.value = JSON.parse(val)
    } catch (e) {
      // JSON 解析错误
    }
  }
})

const isValid = computed(() => {
  try {
    JSON.parse(jsonContent.value)
    return true
  } catch {
    return false
  }
})

const validationErrors = ref([])

const resetConfig = () => {
  if (store.config) {
    configForm.value = {
      workspace: store.config.workspace || '',
      defaultModel: store.config.defaultModel || 'zai/glm5',
      maxConcurrent: store.config.maxConcurrent || 4
    }
  }
}

const validateConfig = () => {
  validationErrors.value = []
  
  // 简单验证
  if (!configForm.value.workspace) {
    validationErrors.value.push('工作空间目录不能为空')
  }
  
  if (!configForm.value.defaultModel) {
    validationErrors.value.push('默认模型不能为空')
  }
  
  if (validationErrors.value.length === 0) {
    ElMessage.success('配置验证通过')
  }
}

const saveConfig = async () => {
  validateConfig()
  if (validationErrors.value.length > 0) return
  
  store.updateFile('openclaw.json', jsonContent.value)
  if (store.loaded) {
    await store.writeFile('openclaw.json', jsonContent.value)
  }
  ElMessage.success('配置已保存')
}

// 初始化
resetConfig()
</script>

<style scoped>
.config-editor {
  max-width: 1000px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.json-editor {
  font-family: 'Monaco', 'Menlo', 'Ubuntu Mono', monospace;
  font-size: 13px;
}
</style>
