import { Rpc } from "@opencode/plugin/rpc"
import type { StandardSchemaV1 } from "@standard-schema/spec"
import type { TaskCard, TaskCardAttachment, TaskCardSession, TaskStatusChange } from "./services/taskboard.ts"
import type { DdlEntry } from "./services/ddl.ts"
import type { GitLogCommit, GitLogEntry } from "./services/gitlog.ts"
import type { CommitEntry } from "./services/git.ts"
import type { DocsSection } from "./services/projectDocs.ts"
import type { DirectoryItem } from "./services/directories.ts"

/** 字段类型表：key -> 期望类型名；"array" 映射 Array.isArray 判定（typeof 不返回 "array"） */
type FieldSpec = { readonly [key: string]: "string" | "number" | "boolean" | "array" }

/**
 * 构造一个最小 StandardSchemaV1 校验器：
 * 要求入参是普通对象，且 fields 列出的字段类型匹配（"array" 用 Array.isArray 判定，其余用 typeof）。
 * 用于 RPC 契约的 input/output schema，零第三方校验库依赖。
 * 导出以便单测直接覆盖校验分支。
 */
export function objectShape<T extends Record<string, unknown>>(
  fields: FieldSpec = {},
): StandardSchemaV1<T, T> {
  return {
    "~standard": {
      version: 1,
      vendor: "amui",
      // 类型占位：仅用于 TS 类型推导（InferInput/InferOutput），运行时不读取
      types: { input: null as unknown as T, output: null as unknown as T },
      validate: (value) => {
        if (typeof value !== "object" || value === null || Array.isArray(value)) {
          return { issues: [{ message: "入参必须是对象" }] }
        }
        for (const [key, expected] of Object.entries(fields)) {
          const actual = (value as Record<string, unknown>)[key]
          const ok = expected === "array" ? Array.isArray(actual) : typeof actual === expected
          if (!ok) {
            return { issues: [{ message: `字段 ${key} 必须是 ${expected}` }] }
          }
        }
        return { value: value as T }
      },
    },
  }
}

/**
 * 构造一个校验「对象数组」的最小 StandardSchemaV1 校验器：
 * 要求出参是数组，且每个元素是普通对象、fields 列出的字段类型匹配。
 * 用于 notes.list / notes.search 这类直接返回数组的契约。
 * 与 objectShape 同一套判定规则（"array" 用 Array.isArray 判定，其余用 typeof）。
 */
export function arrayShape<T extends Record<string, unknown>>(
  fields: FieldSpec = {},
): StandardSchemaV1<T[], T[]> {
  return {
    "~standard": {
      version: 1,
      vendor: "amui",
      // 类型占位：仅用于 TS 类型推导（InferInput/InferOutput），运行时不读取
      types: { input: null as unknown as T[], output: null as unknown as T[] },
      validate: (value) => {
        if (!Array.isArray(value)) {
          return { issues: [{ message: "出参必须是数组" }] }
        }
        for (const item of value) {
          if (typeof item !== "object" || item === null || Array.isArray(item)) {
            return { issues: [{ message: "数组元素必须是对象" }] }
          }
          for (const [key, expected] of Object.entries(fields)) {
            const actual = (item as Record<string, unknown>)[key]
            const ok = expected === "array" ? Array.isArray(actual) : typeof actual === expected
            if (!ok) {
              return { issues: [{ message: `元素字段 ${key} 必须是 ${expected}` }] }
            }
          }
        }
        return { value: value as T[] }
      },
    },
  }
}

/**
 * Amui 插件的 RPC 契约：管理前端与插件进程之间的唯一接口定义。
 * 前端经 POST /api/rpc/amui/<method>（或 @opencode/client 的 rpc.call）调用。
 */
