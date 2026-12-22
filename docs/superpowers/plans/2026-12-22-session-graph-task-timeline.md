# 会话关系图任务级时间线实施计划

对应规格：`docs/superpowers/specs/2026-12-22-session-graph-task-timeline-design.md`（SPEC-2026-12-22-SG-06）

## 改动清单

1. `src/utils/sessionGraph.js`
   - 删除 `buildTimeStations` / `STATION_BUCKET_MS` 旧小时分站实现。
   - 新增 `TIMELINE_PX_PER_HOUR = 120`、`TIMELINE_CARD_WIDTH = 188`、`buildTaskTimeline(children, opts)`。
   - 新增 `taskFailureReason(node)`、`taskResultText(node)`。
   - `nodeOf` 保留子会话 `outcome` 字段供失败原因文案使用。
2. `src/components/session/SessionGraphCanvas.vue`
   - 重写画布为任务级时间线：整点刻度、时间轴、现在标记、上下两层任务节点（`AvatarIcon` 缩小头像）、时间轴圆点与连接线。
   - 下方任务详情卡：全名称、岗位、任务状态与失败原因、执行结果、生成文件（点击打开差异弹窗）、「查看任务会话」按钮。
   - 四态筛选置灰任务节点；`prefers-reduced-motion` 关闭动画。
3. `src/components/session/SessionGraphPage.vue`
   - 顶部注释与图例文案更新为任务级时间线口径。
4. `scripts/verify-session-graph.mjs`、`scripts/verify-session-graph-sfc.mjs`
   - 断言迁移到任务级时间线纯函数与画布契约。

## 验证

- `node scripts/verify-session-graph.mjs`
- `node scripts/verify-session-graph-sfc.mjs`
- `node scripts/verify-session-conversation-sfc.mjs`
- `npm run build`
- 5173 页面与模块连通检查

## 风险与边界

- 会话列表只返回 `outcome`，不含具体错误文本；失败原因先取节点 `error`，否则按 `outcome` 映射可读文案。
- 无后端接口与数据库变更。

## v1.1 追加（2026-12-22）

- `src/utils/sessionGraph.js`：`buildTaskTimeline` 改为按任务数量与任务时间点等距排列（槽位 204px，上下交错），删除小时刻度、现在标记与 `TIMELINE_PX_PER_HOUR`。
- `src/components/session/SessionGraphCanvas.vue`：删除整点刻度、网格线与现在标记，改为每个任务圆点下方展示自身时间标签；时间线高度 238px。
- `scripts/verify-session-graph.mjs`、`scripts/verify-session-graph-sfc.mjs`：断言同步为任务数量驱动宽度与逐任务时间标签。

## v1.2 追加（2026-12-22）

- `SessionGraphCanvas.vue`：恢复 `.sg-axis` 横线样式；新增滚动容器 `scrollerRef`、`scrollToLatest`（挂载/切换会话/任务数变化时滚到最右）与 `scrollToItem`（点击任务滚入可视区）。
- `sessionGraph.js`：`buildTaskTimeline` 增加按本地自然日的动态间距（当天 204、过去同天 132、跨天 +24），输出 `compact` 字段，`trackWidth` 按最右节点计算。
- 两套校验脚本同步新增断言。
