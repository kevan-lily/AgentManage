# 思维片段知识图谱重构（片段直连网）Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 把思维片段图谱从「中心球→标签→条目」三层星形重做为「节点=片段、边=词面共现+LLM 语义关联」的力导向直连网。

**Architecture:** 词面边在浏览器端由纯函数模块实时计算（零落盘零依赖）；语义边由 `edge.sh` 脚本调 llmproxy 批量生成，经插件 RPC `edge.save` 全量替换落盘 `graph-edges.json`；前端合并两类边做手写力导向布局（一次性收敛，无物理动画），黑白极简范式沿用 b2308f9。

**Tech Stack:** Vue3 + 手写 SVG（无图形库）、Intl.Segmenter（内置分词）、Node test runner（前端零新依赖）、插件 TypeScript + vitest 2.1.9。

**Spec:** `docs/superpowers/specs/2026-12-10-insight-graph-redesign-design.md`（已批准，含方案取舍与实测证据）

## Global Constraints

- 全程简体中文：代码注释、UI 文案、commit 信息一律中文。
- **前端零新依赖**：graphEdges.js / graphLayout.js 保持 `.js`，单测用 `node --test`，禁止给前端 package.json 加任何 devDependency。
- 插件依赖不动：vitest 2.1.9、无新增 npm 包。
- 真实 apiKey / auth.json 内容绝不进任何输出、日志、测试、commit（一律脱敏表述）。
- dev server（5173）由主会话管理：任何子代理/实现步骤禁止重启、杀死 dev server 或跑 `npm run dev/build/install`。
- 插件相对导入带显式 `.ts` 后缀（现有范式，如 `from "./files.ts"`）。
- 运行验证触碰 `insights.json` / `graph-edges.json` 后逐字节还原或保持业务新增。
- 新增 RPC 按全局规范同步 `/Users/lizhengkai/Desktop/HttpFile/` 对应 `.http` 文档。
- 现有提交风格：`type: 中文要点` + 空行 + 中文正文（看 `git log --oneline -5`）。

## Review Focus

1. **只有 1 条片段（无边）**：力导向无弹簧可用，孤立节点应散布画布、不重叠、不报 NaN 坐标。→ Task 3 单测 `孤立节点散布且坐标有限`；Task 4 UI 冒烟单条目确认。
2. **graph-edges.json 缺失/损坏**：图谱降级为纯词面网，不白屏、不报错态。→ Task 2 用例 6（服务侧损坏降级）；store 静默降级属运行时行为，Task 4 UI 冒烟手动删文件确认。
3. **语义边悬空 id（片段已删）**：渲染与服务端双侧过滤，边不出现在图中。→ Task 2 单测 `悬空边过滤`；Task 4 渲染侧过滤逻辑。
4. **两条片段正文几乎相同**：共享词极多，weight 归一封顶 1.0，不出现超界亮度/除零。→ Task 1 单测 `极端共现权重封顶`。
5. **新增片段后语义边过时**：旧语义边照常显示，词面边兜底新片段，顶部「语义边更新于 X」标旧时间。→ Task 4 绑定对照含该文案标识符；UI 冒烟确认。

---

### Task 1: graphEdges.js 词面边纯函数模块（含 node:test 单测）

**Files:**
- Create: `src/utils/graphEdges.js`
- Test: `src/utils/graphEdges.test.js`

**Interfaces:**
- Consumes: 无（纯函数，输入 entries 数组，形态 `{ id, title, tags: string[], body, source, createdAt }`，与 store 的 `insightEntries` 一致）。
- Produces（Task 3/4 依赖，签名逐字照抄）:
  - `export const STOP_WORDS` — `Set<string>`（含「的/了/完成/发现/报告」等高频通用词，从 11 条实测数据攒）
  - `export function tokenize(text)` → `Set<string>`（中文段 2-gram、含停用字的 2-gram 剔除、英数词保留长度≥2 或含数字者、停用词剔除）
  - `export function buildEdges(entries)` → `{ edges: Array<{ a, b, shared: string[], weight: number }>, keywords: Map<string, string[]> }`
  - 常量（模块内导出）：`STRONG_EDGE_MIN_SHARED = 3`、`DF_THRESHOLD = 0.5`、`WEIGHT_MIN = 0.4`、`WEIGHT_MAX = 1.0`
  - 行为规格：分词输入= title+tags.join(' ')+body；DF>50% 的词全局剔除；shared≥1 建边；weight = 共享词 IDF 之和归一到 [0.4, 1.0]（全部只共享同一词且该词 DF=1/N 时取 WEIGHT_MIN）；id 为空串的条目跳过；同一对只出一条边。

