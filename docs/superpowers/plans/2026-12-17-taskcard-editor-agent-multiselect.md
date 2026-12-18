# 任务卡编辑抽屉内多选添加队员 实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 任务卡编辑抽屉（TaskCardEditor）队员区下方新增「添加队员」候选网格，点击切换即完成队员入队/移出，变更立即走既有保存链路持久化，消除"关抽屉才能拖拽 agent 入队"的断裂交互。

**Architecture:** 纯函数 `toggleMember`（TaskCard.vue 普通 `<script>` 块导出，复用 `addMember` 与队长顺位语义）承载切换逻辑；TaskCardEditor.vue 队员区下方新增候选网格（数据源既有 `props.agents`，展示复用 `AvatarIcon`/`personaNameOf`/`roleNameOf`）；保存复用既有 `ensureTitle → buildInput → emit save → TaskBoard.onSaveCard → store.saveTaskboard` 链路。数据结构、RPC 契约、摘要卡拖拽入队链路均不动。

**Tech Stack:** Vue 3 SFC（`<script setup>` + 普通 `<script>` 纯函数块）、Element Plus、纯 `node scripts/verify-*.mjs` 断言校验（compiler-sfc 编译 + 源码正则 + 纯函数动态导入直测，无 vitest/tsc 依赖）。

**Spec:** docs/superpowers/specs/2026-12-17-taskcard-editor-agent-multiselect-design.md

## Global Constraints

- 全程简体中文（代码注释、文案、提交信息）；提交信息按 git 历史规则 `feat(ui): 中文描述`。
- 校验唯一入口：`node scripts/verify-taskboard-sfc.mjs`（辅助 `node scripts/verify-workbench-sfc.mjs`），期望 0 FAIL、尾行 `TaskBoard 拖拽任务栏全部契约断言通过`。
- 校验脚本纪律 3：TaskCard.vue 普通 `<script>` 块 import 白名单不变（agentRoles.js + AvatarIcon.vue），不得新增 import。
- 纯函数必须放 TaskCard.vue 普通 `<script>` 块导出（非 setup 块），供校验脚本直接 import 直测。
- TaskCardEditor.vue 的 `import { buildTaskMd, formatSize } from './TaskCard.vue'`（现第 25 行）扩展为引入 `toggleMember`，不得改为其他路径。
- 数据结构不变：`members` 为 agent id 字符串数组，leader ∈ members；RPC 契约（无 id 新建 / 有 id 更新）不变。
- 不改 TaskBoard.vue 与 TaskCard.vue 的摘要卡拖拽入队（整卡 drop、「新建任务卡」放置位 drop）。
- 子代理不得重启 dev server（5173）与 opencode-server；HMR 自动生效。

## Review Focus（规格隐含但任务测试未直接覆盖的输入，最可能咬人的先列）

1. **工位清单为空（`props.agents = []`）**：候选网格应显示空态文案「工位清单为空，无法添加队员」，点击无候选卡可点、不报错——Task 2 断言 `cardTpl.includes('工位清单为空')` 钉住。
2. **取消勾选队长**：`toggleMember` 需顺位给剩余首位、清空则置空——Task 1 断言场景 2/4 钉住。
3. **未填标题点候选卡**：`ensureTitle` 拦截、不 emit save——Task 2 断言 `cardSetup` 含 `if (!ensureTitle()) return` 前置钉住。
4. **非法参数**（members 非数组 / name 空串）：`toggleMember` 返回 error 非空、不抛异常——Task 1 断言场景 5 钉住。
5. **快速连点窗口期**：变更基于 `props.card` 快照计算，第二次点击发生在保存成功刷新前会覆盖第一次变更——与既有 × / 转队长窗口一致，不加锁；Task 3 由验证岗记录该行为边界，编译层不覆盖。

---

### Task 1: toggleMember 纯函数（先断言后实现）

**Files:**
- Modify: `scripts/verify-taskboard-sfc.mjs`（addMember 断言区之后插入 toggleMember 断言；定位锚点：`PASS 'addMember 顺序：尾部追加保持既有顺序'` 断言块之后、下一个区块注释之前）
- Modify: `src/components/workbench/TaskCard.vue`（普通 `<script>` 块，`addMember` 函数之后）

**Interfaces:**
- Consumes: TaskCard.vue 普通 `script` 块既有 `addMember(members, name) -> { members: string[], error: string }`（第 34 行）。
- Produces: `toggleMember(members, leader, name) -> { members: string[], leader: string, error: string }`——Task 2 的 `onToggleCandidate` 消费；语义：未入队→加入（addMember 去重，error 透传）、已入队→移出、被移出者是队长→顺位给剩余首位（`next[0] || ''`）、队伍清空→队长置空。`members` 非数组或 `name` 空串返回 error 非空且不抛异常。

