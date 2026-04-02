<template>
  <div class="import-export">
    <el-row :gutter="20">
      <el-col :span="12">
        <el-card>
          <template #header>
            <span>📤 导出配置</span>
          </template>
          <p>将所有配置导出为 JSON 文件，包含：</p>
          <ul>
            <li>角色设定 (SOUL.md)</li>
            <li>用户信息 (USER.md)</li>
            <li>长期记忆 (MEMORY.md)</li>
            <li>代理配置 (AGENTS.md)</li>
            <li>运行时配置 (openclaw.json)</li>
            <li>每日笔记 (memory/*.md)</li>
          </ul>
          <el-button type="primary" @click="exportAll" style="margin-top: 20px">
            <el-icon><Download /></el-icon>
            导出所有配置
          </el-button>
        </el-card>
      </el-col>
      
      <el-col :span="12">
        <el-card>
          <template #header>
            <span>📥 导入配置</span>
          </template>
          <p>从 JSON 文件导入配置</p>
          <el-alert type="warning" :closable="false" style="margin-bottom: 20px">
            导入将覆盖现有配置，请先备份
          </el-alert>
          <el-upload
            drag
            accept=".json"
            :auto-upload="false"
            :on-change="handleFileChange"
          >
            <el-icon class="el-icon--upload"><Upload /></el-icon>
            <div class="el-upload__text">
              拖拽文件到此处，或<em>点击上传</em>
            </div>
          </el-upload>
        </el-card>
      </el-col>
    </el-row>
    
    <el-card style="margin-top: 20px">
      <template #header>
        <span>📋 导出历史</span>
      </template>
      <el-empty description="暂无导出记录" />
    </el-card>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { useOpenClawStore } from '../stores/openclaw'
import { ElMessage } from 'element-plus'
import { Download, Upload } from '@element-plus/icons-vue'

const store = useOpenClawStore()

const exportAll = () => {
  const data = store.exportConfig()
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `openclaw-backup-${new Date().toISOString().slice(0, 10)}.json`
  a.click()
  URL.revokeObject(url)
  ElMessage.success('配置已导出')
}

const handleFileChange = async (file) => {
  try {
    const text = await file.raw.text()
    const data = JSON.parse(text)
    await store.importConfig(data)
    ElMessage.success('配置已导入')
  } catch (error) {
    ElMessage.error('导入失败: ' + error.message)
  }
}
</script>

<style scoped>
.import-export {
  max-width: 1200px;
}

ul {
  padding-left: 20px;
  margin: 10px 0;
}

li {
  margin: 5px 0;
  color: #606266;
}
</style>
