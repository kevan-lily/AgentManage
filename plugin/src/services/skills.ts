import { existsSync } from "node:fs"
import { readFile, readdir, rm } from "node:fs/promises"
import nodePath from "node:path"
import { resolveIn } from "./guard.ts"
import { atomicWrite } from "./files.ts"

/**
 * 技能 id 白名单正则：仅字母、数字、下划线、连字符。
 * `.` / `..` / 空串 / 路径分隔符 / 空格一律不匹配，路径穿越在正则层被拦下，
 * resolveIn 仅作兜底防线（与 files.ts 白名单前置校验同一模式）。
 */
const SKILL_ID_RE = /^[\w-]+$/

/** id 校验：不匹配白名单正则时抛错 */
export function assertSkillId(id: string): void {
  if (typeof id !== "string" || !SKILL_ID_RE.test(id)) {
    throw new Error(`非法技能 id: ${JSON.stringify(id)}（仅允许字母、数字、下划线、连字符）`)
  }
}

/** SKILL.md 的 frontmatter 简单解析结果：frontmatter 键值 + 块外正文 */
export interface ParsedSkillFile {
  frontmatter: Record<string, string>
  body: string
}

/**
 * 解析 SKILL.md：`---` 开头块内的 `key: value` 按行拆键值（首个冒号切分，值 trim）。
 * YAGNI：不解析完整 YAML 结构，列表值（如 tags: [a, b]）原样保留为字符串。
 * 值解析增强：
 * - 整值被双引号包裹时解包引号与转义序列（\\、\"、\n、\t），与 serializeSkillFile 的转义互逆；
 * - 块内无冒号行（无法解析的行）追加到上一个条目的值（换行连接，近似块标量语义），
 *   不静默丢行；仅当无冒号行出现在第一个条目之前（无挂靠目标）时才丢弃。
 * 无 frontmatter 或块未闭合时返回空对象、body 为全文。
 */
export function parseFrontmatter(text: string): ParsedSkillFile {
  const match = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)
  if (!match) return { frontmatter: {}, body: text }
  const frontmatter: Record<string, string> = {}
  let lastKey: string | null = null
  for (const line of match[1].split(/\r?\n/)) {
    const idx = line.indexOf(":")
    if (idx <= 0) {
      // 无冒号行：挂靠到上一个条目保留原文（近似 YAML 块标量），避免静默丢行
      if (lastKey !== null && line.trim() !== "") {
        frontmatter[lastKey] += "\n" + line.trim()
      }
      continue
    }
    const key = line.slice(0, idx).trim()
    if (!key) continue
    frontmatter[key] = unwrapQuotedValue(line.slice(idx + 1).trim())
    lastKey = key
  }
  // 块结束后通常紧跟空行，剥掉一个起始空行让 body 从正文开始
  return { frontmatter, body: text.slice(match[0].length).replace(/^\r?\n\r?\n/, "") }
}

/**
 * 解析值的双引号形态：整值被双引号包裹时按 YAML 双引号标量解包
 * （转义序列 \\ → \、\" → "、\n → 换行、\t → 制表符，其余 \x 原样保留 x）。
 * 非双引号包裹的值原样返回（列表值、纯文本等）。
 */
function unwrapQuotedValue(value: string): string {
  if (value.length < 2 || !value.startsWith('"') || !value.endsWith('"')) {
    return value
  }
  const inner = value.slice(1, -1)
  let out = ""
  for (let i = 0; i < inner.length; i++) {
    const ch = inner[i]
    if (ch !== "\\") {
      out += ch
      continue
    }
    const next = inner[++i]
    if (next === undefined) break
    if (next === "n") out += "\n"
    else if (next === "t") out += "\t"
    else out += next // \\ 与 \" 走这里还原字面量；未知转义保留字符本身
  }
  return out
}

/**
 * 序列化单个值：含换行/引号/反斜杠时用 YAML 双引号标量转义（物理单行，服务端可正确解析），否则原样。
 * 导出供 projects.ts（commands 模板 frontmatter 序列化）复用，保证全插件同一套转义规则。
 */
