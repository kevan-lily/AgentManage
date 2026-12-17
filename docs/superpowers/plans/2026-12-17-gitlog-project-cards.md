# 首页 Git 提交日志按项目卡片化 Implementation Plan

**Goal:** 首页「Git 提交日志」从平铺时间线改为按项目分组的卡片列表，卡片展示项目名称、当前分支、最新 tag、最新提交记录，点击卡片展开该项目提交历史轨迹。

**Architecture:** 纯前端。`GitAdminLog.vue` 在普通 `<script>` 块新增分组纯函数，`<script setup>` 基于 `entries` 计算分组并用卡片网格渲染；`verify-gitadminlog-sfc.mjs` 按新契约重写断言（先改断言确认 FAIL，再改组件到 PASS）。不改插件、不改接口、不改 `Dashboard.vue`。

**Tech Stack:** Vue 3 `<script setup>`、Element Plus、Node 校验脚本 `@vue/compiler-sfc`。

**Spec:** `docs/superpowers/specs/2026-12-17-gitlog-project-cards-design.md`

## Global Constraints

- 全程简体中文：注释、UI 文案、断言文案。
- 数据链不动：`getAmuiRpc().gitLogList`、今日传 `{ date: localDateStr(new Date()) }`、全部传 `{}`、`r?.entries ?? r?.data?.entries ?? []`、`defineExpose({ refresh })`、刷新防重入锁与筛选切换补拉。
- 不重启 dev server；不做 git 写操作（提交交 git_admin）。
- 所有接口数据经 `{{ }}` 输出，禁止 `v-html`。
- 只改 `src/components/dashboard/GitAdminLog.vue` 与 `scripts/verify-gitadminlog-sfc.mjs`。

## Task 1：先改校验脚本契约（TDD 红灯）

- [ ] 重写 `scripts/verify-gitadminlog-sfc.mjs`：
  - 保留组件存在、SFC 三处编译零错误、`defineExpose({ refresh })`、`client.js` 门面、模板绑定对照、负向自检。
  - 纯函数导出清单改为：`localDateStr / shortHash / formatHm / formatMd / fileCount / previewFiles / filesTitle / projectName / normalizeDirectory / buildProjectGroups`，仍要求普通 `<script>` 块零 import。
  - 新增纯函数行为断言：
    - `projectName('/a/b/AgentManangeUI') === 'AgentManangeUI'`；尾部斜杠容错；空串返回「未指定项目」。
    - `normalizeDirectory` 去尾部斜杠、非字符串返回空串。
    - `buildProjectGroups` 按 directory 分组、组内 time 降序、组间按组内最新 time 降序；当前分支取组内最新记录 branch；最新 tag 取组内最新非空 tag；最新提交取组内最新含 commits 记录的首个 commit；计数正确。
  - 模板契约断言：
    - `v-for` 遍历分组卡片（如 `v-for="g in groups"`），卡片含项目名称 `g.name`、当前分支 `g.currentBranch`、最新 tag `g.latestTag`、最新提交 `g.latestCommit`。
    - 卡片可点击（`@click` 切换展开）且含展开态切换（`expandedKey`），展开区含时间线 `timeline` / `tl-axis` / `tl-dot` 且遍历 `g.entries`。
    - 卡头含「Git 提交日志」、`git_admin`、今日/全部切换、项目数与记录数、刷新按钮；汇总条四项保留；`v-loading="loading && entries.length === 0"`、`el-empty` 今日/全部文案、`el-alert` 错误态。
  - 运行 `node scripts/verify-gitadminlog-sfc.mjs`，确认因组件未改而出现预期 FAIL（红灯）。

## Task 2：实现 GitAdminLog.vue 项目卡片

- [ ] 普通 `<script>` 块新增 `normalizeDirectory`、`projectName`、`buildProjectGroups`（零 import、简体中文注释、JSDoc 风格与既有函数一致）。
- [ ] `<script setup>`：
  - 新增 `expandedKey = ref(null)` 与 `toggleExpand(key)`（同键收起，异键展开）。
  - `groups = computed(() => buildProjectGroups(entries.value))`。
  - 保留 `filter / loading / loadError / entries / emptyText / stats / refresh / defineExpose`。
- [ ] 模板：
  - 卡头记录数改为「N 个项目 · M 条记录」。
  - 汇总条保留。
  - 项目卡片网格：每卡顶部项目名 + 记录数 + 箭头；摘要区当前分支 / 最新 tag / 最新提交记录（短哈希 + 信息 + 文件数）；折叠提示「点击卡片查看提交历史轨迹」；展开区展示该组 `entries` 的时间线（time + 时间轴 + 徽章 + commit 列表，commit 列表沿用既有短哈希/文件预览写法）。
  - 卡片支持键盘 Enter / 空格切换，带 `role="button"` 与 `aria-expanded`。
  - 空态/错误态/首载 loading 保持不变。
- [ ] 样式：卡片网格 `display: grid` 自适应列数；窄屏单列；展开区有清晰分隔；沿用现有配色与等宽字体。
- [ ] 运行 `node scripts/verify-gitadminlog-sfc.mjs` 全绿。

## Task 3：整体验证

- [ ] `node scripts/verify-gitadminlog-sfc.mjs` 通过。
- [ ] `node scripts/verify-dashboard-sfc.mjs` 通过。
- [ ] `npx vite build` 成功。
- [ ] `cd plugin && npx vitest run` 与 `npx tsc --noEmit` 通过（确认插件未受影响）。
- [ ] 记录证据后交 penetration_test 复核，再交 git_admin 提交（提交后按历史规则询问是否打 tag 并推送）。
