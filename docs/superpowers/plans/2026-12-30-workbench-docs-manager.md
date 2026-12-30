# 工作台文档栏方案 2「全宽文件管理器」实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把工作台任务说明下方的 `ProjectDocsBar.vue` 重做为方案 2「全宽文件管理器」：收起态单行摘要条，展开态左右分栏（左目录树带文件大小与创建时间、右即时预览、顶部三套文档切换/面包屑/VSCode 打开），移除三个 `el-dialog` 弹窗。

**Architecture:** 只改一个前端组件 `src/components/session/ProjectDocsBar.vue`（模板、脚本、样式全部重写），数据继续来自只读 RPC `projectDocs.tree` 与现有预览通道（`store.readDoc` / `client.file.read` / `store.openDoc`）。响应式用 CSS 容器查询。验证脚本 `scripts/verify-workbench-project-docs-sfc.mjs` 同步改为新结构断言，最后用 CDP 实测位置与交互。

**Tech Stack:** Vue 3 `<script setup>` + Element Plus 图标 + Vite；验证用 Node 脚本（`@vue/compiler-sfc`）+ 无头 Chrome CDP。

**Spec:** `docs/superpowers/specs/2026-12-30-workbench-docs-manager-design.md`

## Global Constraints

- 全程简体中文：注释、文案、报告、提交信息一律简体中文；代码关键字、变量名、API 原名保留英文。
- 组件位置不变：`SessionGraphPage.vue` 的 `#timeline-meta` 插槽内、任务说明全文面板之后；仅 `props.embedded && rootDirectory` 时渲染；父级 `.sg-docs-bar { margin: 0 14px 12px }` 不动，组件根元素不再自带 margin。
- 不改后端 RPC 契约：复用 `projectDocs.tree`、`docs.read`、`docs.open`、OpenCode server `file.read`；不改 `plugin/` 任何文件。
- VSCode 打开仅接口文档（rootId=`httpfile`）与 Apollo 配置（rootId=`apollo`）提供；项目文档（project_doc 不在 `docs.open` 白名单）不显示、不提供。
- 预览截断阈值 `PREVIEW_MAX_BYTES = 256 * 1024`；组件内存缓存 `CACHE_TTL = 30 * 1000`；请求序号 `requestSeq` 与卸载标志 `destroyed` 保留；新增预览请求序号 `previewSeq`。
- 计数口径：每套 `fileCount` = 该套 `exists=true` 的 groups 的 `fileCount` 之和；树原样展示 `projectDocs.tree` 的 group 目录树，不按扩展名过滤。
- 子代理不得重启 5173 dev server 与 opencode-server；不执行 git 写操作（未授权 git_admin）。

## Review Focus

1. 树行点击：目录行只切换折叠，不得触发文件预览；文件行才选中预览。
2. 预览并发竞态：快速连点两个文件，晚到的旧响应不得覆盖新选中文件的内容。
3. 切换套（tab）：右侧必须立刻清空上一套的选中行、预览内容与面包屑路径，回到占位提示。
4. 刷新（`reload`）后：当前选中文件若已不存在（被移动/删除），选中与预览清空；文件仍在则重读预览；当前套保留。
5. 空套与失败态：某套 fileCount 为 0 时左树显示空态文案，不渲染空树；`project_doc` 永远不出现 VSCode 打开入口。

---

### Task 1: 把验证脚本改为新结构断言（先红）

**Files:**
- Modify: `scripts/verify-workbench-project-docs-sfc.mjs`（保留第 1~2 节：ProjectDocsBar 存在且编译零错误、SessionGraphPage 挂载位置与 `.sg-docs-bar` 样式断言；重写第 3~6 节）

**Interfaces:**
- Consumes: 脚本内既有 `inspectSfc(relPath)` 帮助函数与 `assert(cond, msg)`。
- Produces: 新断言集合（见下），供 Task 2/3 变绿。

- [x] **Step 1: 把第 3~6 节断言替换为方案 2 结构断言**

