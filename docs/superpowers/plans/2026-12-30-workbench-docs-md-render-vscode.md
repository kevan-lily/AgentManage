# 工作台文档栏 Markdown 格式化预览与 VSCode 打开实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 工作台文档栏预览区对 `.md` 文件用 `renderMarkdown` 格式化展示；三套文档（含项目文档）都支持 VSCode 打开（项目文档走 `docs.open` 的 `project` 根）。

**Architecture:** 仅改 `src/components/session/ProjectDocsBar.vue`（脚本加 `renderMarkdown` 渲染与 `project` 根，模板按是否 Markdown 分支，样式补 Markdown 排版）与 `scripts/verify-workbench-project-docs-sfc.mjs`（断言更新）。后端 `docs.open` 已支持 `project` 根，不改 `plugin/`。

**Tech Stack:** Vue 3 `<script setup>` + marked（既有 `src/utils/sessionMarkdown.js`）+ Element Plus；验证用 Node 断言脚本 + 无头 Chrome CDP。

**Spec:** `docs/superpowers/specs/2026-12-30-workbench-docs-md-render-vscode-design.md`

## Global Constraints

- 全程简体中文；代码关键字、变量名、API 原名保留英文。
- 不改后端 RPC 契约、不改 `plugin/`；不执行 git 写操作；不重启 5173 dev server 与 opencode-server。
- 复用既有 `renderMarkdown`，不另引 Markdown 库。
- CDP 实测不得真的点击「VSCode 打开」按钮（会拉起本机编辑器），只断言按钮存在与调用参数。

## Review Focus

1. 只对 `.md` 渲染 Markdown；`.http` / `.properties` / `.xml` 等仍为 `<pre>` 原文。
2. 切套、清空选中、刷新后文件不存在时，Markdown 渲染状态随 `previewContent` 同步清空，不残留旧 HTML。
3. 三套文档选中文件后工具栏与预览头部均出现「VSCode 打开」；项目文档打开目标相对路径为 `<分组名>/<relPath>`、rootId 为 `project`。
4. 渲染样式在浅色与深色主题下都可读（只使用 `--am-*` 主题变量）。

---

### Task 1: 更新验证脚本断言（先红）

**Files:**
- Modify: `scripts/verify-workbench-project-docs-sfc.mjs`

- [x] **Step 1: 改 VSCode 断言并新增 Markdown 断言**

把原断言 `/canVscode:\s*true/.test(bar.script) && /canVscode:\s*false/.test(bar.script)`（仅 httpfile/apollo 可打开）替换为：
```js
assert(
  (bar.script.match(/canVscode:\s*true/g) || []).length === 3,
  '三套文档均支持 VSCode 打开（canVscode: true × 3）'
)
assert(
  bar.script.includes("id: 'projectDoc', label: '项目文档', rootId: 'project'"),
  '项目文档 VSCode 打开走 docs.open 的 project 根'
)
assert(bar.script.includes("from '../../utils/sessionMarkdown.js'"), '复用既有 renderMarkdown 渲染 Markdown')
assert(bar.script.includes('renderMarkdown(previewContent.value)'), 'Markdown 内容经 renderMarkdown 转 HTML')
assert(/const isMarkdown = computed\\(/.test(bar.script), 'isMarkdown 计算属性按 .md 后缀判定')
assert(bar.tpl.includes('v-html="previewHtml"'), '预览区用 v-html 渲染 Markdown HTML')
assert(bar.tpl.includes('<pre v-else>{{ previewContent }}</pre>'), '非 Markdown 文件仍按原始文本 pre 展示')
assert(bar.src.includes('.docs-markdown :deep(h1)'), 'Markdown 排版样式存在于组件样式')
```
顶部注释追加「md 格式化渲染与三套 VSCode 打开」。

- [x] **Step 2: 跑脚本确认红灯**

Run: `node scripts/verify-workbench-project-docs-sfc.mjs`
Expected: 新增的 8 项 Markdown/VSCode 断言 FAIL，其余旧断言仍 PASS。

---

### Task 2: 修改 `ProjectDocsBar.vue` 脚本与模板

**Files:**
- Modify: `src/components/session/ProjectDocsBar.vue`

- [x] **Step 1: 脚本改动**

1. 引入：`import { renderMarkdown } from '../../utils/sessionMarkdown.js'`。
2. `SECTION_DEFS` 第三项改为 `{ id: 'projectDoc', label: '项目文档', rootId: 'project', canVscode: true }`，注释同步为「三套均走 docs.open：httpfile / apollo / project」。
3. 新增计算属性：
```js
// 是否按 Markdown 格式化渲染：仅 .md 文件
const isMarkdown = computed(() => /\\.md$/i.test(selectedEntry.value?.entry?.relPath || ''))
// Markdown 渲染后的 HTML（非 Markdown 时为空串，模板走 pre 分支）
const previewHtml = computed(() => (isMarkdown.value ? renderMarkdown(previewContent.value) : ''))
```
4. `previewRootId` 注释改为「docs.open 的 rootId（httpfile / apollo / project）」。

- [x] **Step 2: 模板改动**

`docs-preview-body` 内替换为：
```html
<div v-loading="previewLoading" class="docs-preview-body">
  <div v-if="isMarkdown" class="docs-markdown" v-html="previewHtml"></div>
  <pre v-else>{{ previewContent }}</pre>
</div>
```
（`canOpenVscode` 仍取 `selectedEntry.value?.section.canVscode`，三套均为 true；`openInVscode` 逻辑不变，`previewRootId` 与 `previewPath` 已对应 `project` 根与 `<分组名>/<relPath>`。）

---

### Task 3: 补 Markdown 排版样式

**Files:**
- Modify: `src/components/session/ProjectDocsBar.vue` `<style scoped>`

