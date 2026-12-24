# 工作台组队任务栏任务卡片批量删除（实施计划）

> 需求编号：REQ-2026-12-24-TASKCARD-BATCH-DELETE
> 规格编号：SPEC-2026-12-24-TASKCARD-BATCH-DELETE
> 版本：v1.1
> 日期：2026-12-24

### Task 1: TaskCard 批量模式展示与交互

- [x] `src/components/workbench/TaskCard.vue`：新增 props `batchMode` / `selected`，emits 扩展 `toggle-select`。
- [x] 根元素动态类 `is-batch` / `is-selected`；摘要行包进 `.task-card-row`；新增 `.batch-check`（右上角勾选框，`@click.stop`）与 `.task-card-detail`（描述、队长、队员、创建时间、自动交付行）。
- [x] `onCardClick` 批量模式切换勾选、非批量 emit open；`onDragOver` / `onDrop` 批量模式拦截拖拽入队；新增 `membersText`、`createdAtText` computed。
- [x] 样式：`.task-card` 改纵向排列，`.task-card-row` 横向；`task-batch-shake` 只在进入批量模式时抖动一次（0.32s、播放 1 次后静止，非 infinite），`prefers-reduced-motion: reduce` 关闭；选中态危险色边框与浅底；勾选框绝对定位右上角。

### Task 2: TaskBoard 批量删除状态、操作条与删除流程

- [x] `src/components/workbench/TaskBoard.vue`：导入 `ElMessageBox` 与 `Delete` 图标；新增 `batchMode` / `selectedIds` / `batchDeleting` 状态与 `allSelected` / `someSelected` computed。
- [x] 新增 `enterBatchMode` / `exitBatchMode` / `toggleSelect` / `toggleSelectAll` / `onBatchDelete`（二次确认 → 逐个 `store.removeTaskboard` → 全部成功退出批量模式；部分失败保留失败项勾选并提示数量）。
- [x] 标题行 `.board-head` 右侧新增 `.board-actions`：非批量模式「批量删除」入口（无卡禁用）；批量模式全选 + 已选数 + 删除选中(N) + 取消。
- [x] `.new-card-slot` 加 `v-if="!batchMode"` 隐藏；TaskCard 绑定 `:batch-mode` / `:selected` / `@toggle-select`。

### Task 3: 校验脚本与验证

- [x] `scripts/verify-taskboard-sfc.mjs`：14.1 的 emit 与整卡点击断言更新为 `open/save/toggle-select` + `onCardClick`；追加第 16 节「批量删除」断言 24 条（总计 228 PASS）。
- [x] `node scripts/verify-taskboard-sfc.mjs`（228 PASS 0 FAIL）、`node scripts/verify-session-graph-sfc.mjs`（236 PASS）、全量 verify 28 过 / 2 个既有环境性失败、`npm run build` 退出码 0。
- [x] CDP 组件级实测（`timeline-verify/cdp-taskbatch.mjs`，30 PASS / 0 FAIL）：初始态、批量模式展开详情与右上角勾选框、抖动仅播放 1 次且结束后 transform=none 静止与 reduced-motion、整卡点击与勾选框不双切换、全选/取消全选、二次确认取消与确认、全部成功退出、部分失败保留失败项并提示数量；截图 `v18-taskbatch-light.png`、`v18-taskbatch-dark.png`。

### Task 4: 文档与记录

- [x] 设计文档 `docs/superpowers/specs/2026-12-24-taskcard-batch-delete-design.md`、计划文档 `docs/superpowers/plans/2026-12-24-taskcard-batch-delete.md`。
- [x] 同步复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] 工作日记 `~/.config/opencode/amui/notes/2026-12-24.md` 追加 v1.8 记录；思维片段记录一条。
- [x] 未授权 git_admin，改动留在工作区未提交。
