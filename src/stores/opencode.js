import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { getOpencodeClient, getAmuiRpc } from '@/api/client.js'
import { useConnectionStore } from '@/stores/connection.js'
import { parseJsonc } from '@/utils/jsonc.js'
import { parseAgentFile, extractPersona } from '@/utils/agentfile.js'
import { toSessionList } from '@/utils/sessionGraph.js'
import { planTaskStatusUpdates } from '@/utils/taskStatus.js'
import { createEventStream } from '@/utils/opencodeEventStream.js'

// OpenCode 配置数据链 store：读走内置 GET /api/config（合并生效结果）+ 插件 RPC 读原文；
// 写走插件 RPC 直写用户级 ~/.config/opencode/opencode.json（不碰 OpenChamber 托管文件）
export const useOpenCodeStore = defineStore('opencode', () => {
  const connectionStore = useConnectionStore()

  // 用户级配置文件原文（含注释），插件 config.read 返回
  const configText = ref('')
  // 配置文件是否存在（目录缺失视为 false，不报错）
  const configExists = ref(false)
  // 原文 parseJsonc 的结果（用户文件内容）；解析失败时为 null
  const configParsed = ref(null)
  // 内置 GET /api/config 的合并生效结果（ConfigEntry 文档数组，只读对照用）
  const serverConfig = ref(null)
  // 是否已成功加载过一次
  const loaded = ref(false)
  // 加载中标记
  const loading = ref(false)

  // 用本地原文刷新 configParsed（校验通过才更新，失败置 null）
  function refreshParsed() {
    try {
      configParsed.value = parseJsonc(configText.value)
    } catch {
      configParsed.value = null
    }
  }

  // 连接服务并加载配置：内置 GET /api/config 取合并结果 + 插件 RPC 读用户文件原文
  async function loadConfig() {
    loading.value = true
    try {
      const ok = await connectionStore.ensureConnected()
      if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
      const client = await getOpencodeClient()
      const rpc = await getAmuiRpc()
      // 两个数据源相互独立，任一失败都中断加载
      const [entries, file] = await Promise.all([
        client.config.get(),
        rpc.configRead()
      ])
      serverConfig.value = entries
      configExists.value = file.exists
      configText.value = file.text
      refreshParsed()
      loaded.value = true
    } finally {
      loading.value = false
    }
  }

  // 保存配置原文：本地先校验（非法不发请求），再经插件 RPC 原子写用户级文件
  async function saveConfig(text) {
    // 前置校验：与插件侧 parseJsonc 同规则，非法直接抛错、不发起请求
    parseJsonc(text)
    const rpc = await getAmuiRpc()
    await rpc.configWrite(text)
    configText.value = text
    refreshParsed()
    configExists.value = true
  }

  // ===== 身份文件数据链：AGENTS.md（全局指令）与 user.md（用户画像），插件侧白名单两文件 =====

  // 身份文件原文（按白名单文件名存取；目录或文件缺失时 text 为空串）
  const identityText = ref({ 'AGENTS.md': '', 'user.md': '' })
  // 身份文件是否存在（false 为新建态）
  const identityExists = ref({ 'AGENTS.md': false, 'user.md': false })

  // 读身份文件原文（目录或文件缺失视为空数据，exists=false 不报错）
  async function loadIdentity(file) {
    const rpc = await getAmuiRpc()
    const res = await rpc.identityRead(file)
    identityText.value[file] = res.text
    identityExists.value[file] = res.exists
    return res
  }

  // 保存身份文件；user.md 保存成功后尽力刷新配置原文快照
  // （插件侧已把 user.md 追加进全局配置 instructions；刷新失败只告警不报错——
  //   文件本身已落盘成功，若在这里中断会让用户误以为「保存失败」）
  async function saveIdentity(file, text) {
    const rpc = await getAmuiRpc()
    await rpc.identityWrite(file, text)
    identityText.value[file] = text
    identityExists.value[file] = true
    if (file === 'user.md') {
      try {
        const res = await rpc.configRead()
        configText.value = res.text
        configExists.value = res.exists
        refreshParsed()
      } catch (e) {
        console.warn('保存 user.md 后刷新配置快照失败（文件已保存成功）：', e)
      }
    }
  }

  // ===== 技能数据链：插件 skills.*（扫 configHome/skills 目录 + amui/known-skills.json 元数据）=====

  // 已安装技能列表（skills.list 的 items：{ id, name, description, enabled, path }）
  const skillsItems = ref([])
  // known-skills 元数据数组（{ id, name, description, category }，含未安装的「可用技能」）
  const knownSkills = ref([])
  // 技能列表是否已成功加载过一次
  const skillsLoaded = ref(false)

  // 加载技能列表（items + known）；首次调用时插件侧会自动创建 known-skills.json
  async function loadSkills() {
    const ok = await connectionStore.ensureConnected()
    if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
    const rpc = await getAmuiRpc()
    const res = await rpc.skillsList()
    skillsItems.value = res.items
    knownSkills.value = res.known
    skillsLoaded.value = true
    return res
  }

  // 新建/更新技能（表单语义）；成功后重拉列表保持快照一致
  async function upsertSkill(id, frontmatter, body) {
    const rpc = await getAmuiRpc()
    await rpc.skillsUpsert(id, frontmatter, body)
    await loadSkills()
  }

  // 删除技能；成功后重拉列表
  async function removeSkill(id) {
    const rpc = await getAmuiRpc()
    await rpc.skillsRemove(id)
    await loadSkills()
  }

  // 导入本地 SKILL.md（前端读出全文后传 content）；成功后重拉列表
  async function importSkillFile(id, content) {
    const rpc = await getAmuiRpc()
    await rpc.skillsImportFile(id, content)
    await loadSkills()
  }

  // ===== 记忆与笔记数据链：OpenChamber 记忆走 chamberMemory.*（~/.config/openchamber/memory.json），
  // 每日笔记走插件 notes.*（自管理目录 ~/.config/opencode/amui/）=====

  // 文档树（docs.tree 的分组树：全局配置 / 接口文档 / 项目文档，白名单内真实文件）
  const docsGroups = ref([])
  // 文档树是否已成功加载过一次
  const docsLoaded = ref(false)

  // 加载文档树（根目录缺失的分组由插件侧跳过，空数组即无文档态）
  async function loadDocs() {
    const rpc = await getAmuiRpc()
    const res = await rpc.docsTree()
    docsGroups.value = res.groups
    docsLoaded.value = true
    return res
  }

  // 读文档树内文件（rootId + 根内相对路径；超 256KB 插件侧截断标记 truncated）
  async function readDoc(rootId, path) {
    const rpc = await getAmuiRpc()
    return rpc.docsRead(rootId, path)
  }

  // 本机 VSCode 打开文档树内文件/目录（返回 { ok, target, message }，失败前端提示）
  async function openDoc(rootId, path) {
    const rpc = await getAmuiRpc()
    return rpc.docsOpen(rootId, path)
  }

  // 目录配置（2026-12-31）：directories.read 返回 { home, configPath, items }
  const directories = ref(null)
  const directoriesLoaded = ref(false)
  async function loadDirectories() {
    const rpc = await getAmuiRpc()
    const res = await rpc.directoriesRead()
    directories.value = res
    directoriesLoaded.value = true
    return res
  }
  async function saveDirectories(payload) {
    const rpc = await getAmuiRpc()
    return rpc.directoriesWrite(payload)
  }
  // 按 key 取目录配置项（未加载时返回 null）
  function directoryItem(key) {
    return (directories.value?.items || []).find((item) => item.key === key) || null
  }
  // 路径缩写：home 前缀替换为 ~
  function abbreviateHome(path) {
    const home = directories.value?.home || ''
    if (home && typeof path === 'string' && path.startsWith(home)) return '~' + path.slice(home.length)
    return path || ''
  }

  // 项目根项目目录（~/Desktop/WorkStation 一级 + 二级，按修改时间倒序；项目概览数据源）
  const workspaceProjects = ref([])
  const workspaceProjectsLoaded = ref(false)
  async function loadWorkspaceProjects() {
    const rpc = await getAmuiRpc()
    const res = await rpc.workspaceProjects()
    workspaceProjects.value = res.projects
    workspaceProjectsLoaded.value = true
    return res.projects
  }

  // OpenChamber 记忆条目（chamberMemory.list 的 entries，updatedAt 倒序）
  const memoryEntries = ref([])
  // 记忆条目是否已成功加载过一次
  const memoryEntriesLoaded = ref(false)

  // 加载 OpenChamber 记忆条目（文件缺失/损坏时插件返回空态，即新建态而非错误）
  async function loadMemoryEntries() {
    const rpc = await getAmuiRpc()
    const res = await rpc.chamberMemoryList()
    memoryEntries.value = res.entries
    memoryEntriesLoaded.value = true
    return memoryEntries.value
  }

  // 保存记忆条目（无 memoryId 新建 / 有则更新）；成功后重拉列表保持快照一致
  async function saveMemoryEntry(input) {
    const rpc = await getAmuiRpc()
    const res = await rpc.chamberMemorySave(input)
    await loadMemoryEntries()
    return res
  }

  // 删除记忆条目；成功后重拉列表保持快照一致
  async function deleteMemoryEntry(memoryId) {
    const rpc = await getAmuiRpc()
    await rpc.chamberMemoryDelete(memoryId)
    await loadMemoryEntries()
  }

  // 思维片段（insight.list 的 entries，updatedAt 倒序；agent 与人工共写）
  const insightEntries = ref([])
  // 思维片段是否已成功加载过一次
  const insightEntriesLoaded = ref(false)

  // 加载思维片段（文件缺失/损坏时插件返回空态，即新建态而非错误）
  async function loadInsightEntries() {
    const rpc = await getAmuiRpc()
    const res = await rpc.insightList()
    insightEntries.value = res.entries
    insightEntriesLoaded.value = true
    return insightEntries.value
  }

  // 保存思维片段（无 id 新建 / 有则更新）；成功后重拉列表保持快照一致
  async function saveInsightEntry(input) {
    const rpc = await getAmuiRpc()
    const res = await rpc.insightSave(input)
    await loadInsightEntries()
    return res
  }

  // 删除思维片段；成功后重拉列表保持快照一致
  async function deleteInsightEntry(id) {
    const rpc = await getAmuiRpc()
    await rpc.insightDelete(id)
    await loadInsightEntries()
  }

  // 图谱语义边文件快照（edge.list 的返回，edges 元素 { a, b, reason }；buildEdges 的词面边由视图侧叠加）
  const graphEdgesFile = ref({ version: 1, generatedAt: 0, model: '', edges: [] })

  // 加载图谱语义边（spec 要求静默降级：失败时仅 warn 一句并保持默认空对象，绝不置错误态）
  async function loadGraphEdges() {
    try {
      const rpc = await getAmuiRpc()
      graphEdgesFile.value = await rpc.edgeList()
    } catch (err) {
      console.warn('加载图谱语义边失败，已按空语义边降级', err)
      graphEdgesFile.value = { version: 1, generatedAt: 0, model: '', edges: [] }
    }
    return graphEdgesFile.value
  }

  // 每日笔记列表（notes.list 的 [{ date, title }]，按日期倒序）
  const notesList = ref([])
  // 笔记列表是否已成功加载过一次
  const notesLoaded = ref(false)

  // 加载每日笔记列表（目录缺失时插件返回空数组，即空数据新建态）
  async function loadNotes() {
    const ok = await connectionStore.ensureConnected()
    if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
    const rpc = await getAmuiRpc()
    notesList.value = await rpc.notesList()
    notesLoaded.value = true
    return notesList.value
  }

  // 读单篇笔记内容（按需拉取，不在 store 缓存全量正文）
  async function readNote(date) {
    const rpc = await getAmuiRpc()
    return rpc.notesRead(date)
  }

  // 保存笔记；成功后重拉列表（首个 h1 标题可能变化），保持快照一致
  async function saveNote(date, text) {
    const rpc = await getAmuiRpc()
    await rpc.notesWrite(date, text)
    await loadNotes()
  }

  // 搜索每日笔记（子串匹配，snippet 含命中点前后 80 字符，limit 缺省 20）
  async function searchNotes(query, limit) {
    const rpc = await getAmuiRpc()
    return rpc.notesSearch(query, limit)
  }

  // ===== Agent 数据链：内置 agent 走内置 API client.agent.list；文件 agent 走插件 agents.* =====

  // 内置 + 文件的全部 agent（client.agent.list 的 data：{ id, name, mode, hidden, permissions, ... }）
  // permissions 是服务端合成的扁平规则数组 [{ action, resource, effect }]，前端只读展示用
  const builtinAgents = ref([])
  // 内置 agent 列表是否已成功加载过一次
  const agentsLoaded = ref(false)

  // 加载内置 agent 列表（含文件 agent 的运行时视图；数据源 GET /api/agent）
  async function loadBuiltinAgents() {
    const ok = await connectionStore.ensureConnected()
    if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
    const client = await getOpencodeClient()
    const res = await client.agent.list()
    builtinAgents.value = res.data || []
    agentsLoaded.value = true
    return builtinAgents.value
  }

  // 文件 agent 列表（agents.list.files 的 [{ name, path }]，agent|agents 两目录合并去重）
  const agentFiles = ref([])
  // 文件 agent 列表是否已成功加载过一次
  const agentFilesLoaded = ref(false)

  // 加载文件 agent 列表
  async function loadAgentFiles() {
    const ok = await connectionStore.ensureConnected()
    if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
    const rpc = await getAmuiRpc()
    agentFiles.value = await rpc.agentsListFiles()
    agentFilesLoaded.value = true
    return agentFiles.value
  }

  // 读 agent 定义文件原文（目录或文件缺失视为空数据，exists=false 不报错）
  async function readAgentFile(name) {
    const rpc = await getAmuiRpc()
    return rpc.agentsRead(name)
  }

  // 保存 agent 定义文件（整文件原文覆盖）；成功后重拉文件列表保持快照一致
  async function saveAgentFile(name, text) {
    const rpc = await getAmuiRpc()
    await rpc.agentsWrite(name, text)
    await loadAgentFiles()
  }

  // 删除 agent 定义文件；成功后重拉文件列表
  async function removeAgentFile(name) {
    const rpc = await getAmuiRpc()
    await rpc.agentsRemove(name)
    await loadAgentFiles()
  }

  // 文件 agent 详情快照（Map<name, { description, mode, model, personaName, persona }>）：
  // 文件原文 frontmatter 的解析结果 + 正文「## 人格特征」小节（extractPersona 解析出人格名与全文）。
  // 用途：某文件 agent 被服务端拒载（如 frontmatter permissions 含非法 action）时，
  // GET /api/agent 运行时视图缺该行、description 为空导致岗位识别失效、卡片被「未设岗折叠」隐藏；
  // 卡片墙 mergeAgentView 用本快照兜底补 description/mode/model/persona*，保证岗位与人格可见（2026-12-16 修复）。
  const agentFileDetails = ref(new Map())

  // 批量读文件 agent 原文并解析出 description/mode/model + 正文人格小节（personaName/persona）组成快照。
  // 跟随 agentFiles 加载后触发；单文件读取失败静默跳过（拒载场景本就可能读到坏文件），
  // 整体不抛错、失败降级为空 Map，不阻塞页面加载。
  async function loadAgentFileDetails() {
    const details = new Map()
    await Promise.allSettled(
      agentFiles.value.map(async (f) => {
        const res = await readAgentFile(f.name)
        if (!res?.exists || typeof res.text !== 'string') return
        const parsed = parseAgentFile(res.text)
        // persona* 取自正文「## 人格特征」小节：快照缺字段时调用方按空串降级、不渲染人格展示
        details.set(f.name, {
          description: parsed.description || '',
          mode: parsed.mode || '',
          model: parsed.model || '',
          ...extractPersona(parsed.body)
        })
      })
    )
    agentFileDetails.value = details
    return details
  }

  // ===== agent id → 中文人格名映射（2026-12-16 全站中文名主显示）=====
  // 键对齐口径：agentFileDetails 的键 = agents.list.files 的 name = 文件名去 .md 后缀 = 运行时 agent id
  // （插件侧 agents.ts 实测 name = entry.name.slice(0, -".md".length)；mergeAgentView 的「文件 name === 运行时 id」同口径）。
  // 值取快照 personaName（正文「## 人格特征」首句人名）。无文件人格的 agent（explore/general/lizhengkai_skill
  // 等内置）不在表内，消费方按未命中回退显示 id。仅显示层用：拖拽/保存/会话入参仍传 id，不许传中文名
  const agentPersonaNameMap = computed(() => {
    const map = new Map()
    for (const [id, d] of agentFileDetails.value) {
      if (d?.personaName) map.set(id, d.personaName)
    }
    return map
  })

  // 保存配置的单个权限类字段（permissions / policies）：读原文 → parseJsonc → 改字段 → 序列化 → config.write
  // 复用既有 configWrite 写路径（不新造写路径）；注释会在重写时丢失（JSON.stringify 不保留注释）
  async function saveConfigField(field, value) {
    if (!configExists.value) throw new Error('配置文件不存在，请先在基础配置页创建')
    if (!configParsed.value) throw new Error('配置解析失败，请先在基础配置页修复 JSON 语法')
    // 深拷贝 parsed，避免直接改 store 快照；value 传 null 表示删除该字段
    const next = JSON.parse(JSON.stringify(configParsed.value))
    if (value === null) {
      delete next[field]
    } else {
      next[field] = value
    }
    await saveConfig(JSON.stringify(next, null, 2) + '\n')
  }

  // ===== Provider / 模型数据链：内置 SDK 列表只读对照 + configParsed.providers 可写编辑 =====

  // SDK 内置 provider 列表（client.provider.list 的 data：[{ id, name, activation, package, settings }]）
  // 只读对照用：标记 configParsed.providers 里的 providerID 是否被 SDK 识别（内置已知 provider）
  const providerList = ref([])
  // provider 列表是否已成功加载过一次
  const providerListLoaded = ref(false)

  // 加载 SDK provider 列表
  async function loadProviders() {
    const ok = await connectionStore.ensureConnected()
    if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
    const client = await getOpencodeClient()
    const res = await client.provider.list()
    providerList.value = res.data || []
    providerListLoaded.value = true
    return providerList.value
  }

  // SDK 可用模型列表（client.model.list 的 data：[{ id, modelID, providerID, name, capabilities, limit, cost, ... }]）
  // 内置与用户自定义模型的运行时合并视图（只读），快速切换默认模型的候选用它
  const modelList = ref([])
  // 模型列表是否已成功加载过一次
  const modelListLoaded = ref(false)

  // 加载 SDK 模型列表
  async function loadModels() {
    const ok = await connectionStore.ensureConnected()
    if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
    const client = await getOpencodeClient()
    const res = await client.model.list()
    modelList.value = res.data || []
    modelListLoaded.value = true
    return modelList.value
  }

  // 把顶层 model 字段值归一化为 { providerID, model }；无法识别时返回 null。
  // OpenCode 顶层 model 允许两种形态（官方 schema）：
  // 字符串 "providerID/model"（ModelShort，可带 #variant）或对象 { providerID, model, variant? }
  function normalizeModelField(value) {
    if (!value) return null
    if (typeof value === 'string') {
      const i = value.indexOf('/')
      if (i <= 0 || i === value.length - 1) return null
      return { providerID: value.slice(0, i), model: value.slice(i + 1) }
    }
    if (typeof value === 'object' && typeof value.providerID === 'string' && typeof value.model === 'string') {
      return { providerID: value.providerID, model: value.model }
    }
    return null
  }

  // 切换默认模型：写顶层 model 字段（保留配置里已有的形态——原为字符串则继续写字符串）；
  // 复用 saveConfigField 的「深拷贝 parsed → 改字段 → 整体保存」写路径
  async function setDefaultModel(providerID, modelID) {
    const prev = configParsed.value ? configParsed.value.model : undefined
    // 原值为合法 "providerID/model" 字符串 → 保留字符串形态写入；缺失或对象形态 → 写对象
    const nextModel = typeof prev === 'string' && normalizeModelField(prev) ? `${providerID}/${modelID}` : { providerID, model: modelID }
    await saveConfigField('model', nextModel)
  }

  // providers 统一视图（展示与写底版共用）：
  // 新字段 providers 优先；用户文件只有旧字段 provider（deprecated，单数）时映射出新形态视图——
  // npm → package、options → settings、models 原样，其余未知键保留（服务端会剥不认识的键）。
  // 新旧并存时服务端以 providers 为准（本机实测确认），所以写路径始终写新字段 providers，
  // 旧字段不动（deprecated 不再生效，由用户自行清理）。
  const providersView = computed(() => {
    const parsed = configParsed.value
    if (!parsed) return {}
    if (parsed.providers && typeof parsed.providers === 'object') return parsed.providers
    const legacy = parsed.provider
    if (!legacy || typeof legacy !== 'object') return {}
    const view = {}
    for (const [id, p] of Object.entries(legacy)) {
      if (!p || typeof p !== 'object') continue
      const entry = { ...p }
      if (entry.options && typeof entry.options === 'object') {
        entry.settings = { ...entry.options }
        delete entry.options
      }
      if (entry.npm !== undefined) {
        entry.package = entry.npm
        delete entry.npm
      }
      view[id] = entry
    }
    return view
  })

  // 用户文件是否已用新 providers 字段（false = 仅有旧 provider 字段，首次保存会新增 providers 键）
  const providersFieldIsNew = computed(() => {
    const parsed = configParsed.value
    return !!(parsed && parsed.providers && typeof parsed.providers === 'object')
  })

  // ===== MCP 数据链：配置 mcp.servers 增删改（复用 config.write 写路径）+ 运行时状态（SDK client.mcp.list 直查）=====

  // mcp 配置规范化视图（展示与写底版共用），与插件 plugin/src/services/mcp.ts 的 normalizeMcpServers 同规则
  // （镜像先例：stripJsonc 与前端 src/utils/jsonc.js 保持一致，规则由插件 test/mcp.test.ts 固化）。
  // 实测依据（OpenCode 2.3.2 官方 schema）：官方形态 mcp = { timeout?, servers: { name: 条目 } }，
  // 条目为 local（type+command: string[]）| remote（type+url: string），启用语义字段是 disabled（无 enabled 字段）；
  // 本机用户文件是旧兼容形态（mcp 直接是服务器字典、无 servers 层），服务端能兼容读取，
  // 所以读路径双层兼容、写路径统一写官方形态 servers（写时顶层兼容条目并入 servers，避免双源加载）。
  const mcpServersView = computed(() => {
    const parsed = configParsed.value
    if (!parsed) return { servers: [], source: 'none' }
    const mcp = parsed.mcp
    if (!mcp || typeof mcp !== 'object' || Array.isArray(mcp)) return { servers: [], source: 'none' }
    // 官方 servers 层优先（层本身非对象时按空层处理，不回落顶层，避免同一条目双源歧义）
    let entries
    let source
    if ('servers' in mcp) {
      source = 'servers'
      const layer = mcp.servers
      entries = layer && typeof layer === 'object' && !Array.isArray(layer) ? Object.entries(layer) : []
    } else {
      // 顶层字典兼容形态：servers/timeout 是官方保留键，不当作服务器条目
      source = 'legacy'
      entries = Object.entries(mcp).filter(([key]) => key !== 'servers' && key !== 'timeout')
    }
    const servers = entries
      .map(([name, value]) => {
        // 条目校验与插件 normalizeEntry 同规则：形状非法标 bad 并给原因，不抛错、不静默丢弃。
        // 非对象条目原值放 raw 保留（与插件 NormalizedMcpServer.raw 镜像），写回时不被改写成 {}
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
          return { name, type: 'unknown', config: {}, raw: value, bad: true, error: '条目必须是对象' }
        }
        const type = value.type
        if (type === 'local') {
          const ok = Array.isArray(value.command) && value.command.every((item) => typeof item === 'string')
          if (!ok) return { name, type, config: value, bad: true, error: 'local 条目的 command 必须是字符串数组' }
          return { name, type, config: value, bad: false }
        }
        if (type === 'remote') {
          if (typeof value.url !== 'string') return { name, type, config: value, bad: true, error: 'remote 条目的 url 必须是字符串' }
          return { name, type, config: value, bad: false }
        }
        if (typeof type !== 'string') {
          return { name, type: 'unknown', config: value, bad: true, error: '缺少 type 字段（须为 local 或 remote）' }
        }
        return { name, type: 'unknown', config: value, bad: true, error: `type 须为 local 或 remote，实际为 ${type}` }
      })
      .sort((a, b) => (a.name < b.name ? -1 : 1))
    return { servers, source }
  })

  // 写 mcp.servers：整体替换 servers 字典；保留官方保留键 timeout；
  // 顶层兼容条目不再写出（调用方传入的全量字典已含其迁移版本，避免双源加载同名服务器）
  // nextServers: Record<name, 条目对象>；复用 saveConfigField 的「深拷贝 parsed → 改字段 → 整体保存」写路径
  async function saveMcpServers(nextServers) {
    const parsed = configParsed.value
    const mcp = parsed && parsed.mcp && typeof parsed.mcp === 'object' && !Array.isArray(parsed.mcp) ? parsed.mcp : {}
    const next = {}
    if (mcp.timeout !== undefined) next.timeout = mcp.timeout
    next.servers = nextServers
    await saveConfigField('mcp', next)
  }

  // MCP 运行时状态列表（client.mcp.list 直查内置 GET /api/mcp，与 provider.list/model.list 同一 SDK 直查模式；
  // 插件转发不可行：handler 上下文无服务凭据，且状态无聚合价值——brief 已授权省略 mcp.status RPC）
  const mcpStatus = ref([])
  // 状态端点不可用标记（true 时 UI 显示占位提示，不崩溃——T4 unavailable 先例）
  const mcpStatusUnavailable = ref(false)
  const mcpStatusLoaded = ref(false)
  const mcpStatusLoading = ref(false)

  // 加载运行时状态；端点失败时置 unavailable 并抛错（组件 catch 后展示占位提示）
  async function loadMcpStatus() {
    if (mcpStatusLoading.value) return // 防重入
    mcpStatusLoading.value = true
    try {
      const ok = await connectionStore.ensureConnected()
      if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
      const client = await getOpencodeClient()
      const res = await client.mcp.list()
      mcpStatus.value = res.data || []
      mcpStatusUnavailable.value = false
      mcpStatusLoaded.value = true
    } catch (e) {
      mcpStatus.value = []
      mcpStatusUnavailable.value = true
      mcpStatusLoaded.value = true
      throw e
    } finally {
      mcpStatusLoading.value = false
    }
  }

  // ===== 项目数据链：内置 GET /api/project（服务端已见项目）+ 插件 projects.*（最近项目记忆）=====

  // 服务端已见项目列表（GET /api/project 的数组：{ id, canonical, vcs?, icon?, time, sandboxes }）
  const projects = ref([])
  // 最近项目记忆（插件 projects.list 的 [{ directory, addedAt }]，最新在前）
  const rememberedProjects = ref([])
  // 项目列表是否已成功加载过一次
  const projectsLoaded = ref(false)
  // 会话计数（按 projectID 分组：{ [projectID]: 数量 }，来自最近 200 条会话的本地分组）
  const sessionCounts = ref({})

  // 项目判定口径（2026-12-28 用户要求）：只有目录下有 .git 的才算项目。
  // 内置项目看 OpenCode 服务端探测的 vcs 字段（非 git 目录没有 vcs，实测与目录 .git 存在性一致）；
  // 最近项目记忆逐目录用 git.branches 校验（非 git 目录与不存在目录都会抛错排除）。
  function isGitProject(project) {
    return typeof project?.vcs === 'string' && project.vcs !== ''
  }
  async function filterGitRemembered(rpc, list) {
    const checked = await Promise.all(
      (list || []).map(async (entry) => {
        try {
          await rpc.gitBranches(entry.directory)
          return entry
        } catch {
          return null
        }
      })
    )
    return checked.filter(Boolean)
  }

  // 加载项目列表：内置列表 + 最近记忆 + 会话计数三路并发。
  // 内置列表与会话计数失败时中断加载（核心数据）；记忆列表失败只降级为空（辅助数据，不阻塞页面）。
  // 防重入（对齐 loadMcpStatus 模式）：进行中直接 return，避免 onMounted+手动刷新并发重复拉取
  let projectsInFlight = false
  async function loadProjects() {
    if (projectsInFlight) return
    projectsInFlight = true
    try {
      const ok = await connectionStore.ensureConnected()
      if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
      const client = await getOpencodeClient()
      const rpc = await getAmuiRpc()
      const [list, counts, remembered] = await Promise.all([
        client.project.list(),
        loadSessionCounts(client),
        // 记忆文件损坏时插件抛错：降级为空列表 + 告警（页面仍可展示内置项目）
        rpc.projectsList().catch((e) => {
          console.warn('读取最近项目记忆失败（文件可能损坏，可人工检查 amui/projects.json）：', e)
          return []
        })
      ])
      projects.value = (list || []).filter(isGitProject)
      sessionCounts.value = counts
      rememberedProjects.value = await filterGitRemembered(rpc, remembered)
      projectsLoaded.value = true
      return projects.value
    } finally {
      projectsInFlight = false
    }
  }

  // 会话计数：一次拉最近 200 条会话（updated 倒序，实测默认序），按 projectID 本地分组计数。
  // 说明：计数口径是「最近 200 条内的会话数」，超长尾项目会显示 0（页脚注明口径）。
  async function loadSessionCounts(client) {
    const res = await client.session.list({ limit: 200 })
    const counts = {}
    for (const s of res.data || []) {
      const pid = s.projectID
      if (!pid) continue
      counts[pid] = (counts[pid] || 0) + 1
    }
    return counts
  }

  // 记住项目目录（成功后只刷新记忆列表，不重拉内置项目）
  async function rememberProject(directory) {
    const rpc = await getAmuiRpc()
    await rpc.projectsRemember(directory)
    rememberedProjects.value = await filterGitRemembered(rpc, await rpc.projectsList())
  }

  // 忘记项目目录（成功后只刷新记忆列表）
  async function forgetProject(directory) {
    const rpc = await getAmuiRpc()
    await rpc.projectsForget(directory)
    rememberedProjects.value = await filterGitRemembered(rpc, await rpc.projectsList())
  }

  // ===== 会话时间线数据链：按项目目录过滤最近会话（内置 GET /api/session 的 directory 参数）=====

  // 加载项目会话（updated 倒序，服务端默认序）：[{ id, title, agent, model, cost, tokens, time }]
  // directory 为空时省略该参数：GET /api/session 不带 directory = 全局视角（简报卡全队态势用）
  async function loadProjectSessions(directory, limit = 50) {
    const ok = await connectionStore.ensureConnected()
    if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
    const client = await getOpencodeClient()
    const params = { limit }
    if (directory) params.directory = directory
    const res = await client.session.list(params)
    return res.data || []
  }

  // ===== VCS 数据链：git 概览/工作区状态/分支列表（内置 /api/vcs/*，SDK 直查模式）=====

  // git 概览：{ provider, branch: { current, default } }；非 git 目录实测返回 { branch: {} }（200 不报错）
  async function loadVcsInfo(directory) {
    const ok = await connectionStore.ensureConnected()
    if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
    const client = await getOpencodeClient()
    const res = await client.vcs.get({ location: { directory } })
    return res.data
  }

  // 工作区变更：[{ file, additions, deletions, status }]
  async function loadVcsStatus(directory) {
    const ok = await connectionStore.ensureConnected()
    if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
    const client = await getOpencodeClient()
    const res = await client.vcs.status({ location: { directory } })
    return res.data
  }

  // 分支列表：[分支名]（search/limit 可选，本页不用）
  async function loadVcsBranches(directory) {
    const ok = await connectionStore.ensureConnected()
    if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
    const client = await getOpencodeClient()
    const res = await client.vcs.branch.list({ location: { directory } })
    return res.data
  }

  // ===== 项目级配置数据链：插件 projectConfig.*（<directory>/opencode.json 或 .opencode/opencode.json）=====

  // 读项目级配置原文（文件或目录缺失返回 exists:false，不报错）
  async function loadProjectConfig(directory, scope) {
    const rpc = await getAmuiRpc()
    return rpc.projectConfigRead(directory, scope)
  }

  // 保存项目级配置：前端 parseJsonc 前置校验（非法不发请求），插件侧仍有最终闸门
  async function saveProjectConfig(directory, scope, text) {
    parseJsonc(text)
    const rpc = await getAmuiRpc()
    await rpc.projectConfigWrite(directory, scope, text)
  }

  // ===== 命令模板数据链：插件 commands.*（configHome/commands/*.md，frontmatter description + 正文 template）=====

  // 命令模板列表（[{ name, description, template }]，按 name 排序）
  const commandsList = ref([])
  // 命令模板列表是否已成功加载过一次
  const commandsLoaded = ref(false)

  // 加载命令模板列表（目录缺失时插件返回空数组，即空数据新建态）。
  // 防重入（对齐 loadMcpStatus 模式）：进行中直接 return
  let commandsInFlight = false
  async function loadCommands() {
    if (commandsInFlight) return
    commandsInFlight = true
    try {
      const ok = await connectionStore.ensureConnected()
      if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
      const rpc = await getAmuiRpc()
      commandsList.value = await rpc.commandsList()
      commandsLoaded.value = true
      return commandsList.value
    } finally {
      commandsInFlight = false
    }
  }

  // 新建/更新命令模板（表单语义）；成功后重拉列表保持快照一致
  async function saveCommand(name, description, body) {
    const rpc = await getAmuiRpc()
    await rpc.commandsWrite(name, description, body)
    await loadCommands()
  }

  // 删除命令模板；成功后重拉列表
  async function removeCommand(name) {
    const rpc = await getAmuiRpc()
    await rpc.commandsRemove(name)
    await loadCommands()
  }

  // ===== 组队任务栏数据链：amui taskboard.* RPC（本地任务卡数组，操作驱动刷新、不轮询）=====

  // 任务卡列表（taskboard.list 的 cards：{ id, title, description, leader, members, directory?, createdAt, updatedAt }）
  const taskCards = ref([])
  // 任务卡是否已成功加载过一次
  const taskCardsLoaded = ref(false)

  // 加载任务卡列表（文件缺失/损坏时插件返回空态，即新建态而非错误）
  async function loadTaskboard() {
    const rpc = await getAmuiRpc()
    const res = await rpc.taskboardList()
    taskCards.value = res.cards
    taskCardsLoaded.value = true
    return taskCards.value
  }

  // 保存任务卡（无 id 新建 / 有 id 更新，createdAt 由插件侧保留）；成功后重拉列表保持快照一致，返回保存后的卡
  async function saveTaskboard(input) {
    const rpc = await getAmuiRpc()
    const res = await rpc.taskboardSave(input)
    await loadTaskboard()
    return res.card
  }

  // 删除任务卡；remove 非幂等（目标不存在插件侧抛错），错误向上抛由调用方 toast 含原因
  async function removeTaskboard(id) {
    const rpc = await getAmuiRpc()
    await rpc.taskboardRemove(id)
    await loadTaskboard()
  }

  // ===== 任务生命周期状态（2026-12-29）：关联会话真实事实自动推导 + 全量对账 + 事件流实时刷新 =====
  // 对账拉取会话列表与运行中映射的条数上限（与 SessionGraphPage 同一口径）
  const TASK_STATUS_SESSION_LIMIT = 500
  // 事件到达后的合并节流（毫秒）：一次执行过程会连续来多个事件，合并成一次对账
  const TASK_STATUS_THROTTLE_MS = 300

  // 对账进行中标记（防止并发对账互相覆盖写盘）
  let taskStatusSyncing = false
  // 对账期间又有新事件到达：本轮结束后补跑一次
  let taskStatusSyncPending = false
  // 事件流连接管理器与节流定时器（stop 时清理）
  let taskEventStream = null
  let taskStatusThrottleTimer = null

  // 全量对账：拉 session.list + session.active → 推导各卡状态 → 只对有差异的卡调 taskboard.status
  async function syncTaskStatuses() {
    if (taskStatusSyncing) {
      taskStatusSyncPending = true
      return
    }
    if (!taskCards.value.length) return
    taskStatusSyncing = true
    try {
      const client = await getOpencodeClient()
      const [listRes, activeRes] = await Promise.all([
        client.session.list({ limit: TASK_STATUS_SESSION_LIMIT }),
        client.session.active()
      ])
      const sessions = toSessionList(listRes)
      const activeMap = activeRes && typeof activeRes === 'object' && activeRes.data && typeof activeRes.data === 'object'
        ? activeRes.data
        : activeRes && typeof activeRes === 'object' ? activeRes : {}
      const updates = planTaskStatusUpdates(taskCards.value, sessions, activeMap)
      if (!updates.length) return
      const rpc = await getAmuiRpc()
      const updatedCards = new Map()
      for (const item of updates) {
        try {
          const res = await rpc.taskboardStatus({ id: item.id, status: item.status, reason: item.reason, by: 'auto' })
          if (res && res.card) updatedCards.set(item.id, res.card)
        } catch (e) {
          // 单卡失败（例如对账途中卡被删除）不阻断其他卡
          console.warn(`[taskStatus] 更新任务卡状态失败 ${item.id}:`, e?.message || e)
        }
      }
      if (updatedCards.size > 0) {
        taskCards.value = taskCards.value.map((card) => updatedCards.get(card.id) || card)
      }
    } catch (e) {
      console.warn('[taskStatus] 状态对账失败:', e?.message || e)
    } finally {
      taskStatusSyncing = false
      if (taskStatusSyncPending) {
        taskStatusSyncPending = false
        scheduleTaskStatusSync()
      }
    }
  }

  // 事件节流：300ms 内多次事件合并为一次对账
  function scheduleTaskStatusSync() {
    if (taskStatusThrottleTimer !== null) return
    taskStatusThrottleTimer = setTimeout(() => {
      taskStatusThrottleTimer = null
      syncTaskStatuses()
    }, TASK_STATUS_THROTTLE_MS)
  }

  // 启动任务事件流：任务板挂载时调用（幂等）；建链成功与事件到达都触发对账
  function startTaskEventStream() {
    if (taskEventStream) return
    taskEventStream = createEventStream({
      subscribe: async (input, opts) => {
        const client = await getOpencodeClient()
        return client.event.subscribe(input, opts)
      },
      onConnected: () => { syncTaskStatuses() },
      onEvent: () => { scheduleTaskStatusSync() },
      onError: (e) => { console.warn('[taskStatus] 事件流连接异常:', e?.message || e) }
    })
    taskEventStream.start()
  }

  // 停止任务事件流：任务板卸载时调用，清掉重连与节流定时器
  function stopTaskEventStream() {
    if (taskEventStream) {
      taskEventStream.stop()
      taskEventStream = null
    }
    if (taskStatusThrottleTimer !== null) {
      clearTimeout(taskStatusThrottleTimer)
      taskStatusThrottleTimer = null
    }
  }

  // ===== 跨页新建任务卡请求通道：主页员工事项「＋ 新建任务卡」按钮置位后跳工作台，
  // TaskBoard 挂载时消费置位标志自动开新建抽屉（路由无 keep-alive，挂载即到页时机；
  // 读即清语义：消费或导航失败都不残留，避免下次进工作台误弹抽屉）=====
  const pendingNewTaskCard = ref(false)

  // 主页入口置位（AgentMatters 调用），随后由调用方 router.push('/workbench')
  function requestNewTaskCard() {
    pendingNewTaskCard.value = true
  }

  // 工作台 TaskBoard 挂载时消费：有置位返回 true 并清零，无则 false
  function consumePendingNewTaskCard() {
    if (!pendingNewTaskCard.value) return false
    pendingNewTaskCard.value = false
    return true
  }

  // ===== 备份导入导出数据链：插件 backup.*（zip 打包白名单文件，凭据永远脱敏）=====

  // 备份操作进行中标记（导出/导入共用一把锁：zip 组装与解包都可能偏大，防连点重入）
  let backupBusy = false
  const backupBusyRef = ref(false)

  // 导出配置备份：{} → { archiveBase64, manifest }；插件不落任何临时文件，前端负责存 zip
  async function exportBackup() {
    if (backupBusy) return null
    backupBusy = true
    backupBusyRef.value = true
    try {
      const ok = await connectionStore.ensureConnected()
      if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
      const rpc = await getAmuiRpc()
      return await rpc.backupExport()
    } finally {
      backupBusy = false
      backupBusyRef.value = false
    }
  }

  // 导入配置备份：{ archiveBase64 } → { restored, skipped }；
  // 白名单外条目与含凭据占位符的配置由插件侧拒绝并计入 skipped，前端只透传结果
  async function importBackup(archiveBase64) {
    if (backupBusy) return null
    backupBusy = true
    backupBusyRef.value = true
    try {
      const ok = await connectionStore.ensureConnected()
      if (!ok) throw new Error('无法连接 OpenCode 服务，请检查地址与凭据')
      const rpc = await getAmuiRpc()
      return await rpc.backupImport(archiveBase64)
    } finally {
      backupBusy = false
      backupBusyRef.value = false
    }
  }

  return {
    configText,
    configExists,
    configParsed,
    serverConfig,
    loaded,
    loading,
    loadConfig,
    saveConfig,
    identityText,
    identityExists,
    loadIdentity,
    saveIdentity,
    skillsItems,
    knownSkills,
    skillsLoaded,
    loadSkills,
    upsertSkill,
    removeSkill,
    importSkillFile,
    docsGroups,
    docsLoaded,
    loadDocs,
    readDoc,
    openDoc,
    workspaceProjects,
    workspaceProjectsLoaded,
    loadWorkspaceProjects,
    directories,
    directoriesLoaded,
    loadDirectories,
    saveDirectories,
    directoryItem,
    abbreviateHome,
    memoryEntries,
    memoryEntriesLoaded,
    loadMemoryEntries,
    saveMemoryEntry,
    deleteMemoryEntry,
    insightEntries,
    insightEntriesLoaded,
    loadInsightEntries,
    saveInsightEntry,
    deleteInsightEntry,
    graphEdgesFile,
    loadGraphEdges,
    notesList,
    notesLoaded,
    loadNotes,
    readNote,
    saveNote,
    searchNotes,
    builtinAgents,
    agentsLoaded,
    loadBuiltinAgents,
    agentFiles,
    agentFilesLoaded,
    loadAgentFiles,
    readAgentFile,
    saveAgentFile,
    removeAgentFile,
    agentFileDetails,
    loadAgentFileDetails,
    agentPersonaNameMap,
    saveConfigField,
    providerList,
    providerListLoaded,
    loadProviders,
    modelList,
    modelListLoaded,
    loadModels,
    normalizeModelField,
    setDefaultModel,
    providersView,
    providersFieldIsNew,
    mcpServersView,
    saveMcpServers,
    mcpStatus,
    mcpStatusUnavailable,
    mcpStatusLoaded,
    mcpStatusLoading,
    loadMcpStatus,
    projects,
    rememberedProjects,
    projectsLoaded,
    sessionCounts,
    loadProjects,
    rememberProject,
    forgetProject,
    loadProjectSessions,
    loadVcsInfo,
    loadVcsStatus,
    loadVcsBranches,
    loadProjectConfig,
    saveProjectConfig,
    commandsList,
    commandsLoaded,
    loadCommands,
    saveCommand,
    removeCommand,
    taskCards,
    taskCardsLoaded,
    loadTaskboard,
    saveTaskboard,
    removeTaskboard,
    syncTaskStatuses,
    scheduleTaskStatusSync,
    startTaskEventStream,
    stopTaskEventStream,
    requestNewTaskCard,
    consumePendingNewTaskCard,
    backupBusyRef,
    exportBackup,
    importBackup
  }
})
