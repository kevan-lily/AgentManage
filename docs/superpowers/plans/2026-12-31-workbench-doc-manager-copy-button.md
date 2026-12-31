# 工作台文档管理器预览复制按钮实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 在工作台文档管理器 `ProjectDocsBar.vue` 的即时预览头部与放大弹窗头部各加一个「复制」按钮，复制当前预览文档原文。

**Architecture:** 只改 `src/components/session/ProjectDocsBar.vue`：新增 `canCopy` 计算属性与 `copyPreview()` 函数（复用 `utils/clipboard.js` 的 `copyText` 与 `ElMessage`），模板两处加按钮，样式加 `.docs-copy-btn`。同步在 `scripts/verify-workbench-project-docs-sfc.mjs` 追加契约断言。

**Tech Stack:** Vue 3 `<script setup>`、Element Plus（`el-button` / `ElMessage`）、`utils/clipboard.js`、`@vue/compiler-sfc` 校验脚本。

**Spec:** `docs/superpowers/specs/2026-12-31-workbench-doc-manager-copy-button-design.md`（v1.0）

## Global Constraints

- 全程简体中文；代码注释优先中文；代码关键字、变量名、API 原名保留英文。
- 只改 `ProjectDocsBar.vue` 与 `verify-workbench-project-docs-sfc.mjs`；不改 `TaskDocPreviewDialog.vue`、`SessionDocsBar.vue` 与其他组件。
- 不新增后端接口、不改插件、不写存储、不改数据库。
- 复制内容是 `previewContent` 原文，不复制渲染后 HTML、不复制路径。
- 不执行 git 写操作；不重启 5173 dev server 与 opencode-server。

## Review Focus

1. `previewContent` 是 `> 读取失败：` 或 `> 文件不存在` 开头时按钮禁用，不把提示文本复制出去。
2. `previewTruncated === true` 时复制已加载部分并提示「内容过长，已复制前 256KB」。
3. 未选中文件时即时预览头部不渲染，放大弹窗也打不开，按钮不会出现。
4. 复制失败（`copyText` 返回 false）给 warning 提示，不抛异常。
5. 两处按钮点击都调用 `copyPreview`，行为一致；窄容器头部按钮换行不溢出。

---

### Task 1: 校验断言先行，再改 `ProjectDocsBar.vue`

**Files:**
- Modify: `scripts/verify-workbench-project-docs-sfc.mjs`（汇总前追加断言）
- Modify: `src/components/session/ProjectDocsBar.vue`（模板两处、脚本、样式）

**Interfaces:**
- Consumes: `utils/clipboard.js` 的 `copyText(text): Promise<boolean>`；`ElMessage`（element-plus）；已有 `previewContent`、`previewTruncated` 两个 ref。
- Produces: `canCopy`（computed boolean）、`copyPreview()`（async 函数，无返回值）。

- [x] **Step 1: 在 `scripts/verify-workbench-project-docs-sfc.mjs` 汇总前追加断言**

```js
// ===== 预览复制按钮（2026-12-31）=====
assert(bar.script.includes("from '../../utils/clipboard.js'"), 'ProjectDocsBar 引入 clipboard 工具')
assert(bar.script.includes('copyText'), 'ProjectDocsBar 复用 copyText')
assert(/function copyPreview\(\)/.test(bar.script), '含 copyPreview 函数')
assert(/const canCopy = computed\(/.test(bar.script), '含 canCopy 计算属性')
assert((bar.tpl.match(/@click="copyPreview"/g) || []).length === 2, '即时预览头部与放大弹窗各一处复制按钮')
assert(bar.tpl.includes('title="复制文档内容"'), '复制按钮带 title 提示')
assert(bar.tpl.includes(':disabled="!canCopy"'), '复制按钮在无内容/读取失败时禁用')
assert(bar.script.includes('已复制文档内容'), '复制成功提示文案')
assert(bar.script.includes('内容过长，已复制前 256KB'), '截断场景提示文案')
assert(bar.script.includes('复制失败，请手动选中内容复制'), '复制失败提示文案')
assert(bar.script.includes("previewContent.value.trim()") && bar.script.includes("'> 读取失败：'") && bar.script.includes("'> 文件不存在'"), 'canCopy 排除空白与读取失败/文件不存在提示文本')
assert(bar.src.includes('.docs-copy-btn'), '复制按钮样式类 docs-copy-btn')
```

- [x] **Step 2: 跑校验脚本确认红灯**

Run: `node scripts/verify-workbench-project-docs-sfc.mjs`
Expected: 新增断言报 FAIL（`copyPreview`、`canCopy`、复制按钮、提示文案等），退出码 1。

- [x] **Step 3: 修改 `ProjectDocsBar.vue`**

模板即时预览头部（`.docs-preview-meta` 之后、「放大」按钮之前）插入：

```html
<el-button
  size="small"
  text
  class="docs-copy-btn"
  title="复制文档内容"
  :disabled="!canCopy"
  @click="copyPreview"
>
  <el-icon><DocumentCopy /></el-icon>
  复制
</el-button>
```

模板放大弹窗头部（`.docs-zoom-meta` 内「VSCode 打开」按钮之前）插入同样按钮（`class="docs-copy-btn"`、`title="复制文档内容"`、`:disabled="!canCopy"`、`@click="copyPreview"`）。

脚本：

