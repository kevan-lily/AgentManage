# 首页第三轮优化设计（2026-12-17）

## 背景

用户确认两条口径后追加本轮需求：

1. 首页槽位互换：DDL 审计列表与快捷操作互换位置，DDL 审计只占半边（右栏）大小。
2. git_admin 的每次提交记录（commit 内容、tag 标识、推送分支、是否有合并冲突）落成日志；首页在员工事项下方新增模块展示这些日志，默认展示当天数据，UI 需要精细设计（不做简单列表）。

## 需求 1：首页布局（已确认槽位互换）

新布局从上到下：

```text
insight-row     思维片段（整行）
briefing-row    员工事项（整行）
gitlog-row      Git 提交日志（新增，整行，位于员工事项下方）
workbench-row   工作文档（左） | side-col：项目概览 → 任务时间线 → DDL 审计（右）
quick-row       快捷操作（整行，原 DDL 审计位置）
```

具体：

- `Dashboard.vue`：`DdlAuditCard` 从底部整行移进 `side-col`，位于 `TaskTimeline` 之后；`QuickActions` 从 `side-col` 移到底部整行（原 `ddl-row` 位置，类名同步 `quick-row`）。
- 新增 `GitAdminLog` 放在 `briefing-row` 与 `workbench-row` 之间（新增 `gitlog-row`）。
- `GitAdminLog` 参与 30 秒统一刷新（`refreshAllComponents` 调 `gitLogRef.value?.refresh()`）。

## 需求 2：git_admin 提交日志

### 数据流

```mermaid
flowchart LR
    A["git_admin 提交/打tag/推送/处理冲突"] --> B["gitlog.sh 脚本"]
    B --> C["插件 RPC gitlog.record"]
    C --> D["~/.config/opencode/amui/gitlog/gitlog.json 原子写"]
    E["首页 GitAdminLog 模块"] --> F["插件 RPC gitlog.list"]
    F --> D
    F --> E
```

### 存储与 RPC

- 新增 `plugin/src/services/gitlog.ts`，落盘 `~/.config/opencode/amui/gitlog/gitlog.json`，沿用 DDL 审计纪律：严格解析、损坏留 .bak、原子写、FIFO 上限 1000 条。
- 文件结构 `{ version: 1, entries: GitLogEntry[] }`。
- `GitLogEntry` 字段：`id / time / agent / directory / commits[{hash,message,files}] / tag / branch / pushed / pushBranch / conflict / conflictNote`（无值字段为空串或 false，字段始终存在）。
- RPC `gitlog.record`：入参 `{ commits?, tag?, branch?, pushed?, pushBranch?, conflict?, conflictNote?, directory?, agent?, time? }`，出参 `{ ok, entry }`。
- RPC `gitlog.list`：入参 `{ date?（YYYY-MM-DD，按本机时区当天过滤）, limit?（默认 100，上限 500） }`，出参 `{ version, entries }`（time 降序）。
- `src/api/client.js` 门面增加 `gitLogList`、`gitLogRecord`。
- 插件测试新增 `plugin/test/gitlog.test.ts`，跑 vitest + tsc --noEmit。

### git_admin 记录方式

- 新增 `~/.config/opencode/amui/gitlog.sh`（仿 `insight.sh`：自动发现 serve.mjs 端口与 OPENCODE_PASSWORD，POST `/api/rpc/amui/gitlog.record`，`location` 头取 `GITLOG_DIR` 或 `$PWD`，第一参数为 JSON 入参）。
- 更新 `~/.config/opencode/agents/git_admin.md` 工作规则：每次 commit/打 tag/推送/合并冲突处理后运行 gitlog.sh 记录；记录失败不阻塞主流程，在回执中如实说明。
- 接口调试文档更新 `/Users/lizhengkai/Desktop/HttpFile/amui-insight-graph.http`，补 `gitlog.list` 与 `gitlog.record` 两节。

### 首页模块 UI（GitAdminLog.vue，非简单列表）

- 卡片风格与 dashboard 其他卡片一致（白底圆角边框）。
- 卡头：图标 + 标题「Git 提交日志」+ `git_admin` 标识 + 「今日 / 全部」切换（默认今日）+ 条数 + 刷新按钮。
- 汇总条：当前筛选下的记录数 / 提交数 / 已推送数 / 冲突数 四个小统计。
- 记录区做成时间线卡片：
  - 左侧时间列（HH:mm，全部模式下附日期），时间轴竖线与圆点。
  - 右侧信息卡：分支 chip、tag 徽章（有才显示）、推送徽章（已推送到目标分支 / 未推送）、冲突徽章与说明（有才显示）+ 每条 commit 行（短哈希 + 完整信息 + 提交信息 + 改动文件数/文件清单）。
- 状态齐全：加载（首载 v-loading）、空态（el-empty「今日暂无 git_admin 提交记录」）、错误（el-alert）。
- 纯函数放普通 script 块导出（如本地日期格式化、短哈希），供校验脚本 import。
- 新增 `scripts/verify-gitadminlog-sfc.mjs` 校验；同步更新 `verify-dashboard-sfc.mjs`（布局断言、taskFiles）与 `verify-ddlaudit-sfc.mjs`（DDL 审计新位置断言）。

## 改动文件

- 插件：`plugin/src/services/gitlog.ts`、`plugin/src/rpc.ts`、`plugin/src/handlers.ts`、`plugin/test/gitlog.test.ts`
- 用户配置：`~/.config/opencode/amui/gitlog.sh`、`~/.config/opencode/agents/git_admin.md`
- 接口文档：`/Users/lizhengkai/Desktop/HttpFile/amui-insight-graph.http`
- 前端：`src/api/client.js`、`src/components/dashboard/GitAdminLog.vue`、`src/components/dashboard/Dashboard.vue`
- 校验：`scripts/verify-gitadminlog-sfc.mjs`、`scripts/verify-dashboard-sfc.mjs`、`scripts/verify-ddlaudit-sfc.mjs`

## 验证要求

- 插件：`cd plugin && npx vitest run` 全过、`npx tsc --noEmit` 零错误。
- 前端：verify-gitadminlog-sfc / verify-dashboard-sfc / verify-ddlaudit-sfc / verify-agentmatters-sfc 均通过、`vite build` 成功。
- 提交：只提交本轮指定文件，本地提交不推送；git_admin 提交后尝试用 gitlog.sh 记录本次提交（若插件未热加载导致 RPC 暂不可用则如实说明）。

## 遗留与可选

- 插件代码热加载不确定：新 RPC 可能需要 OpenChamber/OpenCode 服务重启后生效。
- 记录动作依赖 git_admin 按规则调用脚本（显式记录，避免从命令输出猜测冲突/推送字段）。
