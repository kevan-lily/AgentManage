# 会话文本统一渲染、选项多选与文档清单实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 会话抽屉与所有会话对话框共用一套消息渲染，默认隐藏思考与工具调用行，选项支持单选/多选，会话抽屉顶部列出会话内 Markdown 文档并可格式化预览。

**Architecture:** 纯函数集中在 `sessionMarkdown.js`、`sessionmessage.js`、`sessionDocs.js`；单条消息渲染收进 `SessionMessageFlow.vue`，openui 渲染从抽屉迁到 `openuiRender.js`，文档清单与预览收进 `SessionDocsBar.vue`；抽屉与会话对话框只负责拉取数据与放置开关。

**Tech Stack:** Vue 3 `<script setup>`、Element Plus、marked、mermaid、`@vue/compiler-sfc`、Node 直跑断言脚本。

**Spec:** `docs/superpowers/specs/2026-12-18-session-text-unified-render-design.md`

## Global Constraints

- 全程简体中文，代码注释优先中文。
- 不修改 `plugin/` 与 OpenCode 服务端接口。
- 子代理不得重启或触碰 dev server（5173 端口）与 opencode-server。
- 不得执行任何 git 写操作；提交由 git_admin 执行。
- 验证脚本为纯 Node 直跑，不依赖服务。

## Review Focus

- `extractMessages` 保留旧字段同时新增 `snapshot`，旧调用方不报错。
- 选项围栏 JSON 同时存在 `multiple: true` 与行格式时，多选标记识别正确；无标记保持单选。
- 隐藏思考与工具后，仅含思考/工具的消息不渲染；仅含选项围栏的消息仍渲染选项。
- 多选在发送中、过期、不可发送时全部禁用，选中状态在不可发送后清空。
- 文档清单提取对 `snapshot.files` 为空数组时不错误回退到工具；非 `.md` 与重复路径不列出；读取失败在弹窗显示原因不崩溃。
- 既有校验脚本 `scripts/verify-session-conversation-sfc.mjs` 中依赖旧模板源码的断言随架构迁移更新，不删除原有行为覆盖。

---

### Task 1: 纯函数层（多选解析、共享 flow、可见性与文档清单）

**Files:**
- Modify: `src/utils/sessionmessage.js`
- Modify: `src/utils/sessionMarkdown.js`
- Create: `src/utils/sessionDocs.js`
- Create: `scripts/verify-session-flow.mjs`

**Interfaces:**
- `extractMessages(list)` 返回项新增 `snapshot: object | null`（取 `m.snapshot || null`），其余字段不变。
- `buildMessageContent(text)` 返回 `{ segments, choices }`，`choices` 为 `null` 或 `{ question: string, multiple: boolean, options: Array<{ label, value, description, recommended }> }`。
- 新增 `buildChoiceReply(choices, selectedOptions): string`：`selectedOptions` 为选项对象数组，按顺序取每项 `String(o.value || o.label || '').trim()`，忽略空值，用「、」连接，全部为空返回空串。
- 新增 `buildMessageFlow(message): object`：入参为 `extractMessages` 返回项，返回 `{ ...message, flow, choices }`。`flow` 步骤为 `{ kind: 'reasoning', text }`、`{ kind: 'tool', name, executed }`（`executed = seg.executed !== false`）、`{ kind: 'text', parts }`（`parts = buildMessageContent(seg.text).segments`）；`choices` 仅助手消息按 `buildMessageContent(texts.join('\n\n')).choices` 解析，用户消息为 `null`。
- 新增 `isMessageVisible(message, hideNoise): boolean`：`hideNoise` 为真时返回 `message.segments.some(s => s.type === 'text')`；否则返回 `message.segments.length > 0`。
- 新增 `collectSessionDocs(messages, directory): Array<{ path: string, absPath: string, label: string }>`：`messages` 为 `extractMessages` 返回数组。每个助手消息：`Array.isArray(m.snapshot?.files)` 时只用该数组；否则从 `m.tools` 中名称匹配 `/(write|edit|patch|create|modify|replace)/i` 的工具段提取 `state?.input` 的 `filePath`、`file_path`、`path` 字段字符串。只保留大小写不敏感 `.md` 结尾路径；反斜杠转 `/`、去掉开头 `./`；绝对路径在 `directory` 内时 `path` 转相对路径，否则 `path` 与 `absPath` 同原值；相对路径 `absPath` 拼 `directory`（`directory` 为空时 `absPath` 为原路径）。按首次出现去重。

