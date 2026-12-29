# 时间线最新会话自动折叠与点击展开 Implementation Plan

> 版本：v1.3（2026-12-28）
>
> **For agentic workers:** 按任务顺序执行。步骤使用 `- [x]` 标记完成。

**Goal:** 让时间线上方最新会话内容超出两行自动折叠，点击展开全部，点击其它区域自动折叠回去。

**Architecture:** 在 `SessionGraphCanvas.vue` 内维护 `rootLatestOverflow` 与 `rootLatestExpanded` 两个本地状态，通过量测正文滚动高度判断是否溢出；点击展开、捕获阶段全局点击与 Esc 键收起；样式上展开态取消 `-webkit-line-clamp`。

**Tech Stack:** Vue 3 SFC、Vite、Node 直跑校验脚本、CDP 组件实测。

**Spec:** `docs/superpowers/specs/2026-12-28-latest-message-fold-design.md`

## Global Constraints

- 全程简体中文注释与文案。
- 不新增后端接口、不落库、不改数据库。
- 全局事件监听必须在 `onBeforeUnmount` 成对移除。
- 验证入口：`node scripts/verify-session-graph.mjs`、`node scripts/verify-session-graph-sfc.mjs`、全量 `scripts/verify-*.mjs`、`npm run build`、CDP 组件实测。

---

### Task 1: 模板与样式

**Files:**
- Modify: `src/components/session/SessionGraphCanvas.vue`
- Modify: `scripts/verify-session-graph-sfc.mjs`

- [x] `.sg-root-latest` 增加 `ref`、`is-expandable`、`is-expanded` 类、点击与 Enter/Space 展开绑定、`aria-expanded` 与 `role`、展开/收起提示文案。
- [x] 展开态取消两行截断；可展开态光标与悬停边框反馈；暗色主题同步。
- [x] 更新 SFC 契约断言。

### Task 2: 溢出量测与展开收起逻辑

**Files:**
- Modify: `src/components/session/SessionGraphCanvas.vue`

- [x] 新增 `rootLatestRef`、`rootLatestTextRef`、`rootLatestOverflow`、`rootLatestExpanded`。
- [x] 新增 `measureRootLatestOverflow`、`expandRootLatest`、`collapseRootLatest`、`onRootLatestDocClick`、`onRootLatestDocKeydown`。
- [x] 挂载、resize、正文变化后重新量测；切换根节点重置状态；卸载移除全局监听。
- [x] 更新 SFC 契约断言。

### Task 3: 验证与文档归档

- [x] `node scripts/verify-session-graph.mjs` 通过。
- [x] `node scripts/verify-session-graph-sfc.mjs` 通过。
- [x] 全量 `scripts/verify-*.mjs` 仅保留既有 `verify-usage-agg.mjs`、`verify-usage-store.mjs` 环境性失败。
- [x] `npm run build` 退出码 0。
- [x] CDP 组件实测 12 项全部通过：长文本折叠、点击展开、点击正文内部不收起、点击外部折叠、Enter 展开、Esc 收起、短文本无展开态。
- [x] 设计文档与计划文档复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] 写入当日工作日记与思维片段。

---

### Task 4（v1.1）: 修复展开内容只显示一半

**Files:**
- Modify: `src/components/session/SessionGraphPage.vue`
- Modify: `scripts/verify-session-graph-sfc.mjs`

- [x] `ROOT_MSG_MAX_CHARS` 由 600 改为 0，根会话最新消息不再按字数截断。
- [x] SFC 断言新增 `const ROOT_MSG_MAX_CHARS = 0`，并更新断言说明。
- [x] `verify-session-graph-sfc.mjs` 282 PASS；`verify-session-graph.mjs` 245 PASS；`npm run build` 退出码 0。
- [x] CDP 实测 4 PASS：传 0 返回约 2200 字全文、默认仍截断 600 字、折叠两行 40px、展开全文 480px。
- [x] 文档同步复制到 project_doc，日记与思维片段已更新。

---

### Task 5（v1.2）: 交互调整为再点会话框收起、点其它位置不做操作

**Files:**
- Modify: `src/components/session/SessionGraphCanvas.vue`
- Modify: `scripts/verify-session-graph-sfc.mjs`

- [x] `expandRootLatest` 改为 `toggleRootLatest`（点击会话框在展开与收起间切换）；模板点击、Enter、Space 均绑定 `toggleRootLatest`。
- [x] 移除 `rootLatestRef`、`onRootLatestDocClick` 与 document click 捕获监听；点击其它区域不做操作。
- [x] 提示文案改为「点击展开全部」/「点击收起」；展开态光标改为 pointer。
- [x] 更新 SFC 断言并跑通：`verify-session-graph.mjs` 245 PASS、`verify-session-graph-sfc.mjs` 282 PASS、`npm run build` 退出码 0。
- [x] CDP 实测 10 PASS：展开、再点收起、再点展开、点外部保持展开、正文内部点击切换、Enter 切换、Esc 收起、短文本无效果。
- [x] 文档复制到 project_doc，日记与思维片段已更新。

---

### Task 6（v1.3）: 最新会话正文按 Markdown 渲染后展示

**Files:**
- Modify: `src/components/session/SessionGraphCanvas.vue`
- Modify: `scripts/verify-session-graph-sfc.mjs`

- [x] 引入 `renderMarkdown`，新增 `rootLatestHtml` 计算属性，模板改为 `v-html` 渲染。
- [x] 折叠样式由 `-webkit-line-clamp` 改为 `max-height: calc(1.6em * 2)`，展开态解除；补充 `.sg-root-latest-md` Markdown 排版与暗色样式。
- [x] 更新 SFC 断言（v-html 唯一处、renderMarkdown/rootLatestHtml、max-height 折叠、Markdown 样式）：`verify-session-graph-sfc.mjs` 284 PASS、`verify-session-graph.mjs` 245 PASS。
- [x] 全量 30 个校验脚本 28 通过（既有 `verify-usage-agg.mjs`、`verify-usage-store.mjs` 环境性失败）；`npm run build` 退出码 0。
- [x] CDP 实测 7 PASS：Markdown 结构、无原始符号、折叠 40px、样式生效、展开全文、再点收起、短文本无展开态。
- [x] 文档复制到 project_doc，日记与思维片段已更新。
