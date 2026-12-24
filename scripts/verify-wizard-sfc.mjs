// AgentWizard 新建向导验证：照抄 scripts/verify-agentboard-sfc.mjs（compiler-sfc 解析 + 临时 mjs 动态导入纯函数）
// 断言七类契约：
//   1. 组件文件存在 + parse / compileScript / compileTemplate 零错误
//   2. validateAgentName 纯函数（普通 <script> 块导出、零依赖）：
//      拒绝 ''、'../x'、'a b'、'.md'，接受 'my_agent-1'（路径穿越/空格/扩展名全拦截）
//   3. buildAgentMd 纯函数（普通 <script> 块导出、零依赖）：产出 `---` 包裹 frontmatter
//      （含 name / mode / model / description 四键）、description 以岗位名开头（真 AGENT_ROLES
//      数据验证）、正文含 promptBody 尾段、frontmatter 与正文正确衔接
//   4. 三步结构：el-steps 三步（选岗位/基础信息/预览落盘）+ 分步容器 v-show 切换
//   5. 第 1 步岗位卡片：AvatarIcon 头像 + 岗位名 + duty 一句话 + 默认岗位 DEFAULT_ROLE
//   6. 第 2 步基础信息：name 实时校验（validateAgentName）+ 重名检测（agentFiles + builtinAgents）、
//      mode 单选 all/primary/subagent、model 下拉复用 store.modelList 且允许自填（allow-create）、
//      切岗位重置 mode/model 预填（watch roleKey）
//   7. 第 3 步预览落盘：buildAgentMd 产文进入可编辑 textarea、确认走 store.saveAgentFile 落盘、
//      落盘成功 emit created 并关闭、失败 ElMessage.error toast
//   8. AgentEditor 接入：挂 AgentWizard、create 事件打开向导、edit 走既有抽屉不变（loadIntoEditor 保留）
//   9. 微修复契约：进入第 3 步重建前比对 previewMd 与 lastGeneratedMd（手改后重建需中文确认）、
//      confirmCreate 落盘前用 extractFrontmatterName 校验 frontmatter name 与文件名一致性
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { AGENT_ROLES, DEFAULT_ROLE } from '../src/constants/agentRoles.js'

const here = dirname(fileURLToPath(import.meta.url))
const target = join(here, '../src/components/config/AgentWizard.vue')
const editorTarget = join(here, '../src/components/config/AgentEditor.vue')
let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => console.log('PASS ' + msg)

// ---------- 1. 组件文件存在 + SFC 编译零错误 ----------
let source
try {
  source = readFileSync(target, 'utf-8')
} catch {
  fail(`组件文件不存在: src/components/config/AgentWizard.vue`)
  console.log('\n1 项失败')
  process.exit(1)
}
pass('组件文件存在')

const { descriptor, errors } = parse(source, { filename: 'AgentWizard.vue' })
const fileErrors = [...errors]
if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'AgentWizard.vue',
    filename: 'AgentWizard.vue',
    source: descriptor.template.content,
    compilerOptions: { mode: 'module' }
  })
  fileErrors.push(...tpl.errors)
}
if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'AgentWizard.vue' })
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

