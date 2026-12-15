<template>
  <div id="app">
    <el-container class="app-container">
      <!-- 浮动工具栏 -->
      <nav class="dock-nav">
        <!-- Logo -->
        <div class="dock-logo">
          <div class="logo-mark">
            <div class="logo-ring"></div>
            <div class="logo-core"></div>
          </div>
        </div>

        <!-- 菜单项 -->
        <div class="dock-menu">
          <!-- 仪表盘 -->
          <div
            class="dock-item"
            :class="{ active: activeMenu === 'dashboard' }"
            @click="navigateTo('dashboard')"
            @mouseenter="showTooltip('dashboard')"
            @mouseleave="hideTooltip"
          >
            <div class="dock-icon">
              <el-icon><House /></el-icon>
            </div>
            <transition name="fade">
              <div v-if="tooltipTarget === 'dashboard'" class="dock-tooltip">
                仪表盘
              </div>
            </transition>
          </div>

          <!-- 工作台 -->
          <div
            class="dock-item"
            :class="{ active: activeMenu === 'workbench' }"
            @click="navigateTo('workbench')"
            @mouseenter="showTooltip('workbench')"
            @mouseleave="hideTooltip"
          >
            <div class="dock-icon">
              <el-icon><Promotion /></el-icon>
            </div>
            <transition name="fade">
              <div v-if="tooltipTarget === 'workbench'" class="dock-tooltip">
                工作台
              </div>
            </transition>
          </div>

          <!-- 身份管理 -->
          <div
            class="dock-item has-children"
            :class="{ active: ['agents-md', 'profile'].includes(activeMenu), expanded: hoveredMenu === 'identity' }"
            @mouseenter="showBubble('identity')"
            @mouseleave="scheduleHideBubble"
          >
            <div class="dock-icon">
              <el-icon><User /></el-icon>
            </div>
            <transition name="bubble">
              <div v-if="hoveredMenu === 'identity'" class="dock-bubble"
                @mouseenter="cancelHideBubble"
                @mouseleave="scheduleHideBubble"
              >
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'agents-md' }"
                  @click="navigateTo('agents-md')"
                >
                  <el-icon><Avatar /></el-icon>
                  <span>全局指令</span>
                </div>
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'profile' }"
                  @click="navigateTo('profile')"
                >
                  <el-icon><UserFilled /></el-icon>
                  <span>用户画像</span>
                </div>
              </div>
            </transition>
            <transition name="fade">
              <div v-if="hoveredMenu === null && tooltipTarget === 'identity'" class="dock-tooltip">
                身份管理
              </div>
            </transition>
          </div>

          <!-- 记忆管理 -->
          <div
            class="dock-item has-children"
            :class="{ active: ['memory-long', 'memory-daily'].includes(activeMenu), expanded: hoveredMenu === 'memory' }"
            @mouseenter="showBubble('memory')"
            @mouseleave="scheduleHideBubble"
          >
            <div class="dock-icon">
              <el-icon><Document /></el-icon>
            </div>
            <transition name="bubble">
              <div v-if="hoveredMenu === 'memory'" class="dock-bubble"
                @mouseenter="cancelHideBubble"
                @mouseleave="scheduleHideBubble"
              >
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'memory-long' }"
                  @click="navigateTo('memory-long')"
                >
                  <el-icon><Notebook /></el-icon>
                  <span>长期记忆</span>
                </div>
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'memory-daily' }"
                  @click="navigateTo('memory-daily')"
                >
                  <el-icon><Calendar /></el-icon>
                  <span>每日笔记</span>
                </div>
              </div>
            </transition>
            <transition name="fade">
              <div v-if="hoveredMenu === null && tooltipTarget === 'memory'" class="dock-tooltip">
                记忆管理
              </div>
            </transition>
          </div>

          <!-- 工具管理 -->
          <div
            class="dock-item has-children"
            :class="{ active: ['skills', 'scripts', 'permissions'].includes(activeMenu), expanded: hoveredMenu === 'tools' }"
            @mouseenter="showBubble('tools')"
            @mouseleave="scheduleHideBubble"
          >
            <div class="dock-icon">
              <el-icon><Tools /></el-icon>
            </div>
            <transition name="bubble">
              <div v-if="hoveredMenu === 'tools'" class="dock-bubble"
                @mouseenter="cancelHideBubble"
                @mouseleave="scheduleHideBubble"
              >
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'skills' }"
                  @click="navigateTo('skills')"
                >
                  <el-icon><MagicStick /></el-icon>
                  <span>Skills 技能</span>
                </div>
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'scripts' }"
                  @click="navigateTo('scripts')"
                >
                  <el-icon><DocumentCopy /></el-icon>
                  <span>命令模板</span>
                </div>
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'permissions' }"
                  @click="navigateTo('permissions')"
                >
                  <el-icon><Lock /></el-icon>
                  <span>权限配置</span>
                </div>
              </div>
            </transition>
            <transition name="fade">
              <div v-if="hoveredMenu === null && tooltipTarget === 'tools'" class="dock-tooltip">
                工具管理
              </div>
            </transition>
          </div>

          <!-- 配置管理 -->
          <div
            class="dock-item has-children"
            :class="{ active: ['config-basic', 'config-models', 'config-agents', 'config-mcp'].includes(activeMenu), expanded: hoveredMenu === 'config' }"
            @mouseenter="showBubble('config')"
            @mouseleave="scheduleHideBubble"
          >
            <div class="dock-icon">
              <el-icon><Setting /></el-icon>
            </div>
            <transition name="bubble">
              <div v-if="hoveredMenu === 'config'" class="dock-bubble"
                @mouseenter="cancelHideBubble"
                @mouseleave="scheduleHideBubble"
              >
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'config-basic' }"
                  @click="navigateTo('config-basic')"
                >
                  <el-icon><Operation /></el-icon>
                  <span>基本配置</span>
                </div>
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'config-models' }"
                  @click="navigateTo('config-models')"
                >
                  <el-icon><Cpu /></el-icon>
                  <span>模型配置</span>
                </div>
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'config-agents' }"
                  @click="navigateTo('config-agents')"
                >
                  <el-icon><Avatar /></el-icon>
                  <span>Agent 配置</span>
                </div>
                <div
                  class="bubble-item"
                  :class="{ active: activeMenu === 'config-mcp' }"
                  @click="navigateTo('config-mcp')"
                >
                  <el-icon><Connection /></el-icon>
                  <span>MCP 管理</span>
                </div>
              </div>
            </transition>
            <transition name="fade">
              <div v-if="hoveredMenu === null && tooltipTarget === 'config'" class="dock-tooltip">
                配置管理
              </div>
            </transition>
          </div>

          <!-- 项目配置 -->
          <div
            class="dock-item"
            :class="{ active: activeMenu.startsWith('project') }"
            @click="navigateTo('project')"
            @mouseenter="showTooltip('project')"
            @mouseleave="hideTooltip"
          >
            <div class="dock-icon">
              <el-icon><FolderOpened /></el-icon>
            </div>
            <transition name="fade">
              <div v-if="tooltipTarget === 'project'" class="dock-tooltip">
                项目配置
              </div>
            </transition>
          </div>

          <!-- 导入导出 -->
          <div
            class="dock-item"
            :class="{ active: activeMenu === 'import-export' }"
            @click="navigateTo('import-export')"
            @mouseenter="showTooltip('import-export')"
            @mouseleave="hideTooltip"
          >
            <div class="dock-icon">
              <el-icon><Download /></el-icon>
            </div>
            <transition name="fade">
              <div v-if="tooltipTarget === 'import-export'" class="dock-tooltip">
                导入导出
              </div>
            </transition>
          </div>
        </div>

        <!-- 底部操作 -->
        <div class="dock-actions">
          <div
            class="dock-item"
            @click="loadData"
            :class="{ loading: loading }"
            @mouseenter="showTooltip('load')"
            @mouseleave="hideTooltip"
          >
            <div class="dock-icon">
              <el-icon class="rotate" v-if="loading"><Loading /></el-icon>
              <el-icon v-else><FolderOpened /></el-icon>
            </div>
            <transition name="fade">
              <div v-if="tooltipTarget === 'load'" class="dock-tooltip">
                连接并加载
              </div>
            </transition>
          </div>

          <div
            class="dock-item"
            @click="refreshData"
            :class="{ disabled: !opencodeStore.loaded }"
            @mouseenter="showTooltip('refresh')"
            @mouseleave="hideTooltip"
          >
            <div class="dock-icon">
              <el-icon class="rotate" v-if="refreshing"><Loading /></el-icon>
              <el-icon v-else><Refresh /></el-icon>
            </div>
            <transition name="fade">
              <div v-if="tooltipTarget === 'refresh'" class="dock-tooltip">
                刷新数据
              </div>
            </transition>
          </div>

          <div
            class="dock-item save-btn"
            @click="saveAll"
            :class="{ disabled: !opencodeStore.loaded }"
            @mouseenter="showTooltip('save')"
            @mouseleave="hideTooltip"
          >
            <div class="dock-icon">
              <el-icon><DocumentChecked /></el-icon>
            </div>
            <transition name="fade">
              <div v-if="tooltipTarget === 'save'" class="dock-tooltip">
                保存配置
              </div>
            </transition>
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
  Cpu, Connection, Loading, Promotion
} from '@element-plus/icons-vue'

