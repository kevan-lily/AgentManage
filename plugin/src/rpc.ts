import { Rpc } from "@opencode/plugin/rpc"
import type { StandardSchemaV1 } from "@standard-schema/spec"

/** 字段类型表：key -> 期望的 typeof 类型名 */
type FieldSpec = { readonly [key: string]: "string" | "number" | "boolean" }

/**
 * 构造一个最小 StandardSchemaV1 校验器：
 * 要求入参是普通对象，且 fields 列出的字段类型匹配。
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
          if (typeof (value as Record<string, unknown>)[key] !== expected) {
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
  },
  events: {},
})
