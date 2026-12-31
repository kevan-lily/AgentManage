<template>
  <div id="app" :class="{ 'is-fullscreen': isFullscreen }">
    <el-container class="app-container">
      <!-- 左侧导航栏：分区标签 + 全平铺菜单，SVG 图标，支持折叠（状态存 localStorage） -->
      <nav class="app-sidebar" :class="{ collapsed: sidebarCollapsed }">
        <!-- 品牌行：Logo + 标题，折叠时只留 Logo -->
        <div class="sidebar-brand">
          <div class="brand-mark">
            <el-icon :size="16"><Cpu /></el-icon>
          </div>
          <transition name="fade">
            <span v-if="!sidebarCollapsed" class="brand-text">Agent 管理台</span>
          </transition>
        </div>

        <!-- 导航主体：分区顺序与既有路由一一对应，不新增路由 -->
        <div class="sidebar-nav">
          <template v-for="section in navSections" :key="section.key">
            <div v-if="!sidebarCollapsed" class="nav-section-label">{{ section.label }}</div>
            <div v-else class="nav-section-divider"></div>
            <button
              v-for="item in section.items"
              :key="item.key"
              class="nav-item"
              :class="{ active: menuActive === item.key }"
              @click="navigateTo(item.key)"
              @mouseenter="showTip($event, item.title)"
              @mouseleave="hideTip"
            >
              <el-icon :size="17"><component :is="item.icon" /></el-icon>
              <span v-if="!sidebarCollapsed" class="nav-item-text">{{ item.title }}</span>
            </button>
          </template>
        </div>

        <!-- 底部操作：连接加载 / 刷新 / 保存 / 折叠开关 -->
        <div class="sidebar-actions">
          <button class="action-item" :class="{ loading: loading }" @click="loadData">
            <el-icon class="rotate" v-if="loading"><Loading /></el-icon>
            <el-icon v-else><Link /></el-icon>
            <span v-if="!sidebarCollapsed">连接并加载</span>
          </button>
          <button class="action-item" :class="{ disabled: !opencodeStore.loaded }" @click="refreshData">
            <el-icon class="rotate" v-if="refreshing"><Loading /></el-icon>
            <el-icon v-else><Refresh /></el-icon>
            <span v-if="!sidebarCollapsed">刷新数据</span>
          </button>
          <button class="save-btn" :class="{ disabled: !opencodeStore.loaded }" @click="saveAll">
            <el-icon :size="15"><DocumentChecked /></el-icon>
            <span v-if="!sidebarCollapsed">保存配置</span>
          </button>
          <button class="action-item collapse-btn" @click="toggleSidebar">
            <el-icon v-if="!sidebarCollapsed"><Fold /></el-icon>
            <el-icon v-else><Expand /></el-icon>
            <span v-if="!sidebarCollapsed">收起菜单</span>
          </button>
        </div>
      </nav>

      <!-- 折叠态导航气泡：fixed 定位，避免被侧边栏 overflow 裁剪 -->
      <transition name="tip">
        <div v-if="tip.show" class="nav-tooltip" :style="{ top: tip.top + 'px' }">{{ tip.text }}</div>
      </transition>

      <!-- 主内容区 -->
      <el-container class="main-container">
        <el-header class="app-header">
          <div class="header-left">
            <div class="breadcrumb">
              <div class="breadcrumb-icon">
                <el-icon :size="20"><component :is="currentPage.icon" /></el-icon>
              </div>
              <span class="breadcrumb-title">{{ pageTitle }}</span>
            </div>
          </div>
          <div class="header-right">
            <!-- 主题切换按钮：三态循环（跟随系统 → 浅色 → 深色），点击切换并持久化 -->
            <button
              class="theme-toggle"
              type="button"
              :title="themeToggleTitle"
              :aria-label="themeToggleTitle"
              @click="toggleTheme"
            >
              <el-icon :size="15"><component :is="themeModeIcon" /></el-icon>
              <span class="theme-toggle-text">{{ themeModeMeta.label }}</span>
            </button>
            <el-tag v-if="opencodeStore.loaded" type="success" effect="dark" size="small">
              已加载
            </el-tag>
            <!-- 全屏按钮：进入浏览器全屏并隐藏左侧菜单、页头菜单名称与连接状态条 -->
            <button
              class="theme-toggle fullscreen-toggle"
              type="button"
              :title="isFullscreen ? '退出全屏' : '全屏'"
              :aria-label="isFullscreen ? '退出全屏' : '全屏'"
              :aria-pressed="isFullscreen"
              @click="toggleFullscreen"
            >
              <el-icon :size="15"><FullScreen /></el-icon>
              <span class="theme-toggle-text">{{ isFullscreen ? '退出全屏' : '全屏' }}</span>
            </button>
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
import { ref, reactive, computed, onMounted, onBeforeUnmount } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useOpenCodeStore } from './stores/opencode.js'
import { useConnectionStore } from './stores/connection'
import { ElMessage } from 'element-plus'
import {
  Odometer, Monitor, Guide, Postcard, Collection, Calendar, Search,
  MagicStick, Tickets, Lock, SetUp, Cpu, Avatar, Connection,
  Folder, FolderOpened, Switch, Link, Refresh, DocumentChecked, Files,
  Loading, Fold, Expand, Sunny, Moon, FullScreen
} from '@element-plus/icons-vue'
import { getThemeMode, cycleThemeMode } from './utils/theme.js'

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

