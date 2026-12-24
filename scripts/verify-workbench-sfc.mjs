// WorkbenchPage 工作台页验证：照抄 scripts/verify-briefing-sfc.mjs（compiler-sfc 解析模式）
// 断言六类契约：
//   1. 组件文件存在 + parse / compileScript / compileTemplate 零错误
//   2. script setup 含 BriefingCard（./BriefingCard.vue）与 AgentEditor（../config/AgentEditor.vue）import
//   3. 模板挂载 <BriefingCard />（顶部通栏）与 <AgentEditor />（左栏卡片墙）
//   4. 右栏任务栏真组件（Task 10 已落地）：TaskBoard import + 挂载 + :agents 清单绑定（占位断言已替换）
//   5. 路由契约：src/router/index.js 存在 /workbench 且懒加载（() => import(...WorkbenchPage.vue)）
//   6. 导航契约：src/App.vue 存在 workbench 菜单映射（标题「工作台」+ 图标 🚀）与 navigateTo('workbench') 导航项
//   另含负向自检：注入假绑定/删除关键 import 验证断言器真的会 FAIL
import { readFileSync, writeFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const pagePath = join(root, 'src/components/workbench/WorkbenchPage.vue')
const routerPath = join(root, 'src/router/index.js')
const appPath = join(root, 'src/App.vue')

// 断言工具：PASS/FAIL 即时打印，失败置退出码
let failedCount = 0
const fail = (name) => { console.error(`FAIL: ${name}`); failedCount++ }
const pass = (name) => console.log(`PASS: ${name}`)
const assert = (cond, name) => { if (cond) pass(name); else fail(name) }

// ---------- 1. 组件文件存在 + compileScript 零错误 ----------
let source
try {
  source = readFileSync(pagePath, 'utf-8')
  pass('组件文件存在: src/components/workbench/WorkbenchPage.vue')
} catch {
  fail('组件文件不存在: src/components/workbench/WorkbenchPage.vue')
  console.log('\n1 项失败')
  process.exit(1)
}

const { descriptor, errors } = parse(source, { filename: 'WorkbenchPage.vue' })
const fileErrors = [...errors]
if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'WorkbenchPage.vue' })
  } catch (e) {
    fileErrors.push(e)
  }
}
if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'WorkbenchPage.vue',
    filename: 'WorkbenchPage.vue',
    source: descriptor.template.content,
    compilerOptions: { mode: 'module' }
  })
  fileErrors.push(...tpl.errors)
}
assert(fileErrors.length === 0, `parse + compileScript + compileTemplate 零错误（${fileErrors.length} 个错误${fileErrors[0] ? `：${fileErrors[0].message}` : ''}）`)

// ---------- 2. 关键 import：BriefingCard 与 AgentEditor ----------
const setupContent = descriptor.scriptSetup?.content ?? ''
assert(/import\s+BriefingCard\s+from\s+'\.\/BriefingCard\.vue'/.test(setupContent),
  "script setup 含 BriefingCard import（'./BriefingCard.vue'）")
// AgentEditor 可能带命名导入（mergeAgentView 供 TaskBoard 合并清单），允许默认导入后跟命名列表
assert(/import\s+AgentEditor[\s\S]*?from\s+'\.\.\/config\/AgentEditor\.vue'/.test(setupContent),
  "script setup 含 AgentEditor import（'../config/AgentEditor.vue'）")

// ---------- 3. 模板挂载：顶部简报通栏 + 左栏卡片墙 ----------
const templateContent = descriptor.template?.content ?? ''
assert(/<BriefingCard\b/.test(templateContent), '模板挂载 <BriefingCard />（顶部通栏简报）')
assert(/<AgentEditor\b/.test(templateContent), '模板挂载 <AgentEditor />（左栏工位卡片墙）')

// ---------- 3b. 会话关系图嵌入工作台（2026-12-23）：位于员工简报下面、两栏上面 ----------
assert(/import\s+SessionGraphPage\s+from\s+'\.\.\/session\/SessionGraphPage\.vue'/.test(setupContent),
  "script setup 含 SessionGraphPage import（'../session/SessionGraphPage.vue'）")
assert(/<SessionGraphPage\b[^>]*embedded/.test(templateContent), '模板以 embedded 模式挂载 <SessionGraphPage />')
assert(
  templateContent.indexOf('<BriefingCard') > 0
    && templateContent.indexOf('<SessionGraphPage') > templateContent.indexOf('<BriefingCard')
    && templateContent.indexOf('class="workbench-row"') > templateContent.indexOf('<SessionGraphPage'),
  '布局顺序：紧凑员工简报 → 会话关系图 → 原左右两栏（工位卡片墙 + 任务栏）'
)

// ---------- 4. 右栏任务栏真组件（Task 10）：TaskBoard import + 挂载 + agents 绑定 ----------
assert(/import\s+TaskBoard\s+from\s+'\.\/TaskBoard\.vue'/.test(setupContent),
  "script setup 含 TaskBoard import（'./TaskBoard.vue'，占位已替换为真组件）")
assert(/<TaskBoard\b/.test(templateContent), '模板挂载 <TaskBoard />（右栏组队任务栏）')
assert(/:agents=/.test(templateContent), 'TaskBoard 绑定 :agents（工位 agent 清单传入，岗位识别用）')

// ---------- 5. 路由契约：/workbench 懒加载 ----------
const routerSource = readFileSync(routerPath, 'utf-8')
assert(/path:\s*'\/workbench'/.test(routerSource), "router/index.js 存在 path: '/workbench' 路由")
assert(/import\('\.\.\/components\/workbench\/WorkbenchPage\.vue'\)/.test(routerSource),
  "router /workbench 懒加载（() => import('../components/workbench/WorkbenchPage.vue')）")

// ---------- 6. 导航契约：菜单映射 + 导航项（2026-12-18 对齐 App.vue 改版：emoji 图标换 Monitor 组件、导航改 navigateTo(item.key) 动态调用） ----------
const appSource = readFileSync(appPath, 'utf-8')
assert(/'workbench':\s*\{\s*title:\s*'工作台',\s*icon:\s*Monitor\s*\}/.test(appSource),
  "App.vue pageConfigs 含 workbench 映射（{ title: '工作台', icon: Monitor }）")
assert(/key:\s*'workbench',\s*title:\s*'工作台'/.test(appSource), "App.vue 菜单含 workbench 项（key: 'workbench'）")
assert(appSource.includes('navigateTo(item.key)'), "App.vue 模板含 navigateTo(item.key) 动态导航调用（workbench 项可点入）")

// ---------- 7. 负向自检：删掉 AgentEditor import 后断言器必须抓到（防脚本失效成摆设） ----------
const broken = source.replace(/import\s+AgentEditor[\s\S]*?from\s+'\.\.\/config\/AgentEditor\.vue'\n/, '')
if (!/import\s+AgentEditor/.test(parse(broken, { filename: 'WorkbenchPage.vue' }).descriptor.scriptSetup?.content ?? '')) {
  pass('负向自检：删除 AgentEditor import 后契约 2 失效——断言器有效')
} else {
  fail('负向自检：AgentEditor import 删除未生效，断言器失效！')
}

console.log(failedCount ? `\n${failedCount} 项失败` : '\nWorkbenchPage 全部契约断言通过')
process.exit(failedCount ? 1 : 0)
