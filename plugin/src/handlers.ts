import type { RpcHandlers } from "@opencode/plugin/promise/rpc"
import type { Amui } from "./rpc.ts"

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
  }
}
