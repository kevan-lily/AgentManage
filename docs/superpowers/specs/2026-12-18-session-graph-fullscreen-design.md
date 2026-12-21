# 会话全屏关系流程图页（子会话可视化）设计文档

> 需求编号：REQ-2026-12-18-SG-01
> 规格编号：SPEC-2026-12-18-SG-01
> 版本：v1.1
> 日期：2026-12-18
> covers：会话抽屉「全屏」按钮跳转独立关系图页面（路由 /session-graph）；首席技术官会话与其子会话（parentID 关联）的关系流程可视化；子会话状态动态标识、实时任务流转特效、生成文件标识与差异弹窗、子会话详情弹窗、按岗位区分的专属动效

## 背景与现状

用户提出：会话抽屉右上角「全屏」按钮目前只把抽屉宽度从 76% 切成 100%。用户希望点击全屏跳转到一个新页面，用关系流程图展示首席技术官会话分发出去的各个子会话（哪些任务给了哪些岗位的 agent）、每个子会话的任务进度，点击子会话弹窗查看该子会话的情况，流程图上要有实时任务流转特效、生成文件标识（可点击查看）和完成/失败/等待等动态标识，每个不同岗位的 agent 要有独立的特色效果。

只读实测已确认的数据事实（本机 OpenCode 服务 127.0.0.1:52898）：

- 会话抽屉全屏按钮位于 `src/components/workbench/SessionConversationDrawer.vue` 第 75 行，`toggleFullscreen()` 只切换 `fullscreen` 布尔值，`drawerSize` 在 76% 与 100% 间切换。
- 子会话与父会话用 `parentID` 关联。`GET /api/session?parentID=<父会话id>&limit=50`（SDK `client.session.list({ parentID })`）实测返回该父会话的全部子会话，示例父会话 `ses_d77dad…` 下返回 5 条：frontend_dev 3 条、penetration_test 2 条。
- 子会话 `SessionInfo` 字段：`id、parentID、title、agent、model、time{created,updated,busy,idle}、outcome（succeeded / failed / interrupted）、location、tokens、cost`。
- `client.session.active()` 实测返回运行中映射 `{ [sessionID]: { type: 'running' } }`（SDK 返回可能带 `.data` 包装，项目 `usage.js` 已记录两形状兼容口径）。
- `client.session.diff({ sessionID })` 实测返回文件变更列表 `[{ file, patch, additions, deletions, status }]`，某 frontend_dev 子会话实测返回 `scripts/verify-agentmatters-sfc.mjs` 等 2 个文件，`status` 取值 added / modified / deleted。
- `client.message.list({ sessionID, limit, order })` 返回 `{ data: 消息数组, cursor }`；消息对象含 `type（user/assistant）、agent、content[]`，项目已有 `extractMessages → buildMessageFlow → SessionMessageFlow` 共享渲染链。
- 岗位与配色素材：`src/constants/agentRoles.js` 的 `AGENT_ROLES` 含 11 个岗位（key：pm / frontend / backend / tester / dba / security / docs / ops / git_admin / cto / architect，各带 name / icon / color）。实际 agent id 与 role key 的映射：lizhengkai_skill→cto、frontend_dev→frontend、backend_dev→backend、penetration_test→tester、db_admin→dba、git_admin→git_admin、skill_creator→architect。`AvatarIcon.vue` 按 roleKey 渲染岗位头像并支持 `working` 动效。
- 项目路由为 `src/router/index.js`（vue-router createWebHistory），`src/App.vue` 用 `pageConfigs` 给页头标题与图标、用 `navSections` 侧边栏高亮。

## 用户已确认的决策（2026-12-18）

- 可行性成立，只改前端，不动后端、插件与数据库。
- 全屏按钮直接替换为跳转新路由页面 `/session-graph?sessionId=xxx`，去掉抽屉内 76% ↔ 100% 宽度切换。
- 关系图用自绘 SVG 加 CSS 动效实现，不用 Mermaid 静态图。
- 实时刷新用 5 秒轮询，不用 `/api/event` 事件流。
- 点击生成文件标识弹窗展示该文件的统一差异补丁（unified diff），不做 VSCode 跳转。
- 非首席技术官会话或无子会话时页面正常展示根节点并给出「暂无子会话」空态提示。

