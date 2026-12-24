# 工作台员工简报下方任务卡片轨道批量删除（设计）

> 需求编号：REQ-2026-12-24-TASKTRACK-BATCH-DELETE
> 规格编号：SPEC-2026-12-24-TASKTRACK-BATCH-DELETE
> 版本：v1.1
> 日期：2026-12-24
> covers：工作台员工简报下方会话关系图页顶部任务卡片轨道（SessionGraphPage `.sg-task-filter`）批量删除：标题行右上角「批量删除」入口、批量模式自动展开全部任务并在进入时抖动一次后静止、每张卡右上角勾选框与全选/已选数、二次确认删除选中(N)、连带删除全部子会话（复用 `client.session.remove`）、当前查看任务被删后自动切换剩余最近任务、部分失败保留失败项并提示数量、全部删光空态、验证脚本与 CDP 实测

## 背景

用户 2026-12-24 要求：员工简报下面的任务也做这样的批量删除（沿用 v1.8 组队任务栏批量删除口径）。

口径经用户确认（2026-12-24，四项）：

1. 删除对象是工作台员工简报下方会话关系图顶部的「首席技术官 · 全部任务」任务卡片轨道（`.sg-task-filter` 内 `.sg-task-card`，数据来自 `session.list` 的 CTO 会话）。
2. 删除任务时连带删除全部子会话：先按 `parentID` 拉取子会话并逐个删除，再删除任务会话本身；某个删除失败按部分失败处理。
3. 批量删除后当前正在查看的任务被删掉：自动切到剩余任务中最近的一条；没有剩余任务则显示空态。
4. 交互照搬 v1.8：标题行右侧「批量删除」入口 → 批量模式自动展开全部任务、所有卡片在进入批量模式时抖动一次后保持静止（reduced-motion 关闭）、每张卡右上角勾选框、操作条全选/已选 N/删除选中(N)/取消、二次确认弹窗（默认取消）、部分失败保留失败项勾选并提示数量。

```mermaid
flowchart LR
    A["标题行右上角「批量删除」"] --> B["批量模式：自动展开全部任务 + 抖动一次后静止 + 右上角勾选框"]
    B --> C["整卡点击 / 勾选框 / 全选"]
    C --> D["点「删除选中(N)」"]
    D --> E["二次确认弹窗（默认取消，连带删除全部子会话）"]
    E -->|取消/关闭/ESC| B
    E -->|确认| F["逐个任务：拉子会话 → 逐个删子会话 → 删任务"]
    F --> G{"全部成功?"}
    G -->|是| H["toast 已删除 N 个 + 退出批量模式；当前任务被删则切剩余最近任务或空态"]
    G -->|否| I["成功项即时剔除、失败项保留勾选 + 数量提示"]
```

## 接口规格（前端组件契约与复用接口）

### SessionGraphPage.vue

新增状态：

- `batchMode = ref(false)`：批量模式开关。
- `batchSelectedIds = ref([])`：已勾选的任务会话 id 列表。
- `batchDeleting = ref(false)`：删除进行中（禁用勾选/取消/按钮并防连点）。
- `taskExpandedBeforeBatch = ref(false)`、`projectFilterBeforeBatch = ref('')`：进入批量模式前的展开态与项目过滤快照，退出时恢复。
- `emptyAfterBatch = ref(false)`：批量删除把全部任务删光后置真，`watch(sessionId)` 在无 sessionId 时不再自动定位默认任务。

新增 computed：

- `allTasksSelected`：当前展示列表非空且全部 id 在 `batchSelectedIds` 中。
- `someTasksSelected`：有勾选但未全选（`el-checkbox` 半选态 `indeterminate`）。

新增函数：

- `onTaskCardClick(id)`：批量模式只调用 `toggleTaskSelect(id)`；普通模式转 `onPickTask(id)`。
- `enterBatchMode()`：无任务时直接返回；记录展开态与项目过滤快照；清空 `projectFilter`；`taskExpanded = true`；清空勾选；`emptyAfterBatch = false`；`batchMode = true`。
- `exitBatchMode()`：删除进行中直接返回；`batchMode = false`；清空勾选；恢复进入前的展开态与项目过滤值。
- `toggleTaskSelect(id)`：已选则移除，未选则加入。
- `toggleTaskSelectAll(checked)`：`checked === false` 清空；否则把当前展示列表全部 id 置入。
- `removeTaskWithChildren(client, taskId, removedIds)`：调用 `client.session.list({ parentID: taskId, limit: CHILD_LIMIT })` 拉取子会话，逐个 `client.session.remove({ sessionID: childId })` 并把成功 id 推入 `removedIds`，全部子会话删完后调用 `client.session.remove({ sessionID: taskId })` 并把任务 id 推入 `removedIds`。
- `onBatchTaskDelete()`：见下方字段校验规则与交互规格。

