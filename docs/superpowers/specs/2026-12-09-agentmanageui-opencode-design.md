# AgentManangeUI → OpenCode 管理客户端改造设计

日期：2026-12-09（v2，含 builder check 实测修正）
状态：已批准（方向与范围经用户确认，实施方式=子代理驱动）
作者：HighBlock-小叮当（与李正铠共同确认）

## 背景与意图（why）

AgentManangeUI 是早期用 OpenCode 开发的 **OpenClaw 个人 AI 助理框架**的 Web 管理客户端。
纯前端架构（无后端），靠浏览器 File System Access API 直接读写 OpenClaw 安装目录里的文件
（openclaw.json、SOUL.md、MEMORY.md、SKILL.md、sessions.json），另有 WebSocket 客户端连
OpenClaw Gateway（ws://127.0.0.1:18789）取实时统计。项目已停维护。

现在用户的 AI 工作环境已切换到 **OpenCode（client-server 架构的 AI 编码代理）+ OpenChamber
（桌面/Web 管理界面）**。目标：把这个管理界面的业务从 OpenClaw 迁移到 OpenCode，
让它成为 OpenCode 生态的独立管理面板。

用户已明确决定：

1. **集成方式 = 方案 C**：保留独立 Web 应用形态，通过自研 OpenCode 插件接入。
2. **功能范围 = 全部模块都搬**。
3. **旧 OpenClaw 数据不迁移**，新界面从零开始（旧目录数据保留不动）。
4. **Skills 安装来源 = 模板新建 + 本地导入**（git URL 安装不做）。
5. **实施方式 = 子代理驱动**。

## 目标 / 非目标 / 反目标

**目标**

- 保留 Vue3 + Element Plus 界面骨架和全部模块的交互形态
- 数据层全部切换到 OpenCode：内置 HTTP API 优先，插件 RPC 只补真缺口
- 前端可在任意浏览器打开，连接本机 OpenCode 后台服务即用

**非目标**

- 不做 OpenChamber 扩展/面板
- 不迁移旧 OpenClaw 数据（SOUL.md、MEMORY.md、每日笔记、sessions.json 均不迁）
- 不支持多用户或远程部署鉴权体系（只服务本机/可信网络）
- 不改 OpenCode 本身，不向 OpenCode 上游提功能
- Skills 不做 git URL 远程安装

**反目标（做了就算失败）**

- 保留任何 OpenClaw 残留语义（SOUL.md/通道等）出现在 UI 文案里
- 出现第二套后端（独立 Node 服务器）——后端逻辑只允许存在于 OpenCode 插件进程内
- 凭据（providers 的 apiKey）出现在备份文件里（无论用户是否勾选，一律脱敏）

## 本机实测事实（builder check 核实，2026-12-09）

**服务拓扑**：本机无独立 opencode CLI；OpenCode 服务由 OpenChamber 桌面应用启动
（`/Applications/OpenChamber.app/.../serve.mjs`），端口动态（当前 51015），鉴权为 HTTP Basic
（密码来自 OpenChamber 注入的 `OPENCODE_PASSWORD`）。OpenChamber 同时设置
`OPENCODE_CONFIG=~/.config/openchamber/run/instances/<pid>/opencode.managed.json`
（托管实例配置，会被 OpenChamber 重写）。

**服务版本**：2.3.2（`/api/info`）；`/openapi.json` 共 142 条路径。npm 现有两代包：
旧代 `@opencode-ai/sdk|plugin`（1.x），新代 `@opencode/client|plugin|schema`（2.4.6，
存在精确匹配的 2.3.2）。**锁 2.3.2**，契约以本机 `/openapi.json` 为准。

**内置 API 已覆盖（不再需要插件）**：

- `PATCH /api/experimental/config`（配置写入，目标=最高优先级配置文档——本机形态下是
  OpenChamber 托管文件，**故弃用**，见下节裁决）
- `GET /api/experimental/session/stats`（服务端按时间范围聚合用量）
- `GET /api/skill`（技能列表；无安装端点）
- `PUT/DELETE /api/experimental/mcp/{server}` + connect/disconnect（MCP 运行时管理；
  DELETE 仅运行时移除，持久化仍需写配置文件）
