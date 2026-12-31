# 目录配置功能实施计划

对应规格：SPEC-20261231-DIRECTORY-CONFIG-V1（docs/superpowers/specs/2026-12-31-directory-config-design.md）

## Task 1 插件目录配置服务与单测

文件：

- 新增 `plugin/src/services/directories.ts`
- 新增 `plugin/test/directories.test.ts`

步骤：

1. 先写单测 `plugin/test/directories.test.ts`，覆盖：
   - 默认值：`defaultDirectories()` 四项为 homedir 下默认路径；
   - `readDirectoryConfig(configHome)`：文件缺失返回默认、JSON 损坏返回默认、非法字段回退默认、合法字段生效；
   - `writeDirectoryConfig(configHome, input)`：相对路径拒绝、目录不存在拒绝、`..` 段拒绝、超长拒绝、空串表示恢复默认不落盘该字段、合法写入后文件内容正确；
   - `resolveDocRoots(configHome, injected)`：注入优先；未注入时 httpfile/apollo/project 根替换为配置值，global 不变；
   - `resolveProjectDocsRoots(configHome)`：返回配置后的 api / projectDoc / apollo。
2. 跑 `npx vitest run test/directories.test.ts` 确认红灯。
3. 实现 `directories.ts`：
   - 常量 `DIRECTORIES_RELATIVE = "amui/directories.json"`；
   - 类型 `DirectoryKey = "api" | "projectDoc" | "apollo" | "project"`、`DirectoryConfig`、`DirectoryItem`、`DirectoryReadResult`；
   - `DirectoryConfigError extends Error { readonly code = "directory_invalid" }`；
   - `defaultDirectories()`、`directoriesFilePath(configHome)`、`readDirectoryConfig(configHome)`、`writeDirectoryConfig(configHome, input)`、`resolveDocRoots(configHome, injected?)`、`resolveProjectDocsRoots(configHome)`、`buildDirectoryReadResult(configHome, memoryPath?)`；
   - 写文件复用 `atomicWrite`（services/files.ts）。
4. 跑测试转绿。

## Task 2 RPC 契约与 handlers 接线

文件：

- 修改 `plugin/src/rpc.ts`：新增 `directories.read`（input `{}`，output 含 home/configPath/items）与 `directories.write`（input 四字符串，output `{ ok }`，errors `directory_invalid`）。
- 修改 `plugin/src/handlers.ts`：
  - `docs.tree` / `docs.read` / `docs.open` / `workspace.projects` 改用 `resolveDocRoots(deps.configHome, deps.docsRoots)`；
  - `projectDocs.tree` 改用 `resolveProjectDocsRoots(deps.configHome)`；
  - 新增 `directories.read`（调用 `buildDirectoryReadResult(deps.configHome, deps.chamberMemoryPath)`）与 `directories.write`（捕获 `DirectoryConfigError` 转 `context.error("directory_invalid", ...)`）。
- 在 `plugin/test/directories.test.ts` 增加 handlers 动态生效用例：用临时 configHome 调 `createHandlers`，写入新根后 `docs.tree`、`projectDocs.tree`、`workspace.projects` 立即使用新根。
- 跑 `npx vitest run` 与 `npx tsc --noEmit`。

## Task 3 前端门面、store、菜单、路由与目录配置页

文件：

- 修改 `src/api/client.js`：新增 `directoriesRead`、`directoriesWrite`。
- 修改 `src/stores/opencode.js`：新增 `directories`、`directoriesLoaded`、`loadDirectories`、`saveDirectories` 并暴露。
- 新增 `src/components/config/DirectoryConfig.vue`：说明条 + 配置文件路径 + 刷新/保存按钮 + 目录卡片列表（可编辑项输入框、只读项文本、存在状态标签、默认路径、恢复默认）。
- 修改 `src/router/index.js`：新增 `/directories` 路由。
- 修改 `src/App.vue`：导航「数据」分区加「目录配置」，pageConfigs 同步，引入 Folder 图标。

## Task 4 清理前端硬编码路径

文件：

- 修改 `src/components/dashboard/DocumentTree.vue`：方案文档根与路径提示改为读 `store.directories`，删除 `/Users/lizhengkai/...` 常量。
- 修改 `src/components/dashboard/ProjectStats.vue`：项目根提示改为读 `store.directories` 动态显示。

## Task 5 校验脚本与回归

文件：

- 新增 `scripts/verify-directory-config-sfc.mjs`。
- 跑全部既有 verify 脚本、`npm run build`、插件 `vitest run` 与 `tsc --noEmit`。

## Task 6 实测与文档记录

1. 用户重启 opencode server 后 CDP 实测 `/directories` 保存与生效。
2. 更新 spec 状态为已实施待验收，勾选本计划，复制 spec 与 plan 到 project_doc。
3. 追加工作日记与思维片段。

## 实施记录（2026-12-31）

- Task 1 完成：新增 `plugin/src/services/directories.ts`（默认值、读取回退、写入校验与原子写、根解析、展示项、`DirectoryConfigError`）与 `plugin/test/directories.test.ts`（20 项用例）；先红后绿。
- Task 2 完成：`rpc.ts` 新增 `directories.read` / `directories.write`（errors: `directory_invalid`）；`handlers.ts` 的 `docs.tree` / `docs.read` / `docs.open` / `workspace.projects` 改为每次请求 `resolveDocRoots(deps.configHome, deps.docsRoots)`，`projectDocs.tree` 改为 `resolveProjectDocsRoots(deps.configHome)`；单测验证连续两次写配置后三类 RPC 各自立即使用新根。
- Task 3 完成：`client.js` 新增 `directoriesRead` / `directoriesWrite`；store 新增 `directories` / `loadDirectories` / `saveDirectories` / `directoryItem` / `abbreviateHome`；新增 `src/components/config/DirectoryConfig.vue`；路由 `/directories`；`App.vue`「数据」分区新增「目录配置」菜单与 pageConfigs。
- Task 4 完成：`DocumentTree.vue` 删除 `/Users/lizhengkai/...` 硬编码，方案文档根与分组提示读目录配置；`ProjectStats.vue` 项目根提示改为动态。
- Task 5 完成：新增 `scripts/verify-directory-config-sfc.mjs`（39 项断言全过）；既有 verify 脚本全过（`verify-usage-agg` / `verify-usage-store` 为既有失败，与本次无关）；`npm run build` 成功（2.04s）；插件 `vitest run` 19 文件 531 项全过；`tsc --noEmit` exit 0。
- Task 6 实测（2026-12-31）：当前运行的 opencode server 已直接响应 `directories.read`（无需重启）。CDP 1400×1400 浅色打开 `/directories`：6 行目录项、4 个输入框、标签「存在/存在/存在/存在/只读/只读」、菜单高亮「目录配置」；把接口文档根改为临时目录保存后提示「已保存，立即生效」，配置文件写入该路径，`docs.tree` 的 httpfile children 立即变为 `["verify-demo"]`；点「恢复默认」保存后 `docs.tree` 恢复原目录；填相对路径保存提示「接口文档根路径必须是绝对路径或以 ~/ 开头」且不写盘；首页 rootHint 与文档树分组路径缩写显示正确；深色模式文字可读。实测后已删除临时配置文件 `~/.config/opencode/amui/directories.json` 与临时目录，环境恢复原状。
- 实施中修正：写入时与默认路径相同的值不落盘（与设计「只写改过的项」一致），补 1 条单测。
- 未执行 git 写操作（未授权）；改动留在工作区待用户验收。
