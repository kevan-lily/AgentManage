# 时间线最新会话自动折叠与点击展开设计

> 需求编号：REQ-2026-12-28-LATEST-MSG-FOLD
> 规格编号：SPEC-2026-12-28-LATEST-MSG-FOLD
> 版本：v1.1（v1.1 于 2026-12-28 追加：修复展开后内容只显示一半——根会话最新会话内容取消 600 字截断，展开可见全文）
> 日期：2026-12-28
> covers：工作台时间线上方「最新会话」区块（SessionGraphCanvas.vue 的 .sg-root-latest）：正文超出两行时自动折叠并显示「点击展开全部」提示；点击区块后向下撑开展示全部会话内容（卡片变高推动下方时间线）；点击区块以外任意区域或按 Esc 键自动折叠回去；内容不超两行时不显示可展开态且点击无效果；v1.1 追加：SessionGraphPage 根会话最新消息 ROOT_MSG_MAX_CHARS 由 600 改为 0（不截断），折叠态仍由 CSS 两行截断控制，展开显示完整会话内容；不新增后端接口、不落库、不改数据库结构

## 背景与目标

用户要求：任务时间线上面的最新会话，如果会话内容太多就自动折叠，点击会话后自动下拉展示全部会话内容，点击其它区域自动折叠回去。

目标：

1. 内容超出两行时保持两行截断，并给出可展开提示。
2. 点击区块展开全文，卡片向下撑开推动时间线，不遮挡其它区域。
3. 点击区块以外的任意区域或按 Esc 键自动收起。
4. 点击正文内部不收起，便于阅读与复制。
5. 内容较短不超两行时不出现可点击样式与提示文案。

## 接口规格

无新增或变更 HTTP/RPC 接口、无新增组件 props/emits。仅 `SessionGraphCanvas.vue` 内部状态与 DOM 交互：

| 状态/方法 | 说明 |
|-----------|------|
| `rootLatestRef` / `rootLatestTextRef` | 最新会话区块与正文元素引用 |
| `rootLatestOverflow` | 正文是否超出两行（决定 `is-expandable` 与提示文案是否显示） |
| `rootLatestExpanded` | 是否处于展开态（决定 `is-expanded` 与提示文案内容） |
| `measureRootLatestOverflow()` | 折叠态比较 `scrollHeight` 与 `clientHeight`；展开态用两行行高阈值判断；不溢出时自动复位展开态 |
| `expandRootLatest()` | 仅溢出且当前折叠时展开；已展开时内部点击不收起 |
| `collapseRootLatest()` | 收起展开态 |
| `onRootLatestDocClick(e)` | 捕获阶段全局点击监听；点击区块外收起，区块内忽略 |
| `onRootLatestDocKeydown(e)` | `Escape` 键收起 |

触发时机：挂载后、窗口 resize、`rootLatest.text` 变化后 `nextTick` 重新量测；切换根节点（`rootNode.id` 变化）时重置展开与溢出状态。

## 字段校验规则

- `rootLatest.text` 为空时不渲染区块。
- 内容不溢出两行时：不添加 `is-expandable`、不渲染提示文案、点击不展开。
- 展开态下内容变短不再溢出时：自动收起并移除可展开态。
- 全局点击监听与键盘监听必须在组件卸载时成对移除。

## 样式口径

- 折叠态 `.sg-root-latest-text` 沿用 `-webkit-line-clamp: 2` 两行截断。
- 展开态 `.sg-root-latest.is-expanded .sg-root-latest-text` 取消截断（`display: block; -webkit-line-clamp: unset; overflow: visible`）。
- `.sg-root-latest.is-expandable` 显示手型光标与悬停边框反馈；`.is-expanded` 恢复默认光标。
- 提示文案 `.sg-root-latest-toggle` 右对齐：折叠态「点击展开全部」，展开态「点击其它区域收起」；暗色主题使用黄色系文字与悬停边框。
- 展开后区块保留 `role="button"`、`tabindex="0"`、`aria-expanded`，支持 Enter/Space 展开。

## 落库期望与数据库设计

无落库、无数据库表结构变更、无 SQL 执行。交互状态仅在浏览器端组件内维护。

## 影响文件

- `src/components/session/SessionGraphCanvas.vue`
- `scripts/verify-session-graph-sfc.mjs`


## v1.1 修复：展开后只显示一半内容

### 现象与根因