第 3 节（收起/展开结构与文案）：
```js
// 摘要条：标题「文档」、三套标签、展开按钮、刷新、错误重试、空态/截断文案
for (const text of ['文档', '接口文档', 'Apollo 配置', '项目文档', '展开文件管理器', '收起', '刷新', '内容过长已截断', '文档读取失败：']) {
  assert(bar.tpl.includes(text), `ProjectDocsBar 模板含「${text}」文案`)
}
assert(bar.tpl.includes('在左侧选择文件查看内容'), 'ProjectDocsBar 右栏含未选文件占位文案')
assert(!bar.tpl.includes('<el-dialog'), 'ProjectDocsBar 已移除 el-dialog 弹窗')
assert(!bar.tpl.includes('返回列表'), 'ProjectDocsBar 已移除弹窗预览的「返回列表」')
```
第 4 节（数据读取与缓存/竞态）：保留 `CACHE_TTL = 30 * 1000`、`cacheMap`、`loadTree({ force: true })`、`rpc.projectDocsTree(props.directory)`、`requestSeq`、`destroyed` 原断言，新增：
```js
assert(bar.script.includes('previewSeq'), 'ProjectDocsBar 预览请求序号守卫（previewSeq）')
assert(bar.script.includes('fileCount'), 'ProjectDocsBar 计数口径用 group.fileCount')
```
第 5 节（三套读取链路）：
```js
assert(bar.script.includes("store.readDoc(rootId, path)"), '接口/Apollo 预览走 store.readDoc')
assert(bar.script.includes("store.openDoc(rootId, previewPath.value)"), 'VSCode 打开走 store.openDoc')
assert(bar.script.includes('getOpencodeClient') && bar.script.includes('.file.read({ path: absolutePath })'), '项目文档预览走 OpenCode file.read')
assert(bar.script.includes("id: 'api'") && bar.script.includes("id: 'apollo'") && bar.script.includes("id: 'projectDoc'"), '三套文档 sections 定义齐全')
assert(/canVscode:\s*true/.test(bar.script) && /canVscode:\s*false/.test(bar.script), '仅 httpfile/apollo 可 VSCode 打开')
```
第 6 节（交互形态与样式）：
```js
assert(/const expanded = ref\(false\)/.test(bar.script), 'ProjectDocsBar 默认收起（expanded 初始 false）')
assert(bar.script.includes("activeSection = ref('')") || bar.script.includes("activeSection = ref('projectDoc')"), 'activeSection 状态存在')
assert(bar.script.includes("'projectDoc'") && bar.script.includes('ensureActiveSection'), '默认套优先项目文档（ensureActiveSection）')
assert(bar.script.includes('PREVIEW_MAX_BYTES = 256 * 1024'), '预览截断阈值 256KB')
assert(bar.tpl.includes('class="pd-tree-size"') && bar.tpl.includes('formatFileSize(node.entry.size)'), '左树文件行展示大小')
assert(bar.tpl.includes('class="pd-tree-time"') && bar.tpl.includes('formatCreateTime(node.entry)'), '左树行展示创建时间')
assert(bar.script.includes("from '../../utils/docMeta.js'"), '复用 docMeta 格式化工具')
assert(bar.tpl.includes('docs-tab') && bar.tpl.includes('docs-breadcrumb'), '工具栏含分段切换与面包屑')
assert(bar.tpl.includes('is-selected') && bar.tpl.includes('selectedKey'), '选中文件行高亮')
assert(bar.src.includes('@container (max-width: 860px)'), '容器宽度 <860px 改上下布局')
assert(/\.docs-body\s*\{[^}]*height:\s*300px/.test(bar.src), '展开面板主体高 300px（工具栏 40px，总高 340px）')
assert(bar.src.includes('white-space: pre-wrap'), '预览区保留换行（pre-wrap）')
```

- [x] **Step 2: 跑脚本确认红灯**

Run: `node scripts/verify-workbench-project-docs-sfc.mjs`
Expected: FAIL（旧组件仍含 `el-dialog`、缺「展开文件管理器」等），且前两节位置断言仍通过。

- [x] **Step 3: 不提交**（git 写操作未授权，跳过 commit 步骤）

---

### Task 2: 重写 `ProjectDocsBar.vue` 模板与脚本

**Files:**
- Modify: `src/components/session/ProjectDocsBar.vue`（整文件重写 template + script；样式在 Task 3）

