<template>
  <div class="config-agents">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🤖 Agent 配置</span>
          <el-button type="primary" @click="saveConfig" :disabled="!hasChanges">保存</el-button>
        </div>
      </template>
      
      <el-form :model="form" label-width="150px" @change="markChanged">
        <el-divider content-position="left">并发控制</el-divider>
        
        <el-form-item label="最大并发数">
          <el-input-number v-model="form.maxConcurrent" :min="1" :max="20" />
          <span class="form-hint">同时运行的最大任务数</span>
        </el-form-item>
        
        <el-form-item label="子代理最大并发">
          <el-input-number v-model="form.maxSubagents" :min="1" :max="50" />
          <span class="form-hint">子代理同时运行的最大数量</span>
        </el-form-item>
        
        <el-divider content-position="left">会话压缩</el-divider>
        
        <el-form-item label="压缩模式">
          <el-radio-group v-model="form.compactionMode">
            <el-radio label="safeguard">Safeguard</el-radio>
            <el-radio label="auto">Auto</el-radio>
            <el-radio label="disabled">Disabled</el-radio>
          </el-radio-group>
        </el-form-item>
        
        <el-divider content-position="left">Agent 列表</el-divider>
        
        <el-table :data="form.agents" style="width: 100%">
          <el-table-column prop="id" label="ID" width="120" />
          <el-table-column prop="name" label="名称" width="150" />
          <el-table-column prop="model" label="模型" />
          <el-table-column prop="workspace" label="工作空间" />
          <el-table-column label="操作" width="120">
            <template #default="{ row }">
              <el-button size="small" @click="editAgent(row)">编辑</el-button>
            </template>
          </el-table-column>
        </el-table>
        
        <el-button type="primary" style="margin-top: 16px" @click="addAgent">
          添加 Agent
        </el-button>
      </el-form>
    </el-card>
    
    <!-- Agent 编辑对话框 -->
    <el-dialog v-model="agentDialogVisible" title="编辑 Agent" width="500px">
      <el-form :model="editingAgent" label-width="100px">
        <el-form-item label="ID">
          <el-input v-model="editingAgent.id" :disabled="!!editingAgent.id" />
        </el-form-item>
        <el-form-item label="名称">
          <el-input v-model="editingAgent.name" />
        </el-form-item>
        <el-form-item label="模型">
          <el-input v-model="editingAgent.model" />
        </el-form-item>
        <el-form-item label="工作空间">
          <el-input v-model="editingAgent.workspace" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="agentDialogVisible = false">取消</el-button>
        <el-button type="primary" @click="saveAgent">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage } from 'element-plus'

const store = useOpenClawStore()

const form = ref({
  maxConcurrent: 4,
  maxSubagents: 8,
  compactionMode: 'safeguard',
  agents: []
})

const hasChanges = ref(false)
const agentDialogVisible = ref(false)
const editingAgent = ref({})

// 监听 store
watch(() => store.config, () => {
  if (store.config) {
    form.value = {
      maxConcurrent: store.maxConcurrent,
      maxSubagents: store.maxSubagents,
      compactionMode: store.config?.agents?.defaults?.compaction?.mode || 'safeguard',
      agents: [...store.agents]
    }
  }
}, { immediate: true })

function markChanged() {
  hasChanges.value = true
}

function editAgent(agent) {
  editingAgent.value = { ...agent }
  agentDialogVisible.value = true
}

function addAgent() {
  editingAgent.value = {
    id: '',
    name: '',
    model: store.defaultModel,
    workspace: ''
  }
  agentDialogVisible.value = true
}

async function saveAgent() {
  const newAgents = [...form.value.agents]
  const index = newAgents.findIndex(a => a.id === editingAgent.value.id)
  
  if (index >= 0) {
    newAgents[index] = editingAgent.value
  } else {
    newAgents.push(editingAgent.value)
  }
  
  form.value.agents = newAgents
  hasChanges.value = true
  agentDialogVisible.value = false
}

async function saveConfig() {
  try {
    // 保存并发配置
    await store.updateConfig('agents.defaults.maxConcurrent', form.value.maxConcurrent)
    await store.updateConfig('agents.defaults.subagents.maxConcurrent', form.value.maxSubagents)
    await store.updateConfig('agents.defaults.compaction.mode', form.value.compactionMode)
    await store.updateConfig('agents.list', form.value.agents)
    
    hasChanges.value = false
    ElMessage.success('配置已保存')
  } catch (error) {
    ElMessage.error('保存失败: ' + error.message)
  }
}
</script>

<style scoped>
.config-agents {
  max-width: 1200px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.form-hint {
  margin-left: 10px;
  color: #909399;
  font-size: 12px;
}
</style>
