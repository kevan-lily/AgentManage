# 设计：任务列表标识项目 + 首页刷新机制分级改造

日期：2026-12-17
状态：待用户批准
涉及组件：AgentMatters.vue、Dashboard.vue、GitAdminLog.vue（均 src/components/dashboard/）
配套校验：verify-agentmatters-sfc.mjs、verify-dashboard-sfc.mjs、verify-gitadminlog-sfc.mjs

## 一、意图与为什么

1. 员工事项是全局视角（全队会话混在一起），任务列表里看不出某个任务属于哪个项目，加项目名标识。
2. 现状首页只有一个 30s 全局定时器刷全部 8 类组件，员工事项的待拍板/运行状态要等 30s 才更新；用户要分级节奏：全局 45s、员工事项动态 3s/10s、Git 提交日志 20s。

## 二、目标 / 非目标

目标：
- 放大态与收起态任务列表都标识项目名（用户拍板：两处都加）。
- 全局刷新 30s → 45s；员工事项动态 3s（有运行中）/ 10s（无运行中）；Git 提交日志 20s 自治。

非目标：
- 不改任何数据接口与 store 数据结构（location.directory 是会话自带字段，现成可用）。
- 不做页面不可见（后台 tab）暂停刷新等节流优化（现状未做，保持一致）。
- 不动 DDL 审计卡、思维片段等其余模块的刷新节奏（随全局 45s）。

## 三、方案取舍（已裁决）

**项目名来源**：取会话自带 `s.location?.directory` 的 basename（如 `.../WorkStation/AgentManangeUI` → `AgentManangeUI`）；空值不渲染。备选「按 directory 映射 ProjectStats 的项目别名」被否：引入跨组件依赖，目录名已足够识别。

**刷新职责划分**：员工事项与 Git 提交日志从 Dashboard 全局刷新中剥离，各自自治定时器；全局 45s 只刷其余 6 类。备选「保留全局兜底刷新」被否：两套节奏重复拉数，浪费请求（两卡已有防重入锁，剥离后无并发风险）。

**员工事项动态频率实现**：watch `usageStore.activeSessionCount`（现有态势行「运行中」同口径）变化时重设 interval：>0 用 3000ms，否则 10000ms；心跳仍走现有 refreshSilent（静默不闪卡，同时拉待拍板 + 推进 tickNow）。备选「固定 1s tick 计数触发」被否：每秒空跑，事件驱动更干净。

## 四、改动明细

### A. AgentMatters.vue —— 项目标识
- 新增纯函数 `projectNameOf(s)`：`s.location?.directory` 取 basename（末段非空路径），空返回 `''`。
- 放大态 `session-card.detail-task` 的 session-header：时间左侧加 `<el-tag size="small" effect="plain">项目名</el-tag>`，`v-if` 有值才渲染。
- 收起态 `matter-task-item`：标题行尾加小字 `<span class="matter-task-project">项目名</span>`，`v-if` 有值；样式 11px、#9ca3af、flex-shrink:0（深色模式 #9ca3af 同用）。

### B. AgentMatters.vue —— 动态刷新
- 删固定 `REFRESH_MS = 10000`，新增 `refreshIntervalMs` computed：`usageStore.activeSessionCount > 0 ? 3000 : 10000`。
- `watch(refreshIntervalMs)`：变化时 clearInterval + setInterval(refreshSilent, 新值)；onMounted 启动、onUnmounted 清理沿用现有结构。

### C. Dashboard.vue —— 全局 45s
- `startAutoRefresh`：countdown 初值与重置 30 → 45。
- `refreshAllComponents`：删除第 6 步（员工事项）与第 8 步（Git 提交日志）调用，注释同步；其余 6 类不变。
- 右下角倒计时提示组件逻辑不动（数值随 45s 自然变化）。

### D. GitAdminLog.vue —— 20s 自治
- 新增 `REFRESH_MS = 20000` + onMounted `setInterval(refresh, REFRESH_MS)` + onUnmounted 清理；refresh 既有 refreshBusy 防重入直接复用。

### E. 校验脚本断言更新
- verify-agentmatters-sfc.mjs：projectNameOf 存在与 basename 逻辑、模板两处 `v-if` 绑定、动态 interval（3000/10000 + watch）断言。
- verify-dashboard-sfc.mjs：45 断言、refreshAllComponents 不再调 briefingCardRef/gitLogRef 断言。
- verify-gitadminlog-sfc.mjs：20s interval 挂载/卸载断言。

## 五、风险与边界

- 3s 档请求量：每轮约 3 个 RPC（会话列表/运行中计数/待拍板两项），静默刷新无 UI 闪烁；内网管理台可接受。
- 运行中计数靠员工事项自身心跳 + 全局 45s 双路更新，档位切换最迟一个心跳周期内生效。
- 收起态行窄，项目名小字放行尾、超长整行省略号策略已由现有 flex/min-width:0 结构兜住。

## 六、新增项（用户批准时追加）：员工卡状态标识收敛到岗位 tag

### 现状
卡头现有三层标识：头像动画（AvatarIcon working）+ 状态灯（status-dot，绿呼吸/灰）+ 文字标签（status-tag「工作中/空闲」）+ 岗位 tag（独立灰色 info）。

### 目标形态（用户口径）
- **删除** status-dot 与 status-tag 两层"额外标识"（模板 + 样式 + 深色模式段同步清理）。
- **保留**头像动画（AvatarIcon 的 working prop，仍由 g.working 驱动）。
- **岗位 tag 承载全部状态色**：空闲=灰（info）、工作中=绿（success）、上下文过长=橙（warning）/红（danger）。

### 上下文过长定档（用户拍板：绝对阈值）
- 上下文占用 = 该员工**最近活跃会话**（运行中会话优先，否则 time.updated 最新）的 `tokens.input + output + reasoning` 累计。
- ≥ 140K → 红（danger）；≥ 80K → 橙（warning）；不足 80K → 按工作中/空闲着色。
- 以主流 200K 窗口的 70%/40% 为参照；小窗口模型报警偏晚、大窗口偏早，内网管理台可接受（用户已知并选择）。

### 状态优先级（用户口径修正，2026-12-17 批准时追加）
- **橙/红（上下文过长）只在该 agent 正在执行任务（working=true）时判断展示；空闲（working=false）岗位 tag 一律灰（info），无论上下文多长。**
- working 前提内部分档：contextLevel=2 → 红（danger）、=1 → 橙（warning）、=0 → 绿（success）。
- 头像动画只跟 g.working 挂钩，不受上下文长度影响。
岗位 tag 加 title 悬浮提示状态原因（如「上下文 92K tokens」/「工作中」/「空闲」）。

### 实现
- `groupedWithStatus` 预计算扩展：working 之外新增 `contextLevel`（0 正常 / 1 警告 / 2 危险）与 `contextTokens`（数值），模板岗位 tag `:type` 与 `:title` 按映射取值；口径集中一处不漂移。
- 删除 status-dot / status-tag 相关样式（含深色模式段与呼吸动画残留）。

## 七、留给实现者

- el-tag 具体色调（plain 灰 / info）按现有卡片视觉就近选择，不加新色值。
- 校验脚本断言沿用各脚本既有写法（正向 + 防回潮反向断言）。
