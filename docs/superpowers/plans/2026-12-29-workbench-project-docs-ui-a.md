# 实施计划：工作台项目文档展示（方案 A）

- 对应规格：`docs/superpowers/specs/2026-12-29-workbench-project-docs-ui-a-design.md`
- 日期：2026-12-29
- 范围：仅工作台（SessionGraphPage embedded）新增项目文档折叠栏；项目配置菜单的读取与展示已另行完成

## 步骤

1. [x] 插件端只读 RPC：`git.commits`（git.ts 增 listCommits、rpc.ts、handlers.ts、测试）
2. [x] 插件端只读 RPC：`projectDocs.tree`（projectDocs.ts 新建、rpc.ts、handlers.ts、测试）
3. [x] 前端门面与工具：client.js 增 gitCommits / projectDocsTree；utils/projectDocs.js 增 loadProjectDocsOverview / summarizeProjectDocs
4. [x] 项目配置菜单读取展示：ProjectDetail 增「文档」tab（ProjectDocTrees.vue）与概览提交列表（ProjectCommitList.vue）；ProjectList 记住项目后自动预读并 toast 汇总
5. [x] 工作台方案 A：新建 ProjectDocsBar.vue；SessionGraphPage 的 #timeline-meta 插槽内挂载在任务说明下方（embedded 且 rootDirectory 非空）
6. [x] 验证：新 verify 脚本 + 既有 verify 脚本 + plugin vitest/tsc + npm run build
7. [ ] 结束后补写当日日记与思维片段，等待用户授权 git_admin 提交

## 契约摘要

- `git.commits`：`{ directory, limit? }` → `{ directory, commits: [{ hash, shortHash, message, author, date }] }`
- `projectDocs.tree`：`{ directory }` → `{ project, api, projectDoc, apollo }`，每套 `{ root, groups: [{ name, path, exists, fileCount, mtime, entries: [{ name, relPath, isDir, size, mtime, children }] }] }`
- 预览读取：接口文档 `readDoc('httpfile', '<group>/<relPath>')`、Apollo `readDoc('apollo', '<group>/<relPath>')`；VSCode 打开 `openDoc(同参)`；项目文档走 OpenCode server file API。
