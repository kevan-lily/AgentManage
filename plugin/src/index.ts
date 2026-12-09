import { Plugin } from "@opencode/plugin"
import nodeOs from "node:os"
import nodePath from "node:path"
import { createHandlers } from "./handlers.ts"
import { Amui } from "./rpc.ts"

/** 用户级 OpenCode 配置目录：XDG 规范下为 ~/.config/opencode */
function resolveConfigHome(): string {
  const xdg = process.env.XDG_CONFIG_HOME || nodePath.join(nodeOs.homedir(), ".config")
  return nodePath.join(xdg, "opencode")
}

/**
 * AgentManageUI 插件本体：在 setup 内注册 amui RPC（rpc 文档约定：Register the implementation inside setup）。
 */
export const AmuiPlugin = Plugin.define({
  id: "amui",
  setup: async (ctx) => {
    const configHome = resolveConfigHome()
    await ctx.rpc.register(Amui, createHandlers({ configHome }))
  },
})

export default AmuiPlugin
