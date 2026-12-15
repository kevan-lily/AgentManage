// AgentBoard 工位卡片墙验证：照抄 scripts/verify-avatars-sfc.mjs（compiler-sfc 解析 + 临时 mjs 动态导入纯函数）
// 断言七类契约：
//   1. mergeAgentView 纯函数（非 setup 块导出、零依赖）：同名文件 agent 优先去重、lizhengkai_skill 置顶、
//      source: 'file' | 'builtin' 标记、运行时字段透传、文件兜底行、空输入
//   2. compileScript / compileTemplate 零错误
//   3. 四个卡片动作 emit：edit(name) / clone(name) / remove(name) / create
//   4. 启停开关降级断言：实测 frontmatter enabled 字段不被 OpenCode 认账（2026-12-15，写入 enabled:false 后
//      GET /api/agent 列表照常收录、hidden 仍 false、无任何禁用标记，enabled 仅透传进 request.body），
//      按设计文档 5.2 裁定砍掉 el-switch、降级为只读运行态展示——故此处断言【不存在】el-switch，
//      且模板含只读运行态文案；若未来服务端认账 enabled，再恢复开关与本断言
//   5. 卡片展示契约：AvatarIcon 头像、岗位徽章（matchRole 未命中显示「未设岗」）、最高管理员皇冠徽章、
//      mode/model 标签、「内置」角标（builtin 禁用编辑/克隆/删除）
//   6. 行为接线：matchRole / crownVisible 复用既有导出、删除二次确认 ElMessageBox.confirm 走 removeAgentFile、
//      克隆读原文 + '-copy' 后缀重名追加序号走 saveAgentFile、编辑打开逻辑保留（loadIntoEditor）
//   7. matchRole 真模块行为：岗位名命中返回岗位、未命中返回 null（组件层回退「未设岗」文案）
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { matchRole } from '../src/constants/agentRoles.js'

const here = dirname(fileURLToPath(import.meta.url))
const target = join(here, '../src/components/config/AgentEditor.vue')
let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => console.log('PASS ' + msg)

// ---------- 1. 组件文件存在 ----------
let source
try {
  source = readFileSync(target, 'utf-8')
} catch {
  fail(`组件文件不存在: src/components/config/AgentEditor.vue`)
  console.log('\n1 项失败')
  process.exit(1)
}
pass('组件文件存在')

// ---------- 2. parse + compileScript + compileTemplate 零错误 ----------
const { descriptor, errors } = parse(source, { filename: 'AgentEditor.vue' })
const fileErrors = [...errors]
if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'AgentEditor.vue',
    filename: 'AgentEditor.vue',
    source: descriptor.template.content,
    compilerOptions: { mode: 'module' }
  })
  fileErrors.push(...tpl.errors)
}
if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'AgentEditor.vue' })
  } catch (e) {
    fileErrors.push(e)
  }
}
if (fileErrors.length > 0) {
  fail('SFC 编译错误')
  for (const e of fileErrors) console.log('  ', e.message ?? e)
} else {
  pass('parse + compileScript + compileTemplate 零错误')
}

