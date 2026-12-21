# 会话全屏关系流程图页实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 会话抽屉「全屏」跳转独立路由 `/session-graph`，用自绘 SVG 关系流程图实时展示首席技术官会话的全部子会话（状态动态标识、流转光点、生成文件差异弹窗、子会话详情弹窗、岗位专属动效）。

**Architecture:** 只改前端。纯函数集中在 `src/utils/sessionGraph.js`，组件在 `src/components/session/` 下拆为页面、画布、节点、岗位动效、两个弹窗。数据用 OpenCode 内置只读接口（`session.get` / `session.list({ parentID })` / `session.active` / `session.diff` / `message.list`）并 5 秒轮询。路由 `/session-graph` 接入 `router/index.js`，`App.vue` 补页头标题与菜单高亮，抽屉全屏按钮改为 `router.push`。

**Tech Stack:** Vue 3 script setup + Element Plus + @opencode/client + @vue/compiler-sfc 校验脚本（`node scripts/verify-*.mjs`，无 vitest）。

**Spec:** `docs/superpowers/specs/2026-12-18-session-graph-fullscreen-design.md`（SPEC-2026-12-18-SG-01，已获用户确认）。

## Global Constraints

- 全程简体中文：注释、UI 文案、断言文案一律简体中文。
- 用户输入类内容一律走插值或既有 `v-html` 渲染链（`SessionMessageFlow` / `renderMarkdown`），新页面不得新增 `v-html`。
- 不改后端、插件（`plugin/`）、任务卡数据、OpenCode 服务端；不更新 `/Users/lizhengkai/Desktop/HttpFile/`。
- 禁止任何 git 写操作（提交/推送/分支由 git_admin 执行）；禁止重启 dev server（5173）与 opencode-server。
- 新组件样式使用 scoped；所有持续动画必须落在 `@media (prefers-reduced-motion: reduce)` 关闭规则内。
- 校验脚本跑完必须零 FAIL；改动后跑 `node scripts/verify-session-graph.mjs`、`node scripts/verify-session-graph-sfc.mjs`、`node scripts/verify-session-conversation-sfc.mjs` 与既有回归脚本和 `npm run build`。

## Review Focus

1. 轮询请求乱序：切会话或旧响应晚到时不得覆盖新数据（请求序号守卫）；组件卸载清定时器；`document.hidden` 跳过轮询。
2. `session.active` 两种返回形状（`r.data` 与顶层映射）与 `session.diff` 数组/`{data}` 两种形状都要兼容，接口返回 null/异常不崩页面。
3. 子会话无 `time.created`、无 `outcome`、无 diff 时不崩；无子会话会话显示空态而不是空白。
4. 文件 chip 点击不得冒泡触发节点弹窗；补丁为空/超长/含 `+++`/`---` 行时分类正确。
5. 抽屉全屏按钮在 `sessionId` 为空时不跳转；返回按钮无历史时不崩。

---

### Task 1: `src/utils/sessionGraph.js` 纯函数

**Files:**
- Create: `src/utils/sessionGraph.js`
- Create: `scripts/verify-session-graph.mjs`

**Interfaces:**
- Produces：
  - `GRAPH_STATUS`（四态元数据 `{ label, tone }`）
  - `AGENT_ROLE_MAP` / `roleKeyOfAgent(agentId)` / `roleFxOfAgent(agentId)` / `roleLabelOfAgent(agentId)`
  - `sessionStatusOf(session, activeMap)` → `'running'|'completed'|'failed'|'waiting'`
  - `normalizeFiles(diffRes)` → `[{ file, additions, deletions, status, patch }]`
  - `durationOf(session, now = Date.now())` → number|null
  - `formatDuration(ms)` → string
  - `buildSessionGraph({ root, children, activeMap, now })` → `{ root, children, stats }`
  - `attachFiles(graph, filesById)` → 新 graph（child.files 挂载）
  - `parseDiffPatch(patch, maxLines = 600)` → `{ lines: [{type,text}], truncated, additions, deletions }`
  - `layoutSessionGraph(childCount, opts = {})` → `{ canvasWidth, canvasHeight, root, children, edges }`

- [ ] **Step 1: 写校验脚本失败断言**

在 `scripts/verify-session-graph.mjs` 先写断言并用 `node scripts/verify-session-graph.mjs` 运行确认 FAIL：覆盖 spec 全部规则：

