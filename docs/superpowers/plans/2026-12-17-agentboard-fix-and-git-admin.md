# 2026-12-17 Agent 管理平台修复与 git_admin 岗位接入

## 任务单（用户 2026-12-15 16:01 下发，2026-12-17 执行）

1. agent 配置模块刷新报错 → 修复
2. agent 卡片列出中文名（写死也行）→ 验证已有功能 + 写死兜底
3. git_admin 分配岗位（项目仓库管理）+ 验证分配岗位功能 → 新增岗位模板

## 根因（探明，有日志证据）

- 报错链：`AgentEditor.refreshAll` → `loadAgentFiles`（src/stores/opencode.js:323）→ RPC `agents.list.files` → 服务端 500。
- 服务端日志（~/.local/share/opencode/log/opencode.log）：`failed to encode response ... reason="Expected JSON value at [\"output\"]"`。
- 根因：`plugin/src/services/agents.ts` 未提交新增的 `readAgentFileEntry` 对缺失 frontmatter 字段显式赋 `undefined`
  （`mode: frontmatter.mode || undefined`）；`~/.config/opencode/agents/penetration_test.md` 缺 `model` 字段 →
  响应数组成员含 `model: undefined` → opencode RPC 编码器拒绝 → 整个列表 500。
- 连带影响：文件清单、人格名（BriefingCard 预拉）、岗位徽章全部失败；git_admin 因无岗位模板命中被「未设岗折叠」隐藏。

## 现状（已有功能，需验证而非重建）

- 中文名：卡片主显示 `row.personaName`（2026-12-16 已实现），数据来自 `extractPersona`（src/utils/agentfile.js:314）解析正文「## 人格特征」首句。
- 岗位分配：AgentEditor 抽屉已有岗位选择（选岗位→套用模板描述→落盘 description「岗位名：」前缀），`matchRole`（src/constants/agentRoles.js:347）前缀优先匹配。
- 各 agent 实测人名：backend_dev=吴八哥、db_admin=嘉索颖、frontend_dev=李小跳、git_admin=葛提交、penetration_test=谢永利、skill_creator=李大壮、lizhengkai_skill=无人格特征（保持 id 显示）。
- git_admin.md：description 前缀已是「Git 管理员：」，正文人名「仓库管理员葛提交」（「仓库管理员」不在 PERSONA_ROLE_WORDS 词表）。

## 子任务

### A（backend_dev）修复 agents.list.files RPC 500
- `plugin/src/services/agents.ts` `readAgentFileEntry`：有值才加键，任何路径不产生 `undefined` 值（可选字段缺键而非 undefined）。
- `plugin/test/agents.test.ts` 补用例：缺 model/mode 的文件 → 条目 JSON.stringify 后无 undefined、无多余键；正常文件三标量正确。
- 验证：plugin 目录 `npx vitest run` + `npx tsc --noEmit`，报告带输出证据。

### B（frontend_dev）岗位模板「Git 管理员」+ 中文名兜底
- `src/constants/agentRoles.js`：AGENT_ROLES 新增「Git 管理员」岗位（duty 写项目仓库管理职责），格式对齐既有模板（frontmatter + promptBody）。
  matchRole 前缀命中 git_admin description，卡片亮岗位徽章、不再被折叠；新建向导自动出现该岗位卡。
- `src/utils/agentfile.js`：PERSONA_ROLE_WORDS 加「仓库管理员」→ git_admin 人格名正确解析为「葛提交」。
- 中文名写死兜底：agentfile.js 导出 `FALLBACK_PERSONA_NAMES`（id→中文名六人映射），mergeAgentView 与 BriefingCard 在 RPC 结果无人格名时兜底注入。
- 验证：`node scripts/verify-agentboard-sfc.mjs`、`node scripts/verify-briefing-sfc.mjs`、`node scripts/verify-agentfile-persona.mjs`，报告带输出证据。

### C（penetration_test）验证（依赖 A、B 完成）
- 单元级：跑 plugin vitest 全量 + 两个前端 SFC 校验脚本，确认全绿。
- 数据级：直接调用 `listAgentFiles(实际 configHome)` 断言返回 JSON-safe（7 个文件条目、penetration_test 无 model 键、git_admin description 前缀正确）。
- 功能级结论：git_admin 卡片应显示岗位「Git 管理员」+ 中文名「葛提交」且不被折叠；给出用户刷新页面后的确认清单。

## 边界

- 子代理禁止：重启 dev server（5173）与 opencode-server、git 写操作、数据库操作。
- 现网文件 `~/.config/opencode/agents/*.md` 本轮不修改（git_admin 落岗位靠 description 已有前缀，无需改文件）。
- lizhengkai_skill 无中文名来源，不写死（待用户给定后再补）。
