// 项目三套文档目录 + Git 提交记录的读取封装（供项目列表记住后的预读与项目详情「文档」tab 使用）
// 数据契约：git.commits / projectDocs.tree（见 src/api/client.js 门面注释）
// 设计要点：rpc 通过参数注入（不传时动态加载默认门面），便于 node 单测用 mock 替身，避免静态拉起浏览器依赖

// 默认 rpc：动态 import 而非静态 import，保证本文件在 node 里被直接 import 时不触发 pinia / @opencode/client 加载
async function defaultRpc() {
  const { getAmuiRpc } = await import('../api/client.js')
  return getAmuiRpc()
}

// 错误统一转可读字符串（Error / 字符串 / undefined 都兜住）
function describeError(reason) {
  if (reason instanceof Error) return reason.message
  return String(reason || '未知错误')
}

// 并发读取项目文档目录树与最近 Git 提交：
// - 返回 { docs, commits }（两路都成功）或 { docs, commits, error: { docs?, commits? } }（存在失败路）
// - 单路失败降级：失败信息留在 error 里，成功路数据照常返回；整体不抛异常
export async function loadProjectDocsOverview(directory, rpc, limit = 20) {
  const resolved = rpc || (await defaultRpc())
  const [docsRes, commitsRes] = await Promise.allSettled([
    resolved.projectDocsTree(directory),
    resolved.gitCommits(directory, limit)
  ])
  const docs = docsRes.status === 'fulfilled' ? docsRes.value : null
  const commits = commitsRes.status === 'fulfilled' ? commitsRes.value?.commits || [] : []
  const error = {}
  if (docsRes.status === 'rejected') error.docs = describeError(docsRes.reason)
  if (commitsRes.status === 'rejected') error.commits = describeError(commitsRes.reason)
  return Object.keys(error).length > 0 ? { docs, commits, error } : { docs, commits }
}

// 汇总一套文档分组（section = { root, groups }）的文件总数：各 group 的 fileCount 求和；结构异常按 0 兜底
function sumGroupFiles(section) {
  const groups = Array.isArray(section?.groups) ? section.groups : []
  return groups.reduce((sum, g) => sum + (Number.isFinite(g?.fileCount) ? g.fileCount : 0), 0)
}

// 汇总三套文档的文件数（接口文档 / 项目文档 / Apollo 配置），供记住项目后的 toast 提示；不含提交数
export function summarizeProjectDocs(docs) {
  return {
    apiFiles: sumGroupFiles(docs?.api),
    projectFiles: sumGroupFiles(docs?.projectDoc),
    apolloFiles: sumGroupFiles(docs?.apollo)
  }
}
