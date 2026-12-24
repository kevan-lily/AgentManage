<template>
  <div class="import-export">
    <el-alert
      type="info"
      :closable="false"
      show-icon
      style="margin-bottom: 20px"
      title="OpenCode 配置备份（凭据不含在内，导入后请重新填写 API Key）"
      description="备份打包白名单内的配置与数据文件；providers 的 apiKey 在导出前被永久替换为占位符，任何路径都不会进入备份文件。"
    />

    <el-row :gutter="20">
      <el-col :span="12">
        <el-card>
          <template #header>
            <span>📤 导出配置备份</span>
          </template>
          <p>导出以下内容为 zip 文件：</p>
          <ul>
            <li>全局配置 (opencode.json / opencode.jsonc，凭据已脱敏)</li>
            <li>身份文件 (AGENTS.md / user.md)</li>
            <li>Agent 定义 (agents/*.md)</li>
            <li>技能 (skills/&lt;id&gt;/SKILL.md)</li>
            <li>命令模板 (commands/*.md)</li>
            <li>管理数据 (amui/ 记忆、笔记、项目记录)</li>
          </ul>
          <el-button
            type="primary"
            :loading="backupBusy"
            style="margin-top: 20px"
            @click="exportBackup"
          >
            <el-icon v-if="!backupBusy"><Download /></el-icon>
            导出配置备份
          </el-button>

          <template v-if="manifest">
            <el-divider />
            <div class="result-block">
              <p class="result-title">本次导出清单</p>
              <p class="result-line">
                共 {{ manifest.files.length }} 个文件，导出时间 {{ manifest.exportedAt }}
              </p>
              <el-alert
                v-for="item in manifest.skipped"
                :key="item.path"
                type="warning"
                :closable="false"
                style="margin-top: 8px"
                :title="`未打包：${item.path}`"
                :description="item.reason"
              />
              <el-collapse v-if="manifest.files.length > 0" style="margin-top: 8px">
                <el-collapse-item :title="`包含文件（${manifest.files.length}）`">
                  <div v-for="file in manifest.files" :key="file" class="file-row">{{ file }}</div>
                </el-collapse-item>
              </el-collapse>
            </div>
          </template>
        </el-card>
      </el-col>

      <el-col :span="12">
        <el-card>
          <template #header>
            <span>📥 导入配置备份</span>
          </template>
          <p>从 zip 备份文件恢复配置</p>
          <el-alert
            type="warning"
            :closable="false"
            style="margin-bottom: 20px"
            title="导入会覆盖现网同名文件；含脱敏占位符的配置文件不会被恢复（保护现网真实 Key）"
          />
          <el-upload
            ref="uploadRef"
            drag
            accept=".zip"
            :auto-upload="false"
            :on-change="handleFileChange"
            :on-remove="clearFile"
          >
            <el-icon class="el-icon--upload"><Upload /></el-icon>
            <div class="el-upload__text">
              拖拽 zip 备份到此处，或<em>点击选择</em>
            </div>
          </el-upload>
          <p v-if="selectedFileName" class="selected-file">已选择：{{ selectedFileName }}</p>
          <el-button
            type="primary"
            :loading="backupBusy"
            :disabled="!selectedFileName"
            style="margin-top: 16px"
            @click="doImport"
          >
            导入并恢复
          </el-button>

          <template v-if="importResult">
            <el-divider />
            <div class="result-block">
              <p class="result-title">导入结果</p>
              <el-alert
                type="success"
                :closable="false"
                :title="`已恢复 ${importResult.restored.length} 个文件`"
              />
              <el-alert
                v-for="item in importResult.skipped"
                :key="item.path"
                type="warning"
                :closable="false"
                style="margin-top: 8px"
                :title="`已跳过：${item.path}`"
                :description="item.reason"
              />
              <el-collapse v-if="importResult.restored.length > 0" style="margin-top: 8px">
                <el-collapse-item :title="`恢复明细（${importResult.restored.length}）`">
                  <div v-for="file in importResult.restored" :key="file" class="file-row">{{ file }}</div>
                </el-collapse-item>
              </el-collapse>
            </div>
          </template>
        </el-card>
      </el-col>
    </el-row>
  </div>
</template>

<script setup>
import { ref } from 'vue'
import { storeToRefs } from 'pinia'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Download, Upload } from '@element-plus/icons-vue'
import { useOpenCodeStore } from '../stores/opencode.js'
import { base64ToUint8Array, uint8ArrayToBase64 } from '../utils/base64.js'

const store = useOpenCodeStore()

// 备份操作进行中（store 内导出/导入共用一把锁，UI 同步禁用两个按钮）；
// setup store 的 ref 经 storeToRefs 取出才保留响应性（直接解构会拿到解包值）
const { backupBusyRef: backupBusy } = storeToRefs(store)

// 导出清单（manifest：{ version, files, exportedAt, skipped }）
const manifest = ref(null)
// 导入结果（{ restored, skipped }）
const importResult = ref(null)
// 已选择的备份文件名（auto-upload=false，仅读取不实际上传）
const selectedFileName = ref('')
// 已选择文件的原始 File 对象（导入时读 ArrayBuffer 转 base64）
let selectedRawFile = null

// 导出配置备份：插件打 zip 返回 base64，前端转字节存为下载文件
async function exportBackup() {
  try {
    const result = await store.exportBackup()
    if (!result) return // 防重入：已有备份操作进行中
    manifest.value = result.manifest
    const blob = new Blob([base64ToUint8Array(result.archiveBase64)], { type: 'application/zip' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = `opencode-backup-${new Date().toISOString().slice(0, 10)}.zip`
    link.click()
    URL.revokeObjectURL(url)
    ElMessage.success('配置备份已导出（凭据已脱敏）')
  } catch (error) {
    ElMessage.error('导出失败：' + (error?.message ?? '未知错误'))
  }
}

// 选择备份文件（el-upload 的 on-change；不自动上传）。
// 不用 :limit=1：被拒收的非 zip 文件会占用 el-upload 内部列表坑位，导致后续合法文件被超限误拦，
// 改为组件内自行约束「只保留最新一次合法选择」（超限自动替换语义）。
const uploadRef = ref(null)
function handleFileChange(file) {
  // 前置校验扩展名（accept 只约束点击选择，拖拽不受限）；非 zip 拒收并清空选择
  if (!file || !file.name || !file.name.toLowerCase().endsWith('.zip')) {
    ElMessage.warning('只支持 .zip 备份文件，请重新选择')
    uploadRef.value?.clearFiles()
    selectedRawFile = null
    selectedFileName.value = ''
    return
  }
  // 后选替换先选，始终以最新选择为准
  selectedRawFile = file.raw
  selectedFileName.value = file.name
}

function clearFile() {
  selectedRawFile = null
  selectedFileName.value = ''
}

// 导入配置备份：File → 字节 → base64 → 插件解包恢复（覆盖现网前二次确认）
async function doImport() {
  if (!selectedRawFile) {
    ElMessage.warning('请先选择 zip 备份文件')
    return
  }
  try {
    await ElMessageBox.confirm(
      '导入会覆盖现网同名配置文件，建议先导出一份当前备份。确定继续吗？',
      '确认导入',
      { confirmButtonText: '确定导入', cancelButtonText: '取消', type: 'warning' }
    )
  } catch {
    return // 用户取消
  }
  try {
    const bytes = new Uint8Array(await selectedRawFile.arrayBuffer())
    const result = await store.importBackup(uint8ArrayToBase64(bytes))
    if (!result) return // 防重入
    importResult.value = result
    const skippedCount = result.skipped.length
    ElMessage.success(
      skippedCount > 0
        ? `已恢复 ${result.restored.length} 个文件，${skippedCount} 个跳过（见明细）`
        : `已恢复 ${result.restored.length} 个文件`
    )
    if (result.restored.some((file) => file.startsWith('opencode.json'))) {
      ElMessage.info('配置文件已更新，请刷新配置页查看最新内容')
    }
  } catch (error) {
    ElMessage.error('导入失败：' + (error?.message ?? '未知错误'))
  } finally {
    clearFile()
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
  color: var(--am-text-secondary);
}

.result-block {
  margin-top: 4px;
}

.result-title {
  font-weight: 600;
  margin: 0 0 8px;
  color: var(--am-text);
}

.result-line {
  margin: 0;
  color: var(--am-text-muted);
  font-size: 13px;
}

.file-row {
  font-family: monospace;
  font-size: 12px;
  color: var(--am-text-secondary);
  padding: 2px 0;
}

.selected-file {
  margin: 12px 0 0;
  color: #409eff;
  font-size: 13px;
}
</style>
