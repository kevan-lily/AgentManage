// AgentBoard 工位卡片墙验证：照抄 scripts/verify-avatars-sfc.mjs（compiler-sfc 解析 + 临时 mjs 动态导入纯函数）
// 断言七类契约：
//   1. mergeAgentView 纯函数（非 setup 块导出、零依赖）：同名文件 agent 优先去重、lizhengkai_skill 置顶、
//      source: 'file' | 'builtin' 标记、运行时字段透传、文件兜底行、空输入
//   2. compileScript / compileTemplate 零错误
//   3. 四个卡片动作 emit：edit(name) / clone(name) / remove(name) / create
//   4. 启停开关降级断言：实测 frontmatter enabled 字段不被 OpenCode 认账（2026-12-15，写入 enabled:false 后
//      GET /api/agent 列表照常收录、hidden 仍 false、无任何禁用标记，enabled 仅透传进 request.body），
//      按设计文档 5.2 裁定砍掉 el-switch——故此处断言【不存在】el-switch，且 setup 注释保留降级结论；
//      卡上「运行态」文案行二轮起收编进抽屉、三轮恢复大卡后也不恢复（card-runtime 反断言保留）
//   5. 卡片展示契约（2026-12-16 三轮返工恢复大卡）：52px AvatarIcon 大头像、描述区 card-desc、
//      岗位徽章（matchRole 未命中显示「未设岗」）、最高管理员皇冠角标（完整文案 👑 最高管理员）、
//      mode 标签、「内置」角标（title 保语义）、model 标签回卡 + 抽屉双入口、
//      runtimeMissing「服务端未加载，检查 frontmatter」警示徽章（二轮功能修复，不得回退）
//   6. 行为接线：matchRole / crownVisible 复用既有导出、删除二次确认 ElMessageBox.confirm 走 removeAgentFile、
//      克隆读原文 + '-copy' 后缀重名追加序号走 saveAgentFile、卡上 hover 动作三按钮（编辑走 openDetail
//      含 emit edit 契约、克隆、删除，仅文件 agent 渲染）、抽屉底部克隆/删除第二入口保留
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
// 卡上「运行态」文案行二轮起收编进抽屉，三轮恢复大卡后也不恢复（hidden 由「隐藏」徽章呈现、
// enabled 降级结论保留在 setup 注释中）；此处反断言 card-runtime 区不得回潮
if (!/card-runtime/.test(tplSrc)) pass('运行态展示收编断言：卡上 card-runtime 行不再存在（信息在抽屉与徽章）')
else fail('卡上 card-runtime 区仍存在（运行态文案行应保持在抽屉侧）')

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
// 2026-12-16 三轮返工恢复大卡：model 标签回到卡上标签行（第二轮紧凑化曾收进抽屉），
// 抽屉侧 model 展示保留（内置 descriptions「model」行 + 文件编辑表单 editForm.model，双入口无害）
if (/row\.model\b/.test(tplSrc) && /selected\.model/.test(tplSrc) && /editForm\.model/.test(tplSrc)) {
  pass('model 展示：卡上标签行（row.model）+ 抽屉双入口（selected.model + editForm.model）')
} else {
  fail('model 展示不全（大卡标签行 row.model + 抽屉 selected.model/editForm.model）')
}
// 大卡形态断言（三轮返工恢复）：52px 大头像替代二轮紧凑卡的 28px
if (/:size="52"/.test(tplSrc)) pass('大卡形态断言：卡片头像为 52px（三轮返工恢复大卡）')
else fail('卡片未使用 52px 大头像（大卡恢复未完成）')
if (tplSrc.includes('内置')) pass('内置 agent「内置」角标')
else fail('模板缺少「内置」角标')

// ---------- 6b. 中文名主显示契约（2026-12-16 用户要求全站中文名优先） ----------
// 卡片：有人格名时中文人大字主名（is-persona）+ agent id 灰小字副行（card-sub-id），无人格名照旧只显示 id
if (/v-if="row\.personaName"/.test(tplSrc) && /card-name is-persona/.test(tplSrc)) {
  pass('卡片主名：personaName 命中时渲染中文人名主名（card-name is-persona）')
} else {
  fail('卡片缺 personaName 主名分支（card-name is-persona）')
}
if (/class="card-sub-id"/.test(tplSrc) && /\{\{ row\.id \}\}/.test(tplSrc)) {
  pass('卡片副字：agent id 降级为 card-sub-id 灰小字（{{ row.id }}）')
} else {
  fail('卡片缺 card-sub-id 副字（id 对照不可丢）')
}
// 抽屉标题同步同规则：drawer-title is-persona 主名 + drawer-sub-id 副字
if (/v-if="selected\.personaName"/.test(tplSrc) && /drawer-title is-persona/.test(tplSrc) && /class="drawer-sub-id"/.test(tplSrc)) {
  pass('抽屉标题：personaName 主名（drawer-title is-persona）+ id 副字（drawer-sub-id）')
} else {
  fail('抽屉标题缺 personaName 主名 / drawer-sub-id 副字')
}
// 拖拽契约不变：整卡拖出仍传 row.id（dataTransfer 与任务卡 drop 端的 text/agent-name 对齐，绝不传中文名）
if (/onCardDragStart\(\$event,\s*row\.id\)/.test(tplSrc)) {
  pass('拖拽契约仍为 row.id（onCardDragStart($event, row.id)，中文名不进 dataTransfer）')
} else {
  fail('拖拽契约变了（onCardDragStart 必须仍传 row.id）')
}
// store 映射 getter 存在：读 opencode.js 源码断言（agentFileDetails 键 = 文件名去 .md 后缀 = 运行时 id）
const storeSrc = readFileSync(join(here, '../src/stores/opencode.js'), 'utf-8')
if (/const\s+agentPersonaNameMap\s*=\s*computed/.test(storeSrc) && /agentPersonaNameMap,/.test(storeSrc)) {
  pass('store 映射 getter：agentPersonaNameMap computed 已定义且对外导出')
} else {
  fail('store 缺 agentPersonaNameMap getter（定义或导出缺失）')
}
if (/if\s*\(d\?\.personaName\)\s*map\.set\(id,\s*d\.personaName\)/.test(storeSrc)) {
  pass('store 映射口径：仅 personaName 非空时收录（键 = 运行时 id，内置无文件人格不入表）')
} else {
  fail('store 映射口径不符（须 personaName 非空才 map.set(id, d.personaName)）')
}

