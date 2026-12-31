import type { RpcHandlers } from "@opencode/plugin/promise/rpc"
import type { Amui } from "./rpc.ts"
import { readConfigFile, writeConfigFile } from "./services/config.ts"
import { readIdentityFile, writeIdentityFile } from "./services/files.ts"
import {
  listNotes,
  readNote,
  searchNotes,
  writeNote,
} from "./services/notes.ts"
import {
  listAgentFiles,
  readAgentFile,
  removeAgentFile,
  writeAgentFile,
} from "./services/agents.ts"
import { ensureKnownSkills, importSkillFile, listSkills, removeSkill, upsertSkill } from "./services/skills.ts"
import {
  forgetProject,
  listCommands,
  listRememberedProjects,
  readProjectConfig,
  rememberProject,
  removeCommand,
  writeCommand,
  writeProjectConfig,
} from "./services/projects.ts"
import { exportBackup, importBackup } from "./services/backup.ts"
import { listBranches, listCommits } from "./services/git.ts"
import { buildProjectDocsTree } from "./services/projectDocs.ts"
import { buildDocTree, listWorkspaceProjects, openDocInEditor, readDocFile } from "./services/docs.ts"
import {
  defaultMemoryPath,
  deleteMemory,
  listMemory,
  saveMemory,
} from "./services/chamber-memory.ts"
import {
  defaultInsightsPath,
  deleteInsight,
  listInsights,
  saveInsight,
} from "./services/insights.ts"
import { defaultEdgesPath, listEdges, saveEdges } from "./services/edges.ts"
import { defaultDdlPath, readDdlEntries } from "./services/ddl.ts"
import {
  GitLogError,
  appendGitLogEntry,
  defaultGitlogPath,
  filterByLocalDate,
  readGitLogEntries,
} from "./services/gitlog.ts"
import {
  AttachmentError,
  TaskStatusError,
  defaultTaskboardPath,
  listTaskCards,
  readAttachment,
  removeAttachment,
  removeTaskCard,
  saveAttachment,
  saveTaskCard,
  updateTaskStatus,
} from "./services/taskboard.ts"
import type { DocRootSpec } from "./services/guard.ts"
import {
  DirectoryConfigError,
  buildDirectoryReadResult,
  resolveDocRoots,
  resolveProjectDocsRoots,
  writeDirectoryConfig,
} from "./services/directories.ts"

/** createHandlers 的依赖注入：后续任务的文件服务等都挂在 configHome 之下 */
export interface HandlerDeps {
  /** 用户级 OpenCode 配置目录（默认 ~/.config/opencode） */
  readonly configHome: string
  /** 文档树白名单根清单（默认 DEFAULT_DOC_ROOTS：全局配置 / 接口文档 / 项目文档） */
  readonly docsRoots?: readonly DocRootSpec[]
  /** OpenChamber 记忆文件路径（默认 ~/.config/openchamber/memory.json） */
  readonly chamberMemoryPath?: string
  /** 思维片段存储文件路径（默认 ~/.config/opencode/amui/insights/insights.json） */
  readonly insightsPath?: string
  /** 语义边存储文件路径（默认 ~/.config/opencode/amui/insights/edges.json） */
  readonly edgesPath?: string
  /** DDL 审计存储文件路径（默认 ~/.config/opencode/amui/ddl/ddl.json） */
  readonly ddlPath?: string
  /** 任务板存储文件路径（默认 ~/.config/opencode/amui/taskboard/taskboard.json） */
  readonly taskboardPath?: string
  /** Git 提交日志存储文件路径（默认 ~/.config/opencode/amui/gitlog/gitlog.json） */
  readonly gitlogPath?: string
}

/**
 * 创建 amui RPC 的全部 handlers。
 * 后续任务的 RPC 方法统一在此工厂内接线，deps 按需扩展。
 */