## 目标

- 会话抽屉点「全屏」跳转 `/session-graph`，页面左上角可返回。
- 页面以关系流程图展示当前会话（根节点）与 `parentID` 指向它的全部子会话（子节点）。
- 每个子节点展示岗位头像与岗位名、子会话标题、状态（运行中 / 已完成 / 失败 / 等待中）动态标识、耗时、生成文件标识。
- 点击子节点弹窗查看子会话详情：基本信息、文件清单、只读消息流（复用共享消息流组件，可切换隐藏思考与工具）。
- 点击文件标识弹窗查看该文件的差异补丁（新增行绿、删除行红、hunk 蓝）。
- 运行中的子会话连线有流动光点；运行中节点有呼吸光环与头像工作动效；四种状态各有独立标识。
- 不同岗位有各自的专属装饰动效与主色（首席技术官、前端、后端、测试、DBA、Git 管理员、架构师、通用）。
- 全流程遵守 `prefers-reduced-motion`（减少动态效果偏好）时关闭动画。

## 非目标

- 不改插件 RPC、不改 OpenCode 服务端、不改任务卡（taskboard）数据结构。
- 不做子会话的续聊、发送消息、选项点选（弹窗只读）。
- 不做多层级（孙会话）递归展示：只展示 `parentID` 直接指向当前会话的子会话。
- 不做事件流实时推送、不做手动布局拖拽、不做区间筛选。
- 不改抽屉内消息流、文档清单、上下文条、任务卡小眼睛等既有功能。

## 页面结构与 UI 设计

路由：`/session-graph`，name `SessionGraph`，懒加载 `src/components/session/SessionGraphPage.vue`；query 参数 `sessionId`（必填）。

```mermaid
flowchart LR
  subgraph Page[会话关系图页 /session-graph]
    Top[顶部栏：返回 · 标题 · 根会话信息 · 状态统计 · 刷新状态 · 手动刷新]
    subgraph Canvas[关系流程画布（点阵背景）]
      Root[根节点：首席技术官会话卡片]
      N1[子节点：前端工程师 · 运行中 · 文件 chips]
      N2[子节点：测试工程师 · 失败 · 文件 chips]
      N3[子节点：Git 管理员 · 等待中]
      N4[子节点：后端工程师 · 已完成 · 文件 chips]
      Root -->|蓝色流动光点| N1
      Root -.红色虚线.-> N2
      Root -.灰色虚线.-> N3
      Root ---|绿色实线| N4
    end
  end
  N1 -.点击.-> SD[子会话详情弹窗：信息 + 文件 + 只读消息流]
  SD -.点击文件.-> FD[文件差异弹窗：unified diff 着色]
```

顶部栏从左到右：

- 「← 返回」按钮（`router.back()`），页面标题「会话关系图」，根会话岗位名与标题、目录末段名（从 `session.get` 取 `location.directory` 末段）。
- 状态统计徽章组：子会话总数、运行中（蓝色脉动点）、已完成（绿色）、失败（红色）、等待中（灰色）。
- 刷新状态文字：`每 5 秒自动刷新`，最近一次刷新时间 `HH:mm:ss`；手动「刷新」按钮（loading 态）。

关系流画布：

- 画布背景为浅色点阵（`radial-gradient` 点阵），外框圆角细边框，宽度随内容，超出页面宽度横向滚动，纵向长度随子会话数量增长。
- 左侧（根会话）单张根节点大卡片（宽 320px、高 132px），垂直居中于子节点列；右侧子节点列（宽 340px、高 104px），按创建时间升序自上而下排列，行间距 18px。根节点右缘中点与每个子节点左缘中点以三次贝塞尔曲线连接（中间控制点取水平距离中值），连线画在底层 SVG，节点卡片用绝对定位 HTML 图层浮在上层。
- 子节点较多时画布自然变高，页面整页滚动，不压缩节点。
- 子会话数为 0 时画布只画根节点，旁边显示提示卡「当前会话暂未派发子会话，首席技术官派发任务后这里会实时出现子节点」。
- 缺少 `sessionId`：显示空态「缺少会话标识，请从会话抽屉点击全屏进入」+ 返回按钮。
- 首屏加载失败：显示错误态（错误信息 + 重试按钮）；轮询失败：保留旧图，顶部刷新状态改显「刷新失败，将自动重试」不清空画布。