- [ ] **Step 1: 在 verify-taskboard-sfc.mjs 写 toggleMember 行为断言（失败测试）**

在 addMember 断言区末尾（`addMember 顺序：尾部追加保持既有顺序` 的 fail 分支后）插入，风格照抄既有 `const add = mod.addMember` 动态导入断言写法：

```js
  // --- toggleMember（2026-12-17 抽屉内候选网格切换队员）---
  const toggle = mod.toggleMember
  if (typeof toggle === 'function') {
    const t1 = toggle(['a'], '', 'b')
    if (!t1.error && t1.members.join(',') === 'a,b' && t1.leader === '') pass('toggleMember 未入队→加入：尾部追加、error 空串、leader 不变')
    else fail(`toggleMember 加入失败：${JSON.stringify(t1)}`)
    const t2 = toggle(['a'], 'a', 'a')
    if (!t2.error && t2.members.length === 0 && t2.leader === '') pass('toggleMember 移出队长且队伍清空：members 置空、leader 置空')
    else fail(`toggleMember 清空场景失败：${JSON.stringify(t2)}`)
    const t3 = toggle(['a', 'b'], 'a', 'b')
    if (!t3.error && t3.members.join(',') === 'a' && t3.leader === 'a') pass('toggleMember 移出普通队员：leader 不变')
    else fail(`toggleMember 移出普通队员失败：${JSON.stringify(t3)}`)
    const t4 = toggle(['a', 'b', 'c'], 'b', 'b')
    if (!t4.error && t4.members.join(',') === 'a,c' && t4.leader === 'a') pass('toggleMember 移出队长：顺位给剩余首位')
    else fail(`toggleMember 队长顺位失败：${JSON.stringify(t4)}`)
    const t5 = toggle('not-array', '', 'x')
    const t6 = toggle(['a'], '', '')
    if (t5.error && Array.isArray(t5.members) && t6.error) pass('toggleMember 非法参数：members 非数组 / name 空串均 error 拦截不抛异常')
    else fail(`toggleMember 非法参数拦截失败：t5=${JSON.stringify(t5)} t6=${JSON.stringify(t6)}`)
  } else {
    fail('toggleMember 不是函数（未从 TaskCard 普通块导出，候选网格切换无法直测）')
  }
```

- [ ] **Step 2: 跑校验确认新断言 FAIL**

Run: `node scripts/verify-taskboard-sfc.mjs`
Expected: 含 `FAIL toggleMember 不是函数（未从 TaskCard 普通块导出，候选网格切换无法直测）`，退出码 1

- [ ] **Step 3: 在 TaskCard.vue 普通 `script` 块实现 toggleMember（addMember 之后）**

```js
/**
 * 候选网格切换队员（2026-12-17 抽屉内多选添加队员）：未入队→加入（复用 addMember 去重与
 * 错误语义），已入队→移出；被移出者是队长则顺位给剩余首位，队伍清空则队长置空。
 * 返回 { members, leader, error }，非法入参 error 拦截不抛异常。
 * @param {string[]} members 当前队员 id 列表
 * @param {string} leader 当前队长 id（可为空串）
 * @param {string} name 切换的 agent id
 */
export function toggleMember(members, leader, name) {
  if (!Array.isArray(members)) return { members: [], leader: leader || '', error: '队员列表无效，无法操作' }
  if (typeof name !== 'string' || name.trim() === '') return { members, leader: leader || '', error: 'agent 名为空，无法操作' }
  if (!members.includes(name)) {
    const res = addMember(members, name)
    return { members: res.members, leader: leader || '', error: res.error }
  }
  const next = members.filter((m) => m !== name)
  return { members: next, leader: leader === name ? (next[0] || '') : (leader || ''), error: '' }
}
```

- [ ] **Step 4: 跑校验确认 PASS**

Run: `node scripts/verify-taskboard-sfc.mjs`
Expected: `PASS toggleMember` 5 条全过 + 尾行 `TaskBoard 拖拽任务栏全部契约断言通过`，退出码 0

- [ ] **Step 5: Commit**

```bash
git add src/components/workbench/TaskCard.vue scripts/verify-taskboard-sfc.mjs
git commit -m "feat(ui): 任务卡 toggleMember 纯函数（候选切换加入/移出/队长顺位）"
```

---

### Task 2: 编辑抽屉候选网格 UI（先断言后实现）

