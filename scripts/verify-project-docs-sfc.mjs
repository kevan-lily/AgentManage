// 项目文档目录 + 最近提交 前端契约校验（Node 直跑，@vue/compiler-sfc；无服务依赖）
// 运行方式：node scripts/verify-project-docs-sfc.mjs
// 覆盖：client.js 新 RPC 门面（git.commits / projectDocs.tree）；utils/projectDocs.js 纯函数导出；
//       ProjectDocTrees / ProjectCommitList / ProjectDetail / ProjectList 编译零错误与关键文案/接线断言；
//       末尾直接 import src/utils/projectDocs.js 跑 summarizeProjectDocs 与 loadProjectDocsOverview 纯函数行为断言
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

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

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

// 读取并编译单个 SFC：返回 { src, tpl, script, errors }（errors 收集 parse 缺失 / 编译异常 / 模板错误）
function inspectSfc(relPath) {
  let src = ''
  try {
    src = readFileSync(join(root, relPath), 'utf-8')
  } catch {
    return { src: '', tpl: '', script: '', errors: ['文件不存在'], exists: false }
  }
  const errors = []
  let tpl = ''
  let script = ''
  try {
    const { descriptor, errors: parseErrors } = parse(src, { filename: relPath })
    for (const e of parseErrors || []) errors.push(e)
    try {
      const s = compileScript(descriptor, { id: relPath })
      script = s.content || ''
    } catch (e) {
      errors.push(e)
    }
    if (descriptor.template) {
      tpl = descriptor.template.content || ''
      try {
        const t = compileTemplate({
          id: relPath,
          filename: relPath,
          source: descriptor.template.content
        })
        for (const e of t.errors || []) errors.push(e)
      } catch (e) {
        errors.push(e)
      }
    }
  } catch (e) {
    errors.push(e)
  }
  return { src, tpl, script, errors, exists: true }
}

// ===== 1. client.js：新 RPC 门面 =====

const clientSrc = (() => {
  try {
    return readFileSync(join(root, 'src/api/client.js'), 'utf-8')
  } catch {
    return ''
  }
})()

assert(
  /gitCommits: \(directory, limit = 20\) => amuiCall\('git\.commits', \{ directory, limit \}\)/.test(clientSrc),
  "client.js 有 gitCommits 门面（默认 limit=20 调 git.commits）"
)
assert(
  /projectDocsTree: \(directory\) => amuiCall\('projectDocs\.tree', \{ directory \}\)/.test(clientSrc),
  "client.js 有 projectDocsTree 门面（调 projectDocs.tree）"
)

// ===== 2. utils/projectDocs.js：纯函数导出 =====

const utilsSrc = (() => {
  try {
    return readFileSync(join(root, 'src/utils/projectDocs.js'), 'utf-8')
  } catch {
    return ''
  }
})()

assert(
  utilsSrc.includes('export async function loadProjectDocsOverview'),
  'utils/projectDocs.js 导出 loadProjectDocsOverview（并发读取 + 单路失败降级）'
)
assert(
  utilsSrc.includes('export function summarizeProjectDocs'),
  'utils/projectDocs.js 导出 summarizeProjectDocs（三套文档 fileCount 求和）'
)
assert(
  utilsSrc.includes('Promise.allSettled'),
  'utils/projectDocs.js 用 Promise.allSettled 并发且不因单路失败抛异常'
)

// ===== 3. ProjectDocTrees.vue：编译零错误 + 三套分组与空态文案 =====

const docTrees = inspectSfc('src/components/project/ProjectDocTrees.vue')
assert(
  docTrees.exists && docTrees.errors.length === 0,
  'ProjectDocTrees.vue 存在且 parse + compileScript + compileTemplate 零错误'
)
for (const text of ['接口文档', '项目文档', 'Apollo 配置']) {
  assert(docTrees.tpl.includes(text), `ProjectDocTrees 模板含「${text}」分组文案`)
}
for (const text of ['该项目暂未收录接口文档', '该项目暂未收录项目文档', '该项目暂未收录 Apollo 配置']) {
  assert(
    docTrees.script.includes(text),
    `ProjectDocTrees 空态文案「${text}」（sections 配置 emptyText）`
  )
}
assert(
  docTrees.tpl.includes(':description="section.emptyText"'),
  'ProjectDocTrees 模板 el-empty 绑定 section.emptyText 空态描述'
)
assert(
  docTrees.script.includes('loadProjectDocsOverview'),
  'ProjectDocTrees 接 loadProjectDocsOverview 读取'
)
assert(
  docTrees.script.includes('watch(') && docTrees.script.includes('immediate: true'),
  'ProjectDocTrees 挂载与 directory 变化自动读取（watch immediate）'
)
assert(
  docTrees.script.includes('requestSeq'),
  'ProjectDocTrees 有请求序号防竞态'
)
assert(
  docTrees.tpl.includes('class="tree-meta"') &&
    docTrees.tpl.includes('formatFileSize(node.entry.size)') &&
    docTrees.tpl.includes('formatCreateTime(node.entry)'),
  'ProjectDocTrees 项目文档列表行展示文件大小与创建时间'
)
assert(
  docTrees.script.includes("from '../../utils/docMeta.js'"),
  'ProjectDocTrees 复用 docMeta 格式化工具'
)

