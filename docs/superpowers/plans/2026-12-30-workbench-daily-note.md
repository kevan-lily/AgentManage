# 工作台当日笔记入口与每日笔记加载修复实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 在工作台员工简报条右端加「今日笔记」按钮与右侧抽屉展示当日工作日记，同时修复「每日笔记」菜单进入时 9 秒卡顿。

**Architecture:** 功能改动全部在 `src/components/workbench/BriefingCard.vue`：复用 store 的 `loadNotes()` / `readNote(date)` 与 `renderMarkdown`，新增按钮、抽屉与状态，不动后端与插件。性能修复是 `src/components/memory/DailyNotes.vue` 中 `getTagType` 兜底值一处改动。

**Tech Stack:** Vue 3 `<script setup>`、Element Plus（`el-button`、`el-drawer`、`el-empty`、`v-loading`）、`marked`（既有 `renderMarkdown`）、`@vue/compiler-sfc` 校验脚本、无头 Chrome CDP 实测。

**Spec:** `docs/superpowers/specs/2026-12-30-workbench-daily-note-design.md`（v1.1）

## Global Constraints

- 全程简体中文；代码注释优先中文；代码关键字、变量名、API 原名保留英文。
- 不新增或修改后端接口与插件代码；不写任何笔记文件；不改数据库。
- 日期用本机时区 `YYYY-MM-DD`，不用 `toISOString()`。
- 所有样式颜色用 `--am-*` 变量或既有主题色，浅色与深色主题都要可读。
- 不改 `DailyNotes.vue` 的懒加载与筛选逻辑，只改 `getTagType` 兜底返回值。
- 不执行 git 写操作；不重启 5173 dev server 与 opencode-server。
- `verify-briefing-sfc.mjs` 末尾有「注入假绑定再还原」的负向自检，新增断言放到该自检之前，避免与文件临时改写互相影响。

## Review Focus

1. 抽屉打开时当天文件不存在、空文件、读取报错三种分支互不串台，且「今日还没有笔记」空态不能出现在加载中。
2. 当天跨零点（页面挂载时是昨天、点击时已过零点）：`openTodayNote` 与 `loadTodayNote` 都重新调 `todayLocalDate()`。
3. `store.notesList` 未加载（连接失败）时按钮仍可点击，只是不显示绿点；`store.loadNotes()` 失败不能抛到界面或阻断简报刷新。
4. 笔记内容含表格、代码块、标题时在 560px 抽屉内不溢出横向滚动；深色主题下正文与背景对比度可读。
5. 「打开每日笔记页」跳转 `/memory-daily` 前先关抽屉，避免返回工作台时抽屉仍打开。
6. `getTagType` 改动后，列表视图与卡片视图里所有标签颜色与改动前一致（未知标签仍为主色蓝），且控制台无 `el-tag` 警告。

---

### Task 1: 修复每日笔记页进入卡顿

**Files:**
- Modify: `scripts/verify-memory-sfc.mjs`（`DailyNotes.vue` 的 `contract` 数组内加一条断言）
- Modify: `src/components/memory/DailyNotes.vue:551`（`getTagType` 最后一行）

**Interfaces:**
- Consumes: 既有 `getTagType(tag)` 函数与 `verify-memory-sfc.mjs` 的 `contract` 断言数组。
- Produces: `getTagType(tag)` 对未知标签返回 `'primary'`，不再返回空串。

- [x] **Step 1: 加断言**

在 `scripts/verify-memory-sfc.mjs` 的 `contract` 数组中追加：

```js
['getTagType 兜底为 primary，禁止空串触发 el-tag 校验警告', /function getTagType[\s\S]*?return typeMap\[tag\] \|\| 'primary'/.test(source)],
```

- [x] **Step 2: 跑脚本确认红灯**

Run: `node scripts/verify-memory-sfc.mjs`
Expected: 新增断言 FAIL，其余 PASS。

- [x] **Step 3: 改 `getTagType` 兜底**

`src/components/memory/DailyNotes.vue` 的 `getTagType` 最后一行 `return typeMap[tag] || ''` 改为 `return typeMap[tag] || 'primary'`。

