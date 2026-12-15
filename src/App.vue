<template>
  <div id="app">
    <el-container class="app-container">
      <!-- 左侧文字侧边栏：图标 + 中文文字，支持折叠，折叠状态存 localStorage -->
      <nav class="app-sidebar" :class="{ collapsed: sidebarCollapsed }">
        <!-- Logo -->
        <div class="sidebar-logo">
          <div class="logo-mark">
            <div class="logo-ring"></div>
            <div class="logo-core"></div>
          </div>
          <span v-if="!sidebarCollapsed" class="sidebar-logo-text">Agent 管理台</span>
        </div>

        <!-- 导航菜单：当前页由 default-active 高亮，点击逐项走既有 navigateTo，不新增路由 -->
        <el-menu
          class="sidebar-menu"
          :default-active="menuActive"
          :collapse="sidebarCollapsed"
          :collapse-transition="false"
        >
          <!-- 仪表盘 -->
          <el-menu-item index="dashboard" @click="navigateTo('dashboard')">
            <el-icon><House /></el-icon>
            <template #title>仪表盘</template>
          </el-menu-item>

          <!-- 工作台 -->
          <el-menu-item index="workbench" @click="navigateTo('workbench')">
            <el-icon><Promotion /></el-icon>
            <template #title>工作台</template>
          </el-menu-item>

          <!-- 身份管理组 -->
          <el-sub-menu index="identity" popper-class="sidebar-popper">
            <template #title>
              <el-icon><User /></el-icon>
              <span>身份管理</span>
            </template>
            <el-menu-item index="agents-md" @click="navigateTo('agents-md')">
              <el-icon><Avatar /></el-icon>
              <template #title>全局指令</template>
            </el-menu-item>
            <el-menu-item index="profile" @click="navigateTo('profile')">
              <el-icon><UserFilled /></el-icon>
              <template #title>用户画像</template>
            </el-menu-item>
          </el-sub-menu>

          <!-- 记忆管理组：父级标题点击直接跳每日笔记，子菜单仍可手动展开选长期记忆 -->
          <el-sub-menu index="memory" popper-class="sidebar-popper">
            <template #title>
              <el-icon><Document /></el-icon>
              <span class="memory-title" @click="navigateTo('memory-daily')">记忆管理</span>
            </template>
            <el-menu-item index="memory-long" @click="navigateTo('memory-long')">
              <el-icon><Notebook /></el-icon>
              <template #title>长期记忆</template>
            </el-menu-item>
            <el-menu-item index="memory-daily" @click="navigateTo('memory-daily')">
              <el-icon><Calendar /></el-icon>
              <template #title>每日笔记</template>
            </el-menu-item>
          </el-sub-menu>

          <!-- 技能与工具组 -->
          <el-sub-menu index="tools" popper-class="sidebar-popper">
            <template #title>
              <el-icon><Tools /></el-icon>
              <span>工具管理</span>
            </template>
            <el-menu-item index="skills" @click="navigateTo('skills')">
              <el-icon><MagicStick /></el-icon>
              <template #title>Skills 技能</template>
            </el-menu-item>
            <el-menu-item index="scripts" @click="navigateTo('scripts')">
              <el-icon><DocumentCopy /></el-icon>
              <template #title>命令模板</template>
            </el-menu-item>
            <el-menu-item index="permissions" @click="navigateTo('permissions')">
              <el-icon><Lock /></el-icon>
              <template #title>权限配置</template>
            </el-menu-item>
          </el-sub-menu>

          <!-- 配置管理组 -->
          <el-sub-menu index="config" popper-class="sidebar-popper">
            <template #title>
              <el-icon><Setting /></el-icon>
              <span>配置管理</span>
            </template>
            <el-menu-item index="config-basic" @click="navigateTo('config-basic')">
              <el-icon><Operation /></el-icon>
              <template #title>基本配置</template>
            </el-menu-item>
            <el-menu-item index="config-models" @click="navigateTo('config-models')">
              <el-icon><Cpu /></el-icon>
              <template #title>模型配置</template>
            </el-menu-item>
            <el-menu-item index="config-agents" @click="navigateTo('config-agents')">
              <el-icon><Avatar /></el-icon>
              <template #title>Agent 配置</template>
            </el-menu-item>
            <el-menu-item index="config-mcp" @click="navigateTo('config-mcp')">
              <el-icon><Connection /></el-icon>
              <template #title>MCP 管理</template>
            </el-menu-item>
          </el-sub-menu>

          <!-- 项目 -->
          <el-menu-item index="project" @click="navigateTo('project')">
            <el-icon><FolderOpened /></el-icon>
            <template #title>项目配置</template>
          </el-menu-item>

          <!-- 导入导出 -->
          <el-menu-item index="import-export" @click="navigateTo('import-export')">
            <el-icon><Download /></el-icon>
            <template #title>导入导出</template>
          </el-menu-item>
        </el-menu>

        <!-- 底部操作：连接加载 / 刷新 / 保存 / 折叠开关 -->
        <div class="sidebar-actions">
          <div class="action-item" :class="{ loading: loading }" @click="loadData">
            <el-icon class="rotate" v-if="loading"><Loading /></el-icon>
            <el-icon v-else><FolderOpened /></el-icon>
            <span v-if="!sidebarCollapsed">连接并加载</span>
          </div>
          <div class="action-item" :class="{ disabled: !opencodeStore.loaded }" @click="refreshData">
            <el-icon class="rotate" v-if="refreshing"><Loading /></el-icon>
            <el-icon v-else><Refresh /></el-icon>
            <span v-if="!sidebarCollapsed">刷新数据</span>
          </div>
          <div class="action-item save-btn" :class="{ disabled: !opencodeStore.loaded }" @click="saveAll">
            <el-icon><DocumentChecked /></el-icon>
            <span v-if="!sidebarCollapsed">保存配置</span>
          </div>
          <div class="action-item collapse-btn" @click="toggleSidebar">
            <el-icon v-if="!sidebarCollapsed"><Fold /></el-icon>
            <el-icon v-else><Expand /></el-icon>
            <span v-if="!sidebarCollapsed">收起菜单</span>
          </div>
        </div>
      </nav>

      <!-- 主内容区 -->
      <el-container class="main-container">
        <el-header class="app-header">
          <div class="header-left">
            <div class="breadcrumb">
              <span class="breadcrumb-icon">{{ currentPage?.icon }}</span>
              <span class="breadcrumb-title">{{ pageTitle }}</span>
            </div>
          </div>
          <div class="header-right">
            <el-tag v-if="opencodeStore.loaded" type="success" effect="dark" size="small">
              已加载
            </el-tag>
          </div>
        </el-header>

        <!-- OpenCode 服务连接状态条 -->
        <div class="connection-bar" :class="'is-' + connectionStore.status">
          <template v-if="connectionStore.status === 'connected'">
            <span class="conn-dot"></span>
            <span class="conn-text">已连接 {{ connectionStore.baseUrl }}</span>
            <el-button text size="small" @click="showConnForm = !showConnForm">切换服务</el-button>
          </template>
          <template v-else-if="connectionStore.status === 'connecting'">
            <el-icon class="conn-loading"><Loading /></el-icon>
            <span class="conn-text">连接中…</span>
          </template>
          <template v-else-if="connectionStore.status === 'auth_error'">
            <span class="conn-dot"></span>
            <span class="conn-text">用户名或密码不正确</span>
            <el-button text size="small" @click="showConnForm = true">修改凭据</el-button>
          </template>
          <template v-else-if="connectionStore.status === 'error'">
            <span class="conn-dot"></span>
            <span class="conn-text">无法连接 OpenCode 服务，请确认 OpenChamber 已启动</span>
            <el-button text size="small" @click="showConnForm = true">重试</el-button>
          </template>
          <template v-else>
            <span class="conn-dot"></span>
            <span class="conn-text">未连接 OpenCode 服务</span>
            <el-button text size="small" @click="showConnForm = true">连接服务</el-button>
          </template>

          <!-- 连接表单：填服务地址与 Basic 凭据 -->
          <div v-if="showConnForm" class="conn-form">
            <el-autocomplete
              v-model="connForm.baseUrl"
              :fetch-suggestions="queryHistory"
              placeholder="服务地址，如 http://127.0.0.1:52898"
              size="small"
              class="conn-input"
              clearable
            />
            <el-input
              v-model="connForm.basicUser"
              placeholder="用户名（默认 opencode）"
              size="small"
              class="conn-input conn-input-user"
            />
            <el-input
              v-model="connForm.basicPass"
              type="password"
              show-password
              placeholder="密码（OpenChamber 注入的 OPENCODE_PASSWORD）"
              size="small"
              class="conn-input conn-input-pass"
            />
            <el-button type="primary" size="small" :loading="connectionStore.status === 'connecting'" @click="connectNow">
              连接
            </el-button>
          </div>
        </div>

        <el-main class="app-main">
          <router-view v-slot="{ Component }">
            <transition name="page" mode="out-in">
              <component :is="Component" />
            </transition>
          </router-view>
        </el-main>
      </el-container>
    </el-container>
  </div>