新增导入：`ElMessage`、`ElMessageBox`（element-plus），`Delete` 图标（`@element-plus/icons-vue`）。

### 复用接口

- 会话列表/子会话/运行中映射/消息/文件差异：既有 `getOpencodeClient()` 的 `client.session.list`、`client.session.get`、`client.session.active`、`client.message.list`、`client.session.diff`，本次不变。
- 删除会话：复用既有 `client.session.remove({ sessionID })`（与 `SessionDeleteButton` 一致），不新增 RPC、不改 `src/api/client.js` 与 `src/stores/connection.js`。
- 列表归一：复用 `toSessionList`、`listAllRoleTasks`。

### 模板契约

- 标题行 `.sg-task-filter-head` 新增右侧 `.sg-task-actions`：
  - 既有「展开全部/收起」按钮保留原 `v-if="projectFilteredTaskOptions.length > TASK_VISIBLE_LIMIT"`，追加 `v-show="!batchMode"` 在批量模式隐藏。
  - 非批量模式：`el-button.sg-batch-entry`「批量删除」，`type="danger" plain`，`:icon="Delete"`，`:disabled="!projectFilteredTaskOptions.length"`，`@click="enterBatchMode"`。
  - 批量模式：`el-checkbox.sg-batch-all`（全选，`:indeterminate="someTasksSelected"`，`@change="toggleTaskSelectAll"`）、`span.sg-batch-count`「已选 N」、`el-button.sg-batch-delete`「删除选中 (N)」（`:loading="batchDeleting"`，空选或删除中禁用）、`el-button`「取消」（`@click="exitBatchMode"`，删除中禁用）。
- 项目过滤 `.sg-project-filter` 的 `v-if` 加 `&& !batchMode`（批量模式展示全部任务，隐藏项目过滤）。
- 任务卡片根元素由 `<button type="button">` 改为 `<div role="button" tabindex="0" class="sg-task-card">`，保留原摘要内容并包进 `.sg-task-card-main`；点击与键盘 Enter/Space 走 `onTaskCardClick(t.id)`。
- 动态类追加 `'is-batch': batchMode`、`'is-selected': batchMode && batchSelectedIds.includes(t.id)`；`:aria-pressed` 批量模式表示勾选态，普通模式表示当前查看任务。
- 批量模式卡片内追加：
  - `el-checkbox.sg-batch-check`（`:model-value="batchSelectedIds.includes(t.id)"`，`@click.stop` 防冒泡、`@change="toggleTaskSelect(t.id)"`）。
  - `.sg-task-card-detail` 展开详情：完整标题、岗位、项目（`t.directory`，空显示「（未关联项目）」）、状态与时间、会话 ID、子会话说明「删除任务时一并删除」。

## 字段校验规则

- `enterBatchMode()`：`taskOptions.value.length === 0` 时直接返回；入口按钮同步 `:disabled="!projectFilteredTaskOptions.length"`。
- `onBatchTaskDelete()`：`batchDeleting.value === true` 直接返回；`batchSelectedIds.value.filter(Boolean)` 为空直接返回。
- 二次确认弹窗文案固定：`确定删除选中的 ${ids.length} 个任务？删除后不可恢复，其全部子会话会一并删除。`；标题「批量删除任务」；确认按钮「删除」（`confirmButtonType: 'danger'`）；取消按钮「取消」；`type: 'warning'`；`autofocus: false`（默认不聚焦确认按钮）。取消、关闭、ESC 均走 `catch` 直接返回，不执行删除、不清空已有勾选。
- 逐项删除：`for (const id of ids)` 内 `await removeTaskWithChildren(client, id, removedIds)`；单项异常捕获后记入 `failed`（`{ id, message }`），不中断后续任务；`getOpencodeClient()` 自身失败时把未成功且未记失败的勾选全部记入 `failed`。
- 子会话去重与自引用保护：子会话 id 过滤空值且排除等于 `taskId` 的项。
- 全部成功（`failed.length === 0`）：本地剔除已删 id 后 `ElMessage.success('已删除 N 个任务')`，若仍在批量模式则调用 `exitBatchMode()` 退出并恢复进入前展开/过滤状态。
- 部分失败：本地剔除成功项与已删子会话后，从最新 `taskOptions` 取仍存在的 id 集合，`batchSelectedIds` 收敛为停留在列表中的失败项 id；仍保留批量模式；若列表已空则退出批量模式。
  - 全部失败：`ElMessage.error('删除失败：N 个任务未删除（首个失败原因）')`。
  - 部分成功：`ElMessage.warning('已删除 X 个，Y 个删除失败')`。