节点卡片：

- 左列：`AvatarIcon`（根 56px、子 34px；`role-key` 由 `roleKeyOfAgent(agent)` 映射，`agent-name` 传 agent id 命中皇冠；运行中传 `working=true`）叠加岗位专属装饰 `AgentRoleFx`。
- 中列：标题（单行省略，title 提示全文）；下一行岗位名标签（如「前端工程师」）+ 状态徽章；再下一行耗时（如「3 分 20 秒」）与创建时间。
- 底部：生成文件 chips 一行（最多展示 4 个，超出显示「+N」）；每个 chip 带状态色点（新增绿 / 修改蓝 / 删除红）与文件名末段；`@click.stop` 打开文件差异弹窗，不触发节点弹窗。无文件不显示该行。
- 整张节点卡片可点击（role="button"、tabindex="0"、Enter/Space 触发）打开子会话详情弹窗。根节点点击不弹窗（仅视觉展示）。
- 卡片主色取岗位色（CSS 变量 `--role-color`）：左侧 4px 竖条、头像外圈、标题下细边使用岗位色。

状态动态标识表：

| 状态 | 判定值 | 徽章 | 节点动效 | 连线样式 |
|---|---|---|---|---|
| 运行中 | running | 蓝色脉动圆点 + 「运行中」 | 节点边框流动高亮扫光 + 头像 working 弹跳 + 进程条缓慢推进 | 蓝色实线，两枚流动光点沿路径错峰循环（1.8 秒一圈） |
| 已完成 | completed | 绿色对勾 + 「已完成」 | 静态绿色描边 | 绿色实线 |
| 失败 | failed | 红色叉 + 「失败」 | 红色描边 + 入场时抖动一次 | 红色虚线（6 4） |
| 等待中 | waiting | 灰色时钟 + 「等待中」 | 灰色虚线描边 + 缓呼吸 | 灰色虚线（3 3） |

岗位专属动效表（`AgentRoleFx`，8 类）：

| 岗位（roleKey） | agent id 示例 | 主色 | 专属动效 |
|---|---|---|---|
| 首席技术官（cto） | lizhengkai_skill | #B8860B | 金色双光环旋转（虚线圆 + 反向内圆） |
| 前端工程师（frontend） | frontend_dev | #409EFF | 两条蓝色波浪线水平流动 |
| 后端工程师（backend） | backend_dev | #67C23A | 三根绿色数据柱高低脉冲 |
| 测试工程师（tester） | penetration_test | #F56C6C | 红色雷达扫描扇形旋转 |
| DBA（dba） | db_admin | #909399 | 三叠数据圆盘 + 高光上下流动 |
| Git 管理员（git_admin） | git_admin | #EB2F96 | 粉色分支折线虚线流动 |
| 架构师（architect） | skill_creator | #8B5CF6 | 紫色轨道椭圆旋转 + 星点 |
| 通用（generic） | general、explore、未知 | #13C2C2 | 青色柔光点呼吸 |

- 装饰动效在运行中节点加强（`active` 时透明度 0.95、速度不变），非运行节点保持低透明度点缀（0.55）。
- 所有持续动画在 `@media (prefers-reduced-motion: reduce)` 下停止（animation: none）。

弹窗：

