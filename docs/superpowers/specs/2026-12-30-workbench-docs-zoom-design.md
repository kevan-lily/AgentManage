---
需求编号: REQ-20261230-WORKBENCH-DOCS-ZOOM
规格编号: SPEC-20261230-WORKBENCH-DOCS-ZOOM-V1
版本: v1.0
日期: 2026-12-30
covers: 工作台文档栏右侧预览框头部新增「放大」按钮，点击弹出放大弹窗展示当前文件内容（与预览区同源内容与渲染方式）
状态: 已实施待验收（2026-12-30）
---

# 工作台文档栏预览区放大弹窗规格

## 1. 背景与目标

1.1 用户反馈：右侧预览框面积小，长文档阅读不便，要求在预览框上方加一个按钮，弹窗放大查看。

1.2 目标：预览头部（文件名、路径、大小与创建时间之后、「VSCode 打开」之前）新增「放大」按钮；点击打开放大弹窗，以当前预览内容渲染放大展示，支持滚动阅读与关闭。

1.3 非目标：不新增第三方阅读器；不重新发请求读取文件（直接复用当前 `previewContent` 与渲染状态）；不改变左侧目录树、切套、刷新、缓存、竞态逻辑。

## 2. 接口规格

2.1 不新增、不修改任何后端 RPC 接口。放大弹窗复用组件内已有状态：
- `previewContent`：当前文件文本（来自 `store.readDoc` 或 `file.read`）；
- `previewHtml`：`.md` 经 `renderMarkdown` 生成的 HTML；
- `previewLoading`、`previewTruncated`、`selectedEntry`、`previewPath`、`selectedMeta`、`canOpenVscode`。

2.2 前端新增状态：`zoomVisible = ref(false)`，仅控制弹窗显隐。

2.3 弹窗内容：
- 标题：当前文件名（`selectedEntry.entry.name`），缺失时「文档预览」；
- 顶部信息行：相对路径（`previewPath`）、大小与创建时间（`selectedMeta`）、可选「VSCode 打开」按钮（`canOpenVscode` 为真时）；
- 截断提示：`previewTruncated` 为真时显示「内容过长已截断」警告条；
- 正文区：`isMarkdown` 为真渲染 `.docs-markdown`（`v-html="previewHtml"`），否则原始 `<pre>{{ previewContent }}</pre>`；加载中显示 `v-loading`。

## 3. 字段校验规则

3.1 「放大」按钮仅在有选中文件（预览头部已渲染）时出现；未选文件时不渲染头部，也不出现按钮。

3.2 弹窗尺寸：宽 `76vw`、距顶 `6vh`，高度上限约 `80vh`；正文区内部滚动，超出横向宽的表格/代码块在正文区内横向滚动。

3.3 关闭方式：Element Plus 弹窗自带关闭按钮、点击遮罩、按 Esc；关闭后不改变当前选中文件与预览内容，可再次打开。

3.4 安全口径不变：Markdown HTML 仍由既有 `renderMarkdown` 生成后 `v-html` 渲染，与预览区同源；弹窗不引入任何外部脚本或远程资源。

## 4. 落库期望

不读写数据库、不写 localStorage、不调用写入类 RPC；弹窗显隐状态仅为组件内存状态。

## 5. 数据库设计

不涉及数据库表结构、索引、迁移脚本变更。

## 6. 验收标准

6.1 预览头部出现「放大」按钮（带图标）；点击后出现放大弹窗，标题为当前文件名，正文与预览区内容一致：`.md` 为渲染后 HTML，非 `.md` 为原始文本。

6.2 弹窗关闭后预览区状态不变；切换文件后再点「放大」，弹窗展示新文件内容。

6.3 验证脚本断言更新并通过；`npm run build` 通过；CDP 实测按钮、弹窗打开、Markdown 渲染、非 Markdown 原文、关闭恢复均正常（不点击「VSCode 打开」）。
