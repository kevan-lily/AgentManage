# 工作台组队任务栏任务卡片批量删除（设计）

> 需求编号：REQ-2026-12-24-TASKCARD-BATCH-DELETE
> 规格编号：SPEC-2026-12-24-TASKCARD-BATCH-DELETE
> 版本：v1.1
> 日期：2026-12-24
> covers：工作台右栏组队任务栏（TaskBoard / TaskCard）批量删除：右上角「批量删除」入口、批量模式展开全部任务卡为多行详情卡并在进入时抖动一次后静止、每张卡右上角勾选框与全选/已选数、二次确认删除选中(N)、逐个复用 store.removeTaskboard（taskboard.remove RPC）、部分失败保留失败项并提示数量、验证脚本与 CDP 实测

## 背景

用户 2026-12-24 要求：工作台的任务卡片要加批量删除功能。右上角加批量操作入口，点击后自动展开所有任务，卡片加上抖动特效，每个卡片右上角出现勾选框，批量勾选后点击删除。

口径经用户确认（2026-12-24，四项）：

1. 删除对象是工作台右栏「组队任务栏」的任务卡（`store.taskCards` / `taskboard` 数据），删除复用现有 `taskboard.remove` RPC（经 `store.removeTaskboard`）。
2. 点击入口后所有任务卡展开为多行详情卡：显示任务描述、队长、队员、创建时间等；每张卡右上角出现勾选框。
3. 抖动特效只在点击「批量删除」进入批量模式时抖动一次（幅度轻微），结束后卡片保持静止不动；减少动效偏好下关闭。
4. 入口为组队任务栏标题行右侧「批量删除」按钮；勾选后点「删除选中(N)」，弹二次确认；部分失败时成功项移除、失败项保留并提示数量。

```mermaid
flowchart LR
    A["标题行右上角「批量删除」"] --> B["进入批量模式：展开详情 + 抖动一次后静止 + 勾选框"]
    B --> C["整卡点击 / 勾选框 / 全选 勾选"]
    C --> D["点「删除选中(N)」"]
    D --> E["二次确认弹窗（默认取消）"]
    E -->|取消/关闭/ESC| B
    E -->|确认| F["逐个 store.removeTaskboard(id)"]
    F --> G{"全部成功?"}
    G -->|是| H["toast 已删除 N 个 + 退出批量模式"]
    G -->|否| I["成功项移除、失败项保留勾选 + 数量提示"]
```

## 接口规格（前端组件契约）

### TaskCard.vue（摘要卡）

新增 props：

- `batchMode: Boolean`（默认 `false`）：批量删除模式开关。
- `selected: Boolean`（默认 `false`）：批量模式下是否已勾选。

emit 契约由 `['open', 'save']` 扩展为 `['open', 'save', 'toggle-select']`：

- `open(card)`：非批量模式下整卡点击触发（容器打开编辑抽屉）。
- `save(input, card)`：拖拽入队后整卡保存（既有语义不变）。
- `toggle-select`：批量模式下整卡点击或右上角勾选框触发。

行为变化：

- 新增 `onCardClick()`：`batchMode` 为真时只 `emit('toggle-select')`，不触发 `open`；否则照旧 `emit('open', props.card)`。
- 新增 `onDragOver()`：批量模式下不置 `dragover` 高亮。
- `onDrop()` 开头拦截 `batchMode`：批量模式下忽略拖拽入队。
- 新增 computed：`membersText`（`card.members` 排除 `card.leader`，空则「（暂无）」）；`createdAtText`（`formatTime(card.createdAt)`）。
- 模板：摘要行包进 `.task-card-row`（原有内容与类名不变）；批量模式追加 `.batch-check`（`el-checkbox`，`@click.stop` 防冒泡，`@change` 触发 `toggle-select`）与 `.task-card-detail`（描述、队长、队员、创建时间，`autoDeliver === true` 时追加自动交付行）。
- 根元素动态 class：`is-dragover`、`is-batch`（批量模式）、`is-selected`（批量模式且已选）。

### TaskBoard.vue（任务栏容器）

新增状态：

- `batchMode = ref(false)`：批量模式开关。
- `selectedIds = ref([])`：已勾选任务卡 id 列表。
- `batchDeleting = ref(false)`：删除进行中标记（防连点）。
- `allSelected = computed(...)`：当前列表非空且全部 id 都在勾选列表。
- `someSelected = computed(...)`：有勾选且未全选（`indeterminate` 半选态）。

新增函数：

- `enterBatchMode()`：无任务卡直接返回；关闭编辑抽屉（清空 `editingCard`）；清空勾选；置 `batchMode = true`。
- `exitBatchMode()`：删除中直接返回；清空勾选；置 `batchMode = false`。
- `toggleSelect(id)`：已选则 `splice` 移除，未选则 `push` 加入。
- `toggleSelectAll(checked)`：`checked === false` 清空；否则把当前展示列表全部 id 置入。
- `onBatchDelete()`：见下方交互规格。

新增依赖导入：`ElMessageBox`（element-plus）、`Delete` 图标（`@element-plus/icons-vue`）。

### 复用接口

- `store.removeTaskboard(id)`：内部调用 `rpc.taskboardRemove(id)`（即 amui 插件 `taskboard.remove` RPC）并重拉 `taskboard.list`；本次不新增 RPC，不改 `src/api/client.js` 与 `src/stores/opencode.js`。
- `store.saveTaskboard`、`taskboard.attachment.remove` 等既有链路不变。

