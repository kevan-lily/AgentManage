import { OpenCode } from '@opencode/client'
import { useConnectionStore } from '@/stores/connection.js'

// 已创建的客户端单例及其构建参数指纹（地址或凭据变化时重建）
let cachedClient = null
let cachedKey = ''

// 创建（或复用）OpenCode 客户端：读取 connection store 的服务地址与 Basic 凭据
export async function getOpencodeClient() {
  const store = useConnectionStore()
  const key = `${store.baseUrl}|${store.basicUser}|${store.basicPass}`
  if (cachedClient && cachedKey === key) return cachedClient
  const headers = {}
  if (store.authHeader) headers.Authorization = store.authHeader
  cachedClient = OpenCode.make({ baseUrl: store.baseUrl, headers })
  cachedKey = key
  return cachedClient
}

// 调用 amui 插件的 RPC 方法（走 POST /api/rpc/amui/<method>，返回 payload）
async function amuiCall(method, input = {}) {
  const client = await getOpencodeClient()
  const res = await client.rpc.call({ rpcID: 'amui', method, input })
  return res.output
}

// amui 插件 RPC 的前端门面：后续任务的数据方法统一加在这里
export async function getAmuiRpc() {
  await getOpencodeClient()
  return {
    // 连通性探活：{} → { pong: boolean }
    ping: (input = {}) => amuiCall('ping', input),
    // 读用户级 opencode 配置原文：{} → { text, exists }
    configRead: () => amuiCall('config.read', {}),
    // 写用户级 opencode 配置：{ text } → { ok }；非法 JSON 由插件侧拒绝
    configWrite: (text) => amuiCall('config.write', { text }),
    // 读身份文件：{ file } → { text, exists }；file 仅限 AGENTS.md / user.md 白名单
    identityRead: (file) => amuiCall('identity.read', { file }),
    // 写身份文件：{ file, text } → { ok }；user.md 由插件侧自动维护全局配置 instructions
    identityWrite: (file, text) => amuiCall('identity.write', { file, text }),
    // 列技能：{} → { items, known }；items 扫用户级 skills 目录，known 为 known-skills 元数据数组
    skillsList: () => amuiCall('skills.list', {}),
    // 新建/更新技能：{ id, frontmatter, body } → { ok }；id 白名单与防穿越由插件侧校验
    skillsUpsert: (id, frontmatter, body) => amuiCall('skills.upsert', { id, frontmatter, body }),
    // 删除技能：{ id } → { ok }；目标不存在时插件侧幂等成功
    skillsRemove: (id) => amuiCall('skills.remove', { id }),
    // 导入本地 SKILL.md：{ id, content } → { ok }；content 为前端 FileReader 读出的文件全文
    skillsImportFile: (id, content) => amuiCall('skills.importFile', { id, content }),
    // 列每日笔记：{} → [{ date, title }]；按日期倒序，目录缺失返回空数组
    notesList: () => amuiCall('notes.list', {}),
    // 读每日笔记：{ date } → { text, exists }；date 须为 YYYY-MM-DD
    notesRead: (date) => amuiCall('notes.read', { date }),
    // 写每日笔记：{ date, text } → { ok }；date 须为 YYYY-MM-DD，覆盖写
    notesWrite: (date, text) => amuiCall('notes.write', { date, text }),
    // 搜索每日笔记：{ query, limit? } → [{ date, title, snippet }]；snippet 含命中点前后 80 字符
    notesSearch: (query, limit) => amuiCall('notes.search', limit === undefined ? { query } : { query, limit }),
    // 列 OpenChamber 记忆条目：{ query? } → { entries }；读 ~/.config/openchamber/memory.json，updatedAt 倒序
    chamberMemoryList: (query) => amuiCall('chamberMemory.list', query ? { query } : {}),
    // 保存记忆条目：{ memoryId?, title, body, type, scope } → { ok, memoryId }；无 memoryId 新建
    chamberMemorySave: (input) => amuiCall('chamberMemory.save', input),
    // 删除记忆条目：{ memoryId } → { ok }；目标不存在时插件侧幂等成功
    chamberMemoryDelete: (memoryId) => amuiCall('chamberMemory.delete', { memoryId }),
    // 列思维片段：{ tag? } → { entries }；updatedAt 倒序，tag 精确过滤
    insightList: (tag) => amuiCall('insight.list', tag ? { tag } : {}),
    // 保存思维片段：{ id?, title, tags, body, source? } → { ok, id }；无 id 新建，tags 必传可为空数组
    insightSave: (input) => amuiCall('insight.save', input),
    // 删除思维片段：{ id } → { ok }；目标不存在时插件侧幂等成功
    insightDelete: (id) => amuiCall('insight.delete', { id }),
    // 列 DDL 审计条目：{ limit?, agent? } → { version, entries }；createdAt 倒序，command 已在服务层做密码遮蔽
    ddlList: (input = {}) => amuiCall('ddl.list', input),
    // 列 git_admin 提交日志：{ date?, limit? } → { version, entries }；time 倒序，date 为本地时区 YYYY-MM-DD 当天过滤
    gitLogList: (input = {}) => amuiCall('gitlog.list', input),
    // 记录 git_admin 提交日志：{ commits?, tag?, branch?, pushed?, pushBranch?, conflict?, conflictNote?, directory?, agent?, time? } → { ok, entry }
    gitLogRecord: (input) => amuiCall('gitlog.record', input),
    // 读图谱语义边：{} → { version, generatedAt, model, edges }；文件缺失时 generatedAt=0、edges=[]
    edgeList: () => amuiCall('edge.list', {}),
    // 读文档树：{} → { groups }；白名单根分组（全局配置 / 接口文档 / 项目文档）
    docsTree: () => amuiCall('docs.tree', {}),
    // 读文档树内文件：{ rootId, path } → { text, exists, truncated, mtime }；超 256KB 截断
    docsRead: (rootId, path) => amuiCall('docs.read', { rootId, path }),
    // 本机 VSCode 打开白名单内文件/目录：{ rootId, path } → { ok, target, message }
    docsOpen: (rootId, path) => amuiCall('docs.open', { rootId, path }),
    // 列项目根项目目录（一级 + 二级）：{} → { projects: [{ name, path, mtime }] }（首页项目概览数据源）
    workspaceProjects: () => amuiCall('workspace.projects', {}),
    // 列文件 agent：{} → [{ name, path }]；agent|agents 两目录合并去重，目录缺失返回空数组
    agentsListFiles: () => amuiCall('agents.list.files', {}),
    // 读 agent 定义文件：{ name } → { text, exists }；name 仅限字母、数字、下划线、连字符
    agentsRead: (name) => amuiCall('agents.read', { name }),
    // 写 agent 定义文件（整文件原文覆盖）：{ name, text } → { ok }；name 校验与防穿越由插件侧完成
    agentsWrite: (name, text) => amuiCall('agents.write', { name, text }),
    // 删除 agent 定义文件：{ name } → { ok }；目标不存在时插件侧幂等成功
    agentsRemove: (name) => amuiCall('agents.remove', { name }),
    // 列最近项目记忆：{} → [{ directory, addedAt }]；读 amui/projects.json，最新在前
    projectsList: () => amuiCall('projects.list', {}),
    // 记住项目目录：{ directory } → { ok }；同目录去重置顶
    projectsRemember: (directory) => amuiCall('projects.remember', { directory }),
    // 忘记项目目录：{ directory } → { ok }；目标不存在时插件侧幂等成功
    projectsForget: (directory) => amuiCall('projects.forget', { directory }),
    // 读项目级配置：{ directory, scope } → { text, exists }；scope 仅限 root / opencode
    projectConfigRead: (directory, scope) => amuiCall('projectConfig.read', { directory, scope }),
    // 写项目级配置：{ directory, scope, text } → { ok }；非法 JSON 由插件侧拒绝
    projectConfigWrite: (directory, scope, text) => amuiCall('projectConfig.write', { directory, scope, text }),
    // 列命令模板：{} → [{ name, description, template }]；扫 configHome/commands/*.md
    commandsList: () => amuiCall('commands.list', {}),
    // 新建/更新命令模板：{ name, description, body } → { ok }；name 白名单由插件侧校验
    commandsWrite: (name, description, body) => amuiCall('commands.write', { name, description, body }),
    // 删除命令模板：{ name } → { ok }；目标不存在时插件侧幂等成功
    commandsRemove: (name) => amuiCall('commands.remove', { name }),
    // 导出配置备份：{} → { archiveBase64, manifest }；zip 打包白名单文件，凭据永远脱敏
    backupExport: () => amuiCall('backup.export', {}),
    // 导入配置备份：{ archiveBase64 } → { restored, skipped }；白名单外与凭据占位条目计入 skipped
    backupImport: (archiveBase64) => amuiCall('backup.import', { archiveBase64 }),
    // 列任务卡：{} → { cards }；读 amui/taskboard/taskboard.json，目录缺失返回空数组
    taskboardList: () => amuiCall('taskboard.list', {}),
    // 新建/更新任务卡：{ id?, title, description, leader, members, directory?, attachments? } → { card }；无 id 新建、有 id 更新（保留 createdAt），directory/attachments 显式传入才覆盖
    taskboardSave: (input) => amuiCall('taskboard.save', input),
    // 删除任务卡：{ id } → { ok }；目标不存在时插件侧抛错（非幂等），前端按失败提示处理
    taskboardRemove: (id) => amuiCall('taskboard.remove', { id }),
    // 更新任务卡生命周期状态（2026-12-29）：{ id, status, reason?, by? } → { card }；状态非法/卡不存在由插件侧抛业务码
    taskboardStatus: (input) => amuiCall('taskboard.status', input),
    // 上传任务卡附件：{ name, mime, dataBase64 } → { attachment }；单附件上限 5MiB，服务端按实际字节数校验
    taskboardAttachmentSave: (input) => amuiCall('taskboard.attachment.save', input),
    // 读任务卡附件：{ id } → { attachment }（含 dataBase64 内容）；非法 id 由插件侧拒绝
    taskboardAttachmentGet: (id) => amuiCall('taskboard.attachment.get', { id }),
    // 删任务卡附件：{ id } → { ok }；目录不存在时插件侧幂等成功（前端按 best-effort 处理）
    taskboardAttachmentRemove: (id) => amuiCall('taskboard.attachment.remove', { id }),
    // 列 git 仓库分支：{ directory } → { directory, current, branches }；非 git 目录 / git 不可用由插件侧抛错（前端降级处理）
    gitBranches: (directory) => amuiCall('git.branches', { directory }),
    // 列 git 仓库最近提交：{ directory, limit? } → { directory, commits: [{ hash, shortHash, message, author, date }] }；date 为 ISO 字符串
    gitCommits: (directory, limit = 20) => amuiCall('git.commits', { directory, limit }),
    // 读项目三套文档目录树：{ directory } → { project, api, projectDoc, apollo }（各套 { root, groups }；Apollo 可匹配多个服务目录，目录缺失时给 exists=false 占位 group）
    projectDocsTree: (directory) => amuiCall('projectDocs.tree', { directory }),
    // 读目录配置（2026-12-31）：{} → { home, configPath, items }；前 4 项可编辑目录，后 2 项只读展示
    directoriesRead: () => amuiCall('directories.read', {}),
    // 写目录配置：{ api, projectDoc, apollo, project } → { ok }；空串恢复默认，非法路径插件侧抛中文错误
    directoriesWrite: (payload) => amuiCall('directories.write', payload)
  }
}