// ===== 4. ProjectCommitList.vue：编译零错误 + 提交列表接线 =====

const commitList = inspectSfc('src/components/project/ProjectCommitList.vue')
assert(
  commitList.exists && commitList.errors.length === 0,
  'ProjectCommitList.vue 存在且编译零错误'
)
assert(commitList.tpl.includes('暂无提交记录'), 'ProjectCommitList 模板含空态文案「暂无提交记录」')
assert(commitList.script.includes("rpc.gitCommits(props.directory, props.limit)"), 'ProjectCommitList 调 gitCommits 读取')
assert(commitList.script.includes('YYYY-MM-DD HH:mm'), 'ProjectCommitList 日期格式化 YYYY-MM-DD HH:mm')

// ===== 5. ProjectDetail.vue：文档 tab + 两组件引入 =====

const detail = inspectSfc('src/components/project/ProjectDetail.vue')
assert(detail.exists && detail.errors.length === 0, 'ProjectDetail.vue 存在且编译零错误')
assert(
  detail.tpl.includes('label="文档"') && detail.tpl.includes('name="docs"'),
  'ProjectDetail 有「文档」el-tab-pane（name=docs）'
)
assert(
  detail.tpl.includes('<ProjectDocTrees :directory="directory" />'),
  'ProjectDetail 文档 tab 挂载 ProjectDocTrees'
)
assert(
  detail.tpl.includes('<ProjectCommitList :directory="directory" />'),
  'ProjectDetail 概览挂载 ProjectCommitList'
)
assert(
  detail.script.includes("import ProjectDocTrees from './ProjectDocTrees.vue'") &&
    detail.script.includes("import ProjectCommitList from './ProjectCommitList.vue'"),
  'ProjectDetail 引入 ProjectDocTrees 与 ProjectCommitList'
)

// ===== 6. ProjectList.vue：记住成功后自动预读并提示 =====

const list = inspectSfc('src/components/project/ProjectList.vue')
assert(list.exists && list.errors.length === 0, 'ProjectList.vue 存在且编译零错误')
assert(
  list.script.includes('loadProjectDocsOverview') && list.script.includes('summarizeProjectDocs'),
  'ProjectList 引入 loadProjectDocsOverview 与 summarizeProjectDocs'
)
assert(
  list.script.includes('async function readAfterRemember') &&
    list.script.includes('readAfterRemember(dir, name)'),
  'ProjectList 记住成功后后台预读（readAfterRemember）'
)
assert(
  list.script.includes('并读取：') && list.script.includes('提交 ${overview.commits.length} 条'),
  'ProjectList 预读成功 toast 含提交条数与读取结果'
)
assert(
  list.script.includes('读取失败，可稍后在项目详情页查看'),
  'ProjectList 预读失败只追加提示（不当作记住失败）'
)

// ===== 7. 纯函数行为断言（node 直接 import，rpc 用 mock 替身注入） =====

const mod = await import(pathToFileURL(join(root, 'src/utils/projectDocs.js')).href)
const { loadProjectDocsOverview, summarizeProjectDocs } = mod

// 7.1 summarizeProjectDocs：mock 数据对齐 toast 示例（接口 1 / 项目 4 / Apollo 3+3=6，含多服务目录与占位 group）
const mockDocs = {
  project: 'demo',
  api: { root: '/d/api', groups: [{ name: 'demo', path: '/d/api/demo', exists: true, fileCount: 1, mtime: 0, entries: [] }] },
  projectDoc: { root: '/d/pd', groups: [{ name: 'demo', path: '/d/pd/demo', exists: true, fileCount: 4, mtime: 0, entries: [] }] },
  apollo: {
    root: '/d/apollo',
    groups: [
      { name: 'demo-gateway', path: '/d/apollo/demo-gateway', exists: true, fileCount: 3, mtime: 0, entries: [] },
      { name: 'demo-provider', path: '/d/apollo/demo-provider', exists: true, fileCount: 3, mtime: 0, entries: [] },
      { name: 'demo-missing', path: '/d/apollo/demo-missing', exists: false, fileCount: 0, mtime: 0, entries: [] }
    ]
  }
}
const stats = summarizeProjectDocs(mockDocs)
assert(
  stats.apiFiles === 1 && stats.projectFiles === 4 && stats.apolloFiles === 6,
  `summarizeProjectDocs 求和正确（api=${stats.apiFiles} project=${stats.projectFiles} apollo=${stats.apolloFiles}，期望 1/4/6）`
)
const emptyStats = summarizeProjectDocs(null)
assert(
  emptyStats.apiFiles === 0 && emptyStats.projectFiles === 0 && emptyStats.apolloFiles === 0,
  'summarizeProjectDocs(null) 全 0 兜底'
)
const badStats = summarizeProjectDocs({ api: { groups: [{ fileCount: 'bad' }, {}] } })
assert(badStats.apiFiles === 0, 'summarizeProjectDocs 对非法 fileCount 按 0 兜底')