- 子会话详情弹窗 `SubSessionDialog`（el-dialog，宽 860px，append-to-body）：头部岗位头像 + 标题 + 岗位名 + 状态徽章；元信息行（创建时间、耗时、最近活动时间、sessionID）；生成文件清单 chips（点击打开内部 FileDiffDialog）；「隐藏思考与工具」开关（默认开）；只读消息流滚动区（高度 46vh，内部滚动）；底部「刷新消息」按钮。打开时拉取最近 50 条消息（`limit: '50', order: 'desc'`），按 `time.created` 升序排序后走 `extractMessages → buildMessageFlow → SessionMessageFlow`（`:can-pick="false"`、`:show-choices="false"`）。加载中 loading、失败显示错误与重试、无消息显示「暂无消息」。
- 文件差异弹窗 `FileDiffDialog`（el-dialog，宽 900px，append-to-body）：头部文件路径 + 状态标签（新增 / 修改 / 删除）+ 增删行统计（+N / -M）；主体逐行渲染解析后的补丁（新增行淡绿底、删除行淡红底、hunk 头淡蓝底与等宽字、文件头灰字、上下文白底）；补丁为空显示「无补丁内容」；超过 600 行截断并提示「补丁过长，仅展示前 600 行」。

## 接口规格

本任务无后端接口新增或变更，只读调用 OpenCode 内置接口（前端经 `getOpencodeClient()`）：

1. `client.session.get({ sessionID })` → `SessionInfo`：根会话信息（标题、agent、time、location.directory、outcome）。
2. `client.session.list({ parentID: sessionId, limit: 100 })` → `{ data: SessionInfo[], cursor? }`：当前会话的直接子会话列表。`parentID` 为必传字符串；`limit` 固定 100。
3. `client.session.active()` → `{ data: { [sessionID]: { type: 'running' } } }` 或顶层即该映射（两种形状兼容：`r?.data ?? r ?? {}`）。
4. `client.session.diff({ sessionID })` → `FileDiffInfo[]`（兼容 `{ data: [...] }` 包装形状）。每个子会话在首屏、更新时间变化或上次拉取失败时请求一次；同一子会话的 `time.updated` 未变化且已有缓存时不重复请求。
5. `client.message.list({ sessionID, limit: '50', order: 'desc' })` → `{ data: 消息[], cursor }`：子会话详情弹窗消息流；仅在弹窗打开或点刷新时请求。

前端路由（内部跳转）：

- 抽屉全屏按钮：`router.push({ path: '/session-graph', query: { sessionId: props.sessionId } })`；`sessionId` 为空时不跳转（首行守卫）。
- 页面返回按钮：`router.back()`。

接口文档 `.http` 更新：本任务无后端接口新增与变更，不更新 `/Users/lizhengkai/Desktop/HttpFile/` 下的接口文件。

## 字段校验规则

状态判定纯函数 `sessionStatusOf(session, activeMap)`（`src/utils/sessionGraph.js`）：

1. `session` 不是对象或 `session.id` 不是非空字符串 → `waiting`。
2. `activeMap?.[session.id]?.type === 'running'` → `running`（`activeMap` 非对象时按 `{}` 处理）。
3. `outcome === 'failed' || outcome === 'interrupted'` → `failed`。
4. `outcome === 'succeeded'` → `completed`。
5. `time.idle` 为有限数且（`time.busy` 非有限数，或 `idle >= busy`）→ `completed`。
6. `time.busy` 为有限数且（`time.idle` 非有限数，或 `busy > idle`）→ `running`。
7. 其它（含 `outcome` 缺失、时间缺失）→ `waiting`。

字段归一与容错：

