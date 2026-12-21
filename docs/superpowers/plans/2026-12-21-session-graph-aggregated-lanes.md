# 会话关系图「大数据量聚合泳道总览」实施计划

> 需求编号：REQ-2026-12-21-SG-03
> 规格编号：SPEC-2026-12-21-SG-03
> 版本：v1.0
> 日期：2026-12-21
> covers：按用户选定的方案 A 实现子会话超过 12 个时的岗位聚合泳道总览、时间桶下钻明细、状态筛选联动与原卡片时间轴保留

## 目标

在不改接口、不改数据库的前提下，把子会话超过 12 个的关系图画布从「泳道卡片时间轴」自动切换为「岗位聚合泳道总览 + 点击下钻」；子会话不超过 12 个仍使用原卡片时间轴，保证小数据量下细节可读、大数据量下一屏看清全貌。

## 约束

- 全程简体中文；代码注释用中文；接口文档无变更，不更新 `/Users/lizhengkai/Desktop/HttpFile/`。
- 不改后端接口、插件、路由、数据库；只有 git_admin 可执行 git 写操作。
- 布局与聚合计算全部放在 `src/utils/sessionGraph.js` 纯函数中，Node 校验脚本直接 import。
- 画布 props（`graph` / `statusFilter` / `now`）与 emits（`open-node` / `open-file`）保持不变。
- 动画遵守 `prefers-reduced-motion: reduce`；模板不使用 `v-html`。
- 项目无测试框架，沿用 `scripts/verify-*.mjs` 断言脚本与 `npm run build` 验证。

## Task 1：聚合布局纯函数与断言

1. 在 `scripts/verify-session-graph.mjs` 新增聚合布局用例并引用 `layoutAggregatedLanes`、`LANE_AGGREGATE_THRESHOLD`，先运行确认失败。
2. 在 `src/utils/sessionGraph.js` 导出 `LANE_AGGREGATE_THRESHOLD = 12` 与 `layoutAggregatedLanes(children, opts)`：
   - 复用岗位顺序表 `LANE_ROLE_ORDER`、岗位名与配色回退逻辑。
   - 时间范围计算与 `layoutSessionLanes` 一致（最小跨度 10 分钟）。
   - 默认 10 个时间桶；每岗位每桶统计四态数量与下标列表；明细排序优先级失败→运行中→等待中→已完成。
   - 刻度数量公式 `max(3, min(6, floor(trackWidth / 86) + 1))`，首尾对齐。
   - 窄容器自动收窄岗位列（≤520 用 96px）并保持最小轨道宽度 200px。
3. 运行 `node scripts/verify-session-graph.mjs` 至全部 PASS。

## Task 2：画布聚合视图实现

1. 更新 `scripts/verify-session-graph-sfc.mjs` 的 Canvas 断言：引入聚合布局、阈值判断、聚合分支结构、时间桶按钮、选中明细面板、事件透传与空态分支；先运行确认失败。
2. 修改 `src/components/session/SessionGraphCanvas.vue`：
   - 引入 `layoutAggregatedLanes`、`LANE_AGGREGATE_THRESHOLD`、`formatDuration`。
   - 新增 `isAggregated`、`aggregated`、`selectedCell`、`selectedLane`、`selectedBucket`、`selectedCellData`、`selectedItems` 等状态与计算属性。
   - 新增 `selectCell`、`isSelectedCell`、`barHeight`、`aggCellTitle`、`aggLaneDim`、`isCellDim`、`itemTitle`、`itemMeta` 等函数。
   - 模板顺序调整为：根会话行 → 空态 / 聚合视图 / 原卡片时间轴三选一。
   - 聚合视图：时间刻度轴 + 岗位聚合泳道（按钮网格）+ 堆叠柱 + 右侧明细面板（窄屏排到下方）；保留原卡片时间轴与「现在」时刻线。
   - 样式补齐并能适配 360px 窄屏。
3. 运行 `node scripts/verify-session-graph-sfc.mjs` 至全部 PASS。

## Task 3：页面图例与注释同步

1. 更新 `scripts/verify-session-graph-sfc.mjs` 中 Page 图例断言，补充「子会话超过 12 个时自动聚合为时间柱」提示。
2. 修改 `src/components/session/SessionGraphPage.vue` 文件头注释与图例提示文案；不改筛选逻辑与画布传参。
3. 运行 `node scripts/verify-session-graph-sfc.mjs` 至全部 PASS。

## Task 4：回归验证与收尾

1. 运行：
   - `node scripts/verify-session-graph.mjs`
   - `node scripts/verify-session-graph-sfc.mjs`
   - `node scripts/verify-session-conversation-sfc.mjs`
   - `npm run build`
2. 用 curl 确认 5173 端口 `/session-graph` 与 `SessionGraphCanvas.vue` 返回 200。
3. 追加当天工作日记到 `~/.config/opencode/amui/notes/2026-12-21.md`，并用 `insight.sh` 记录思维片段。
4. 交 git_admin 提交本轮代码与文档；提交后主动询问用户是否按历史规则打 tag。