- [ ] **Step 1: 写失败断言脚本 `scripts/verify-session-flow.mjs`**

覆盖断言：
- `extractMessages` 带 `snapshot` 时返回同引用，不带时为 `null`。
- 选项解析：`options multiple` 围栏为多选；JSON 对象 `multiple: true` 为多选；普通 options 围栏与兜底列表 `multiple === false`。
- `buildChoiceReply` 两项拼接 `A、B`；带 `value` 用 value；空数组返回 `''`。
- `buildMessageFlow` 生成 reasoning/tool/text 顺序；`isMessageVisible` 在隐藏开启时对纯 reasoning/tool 消息返回 `false`、对有 text 段或仅 options 围栏消息返回 `true`，关闭时对纯 reasoning 消息返回 `true`。
- `collectSessionDocs`：`snapshot.files` 优先且空数组不回退；snapshot 缺失时写类工具兜底、read 工具不计；三种 input 键名；非 md 过滤；路径规范化与相对/绝对转换；两条消息重复路径只出一次且保持首次顺序。

- [ ] **Step 2: 运行脚本确认失败**

运行：`node scripts/verify-session-flow.mjs`
预期：退出码非 0，提示导出函数不存在或断言失败。

- [ ] **Step 3: 实现纯函数**

修改 `sessionmessage.js` 与 `sessionMarkdown.js`，新建 `sessionDocs.js`。围栏解析允许语言名后可选 `multiple|multi` 标记并把结果写入 `choices.multiple`；JSON `multiple === true` 也置真；兜底列表固定单选。

- [ ] **Step 4: 运行脚本确认通过**

运行：`node scripts/verify-session-flow.mjs`
预期：全部 PASS，退出码 0。

---

### Task 2: 共享渲染组件与文档清单组件

**Files:**
- Create: `src/utils/openuiRender.js`
- Create: `src/components/session/SessionMessageFlow.vue`
- Create: `src/components/session/SessionDocsBar.vue`
- Modify: `src/components/workbench/SessionConversationDrawer.vue`（仅迁出 openui 渲染代码，组件接入放 Task 3）

**Interfaces:**
- `openuiRender.js` 导出 `OuNode`（函数式组件，props `node`），行为与抽屉现有 openui 只读渲染一致，样式随使用方根类限定。
- `SessionMessageFlow.vue` props：`message`（Object，必填）、`hideNoise`（Boolean，默认 `true`）、`readonly`（Boolean，默认 `false`）、`canPick`（Boolean，默认 `false`）、`sending`（Boolean，默认 `false`）；emits：`pick-choice`（参数为发送文本）。
- `SessionDocsBar.vue` props：`docs`（Array，默认 `[]`）、`directory`（String，默认 `''`）。

- [ ] **Step 1: 迁出 openui 渲染**

把 `SessionConversationDrawer.vue` 中 openui 渲染函数、`OuNode` 与相关 Element Plus 导入移到 `src/utils/openuiRender.js`；抽屉中删除对应代码与不再使用的导入，保持原有只读行为。

- [ ] **Step 2: 写 `SessionMessageFlow.vue`**

渲染单条消息头与 flow：`hideNoise` 为真跳过 reasoning/tool；text 步骤的 mermaid 节点带 `data-code`、openui 走 `OuNode`/解析失败折叠原文、html 走 `v-html`。选项区：单选点击按钮 emit `pick-choice`（值 `option.value || option.label`）；多选用本地选中数组加复选框与「发送已选（n）」按钮，点击 emit `pick-choice` 传 `buildChoiceReply` 结果。`readonly`、`!canPick`、`sending` 时按钮禁用；`canPick` 变为 false 时清空本地选中。把原抽屉与会话对话框的消息气泡、`.seg-reasoning`、`.seg-tool`、选项按钮、markdown/mermaid/openui 样式收进本组件（根类限定，保留深色媒体查询）。