- [x] **Step 1: 在 `.docs-preview-body pre` 之后加 `.docs-markdown` 排版**

要点（全部用 `--am-*` 变量，适配浅色/深色）：
```css
.docs-markdown {
  font-size: 13px;
  line-height: 1.65;
  color: var(--am-text);
  overflow-wrap: break-word;
  word-break: break-word;
}
.docs-markdown :deep(h1),
.docs-markdown :deep(h2),
.docs-markdown :deep(h3),
.docs-markdown :deep(h4) {
  margin: 14px 0 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--am-text);
  line-height: 1.4;
}
.docs-markdown :deep(h1) { font-size: 16px; }
.docs-markdown :deep(p) { margin: 0 0 8px; }
.docs-markdown :deep(ul),
.docs-markdown :deep(ol) { margin: 0 0 8px; padding-left: 20px; }
.docs-markdown :deep(li) { margin: 2px 0; }
.docs-markdown :deep(blockquote) {
  margin: 0 0 8px;
  padding: 4px 10px;
  border-left: 3px solid var(--am-border);
  color: var(--am-text-secondary);
  background: var(--am-bg-card);
}
.docs-markdown :deep(code) {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--am-bg-hover);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}
.docs-markdown :deep(pre) {
  margin: 0 0 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--am-bg-hover);
  overflow-x: auto;
}
.docs-markdown :deep(pre code) { padding: 0; background: transparent; }
.docs-markdown :deep(table) {
  margin: 0 0 8px;
  border-collapse: collapse;
  width: 100%;
  font-size: 12px;
}
.docs-markdown :deep(th),
.docs-markdown :deep(td) {
  padding: 4px 8px;
  border: 1px solid var(--am-border-soft);
  text-align: left;
}
.docs-markdown :deep(th) { background: var(--am-bg-hover); font-weight: 600; }
.docs-markdown :deep(hr) { margin: 12px 0; border: none; border-top: 1px solid var(--am-border-soft); }
.docs-markdown :deep(a) { color: var(--el-color-primary); }
```

- [x] **Step 2: 跑验证脚本与构建**

Run: `node scripts/verify-workbench-project-docs-sfc.mjs && npm run build`
Expected: 断言全部 PASS，构建输出 `built in`。

---

### Task 4: 回归与 CDP 实测

- [x] **Step 1: 跑回归脚本**

Run: `node scripts/verify-session-graph-sfc.mjs && node scripts/verify-project-docs-sfc.mjs && node scripts/verify-session-graph.mjs`
Expected: 全部 FAIL 0。

- [x] **Step 2: CDP 实测**

打开 `/workbench` 展开文档栏，断言：
1. 项目文档选中 `.md` 文件后，`.docs-markdown` 存在且含 `h1`/`table`/`ul` 等渲染结构，`<pre>` 不在预览区出现；
2. 接口文档选中 `.http` 文件后，预览区为 `<pre>`，不出现 `.docs-markdown`；
3. 项目文档选中文件后，工具栏与预览头部都有「VSCode 打开」按钮（不点击）；
4. 切套或收起后重新展开，预览状态与渲染类型随选中文件变化，无残留旧 HTML。

- [x] **Step 3: 清理临时脚本与 profile**

---

### Task 5: 文档同步与记录

- [x] spec 状态改「已实施待验收」；更新旧 spec 第 1.3 条关于项目文档不做 VSCode 打开的说明，指向新 spec。
- [x] 计划勾选步骤；spec 与 plan 复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] 追加当日日记与 insight 记录。

## Self-Review

- Spec 6.1~6.4 分别由 Task 2/3 模板与样式、Task 4 CDP 实测、Task 1 断言覆盖。
- Review Focus 四条：只渲染 `.md`（isMarkdown 判定与 CDP 非 md 实测）、渲染状态清理（`previewContent` 清空即 `previewHtml` 空串）、三套 VSCode 入口与 project 根、样式主题变量。
- 未改后端与缓存/竞态逻辑。

## 实施记录（2026-12-30）

- 改动文件：src/components/session/ProjectDocsBar.vue（引入 renderMarkdown、isMarkdown/previewHtml 计算属性、模板按 .md 分支渲染、projectDoc 的 rootId 改 project 且 canVscode=true、新增 .docs-markdown 主题变量排版），scripts/verify-workbench-project-docs-sfc.mjs（新增 8 项断言）。
- verify-workbench-project-docs-sfc.mjs：57 项 PASS，FAIL 0（改前红灯 8 项）。
- verify-session-graph-sfc 289/0；verify-project-docs-sfc 43/0；verify-session-graph 245/0。
- 构建：npm run build 输出 built in 1.47s。
- 插件：cd plugin && npx vitest run 18 文件 512 用例全部通过；npx tsc --noEmit 退出码 0（docs.test.ts 用例 openDocInEditor(roots, 'project', 'my-app/README.md') 通过，证明 project 根 VSCode 打开路径可行）。
- CDP 实测（无头 Chrome 1400x1300）：
  - 项目文档选中 2026-12-15-agentworkspace-enhance-design.md：.docs-markdown 存在、无原始 pre 分支，渲染出 h1/table/h2/h3/ul/ol/code/pre 标签，工具栏与预览头部均有「VSCode 打开」；
  - 接口文档选中 amui-insight-graph.http：无 .docs-markdown，原始 pre 展示，工具栏与预览头部均有「VSCode 打开」；
  - 切到 Apollo 配置套（空）后：占位与空态出现，.docs-markdown 与原始 pre 均清空；切回项目文档保持占位无残留。
- 未点击「VSCode 打开」以免真的拉起本机编辑器；项目文档打开参数（rootId=project，路径 <分组名>/<relPath>）由插件单测覆盖。
