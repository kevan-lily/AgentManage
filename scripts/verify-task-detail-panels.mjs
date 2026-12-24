// 任务明细岗位面板纯函数断言（Node 直跑，与项目 verify-*.mjs 同风格）
// 运行方式：node scripts/verify-task-detail-panels.mjs
// 覆盖：岗位面板注册表、文件分类、变更概览统计、路由候选提取、DDL 条目匹配、
//       助手回执提取与 PASS/FAIL 解析、Markdown 大纲提取、方案文档过滤
import {
  TASK_PANEL_BY_ROLE,
  taskPanelKeyOf,
  classifyFilePath,
  buildChangeSummary,
  extractRouteCandidates,
  matchDdlEntries,
  latestAssistantReceipt,
  parseReceiptText,
  extractMarkdownOutline,
  filterProjectDocs
} from '../src/utils/taskDetailPanels.js'

let passCount = 0
let failCount = 0
const assert = (cond, name) => {
  if (cond) {
    passCount += 1
    console.log(`PASS: ${name}`)
  } else {
    failCount += 1
    console.error(`FAIL: ${name}`)
    process.exitCode = 1
  }
}

// ===== 用例 1：岗位面板注册表 =====
assert(
  TASK_PANEL_BY_ROLE.git_admin === 'git-flow' && TASK_PANEL_BY_ROLE.dba === 'ddl'
    && TASK_PANEL_BY_ROLE.tester === 'receipt' && TASK_PANEL_BY_ROLE.frontend === 'receipt'
    && TASK_PANEL_BY_ROLE.backend === 'backend-change' && TASK_PANEL_BY_ROLE.architect === 'docs',
  '注册表覆盖 git_admin/dba/tester/frontend/backend/architect 六类岗位'
)
assert(
  taskPanelKeyOf('dba') === 'ddl' && taskPanelKeyOf('tester') === 'receipt'
    && taskPanelKeyOf('unknown') === '' && taskPanelKeyOf('') === '' && taskPanelKeyOf(null) === ''
    && taskPanelKeyOf('toString') === '',
  'taskPanelKeyOf 未知岗位与原型链键返回空串（只展示通用变更概览）'
)

// ===== 用例 2：文件分类 =====
assert(
  classifyFilePath('C:/docs/api.http').key === 'http'
    && classifyFilePath('scripts/verify-dashboard-sfc.mjs').key === 'test'
    && classifyFilePath('src/utils/__tests__/a.ts').key === 'test'
    && classifyFilePath('docs/readme.md').key === 'doc'
    && classifyFilePath('config/app.yml').key === 'config'
    && classifyFilePath('.env.local').key === 'config'
    && classifyFilePath('db/migration/V1__init.sql').key === 'sql'
    && classifyFilePath('src/controller/UserController.java').key === 'route'
    && classifyFilePath('src/service/OrderService.ts').key === 'service'
    && classifyFilePath('src/mapper/OrderMapper.xml').key === 'data'
    && classifyFilePath('src/components/Foo.vue').key === 'frontend'
    && classifyFilePath('Makefile').key === 'other',
  'classifyFilePath 按接口文档/测试/文档/配置/数据库/接口层/业务层/数据访问/前端/其它分类'
)
assert(
  classifyFilePath('').key === 'other' && classifyFilePath(null).key === 'other'
    && classifyFilePath('src\\components\\Bar.Vue').key === 'frontend',
  'classifyFilePath 容错非法入参并统一反斜杠与大小写'
)

// ===== 用例 3：变更概览 =====
const summary = buildChangeSummary([
  { file: 'src/components/A.vue', additions: 10, deletions: 2, status: 'modified' },
  { file: 'src/components/B.vue', additions: 5, deletions: 0, status: 'added' },
  { file: 'scripts/verify-x.mjs', additions: 3, deletions: 1, status: 'modified' },
  { file: '', additions: 9, deletions: 9 },
  null
])
assert(
  summary.fileCount === 3 && summary.additions === 18 && summary.deletions === 3,
  'buildChangeSummary 过滤非法条目并汇总文件数与增删行'
)
assert(
  summary.categories.length === 2
    && summary.categories[0].key === 'frontend' && summary.categories[0].count === 2
    && summary.categories[0].additions === 15 && summary.categories[0].deletions === 2
    && summary.categories[1].key === 'test' && summary.categories[1].count === 1,
  'buildChangeSummary 按数量倒序输出分类汇总（前端 2 个、测试与校验 1 个）'
)
const emptySummary = buildChangeSummary(null)
assert(
  emptySummary.fileCount === 0 && emptySummary.additions === 0 && emptySummary.deletions === 0
    && emptySummary.categories.length === 0,
  'buildChangeSummary 空入参返回零值'
)