- 子会话排序 `buildSessionGraph`：`time.created` 为有限数的按升序在前，缺失或非法值的排最后；`created` 相同按 `id` 字符串升序；不修改入参数组。
- `time.created` 非法 → 耗时返回 `null`，界面显示「—」。
- 耗时 `durationOf(session, now)`：起点取有限 `time.created`；运行中终点取 `now`；否则依次取有限的 `time.idle`、`time.updated`、`now`；终点小于起点返回 `null`。`formatDuration(ms)`：非有限或负数返回空串；`< 1000` 返回「不足 1 秒」；`< 60 秒` 返回「N 秒」；`< 1 小时` 返回「M 分 S 秒」（S 为 0 时省略秒）；否则「H 小时 M 分」。
- 子会话标题缺失或空串显示「未命名任务」；agent 缺失显示「未知岗位」。
- `normalizeFiles(diffRes)`：接受数组或 `{ data: [...] }`；非数组返回空数组；过滤掉 `file` 不是非空字符串的条目；`additions` / `deletions` 非有限数按 0；`status` 不在 `added / modified / deleted` 按 `modified`；`patch` 非字符串按空串。
- `parseDiffPatch(patch, maxLines = 600)`：`patch` 非字符串或空串返回 `{ lines: [], truncated: false, additions: 0, deletions: 0 }`；按 `\n` 切行；`@@` 开头为 `hunk`；`+++` / `---` / `diff --git` / `index ` 开头为 `meta`；`+` 开头为 `add` 并计 additions；`-` 开头为 `del` 并计 deletions；其余 `ctx`；行数超过 `maxLines` 时只保留前 `maxLines` 行且 `truncated: true`（统计只算保留行）。
- `roleKeyOfAgent(agentId)`：非字符串或空串返回空串；命中映射表（lizhengkai_skill→cto、frontend_dev→frontend、backend_dev→backend、penetration_test→tester、db_admin→dba、git_admin→git_admin、skill_creator→architect）返回对应 key；未命中返回空串。
- `roleFxOfAgent(agentId)`：`roleKeyOfAgent` 命中返回该 key；否则返回 `generic`。
- `roleLabelOfAgent(agentId)`：命中映射返回中文岗位名（首席技术官 / 前端工程师 / 后端工程师 / 测试工程师 / DBA / Git 管理员 / 架构师）；未命中返回「通用代理」。
- `layoutSessionGraph(childCount, opts)`：`childCount` 非有限负数按 0；返回 `{ canvasWidth, canvasHeight, root: {x,y,w,h}, children: [{x,y,w,h}], edges: [{ index, d }] }`；节点尺寸常量：根 320×132、子 340×104、列间距 120、行间距 18、内边距 24；根节点垂直居中；`edges.length === children.length`；每条边为三次贝塞尔 `M … C …`。
- 轮询与并发：请求序号守卫，晚到的旧响应丢弃；`document.hidden` 为真时跳过该轮轮询；路由离开或组件卸载清除定时器。

## 落库期望与数据库设计

无数据库设计与落库变更。本任务不写任何文件、不改任务卡 JSON、不改插件存储，页面数据全部来自上述只读接口，文件差异缓存只保存在页面内存（刷新页面即丢弃）。

## 改动文件

新建：

- `src/utils/sessionGraph.js`：状态判定、字段归一、耗时格式化、图谱构建与文件挂载、补丁解析、布局计算、岗位映射纯函数。
- `src/components/session/AgentRoleFx.vue`：岗位专属装饰动效组件。
- `src/components/session/SessionGraphNode.vue`：节点卡片组件。
- `src/components/session/SessionGraphCanvas.vue`：连线画布组件（SVG 连线 + 节点定位）。
- `src/components/session/FileDiffDialog.vue`：文件差异弹窗。
- `src/components/session/SubSessionDialog.vue`：子会话详情弹窗。
- `src/components/session/SessionGraphPage.vue`：关系图页面（数据拉取、5 秒轮询、弹窗调度）。
- `scripts/verify-session-graph.mjs`：纯函数断言脚本。
- `scripts/verify-session-graph-sfc.mjs`：组件与路由契约校验脚本。

修改：

- `src/router/index.js`：新增 `/session-graph` 路由。
- `src/App.vue`：`pageConfigs` 增加 `session-graph`（标题「会话关系图」，图标 `Connection`）；`menuActive` 将 `session-graph` 归一为 `workbench`。
- `src/components/workbench/SessionConversationDrawer.vue`：全屏按钮改为跳转 `/session-graph?sessionId=…`；移除 `fullscreen` 与 `toggleFullscreen`，抽屉宽度固定 76%。
- `scripts/verify-session-conversation-sfc.mjs`：契约 20 断言改为「全屏按钮跳转关系图路由」。

## 验证与验收

