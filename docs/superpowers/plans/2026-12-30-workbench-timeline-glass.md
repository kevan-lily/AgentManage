# 工作台任务时间线「光轨玻璃」视觉改版实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [x]`) syntax for tracking.

**Goal:** 按方案 A「光轨玻璃」替换工作台任务时间线的视觉材质：淡蓝渐变底、蓝白渐变光轨轴线、半透明玻璃节点、亮蓝选中态、外环圆点、玻璃文档 chip，并同步深色主题。

**Architecture:** 只改 `src/components/session/SessionGraphCanvas.vue` 的 `<style scoped>` 段（浅色区块与 `html.dark` 区块），不改模板与脚本；同步更新 `scripts/verify-session-graph-sfc.mjs` 中一条 `.sg-axis` 颜色断言。

**Tech Stack:** Vue 3 单文件组件 scoped CSS、CSS 渐变、`backdrop-filter`、无头 Chrome CDP 截图验证。

**Spec:** `docs/superpowers/specs/2026-12-30-workbench-timeline-glass-design.md`

## Global Constraints

- 全程简体中文；CSS 注释优先中文；代码关键字、变量名、API 原名保留英文。
- 几何、坐标常量、模板结构、数据请求、展开/收起动效逻辑均不改；不改后端与 `plugin/`；不引入第三方依赖。
- `.sg-axis` 必须保留 `left: 21px; right: 21px; top: 150px; height: 2px;`；节点高 40px、最大宽 178px；圆点 10px；文档 chip 高 28px。
- 保留 `prefers-reduced-motion: reduce` 规则与运行中动画（`sg-dot-pulse`、`sg-task-glow`、`sg-task-ring`、`sg-status-pulse`）。
- 不执行 git 写操作；不重启 5173 dev server 与 opencode-server。

## Review Focus

1. 深色主题里是否残留琥珀色选中态（`.sg-task-node.is-active`、`.sg-dot.is-active`、`.sg-doc-chip:hover`、`.sg-doc-group.is-active .sg-doc-chip`、`.sg-doc-more` 均需改为天蓝系）。
2. `.sg-task-node` 半透明白底是否影响失败/运行状态文字对比度。
3. `.sg-timeline-scroll` 加背景与圆角后是否出现横向滚动条或高度变化。
4. 新增样式是否保留原有动画名断言与 `prefers-reduced-motion` 断言。
5. 选中蓝色与运行蓝色（`#3b82f6`）在运行中节点被选中时是否仍可区分（选中描边 `#2563eb` 加深 + 外圈光晕）。

---

### Task 1: 更新验证脚本断言（先红）

**Files:**
- Modify: `scripts/verify-session-graph-sfc.mjs`（`.sg-axis` 样式断言）

**Interfaces:**
- Consumes: 现有断言函数 `assert(cond, msg)`。
- Produces: 一条断言，要求 `.sg-axis` 保留 `left: 21px; right: 21px; top: 150px;` 且 `background` 为蓝白渐变色值。

- [x] **Step 1: 改写 `.sg-axis` 断言**

将原断言 `/\.sg-axis\s*\{[^}]*left: 21px;[^}]*right: 21px;[^}]*top: 150px;[^}]*background: #e2e8f0;/` 改为匹配新渐变背景，并保留几何检查与消息更新为「时间轴横线样式已补齐（left/right 21px、top 150px、蓝白渐变背景）」。

- [x] **Step 2: 跑脚本确认红灯**

Run: `node scripts/verify-session-graph-sfc.mjs`
Expected: 该条断言 FAIL，其余 PASS。

---

### Task 2: 浅色主题样式

**Files:**
- Modify: `src/components/session/SessionGraphCanvas.vue`（`<style scoped>` 浅色段：`.sg-timeline-title`、`.sg-timeline-scroll`、`.sg-axis`、`.sg-dot-time`、`.sg-stem`、`.sg-dot`、`.sg-task-node`、`.sg-task-name`、`.sg-doc-lane`、`.sg-doc-title`、`.sg-doc-chip`、`.sg-doc-more`）

**Interfaces:**
- Consumes: 现有选择器与动画名，不改类名。
- Produces: 规格 2.3 中列出的全部生效值。

- [x] **Step 1: 时间线标题与滚动容器**
  - `.sg-timeline-title`：加 `display: inline-flex; align-items: center; gap: 6px;`，新增 `::before` 3px×12px 圆角 2px 蓝竖条。
  - `.sg-timeline-scroll`：加 `border-radius: 14px;` 与蓝渐变 + 径向光晕 `background`。
