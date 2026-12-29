# 时间线输出文档泳道 Implementation Plan

> 版本：v1.1（v1.1 于 2026-12-28 追加：文档预览弹窗放大到窗口 80%）
>
> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在时间线模块任务时间轴下方新增「输出文档泳道」，按任务对齐展示各任务产出的 Markdown 文档，支持「+N」折叠与全文预览。

**Architecture:** 纯函数 `buildDocLane`（src/utils/sessionGraph.js）从 `node.files` 过滤 `.md/.mdx` 并按行避让排布；`TaskDocPreviewDialog.vue` 负责 `client.file.read` + `renderMarkdown` 预览弹窗；`SessionGraphCanvas.vue` 在 `.sg-timeline` 底部渲染泳道并接入选中高亮、筛选置灰与缩放滚动。

**Tech Stack:** Vue 3 SFC、Element Plus、Vite、Node 直跑校验脚本（无测试框架）

**Spec:** `docs/superpowers/specs/2026-12-24-timeline-output-doc-lane-design.md`

## Global Constraints

- 全程简体中文注释与文案；仅技术名词保留英文。
- 仅 .md / .mdx 视为输出文档（用户 2026-12-24 确认）。
- 不新增后端接口、不写 localStorage、不落库、不修改入参数组/对象。
- 新样式必须带 `html.dark` 变量覆盖；白天原值不变。
- 不修改 `.sg-timeline` 既有任务节点/气泡定位逻辑，仅追加底部高度与泳道。
- 动画遵循 `prefers-reduced-motion` 既有约定（不新增必要动效）。
- 判题入口：`node scripts/verify-session-graph.mjs`、`node scripts/verify-session-graph-sfc.mjs`、`node scripts/verify-session-conversation-sfc.mjs`、`node scripts/verify-workbench-sfc.mjs`、`npm run build`。

## Review Focus

- `node.files` 为 null/非数组/条目缺 `file` 时不得抛错，返回空结果。
- 同分钟多任务（相同 `x`）的文档组不得横向重叠，按行错开。
- 任务存在 `file` 重复条目时只展示一次。
- 文档 `absPath` 拼接要处理 `directory` 末尾斜杠与相对路径（`docs/superpowers/...`）。
- 切换到另一任务或筛选时，选中高亮与置灰必须与节点口径一致；`history/history` 旧行为（如点击文档组）不得触发 `open-file` 差异弹窗。

---

### Task 1: 纯函数 docFilesOf / buildDocLane + 断言

**Files:**
- Modify: `src/utils/sessionGraph.js`
- Modify: `scripts/verify-session-graph.mjs`