- `/api/permission/saved`、`/api/project`、`/api/vcs/*`（git 状态/分支/diff）
- `GET /api/session`（含每会话 cost/tokens）、`GET /api/agent`、`GET /api/model`、
  `GET /api/provider`、`GET /api/config`、`/api/fs/*`、`/api/worktree/*`

**CORS**：服务已实测返回允许 `Authorization` 头的预检响应，浏览器可直连。

## 关键裁决（我的决定，依据实测）

1. **配置写路径 = 插件直写用户级 `~/.config/opencode/opencode.json`**。
   不用内置 PATCH：它写「最高优先级配置文档」，本机形态下即 OpenChamber 托管文件，
   写入可能被 OpenChamber 覆盖。用户级文件是用户权威文件（plugins 数组就在里面），
   OpenCode 对配置文件有文件 watch，写后热加载。
2. **连接层兼容两种形态**：连接页支持 baseUrl + HTTP Basic 用户名密码（OpenChamber 形态，
   凭据存 localStorage），也支持无鉴权直连（独立 `opencode serve` 形态）。去掉
   `opencode service status` 引导文案（本机无 CLI）。
3. **备份凭据永不入备份**：导出时 `providers.*.settings.apiKey` 一律替换为
   `"__REDACTED__"`，导入遇该占位跳过该文件；「往返一致」验收只对非凭据部分成立。
4. **user.md 生效由插件维护**：写 `user.md` 时幂等维护全局配置 `instructions` 数组
   （只增删 `"~/.config/opencode/user.md"` 自身条目，不动用户其他配置）。
5. **用量统计用服务端聚合** `/api/experimental/session/stats`（前端不再自己聚合）。

## 数据布局（用户级）

```
~/.config/opencode/
├── opencode.json(c)      # 主配置（本工具的写入目标）
├── AGENTS.md             # 全局指令（OpenCode 自动发现）
├── user.md               # 用户画像（本插件约定，经 instructions 生效）
├── agent|agents/         # 文件式 agent 定义
├── skills/<name>/SKILL.md
├── commands/
└── amui/                 # 本插件自管理数据
    ├── memory/MEMORY.md  # 长期记忆
    ├── notes/YYYY-MM-DD.md
    ├── projects.json     # 最近项目
    └── known-skills.json # 技能元数据（原 KNOWN_SKILLS）
```

## 插件形态（官方文档核实）

```
plugin/
├── package.json   # exports: { ".": "./src/index.ts", "./rpc": "./src/rpc.ts", "./handlers": "./src/handlers.ts" }
├── src/rpc.ts     # Amui = Rpc.define({ id: "amui", methods, events })
├── src/handlers.ts# createHandlers(deps) —— deps.configHome 注入，测试用临时目录
└── src/index.ts   # Plugin.define({ id: "amui", setup(ctx) { ctx.rpc.register(Amui, createHandlers(...)) } })
```

- 插件直接发布 TS 源码（OpenCode 内置 TS 加载，无构建步骤）；`@opencode/plugin` 锁 2.3.2
- 写入白名单：`~/.config/opencode/` 下 `opencode.json(c)`、`AGENTS.md`、`user.md`、
  `agent|agents/<name>.md`、`skills/<id>/SKILL.md`、`commands/*.md`、`amui/**`，以及
  项目目录下的 `opencode.json`/`.opencode/opencode.json`；越界路径一律拒绝（防路径穿越）
- 前端 `import { Amui } from "../plugin/src/rpc"`，经 `client.rpc(Amui)` 调用

## 模块映射（OpenClaw 语义 → OpenCode 语义）

