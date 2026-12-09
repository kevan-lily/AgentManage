import { defineStore } from 'pinia'
import { ref } from 'vue'
import { getOpencodeClient, getAmuiRpc } from '@/api/client.js'
import { useConnectionStore } from '@/stores/connection.js'
import { parseJsonc } from '@/utils/jsonc.js'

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

  // ===== 记忆与笔记数据链：插件 memory.* / notes.*（自管理目录 ~/.config/opencode/amui/）=====

  // 长期记忆原文（amui/memory/MEMORY.md；文件缺失时为空串，属新建态而非错误）
  const memoryText = ref('')
  // 长期记忆文件是否存在（false 为新建态）
  const memoryExists = ref(false)

  // 读长期记忆（目录或文件缺失视为空数据，不报错）
  async function loadMemory() {
    const rpc = await getAmuiRpc()
    const res = await rpc.memoryRead()
    memoryText.value = res.text
    memoryExists.value = res.exists
    return res
  }

  // 保存长期记忆（固定文件覆盖写）
  async function saveMemory(text) {
    const rpc = await getAmuiRpc()
    await rpc.memoryWrite(text)
    memoryText.value = text
    memoryExists.value = true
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
    memoryText,
    memoryExists,
    loadMemory,
    saveMemory,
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
    saveConfigField
  }
})