```js
import { sessionStatusOf, buildSessionGraph, attachFiles, normalizeFiles, durationOf, formatDuration, parseDiffPatch, layoutSessionGraph, roleKeyOfAgent, roleFxOfAgent, roleLabelOfAgent } from '../src/utils/sessionGraph.js'

// 状态判定：activeMap 优先；outcome failed/interrupted → failed；succeeded → completed；
// idle>=busy → completed；busy>idle → running；其它 → waiting；非对象/缺 id → waiting
// buildSessionGraph：created 升序、缺失排最后、同值按 id 升序、不修改入参、stats 四态计数正确
// normalizeFiles：数组/{data}/null；file 非字符串过滤；数字兜底 0；status 兜底 modified
// durationOf/formatDuration：created 非法 → null；运行中终点 now；<1s 不足 1 秒；秒/分/小时格式
// parseDiffPatch：+++ / --- 归 meta；+ 归 add；- 归 del；@@ 归 hunk；截断 truncated；null → 空结果
// layoutSessionGraph：0 子节点 edges 长度 0；N 子节点 edges N 条、坐标递增、canvasHeight 合理
// 岗位映射：7 个 agent id 命中、general/explore/未知 → generic / 通用代理
```

断言失败计数用 `assert(cond, name)`，任一 FAIL 置 `process.exitCode = 1`（照抄 `scripts/verify-session-conversation-sfc.mjs` 的计数与打印风格）。

- [ ] **Step 2: 实现 `src/utils/sessionGraph.js`**

按 spec「字段校验规则」逐条实现上述导出。`buildSessionGraph` 返回节点形状 `{ id, title, agent, status, roleKey, fx, roleLabel, created, updated, durationMs, files: [] }`；`root` 为 null 时返回 `{ root: null, children: [...], stats }`；`stats = { total, running, completed, failed, waiting }`。`layoutSessionGraph` 常量：`root 320×132`、`node 340×104`、`columnGap 120`、`rowGap 18`、`pad 24`；根节点垂直居中；边为三次贝塞尔 `M x1 y1 C mx y1 mx y2 x2 y2`（`mx = (x1+x2)/2`）；`opts` 可覆盖上述尺寸（键名 `rootWidth/rootHeight/nodeWidth/nodeHeight/columnGap/rowGap/pad`）。

- [ ] **Step 3: 运行断言全 PASS**

Run: `node scripts/verify-session-graph.mjs`
Expected: 全部 `PASS:`，退出码 0。

### Task 2: `AgentRoleFx.vue` 与 `SessionGraphNode.vue`

**Files:**
- Create: `src/components/session/AgentRoleFx.vue`
- Create: `src/components/session/SessionGraphNode.vue`
- Create: `scripts/verify-session-graph-sfc.mjs`（本任务起建，先覆盖这两个组件）

**Interfaces:**
- Consumes: Task 1 的 `roleKeyOfAgent`、`GRAPH_STATUS`；`src/components/workbench/AvatarIcon.vue`。
- Produces:
  - `AgentRoleFx` props `{ fx: String('generic'), color: String(''), active: Boolean(false) }`；根元素 class `role-fx fx-<fx>`。
  - `SessionGraphNode` props `{ node: Object, isRoot: Boolean(false) }`；emits `['open', 'open-file']`。

- [ ] **Step 1: 在 `scripts/verify-session-graph-sfc.mjs` 写编译与契约断言**

用 `@vue/compiler-sfc` 的 `parse/compileScript/compileTemplate` 编译两个组件（照 `scripts/verify-session-graph.mjs` 前的既有脚本写法 `scripts/verify-session-conversation-sfc.mjs`）；断言：编译零错误；`AgentRoleFx` 模板含 `fx-cto` 分支与 8 类 fx（cto/frontend/backend/tester/dba/git_admin/architect/generic）与 `prefers-reduced-motion` 样式；`SessionGraphNode` 引用 `AvatarIcon` 与 `AgentRoleFx`、`:working="node.status === 'running'"`、文件 chip 带 `@click.stop` 并 emit `open-file`、整卡 `role="button"` 与 `@keydown.enter`、状态 class 绑定 `status-` + 节点状态。

- [ ] **Step 2: 实现 `AgentRoleFx.vue`**