// ---------- 2/3. 纯函数：普通 <script> 块导出 + 零依赖 + 行为断言 ----------
const plainScript = descriptor.script?.content ?? ''
if (!plainScript) {
  fail('缺少普通 <script> 块（validateAgentName / buildAgentMd 必须从非 setup 块导出，供 verify 与向导共用）')
}
let mod = null
if (plainScript) {
  for (const fn of ['validateAgentName', 'buildAgentMd', 'extractFrontmatterName']) {
    if (new RegExp(`export\\s+function\\s+${fn}`).test(plainScript)) pass(`普通 <script> 块导出 ${fn}`)
    else fail(`普通 <script> 块未导出 ${fn}`)
  }
  // 普通块必须零依赖（写入临时文件后相对 import 会失效），含 import 即 FAIL
  if (/^\s*import\s/m.test(plainScript)) {
    fail('普通 <script> 块含 import（临时文件动态导入会因相对路径失效，纯函数必须零依赖自包含）')
  } else {
    pass('普通 <script> 块零依赖（纯函数自包含）')
  }
  // 把 script 块源码写入临时 mjs 动态导入，验证行为（临时文件用后即删）
  const tmpFile = join(tmpdir(), `verify-wizard-${Date.now()}.mjs`)
  try {
    writeFileSync(tmpFile, plainScript)
    mod = await import(pathToFileURL(tmpFile).href)
  } catch (e) {
    fail(`纯函数动态导入失败: ${e.message}`)
  } finally {
    rmSync(tmpFile, { force: true })
  }
}
if (mod) {
  // ---- validateAgentName：/​^[\w-]+$/ 契约逐字 ----
  const v = mod.validateAgentName
  if (typeof v !== 'function') {
    fail('validateAgentName 不是函数')
  } else {
    for (const bad of ['', '../x', 'a b', '.md']) {
      if (v(bad) === false) pass(`validateAgentName 拒绝 ${JSON.stringify(bad)}`)
      else fail(`validateAgentName 应拒绝 ${JSON.stringify(bad)}，实际返回 ${v(bad)}`)
    }
    if (v('my_agent-1') === true) pass("validateAgentName 接受 'my_agent-1'")
    else fail(`validateAgentName 应接受 'my_agent-1'，实际返回 ${v('my_agent-1')}`)
    if (v('lizhengkai_skill') === true) pass("validateAgentName 接受 'lizhengkai_skill'（下划线既有名兼容）")
    else fail("validateAgentName 应接受 'lizhengkai_skill'")
  }

  // ---- buildAgentMd：frontmatter + promptBody 拼接 ----
  const b = mod.buildAgentMd
  if (typeof b !== 'function') {
    fail('buildAgentMd 不是函数')
  } else {
    const role = DEFAULT_ROLE
    const md = b(role, { name: 'my_pm', mode: 'primary', model: 'llmproxy/auto' })
    if (typeof md === 'string') pass('buildAgentMd 返回字符串')
    else fail(`buildAgentMd 应返回字符串，实际 ${typeof md}`)
    // `---` 包裹的 frontmatter：开头 `---`、第二个 `---` 收尾
    if (md.startsWith('---\n')) pass('frontmatter 以 --- 开头')
    else fail('frontmatter 未以 --- 开头')
    const closeIdx = md.indexOf('\n---\n', 4)
    if (closeIdx !== -1) pass('frontmatter 以 --- 收尾')
    else fail('frontmatter 缺少收尾 ---')
    const fm = closeIdx !== -1 ? md.slice(4, closeIdx) : ''
    for (const key of ['name', 'mode', 'model', 'description']) {
      if (new RegExp(`^${key}: `, 'm').test(fm)) pass(`frontmatter 含 ${key} 键`)
      else fail(`frontmatter 缺少 ${key} 键`)
    }
    if (fm.includes('name: my_pm')) pass('frontmatter name 取参数 name')
    else fail('frontmatter name 未取参数 name')
    if (fm.includes('mode: primary')) pass('frontmatter mode 取参数 mode')
    else fail('frontmatter mode 未取参数 mode')
    if (fm.includes('model: llmproxy/auto')) pass('frontmatter model 取参数 model')
    else fail('frontmatter model 未取参数 model')
    // description 取 role.frontmatter.description（以岗位名开头）
    if (fm.includes(`description: ${role.frontmatter.description}`)) pass('description 取 role.frontmatter.description 原文')
    else fail('description 未取 role.frontmatter.description')
    if (role.frontmatter.description.startsWith(role.name)) pass('测试数据自检：岗位 description 以岗位名开头')
    else fail('测试数据异常：DEFAULT_ROLE.description 未以岗位名开头')
    // 正文含 promptBody 尾段（取 promptBody 最后一个非空行做尾段断言）
    const tail = role.promptBody.split('\n').filter((l) => l.trim() !== '').pop()
    if (md.includes(tail)) pass(`正文含 promptBody 尾段（${tail.slice(0, 12)}…）`)
    else fail('正文未含 promptBody 尾段')
    if (md.includes(role.promptBody)) pass('正文完整含 promptBody 全文')
    else fail('正文未完整含 promptBody')
    // frontmatter 与正文衔接：收尾 --- 之后（允许空行）即正文，不丢内容
    if (closeIdx !== -1 && md.slice(closeIdx + 5).includes(role.promptBody)) {
      pass('frontmatter 之后正确衔接正文')
    } else {
      fail('frontmatter 与正文衔接异常')
    }
    // 参数化：换岗位/换参数产出跟着变（非写死模板）
    const tester = AGENT_ROLES.find((r) => r.key === 'tester')
    const md2 = b(tester, { name: 'qa_bot', mode: 'subagent', model: 'openai/gpt-4o' })
    if (md2.includes('name: qa_bot') && md2.includes('mode: subagent') && md2.includes(`description: ${tester.frontmatter.description}`)) {
      pass('参数化生效：换岗位与参数产出跟随变化')
    } else {
      fail('参数化失败：换岗位后 frontmatter 未跟随')
    }
    if (md2.includes(tester.promptBody)) pass('换岗位后正文切换为对应岗位 promptBody')
    else fail('换岗位后正文未跟随 promptBody')
  }

  // ---- extractFrontmatterName：frontmatter name 行提取（落盘一致性校验数据源） ----
  const ex = mod.extractFrontmatterName
  if (typeof ex !== 'function') {
    fail('extractFrontmatterName 不是函数')
  } else {
    if (ex('---\nname: my_pm\nmode: all\n---\n\n正文') === 'my_pm') pass("extractFrontmatterName 取普通 name 行 'my_pm'")
    else fail("extractFrontmatterName 应取 'my_pm'")
    if (ex('---\nname: "q_name"\nmode: all\n---\n\n正文') === 'q_name') pass('extractFrontmatterName 还原双引号包裹的 name')
    else fail('extractFrontmatterName 未还原双引号包裹的 name')
    if (ex('---\nmode: all\n---\n\n正文') === null) pass('frontmatter 无 name 行返回 null')
    else fail('frontmatter 无 name 行应返回 null')
    if (ex('没有 frontmatter 的纯文本') === null) pass('无 frontmatter 返回 null')
    else fail('无 frontmatter 应返回 null')
    if (ex('---\nname: real_one\nmode: all\n---\n\n正文\nname: fake_one') === 'real_one') pass('仅取 frontmatter 段内 name（正文 name: 行不误取）')
    else fail('正文 name: 行被误取')
  }
}

