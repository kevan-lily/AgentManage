// Vite 开发服务插件：发现本机运行中的 OpenCode 服务地址（GET /api/opencode/info）
// 背景（2026-12-22 用户要求）：OpenChamber 每次重启都会轮换 OpenCode 服务端口，
// 前端连接的旧端口会失效；由 Vite 中间件扫描本机进程并返回当前监听地址，前端自动切换。
// 只读发现：只解析 `ps` 输出，不读取也不返回 OPENCODE_PASSWORD 等凭据。
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const execFileAsync = promisify(execFile)

// 解析 --hostname 取值：通配地址归一为本机回环；IPv6 回环加方括号；非法值回退 127.0.0.1
function normalizeHost(hostname) {
  const h = typeof hostname === 'string' ? hostname.trim() : ''
  if (!h || h === '0.0.0.0' || h === '::' || h === '[::]') return '127.0.0.1'
  if (h === '::1') return '[::1]'
  if (/^[A-Za-z0-9.-]+$/.test(h)) return h
  return '127.0.0.1'
}

/**
 * 从 `ps -axo pid=,command=` 输出解析运行中的 OpenCode serve 进程：
 * 只匹配 `serve.mjs serve ... --port <端口>` 的命令行；多个实例时取 PID 最大（最新启动）的一个。
 * @param {string} psText ps 输出全文
 * @returns {{ pid: number, port: number, url: string }|null} 没有命中返回 null
 */
export function parseServeCommandList(psText) {
  const lines = String(psText || '').split('\n')
  let hit = null
  for (const line of lines) {
    const row = line.trim().match(/^(\d+)\s+(.*)$/)
    if (!row) continue
    const pid = Number(row[1])
    const command = row[2]
    if (!/serve\.mjs\s+serve(\s|$)/.test(command)) continue
    const portMatch = command.match(/--port\s+(\d+)/)
    if (!portMatch) continue
    const port = Number(portMatch[1])
    if (!Number.isInteger(port) || port < 1 || port > 65535) continue
    const hostMatch = command.match(/--hostname\s+(\S+)/)
    const host = normalizeHost(hostMatch ? hostMatch[1] : '127.0.0.1')
    const found = { pid, port, url: `http://${host}:${port}` }
    if (hit === null || pid > hit.pid) hit = found
  }
  return hit
}

export default function viteOpencodeDiscoverPlugin() {
  return {
    name: 'vite-opencode-discover',
    configureServer(server) {
      server.middlewares.use('/api/opencode/info', async (req, res) => {
        if (req.method !== 'GET') {
          res.statusCode = 405
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ error: 'Method not allowed' }))
          return
        }
        try {
          const { stdout } = await execFileAsync('ps', ['-axo', 'pid=,command='], { encoding: 'utf8' })
          const found = parseServeCommandList(stdout)
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.setHeader('Cache-Control', 'no-store')
          if (!found) {
            res.statusCode = 404
            res.end(JSON.stringify({ error: '未发现运行中的 OpenCode 服务' }))
            return
          }
          res.statusCode = 200
          res.end(JSON.stringify(found))
        } catch (e) {
          res.statusCode = 500
          res.setHeader('Content-Type', 'application/json; charset=utf-8')
          res.end(JSON.stringify({ error: '发现 OpenCode 服务失败' }))
        }
      })
    }
  }
}
