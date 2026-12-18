# 设计文档：任务卡编辑抽屉内多选添加队员

日期：2026-12-17
负责人：lizhengkai_skill（首席技术官）
实现岗：frontend_dev
验证岗：penetration_test

## 背景与动机（intent / why）

工作台「组队任务栏」的任务卡编辑抽屉（TaskCardEditor，由 TaskBoard 挂单一 el-drawer 承载）里没有添加队员的入口。现在加队员只能：关抽屉 → 从左侧工位卡片墙拖 agent 卡片 → 落到列表摘要卡上。抽屉遮罩还会挡住卡片墙，拖拽很难发起（TaskBoard.vue 头注释 17-18 行已确认此链路"断在入口"）。目标：在抽屉里直接多选 agent 完成队员增减，消除"关抽屉才能拖拽"的断裂交互。

## 目标 / 非目标 / 反目标

- 目标：抽屉内新增「添加队员」候选网格，点击切换即完成入队/移出，变更立即持久化。
- 非目标：不改任务卡数据结构（members 仍是 agent id 字符串数组）、不改保存 RPC 契约、不重排抽屉其他区块。
- 反目标：不删除摘要卡上的拖拽入队链路（TaskCard 整卡 drop 与「新建任务卡」放置位保留）；不引入草稿确认弹窗之类的二次确认（与既有"即改即存"一致）。

## 约束

- 抽屉宽 680px、内容单列纵向，候选网格要紧凑（grid auto-fill 自适应列数）。
- 复用既有纯函数与语义：addMember（去重）、onKick 的队长顺位规则（队长被移出顺位给剩余首位，队伍清空队长置空）、ensureTitle（保存前置校验）、buildInput（组装保存入参）、emit save → TaskBoard.onSaveCard → store.saveTaskboard 保存链路。
- 候选来源 props.agents（工位 agent 清单，mergeAgentView 行 { id, description, ... }，TaskBoard 已透传进编辑器）。
- 展示复用既有函数：AvatarIcon（roleKeyOf）、personaNameOf（中文名）、roleNameOf（岗位）。

## 方案取舍（approaches）

- 方案 A：Element Plus 多选下拉（el-select multiple，候选项带头像+岗位 tag）。优点：占空间小；缺点：候选全貌需展开下拉才可见。
- 方案 B（用户已选定）：候选网格卡片。队员区下方平铺全部工位 agent 卡片（头像+中文名+岗位 tag），已入队打勾高亮，点击切换。优点：候选全貌一眼可见、与队员 tile 视觉统一；缺点：agent 多时抽屉被拉长。
- 用户拍板：形态选 B（候选网格卡片）；移除语义选全量管理——勾选集=队员全集，取消勾选已入队 agent 即移出，队长被取消按既有顺位规则处理；tile 上的 × 移出与点击转队长保留，两种方式并存。

## 设计（用户拍板后的落地口径）

1. TaskCardEditor.vue 队员区（member-slot）下方新增「添加队员」区块：区块标题 + 候选网格。
2. 候选网格数据源 props.agents；每张候选卡：AvatarIcon + 中文名（personaNameOf(id) || id）+ 岗位 tag（roleNameOf(id)）。
3. 已入队判定：props.card.members.includes(a.id)。已入队候选卡打勾高亮；若该 agent 是队长，候选卡带 👑 标识（与 tile 网格同源信息）。
4. 点击切换：未入队 → addMember 去重加入；已入队 → 按 onKick 同语义移出（队长移出则顺位剩余首位，清空则队长置空）。合并为一次 emit save（members 与 leader 一次写入）。
5. 变更即保存：ensureTitle 通过 → emit('save', buildInput({ members, leader }), props.card)。保存成功后容器刷新 editingCard 快照，props.card 换新引用，tile 网格与候选网格回显自动跟上（members 直绑 props.card 的既有 watch 规则）。
6. 空态文案替换：原「关闭抽屉后，拖左侧 agent 卡片到列表摘要卡上入队」改为候选网格自身承担空态——props.agents 为空时提示「工位清单为空，无法添加队员」。
7. 保留不动：TaskCard 摘要卡整卡 drop 入队、TaskBoard「新建任务卡」放置位 drop 建卡、tile 点击转队长、tile × 移出。

## 留给 builder 的部分（我的裁决，可改但要说明）

- 候选网格视觉：复用 member-tile 的设计语言但更紧凑（建议 44px 头像缩为 32px 或保持一致，builder 定，以整体协调为准）。
- 快速连点竞态：变更基于 props.card 快照计算，第二次点击若发生在保存成功刷新之前，可能覆盖第一次的变更——这与既有 onPromote/onKick 的窗口期一致，不单独加锁，不在本次放大改造；测试需覆盖并记录该行为边界。
- 校验脚本（既有从 TaskCard 提取纯函数块直接测的机制）不需要因本改动新增纯函数；若 builder 选择抽取新纯函数（如成员集合 diff），需保持「纯函数在非 setup 块导出供脚本直测」的项目惯例。

## 验收口径

1. 编译校验：vitest + tsc --noEmit（或项目既有校验脚本）通过。
2. 抽屉内勾选未入队 agent → 队员 tile 立即出现该 agent，列表摘要卡 crew-chips 同步；保存链路 toast「任务卡已保存」。
3. 取消勾选普通队员 → tile 移出；取消勾选队长 → 队长顺位给剩余首位，👑 移位正确；清空队伍 → 队长置空，导出任务单报「请先设置队长」。
4. 未填标题时点击候选卡 → toast「请输入任务标题」，不 emit 保存。
5. 摘要卡拖拽入队与新建放置位拖拽建卡不受影响。
6. 工位清单为空时候选网格显示空态提示，不报错。

## 2026-12-17 变更记录：用户反馈推翻「变更即保存」

- 用户反馈：新建任务卡抽屉里点第一个候选队员，卡片立即创建并保存、抽屉自动关闭，无法继续勾选其他队员；编辑场景下每点一下候选就落盘一次。推翻本设计第 37 行第 5 条「变更即保存」及验收口径第 2、4 条的即时保存口径。
- 新语义（草稿语义）：抽屉内选人/移出/转队长只改本地草稿（draftMembers/draftLeader），点「保存」按钮统一落盘；与抽屉既有 draftTitle/draftDesc/draftAttachments 草稿模式同口径。队长顺位语义仍由 toggleMember 纯函数承载。
- 保留即时保存的链路（不回归）：摘要卡 drop 入队（TaskCard emit save 即时保存）、已落盘卡删附件同步（onRemoveAttachment 有 id 立即 emit save）。
- 推翻理由：用户要连续选多人再统一保存，逐次落盘会打断操作并提前关抽屉。
- 实施范围：TaskCardEditor.vue 草稿化（草稿声明与 watch 同步、onToggleCandidate/onKick/onPromote 只写草稿、buildInput/leaderOptions/promptText/onExport 换草稿、模板绑定换草稿）、TaskBoard.vue 创建入口收敛（删除头部新建按钮，保留放置位与空态按钮两个互斥入口）、verify-taskboard-sfc.mjs 块 6 与块 12.5.1 断言按草稿语义改写。