**Interfaces:**
- Consumes: `getAmuiRpc()`（`projectDocsTree(directory)`）、`getOpencodeClient()`（`file.read({ path })`）、`useOpenCodeStore()`（`readDoc(rootId, path)`、`openDoc(rootId, path)`）、`src/utils/docMeta.js` 的 `formatFileSize`/`formatCreateTime`。
- Produces（模板与脚本的绑定名）：
  - `sections`：`[{ id: 'api'|'apollo'|'projectDoc', label, rootId: 'httpfile'|'apollo'|'', canVscode: boolean, groups: [{ name, path, fileCount, entries }], fileCount }]`
  - 状态：`expanded`（默认 false）、`activeSection`（默认 `''`，加载后由 `ensureActiveSection` 选默认）、`collapsedDirs`（Set，key=`${sectionId}/${group.name}/${entry.relPath}`）、`selectedKey`、预览状态 `previewPath`/`previewContent`/`previewLoading`/`previewTruncated`/`previewRootId`
  - 计算：`activeSectionDef`、`activeGroups`、`activeSectionLabel`、`activeSectionFiles`、`selectedEntry`、`canOpenVscode`、`breadcrumb`
  - 函数：`openSection(id)`、`switchSection(id)`、`expand()`、`toggleDir(node)`、`selectEntry(section, group, entry)`、`flattenGroupEntries(group, sectionId)`、`initCollapsedDirs()`、`ensureActiveSection()`、`clearSelection()`、`loadPreview(section, group, entry)`、`loadDocPreview(rootId, path)`、`loadProjectDocPreview(group, entry)`、`openInVscode()`、`loadTree({ force })`、`reload()`、`afterTreeLoaded()`

- [x] **Step 1: 重写 `<template>`**

结构顺序（全部在根 `<div class="project-docs-bar" :class="{ 'is-expanded': expanded }" tabindex="-1" @keydown.esc="expanded = false" v-loading="loading">` 内）：
1. 摘要条 `.docs-summary`：
   - 左 `.docs-summary-left`：`<Folder />` 图标 + `<span class="docs-summary-title">文档</span>` + 三枚 `.docs-count-chip` 按钮（`v-for="sec in sections"`，`:class="{ 'is-active': expanded && activeSection === sec.id }"`，`@click="openSection(sec.id)"`，显示 `sec.label` + `<b>{{ sec.fileCount }}</b>`）。
   - 右 `.docs-summary-right`：`loadError` 时显示 `<span class="docs-bar-error" :title="loadError">文档读取失败：{{ loadError }}</span>` + 重试按钮；未展开时 `<el-button size="small" type="primary" plain @click="expand()">展开文件管理器</el-button>`；刷新按钮 `<el-button size="small" text @click="reload" :loading="loading">` 含 `<Refresh />` 与「刷新」。
2. 展开面板 `v-if="expanded"` 的 `.docs-manager`：
   - 工具栏 `.docs-toolbar`：左 `.docs-tabs`（`role="tablist"`，`v-for="sec in sections"` 的 `button.docs-tab`，`:class="{ 'is-active': activeSection === sec.id }"`，`:aria-selected`，`@click="switchSection(sec.id)"`，文案 `{{ sec.label }}` + `.docs-tab-count`）；中 `.docs-breadcrumb`（`{{ breadcrumb }}`，`:title="breadcrumb"`）；右 `.docs-toolbar-right`：`<el-button v-if="canOpenVscode" size="small" @click="openInVscode">` 带 `<EditPen />` 与「VSCode 打开」，`<el-button size="small" text @click="expanded = false">收起</el-button>`。
   - 主体 `.docs-body`：
     - 左栏 `.docs-tree-pane`：`activeSectionFiles === 0` 时 `<el-empty :description="`该项目暂未收录${activeSectionLabel}`" :image-size="56" />`；否则 `.pd-tree-scroll` 内按 `activeGroups` 渲染 `.pd-tree-group`（组标题 `.pd-tree-group-title` 含 `<FolderOpened />`、`group.name`、`{{ group.fileCount }} 篇`），每组 `v-for="(node, idx) in flattenGroupEntries(group, activeSection)"` 渲染 `.pd-tree-row`：`:class="{ 'is-dir': node.entry.isDir, 'is-file': !node.entry.isDir, 'is-selected': selectedKey === node.key }"`、`:style="{ paddingLeft: 8 + node.depth * 16 + 'px' }"`、`@click="node.entry.isDir ? toggleDir(node) : selectEntry(activeSection, group, node)"`；行内保留原树行结构：caret（目录）、`.pd-tree-icon`（FolderOpened/Folder/Document）、`.pd-tree-name`、`.pd-tree-meta` 内 `.pd-tree-size`（`!node.entry.isDir` 时 `formatFileSize(node.entry.size)`）与 `.pd-tree-time`（`formatCreateTime(node.entry)`）。
     - 右栏 `.docs-preview-pane`：未选中时 `.docs-preview-empty` 文案「在左侧选择文件查看内容」；选中时 `.docs-preview-head`（`.docs-preview-name` 文件名、`.docs-preview-path` 显示 `{{ previewPath }}`、`.docs-preview-meta` 显示大小 · 创建时间、`v-if="canOpenVscode"` 的「VSCode 打开」小按钮），`previewTruncated` 时 `<el-alert title="内容过长已截断" type="warning" show-icon :closable="false" class="docs-preview-truncated" />`，`.docs-preview-body` 内 `<pre>{{ previewContent }}</pre>`，容器 `v-loading="previewLoading"`。
