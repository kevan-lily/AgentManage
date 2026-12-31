// 目录配置功能 SFC 契约校验（Node 直跑，@vue/compiler-sfc；无服务依赖）
// 运行方式：node scripts/verify-directory-config-sfc.mjs
// 覆盖：插件 directories 服务与 RPC 契约、handlers 动态读配置、前端 client/store 门面、
//       /directories 路由与菜单、DirectoryConfig 页面契约、DocumentTree 与 ProjectStats 去硬编码
import { existsSync, readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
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

// 读取并编译单个 SFC：返回 { src, tpl, script, errors, exists }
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

const read = (relPath) => readFileSync(join(root, relPath), 'utf-8')

// ===== 插件侧 =====
const dirsServicePath = 'plugin/src/services/directories.ts'
assert(existsSync(join(root, dirsServicePath)), '插件新增 directories 服务文件')
const dirsService = existsSync(join(root, dirsServicePath)) ? read(dirsServicePath) : ''
assert(
  ['defaultDirectories', 'readDirectoryConfig', 'writeDirectoryConfig', 'resolveDocRoots', 'resolveProjectDocsRoots', 'buildDirectoryReadResult', 'DirectoryConfigError'].every(
    (fn) => dirsService.includes(fn)
  ),
  'directories 服务导出默认值/读写/根解析/展示项/错误类'
)
assert(dirsService.includes('amui/directories.json'), '配置文件位于 amui/directories.json')
assert(dirsService.includes('atomicWrite'), '写配置走 atomicWrite 原子写')
assert(dirsService.includes('拒绝路径穿越') && dirsService.includes('必须是绝对路径或以 ~/ 开头') && dirsService.includes('目录不存在'), '写校验含 .. 段/相对路径/目录不存在中文提示')
assert(existsSync(join(root, 'plugin/test/directories.test.ts')), '插件单测文件存在')

const rpcSrc = read('plugin/src/rpc.ts')
assert(rpcSrc.includes('"directories.read"') && rpcSrc.includes('"directories.write"'), 'RPC 契约声明 directories.read 与 directories.write')
assert(rpcSrc.includes('directory_invalid'), 'directories.write 声明 directory_invalid 错误码')

const handlersSrc = read('plugin/src/handlers.ts')
assert(handlersSrc.includes('"directories.read": async') && handlersSrc.includes('"directories.write": async'), 'handlers 接线两个目录配置方法')
assert(handlersSrc.includes('resolveDocRoots(deps.configHome, deps.docsRoots)'), 'docs/workspace 请求每次现读目录配置')
assert(handlersSrc.includes('resolveProjectDocsRoots(deps.configHome)'), 'projectDocs.tree 每次现读目录配置')
assert(!handlersSrc.includes('deps.docsRoots ?? DEFAULT_DOC_ROOTS'), 'handlers 不再直接用默认根清单')
assert(handlersSrc.includes('DirectoryConfigError') && handlersSrc.includes('context.error(error.code'), 'DirectoryConfigError 经 ctx.error 透传业务码')

// ===== 前端门面与 store =====
const clientSrc = read('src/api/client.js')
assert(clientSrc.includes("directoriesRead: () => amuiCall('directories.read', {})"), 'client 门面暴露 directoriesRead')
assert(clientSrc.includes("directoriesWrite: (payload) => amuiCall('directories.write', payload)"), 'client 门面暴露 directoriesWrite')

const storeSrc = read('src/stores/opencode.js')
assert(storeSrc.includes('async function loadDirectories()') && storeSrc.includes('async function saveDirectories(payload)'), 'store 新增 loadDirectories / saveDirectories')
assert(storeSrc.includes('function directoryItem(key)') && storeSrc.includes('function abbreviateHome(path)'), 'store 提供 directoryItem 与 abbreviateHome')
assert(
  /return \{[\s\S]*directoriesLoaded[\s\S]*loadDirectories[\s\S]*saveDirectories[\s\S]*directoryItem[\s\S]*abbreviateHome/.test(storeSrc),
  'store return 暴露目录配置状态与方法'
)

// ===== 路由与菜单 =====
const routerSrc = read('src/router/index.js')
assert(routerSrc.includes("path: '/directories'") && routerSrc.includes("components/config/DirectoryConfig.vue"), '路由注册 /directories 懒加载页面')

const appSfc = inspectSfc('src/App.vue')
assert(appSfc.errors.length === 0, 'App.vue 编译零错误')
assert(appSfc.script.includes("key: 'directories', title: '目录配置'"), '导航「数据」分区新增目录配置菜单项')
assert(appSfc.script.includes("'directories': { title: '目录配置'"), 'pageConfigs 注册目录配置页头')
assert(appSfc.script.includes('Folder, FolderOpened'), 'App.vue 引入 Folder 图标')

// ===== 目录配置页 =====
const pageSfc = inspectSfc('src/components/config/DirectoryConfig.vue')
assert(pageSfc.exists && pageSfc.errors.length === 0, 'DirectoryConfig.vue 编译零错误')
assert(pageSfc.script.includes('store.loadDirectories') && pageSfc.script.includes('store.saveDirectories'), '页面调用 store 读写目录配置')
assert(pageSfc.script.includes("ElMessage.success('已保存，立即生效')"), '保存成功提示立即生效')
assert(pageSfc.script.includes('EDITABLE_KEYS =') && ['api', 'projectDoc', 'apollo', 'project'].every((k) => pageSfc.script.includes(`'${k}'`)), '页面覆盖 4 个可编辑目录键')
assert(pageSfc.tpl.includes('v-for="item in items"') && pageSfc.tpl.includes('v-model="form[item.key]"'), '页面渲染目录项并绑定输入框')
assert(pageSfc.tpl.includes('恢复默认') && pageSfc.tpl.includes('只读'), '页面含恢复默认与只读标签')
assert(pageSfc.tpl.includes('@click="save"') && pageSfc.tpl.includes('@click="reload"'), '页面含保存与刷新按钮')
assert(pageSfc.script.includes('store.loadDocs()'), '保存后刷新文档树缓存')

// ===== 硬编码清理 =====
const docTreeSfc = inspectSfc('src/components/dashboard/DocumentTree.vue')
assert(docTreeSfc.errors.length === 0, 'DocumentTree.vue 编译零错误')
assert(!docTreeSfc.src.includes('/Users/lizhengkai'), 'DocumentTree.vue 不再硬编码 /Users/lizhengkai 路径')
assert(docTreeSfc.script.includes("store.directoryItem('projectDoc')") && docTreeSfc.script.includes('store.abbreviateHome'), 'DocumentTree 方案文档根与分组提示读目录配置')
assert(/async function listDirTree\(dirPath, depth, rootPath\)/.test(docTreeSfc.script), 'listDirTree 接收 rootPath 计算相对路径')
assert(docTreeSfc.script.includes('store.loadDirectories()'), 'DocumentTree 加载前确保目录配置已加载')

const statsSfc = inspectSfc('src/components/dashboard/ProjectStats.vue')
assert(statsSfc.errors.length === 0, 'ProjectStats.vue 编译零错误')
assert(!statsSfc.tpl.includes('~/Desktop/WorkStation</div>'), 'ProjectStats 项目根文案不再写死')
assert(statsSfc.script.includes('projectRootHint') && statsSfc.script.includes("store.directoryItem('project')"), 'ProjectStats 项目根提示读目录配置')

console.log(`\n共 ${passCount + failCount} 项断言：PASS ${passCount}，FAIL ${failCount}`)
