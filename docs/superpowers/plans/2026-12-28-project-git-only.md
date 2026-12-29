# 项目列表只展示含 git 目录 Implementation Plan

> 版本：v1.0（2026-12-28）
>
> **For agentic workers:** 按任务顺序执行。步骤使用 `- [x]` 标记完成。

**Goal:** 项目列表（/project 页与首页项目概览）只渲染目录下存在 `.git` 的项目，非 git 目录不再展示。

**Architecture:** 数据源分两处：插件 `listWorkspaceProjects` 扫描 WorkStation 一级目录时增加 `.git` 存在性过滤；前端 store `loadProjects` 对服务端内置项目按 `vcs` 字段过滤、对最近项目记忆用既有 RPC `git.branches` 逐目录校验。

**Tech Stack:** Vue 3 SFC、Pinia store、OpenCode 插件（TypeScript + vitest）、Vite、校验脚本、CDP 组件实测。

**Spec:** `docs/superpowers/specs/2026-12-28-project-git-only-design.md`

## Global Constraints

- 全程简体中文注释与文案。
- 不新增接口、不落库、不改数据库。
- 验证入口：`cd plugin && npx vitest run`、`node scripts/verify-project-git-only-sfc.mjs`、全量 `scripts/verify-*.mjs`、`npm run build`、CDP 实测。

---

### Task 1: 插件扫描过滤 .git

**Files:**
- Modify: `plugin/src/services/docs.ts`
- Modify: `plugin/test/docs.test.ts`

- [x] `listWorkspaceProjects` 跳过目录下不存在 `.git`（目录或文件）的一级目录。
- [x] 插件测试补夹具：无 .git 的 `no-git-app` 被过滤、`.git` 目录与 `.git` 文件两种形态都收录。

### Task 2: store 项目过滤

**Files:**
- Modify: `src/stores/opencode.js`

- [x] 新增 `isGitProject`（`vcs` 为非空字符串）并用于 `loadProjects` 内置项目过滤。
- [x] 新增 `filterGitRemembered`（逐目录 `rpc.gitBranches` 校验，抛错排除），在 `loadProjects` / `rememberProject` / `forgetProject` 复用。

### Task 3: 校验与实测

**Files:**
- Add: `scripts/verify-project-git-only-sfc.mjs`

- [x] 校验脚本断言插件过滤、测试覆盖、store 过滤、组件编译与列表数据来源：10 PASS。
- [x] `plugin` 全量 vitest 482 PASS、`tsc --noEmit` 通过、全量 `scripts/verify-*.mjs` 29/31（既有 2 项环境性失败）、`npm run build` 退出码 0。
- [x] CDP 实测：`/project` 页 12 张 git 项目卡片且非 git 目录消失（5 PASS）；首页项目概览 12 个项目（1 PASS）。

### Task 4: 文档与记录

- [x] 文档复制到 project_doc，日记与思维片段已追加。