3. 模板中不得再出现 `<el-dialog`、`<el-badge`、`返回列表`。

- [x] **Step 2: 重写 `<script setup>`**

要点（其余沿用旧脚本已稳定的实现）：
```js
const SECTION_DEFS = [
  { id: 'api', label: '接口文档', rootId: 'httpfile', canVscode: true },
  { id: 'apollo', label: 'Apollo 配置', rootId: 'apollo', canVscode: true },
  { id: 'projectDoc', label: '项目文档', rootId: '', canVscode: false }
]
```
- 常量只保留 `CACHE_TTL = 30 * 1000`、`PREVIEW_MAX_BYTES = 256 * 1024`；删除 `API_FILE_LIMIT`、`APOLLO_GROUP_LIMIT`、`API_EXTENSIONS`、`APOLLO_EXTENSIONS`。
- `sections` computed：对每个 `SECTION_DEFS` 项从 `tree.value?.[id]?.groups` 取 `g.exists` 的组，映射为 `{ name: g.name, path: g.path, fileCount: g.fileCount ?? 0, entries: g.entries || [] }`；`fileCount = groups.reduce((s, g) => s + g.fileCount, 0)`。空树时三套均 `groups: []`、`fileCount: 0`。
- `expand()`：`expanded.value = true; ensureActiveSection(); if (activeSectionDef.value && activeSection.value) {}`（ensureActiveSection 负责补默认套）。
- `openSection(id)`：`expanded.value = true; if (activeSection.value !== id) switchSection(id); else ensureActiveSection()`。
- `switchSection(id)`：若 `id === activeSection.value` 直接返回；`activeSection.value = id; clearSelection()`。
- `ensureActiveSection()`：`activeSection.value` 非空且在三套内则不改；否则按顺序选：`projectDoc` 有文件 → `projectDoc`；否则第一个 `fileCount > 0` 的套；否则 `'api'`。
- `flattenGroupEntries(group, sectionId)`：key = `${sectionId}/${group.name}/${entry.relPath}`；与旧逻辑一致，仅 `collapsedDirs.value.has(key)` 时不展开子层。
- `initCollapsedDirs()`：遍历 `sections.value` 所有组，`depth >= 1` 且有 children 的目录 key 加入新 Set（默认展开第一层）。
- `toggleDir(node)`：同旧实现。
- `selectedEntry` computed：在 `activeGroups.value` 中递归找 `key === selectedKey.value` 的条目，命中返回 `{ section: activeSectionDef.value, group, entry }`，否则 `null`。
- `previewPath` 为选中后 `${group.name}/${entry.relPath}`（api/apollo 与 projectDoc 均用于展示）；projectDoc 读取绝对路径 `${group.path}/${entry.relPath}` 单独拼。
- `breadcrumb` computed：未选文件时 `activeSectionLabel.value`；选中时 `${activeSectionLabel} / ${selectedEntry.group.name} / ${selectedEntry.entry.relPath}`。
- `canOpenVscode` computed：`!!selectedEntry.value?.section.canVscode`。
- `selectEntry(sectionId, group, node)`：`selectedKey.value = node.key; const def = SECTION_DEFS.find(d => d.id === sectionId); await loadPreview(def, group, node.entry)`。
- `clearSelection()`：`selectedKey.value = ''`；`previewSeq += 1`（使在途响应作废）；清空 `previewPath/previewContent/previewTruncated/previewLoading`。
- `loadPreview(def, group, entry)`：先 `const seq = ++previewSeq`，重置 `previewPath = `${group.name}/${entry.relPath}``、`previewContent = ''`、`previewTruncated = false`、`previewLoading = true`；`previewRootId.value = def.rootId`；`def.id === 'projectDoc'` 走 `loadProjectDocPreview(group, entry, seq)`，否则 `loadDocPreview(def.rootId, previewPath.value, seq)`。两个读取函数返回后都先判断 `destroyed || seq !== previewSeq` 再赋值，`finally` 里条件关闭 `previewLoading`。
- `loadDocPreview(rootId, path, seq)`：`const res = await store.readDoc(rootId, path)`；`!res.exists` 时 `previewContent = '> 文件不存在（可能已被移动或删除）：' + path`；`res.truncated` 时 `previewTruncated = true`；`previewContent = res.text`；异常写 `> 读取失败：${e?.message ?? e}`。
- `loadProjectDocPreview(group, entry, seq)`：`absolutePath = `${group.path}/${entry.relPath}``；`(await getOpencodeClient()).file.read({ path: absolutePath })`；`bytes = res?.data ?? res`；`values = Object.values(bytes)`；`values.length > PREVIEW_MAX_BYTES` 时置 `previewTruncated = true` 并截前 `PREVIEW_MAX_BYTES` 字符；否则全文解码 `new TextDecoder().decode(Uint8Array.from(values))`。
- `openInVscode()`：`if (!canOpenVscode.value) return`；`store.openDoc(previewRootId.value, previewPath.value)`；成功 `ElMessage.success('已在本机 VSCode 打开')`，`res?.ok` 为假时 `ElMessage.warning(res?.message || 'VSCode 打开失败')`，异常 `ElMessage.warning('VSCode 打开失败: ' + (e?.message ?? e))`。
- `loadTree({ force })`：沿用旧实现（缓存、requestSeq、destroyed、loadError）；成功后调用 `afterTreeLoaded()`。
- `afterTreeLoaded()`：`initCollapsedDirs()`；`ensureActiveSection()`；若 `selectedKey.value` 非空：重新查 selected 条目（用当前 sections 查找，函数 `findSelectedEntry()`），查到则重载预览（`loadPreview(def, group, entry)`），查不到则 `clearSelection()`。
- `reload()`：`loadTree({ force: true })`。
- `watch(() => props.directory, ...)` 与 `onBeforeUnmount` 保持旧行为。切目录时若已展开：保留 activeSection（不切套？规格 4.5 说切到新项目默认套——按规格：已展开时切到新项目默认套需重置为默认套并清空选中；实现：`onDirectoryChange` 里 `expanded` 保留、`activeSection.value = ''`、`clearSelection()`，由 `ensureActiveSection()` 重选默认套）。
- 删除弹窗相关状态与函数：`apiDialogVisible`、`apiView`、`apolloDialogVisible`、`apolloView`、`projectDocPreviewVisible`、`previewName`、`openApiDialog`、`openApolloDialog`、`openApiPreview`、`openApolloPreview`、`openProjectDocPreview`、`apiFiles`、`apolloGroups`、`projectDocGroups`（组结构由 `sections` 提供）。
- 图标导入：`CaretRight, Document, EditPen, Folder, FolderOpened, Refresh`；移除 `ArrowLeft`。

