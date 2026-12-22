// 前端 OpenCode 服务地址自动发现（2026-12-22 用户要求：OpenChamber 重启端口轮换后自动切新端口）
// 数据来源：同源 Vite 开发服务中间件 GET /api/opencode/info（vite-opencode-discover.js 提供）
// 只返回本机回环地址；任何失败返回空串，由调用方继续沿用当前地址连接

/**
 * 校验并归一中间件返回的地址：仅接受本机回环 http/https 且带合法端口，返回 origin 形式
 * @param {object} info 形如 { url, port, pid }
 * @returns {string} 合法地址（如 http://127.0.0.1:51086）；非法返回空串
 */
export function normalizeDiscoveredUrl(info) {
  const raw = info && typeof info === 'object' ? info.url : ''
  if (typeof raw !== 'string' || !raw.trim()) return ''
  try {
    const parsed = new URL(raw.trim())
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return ''
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(parsed.hostname)) return ''
    const port = Number(parsed.port)
    if (!Number.isInteger(port) || port < 1 || port > 65535) return ''
    return parsed.origin
  } catch {
    return ''
  }
}

/**
 * 请求同源 /api/opencode/info 获取当前 OpenCode 服务地址
 * @param {Function} [fetchImpl] 可注入的 fetch（默认全局 fetch，便于校验脚本替换）
 * @returns {Promise<string>} 合法地址或空串（不抛错）
 */
export async function discoverOpencodeUrl(fetchImpl) {
  const doFetch = typeof fetchImpl === 'function'
    ? fetchImpl
    : (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : null)
  if (!doFetch) return ''
  try {
    const res = await doFetch('/api/opencode/info', { headers: { Accept: 'application/json' } })
    if (!res || !res.ok) return ''
    const type = res.headers && typeof res.headers.get === 'function' ? (res.headers.get('content-type') || '') : ''
    if (type && !type.includes('application/json')) return ''
    const data = await res.json()
    return normalizeDiscoveredUrl(data)
  } catch {
    return ''
  }
}