</template>

<script setup>
import { ref, reactive, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useOpenCodeStore } from './stores/opencode.js'
import { useConnectionStore } from './stores/connection'
import { ElMessage } from 'element-plus'
import {
  House, User, Document, Tools, Setting,
  FolderOpened, Download, DocumentChecked, Refresh,
  Avatar, UserFilled, Notebook, Calendar,
  MagicStick, DocumentCopy, Lock, Operation,
  Cpu, Connection, Loading, Promotion, Fold, Expand
} from '@element-plus/icons-vue'

const router = useRouter()
const route = useRoute()
const opencodeStore = useOpenCodeStore()
const connectionStore = useConnectionStore()

const loading = ref(false)
const refreshing = ref(false)

// ===== OpenCode 服务连接 =====
// 连接表单是否展开：未连接或出错时默认展开，方便填地址与凭据
const showConnForm = ref(connectionStore.status !== 'connected')
const connForm = reactive({
  baseUrl: connectionStore.baseUrl,
  basicUser: connectionStore.basicUser,
  basicPass: ''
})

// 历史服务地址候选项（el-autocomplete 的 fetch-suggestions）
const queryHistory = (input, cb) => {
  const list = connectionStore.baseUrlHistory
    .filter((u) => !input || u.includes(input))
    .map((u) => ({ value: u }))
  cb(list)
}