**Files:**
- Modify: `scripts/verify-taskboard-sfc.mjs`（第 694-695 行旧空态文案断言整段替换为候选网格断言）
- Modify: `src/components/workbench/TaskCardEditor.vue`（import 行、setup 函数区、member-slot 之后模板、style 段）

**Interfaces:**
- Consumes: Task 1 的 `toggleMember(members, leader, name)`（从 `'./TaskCard.vue'` import）；既有 `ensureTitle()`、`buildInput(patch)`、`ElMessage`、`AvatarIcon`、`personaNameOf(id)`、`roleKeyOf(id)`、`roleNameOf(id)`、`tileTitle` 同风格的展示函数。
- Produces: TaskCardEditor 模板类名 `candidate-block`/`candidate-grid`/`candidate-tile`/`is-in-team`/`candidate-check`/`candidate-crown`/`candidate-name`/`candidate-role`/`candidate-empty`（校验断言依赖这些字面量）；setup 函数 `isInTeam(id)`、`candidateTitle(id)`、`onToggleCandidate(id)`。

- [ ] **Step 1: 改 verify-taskboard-sfc.mjs 断言（失败测试）**

将第 694-695 行（`队员区空态引导文案「拖左侧 agent 卡片到列表摘要卡上入队」保留` 的 pass/fail 对）整段替换为：

```js
// 12.6 候选网格（2026-12-17 抽屉内多选添加队员）：区块标题/候选卡/高亮/空态/切换保存契约
if (cardTpl.includes('添加队员')) pass('候选网格区块标题「添加队员」存在')
else fail('候选网格区块标题「添加队员」缺失')
if (cardTpl.includes('class="candidate-tile"')) pass('候选网格候选卡 class="candidate-tile" 存在')
else fail('候选网格候选卡 class="candidate-tile" 缺失')
if (cardTpl.includes('onToggleCandidate')) pass('候选卡点击绑定 onToggleCandidate（勾选切换即保存）')
else fail('候选卡未绑定 onToggleCandidate')
if (cardTpl.includes('is-in-team')) pass('候选卡已入队高亮 is-in-team')
else fail('候选卡缺 is-in-team 高亮态')
if (cardTpl.includes('工位清单为空')) pass('候选网格空态文案「工位清单为空」存在（工位清单为空时兜底提示）')
else fail('候选网格空态文案「工位清单为空」缺失')
if (cardSetup.includes("import { buildTaskMd, formatSize, toggleMember } from './TaskCard.vue'")) pass('TaskCardEditor 引入 toggleMember（普通块导出直测契约）')
else fail('TaskCardEditor 未按契约引入 toggleMember')
if (/function onToggleCandidate[\s\S]{0,200}if \(!ensureTitle\(\)\) return/.test(cardSetup)) pass('onToggleCandidate 走 ensureTitle 前置校验（未填标题拦截，不 emit save）')
else fail('onToggleCandidate 缺 ensureTitle 前置校验')
```

- [ ] **Step 2: 跑校验确认新断言 FAIL**

Run: `node scripts/verify-taskboard-sfc.mjs`
Expected: 上述 7 条候选网格断言全 FAIL，退出码 1

- [ ] **Step 3: 实现 TaskCardEditor.vue**

3a. import 行（现第 25 行）改为：

```js
import { buildTaskMd, formatSize, toggleMember } from './TaskCard.vue'
```

3b. setup 中 `onKick` 函数（现第 284-289 行）之后新增：

```js
// 候选网格（2026-12-17 抽屉内多选添加队员）：勾选集=队员全集，点击切换即入队/移出；
// 变更走既有保存链路（ensureTitle → buildInput → emit save），队长顺位语义由 toggleMember 承载
function isInTeam(id) {
  return (props.card.members || []).includes(id)
}

function candidateTitle(id) {
  const role = roleNameOf(id)
  const inTeam = isInTeam(id)
  return `${id}${role ? `（${role}）` : ''}｜点击${inTeam ? '移出队伍' : '加入队伍'}`
}

function onToggleCandidate(id) {
  if (!ensureTitle()) return
  const res = toggleMember(props.card.members || [], props.card.leader || '', id)
  if (res.error) {
    ElMessage.warning(res.error)
    return
  }
  emit('save', buildInput({ members: res.members, leader: res.leader }), props.card)
}
```

3c. 模板：`member-slot` 区块（现第 657-676 行）闭合 `</div>` 之后、`card-actions` 区块之前新增：