// ===== 用例 4：路由候选 =====
const routeFiles = [
  {
    file: 'src/controller/UserController.java',
    patch: [
      '@@ -1,2 +1,4 @@',
      '+  @GetMapping("/api/users")',
      '+  @GetMapping("/api/users")',
      '+  @PostMapping(value = "/api/users/create")',
      '-  @DeleteMapping("/api/old")',
      '+  @RequestMapping("/api/legacy")'
    ].join('\n')
  },
  {
    file: 'src/router/order.js',
    patch: '+router.post("/api/orders", handler)'
  },
  {
    file: 'src/router/dup.js',
    patch: '+router.post("/api/orders", handler)'
  }
]
const routes = extractRouteCandidates(routeFiles)
assert(
  routes.length === 5
    && routes[0].method === 'GET' && routes[0].path === '/api/users'
    && routes[1].method === 'POST' && routes[1].path === '/api/users/create'
    && routes[2].method === 'REQUEST' && routes[2].path === '/api/legacy'
    && routes[3].method === 'POST' && routes[3].path === '/api/orders' && routes[3].file === 'src/router/order.js'
    && routes[4].file === 'src/router/dup.js',
  'extractRouteCandidates 提取注解式与链式路由，忽略删除行，按文件+方法与路径去重'
)
assert(
  extractRouteCandidates(routeFiles, 2).length === 2
    && extractRouteCandidates(null).length === 0,
  'extractRouteCandidates 支持条数上限与空入参'
)

// ===== 用例 5：DDL 条目匹配 =====
const ddlEntries = [
  { id: 'd1', sessionID: 'task-b', createdAt: 5000, status: 'ok', command: 'ALTER TABLE a ADD COLUMN x INT' },
  { id: 'd2', sessionID: 'task-a', createdAt: 3000, status: 'ok', command: 'ALTER TABLE b DROP COLUMN y' },
  { id: 'd3', sessionID: '', createdAt: 2500, status: 'error', command: 'ALTER TABLE c MODIFY z' },
  { id: 'd4', sessionID: 'task-c', createdAt: 9000, status: 'ok', command: 'ALTER TABLE d ADD COLUMN w INT' }
]
const exact = matchDdlEntries(ddlEntries, { sessionID: 'task-a', created: 1000, updated: 4000 })
assert(
  exact.inferred === false && exact.entries.length === 1 && exact.entries[0].id === 'd2',
  'matchDdlEntries 优先按 sessionID 精确匹配'
)
const windowHit = matchDdlEntries(ddlEntries, { sessionID: 'task-x', created: 2000, updated: 4000 })
assert(
  windowHit.inferred === true && windowHit.entries.length === 2
    && windowHit.entries.map((e) => e.id).join(',') === 'd2,d3',
  'matchDdlEntries 无精确命中时按任务时间窗兜底并标记 inferred'
)
const none = matchDdlEntries(ddlEntries, { sessionID: 'task-x', created: 20000, updated: 30000 })
assert(
  none.inferred === false && none.entries.length === 0,
  'matchDdlEntries 时间窗外无记录返回空且不标 inferred'
)
assert(
  matchDdlEntries(ddlEntries, { sessionID: 'task-a' }).entries.length === 1
    && matchDdlEntries(null, { sessionID: 'task-a' }).entries.length === 0,
  'matchDdlEntries 缺少时间窗时仍按 sessionID 匹配，非法入参返回空'
)

