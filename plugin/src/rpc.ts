import { Rpc } from "@opencode/plugin/rpc"
import type { StandardSchemaV1 } from "@standard-schema/spec"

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
  },
  events: {},
})