1. 引入 `DocumentCopy` 图标（`@element-plus/icons-vue`）与 `copyText`（`../../utils/clipboard.js`）。
2. 计算属性：

```js
// 复制可用：有非空白原文，且不是读取失败 / 文件不存在提示文本
const canCopy = computed(() => {
  const text = (previewContent.value || '').trim()
  if (!text) return false
  if (text.startsWith('> 读取失败：') || text.startsWith('> 文件不存在')) return false
  return true
})
```

3. 复制函数：

```js
// 复制当前预览文档原文（截断时提示仅复制前 256KB；失败提示手动复制）
async function copyPreview() {
  if (!canCopy.value) return
  const ok = await copyText(previewContent.value)
  if (!ok) {
    ElMessage.warning('复制失败，请手动选中内容复制')
    return
  }
  if (previewTruncated.value) ElMessage.success('内容过长，已复制前 256KB')
  else ElMessage.success('已复制文档内容')
}
```

样式：

```css
.docs-copy-btn {
  color: var(--am-text-secondary);
}
.docs-copy-btn:hover:not(.is-disabled) {
  color: var(--am-text);
}
```

- [x] **Step 4: 跑校验脚本转绿**

Run: `node scripts/verify-workbench-project-docs-sfc.mjs`
Expected: 全部 PASS，退出码 0。

---

### Task 2: 回归、构建与 CDP 实测

- [x] **Step 1: 回归与构建**

Run: `node scripts/verify-workbench-project-docs-sfc.mjs && node scripts/verify-workbench-sfc.mjs && node scripts/verify-session-graph-sfc.mjs && node scripts/verify-dashboard-sfc.mjs && npm run build`
Expected: 各脚本 PASS，build 成功。

- [x] **Step 2: CDP 实测**

打开 `/workbench`，展开文档管理器，选中一个 .md 文档：
- 断言 `.docs-preview-head` 内存在 `.docs-copy-btn` 且未禁用。
- 拦截/读取 `navigator.clipboard` 或点击后检查 `ElMessage` 出现「已复制文档内容」（可在页面注入 `navigator.clipboard.writeText` 捕获写入文本，断言等于预览原文）。
- 点「放大」打开弹窗，断言 `.docs-zoom-meta` 内存在 `.docs-copy-btn`，点击后同样捕获原文。
- 浅色 / 深色各确认按钮可见（计算颜色非透明、非背景同色）。

- [x] **Step 3: 清理临时脚本与 Chrome profile。**

---

### Task 3: 文档与记录

- [x] **Step 1:** spec 状态改「已实施待验收（2026-12-31）」；plan 全部勾选并追加实施记录。
- [x] **Step 2:** 两份文档复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] **Step 3:** 追加 `~/.config/opencode/amui/notes/2026-12-31.md` 工作日记（段标题带 `[AgentManangeUI]`）；调用 insight.sh 记录（标题以 `[AgentManangeUI]` 开头）。

## 实施记录（2026-12-31）

- Task 1 完成：`scripts/verify-workbench-project-docs-sfc.mjs` 新增 12 条断言先红（69 PASS / 12 FAIL），改完 `ProjectDocsBar.vue` 后转绿（81 PASS / 0 FAIL）。
- 改动点：模板即时预览头部（「放大」之前）与放大弹窗头部（「VSCode 打开」之前）各加「复制」按钮（`class="docs-copy-btn"`、`:disabled="!canCopy"`、`@click="copyPreview"`）；脚本引入 `DocumentCopy` 图标与 `copyText`，新增 `canCopy` 计算属性与 `copyPreview()`；样式新增 `.docs-copy-btn`。
- 实施中修正 1：一次 edit 误删 `openInVscode` 的 catch 结尾，立即恢复后再加 `copyPreview`。
- 实施中修正 2：`canCopy` 用 `(previewContent.value || '').trim()` 防 null，断言同步改为匹配该写法。
- 实施中修正 3（CDP 发现）：390 宽窄容器下预览头部按钮被挤出，给 `.docs-preview-head` 与 `.docs-zoom-meta` 加 `flex-wrap: wrap`，重跑无按钮挤出、页面无横向滚动。
- Task 2 回归：verify-workbench-project-docs-sfc 81/0、verify-workbench-sfc PASS、verify-session-graph-sfc 297/0、verify-dashboard-sfc 24 组件 PASS；`npm run build` 成功（2.06s）。
- CDP 实测（1400×1400 浅色）：展开文档管理器选 `amui-insight-graph.http`，预览头部有「复制」按钮未禁用，点击后捕获剪贴板文本长度 22251、提示「已复制文档内容」；点「放大」后弹窗头部按钮序列 ['复制','VSCode 打开']，点击复制同样捕获 22251 并提示；深色模式按钮文字色 rgb(207,211,220) 可读。
- 溢出实测：1400 与 900 宽预览头部无溢出、按钮在头部内；390 宽页面 `scrollWidth === clientWidth === 390` 无横向滚动，头部换行后复制按钮在头部内（right 316 < head right 352）；390 宽下预览列本身仅 106px 宽，`.docs-preview-meta` 153px 超宽属既有布局压缩（非本次新增按钮导致），已记入遗留。
- 禁用态（读取失败/文件不存在）由校验脚本 `canCopy` 断言覆盖，CDP 未构造失败场景。
- 未执行 git 写操作（未授权）；改动留在工作区待用户验收。
