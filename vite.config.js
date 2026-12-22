import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import viteGitPlugin from './vite-git-plugin.js'
import viteOpencodeDiscoverPlugin from './vite-opencode-discover.js'

export default defineConfig({
  plugins: [
    vue(),
    viteGitPlugin(),
    viteOpencodeDiscoverPlugin()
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
