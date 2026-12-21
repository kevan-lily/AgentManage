import { createRouter, createWebHistory } from 'vue-router'
import Dashboard from '../components/dashboard/Dashboard.vue'

const routes = [
  {
    path: '/',
    name: 'Home',
    component: Dashboard
  },
  {
    path: '/dashboard',
    name: 'Dashboard',
    component: Dashboard
  },
  {
    // 工作台页：简报 + 工位卡片墙 + 任务栏三区（懒加载与既有路由风格一致）
    path: '/workbench',
    name: 'Workbench',
    component: () => import('../components/workbench/WorkbenchPage.vue')
  },
  {
    // 会话关系图页（2026-12-18）：会话抽屉全屏按钮跳转，展示子会话关系与实时状态
    path: '/session-graph',
    name: 'SessionGraph',
    component: () => import('../components/session/SessionGraphPage.vue')
  },
  {
    path: '/agents-md',
    name: 'AgentsMd',
    component: () => import('../components/identity/SoulEditor.vue')
  },
  {
    path: '/profile',
    name: 'Profile',
    component: () => import('../components/identity/UserEditor.vue')
  },
  {
    path: '/memory-long',
    name: 'MemoryLong',
    component: () => import('../components/memory/MemoryEditor.vue')
  },
  {
    path: '/memory-daily',
    name: 'MemoryDaily',
    component: () => import('../components/memory/DailyNotes.vue')
  },
  {
    path: '/memory-search',
    name: 'MemorySearch',
    component: () => import('../components/memory/MemorySearch.vue')
  },
  {
    path: '/skills',
    name: 'Skills',
    component: () => import('../components/tools/SkillManager.vue')
  },
  {
    path: '/scripts',
    name: 'Scripts',
    component: () => import('../components/tools/ScriptEditor.vue')
  },
  {
    path: '/permissions',
    name: 'Permissions',
    component: () => import('../components/tools/PermissionEditor.vue')
  },
  {
    path: '/config-basic',
    name: 'ConfigBasic',
    component: () => import('../components/config/ConfigEditor.vue')
  },
  {
    path: '/config-models',
    name: 'ConfigModels',
    component: () => import('../components/config/ModelEditor.vue')
  },
  {
    path: '/config-agents',
    name: 'ConfigAgents',
    component: () => import('../components/config/AgentEditor.vue')
  },
  {
    path: '/config-mcp',
    name: 'ConfigMcp',
    component: () => import('../components/config/McpEditor.vue')
  },
  {
    path: '/project',
    name: 'ProjectList',
    component: () => import('../components/project/ProjectList.vue')
  },
  {
    path: '/project/detail',
    name: 'ProjectDetail',
    component: () => import('../components/project/ProjectDetail.vue')
  },
  {
    path: '/import-export',
    name: 'ImportExport',
    component: () => import('../components/ImportExport.vue')
  }
]

const router = createRouter({
  history: createWebHistory(),
  routes
})

export default router
