// 项目列表 git 过滤契约（2026-12-28 用户要求：只有目录下有 .git 的才能作为项目渲染展示）：
//   1. 首页项目概览数据源：插件 listWorkspaceProjects 只收目录下存在 .git（目录或文件）的一级目录
//   2. /project 项目列表数据源：store.loadProjects 内置项目按 vcs 过滤、最近记忆用 git.branches 校验
//   3. 项目列表相关组件（ProjectList / ProjectCard / ProjectStats）编译零错误
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

let passed = 0
let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => { passed++; console.log('PASS ' + msg) }
const check = (ok, msg) => (ok ? pass(msg) : fail(msg))

// ---------- 1. 插件 listWorkspaceProjects：目录下必须有 .git ----------
const docsTs = readFileSync(join(root, 'plugin/src/services/docs.ts'), 'utf8')
const listFnStart = docsTs.indexOf('export async function listWorkspaceProjects')
const listFn = listFnStart >= 0 ? docsTs.slice(listFnStart, docsTs.indexOf('\n}', listFnStart) + 2) : ''
check(
  listFn.includes('existsSync(nodePath.join(spec.root, entry.name, ".git"))') &&
    /if \(!existsSync\(nodePath\.join\(spec\.root, entry\.name, "\.git"\)\)\) continue/.test(listFn),
  'listWorkspaceProjects 只收目录下存在 .git（目录或文件）的一级目录'
)
const docsTest = readFileSync(join(root, 'plugin/test/docs.test.ts'), 'utf8')
check(
  /no-git-app/.test(docsTest) &&
    /writeFileSync\(nodePath\.join\(projectRoot, "alpha-app", "\.git"\)/.test(docsTest) &&
    /listWorkspaceProjects：只收目录下有 \.git/.test(docsTest),
  '插件测试覆盖：无 .git 目录被过滤，.git 目录与 .git 文件两种形态都收录'
)

// ---------- 2. store/opencode.js：内置项目 vcs 过滤 + 记忆目录 git.branches 校验 ----------
const store = readFileSync(join(root, 'src/stores/opencode.js'), 'utf8')
check(
  /function isGitProject\(project\)\s*\{\s*return typeof project\?\.vcs === 'string' && project\.vcs !== ''\s*\}/.test(store),
  'store 定义 isGitProject：内置项目按服务端 vcs 字段判定 git 项目'
)
check(
  /projects\.value = \(list \|\| \[\]\)\.filter\(isGitProject\)/.test(store),
  'loadProjects 内置项目列表过滤掉无 vcs 的非 git 目录'
)
check(
  /async function filterGitRemembered\(rpc, list\)/.test(store) &&
    /await rpc\.gitBranches\(entry\.directory\)/.test(store) &&
    /catch \{\s*return null\s*\}/.test(store),
  'filterGitRemembered 用 git.branches 逐目录校验，非 git 目录排除'
)
check(
  /rememberedProjects\.value = await filterGitRemembered\(rpc, remembered\)/.test(store) &&
    /rememberedProjects\.value = await filterGitRemembered\(rpc, await rpc\.projectsList\(\)\)/.test(store),
  'loadProjects / rememberProject / forgetProject 均经 filterGitRemembered 过滤最近项目记忆'
)

// ---------- 3. 组件编译零错误 + 数据仍走 store 过滤后的列表 ----------
function compileOne(relPath, label) {
  const source = readFileSync(join(root, relPath), 'utf-8')
  const { descriptor, errors } = parse(source, { filename: label })
  const fileErrors = [...errors]
  if (descriptor.scriptSetup || descriptor.script) {
    try { compileScript(descriptor, { id: label }) } catch (e) { fileErrors.push(e) }
  }
  if (descriptor.template) {
    const tpl = compileTemplate({ id: label, filename: label, source: descriptor.template.content, compilerOptions: { mode: 'module' } })
    fileErrors.push(...tpl.errors)
  }
  check(fileErrors.length === 0, label + ' SFC 编译零错误')
  return descriptor
}
const projectList = compileOne('src/components/project/ProjectList.vue', 'ProjectList.vue')
compileOne('src/components/project/ProjectCard.vue', 'ProjectCard.vue')
compileOne('src/components/dashboard/ProjectStats.vue', 'ProjectStats.vue')
const listTpl = projectList.template?.content || ''
const listSetup = projectList.scriptSetup?.content || ''
check(
  /store\.projects\.map/.test(listSetup) && /store\.rememberedProjects/.test(listSetup) &&
    /v-for="card in filteredCards"/.test(listTpl),
  'ProjectList 卡片数据来自 store 过滤后的 projects / rememberedProjects'
)

console.log(`\n共 ${passed} 项 PASS，${failed} 项 FAIL`)
process.exit(failed > 0 ? 1 : 0)
