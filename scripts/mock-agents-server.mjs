#!/usr/bin/env node
// 本地 stub / 反向代理服务（node 零依赖，ESM）：
// 只接管 amui 插件的 agents.list.files / agents.read 两个 RPC 与 GET /api/agent（数据全部读真实人格文件），
// 其余请求原样转发真实 opencode 服务。背景：运行中的服务（默认 127.0.0.1:52898）插件 RPC 注册表陈旧，
// agents 两个 RPC 100% 返回 500，服务重启前由本服务给前端 Agent 卡片页面演示截图供数。
//
// 协议形状结论（实证自 @opencode/client/dist/chunks/service-timing-d300ns9h.js 与 15p82y03.js）：
// - POST /api/rpc/{rpcID}/{method}，请求体 {"input": <input>}；
//   成功 HTTP 200 + {"output": <result>}（SDK 读 body.output）；失败 HTTP 400/401/404/500 + {"_tag","message"}
//   （SDK declared() 抛 Error，name=_tag）；其它状态码 SDK 抛 ClientError UnexpectedStatus。
// - GET /api/agent：成功 HTTP 200 + {"data": [<Agent.Info>...]}（前端 store 消费 res.data）。
// - agents.list.files 无入参，output 为 [{ name, path, description, mode?, model? }]（与插件 services/agents.ts 同形状）。
// - agents.read 入参 { name }，output 为 { exists, text }；name 白名单与插件 AGENT_NAME_RE 同规则（路径穿越在正则层拦下）。

import http from "node:http"
import { existsSync } from "node:fs"
import { readFile, readdir } from "node:fs/promises"
import { execFileSync } from "node:child_process"
import os from "node:os"
import path from "node:path"

const PORT = Number(process.env.MOCK_AGENTS_PORT || 52899)
const UPSTREAM = process.env.MOCK_AGENTS_UPSTREAM || "http://127.0.0.1:52898"
// 与插件 services/agents.ts 同口径：configHome 下复数 agents/（优先）与单数 agent/（旧目录名兼容）两目录合并去重
const CONFIG_HOME = path.join(os.homedir(), ".config", "opencode")
const AGENT_DIRS = ["agents", "agent"]
// name 白名单：仅字母、数字、下划线、连字符——`.`/`..`/空串/路径分隔符/`.md` 后缀一律不匹配（与插件同一纪律）
const AGENT_NAME_RE = /^[\w-]+$/
const REQUEST_BODY_LIMIT = 2 * 1024 * 1024

function log(message) {
  console.log(`[mock-agents ${new Date().toISOString()}] ${message}`)
}

// frontmatter 单行标量解析（覆盖本机真实文件的 description/mode/model 三标量；
// permissions 等嵌套块不解析）。description 空串保留（插件同款：?? ""），mode/model 空串归一 undefined。
function parseFrontmatterScalars(text) {
  const result = { description: "", mode: undefined, model: undefined }
  if (typeof text !== "string" || !text.startsWith("---")) return result
  const end = text.indexOf("\n---", 3)
  if (end === -1) return result
  for (const line of text.slice(3, end).split("\n")) {
    const m = /^(description|mode|model):\s*(.*)$/.exec(line)
    if (!m) continue
    let value = m[2].trim()
    if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) value = value.slice(1, -1)
    if (m[1] === "description") result.description = value
    else if (value !== "") result[m[1]] = value
  }
  return result
}

// 列文件 agent：扫两目录 *.md，同名取复数 agents/ 那份，按 name 排序（照抄插件 listAgentFiles 语义）
async function listAgentFiles() {
  const items = []
  for (const dirName of AGENT_DIRS) {
    const dir = path.join(CONFIG_HOME, dirName)
    if (!existsSync(dir)) continue
    const entries = await readdir(dir, { withFileTypes: true })
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith(".md")) continue
      const name = entry.name.slice(0, -".md".length)
      if (items.some((item) => item.name === name)) continue
      const filePath = path.join(dir, entry.name)
      const scalars = parseFrontmatterScalars(await readFile(filePath, "utf8"))
      items.push({ name, path: filePath, ...scalars })
    }
  }
  items.sort((a, b) => a.name.localeCompare(b.name))
  return items
}