// 菜单高亮键：project 子路由统一归一到「项目配置」项；会话关系图归属于工作台
const menuActive = computed(() => {
  if (activeMenu.value === 'session-graph') return 'workbench'
  return activeMenu.value.startsWith('project') ? 'project' : activeMenu.value
})

// ===== 导航分区数据：标签 + 全平铺菜单项，key 与既有路由一致 =====
const navSections = [
  { key: 'overview', label: '概览', items: [
    { key: 'dashboard', title: '仪表盘', icon: Odometer },
    { key: 'workbench', title: '工作台', icon: Monitor }
  ] },
  { key: 'identity', label: '身份', items: [
    { key: 'agents-md', title: '全局指令', icon: Guide },
    { key: 'profile', title: '用户画像', icon: Postcard }
  ] },
  { key: 'memory', label: '记忆', items: [
    { key: 'memory-long', title: '长期记忆', icon: Collection },
    { key: 'memory-daily', title: '每日笔记', icon: Calendar },
    { key: 'memory-search', title: '记忆检索', icon: Search }
  ] },
  { key: 'tools', label: '工具', items: [
    { key: 'skills', title: 'Skills 技能', icon: MagicStick },
    { key: 'scripts', title: '命令模板', icon: Tickets },
    { key: 'permissions', title: '权限配置', icon: Lock }
  ] },
  { key: 'config', label: '配置', items: [
    { key: 'config-basic', title: '基本配置', icon: SetUp },
    { key: 'config-models', title: '模型配置', icon: Cpu },
    { key: 'config-agents', title: 'Agent 配置', icon: Avatar },
    { key: 'config-mcp', title: 'MCP 管理', icon: Connection }
  ] },
  { key: 'data', label: '数据', items: [
    { key: 'directories', title: '目录配置', icon: Folder },
    { key: 'project', title: '项目配置', icon: FolderOpened },
    { key: 'import-export', title: '导入导出', icon: Switch }
  ] }
]

// ===== 折叠态导航气泡：fixed 定位跟随 hover 项，避免被侧边栏裁剪 =====
const tip = reactive({ show: false, text: '', top: 0 })

const showTip = (event, text) => {
  if (!sidebarCollapsed.value) return
  const rect = event.currentTarget.getBoundingClientRect()
  tip.text = text
  tip.top = rect.top + rect.height / 2
  tip.show = true
}