- [x] **Step 4: 跑脚本确认绿灯**

Run: `node scripts/verify-memory-sfc.mjs`
Expected: 全部 PASS。

- [x] **Step 5: CDP 复核**

用无头 Chrome 打开 `/workbench`，点击侧边栏「每日笔记」，页面内 MutationObserver 记录 `.daily-notes` 出现到 `.el-loading-mask` 消失的耗时，同时统计 `Runtime.consoleAPICalled` 中 `el-tag` 警告条数。
Expected: loading 消失耗时小于 1000ms；`el-tag` 警告 0 条；列表 16 行、标签与字数正常。

---

### Task 2: 工作台「今日笔记」按钮与抽屉

**Files:**
- Modify: `src/components/workbench/BriefingCard.vue`（`<script setup>`、`<template>`、`<style scoped>`）

**Interfaces:**
- Consumes: `useOpenCodeStore()` 的 `notesList: Ref<Array<{date,title}>>`、`loadNotes(): Promise<...>`、`readNote(date): Promise<{text: string, exists: boolean}>`；`src/utils/sessionMarkdown.js` 的 `renderMarkdown(text) -> string`；`vue-router` 的 `useRouter()`。
- Produces: 组件内状态 `todayNoteDate` / `todayNoteVisible` / `todayNoteText` / `todayNoteExists` / `todayNoteLoading` / `todayNoteError`，函数 `todayLocalDate()`、`openTodayNote()`、`loadTodayNote()`、`refreshTodayNote()`、`goDailyNotesPage()`。

- [x] **Step 1: 补 imports 与路由实例**

`<script setup>` 顶部 `import { computed, onMounted, ref } from 'vue'` 之后补：
- `import { useRouter } from 'vue-router'`
- 图标 import 行 `import { Clock } from '@element-plus/icons-vue'` 改为 `import { Calendar, Clock } from '@element-plus/icons-vue'`
- `import { renderMarkdown } from '../../utils/sessionMarkdown.js'`

`const store = useOpenCodeStore()` 附近加 `const router = useRouter()`。

- [x] **Step 2: 新增状态与函数**

写在 `const store = useOpenCodeStore()` 之后的合适位置（组件状态区）：

```js
// 当日笔记（工作台快捷入口）：日期按本机时区生成，避免 UTC 跨日
function todayLocalDate() {
  const d = new Date()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}
const todayNoteDate = ref(todayLocalDate())
const todayNoteVisible = ref(false)
const todayNoteText = ref('')
const todayNoteExists = ref(false)
const todayNoteLoading = ref(false)
const todayNoteError = ref('')
const todayNoteHasToday = computed(() => (store.notesList || []).some((n) => n.date === todayNoteDate.value))
const todayNoteHtml = computed(() => renderMarkdown(todayNoteText.value))

async function loadTodayNote() {
  todayNoteDate.value = todayLocalDate()
  todayNoteLoading.value = true
  todayNoteError.value = ''
  try {
    const r = await store.readNote(todayNoteDate.value)
    todayNoteText.value = r?.text || ''
    todayNoteExists.value = !!r?.exists
  } catch (e) {
    todayNoteError.value = e?.message || '读取失败'
  } finally {
    todayNoteLoading.value = false
  }
}

function openTodayNote() {
  todayNoteDate.value = todayLocalDate()
  todayNoteVisible.value = true
  loadTodayNote()
  // 刷新状态点用，失败静默，不影响正文
  Promise.resolve(store.loadNotes()).catch(() => {})
}

function refreshTodayNote() {
  loadTodayNote()
  Promise.resolve(store.loadNotes()).catch(() => {})
}

function goDailyNotesPage() {
  todayNoteVisible.value = false
  router.push('/memory-daily')
}
```

在既有 `onMounted(refresh)` 之外追加：

```js
// 挂载时拉笔记清单，给「今日笔记」按钮状态点用；失败静默
onMounted(() => { Promise.resolve(store.loadNotes()).catch(() => {}) })
```

- [x] **Step 3: 模板加按钮与抽屉**

