<template>
  <div class="user-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>👤 用户信息 - USER.md</span>
          <el-button type="primary" @click="saveUser">保存</el-button>
        </div>
      </template>
      
      <el-form :model="form" label-width="100px">
        <el-form-item label="姓名">
          <el-input v-model="form.name" placeholder="真实姓名" />
        </el-form-item>
        
        <el-form-item label="称呼">
          <el-input v-model="form.callName" placeholder="希望如何被称呼" />
        </el-form-item>
        
        <el-form-item label="代词">
          <el-radio-group v-model="form.pronouns">
            <el-radio label="他">他</el-radio>
            <el-radio label="她">她</el-radio>
            <el-radio label="它">它</el-radio>
          </el-radio-group>
        </el-form-item>
        
        <el-form-item label="时区">
          <el-select v-model="form.timezone" style="width: 100%">
            <el-option label="Asia/Shanghai (GMT+8)" value="Asia/Shanghai" />
            <el-option label="UTC" value="UTC" />
            <el-option label="America/New_York (GMT-5)" value="America/New_York" />
          </el-select>
        </el-form-item>
        
        <el-form-item label="备注">
          <el-input v-model="form.notes" type="textarea" :rows="3" placeholder="其他需要记录的信息" />
        </el-form-item>
      </el-form>
    </el-card>
  </div>
</template>

<script setup>
import { ref, watch, onMounted } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage } from 'element-plus'

const store = useOpenClawStore()

const form = ref({
  name: '',
  callName: '',
  pronouns: '他',
  timezone: 'Asia/Shanghai',
  notes: ''
})

onMounted(() => {
  if (store.loaded && store.user) {
    parseUserContent(store.user)
  }
})

// 监听 store 加载完成和 user 变化
watch(
  () => store.loaded,
  (loaded) => {
    if (loaded && store.user) {
      parseUserContent(store.user)
    }
  }
)

watch(
  () => store.user,
  (user) => {
    if (user && store.loaded) {
      parseUserContent(user)
    }
  }
)

const parseUserContent = (content) => {
  const nameMatch = content.match(/\*\*姓名\*\*:\s*(.+)/)
  if (nameMatch) form.value.name = nameMatch[1].trim()
  
  const callNameMatch = content.match(/\*\*称呼\*\*:\s*(.+)/)
  if (callNameMatch) form.value.callName = callNameMatch[1].trim()
}

const saveUser = async () => {
  const content = `# USER.md - About Your Human

- **姓名**: ${form.value.name}
- **称呼**: ${form.value.callName}
- **代词**: ${form.value.pronouns}
- **时区**: ${form.value.timezone}
- **备注**: ${form.value.notes}
`
  
  if (store.loaded) {
    await store.saveWorkspaceFile('USER.md', content)
    ElMessage.success('用户信息已保存')
  } else {
    ElMessage.warning('请先加载配置目录')
  }
}
</script>

<style scoped>
.user-editor {
  max-width: 800px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
</style>
