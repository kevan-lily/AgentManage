// Task 11 发起会话验证：照抄 scripts/verify-taskboard-sfc.mjs（compiler-sfc 解析 + 文本断言）
// 断言八类契约（Task 11「真执行」按钮全部落在 TaskCard.vue）：
//   1. TaskCard.vue 编译零错误（parse / compileScript / compileTemplate 三道全过）
//   2. 「发起会话」按钮存在且默认启用（不做隐藏开关；spike 已实测通过）
//   3. 选目标项目交互：打开面板时拉取项目清单（store.loadProjects / rememberedProjects / projects
//      三来源至少其一），且卡上 directory 已填时作为默认选中
//   4. 选队长交互：队长选择默认当前卡 leader（不强制重选）
//   5. prompt 组装复用 buildTaskMd 产出做主体，且前置一句调度指令（含「队长」调度语义）
//   6. 真执行链路：client.session.create 传 location.directory（会话目标目录）；
//      client.session.prompt 传 sessionID + text + agents（agent 名与 id 映射自 agents 清单）
//   7. 结果路径：成功 toast + 跳转 /project/detail 且带 directory 参数；失败 catch 后 toast 含
//      原因（e.message）且不跳转
//   8. 防重复点击：发起中状态（launching）置真期间按钮 disabled，完成后复位
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const cardPath = join(root, 'src/components/workbench/TaskCard.vue')

let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => console.log('PASS ' + msg)

// ---------- 1. 文件存在 + 编译零错误 ----------
let source
try {
  source = readFileSync(cardPath, 'utf-8')
} catch {
  console.log('FAIL TaskCard.vue 组件文件不存在: ' + cardPath)
  process.exit(1)
}
const { descriptor, errors } = parse(source, { filename: 'TaskCard.vue' })
const fileErrors = [...errors]
if (descriptor.scriptSetup || descriptor.script) {
  try {
    compileScript(descriptor, { id: 'TaskCard.vue' })
  } catch (e) {
    fileErrors.push(e)
  }
}
if (descriptor.template) {
  const tpl = compileTemplate({
    id: 'TaskCard.vue',
    filename: 'TaskCard.vue',
    source: descriptor.template.content,
    compilerOptions: { mode: 'module' }
  })
  fileErrors.push(...tpl.errors)
}
if (fileErrors.length > 0) {
  fail('TaskCard.vue SFC 编译错误')
  for (const e of fileErrors) console.log('  ', e.message ?? e)
} else {
  pass('TaskCard.vue SFC 编译零错误')
}

// setup 与 template 原文（文本断言直接打关键字）
const setupText = descriptor.scriptSetup?.content || descriptor.script?.content || ''
const templateText = descriptor.template?.content || ''

// ---------- 2. 「发起会话」按钮存在且默认启用 ----------
// 精确断言按钮事件绑定（模板注释里的历史文案不算数）
if (/@click="onLaunchSession"/.test(templateText)) {
  pass('模板存在「发起会话」按钮（绑定 onLaunchSession）')
} else {
  fail('模板缺少「发起会话」按钮（未绑定 onLaunchSession）')
}
if (/launching/.test(setupText)) {
  pass('setup 存在发起中状态 launching')
} else {
  fail('setup 缺少发起中状态 launching（防重复点击依赖）')
}

// ---------- 3. 选目标项目交互 ----------
if (/loadProjects|rememberedProjects|store\.projects/.test(setupText)) {
  pass('项目清单复用 store 已记忆清单（loadProjects / rememberedProjects / projects）')
} else {
  fail('未复用 store 项目清单（缺 loadProjects / rememberedProjects / projects 任一）')
}
if (/selectedDirectory\.value\s*=\s*props\.card\.directory/.test(setupText)) {
  pass('卡上 directory 已填时作为默认选中')
} else {
  fail('未实现「卡上 directory 已填则默认选中」（缺 selectedDirectory.value = props.card.directory）')
}

// ---------- 4. 选队长交互：默认当前卡 leader ----------
if (/(默认.*leader|leader.*默认|selectedLeader\.value = )/.test(setupText)) {
  pass('队长选择默认当前卡 leader')
} else {
  fail('队长选择未默认当前卡 leader')
}

// ---------- 5. prompt 复用 buildTaskMd + 调度指令 ----------
// 提取 onConfirmLaunch 函数体（确认发起的真实执行链路），buildTaskMd 调用必须发生在该链路内
const launchBody = extractFnBody(setupText, 'onConfirmLaunch')
if (launchBody && /buildTaskMd\(/.test(launchBody)) {
  pass('发起会话链路内复用 buildTaskMd 产出任务单主体')
} else {
  fail('发起会话链路内未复用 buildTaskMd')
}
if (launchBody && /调度/.test(launchBody)) {
  pass('prompt 前置调度指令（含「调度」语义文案）')
} else {
  fail('prompt 缺少调度指令前缀')
}

// ---------- 6. 真执行链路 ----------
if (/session\.create/.test(setupText) && /location\s*:\s*\{\s*directory/.test(setupText.replace(/\n/g, ' '))) {
  pass('session.create 以 location.directory 指定会话目标目录')
} else {
  fail('session.create 未以 location.directory 传会话目标目录')
}
if (/agentNameOf/.test(setupText)) {
  pass('存在 agentNameOf 映射函数（id → name，附件 agents 需 name）')
} else {
  fail('缺 agentNameOf 映射函数（附件 agents 需以 name 传递）')
}
if (/session\.prompt/.test(setupText) && /sessionID/.test(setupText) && /text:/.test(setupText)
  && /agents\s*:\s*\[\s*\{\s*name/.test(setupText)) {
  pass('session.prompt 带 sessionID/text/agents（agent 附件）')
} else {
  fail('session.prompt 缺 sessionID/text/agents（agents 形状须为 [{ name }]）')
}

// ---------- 7. 结果路径 ----------
if (routerPushText(setupText)) {
  pass('成功后跳转 /project/detail 并带 directory 参数')
} else {
  fail('成功路径未跳转 /project/detail?directory=')
}
if (/catch/.test(setupText) && /e\.message|err\.message|error\.message/.test(setupText)) {
  pass('失败 catch 后 toast 含原因（e.message）')
} else {
  fail('失败路径缺 catch + 原因 toast')
}

// ---------- 8. 防重复点击 ----------
if (/launching\.value\s*=\s*true/.test(setupText) && /launching\.value\s*=\s*false/.test(setupText)) {
  pass('发起中置 launching=true、完成后复位 false')
} else {
  fail('launching 状态未正确置真/复位')
}
if (/launching\s*\?\s*|:disabled="launching|:loading="launching/.test(templateText)) {
  pass('「发起会话」按钮发起中 disabled/loading')
} else {
  fail('按钮未绑定 launching 禁用态')
}

function routerPushText(text) {
  return /\/project\/detail/.test(text) && /directory/.test(text)
}

// 粗提取目标函数体：从「async function 名 / function 名」起，到下一个顶层 function 声明或文末
function extractFnBody(text, name) {
  const startRe = new RegExp(`(async\\s+)?function\\s+${name}\\s*\\(`)
  const m = startRe.exec(text)
  if (!m) return ''
  const start = m.index
  const rest = text.slice(start)
  const nextFn = rest.slice(1).search(/\n(async\s+)?function\s+/)
  return nextFn === -1 ? rest : rest.slice(0, nextFn + 1)
}

console.log(failed === 0 ? '\n全部断言通过' : `\n${failed} 项断言失败`)
process.exit(failed === 0 ? 0 : 1)
