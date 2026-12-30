---
需求编号: REQ-20261229-WORKBENCH-PROJECT-DOCS
规格编号: SPEC-20261229-WORKBENCH-PROJECT-DOCS-UI-A
版本: v1.0（用户已选定方案 A，含补充条件）
日期: 2026-12-29
covers: 工作台切换任务卡后展示该项目三套文档：接口文档与 Apollo 配置用按钮+弹窗（可预览、可 VSCode 打开），项目文档用任务说明下方折叠栏内目录树
状态: 已选定待实施
---

# 工作台项目文档展示：方案 A（内联折叠栏）细化规格

## 1. 用户已确认的决策

1. 采用方案 A：「任务说明」下方增加「项目文档」内联折叠栏，默认收起（一行摘要），点击展开（2026-12-29 用户确认：文档放在任务说明下面）。
2. 接口文档与 Apollo 配置理论上一个项目只有一份，不做目录树，改成按钮（或图标 chip）展示；点击弹窗查看文件列表/内容，可在弹窗内用 VSCode 打开。
3. 项目文档保留目录树展示（project_doc 下文档多篇，需要逐篇浏览）。
4. 文件点击默认弹窗预览已在方案页中列出，随方案 A 一并采纳。

## 2. 展示位置与范围

- 位置：`SessionGraphPage.vue` 的 `#timeline-meta` 插槽内、任务说明全文面板之后（即任务说明下方，位于时间线卡片顶部、根会话行上方）新增一条折叠栏；渲染条件：`props.embedded` 为真（仅工作台 `/workbench` 显示），非嵌入全屏页不显示。
- 数据绑定：当前任务卡的根会话目录 `rootDirectory`（已有 computed）。任务卡切换 → `rootDirectory` 变化 → 折叠栏刷新。
- 折叠栏收起态（一行）：
  - 左侧：文件夹图标 + 项目名（`rootDirName`）+ 三组摘要按钮：
    - 「接口文档」按钮 + 文件数徽标（无文件时按钮禁用并显示 0；点击弹窗）
    - 「Apollo 配置」按钮 + 文件数徽标（同上；多服务目录时汇总计数）
    - 「项目文档 N 篇」文字 + 展开/收起箭头（点击展开项目文档目录树）
  - 右侧：刷新按钮（重新读取，清缓存）。
- 展开态：仅展开项目文档目录树（三列并排只在方案 A 最初设想里，按用户补充取消其余两列）：
  - 限高 240px 滚动区域，目录可折叠，默认展开第一层。
  - 每行右侧展示文件大小（B/KB/MB，目录不显示大小）与创建时间（YYYY-MM-DD HH:mm，取 DocEntry.ctime，ctime 为 0 时回退 mtime，均无则留空）。
  - 无项目目录 / 未收录项目文档时显示空态「该项目暂未收录项目文档」。
- 空项目目录（`rootDirectory` 为空）：整条折叠栏不渲染。

## 3. 接口文档与 Apollo 配置弹窗

- 接口文档弹窗：
  - 数据：`projectDocs.tree` 返回的 `api.groups[*].entries` 中扩展名为 `.http` 的文件（目录内递归查找该扩展名，最多取前 50 个；其他扩展名不展示）；按 `group.name/relPath` 列表展示文件名。
  - 单文件时直接打开预览视图；多文件时先列文件清单，点击某个进入预览，带返回按钮。
  - 预览内容读取：复用 `docs.read(rootId="httpfile", path="<group.name>/<relPath>")`（api_doc 根在白名单内，`.http` 扩展名允许）。
  - VSCode 打开：复用 `docs.open(rootId="httpfile", path="<group.name>/<relPath>")`；失败时提示 message（不抛错）。
- Apollo 配置弹窗：
  - 数据：`projectDocs.tree` 返回的 `apollo.groups[*]`（可能多个服务目录），列出各 group 的配置文件（扩展名 `.properties/.yml/.yaml/.xml/.sql/.md` 且非隐藏），按 group 分组展示；目录内递归，最多取前 100 个。
  - 点击文件进入预览：`docs.read(rootId="apollo", path="<group.name>/<relPath>")`。
  - VSCode 打开：`docs.open(rootId="apollo", path="<group.name>/<relPath>")`。
  - 无配置：弹窗内显示空态「该项目暂未收录 Apollo 配置」。
- 项目文档目录树：
  - 数据：`projectDocs.tree` 返回的 `projectDoc.groups[*]`（一般 1 个 group），树形展示（目录可展开，文件为叶节点）；文件行右对齐展示文件大小与创建时间（DocEntry.size / DocEntry.ctime）。
  - 点击文件：弹窗预览，读取走 OpenCode server 文件 API `client.file.read`（与现有 `DocumentTree.vue` 预览方案文档同一口径，因为 project_doc 不在 docs.read 白名单）。
  - 该弹窗不提供 VSCode 打开按钮（project_doc 不在 docs.open 白名单，明确说明限制，不伪造可用）。
- 预览弹窗统一组件：标题为文件名，body 为等宽文本区域（保留换行），非 Markdown 文件按纯文本展示；`.md` 可用现有 marked 渲染或纯文本均可，落盘按简单纯文本实现以控制改动面。文件超过 256KB 截断并提示「内容过长已截断」。

## 4. 数据与校验规则

- 复用只读 RPC `projectDocs.tree`：入参 `{ directory }`，字段校验：非空字符串、长度 ≤4096、不得含 `..` 路径段；返回三套 `{ root, groups }`，DocGroup/DocEntry 字段见 `api_doc/AgentManangeUI/amui-insight-graph.http` 第 19.2 节（DocEntry 含 size 文件大小、ctime 创建时间、mtime 修改时间）。
- 前端传参：`rootDirectory` 原样传入；`rootDirectory` 为空不发请求。
- 缓存：按 `directory` 在组件内存缓存读取结果，TTL 30 秒；切换任务卡命中缓存则直接展示；点刷新按钮强制重读。服务端不做落盘缓存。
- 竞态：每次读取带请求序号，晚到的旧响应丢弃；组件卸载后不再赋值。
- 空态与失败：
  - 读取失败：折叠栏内显示「文档读取失败：<原因>」，保留重试按钮，不阻塞画布。
  - 三套文档各自 `groups` 全为 `exists=false`：对应按钮/区域显示空态。
- 点击目录树/按钮不冒泡触发其它交互；折叠栏为只读，不写任何文件。

## 5. 落库期望与数据库设计

- 本功能只读：不写 `taskboard.json`、不写 `projects.json`、不写数据库。
- 数据库设计：无表结构变更、无 SQL。

## 6. 验收标准

1. 工作台（`/workbench`）当前任务卡切换到不同项目时，折叠栏项目名、按钮计数、项目文档树同步刷新；折叠栏位于任务说明下方、根会话行上方。
2. 收起态只占一行；展开后仅显示项目文档目录树（限高 240px 内滚动）。
3. 点「接口文档」按钮弹窗列出 `.http` 文件，可预览（docs.read）并在 VSCode 打开（docs.open）；多文件可切换查看；空态文案正确。
4. 点「Apollo 配置」按钮弹窗按服务目录分组列出配置文件，可预览与 VSCode 打开；多服务目录（如 bitex-kyc → bitex-kyc-gateway / bitex-kyc-provider）全部展示。
5. 项目文档树点击文件弹窗预览（file API 读取）；无 VSCode 打开按钮，不出现假入口。
6. 验证脚本断言通过，`npm run build` 通过；不重启 5173 与 opencode-server。
