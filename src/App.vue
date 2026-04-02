<template>
  <div id="app">
    <el-container class="app-container">
      <!-- 侧边栏 -->
      <el-aside width="220px" class="sidebar">
        <div class="logo">
          <span class="logo-icon">🤖</span>
          <span class="logo-text">管理中心</span>
        </div>
        <el-menu
          :default-active="activeMenu"
          class="sidebar-menu"
          background-color="transparent"
          text-color="rgba(255, 255, 255, 0.85)"
          active-text-color="#409eff"
          :unique-opened="true"
          @select="handleMenuSelect"
        >
          <el-menu-item index="dashboard">
            <el-icon><House /></el-icon>
            <span>仪表盘</span>
          </el-menu-item>
          
          <el-sub-menu index="identity">
            <template #title>
              <el-icon><User /></el-icon>
              <span>身份管理</span>
            </template>
            <el-menu-item index="soul">角色设定</el-menu-item>
            <el-menu-item index="user">用户信息</el-menu-item>
          </el-sub-menu>
          
          <el-sub-menu index="memory">
            <template #title>
              <el-icon><Document /></el-icon>
              <span>记忆管理</span>
            </template>
            <el-menu-item index="memory-long">长期记忆</el-menu-item>
            <el-menu-item index="memory-daily">每日笔记</el-menu-item>
          </el-sub-menu>
          
          <el-sub-menu index="tools">
            <template #title>
              <el-icon><Tools /></el-icon>
              <span>工具管理</span>
            </template>
            <el-menu-item index="skills">Skills 技能</el-menu-item>
            <el-menu-item index="scripts">脚本工具</el-menu-item>
            <el-menu-item index="permissions">权限配置</el-menu-item>
          </el-sub-menu>
          
          <el-sub-menu index="config">
            <template #title>
              <el-icon><Setting /></el-icon>
              <span>配置管理</span>
            </template>
            <el-menu-item index="config-basic">基本配置</el-menu-item>
            <el-menu-item index="config-models">模型配置</el-menu-item>
            <el-menu-item index="config-agents">Agent 配置</el-menu-item>
            <el-menu-item index="config-channels">通道配置</el-menu-item>
          </el-sub-menu>
          
          <el-menu-item index="project">
            <el-icon><FolderOpened /></el-icon>
            <span>项目配置</span>
          </el-menu-item>
          
          <el-menu-item index="import-export">
            <el-icon><Download /></el-icon>
            <span>导入导出</span>
          </el-menu-item>
        </el-menu>
      </el-aside>
      
      <!-- 主内容区 -->
      <el-container>
        <el-header class="app-header">
          <div class="header-left">
            <span class="page-title">{{ pageTitle }}</span>
          </div>
          <div class="header-right">
            <el-button @click="loadOpenClaw" :loading="loading">
              <el-icon><FolderOpened /></el-icon>
              {{ openclawStore.loaded ? '切换目录' : '加载配置' }}
            </el-button>
            <el-button 
              @click="refreshData" 
              :disabled="!openclawStore.loaded"
              :loading="refreshing"
            >
              <el-icon><Refresh /></el-icon>
              刷新
            </el-button>
            <el-button 
              type="primary" 
              @click="saveAll" 
              :disabled="!openclawStore.loaded"
            >
              <el-icon><DocumentChecked /></el-icon>
              保存配置
            </el-button>
          </div>
        </el-header>
        
        <el-main class="app-main">
          <router-view />
        </el-main>
      </el-container>
    </el-container>
  </div>
</template>

<script setup>
import { ref, computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useOpenClawStore } from './stores/openclaw'
import { ElMessage } from 'element-plus'
import { 
  House, User, Document, Tools, Setting, 
  FolderOpened, Download, DocumentChecked, Refresh
} from '@element-plus/icons-vue'

const router = useRouter()
const route = useRoute()
const openclawStore = useOpenClawStore()

const loading = ref(false)
const refreshing = ref(false)

const activeMenu = computed(() => {
  const path = route.path.replace('/', '') || 'dashboard'
  return path
})

const pageTitles = {
  'dashboard': '仪表盘',
  'soul': '角色设定',
  'user': '用户信息',
  'memory-long': '长期记忆',
  'memory-daily': '每日笔记',
  'skills': 'Skills 技能',
  'scripts': '脚本工具',
  'permissions': '权限配置',
  'config-basic': '基本配置',
  'config-models': '模型配置',
  'config-agents': 'Agent 配置',
  'config-channels': '通道配置',
  'project': '项目配置',
  'import-export': '导入导出'
}

const pageTitle = computed(() => pageTitles[activeMenu.value] || '管理中心')

const handleMenuSelect = (index) => {
  router.push(`/${index}`)
}

const loadOpenClaw = async () => {
  loading.value = true
  try {
    await openclawStore.loadConfig()
    ElMessage.success('配置加载成功')
  } catch (error) {
    if (error.name !== 'AbortError') {
      ElMessage.error('加载失败: ' + error.message)
    }
  } finally {
    loading.value = false
  }
}

const refreshData = async () => {
  refreshing.value = true
  try {
    await openclawStore.loadWorkspaceFiles()
    ElMessage.success('数据已刷新')
  } catch (error) {
    ElMessage.error('刷新失败: ' + error.message)
  } finally {
    refreshing.value = false
  }
}

const saveAll = async () => {
  try {
    await openclawStore.saveConfig(openclawStore.config)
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

.sidebar {
  background: linear-gradient(180deg, #1a1a2e 0%, #16213e 100%);
  color: #fff;
  overflow-y: auto;
}

.logo {
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 0 16px;
  border-bottom: 1px solid rgba(255, 255, 255, 0.1);
}

.logo-icon {
  font-size: 28px;
}

.logo-text {
  font-size: 15px;
  font-weight: 600;
  color: #fff;
}

/* 菜单基础样式 */
.sidebar-menu {
  border-right: none !important;
  background: transparent !important;
}

.sidebar-menu .el-menu-item,
.sidebar-menu .el-sub-menu__title {
  color: rgba(255, 255, 255, 0.85) !important;
}

.sidebar-menu .el-menu-item:hover,
.sidebar-menu .el-sub-menu__title:hover {
  background-color: rgba(255, 255, 255, 0.1) !important;
}

.sidebar-menu .el-menu-item.is-active {
  background-color: rgba(64, 158, 255, 0.2) !important;
  color: #409eff !important;
}

/* 子菜单样式 */
.sidebar-menu .el-menu {
  background: transparent !important;
}

.sidebar-menu .el-sub-menu .el-menu-item {
  padding-left: 50px !important;
  min-width: auto;
  color: rgba(255, 255, 255, 0.7) !important;
}

.sidebar-menu .el-sub-menu .el-menu-item:hover {
  color: rgba(255, 255, 255, 0.95) !important;
  background-color: rgba(255, 255, 255, 0.05) !important;
}

.sidebar-menu .el-sub-menu .el-menu-item.is-active {
  color: #409eff !important;
  background-color: rgba(64, 158, 255, 0.15) !important;
}

/* 子菜单箭头 */
.el-sub-menu__icon-arrow {
  color: rgba(255, 255, 255, 0.5) !important;
}

.app-header {
  background: #fff;
  border-bottom: 1px solid #e6e6e6;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 20px;
  height: 60px;
}

.page-title {
  font-size: 18px;
  font-weight: 600;
  color: #303133;
}

.header-right {
  display: flex;
  gap: 10px;
}

.app-main {
  background: #f5f7fa;
  padding: 20px;
  overflow-y: auto;
  height: calc(100vh - 60px);
}
</style>