// ===== 用例 6：助手回执提取与解析 =====
const rows = [
  {
    type: 'assistant',
    time: { created: 100 },
    content: [{ type: 'text', text: '旧回执：共 1 项 PASS，0 项 FAIL' }]
  },
  {
    type: 'user',
    time: { created: 200 },
    content: [{ type: 'text', text: '继续任务' }]
  },
  {
    type: 'assistant',
    time: { created: 300 },
    content: [
      { type: 'reasoning', text: '内部思考不进入回执' },
      { type: 'text', text: '校验完成\nPASS: 组件编译零错误\nFAIL: 断言 5 未通过\n共 174 项 PASS，1 项 FAIL' }
    ]
  }
]
const receipt = latestAssistantReceipt(rows)
assert(
  receipt.includes('校验完成') && receipt.includes('共 174 项 PASS，1 项 FAIL')
    && !receipt.includes('内部思考') && !receipt.includes('继续任务'),
  'latestAssistantReceipt 取最新一条助手正文，跳过用户消息与思考段'
)
assert(
  latestAssistantReceipt([]) === '' && latestAssistantReceipt(null) === ''
    && latestAssistantReceipt(rows, 4) === '校验完成…',
  'latestAssistantReceipt 空入参返回空串，超长按 maxChars 截断'
)
const parsed = parseReceiptText(receipt)
assert(
  parsed.hasSignal === true && parsed.passCount === 174 && parsed.failCount === 1
    && parsed.failures.length === 1 && parsed.failures[0].includes('断言 5 未通过')
    && parsed.summary === '174 项通过 / 1 项失败',
  'parseReceiptText 解析 PASS/FAIL 汇总计数与失败条目'
)
const parsedLines = parseReceiptText('PASS: a\nPASS: b\nFAIL: c')
assert(
  parsedLines.passCount === 2 && parsedLines.failCount === 1 && parsedLines.hasSignal === true
    && parsedLines.failures[0] === 'FAIL: c',
  'parseReceiptText 无汇总时按 PASS/FAIL 行计数'
)
const parsedEmpty = parseReceiptText('只改了样式，没有跑校验')
assert(
  parsedEmpty.hasSignal === false && parsedEmpty.passCount === 0 && parsedEmpty.failCount === 0
    && parsedEmpty.summary === '' && parseReceiptText('').hasSignal === false,
  'parseReceiptText 无验证信号时不误报'
)

// ===== 用例 7：Markdown 大纲 =====
const outline = extractMarkdownOutline([
  '@@ -1,1 +1,6 @@',
  '+# 设计文档',
  '+## 目标',
  '+## 目标',
  '+### 方案设计',
  '+#### 细节 A',
  '+####### 超过四级不算',
  '+正文',
  '-# 删除的标题',
  '+# 设计文档'
].join('\n'))
assert(
  outline.length === 4 && outline[0] === '# 设计文档' && outline[1] === '## 目标'
    && outline[2] === '### 方案设计' && outline[3] === '#### 细节 A',
  'extractMarkdownOutline 只提取新增行 # ~ #### 标题并去重'
)
assert(
  extractMarkdownOutline('').length === 0 && extractMarkdownOutline(null).length === 0
    && extractMarkdownOutline('+## A\n+## B\n+## C', 2).length === 2,
  'extractMarkdownOutline 支持空入参与条数上限'
)

// ===== 用例 8：方案文档过滤 =====
const docGroups = [
  {
    rootId: 'globaldoc',
    label: '全局配置',
    children: [{ label: 'AgentManangeUI-research.md', path: 'AgentManangeUI-research.md', rootId: 'globaldoc', isDir: false }]
  },
  {
    rootId: 'projectdoc',
    label: '方案文档',
    children: [
      {
        label: 'AgentManangeUI',
        path: 'AgentManangeUI',
        rootId: 'projectdoc',
        isDir: true,
        children: [
          { label: '2026-12-23-a-design.md', path: 'AgentManangeUI/2026-12-23-a-design.md', rootId: 'projectdoc', isDir: false },
          { label: '2026-12-23-b-design.md', path: 'AgentManangeUI/2026-12-23-b-design.md', rootId: 'projectdoc', isDir: false }
        ]
      },
      {
        label: 'other-project',
        path: 'other-project',
        rootId: 'projectdoc',
        isDir: true,
        children: [
          { label: 'x.md', path: 'other-project/x.md', rootId: 'projectdoc', isDir: false }
        ]
      }
    ]
  }
]
const docs = filterProjectDocs(docGroups, 'AgentManangeUI')
assert(
  docs.length === 2 && docs[0].path === 'AgentManangeUI/2026-12-23-a-design.md'
    && docs[0].rootId === 'projectdoc' && docs[0].label === '2026-12-23-a-design.md',
  'filterProjectDocs 只匹配方案文档分组里路径含项目名的文档'
)
assert(
  filterProjectDocs(docGroups, '').length === 0 && filterProjectDocs(docGroups, '不存在的项目').length === 0
    && filterProjectDocs(null, 'AgentManangeUI').length === 0
    && filterProjectDocs(docGroups, 'AgentManangeUI', 1).length === 1,
  'filterProjectDocs 空关键词/无命中/非法入参返回空，支持条数上限'
)

console.log(`\n共 ${passCount} 项 PASS，${failCount} 项 FAIL`)
