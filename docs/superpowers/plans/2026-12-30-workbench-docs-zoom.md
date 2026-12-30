# 工作台文档栏预览区放大弹窗实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在 `ProjectDocsBar.vue` 右侧预览头部新增「放大」按钮，点击用 `el-dialog` 弹窗放大展示当前文件内容，复用现有 `previewContent` / `previewHtml` / `isMarkdown` 状态。

**Architecture:** 仅改 `src/components/session/ProjectDocsBar.vue`（模板加按钮与放大弹窗、脚本加 `zoomVisible` 状态与图标导入、样式加弹窗全局尺寸与正文滚动）与 `scripts/verify-workbench-project-docs-sfc.mjs`（更新旧「无 el-dialog」断言并新增放大断言）。不改后端、不改数据读取。

**Tech Stack:** Vue 3 `<script setup>` + Element Plus `el-dialog` + `@element-plus/icons-vue`（`FullScreen`）；验证用 Node SFC 断言脚本 + 无头 Chrome CDP。

**Spec:** `docs/superpowers/specs/2026-12-30-workbench-docs-zoom-design.md`

## Global Constraints

- 全程简体中文；代码关键字、变量名、API 原名保留英文。
- 只允许存在一个 `el-dialog`：放大弹窗；预览列表/预览仍不用弹窗。
- 不重新发请求、不改缓存与竞态逻辑、不改后端与 `plugin/`；不执行 git 写操作；不重启 5173 dev server 与 opencode-server。
- CDP 实测不点击「VSCode 打开」按钮。

## Review Focus

1. 放大弹窗正文与预览区内容同源：`.md` 走 `.docs-markdown` `v-html`，非 `.md` 走 `<pre>`。
2. 仅在选中文件时预览头部才出现「放大」按钮；未选文件不出现。
3. 切换文件或刷新后 `previewContent` 变化，弹窗内容随之更新，无残留旧 HTML。
4. 弹窗尺寸在 1400x1300 与窄屏下不溢出视口，正文区内部滚动。

---

### Task 1: 更新验证脚本断言（先红）

**Files:**
- Modify: `scripts/verify-workbench-project-docs-sfc.mjs`

- [x] **Step 1: 替换旧 el-dialog 断言并新增放大断言**

把 `assert(!bar.tpl.includes('<el-dialog'), 'ProjectDocsBar 已移除 el-dialog 弹窗')` 替换为：
```js
assert(
  (bar.tpl.match(/<el-dialog/g) || []).length === 1,
  'ProjectDocsBar 只保留放大弹窗一个 el-dialog'
)
assert(bar.tpl.includes('class="docs-zoom-dialog"'), '放大弹窗类名 docs-zoom-dialog')
```
新增断言：
```js
assert(bar.tpl.includes('放大') && bar.tpl.includes('FullScreen'), '预览头部含「放大」按钮（FullScreen 图标）')
assert(/const zoomVisible = ref\\(false\\)/.test(bar.script), '放大弹窗显隐状态 zoomVisible 默认关闭')
assert(bar.tpl.includes('v-model="zoomVisible"') && bar.tpl.includes('append-to-body'), '放大弹窗由 zoomVisible 控制并挂到 body')
assert(bar.tpl.includes('docs-zoom-body') && bar.src.includes('.docs-zoom-body'), '放大弹窗正文区独立滚动')
assert(bar.tpl.indexOf('放大') < bar.tpl.indexOf('VSCode 打开'), '「放大」按钮位于「VSCode 打开」之前')
```
顶部注释追加「放大弹窗」。

- [x] **Step 2: 跑脚本确认红灯**

Run: `node scripts/verify-workbench-project-docs-sfc.mjs`
Expected: 新增放大断言与 el-dialog 断言 FAIL，其余 PASS。

---

### Task 2: 组件模板与脚本

**Files:**
- Modify: `src/components/session/ProjectDocsBar.vue`

- [x] **Step 1: 模板**

预览头部 `.docs-preview-head` 内、「VSCode 打开」按钮之前加：
```html
<el-button size="small" text title="弹窗放大预览" @click="zoomVisible = true">
  <el-icon><FullScreen /></el-icon>
  放大
</el-button>
```
根容器末尾（`.docs-manager` 之后、根 `</div>` 之前）加放大弹窗：
```html
<!-- 放大预览弹窗：复用当前预览内容与渲染类型（.md 渲染 HTML，其余文本原样） -->
<el-dialog
  v-model="zoomVisible"
  width="76vw"
  top="6vh"
  append-to-body
  destroy-on-close
  class="docs-zoom-dialog"
  :title="zoomTitle"
  aria-label="文档放大预览"
>
  <div class="docs-zoom-content">
    <div class="docs-zoom-meta">
      <span class="docs-preview-path" :title="previewPath">{{ previewPath }}</span>
      <span class="docs-preview-meta">{{ selectedMeta }}</span>
      <el-button v-if="canOpenVscode" size="small" text @click="openInVscode">
        <el-icon><EditPen /></el-icon>
        VSCode 打开
      </el-button>
    </div>
    <el-alert
      v-if="previewTruncated"
      title="内容过长已截断"
      type="warning"
      show-icon
      :closable="false"
      class="docs-preview-truncated"
    />
    <div v-loading="previewLoading" class="docs-zoom-body">
      <div v-if="isMarkdown" class="docs-markdown" v-html="previewHtml"></div>
      <pre v-else>{{ previewContent }}</pre>
    </div>
  </div>
</el-dialog>
```
- [x] **Step 2: 脚本**

