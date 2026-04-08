import { defineStore } from 'pinia'
import { ref, computed } from 'vue'

// 预定义的 Skills 元数据（解决符号链接问题）
export const KNOWN_SKILLS = {
  'agent-browser': {
    name: 'agent-browser',
    description: '浏览器自动化 CLI，用于网页交互、表单填写、截图、数据抓取等',
    category: '自动化'
  },
  'changelog-maintenance': {
    name: 'changelog-maintenance',
    description: '维护软件更新日志，生成版本变更记录和发布说明',
    category: '文档'
  },
  'code-refactoring': {
    name: 'code-refactoring',
    description: '代码重构和简化，提升代码质量和可维护性',
    category: '开发'
  },
  'git-context': {
    name: 'git-context',
    description: 'Git 状态自动注入工作区上下文，提供分支、提交等信息',
    category: '开发'
  },
  'self-improvement': {
    name: 'self-improvement',
    description: '自我改进，从错误中学习和持续优化 Agent 能力',
    category: '系统'
  },
  'skill-creator': {
    name: 'skill-creator',
    description: '创建和修改 Agent Skills，支持模板生成和验证',
    category: '系统'
  },
  'summarize': {
    name: 'summarize',
    description: '内容摘要生成，支持多种格式和长度',
    category: '文本'
  },
  'tavily-research': {
    name: 'tavily-research',
    description: 'AI 驱动的深度研究工具，提供带引用的研究报告',
    category: '研究'
  },
  'tmux': {
    name: 'tmux',
    description: '远程控制 tmux 会话，支持窗口和面板管理',
    category: '系统'
  },
  'feishu-doc': {
    name: 'feishu-doc',
    description: '飞书文档管理，支持读取、写入和评论',
    category: '飞书'
  },
  'feishu-drive': {
    name: 'feishu-drive',
    description: '飞书云存储文件管理，支持上传、下载和文件夹操作',
    category: '飞书'
  },
  'feishu-perm': {
    name: 'feishu-perm',
    description: '飞书权限管理，管理文档和文件的访问权限',
    category: '飞书'
  },
  'feishu-task': {
    name: 'feishu-task',
    description: '飞书任务管理，支持任务列表、子任务和评论',
    category: '飞书'
  },
  'feishu-urgent': {
    name: 'feishu-urgent',
    description: '飞书紧急消息通知（Buzz），用于重要消息提醒',
    category: '飞书'
  },
  'feishu-wiki': {
    name: 'feishu-wiki',
    description: '飞书知识库导航，支持文档树遍历和搜索',
    category: '飞书'
  },
  'github': {
    name: 'github',
    description: 'GitHub 操作，支持 issues、PRs、CI 等',
    category: '开发'
  },
  'weather': {
    name: 'weather',
    description: '天气查询和预报，支持全球城市',
    category: '生活'
  },
  'himalaya': {
    name: 'himalaya',
    description: '邮件管理 CLI，支持 IMAP/SMTP',
    category: '通讯'
  },
  'things-mac': {
    name: 'things-mac',
    description: 'Things 3 任务管理，支持项目、标签和提醒',
    category: '效率'
  },
  'bear-notes': {
    name: 'bear-notes',
    description: 'Bear 笔记管理，支持创建、搜索和标签',
    category: '笔记'
  },
  '1password': {
    name: '1password',
    description: '1Password CLI 集成，安全地管理密钥和凭证',
    category: '安全'
  },
  'blogwatcher': {
    name: 'blogwatcher',
    description: '博客和 RSS/Atom 订阅监控，追踪更新',
    category: '信息'
  },
  'blucli': {
    name: 'blucli',
    description: 'BluOS 音频系统控制，支持播放、音量和分组',
    category: '多媒体'
  },
  'clawhub': {
    name: 'clawhub',
    description: 'ClawHub Skills 市场管理，搜索、安装和发布 Skills',
    category: '系统'
  },
  'gh-issues': {
    name: 'gh-issues',
    description: 'GitHub Issues 自动处理，支持 PR 创建和代码审查',
    category: '开发'
  },
  'healthcheck': {
    name: 'healthcheck',
    description: '系统安全加固和配置检查',
    category: '系统'
  },
  'nano-pdf': {
    name: 'nano-pdf',
    description: 'PDF 编辑工具，支持自然语言指令',
    category: '文档'
  },
  'node-connect': {
    name: 'node-connect',
    description: 'OpenClaw 节点连接诊断，解决配对问题',
    category: '系统'
  }
}