```html
    <!-- 候选网格（2026-12-17 抽屉内多选添加队员）：工位 agent 全量候选，已入队打勾高亮、队长 👑；
         点击切换即 emit save（toggleMember 承载加入/移出/队长顺位），摘要卡拖拽入队链路保留不变 -->
    <div class="candidate-block">
      <div class="candidate-title">添加队员</div>
      <div v-if="!agents || !agents.length" class="candidate-empty">工位清单为空，无法添加队员</div>
      <div v-else class="candidate-grid">
        <div
          v-for="a in agents"
          :key="a.id"
          class="candidate-tile avatar-hover-host"
          :class="{ 'is-in-team': isInTeam(a.id) }"
          :title="candidateTitle(a.id)"
          @click="onToggleCandidate(a.id)"
        >
          <span v-if="isInTeam(a.id)" class="candidate-check">✓</span>
          <span v-if="isInTeam(a.id) && a.id === card.leader" class="candidate-crown">👑</span>
          <AvatarIcon :role-key="roleKeyOf(a.id)" :agent-name="a.id" :size="32" />
          <span class="candidate-name">{{ personaNameOf(a.id) || a.id }}</span>
          <span v-if="roleNameOf(a.id)" class="candidate-role">{{ roleNameOf(a.id) }}</span>
        </div>
      </div>
    </div>
```

3d. style 段（`.member-tile` 相关样式之后）新增紧凑候选卡样式，视觉语言照抄 member-tile（虚线勾选高亮 + 已入队主色描边），尺寸紧凑（头像 32px）：

```css
/* 候选网格（2026-12-17 抽屉内多选添加队员）：工位 agent 全量候选，紧凑卡片、
   已入队主色描边 + 右上角 ✓；视觉语言照抄 member-tile（hover 上浮 + is-leader 描边思路） */
.candidate-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.candidate-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

.candidate-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
}

.candidate-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 6px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}

.candidate-tile:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.candidate-tile.is-in-team {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.candidate-check {
  position: absolute;
  top: 4px;
  right: 6px;
  font-size: 12px;
  color: var(--el-color-primary);
}

.candidate-crown {
  position: absolute;
  top: 4px;
  left: 6px;
  font-size: 12px;
}

.candidate-name {
  font-size: 12px;
  color: var(--el-text-color-primary);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.candidate-role {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.candidate-empty {
  padding: 12px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
  text-align: center;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
}
```

- [ ] **Step 4: 跑校验确认 PASS**

Run: `node scripts/verify-taskboard-sfc.mjs`
Expected: 7 条候选网格断言全 PASS、既有全部契约断言仍 PASS、尾行 `TaskBoard 拖拽任务栏全部契约断言通过`，退出码 0

- [ ] **Step 5: Commit**

```bash
git add src/components/workbench/TaskCardEditor.vue scripts/verify-taskboard-sfc.mjs
git commit -m "feat(ui): 任务卡编辑抽屉内候选网格多选添加队员"
```

---

### Task 3: 全量验证与收尾

**Files:** 无新改动，验证岗执行。

**Interfaces:**
- Consumes: Task 1/2 产物（toggleMember、候选网格、两个 commit）。
- Produces: 验证报告（证据：各校验脚本输出尾行、git log 提交号、gitnexus detect_changes 结论）。

- [ ] **Step 1: 全量校验脚本跑绿**

Run: `node scripts/verify-taskboard-sfc.mjs && node scripts/verify-workbench-sfc.mjs`
Expected: 两脚本均 0 FAIL（taskboard 尾行 `TaskBoard 拖拽任务栏全部契约断言通过`）

- [ ] **Step 2: 变更范围核查**

Run: `git log --oneline -3` 与 `git show --stat HEAD~1 HEAD`
Expected: 仅 TaskCard.vue、TaskCardEditor.vue、verify-taskboard-sfc.mjs 三文件变更，两个提交信息符合 `feat(ui):` 规则

- [ ] **Step 3: 缺陷回单口径**

发现缺陷按「现象 + 复现步骤 + 期望/实际 + 证据」回单给 frontend_dev；验证全过才交 CTO 验收。

---

## Self-Review 结论

- 规格覆盖：设计文档 7 条设计点分别落 Task 1（第 4 条切换语义）与 Task 2（第 1-3、5-7 条 UI 与链路）；验收口径 1-6 落各验证步骤与 Task 3。
- 类型一致：toggleMember 三参签名与 `{ members, leader, error }` 返回在 Task 1 定义、Task 2 消费一致；断言字面量（candidate-*、is-in-team）与实现模板逐一对应。
- 步骤单动作：每步要么写一个测试、要么写一段实现、要么跑一条命令、要么一次提交。
- 比例：计划以签名+断言为主，无实现转录。