- [ ] **Step 1: 写失败单测 `src/utils/graphEdges.test.js`（node:test + assert/strict）**

用例清单（断言写死，不给实现留自由度）：
1. `tokenize 含中文双字词`：`tokenize('插件与宿主进程共写 JSON 文件')` 结果含 `'插件'`、`'共写'`、`'宿主'`（2-gram 生效），不含单字 `'插'`。
2. `tokenize 剔除含停用字的碎片`：`tokenize('文件的保真模式')` 不含 `'件的'`、`'的保'`。
3. `tokenize 保留英数与代号`：`tokenize('verify-dashboard-sfc.mjs 跑 2 次')` 含 `'verify'`、`'dashboard'`、`'2'`（含数字的单字符保留，年月日数字是有效关联词）；不含 `'s'`（长度 1 且无数字）。
4. `buildEdges 空串 id 跳过`：entries 含一条 `id: ''`，它不出现在任何边与 keywords。
5. `buildEdges 强弱边阈值`：构造 3 条 entries——A/B 共享 4 个词（强边）、A/C 共享 1 个词（弱边），断言 A-B 边 weight > A-C 边 weight，且两者都在 [0.4, 1.0]。
6. `buildEdges DF 剔除`：4 条 entries 中 3 条含「审查」（DF=0.75>0.5），断言「审查」不出现在任何 keywords 数组、仅靠它共享的 A/B 对无边。
7. `极端共现权重封顶`：两条 entries 正文全同（共享词 50 个），断言 weight === 1.0。
8. `单条片段返回空边`：`buildEdges([e1])` → `{ edges: [], keywords: Map(1) }`。

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test src/utils/graphEdges.test.js`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `src/utils/graphEdges.js`**

算法骨架（2-gram 分词参考 spec 实测脚本）：Segmenter 词级扫描 → 中文词进缓冲、非中文 flush 后按长度规则收 → flush 时缓冲滑窗切 2-gram、切前剔除含停用字的窗口 → DF 统计 → 全局剔除 DF>0.5 → 两两求交集建边 → IDF 权重归一。注释中文，写明分词输入口径。

- [ ] **Step 4: 跑测试确认通过**

Run: `node --test src/utils/graphEdges.test.js`
Expected: 8 个用例全 PASS

- [ ] **Step 5: 用 11 条真实片段冒烟（只读，不落盘）**

Run: `node -e "import('./src/utils/graphEdges.js').then(async m => { const fs = await import('fs'); const d = JSON.parse(fs.readFileSync(process.env.HOME + '/.config/opencode/amui/insights/insights.json','utf8')); const r = m.buildEdges(d.entries); console.log('条数', d.entries.length, '边数', r.edges.length, '强边', r.edges.filter(e => e.shared.length >= m.STRONG_EDGE_MIN_SHARED).length); })"`
Expected: 边数 ≥15、强边 ≥15（实测基线 17）；数字明显偏少则查停用词表是否过宽。

- [ ] **Step 6: Commit**

```bash
git add src/utils/graphEdges.js src/utils/graphEdges.test.js
git commit -m "feat: graphEdges 词面边纯函数模块——Segmenter 2-gram 分词+DF 剔除+IDF 权重，node:test 单测"
```

---

### Task 2: 插件 edge 服务与 RPC（edge.list / edge.save）

**Files:**
- Create: `plugin/src/services/edges.ts`
- Modify: `plugin/src/rpc.ts`（Amui schema 增两个方法，紧挨 insight 组之后）
- Modify: `plugin/src/handlers.ts`（createHandlers 内接线 + HandlerDeps 增 `edgesPath?: string`）
- Test: `plugin/test/edges.test.ts`

**Interfaces:**
- Consumes: `atomicWrite`（plugin/src/services/files.ts:70，照 insights.ts:7 的导入方式 `from "./files.ts"`）；`insights.json` 的 entries id 列表（悬空过滤用，服务内直接读 `deps.insightsPath ?? defaultInsightsPath()` 的 listInsights）。
- Produces:
  - RPC `"edge.list"`：input `{}` → output `{ version: "number", generatedAt: "number", model: "string", edges: "array" }`（edges 元素 `{ a, b, reason }` 全 string）；文件缺失返回 `{ version: 1, generatedAt: 0, model: "", edges: [] }`（**generatedAt=0 语义=从未生成**，objectShape 无 null 形态，见 ledger 裁决；前端 falsy 判断兼容）。
  - RPC `"edge.save"`：input `{ generatedAt?: number, model?: string, edges: Array<{ a: string, b: string, reason: string }> }` → output `{ ok: "boolean", saved: "number" }`（saved=实际落盘条数，=过滤悬空后剩余）。
  - 服务签名：`defaultEdgesPath(): string`、`listEdges(edgesPath: string): Promise<GraphEdgesFile>`、`saveEdges(edgesPath: string, insightsPath: string, input): Promise<{ ok: true; saved: number }>`。

- [ ] **Step 1: 写失败单测 `plugin/test/edges.test.ts`**

照 `plugin/test/insights.test.ts` 范式（临时目录注入路径，vitest）。用例：
1. `listEdges 缺文件返回空态`：不存在路径 → `{ version: 1, generatedAt: 0, model: '', edges: [] }`。
2. `saveEdges 全量替换`：先存 2 条再存 1 条，读回 edges.length === 1（全量替换非合并）。
3. `saveEdges 悬空边过滤`：insights.json 只有 id=e1/e2，输入含 a=e3 的边 → saved 不含它。
4. `saveEdges 校验拒绝`：edges 501 条 → 抛错；reason 超长（>200 字）→ 抛错；a===b → 抛错；a/b 空串 → 抛错。
5. `saveEdges 损坏文件写前留 .bak`：预置损坏 JSON 再 save → 落盘成功且同目录出现 `.bak`（照 insights writeEntries 行为）。
6. `listEdges 损坏文件降级`：损坏 JSON → 返回空态不抛。
7. `RPC 接线`：`createHandlers({ edgesPath, insightsPath })` 调 `handlers['edge.list']({})` 与 `handlers['edge.save']({...})` 走通。

- [ ] **Step 2: 跑测试确认失败**

Run: `cd plugin && npx vitest run test/edges.test.ts`
Expected: FAIL（模块不存在）

- [ ] **Step 3: 实现 `plugin/src/services/edges.ts` 与 RPC 接线**

结构照抄 insights.ts：`GraphEdgesFile` 类型 `{ version: number; generatedAt: number; model: string; edges: GraphEdge[] }`（缺失文件时 generatedAt=0）；`readEdgesFile`（缺失→空态）、`isCorruptOnDisk` 同款私有函数、`atomicWrite` 替换；saveEdges 内先 `listInsights(insightsPath)` 取合法 id 集过滤悬空，再校验（数量≤500、reason≤200、a≠b 且非空），抛错文案中文。rpc.ts 两个方法带中文 JSDoc（照「insight.list」注释风格）；handlers.ts 接线用 `deps.edgesPath ?? defaultEdgesPath()`。

- [ ] **Step 4: 跑测试确认通过 + 插件全量回归**

Run: `cd plugin && npx vitest run test/edges.test.ts && npx vitest run`
Expected: edges 7 用例 PASS；全量 ≥304 PASS 不回退

Run: `cd plugin && npx tsc --noEmit`
Expected: 0 error

- [ ] **Step 5: Commit**

```bash
git add plugin/src/services/edges.ts plugin/src/rpc.ts plugin/src/handlers.ts plugin/test/edges.test.ts
git commit -m "feat: 插件新增 edge.list/edge.save RPC——语义边全量替换落盘，悬空过滤+损坏降级+.bak 备份"
```

---

### Task 3: 前端接入（client/store）+ 力导向布局纯函数

**Files:**
- Modify: `src/api/client.js`（amui 返回对象内增一行，紧挨 insightList）
- Modify: `src/stores/opencode.js`（增 `graphEdgesFile` ref + `loadGraphEdges()`，紧挨 loadInsightEntries）
- Create: `src/utils/graphLayout.js`
- Test: `src/utils/graphLayout.test.js`

**Interfaces:**
- Consumes: Task 1 的 `buildEdges`；Task 2 的 RPC `edge.list`（client 封装后）。
- Produces（Task 4 依赖）:
  - client：`edgeList: () => amuiCall('edge.list', {})`
  - store：`graphEdgesFile = ref({ version: 1, generatedAt: 0, model: '', edges: [] })`、`loadGraphEdges()`（catch 时**置默认空对象、不置错误态**，照 spec 静默降级）
  - `export function forceLayout(nodes, edges, opts)` → `Map<id, {x, y}>`；nodes 元素 `{ id, r }`，edges 元素 `{ a, b }`；opts `{ width = 520, height = 380, iterations = 300 }`。

- [ ] **Step 1: 写失败单测 `src/utils/graphLayout.test.js`**

用例：
1. `两节点弹簧收敛`：2 节点 1 边，迭代后两节点距离 > r1+r2+10（不被压重叠）且都落在画布内（0≤x≤width、0≤y≤height）。
2. `孤立节点散布且坐标有限`：3 节点 0 边，结果 Map 有 3 项，每项坐标 `Number.isFinite` 且两两距离 ≥ 8（不重叠），孤立时也不报错。
3. `单节点`：返回 1 项居中附近（距画布中心 ≤ 半径+2）。
4. `确定性`：同输入两次调用（无随机扰动项；若实现含随机初始化，须接受 seed 或用固定初始圆环布局——**定夺：固定初始圆环，禁用随机**），两次结果逐项相等。

- [ ] **Step 2: 跑测试确认失败**

Run: `node --test src/utils/graphLayout.test.js`
Expected: FAIL

- [ ] **Step 3: 实现 `src/utils/graphLayout.js`**

算法：固定初始圆环布局（半径=min(width,height)*0.35）→ 迭代 {两两库仑斥力（距离<阈值时按 1/d² 推开）+ 弹簧力（有边节点对趋向理想长度 L=90，k=0.05）+ 向心力（弱，拉向画布中心，系数 0.01）} → 每步限速（位移上限 8）防振荡 → 结束后把坐标 clamp 进画布内边距（=各节点 r+4）。全部中文注释。**无随机项**（保证确定性）。

- [ ] **Step 4: client.js 与 store 接线**

client.js 增 `edgeList`（照 insightList:64 风格，中文注释）；opencode.js 增 ref 与 `loadGraphEdges()`（try/catch，catch 里 console.warn 中文一句 + 置默认空对象；不设错误态），`return { ... }` 导出表同步加两项（照 insightEntries 的导出方式）。

- [ ] **Step 5: 跑测试确认通过**

Run: `node --test src/utils/graphLayout.test.js`
Expected: 4 用例全 PASS

- [ ] **Step 6: Commit**

```bash
git add src/api/client.js src/stores/opencode.js src/utils/graphLayout.js src/utils/graphLayout.test.js
git commit -m "feat: 前端接入 edge.list（静默降级）+ graphLayout 力导向布局纯函数（确定性初始圆环）"
```

---

### Task 4: InsightStream.vue 图谱视图重做

**Files:**
- Modify: `src/components/dashboard/InsightStream.vue`（图谱视图区整体重做；列表视图、编辑对话框、标签过滤逻辑不动）

**Interfaces:**
- Consumes: Task 1 `buildEdges`、Task 3 `forceLayout` + store `graphEdgesFile`/`loadGraphEdges`/`insightEntries`、现有 `toggleTagFilter`/`activeTag`/条目点击弹原文机制（组件内已有）。
- Produces: 无下游。

**视觉规格（黑白范式沿用 b2308f9，全部写死）：**
- 画布：SVG viewBox `0 0 520 380`，深灰渐变画布+星点+轨道圈保留；**中心球、双层旋转环、呼吸光晕删除**。
- 节点=片段：半径 `3.5 + min(4, 度数) * 0.8`；fill `#d4d4d8`、微光 glow（沿用 .entry-dot 视觉）；hover 浮现标题+标签行（paint-order:stroke 深描边垫底）；点击弹原文对话框（沿用）。
- 边：词面=实线 `#ffffff` stroke-width 0.6、常态 opacity=weight 映射 [0.12, 0.3]；语义或 both=虚线 `stroke-dasharray: 3 3`、opacity 在词面基础上 +0.05；hover 相关节点时其边 opacity 0.7、无关 0.04（沿用 related 机制）；边 hover 热区：透明宽线 stroke-width 4 叠在细线上。
- 边 hover 签：浮现小签文本——词面「共享：词1、词2」、语义 reason、both 两者并列（用 `；` 连接）；文字 11px `#d4d4d8` 深描边垫底，位置=边中点上方 8px。
- 标签 chips 行：图谱上方新建一行（`flex wrap` 小圆角 chips），数据=全量片段标签聚合去重；点击沿用 `toggleTagFilter` 硬过滤（过滤后节点边只裁剪展示——**边计算仍基于全量 entries**）；激活态=白底黑字反色。
- 顶部小字：「语义边更新于 X」（generatedAt 格式化 `YYYY-MM-DD HH:mm`；generatedAt 为 0/falsy 时整行不渲染 v-if）。
- 默认零文字：chips/节点标题/边签全部默认隐藏 hover 浮现（chips 行本身除外——它是过滤控件不是图内文字）。

