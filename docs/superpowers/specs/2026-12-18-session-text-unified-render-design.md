# 会话文本统一渲染与选项改造设计

日期：2026-12-18
状态：已批准，进入实施

## 背景

查看 agent 会话时正文过多，思考过程与工具调用行默认全部展示，干扰阅读。项目页、首页、简报卡共用的会话对话框仍是纯文本，未转换 Markdown、Mermaid 和 openui-lang。选项按钮目前只支持单选，点击即发送。

## 用户已确认的决策

1. 默认隐藏思考过程（reasoning 段）与工具调用行（tool 段），抽屉提供「隐藏思考与工具」开关。
2. 所有会话对话框复用同一套格式渲染。
3. 多选选项通过 ```options 围栏内 `multiple: true` 标记；用户勾选后点击发送，选项文案用「、」拼接回传。
4. 会话抽屉顶部列出本次会话生成或改造过的 Markdown 文档，点击后格式化预览。

## 目标

- 会话抽屉与会话对话框统一走同一套消息流构建与渲染逻辑。
- 默认不展示思考过程与工具调用行，开关可随时恢复完整内容。
- 所有会话对话框支持 Markdown、Mermaid、openui-lang 渲染。
- 选项支持单选与多选，多选需用户确认后发送。
- 会话抽屉顶部展示会话内生成或改造的 Markdown 文档清单，点击可格式化阅读。

## 非目标

- 不修改插件（plugin）与 OpenCode 服务端接口。
- 不处理系统注入文本的特征清洗（本次未确认规则，保持原样渲染）。
- 不给只读会话对话框增加发送能力。
- 不猜历史自由文本是否多选；无显式标记一律按单选处理。
- 会话文档清单基于抽屉已加载的最新 200 条消息提取，超出 200 条的历史部分不保证出现。
- 会话文档清单不覆盖既没有 `snapshot.files`、也不是写类工具产生的 Markdown 文件（例如 shell 重定向生成的文件）。

## 方案

### 1. 共享消息流构建（纯函数）

在 `src/utils/sessionMarkdown.js` 中扩展并统一消息流构建，抽屉与对话框都调用它。

- 选项解析增强：
  - ```options / ```choices / ```choice 围栏语言名后允许附带 `multiple` 或 `multi` 标记，例如 ```options multiple。
  - JSON 正文对象支持 `multiple: true` 字段。
  - 无标记时 `multiple` 为 `false`。
  - 消息结尾短列表兜底解析保持单选，`multiple` 固定为 `false`。
  - 解析结果结构固定为 `{ question, multiple, options: [{ label, value, description, recommended }] }`。
- 新增 `buildChoiceReply(choices, selectedOptions)`：按所选顺序取每项 `value || label`，用「、」拼接成回传文本。
- 把抽屉内联的 flow 构造逻辑抽成共享函数，输入为 `extractMessages` 的结果，输出每条消息的 `flow` 与 `choices`；`flow` 保留 reasoning、tool、text 三类步骤，text 步骤内继续切分 markdown、mermaid、openui-lang。
- 新增可见性判断：`hideNoise = true` 时，reasoning 与 tool 步骤不参与渲染；一条消息没有任何可显示步骤时整条从可见列表剔除。

### 2. 共享渲染组件

新增 `src/components/session/SessionMessageFlow.vue`，负责渲染单条消息的全部可见内容：

- 消息头：角色（用户/助手）与时间。
- 按 flow 顺序渲染：开启隐藏时跳过 reasoning 与 tool；正文分段渲染 Markdown、Mermaid、openui-lang，失败回落原文。
- 选项区：单选按钮（点击发送）；多选复选按钮加「发送已选（n）」按钮。
- 只读模式（会话对话框使用）：选项按钮禁用展示，不触发发送。
- 过期选项（消息之后已有用户发言）与发送中禁用，与现有门禁一致。
- 多选选中状态保存在组件内；可发送状态变为不可发送时清空选中。
- 事件：`pick-choice`，参数为最终要发送的文本。

新增 `src/utils/openuiRender.js`，把 `SessionConversationDrawer.vue` 内联的 openui-lang 渲染逻辑（`ouRenderNode` 等）迁移进去，供共享组件复用；样式随组件迁移到共享组件，保持在 `.session-msg-flow` 根类下，避免影响其它页面。

Mermaid 懒加载与逐节点渲染逻辑一并收进共享组件，按节点 `data-rendered` 标记避免重复绘制。

### 3. 两个调用方改造

`src/components/session/SessionConversationDrawer.vue`：

- 删除内联 openui 渲染与重复的 flow 构造代码，改用共享函数与共享组件。
- 头部新增开关「隐藏思考与工具」，默认开启（值 `true`）。
- 开启隐藏时只渲染可见消息；标题区对话条数按可见消息数展示，并提示已隐藏条数。
- 所有消息都被隐藏时展示空态提示，引导关闭开关查看。
- `pick-choice` 事件复用现有 `onSend` 发送路径：写入 `draft` 后调用 `onSend`。

`src/components/project/SessionMessagesDialog.vue`：

- 删除纯文本模板，改用共享组件渲染。
- 增加同名开关「隐藏思考与工具」，默认开启。
- 只读模式展示选项按钮（禁用），不提供发送。
- 打开时继续按 `time.created` 升序排列，保留现有 200 条提示逻辑。

复用 `SessionMessagesDialog` 的 SessionTimeline、TokenStats、BriefingCard 自动获得统一渲染。

### 4. 会话文档清单与格式化预览

新增 `src/utils/sessionDocs.js`，提供纯函数 `collectSessionDocs(messages, directory)`：

- 数据源优先级：助手消息的 `snapshot.files`（OpenCode 返回的本次消息修改文件清单，数组存在即采用，空数组也视为无修改）；`snapshot.files` 缺失时，才从写类工具调用中兜底提取。写类工具名称匹配 `write`、`edit`、`patch`、`create`、`modify`、`replace`（大小写不敏感），从工具 `state.input` 的 `filePath`、`file_path`、`path` 字段取路径。
- 只保留 `.md` 结尾文件（大小写不敏感）。
- 路径规范化：反斜杠转 `/`，去掉开头 `./`；绝对路径若位于会话目录 `directory` 内则展示为相对路径；相对路径与 `directory` 拼接成读取用绝对路径。
- 按消息时间顺序首次出现去重，返回 `[{ path, absPath, label }]`，`label` 为末段文件名。
- `extractMessages` 增加保留每条消息的 `snapshot`，供文档清单提取使用。

新增 `src/components/session/SessionDocsBar.vue`：

- 位于会话抽屉消息流上方，标题显示「会话文档（N）」，逐个展示文件名按钮（悬浮显示完整路径）。
- 点击文档调用 OpenCode 客户端 `client.file.read({ path: absPath })` 读取字节并解码为 UTF-8 文本，弹窗用既有 `renderMarkdown` 格式化展示；读取失败在弹窗内显示错误原因。
- 文档清单为空时不渲染该区域。

### 5. 安全与边界

- 正文 HTML 继续沿用既有 marked 渲染口径，openui 中除 Text 正文外全部文本插值转义。
- Mermaid 保持 `securityLevel: 'strict'`。
- 选项值做字符串修剪，空值不渲染为可点选项；发送文本沿用用户主动点击产生的既有路径。
- 发送完成后由抽屉重拉消息重建列表，历史选项自动变为过期不可点。

## 涉及文件

- `src/utils/sessionMarkdown.js`（扩展解析与共享 flow 构建）
- `src/utils/sessionmessage.js`（extractMessages 保留 snapshot）
- `src/utils/sessionDocs.js`（新增会话文档清单提取）
- `src/utils/openuiRender.js`（从抽屉迁出）
- `src/components/session/SessionMessageFlow.vue`（新增）
- `src/components/session/SessionDocsBar.vue`（新增）
- `src/components/workbench/SessionConversationDrawer.vue`（改用共享组件、开关与文档栏）
- `src/components/project/SessionMessagesDialog.vue`（改用共享组件与开关）

## 验证

- 使用 `@vue/compiler-sfc` 编译校验两个改动组件与新增组件。
- 新增纯函数校验脚本：多选标记识别（围栏标记与 JSON 字段）、无标记默认单选、回传文本拼接、隐藏过滤结果、文档清单提取（snapshot 优先、工具兜底、路径规范化、去重、非 md 过滤）。
- 回归运行已有 `scripts/verify-session-conversation-sfc.mjs` 与 `scripts/verify-openui-parse.mjs`。
- 测试工程师执行命令并回传输出证据。
