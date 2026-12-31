# 目录配置功能设计（菜单可配置本机读取目录）

需求编号: REQ-20261231-DIRECTORY-CONFIG
规格编号: SPEC-20261231-DIRECTORY-CONFIG-V1
版本: v1.1
日期: 2026-12-31
covers: 插件目录配置服务、directories.read / directories.write 接口、前端「目录配置」菜单页、文档树与项目概览动态路径
状态: 已实施待验收（2026-12-31）

## 变更记录

| 版本 | 日期 | 说明 |
|---|---|---|
| v1.0 | 2026-12-31 | 初版，用户确认 4 个业务目录可配置、全局配置目录与记忆文件只读展示、首次上线需重启一次 opencode server |
| v1.1 | 2026-12-31 | 实施完成：与默认路径相同的值不落盘；状态改已实施待验收 |

## 一、背景与目标

AgentManageUI 的 amui 插件当前读取本机 6 处目录或文件，其中 4 个业务目录路径写死在插件代码与前端组件里，换机器或调整目录布局时无法改。

本次目标：

1. 在左侧菜单新增「目录配置」页，展示插件读取的全部目录，标明用途、当前路径、是否存在。
2. 4 个业务目录可编辑保存，保存后立即生效，不需要重启服务。
3. 全局配置目录与 OpenChamber 记忆文件只读展示，避免改坏插件自身数据存储。
4. 清掉前端写死的绝对路径，统一从插件配置读取。

## 二、当前读取目录清单

| key | 名称 | 默认路径 | 用途 | 可配置 |
|---|---|---|---|---|
| api | 接口文档根 | `~/Documents/Project/api_doc` | docs.tree「接口文档」分组、工作台文档管理器接口文档套、docs.read / docs.open 白名单（收 .http / .md） | 是 |
| projectDoc | 方案文档根 | `~/Documents/Project/project_doc` | 首页文档树「方案文档」分组、工作台文档管理器项目文档套、projectDocs.tree 的 projectDoc 根 | 是 |
| apollo | Apollo 配置根 | `~/Documents/Project/apollo_config` | docs.tree「Apollo 配置」分组、工作台文档管理器 Apollo 套、projectDocs.tree 的 apollo 根（收 .properties / .yml / .yaml / .xml / .sql / .md） | 是 |
| project | 项目根目录 | `~/Desktop/WorkStation` | workspace.projects 一级项目目录（只认含 .git 的目录）、docs.tree「项目文档」分组、docs.open 打开项目目录 | 是 |
| global | 全局配置目录 | `~/.config/opencode` | opencode.json、AGENTS.md、skills/、commands/、agents/、amui/ 数据文件（插件数据存储所在） | 否（只读） |
| memory | OpenChamber 记忆文件 | `~/.config/openchamber/memory.json` | 长期记忆页读写 | 否（只读） |

说明：项目配置页用户手动记住的项目目录存 `~/.config/opencode/amui/projects.json`，属于用户逐条选择的目录，不在本次配置范围。

## 三、方案取舍

| 方案 | 做法 | 结论 |
|---|---|---|
| A（采用） | 新增配置文件 `~/.config/opencode/amui/directories.json`，插件新增 `directories.read` / `directories.write`，每次处理相关请求现读该文件 | 保存后立即生效，不污染 OpenCode 主配置 |
| B | 写进 `~/.config/opencode/opencode.json` 自定义字段 | 需要重启 OpenCode 才重载，且污染主配置，不采用 |
| C | 只存浏览器 localStorage | 插件进程读不到，配置不生效，不采用 |

约束：改插件源码需要重启一次 opencode server 才能加载新接口（由用户手动重启，开发过程中不得自行重启）；此后修改路径配置不需要再重启。

## 四、配置存储与数据结构

存储文件：`<configHome>/amui/directories.json`，configHome 默认 `~/.config/opencode`。

```json
{
  "version": 1,
  "api": "/abs/path/to/api_doc",
  "projectDoc": "/abs/path/to/project_doc",
  "apollo": "/abs/path/to/apollo_config",
  "project": "/abs/path/to/WorkStation"
}
```

规则：

- 字段只写用户改过的项；缺省字段使用默认值（`homedir` 拼默认路径）；空串或与默认路径相同的值不写入文件。
- 落盘前把 `~` / `~/xxx` 展开为绝对路径；读取时若路径形态非法（非绝对路径、含 `..` 段、超长、非字符串）该项回退默认值。
- 文件缺失、JSON 损坏、非对象 → 全部使用默认值，不报错。
- 写入走 `atomicWrite`（同目录临时文件 + rename），JSON 缩进 2 空格、结尾换行。
- 读取时不要求目录存在（目录被删时文档树自然为空）；`directories.read` 用 `exists` 字段告诉前端当前是否存在。

## 五、接口规格

### 5.1 `directories.read`

入参：`{}`

出参：

```ts
{
  home: string,          // 当前用户主目录绝对路径，前端用于把路径缩写成 ~/...
  configPath: string,    // 配置文件绝对路径
  items: Array<{
    key: string,         // api | projectDoc | apollo | project | global | memory
    label: string,       // 中文名称
    usage: string,       // 用途说明
    path: string,        // 当前生效的绝对路径
    defaultPath: string, // 默认绝对路径
    exists: boolean,     // 当前路径是否存在
    editable: boolean    // 是否可编辑
  }>
}
```

items 顺序固定为：api、projectDoc、apollo、project、global、memory。

### 5.2 `directories.write`

入参：

```ts
{
  api: string,
  projectDoc: string,
  apollo: string,
  project: string
}
```

出参：`{ ok: boolean }`