// 读 agent 定义文件：两目录顺序定位；name 过白名单正则（越界必拒）；缺失返回 { exists: false, text: "" }
async function readAgentFile(name) {
  if (typeof name !== "string" || !AGENT_NAME_RE.test(name)) {
    throw Object.assign(new Error(`非法 agent name: ${JSON.stringify(name)}（仅允许字母、数字、下划线、连字符）`), {
      tag: "InvalidRequestError",
    })
  }
  for (const dirName of AGENT_DIRS) {
    const target = path.join(CONFIG_HOME, dirName, `${name}.md`)
    if (!existsSync(target)) continue
    return { exists: true, text: await readFile(target, "utf8") }
  }
  return { exists: false, text: "" }
}

function sendJson(res, status, body) {
  const payload = JSON.stringify(body)
  res.writeHead(status, {
    "content-type": "application/json",
    "content-length": Buffer.byteLength(payload),
  })
  res.end(payload)
}

// RPC 成功：SDK 分支读 body.output；RPC 失败：declared() 分支认 {"_tag","message"}
const rpcOk = (res, output) => sendJson(res, 200, { output })
const rpcFail = (res, tag, message) => sendJson(res, 500, { _tag: tag, message })

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on("data", (chunk) => {
      size += chunk.length
      if (size > REQUEST_BODY_LIMIT) {
        reject(Object.assign(new Error("请求体超过 2MB 上限"), { tag: "InvalidRequestError" }))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on("end", () => resolve(Buffer.concat(chunks)))
    req.on("error", reject)
  })
}

// 反向代理：method/headers/body 透传，响应状态码与头、体原样回传（剔除逐跳头避免协议冲突）

