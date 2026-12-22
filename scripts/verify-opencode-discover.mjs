// OpenCode 服务地址自动发现校验（Node 直跑，无测试框架，与项目 verify-*.mjs 同风格）
// 运行方式：node scripts/verify-opencode-discover.mjs
// 覆盖：ps 输出解析（serve.mjs 进程、端口、主机归一、最新 PID）、中间件返回地址归一校验、
//       前端发现函数（fetch 注入的正常/失败/非 JSON 分支）、插件与 connection store 接线静态断言
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseServeCommandList } from '../vite-opencode-discover.js'
import { normalizeDiscoveredUrl, discoverOpencodeUrl } from '../src/utils/opencodeDiscover.js'

let passCount = 0
let failCount = 0
const assert = (cond, name) => {
  if (cond) {
    passCount += 1
    console.log(`PASS: ${name}`)
  } else {
    failCount += 1
    console.error(`FAIL: ${name}`)
    process.exitCode = 1
  }
}

// ===== ps 输出解析：parseServeCommandList =====

const chmodLine = '  123  /usr/local/bin/opencode serve --port 9999'
const realLine = '  2263  /Applications/OpenChamber.app/Contents/MacOS/OpenChamber /Applications/OpenChamber.app/Contents/Resources/opencode-server/serve.mjs serve --hostname 127.0.0.1 --port 51086'
const oldLine = '  1800  /Applications/OpenChamber.app/Contents/Resources/opencode-server/serve.mjs serve --hostname 127.0.0.1 --port 50100'

const one = parseServeCommandList(realLine)
assert(
  one && one.pid === 2263 && one.port === 51086 && one.url === 'http://127.0.0.1:51086',
  '解析运行中的 serve.mjs serve 进程端口与地址'
)
assert(
  parseServeCommandList(`${oldLine}\n${realLine}`)?.port === 51086,
  '多个 serve 进程取 PID 最大（最新启动）的一个'
)
assert(
  parseServeCommandList(`${realLine}\n${oldLine}`)?.port === 51086,
  '与 ps 输出顺序无关，仍取最新 PID'
)
assert(
  parseServeCommandList(chmodLine) === null,
  '只匹配 serve.mjs serve 命令，其它进程（opencode serve）不误判'
)
assert(
  parseServeCommandList('  300  node /x/serve.mjs serve --hostname 127.0.0.1') === null,
  '缺少 --port 参数不命中'
)
assert(
  parseServeCommandList('  301  node /x/serve.mjs serve --port 0') === null
    && parseServeCommandList('  302  node /x/serve.mjs serve --port 70000') === null,
  '端口非法（0 或超出 65535）不命中'
)
assert(
  parseServeCommandList('  303  node /x/serve.mjs serve --hostname 0.0.0.0 --port 51086')?.url === 'http://127.0.0.1:51086'
    && parseServeCommandList('  304  node /x/serve.mjs serve --hostname :: --port 51086')?.url === 'http://127.0.0.1:51086',
  '通配监听地址归一为本机回环 127.0.0.1'
)
assert(
  parseServeCommandList('  305  node /x/serve.mjs serve --hostname ::1 --port 51086')?.url === 'http://[::1]:51086',
  'IPv6 回环主机加方括号'
)
assert(
  parseServeCommandList('  306  node /x/serve.mjs serve --port 51086')?.url === 'http://127.0.0.1:51086',
  '未给 --hostname 时默认 127.0.0.1'
)
assert(
  parseServeCommandList('  307  node /x/serve.mjs serve --hostname bad;host --port 51086')?.url === 'http://127.0.0.1:51086',
  '主机名含异常字符回退 127.0.0.1'
)
assert(
  parseServeCommandList('') === null && parseServeCommandList(null) === null && parseServeCommandList(undefined) === null,
  '空输出或非法入参返回 null'
)

// ===== 返回地址归一：normalizeDiscoveredUrl =====

assert(
  normalizeDiscoveredUrl({ url: 'http://127.0.0.1:51086', port: 51086 }) === 'http://127.0.0.1:51086',
  '本机 http 地址原样返回 origin'
)
assert(
  normalizeDiscoveredUrl({ url: 'http://127.0.0.1:51086/' }) === 'http://127.0.0.1:51086'
    && normalizeDiscoveredUrl({ url: 'https://localhost:51086' }) === 'https://localhost:51086',
  '带尾斜杠的地址归一为 origin，允许 localhost 与 https'
)
assert(
  normalizeDiscoveredUrl({ url: 'http://[::1]:51086' }) === 'http://[::1]:51086',
  '允许 IPv6 回环地址'
)
assert(
  normalizeDiscoveredUrl({ url: 'http://10.0.0.5:51086' }) === ''
    && normalizeDiscoveredUrl({ url: 'http://example.com:51086' }) === '',
  '非本机回环地址拒绝'
)
assert(
  normalizeDiscoveredUrl({ url: 'ftp://127.0.0.1:51086' }) === ''
    && normalizeDiscoveredUrl({ url: 'javascript:alert(1)' }) === '',
  '非 http/https 协议拒绝'
)
assert(
  normalizeDiscoveredUrl({ url: 'http://127.0.0.1' }) === ''
    && normalizeDiscoveredUrl({ url: 'http://127.0.0.1:0' }) === ''
    && normalizeDiscoveredUrl({ url: 'http://127.0.0.1:99999' }) === '',
  '缺少端口或端口越界拒绝'
)
assert(
  normalizeDiscoveredUrl(null) === '' && normalizeDiscoveredUrl('x') === ''
    && normalizeDiscoveredUrl({}) === '' && normalizeDiscoveredUrl({ url: 123 }) === '',
  '非法入参返回空串'
)

