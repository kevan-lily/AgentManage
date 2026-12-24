> 需求编号：REQ-2026-12-23-SG-09
> 规格编号：SPEC-2026-12-23-SG-09
> 版本：v1.0
> 日期：2026-12-23
> covers：会话关系图页顶部「任务说明」改为取当前查看任务（根会话）首条用户消息里的任务描述，移除 taskboard.list 任务卡 description 读取

# 会话关系图页任务说明数据源改造（页面级任务说明）

## 背景与目标

会话关系图页顶部「任务说明」原先取任务卡（任务板里的一张卡）的 `description`。任务卡描述的是整张卡，且可被后续编辑、一张卡可发起多个会话，不能代表当前查看的这个任务实际执行说明。用户确认口径为「页面级任务」：任务说明应取当前查看会话（根会话）首条用户消息里的任务描述。本规格替代 SG-08（`2026-12-23-session-graph-topbar-task-brief-design.md`）中第 4 节任务说明的数据来源部分，顶部展示位置与样式不变。

## 口径与提取规则

- 数据源：当前查看的 `sessionId` 对应的根会话首条用户消息，走既有只读接口 `message.list({ sessionID: sid, limit: 1, order: 'asc' })`。任务卡发起会话时，发给首席技术官的首条用户消息是任务单 Markdown（包含 `# 任务单：标题`、队员、执行方式、`## 任务描述`、`## 执行建议`）。
- 正文读取：兼容新接口消息的扁平 `text` 字段，也兼容旧形态 `content[]` 中 `type === 'text'` 的段拼接；仅取 `type`（或 `role`）为 `user` 且正文非空的消息。
- 任务描述段提取：在正文中查找 Markdown 任务描述标题（`## 任务描述`，容忍 1~6 个 `#` 与标题前后空白），取到下一个 Markdown 标题或文末之间的内容，去掉首尾空白；支持 CRLF 换行。
- 回退规则：正文没有任务描述标题、或该段为空时，回退整条首条用户消息正文；无用户消息、正文空白或入参非法时返回空串。
- 展示规则：有任务说明时顶部展示正文，悬浮提示显示完整文本；取不到时显示「暂无任务说明」，悬浮提示「当前会话暂无任务说明」。
- 刷新规则：首条用户消息创建后不再变化，取到后按会话 id 缓存，不参与每 5 秒轮询；尚未取到（含新会话刚创建）时每轮轮询继续尝试；请求失败保留旧值不阻塞关系图；切换会话或离开页面时清空缓存。
- 移除内容：删除页面里的 `taskboard.list` 拉取、任务卡列表状态、任务卡匹配计算及相关常量；任务栏其他模块不受影响。

## 接口规格

- 新增使用：`GET /api/session/{sessionID}/message?limit=1&order=asc`（前端 `client.message.list({ sessionID, limit: '1', order: 'asc' })`）。
  - 请求参数：`sessionID` 当前会话 id；`limit` 固定 `'1'`；`order` 固定 `'asc'`。
  - 响应：`{ data: Array<{ id, type, time, text? , content? }> }` 或数组，取首条匹配的用户消息。
- 移除使用：页面不再调用 `amui` RPC `taskboard.list`，也不再引入 `getAmuiRpc`。
- 不新增或修改后端接口。

## 字段校验规则

- 响应包装兼容 `{ data: [...] }` 与直接数组，两者都非法时视为空数组。
- 消息项非对象跳过；`type`（或 `role`）非 `user` 跳过；正文取 `text` 字段去空白，若为空再拼接 `content[]` 中 `type === 'text'` 的 `text` 段。
- 正文为空白、无用户消息、响应失败或入参非法时任务说明为空串，显示占位文案。
- 任务描述标题必须整行匹配（`^\s{0,3}#{1,6}\s*任务描述\s*$`）；段落结束于下一个 `^\s{0,3}#{1,6}\s+\S` 标题行。
- 缓存键为会话 id；`taskBriefSessionId` 与当前 `sessionId` 相等且已有正文时才跳过重复拉取。
- 切换会话后清空 `taskBrief` 与 `taskBriefSessionId`，防止上一会话的任务说明串台。

## 落库期望

本改动只读消息并展示，不调用 `taskboard.save`、`taskboard.remove` 等写接口，不修改任务板文件、会话数据或任何落盘内容。

## 数据库设计

无数据库表结构变更、无 SQL、无数据库操作。任务说明解析为前端内存纯函数计算。

## 验证

- `src/utils/sessionGraph.js` 新增导出 `taskSheetDescriptionOf`、`taskBriefOfRows`，`messageTextOf` 兼容 `text` 与 `content[]`。
- `scripts/verify-session-graph.mjs`：覆盖任务描述段提取、CRLF、空段回退、首条 user 消息选择、扁平 `text` 兼容、非法入参兜底。
- `scripts/verify-session-graph-sfc.mjs`：覆盖 `message.list` 首条拉取、缓存与重置、占位文案、移除 `taskboard.list` 与任务卡匹配逻辑的断言。
- `npm run build` 通过。