| 现模块 | OpenCode 语义 | 数据源 | 改造性质 |
|---|---|---|---|
| 仪表盘（统计卡片/快捷操作） | 会话概览 | 内置 session.list | 数据层重写 |
| TokenChart/TokenStats | 用量与成本 | 内置 `/api/experimental/session/stats` | 数据层重写 |
| SystemStatus/AlertsPanel | 服务状态/失败会话 | `/api/info`、session outcome | 数据层重写 |
| SoulEditor | 全局指令（AGENTS.md） | 插件 `identity.*` | 语义改名+数据层 |
| UserEditor | 用户画像（user.md + instructions 维护） | 插件 `identity.*` | 语义改名+数据层 |
| MemoryEditor/DailyNotes/MemorySearch | 记忆库 `amui/` | 插件 `memory.*` `notes.*` | 数据层重写 |
| SkillManager | 技能管理（模板新建+本地导入） | 内置 skill.list + 插件 `skills.*` | 数据层重写 |
| ScriptEditor（占位） | commands 模板管理 | 插件 `commands.*` | 占位→真实现 |
| PermissionEditor（占位） | permissions/policies 编辑 | 插件 `config.read/write` | 占位→真实现 |
| ConfigEditor | opencode.json 可视化编辑 | 内置 config 读 + 插件 `config.read/write` | 数据层重写 |
| ModelEditor/ProviderManager 等（有真实代码） | providers/models | 内置 model/provider.list + 插件 config 写 | **语义重写** |
| AgentEditor/BindingRules | agents 定义 | 内置 agent.list + 插件 `agents.*` | 语义重写 |
| ChannelEditor/ChannelCard（有真实代码） | **MCP 服务器管理** | 内置 experimental/mcp + config 写 | **语义重写** |
| ProjectList/Detail/GitInfoPanel | 项目=目录 | 内置 `/api/project`、`/api/vcs/*`、session location | 数据层重写 |
| GitCommitTree | 砍掉，改为项目会话时间线 | 内置 session.list | 删除替换 |
| ImportExport | 配置备份（凭据永不导出） | 插件 `backup.*` | 数据层重写 |

路由实为 18 条；其中 2 条占位（脚本、权限）转真实现，1 条（GitCommitTree 区块）删除替换。

## 已定决策汇总

1. 方案 C：独立 Vue 应用 + OpenCode 插件后端（用户）
2. 全模块搬迁（用户）
3. 旧数据不迁移（用户）
4. Skills 来源=模板新建+本地导入（用户）
5. 实施方式=子代理驱动（用户）
6. 配置写路径=插件直写用户级文件；弃用 experimental PATCH（我的裁决，依据实测）
7. 备份凭据永不入备份（我的裁决，消解设计矛盾）
8. user.md 生效=插件幂等维护 instructions 数组（我的裁决）
9. 版本锁 2.3.2，契约=本机 /openapi.json（我的裁决）
10. 连接层兼容 Basic 与直连两种形态（我的裁决，依据实测）
11. 删除 `openclaw.js`、`tokenStats.js`、`gateway.js`，重写为 `opencode.js`、`usage.js`、`connection.js`
12. UI 文案全量去 OpenClaw 化

## 留给 builder 的决定

- Element Plus 连接设置页交互细节、dev 代理或浏览器直连（CORS 已通，两者皆可）
- zip 实现（`adm-zip` 或手写 store-only zip）
- 组件内部 props/emit 保持不变时的具体替换手法
- RPC 错误码命名细节（`rpc.` 前缀保留给 OpenCode）

## 风险与边界

- OpenChamber 形态下服务重启会换端口 → 连接页保存历史地址列表，一键重选
- experimental 端点（session/stats、mcp）可能随版本变化 → 封装在 store 层，契约锁 2.3.2
- `~/.config/opencode` 不存在（首次使用）→ 目录缺失视为空数据而非报错，写时自动创建
- OpenCode 服务未运行 → 全局连接状态条 + OpenChamber 启动引导

## 验收口径

1. `npm run dev` 起前端；OpenChamber（或独立 serve）在跑；插件已加载（`/openapi.json` 可达、log 无插件报错）
2. 连接页填 Basic 凭据后状态条显示「已连接」
3. 仪表盘列出真实会话；Token 图表显示真实用量（服务端聚合数据）
4. 配置页读出真实用户级 opencode.json（含注释不报错），保存后热加载生效
5. Skills 页列出全局技能；模板新建与本地导入各安装一个 SKILL.md 成功
6. AGENTS.md 编辑保存后新会话生效；user.md 保存后全局配置 instructions 含该条目
7. 备份导出 zip 无明文 apiKey；非凭据部分导入往返一致
8. 全仓库 grep `openclaw|OpenClaw|SOUL\.md|MEMORY\.md` 仅命中本文件与计划文件
