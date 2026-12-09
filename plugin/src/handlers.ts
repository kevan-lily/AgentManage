import type { RpcHandlers } from "@opencode/plugin/promise/rpc"
import type { Amui } from "./rpc.ts"
import { readConfigFile, writeConfigFile } from "./services/config.ts"
import { readIdentityFile, writeIdentityFile } from "./services/files.ts"
import { ensureKnownSkills, importSkillFile, listSkills, removeSkill, upsertSkill } from "./services/skills.ts"

/** createHandlers 的依赖注入：后续任务的文件服务等都挂在 configHome 之下 */
export interface HandlerDeps {
  /** 用户级 OpenCode 配置目录（默认 ~/.config/opencode） */
  readonly configHome: string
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
  }
}
