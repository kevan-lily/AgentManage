import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import * as ElementPlusIconsVue from '@element-plus/icons-vue'
import 'element-plus/dist/index.css'
// Element Plus 暗色变量：必须在 index.css 之后引入，html.dark 时自动接管 el-* 变量
import 'element-plus/theme-chalk/dark/css-vars.css'
// 项目语义变量层：--am-* 白天/夜间两套
import './styles/theme.css'
import zhCn from 'element-plus/dist/locale/zh-cn.mjs'

import App from './App.vue'
import router from './router'
import { initTheme } from './utils/theme'

const app = createApp(App)

// 注册所有图标
for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(key, component)
}

app.use(createPinia())
app.use(router)
app.use(ElementPlus, { locale: zhCn })

// 挂载前初始化主题：读系统明暗并监听实时切换，html.dark 类先于首帧写入
initTheme()

app.mount('#app')