// ---------- 4/5/6/7. 组件结构契约 ----------
const setupSrc = descriptor.scriptSetup?.content ?? ''
const tplSrc = descriptor.template?.content ?? ''

// el-steps 三步结构
if (/<el-steps/.test(tplSrc)) pass('三步导航使用 el-steps')
else fail('模板缺少 el-steps')
for (const t of ['选岗位', '基础信息']) {
  if (tplSrc.includes(t)) pass(`步骤标题含「${t}」`)
  else fail(`模板缺少步骤标题「${t}」`)
}
if (/(预览|落盘)/.test(tplSrc)) pass('步骤标题含「预览/落盘」')
else fail('模板缺少预览步骤标题')

// 分步容器：v-show 按 step 切换（至少两处分步容器）
const stepShowCount = (tplSrc.match(/v-show="step/g) || []).length
if (stepShowCount >= 3) pass(`三步分步容器齐备（v-show="step…" × ${stepShowCount}）`)
else fail(`分步容器不足：v-show="step…" 仅 ${stepShowCount} 处（需三步）`)

// 第 1 步岗位卡片：AvatarIcon + 岗位名 + duty + 默认岗位
if (setupSrc.includes("from '../workbench/RoleAvatar.vue'")) pass('岗位卡片复用 RoleAvatar 岗位色头像卡片')
else fail('未引入 RoleAvatar 岗位色头像卡片')
if (/:role-key=/.test(tplSrc) && /:agent-name=/.test(tplSrc)) pass('RoleAvatar 绑定 role-key 与 agent-name')
else fail('RoleAvatar 缺少 role-key / agent-name 绑定')
if (/\.duty/.test(tplSrc) || /\.duty/.test(setupSrc)) pass('岗位卡片展示 duty 一句话')
else fail('岗位卡片缺少 duty 展示')
if (/\.name/.test(tplSrc) && /role-grid|role-card/.test(tplSrc)) pass('岗位卡片展示岗位名（卡片容器 role-grid/role-card）')
else fail('岗位卡片缺少岗位名或卡片容器')
if (setupSrc.includes('DEFAULT_ROLE')) pass('默认选中岗位 DEFAULT_ROLE')
else fail('未使用 DEFAULT_ROLE 作默认岗位')
if (setupSrc.includes('AGENT_ROLES')) pass('岗位清单消费 AGENT_ROLES')
else fail('未消费 AGENT_ROLES 岗位清单')

// 第 2 步基础信息
if (setupSrc.includes('validateAgentName')) pass('name 校验复用 validateAgentName（普通块导出）')
else fail('name 校验未复用 validateAgentName')
if (/agentFiles/.test(setupSrc) && /builtinAgents/.test(setupSrc)) pass('重名检测覆盖 agentFiles + builtinAgents')
else fail('重名检测未同时覆盖 agentFiles 与 builtinAgents')
if (/<el-radio/.test(tplSrc)) pass('mode 使用 el-radio 单选')
else fail('mode 未使用 el-radio 单选')
for (const m of ['all', 'primary', 'subagent']) {
  if (new RegExp(`['"]${m}['"]`).test(tplSrc)) pass(`mode 取值含 ${m}`)
  else fail(`mode 缺少取值 ${m}`)
}
if (/<el-select[^>]*allow-create|allow-create[^>]*>/.test(tplSrc) || /allow-create/.test(tplSrc)) pass('model 下拉允许自填（allow-create）')
else fail('model 下拉缺少 allow-create（服务清单外需可手填）')
if (/modelList/.test(setupSrc)) pass('model 数据源复用 store.modelList')
else fail('model 数据源未复用 store.modelList')
if (/frontmatter\.model/.test(setupSrc)) pass('model 默认值取 role.frontmatter.model')
else fail('model 默认值未取 role.frontmatter.model')
if (/watch\(\s*roleKey/.test(setupSrc)) pass('切换岗位重置 mode/model 预填（watch roleKey）')
else fail('缺少切岗位重置预填逻辑（watch roleKey）')

// 第 3 步预览落盘
if (buildAgentMdUsed(setupSrc)) pass('预览产文复用 buildAgentMd')
else fail('预览未复用 buildAgentMd 产文')
if (/type="textarea"|:type="'textarea'"|type='textarea'/.test(tplSrc)) pass('预览正文为可编辑 textarea')
else fail('预览缺少可编辑 textarea')
if (/saveAgentFile\s*\(/.test(setupSrc)) pass('落盘走 store.saveAgentFile（agents.write 写链）')
else fail('落盘未走 store.saveAgentFile')
if (/ElMessage\.error/.test(setupSrc)) pass('落盘失败 ElMessage.error toast')
else fail('落盘失败缺少 ElMessage.error toast')

// 微修复契约：回改预览确认（lastGeneratedMd 比对）+ 落盘名称一致性校验
if (/import\s*\{[^}]*ElMessageBox[^}]*\}\s*from\s*'element-plus'/.test(setupSrc)) pass('ElMessageBox 已从 element-plus 引入')
else fail('未引入 ElMessageBox（回改确认与名称一致性弹窗依赖）')
if (/lastGeneratedMd\.value\s*=\s*regenerated/.test(setupSrc)) pass('回改防护：重建后同步 lastGeneratedMd 上次生成值')
else fail('缺少 lastGeneratedMd 赋值（上次生成值未保存）')
if (/previewMd\.value\s*!==\s*lastGeneratedMd\.value/.test(setupSrc)) pass('回改防护：进入第 3 步前比对 previewMd 与上次生成值')
else fail('缺少 previewMd 与 lastGeneratedMd 的一致性比对')
if (/检测到你手动修改过预览内容/.test(setupSrc)) pass('回改防护：手改后重建走中文确认弹窗')
else fail('手改预览后重建缺少中文确认弹窗')
if (/extractFrontmatterName\s*\(\s*previewMd/.test(setupSrc)) pass('落盘一致性：confirmCreate 用 extractFrontmatterName 提取预览 name')
else fail('confirmCreate 未用 extractFrontmatterName 校验名称一致性')
if (/fmName\s*!==\s*name\.value/.test(setupSrc)) pass('落盘一致性：frontmatter name 与文件名不一致时拦截确认')
else fail('缺少 frontmatter name 与文件名的比对')
if (/是否仍按文件名/.test(setupSrc)) pass('落盘一致性：名称不一致走中文确认（是否仍按文件名落盘）')
else fail('名称不一致缺少中文确认弹窗')
const confirmCount = (setupSrc.match(/ElMessageBox\.confirm/g) || []).length
if (confirmCount >= 2) pass(`ElMessageBox.confirm 两个交互点齐备（回改确认 + 名称一致性，共 ${confirmCount} 处）`)
else fail(`ElMessageBox.confirm 交互点不足：仅 ${confirmCount} 处（需两处）`)

// emit 契约：v-model 显隐 + created 完成信号
const emitsStart = setupSrc.indexOf('defineEmits(')
if (emitsStart === -1) {
  fail('script setup 未找到 defineEmits')
} else {
  const emitsText = setupSrc.slice(emitsStart, emitsStart + 200)
  for (const ev of ['update:modelValue', 'created']) {
    if (new RegExp(`['"]${ev}['"]`).test(emitsText)) pass(`emit '${ev}' 已声明`)
    else fail(`emit '${ev}' 未在 defineEmits 中声明`)
  }
}
if (/<el-drawer/.test(tplSrc)) pass('向导容器为 el-drawer（与编辑抽屉独立）')
else fail('向导未使用 el-drawer 容器')

// ---------- 8. AgentEditor 接入断言 ----------
let editorSrc
try {
  editorSrc = readFileSync(editorTarget, 'utf-8')
} catch {
  fail('AgentEditor.vue 不存在（接入宿主缺失）')
  editorSrc = ''
}
if (editorSrc) {
  if (/AgentWizard/.test(editorSrc)) pass('AgentEditor 已挂载 AgentWizard 组件')
  else fail('AgentEditor 未挂载 AgentWizard')
  const edParse = parse(editorSrc, { filename: 'AgentEditor.vue' })
  const edTpl = edParse.descriptor.template?.content ?? ''
  const edSetup = edParse.descriptor.scriptSetup?.content ?? ''
  const edPlain = edParse.descriptor.script?.content ?? ''
  try {
    compileScript(edParse.descriptor, { id: 'AgentEditor.vue' })
    pass('AgentEditor 接入后 compileScript 仍零错误')
  } catch (e) {
    fail(`AgentEditor 接入后编译失败: ${e.message}`)
  }
  // create 事件打开向导：setup 内有打开动作 + 保留 emit create 契约
  if (/wizardVisible/.test(edSetup) && /emit\(\s*['"]create['"]\s*\)/.test(edSetup)) {
    pass('create 事件打开向导且 emit 契约保留')
  } else {
    fail('create 事件未接入向导打开（wizardVisible）或丢失 emit create 契约')
  }
  // edit 走既有抽屉不变：loadIntoEditor 与 emit edit 保留
  if (/loadIntoEditor\s*\(/.test(edSetup) && /emit\(\s*['"]edit['"]/.test(edSetup)) {
    pass('edit 走既有抽屉不变（loadIntoEditor + emit edit 保留）')
  } else {
    fail('edit 既有抽屉逻辑被破坏')
  }
  // 普通块 mergeAgentView 未被误动（Task 7 产物保真）
  if (/export\s+function\s+mergeAgentView/.test(edPlain)) pass('AgentEditor 普通 script 块 mergeAgentView 保留')
  else fail('AgentEditor 普通 script 块 mergeAgentView 丢失')
  // 既有保存链保真
  if (/saveAgentFile\s*\(/.test(edSetup)) pass('AgentEditor 既有 saveAgentFile 编辑链保留')
  else fail('AgentEditor 既有保存链丢失')
}

console.log(failed ? `\n${failed} 项失败` : '\nAgentWizard 新建向导全部契约断言通过')
process.exit(failed ? 1 : 0)

/** 预览产文是否真实调用 buildAgentMd（setup 内直接调用或经包装函数调用均算） */
function buildAgentMdUsed(setup) {
  return /buildAgentMd\s*\(/.test(setup)
}
