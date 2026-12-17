# 任务卡候选「有岗位优先」过滤 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 任务卡编辑抽屉「添加队员」候选网格默认只展示有岗位的 agent，其余收进「更多」展开态。

**Architecture:** 纯前端本地过滤，只改 TaskCardEditor.vue：一个展开开关 ref + 两个 computed（可见清单 / 隐藏数），候选 `v-for` 换数据源；岗位判定复用既有 `matchRole`（经 `roleNameOf`）。

**Tech Stack:** Vue 3 `<script setup>` + Element Plus；验证走仓库既有 compiler-sfc 契约断言脚本。

**Spec:** docs/superpowers/specs/2026-12-17-task-candidate-role-filter-design.md

## Global Constraints

- 全程简体中文注释与文案。
- 不改工位卡片墙、队员区、拖拽入队链路、后端与数据结构。
- 岗位判定复用 `matchRole`，不新造接口。
- 收起态可见集合 = 有岗位 ∪ 已入队；顺序保持 `props.agents` 原序。
- 执行方式已由用户偏好定死：CTO inline 顺序执行 + 一次终审，不走逐任务子代理。

## Review Focus

- 空岗位清单（全部 agent 都无岗位）：收起态候选区只剩已入队卡，`collapsedCount` 可能等于总数且含已入队者——按钮计数必须是「无岗位且未入队」的数量，不是全体无岗位数量。
- 队长把无岗位 agent 加入后收起：该候选必须仍可见且带 ✓，否则出现「选了人候选区却没有」。
- 展开-收起往返：开关只控制展示，不得触碰 `draftMembers`/`draftLeader` 草稿。
- 岗位识别依赖 `agentDescMap`：`props.agents` 更新时 computed 自动跟随，不得在 watch 里手动同步候选清单。
- `collapsedCount === 0`（无岗位候选全部已入队或根本没有无岗位 agent）：按钮必须消失，不渲染「更多（0）」。

上述各条全部由 Task 1 Step 1 的契约断言钉死（断言脚本按仓库惯例逐条对应）。

---

### Task 1: 候选网格岗位过滤 + 「更多」开关 + 契约断言

**Files:**
- Modify: `src/components/workbench/TaskCardEditor.vue`（script 约 318-339 行候选逻辑区、模板 726-745 行候选区、样式 1236-1240 行 `.candidate-title`）
- Modify: `scripts/verify-taskboard-sfc.mjs`（12.5.1 节后新增 12.5.2 节）

**Interfaces:**
- Consumes: `roleNameOf(id)`（既有，返回岗位名或 `''`）、`isInTeam(id)`（既有）、`props.agents`（工位清单行 `{ id, description, ... }`）、`props.agentDescMap`。
- Produces: 模板内 `visibleCandidates` / `collapsedCount` / `showAllCandidates` 三个 setup 绑定；`hasRole(id): boolean` 内部函数。无对外 emit 变化。

- [ ] **Step 1: 在 `scripts/verify-taskboard-sfc.mjs` 12.5.1 节后写 12.5.2 断言（先失败）**

新增节注释 `// 12.5.2 候选岗位过滤（2026-12-17）：默认只展示有岗位候选，其余收进「更多」展开态；已入队候选兜底可见。`，断言逐条（`cardTpl` / `cardSetup` 变量沿用该脚本既有命名）：

1. `cardSetup` 含 `const showAllCandidates = ref(false)`。
2. `cardSetup` 含 `function hasRole(id)` 且函数体含 `roleNameOf(id)`。
3. `cardSetup` 含 `const visibleCandidates = computed(`，且其函数体内 `showAllCandidates.value` 为真分支返回 `props.agents`、过滤分支含 `hasRole(a.id) || isInTeam(a.id)`。
4. `cardSetup` 含 `const collapsedCount = computed(`，过滤条件含 `!hasRole(a.id) && !isInTeam(a.id)`（钉死「未入队才计数」）。
5. `cardTpl` 含 `v-for="a in visibleCandidates"`，且不再存在 `v-for="a in agents"`。
6. `cardTpl` 含 `v-if="collapsedCount"`（计数为 0 时按钮不渲染）。
7. `cardTpl` 含 `showAllCandidates = !showAllCandidates`（点击切换）与文案 `更多（` 与 `收起`。
8. 反断言：`onToggleCandidate` 函数体与 `visibleCandidates` 定义内均不含 `emit('save'`、`draftMembers.value =`（开关只动展示不动草稿——第二条只检查 visibleCandidates 定义体）。

- [ ] **Step 2: 跑断言确认失败**

Run: `node scripts/verify-taskboard-sfc.mjs`
Expected: FAIL 数条 12.5.2 相关（组件未实现），既有断言全 PASS。

- [ ] **Step 3: 实现 TaskCardEditor.vue**

script（放在 `onToggleCandidate` 之后）：

```js
// 候选岗位过滤（2026-12-17）：默认只展示有岗位的候选，其余收进「更多」展开态；
// 已入队但无岗位的候选收起态保持可见（已勾选的候选永远可见，避免「选了人却找不到」）
const showAllCandidates = ref(false)

// 有岗位判定：matchRole 从 description 匹配出岗位名即非空（复用 roleNameOf，不新造接口）
function hasRole(id) {
  return roleNameOf(id) !== ''
}

// 可见候选清单：展开态全量；收起态 = 有岗位 ∪ 已入队；顺序保持 props.agents 原序
const visibleCandidates = computed(() => {
  if (showAllCandidates.value) return props.agents
  return props.agents.filter((a) => hasRole(a.id) || isInTeam(a.id))
})

// 收起的无岗位且未入队候选数：「更多（N）」徽标；N=0 按钮不渲染
const collapsedCount = computed(() =>
  props.agents.filter((a) => !hasRole(a.id) && !isInTeam(a.id)).length
)
```

模板（候选区两处）：

- 标题行改按钮容器：

```vue
<div class="candidate-title">
  <span>添加队员</span>
  <el-button
    v-if="collapsedCount"
    class="candidate-more-btn"
    text
    size="small"
    @click="showAllCandidates = !showAllCandidates"
  >{{ showAllCandidates ? '收起' : `更多（${collapsedCount}）` }}</el-button>
</div>
```

- 候选 `v-for="a in agents"` 改为 `v-for="a in visibleCandidates"`（其余属性不动）。

样式：`.candidate-title` 增 `display: flex; align-items: center; justify-content: space-between;`（按钮右置），并新增空规则 `.candidate-more-btn { height: 22px; padding: 0 4px; }`（小号不撑高标题行）。

- [ ] **Step 4: 跑断言确认通过**

Run: `node scripts/verify-taskboard-sfc.mjs`
Expected: 末行 `TaskBoard 拖拽任务栏全部契约断言通过`，无 FAIL。

- [ ] **Step 5: 汇报，不自行提交**

git 写操作统一交 git_admin。输出改动文件清单 + 断言末行输出作为交付证据。
