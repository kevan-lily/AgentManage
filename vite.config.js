import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import viteGitPlugin from './vite-git-plugin.js'

export default defineConfig({
  plugins: [
    vue(),
    viteGitPlugin()
  ],
  server: {
    host: '0.0.0.0',
    port: 5173
  },
  resolve: {
    alias: {
      '@': '/src'
    }
  }
})
