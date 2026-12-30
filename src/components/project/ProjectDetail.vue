<template>
  <div class="project-detail">
    <div class="detail-header">
      <el-button text @click="goBack">
        <el-icon><ArrowLeft /></el-icon>
        返回列表
      </el-button>
      <div class="project-title-wrap">
        <span class="project-title">{{ projectName }}</span>
        <span class="project-path" :title="directory">{{ directory }}</span>
      </div>
    </div>

    <!-- 缺少 directory 参数：路由误入的兜底提示 -->
    <el-empty v-if="!directory" description="缺少项目目录参数（directory），请从项目列表进入">
      <el-button type="primary" @click="router.push('/project')">返回项目列表</el-button>
    </el-empty>

    <div class="detail-content" v-else v-loading="initialLoading">
      <el-tabs v-model="activeTab">
        <!-- 概览：git 仓库状态 + 最近提交 + 会话时间线（2026-12-29 新增最近提交读取，旧 Git 提交历史区块已按计划删除替换） -->
        <el-tab-pane label="概览" name="overview">
          <div class="overview-layout">
            <GitInfoPanel ref="gitPanelRef" :directory="directory" />
            <!-- 最近提交：git.commits RPC，directory 变化自动读取 -->
            <ProjectCommitList :directory="directory" />
            <SessionTimeline ref="sessionTimelineRef" :directory="directory" />
          </div>
        </el-tab-pane>

        <!-- 文档：三套文档目录树（接口文档 / 项目文档 / Apollo 配置），directory 变化自动读取 -->
        <el-tab-pane label="文档" name="docs">
          <ProjectDocTrees :directory="directory" />
        </el-tab-pane>

        <!-- 项目级配置：<directory>/opencode.json 或 <directory>/.opencode/opencode.json -->
        <el-tab-pane label="项目配置" name="config">
          <div class="config-toolbar">
            <el-radio-group v-model="configScope" @change="loadConfigTab">
              <el-radio-button value="root">项目根 opencode.json</el-radio-button>
              <el-radio-button value="opencode">.opencode/opencode.json</el-radio-button>
            </el-radio-group>
            <div class="toolbar-actions">
              <el-tag v-if="configDirty" type="warning" effect="light" size="small" class="dirty-tag">
                有未保存修改
              </el-tag>
              <el-button size="small" @click="validateEditor" :disabled="configLoading">
                <el-icon><Check /></el-icon>
                校验语法
              </el-button>
              <el-button size="small" @click="loadConfigTab" :loading="configLoading">
                <el-icon><Refresh /></el-icon>
                重读
              </el-button>
              <el-button
                size="small"
                type="primary"
                @click="saveConfigTab"
                :loading="savingConfig"
                :disabled="configLoading"
              >
                <el-icon><Check /></el-icon>
                保存
              </el-button>
            </div>
          </div>

          <!-- 校验结果提示条 -->
          <el-alert
            v-if="configValidateMessage"
            :title="configValidateMessage"
            :type="configValidateOk ? 'success' : 'error'"
            show-icon
            :closable="false"
            class="config-validate-alert"
          />

          <el-input
            v-model="configText"
            type="textarea"
            :rows="18"
            :placeholder="configExists ? '' : '该 scope 下还没有 opencode.json——写入后将自动创建（目录缺失自动 mkdir -p）'"
            class="config-editor"
            spellcheck="false"
          />

          <p class="config-hint">
            项目级配置与用户级 ~/.config/opencode/opencode.json 合并生效（项目级优先）。
            支持注释与尾逗号；保存前插件会做 JSONC 语法校验，非法内容不会落盘。
          </p>
        </el-tab-pane>
      </el-tabs>
    </div>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { ArrowLeft, Check, Refresh } from '@element-plus/icons-vue'
import { parseJsonc } from '../../utils/jsonc.js'
import SessionTimeline from './SessionTimeline.vue'
import GitInfoPanel from './GitInfoPanel.vue'
import ProjectDocTrees from './ProjectDocTrees.vue'
import ProjectCommitList from './ProjectCommitList.vue'
import { useOpenCodeStore } from '../../stores/opencode.js'

const router = useRouter()
const route = useRoute()
const store = useOpenCodeStore()

// 项目目录：路由 query 唯一定位（会话时间线/VCS/项目配置都以目录为键）
const directory = computed(() => String(route.query.directory || ''))

// 展示名：目录尾段
const projectName = computed(() => {
  const normalized = directory.value.replace(/\\/g, '/').replace(/\/+$/, '')
  const segments = normalized.split('/').filter(Boolean)
  return segments.length > 0 ? segments[segments.length - 1] : normalized || '项目详情'
})

const activeTab = ref('overview')
const initialLoading = ref(false)

