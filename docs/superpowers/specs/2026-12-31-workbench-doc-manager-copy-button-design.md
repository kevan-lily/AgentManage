---
需求编号: REQ-20261231-WORKBENCH-DOCS-COPY-BUTTON
规格编号: SPEC-20261231-WORKBENCH-DOCS-COPY-BUTTON-V1
版本: v1.1
日期: 2026-12-31
covers: 工作台文档管理器（ProjectDocsBar）预览头部与放大弹窗头部各新增一个「复制」按钮，复制当前预览文档原文
状态: 已实施待验收（2026-12-31）
---

# 工作台文档管理器预览复制按钮设计

## 1. 背景与目标

1.1 工作台任务说明下方的文档管理器（`src/components/session/ProjectDocsBar.vue`）展开后，右侧即时预览头部有「放大」「VSCode 打开」，放大弹窗头部有「VSCode 打开」，两处都没有复制按钮。

1.2 目标：在即时预览头部与放大弹窗头部各加一个「复制」按钮，一键复制当前预览文档的原文。

1.3 用户确认范围：只改文档管理器，不改时间线输出文档泳道的 `TaskDocPreviewDialog`，也不改会话文档弹窗。

## 2. 非目标

2.1 不新增后端接口，不改 RPC 契约，不改插件。

2.2 不复制渲染后的 HTML，不复制文件路径（路径已可从标题悬浮看到）。

2.3 不做复制按钮快捷键绑定、不做多文档批量复制。

## 3. 方案与取舍

3.1 方案 A（选定）：复用现有 `previewContent` 原始文本，新增 `copyPreview()` 函数，两处按钮共用；复制走 `utils/clipboard.js` 的 `copyText`（Clipboard API 优先、失败降级），与 `TaskDocPreviewDialog` 的「复制路径」写法一致。

3.2 方案 B（未选）：复制时重新读一遍文件。需再发一次请求且要处理加载态，对已加载内容无收益。

3.3 方案 C（未选）：复制渲染后的 Markdown HTML。粘贴到编辑器会带 HTML 标签，不是用户要的文档内容。

## 4. 界面规格

4.1 即时预览头部（`.docs-preview-head`）：在「放大」按钮左侧新增 `<el-button size="small" text class="docs-copy-btn">`，文案「复制」，无图标或沿用 Element Plus 图标均可，`title="复制文档内容"`；未选中文件时该头部不渲染，按钮自然不显示。

4.2 放大弹窗头部（`.docs-zoom-meta`）：在「VSCode 打开」左侧新增同样样式的「复制」按钮，`title="复制文档内容"`。

4.3 按钮可用条件：`previewContent` 非空且非读取失败/文件不存在提示文本。读取失败或文件不存在时按钮禁用（`disabled`），或点击时提示无内容；本设计取禁用更直观。

4.4 复制成功提示 `ElMessage.success('已复制文档内容')`；截断场景（`previewTruncated === true`）提示 `ElMessage.success('内容过长，已复制前 256KB')`；失败提示 `ElMessage.warning('复制失败，请手动选中内容复制')`。

4.5 样式：按钮文字用 `--am-text-secondary`，悬停用 `--am-text`，与现有「放大」「VSCode 打开」按钮一致；浅色与深色主题都可读。

4.6 窄容器（容器宽 <860px）下头部按钮自动换行（`.docs-preview-head` 与 `.docs-zoom-meta` 加 `flex-wrap: wrap`），不出现横向滚动。

## 5. 数据与逻辑

5.1 复制文本来源：`previewContent`（当前预览已加载的原文，白名单文档来自 `store.readDoc`，项目文档来自 `client.file.read`）。

5.2 截断状态：白名单文档读接口返回 `res.truncated` 时置 `previewTruncated = true`；项目文档字节数超过 256KB（`PREVIEW_MAX_BYTES`）时截断并置 `previewTruncated = true`。截断时复制的是已加载的前 256KB 文本，并给出对应提示。

5.3 读取失败/文件不存在：`previewContent` 被写成以 `> 读取失败：` 或 `> 文件不存在` 开头的提示文本，此时复制按钮禁用，避免把提示文本当文档内容复制。

5.4 复制失败降级：`copyText` 返回 `false` 时给 warning 提示，不抛异常。

## 6. 接口规格

6.1 不新增接口。

6.2 复用 `utils/clipboard.js` 的 `copyText(text): Promise<boolean>`（Clipboard API 优先，失败降级临时 textarea + execCommand）。

6.3 复用 `ElMessage`（`element-plus`）成功/警告提示。

6.4 不新增对外暴露（组件仍为纯展示 + 内部复制函数）。

## 7. 字段校验规则

7.1 `previewContent` 非字符串时按空串处理，按钮禁用。

7.2 `canCopy` 计算属性：`previewContent` 去空白后非空，且不以 `> 读取失败：`、`> 文件不存在` 开头。

7.3 `copyPreview()` 入口先判 `canCopy`，为假直接返回，不发复制调用。

7.4 `previewTruncated` 仅影响成功提示文案，不影响复制内容本身。

## 8. 落库期望

8.1 无写入：不写文件、不调写接口、不改 localStorage。

8.2 组件卸载守卫 `destroyed` 与 `previewSeq` 竞态逻辑保持不动。

## 9. 数据库设计

9.1 不涉及数据库：无新表、无字段变更、无迁移脚本。

## 10. 文件清单

10.1 修改 `src/components/session/ProjectDocsBar.vue`：模板两处加复制按钮，脚本加 `canCopy` 与 `copyPreview`，样式加按钮对齐样式。

10.2 修改 `scripts/verify-workbench-project-docs-sfc.mjs`：新增断言——含 `copyPreview` 函数、含 `copyText` 导入、预览头部与放大弹窗各一处复制按钮（两处 `@click="copyPreview"`）、`canCopy` 计算属性、截断提示文案、失败提示文案、`docs-copy-btn` 类。

## 11. 验收标准

11.1 工作台展开文档管理器并选中任意文档，右侧预览头部出现「复制」按钮；点击后剪贴板为文档原文，并提示「已复制文档内容」。

11.2 点击「放大」打开弹窗，头部同样有「复制」按钮，点击行为与即时预览一致。

11.3 读取失败或文件不存在时复制按钮禁用。

11.4 超过 256KB 的文档复制后提示「内容过长，已复制前 256KB」。

11.5 浅色与深色主题下按钮可见可点；窄容器无横向滚动。

11.6 `verify-workbench-project-docs-sfc.mjs` 全 PASS，`npm run build` 成功。

## 12. 变更记录

| 版本 | 日期 | 变更 |
| --- | --- | --- |
| v1.0 | 2026-12-31 | 初版，用户确认预览头部与放大弹窗都加、只改文档管理器 |
| v1.1 | 2026-12-31 | 实施完成：头部两处 flex-wrap 修正窄容器按钮挤出；状态改已实施待验收 |