const hideTip = () => {
  tip.show = false
}

// 侧边栏折叠状态：读写 localStorage，下次进入保持上次的展开/折叠选择
const SIDEBAR_COLLAPSED_KEY = 'amui.sidebar.collapsed'
const sidebarCollapsed = ref(localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1')

const toggleSidebar = () => {
  sidebarCollapsed.value = !sidebarCollapsed.value
  localStorage.setItem(SIDEBAR_COLLAPSED_KEY, sidebarCollapsed.value ? '1' : '0')
}

// 页头图标：与侧边栏共用同一套 SVG 图标（icon 为组件引用）
const pageConfigs = {
  'dashboard': { title: '仪表盘', icon: Odometer },
  'workbench': { title: '工作台', icon: Monitor },
  'session-graph': { title: '会话关系图', icon: Connection },
  'agents-md': { title: '全局指令', icon: Guide },
  'profile': { title: '用户画像', icon: Postcard },
  'memory-long': { title: '长期记忆', icon: Collection },
  'memory-daily': { title: '每日笔记', icon: Calendar },
  'memory-search': { title: '记忆检索', icon: Search },
  'skills': { title: 'Skills 技能', icon: MagicStick },
  'scripts': { title: '命令模板', icon: Tickets },
  'permissions': { title: '权限配置', icon: Lock },
  'config-basic': { title: '基本配置', icon: SetUp },
  'config-models': { title: '模型配置', icon: Cpu },
  'config-agents': { title: 'Agent 配置', icon: Avatar },
  'config-mcp': { title: 'MCP 管理', icon: Connection },
  'directories': { title: '目录配置', icon: Folder },
  'project': { title: '项目配置', icon: FolderOpened },
  'import-export': { title: '导入导出', icon: Switch }
}

const currentPage = computed(() => {
  const key = activeMenu.value.startsWith('project/') ? 'project' : activeMenu.value
  return pageConfigs[key] || { title: '管理中心', icon: Files }
})

const pageTitle = computed(() => currentPage.value?.title || '管理中心')

// ===== 主题切换：三态循环（跟随系统 → 浅色 → 深色），按钮位于顶栏右侧 =====
// 模式与存储由 src/utils/theme.js 管理，这里只维护按钮展示用的响应式状态
const THEME_MODE_META = {
  system: { label: '跟随系统', icon: Monitor, nextLabel: '浅色' },
  light: { label: '浅色', icon: Sunny, nextLabel: '深色' },
  dark: { label: '深色', icon: Moon, nextLabel: '跟随系统' }
}
const themeMode = ref(getThemeMode())
const themeModeMeta = computed(() => THEME_MODE_META[themeMode.value] || THEME_MODE_META.system)
const themeModeIcon = computed(() => themeModeMeta.value.icon)
const themeToggleTitle = computed(
  () => `主题：${themeModeMeta.value.label}（点击切换为${themeModeMeta.value.nextLabel}）`
)
// 点击后按 cycleThemeMode 返回值同步按钮展示（system → light → dark → system）
const toggleTheme = () => {
  themeMode.value = cycleThemeMode()
}

// ===== 全屏沉浸模式：右上角按钮进入浏览器全屏，隐藏左侧菜单、页头菜单名称与连接状态条 =====
const isFullscreen = ref(false)

const toggleFullscreen = async () => {
  const next = !isFullscreen.value
  isFullscreen.value = next
  try {
    if (next) {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen()
      }
    } else if (document.fullscreenElement) {
      await document.exitFullscreen()
    }
  } catch (e) {
    // 原生全屏不可用或被浏览器拒绝时仍保留页面内沉浸布局
  }
}

// 原生全屏状态变化（如按 Esc 退出）时同步沉浸布局
const onFullscreenChange = () => {
  isFullscreen.value = Boolean(document.fullscreenElement)
}