- 当前查看任务被删：`removedIds.includes(sessionId.value)` 时按 `listAllRoleTasks(allSessions.value, activeMap.value, CTO_AGENT_ID, Date.now())` 取剩余最近任务；
  - 有剩余：`replaceSessionQuery(remaining[0].id)` 切换；
  - 无剩余：`emptyAfterBatch = true`，`router.replace` 去掉 `query.sessionId`。
- 本地即时剔除：`allSessions` 与 `childrenRaw` 过滤掉 `removedIds`；指向已删会话的 `dialogNode`、`chatNode` 弹窗/抽屉同时关闭并清空。
- `watch(sessionId)`：`resetState()` 后若 `batchMode` 仍为真则保持 `taskExpanded = true`；`!sid` 时若 `emptyAfterBatch` 为真直接返回（显示空态），否则照旧 `resolveDefaultSession()`；有 sid 时清 `emptyAfterBatch`。
- 批量模式卡片点击与勾选框：`@click.stop` 防止勾选框冒泡触发整卡再次切换；整卡点击与勾选框共用 `toggleTaskSelect`。

## 展示规格与交互规格

- 入口位置：`.sg-task-filter-head` 右侧 `.sg-task-actions`（`margin-left: auto`）。
- 批量模式：自动展开全部任务（`taskExpanded = true` 使 `visibleTaskOptions` 返回全量、轨道换行网格）；隐藏项目过滤、展开/收起按钮与滚动箭头（`!taskExpanded` 条件不成立）。
- 卡片布局：`.sg-task-card` 改为纵向列布局（摘要行 `.sg-task-card-main` 横向 flex，详情 `.sg-task-card-detail` 在其下方）；批量模式卡片宽 260px（≤640px 视口为 100%）。
- 勾选框：`.sg-batch-check` 绝对定位到卡片右上角（`top: 4px; right: 8px`）；批量模式摘要行加 `padding-right: 20px` 避让。
- 抖动：`.sg-task-card.is-batch` 只在点击「批量删除」进入批量模式时播放一次 `sg-task-batch-shake`（0.32s、1 次，位移 ±1px 叠加 ±0.2deg 旋转），播放结束后保持静止不动；@media (prefers-reduced-motion: reduce) 下 `.sg-task-card.is-batch { animation: none !important; }`。
- 选中态：`.sg-task-card.is-selected` 危险色边框、`--el-color-danger-light-9` 底与红色阴影；批量模式 hover 改危险色；暗色模式用 `rgba(239, 68, 68, 0.16)` 底与半透明红边覆盖。
- 批量模式隐藏当前查看卡片底部金色三角（`.sg-task-card.is-batch.is-active::after { display: none; }`）。
- 详情分隔线：`.sg-task-card-detail` 顶部 `1px dashed var(--am-border)`；文字用 `--am-text` / `--am-text-secondary` / `--am-text-muted` 变量。

## 落库期望

- 不落本地数据库；会话删除由 OpenCode 会话服务持久化。每个任务先删子会话、再删任务本身；某个任务中途失败不回滚已删子会话，失败任务保留在列表并保留勾选便于重试。
- 不新增字段、不新增 RPC、不改存储格式；已删成功项由前端从 `allSessions`、`childrenRaw` 即时剔除，5 秒轮询与后续加载从服务端重新拉取一致列表。

## 数据库设计

无数据库变更，不涉及任何表结构、SQL 或数据操作。

## 验证

- `scripts/verify-session-graph-sfc.mjs`：更新原任务卡片点击与 `aria-pressed` 断言；追加 v1.9 批量删除断言组（状态、入口与操作条、卡片展开与勾选框、批量函数、连带子会话删除、二次确认、成功/失败处理、当前任务切换与空态、watch 守卫、展示样式与暗色覆盖），共 247 项 PASS。
- `npm run build` 退出码 0；全量 `scripts/verify-*.mjs` 28 个通过，2 个既有环境性失败（`verify-usage-agg.mjs`、`verify-usage-store.mjs`）不变。
- CDP 组件级实测（`timeline-verify/cdp-tasktrackbatch.mjs`，35 PASS / 0 FAIL）：挂载 SessionGraphPage + memory router，mock OpenCode HTTP 接口（12 条 CTO 任务 + 子会话），验证初始 10 条、入口、批量模式展开全部 12 条与详情/勾选框位置/抖动仅播放 1 次且结束后 transform=none 静止、整卡点击与勾选框不双切换、全选/取消全选、二次确认取消与确认、连带子会话删除顺序、当前任务被删自动切剩余最近任务、部分失败/全失败保留勾选与提示、取消退出、reduced-motion 关闭抖动、全部删光空态与路由清空；截图 `v19-tasktrack-batch-light.png`、`v19-tasktrack-batch-dark.png`。
