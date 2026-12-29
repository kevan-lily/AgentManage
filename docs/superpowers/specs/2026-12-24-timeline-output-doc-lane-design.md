# 时间线模块「输出文档泳道」设计

> 需求编号：REQ-2026-12-24-TIMELINE-DOC-LANE
> 规格编号：SPEC-2026-12-24-TIMELINE-DOC-LANE
> 版本：v1.1（v1.1 于 2026-12-28 追加：文档预览弹窗放大到窗口 80%）
> 日期：2026-12-24
> covers：工作台嵌入式时间线模块（SessionGraphCanvas.vue）任务时间轴下方新增「输出文档泳道」：按任务对齐展示各任务产出的 Markdown 文档（数据复用 node.files，无新增后端接口、无落库）；新增纯函数 buildDocLane（src/utils/sessionGraph.js）与文档预览弹窗 TaskDocPreviewDialog.vue；文档多时折叠为「+N」，点击预览渲染全文；与状态筛选、agent 头像筛选、任务选中态联动；v1.1 追加：TaskDocPreviewDialog 弹窗占窗口 80%（宽 80vw、高 80vh、距顶 10vh），主体区撑满并在内部滚动，预览正文字号 14px

## 背景与目标

用户反馈：工作台里 agent 执行完成后，没有集中查看「该任务输出文档」的地方。用户要求在时间线模块内设计存放输出文档的模块，并从 6 个 UI 方案中选定「方案 3 · 时间轴下方文档泳道」。

已评估但未采用的方案与原因：

| 方案 | 未采用原因 |
|------|-----------|
| 1 时间线顶部通栏文档条 | 横向空间有限，文档多要折叠，无法与任务时间点对应 |
| 2 详情卡内嵌文档区块 | 一次只能看选中任务的文档，切换任务才能换，与既有「设计文档」二级入口职责重叠 |
| 4 任务节点文档角标 + 浮层 | 浮层定位与遮挡复杂，文档多时展示不下 |
| 5 时间线卡片页签「时间线 / 文档库」 | 切走后看不到时间线，与时间线主视图割裂 |
| 6 底部折叠文档工作台 | 收起后入口不可见，展开推高页面 |

目标：

1. 每个任务的输出文档在时间线上按任务时间点对齐、可扫视先后。
2. 文档默认只露出少量，避免撑高时间线；可展开查看全部并预览 Markdown 全文。
3. 与现有任务选中态、状态筛选、agent 头像筛选保持同一口径的联动。
4. 零新增后端接口、零落库、不改现有任务节点与详情卡布局。

## 范围与非目标

范围：

- `src/utils/sessionGraph.js`：新增纯函数 `buildDocLane` 与相关常量。
- `src/components/session/SessionGraphCanvas.vue`：时间线舞台下方渲染文档泳道，接入选中高亮 / 筛选置灰 / 点击预览。
- 新增 `src/components/session/TaskDocPreviewDialog.vue`：Markdown 文档预览弹窗（加载、空态、错误、复制路径）。
- 校验脚本 `scripts/verify-session-graph.mjs`、`scripts/verify-session-graph-sfc.mjs` 增加断言。

非目标（不做）：

- 不改任务节点、时间轴、运行中会话气泡、任务详情卡的既有布局。
- 不替换任务详情卡内架构师岗位的「设计文档」二级入口（保留）。
- 不新增后端接口、不改请求路径与鉴权、不落库、不写 localStorage。
- 不支持在线编辑、上传、删除文档；只做只读展示与预览。

## 接口规格

### 数据来源（只读，无新增接口）

- 任务输出文档直接复用 `node.files`（来自现有 `session.diff`，已由 SessionGraphPage 拉取并 attachFiles 挂到子节点）。
- 文档内容预览复用 OpenCode 客户端：`client.file.read({ path: absPath })`，`absPath = directory + '/' + file`（与 SessionDocsBar 同一读取口径）。
- Markdown 渲染复用 `src/utils/sessionMarkdown.js` 的 `renderMarkdown`。

### src/utils/sessionGraph.js 新增

- 常量：`DOC_CHIP_WIDTH = 188`、`DOC_ROW_HEIGHT = 28`、`DOC_ROW_GAP = 6`、`DOC_GROUP_GAP = 16`、`DOC_MAX_SHOWN = 2`。
- `docFilesOf(node)`：取 `node.files` 中 `file` 字段匹配 `/\.(md|mdx)$/i` 的条目（与 TaskArchitectDocPanel 的 mdFiles 同口径），返回 `[{ file, name, additions, deletions }]`。
- `buildDocLane(items, opts)`：
  - 入参 `items` 为 `buildTaskTimeline` 返回的 `items` 数组；非数组按空数组。
  - 逐任务收集文档，按任务原下标输出 `entries`，字段如下：

| 字段 | 类型 | 含义 |
|------|------|------|
| index | number | 任务节点原下标 |
| x | number | 泳道组横坐标（任务卡片左缘，`item.x - 15`） |
| row | number | 纵向行号（同分钟多任务组按行错开，0 起） |
| total | number | 该任务文档总数 |
| shown | Array | 直出显示的前 2 篇文档 `{ file, name, additions, deletions }` |
| more | number | 折叠数量（`total - shown.length`） |

  - 行号分配：按 `item.seq` 升序依次放置，优先放到第一个满足「该行已占右缘 + DOC_GROUP_GAP <= 当前 x」的行；都放不下时新增一行，防止同分钟多任务文档组横向重叠。
  - 返回 `{ entries, total, rowCount }`：`total` 为全部任务文档总数，`rowCount` 为占用行数（无文档为 0）。

### TaskDocPreviewDialog.vue