// ---------- 3. mergeAgentView 纯函数：普通 <script> 块导出 + 零依赖 + 行为断言 ----------
const plainScript = descriptor.script?.content ?? ''
if (!plainScript) {
  fail('缺少普通 <script> 块（mergeAgentView 必须从非 setup 块导出，供校验脚本直接 import）')
}
let mod = null
if (plainScript) {
  if (!/export\s+function\s+mergeAgentView/.test(plainScript)) {
    fail('普通 <script> 块未导出 mergeAgentView')
  }
  // 普通块必须零依赖（写入临时文件后相对 import 会失效），含 import 即 FAIL
  if (/^\s*import\s/m.test(plainScript)) {
    fail('普通 <script> 块含 import（临时文件动态导入会因相对路径失效，纯函数必须零依赖自包含）')
  }
  // 把 script 块源码写入临时 mjs 动态导入，验证行为（临时文件用后即删）
  const tmpFile = join(tmpdir(), `verify-agentboard-${Date.now()}.mjs`)
  try {
    writeFileSync(tmpFile, plainScript)
    mod = await import(pathToFileURL(tmpFile).href)
  } catch (e) {
    fail(`mergeAgentView 动态导入失败: ${e.message}`)
  } finally {
    rmSync(tmpFile, { force: true })
  }
}
if (mod) {
  const m = mod.mergeAgentView
  if (typeof m !== 'function') {
    fail('mergeAgentView 不是函数')
  } else {
    // 输入形状：fileAgents = store agentFiles 的 [{ name, path }]；builtinAgents = GET /api/agent 的运行时视图
    const files = [
      { name: 'alpha', path: '/agents/alpha.md' },
      { name: 'lizhengkai_skill', path: '/agents/lizhengkai_skill.md' },
      { name: 'only-file', path: '/agents/only-file.md' }
    ]
    const builtins = [
      { id: 'build', mode: 'primary', description: '内置构建 agent', hidden: false },
      { id: 'alpha', mode: 'subagent', description: '测试工程师：负责质量保障', model: 'llmproxy/auto', hidden: false },
      { id: 'lizhengkai_skill', mode: 'primary', description: '项目经理：最高管理员', model: 'llmproxy/auto', hidden: false }
    ]
    const view = m(files, builtins)
    // 同名去重：alpha 与 lizhengkai_skill 同名，只出现一次，总行数 = 3 文件 + 1 纯内置 = 4
    if (view.length === 4) pass('同名去重：文件与内置同名只保留一行（总数 4）')
    else fail(`同名去重失败：期望 4 行，实际 ${view.length} 行（${view.map((r) => r.id).join(',')}）`)
    // lizhengkai_skill 置顶
    if (view[0]?.id === 'lizhengkai_skill') pass('lizhengkai_skill 置顶排首位')
    else fail(`置顶失败：首位是 ${view[0]?.id}`)
    // 同名取 file：alpha / lizhengkai_skill 标记 source='file'
    const byId = Object.fromEntries(view.map((r) => [r.id, r]))
    if (byId.alpha?.source === 'file') pass('同名行 alpha 标记 source=file（文件优先）')
    else fail(`同名行 alpha source 期望 file，实际 ${byId.alpha?.source}`)
    if (byId['lizhengkai_skill']?.source === 'file') pass('同名行 lizhengkai_skill 标记 source=file')
    else fail(`lizhengkai_skill source 期望 file，实际 ${byId['lizhengkai_skill']?.source}`)
    if (byId.build?.source === 'builtin') pass('纯内置行 build 标记 source=builtin')
    else fail(`build source 期望 builtin，实际 ${byId.build?.source}`)
    if (byId['only-file']?.source === 'file') pass('运行时视图缺失的文件行 only-file 标记 source=file（兜底补充）')
    else fail(`only-file source 期望 file，实际 ${byId['only-file']?.source}`)
    // 运行时字段透传（同名文件行的 mode/description/model 取运行时视图）
    if (byId.alpha?.mode === 'subagent' && byId.alpha?.model === 'llmproxy/auto') {
      pass('同名文件行透传运行时视图的 mode/model（展示数据不丢）')
    } else {
      fail(`同名文件行字段透传失败：mode=${byId.alpha?.mode} model=${byId.alpha?.model}`)
    }
    if (byId['only-file']?.path === '/agents/only-file.md') pass('文件兜底行携带 path（供编辑器定位）')
    else fail(`文件兜底行 path 期望 /agents/only-file.md，实际 ${byId['only-file']?.path}`)
    // 空输入不崩
    const empty = m([], [])
    if (Array.isArray(empty) && empty.length === 0) pass('空输入返回空数组不崩溃')
    else fail('空输入应返回 []')
  }
}

// ---------- 4. 四个卡片动作 emit ----------
const setupSrc = descriptor.scriptSetup?.content ?? ''
const emitsStart = setupSrc.indexOf('defineEmits(')
if (emitsStart === -1) {
  fail('script setup 未找到 defineEmits（卡片四动作 emit 契约缺失）')
} else {
  const emitsEnd = matchBrace(setupSrc, setupSrc.indexOf('[', emitsStart) === -1 ? setupSrc.indexOf('{', emitsStart) : setupSrc.indexOf('[', emitsStart))
  const emitsText = emitsEnd === -1 ? '' : setupSrc.slice(emitsStart, emitsEnd)
  for (const ev of ['edit', 'clone', 'remove', 'create']) {
    if (new RegExp(`['"]${ev}['"]`).test(emitsText)) pass(`emit '${ev}' 已声明`)
    else fail(`emit '${ev}' 未在 defineEmits 中声明`)
  }
}

// ---------- 5. 启停开关降级断言（实测 enabled 不被认账 → 只读运行态展示，无 el-switch） ----------
const tplSrc = descriptor.template?.content ?? ''
if (!/<el-switch/.test(tplSrc)) pass('降级断言：模板不含 el-switch（enabled 实测不被认账，砍掉无效交互）')
else fail('实测 enabled 不被认账，模板不应渲染 el-switch 开关')
if (/enabled/.test(setupSrc) && /不.*认账|认账|降级/.test(plainScript + setupSrc)) {
  pass('降级说明留痕：源码注释记录 enabled 实测结论')
} else {
  fail('缺少 enabled 实测结论的降级说明注释（降级决策必须留痕）')
}
if (/运行态/.test(tplSrc)) pass('降级运行态展示：模板含只读「运行态」信息')
else fail('模板缺少只读运行态展示文案「运行态」')