export const Amui = Rpc.define({
  id: "amui",
  methods: {
    /** 连通性探活：{} → { pong: boolean } */
    ping: {
      input: objectShape<Record<string, never>>({}),
      output: objectShape<{ pong: boolean }>({ pong: "boolean" }),
    },
    /** 读用户级 opencode 配置原文：{} → { text, exists }；.jsonc 优先，其次 .json；不存在时 exists=false */
    "config.read": {
      input: objectShape<Record<string, never>>({}),
      output: objectShape<{ text: string; exists: boolean }>({ text: "string", exists: "boolean" }),
    },
    /** 写用户级 opencode 配置：{ text } → { ok }；parseJsonc 校验通过才原子写，非法时拒绝 */
    "config.write": {
      input: objectShape<{ text: string }>({ text: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /** 读身份文件：{ file: "AGENTS.md"|"user.md" } → { text, exists }；白名单外抛错，缺失时 exists=false */
    "identity.read": {
      input: objectShape<{ file: string }>({ file: "string" }),
      output: objectShape<{ text: string; exists: boolean }>({ text: "string", exists: "boolean" }),
    },
    /** 写身份文件：{ file, text } → { ok }；白名单外抛错；user.md 额外幂等维护全局配置 instructions 数组 */
    "identity.write": {
      input: objectShape<{ file: string; text: string }>({ file: "string", text: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /**
     * 列技能：{} → { items, known }。
     * items 扫 <configHome>/skills 下各技能子目录的 SKILL.md frontmatter（目录缺失 → 空数组）；
     * known 是 amui/known-skills.json 元数据的数组形式（缺失时插件用内置默认表创建），前端合并展示「可用技能」。
     */
    "skills.list": {
      input: objectShape<Record<string, never>>({}),
      output: objectShape<{
        items: Array<{ id: string; name: string; description: string; enabled: boolean; path: string }>
        known: Array<{ id: string; name: string; description: string; category: string }>
      }>({ items: "array", known: "array" }),
    },
    /**
     * 新建/更新技能：{ id, frontmatter, body } → { ok }；写 <configHome>/skills/<id>/SKILL.md。
     * id 经 ^[\w-]+$ 白名单 + guard 防穿越（../../etc 必拒）；目录缺失自动 mkdir -p。
     * frontmatter 是字符串键值对象，objectShape 只校验原始类型字段，对象形状由服务层校验。
     */
    "skills.upsert": {
      input: objectShape<{ id: string; frontmatter: Record<string, string>; body: string }>({
        id: "string",
        body: "string",
      }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /** 删除技能：{ id } → { ok }；移除 skills/<id> 目录，目标不存在时幂等成功 */
    "skills.remove": {
      input: objectShape<{ id: string }>({ id: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /** 导入本地 SKILL.md：{ id, content } → { ok }；content 为前端 FileReader 读出的文件全文，原样落盘 */
    "skills.importFile": {
      input: objectShape<{ id: string; content: string }>({ id: "string", content: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /**
     * 文档树：{} → { groups }。groups 是按白名单根分组的树（全局配置 / 接口文档 /
     * 项目文档），节点字段见 DocNode（分组/路径/名称/isDir/文件数/修改时间），
     * 只列白名单内的常规文件，符号链接不跟随；根目录缺失时该分组整体跳过。
     */
    "docs.tree": {
      input: objectShape<Record<string, never>>({}),
      output: objectShape<{
        groups: Array<{
          id: string
          label: string
          path: string
          rootId: string
          isDir: boolean
          fileCount?: number
          mtime?: number
          children?: unknown[]
        }>
      }>({ groups: "array" }),
    },
    /**
     * 读文档树内文件：{ rootId, path } → { text, exists, truncated, mtime }。
     * path 是所属根内相对路径；isDocPath 白名单（第一道）+ resolveInAnyRoot 防穿越
     * （第二道）双门校验，utf8 读取超过 256KB 截断并标记 truncated。
     */
    "docs.read": {
      input: objectShape<{ rootId: string; path: string }>({ rootId: "string", path: "string" }),
      output: objectShape<{ text: string; exists: boolean; truncated: boolean; mtime: number }>({
        text: "string",
        exists: "boolean",
        truncated: "boolean",
        mtime: "number",
      }),
    },
    /**
     * 本机 VSCode 打开白名单内文件/目录：{ rootId, path } → { ok, target, message? }。
     * 双门校验与 docs.read 同源（isDocPath 白名单 + 防穿越），目录与文件均可；
     * 打开动作失败不抛错，返回 ok=false + message 供前端提示。
     */
    "docs.open": {
      input: objectShape<{ rootId: string; path: string }>({ rootId: "string", path: "string" }),
      output: objectShape<{ ok: boolean; target: string; message: string }>({
        ok: "boolean",
        target: "string",
        message: "string",
      }),
    },
    /**
     * 列项目根项目目录（一级 + 二级）：{} → { projects }。projects 为 ~/Desktop/WorkStation
     * 下非隐藏常规目录（跳过符号链接），含 name/path/mtime，按修改时间倒序；
     * path 可回传 docs.open 整体打开该项目。
     */
    "workspace.projects": {
      input: objectShape<Record<string, never>>({}),
      output: objectShape<{
        projects: Array<{ name: string; path: string; mtime: number }>
      }>({ projects: "array" }),
    },
    /**
     * 列 OpenChamber 记忆条目：{ query? } → { entries }。读 ~/.config/openchamber/memory.json
     * （缺失/损坏按空态处理，绝不写回）；query 对 title/body 子串过滤（可选），
     * 按 updatedAt 倒序；条目字段残缺时补默认值归一（memoryId 空串标记不可管理条目）。
     */
    "chamberMemory.list": {
      input: objectShape<{ query?: string }>({}),
      output: objectShape<{
        entries: Array<{
          memoryId: string
          title: string
          body: string
          type: string
          scope: string
          createdAt: number
          updatedAt: number
        }>
      }>({ entries: "array" }),
    },
    /**
     * 保存记忆条目：{ memoryId?, title, body, type, scope } → { ok, memoryId }。
     * 无 memoryId 新建（uuid），有则更新（保留 createdAt）；title 非空、type/scope
     * 枚举白名单由服务层校验；原子写（tmp+rename），损坏文件写前先留 .bak 备份。
     */
    "chamberMemory.save": {
      input: objectShape<{ memoryId?: string; title: string; body: string; type: string; scope: string }>({
        title: "string",
        body: "string",
        type: "string",
        scope: "string",
      }),
      output: objectShape<{ ok: boolean; memoryId: string }>({ ok: "boolean", memoryId: "string" }),
    },
    /** 删除记忆条目：{ memoryId } → { ok }；目标不存在幂等成功 */
    "chamberMemory.delete": {
      input: objectShape<{ memoryId: string }>({ memoryId: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /**
     * 列思维片段：{ tag? } → { entries }，updatedAt 倒序。
     * 读 amui/insights/insights.json；tag 精确匹配条目 tags（缺省/空串返回全量），
     * 文件缺失/损坏返回空态。agent 与人工共写，source 记录作者。
     */
    "insight.list": {
      input: objectShape<{ tag?: string }>({}),
      output: objectShape<{
        entries: Array<{
          id: string
          title: string
          tags: string[]
          body: string
          source: string
          createdAt: number
          updatedAt: number
        }>
      }>({ entries: "array" }),
    },
    /**
     * 保存思维片段：{ id?, title, tags, body, source? } → { ok, id }。
     * 无 id 新建（uuid、source 缺省 manual），有则更新（保留 createdAt 与原 source）；
     * tags 必传（可为空数组）；title 非空、标签 ≤24 字/最多 8 个由服务层校验；
     * 原子写（tmp+rename），损坏文件写前先留 .bak 备份。
     */
    "insight.save": {
      input: objectShape<{ id?: string; title: string; tags: string[]; body: string; source?: string }>({
        title: "string",
        tags: "array",
        body: "string",
      }),
      output: objectShape<{ ok: boolean; id: string }>({ ok: "boolean", id: "string" }),
    },
    /** 删除思维片段：{ id } → { ok }；目标不存在幂等成功 */
    "insight.delete": {
      input: objectShape<{ id: string }>({ id: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /**
     * 列 DDL 审计条目：{ limit?, agent? } → { version, entries }，createdAt 倒序。
     * 读 amui/ddl/ddl.json（工具钩子拦截 bash/shell DDL 命令落盘的审计数据）；
     * limit 缺省 50（非正数回落默认）；agent 精确匹配（缺省/空串返回全量）；
     * 文件缺失/损坏返回空态。
     */
    "ddl.list": {
      input: objectShape<{ limit?: number; agent?: string }>({}),
      output: objectShape<{ version: number; entries: DdlEntry[] }>({ version: "number", entries: "array" }),
    },
    /**
     * 列语义边：{} → { version, generatedAt, model, edges }。
     * 读 amui/insights/edges.json（LLM 批量生成的洞察图边，两端为 insight id）；
     * 文件缺失/损坏返回空态，generatedAt=0 表示从未生成过语义边（objectShape 无 null 形态）。
     * edges 元素 { a, b, reason } 全 string。
     */
    "edge.list": {
      input: objectShape<Record<string, never>>({}),
      output: objectShape<{
        version: number
        generatedAt: number
        model: string
        edges: Array<{ a: string; b: string; reason: string }>
      }>({ version: "number", generatedAt: "number", model: "string", edges: "array" }),
    },
    /**
     * 保存语义边（全量替换非合并）：{ generatedAt?, model?, edges } → { ok, saved }。
     * 两端 id 必须存在于 insights.json，悬空边被过滤不落盘（saved=实际落盘条数）；
     * 边 ≤500 条、reason ≤200 字、两端非空且不同由服务层校验；
     * 原子写（tmp+rename），损坏文件写前先留 .bak 备份。
     */
    "edge.save": {
      input: objectShape<{ generatedAt?: number; model?: string; edges: Array<{ a: string; b: string; reason: string }> }>({
        edges: "array",
      }),
      output: objectShape<{ ok: boolean; saved: number }>({ ok: "boolean", saved: "number" }),
    },
    /**
     * 列每日笔记：{} → [{ date, title }]，按日期倒序。
     * 扫 amui/notes 下 YYYY-MM-DD.md 文件；title 取正文首个 h1 行；目录缺失返回空数组。
     */
    "notes.list": {
      input: objectShape<Record<string, never>>({}),
      output: arrayShape<{ date: string; title: string }>({ date: "string", title: "string" }),
    },
    /**
     * 读每日笔记：{ date } → { text, exists }；date 校验 ^\d{4}-\d{2}-\d{2}$
     * （防穿越第一道门），文件缺失返回 exists=false。
     */
    "notes.read": {
      input: objectShape<{ date: string }>({ date: "string" }),
      output: objectShape<{ text: string; exists: boolean }>({ text: "string", exists: "boolean" }),
    },
    /** 写每日笔记：{ date, text } → { ok }；date 同上校验，目录缺失自动 mkdir -p，覆盖写 */
    "notes.write": {
      input: objectShape<{ date: string; text: string }>({ date: "string", text: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /**
     * 搜索每日笔记：{ query, limit? } → [{ date, title, snippet }]。
     * 子串匹配（区分大小写），snippet 为命中点前后各 80 字符截取（截断侧加省略号），
     * limit 缺省 20；limit 是可选字段，objectShape 只校验存在字段，缺省合法性由服务层保证。
     */
    "notes.search": {
      input: objectShape<{ query: string; limit?: number }>({ query: "string" }),
      output: arrayShape<{ date: string; title: string; snippet: string }>({
        date: "string",
        title: "string",
        snippet: "string",
      }),
    },
    /**
     * 列文件 agent：{} → [{ name, path, description, mode?, model? }]。
     * 扫 configHome/agents/*.md 与 configHome/agent/*.md（两个历史目录名都兼容，同名去重取复数）；
     * 目录缺失返回空数组。description/mode/model 解析自文件 frontmatter
     * （双引号标量解包；坏 frontmatter 不抛错——description 空串、mode/model 缺省）。
     * 内置 agent（build/plan 等）不在文件系统，前端经内置 API client.agent.list 获取。
     */
    "agents.list.files": {
      input: objectShape<Record<string, never>>({}),
      output: arrayShape<{ name: string; path: string; description: string; mode?: string; model?: string }>({
        name: "string",
        path: "string",
        description: "string",
      }),
    },
    /**
     * 读 agent 定义文件：{ name } → { text, exists }；name 校验 ^[\w-]+$
     * （防穿越第一道门），复数 agents/ 优先回落单数 agent/，缺失返回 exists=false。
     */
    "agents.read": {
      input: objectShape<{ name: string }>({ name: "string" }),
      output: objectShape<{ text: string; exists: boolean }>({ text: "string", exists: "boolean" }),
    },
    /**
     * 写 agent 定义文件（整文件原文覆盖）：{ name, text } → { ok }；name 同上校验，
     * 新文件落 configHome/agents/，单数 agent/ 已有的原位写回；目录缺失自动 mkdir -p。
     */
    "agents.write": {
      input: objectShape<{ name: string; text: string }>({ name: "string", text: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /** 删除 agent 定义文件：{ name } → { ok }；两目录同名文件一并删，目标不存在时幂等成功 */
    "agents.remove": {
      input: objectShape<{ name: string }>({ name: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /**
     * 列最近项目记忆：{} → [{ directory, addedAt }]（最新在前）。
     * 读 configHome/amui/projects.json（前端「最近项目」持久化记忆）；
     * 文件缺失返回空数组；损坏（顶层非数组/非法 JSON）时插件抛错（拒绝静默清空用户数据）。
     */
    "projects.list": {
      input: objectShape<Record<string, never>>({}),
      output: arrayShape<{ directory: string; addedAt: number }>({ directory: "string", addedAt: "number" }),
    },
    /** 记住项目目录：{ directory } → { ok }；同目录去重置顶，超出 50 条裁掉最旧 */
    "projects.remember": {
      input: objectShape<{ directory: string }>({ directory: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /** 忘记项目目录：{ directory } → { ok }；目标不存在时幂等成功 */
    "projects.forget": {
      input: objectShape<{ directory: string }>({ directory: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /**
     * 读项目级配置：{ directory, scope: "root"|"opencode" } → { text, exists }。
     * 目标仅限 <directory>/opencode.json（root）或 <directory>/.opencode/opencode.json（opencode），
     * 文件名固定由插件侧 guard 校验（resolveProjectConfig：scope 白名单 + ".." 段拒绝 + 非目录拒绝）；
     * 文件或目录缺失返回 exists=false（空数据语义），directory 是文件时拒绝。
     */
    "projectConfig.read": {
      input: objectShape<{ directory: string; scope: string }>({ directory: "string", scope: "string" }),
      output: objectShape<{ text: string; exists: boolean }>({ text: "string", exists: "boolean" }),
    },
    /**
     * 写项目级配置：{ directory, scope, text } → { ok }；目标限制同 read。
     * 写前 parseJsonc 校验（容忍注释/尾逗号，非法不落盘）+ 校验项目目录存在；
     * .opencode 子目录缺失时写路径自动 mkdir -p。
     */
    "projectConfig.write": {
      input: objectShape<{ directory: string; scope: string; text: string }>({
        directory: "string",
        scope: "string",
        text: "string",
      }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /**
     * 列命令模板：{} → [{ name, description, template }]。
     * 扫 configHome/commands/*.md：frontmatter 的 description + 块外正文为 template；
     * 目录缺失返回空数组；写的是 markdown，不走 JSON 校验。
     */
    "commands.list": {
      input: objectShape<Record<string, never>>({}),
      output: arrayShape<{ name: string; description: string; template: string }>({
        name: "string",
        description: "string",
        template: "string",
      }),
    },
    /**
     * 新建/更新命令模板：{ name, description, body } → { ok }；写 configHome/commands/<name>.md
     * （frontmatter description 经转义与读回互逆 + 正文补尾换行）。
     * name 经 ^[\w-]+$ 白名单（与 agents/skills 同规则，防穿越第一道门），guard 兜底。
     */
    "commands.write": {
      input: objectShape<{ name: string; description: string; body: string }>({
        name: "string",
        description: "string",
        body: "string",
      }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /** 删除命令模板：{ name } → { ok }；目标不存在时幂等成功 */
    "commands.remove": {
      input: objectShape<{ name: string }>({ name: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /**
     * 导出配置备份：{} → { archiveBase64, manifest }。
     * zip 打包白名单文件（opencode.json(c)、AGENTS.md、user.md、agent|agents、skills、commands、amui）；
     * opencode.json 先 parse 再深度脱敏（凡 apiKey 字符串 → "__REDACTED__"，无开关），
     * 解析失败不入备份并在 manifest.skipped 说明。凭据永不进入备份。
     */
    "backup.export": {
      input: objectShape<Record<string, never>>({}),
      output: objectShape<{
        archiveBase64: string
        manifest: {
          version: string
          files: string[]
          exportedAt: string
          skipped: Array<{ path: string; reason: string }>
        }
      }>({ archiveBase64: "string" }),
    },
    /**
     * 导入配置备份：{ archiveBase64 } → { restored, skipped }。
     * zip 条目路径逐条过备份白名单（穿越条目与白名单外条目计入 skipped，绝不落盘）；
     * 含 __REDACTED__ 的 opencode.json 不落盘（避免占位假 key 覆盖现网真实 key），计入 skipped；
     * 恢复的配置先经 parseJsonc 校验（非法不落盘），写入均为原子写。
     */
    "backup.import": {
      input: objectShape<{ archiveBase64: string }>({ archiveBase64: "string" }),
      output: objectShape<{ restored: string[]; skipped: Array<{ path: string; reason: string }> }>({
        restored: "array",
        skipped: "array",
      }),
    },
    /**
     * 列任务卡：{} → { cards }，落盘顺序原样返回。
     * 读 amui/taskboard/taskboard.json（拖拽组队任务栏的最小存储单元）；
     * 文件缺失/损坏返回空态（损坏时服务层先留 .bak）。agent 与人工共写，
     * schema 外的扩展字段读改写后原样保真。
     */
    "taskboard.list": {
      input: objectShape<Record<string, never>>({}),
      output: objectShape<{
        cards: Array<{
          id: string
          title: string
          description: string
          leader: string
          members: string[]
          directory?: string
          /** 小任务执行标记（2026-12-17）：true 按快优先流程执行 */
          quickTrack?: boolean
          /** 自动交付标记（2026-12-23 方案 B）：true 时任务单输出自动交付行 */
          autoDeliver?: boolean
          /** 任务生命周期状态（2026-12-29）：todo 待办 / doing 进行中 / done 已完成 / blocked 阻塞；旧文件归一 todo */
          status?: string
          /** 状态原因（2026-12-29）：阻塞时为失败会话标题等一句话说明，其余为空串 */
          statusReason?: string
          /** 状态变更历史（2026-12-29）：最近 100 条 { from, to, at, by, reason } */
          statusHistory?: TaskStatusChange[]
          /** 该卡已发起的 OpenCode 会话（normalizeCard 对旧文件缺键归一 []） */
          sessions?: TaskCardSession[]
          /** 该卡上传的附件元数据（normalizeCard 对旧文件缺键归一 []） */
          attachments?: TaskCardAttachment[]
          createdAt: number
          updatedAt: number
        }>
      }>({ cards: "array" }),
    },
    /**
     * 保存任务卡：{ id?, title, description, leader, members, directory?, sessions? } → { card }。
     * 无 id 新建（uuid），有则更新（保留 createdAt；directory 与 sessions 均仅显式传入时覆盖——
     * 前端表单缺省该字段时不清空既有工作目录/已记录会话）；title 非空、leader 必须在 members 内、
     * members 去重由服务层校验；原子写，损坏文件写前先留 .bak-<时间戳> 备份。
     * card 为完整任务卡对象（字段类型由服务层返回值保证，objectShape 无 object 形态故不逐字段校验）。
     */
    "taskboard.save": {
      input: objectShape<{
        id?: string
        title: string
        description: string
        leader: string
        members: string[]
        directory?: string
        /** 小任务执行标记（2026-12-17）：可选布尔，显式传入才覆盖 */
        quickTrack?: boolean
        /** 自动交付标记（2026-12-23 方案 B）：可选布尔，显式传入才覆盖 */
        autoDeliver?: boolean
        /** 已发起会话列表；可选——显式传入才覆盖，前端不传时不清掉已记录的会话 */
        sessions?: TaskCardSession[]
        /** 附件元数据列表；可选——显式传入才覆盖，不传时保留卡上既有附件 */
        attachments?: TaskCardAttachment[]
      }>({ title: "string", members: "array" }),
      output: objectShape<{ card: TaskCard }>({}),
    },
    /** 删除任务卡：{ id } → { ok }；目标不存在抛错（组队任务栏要明确知道删没删掉，与 insight 的幂等删除语义不同） */
    "taskboard.remove": {
      input: objectShape<{ id: string }>({ id: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
    },
    /**
     * 更新任务卡生命周期状态（2026-12-29）：{ id, status, reason?, by? } → { card }。
     * status 必填（todo / doing / done / blocked）；reason 可选（缺省空串）；
     * by 可选（auto 自动推导 / user 手动，缺省 auto）。
     * 状态不同→更新并追加状态历史；状态相同原因不同→只改原因；全相同→幂等不写盘。
     * errors：状态/id/by/reason 非法 → task_status_invalid；任务卡不存在 → task_not_found。
     */
    "taskboard.status": {
      input: objectShape<{ id: string; status: string; reason?: string; by?: string }>({
        id: "string",
        status: "string",
      }),
      output: objectShape<{ card: TaskCard }>({}),
      errors: {
        // 状态枚举/触发者/原因/任务卡 id 非法，message 为中文说明
        task_status_invalid: objectShape<Record<string, never>>({}),
        // 目标任务卡不存在，message 为「任务卡不存在: <id>」
        task_not_found: objectShape<Record<string, never>>({}),
      },
    },
    /**
     * 上传任务卡附件：{ name, mime, dataBase64 } → { attachment }。
     * name 与 dataBase64 必填（mime 可缺省，服务端回落 application/octet-stream）。
     * 服务端负责文件名清洗（去路径段与控制字符）、uuid 生成、5 MiB 上限与空内容校验；
     * 落盘布局 <taskboard 目录>/attachments/<id>/<清洗后文件名>，同目录写 `.amui-meta.json`，
     * 卡片只存元数据（附件本体不进 taskboard.json，任务板文件体积保持稳定）。
     * size 按实际解码字节数计算，不采信前端上报值。
     * errors 是 RPC 边界透传业务错误的唯一通道：这里声明过的码，handlers 用 ctx.error
     * 抛出的中文 message 才能原样到前端；没声明就只能被统一吞成英文 rpc.internal。
     */
    "taskboard.attachment.save": {
      input: objectShape<{ name: string; mime: string; dataBase64: string }>({
        name: "string",
        dataBase64: "string",
      }),
      output: objectShape<{ attachment: TaskCardAttachment }>({}),
      errors: {
        // 参数/文件名非法，message 为中文「附件 id 非法」等
        attachment_invalid: objectShape<Record<string, never>>({}),
        // 内容超 5 MiB（5242880 字节），message 为「附件超过 5MB 上限」
        attachment_too_large: objectShape<Record<string, never>>({}),
      },
    },
    /**
     * 读任务卡附件：{ id } → { attachment: { id, name, size, mime, createdAt, dataBase64 } }。
     * 只按 id 找目录、优先按 meta.storedName 取内容文件，不采信前端传的文件名；
     * 目录或内容文件不存在抛「附件不存在」，id 非 uuid 形态抛「附件 id 非法」。
     * errors 同上：不声明就只剩英文 rpc.internal。
     */
    "taskboard.attachment.get": {
      input: objectShape<{ id: string }>({ id: "string" }),
      output: objectShape<{ attachment: TaskCardAttachment & { dataBase64: string } }>({}),
      errors: {
        // id 非 uuid 形态，message「附件 id 非法」
        attachment_invalid: objectShape<Record<string, never>>({}),
        // 目录或内容文件不存在，message「附件不存在」
        attachment_not_found: objectShape<Record<string, never>>({}),
        // 磁盘上被手工塞入超过 5 MiB 的文件（读取侧防护），message「附件超过 5MB 上限」
        attachment_too_large: objectShape<Record<string, never>>({}),
      },
    },
    /**
     * 删任务卡附件：{ id } → { ok }。
     * 幂等：目录不存在也返回 { ok: true }（前端删卡清理可能重复调用）。
     * errors 同上：id 非法必须能带中文原因回到前端。
     */
    "taskboard.attachment.remove": {
      input: objectShape<{ id: string }>({ id: "string" }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
      errors: {
        // id 非 uuid 形态，message「附件 id 非法」
        attachment_invalid: objectShape<Record<string, never>>({}),
      },
    },
    /**
     * 列项目分支：{ directory } → { directory, current, branches }。
     * 只读操作：仅执行 git branch --list / --show-current 两条查询命令，无任何写操作；
     * 非 git 仓库 / 目录不存在时抛错（错误消息含 stderr 摘要）；detached HEAD 时 current 为空串
     * （三字段全为 JSON 值，无 undefined）。branches 按字典序排序，供任务卡会话面板展示（只读）。
     */
    "git.branches": {
      input: objectShape<{ directory: string }>({ directory: "string" }),
      output: objectShape<{ directory: string; current: string; branches: string[] }>({
        directory: "string",
        branches: "array",
      }),
    },
    /**
     * 列项目提交记录：{ directory, limit? } → { directory, commits }。
     * 只读操作：仅执行 git log -n <limit> 查询命令，无任何写操作；
     * limit 缺省/非正数/缺失回落 20，上限 50（超过按 50），小数向下取整——
     * objectShape 字段表会把未传字段的 undefined 误判为类型不匹配，故 limit 不进字段表，
     * 归一化由服务层 normalizeCommitLimit 把关。commits 单条含 hash/shortHash/message/author/date
     * 五个 string 字段（类型由服务层返回值保证，objectShape 只校验到数组形态）。
     * 非 git 仓库 / 目录不存在时抛错（错误消息前缀「git log 读取失败: 」+ stderr 摘要）。
     */
    "git.commits": {
      input: objectShape<{ directory: string; limit?: number }>({ directory: "string" }),
      output: objectShape<{ directory: string; commits: CommitEntry[] }>({
        directory: "string",
        commits: "array",
      }),
    },
    /**
     * 记录 git_admin 提交日志：{ commits?, tag?, branch?, pushed?, pushBranch?, conflict?,
     * conflictNote?, directory?, agent?, time? } → { ok, entry }。
     * 所有入参字段均可选，未传由服务层补默认值（commits=[]、agent="git_admin"、time=Date.now() 等）；
     * objectShape 字段表会把未传字段的 undefined 误判为类型不匹配，故类型校验交给服务层
     * （传了类型错/超长由服务层抛 GitLogError，经 errors 声明的 gitlog_invalid 透传中文 message）。
     * entry 是完整 GitLogEntry 对象（字段类型由服务层返回值保证，objectShape 无 object 形态故不逐字段校验）。
     */
    "gitlog.record": {
      input: objectShape<{
        commits?: GitLogCommit[]
        tag?: string
        branch?: string
        pushed?: boolean
        pushBranch?: string
        conflict?: boolean
        conflictNote?: string
        directory?: string
        agent?: string
        time?: number
      }>({}),
      output: objectShape<{ ok: boolean; entry: GitLogEntry }>({ ok: "boolean" }),
      errors: {
        // 入参字段类型错/超长/commit hash 非法，message 为中文校验原因
        gitlog_invalid: objectShape<Record<string, never>>({}),
      },
    },
    /**
     * 列 Git 提交日志：{ date?, limit? } → { version, entries }，time 降序。
     * date 传 YYYY-MM-DD 按本机时区当天过滤，不传返回全部；
     * limit 缺省 100、上限 500（非正数回落默认）；文件缺失/损坏返回空态。
     */
    "gitlog.list": {
      input: objectShape<{ date?: string; limit?: number }>({}),
      output: objectShape<{ version: number; entries: GitLogEntry[] }>({ version: "number", entries: "array" }),
    },
    /**
     * 列项目三套文档目录树：{ directory } → { project, api, projectDoc, apollo }。
     * 只读扫描 homedir 下 Documents/Project 的 api_doc / project_doc / apollo_config 三个根
     * （测试可注入临时根）；project 为 directory 规范化 basename（尾斜杠/反斜杠兼容）；
     * directory 非法（空/超长/含 ".." 段）抛中文错误。api/projectDoc 按项目名精确匹配至多一组，
     * apollo 按项目名或「项目名-」前缀匹配多组（字典序）；无匹配或根缺失给 exists:false 占位组，
     * 读失败按空 entries 兜底不崩整个 RPC。api/projectDoc/apollo 为嵌套对象（objectShape 无
     * object 形态），仅校验 project 字段，嵌套结构由服务层返回值保证（全字段 JSON 值无 undefined）。
     */
    "projectDocs.tree": {
      input: objectShape<{ directory: string }>({ directory: "string" }),
      // 实参用内联对象字面量展开 ProjectDocsTree（interface 无隐式 index signature，
      // 不能直接做泛型实参），与 gitlog.record 的 GitLogEntry 同款惯例
      output: objectShape<{ project: string; api: DocsSection; projectDoc: DocsSection; apollo: DocsSection }>({
        project: "string",
      }),
    },
    /**
     * 读目录配置（2026-12-31）：{} → { home, configPath, items }。
     * items 固定 6 项：前 4 项 api / projectDoc / apollo / project 可编辑（editable=true），
     * 后 2 项 global（全局配置目录）/ memory（OpenChamber 记忆文件）只读展示；
     * 配置文件 <configHome>/amui/directories.json 缺失或损坏时回退默认路径。
     * 嵌套 item 结构由服务层返回值保证（objectShape 无嵌套 object 形态，仅校验 items 为数组）。
     */
    "directories.read": {
      input: objectShape<Record<string, never>>({}),
      output: objectShape<{ home: string; configPath: string; items: DirectoryItem[] }>({
        home: "string",
        configPath: "string",
        items: "array",
      }),
    },
    /**
     * 写目录配置：{ api, projectDoc, apollo, project } → { ok }。
     * 空串表示恢复默认（该键不落盘）；非空必须是已存在目录（绝对路径或 ~/ 开头，不含 .. 段，上限 4096 字符）。
     * 校验失败抛 DirectoryConfigError，经 errors 声明的 directory_invalid 透传中文 message；
     * 全部通过才原子写，保存后插件下一次请求即读新值（无需重启）。
     */
    "directories.write": {
      input: objectShape<{ api: string; projectDoc: string; apollo: string; project: string }>({
        api: "string",
        projectDoc: "string",
        apollo: "string",
        project: "string",
      }),
      output: objectShape<{ ok: boolean }>({ ok: "boolean" }),
      errors: {
        // 路径非法（相对路径 / 含 ".." / 超长 / 目录不存在或不是目录），message 为中文原因
        directory_invalid: objectShape<Record<string, never>>({}),
      },
    },
  },
  events: {},
})