1. 图标导入追加 `FullScreen`。
2. 状态：`const zoomVisible = ref(false) // 放大预览弹窗显隐`。
3. 计算属性：`const zoomTitle = computed(() => selectedEntry.value?.entry?.name || '文档预览')`。

---

### Task 3: 样式

**Files:**
- Modify: `src/components/session/ProjectDocsBar.vue` `<style scoped>`

- [x] **Step 1: 追加放大弹窗样式**

```css
/* 放大弹窗：占窗口约 76vw × 80vh，正文区内部滚动 */
:global(.docs-zoom-dialog) {
  display: flex;
  flex-direction: column;
  max-height: 80vh;
  margin-bottom: 0;
}
:global(.docs-zoom-dialog .el-dialog__body) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}
.docs-zoom-content {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 64vh;
}
.docs-zoom-meta {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 0 8px;
  border-bottom: 1px solid var(--am-border-soft);
  font-size: 12px;
  flex-shrink: 0;
}
.docs-zoom-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  margin-top: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--am-bg-soft);
  position: relative;
}
.docs-zoom-body pre {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  color: var(--am-text);
  white-space: pre-wrap;
  word-break: break-word;
}
```

- [x] **Step 2: 跑验证脚本与构建**

Run: `node scripts/verify-workbench-project-docs-sfc.mjs && npm run build`
Expected: 全部 PASS，构建 `built in`。

---

### Task 4: 回归与 CDP 实测

- [x] **Step 1: 回归脚本**：`node scripts/verify-session-graph-sfc.mjs && node scripts/verify-project-docs-sfc.mjs && node scripts/verify-session-graph.mjs` 全部 FAIL 0。
- [x] **Step 2: CDP 实测**：
  1. 展开文档栏，项目文档选中 `.md` 文件，预览头部有「放大」按钮且在「VSCode 打开」之前；
  2. 点「放大」出现弹窗（`.docs-zoom-dialog` 可见），标题为文件名，正文 `.docs-markdown` 存在且含 h1/table 等结构，无 `.el-dialog` 溢出视口；
  3. 关闭弹窗后预览区不变，可再次打开；
  4. 切到接口文档选中 `.http` 文件再点放大，弹窗正文为 `<pre>` 原文、无 `.docs-markdown`；
  5. 不点击「VSCode 打开」。
- [x] **Step 3: 清理临时脚本与 profile**。

---

### Task 5: 文档同步与记录

- [x] spec 状态改「已实施待验收」；计划勾选并附实施记录；两份复制到 `project_doc/AgentManangeUI/`。
- [x] 追加当日日记与 insight。

## Self-Review

- Spec 6.1~6.3 对应 Task 1 断言、Task 2/3 实现、Task 4 实测。
- Review Focus 四条：同源渲染、按钮出现时机、切文件内容同步、视口内滚动均有断言或实测覆盖。

## 实施记录（2026-12-30）

- 改动：ProjectDocsBar.vue 预览头部新增「放大」按钮（FullScreen 图标，排在「VSCode 打开」之前）；新增 zoomVisible 状态、zoomTitle 计算属性与放大弹窗（el-dialog，宽 76vw、距顶 6vh、挂 body、class docs-zoom-dialog，复用 previewContent / previewHtml / isMarkdown / previewTruncated / selectedMeta / canOpenVscode）；新增 :global 弹窗样式与 .docs-zoom-body 滚动区。
- 断言调整：「位于 VSCode 打开之前」改为在 .docs-preview-head 片段内比较顺序（模板工具栏更早出现 VSCode 打开按钮，全模板 indexOf 比较会误报）。
- verify-workbench-project-docs-sfc.mjs：63 项 PASS，FAIL 0（改前红灯 7 项）。
- verify-session-graph-sfc 289/0；verify-project-docs-sfc 43/0；verify-session-graph 245/0；npm run build built in 1.36s。
- CDP 实测（1400x1000）：项目文档选中 md 后预览头部按钮为「放大」「VSCode 打开」；点放大弹窗出现，标题为文件名，rect left 168 / top 60 / 1064x712 完全在视口内，正文 .docs-markdown 含 h1/table/h2/ul、无原始 pre、弹窗内也有 VSCode 打开；关闭后预览区仍在且内容保留，可再次打开；接口文档选中 .http 点放大，弹窗正文为原始 pre、无 .docs-markdown，关闭正常。未点击 VSCode 打开。