// 7.2 loadProjectDocsOverview：两路成功 → 无 error
const rpcOk = {
  projectDocsTree: async () => mockDocs,
  gitCommits: async (directory, limit) => ({
    directory,
    limit,
    commits: [{ hash: 'h1', shortHash: 'h1', message: '提交信息', author: '张三', date: '2026-12-29T00:00:00Z' }]
  })
}
const okRes = await loadProjectDocsOverview('/d/demo', rpcOk, 20)
assert(
  !okRes.error && okRes.docs?.project === 'demo' && okRes.commits.length === 1 && okRes.commits[0].author === '张三',
  'loadProjectDocsOverview 两路成功返回 { docs, commits } 且无 error'
)

// 7.3 loadProjectDocsOverview：docs 成功 + commits 失败 → error.commits 降级，docs 照常
const rpcCommitsFail = {
  projectDocsTree: async () => mockDocs,
  gitCommits: async () => {
    throw new Error('boom commits')
  }
}
const commitsFailRes = await loadProjectDocsOverview('/d/demo', rpcCommitsFail)
assert(
  commitsFailRes.error?.commits === 'boom commits' &&
    commitsFailRes.docs?.project === 'demo' &&
    commitsFailRes.commits.length === 0 &&
    commitsFailRes.error.docs === undefined,
  'loadProjectDocsOverview commits 失败降级：错误保留、docs 照常、不抛异常'
)

// 7.4 loadProjectDocsOverview：docs 失败 + commits 成功 → error.docs 降级，commits 照常
const rpcDocsFail = {
  projectDocsTree: async () => {
    throw new Error('boom docs')
  },
  gitCommits: async () => ({ directory: '/d/demo', commits: [] })
}
const docsFailRes = await loadProjectDocsOverview('/d/demo', rpcDocsFail)
assert(
  docsFailRes.error?.docs === 'boom docs' &&
    docsFailRes.docs === null &&
    Array.isArray(docsFailRes.commits),
  'loadProjectDocsOverview docs 失败降级：错误保留、commits 照常、不抛异常'
)

// 7.5 两路都失败：error 双键，整体不抛
const rpcAllFail = {
  projectDocsTree: async () => {
    throw new Error('boom docs')
  },
  gitCommits: async () => {
    throw new Error('boom commits')
  }
}
const allFailRes = await loadProjectDocsOverview('/d/demo', rpcAllFail)
assert(
  allFailRes.error?.docs === 'boom docs' && allFailRes.error?.commits === 'boom commits',
  'loadProjectDocsOverview 两路失败：error.docs 与 error.commits 双双保留'
)

// 7.6 docMeta：文件大小与创建时间格式化（ctime 缺失回退 mtime）
const { formatFileSize, formatCreateTime } = await import(pathToFileURL(join(root, 'src/utils/docMeta.js')).href)
assert(
  formatFileSize(0) === '0 B' &&
    formatFileSize(512) === '512 B' &&
    formatFileSize(2048) === '2.0 KB' &&
    formatFileSize(1024 * 1024 * 3) === '3.0 MB',
  'formatFileSize 字节→B/KB/MB 格式化正确'
)
const docTs = new Date(2026, 11, 29, 10, 5).getTime()
assert(formatCreateTime({ ctime: docTs, mtime: 0 }) === '2026-12-29 10:05', 'formatCreateTime 格式化为 YYYY-MM-DD HH:mm')
assert(formatCreateTime({ ctime: 0, mtime: docTs }) === '2026-12-29 10:05', 'formatCreateTime ctime 为 0 时回退 mtime')
assert(formatCreateTime({ ctime: 0, mtime: 0 }) === '', 'formatCreateTime 两者皆 0 返回空串')

// ===== 汇总 =====

console.log(`\n共 ${passCount + failCount} 项断言：PASS ${passCount}，FAIL ${failCount}`)
if (failCount > 0) process.exit(1)