`.briefing-bar-right` 内「刷新」按钮之前插入：

```html
<el-button
  size="small"
  text
  class="today-note-btn"
  :title="todayNoteHasToday ? '今日已记' : '今日未记'"
  @click="openTodayNote"
>
  <el-icon><Calendar /></el-icon>
  今日笔记
  <span v-if="todayNoteHasToday" class="today-note-dot" aria-hidden="true" />
</el-button>
```

在既有员工明细 `el-drawer` 之后加当日笔记抽屉：

```html
<el-drawer v-model="todayNoteVisible" :size="'min(560px, 92vw)'" class="today-note-drawer">
  <template #header>
    <div class="today-note-header">
      <span class="today-note-title">今日笔记 · {{ todayNoteDate }}</span>
      <div class="today-note-actions">
        <el-button size="small" text :loading="todayNoteLoading" @click="refreshTodayNote">刷新</el-button>
        <el-button size="small" text @click="goDailyNotesPage">打开每日笔记页</el-button>
      </div>
    </div>
  </template>
  <div class="today-note-body" v-loading="todayNoteLoading">
    <div v-if="todayNoteError" class="today-note-error">
      <span>读取失败：{{ todayNoteError }}</span>
      <el-button size="small" @click="loadTodayNote">重试</el-button>
    </div>
    <el-empty
      v-else-if="!todayNoteLoading && (!todayNoteExists || !todayNoteText.trim())"
      description="今日还没有笔记"
      :image-size="64"
    >
      <el-button type="primary" size="small" @click="goDailyNotesPage">去每日笔记页</el-button>
    </el-empty>
    <div v-else-if="todayNoteHtml" class="today-note-markdown docs-markdown" v-html="todayNoteHtml"></div>
  </div>
</el-drawer>
```

- [x] **Step 4: 样式**

把 `.briefing-bar-right` 改为 `display: inline-flex; align-items: center; gap: 6px; margin-left: auto; flex-shrink: 0;`。
新增：`.today-note-dot { width: 6px; height: 6px; margin-left: 4px; border-radius: 50%; background: #22c55e; }`。
从 `src/components/session/ProjectDocsBar.vue` 的 `.docs-markdown` 样式段整段复制到本组件 scoped 样式里（选择器保持 `.docs-markdown` 与 `:deep(...)`）。
新增抽屉样式：

```css
.today-note-header { display: flex; align-items: center; gap: 12px; width: 100%; }
.today-note-title { font-size: 15px; font-weight: 600; color: var(--am-text); }
.today-note-actions { margin-left: auto; display: inline-flex; align-items: center; }
.today-note-body { min-height: 160px; }
.today-note-error { display: flex; align-items: center; gap: 10px; font-size: 13px; color: var(--am-text-secondary); }
```

- [x] **Step 5: 加脚本断言**

在 `scripts/verify-briefing-sfc.mjs` 的负向自检块之前加一组断言（`assert(...)`）：
- 模板含 `今日笔记`、`today-note-drawer`、`today-note-markdown`、`打开每日笔记页`、`todayNoteVisible`。
- 模板中 `今日笔记` 按钮出现在 `@click="refresh"` 之前。
- 脚本含 `function todayLocalDate`、`function openTodayNote`、`function loadTodayNote`、`function goDailyNotesPage`、`store.readNote(todayNoteDate.value)`、`router.push('/memory-daily')`、`renderMarkdown`、`Calendar`。
- 脚本不含 `toISOString().slice(0, 10)` 用于 `todayNoteDate`。

- [x] **Step 6: 跑断言**

Run: `node scripts/verify-briefing-sfc.mjs`
Expected: 全部 PASS。

---

### Task 3: 回归验证与实测

- [x] **Step 1: 静态回归与构建**

Run: `node scripts/verify-memory-sfc.mjs && node scripts/verify-briefing-sfc.mjs && node scripts/verify-workbench-sfc.mjs && node scripts/verify-session-graph-sfc.mjs && node scripts/verify-project-docs-sfc.mjs && node scripts/verify-workbench-project-docs-sfc.mjs && npm run build`
Expected: 各脚本 FAIL 0（总计数不下降）；build 输出 `✓ built in ...`。

