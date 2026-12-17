# 首页 Git 提交日志按项目卡片化改造设计

- 日期：2026-12-17
- 范围：纯前端。只改 `src/components/dashboard/GitAdminLog.vue` 与 `scripts/verify-gitadminlog-sfc.mjs`。
- 数据源不变：`getAmuiRpc().gitLogList`（RPC `gitlog.list`），不改插件与接口文档。

## 目标

1. 记录按项目（`entry.directory`）分组，每个项目渲染成一张卡片。
2. 卡片展示：项目名称、当前分支名称、最新 tag、最新提交记录、该项目的记录数。
3. 点击卡片展开该项目的提交历史轨迹（时间线），再次点击收起。

## 数据口径

- 筛选仍为卡头「今日 / 全部」切换（默认今日）：今日传 `{ date: localDateStr(new Date()) }`，全部传 `{}`。
- 分组、汇总均基于当前筛选结果 `entries`（`gitlog.list` 返回，time 倒序），不额外发请求。
- 分组键：`directory` 去掉尾部斜杠后的字符串；空串单独成组。
- 项目名称：`projectName(directory)` 取路径最后一段；空串或空白返回「未指定项目」。
- 项目内记录按 time 降序排列；项目卡片按组内最新 time 降序排列。
- 当前分支名称：该组最新记录（time 最大）的 `branch`，空则展示「—」。
- 最新 tag：按 time 降序找第一条 `tag` 非空的记录，展示其 `tag`；没有则展示「暂无 tag」。
- 最新提交记录：按 time 降序找第一条含 `commits` 的记录，取 `commits[0]`；展示短哈希、提交信息、改动文件数；没有则展示「暂无提交记录」。

## 交互与布局

- 卡头：图标 + 标题「Git 提交日志」+ `git_admin` 标识 + 今日/全部切换 + `N 个项目 · M 条记录` + 刷新按钮。
- 汇总条保留：记录数 / 提交数 / 已推送 / 冲突数（基于当前筛选结果）。
- 项目卡片区：响应式网格（窄屏单列）。卡片内容：
  - 顶部：项目名称（完整路径放 title）、记录数徽章、展开箭头。
  - 摘要区：当前分支、最新 tag、最新提交记录三项。
  - 折叠提示文案「点击卡片查看提交历史轨迹」。
- 点击卡片（含键盘 Enter / 空格）展开该项目的历史轨迹：时间线（左侧时间 HH:mm，全部模式附 MM-DD；竖线 + 节点圆点；右侧信息卡含分支/tag/推送/冲突徽章与 commit 列表）。同一时刻只展开一张卡片，再点已展开的卡片收起。
- 状态齐备：首载 `v-loading="loading && entries.length === 0"`；空态 `el-empty` 文案区分今日与全部；错误态 `el-alert`；刷新防重入锁与筛选切换补拉逻辑保持不变；`defineExpose({ refresh })` 与 `getAmuiRpc().gitLogList` 数据链保持不变。

## 纯函数（普通 `<script>` 块导出，零 import）

保留：`localDateStr`、`shortHash`、`formatHm`、`formatMd`、`fileCount`、`previewFiles`、`filesTitle`。
新增：`projectName`、`normalizeDirectory`、`buildProjectGroups`（返回每组 `directory / name / entries / recordCount / commitCount / pushedCount / conflictCount / currentBranch / latestTag / latestCommit`）。

## 安全与规范

- 所有接口数据经 Vue 插值 `{{ }}` 输出，禁止 `v-html`。
- 无接口变更，不改 `.http` 文档与插件代码。
- 不重启 dev server；组件改动靠 HMR 与校验脚本验证。

## 验证

- `node scripts/verify-gitadminlog-sfc.mjs` 全部断言通过。
- `node scripts/verify-dashboard-sfc.mjs` 保持通过（GitAdminLog 位置与刷新回调契约未动）。
- `npx vite build` 构建成功。
- 插件侧无改动，仍跑 `cd plugin && npx vitest run` 与 `npx tsc --noEmit` 确认未受影响。
