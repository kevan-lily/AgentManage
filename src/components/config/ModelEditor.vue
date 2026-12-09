<template>
  <div class="config-models">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🤖 模型与 Provider 配置</span>
          <el-button type="primary" :loading="store.loading" @click="refreshAll">刷新</el-button>
        </div>
      </template>

      <el-empty
        v-if="!store.loaded"
        description="连接 OpenCode 服务后加载配置与模型列表"
      >
        <el-button type="primary" :loading="store.loading" @click="refreshAll">连接并加载</el-button>
      </el-empty>

      <template v-else>
        <el-alert
          type="info"
          :closable="false"
          style="margin-bottom: 16px"
          title="数据源：用户配置文件（~/.config/opencode/opencode.json）的 providers 与顶层 model 字段，保存即写回；默认模型候选取服务运行时模型列表（只读）。API Key 界面上永不显示真实值。"
        />

        <!-- 快速切换默认模型：候选 = client.model.list，切换 = 写顶层 model 字段 -->
        <QuickModelSwitch />

        <!-- Provider 管理：providers.<id> 的基本信息 / 密钥 / 自定义模型编辑 -->
        <ProviderManager />
      </template>
    </el-card>
  </div>
</template>

<script setup>
// 模型与 Provider 管理页（OpenCode 语义重写）：
// - 旧 OpenClaw 语义（config.models.providers / agents.defaults.model / 模型别名表）全部移除；
//   OpenCode 无全局模型别名字段，别名区不再保留
// - 读：内置 client.provider.list / client.model.list（SDK 运行时视图，只读对照）
// - 写：configParsed.providers / 顶层 model 修改 → config.write 整体保存（复用既有写路径）
import { useOpenCodeStore } from '../../stores/opencode.js'
import { ElMessage } from 'element-plus'
import QuickModelSwitch from './QuickModelSwitch.vue'
import ProviderManager from './ProviderManager.vue'

const store = useOpenCodeStore()

// 刷新：三个数据源独立加载、分别提示（任一失败不连坐其他）：
// 配置原文失败 → configParsed 为空，编辑区不可用；SDK 两列表成功后仍可供只读展示。
// 编辑区（QuickModelSwitch / ProviderManager）要求 store.loaded：providers 与默认模型的
// 读写底版是 configParsed，配置加载失败时无法安全写盘，故不显示编辑区。
async function refreshAll() {
  const tasks = [
    { label: '配置原文', run: () => store.loadConfig() },
    { label: 'Provider 列表', run: () => store.loadProviders() },
    { label: '模型列表', run: () => store.loadModels() }
  ]
  const results = await Promise.allSettled(tasks.map((t) => t.run()))
  results.forEach((r, i) => {
    if (r.status === 'rejected') ElMessage.error(tasks[i].label + '加载失败：' + (r.reason && r.reason.message))
  })
  if (results.every((r) => r.status === 'rejected')) {
    ElMessage.error('全部数据源加载失败，请检查服务连接')
  }
}
</script>

<style scoped>
.config-models {
  max-width: 1200px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}
</style>