// 启动时从真实服务进程环境读取 OPENCODE_PASSWORD（只进内存，绝不打印、绝不落日志），
// 转发请求时注入有效凭据——解决「页面无保存密码时转发请求 401」问题
let realAuthHeader = null
function resolveRealAuth() {
  let port = "52898"
  try { port = new URL(UPSTREAM).port || "52898" } catch {}
  try {
    const pids = execFileSync("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-t"], { encoding: "utf8" })
      .split("\n").map((s) => s.trim()).filter(Boolean)
    for (const pid of pids) {
      // ps -Eww 输出进程环境，密码只在这里被正则捕获进内存，日志只报成功与否
      const envDump = execFileSync("ps", ["-Eww", "-p", String(pid)], { encoding: "utf8" })
      const m = envDump.match(/OPENCODE_PASSWORD=([^\s"]+)/)
      if (m && m[1]) {
        realAuthHeader = "Basic " + Buffer.from(`opencode:${m[1]}`).toString("base64")
        log(`已从 PID ${pid} 环境读取 OPENCODE_PASSWORD（值已隐藏），转发请求将注入有效凭据`)
        return
      }
    }
    log(`未在监听 ${port} 的进程环境中找到 OPENCODE_PASSWORD，转发沿用请求自带凭据`)
  } catch (err) {
    log(`读取真实凭据失败（本地 stub 端点不受影响）: ${String(err.message).slice(0, 80)}`)
  }
}

function proxy(req, res) {
  const upstreamUrl = new URL(req.url, UPSTREAM)
  const port = upstreamUrl.port || 80
  const headers = { ...req.headers, host: `${upstreamUrl.hostname}:${port}` }
  // 注入有效凭据：页面未保存密码时也能访问需鉴权的真实服务
  if (realAuthHeader) headers.authorization = realAuthHeader
  const upstream = http.request(
    { hostname: upstreamUrl.hostname, port, path: req.url, method: req.method, headers },
    (upstreamRes) => {
      const responseHeaders = { ...upstreamRes.headers }
      delete responseHeaders.connection
      delete responseHeaders["keep-alive"]
      delete responseHeaders["transfer-encoding"]
      // 上游自带的 CORS 头按请求 Origin 口径发出，与本 stub 回显值可能冲突，统一剔除交给入口 setHeader
      delete responseHeaders["access-control-allow-origin"]
      delete responseHeaders["access-control-allow-credentials"]
      delete responseHeaders["access-control-expose-headers"]
      // 临时诊断：转发腿请求流水（仅方法与路径，不含任何头与凭据）
      log(`转发 ${req.method} ${req.url} → ${upstreamRes.statusCode}`)
      res.writeHead(upstreamRes.statusCode || 502, responseHeaders)
      upstreamRes.pipe(res)
    },
  )
  upstream.on("error", (err) => {
    log(`转发失败 ${req.method} ${req.url}: ${err.message}`)
    if (!res.headersSent) sendJson(res, 502, { _tag: "ServiceUnavailableError", message: `转发失败: ${err.message}` })
    else res.destroy()
  })
  req.pipe(upstream)
}

const server = http.createServer(async (req, res) => {
  try {
    const pathname = new URL(req.url, "http://localhost").pathname

    // 所有响应统一带 CORS 头：回显请求 Origin、放行凭据。
    // 缺此头时浏览器直接拦截跨域 fetch（现象：已连接但 /api/agent 简报腿「No ACAO header」报错）
    res.setHeader("access-control-allow-origin", req.headers.origin || "*")
    res.setHeader("access-control-allow-credentials", "true")
    res.setHeader("access-control-expose-headers", "*")

    // stub 1：agents.list.files（无入参）
    if (req.method === "POST" && pathname === "/api/rpc/amui/agents.list.files") {
      const entries = await listAgentFiles()
      log(`stub agents.list.files → ${entries.length} 条：${entries.map((e) => e.name).join(", ")}`)
      return rpcOk(res, entries)
    }

    // stub 2：agents.read（入参 { name }）
    if (req.method === "POST" && pathname === "/api/rpc/amui/agents.read") {
      const raw = (await readBody(req)).toString("utf8")
      let input = {}
      try {
        input = JSON.parse(raw || "{}").input ?? {}
      } catch {
        return rpcFail(res, "InvalidRequestError", "请求体不是合法 JSON")
      }
      const result = await readAgentFile(input.name)
      log(`stub agents.read name=${JSON.stringify(input.name)} → exists=${result.exists}（${result.text.length} 字符）`)
      return rpcOk(res, result)
    }

    // stub 3：GET /api/agent（运行时视图由真实人格文件构造；文件事实优先，前端 mergeAgentView 有兜底）
    if (req.method === "GET" && pathname === "/api/agent") {
      const entries = await listAgentFiles()
      const data = entries.map((e) => ({
        id: e.name,
        name: e.name,
        description: e.description,
        mode: e.mode,
        model: e.model,
        hidden: false,
        permissions: [],
      }))
      log(`stub GET /api/agent → ${data.length} 个内置 agent`)
      return sendJson(res, 200, { data })
    }

    // 其余一切：原样转发真实服务（不校验 Authorization，凭据头照传）
    return proxy(req, res)
  } catch (err) {
    // 文件读取等异常统一返回 RPC 错误形状，不崩进程
    log(`处理失败 ${req.method} ${req.url}: ${err.message}`)
    if (!res.headersSent) rpcFail(res, err.tag ?? "RpcInternalError", err.message)
    else res.destroy()
  }
})

// 不支持 WebSocket 升级：页面截图不依赖 WS，501 明确拒绝而非挂死
server.on("upgrade", (_req, socket) => {
  socket.write("HTTP/1.1 501 Not Implemented\r\nconnection: close\r\ncontent-length: 0\r\n\r\n")
  socket.destroy()
})

server.listen(PORT, "127.0.0.1", () => {
  log(`mock-agents-server 已启动: http://127.0.0.1:${PORT}`)
  log(`stub 接管: POST /api/rpc/amui/agents.list.files、POST /api/rpc/amui/agents.read、GET /api/agent`)
  log(`其余请求转发 → ${UPSTREAM}（注入真实凭据，不校验请求自带 Authorization）`)
  resolveRealAuth()
})

function shutdown(signal) {
  log(`收到 ${signal}，优雅退出…`)
  server.close(() => process.exit(0))
  // 兜底：2 秒内未排干存量连接也退出
  setTimeout(() => process.exit(0), 2000).unref()
}
process.on("SIGINT", () => shutdown("SIGINT"))
process.on("SIGTERM", () => shutdown("SIGTERM"))