## 字段校验规则

- `enterBatchMode()`：`displayCards.value.length === 0` 时直接返回，不进入批量模式；入口按钮同时用 `:disabled="!displayCards.length"` 禁用。
- `onBatchDelete()`：`batchDeleting.value === true` 直接返回；`selectedIds.value.filter(Boolean)` 为空直接返回；`ids` 只含真值字符串 id。
- 确认弹窗文案固定：`确定删除选中的 ${ids.length} 个任务卡？删除后不可恢复。`，标题「批量删除任务卡」，确认按钮「删除」（`confirmButtonType: 'danger'`），取消「取消」，`type: 'warning'`，`autofocus: false`（默认不聚焦确认按钮）。
- 取消、关闭、ESC 均走 `catch` 直接返回，不执行删除、不清空已有勾选。
- 逐项删除：`for (const id of ids)` 内 `await store.removeTaskboard(id)`；单项异常捕获后记入 `failed`（`{ id, message }`），不中断后续项。
- 全部成功（`failed.length === 0`）：清空勾选、退出批量模式、`ElMessage.success('已删除 ' + succeeded.length + ' 个任务卡')`。
- 部分失败：`remainIds` 取当前 `store.taskCards` id 集合，勾选收敛为仍在列表中的失败项 id；若列表已空则退出批量模式；全部失败时 `ElMessage.error('删除失败：N 个任务卡未删除（首个失败原因）')`，部分成功时 `ElMessage.warning('已删除 X 个，Y 个删除失败')`。
- `selectedIds` 仅存任务卡 id；模板绑定 `:selected="batchMode && selectedIds.includes(card.id)"`，非批量模式恒为 `false`。
- TaskCard `membersText`：`card.members` 非数组时按空数组处理；过滤空值与队长后以「、」连接，空则「（暂无）」。
- TaskCard 详情描述：`card.description` 为空或纯空白时显示「（无任务描述）」。

## 展示规格与交互规格

- 入口位置：`.board-head`（组队任务栏标题行，左右布局）右侧 `.board-actions` 内。
- 非批量模式：右侧只显示「批量删除」按钮（`type="danger" plain size="small"`，带 Delete 图标），无任务卡时禁用。
- 批量模式：右侧依次显示「全选」（`el-checkbox`，半选态 `indeterminate`）、「已选 N」、「删除选中 (N)」（`type="danger"`，数量为 0 或删除中禁用，删除中 `loading`）、「取消」（删除中禁用）。
- 批量模式隐藏 `.new-card-slot`（新建放置位）。
- 卡片展开：`.task-card` 改为纵向排列（摘要行 `.task-card-row` + 展开详情 `.task-card-detail`）；批量模式新增顶部虚线分隔、描述（保留换行）、队长/队员/创建时间行；`autoDeliver === true` 时追加自动交付行。
- 勾选框：`.batch-check` 绝对定位到卡片右上角（`top: 4px; right: 8px`）；摘要行在批量模式下加 `padding-right: 22px` 避让；点击勾选框 `@click.stop` 不冒泡到整卡。
- 抖动：`.task-card.is-batch` 只在进入批量模式（点击「批量删除」）时播放一次 `task-batch-shake`（0.32s、1 次，位移 ±1px 叠加 ±0.2deg 旋转），播放结束后无填充保持静止不动；再次退出并重新进入批量模式才会再抖一次；`@media (prefers-reduced-motion: reduce)` 下 `animation: none`。
- 选中态：`.task-card.is-selected` 使用危险色边框与浅红底；批量模式 hover 边框改危险色提示删除语义。
- 进入批量模式时关闭正在打开的编辑抽屉，避免抽屉草稿与批量勾选相互干扰。
- 批量模式取消后恢复原摘要单行卡片形态，清空勾选。

## 落库期望

- 复用既有 `taskboard.remove` RPC 逐个删除任务卡；插件侧从 `taskboard` 文件移除对应卡记录，前端随后重拉 `taskboard.list` 更新列表。
- 不新增字段、不新增 RPC、不改存储格式；附件目录不由批量删除处理（与既有单卡删除一致，只删卡记录）。
- 失败项保持原样，不做回滚。

## 数据库设计

无数据库变更，不涉及任何表结构、SQL 或数据操作。

## 验证

- `scripts/verify-taskboard-sfc.mjs`：更新 14.1 的 emit 与点击断言；新增第 16 节「批量删除」断言（状态、入口、操作条、透传、放置位隐藏、函数行为、二次确认、部分失败、TaskCard props/点击分支/拖拽拦截/勾选框/展开详情/抖动动画/reduced-motion/定位选中态）。
- `scripts/verify-session-graph.mjs`、`scripts/verify-session-graph-sfc.mjs`：保持通过。
- `npm run build` 退出码 0；全量 `scripts/verify-*.mjs` 通过数不下降（保留 2 个既有环境性失败）。
- CDP 组件级实测（`timeline-verify/cdp-taskbatch.mjs`，30 PASS / 0 FAIL）：挂载 TaskBoard 与三张任务卡，验证入口、展开详情、右上角勾选框位置、抖动播放 1 次且结束后 transform=none 静止、reduced-motion、整卡点击与勾选框（不双切换）、全选/取消全选、二次确认取消与确认、全部成功退出批量模式、部分失败保留失败项并提示、深浅主题截图。