- [x] **Step 3: 自检编译**

Run: `node -e "const {parse,compileScript,compileTemplate}=require('@vue/compiler-sfc');const fs=require('fs');const src=fs.readFileSync('src/components/session/ProjectDocsBar.vue','utf8');const {descriptor,errors}=parse(src);if(errors.length)throw errors[0];const s=compileScript(descriptor,{id:'bar'});const t=compileTemplate({source:descriptor.template.content,filename:'ProjectDocsBar.vue',id:'bar',compilerOptions:{bindingMetadata:s.bindings}});const e=[...s.warnings||[],...t.errors];if(e.length){console.error(e);process.exit(1)}console.log('SFC 编译通过')"`
Expected: 输出「SFC 编译通过」。

---

### Task 3: 重写 `ProjectDocsBar.vue` 样式（含容器查询）

**Files:**
- Modify: `src/components/session/ProjectDocsBar.vue` `<style scoped>`（重写，删除弹窗与旧条样式）

**Interfaces:**
- Consumes: Task 2 模板中的类名：`docs-summary`、`docs-summary-left`、`docs-summary-title`、`docs-count-chip`、`docs-summary-right`、`docs-bar-error`、`docs-manager`、`docs-toolbar`、`docs-tabs`、`docs-tab`、`docs-tab-count`、`docs-breadcrumb`、`docs-toolbar-right`、`docs-body`、`docs-tree-pane`、`docs-preview-pane`、`docs-preview-empty`、`docs-preview-head`、`docs-preview-name`、`docs-preview-path`、`docs-preview-meta`、`docs-preview-truncated`、`docs-preview-body`；以及既有 `pd-tree-*`、`pd-tree-scroll`。
- Produces: 无（样式层）。