**Interfaces:**
- Consumes: `buildTaskTimeline` 输出的 `items`（含 `index/node/x/seq`）；`node.files` 条目 `{ file, additions, deletions }`。
- Produces:
  - `export const DOC_MAX_SHOWN = 2`
  - `export const DOC_ROW_HEIGHT = 28`、`DOC_ROW_GAP = 6`、`DOC_GROUP_GAP = 16`
  - `export function docFilesOf(node)` → `Array<{ file, name, additions, deletions }>`
  - `export function buildDocLane(items, opts)` → `{ entries: Array<{ index, x, row, total, shown, more }>, total, rowCount }`
    - `name` 为 `file` 最后一段（`/` 与 `\` 都识别），空则回退 `file`。

- [ ] **Step 1: 在 `scripts/verify-session-graph.mjs` 导入区加入 `docFilesOf, buildDocLane, DOC_MAX_SHOWN` 并写断言**

```js
// 文档泳道：过滤 .md/.mdx、去重、增删值兜底、前 2 篇直出、同分钟多任务按行错开、不修改入参
const docNode = {
  files: [
    { file: 'docs/specs/a.md', additions: 10, deletions: 2 },
    { file: 'src/x.vue', additions: 8, deletions: 0 },
    { file: 'docs/plans/p.MDX', additions: -1, deletions: 'x' },
    { file: 'docs/specs/a.md', additions: 1, deletions: 1 }
  ]
}
const docList = docFilesOf(docNode)
assert(docList.length === 2, 'docFilesOf 仅保留 .md/.mdx 并按 file 去重')
assert(docList[0].name === 'a.md' && docList[0].additions === 10 && docList[0].deletions === 2, 'docFilesOf 拆文件名并保留增删值')
assert(docList[1].name === 'p.MDX' && docList[1].additions === 0 && docList[1].deletions === 0, 'docFilesOf 非法增删值归 0')
const laneItems = [
  { index: 2, x: 36, seq: 0, node: docNode },
  { index: 0, x: 36, seq: 1, node: { files: [{ file: 'docs/b.md' }] } },
  { index: 1, x: 200, seq: 2, node: { files: [{ file: 'src/no.md' }] } }
]
const laneSnapshot = JSON.stringify(laneItems)
const lane = buildDocLane(laneItems)
assert(lane.entries.length === 2 && lane.total === 3, 'buildDocLane 统计文档总数并跳过无文档任务')
assert(lane.entries[0].x === 21 && lane.entries[0].shown.length === 2 && lane.entries[0].more === 0, 'buildDocLane 左缘对齐卡片 (x-15) 且 <=2 篇无 more')
assert(lane.entries.find((e) => e.index === 0).row !== lane.entries.find((e) => e.index === 2).row, 'buildDocLane 同 x 文档组换行避让')
assert(lane.entries.find((e) => e.index === 0).row === 1 || lane.entries.find((e) => e.index === 2).row === 1, '同 x 两组占用第 0、1 行')
assert(JSON.stringify(laneItems) === laneSnapshot, 'buildDocLane 不修改入参')
assert(buildDocLane(null).entries.length === 0 && buildDocLane('x').rowCount === 0, 'buildDocLane 非法入参返回空结构')
assert(docFilesOf({ files: [{ file: 'a/b/c.md', additions: 3 }, {}, { file: 1 }, { file: '   ' }] }).length === 1, 'docFilesOf 非法条目跳过')
assert(DOC_MAX_SHOWN === 2, 'DOC_MAX_SHOWN 固定为 2')
```

- [ ] **Step 2: 运行断言确认失败**

Run: `node scripts/verify-session-graph.mjs`
Expected: FAIL / SyntaxError（docFilesOf 未导出）

- [ ] **Step 3: 在 `src/utils/sessionGraph.js` 实现**

导出 `DOC_MAX_SHOWN = 2`、`DOC_ROW_HEIGHT = 28`、`DOC_ROW_GAP = 6`、`DOC_GROUP_GAP = 16`；新增 `docFilesOf(node)` 与 `buildDocLane(items)`（按 `opts` 兜底空对象、非数组入参返回空结构，入参不得修改）。`buildDocLane` 逻辑：

1. 归一 items：非对象跳过；有效 `x` = 有限数 `item.x - 15` 否则 0；按 `seq` 升序（非有限按 0）排行为顺序。
2. 每项取有文档者，`shown = docs.slice(0, DOC_MAX_SHOWN)`、`more = docs.length - shown.length`、`total = docs.length`。
3. 行分配：维护每行当前最右缘 `rowRight[]`；从左到右找第一个满足 `rowRight[r] + DOC_GROUP_GAP <= x` 的行，否则新增一行（`rowRight` 初始化为 `-Infinity`）。
4. 输出 `entries`（含 `index,x,row,total,shown,more`）、`total`、`rowCount`。

- [ ] **Step 4: 运行断言确认通过**

Run: `node scripts/verify-session-graph.mjs`
Expected: 全 PASS

- [ ] **Step 5: 记录任务完成（Git 写操作统一交 git_admin，本阶段不提交）**

---

### Task 2: 文档预览弹窗 TaskDocPreviewDialog.vue

**Files:**
- Create: `src/components/session/TaskDocPreviewDialog.vue`
- Modify: `scripts/verify-session-graph-sfc.mjs`

**Interfaces:**
- Consumes: `getOpencodeClient`（`src/api/client.js`）、`renderMarkdown`（`src/utils/sessionMarkdown.js`）
- Produces:
  - props: `modelValue: Boolean`（v-model）、`directory: String`、`docs: Array<{ file, name, additions, deletions }>`、`initialIndex: Number`
  - emits: `update:modelValue`
  - 内部函数 `decodeFileResponse(res)`（沿用 SessionDocsBar 口径）、`openDoc(index)` 带请求序号守卫。

- [ ] **Step 1: 在 `scripts/verify-session-graph-sfc.mjs` 加入组件编译校验与契约断言**

将 `src/components/session/TaskDocPreviewDialog.vue` 加入 SFC 编译检查列表（编译零错误）；断言内容包含：文件名 `TaskDocPreviewDialog.vue` 引用 `getOpencodeClient`、`renderMarkdown`、`client.file.read`、prop `modelValue`/`directory`/`docs`/`initialIndex`、请求序号守卫（`seq`/`latest` 关键字任选其一，与实现一致）、加载/失败/空态文案（加载中、读取失败、暂无文档）、「复制路径」按钮、`html.dark` 覆盖。

- [ ] **Step 2: 运行校验确认失败**

Run: `node scripts/verify-session-graph-sfc.mjs`
Expected: FAIL（TaskDocPreviewDialog.vue 不存在）

- [ ] **Step 3: 实现 `TaskDocPreviewDialog.vue`**

`<el-dialog :model-value="modelValue" @update:model-value="emit('update:modelValue', $event)" width="760px" append-to-body destroy-on-close>`；顶部标题显示 `docs[activeIdx]?.name || '文档预览'` 与完整相对路径，`复制路径` 按钮（`navigator.clipboard.writeText`，失败 `ElMessage.warning`）；左侧文档列表仅 `docs.length > 1` 时渲染；右侧 `v-loading` 预览区用 `v-html` 渲染 `renderMarkdown` 结果；读取前清空旧内容；`absPath` 拼接 `directory` 去尾斜杠 + `/` + `file`（`file` 已是绝对路径 `/` 开头则直接用）；`watch([modelValue, initialIndex, docs])` 打开时按 `initialIndex` 兜底 0 并 `openDoc`；加载/错误/空态分别为「加载中…」「读取失败：{原因}」「暂无文档」；样式带 `html.dark` 覆盖。

- [ ] **Step 4: 运行校验确认通过**

Run: `node scripts/verify-session-graph-sfc.mjs`
Expected: 全 PASS

---

### Task 3: SessionGraphCanvas 渲染文档泳道并接入交互

**Files:**
- Modify: `src/components/session/SessionGraphCanvas.vue`
- Modify: `scripts/verify-session-graph-sfc.mjs`

**Interfaces:**
- Consumes: `buildDocLane`、`TaskDocPreviewDialog.vue`、既有 `view`、`activeIndex`、`selectedIndex`、`activeAgent`、`isDimItem`、`selectTask`、`timelineBaseHeight`、`timelineStyle`、`props.directory`。
- Produces: `docLane` computed、`docLaneTop`、`openDocPreview(entry, docIdx)`、模板 `.sg-doc-lane` 区块。

- [ ] **Step 1: 在 `scripts/verify-session-graph-sfc.mjs` 增加画布契约断言**

断言画布：import `buildDocLane`、import `TaskDocPreviewDialog`、模板含 `.sg-doc-lane`、`输出文档` 标签与总数、`sg-doc-chip`、`+` 折叠按钮、空态文案「本次任务暂无输出文档」、`:class` 含 `is-active` 与 `is-dim`、样式含 `.sg-doc-lane` 与 `html.dark .sg-doc` 覆盖；并断言 `timelineBaseHeight` 计算包含泳道高度、`timelineStyle` 高度仍由 `timelineBaseHeight` 驱动。

- [ ] **Step 2: 运行校验确认失败**

Run: `node scripts/verify-session-graph-sfc.mjs`
Expected: FAIL（缺少 `.sg-doc-lane` 等）

- [ ] **Step 3: 实现泳道**

1. 常量：`DOC_LANE_HEAD_H = 26`、`DOC_LANE_GAP = 14`、`DOC_LANE_BOTTOM_PAD = 12`；`docLane = computed(() => buildDocLane(view.value.items))`；`docLaneHeight = computed(() => DOC_LANE_HEAD_H + Math.max(1, docLane.value.rowCount) * (DOC_ROW_HEIGHT + DOC_ROW_GAP) + DOC_LANE_BOTTOM_PAD)`；`docLaneTop = computed(() => timelineBaseHeight.value + DOC_LANE_GAP)`；`timelineBaseHeight` 改为 `Math.max(TIMELINE_H, axisY + sideSpan(down) + TIMELINE_BOTTOM_PAD) + DOC_LANE_GAP + docLaneHeight`。
2. 模板：在 `.sg-timeline` 内节点循环之后追加上液体 `v-if` 不需要（空态也显示）：

```html
<section class="sg-doc-lane" :style="{ top: docLaneTop + 'px' }" aria-label="输出文档">
  <div class="sg-doc-hd">
    <span class="sg-doc-title">输出文档</span>
    <span class="sg-doc-count">{{ docLane.total }} 篇</span>
  </div>
  <div v-if="docLane.entries.length === 0" class="sg-doc-empty">本次任务暂无输出文档</div>
  <div
    v-for="entry in docLane.entries"
    :key="'doc-' + entry.index"
    class="sg-doc-group"
    :class="{ 'is-active': entry.index === activeIndex, 'is-dim': isDimDocEntry(entry) }"
    :style="{ left: entry.x + 'px', top: entry.row * (DOC_ROW_HEIGHT + DOC_ROW_GAP) + 'px' }"
  >
    <button v-for="(d, di) in entry.shown" :key="d.file" type="button" class="sg-doc-chip" :title="d.file" :aria-label="'预览文档：' + d.file" @click="openDocPreview(entry, di)">
      <span class="sg-doc-name">{{ d.name }}</span>
      <span class="sg-doc-stat"><b class="add">+{{ d.additions }}</b><b class="del">-{{ d.deletions }}</b></span>
    </button>
    <button v-if="entry.more > 0" type="button" class="sg-doc-chip sg-doc-more" :title="'查看全部 ' + entry.total + ' 篇文档'" @click="openDocPreview(entry, docShownCount(entry))">+{{ entry.more }}</button>
  </div>
