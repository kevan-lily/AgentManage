# 思维片段知识图谱重构设计：片段直连网（2026-12-10，已批准）

## 意图与缘由

现有图谱是「中心球 → 标签节点 → 条目节点」的三层星形：关联只有标签从属，是树不是网，片段之间没有横向边，看不到知识图谱最有价值的东西——意外关联。用户明确反馈「用标签做关联效果不好」。

本次重构：**节点=片段本身，边=片段间真实关联，力导向布局让结构自然浮现**。标签退居为过滤维度。

## 方案取舍（用户已拍板 A+C 叠加）

| 方案 | 思路 | 结论 |
|------|------|------|
| A 词面共现 | Intl.Segmenter 分词，共享关键词连边 | **采纳，实时打底** |
| B 语义向量 | embedding 相似度 | 否决：需接模型，当前量级收益不明显 |
| C LLM 生成关联 | 大模型批量判断相关对+理由 | **采纳，批次增强** |

已实测的可行性证据（2026-12-10）：

- 词面边：11 条真实片段、2-gram 补偿分词、DF>50% 剔除通用词后，产出 17 条强边（≥3 共享词），「amui RPC 两兄弟」「rc-server 技能↔演练」「共写保真↔insight.sh」等真实关联全部连上。
- 语义边链路：`llm.bitv-ex.com/v1/chat/completions` 用 `~/.local/share/opencode/auth.json` 的 `llmproxy.key` + **必须带 User-Agent 头**（服务端校验 UA 白名单，Node fetch 默认 UA 会 403）→ HTTP 200 实测通过。
- Intl.Segmenter：Node 22 与现代浏览器原生可用（builder check 已复核 `typeof Intl.Segmenter === 'function'`），中文需 2-gram 补偿（词级切分丢「插件」「共写」这类双字词），且剔除含停用字的 2-gram 碎片（「件的」「的保」）。

## 目标

1. 图谱视图重做：片段直连力导向网，黑白极简范式保留（发丝线、默认无文字、hover 浮现）。
2. 词面边前端实时计算（零落盘、零依赖、新增片段即时生效）。
3. 语义边由脚本批量生成落盘，带一句人话理由。
4. hover 一条边能回答「为什么相连」（共享词列表 / 语义理由）。

## 非目标

- 不做持续物理动画（布局一次性收敛，节点静止，node-in 淡入保留）。
- 不做 embedding 向量。
- 不加「同天/同 source 细线」辅助边（词面边密度已够，避免噪声；不够时再议）。
- 列表视图不动；片段记录/编辑的既有交互不动。
- 不做 UI 一键生成语义边按钮（前端不持有 key；edge.sh 脚本触发已覆盖场景）。

## 反目标

- 真实 apiKey / auth.json 内容出现在任何日志、报告、测试输出（一律脱敏）。
- 边计算拖慢图谱首帧（11 条毫秒级，几百条也要 <100ms；超预算再做增量）。

## 技术设计

### 数据层

**词面边（前端实时）**：`src/utils/graphEdges.js`（纯 JS，前端零依赖纪律；node:test 单测，见「测试与验收」）。

- 输入：**全量** entries 数组（注意：边计算永远基于全量片段，标签过滤只裁剪展示——否则 DF 阈值与强弱边判定会随过滤漂移，同一对边强弱翻转）。
- 分词输入口径：`title + tags.join + body` 拼接。`Intl.Segmenter('zh', {granularity:'word'})`；中文词进缓冲区做 2-gram；含停用字的 2-gram 剔除；英文/数字/代号保留长度≥2 或含数字者。
- 停用词表：内置常量导出（初始表从 11 条实测数据攒，DF>50% 运行时剔除兜底）。
- 建边：共享词数 ≥3 记强边、1-2 记弱边，权重=共享词 IDF 之和（归一化到 0.4~1.0 亮度区间）。
- id 为空串的残缺条目不参与连边。
- 输出：`{ edges: [{ a, b, shared: string[], weight }], keywords: Map<entryId, string[]> }`（keywords 供 hover 显示）。

**边合并展示**：同一对片段同时有词面边与语义边时合并为一条渲染边，对象带 `kind: 'lexical' | 'semantic' | 'both'`；视觉优先语义虚线，hover 签并列「共享：…｜语义：…」。

**语义边（落盘）**：`~/.config/opencode/amui/insights/graph-edges.json`。

```json
{ "version": 1, "generatedAt": 1796..., "model": "auto",
  "edges": [{ "a": "<entryId>", "b": "<entryId>", "reason": "一句话理由" }] }
```

