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
    path: '/config-channels',
    name: 'ConfigChannels',
    component: () => import('../components/config/ChannelEditor.vue')
  },
  {
    path: '/project',
    name: 'ProjectList',
    component: () => import('../components/project/ProjectList.vue')
  },
  {
    path: '/project/:name',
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
