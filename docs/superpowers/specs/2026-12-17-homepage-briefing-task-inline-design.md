# 首页员工简报任务直出 + 思维片段上移 设计文档

日期：2026-12-17
作者：lizhengkai_skill（首席技术官）
状态：待用户批准
规模：小改动（两个文件重构 + 一个校验脚本同步）

## 意图与动机

首页（Dashboard.vue）两处优化：

1. 「Agent 思维片段」（InsightStream）从员工简报下方挪到员工简报上方。
2. 员工简报（BriefingCard）重构：每个员工的任务清单直接铺开展示，去掉"点击小工位卡 → 打开 440px 明细抽屉"这个二级操作。

动机：任务信息是员工简报的核心内容，现在藏在抽屉里，一眼看不到；思维片段是实时动态，用户希望它排在更靠上的位置。

## 现状（2026-12-17 探明）

- `src/components/dashboard/Dashboard.vue` 模板顺序：StatusBar → briefing-row（BriefingCard）→ insight-row（InsightStream）→ workbench-row。
- `src/components/workbench/BriefingCard.vue`（707 行）：
  - 卡头（📋 员工简报 + 今日/近 7 天切换 + 刷新）
  - 态势行（任务总数 / 运行中 / 完成 / 失败）
  - `.agent-grid`：150×68px 小工位卡横排（头像 + 中文名 + 状态灯 + 任务数 + 失败徽章）
  - 点击小卡 `openDrawer(agent)` → `el-drawer`（440px）展示该员工任务清单（`.task-list` + `.session-card`：标题 / 时间 / outcome 标签 / model / token / 费用）
  - 点击任务卡 `openSession(s)` → `SessionConversationDrawer` 看对话详情
  - 数据链：`aggregateByAgent`（纯函数，非 setup 块导出）+ `isWorkingAgent` + 10 秒静默心跳，均不需要改动
- `src/components/workbench/WorkbenchPage.vue` 顶部通栏复用 BriefingCard——重构后工作台页同步变化（用户已确认接受）。
- `scripts/verify-briefing-sfc.mjs`（423 行）断言契约含"模板含 el-drawer（员工明细抽屉）"（第 262 行）——删除抽屉后该断言必须同步反转。
- `scripts/verify-dashboard-sfc.mjs` 不断言两个 row 的顺序，交换顺序不会破坏它。

## 目标

- Dashboard 上思维片段在员工简报上方。
- BriefingCard 内每个员工一个整行区块：左列员工信息（头像 / 中文名 / 岗位 / 状态灯 / 任务数 / 失败徽章），右列任务清单直接展示。
- 员工区块内任务清单限高（约 240px）内部滚动，页面长度可控。
- 点击任务卡仍打开 SessionConversationDrawer 看对话（这层保留）。
- 深色模式样式同步更新。

## 非目标

- 不改数据链（aggregateByAgent / isWorkingAgent / 10 秒心跳 / refresh 对外接口）。
- 不改 InsightStream 组件内部，只挪位置。
- 不做工作台页与首页的差异化布局（两处同一组件同一形态）。
- 不新建接口、不动 store。

## 反目标（出现即算失败）

- 任务清单仍需点击才能看到（二级操作残留）。
- 删除明细抽屉后"查看任务"路径断掉或报错。
- 工作台页因组件重构出现编译错误或运行时崩溃。
- 旧 `SessionMessagesDialog` 防回潮断言失效。

## 方案与取舍

候选方案（布局形态，用户已选定方案 A）：

| 方案 | 说明 | 取舍 | 结果 |
|------|------|------|------|
| A. 一行一员工区块 | 每个员工占整行，左信息右任务清单，清单限高滚动 | 页面长度可控、信息一眼看全 | ✅ 用户选定 |
| B. 员工区块 + 任务全平铺 | 同 A 但不限高 | 近 7 天几十条/人时页面拉得极长 | 否决 |
| C. 小卡横排 + 卡下挂任务 | 工位卡改竖排宽卡内嵌列表 | 卡与卡列表宽度不一致，对齐差 | 否决 |

明细抽屉处置：任务清单直出后，员工明细 `el-drawer` 整体删除（含 `drawerAgent` / `drawerGroup` / `openDrawer` / `.drawer-*` 样式）；`SessionConversationDrawer` 保留。替代方案"保留抽屉做兜底"被否决——保留入口即保留二级操作，与需求相悖。

工作台页影响：用户已确认接受两页同步变化，不拆组件副本（拆副本会产生两份重复代码，后续每次改动要改两处）。

## 设计细节

### 1. Dashboard.vue（仅模板顺序 + 注释）

```html
<!-- 第一行：Agent 思维片段（挪到员工简报上方，2026-12-17 用户要求） -->
<div class="insight-row"><InsightStream ref="insightStreamRef" /></div>
<!-- 第二行：员工简报（整行） -->
<div class="briefing-row"><BriefingCard ref="briefingCardRef" /></div>
```

- 只交换 `.insight-row` 与 `.briefing-row` 两个 div 的先后，ref、刷新逻辑（refreshAllComponents 第 2/7 步）全部不动。
- 相邻注释同步改写，保持"注释解释当前结构"的项目惯例。

### 2. BriefingCard.vue（布局重构，数据链不动）

模板结构（`<template v-else>` 内，态势行之下）：