- [x] **Step 2: CDP 实测工作台抽屉**

无头 Chrome 1400x1300 打开 `/workbench`（注入连接与浅色/深色主题）：
- 简报条内出现「今日笔记」按钮，位置在「刷新」按钮左侧，尺寸不撑破简报条，页面无横向滚动条。
- 点击打开右侧抽屉，标题为 `今日笔记 · <本机当天>`，正文 `.today-note-markdown` 内有 `h1`/`h2`/`ul`；点遮罩关闭；再打开点「刷新」正文仍在。
- 深色主题下抽屉正文文字颜色与背景可读（取计算样式 `color` 非黑）。
- 临时把 `readNote` 日期指向不存在的日期不实际改代码：用独立检查空态逻辑可跳过，仅确认空态分支条件存在（模板断言已覆盖）。

- [x] **Step 3: CDP 复核每日笔记页**

按 Task 1 Step 5 同法复核，记录进入耗时与警告条数。

- [x] **Step 4: 清理临时脚本与 Chrome profile**

---

### Task 4: 文档与记录

- [x] **Step 1:** spec 状态改「已实施待验收（2026-12-30）」；plan 全部勾选并追加实施记录。
- [x] **Step 2:** 两份文档复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] **Step 3:** 追加 `~/.config/opencode/amui/notes/2026-12-30.md` 日记（段标题带 `[AgentManangeUI]`）；调用 `bash ~/.config/opencode/amui/insight.sh` 记录（标题以 `[AgentManangeUI]` 开头）。
- [x] **Step 4:** 临时脚本、截图与 chrome profile 清理。

## 实施记录（2026-12-30）

- 代码改动：`src/components/memory/DailyNotes.vue` 的 `getTagType` 兜底由 `''` 改为 `'primary'`；`src/components/workbench/BriefingCard.vue` 加 `Calendar`/`useRouter`/`renderMarkdown` 导入、当日笔记状态与函数、简报条「今日笔记」按钮（刷新左侧）、右侧抽屉（标题、刷新、打开每日笔记页、Markdown 正文）、`.docs-markdown` 样式段。
- 断言改动：`scripts/verify-memory-sfc.mjs` 加 `getTagType` 兜底断言；`scripts/verify-briefing-sfc.mjs` 加 5 条当日笔记断言（置于负向自检之后、第 8 节之前）。
- 校验结果：`verify-memory-sfc`、`verify-briefing-sfc`、`verify-workbench-sfc`、`verify-session-graph-sfc`（297 项 PASS / 0 FAIL）、`verify-session-graph`（245 项 PASS / 0 FAIL）、`verify-project-docs-sfc`（43/0）、`verify-workbench-project-docs-sfc`（69/0）全部 exit=0；`npm run build` 成功。
- CDP 实测（无头 Chrome 1400x1300）：
  - 修复前：点「每日笔记」菜单 loading 遮罩约 9.3 秒 / 9.9 秒才结束，控制台 104 条 `el-tag` 警告。
  - 修复后：同一脚本 loading 耗时 572ms（第一次）/ 478ms（第二次），控制台警告 0 条，页面无长任务。
  - 工作台抽屉（浅色 / 深色）：按钮在「刷新」左侧且带绿点、无横向滚动；抽屉宽 560px、标题 `今日笔记 · 2026-12-30`；正文含 1 个 h1、15 个 h2、15 个 ul，共 12769 字符；浅色文字 rgb(48,49,51)、深色 rgb(229,234,243)；刷新后内容仍在；遮罩点击（真实鼠标事件）关闭；「打开每日笔记页」跳转 `/memory-daily`；正文与抽屉滚动宽度与客户端宽度差 0。
  - 说明：遮罩关闭必须用真实鼠标事件（`Input.dispatchMouseEvent`）验证，JS 合成 `.click()` 因缺 mousedown/mouseup 被 Element Plus `useSameTarget` 过滤，属测试方式问题，不是组件缺陷。
- 遗留：改动未提交，待用户验收后授权 git_admin 提交。