- [x] **Step 2: 轴线、连接线、时间标签**
  - `.sg-axis`：`background` 改渐变，新增 `box-shadow: 0 0 10px rgba(96, 165, 250, 0.35)`；几何不变。
  - `.sg-stem` 虚线色改 `#93c5fd`；`.sg-dot-time` 色改 `#7c8aa5`。
- [x] **Step 3: 圆点与节点**
  - `.sg-dot` 改外环阴影并新增 `:hover`；`.st-running` 的 `--sg-dot-ring` 改双环；`.is-active` 改蓝色双环并同步 `--sg-dot-ring`。
  - `.sg-task-node` 改半透明玻璃底、淡蓝边、柔和蓝影与 `backdrop-filter: blur(6px)`；`:hover/:focus-visible` 改蓝边蓝影；`.sg-task-name` 改 `#1e293b`；`.st-failed` 改半透明红底；`.st-running` 改淡蓝玻璃底并保留两条动画；`.is-active` 改亮蓝边白底蓝色光晕。
- [x] **Step 4: 文档泳道**
  - `.sg-doc-lane` 分隔线改淡蓝；`.sg-doc-title` 改 `#334155`；`.sg-doc-chip` 改玻璃底与淡蓝边，`:hover` 蓝边，`.sg-doc-group.is-active .sg-doc-chip` 蓝边蓝影；`.sg-doc-more` 改 `#2563eb`。

---

### Task 3: 深色主题样式

**Files:**
- Modify: `src/components/session/SessionGraphCanvas.vue`（`html.dark` 区块内时间线与文档泳道覆盖）

**Interfaces:**
- Consumes: Task 2 的选择器。
- Produces: 规格 2.4 中列出的全部深色覆盖值。

- [x] **Step 1: 深色底与轴线**：`html.dark .sg-timeline-scroll` 深蓝渐变底；`html.dark .sg-axis` 亮蓝渐变与光晕；`html.dark .sg-stem` 半透明蓝虚线。
- [x] **Step 2: 深色圆点与节点**：`html.dark .sg-dot.is-active` 天蓝双环并同步 `--sg-dot-ring`；`html.dark .sg-task-node` 深色半透明玻璃底与蓝边；`html.dark .sg-task-node.is-active` 替换琥珀三行为天蓝边 + 淡蓝底 + 天蓝光晕。
- [x] **Step 3: 深色文档泳道**：`html.dark .sg-doc-lane` 蓝虚线；`html.dark .sg-doc-chip:hover` 与 `.sg-doc-group.is-active .sg-doc-chip` 天蓝边；`html.dark .sg-doc-more` 天蓝。

---

### Task 4: 验证

- [x] **Step 1: 静态验证与构建**

Run: `node scripts/verify-session-graph-sfc.mjs && node scripts/verify-session-graph.mjs && node scripts/verify-project-docs-sfc.mjs && node scripts/verify-workbench-project-docs-sfc.mjs && npm run build`
Expected: 4 个脚本 FAIL 0；build 输出 `✓ built in ...` 无错误。

- [x] **Step 2: 无头 Chrome 截图与实测**

截取浅色与深色时间线区域图；核对：`document.documentElement.scrollWidth === clientWidth`（无横向滚动条）；节点、圆点几何与改动前一致；选中节点计算样式为蓝色描边与白底；深色下 `.sg-task-node.is-active` 为天蓝系；`prefers-reduced-motion` 模拟下动画为 none。

---

### Task 5: 文档与记录

- [x] spec 状态改为「已实施待验收（2026-12-30）」；plan 勾选并追加实施记录；两份复制到 `/Users/lizhengkai/Documents/Project/project_doc/AgentManangeUI/`。
- [x] 追加 `~/.config/opencode/amui/notes/2026-12-30.md` 日记；调用 `insight.sh` 记录；清理临时脚本与截图目录。

## 实施记录（2026-12-30）

- Task 1：`verify-session-graph-sfc.mjs` 的 `.sg-axis` 断言改写后先红（296 项 PASS、1 项 FAIL）。
- Task 2/3：`SessionGraphCanvas.vue` 浅色与深色共替换 25 处样式，模板与脚本未动。
- Task 4：4 个验证脚本全 PASS（297/245/43/69）；`npm run build` built in 1.59s；CDP 实测无横向滚动条、几何不变、浅色与深色选中态分别为 #2563eb 与 #38bdf8，截图核对通过。
- Task 5：spec 状态改为「已实施待验收（2026-12-30）」，两份文档已同步 `project_doc/AgentManangeUI/`，日记与思维片段已记录，临时脚本与截图已清理。
