# 项目列表只展示含 git 目录的设计

> 需求编号：REQ-2026-12-28-PROJECT-GIT-ONLY
> 规格编号：SPEC-2026-12-28-PROJECT-GIT-ONLY
> 版本：v1.0
> 日期：2026-12-28
> covers：项目列表（/project 页 ProjectList 与首页项目概览 ProjectStats）只渲染目录下存在 .git（目录或文件）的项目；无 .git 的普通目录（如根目录 /、家目录、.config/opencode、apollo_config、chats、EncryptedDemo、Environment、rc、rc-factor-link、rc-server.worktrees）不再作为项目渲染；不新增 HTTP/RPC 接口、不修改落库文件、不改数据库结构

## 背景与目标

用户要求：优化当前的项目列表，只有目录下有 git 文件的才能作为项目渲染出来（当前项目列表中有一些非 git 目录也被渲染展示出来了）。

目标：

1. `/project` 项目页（ProjectList.vue）：内置项目（OpenCode 服务端 `/api/project`）与最近项目记忆（`amui/projects.json`）都只展示 git 项目。
2. 首页「项目概览」卡（ProjectStats.vue，数据源 RPC `workspace.projects`）：只返回目录下存在 `.git` 的 WorkStation 一级目录。
3. 同一判定口径覆盖任务卡编辑器的项目下拉（复用同一 store 数据）。

## 接口规格

不新增接口，接口签名保持不变；仅收紧既有接口/数据链的返回与消费口径：

| 接口/数据 | 变更前 | 变更后 |
|-----------|--------|--------|
| RPC `workspace.projects`（插件 `listWorkspaceProjects`） | 返回 `~/Desktop/WorkStation` 一级非隐藏常规目录（17 个，含 5 个无 .git 目录） | 仅返回一级目录下存在 `.git` 的目录（当前 12 个）；返回结构 `{ projects: [{ name, path, mtime }] }` 不变 |
| `GET /api/project`（内置项目列表） | 原样消费（18 个，含 `/`、家目录、`.config/opencode`、`apollo_config`、`chats` 等 6 个无 vcs 项） | 前端 `store.loadProjects` 只保留 `vcs` 为非空字符串的项目（12 个） |
| RPC `projects.list`（最近项目记忆） | 原样消费 | 前端 `store.loadProjects` / `rememberProject` / `forgetProject` 逐目录调用既有 RPC `git.branches` 校验，非 git 目录不进入 `rememberedProjects` |

## 字段校验规则

- 目录判定：项目目录下必须存在 `.git`（普通仓库为目录，worktree 为文件，两种形态都算）。可用 `existsSync(path.join(directory, '.git'))`。
- 插件 `listWorkspaceProjects` 跳过：非目录、隐藏目录（`.` 开头）、`node_modules`、符号链接，以及不存在 `.git` 的目录。
- 内置项目过滤：`typeof project?.vcs === 'string' && project.vcs !== ''` 才保留。
- 最近记忆过滤：`rpc.gitBranches(entry.directory)` 成功才保留；抛错（非 git 目录 / 目录不存在）则排除。
- `ProjectList.vue` 卡片、`filteredCards` 计数与页脚「共 N 个项目」随过滤后列表同步。
- 记忆文件 `amui/projects.json` 本身不做删除；非 git 目录即使曾被记住也不展示。

## 落库期望

本次无落库写入变更：

- `~/.config/opencode/amui/projects.json` 保持原有内容（只读过滤，不删除既有条目）。
- 不写其他文件、不新增配置文件。

## 数据库设计

无数据库变更：不建表、不改表结构、不执行 SQL。

## 验证

- 插件单测 `plugin/test/docs.test.ts`（listWorkspaceProjects 用例）：无 .git 目录过滤、.git 目录与 .git 文件两种形态收录、隐藏与 node_modules 跳过、按修改时间倒序。
- 前端校验脚本 `scripts/verify-project-git-only-sfc.mjs`：10 项断言（插件过滤、测试覆盖、store 过滤口径、组件编译、列表数据来源）。
- 全量 `scripts/verify-*.mjs`：31 个脚本中 29 个通过，`verify-usage-agg.mjs` / `verify-usage-store.mjs` 为既有环境性失败。
- `plugin` 全量 vitest 482 项通过、`tsc --noEmit` 通过、`npm run build` 退出码 0。
- 浏览器实测：`/project` 页 12 张卡片均为 git 项目（5 PASS）；首页项目概览 12 个项目、5 个无 .git 目录已隐藏（1 PASS）。