// 用表单内容更新 store 并探活连接
const connectNow = async () => {
  connectionStore.baseUrl = connForm.baseUrl.trim()
  connectionStore.basicUser = connForm.basicUser.trim() || 'opencode'
  // 表单密码为空时跳过赋值：避免刷新后空表单密码覆盖 localStorage 里已恢复的正确密码
  if (connForm.basicPass) {
    connectionStore.basicPass = connForm.basicPass
  }
  const ok = await connectionStore.connect()
  if (ok) {
    showConnForm.value = false
    connForm.basicPass = ''
    ElMessage.success('已连接 OpenCode 服务')
  }
}

const activeMenu = computed(() => {
  return route.path.replace('/', '') || 'dashboard'
})

// 菜单高亮键：project 子路由统一归一到「项目配置」项
const menuActive = computed(() => {
  return activeMenu.value.startsWith('project') ? 'project' : activeMenu.value
})

// 侧边栏折叠状态：读写 localStorage，下次进入保持上次的展开/折叠选择
const SIDEBAR_COLLAPSED_KEY = 'amui.sidebar.collapsed'
const sidebarCollapsed = ref(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1')

const toggleSidebar = () => {
  sidebarCollapsed.value = !sidebarCollapsed.value
  localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed.value ? '1' : '0')
}

const pageConfigs = {
  'dashboard': { title: '仪表盘', icon: '🏠' },
  'workbench': { title: '工作台', icon: '🚀' },
  'agents-md': { title: '全局指令', icon: '📝' },
  'profile': { title: '用户画像', icon: '👤' },
  'memory-long': { title: '长期记忆', icon: '📚' },
  'memory-daily': { title: '每日笔记', icon: '📅' },
  'skills': { title: 'Skills 技能', icon: '✨' },
  'scripts': { title: '命令模板', icon: '📜' },
  'permissions': { title: '权限配置', icon: '🔒' },
  'config-basic': { title: '基本配置', icon: '⚙️' },
  'config-models': { title: '模型配置', icon: '🤖' },
  'config-agents': { title: 'Agent 配置', icon: '🎭' },
  'config-mcp': { title: 'MCP 管理', icon: '🔌' },
  'project': { title: '项目配置', icon: '📁' },
  'import-export': { title: '导入导出', icon: '💾' }
}

const currentPage = computed(() => {
  const key = activeMenu.value.startsWith('project/') ? 'project' : activeMenu.value
  return pageConfigs[key] || { title: '管理中心', icon: '🤖' }
})

const pageTitle = computed(() => currentPage.value?.title || '管理中心')

const navigateTo = (path) => {
  router.push(`/${path}`)
}

const loadData = async () => {
  loading.value = true
  try {
    // OpenCode 配置数据链：先探活连接，再取内置合并结果与用户文件原文（useOpenCodeStore）
    await opencodeStore.loadConfig()
    ElMessage.success(opencodeStore.configExists ? '配置加载成功' : '连接成功；配置文件尚不存在，保存后将创建')
  } catch (error) {
    if (error.name !== 'AbortError') {
      ElMessage.error('加载失败: ' + error.message)
    }
  } finally {
    loading.value = false
  }
}