onMounted(() => {
  document.addEventListener('fullscreenchange', onFullscreenChange)
})

onBeforeUnmount(() => {
  document.removeEventListener('fullscreenchange', onFullscreenChange)
})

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

/* ========== 左侧导航栏：纯色深底 + 细边框，现代开发者工具风格 ========== */
.app-sidebar {
  width: 208px;
  background: #141519;
  border-right: 1px solid rgba(255, 255, 255, 0.06);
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

/* ========== 品牌行 ========== */
.sidebar-brand {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 56px;
  padding: 0 14px;
  flex-shrink: 0;
  border-bottom: 1px solid rgba(255, 255, 255, 0.06);
  white-space: nowrap;
}

.app-sidebar.collapsed .sidebar-brand {
  padding: 0;
  justify-content: center;
}

/* Logo：渐变圆角方块 + 白色核心图标，去掉旋转动画 */
.brand-mark {
  width: 30px;
  height: 30px;
  border-radius: 9px;
  flex-shrink: 0;
  background: linear-gradient(135deg, #409eff, #7c5cff);
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  box-shadow: 0 2px 8px rgba(64, 158, 255, 0.35);
}

.brand-text {
  font-size: 14px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: rgba(255, 255, 255, 0.9);
  overflow: hidden;
}

/* ========== 导航主体 ========== */
.sidebar-nav {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 6px 0 12px;
}

/* 细滚动条：不抢视觉 */
.sidebar-nav::-webkit-scrollbar {
  width: 4px;
}

.sidebar-nav::-webkit-scrollbar-thumb {
  background: rgba(255, 255, 255, 0.12);
  border-radius: 2px;
}

.sidebar-nav::-webkit-scrollbar-thumb:hover {
  background: rgba(255, 255, 255, 0.2);
}

.sidebar-nav::-webkit-scrollbar-track {
  background: transparent;
}

/* 分区标签：小号灰字 */
.nav-section-label {
  padding: 16px 22px 6px;
  font-size: 11px;
  font-weight: 600;
  letter-spacing: 0.08em;
  color: rgba(255, 255, 255, 0.32);
}

/* 折叠态分隔线：代替分区标签 */
.nav-section-divider {
  height: 1px;
  margin: 10px 14px;
  background: rgba(255, 255, 255, 0.07);
}

.app-sidebar.collapsed .nav-section-divider {
  margin: 10px 18px;
}

/* 菜单项：平铺按钮，hover 微亮，active 蓝色 tint + 内描边 */
.nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: calc(100% - 16px);
  margin: 1px 8px;
  padding: 0 10px;
  height: 34px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: rgba(255, 255, 255, 0.68);
  font-size: 13px;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease;
}

.nav-item:hover {
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
}

.nav-item.active {
  background: rgba(64, 158, 255, 0.16);
  box-shadow: inset 0 0 0 1px rgba(64, 158, 255, 0.28);
  color: #fff;
}

.nav-item .el-icon {
  flex-shrink: 0;
  color: rgba(255, 255, 255, 0.5);
  transition: color 0.15s ease;
}

.nav-item:hover .el-icon {
  color: rgba(255, 255, 255, 0.9);
}

.nav-item.active .el-icon {
  color: #6db3ff;
}

.nav-item-text {
  overflow: hidden;
  text-overflow: ellipsis;
}

/* 折叠态菜单项：40px 图标钮 */
.app-sidebar.collapsed .nav-item {
  width: 40px;
  margin: 2px 12px;
  padding: 0;
  justify-content: center;
  height: 36px;
}

/* ========== 底部操作 ========== */
.sidebar-actions {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px;
  border-top: 1px solid rgba(255, 255, 255, 0.06);
  flex-shrink: 0;
}

.action-item {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 32px;
  padding: 0 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: rgba(255, 255, 255, 0.68);
  font-size: 13px;
  font-family: inherit;
  text-align: left;
  cursor: pointer;
  white-space: nowrap;
  transition: background 0.15s ease, color 0.15s ease;
}

.action-item:hover {
  background: rgba(255, 255, 255, 0.06);
  color: #fff;
}

.action-item .el-icon {
  font-size: 15px;
  flex-shrink: 0;
}

/* 保存按钮：主色实心，视觉强调 */
.save-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  height: 34px;
  margin-top: 6px;
  border: none;
  border-radius: 8px;
  background: linear-gradient(135deg, #409eff, #5a7dff);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
  font-family: inherit;
  cursor: pointer;
  white-space: nowrap;
  transition: filter 0.15s ease, transform 0.1s ease;
}

.save-btn:hover {
  filter: brightness(1.12);
}

.save-btn:active {
  transform: scale(0.98);
}

/* 禁用态（服务未加载） */
.action-item.disabled,
.save-btn.disabled {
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

/* 折叠态适配：操作区图标钮居中 */
.app-sidebar.collapsed .sidebar-actions {
  padding: 10px 0;
  align-items: center;
}

.app-sidebar.collapsed .action-item {
  width: 40px;
  margin: 2px 0;
  padding: 0;
  justify-content: center;
}

.app-sidebar.collapsed .save-btn {
  width: 40px;
  margin: 6px 0 0;
  padding: 0;
}

/* ========== 折叠态导航气泡 ========== */
.nav-tooltip {
  position: fixed;
  left: 72px;
  transform: translateY(-50%);
  padding: 5px 10px;
  border-radius: 6px;
  background: #26272e;
  border: 1px solid rgba(255, 255, 255, 0.08);
  color: rgba(255, 255, 255, 0.9);
  font-size: 12px;
  pointer-events: none;
  z-index: 3000;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.4);
  white-space: nowrap;
}

.tip-enter-active,
.tip-leave-active {
  transition: opacity 0.12s ease, transform 0.12s ease;
}

.tip-enter-from,
.tip-leave-to {
  opacity: 0;
  transform: translateY(-50%) translateX(-4px);
}

/* 品牌文字淡入淡出 */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.15s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

/* ========== 主内容区 ========== */
.main-container {
  flex: 1;
  overflow: hidden;
  display: flex;
  flex-direction: column;
}

.app-header {
  background: var(--am-bg-card);
  border-bottom: 1px solid var(--am-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 24px;
  height: 56px;
}

/* 顶栏右侧操作区：主题切换按钮与已加载标签横向排列 */
.header-right {
  display: flex;
  align-items: center;
  gap: 10px;
}

/* 全屏沉浸模式：隐藏左侧菜单栏、页头菜单名称与连接状态条（右上角按钮保留用于退出） */
.is-fullscreen .app-sidebar,
.is-fullscreen .header-left,
.is-fullscreen .connection-bar {
  display: none;
}

/* 主题切换按钮：展示当前模式图标与文案，点击三态循环切换 */
.theme-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding: 0 10px;
  border: 1px solid var(--am-border);
  border-radius: 6px;
  background: var(--am-bg-card);
  color: var(--am-text-secondary);
  font-size: 12px;
  font-family: inherit;
  line-height: 1;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, color 0.15s ease, background 0.15s ease;
}

.theme-toggle:hover {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
  background: var(--am-bg-hover);
}

.theme-toggle:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}

.theme-toggle-text {
  overflow: hidden;
  text-overflow: ellipsis;
}

.breadcrumb {
  display: flex;
  align-items: center;
  gap: 12px;
}

.breadcrumb-icon {
  display: flex;
  align-items: center;
  color: #409eff;
}

.breadcrumb-title {
  font-size: 18px;
  font-weight: 600;
  color: var(--am-text);
}

.app-main {
  background: var(--am-bg-page);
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
  border-bottom: 1px solid var(--am-border);
  background: var(--am-bg-card);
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