// ===== 前端发现函数：discoverOpencodeUrl =====

const calls = []
const okFetch = async (url, opts) => {
  calls.push({ url, opts })
  return {
    ok: true,
    status: 200,
    headers: { get: (k) => (k.toLowerCase() === 'content-type' ? 'application/json; charset=utf-8' : '') },
    json: async () => ({ pid: 2263, port: 51086, url: 'http://127.0.0.1:51086' })
  }
}
assert(
  await discoverOpencodeUrl(okFetch) === 'http://127.0.0.1:51086'
    && calls.length === 1 && calls[0].url === '/api/opencode/info' && calls[0].opts.headers.Accept === 'application/json',
  '发现函数请求同源 /api/opencode/info 并返回合法地址'
)
assert(
  await discoverOpencodeUrl(async () => ({ ok: false, status: 404, headers: { get: () => 'application/json' } })) === '',
  '中间件返回 404 时返回空串'
)
assert(
  await discoverOpencodeUrl(async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'text/html; charset=utf-8' },
    json: async () => ({ url: 'http://127.0.0.1:51086' })
  })) === '',
  '返回 HTML 内容类型（非开发服务）时不误判'
)
assert(
  await discoverOpencodeUrl(async () => { throw new Error('network') }) === '',
  '网络异常返回空串不抛错'
)
assert(
  await discoverOpencodeUrl(async () => ({
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => ({ url: 'http://10.0.0.1:51086' })
  })) === '',
  '发现结果非本机地址时拒绝'
)
assert(
  await discoverOpencodeUrl(null) === '' || await discoverOpencodeUrl(null) === 'http://127.0.0.1:51086',
  '未注入 fetch 时使用全局 fetch 且不抛错（离线环境返回空串）'
)

// ===== 接线静态断言 =====

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const read = (rel) => {
  try {
    return readFileSync(join(root, rel), 'utf-8')
  } catch {
    return ''
  }
}

const pluginSrc = read('vite-opencode-discover.js')
const viteConfigSrc = read('vite.config.js')
const connSrc = read('src/stores/connection.js')
const discoverSrc = read('src/utils/opencodeDiscover.js')

assert(
  /server\.middlewares\.use\('\/api\/opencode\/info',/.test(pluginSrc)
    && /execFileAsync\('ps', \['-axo', 'pid=,command='\]/.test(pluginSrc)
    && /Cache-Control/.test(pluginSrc) && /no-store/.test(pluginSrc)
    && /GET/.test(pluginSrc),
  'Vite 插件注册 GET /api/opencode/info 中间件，只读执行 ps 且不缓存'
)
assert(
  !/OPENCODE_PASSWORD=/.test(pluginSrc) && !/process\.env\.OPENCODE_PASSWORD/.test(pluginSrc)
    && !/env\s*:/.test(pluginSrc) && !/stdio/.test(pluginSrc),
  'Vite 插件不读取/不返回密码等凭据'
)
assert(
  /import viteOpencodeDiscoverPlugin from '\.\/vite-opencode-discover\.js'/.test(viteConfigSrc)
    && /plugins:\s*\[[\s\S]{0,160}viteOpencodeDiscoverPlugin\(\)/.test(viteConfigSrc),
  'vite.config.js 注册自动发现插件'
)
assert(
  /import \{ discoverOpencodeUrl \} from '\.\.\/utils\/opencodeDiscover\.js'/.test(connSrc)
    && /async function probe\(url\)/.test(connSrc)
    && /let result = await probe\(url\)/.test(connSrc)
    && /if \(result === 'error'\) \{[\s\S]{0,200}const found = await discoverOpencodeUrl\(\)/.test(connSrc)
    && /if \(found && found !== url\) \{[\s\S]{0,240}result = await probe\(url\)/.test(connSrc),
  'connection store 连接失败（网络错误）时自动发现新地址并重试探活'
)
assert(
  /baseUrl\.value = url[\s\S]{0,160}rememberBaseUrl\(url\)[\s\S]{0,160}persist\(\)/.test(connSrc)
    && /result === 'auth_error'/.test(connSrc)
    && /status\.value = 'error'/.test(connSrc),
  '发现到新端口立即持久化，凭据错误仍提示 auth_error，其余失败提示 error'
)
assert(
  /export function normalizeDiscoveredUrl\(info\)/.test(discoverSrc)
    && /export async function discoverOpencodeUrl\(fetchImpl\)/.test(discoverSrc)
    && /'127\.0\.0\.1', 'localhost', '\[::1\]'/.test(discoverSrc)
    && /\['127\.0\.0\.1', 'localhost', '\[::1\]'\]\.includes\(parsed\.hostname\)/.test(discoverSrc),
  '前端发现函数限制本机回环地址并支持注入 fetch'
)

console.log(`\n共 ${passCount} 项 PASS，${failCount} 项 FAIL`)