// ---------- 7. 行为接线：内置禁用 / 删除确认 / 克隆 / 编辑抽屉保留 ----------
// 2026-12-16 三轮返工：卡上快捷动作区（card-actions）恢复 hover 动作（编辑/克隆/删除，仅文件 agent），
// 抽屉底部克隆/删除保留为第二入口（双入口无害）；编辑与点击开抽屉同入口（openDetail 内 emit edit）
const actionIdx = tplSrc.indexOf('card-actions')
if (actionIdx !== -1) {
  const cond = tplSrc.slice(Math.max(0, actionIdx - 200), actionIdx)
  const actionBlock = tplSrc.slice(actionIdx, actionIdx + 500)
  if (/source\s*===\s*['"]file['"]/.test(cond)) pass('快捷动作区恢复且仅文件 agent 渲染（内置禁用编辑/克隆/删除）')
  else fail('快捷动作区未以 source=file 条件渲染（内置 agent 会被误开放动作）')
  if (/openDetail\(row\)/.test(actionBlock) && /cloneAgent\(row\.id\)/.test(actionBlock) && /confirmRemoveAgent\(row\)/.test(actionBlock)) {
    pass('卡上动作三按钮接线：编辑走 openDetail（含 emit edit 契约）+ 克隆 + 删除')
  } else {
    fail('卡上动作区按钮接线不全（编辑 openDetail / 克隆 cloneAgent / 删除 confirmRemoveAgent）')
  }
} else {
  fail('卡上快捷动作区缺失（三轮返工要求恢复 hover 动作）')
}
if (/cloneAgent\(\s*selected\.id\s*\)/.test(tplSrc) && /confirmRemoveAgent\(\s*selected\s*\)/.test(tplSrc)) {
  pass('抽屉底部操作区含克隆/删除入口（cloneAgent + confirmRemoveAgent 接线，第二入口保留）')
} else {
  fail('抽屉底部缺少克隆/删除入口')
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

// ---------- 10. 双腿容错契约（2026-12-16 线上缺陷修复）：agents.list.files RPC 500 不拖垮内置腿 ----------
// 缺陷：refreshAll 用 Promise.all，agents.list.files 因服务端插件注册表陈旧 100% 返回 500，
// 一腿失败全挂、卡片墙整面空白（无头浏览器实测 0 张卡）；修复后文件腿挂了只告警，内置卡照常渲染
if (/Promise\.allSettled\(/.test(setupSrc)) pass('容错断言：refreshAll 双腿加载走 Promise.allSettled（互不拖累）')
else fail('refreshAll 未用 Promise.allSettled（文件腿失败会拖垮内置腿）')
if (!/Promise\.all\(/.test(setupSrc)) pass('容错反断言：一腿失败全挂的 Promise.all 旧写法已移除')
else fail('仍存在 Promise.all（一腿失败全挂，必须改 allSettled）')
if (/filesLoadError/.test(setupSrc) && /filesLoadError/.test(tplSrc)) pass('容错断言：filesLoadError 标记已声明且驱动告警条渲染')
else fail('filesLoadError 标记缺失（文件腿失败无告警入口）')
if (/agents\.list\.files/.test(tplSrc)) pass('容错断言：告警文案点名 agents.list.files（故障 RPC 可检索）')
else fail('告警文案未点名 agents.list.files')
if (/retryLoadFiles/.test(setupSrc) && /@click="retryLoadFiles"/.test(tplSrc) && />重试</.test(tplSrc)) {
  pass('容错断言：重试文字按钮接线 retryLoadFiles（重跑 loadAgentFiles + loadAgentFileDetails 并清标记）')
} else {
  fail('重试按钮或 retryLoadFiles 接线缺失')
}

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