按 spec「岗位专属动效表」用 inline SVG + CSS keyframes 实现 8 类装饰（宽 34px 高 34px 装饰层，`position:absolute` 定位在头像右下方或节点角落由父级容器定位；非 active 透明度 0.55、active 0.95）；颜色取 `color` prop（非 `#RRGGBB` 回退岗位默认色）。动画规则全部在 `@media (prefers-reduced-motion: reduce)` 下 `animation: none`。

- [ ] **Step 3: 实现 `SessionGraphNode.vue`**

按 spec「节点卡片」章节：根节点大尺寸（头像 56px、标题 15px），子节点常规（头像 34px、标题 14px）；岗位主色 CSS 变量 `--role-color` 取 `AGENT_ROLES` 中 `roleKey` 对应色（未命中 `#13C2C2`）；状态徽章渲染 `GRAPH_STATUS[node.status]` 的四态文字与图标（运行中脉动点 / 已完成对勾 / 失败叉 / 等待时钟）；耗时显示 `formatDuration(node.durationMs) || '—'`；文件 chips 前 4 个 + `+N` 计数，状态色点用 `file-dot added/modified/deleted`，点击 `$emit('open-file', f, node)` 且 `@click.stop`；无 files 不渲染文件行；标题空显示「未命名任务」，岗位名显示 `node.roleLabel || '通用代理'`；Enter/Space 调用 `$emit('open', node)`（仅非根节点，isRoot 时无点击事件与指针态）。

- [ ] **Step 4: 运行校验脚本**

Run: `node scripts/verify-session-graph-sfc.mjs`
Expected: 两个组件相关断言全 PASS。

### Task 3: `SessionGraphCanvas.vue` 画布连线

**Files:**
- Create: `src/components/session/SessionGraphCanvas.vue`
- Modify: `scripts/verify-session-graph-sfc.mjs`（追加画布断言）

**Interfaces:**
- Consumes: Task 1 的 `layoutSessionGraph`；Task 2 的 `SessionGraphNode`。
- Produces: props `{ graph: Object }`；emits `['open-node', 'open-file']`；画布容器 `.graph-canvas` 内 `svg.graph-edges` 与绝对定位节点层。

- [ ] **Step 1: 追加断言**

断言：画布引入 `layoutSessionGraph` 与 `SessionGraphNode`；模板 `:d="edge.d"`、`<mpath` 流动光点仅在 `child.status === 'running'` 时渲染（`v-if`）、每条运行中边两枚 `animateMotion`（`dur` 1.8s 与错峰 `begin`）；边状态 class `edge-running/completed/failed/waiting`；空子会话渲染提示文案「当前会话暂未派发子会话」；组件透传 `@open` / `@open-file`。

- [ ] **Step 2: 实现 `SessionGraphCanvas.vue`**

按 spec「关系流画布」：`layout = computed(() => layoutSessionGraph(graph?.children?.length || 0))`；根节点与子节点绝对定位于 `layout.root` / `layout.children[i]`；SVG 连线层 `width/height` 取 `canvasWidth/canvasHeight`；每条边 `<path :id="'sg-edge-' + e.index" :d="e.d" :class="'edge-' + child.status" />`；运行中边追加两枚 `<circle r="3.5" class="flow-dot">` 内含 `<animateMotion :dur="'1.8s'" repeatCount="indefinite" :begin="'0s' / '0.9s'"><mpath :href="'#sg-edge-' + e.index" /></animateMotion>`；根节点不可打开（仅渲染）；无子会话显示根节点 + 提示卡。

- [ ] **Step 3: 运行校验脚本**

Run: `node scripts/verify-session-graph-sfc.mjs`
Expected: 画布断言全 PASS。

### Task 4: `FileDiffDialog.vue` 与 `SubSessionDialog.vue`

**Files:**
- Create: `src/components/session/FileDiffDialog.vue`
- Create: `src/components/session/SubSessionDialog.vue`
- Modify: `scripts/verify-session-graph-sfc.mjs`（追加弹窗断言）

**Interfaces:**
- Consumes: Task 1 的 `parseDiffPatch`、`GRAPH_STATUS`、`formatDuration`；共享 `SessionMessageFlow.vue`、`extractMessages`、`buildMessageFlow`、`getOpencodeClient`。
- Produces:
  - `FileDiffDialog` props `{ modelValue: Boolean, file: Object(null) }`，emits `['update:modelValue']`。
  - `SubSessionDialog` props `{ modelValue: Boolean, node: Object(null) }`，emits `['update:modelValue']`。