// ---------- 6. 卡片展示契约 ----------
if (setupSrc.includes("from '../workbench/AvatarIcon.vue'")) pass('复用 AvatarIcon 头像组件（import 路径正确）')
else fail('未引入 AvatarIcon 头像组件')
if (/:role-key=/.test(tplSrc) && /:agent-name=/.test(tplSrc)) pass('AvatarIcon 绑定 role-key 与 agent-name')
else fail('AvatarIcon 缺少 role-key / agent-name 绑定')
if (setupSrc.includes("from '../../constants/agentRoles.js'") && /matchRole\s*\(/.test(setupSrc)) {
  pass('岗位徽章复用 matchRole（agentRoles 既有导出）')
} else {
  fail('未复用 matchRole 判定岗位徽章')
}
if (tplSrc.includes('未设岗') || setupSrc.includes('未设岗')) pass('岗位未命中回退文案「未设岗」')
else fail('缺少「未设岗」回退文案')
// crownVisible 的真实使用可在模板（v-else-if 内联调用）或 setup（computed/函数）任一处
if (setupSrc.includes("from '../workbench/AvatarIcon.vue'") && /crownVisible\s*\(/.test(setupSrc + tplSrc)) {
  pass('皇冠判定复用 crownVisible（AvatarIcon 既有导出，模板或 setup 内真实调用）')
} else {
  fail('未复用 crownVisible 判定皇冠徽章')
}
if (tplSrc.includes('最高管理员')) pass('lizhengkai_skill 皇冠徽章文案「最高管理员」')
else fail('模板缺少「最高管理员」皇冠徽章')
if (/row\.mode\b/.test(tplSrc)) pass('卡片展示 mode 标签（row.mode）')
else fail('模板缺少 mode 标签绑定（row.mode）')
if (/row\.model\b/.test(tplSrc)) pass('卡片展示 model 标签（row.model）')
else fail('模板缺少 model 标签绑定（row.model）')
if (tplSrc.includes('内置')) pass('内置 agent「内置」角标')
else fail('模板缺少「内置」角标')

// ---------- 7. 行为接线：快捷动作 / 内置禁用 / 删除确认 / 克隆 / 编辑抽屉保留 ----------
// 内置 agent 禁用编辑/克隆/删除：动作区必须挂在 source==='file' 条件下
const actionIdx = tplSrc.indexOf('card-actions')
if (actionIdx === -1) {
  fail('模板未找到快捷动作区（card-actions）')
} else {
  const cond = tplSrc.slice(Math.max(0, actionIdx - 200), actionIdx)
  if (/source\s*===\s*['"]file['"]/.test(cond)) pass('快捷动作仅文件 agent 渲染（内置禁用编辑/克隆/删除）')
  else fail('快捷动作区未以 source=file 条件渲染（内置 agent 会被误开放动作）')
}
for (const [ev, label] of [['edit', '编辑'], ['clone', '克隆'], ['remove', '删除']]) {
  if (new RegExp(`emit\\(['"]${ev}['"]|@click[^=]*=['"]\\s*\\w*\\(?${ev}`).test(tplSrc) || new RegExp(`emit\\(['"]${ev}['"]`).test(setupSrc)) {
    pass(`快捷动作 ${label}（${ev}）已接线`)
  } else {
    fail(`快捷动作 ${label}（${ev}）未接线`)
  }
}
if (/ElMessageBox\.confirm/.test(setupSrc)) pass('删除二次确认保留 ElMessageBox.confirm')
else fail('缺少删除二次确认（ElMessageBox.confirm）')
if (/removeAgentFile\s*\(/.test(setupSrc)) pass('删除走 store.removeAgentFile（底层 agents.remove）')
else fail('删除未走 store.removeAgentFile')
if (/readAgentFile\s*\(/.test(setupSrc)) pass('克隆读原文（store.readAgentFile）')
else fail('克隆未读原文（store.readAgentFile）')
if (/-copy/.test(setupSrc) && /saveAgentFile\s*\(/.test(setupSrc)) pass('克隆落盘走 store.saveAgentFile（agents.write）')
else fail('克隆未走 store.saveAgentFile 落盘')
// 重名追加序号：-copy2 / copy${n} 形态任一
if (/-copy2|copy\$\{|-copy['"]\s*\+\s*|\+\s*(n|idx|seq)/.test(setupSrc) || /copy.*\+.*n/.test(setupSrc.replace(/\s/g, ''))) {
  pass('克隆重名追加序号（-copy2、-copy3…）')
} else {
  fail('克隆缺少重名追加序号逻辑')
}
if (/loadIntoEditor\s*\(/.test(setupSrc) && /onSelectAgent\s*\(|openCard\s*\(/.test(tplSrc + setupSrc)) {
  pass('编辑抽屉打开逻辑保留（loadIntoEditor / 选中处理）')
} else {
  fail('编辑抽屉打开逻辑丢失（loadIntoEditor / 选中处理）')
}
if (/emit\(\s*['"]create['"]\s*\)/.test(setupSrc) || /['"]create['"]/.test(tplSrc)) pass('新建按钮占位 emit create（Task 8 接手）')
else fail('新建按钮未占位 emit create')

// ---------- 8. 2026-12-15 换版 UI 新契约：详情抽屉 / 岗位编辑 / 未设岗折叠 ----------
if (/el-drawer/.test(tplSrc)) pass('换版断言：详情/编辑走 el-drawer 大抽屉（替代被挤压的右栏编辑区）')
else fail('模板缺少 el-drawer（换版 UI 抽屉缺失）')
if (!/right-editor/.test(tplSrc)) pass('换版断言：旧右栏编辑区已移除（right-editor 不再存在）')
else fail('旧右栏编辑区 right-editor 仍存在（换版未完成）')
if (/岗位/.test(tplSrc) && /onRoleChange/.test(setupSrc)) pass('岗位编辑：表单含岗位选择并接线 onRoleChange（岗位可编辑）')
else fail('岗位编辑缺失（岗位下拉或 onRoleChange 未接线）')
if (/applyRolePrompt/.test(setupSrc)) pass('岗位编辑：应用岗位提示词模板（applyRolePrompt）已接线')
else fail('应用岗位提示词模板缺失')
if (/AGENT_ROLES/.test(setupSrc)) pass('岗位编辑：复用 AGENT_ROLES 岗位模板常量')
else fail('未复用 AGENT_ROLES（岗位选项应来自岗位模板常量）')
if (/showUnassigned/.test(setupSrc) && /visibleCards/.test(setupSrc)) pass('未设岗折叠：showUnassigned + visibleCards 过滤逻辑存在')
else fail('未设岗折叠逻辑缺失（showUnassigned / visibleCards）')
if (/matchRole\(row\.description\)/.test(setupSrc)) pass('未设岗折叠：按 matchRole 过滤未设岗行')
else fail('未设岗过滤未走 matchRole')

// ---------- 9. matchRole 真模块行为（徽章判定的上游语义） ----------
if (typeof matchRole('测试工程师：负责质量保障') === 'object' && matchRole('测试工程师：负责质量保障')?.name === '测试工程师') {
  pass('matchRole 岗位名命中返回岗位对象')
} else {
  fail("matchRole('测试工程师：…') 应返回测试工程师岗位")
}
if (matchRole('乱写的没有岗位') === null) pass('matchRole 未命中返回 null（组件层显示「未设岗」）')
else fail("matchRole('乱写的没有岗位') 应返回 null")

console.log(failed ? `\n${failed} 项失败` : '\nAgentBoard 工位卡片墙全部契约断言通过')
process.exit(failed ? 1 : 0)

/**
 * 括号配对扫描：从 openIdx 的 { 或 [ 起找配对闭合下标，返回 -1 表示未闭合。
 * 感知三类字符串（' " `）与模板串 ${} 插值——插值内回代码态、插值闭合回模板态；
 * 约定组件源码插值内不出现嵌套模板串（本项目源码满足该约定）。
 */
function matchBrace(src, openIdx) {
  let depth = 0
  let mode = 'code'
  const stack = []
  for (let i = openIdx; i < src.length; i++) {
    const ch = src[i]
    if (mode === 'squote' || mode === 'dquote') {
      if (ch === '\\') { i++; continue }
      if (ch === (mode === 'squote' ? "'" : '"')) mode = stack.pop() ?? 'code'
      continue
    }
    if (mode === 'tpl') {
      if (ch === '\\') { i++; continue }
      if (ch === '$' && src[i + 1] === '{') { stack.push('tpl'); mode = 'code'; depth++; i++; continue }
      if (ch === '`') mode = stack.pop() ?? 'code'
      continue
    }
    // code 态
    if (ch === "'") { stack.push('code'); mode = 'squote' }
    else if (ch === '"') { stack.push('code'); mode = 'dquote' }
    else if (ch === '`') { stack.push('code'); mode = 'tpl' }
    else if (ch === '{' || ch === '[') depth++
    else if (ch === '}' || ch === ']') {
      depth--
      if (depth === 0) return i
      if (stack[stack.length - 1] === 'tpl') { mode = 'tpl'; stack.pop() }
    }
  }
  return -1
}