const router = useRouter()
const route = useRoute()
const opencodeStore = useOpenCodeStore()
const connectionStore = useConnectionStore()

const loading = ref(false)
const refreshing = ref(false)
const hoveredMenu = ref(null)
const tooltipTarget = ref(null)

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

// Tooltip
let tooltipTimer = null
const showTooltip = (target) => {
  clearTimeout(tooltipTimer)
  tooltipTimer = setTimeout(() => {
    tooltipTarget.value = target
  }, 200)
}

const hideTooltip = () => {
  clearTimeout(tooltipTimer)
  tooltipTarget.value = null
}

// Bubble - 带延迟关闭，鼠标移到气泡上时取消关闭
let bubbleTimer = null
let hideBubbleTimer = null

const showBubble = (target) => {
  clearTimeout(hideBubbleTimer)
  tooltipTarget.value = target
  clearTimeout(bubbleTimer)
  bubbleTimer = setTimeout(() => {
    tooltipTarget.value = null
    hoveredMenu.value = target
  }, 300)
}

const scheduleHideBubble = () => {
  clearTimeout(bubbleTimer)
  hideBubbleTimer = setTimeout(() => {
    hoveredMenu.value = null
    tooltipTarget.value = null
  }, 200)
}

const cancelHideBubble = () => {
  clearTimeout(hideBubbleTimer)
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
  hoveredMenu.value = null
  tooltipTarget.value = null
  clearTimeout(hideBubbleTimer)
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

/* ========== 浮动工具栏 ========== */
.dock-nav {
  width: 64px;
  background: linear-gradient(180deg, #0d0d0d 0%, #1a1a2e 50%, #16213e 100%);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 12px 0;
  position: relative;
  z-index: 100;
}

/* ========== Logo - 几何风格 ========== */
.dock-logo {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 48px;
  margin-bottom: 16px;
  padding-bottom: 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.08);
}

.logo-mark {
  position: relative;
  width: 32px;
  height: 32px;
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

/* 菜单容器 */
.dock-menu {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  width: 100%;
  padding: 0 8px;
}

/* 菜单项 */
.dock-item {
  position: relative;
  width: 48px;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  border-radius: 12px;
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}

.dock-icon {
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  background: rgba(255, 255, 255, 0.03);
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}

.dock-icon .el-icon {
  font-size: 20px;
  color: rgba(255, 255, 255, 0.7);
  transition: all 0.25s cubic-bezier(0.4, 0, 0.2, 1);
}

/* 悬停效果 */
.dock-item:hover .dock-icon {
  transform: scale(1.15);
  background: rgba(255, 255, 255, 0.08);
}

.dock-item:hover .dock-icon .el-icon {
  color: #fff;
  transform: scale(1.1);
}

/* 活跃状态 */
.dock-item.active .dock-icon {
  background: linear-gradient(135deg, rgba(64, 158, 255, 0.3), rgba(102, 177, 255, 0.2));
  box-shadow: 0 0 20px rgba(64, 158, 255, 0.3), inset 0 0 0 1px rgba(64, 158, 255, 0.4);
}

.dock-item.active .dock-icon .el-icon {
  color: #409eff;
}

.dock-item.active::before {
  content: '';
  position: absolute;
  left: -8px;
  top: 50%;
  transform: translateY(-50%);
  width: 3px;
  height: 24px;
  background: linear-gradient(180deg, #409eff, #67c23a);
  border-radius: 0 4px 4px 0;
}

/* 工具提示 */
.dock-tooltip {
  position: absolute;
  left: 56px;
  top: 50%;
  transform: translateY(-50%);
  background: rgba(0, 0, 0, 0.9);
  color: #fff;
  padding: 6px 12px;
  border-radius: 6px;
  font-size: 13px;
  white-space: nowrap;
  pointer-events: none;
  box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  border: 1px solid rgba(255, 255, 255, 0.1);
  z-index: 200;
}

.dock-tooltip::before {
  content: '';
  position: absolute;
  left: -5px;
  top: 50%;
  transform: translateY(-50%);
  border: 5px solid transparent;
  border-right-color: rgba(0, 0, 0, 0.9);
}

/* 浮动气泡菜单 */
.dock-bubble {
  position: absolute;
  left: 56px;
  top: 50%;
  transform: translateY(-50%);
  background: rgba(20, 20, 30, 0.96);
  backdrop-filter: blur(24px);
  border-radius: 12px;
  padding: 6px;
  min-width: 140px;
  box-shadow:
    0 8px 32px rgba(0, 0, 0, 0.5),
    0 0 0 1px rgba(255, 255, 255, 0.08),
    inset 0 1px 0 rgba(255, 255, 255, 0.1);
  z-index: 200;
}

.bubble-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 8px;
  color: rgba(255, 255, 255, 0.75);
  font-size: 14px;
  cursor: pointer;
  transition: all 0.15s ease;
}

.bubble-item .el-icon {
  font-size: 16px;
  color: rgba(255, 255, 255, 0.5);
  transition: all 0.15s ease;
}

.bubble-item:hover {
  background: rgba(64, 158, 255, 0.15);
  color: #fff;
}

.bubble-item:hover .el-icon {
  color: #409eff;
}

.bubble-item.active {
  background: rgba(64, 158, 255, 0.2);
  color: #409eff;
}

.bubble-item.active .el-icon {
  color: #409eff;
}

/* 底部操作 */
.dock-actions {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 16px 8px 8px;
  border-top: 1px solid rgba(255, 255, 255, 0.08);
  margin-top: auto;
}

.dock-item.save-btn .dock-icon {
  background: linear-gradient(135deg, rgba(103, 194, 58, 0.2), rgba(64, 158, 255, 0.2));
}

.dock-item.save-btn:hover .dock-icon {
  background: linear-gradient(135deg, rgba(103, 194, 58, 0.3), rgba(64, 158, 255, 0.3));
}

.dock-item.save-btn .dock-icon .el-icon {
  color: #67c23a;
}

.dock-item.disabled {
  opacity: 0.4;
  pointer-events: none;
}

.dock-item.loading .dock-icon,
.dock-item .rotate {
  animation: rotate 1s linear infinite;
}

@keyframes rotate {
  from { transform: rotate(0deg); }
  to { transform: rotate(360deg); }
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

/* ========== 动画 ========== */
.fade-enter-active,
.fade-leave-active {
  transition: opacity 0.2s ease;
}

.fade-enter-from,
.fade-leave-to {
  opacity: 0;
}

.bubble-enter-active {
  animation: bubble-in 0.2s cubic-bezier(0.4, 0, 0.2, 1);
}

.bubble-leave-active {
  animation: bubble-out 0.15s ease;
}

@keyframes bubble-in {
  from {
    opacity: 0;
    transform: translateY(-50%) scale(0.92) translateX(-8px);
  }
  to {
    opacity: 1;
    transform: translateY(-50%) scale(1) translateX(0);
  }
}

@keyframes bubble-out {
  from {
    opacity: 1;
    transform: translateY(-50%) scale(1);
  }
  to {
    opacity: 0;
    transform: translateY(-50%) scale(0.95) translateX(-4px);
  }
}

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
