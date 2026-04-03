import { exec } from 'child_process'
import { promisify } from 'util'

const execAsync = promisify(exec)

export default function viteGitPlugin() {
  return {
    name: 'vite-plugin-git',
    configureServer(server) {
      // Git API 端点
      server.middlewares.use('/api/git/info', async (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405
          res.end('Method not allowed')
          return
        }

        try {
          const url = new URL(req.url, 'http://localhost')
          const projectPath = url.searchParams.get('path')
          
          if (!projectPath) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'Project path is required' }))
            return
          }

          // 检查路径是否存在
          if (!projectPath.startsWith('/')) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'Path must be absolute' }))
            return
          }
          
          // 检查目录是否存在
          try {
            await execAsync(`test -d "${projectPath}"`)
          } catch {
            res.statusCode = 404
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'Directory not found' }))
            return
          }
          
          // 获取当前分支
          const { stdout: branch } = await execAsync(
            `cd "${projectPath}" && git rev-parse --abbrev-ref HEAD`,
            { encoding: 'utf8', env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } }
          )
          
          // 获取最近一次提交
          const { stdout: lastCommit } = await execAsync(
            `cd "${projectPath}" && git log -1 --pretty=format:"%h - %s (%cr)"`,
            { encoding: 'utf8', env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } }
          )
          
          // 获取工作区状态
          const { stdout: status } = await execAsync(
            `cd "${projectPath}" && git status --short`,
            { encoding: 'utf8', env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } }
          )

          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({
            branch: branch.trim(),
            lastCommit: lastCommit.trim(),
            status: status.trim()
          }))
        } catch (error) {
          console.error('Git API error:', error)
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ 
            error: error.message,
            branch: '',
            lastCommit: '',
            status: ''
          }))
        }
      })

      // 获取提交历史
      server.middlewares.use('/api/git/commits', async (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405
          res.end('Method not allowed')
          return
        }

        try {
          const url = new URL(req.url, 'http://localhost')
          const projectPath = url.searchParams.get('path')
          const limit = url.searchParams.get('limit') || '20'
          
          if (!projectPath) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'Project path is required' }))
            return
          }

          // 检查路径
          if (!projectPath.startsWith('/')) {
            res.statusCode = 400
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'Path must be absolute' }))
            return
          }
          
          // 检查目录是否存在
          try {
            await execAsync(`test -d "${projectPath}"`)
          } catch {
            res.statusCode = 404
            res.setHeader('Content-Type', 'application/json')
            res.end(JSON.stringify({ error: 'Directory not found' }))
            return
          }
          
          const { stdout } = await execAsync(
            `cd "${projectPath}" && git log --pretty=format:"%H|%h|%s|%an|%ad" -${limit}`,
            { encoding: 'utf8', env: { ...process.env, LANG: 'en_US.UTF-8', LC_ALL: 'en_US.UTF-8' } }
          )
          
          const commits = stdout.split('\n').filter(Boolean).map(line => {
            const [hash, shortHash, message, author, date] = line.split('|')
            return { hash, shortHash, message, author, date }
          })

          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify(commits))
        } catch (error) {
          console.error('Git commits API error:', error)
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify({ error: error.message }))
        }
      })
    }
  }
}