- [ ] **Step 1: script 部分重做**

删除：中心球/环相关常量与 computed、tagNodes/entryNodes/curves 生成逻辑、PALETTES 时代残留常量（LINE_COLOR 等按需保留）。新增（computed）：
- `graphData`：`buildEdges(insightEntries)`（全量算，不过滤）+ `graphEdgesFile.edges` 合并 → `{ nodes: [{id, r, degree, entry}], links: [{a, b, kind, weight, shared, reason}] }`（同对合并 kind: lexical/semantic/both，逻辑照 spec）
- `layout`：`forceLayout(graphData.nodes, graphData.links)` → Map
- `renderedNodes/renderedLinks`：按 `activeTag` 过滤裁剪的展示子集（过滤只影响这里）；语义边渲染前过滤悬空 id（a/b 不在当前 insightEntries 的边丢弃，与服务端过滤双保险）
- `semanticUpdatedAt`：格式化时间或 null
- onMounted 补 `loadGraphEdges()`（与 loadInsightEntries 并行，Promise.all 不行就用两个 await——照组件现有加载范式）

- [ ] **Step 2: 模板部分重做**

图谱分支（`v-else` 图谱视图内）：chips 行 → 顶部语义边时间小字 → `<svg>`（星点/轨道圈保留段不动，删中心节点组，新增边组+节点组）。边组结构：`<g class="graph-link" v-for>` 内实线 + 透明热区线 + hover 签 text；节点组沿用 `g.entry-node` 类结构（hover 标题+标签行）。所有新增模板绑定用到的标识符必须来自 script（绑定对照器会抓）。

