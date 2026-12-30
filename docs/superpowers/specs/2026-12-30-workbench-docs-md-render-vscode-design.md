---
需求编号: REQ-20261230-WORKBENCH-DOCS-MD-VSCODE
规格编号: SPEC-20261230-WORKBENCH-DOCS-MD-VSCODE-V1
版本: v1.1
日期: 2026-12-30
covers: 工作台文档栏（方案 2 全宽文件管理器）预览区对 .md 文件格式化渲染后再展示；三套文档（接口文档 / Apollo 配置 / 项目文档）均支持 VSCode 打开
状态: 已实施待验收（2026-12-30）
---

# 工作台文档栏 Markdown 格式化预览与 VSCode 打开规格

## 1. 背景与目标

1.1 用户反馈：工作台右下文档栏预览 `.md` 文件时显示的是原始 Markdown 文本，需要格式化后再展示；同时 `.md` 文档也要支持 VSCode 打开。

1.2 目标一：预览区选中 `.md` 文件时，先按既有 `renderMarkdown`（`marked`，`gfm + breaks`）转成 HTML，再在预览区格式化展示；非 `.md` 文件（`.http`、`.properties`、`.yml`、`.xml`、`.sql` 等）继续按原始文本 `<pre>` 展示。

1.3 目标二：三套文档（接口文档、Apollo 配置、项目文档）都显示「VSCode 打开」按钮并可用。项目文档走 `docs.open` 的 `project` 根（`~/Desktop/WorkStation`，白名单只收 `.md`），相对路径为 `<分组名>/<relPath>`（如 `AgentManangeUI/2026-12-15-xxx.md`）。此前方案 2 因误判「项目文档不在 docs.open 白名单」而关闭了项目文档的 VSCode 打开，本次纠正。

1.4 非目标：不改后端 RPC 契约与白名单（`docs.open` 已支持 `project` 根）；不新增编辑/保存；不改目录树、计数、缓存与竞态逻辑。

## 2. 接口规格

2.1 预览数据来源不变：
- 接口文档 / Apollo 配置：`store.readDoc(rootId, '<group.name>/<relPath>')`，`rootId` 为 `httpfile` / `apollo`，返回 `{ exists, text, truncated }`。
- 项目文档：`getOpencodeClient().file.read({ path: '<group.path>/<relPath>' })`，前端按 `PREVIEW_MAX_BYTES = 256 * 1024` 截断。

2.2 VSCode 打开：
- 统一调用 `store.openDoc(rootId, previewPath)`，`previewPath = '<group.name>/<relPath>'`。
- `rootId`：接口文档 `httpfile`、Apollo 配置 `apollo`、项目文档 `project`。
- 返回 `{ ok, target, message }`：`ok=true` 提示成功；`ok=false` 用 `ElMessage.warning(message || 'VSCode 打开失败')`；异常提示失败原因。
- 后端 `openDocInEditor` 校验顺序：`resolveInAnyRoot` 防穿越 → 目标存在性 → `isDocPath` 白名单（文件按 extensions 校验后缀，隐藏段拒绝）。项目文档全部为 `.md`，满足 `project` 根的 `extensions: ['.md']`。

2.3 格式化渲染：
- 复用 `src/utils/sessionMarkdown.js` 的 `renderMarkdown(text)`（`marked`，`breaks: true, gfm: true`）。
- 模板用 `v-html` 渲染 `previewHtml`（与 `TaskDocPreviewDialog.vue` / `SessionDocsBar.vue` 同一口径）。
- 渲染结果限定在预览区容器内（scoped + `:deep()` 样式），标题、段落、列表、表格、引用、代码块、分隔线、链接适配浅色/深色主题（全部走 `--am-*` 变量）。

## 3. 字段校验规则

3.1 是否按 Markdown 渲染：取选中条目的 `entry.relPath`（或 `entry.name`）小写以 `.md` 结尾判定；为空或非 `.md` 一律按原始文本展示。

3.2 VSCode 打开入口：
- 预览区头部按钮（v1.1 起唯一入口；工具栏不放重复按钮）与放大弹窗内按钮：选中文件即显示（三套均显示）；未选文件或处于占位态不显示。
- `previewRootId` 与 `previewPath` 必须同时非空才发起 `openDoc`，否则直接返回。

3.3 安全边界：前端只传 `rootId` 与根内相对路径（`<分组名>/<relPath>`），后端 `resolveInAnyRoot` 拒绝 `..`、绝对路径、空段与未知 `rootId`；前端不改写、不绕过。

3.4 兼容性：接口文档 `.http` 文件、Apollo `.properties/.yml/.xml/.sql` 文件仍走 `<pre>` 原文展示，但均可 VSCode 打开。

## 4. 落库期望

本次改动不读写任何数据库、不写 localStorage、不调用任何写入类 RPC；所有数据均为实时只读展示。

## 5. 数据库设计

不涉及数据库表结构、索引、迁移脚本变更。

## 6. 验收标准

6.1 预览项目文档 `.md` 文件时，预览区出现渲染后的 HTML 结构（标题、列表、表格等），不再是 `#`、`|` 等原始标记；同时保留 `内容过长已截断` 提示。

6.2 预览接口文档 `.http` 文件时仍为原始文本 `<pre>`，不渲染成 HTML。

6.3 选中三套任意文件后，预览区头部（v1.1 起唯一入口，工具栏不再重复放置）与放大弹窗内出现「VSCode 打开」按钮；点击项目文档的按钮调用 `store.openDoc('project', '<分组名>/<relPath>')`。

6.4 验证脚本断言更新并通过；`npm run build` 通过；CDP 实测确认 `.md` 渲染结构存在且非 `.md` 保持 `<pre>`，项目文档 VSCode 按钮存在（实测不点击，避免真的拉起编辑器）。

## 变更记录

- v1.1（2026-12-30）：用户反馈预览窗与工具栏的「VSCode 打开」重复，移除工具栏按钮；仅保留预览区头部与放大弹窗两个入口（放大弹窗为放大视图的独立入口）。