- [x] **Step 1: 写样式**

关键值与约束（全部用项目主题变量，不写死浅色）：
- `.project-docs-bar { position: relative; border: 1px solid var(--am-border-soft); border-radius: 10px; background: var(--am-bg-card); overflow: hidden; container-type: inline-size; }`（根元素不带 margin，间距由父级 `.sg-docs-bar` 提供）。
- `.docs-summary { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 36px; padding: 6px 12px; flex-wrap: wrap; }`
- `.docs-summary-left { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-width: 0; }`；`.docs-summary-title { font-size: 13px; font-weight: 600; color: var(--am-text); }`
- `.docs-count-chip { display: inline-flex; align-items: center; gap: 4px; padding: 2px 9px; border: 1px solid var(--am-border-soft); border-radius: 999px; background: var(--am-bg-soft); font-size: 12px; color: var(--am-text-secondary); cursor: pointer; font: inherit; font-size: 12px; }`；`b { color: var(--am-text); font-variant-numeric: tabular-nums; }`；`:hover { border-color: var(--el-color-primary); color: var(--el-color-primary); }`；`.is-active { background: rgba(64, 158, 255, 0.12); border-color: rgba(64, 158, 255, 0.45); color: var(--el-color-primary); }`。
- `.docs-summary-right { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }`；`.docs-bar-error` 保留旧样式（12px、错误色、max-width 360px、ellipsis）。
- `.docs-manager { border-top: 1px solid var(--am-border-soft); }`；`.docs-toolbar { display: flex; align-items: center; gap: 10px; height: 40px; padding: 0 12px; border-bottom: 1px solid var(--am-border-soft); background: var(--am-bg-soft); }`。
- `.docs-tabs { display: inline-flex; gap: 2px; padding: 2px; border-radius: 8px; background: var(--am-bg-hover); flex-shrink: 0; }`；`.docs-tab { display: inline-flex; align-items: center; gap: 4px; padding: 3px 10px; border: none; border-radius: 6px; background: transparent; font: inherit; font-size: 12px; color: var(--am-text-secondary); cursor: pointer; white-space: nowrap; }`；`.docs-tab.is-active { background: var(--am-bg-card); color: var(--am-text); font-weight: 600; box-shadow: 0 1px 2px rgba(15, 23, 42, 0.1); }`；`.docs-tab-count { font-size: 11px; color: var(--am-text-muted); font-variant-numeric: tabular-nums; }`；`.docs-tab.is-active .docs-tab-count { color: var(--el-color-primary); }`。
- `.docs-breadcrumb { flex: 1; min-width: 0; font-size: 12px; color: var(--am-text-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }`；`.docs-toolbar-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }`。
- `.docs-body { display: flex; height: 300px; }`；`.docs-tree-pane { width: 44%; min-width: 280px; border-right: 1px solid var(--am-border-soft); overflow: hidden; display: flex; flex-direction: column; padding: 6px 6px 6px 8px; }`；`.docs-tree-pane .pd-tree-scroll { height: 100%; max-height: none; overflow-y: auto; }`；`.docs-preview-pane { flex: 1; min-width: 0; display: flex; flex-direction: column; overflow: hidden; }`。
- 预览区：`.docs-preview-empty { flex: 1; display: flex; align-items: center; justify-content: center; font-size: 13px; color: var(--am-text-muted); }`；`.docs-preview-head { display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-bottom: 1px solid var(--am-border-soft); font-size: 12px; flex-shrink: 0; }`；`.docs-preview-name { font-weight: 600; color: var(--am-text); max-width: 40%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`；`.docs-preview-path { flex: 1; min-width: 0; color: var(--am-text-muted); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }`；`.docs-preview-meta { font-size: 11px; color: var(--am-text-muted); white-space: nowrap; font-variant-numeric: tabular-nums; }`；`.docs-preview-truncated { margin: 6px 12px 0; flex-shrink: 0; }`；`.docs-preview-body { flex: 1; overflow: auto; padding: 10px 12px; background: var(--am-bg-soft); }`；`.docs-preview-body pre { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; font-size: 12px; line-height: 1.55; color: var(--am-text); white-space: pre-wrap; word-break: break-word; }`。
- 树行沿用既有 `pd-tree-*` 样式，新增 `.pd-tree-row.is-selected { background: rgba(64, 158, 255, 0.12); }` 与 `.pd-tree-row.is-selected .pd-tree-name { color: var(--el-color-primary); font-weight: 600; }`；`.pd-tree-row` 高 26px，其余保持旧值与 `--am-*` 变量。
- 容器查询：
```css
@container (max-width: 860px) {
  .docs-body { flex-direction: column; height: auto; }
  .docs-tree-pane { width: 100%; min-width: 0; border-right: none; border-bottom: 1px solid var(--am-border-soft); }
  .docs-tree-pane .pd-tree-scroll { height: auto; max-height: 180px; }
  .docs-preview-pane { height: 220px; }
}
```
- 删除旧弹窗样式：`.pd-file-list`、`.pd-apollo-group*`、`.pd-file-row`、`.pd-preview-toolbar`、`.pd-preview-title`、`.pd-preview-note`、`.pd-preview-body-tall` 中不再使用的部分；保留本次仍使用的类。