- 独立文件，不混入 insights.json（避免共写竞态面扩大）。
- 自动被既有备份机制覆盖（backup.ts 按 amui 目录整目录递归收集，零改动——builder check 已核实）。
- 插件新增 RPC `edge.list`（读文件，不存在返回 `{version:1,edges:[]}`）与 `edge.save`（**全量替换**语义：LLM 每次全量重判天然幂等、悬空 id 自然清理；「读」仅用于损坏检测与 `.bak` 备份，照 `writeEntries` 范式：atomicWrite tmp+rename+失败清理 + `isCorruptOnDisk` 检测）。
- edge.save 校验：edges 数量上限 500、reason 长度上限、a≠b 且非空、过滤 a/b 不在当前 entries 的悬空边（服务端兜底，渲染侧再过滤一次）。
- RPC 样板照抄 insights：rpc.ts `objectShape` schema、handlers.ts deps 注入（`deps.edgesPath ?? defaultEdgesPath()`）、services 纯函数带路径参数。

**语义边生成脚本**：`~/.config/opencode/amui/edge.sh`（参考 insight.sh 范式）。

- 自动发现 opencode-server 端口与密码 → RPC `insight.list` 拉片段 → 调 llmproxy（key 从 auth.json 读，UA 头必带，prompt 要求输出严格 JSON 边数组、判定标准放宽到「同一工作主题」）→ RPC `edge.save` 写盘。
- 输出只报状态（生成 N 条边），**key 与响应原文绝不打印**。
- 触发方：agent 收工流程（记完片段顺手跑）+ 用户手动。页面图谱区显示「语义边更新于 X」。

### 前端（InsightStream.vue 图谱视图重做）

- 布局：手写力导向（~100 行：两两斥力 + 弹簧力 + 弱向心力，~300 次迭代收敛一次）。节点半径=3.5+度数缩放；孤立片段散布外围。
- 节点：只有片段节点。灰白点+微光（沿用 entry-dot 视觉）；hover 浮现标题+标签行+边点亮（related 机制沿用）；点击弹原文对话框（沿用）。
- 边：词面=实线（亮度=权重，常态 0.12~0.3，hover 相关 0.7）；语义=虚线（dash 3 3，略亮）。hover 到边上浮现小签：「共享：词1、词2」或语义理由（并列显示 both 类）。边 hover 热区加宽到 4px。
- 标签过滤入口：**新建**一行标签 chips 在图谱上方（builder check 发现设计原稿「既有 chips 行」不存在；数据源=全量片段标签聚合，点击沿用现有 `toggleTagFilter` 硬过滤语义；现有图内标签节点删除，入口由 chips 行接管）。hover 节点浮现的标题下方带标签名。
- 语义边陈旧性：generatedAt 之后新增的片段没有语义边，正常（词面边实时兜底）；顶部小字标「语义边更新于 X」。
- 加载：并行 `insight.list` + `edge.list`，edge.list 失败静默降级为纯词面网（catch 置空数组、不置错误态，照 store 既有 catch 范式新增 `edgeList` + `loadGraphEdges`）。

### 画布

黑白范式沿用 b2308f9：深灰渐变画布、星点、轨道圈全部保留；中心球与旋转环删除（三层结构不存在了），画布中央留空即可。

## 测试与验收

1. **graphEdges.js 单测**：Node 原生 `node:test`（**零新依赖、零 flag、文件保持 .js**——用户拍板方案 C；与前端纯 JS 范式和自研验证脚本同风格）。覆盖：2-gram 切分、停用词剔除、DF 剔除、强弱边阈值、空串 id 跳过、悬空边过滤。
2. 插件：edge.list/edge.save 单测（vitest，路径注入临时目录，含全量替换、原子写、损坏降级、悬空边过滤、上限校验），全量 vitest ≥304 不回退，plugin tsc 0。
3. 前端：verify-dashboard-sfc.mjs 编译+绑定对照+负向自检零错。
4. 端到端：edge.sh 真实跑通一次（真实生成语义边，报告只含状态与条数）；运行验证后 insights.json 与 graph-edges.json 逐字节还原或保持业务新增。
5. **接口文档**：新增 edge.list/edge.save 两个 RPC 按全局工作规范同步更新 `/Users/lizhengkai/Desktop/HttpFile/` 对应项目的 .http 调试文档。
6. UI 冒烟：5173 图谱视图人工确认——发丝网布局、hover 边显理由、标签 chips 过滤、点击弹原文。

## 留给 builder 的裁量

- 力导向收敛细节（Barnes-Hut 不需要，11~100 节点全对力即可；若卡顿再优化）。
- 边 hover 小签的具体形态（浮签/侧栏），保持黑白极简即可。
- 停用词表的具体词目（从实测数据攒，导出供单测断言）。
