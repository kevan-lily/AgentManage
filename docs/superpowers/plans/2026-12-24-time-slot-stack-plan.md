# 任务时间线同分钟多任务共享时间点并纵向叠加（实施计划）

> 需求编号：REQ-2026-12-24-TIMELINE-STACK
> 规格编号：SPEC-2026-12-24-TIMELINE-STACK
> 版本：v1.1
> 日期：2026-12-24

### Task 1: 纯函数按分钟聚簇叠加

- [x] `src/utils/sessionGraph.js`：新增 `minuteKeyOf`、`TIMELINE_DOT_STEP=10`、`TIMELINE_DOT_SPAN=100`；`buildTaskTimeline` 改为按分钟聚簇：同簇共享 `x`，簇内 `side` 偶下奇上、`lane = Math.floor(k/2)+1`、`dotX` 沿轴右移、`isTimeLeader = k===0`；单任务簇保持原上下交替与 lane 1；槽位推进仅在簇间发生。

### Task 2: 组件动态轴基线与高度

- [x] `src/components/session/SessionGraphCanvas.vue`：新增 `maxLaneOn` / `laneExtent` / `axisY` / `timelineBaseHeight`；`cardTop` 与 `stemStyle` 改用动态 `axisY`；`stemStyle` 与 `.sg-dot` 改用 `dotX`；`.sg-dot-time` 加 `v-if="it.isTimeLeader"`；`.sg-axis` 内联 top；`timelineStyle` 输出高度，`stageStyle` 同步。

### Task 3: 校验脚本与验证

- [x] `scripts/verify-session-graph.mjs`：替换原「同一时刻坐标互不相同」用例为同分钟共享 x、lane/side 交错、dotX、时间标签唯一、跨秒合并、跨分钟不合并、簇后槽位、12 个同分钟 lane=6；共 219 PASS / 0 FAIL。
- [x] `scripts/verify-session-graph-sfc.mjs`：追加 v1.10 断言 5 条（共 252 PASS / 0 FAIL）。
- [x] `node scripts/verify-session-graph.mjs`、`node scripts/verify-session-graph-sfc.mjs`、全量 verify 28 个通过（2 个既有环境性失败不变）、`npm run build` 退出码 0。
- [x] CDP 实测 `timeline-verify/cdp-timeline-stack.mjs`（16 PASS / 0 FAIL），截图 v110-timeline-stack-light.png / v110-timeline-stack-dark.png。

### Task 4: 文档与记录

- [x] 设计文档 `docs/superpowers/specs/2026-12-24-time-slot-stack-design.md`、计划文档 `docs/superpowers/plans/2026-12-24-time-slot-stack-plan.md`，并复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] 追加 2026-12-24 工作日记，写入 insight.sh 思维片段。

### Task 5（v1.11 追加）：纵叠后会话气泡不遮挡任务

- [x] `src/utils/sessionGraph.js`：过去天紧凑槽位遇到相邻任一多任务簇时回退为 204px，避免卡片/气泡横向重叠；`compact` 同步为 false。
- [x] `src/components/session/SessionGraphCanvas.vue`：新增 `CARD_GAP` / `BUBBLE_GAP=8` / `BUBBLE_MAX_H=80` / `BUBBLE_SPACE=88`、`hasBubbleItem`、`bubbleLayers`、`sideSpan`；`axisY`、`laneTops`、`cardTop`、`bubbleStyle`、`timelineBaseHeight` 按带气泡层预留空间；`.sg-task-bubble` 最大宽收窄 196px。
- [x] 验证：`verify-session-graph.mjs` 221 PASS / 0 FAIL（新增紧凑槽位回退断言 2 条）；`verify-session-graph-sfc.mjs` 254 PASS / 0 FAIL（更新气泡样式与 axisY/cardTop/timelineBaseHeight 断言，新增 laneTops 与气泡占位断言）；全量 verify 28 通过（2 个既有环境性失败不变）；`npm run build` 退出码 0；CDP `cdp-timeline-bubble.mjs` 23 PASS / 0 FAIL（两层气泡纵叠与紧凑槽位两场景：卡片两两不重叠、气泡两两不重叠、气泡与卡片/标签不重叠、不越界、宽 ≤196px、轴 282/高 550 与层预留一致、点击气泡透传 open-bubble）；截图 v111-bubble-stack-light/dark.png、v111-bubble-compact-light.png。
- [x] 设计文档升级 v1.1 并同步复制到 `project_doc/AgentManangeUI/`。
