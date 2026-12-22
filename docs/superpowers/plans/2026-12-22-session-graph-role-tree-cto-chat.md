# 会话关系图「岗位树形折叠清单 + 异常置顶 + 首席技术官会话按钮」实施计划

> 需求编号：REQ-2026-12-22-SG-04
> 规格编号：SPEC-2026-12-22-SG-04
> 版本：v1.0
> 日期：2026-12-22
> 规格文档：docs/superpowers/specs/2026-12-22-session-graph-role-tree-cto-chat-design.md

## 步骤

1. 改造 `src/utils/sessionGraph.js`
   - 移除 `LANE_ROLE_ORDER`、`formatAxisTime`、`layoutSessionLanes`、`layoutAggregatedLanes`、`LANE_AGGREGATE_THRESHOLD`。
   - 新增 `ROLE_GROUP_ORDER`、`GROUP_VISIBLE_LIMIT`、`formatListTime`、`buildRoleGroups`。
2. 重写 `src/components/session/SessionGraphCanvas.vue`
   - 保留根会话行、完成进度条、空态、根节点点击与文件差异事件。
   - 子会话视图改为异常置顶区 + 岗位树形折叠清单。
   - 默认展开、展开其余、状态筛选置灰、根会话切换重置展开状态。
   - 移除 ResizeObserver、旧泳道与聚合视图代码与样式。
3. 删除 `src/components/session/SessionGraphLaneCard.vue`（不再被任何模块引用）。
4. 改造 `src/components/session/SessionGraphPage.vue`
   - 顶部栏新增「首席技术官会话」按钮，复用 `SessionConversationDrawer` 续聊。
   - 新增 `ctoChatVisible`、`ctoChatSessionId`、`rootDirectory` 与打开函数。
   - 更新图例文案为岗位树形折叠清单口径。
5. 同步校验脚本
   - `scripts/verify-session-graph.mjs`：更新导入与岗位树形分组用例。
   - `scripts/verify-session-graph-sfc.mjs`：更新画布与页面断言，移除泳道卡断言。
6. 验证
   - `node scripts/verify-session-graph.mjs`
   - `node scripts/verify-session-graph-sfc.mjs`
   - `node scripts/verify-session-conversation-sfc.mjs`
   - `npm run build`
   - curl 5173 页面与模块
7. 工作记录与提交
   - 追加 2026-12-22 工作日记与思维片段。
   - 转交 git_admin 提交，提交后询问是否打 tag。