- [ ] **Step 1: 追加断言**

断言：`FileDiffDialog` 引入 `parseDiffPatch`、渲染行 class `diff-line line-<type>`、空补丁提示「无补丁内容」、截断提示「补丁过长，仅展示前 600 行」；`SubSessionDialog` 引入 `SessionMessageFlow` / `extractMessages` / `buildMessageFlow` / `message.list`（`limit: '50'`、`order: 'desc'`）、内部含 `FileDiffDialog`、`SessionMessageFlow` 绑定 `:can-pick="false"` 与 `:show-choices="false"`、请求序号守卫变量与刷新按钮、`hideNoise` 默认 `true`。

- [ ] **Step 2: 实现 `FileDiffDialog.vue`**

按 spec「弹窗」文件差异段：el-dialog `width="900px"`、`append-to-body`、`destroy-on-close`；`file` 空时不渲染内容；div 行列表 `v-for="(line, i) in parsed.lines"` 用文本插值（不用 v-html）；文件名只取路径末段作 title，完整路径展示在弹窗头；状态标签映射 added→新增、modified→修改、deleted→删除。

- [ ] **Step 3: 实现 `SubSessionDialog.vue`**

按 spec「弹窗」子会话详情段：el-dialog `width="860px"`、`append-to-body`、`destroy-on-close`；头部头像 + 标题 + 岗位名 + 状态徽章；元信息（创建时间 `formatClock`、耗时、最近活动时间 `time.updated` 或 `—`、节点 id）；文件 chips 点击开内部 `FileDiffDialog`；开关「隐藏思考与工具」（默认 true）；消息区 `v-loading`、`el-empty` 空态、错误块与「重试」；加载函数 `loadMessages()` 用请求序号守卫（`watch(() => [props.modelValue, props.node?.id])` 触发，`immediate`）；消息按 `time.created` 升序排序后 `extractMessages(rows).filter(m => m.segments.length > 0).map(buildMessageFlow)`；复用 `SessionMessageFlow` 传 `:message` `:hide-noise` `:can-pick="false"` `:show-choices="false"`。弹窗关闭时重置列表与错误。

- [ ] **Step 4: 运行校验脚本**

Run: `node scripts/verify-session-graph-sfc.mjs`
Expected: 弹窗断言全 PASS。

### Task 5: `SessionGraphPage.vue` + 路由 + App.vue + 抽屉跳转

**Files:**
- Create: `src/components/session/SessionGraphPage.vue`
- Modify: `src/router/index.js`
- Modify: `src/App.vue`
- Modify: `src/components/workbench/SessionConversationDrawer.vue`
- Modify: `scripts/verify-session-conversation-sfc.mjs`
- Modify: `scripts/verify-session-graph-sfc.mjs`（追加页面与路由断言）

**Interfaces:**
- Consumes: Task 1 全部纯函数、Task 2/3/4 组件、`getOpencodeClient`、`useRoute/useRouter`。
- Produces: 路由 `/session-graph`（name `SessionGraph`）；抽屉 `openGraphPage()` 跳转。

- [ ] **Step 1: 追加页面/路由/抽屉断言**

`verify-session-graph-sfc.mjs` 断言：页面引入 `SessionGraphCanvas` / `SubSessionDialog` / `FileDiffDialog`；`POLL_MS = 5000`；调用 `session.list` 传 `parentID` 与 `limit: 100`、`session.active`、`session.diff`、`session.get`；`document.hidden` 跳过；`onBeforeUnmount` 清定时器；请求序号守卫变量；`router.query.sessionId`；缺 sessionId 空态文案「缺少会话标识」；无子会话提示透传画布；「每 5 秒自动刷新」；根会话标题/岗位显示；刷新失败保留旧图提示「刷新失败，将自动重试」。`verify-session-conversation-sfc.mjs` 契约 20 改为断言 `openGraphPage` 与 `/session-graph` 跳转、不再出现 `toggleFullscreen`。

- [ ] **Step 2: 实现 `SessionGraphPage.vue`**

