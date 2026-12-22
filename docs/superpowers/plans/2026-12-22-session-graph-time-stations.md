# 会话关系图「横向时间站点 + 下方明细面板」实施计划

> 需求编号：REQ-2026-12-22-SG-05
> 规格编号：SPEC-2026-12-22-SG-05
> 版本：v1.0
> 日期：2026-12-22
> 规格文档：docs/superpowers/specs/2026-12-22-session-graph-time-stations-design.md

## 步骤

1. 改造 `src/utils/sessionGraph.js`
   - 移除 `ROLE_GROUP_ORDER`、`GROUP_VISIBLE_LIMIT`、`buildRoleGroups`。
   - 新增 `MAX_TIME_STATIONS = 8` 与 `buildTimeStations(children, opts)`，保留 `formatListTime`。
2. 重写 `src/components/session/SessionGraphCanvas.vue`
   - 保留根会话行、完成进度条、空态、根节点点击与文件差异事件。
   - 横向时间站点轨道：站点圆点按最需关注状态着色、显示时间与数量、选中态、状态筛选置灰、末端「现在」标记。
   - 下方明细面板：站点标题与范围、上一站/下一站按钮、明细卡片网格（标题 + 岗位/状态/耗时）、点击透传 `open-node`。
   - 选中站点状态维护：根会话切换重置、站点失效回退默认站点。
3. 改造 `src/components/session/SessionGraphPage.vue`
   - 更新图例文案为横向时间站点口径；首席技术官会话按钮保持不变。
4. 同步校验脚本
   - `scripts/verify-session-graph.mjs`：替换岗位树形分组用例为时间站点用例。
   - `scripts/verify-session-graph-sfc.mjs`：替换画布与图例断言。
5. 验证
   - `node scripts/verify-session-graph.mjs`
   - `node scripts/verify-session-graph-sfc.mjs`
   - `node scripts/verify-session-conversation-sfc.mjs`
   - `npm run build`
   - curl 5173 页面与模块
6. 工作记录与提交
   - 追加 2026-12-22 工作日记与思维片段。
   - 转交 git_admin 提交，提交后询问是否打 tag。

## 追加变更（v1.1，2026-12-22）

- `src/utils/sessionGraph.js`：移除 `MAX_TIME_STATIONS` 与按分钟合并逻辑；新增 `STATION_BUCKET_MS = 3600000`，按本地自然小时分桶；范围结束时间跨日带月-日。
- `src/components/session/SessionGraphCanvas.vue`：标题改为「派发时间站点（按小时）」，空态与注释同步。
- `src/components/session/SessionGraphPage.vue`：新增 `TASK_VISIBLE_LIMIT = 10`、`taskExpanded`、`visibleTaskOptions`、`toggleTaskMore`；默认展示 10 条，末尾渲染「点击更多（还有 N 条）」按钮。
- 校验：`verify-session-graph.mjs`、`verify-session-graph-sfc.mjs` 同步并全部通过。