export function createHandlers(deps: HandlerDeps): RpcHandlers<typeof Amui> {
  return {
    ping: async () => {
      // configHome 随 handlers 一并接线；ping 只做连通性应答，用不到它
      void deps
      return { pong: true }
    },
    "config.read": async () => {
      // 读用户级 opencode 配置原文；文件缺失时返回 exists:false 而非报错
      return readConfigFile(deps.configHome)
    },
    "config.write": async (input) => {
      // 写用户级 opencode 配置；非法 JSON 由 writeConfigFile 内部校验拒绝（不落盘）
      return writeConfigFile(deps.configHome, input.text)
    },
    "identity.read": async (input) => {
      // 读身份文件（AGENTS.md / user.md 白名单）；白名单外 file 由 files.ts 抛错
      return readIdentityFile(deps.configHome, input.file)
    },
    "identity.write": async (input) => {
      // 写身份文件；user.md 由插件侧自动维护全局配置 instructions（幂等）
      return writeIdentityFile(deps.configHome, input.file, input.text)
    },
    "skills.list": async () => {
      // 列技能 + known-skills 元数据；known-skills.json 缺失/损坏时由 ensureKnownSkills 用内置默认表创建
      const [items, known] = await Promise.all([listSkills(deps.configHome), ensureKnownSkills(deps.configHome)])
      return {
        items,
        // Record → 数组：前端按 id 合并「已安装 items + 未安装 known」展示；
        // 防御手动编辑产生的 null/非对象条目（JSON.parse 产物不保证值形状），跳过而非抛 TypeError
        known: Object.entries(known)
          .filter(([, meta]) => typeof meta === "object" && meta !== null)
          .map(([id, meta]) => ({
            id,
            name: String(meta.name ?? id),
            description: String(meta.description ?? ""),
            category: String(meta.category ?? "其他"),
          })),
      }
    },
    "skills.upsert": async (input) => {
      // 新建/更新技能；id 白名单与 frontmatter 形状由 upsertSkill 内部校验（越界必拒、不落盘）
      return upsertSkill(deps.configHome, input.id, input.frontmatter, input.body)
    },
    "skills.remove": async (input) => {
      // 删除技能目录；目标不存在时幂等成功
      return removeSkill(deps.configHome, input.id)
    },
    "skills.importFile": async (input) => {
      // 导入本地 SKILL.md（前端已读出全文）；content 原样落盘保持保真
      return importSkillFile(deps.configHome, input.id, input.content)
    },
    "chamberMemory.list": async (input) => {
      // 列 OpenChamber 记忆条目（可选 query 子串过滤，updatedAt 倒序）；文件缺失/损坏返回空态
      return { entries: await listMemory(deps.chamberMemoryPath ?? defaultMemoryPath(), input.query) }
    },
    "chamberMemory.save": async (input) => {
      // 保存记忆条目（uuid 新建 / memoryId 更新）；枚举与非空校验由服务层把关，原子写
      return saveMemory(deps.chamberMemoryPath ?? defaultMemoryPath(), input)
    },
    "chamberMemory.delete": async (input) => {
      // 删除记忆条目；目标不存在幂等成功，损坏文件写前由服务层先留 .bak 备份
      return deleteMemory(deps.chamberMemoryPath ?? defaultMemoryPath(), input.memoryId)
    },
    "insight.list": async (input) => {
      // 列思维片段（可选 tag 精确过滤，updatedAt 倒序）；文件缺失/损坏返回空态
      return { entries: await listInsights(deps.insightsPath ?? defaultInsightsPath(), input.tag) }
    },
    "insight.save": async (input) => {
      // 保存思维片段（uuid 新建 / id 更新）；标题与标签校验由服务层把关，原子写
      return saveInsight(deps.insightsPath ?? defaultInsightsPath(), input)
    },
    "insight.delete": async (input) => {
      // 删除思维片段；目标不存在幂等成功，损坏文件写前由服务层先留 .bak 备份
      return deleteInsight(deps.insightsPath ?? defaultInsightsPath(), input.id)
    },
    "ddl.list": async (input) => {
      // 列 DDL 审计条目：createdAt 倒序，limit 缺省 50（非正数回落默认），agent 精确匹配
      //（缺省/空串返回全量）；文件缺失/损坏由 readDdlEntries 返回空态，绝不抛错
      const entries = await readDdlEntries(deps.ddlPath ?? defaultDdlPath())
      const limit = typeof input.limit === "number" && input.limit > 0 ? input.limit : 50
      const filtered =
        typeof input.agent === "string" && input.agent !== ""
          ? entries.filter((e) => e.agent === input.agent)
          : entries
      filtered.sort((a, b) => b.createdAt - a.createdAt)
      return { version: 1, entries: filtered.slice(0, limit) }
    },
    "edge.list": async () => {
      // 列语义边（LLM 批量生成的洞察图边）；文件缺失/损坏返回空态，generatedAt=0=从未生成
      return listEdges(deps.edgesPath ?? defaultEdgesPath())
    },
    "edge.save": async (input) => {
      // 保存语义边（全量替换）；悬空过滤与数量/长度校验由服务层把关，原子写
      return saveEdges(
        deps.edgesPath ?? defaultEdgesPath(),
        deps.insightsPath ?? defaultInsightsPath(),
        input,
      )
    },
    "docs.tree": async () => {
      // 文档树：白名单根分组（全局配置 / 接口文档 / Apollo 配置 / 项目文档），根路径现读目录配置，符号链接不跟随
      return { groups: await buildDocTree(resolveDocRoots(deps.configHome, deps.docsRoots)) }
    },
    "docs.read": async (input) => {
      // 读文档树内文件：rootId + 根内相对路径双门校验（白名单 + 防穿越），超 256KB 截断
      const res = await readDocFile(resolveDocRoots(deps.configHome, deps.docsRoots), input.rootId, input.path)
      return { text: res.text, exists: res.exists, truncated: res.truncated ?? false, mtime: res.mtime ?? 0 }
    },
    "docs.open": async (input) => {
      // 在本机 VSCode 打开白名单内文件/目录：与 docs.read 同源双门校验，失败不抛错
      const res = await openDocInEditor(resolveDocRoots(deps.configHome, deps.docsRoots), input.rootId, input.path)
      return { ok: res.ok, target: res.target, message: res.message ?? "" }
    },
    "workspace.projects": async () => {
      // 列项目根（默认 ~/Desktop/WorkStation，可在 directories.json 配置）一级与二级项目目录，按修改时间倒序（首页项目概览数据源）
      const list = await listWorkspaceProjects(resolveDocRoots(deps.configHome, deps.docsRoots))
      return { projects: list.map((p) => ({ name: p.name, path: p.path, mtime: p.mtime ?? 0 })) }
    },
    "directories.read": async () => {
      // 读目录配置（2026-12-31）：前 4 项可配置目录 + 后 2 项只读展示（全局配置目录 / 记忆文件）
      return buildDirectoryReadResult(deps.configHome, deps.chamberMemoryPath ?? defaultMemoryPath())
    },
    "directories.write": async (input, context) => {
      // 写目录配置：校验失败抛 DirectoryConfigError，转 directory_invalid 业务码透传中文原因
      try {
        return await writeDirectoryConfig(deps.configHome, input)
      } catch (error) {
        if (error instanceof DirectoryConfigError) throw context.error(error.code, error.message, {})
        throw error
      }
    },
    "notes.list": async () => {
      // 列每日笔记（amui/notes 下 YYYY-MM-DD.md）；目录缺失返回空数组，按日期倒序
      return listNotes(deps.configHome)
    },
    "notes.read": async (input) => {
      // 读单篇笔记；date 白名单正则 + guard 兜底（越界必拒）
      return readNote(deps.configHome, input.date)
    },
    "notes.write": async (input) => {
      // 写单篇笔记（覆盖语义）；date 校验同 read
      return writeNote(deps.configHome, input.date, input.text)
    },
    "notes.search": async (input) => {
      // 搜每日笔记：子串匹配 + snippet（命中点前后各 80 字符），limit 缺省 20
      return searchNotes(deps.configHome, input.query, input.limit)
    },
    "agents.list.files": async () => {
      // 列文件 agent（agent|agents 两目录合并去重）；目录缺失返回空数组
      return listAgentFiles(deps.configHome)
    },
    "agents.read": async (input) => {
      // 读 agent 定义文件；name 白名单正则 + guard 兜底（越界必拒）
      return readAgentFile(deps.configHome, input.name)
    },
    "agents.write": async (input) => {
      // 写 agent 定义文件（整文件原文覆盖）；name 校验同 read，新文件落复数 agents/ 目录
      return writeAgentFile(deps.configHome, input.name, input.text)
    },
    "agents.remove": async (input) => {
      // 删 agent 定义文件；两目录同名一并删，目标不存在幂等成功
      return removeAgentFile(deps.configHome, input.name)
    },
    "projects.list": async () => {
      // 列最近项目记忆（amui/projects.json）；文件缺失返回空数组，损坏时插件抛错拒读写
      return listRememberedProjects(deps.configHome)
    },
    "projects.remember": async (input) => {
      // 记住项目目录（去重置顶，上限 50 条）
      return rememberProject(deps.configHome, input.directory)
    },
    "projects.forget": async (input) => {
      // 忘记项目目录；目标不存在幂等成功
      return forgetProject(deps.configHome, input.directory)
    },
    "projectConfig.read": async (input) => {
      // 读项目级配置（scope 二选一：root / opencode）；文件或目录缺失返回 exists:false
      return readProjectConfig(input.directory, input.scope)
    },
    "projectConfig.write": async (input) => {
      // 写项目级配置；非法 JSON 与目录缺失由 writeProjectConfig 内部校验拒绝（不落盘）
      return writeProjectConfig(input.directory, input.scope, input.text)
    },
    "commands.list": async () => {
      // 列命令模板（commands/*.md 的 frontmatter description + 正文 template）；目录缺失返回空数组
      return listCommands(deps.configHome)
    },
    "commands.write": async (input) => {
      // 新建/更新命令模板；name 白名单与防穿越由 writeCommand 内部校验（越界必拒、不落盘）
      return writeCommand(deps.configHome, input.name, input.description, input.body)
    },
    "commands.remove": async (input) => {
      // 删命令模板；目标不存在时幂等成功
      return removeCommand(deps.configHome, input.name)
    },
    "backup.export": async () => {
      // 导出配置备份：白名单文件打 zip（base64），凭据永远脱敏
      return exportBackup(deps.configHome)
    },
    "backup.import": async (input) => {
      // 导入配置备份：zip 条目过白名单逐条恢复，凭据占位条目计入 skipped
      return importBackup(deps.configHome, input.archiveBase64)
    },
    "taskboard.list": async () => {
      // 列任务卡（组队任务栏）；文件缺失/损坏返回空态（损坏时服务层先留 .bak）
      return { cards: await listTaskCards(deps.taskboardPath ?? defaultTaskboardPath()) }
    },
    "taskboard.save": async (input) => {
      // 保存任务卡（uuid 新建 / id 更新）；标题、成员与组长校验由服务层把关，原子写
      return { card: await saveTaskCard(deps.taskboardPath ?? defaultTaskboardPath(), input) }
    },
    "taskboard.remove": async (input) => {
      // 删除任务卡；目标不存在抛错（与 insight 的幂等删除语义不同），损坏文件写前先留备份
      return removeTaskCard(deps.taskboardPath ?? defaultTaskboardPath(), input.id)
    },
    "taskboard.status": async (input, context) => {
      // 更新任务生命周期状态（2026-12-29）：状态非法/触发者非法/任务卡不存在转业务码，中文提示透传前端
      try {
        return {
          card: await updateTaskStatus(deps.taskboardPath ?? defaultTaskboardPath(), input),
        }
      } catch (error) {
        if (error instanceof TaskStatusError) throw context.error(error.code, error.message, {})
        throw error
      }
    },
    "taskboard.attachment.save": async (input, context) => {
      // 上传附件：文件名清洗、5 MiB 上限、防穿越与 meta 落盘全在服务层；附件落在任务板同目录 attachments/ 下
      try {
        return {
          attachment: await saveAttachment(deps.taskboardPath ?? defaultTaskboardPath(), input),
        }
      } catch (error) {
        // AttachmentError 转 ctx.error：业务码已在 rpc 契约 errors 里声明，中文 message 才能到前端；
        // 其它错误（如「附件内容为空」无业务码）原样抛出，仍走 rpc.internal。
        // 这里再按 save 声明的码收窄一次：服务层共享同一错误类，但本方法只声明了这两个码
        if (
          error instanceof AttachmentError &&
          (error.code === "attachment_invalid" || error.code === "attachment_too_large")
        ) {
          throw context.error(error.code, error.message, {})
        }
        throw error
      }
    },
    "taskboard.attachment.get": async (input, context) => {
      // 读附件：按 id 找目录取内容文件，base64 回传（id 非法/不存在/磁盘超限由服务层抛 AttachmentError）
      try {
        return {
          attachment: await readAttachment(deps.taskboardPath ?? defaultTaskboardPath(), input.id),
        }
      } catch (error) {
        // get 三个码全声明了，AttachmentError 的业务码集合与契约一致，可直接透传
        if (error instanceof AttachmentError) throw context.error(error.code, error.message, {})
        throw error
      }
    },
    "taskboard.attachment.remove": async (input, context) => {
      // 删附件：目录不存在幂等成功（前端删卡清理可能重复调用），id 非法由服务层抛 AttachmentError
      try {
        return await removeAttachment(deps.taskboardPath ?? defaultTaskboardPath(), input.id)
      } catch (error) {
        // remove 只声明了 attachment_invalid：其它码不该出现，真出现就原样抛（不谎报业务码）
        if (error instanceof AttachmentError && error.code === "attachment_invalid") {
          throw context.error(error.code, error.message, {})
        }
        throw error
      }
    },
    "git.branches": async (input) => {
      // 列项目分支（只读查询命令，无写操作）；非 git 仓库/目录不存在由服务层抛错
      return listBranches(input.directory)
    },
    "git.commits": async (input) => {
      // 列项目提交记录（只读 git log，无写操作）；limit 缺省 20、上限 50 由服务层 normalizeCommitLimit 归一化
      return listCommits(input.directory, input.limit)
    },
    "projectDocs.tree": async (input) => {
      // 列项目三套文档目录树（只读扫描）；directory 校验由服务层抛中文错误，
      // 无匹配/根缺失给占位组、读失败兜底空，服务层不抛出非校验类异常
      return buildProjectDocsTree(input.directory, resolveProjectDocsRoots(deps.configHome))
    },
    "gitlog.record": async (input, context) => {
      // 记录 git_admin 提交日志：入参校验与归一由服务层把关，原子写；
      // GitLogError 已声明业务码 gitlog_invalid，转 ctx.error 让中文 message 原样到前端
      try {
        const entry = await appendGitLogEntry(deps.gitlogPath ?? defaultGitlogPath(), input)
        return { ok: true, entry }
      } catch (error) {
        if (error instanceof GitLogError) throw context.error(error.code, error.message, {})
        throw error
      }
    },
    "gitlog.list": async (input) => {
      // 列 Git 提交日志：time 降序（readGitLogEntries 已排序）；
      // date 按本机时区当天过滤（缺省/空串返回全部）；limit 缺省 100、上限 500（非正数回落默认）
      const entries = await readGitLogEntries(deps.gitlogPath ?? defaultGitlogPath())
      const filtered = typeof input.date === "string" && input.date !== "" ? filterByLocalDate(entries, input.date) : entries
      const limit =
        typeof input.limit === "number" && Number.isFinite(input.limit) && input.limit > 0
          ? Math.min(Math.floor(input.limit), 500)
          : 100
      return { version: 1, entries: filtered.slice(0, limit) }
    },
  }
}