export const useOpenClawStore = defineStore('openclaw', () => {
  // 状态
  const config = ref(null)
  const skills = ref([])
  const workspaceFiles = ref({})
  const loaded = ref(false)
  const error = ref(null)
  const loading = ref(false)
  
  // 保存目录句柄
  let dirHandle = null
  
  // 计算属性
  const providers = computed(() => config.value?.models?.providers || {})
  const defaultModel = computed(() => config.value?.agents?.defaults?.model?.primary || '')
  const modelAliases = computed(() => config.value?.agents?.defaults?.models || {})
  const maxConcurrent = computed(() => config.value?.agents?.defaults?.maxConcurrent || 4)
  const maxSubagents = computed(() => config.value?.agents?.defaults?.subagents?.maxConcurrent || 8)
  const agents = computed(() => config.value?.agents?.list || [])
  const channels = computed(() => config.value?.channels || {})
  const plugins = computed(() => config.value?.plugins?.installs || {})
  
  // 兼容旧 API
  const soul = computed(() => workspaceFiles.value['SOUL.md'] || '')
  const user = computed(() => workspaceFiles.value['USER.md'] || '')
  const memory = computed(() => workspaceFiles.value['MEMORY.md'] || '')
  const dailyNotes = computed(() => workspaceFiles.value.memory || {})
  
  // 加载配置
  async function loadConfig() {
    loading.value = true
    error.value = null
    
    try {
      dirHandle = await window.showDirectoryPicker({ mode: 'readwrite' })
      loading.value = false
      
      // 读取 openclaw.json
      try {
        const configFile = await dirHandle.getFileHandle('openclaw.json')
        const file = await configFile.getFile()
        const text = await file.text()
        config.value = JSON.parse(text)
      } catch (e) {
        console.warn('openclaw.json not found:', e)
      }
      
      // 读取 workspace 文件
      await loadWorkspaceFiles()
      
      // 读取 skills
      await loadSkills()
      
      loaded.value = true
      return true
    } catch (e) {
      error.value = e.message
      loading.value = false
      throw e
    }
  }
  
  // 加载工作区文件
  async function loadWorkspaceFiles() {
    workspaceFiles.value = {}
    
    if (!dirHandle) return
    
    try {
      const workspaceDir = await dirHandle.getDirectoryHandle('workspace', { create: false })
      
      const filesToLoad = ['SOUL.md', 'USER.md', 'MEMORY.md', 'AGENTS.md']
      
      for (const fileName of filesToLoad) {
        try {
          const fileHandle = await workspaceDir.getFileHandle(fileName)
          const file = await fileHandle.getFile()
          workspaceFiles.value[fileName] = await file.text()
        } catch (e) {
          console.warn(`File ${fileName} not found`)
        }
      }
      
      // 加载 memory 目录
      try {
        const memoryDir = await workspaceDir.getDirectoryHandle('memory', { create: false })
        workspaceFiles.value.memory = {}
        
        for await (const entry of memoryDir.values()) {
          if (entry.kind === 'file' && entry.name.endsWith('.md')) {
            const file = await entry.getFile()
            workspaceFiles.value.memory[entry.name] = await file.text()
          }
        }
      } catch (e) {
        console.warn('Memory directory not found')
      }
    } catch (e) {
      console.warn('Workspace directory not found')
    }
  }
  
  // 加载 Skills（使用预定义列表 + 实际扫描）
  async function loadSkills() {
    skills.value = []
    
    if (!dirHandle) return
    
    // 先扫描实际存在的 skills 目录
    const actualSkills = new Set()
    
    try {
      const skillsDir = await dirHandle.getDirectoryHandle('skills', { create: false })
      
      for await (const entry of skillsDir.values()) {
        if (entry.kind === 'directory') {
          actualSkills.add(entry.name)
          
          // 尝试读取 SKILL.md
          let content = null
          try {
            const skillFile = await entry.getFileHandle('SKILL.md')
            const file = await skillFile.getFile()
            content = await file.text()
          } catch (e) {
            // 符号链接无法解析，使用预定义数据
          }
          
          // 使用预定义元数据或默认值
          const meta = KNOWN_SKILLS[entry.name] || {
            name: entry.name,
            description: entry.name.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
            category: '其他'
          }
          
          skills.value.push({
            ...meta,
            content,
            hasContent: !!content,
            installed: true
          })
        }
      }
    } catch (e) {
      console.warn('Skills directory not found:', e)
    }
    
    // 添加已知但未安装的 skills
    for (const [name, meta] of Object.entries(KNOWN_SKILLS)) {
      if (!actualSkills.has(name)) {
        skills.value.push({
          ...meta,
          content: null,
          hasContent: false,
          installed: false
        })
      }
    }
    
    // 按类别和名称排序
    skills.value.sort((a, b) => {
      if (a.installed !== b.installed) return b.installed ? 1 : -1
      if (a.category !== b.category) return a.category.localeCompare(b.category)
      return a.name.localeCompare(b.name)
    })
    
    console.log(`Loaded ${skills.value.length} skills (${actualSkills.size} installed)`)
  }
  
  // 保存配置
  async function saveConfig(newConfig) {
    if (!dirHandle) {
      throw new Error('请先加载配置')
    }
    
    try {
      const configFile = await dirHandle.getFileHandle('openclaw.json', { create: true })
      const writable = await configFile.createWritable()
      await writable.write(JSON.stringify(newConfig, null, 2))
      await writable.close()
      
      config.value = newConfig
      return true
    } catch (e) {
      error.value = e.message
      throw e
    }
  }
  
  // 更新部分配置
  async function updateConfig(path, value) {
    const newConfig = JSON.parse(JSON.stringify(config.value || {}))
    
    const keys = path.split('.')
    let current = newConfig
    
    for (let i = 0; i < keys.length - 1; i++) {
      if (!current[keys[i]]) {
        current[keys[i]] = {}
      }
      current = current[keys[i]]
    }
    
    current[keys[keys.length - 1]] = value
    
    return await saveConfig(newConfig)
  }
  
  // 保存工作区文件（支持子目录）
  async function saveWorkspaceFile(fileName, content) {
    if (!dirHandle) {
      throw new Error('请先加载配置')
    }

    try {
      // 检查是否是 skills 路径
      if (fileName.startsWith('../skills/')) {
        return await saveSkillFile(fileName.replace('../skills/', ''), content)
      }
      
      const workspaceDir = await dirHandle.getDirectoryHandle('workspace', { create: true })
      
      // 检查是否包含子目录
      const parts = fileName.split('/')
      let targetDir = workspaceDir
      
      if (parts.length > 1) {
        // 创建/获取子目录
        for (let i = 0; i < parts.length - 1; i++) {
          targetDir = await targetDir.getDirectoryHandle(parts[i], { create: true })
        }
      }
      
      const actualFileName = parts[parts.length - 1]
      const fileHandle = await targetDir.getFileHandle(actualFileName, { create: true })
      const writable = await fileHandle.createWritable()
      await writable.write(content)
      await writable.close()

      // 保存后自动重新加载工作区文件
      await loadWorkspaceFiles()
      return true
    } catch (e) {
      error.value = e.message
      throw e
    }
  }

  // 保存 Skill 文件
  async function saveSkillFile(skillPath, content) {
    if (!dirHandle) {
      throw new Error('请先加载配置')
    }

    try {
      const skillsDir = await dirHandle.getDirectoryHandle('skills', { create: true })
      
      // 解析路径: skillName/SKILL.md
      const parts = skillPath.split('/')
      const skillName = parts[0]
      const fileName = parts[1] || 'SKILL.md'
      
      // 创建 skill 目录
      const skillDir = await skillsDir.getDirectoryHandle(skillName, { create: true })
      
      // 写入文件
      const fileHandle = await skillDir.getFileHandle(fileName, { create: true })
      const writable = await fileHandle.createWritable()
      await writable.write(content)
      await writable.close()

      // 刷新 skills 列表
      await loadSkills()
      return true
    } catch (e) {
      error.value = e.message
      throw e
    }
  }

  // 删除工作区文件（支持子目录）
  async function deleteWorkspaceFile(fileName) {
    if (!dirHandle) {
      throw new Error('请先加载配置')
    }

    try {
      const workspaceDir = await dirHandle.getDirectoryHandle('workspace', { create: false })
      
      const parts = fileName.split('/')
      let targetDir = workspaceDir
      
      if (parts.length > 1) {
        for (let i = 0; i < parts.length - 1; i++) {
          targetDir = await targetDir.getDirectoryHandle(parts[i], { create: false })
        }
      }
      
      const actualFileName = parts[parts.length - 1]
      await targetDir.removeEntry(actualFileName)

      await loadWorkspaceFiles()
      return true
    } catch (e) {
      error.value = e.message
      throw e
    }
  }

  // 读取 work_doc 目录
  async function loadWorkDocs() {
    if (!dirHandle) return null
    
    try {
      const workspaceDir = await dirHandle.getDirectoryHandle('workspace', { create: false })
      const workDocDir = await workspaceDir.getDirectoryHandle('work_doc', { create: false })
      
      const docs = {}
      
      async function readDir(dirHandle, basePath = '') {
        for await (const [name, handle] of dirHandle.entries()) {
          const path = basePath ? `${basePath}/${name}` : name
          
          if (handle.kind === 'directory') {
            await readDir(handle, path)
          } else if (name.endsWith('.md')) {
            try {
              const file = await handle.getFile()
              docs[path] = await file.text()
            } catch (e) {
              console.warn(`Failed to read ${path}`)
            }
          }
        }
      }
      
      await readDir(workDocDir)
      return docs
    } catch (e) {
      console.warn('Failed to load work_doc:', e)
      return null
    }
  }
  
  // 读取单个 work_doc 文件
  async function readWorkDocFile(path) {
    if (!dirHandle) return null
    
    try {
      const workspaceDir = await dirHandle.getDirectoryHandle('workspace', { create: false })
      const workDocDir = await workspaceDir.getDirectoryHandle('work_doc', { create: false })
      
      const parts = path.split('/')
      let currentDir = workDocDir
      
      for (let i = 0; i < parts.length - 1; i++) {
        currentDir = await currentDir.getDirectoryHandle(parts[i], { create: false })
      }
      
      const fileHandle = await currentDir.getFileHandle(parts[parts.length - 1], { create: false })
      const file = await fileHandle.getFile()
      return await file.text()
    } catch (e) {
      console.warn(`Failed to read work_doc file ${path}:`, e)
      return null
    }
  }
  
  // 打开工作目录（浏览器限制下仅返回路径信息）
  async function openWorkDir() {
    if (!dirHandle) {
      throw new Error('请先加载配置')
    }
    
    // 浏览器环境下无法直接打开文件管理器
    // 返回目录名称作为提示
    return {
      name: dirHandle.name,
      message: '请手动打开工作目录'
    }
  }
  
  // 导出配置
  function exportConfig() {
    return {
      config: config.value,
      workspaceFiles: workspaceFiles.value,
      skills: skills.value,
      exportedAt: new Date().toISOString()
    }
  }
  
  // ===== 项目配置相关方法 =====
  
  // 加载所有项目配置
  async function loadProjectConfigs() {
    if (!dirHandle) {
      console.warn('Directory handle not initialized, please call loadConfig() first')
      return []
    }
    
    try {
      const workspaceDir = await dirHandle.getDirectoryHandle('workspace', { create: false })
      const projectsDir = await workspaceDir.getDirectoryHandle('projects', { create: false })
      
      const projects = []
      
      for await (const entry of projectsDir.values()) {
        if (entry.kind === 'file' && entry.name.endsWith('.md')) {
          try {
            const file = await entry.getFile()
            const content = await file.text()
            const projectName = entry.name.replace('.md', '')
            
            // 从 md 文件中解析所有信息
            const projectInfo = parseProjectMdBasic(content)
            
            // 获取真实 Git 信息（如果有路径）
            let gitInfo = null
            if (projectInfo.path) {
              gitInfo = await getProjectGitInfo(projectInfo.path)
            }
            
            projects.push({
              name: projectName,
              content,
              ...projectInfo,
              ...(gitInfo || {})  // 覆盖 md 文件中的 Git 信息
            })
          } catch (e) {
            console.error(`Failed to load project ${entry.name}:`, e)
          }
        }
      }
      
      return projects
    } catch (e) {
      console.error('Failed to load project configs:', e)
      return []
    }
  }
  
  // 解析项目 md 基础信息（包括 Git 信息）
  function parseProjectMdBasic(content) {
    const lines = content.split('\n')
    const info = {
      path: '',
      techStack: '',
      description: '',
      branch: '',
      lastCommit: '',
      commits: []
    }
    
    let inGitSection = false
    let inCommitsSection = false
    
    for (const line of lines) {
      const trimmed = line.trim()
      
      // 检测章节
      if (trimmed.startsWith('## Git 信息')) {
        inGitSection = true
        inCommitsSection = false
        continue
      } else if (trimmed.startsWith('## ')) {
        inGitSection = false
        inCommitsSection = false
      }
      
      // 解析基本信息
      if (!inGitSection) {
        if (trimmed.startsWith('- **项目路径**')) {
          info.path = trimmed.split(':').slice(1).join(':').trim()
        } else if (trimmed.startsWith('- **技术栈**')) {
          info.techStack = trimmed.split(':').slice(1).join(':').trim()
        } else if (trimmed.startsWith('- **描述**')) {
          info.description = trimmed.split(':').slice(1).join(':').trim()
        }
      } else {
        // 解析 Git 信息
        if (trimmed.startsWith('- **当前分支**')) {
          info.branch = trimmed.split(':').slice(1).join(':').trim()
        } else if (trimmed.startsWith('- **最近提交**')) {
          info.lastCommit = trimmed.split(':').slice(1).join(':').trim()
        } else if (trimmed.startsWith('### 提交历史')) {
          inCommitsSection = true
        } else if (inCommitsSection && trimmed.match(/^\d+\./)) {
          // 解析提交记录：1. hash - message (author, date)
          const commitMatch = trimmed.match(/^\d+\.\s+([a-f0-9]+)\s+-\s+(.+?)\s+\((.+?),\s+(.+?)\)$/)
          if (commitMatch) {
            info.commits.push({
              hash: commitMatch[1],
              message: commitMatch[2],
              author: commitMatch[3],
              date: commitMatch[4]
            })
          }
        }
      }
    }
    
    return info
  }
  
  // 获取项目 Git 信息（通过 Vite 插件 API）
  async function getProjectGitInfo(projectPath) {
    if (!projectPath) {
      return { branch: '', lastCommit: '', status: '' }
    }
    
    try {
      const response = await fetch(`/api/git/info?path=${encodeURIComponent(projectPath)}`)
      
      if (!response.ok) {
        throw new Error(`HTTP error! status: ${response.status}`)
      }
      
      const gitInfo = await response.json()
      
      return {
        branch: gitInfo.branch || '',
        lastCommit: gitInfo.lastCommit || '',
        status: gitInfo.status || ''
      }
    } catch (e) {
      console.warn(`Failed to get git info for ${projectPath}:`, e)
      return { branch: '', lastCommit: '', status: '' }
    }
  }
  
  // 加载单个项目配置
  async function loadProjectConfig(name) {
    if (!dirHandle) return null
    
    try {
      const workspaceDir = await dirHandle.getDirectoryHandle('workspace', { create: false })
      const projectsDir = await workspaceDir.getDirectoryHandle('projects', { create: false })
      const fileHandle = await projectsDir.getFileHandle(`${name}.md`)
      const file = await fileHandle.getFile()
      return await file.text()
    } catch (e) {
      console.warn(`Failed to load project config ${name}:`, e)
      return null
    }
  }
  
  // 保存项目配置
  async function saveProjectConfig(name, content) {
    if (!dirHandle) {
      throw new Error('请先加载配置')
    }
    
    try {
      const workspaceDir = await dirHandle.getDirectoryHandle('workspace', { create: true })
      const projectsDir = await workspaceDir.getDirectoryHandle('projects', { create: true })
      const fileHandle = await projectsDir.getFileHandle(`${name}.md`, { create: true })
      const writable = await fileHandle.createWritable()
      await writable.write(content)
      await writable.close()
      
      return true
    } catch (e) {
      error.value = e.message
      throw e
    }
  }
  
  // 删除项目配置
  async function deleteProjectConfig(name) {
    if (!dirHandle) {
      throw new Error('请先加载配置')
    }
    
    try {
      const workspaceDir = await dirHandle.getDirectoryHandle('workspace', { create: false })
      const projectsDir = await workspaceDir.getDirectoryHandle('projects', { create: false })
      await projectsDir.removeEntry(`${name}.md`)
      
      return true
    } catch (e) {
      error.value = e.message
      throw e
    }
  }
  
  return {
    // 状态
    config,
    skills,
    workspaceFiles,
    loaded,
    error,
    loading,
    
    // 计算属性
    providers,
    defaultModel,
    modelAliases,
    maxConcurrent,
    maxSubagents,
    agents,
    channels,
    plugins,
    
    // 兼容旧 API
    soul,
    user,
    memory,
    dailyNotes,
    
    // 方法
    loadConfig,
    loadWorkspaceFiles,
    loadSkills,
    saveConfig,
    updateConfig,
    saveWorkspaceFile,
    saveSkillFile,
    deleteWorkspaceFile,
    exportConfig,
    loadWorkDocs,
    readWorkDocFile,
    openWorkDir,
    
    // 项目配置方法
    loadProjectConfigs,
    parseProjectMdBasic,
    loadProjectConfig,
    saveProjectConfig,
    deleteProjectConfig,
    getProjectGitInfo,
    
    getDirHandle: () => dirHandle
  }
})