const refreshData = async () => {
  if (!opencodeStore.loaded) return
  refreshing.value = true
  try {
    // 重新拉取内置合并结果与用户配置文件原文
    await opencodeStore.loadConfig()
    ElMessage.success('数据已刷新')
  } catch (error) {
    ElMessage.error('刷新失败: ' + error.message)
  } finally {
    refreshing.value = false
  }
}

const saveAll = async () => {
  if (!opencodeStore.loaded) return
  try {
    await opencodeStore.saveConfig(opencodeStore.configText)
    ElMessage.success('保存成功')
  } catch (error) {
    ElMessage.error('保存失败: ' + error.message)
  }
}
</script>

<style>
* {
  margin: 0;
  padding: 0;
  box-sizing: border-box;
}

html, body, #app {
  height: 100%;
  overflow: hidden;
}

body {
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
  -webkit-font-smoothing: antialiased;
}

.app-container {
  height: 100%;
}

/* ========== 左侧文字侧边栏 ========== */
.app-sidebar {
  width: 200px;
  background: linear-gradient(180deg, #0d0d0d 0%, #1a1a2e 50%, #16213e 100%);
  display: flex;
  flex-direction: column;
  position: relative;
  z-index: 100;
  transition: width 0.25s cubic-bezier(0.4, 0, 0.2, 1);
  overflow: hidden;
}

/* 折叠态：只留图标，宽度收窄 */
.app-sidebar.collapsed {
  width: 64px;
}

/* ========== Logo - 几何风格 ========== */
.sidebar-logo {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  height: 48px;
  margin: 12px 12px 8px;
  padding-bottom: 12px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  white-space: nowrap;
  flex-shrink: 0;
}

.sidebar-logo-text {
  font-size: 14px;
  font-weight: 600;
  color: rgba(255, 255, 255, 0.85);
}

.logo-mark {
  position: relative;
  width: 32px;
  height: 32px;
  flex-shrink: 0;
}

.logo-ring {
  position: absolute;
  inset: 0;
  border-radius: 8px;
  border: 2px solid transparent;
  background: linear-gradient(135deg, #409eff, #67c23a) border-box;
  -webkit-mask: linear-gradient(#fff 0 0) padding-box, linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  animation: logo-spin 8s linear infinite;
}

@keyframes logo-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.logo-core {
  position: absolute;
  inset: 6px;
  border-radius: 4px;
  background: linear-gradient(135deg, #409eff, #a855f7);
  opacity: 0.9;
}

/* ========== 菜单主体：el-menu 暗色透明覆盖 ========== */
.sidebar-menu {
  flex: 1;
  width: 100%;
  border-right: none;
  background: transparent;
  overflow-y: auto;
  overflow-x: hidden;
}

.app-sidebar.collapsed .sidebar-menu {
  width: 64px;
}

/* 展开的组内子菜单容器：透出侧边栏背景 */
.sidebar-menu .el-menu {
  background: transparent;
}

/* 菜单项与组标题：紧凑间距 + 圆角 */
.sidebar-menu .el-menu-item,
.sidebar-menu .el-sub-menu__title {
  height: 40px;
  line-height: 40px;
  margin: 2px 10px;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.72);
  transition: all 0.15s ease;
}

.sidebar-menu .el-menu-item:hover,
.sidebar-menu .el-sub-menu__title:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
}

/* 图标：定宽保证折叠态对齐 */
.sidebar-menu .el-menu-item .el-icon,
.sidebar-menu .el-sub-menu__title .el-icon {
  width: 18px;
  margin-right: 8px;
  font-size: 17px;
  color: rgba(255, 255, 255, 0.6);
  transition: color 0.15s ease;
}

.sidebar-menu .el-menu-item:hover .el-icon,
.sidebar-menu .el-sub-menu__title:hover .el-icon {
  color: #fff;
}

/* 当前项：高亮底色 + 高亮图标 + 左侧高亮条 */
.sidebar-menu .el-menu-item.is-active {
  color: #409eff;
  background: linear-gradient(135deg, rgba(64, 158, 255, 0.28), rgba(64, 158, 255, 0.14));
}

.sidebar-menu .el-menu-item.is-active .el-icon {
  color: #409eff;
}

.sidebar-menu .el-menu-item.is-active::before {
  content: '';
  position: absolute;
  left: -10px;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 22px;
  background: linear-gradient(180deg, #409eff, #67c23a);
  border-radius: 0 4px 4px 0;
}

/* 组内子项：文字稍小，缩进由 element-plus 按层级自动计算 */
.sidebar-menu .el-menu .el-menu-item {
  font-size: 13px;
  min-width: 0;
}

/* 记忆管理标题文字：整块可点击，点击直接跳每日笔记 */
.sidebar-menu .memory-title {
  flex: 1;
  cursor: pointer;
}

/* ========== 底部操作 ========== */
.sidebar-actions {
  display: flex;
  flex-direction: column;
  padding: 8px 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  flex-shrink: 0;
}

.action-item {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 34px;
  padding: 0 10px;
  margin: 2px 0;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.72);
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
  transition: all 0.15s ease;
}

.action-item:hover {
  background: rgba(255, 255, 255, 0.08);
  color: #fff;
}

.action-item .el-icon {
  font-size: 16px;
  flex-shrink: 0;
}

/* 保存按钮：沿用绿色强调 */
.action-item.save-btn {
  color: #67c23a;
}

.action-item.save-btn:hover {
  background: rgba(103, 194, 58, 0.15);
  color: #85cf60;
}

/* 禁用态（服务未加载） */
.action-item.disabled {
  opacity: 0.4;
  pointer-events: none;
}

/* 加载中：图标旋转 */
.action-item .rotate {
  animation: rotate 1s linear infinite;
}

@keyframes rotate {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

/* 折叠开关按钮：与上方操作拉开一点距离 */
.action-item.collapse-btn {
  margin-top: 4px;
}

/* 折叠态适配：操作区图标居中 */
.app-sidebar.collapsed .sidebar-actions {
  padding: 8px 0;
  align-items: center;
}

.app-sidebar.collapsed .action-item {
  width: 40px;
  padding: 0;
  justify-content: center;
}

/* ========== 折叠态子菜单弹出面板（挂 body，跟随侧边栏暗色风格） ========== */
.el-popper.sidebar-popper {
  background: rgba(20, 20, 30, 0.98);
  border: 1px solid rgba(255, 255, 255, 0.1);
}

.el-popper.sidebar-popper .el-menu--popup {
  background: transparent;
  padding: 6px;
  min-width: 150px;
}

.el-popper.sidebar-popper .el-menu-item {
  height: 36px;
  line-height: 36px;
  margin: 2px 0;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.75);
  font-size: 13px;
}

.el-popper.sidebar-popper .el-menu-item:hover {
  background: rgba(64, 158, 255, 0.15);
  color: #fff;
}

.el-popper.sidebar-popper .el-menu-item.is-active {
  color: #409eff;
  background: rgba(64, 158, 255, 0.2);
}

/* ========== 主内容区 ========== */
.main-container {
  flex: 1;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.app-header {
  background: #fff;
  border-bottom: 1px solid #e6e6e6;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  height: 56px;
}

.breadcrumb {
  display: flex;
  align-items: center;
  gap: 12px;
}

.breadcrumb-icon {
  font-size: 24px;
}

.breadcrumb-title {
  font-size: 18px;
  font-weight: 600;
  color: #303133;
}

.app-main {
  background: #f5f7fa;
  padding: 20px;
  overflow-y: auto;
  height: calc(100vh - 56px);
}

/* ========== 页面切换动画 ========== */

.page-enter-active,
.page-leave-active {
  transition: all 0.2s ease;
}

.page-enter-from {
  opacity: 0;
  transform: translateY(10px);
}

.page-leave-to {
  opacity: 0;
  transform: translateY(-10px);
}

/* ===== OpenCode 服务连接状态条 ===== */
.connection-bar {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 16px;
  font-size: 13px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
  background: rgba(255, 255, 255, 0.03);
  color: var(--el-text-color-secondary);
}

.connection-bar .conn-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: var(--el-color-info);
}

.connection-bar.is-connected .conn-dot {
  background: var(--el-color-success);
  box-shadow: 0 0 6px var(--el-color-success);
}

.connection-bar.is-connected {
  color: var(--el-color-success);
}

.connection-bar.is-auth_error .conn-dot,
.connection-bar.is-error .conn-dot {
  background: var(--el-color-danger);
}

.connection-bar.is-auth_error,
.connection-bar.is-error {
  color: var(--el-color-danger);
}

.connection-bar.is-connecting {
  color: var(--el-color-warning);
}

.connection-bar .conn-loading {
  animation: conn-spin 1s linear infinite;
}

@keyframes conn-spin {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
}

.connection-bar .conn-text {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 连接表单：展开时横排铺开 */
.connection-bar .conn-form {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  margin-left: 12px;
}

.connection-bar .conn-form .conn-input {
  width: 240px;
}

.connection-bar .conn-form .conn-input-user {
  width: 140px;
}

.connection-bar .conn-form .conn-input-pass {
  width: 220px;
}
</style>
