// Task 11 发起会话验证：照抄 scripts/verify-taskboard-sfc.mjs（compiler-sfc 解析 + 文本断言）
// 断言八类契约（2026-12-16 三轮返工：面板随完整编辑表单从 TaskCard.vue 迁入 TaskCardEditor.vue，
// 断言宿主改为两文件拼接，摘要卡只保留 drop 入队与 open 事件）：
//   1. TaskCard.vue / TaskCardEditor.vue 编译零错误（parse / compileScript / compileTemplate 三道全过）
//   2. 「发起会话」按钮存在且默认启用（不做隐藏开关；spike 已实测通过）
//   3. 选目标项目交互：打开面板时拉取项目清单（store.loadProjects / rememberedProjects / projects
//      三来源至少其一），且卡上 directory 已填时作为默认选中
//   4. 选队长交互：队长选择默认当前卡 leader（不强制重选）
//   5. prompt 组装复用 buildTaskMd 产出做主体，且前置一句调度指令（含「队长」调度语义）；
//      Task 4 起组装抽入 promptText computed（面板「任务单预览」折叠块与发起提交共用同一份产出），
//      断言改为检查 promptText computed 块内的 buildTaskMd 调用与调度指令、发起链路提交 promptText.value
//   6. 真执行链路：client.session.create 传 location.directory（会话目标目录）；
//      client.session.prompt 传 sessionID + text + agents（agent 名与 id 映射自 agents 清单）
//   7. 结果路径（Task 4 起）：成功后不再跳 /project/detail（跳转已删），改为 toast + 会话记录落卡
//      （sessions 合并既有 props.card.sessions 全量列表、leaderName 记面板选定队长）+ 打开会话抽屉
//      （conversationSession 占位，Task 5 换真组件）；失败 catch 后 toast 含原因（e.message）
//   8. 防重复点击：发起中状态（launching）置真期间按钮 disabled，完成后复位
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const cardPath = join(root, 'src/components/workbench/TaskCard.vue')
const editorCardPath = join(root, 'src/components/workbench/TaskCardEditor.vue')

let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => console.log('PASS ' + msg)

// ---------- 1. 文件存在 + 编译零错误 ----------
// 2026-12-16 三轮返工：发起会话面板随完整编辑表单从 TaskCard 迁入 TaskCardEditor（摘要卡 + 抽屉拆分），
// 断言宿主改为两文件拼接（面板逻辑在编辑器，摘要卡只保留 drop 入队与 open 事件）
function compileOne(path, label) {
  let source
  try {
    source = readFileSync(path, 'utf-8')
  } catch {
    console.log('FAIL ' + label + ' 组件文件不存在: ' + path)
    process.exit(1)
  }
  const { descriptor, errors } = parse(source, { filename: label })
  const fileErrors = [...errors]
  if (descriptor.scriptSetup || descriptor.script) {
    try {
      compileScript(descriptor, { id: label })
    } catch (e) {
      fileErrors.push(e)
    }
  }
  if (descriptor.template) {
    const tpl = compileTemplate({
      id: label,
      filename: label,
      source: descriptor.template.content,
      compilerOptions: { mode: 'module' }
    })
    fileErrors.push(...tpl.errors)
  }
  if (fileErrors.length > 0) {
    fail(label + ' SFC 编译错误')
    for (const e of fileErrors) console.log('  ', e.message ?? e)
  } else {
    pass(label + ' SFC 编译零错误')
  }
  return descriptor
}

const cardDescriptor = compileOne(cardPath, 'TaskCard.vue')
const editorDescriptor = compileOne(editorCardPath, 'TaskCardEditor.vue')

// setup 与 template 原文（文本断言直接打关键字；两文件拼接，面板断言在编辑器段命中）
const setupText = [cardDescriptor, editorDescriptor]
  .map((d) => d.scriptSetup?.content || d.script?.content || '')
  .join('\n')
const templateText = [cardDescriptor, editorDescriptor]
  .map((d) => d.template?.content || '')
  .join('\n')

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

// ---------- 4. 选队长交互：会话入口锁首席技术官（2026-12-17 用户拍板，不再可选） ----------
if (/LAUNCH_LEADER\s*=\s*'lizhengkai_skill'/.test(setupText)) {
  pass('队长锁首席技术官：常量 LAUNCH_LEADER = lizhengkai_skill')
} else {
  fail('缺常量 LAUNCH_LEADER = lizhengkai_skill（发起会话必须锁首席技术官）')
}
if (!/leaderOptions/.test(setupText + templateText) && !/selectedLeader/.test(setupText + templateText)) {
  pass('已删除队长下拉选项（leaderOptions / selectedLeader 不再存在）')
} else {
  fail('仍残留队长下拉（leaderOptions / selectedLeader 必须删除）')
}
const launchSessionBody = extractFnBody(setupText, 'onLaunchSession')
if (launchSessionBody && !/请先设置队长/.test(launchSessionBody)) {
  pass('onLaunchSession 无「请先设置队长」拦截（不再依赖任务卡草稿队长）')
} else {
  fail('onLaunchSession 仍拦截「请先设置队长」')
}
if (templateText.includes('会话指令统一由首席技术官发起') && /agentNameOf\(LAUNCH_LEADER\)/.test(templateText)) {
  pass('发起面板「队长」字段只读展示首席技术官 + 说明文案')
} else {
  fail('发起面板「队长」字段缺只读展示（未显示首席技术官/说明文案）')
}