</section>
<TaskDocPreviewDialog v-model="docPreviewVisible" :directory="directory" :docs="docPreviewDocs" :initial-index="docPreviewIndex" />
```

3. 脚本：`docPreviewVisible = ref(false)`、`docPreviewDocs = ref([])`、`docPreviewIndex = ref(0)`、`docLaneDocList(entryIndex) = computed/getter` 取该任务 `docFilesOf(node)` 全量；`openDocPreview(entry, idx)` 赋值并打开；点击组内空白不处理（click 落在 chip 才预览）；`isDimDocEntry(entry)` 取 `view.value.items.find(it => it.index === entry.index)` 后调用 `isDimItem`（找不到返回 `true`）。
4. 样式：`.sg-doc-lane` 绝对定位 `left: 0; right: 0`（实际宽度由 `.sg-timeline` 决定），顶部虚线分隔，组宽 188px，chip 高 28px 单行省略，`is-active` 用主色描边，`is-dim { opacity: .4 }`；`html.dark` 覆盖分隔线/文字/chip 底；不改既有节点样式。

- [ ] **Step 4: 运行全部校验**

Run: `node scripts/verify-session-graph.mjs && node scripts/verify-session-graph-sfc.mjs && node scripts/verify-session-conversation-sfc.mjs && node scripts/verify-workbench-sfc.mjs`
Expected: 全 PASS

- [ ] **Step 5: 构建与页面验证**

Run: `npm run build`
Expected: 构建通过（exit 0）

Run: 用浏览器（现有 CDP/agent-browser 工具或 curl 5173）确认 `/workbench` 页面返回 200 且时间线面板渲染 `输出文档` 标签；不重启 dev server（5173 端口 HMR 自动生效）。

---

## 交付

- 实现完成后由 CTO 汇总证据（各 verify 输出、构建结果），按任务单「自动交付：开」调度 git_admin 提交、按历史规则打 tag 并推送。


---

## v1.1 追加（2026-12-28）：文档预览弹窗放大到窗口 80%

- [x] `src/components/session/TaskDocPreviewDialog.vue`：`el-dialog` 改 `width="80vw"` 并加 `top="10vh"`；`:global(.tdpd-dialog)` 设 `height: 80vh; max-height: 80vh; display: flex; flex-direction: column; margin-bottom: 0`；`:global(.tdpd-dialog .el-dialog__header)` `flex: none`、`:global(.tdpd-dialog .el-dialog__body)` `flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden`。
- [x] `.tdpd-body` 改 `flex: 1; min-height: 0; height: 100%; overflow: hidden`；`.tdpd-list` / `.tdpd-view` 改 `height: 100%; max-height: none`；`.tdpd-view` 正文字号 14px。
- [x] 验证：`node scripts/verify-session-graph-sfc.mjs` 280 PASS / 0 FAIL；全量 verify 28 个通过（2 个既有环境性失败不变）；`npm run build` 退出码 0；CDP `cdp-doc-dialog.mjs` 6 PASS / 0 FAIL（1400×1000 视口下弹窗 1120×800、距顶 100、左 140、主体 727 高、列表/预览 100% 高可滚、字号 14px）；截图 v112-docdialog-light/dark.png。
- [x] 文档升级 v1.1 并同步复制到 `project_doc/AgentManangeUI/`。