按 spec 页面结构与顶部栏、空态/错误态、轮询逻辑实现；`const POLL_MS = 5000`；`loadGraph(initial)` 请求序号 `reqSeq` 守卫；`filesCache`（普通 `let Map`）按 `id -> { updated, files }` 缓存，`time.updated` 未变且缓存存在时不重复请求 diff；每轮 `Promise.allSettled` 容错；组装 `graph = attachFiles(buildSessionGraph({ root, children, activeMap, now: Date.now() }), filesById)`；轮询内 `document.hidden` 跳过；`watch(sessionId, ...)` 重置并首拉；`onBeforeUnmount` 清定时器；`dialogNode` / `diffFile` 两个弹窗状态；`pageTitle` 与岗位 display 从 `roleLabelOfAgent(root.agent)`。样式按 spec（浅色点阵画布、顶部统计徽章、页面限宽 1680px、滚动）。

- [ ] **Step 3: 路由与 App.vue**

`src/router/index.js` 新增 `/session-graph` 路由（懒加载 `../components/session/SessionGraphPage.vue`）；`App.vue` `pageConfigs` 加 `'session-graph': { title: '会话关系图', icon: Connection }`（确认 Connection 已导入），`menuActive` 对 `session-graph` 归一为 `workbench`。

- [ ] **Step 4: 抽屉全屏按钮改跳转**

`SessionConversationDrawer.vue`：导入 `useRouter`；按钮改为 `<el-button size="small" title="在新页面查看子会话关系图" @click="openGraphPage">全屏</el-button>`；新增 `function openGraphPage()`（`props.sessionId` 为空直接 return，否则 `router.push({ path: '/session-graph', query: { sessionId: props.sessionId } })`）；删除 `fullscreen` ref 与 `toggleFullscreen`，`drawerSize` 固定返回 `'76%'`（或常量）；同步头部注释、模板注释与 `verify-session-conversation-sfc.mjs` 契约 20。

- [ ] **Step 5: 运行校验脚本与构建**

Run: `node scripts/verify-session-graph.mjs && node scripts/verify-session-graph-sfc.mjs && node scripts/verify-session-conversation-sfc.mjs && npm run build`
Expected: 脚本全 PASS、构建零报错。

### Task 6: 全量回归与测试工程师验收

**Files:**
- 无新增代码（发现问题回到对应任务修复）。

**Interfaces:**
- Consumes: Task 1-5 产物。

- [ ] **Step 1: 跑既有校验脚本回归**

Run: `for f in scripts/verify-*.mjs; do node "$f" || exit 1; done`
Expected: 全部 PASS，退出码 0。

- [ ] **Step 2: 派测试工程师验收**

调用 `penetration_test` 子代理：实测 `/api/session?parentID`、`/api/session/active`、`/api/session/{id}/diff`、消息接口数据与本页面渲染路径；在浏览器打开工作台，点击真实首席技术官会话抽屉「全屏」，验证跳转、子节点渲染、状态标识、流动光点、节点弹窗消息流、文件差异弹窗、返回按钮；记录任何缺陷与复现步骤，回归修复直到通过。

- [ ] **Step 3: 汇报结果**

向用户汇总：改动文件、验证脚本输出摘要、构建结果、测试验收证据、遗留事项。

## 修订记录（v1.1，2026-12-18）

验收后追加三项修复（已落地）：

- [x] 弹窗快照隔离：`SessionGraphPage.vue` 新增 `snapshotNode`，`openNode` 保存快照；移除 `activeNode` 实时映射；`SubSessionDialog.vue` watch 改多源并加同节点跳过判断，轮询不再重置消息与滚动。
- [x] 弹窗尺寸优化：`SubSessionDialog.vue` 改为 `width="min(1320px, 94vw)"`、`top="4vh"`，消息区高度提升到 `calc(72vh - 220px)`（上限 66vh）。
- [x] 时间线铺满布局：`sessionGraph.js` 的 `layoutSessionGraph` 改为按 `canvasWidth` 自适应的 1~7 列蛇形时间线；`SessionGraphCanvas.vue` 用 ResizeObserver 测量容器宽度；`SessionGraphPage.vue` 取消 1680px 最大宽度；`SessionGraphNode.vue` 标题行显示创建时间；四态连线全部带流动光点并错峰入场。
- [x] 同步更新 `scripts/verify-session-graph.mjs`、`scripts/verify-session-graph-sfc.mjs` 断言并重跑三个校验脚本与 `npm run build`。