// ---------- 5. prompt 复用 buildTaskMd + 调度指令（Task 4 起组装抽入 promptText computed） ----------
// 提取 onConfirmLaunch 函数体（确认发起的真实执行链路）与 promptText computed 定义块
const launchBody = extractFnBody(setupText, 'onConfirmLaunch')
const promptIdx = setupText.indexOf('const promptText = computed(')
const launchIdx = setupText.indexOf('async function onConfirmLaunch')
const promptBlock = promptIdx !== -1 && launchIdx > promptIdx ? setupText.slice(promptIdx, launchIdx) : ''
if (promptBlock && promptBlock.includes('buildTaskMd(')) {
  pass('promptText computed 内复用 buildTaskMd 产出任务单主体（预览与提交共用）')
} else {
  fail('promptText computed 未复用 buildTaskMd（任务单主体必须走既有产出）')
}
if (promptBlock && /leader:\s*LAUNCH_LEADER/.test(promptBlock)) {
  pass('promptText 的 taskMd leader 恒为 LAUNCH_LEADER')
} else {
  fail('promptText 的 taskMd leader 必须恒为 LAUNCH_LEADER')
}
if (promptBlock && /调度/.test(promptBlock)) {
  pass('prompt 前置调度指令（含「调度」语义文案）')
} else {
  fail('prompt 缺少调度指令前缀')
}
if (launchBody && /promptText\.value/.test(launchBody)) {
  pass('发起链路提交 promptText.value（与面板预览同一份产出，实时反映草稿）')
} else {
  fail('发起链路未提交 promptText.value（预览与提交必须是同一份组装产出）')
}

// ---------- 6. 真执行链路 ----------
if (/session\.create/.test(setupText) && /location\s*:\s*\{\s*directory/.test(setupText.replace(/\n/g, ' '))) {
  pass('session.create 以 location.directory 指定会话目标目录')
} else {
  fail('session.create 未以 location.directory 传会话目标目录')
}
if (/agentNameOf/.test(setupText)) {
  pass('存在 agentNameOf 映射函数（id → 展示名，仅用于显示）')
} else {
  fail('缺 agentNameOf 映射函数（摘要行与抽屉头部显示需要）')
}
// 2026-12-16 修复：执行者必须在 session.create 时用 agent 指定（Agent.ID）。
// 只往 prompt 传 agents 不行——那是「agent 附件」语义，实测会话 agent 落成 null，
// 服务端用默认 build 跑，任务卡配置的队长被架空。
if (/session\.create/.test(setupText) && /agent\s*:\s*LAUNCH_LEADER/.test(setupText)) {
  pass('session.create 传 agent: LAUNCH_LEADER（执行者恒为首席技术官）')
} else {
  fail('session.create 未传 agent: LAUNCH_LEADER（执行者必须锁首席技术官）')
}
if (/session\.prompt/.test(setupText) && /sessionID/.test(setupText) && /text:/.test(setupText)
  && !/agents\s*:\s*\[\s*\{\s*name/.test(setupText)) {
  pass('session.prompt 带 sessionID/text 且不传 agents（执行者已由 create 决定）')
} else {
  fail('session.prompt 形状不对：应为 sessionID + text，不再传 agents 附件')
}
if (/:leader-agent-id="conversationSession\.leaderName"/.test(templateText)) {
  pass('抽屉另传 leader-agent-id（switchAgent 要用 id，display 用 name）')
} else {
  fail('抽屉缺 :leader-agent-id 绑定（只有展示名会导致切换执行者失败）')
}

// ---------- 7. 结果路径（Task 4 起：成功不跳项目页，改 toast + 会话记录落卡 + 会话抽屉） ----------
if (routerPushText(setupText)) {
  fail('发起成功仍跳 /project/detail（Task 4 已删除跳转，改 toast + 会话抽屉）')
} else {
  pass('发起成功不再跳项目页（Task 4 契约：无 /project/detail 跳转）')
}
if (/props\.card\.sessions/.test(setupText) && /leaderName:\s*LAUNCH_LEADER/.test(setupText)) {
  pass('发起成功会话记录落卡（sessions 合并既有列表全量，leaderName 恒记 LAUNCH_LEADER）')
} else {
  fail('发起成功缺会话记录落卡（须合并 props.card.sessions 全量列表，leaderName 取 LAUNCH_LEADER）')
}
if (/conversationSession/.test(setupText)) {
  pass('发起成功打开会话抽屉（conversationSession 占位，Task 5 换真组件）')
} else {
  fail('发起成功缺会话抽屉打开（conversationSession）')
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

// 跳转封堵断言：正则组合判断（router.push / router.replace 任一 + 指向 /project/detail），
// 防 router.replace 或单参写法 router.push('/project/detail') 绕过旧的精确串匹配
function routerPushText(text) {
  return /router\.(push|replace)/.test(text) && /\/project\/detail/.test(text)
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
