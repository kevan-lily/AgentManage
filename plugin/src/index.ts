import { Plugin } from "@opencode/plugin"
import nodeOs from "node:os"
import nodePath from "node:path"
import { createHandlers } from "./handlers.ts"
import { Amui } from "./rpc.ts"
import { appendDdlEntry, defaultDdlPath, matchDdlKeywords } from "./services/ddl.ts"

/** 用户级 OpenCode 配置目录：XDG 规范下为 ~/.config/opencode */
function resolveConfigHome(): string {
  const xdg = process.env.XDG_CONFIG_HOME || nodePath.join(nodeOs.homedir(), ".config")
  return nodePath.join(xdg, "opencode")
}

/**
 * AgentManageUI 插件本体：在 setup 内注册 amui RPC（rpc 文档约定：Register the implementation inside setup），
 * 并挂 execute.after 工具钩子拦截 DDL 命令落审计。
 */
export const AmuiPlugin = Plugin.define({
  id: "amui",
  setup: async (ctx) => {
    const configHome = resolveConfigHome()
    // DDL 审计存储路径：钩子写入与 ddl.list RPC 读取共用同一文件
    const ddlPath = defaultDdlPath()
    // 工具执行后钩子：bash/shell 类工具的 command 命中 DDL / DML 关键词时落一条审计记录，
    // appendDdlEntry 内部会遮蔽密码并从命令中提取实际执行的 SQL 语句（sqlStatements）。
    // 任何异常只 console.warn 吞掉，绝不影响工具调用本身。
    await ctx.tool.hook("execute.after", async (hook) => {
      try {
        if (!["bash", "shell", "Bash", "Shell"].includes(hook.tool)) return
        const command = typeof (hook.input as { command?: unknown })?.command === "string"
          ? (hook.input as { command: string }).command : ""
        const matched = matchDdlKeywords(command)
        if (matched.length === 0) return
        await appendDdlEntry(ddlPath, {
          sessionID: hook.sessionID, agent: String(hook.agent), tool: hook.tool,
          command, matched, status: hook.status, directory: ctx.location.directory,
        })
      } catch (e) { console.warn("[amui] DDL 审计记录失败", e) }
    })
    await ctx.rpc.register(Amui, createHandlers({ configHome }))
  },
})

export default AmuiPlugin