错误码：`directory_invalid`（服务层抛 `DirectoryConfigError`，handler 用 `context.error("directory_invalid", message, {})` 透传中文原因）。

字段校验规则（四个字段同一套）：

1. 类型必须是字符串（RPC input schema 兜底）。
2. `trim()` 后为空串 → 视为恢复默认，该字段不写入配置文件。
3. 长度不得超过 4096 字符，超长拒绝，提示「路径过长（上限 4096 字符）」。
4. 不得包含 NUL 字符。
5. 按 `/` 或 `\` 拆段后不得出现 `..` 段，出现即拒绝，提示「路径含 ".." 段，拒绝路径穿越」。
6. 必须以 `/`、`~/` 或 `~` 开头；相对路径拒绝，提示「路径必须是绝对路径或以 ~/ 开头」。
7. `~` 单独出现展开为 home，`~/xxx` 展开为 `home/xxx`；展开后做 `path.resolve` 规范化。
8. 展开后的路径必须存在且是目录（`statSync().isDirectory()`）；不存在或不是目录拒绝，提示「目录不存在或不是目录: <路径>」。
9. 四个字段全部校验通过后才原子写文件；任一失败不写盘。

### 5.3 生效机制

- `docs.tree` / `docs.read` / `docs.open` / `workspace.projects`：每次请求调用 `resolveDocRoots(configHome, deps.docsRoots)`。有测试注入 `deps.docsRoots` 时直接用注入值；否则读取 `directories.json`，把 `DEFAULT_DOC_ROOTS` 中 `httpfile` / `apollo` / `project` 的 `root` 替换为配置值，`global` 固定为 configHome，其余白名单字段不变。
- `projectDocs.tree`：每次请求调用 `resolveProjectDocsRoots(configHome)`，返回 `{ api, projectDoc, apollo }` 三个配置后的根。
- 配置文件读写用同步读（小 JSON），不缓存，保证保存后下一次请求立即生效。

## 六、落库期望

无数据库变更。唯一持久化文件为 `~/.config/opencode/amui/directories.json`，写入采用原子写；其余业务数据不涉及落库。

## 七、数据库设计

无。本功能纯插件文件配置与前端页面，不涉及数据库表结构、索引或数据迁移。

## 八、前端设计

### 8.1 路由与菜单

- 路由：`/directories`，name `Directories`，懒加载 `src/components/config/DirectoryConfig.vue`。
- 菜单：`src/App.vue` 导航「数据」分区，在「项目配置」之前新增 `{ key: 'directories', title: '目录配置', icon: Folder }`；`pageConfigs` 同步加 `directories` 的标题与图标。

### 8.2 页面 `DirectoryConfig.vue`

- 顶部说明条：功能说明、配置文件路径（`directories.read` 返回的 `configPath`）、「刷新」「保存」按钮。
- 列表：每个目录一行卡片，显示名称、用途说明、状态标签（存在 / 不存在 / 只读）、输入框（可编辑项）或纯文本（只读项）、默认路径、「恢复默认」按钮（可编辑项）。
- 保存：把 4 个可编辑项的输入值传给 `directories.write`；成功后提示「已保存，立即生效」，重新拉取 `directories.read` 并刷新文档树缓存（`store.loadDocs()`）；失败用后端中文消息提示。
- 路径显示：输入框保留完整绝对路径，辅助文案用 `~` 缩写显示（用返回的 `home` 替换前缀）。
- 加载失败提示并可重试。

### 8.3 数据门面与 store

- `src/api/client.js` 增加 `directoriesRead()`、`directoriesWrite(payload)`。
- `src/stores/opencode.js` 增加 `directories`（read 返回结果）、`directoriesLoaded`、`loadDirectories()`、`saveDirectories(payload)`，并在 return 中暴露。

### 8.4 硬编码路径清理

- `DocumentTree.vue`：删除 `PROJECT_DOC_ROOT = '/Users/lizhengkai/Documents/Project/project_doc'`，改为从 `store.directories` 中 `key === 'projectDoc'` 的 `path` 取值；`listDirTree` 增加 `rootPath` 参数计算相对路径；`rootTitleMap` 改为 computed，按配置路径缩写显示。配置未加载成功时跳过方案文档组。
- `ProjectStats.vue`：`~/Desktop/WorkStation` 文案改为 computed，从 `store.directories` 中 `key === 'project'` 的 `path` 缩写显示，未加载时显示默认文案。

## 九、验收标准

1. 插件单测覆盖：默认值读取、配置文件缺失/损坏回退、写入校验各分支（相对路径、不存在目录、`..`、超长、空串恢复默认）、写配置后 `docs.tree` / `projectDocs.tree` / `workspace.projects` 立即使用新根。
2. 前端校验脚本 `scripts/verify-directory-config-sfc.mjs` 覆盖：路由、菜单项、页面调用 `directoriesRead` / `directoriesWrite` 与保存提示、`DocumentTree.vue` 无 `/Users/lizhengkai` 硬编码、`ProjectStats.vue` 动态项目根、client 门面与 store 暴露。
3. 回归：既有 verify 脚本全部通过，`npm run build` 成功，插件 `vitest run` 与 `tsc --noEmit` 通过。
4. CDP 实测（需用户重启 opencode server 后执行）：打开 `/directories`，修改一个目录保存，确认提示「已保存，立即生效」，刷新首页文档树与项目概览按新路径展示。

## 十、非目标

- 不把全局配置目录、OpenChamber 记忆文件做成可配置（只读展示）。
- 不做本机目录选择弹窗（浏览器无法访问本机目录树，使用输入框）。
- 不引入新依赖，不改动数据库。