```
📋 员工简报   [今日|近 7 天]        刷新
──────────────────────────────────
  12 任务总数   2 运行中   9 完成   1 失败
──────────────────────────────────
┌ .agent-block-list（整体 max-height ≈60vh，overflow-y:auto）──────┐
│┌──────────────────────────────────────────────┐                │
││ [头像] 李正铠 [队长] ●工作中  后端  3个任务 失败1 │                │  ← 区块头
││  ┌────────────────────────────────────────┐  │                │
││  │ 任务标题A        10 分钟前 [完成] tokens │  │  ← 任务清单直出 │
││  │ 任务标题B        1 小时前  [失败] $0.01  │  │     240px 滚动 │
││  │ …                                       │  │                │
││  └────────────────────────────────────────┘  │                │
│└──────────────────────────────────────────────┘                │
│┌──────────────────────────────────────────────┐                │
││ [头像] frontend_dev  ●空闲  3个任务（清单同上） │                │
│└──────────────────────────────────────────────┘                │
└──────────────────────────────────────────────────────────────────┘
```

- 两层滚动：外层 `.agent-block-list` 整体限高约 60vh 内部滚动（员工多时首页下方模块不被推远；
  滚动不是点击，不违反反目标），内层每个任务清单 `max-height: 240px; overflow-y: auto`。
  深色模式滚动条样式（`scrollbar-color` / webkit scrollbar）同步补齐。
- 删除：`el-drawer` 员工明细抽屉、`drawerAgent` / `drawerGroup` / `openDrawer`、`summaryOf` 函数与其展示
  （区块头「N 个任务 + 失败徽章」已含同信息，「最近任务标题」就是清单第一条，三重冗余——用户 2026-12-17 拍板删）、
  `.drawer-*` 样式。
- 保留：态势行、时间范围切换、刷新、10 秒心跳、`defineExpose({ refresh })`、空态、错误提示、深色模式
  （`.agent-block-list` / `.agent-block` / `.agent-block-tasks` / `.session-card` 深色样式补齐）。
- 队长徽章（用户 2026-12-17 拍板新增）：普通 `<script>` 块的 `TOP_ADMIN` 常量加 `export`（双块合并同一模块作用域，
  setup 直接可用，校验脚本临时 mjs import 也受益）；模板对 `g.agent === TOP_ADMIN` 的区块头追加「队长」
  el-tag 徽章（type 用 warning 或 info，实现者按视觉定），排在岗位 tag 之后、状态灯之前。
- 组件头注释同步改写（结构变了，注释要如实描述）。

### 3. scripts/verify-briefing-sfc.mjs（契约同步）

- 第 262 行"模板含 el-drawer（员工明细抽屉）"→ 反转为"模板不含 el-drawer（员工明细抽屉已删除，任务直出）"。
- 新增断言：
  - 模板含 `.agent-block-tasks`（任务直出容器）且 `g.sessions` 直接在主模板渲染（不经抽屉）。
  - 模板含 `.agent-block-list` 整体限高滚动容器样式（max-height + overflow-y）。
  - `drawerAgent` / `openDrawer` / `summaryOf` 不再出现在源码（防回潮）。
  - 模板含「队长」徽章且绑定 `TOP_ADMIN`（普通 script 块 export）。
  - `SessionConversationDrawer` / `AvatarIcon` / el-radio-group / 状态灯 / working 断言保持不变。
- 6d / 6e 语境改写：原"工位卡名 / 工位卡状态徽章"断言的断言逻辑不动（新区块头沿用同一写法：
  `{{ personaNameOf(g.agent) || g.agent }}` 插值、`:title="g.agent"`、状态灯 + el-tag 徽章），
  仅把断言文案里的"工位卡"改为"员工区块"，语义不丢（CTO 裁决，builder check 第 3 问）。
- `verify-dashboard-sfc.mjs` 无需改动。

## 留给实现者的裁量

- `.agent-block` 具体内边距、圆角、阴影按现有 `.session-card` 视觉语言微调。
- 内层清单限高数值 240px 可在实现时按视觉微调（±40px 内自由），超出需回报；外层 60vh 同理。
- 「队长」徽章的 el-tag type（warning / info）与颜色，实现者按视觉定。

## 已定决策记录（2026-12-17 用户确认）

| 决策点 | 结论 |
|--------|------|
| 布局形态 | 一行一员工区块，左信息右任务清单 |
| 工作台页影响 | 接受两页同步变化，不拆组件副本 |
| 员工多时整体高度 | `.agent-block-list` 整体限高约 60vh 内部滚动 |
| 队长徽章 | 给 lizhengkai_skill 加「队长」徽章（TOP_ADMIN export + 展示逻辑） |
| 信息重复 | 删一句话总结（summaryOf 不再展示、函数删除），区块头留任务数 + 失败徽章 |

## 验收标准

1. `node scripts/verify-dashboard-sfc.mjs` 与 `node scripts/verify-briefing-sfc.mjs` 全 PASS。
2. 首页视觉顺序：StatusBar → 思维片段 → 员工简报 → 文档工作台。
3. 员工简报内任务清单无需任何点击即可见；点任务卡能打开对话抽屉。
4. 今日 / 近 7 天切换、刷新按钮、30 秒全家桶刷新、10 秒心跳行为不变。
5. 工作台页顶部简报同步为新布局，无编译/运行时错误。
6. 深色模式无样式错乱。

## 影响文件清单

| 文件 | 动作 |
|------|------|
| src/components/dashboard/Dashboard.vue | 模板两行交换 + 注释更新 |
| src/components/workbench/BriefingCard.vue | 布局重构（模板 + 少量 setup 删减 + 样式） |
| scripts/verify-briefing-sfc.mjs | 契约断言同步（el-drawer 反转 + 新增直出断言） |