- [ ] **Step 3: style 部分增删**

删 .center-node/.core-*；新增 .graph-link（transition opacity）、.link-hit（stroke transparent）、.link-tag（hover 签，默认 opacity 0）、.tag-chips 行样式（黑白：默认 `border: 1px solid` 淡描边、激活反色）、.semantic-stamp（顶部小字 11px `#71717a`）。@media prefers-reduced-motion 保留段同步增删类名。

- [ ] **Step 4: verify-dashboard-sfc 校验**

Run: `node scripts/verify-dashboard-sfc.mjs`
Expected: InsightStream PASS + 全部 13 组件编译零错 + 绑定对照通过 + 负向自检 PASS（该脚本扫描 src/components/dashboard 目录自动纳入，无需改脚本）

- [ ] **Step 5: 人工冒烟（主会话做，实现者跳过）**

主会话在 5173 确认：发丝网布局、hover 边显理由、chips 过滤、点击弹原文、单条片段空网不炸。

- [ ] **Step 6: Commit**

```bash
git add src/components/dashboard/InsightStream.vue
git commit -m "feat: 图谱视图重做片段直连网——力导向布局+词面/语义双通道边+标签 chips 过滤，黑白范式保留"
```

---

### Task 5: edge.sh 端到端 + .http 文档 + 全量回归