- [x] **Step 2: 跑验证脚本确认变绿**

Run: `node scripts/verify-workbench-project-docs-sfc.mjs`
Expected: 输出 `共 N 项断言：PASS N，FAIL 0`。

- [x] **Step 3: 构建**

Run: `npm run build`
Expected: 出现 `built in`，无 error。

---

### Task 4: 全量回归与浏览器实测

**Files:**
- Verify only: `scripts/verify-session-graph-sfc.mjs`、`scripts/verify-project-docs-sfc.mjs`、`scripts/verify-session-graph.mjs`、临时 CDP 脚本（放到临时目录，不放仓库）。

- [x] **Step 1: 跑既有验证脚本**

Run: `node scripts/verify-session-graph-sfc.mjs && node scripts/verify-project-docs-sfc.mjs && node scripts/verify-session-graph.mjs`
Expected: 三个脚本全部 `FAIL 0`。
若 project-docs 脚本引用了 `ProjectDocsBar.vue` 旧结构（当前未引用），只改受影响的断言，不改产品代码。

- [x] **Step 2: CDP 实测工作台**

在无头 Chrome 打开 `http://localhost:5173/workbench`（用 `localStorage.amui.connection.v1` 注入服务连接，读 serve.mjs 进程的 `OPENCODE_PASSWORD` 与端口，复用既有 CDP 脚本套路），断言：
1. 折叠态：`.docs-summary` 存在，三个 `.docs-count-chip` 文本含「接口文档」「Apollo 配置」「项目文档」与数字；摘要条在任务说明条下方、根会话行上方。
2. 点「展开文件管理器」：`.docs-manager` 出现；`.docs-tabs` 三个 tab；`.docs-tree-pane` 与 `.docs-preview-pane` 并排（左树 left < 右预览 left，顶部对齐），`.docs-body` 高度 300，工具栏 40。
3. 左树：`.pd-tree-row` 行数 > 0，文件行有 `.pd-tree-size` 与 `.pd-tree-time` 文案（如「13.4 KB」「2026-12-15 11:18」）；点目录行只切换折叠（子行数变化，右侧仍显示占位「在左侧选择文件查看内容」）；点文件行：`is-selected` 高亮，右栏 `.docs-preview-body pre` 出现内容，`.docs-preview-path` 更新。
4. 切 tab 到「接口文档」：右侧回到占位，选中清空；有文件时无 VSCode 打开项直到选中文件；切到「项目文档」选中文件后工具栏与头部都不出现「VSCode 打开」按钮；选中接口文档文件后「VSCode 打开」出现。
5. 刷新按钮：点击后数据重读（loading 生效），选中保留或清空符合 Review Focus 第 4 条。
6. 收起：点「收起」回到摘要条；再次展开保持上次套。