- `node scripts/verify-session-graph.mjs` 全 PASS：状态四态与优先级（activeMap 优先、outcome 优先于时间）、created 缺失过滤、耗时与格式化边界、文件归一、补丁解析（+/-/@@/meta/截断/空）、图谱排序与统计、不修改入参、布局坐标与边数、岗位映射 7 个已有 agent + generic 兜底。
- `node scripts/verify-session-graph-sfc.mjs` 全 PASS：6 个新组件与 App.vue、router、抽屉脚本 compiler-sfc 编译零错误；断言路由、页面 5000ms 轮询、子会话列表调用 `parentID`、弹窗复用 `SessionMessageFlow`、文件 chip stopPropagation、状态与岗位 class 输出、`prefers-reduced-motion` 规则存在。
- `node scripts/verify-session-conversation-sfc.mjs` 全 PASS。
- 既有脚本回归：`verify-dashboard-sfc.mjs`、`verify-workbench-sfc.mjs`、`verify-agentboard-sfc.mjs`、`verify-taskboard-sfc.mjs`、`verify-session-flow.mjs` 全 PASS。
- `npm run build` 构建成功，零报错。
- 页面验收：工作台打开首席技术官会话抽屉，点「全屏」跳到 `/session-graph?sessionId=…`；页面显示根节点与按时间排序的子会话节点；运行中子节点连线有流动光点；点节点弹出详情弹窗并展示消息流；点文件 chip 弹出差异弹窗；返回按钮回到原页面；无子会话会话显示空态提示。

## 风险与边界

- 子会话数量多时轮询并发请求为「1 次 list + 1 次 active + 每子会话 1 次 diff（仅 updated 变化时）」，子会话上百时首次 diff 并发较大；页面限制 `limit: 100`，接口按返回数组逐项容错。
- `session.diff` 对无 git 目录或无改动会话返回空数组，节点不显示文件区；接口失败保留旧缓存不阻塞整图。
- 轮询间隔 5 秒存在最长 5 秒的状态延迟，属于用户确认的取舍。
- 旧会话的 `outcome` 可能缺失，此时按 `time.busy / time.idle` 兜底判定。
- `parentID` 过滤由服务端完成，客户端不做二次过滤，只做字段容错。

## 修订记录（v1.1，2026-12-18）

用户验收后提出三项优化，已按以下口径落地：

- 子会话详情弹窗不受轮询影响：页面 `openNode` 时保存节点快照 `dialogNode` 传入弹窗，不再随 5 秒轮询替换 node 对象；`SubSessionDialog` 的 watch 改为多源数组 `[() => props.modelValue, () => props.node?.id]`，同一节点 id 且保持打开时不重置隐藏开关、消息与滚动位置。
- 子会话详情弹窗放大：宽度 `min(1320px, 94vw)`、`top="4vh"`，消息区 `min-height: 300px`、`height: calc(72vh - 220px)`、`max-height: 66vh`，标题字号增至 16px。
- 关系图改为时间线蛇形布局：`layoutSessionGraph(childCount, { canvasWidth })` 按容器宽度自适应 1~7 列，根节点为时间线起点、子节点按 created 升序蛇形排列，相邻节点以水平/垂直三次贝塞尔连线连接，卡片宽度均分铺满整行；页面取消 `max-width: 1680px`，画布用 ResizeObserver 跟随容器宽度实时重算。
- 动效增强：所有状态连线都有沿路径循环光点（运行中 3 枚 1.5s 快速、已完成 2 枚 3.6s 慢速、失败 1 枚 2.8s、等待 1 枚 4.6s），节点按时间线序号错峰入场，节点标题行展示创建时间（月-日 时:分）；全部动画遵守 `prefers-reduced-motion: reduce`。
- 验证口径更新：`verify-session-graph.mjs` 75 项 PASS、`verify-session-graph-sfc.mjs` 97 项 PASS、`verify-session-conversation-sfc.mjs` 120 项 PASS，`npm run build` 零报错；真实浏览器中打开子会话弹窗后等待 7 秒以上，弹窗内容与「16 条消息」状态保持不变（轮询未重置弹窗）。