**Files:**
- Create: `~/.config/opencode/amui/edge.sh`（仓库外，不进 git）
- Modify: `/Users/lizhengkai/Desktop/HttpFile/` 对应 amui 的 `.http` 文档（先 `ls` 该目录确认 amui 文档文件名，若无则按现有文档风格新建）

**Interfaces:**
- Consumes: Task 2 RPC `edge.save`（HTTP 直调，带 `location[directory]`）、`insight.list`；`~/.local/share/opencode/auth.json` 的 `llmproxy.key`；llmproxy `https://llm.bitv-ex.com/v1/chat/completions`（**请求头必须带 User-Agent**，实测值 `opencode/1.0 ai-sdk` 已通）。
- Produces: agent 收工可跑的语义边刷新命令 `bash ~/.config/opencode/amui/edge.sh`。

- [ ] **Step 1: 写 edge.sh（照 insight.sh 范式）**

流程：`ps aux | grep serve.mjs` 自动发现端口 → `ps eww` 取 OPENCODE_PASSWORD → RPC `insight.list` 拉全量片段（curl 带 `location[directory]`，用项目目录绝对路径）→ node 子进程读 auth.json 的 `llmproxy.key`（**仅进程内使用，任何 echo/日志不出现**）拼 prompt（要求只输出严格 JSON：`{"edges":[{"a","b","reason"}]}`，判定标准=同一工作主题相关）→ fetch 带 UA 头调 chat/completions（model 用 `auto`）→ 解析响应 JSON → RPC `edge.save` 落盘 → stdout 只打印 `语义边已生成：N 条`。响应解析失败/HTTP 非 200 时打印中文错误一行退出 1。脚本内注释中文。