export function encodeFrontmatterValue(value: string): string {
  if (!/[\n"\\]/.test(value)) return value
  const escaped = value
    .replace(/\\/g, "\\\\")
    .replace(/"/g, '\\"')
    .replace(/\n/g, "\\n")
    .replace(/\t/g, "\\t")
  return `"${escaped}"`
}

/** upsert 的文件序列化：frontmatter 对象 → `---` 块，body 补尾换行；frontmatter 为空时只写正文 */
function serializeSkillFile(frontmatter: Record<string, string>, body: string): string {
  // 值经 encodeFrontmatterValue 转义，保证每个键值物理单行（多行描述不会拆散 frontmatter）
  const lines = Object.entries(frontmatter).map(([key, value]) => `${key}: ${encodeFrontmatterValue(value)}`)
  const head = lines.length > 0 ? `---\n${lines.join("\n")}\n---\n\n` : ""
  return `${head}${body}${body.endsWith("\n") || body === "" ? "" : "\n"}`
}

/** skills.list 的 items 元素形状（与内置 GET /api/skill 的条目对齐：id/name/description/path + enabled） */
export interface SkillEntry {
  id: string
  name: string
  description: string
  enabled: boolean
  path: string
}

/**
 * 扫描 <configHome>/skills 下各技能子目录的 SKILL.md 输出技能列表。
 * 目录缺失（configHome/skills 不存在）返回空数组；无 SKILL.md 的子目录不算技能；
 * frontmatter 缺 name/description 时回退 id 与空串；结果按 id 排序保证稳定顺序。
 * enabled 恒为 true：OpenCode 2.3.2 主配置的 skills 字段是「额外技能发现路径」数组
 * （schema 描述与服务端解析均如此），没有按技能启停的配置项，无数据源可读。
 * 附带 ensureKnownSkills：known-skills.json 缺失/损坏时用内置默认表创建（幂等）。
 */
export async function listSkills(configHome: string): Promise<SkillEntry[]> {
  await ensureKnownSkills(configHome)
  const skillsDir = resolveIn(configHome, "skills")
  if (!existsSync(skillsDir)) return []
  const entries = await readdir(skillsDir, { withFileTypes: true })
  const items: SkillEntry[] = []
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const file = nodePath.join(skillsDir, entry.name, "SKILL.md")
    if (!existsSync(file)) continue
    const parsed = parseFrontmatter(await readFile(file, "utf8"))
    items.push({
      id: entry.name,
      name: parsed.frontmatter.name || entry.name,
      description: parsed.frontmatter.description || "",
      enabled: true,
      path: nodePath.join(skillsDir, entry.name),
    })
  }
  items.sort((a, b) => a.id.localeCompare(b.id))
  return items
}

/** known-skills 元数据条目（沿用旧 openclaw.js KNOWN_SKILLS 的形状） */
export interface KnownSkillMeta {
  name: string
  description: string
  category: string
}

/** known-skills.json 在 configHome 下的固定位置 */
const KNOWN_FILE = nodePath.join("amui", "known-skills.json")

/**
 * 内置默认技能元数据表：从旧 OpenClaw 管理客户端 src/stores/openclaw.js 的
 * KNOWN_SKILLS 常量整体迁移而来（前端合并展示「可用技能」用）。
 */
export const DEFAULT_KNOWN_SKILLS: Record<string, KnownSkillMeta> = {
  "agent-browser": {
    name: "agent-browser",
    description: "浏览器自动化 CLI，用于网页交互、表单填写、截图、数据抓取等",
    category: "自动化",
  },
  "changelog-maintenance": {
    name: "changelog-maintenance",
    description: "维护软件更新日志，生成版本变更记录和发布说明",
    category: "文档",
  },
  "code-refactoring": {
    name: "code-refactoring",
    description: "代码重构和简化，提升代码质量和可维护性",
    category: "开发",
  },
  "git-context": {
    name: "git-context",
    description: "Git 状态自动注入工作区上下文，提供分支、提交等信息",
    category: "开发",
  },
  "self-improvement": {
    name: "self-improvement",
    description: "自我改进，从错误中学习和持续优化 Agent 能力",
    category: "系统",
  },
  "skill-creator": {
    name: "skill-creator",
    description: "创建和修改 Agent Skills，支持模板生成和验证",
    category: "系统",
  },
  summarize: {
    name: "summarize",
    description: "内容摘要生成，支持多种格式和长度",
    category: "文本",
  },
  "tavily-research": {
    name: "tavily-research",
    description: "AI 驱动的深度研究工具，提供带引用的研究报告",
    category: "研究",
  },
  tmux: {
    name: "tmux",
    description: "远程控制 tmux 会话，支持窗口和面板管理",
    category: "系统",
  },
  "feishu-doc": {
    name: "feishu-doc",
    description: "飞书文档管理，支持读取、写入和评论",
    category: "飞书",
  },
  "feishu-drive": {
    name: "feishu-drive",
    description: "飞书云存储文件管理，支持上传、下载和文件夹操作",
    category: "飞书",
  },
  "feishu-perm": {
    name: "feishu-perm",
    description: "飞书权限管理，管理文档和文件的访问权限",
    category: "飞书",
  },
  "feishu-task": {
    name: "feishu-task",
    description: "飞书任务管理，支持任务列表、子任务和评论",
    category: "飞书",
  },
  "feishu-urgent": {
    name: "feishu-urgent",
    description: "飞书紧急消息通知（Buzz），用于重要消息提醒",
    category: "飞书",
  },
  "feishu-wiki": {
    name: "feishu-wiki",
    description: "飞书知识库导航，支持文档树遍历和搜索",
    category: "飞书",
  },
  github: {
    name: "github",
    description: "GitHub 操作，支持 issues、PRs、CI 等",
    category: "开发",
  },
  weather: {
    name: "weather",
    description: "天气查询和预报，支持全球城市",
    category: "生活",
  },
  himalaya: {
    name: "himalaya",
    description: "邮件管理 CLI，支持 IMAP/SMTP",
    category: "通讯",
  },
  "things-mac": {
    name: "things-mac",
    description: "Things 3 任务管理，支持项目、标签和提醒",
    category: "效率",
  },
  "bear-notes": {
    name: "bear-notes",
    description: "Bear 笔记管理，支持创建、搜索和标签",
    category: "笔记",
  },
  "1password": {
    name: "1password",
    description: "1Password CLI 集成，安全地管理密钥和凭证",
    category: "安全",
  },
  blogwatcher: {
    name: "blogwatcher",
    description: "博客和 RSS/Atom 订阅监控，追踪更新",
    category: "信息",
  },
  blucli: {
    name: "blucli",
    description: "BluOS 音频系统控制，支持播放、音量和分组",
    category: "多媒体",
  },
  clawhub: {
    name: "clawhub",
    description: "ClawHub Skills 市场管理，搜索、安装和发布 Skills",
    category: "系统",
  },
  "gh-issues": {
    name: "gh-issues",
    description: "GitHub Issues 自动处理，支持 PR 创建和代码审查",
    category: "开发",
  },
  healthcheck: {
    name: "healthcheck",
    description: "系统安全加固和配置检查",
    category: "系统",
  },
  "nano-pdf": {
    name: "nano-pdf",
    description: "PDF 编辑工具，支持自然语言指令",
    category: "文档",
  },
  "node-connect": {
    name: "node-connect",
    description: "OpenClaw 节点连接诊断，解决配对问题",
    category: "系统",
  },
}

/**
 * 读 known-skills 元数据（configHome/amui/known-skills.json）。
 * 缺失或损坏时用内置默认表原子写创建（首次 list 自动创建）；已有文件不覆盖，保留用户改动。
 * 返回合并后的 Record（对象形式），需要数组形式时由 handler 层转换。
 */
export async function ensureKnownSkills(configHome: string): Promise<Record<string, KnownSkillMeta>> {
  const target = resolveIn(configHome, KNOWN_FILE)
  if (existsSync(target)) {
    try {
      const known = JSON.parse(await readFile(target, "utf8")) as unknown
      if (typeof known === "object" && known !== null && !Array.isArray(known)) {
        return known as Record<string, KnownSkillMeta>
      }
      // 形状不对（数组或原始值）：落到下方重建
    } catch {
      // JSON 损坏：落到下方重建
    }
  }
  await atomicWrite(target, JSON.stringify(DEFAULT_KNOWN_SKILLS, null, 2) + "\n")
  return { ...DEFAULT_KNOWN_SKILLS }
}

/**
 * 新建/更新技能：写 <configHome>/skills/<id>/SKILL.md（frontmatter 对象序列化 + 正文）。
 * id 经白名单正则 + resolveIn 防穿越；目录缺失由 atomicWrite 自动 mkdir -p；
 * 已存在时整体覆盖（编辑语义）。
 */
export async function upsertSkill(
  configHome: string,
  id: string,
  frontmatter: Record<string, string>,
  body: string,
): Promise<{ ok: true }> {
  assertSkillId(id)
  if (
    typeof frontmatter !== "object" ||
    frontmatter === null ||
    Array.isArray(frontmatter) ||
    Object.values(frontmatter).some((value) => typeof value !== "string")
  ) {
    throw new Error("frontmatter 必须是字符串键值对象")
  }
  const target = resolveIn(configHome, nodePath.join("skills", id, "SKILL.md"))
  await atomicWrite(target, serializeSkillFile(frontmatter, body))
  return { ok: true }
}

/**
 * 删除技能：移除 <configHome>/skills/<id> 整个目录（含 SKILL.md 与附属文件）。
 * id 经白名单正则 + resolveIn 防穿越；目标不存在时幂等返回 ok。
 */
export async function removeSkill(configHome: string, id: string): Promise<{ ok: true }> {
  assertSkillId(id)
  const target = resolveIn(configHome, nodePath.join("skills", id))
  await rm(target, { recursive: true, force: true })
  return { ok: true }
}

/**
 * 导入本地 SKILL.md：前端用 FileReader 读出文件全文后传 content，原样落盘到
 * <configHome>/skills/<id>/SKILL.md（不做归一化，保持用户文件内容保真）。
 * id 经白名单正则 + resolveIn 防穿越；目录缺失自动 mkdir -p。
 */
export async function importSkillFile(configHome: string, id: string, content: string): Promise<{ ok: true }> {
  assertSkillId(id)
  const target = resolveIn(configHome, nodePath.join("skills", id, "SKILL.md"))
  await atomicWrite(target, content)
  return { ok: true }
}
