# 设计：任务卡「添加队员」候选只默认展示有岗位的 agent

日期：2026-12-17
状态：待用户批准
负责人：lizhengkai_skill（CTO）

## 意图与背景

工作台新建/编辑任务卡时，「添加队员」候选网格目前展示工位全量 agent。
无岗位的 agent（description 里匹配不出岗位的）混在里面，干扰选人。
需求：默认只展示有岗位的 agent，其余隐藏，点「更多」才展示。

## 目标

- 候选网格默认只渲染「有岗位」的 agent（matchRole 从 description 匹配出岗位，即 roleNameOf 非空）。
- 候选区提供「更多」开关：点开展示全部候选（含无岗位的），再点收起。
- 已入队但无岗位的 agent 在收起态保持可见（已勾选的候选永远可见，避免「选了人却找不到」的困惑）。
- 队员区、拖拽入队链路不受影响。

## 非目标

- 不改工位卡片墙（WorkbenchPage 左侧墙仍全量展示）。
- 不改后端与任务卡数据结构。
- 不新增岗位配置能力。

## 方案取舍

1. （选定）纯前端本地过滤：TaskCardEditor 内把候选清单拆成「有岗位（+ 已入队兜底）」与「无岗位」两段，一个 ref 开关控制。改动一个文件、零接口变更、零数据迁移。
2. 后端过滤：插件接口加 hasRole 参数。—— 杀鸡用牛刀，岗位判定本来就在前端 matchRole，且拖拽链路仍需要全量清单。
3. 岗位分组常驻展示（两组并排）。—— 抽屉宽度有限，常驻两组占空间，且需求明确说「其它隐藏」。

## 设计要点

- 文件：src/components/workbench/TaskCardEditor.vue（仅此一个）。
- 新增 `showAllCandidates` ref（默认 false）。
- 新增 computed `visibleCandidates`：收起态 = 有岗位候选 ∪ 已入队候选；展开态 = 全量。顺序保持 props.agents 原序。
- 候选标题行右侧加 text 小按钮：「更多（N）」/「收起」，N 为被隐藏的无岗位候选数；N=0 时按钮不渲染。
- 无岗位候选卡不额外加样式：现有 roleNameOf 为空时本来就不显示岗位标签，天然区分。
- 岗位判定复用现有 matchRole / roleNameOf，不新造接口。

## 验证

- 跑 scripts/verify-agentboard-sfc.mjs（compiler-sfc 编译校验）。
- 若该脚本不覆盖本文件，补跑 tsc/vitest 同口径校验（按仓库既有验证命令为准）。
- 交付证据：校验命令输出。