- [ ] **Step 2: 端到端真实跑一次**

Run: `bash ~/.config/opencode/amui/edge.sh`
Expected: 输出「语义边已生成：N 条」（N≥1）；随后 `node -e` 读 graph-edges.json 打印条数与 model 字段（不打印 reason 全文，打印前 20 字符即可）

- [ ] **Step 3: 还原检查**

Run: 确认 `insights.json` 未被脚本改动（sha256 对比执行前后）；graph-edges.json 保留（业务新增，属预期产物）。
Expected: insights.json 逐字节一致

- [ ] **Step 4: .http 文档同步**

在对应 `.http` 文件追加 `### edge.list / ### edge.save` 两段（照文档内 insight.list/insight.save 现有格式：URL、headers、body 示例）。

- [ ] **Step 5: 全量回归**

Run: `cd plugin && npx vitest run && npx tsc --noEmit` + `node --test src/utils/` + `node scripts/verify-dashboard-sfc.mjs`
Expected: vitest ≥304+新增全 PASS、tsc 0、node:test 全 PASS、SFC 零错

- [ ] **Step 6: Commit（.http 文档不在本仓库则此步只提交仓库内残留改动；确认 `git status` 干净）**

```bash
git status --short
git log --oneline -5
```
Expected: 工作区无未提交的仓库内改动；5 条 commit 为本计划 Task 1-4 产物。