用户展开最新会话后看到内容只显示到一半。根因是数据源截断：`SessionGraphPage.vue` 中 `ROOT_MSG_MAX_CHARS = 600`，`lastMessageOf(msgRows, ROOT_MSG_MAX_CHARS)` 会把根会话最新一条消息正文截到 600 字并追加省略号。展开交互本身正常，但展示的文本在进入画布前已被截断。

### 修正

- `ROOT_MSG_MAX_CHARS` 改为 `0`（`lastMessageOf` 约定 0 或非法值不截断），根会话最新消息保留全文。
- 折叠态仍由 `.sg-root-latest-text` 的 `-webkit-line-clamp: 2` 控制两行截断，展开态取消截断展示全文。
- 接口调用参数不变，仍为 `message.list({ sessionID, limit: ROOT_MSG_LIMIT, order: 'desc' })`，网络请求次数与条数不变；`lastMessageOf` 默认 600 字截断口径不变（其他调用方不受影响）。

### 验证

- `node scripts/verify-session-graph-sfc.mjs` 新增 `const ROOT_MSG_MAX_CHARS = 0` 断言。
- CDP 实测 4 项通过：`lastMessageOf(…, 0)` 返回约 2200 字完整正文不截断；默认参数仍按 600 字截断；超长文本折叠态仍只占两行 40px；展开后全文渲染（clientHeight = scrollHeight = 480px，文本长度等于原文长度）。


## v1.2 交互调整：再点会话框收起，点其它位置不做操作

### 调整内容

- 点击会话框在展开与收起之间切换：折叠态点击展开全文，展开态点击收起回两行；内容不超两行时点击无效果。
- 移除 document 捕获阶段的全局点击折叠监听（`onRootLatestDocClick`），点击其它区域不再折叠，也不影响已展开状态。
- 展开态提示文案由「点击其它区域收起」改为「点击收起」；展开态保持手型光标（`.sg-root-latest.is-expanded { cursor: pointer }`），提示可再次点击。
- 键盘 Enter / Space 与点击同口径切换展开收起；Esc 仍可收起（键盘操作，不属于点击其它位置）。

### 验证

- `scripts/verify-session-graph-sfc.mjs` 断言更新为 `@click="toggleRootLatest"`、提示文案「点击收起」、`toggleRootLatest` 取反逻辑、不存在 `onRootLatestDocClick` 与全局 click 监听、keydown 监听成对清理、展开态光标 pointer。
- CDP 实测 10 项通过：点击展开、再点收起、再点展开、点其它区域保持展开、点击正文内部同样切换收起、Enter 切换、Esc 收起、短文本无展开态且点击无效果。


## v1.3 最新会话正文改为 Markdown 渲染展示

### 实现

- 画布引入共享 `renderMarkdown`（`src/utils/sessionMarkdown.js`，marked breaks + gfm，与文档预览、会话消息、验证回执同一口径）。
- 新增计算属性 `rootLatestHtml = computed(() => renderMarkdown(rootLatest.value?.text || ''))`。
- 模板把 `<p>{{ rootLatest.text }}</p>` 改为 `<div ref="rootLatestTextRef" class="sg-root-latest-text sg-root-latest-md" v-html="rootLatestHtml" />`。
- 折叠实现由 `-webkit-line-clamp` 改为 `max-height: calc(1.6em * 2) + overflow: hidden`（Markdown 渲染后是块级子元素，行数截断不可靠）；展开态 `max-height: none; overflow: visible`。
- 新增 `.sg-root-latest-md` 的 Markdown 排版样式（段落、标题、列表、行内代码、代码块、引用、表格、链接、图片、分割线，v-html 内容用 :deep 命中）与暗色覆盖。
- 折叠溢出的量测口径不变：折叠态比较 scrollHeight 与 clientHeight，展开态比较 scrollHeight 与两行行高阈值。

### 安全与边界

- 复用既有 `renderMarkdown` 与项目内会话消息渲染（SessionMessageFlow）、文档预览（TaskDocPreviewDialog）同口径，不新增第三方依赖、不新增接口、不落库。
- 画布内仅最新会话正文一处使用 `v-html`，其余文本仍为插值渲染（SFC 断言约束）。

### 验证

- `scripts/verify-session-graph-sfc.mjs` 284 PASS：断言 renderMarkdown 引入与 rootLatestHtml、v-html 唯一处、max-height 折叠与展开解除、Markdown 排版与暗色样式。
- CDP 实测 7 项通过：Markdown 结构（h3/strong/em/li/pre code/table/blockquote/行内 code）、无原始符号、折叠态 40px 截断、样式生效（h3 13px、pre 深色底）、展开全文保留结构、再点收起、短 Markdown 文本无展开态。
