# 工作台员工简报下方任务卡片轨道批量删除（实施计划）

> 需求编号：REQ-2026-12-24-TASKTRACK-BATCH-DELETE
> 规格编号：SPEC-2026-12-24-TASKTRACK-BATCH-DELETE
> 版本：v1.1
> 日期：2026-12-24

### Task 1: SessionGraphPage 批量状态与操作条

- [x] `src/components/session/SessionGraphPage.vue`：导入 `ElMessage`、`ElMessageBox`、`Delete` 图标；新增 `batchMode` / `batchSelectedIds` / `batchDeleting` / `taskExpandedBeforeBatch` / `projectFilterBeforeBatch` / `emptyAfterBatch` 状态与 `allTasksSelected` / `someTasksSelected` computed。
- [x] 标题行 `.sg-task-filter-head` 新增 `.sg-task-actions`：非批量模式「批量删除」入口（无任务禁用）；批量模式全选（半选态）+ 已选 N + 删除选中 (N) + 取消；批量模式隐藏展开/收起按钮与项目过滤。

### Task 2: 卡片批量模式展示与交互

- [x] 任务卡片根元素由 `<button>` 改为 `div[role=button][tabindex=0]`，点击与键盘 Enter/Space 走 `onTaskCardClick(t.id)`（批量模式切勾选，普通模式 `onPickTask`）。
- [x] 摘要内容包进 `.sg-task-card-main`；批量模式追加右上角 `.sg-batch-check`（`@click.stop` + `@change="toggleTaskSelect(t.id)"`）与 `.sg-task-card-detail`（完整标题/岗位/项目/状态时间/会话 ID/子会话说明）。
- [x] 样式：纵向卡片布局、`.sg-task-card.is-batch` 只在进入批量模式时抖动一次 `sg-task-batch-shake` 0.32s 播放 1 次后静止（非 infinite，reduced-motion 关闭）、右上角勾选框绝对定位、选中态危险色（含暗色覆盖）、展开详情分隔线与变量文字色、小屏批量宽度 100%。
- [x] 键盘操作与可访问性：保留 `:aria-pressed`（批量模式为勾选态）、勾选框 `:aria-label`、卡片 `:title` 批量模式提示勾选删除。

### Task 3: 批量删除流程（连带子会话 + 当前任务切换 + 部分失败）

- [x] 新增 `enterBatchMode` / `exitBatchMode` / `toggleTaskSelect` / `toggleTaskSelectAll` 函数，进入时保存并恢复原展开态与项目过滤值。
- [x] 新增 `removeTaskWithChildren`：先 `client.session.list({ parentID, limit: CHILD_LIMIT })` 拉子会话并逐个 `client.session.remove`，再删任务本身；成功 id 记入 `removedIds`。
- [x] 新增 `onBatchTaskDelete`：二次确认（danger、autofocus:false、默认取消）→ 逐个任务连带删除 → 本地剔除 `allSessions`/`childrenRaw` 与已删弹窗目标；全部成功 toast 并退出批量模式；部分失败保留批量模式并收敛勾选为失败项、提示数量；当前查看任务被删自动切剩余最近任务，无剩余清空路由 `sessionId` 并显示空态（`watch(sessionId)` 加 `emptyAfterBatch` 守卫）。
- [x] `watch(sessionId)`：批量模式切任务保持全部展开。

### Task 4: 校验脚本与验证

- [x] `scripts/verify-session-graph-sfc.mjs`：更新原任务卡片点击与 `aria-pressed` 断言；追加 v1.9 批量删除断言组 11 条（共 247 项 PASS）。
- [x] `node scripts/verify-session-graph-sfc.mjs`（247 PASS / 0 FAIL）、全量 verify 28 个通过（2 个既有环境性失败不变）、`npm run build` 退出码 0。
- [x] CDP 组件级实测 `timeline-verify/cdp-tasktrackbatch.mjs`（35 PASS / 0 FAIL）：mock OpenCode 接口挂载真实 SessionGraphPage + memory router，覆盖初始 10 条、批量展开 12 条、详情/勾选框/抖动仅播放 1 次且结束后 transform=none 静止、勾选与全选、确认取消与确认、连带子会话删除顺序、当前任务被删自动切剩余最近任务、部分失败/全失败、取消退出、reduced-motion、全部删光空态；截图 `v19-tasktrack-batch-light.png`、`v19-tasktrack-batch-dark.png`。

### Task 5: 文档与记录

- [x] 设计文档 `docs/superpowers/specs/2026-12-24-task-track-batch-delete-design.md`、计划文档 `docs/superpowers/plans/2026-12-24-task-track-batch-delete.md`。
- [x] 同步复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] 工作日记 `~/.config/opencode/amui/notes/2026-12-24.md` 追加 v1.9 记录；思维片段尝试写入。
- [x] 未授权 git_admin，改动留在工作区未提交。