- [ ] **Step 3: 写 `SessionDocsBar.vue`**

`docs` 非空时在顶部显示「会话文档（N）」与文件名按钮（title 为完整路径）。点击调用 `getOpencodeClient()` 的 `client.file.read({ path: doc.absPath })`，用 `new TextDecoder().decode(Uint8Array.from(Object.values(res?.data ?? res)))` 解码，弹窗 `el-dialog` 内用 `renderMarkdown` 渲染，加载中显示 loading，失败显示「读取失败：原因」。

- [ ] **Step 4: 编译校验**

运行：`node -e "const {parse,compileScript,compileTemplate}=require('@vue/compiler-sfc');const fs=require('fs');for(const f of ['src/components/session/SessionMessageFlow.vue','src/components/session/SessionDocsBar.vue']){const d=parse(fs.readFileSync(f,'utf8'),{filename:f}).descriptor;compileScript(d,{id:f});if(d.template)compileTemplate({id:f,filename:f,source:d.template.content}).errors.forEach(e=>{throw e});console.log('OK',f)}"`
预期：输出两行 `OK`，退出码 0。

---

### Task 3: 接入抽屉与会话对话框

**Files:**
- Modify: `src/components/workbench/SessionConversationDrawer.vue`
- Modify: `src/components/project/SessionMessagesDialog.vue`
- Modify: `scripts/verify-session-conversation-sfc.mjs`

**Interfaces:**
- 抽屉新增 `hideNoise` ref 默认 `true`、`sessionDocs` ref；`rebuildMessages` 调用 `extractMessages` → `buildMessageFlow` → `collectSessionDocs`。
- 抽屉模板头部新增「隐藏思考与工具」开关，消息流使用 `visibleMessages` 计算属性过滤；`SessionDocsBar` 放在消息流上方。
- `SessionMessagesDialog.vue` 改用 `SessionMessageFlow` 只读渲染并增加同名开关。

- [ ] **Step 1: 改造抽屉**

删除抽屉内联消息模板渲染与旧 openui 代码；接入 `SessionMessageFlow`、`SessionDocsBar`、`hideNoise` 开关与 `visibleMessages`；`pick-choice` 处理函数首行 `if (!canSend.value || sending.value) return`，写入 `draft` 后调用 `onSend()`。`onPickOption` 旧函数删除或改为新处理函数并保留守卫；过期判断按完整 `messages` 的索引计算。全部隐藏时展示引导关闭开关的空态文案；头部显示可见条数与已隐藏条数。

- [ ] **Step 2: 改造会话对话框**

模板改为顶部开关 + `SessionMessageFlow` 列表（`readonly`、`can-pick=false`）；默认 `hideNoise = true`；保留原 props 契约（`modelValue` Boolean 默认 false、`sessionId`、`title`）与拉取消息逻辑；空态按全部被隐藏或确实无消息分别提示。

- [ ] **Step 3: 更新既有校验脚本与新脚本**

运行：`node scripts/verify-session-conversation-sfc.mjs`
把依赖旧 drawer/dialog 模板源码的断言更新为共享组件架构下的等价断言（组件存在与编译、props、message.list、session.prompt、选项与只读守卫、共享组件引用、开关与文档栏存在），补充运行 `node scripts/verify-session-flow.mjs` 与 `node scripts/verify-openui-parse.mjs`。

预期三条脚本全部 PASS，退出码 0。

- [ ] **Step 4: 生产构建校验**

运行：`npm run build`
预期：构建成功，退出码 0。

---

### Task 4: 独立验证与提交

**Files:** 无新增源码。

- [ ] **Step 1: 测试工程师执行验证**

测试工程师独立运行：
`node scripts/verify-session-flow.mjs && node scripts/verify-session-conversation-sfc.mjs && node scripts/verify-openui-parse.mjs && npm run build`
记录实际输出与退出码，并核对 Review Focus 列出的边界。

- [ ] **Step 2: 提交**

验证通过后由 git_admin 按仓库历史 `feat(ui): ...` 规则提交改动，并询问用户是否打 tag 与推送。