- 入参：`visible`（v-model）、`directory`（项目目录）、`docs`（文档数组）、`initialIndex`（初始打开序号）。
- 行为：打开后按 `client.file.read` 读取初始文档并 `renderMarkdown` 渲染；左侧文档列表（多于 1 篇时显示）可切换；顶部显示文件名与完整相对路径，提供「复制路径」；加载中 / 读取失败（显示原因）/ 空文档分别给出状态；关闭时清空选中与已读内容。
- 连续切换请求带序号守卫，只接受最后一次响应（与 SessionDocsBar 同一做法）。

## 字段校验规则

- `items` 非数组、空数组：返回 `{ entries: [], total: 0, rowCount: 0 }`。
- `items` 中非对象元素跳过；`x` 非有限数值时按 0 处理。
- `node.files` 非数组按空数组；数组元素非对象跳过；`file` 非字符串或去空白后为空跳过。
- `file` 匹配 `/\.(md|mdx)$/i` 才视为文档；同一任务内重复 `file` 只保留首次出现。
- `additions` / `deletions` 非有限数值或小于 0 时归 0。
- `name` 取 `file` 最后一段（`/` 与 `\\` 都视为分隔符）；缺失时回退完整 `file`。
- `DOC_MAX_SHOWN` 固定为 2；`total <= 2` 时 `more = 0`。
- 全部任务共 0 篇文档：泳道仍渲染一条虚线占位并显示「本次任务暂无输出文档」。
- 面向真实对象的约束：以上纯函数不得修改入参 `items` 与 `node.files`。

## 布局与交互规则

- 位置：泳道渲染在 `.sg-timeline` 内部底部（`.sg-doc-lane` 绝对定位在任务轴内容下方，坐标与右侧滚动随 `.sg-timeline` 整体缩放同步），高度计入 `timelineBaseHeight`，不与 `axisY` 上下层叠冲突，避免与节点、会话气泡互相遮挡。
- 样式：
  - 顶部标签行「输出文档 · N 篇」，虚线分隔。
  - 文档组左缘与对应任务卡片左缘对齐（`left: x`），宽度 188px。
  - 每篇文档一个 chip：单行显示文件名，超长省略，`title` 显示完整相对路径；数值后缀显示增删行数（+N/-N）。
  - 第 3 篇起折叠为「+N」chip。
- 交互：
  - 点击文档 chip：打开 `TaskDocPreviewDialog` 并定位到该文档。
  - 点击「+N」：打开同一弹窗的完整列表（该任务全部文档），定位到第 3 篇。
  - 点击文档组：同步选中该任务（复用 `select-task` / 现有选中逻辑）。
  - 选中任务的文档组高亮（`is-active`）；状态筛选或 agent 头像筛选不匹配的任务文档组置灰（`is-dim`，复用现有 `isDimItem` 口径）。
- 暗色模式：新增样式全部走现有 `html.dark` 变量覆盖（`--am-border-soft`、`--am-bg-soft`、`--am-text` 等），白天原值不变。
- 无障碍：chip 与「+N」均为原生 `button`，带 `aria-label`；无 `v-html` 渲染未转义内容（预览内容沿用 `renderMarkdown` 既有口径）。

## v1.1 追加：文档预览弹窗尺寸（2026-12-28）

用户反馈：输出文档的查看界面太小，要求放大到窗口的 80%。

- 弹窗尺寸：`el-dialog` 的 `width` 由 `760px` 改为 `80vw`，新增 `top="10vh"`；`.tdpd-dialog` 设 `height: 80vh; max-height: 80vh; display: flex; flex-direction: column; margin-bottom: 0`。整体占窗口宽高各 80%，水平垂直居中。
- 主体撑满：`.tdpd-dialog .el-dialog__body` 设 `flex: 1; min-height: 0; display: flex; flex-direction: column; overflow: hidden`；`.tdpd-body` 由 `min-height: 260px` 改为 `flex: 1; min-height: 0; height: 100%; overflow: hidden`。
- 内部滚动：`.tdpd-list` 与 `.tdpd-view` 的 `max-height: 62vh` 改为 `height: 100%; max-height: none`，各自内部滚动；`.tdpd-view` 正文字号 13px → 14px。
- 列表、加载中、错误、空文档四态、复制路径、请求序号守卫、暗色覆盖等既有逻辑与文案不变。
- 验证口径：CDP `timeline-verify/cdp-doc-dialog.mjs` 在 1400×1000 视口断言弹窗 1120×800（80vw×80vh）、距顶 100（10vh）、左侧 140 居中、主体区 727px 高、列表与预览区 100% 高可滚、预览字号 14px；截图 `v112-docdialog-light.png`、`v112-docdialog-dark.png`。

## 落库期望

不产生任何落库写入。文档列表来自请求返回的 `node.files`，预览文本只存在于组件内存；不写 localStorage、不写数据库、不产生新文件。

## 数据库设计

不涉及。无新增表、无字段变更、无索引变更。

## 验收口径

- `node scripts/verify-session-graph.mjs` 全 PASS：覆盖 `docFilesOf` / `buildDocLane` 的空与非法入参、非 `.md/.mdx` 过滤、重复路径去重、增删值兜底、前 2 篇直出与 `more` 计数、同分钟多任务按行错开、不修改入参。
- `node scripts/verify-session-graph-sfc.mjs` 全 PASS：画布引用 `buildDocLane`、渲染 `.sg-doc-lane`、文档 chip 与「+N」、点击打开 `TaskDocPreviewDialog`、选中高亮与筛选置灰、空态文案、暗色覆盖。
- `node scripts/verify-session-conversation-sfc.mjs`、`node scripts/verify-workbench-sfc.mjs` 无回归。
- `npm run build` 通过；5173 端口 `/workbench` 页面中时间线文档泳道正常显示并能打开 Markdown 预览。