// ===== 项目配置 tab 状态 =====
const configScope = ref('root')
const configText = ref('')
const configExists = ref(false)
const configLoading = ref(false)
const savingConfig = ref(false)
const configValidateMessage = ref('')
const configValidateOk = ref(false)
// 脏状态跟踪：记录最近一次加载/保存的原文，编辑器内容与之不同即为脏
const configLoadedText = ref('')
const configDirty = computed(() => configText.value !== configLoadedText.value)
const gitPanelRef = ref(null)
const sessionTimelineRef = ref(null)

// 读当前 scope 的项目配置原文（文件缺失时 exists=false，编辑器给空串新建态）
async function loadConfigTab() {
  if (!directory.value) return
  configLoading.value = true
  configValidateMessage.value = ''
  try {
    const res = await store.loadProjectConfig(directory.value, configScope.value)
    configText.value = res.text
    configLoadedText.value = res.text
    configExists.value = res.exists
  } catch (e) {
    ElMessage.error('读取项目配置失败: ' + (e?.message || e))
  } finally {
    configLoading.value = false
  }
}

// 校验编辑器内容（本地 parseJsonc，与插件同规则；空内容视为无效）
function validateEditor() {
  try {
    parseJsonc(configText.value)
    configValidateMessage.value = 'JSON 语法合法（支持注释与尾逗号）'
    configValidateOk.value = true
  } catch (e) {
    configValidateMessage.value = 'JSON 语法错误: ' + (e?.message || e)
    configValidateOk.value = false
  }
}

// 保存项目配置（前端前置校验 + 插件侧最终闸门；目录缺失时插件拒绝并提示）
async function saveConfigTab() {
  try {
    parseJsonc(configText.value)
  } catch (e) {
    configValidateMessage.value = 'JSON 语法错误: ' + (e?.message || e)
    configValidateOk.value = false
    ElMessage.error('JSON 语法错误，请先修正再保存')
    return
  }
  savingConfig.value = true
  try {
    await store.saveProjectConfig(directory.value, configScope.value, configText.value)
    configExists.value = true
    configLoadedText.value = configText.value
    configValidateMessage.value = '已保存'
    configValidateOk.value = true
    ElMessage.success('项目配置已保存')
  } catch (e) {
    ElMessage.error('保存失败: ' + (e?.message || e))
  } finally {
    savingConfig.value = false
  }
}

// 返回列表（配置有未保存修改时先确认，防误触丢失）
async function goBack() {
  if (configDirty.value) {
    try {
      await ElMessageBox.confirm(
        '项目配置有未保存的修改，离开后将丢失。确定离开吗？',
        '未保存的修改',
        { confirmButtonText: '放弃修改并离开', cancelButtonText: '留在本页', type: 'warning' }
      )
    } catch {
      return // 用户选择留在本页
    }
  }
  router.push('/project')
}

// 切到项目配置 tab 时按需加载
watch(activeTab, (tab) => {
  if (tab === 'config' && !configText.value && !configExists.value) {
    loadConfigTab()
  }
})

// 目录变化时重置配置 tab 状态并重载概览子组件（子组件各自 watch directory）
watch(directory, () => {
  configText.value = ''
  configExists.value = false
  configValidateMessage.value = ''
  activeTab.value = 'overview'
})

onMounted(() => {
  if (directory.value) {
    initialLoading.value = true
    // 概览子组件自加载（watch immediate）；这里只兜底总时长，避免长时间白屏
    setTimeout(() => {
      initialLoading.value = false
    }, 1500)
  }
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

.project-title-wrap {
  display: flex;
  align-items: baseline;
  gap: 12px;
  min-width: 0;
}

.project-title {
  font-size: 20px;
  font-weight: 600;
  color: #1f2937;
  flex-shrink: 0;
}

.project-path {
  font-size: 12px;
  color: #9ca3af;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.detail-content {
  flex: 1;
  background: var(--am-bg-card); /* 白天 #fff，夜间随主题切换 */
  border-radius: 8px;
  padding: 20px;
  overflow-y: auto;
}

.overview-layout {
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.config-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 12px;
  flex-wrap: wrap;
}

.toolbar-actions {
  display: flex;
  gap: 8px;
  align-items: center;
}

.dirty-tag {
  margin-right: 4px;
}

.config-validate-alert {
  margin-bottom: 12px;
}

.config-editor :deep(textarea) {
  font-family: 'SF Mono', Monaco, monospace;
  font-size: 13px;
  line-height: 1.6;
}

.config-hint {
  font-size: 12px;
  color: #9ca3af;
  line-height: 1.6;
  margin-top: 12px;
}

:deep(.el-tabs__content) {
  padding: 20px 0;
}
</style>