Expected: 6 项全部通过，记录关键坐标与文本样例作为证据。

- [x] **Step 3: 产物清理**

删除临时 CDP 脚本与截图/临时 profile（放在 `/private/var/folders/.../T/opencode/timeline-verify` 下）；确认 `git status` 只新增/修改了计划内文件（只读查看，不得 git 写）。

---

### Task 5: 文档同步与记录

**Files:**
- Modify: `docs/superpowers/specs/2026-12-30-workbench-docs-manager-design.md`（状态改「已实施待验收」）
- Modify: `docs/superpowers/plans/2026-12-30-workbench-docs-manager.md`（勾选步骤）
- Sync: `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/2026-12-30-workbench-docs-manager-design.md`、`-plan.md`
- Append: `/Users/lizhengkai/.config/opencode/amui/notes/2026-12-30.md`

- [x] **Step 1: 更新 spec 状态并同步 project_doc**
- [x] **Step 2: 在 `docs/superpowers/plans/2026-12-30-workbench-docs-manager.md` 勾选已完成步骤，同步 project_doc 计划副本**
- [x] **Step 3: 追加当日工作日记（今日任务结果 + 证据），写 insight 记录方案 2 落地关键决策**

---

## Self-Review

- Spec 覆盖：挂载位置（不改）、收起态（Task 2/3）、展开态工具栏与分栏（Task 2/3）、交互逻辑 4.1~4.8（Task 2 脚本、Task 4 实测）、接口规格 5（不改后端，复用）、落库与数据库（无变更）、验收标准 7（Task 1~4 断言与实测）、不在范围内 8（不改 plugin、不提供编辑）。全部有对应任务。
- Type 一致性：`sections` 形状、`key` 格式、`previewPath` 含义、`canOpenVscode`/`selectedEntry` 在 Task 2 的 Interfaces 与模板绑定一致。
- Review Focus 5 条：目录点击、预览竞态、切套清空、刷新后文件消失、空态与 VSCode 入口分别由 Task 1 断言 + Task 2 逻辑 + Task 4 CDP 实测覆盖。
- 比例：计划未粘贴整份组件代码，只给结构、签名、断言与 precis 值。

## 实施记录（2026-12-30）

- verify-workbench-project-docs-sfc.mjs：50 项 PASS，FAIL 0。
- verify-session-graph-sfc.mjs：289 项 PASS，0 项 FAIL。
- verify-project-docs-sfc.mjs：43 项 PASS，FAIL 0。
- verify-session-graph.mjs：245 项 PASS，0 项 FAIL。
- 构建：npm run build 输出 built in 1.80s，无错误。
- CDP 实测（无头 Chrome，工作台 1400x1300）：收起态摘要条文案「文档 接口文档 1 Apollo 配置 0 项目文档 41 展开文件管理器 刷新」，top 446 位于任务说明条底部 436 之下、根会话行 496 之上；展开态工具栏 40px、主体 300px，左树 491px 与右预览 625px 并排；项目文档树 41 行，文件行样例「13.4 KB · 2026-12-15 11:18」；点文件后预览 6733 字符、面包屑「项目文档 / AgentManangeUI / 2026-12-15-agentworkspace-enhance-design.md」、无 VSCode 打开；切到接口文档 tab 后选中清空并回占位，选中接口文件后工具栏与头部均出现 VSCode 打开（预览 22252 字符）；刷新后保留选中与预览；收起、Esc 收起后重新展开保留上次套；点摘要条计数 chip 可展开并定位对应套。
- 目录行折叠未获浏览器实测：当前项目文档与 Apollo 配置两套数据均为平铺文件，无目录行样本；折叠逻辑沿用上一轮实现，模板分支由 SFC 断言覆盖。


## 后续变更

- 2026-12-30：用户追加需求「md 文档格式化后再展示，同时支持 VSCode 打开」，已在 plans/2026-12-30-workbench-docs-md-render-vscode.md 实施（三套文档均可 VSCode 打开，项目文档走 docs.open 的 project 根）。

- 2026-12-30：点击摘要条直接展开/收起，展开默认显示接口文档，移除「展开文件管理器」按钮（manager spec v1.3）。
