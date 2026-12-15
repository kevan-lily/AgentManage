// TaskBoard 拖拽任务栏验证：照抄 scripts/verify-agentboard-sfc.mjs（compiler-sfc 解析 + 临时 mjs 动态导入纯函数）
// 断言八类契约：
//   1. TaskBoard.vue / TaskCard.vue 两组件文件存在 + parse / compileScript / compileTemplate 零错误（两个 compileScript 都过）
//   2. TaskCard 普通 <script> 块导出 addMember / buildTaskMd 纯函数，行为断言：
//      addMember 新增成功（新数组含 name、error 空串）、重复返回 error 非空且 members 不变（引用级）；
//      buildTaskMd 无队长抛「请先设置队长」、产出含「队长」「队员」「任务描述」「执行建议」四段、
//      段间以空行分隔（照设计文档 5.4 模板）、
//      队员职责行数等于队员数、未设岗队员用通用文案、设岗队员输出岗位 duty、最高管理员括号注明
//   3. 纯函数依赖纪律：普通块 import 仅限 agentRoles.js 与 AvatarIcon.vue（白名单）；
//      crownVisible 保持单一事实源（验证端从 AvatarIcon.vue 提取注入，不在 TaskCard 复制实现）
//   4. 拖拽链路：TaskCard 槽位区 @dragover.prevent 高亮 + @drop 读 dataTransfer.getData('text/agent-name')；
//      上游 AgentEditor 卡片 draggable="true" + dragstart setData('text/agent-name')——两端 dataTransfer 类型一致
//   5. 导出任务单：模板含「导出任务单」按钮，setup 走 Blob 下载 + navigator.clipboard 双通道，
//      无队长拦截（leader 为空时先报「请先设置队长」，不调 buildTaskMd 不产文件）
//   6. 队长转移：点击队员行换 leader 且校验目标仍在 members 内；首位入队者默认队长
//   7. 持久化链路：TaskBoard setup 调 store.loadTaskboard / saveTaskboard / removeTaskboard 且挂载即拉取；
//      TaskCard 删除走 ElMessageBox.confirm 二次确认；TaskBoard 删除失败 catch 后 toast 含原因（remove 非幂等）
//   8. 空态与新建：TaskBoard 模板含空态文案「拖一个 agent 开始组队」与「新建任务卡」按钮，新卡默认标题「新任务」；
//      占位卡 key 用稳定本地 uid（unsaved-${card.uid}），不得依赖列表索引（unsaved-${idx}）——
//      列表长度变化时索引后移会使 key 变更、组件销毁重建、未保存草稿丢失
//   9. 发起会话面板（Task 4）：setup 调 gitBranches 读分支且模板含分支信息区；发起成功不再 router.push
//      跳项目页（改 toast + 会话抽屉占位；Task 5 起跳转封堵断言放宽为 router.push/replace 与
//      /project/detail 的正则组合，防 router.replace 或单参写法绕过精确匹配）；sessions 落卡合并既有
//      props.card.sessions 全量列表且 leaderName 取面板选定队长；分支读取失败降级灰字「分支信息不可用」
//      不阻塞发起；面板含任务单预览折叠（el-collapse）与队员阵容只读区
//  10. 会话记录行 + 会话抽屉（Task 5）：模板 v-for card.sessions 渲染会话行（点击 openConversation 开抽屉）、
//      真组件 SessionConversationDrawer 挂载且绑定 sessionID/sessionTitle/directory/leaderName 四 props
import { readFileSync, writeFileSync, rmSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { AGENT_ROLES } from '../src/constants/agentRoles.js'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')
const boardPath = join(root, 'src/components/workbench/TaskBoard.vue')
const cardPath = join(root, 'src/components/workbench/TaskCard.vue')
const editorPath = join(root, 'src/components/config/AgentEditor.vue')
const rolesPath = join(root, 'src/constants/agentRoles.js')
const avatarPath = join(root, 'src/components/workbench/AvatarIcon.vue')

let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => console.log('PASS ' + msg)

// ---------- 1. 两组件文件存在 + 编译零错误 ----------
function compileCheck(path, label) {
  let source
  try {
    source = readFileSync(path, 'utf-8')
  } catch {
    fail(`${label} 组件文件不存在: ${path}`)
    return null
  }
  pass(`${label} 组件文件存在`)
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
    fail(`${label} SFC 编译错误`)
    for (const e of fileErrors) console.log('  ', e.message ?? e)
  } else {
    pass(`${label} parse + compileScript + compileTemplate 零错误`)
  }
  return { source, descriptor }
}

const board = compileCheck(boardPath, 'TaskBoard.vue')
const card = compileCheck(cardPath, 'TaskCard.vue')
if (!board || !card) {
  console.log(`\n${failed + 1} 项失败（组件缺失，先实现再验证）`)
  process.exit(1)
}

// ---------- 2. 纯函数行为：addMember / buildTaskMd ----------
const plainScript = card.descriptor.script?.content ?? ''
if (!plainScript) {
  fail('TaskCard 缺少普通 <script> 块（addMember / buildTaskMd 必须从非 setup 块导出，供校验脚本直接 import）')
}

// 纪律 3：普通块 import 白名单（agentRoles.js + AvatarIcon.vue），出现其他 import 即 FAIL
const importLines = plainScript.split('\n').filter((l) => /^\s*import\s/.test(l))
const whitelist = [
  /^\s*import\s+\{\s*matchRole\s*\}\s+from\s+'(\.\.\/)+constants\/agentRoles\.js'\s*$/,
  /^\s*import\s+\{\s*crownVisible\s*\}\s+from\s+'\.\/AvatarIcon\.vue'\s*$/
]
if (importLines.length === 0) {
  fail('普通块未复用 agentRoles.js / AvatarIcon.vue（matchRole 与 crownVisible 必须引用既有导出，不许复制实现）')
} else {
  const bad = importLines.filter((l) => !whitelist.some((re) => re.test(l)))
  if (bad.length > 0) {
    fail('普通块出现白名单外 import（纯函数依赖纪律）：' + bad.join(' | '))
  } else {
    pass('普通块 import 白名单合规（仅 agentRoles.js 与 AvatarIcon.vue）')
  }
  if (!/matchRole/.test(importLines.join('\n'))) fail('普通块未复用 matchRole（队员岗位识别必须走既有导出）')
  if (!/crownVisible/.test(importLines.join('\n'))) fail('普通块未复用 crownVisible（最高管理员判定必须走既有导出）')
}
// 纯函数纪律：普通块不碰 DOM / 网络 / 定时器
if (/[^\w.](document|window|fetch|setTimeout|setInterval)\b/.test(plainScript.replace(/\/\/[^\n]*/g, ''))) {
  fail('普通块含 DOM / 网络 / 定时器访问（纯函数必须零副作用）')
} else {
  pass('普通块纯函数纪律：无 DOM / 网络 / 定时器访问')
}

// 动态导入：剥掉组件内相对 import（临时文件解析不到），换成指向真实 agentRoles.js 的 file:// URL，
// 并注入 AvatarIcon.vue 普通 script 块的 crownVisible 源码（保持单一事实源，行为断言不失真）
let mod = null
if (plainScript) {
  const body = plainScript.replace(/^\s*import[^\n]*\n/gm, '')
  const avatarPlain = (parse(readFileSync(avatarPath, 'utf-8'), { filename: 'AvatarIcon.vue' }).descriptor.script?.content ?? '').trim()
  if (!/export\s+function\s+crownVisible/.test(avatarPlain)) {
    fail('AvatarIcon.vue 普通 script 块未找到 crownVisible 导出（注入源失效）')
  }
  const patched = [
    `import { matchRole } from '${pathToFileURL(rolesPath).href}'`,
    avatarPlain,
    body
  ].join('\n')
  const tmpFile = join(tmpdir(), `verify-taskboard-${Date.now()}.mjs`)
  try {
    writeFileSync(tmpFile, patched)
    mod = await import(pathToFileURL(tmpFile).href)
  } catch (e) {
    fail(`纯函数动态导入失败: ${e.message}`)
  } finally {
    rmSync(tmpFile, { force: true })
  }
}

if (mod) {
  // --- addMember ---
  const add = mod.addMember
  if (typeof add !== 'function') {
    fail('addMember 不是函数（未从普通块导出）')
  } else {
    const r1 = add([], 'alpha')
    if (Array.isArray(r1.members) && r1.members.length === 1 && r1.members[0] === 'alpha' && r1.error === '') {
      pass('addMember 新增成功：新数组含 name、error 为空串')
    } else {
      fail(`addMember 新增失败：${JSON.stringify(r1)}`)
    }
    const keep = ['a', 'b']
    const r2 = add(keep, 'a')
    if (typeof r2.error === 'string' && r2.error.length > 0 && r2.members === keep && r2.members.length === 2) {
      pass('addMember 重复入队：error 非空且 members 原样返回（引用不变）')
    } else {
      fail(`addMember 重复拦截失败：${JSON.stringify(r2)}`)
    }
    const r3 = add(['a', 'b'], 'c')
    if (r3.members.join(',') === 'a,b,c' && r3.error === '') {
      pass('addMember 顺序：尾部追加保持既有顺序')
    } else {
      fail(`addMember 顺序错误：${JSON.stringify(r3.members)}`)
    }
  }

  // --- buildTaskMd ---
  const build = mod.buildTaskMd
  if (typeof build !== 'function') {
    fail('buildTaskMd 不是函数（未从普通块导出）')
  } else {
    // 无队长抛错
    let threw = null
    try {
      build({ title: 't', leader: '', members: ['a'] })
    } catch (e) {
      threw = e
    }
    if (threw && threw.message.includes('请先设置队长')) {
      pass('buildTaskMd 无队长抛 Error 且含「请先设置队长」')
    } else {
      fail(`buildTaskMd 无队长应抛「请先设置队长」，实际：${threw ? threw.message : '未抛错'}`)
    }

    const frontendDuty = AGENT_ROLES.find((r) => r.key === 'frontend')?.duty ?? ''
    const cardData = {
      id: 't1',
      title: '登录页重构',
      description: '把登录页拆成组件并对接接口',
      leader: 'lizhengkai_skill',
      members: ['lizhengkai_skill', 'front-dev', 'plain-dev'],
      createdAt: '2026-12-15T10:00:00.000Z',
      agentDescriptions: {
        lizhengkai_skill: '项目经理：最高管理员',
        'front-dev': '前端工程师：负责页面与交互',
        'plain-dev': '随便写的描述不含岗位词'
      }
    }
    const md = build(cardData)
    for (const seg of ['队长', '队员', '任务描述', '执行建议']) {
      if (md.includes(seg)) pass(`buildTaskMd 产出含「${seg}」段`)
      else fail(`buildTaskMd 缺少「${seg}」段`)
    }
    if (md.includes('# 任务单：登录页重构')) pass('buildTaskMd 产出标题行（# 任务单：{标题}）')
    else fail('buildTaskMd 缺少标题行')
    if (md.includes('- 创建时间：') && md.includes('2026')) pass('buildTaskMd 产出创建时间行且解析 createdAt')
    else fail('buildTaskMd 创建时间行缺失或未解析 createdAt')
    if (md.includes('- 队长：lizhengkai_skill（最高管理员）')) pass('buildTaskMd 最高管理员括号注明（crownVisible 注入生效）')
    else fail('buildTaskMd 队长行缺「（最高管理员）」注明')
    if (md.includes('- 队员：lizhengkai_skill、front-dev、plain-dev')) pass('buildTaskMd 队员行列出全部队员')
    else fail('buildTaskMd 队员行缺失或不全')
    if (md.includes('把登录页拆成组件并对接接口')) pass('buildTaskMd 任务描述段含描述原文')
    else fail('buildTaskMd 任务描述段缺描述原文')

    // 段间空行：照设计文档 5.4 任务单模板，段落之间以空行分隔
    const mdLines = md.split('\n')
    const segBlankBefore = (seg) => mdLines.indexOf(seg) > 0 && mdLines[mdLines.indexOf(seg) - 1] === ''
    if (mdLines[0].startsWith('# 任务单：') && mdLines[1] === '') pass('buildTaskMd 标题行后跟空行（段间空行分隔）')
    else fail('buildTaskMd 标题行后缺空行（须照 5.4 模板段间空行分隔）')
    if (segBlankBefore('## 任务描述') && segBlankBefore('## 执行建议')) {
      pass('buildTaskMd 「## 任务描述」「## 执行建议」段标题前有空行（四段结构逐段对齐）')
    } else {
      fail('buildTaskMd 段标题前缺空行（须照 5.4 模板段间空行分隔）')
    }
    const descLineIdx = mdLines.indexOf('## 任务描述')
    if (descLineIdx !== -1 && mdLines[descLineIdx + 1] === '' && mdLines[descLineIdx + 2] === '把登录页拆成组件并对接接口') {
      pass('buildTaskMd 「## 任务描述」空行后跟描述原文')
    } else {
      fail('buildTaskMd 任务描述段缺「空行 + 描述原文」结构')
    }

    // 队员职责行数 = 队员数（「## 执行建议」之后、排除固定首行的逐人职责行）
    const advIdx = md.indexOf('## 执行建议')
    const dutyLines = advIdx === -1
      ? []
      : md.slice(advIdx).split('\n').filter((l) => /^- /.test(l) && !l.startsWith('- 队长负责拆解与调度'))
    if (dutyLines.length === cardData.members.length) {
      pass(`buildTaskMd 队员职责行数等于队员数（${dutyLines.length} = ${cardData.members.length}）`)
    } else {
      fail(`buildTaskMd 职责行数 ${dutyLines.length} ≠ 队员数 ${cardData.members.length}`)
    }
    if (dutyLines.some((l) => l.includes(frontendDuty))) pass('buildTaskMd 设岗队员输出岗位 duty（AGENT_ROLES 既有文案）')
    else fail(`buildTaskMd 未输出前端工程师 duty（${frontendDuty}）`)
    if (dutyLines.some((l) => l.includes('按任务描述协助队长完成分配工作'))) pass('buildTaskMd 未设岗队员输出通用职责文案')
    else fail('buildTaskMd 未设岗队员缺通用文案「按任务描述协助队长完成分配工作」')

    // agentDescriptions 缺省时全部按未设岗兜底，行数仍等于队员数
    const md2 = build({ ...cardData, agentDescriptions: undefined })
    const adv2 = md2.indexOf('## 执行建议')
    const duty2 = md2.slice(adv2).split('\n').filter((l) => /^- /.test(l) && !l.startsWith('- 队长负责拆解与调度'))
    if (duty2.length === cardData.members.length && duty2.every((l) => l.includes('按任务描述协助队长完成分配工作'))) {
      pass('buildTaskMd 缺 agentDescriptions 时全部走通用文案且行数不变')
    } else {
      fail('buildTaskMd 缺 agentDescriptions 时兜底失败')
    }
  }
}

// ---------- 4. 拖拽链路：槽位区 dragover/drop + 两端 dataTransfer 类型一致 ----------
const cardTpl = card.descriptor.template?.content ?? ''
const cardSetup = card.descriptor.scriptSetup?.content ?? ''
if (/@dragover\.prevent/.test(cardTpl)) pass('TaskCard 槽位区含 @dragover.prevent（阻止默认以允许 drop）')
else fail('TaskCard 槽位区缺 @dragover.prevent')
if (/@drop=|@drop\b/.test(cardTpl)) pass('TaskCard 槽位区含 @drop 事件')
else fail('TaskCard 槽位区缺 @drop 事件')
if (/is-dragover|dragging|drag-over/.test(cardTpl + cardSetup)) pass('TaskCard 槽位区含拖拽高亮样式切换（虚线框/变色）')
else fail('TaskCard 槽位区缺拖拽高亮态')
if (/getData\(\s*['"]text\/agent-name['"]\s*\)/.test(cardSetup)) pass("TaskCard drop 读 dataTransfer.getData('text/agent-name')")
else fail("TaskCard drop 未读 dataTransfer('text/agent-name')")

const editorSource = readFileSync(editorPath, 'utf-8')
const editorDescriptor = parse(editorSource, { filename: 'AgentEditor.vue' }).descriptor
const editorTpl = editorDescriptor.template?.content ?? ''
const editorSetup = editorDescriptor.scriptSetup?.content ?? ''
if (/draggable="true"/.test(editorTpl)) pass('AgentEditor 工位卡 draggable="true"（可拖出）')
else fail('AgentEditor 工位卡缺 draggable="true"')
if (/@dragstart=/.test(editorTpl)) pass('AgentEditor 工位卡含 @dragstart 处理')
else fail('AgentEditor 工位卡缺 @dragstart 处理')
if (/setData\(\s*['"]text\/agent-name['"]\s*,/.test(editorSetup)) pass("AgentEditor dragstart setData('text/agent-name', name)")
else fail("AgentEditor dragstart 未 setData('text/agent-name')")
if (/effectAllowed\s*=\s*['"]copy['"]/.test(editorSetup)) pass("AgentEditor dragstart effectAllowed='copy'（复制语义不移动原卡）")
else fail("AgentEditor dragstart 缺 effectAllowed='copy'")

// ---------- 5. 导出任务单：按钮 + 双通道 + 无队长拦截 ----------
if (cardTpl.includes('导出任务单')) pass('TaskCard 模板含「导出任务单」按钮')
else fail('TaskCard 模板缺「导出任务单」按钮')
if (/buildTaskMd\s*\(/.test(cardSetup)) pass('TaskCard 导出走 buildTaskMd 产出')
else fail('TaskCard 导出未调 buildTaskMd')
if (/new Blob\(/.test(cardSetup)) pass('TaskCard 导出通道一：Blob 下载 .md')
else fail('TaskCard 导出缺 Blob 下载')
if (/navigator\.clipboard\.writeText/.test(cardSetup)) pass('TaskCard 导出通道二：navigator.clipboard 复制')
else fail('TaskCard 导出缺剪贴板复制')
// 无队长拦截：leader 判定先于 buildTaskMd 调用（源码顺序）
const leaderIdx = cardSetup.indexOf('请先设置队长')
const buildIdx = cardSetup.indexOf('buildTaskMd(')
if (leaderIdx !== -1 && buildIdx !== -1 && leaderIdx < buildIdx) {
  pass('无队长拦截：leader 校验先于 buildTaskMd 调用（不产文件直接报错）')
} else {
  fail('无队长拦截缺失或顺序错误（leader 校验必须在 buildTaskMd 之前）')
}

// ---------- 6. 队长转移：仍在 members 内 + 首位入队默认队长 ----------
if (/members\.includes\(/.test(cardSetup)) pass('队长转移校验目标仍在 members 内')
else fail('队长转移缺 members.includes 校验（leader 换位必须仍在队伍内）')
if (/card\.leader\s*\|\|\s*name|leader\s*\|\|\s*name/.test(cardSetup)) pass('首位入队者默认队长（leader 为空时取新队员）')
else fail('入队缺「首位默认队长」逻辑')

// ---------- 7. 持久化链路：store 三方法 + 二次确认 + 非幂等失败提示 ----------
const boardSetup = board.descriptor.scriptSetup?.content ?? ''
const boardTpl = board.descriptor.template?.content ?? ''
for (const fn of ['loadTaskboard', 'saveTaskboard', 'removeTaskboard']) {
  if (new RegExp(`\\.${fn}\\s*\\(`).test(boardSetup)) pass(`TaskBoard 调用 store.${fn}`)
  else fail(`TaskBoard 未调用 store.${fn}`)
}
if (/onMounted/.test(boardSetup)) pass('TaskBoard 挂载即拉取任务卡（loadTaskboard）')
else fail('TaskBoard 缺挂载加载')
if (/ElMessageBox\.confirm/.test(cardSetup)) pass('删除二次确认（TaskCard 内 ElMessageBox.confirm）')
else fail('删除缺二次确认')
if (/catch/.test(boardSetup) && /删除失败/.test(boardSetup)) pass('remove 非幂等：删除失败 catch 后 toast 含原因')
else fail('删除失败缺 catch 提示（remove 对不存在 id 抛错，必须按失败处理）')
if (/TaskCard\b/.test(boardSetup) && /import\s+TaskCard\s+from\s+'\.\/TaskCard\.vue'/.test(boardSetup)) {
  pass('TaskBoard 容器挂载 TaskCard 单卡组件（职责分离）')
} else {
  fail('TaskBoard 未引用 TaskCard 组件')
}

// ---------- 8. 空态与新建 ----------
if (boardTpl.includes('拖一个 agent 开始组队')) pass('空态文案「拖一个 agent 开始组队」')
else fail('TaskBoard 缺空态文案「拖一个 agent 开始组队」')
if (boardTpl.includes('新建任务卡')) pass('模板含「新建任务卡」按钮')
else fail('TaskBoard 缺「新建任务卡」按钮')
if (boardSetup.includes("'新任务'") || boardSetup.includes('"新任务"')) pass('新建空卡默认标题「新任务」')
else fail('新建卡缺默认标题「新任务」')
if (/保存时|title.*非空|请输入任务标题/.test(cardSetup)) pass('保存校验 title 非空')
else fail('保存缺 title 非空校验')

// 占位卡 key 稳定 uid：key 用 unsaved-${card.uid}（onCreate 生成递增本地 uid），
// 不得用列表索引 unsaved-${idx}——store.taskCards 长度变化时索引后移、key 变更导致组件销毁重建草稿丢失
if (/unsaved-\$\{card\.uid\}/.test(boardTpl)) pass('占位卡 key 用稳定本地 uid（unsaved-${card.uid}）')
else fail('占位卡 key 未用本地 uid（unsaved-${card.uid}），列表长度变化会丢占位卡草稿')
if (/unsaved-\$\{idx\}/.test(boardTpl)) fail('占位卡 key 仍用列表索引 unsaved-${idx}（重拉后索引后移丢草稿）')
else pass('占位卡 key 不再依赖列表索引（无 unsaved-${idx} 模式）')
if (/\+\+\s*unsavedUidSeq|unsavedUidSeq\s*\+\+/.test(boardSetup)) pass('onCreate 生成本地递增 uid（uidSeq 自增）')
else fail('onCreate 缺本地递增 uid 生成（uidSeq）')

// ---------- 9. 发起会话面板（Task 4）：分支只读展示 + 发起成功落卡会话记录 ----------
// 9.1 分支信息：setup 调 gitBranches（amui RPC 封装），模板含分支信息区文案
if (/gitBranches\s*\(/.test(cardSetup) && cardTpl.includes('分支')) {
  pass('发起面板分支信息：setup 调 gitBranches + 模板含分支信息区')
} else {
  fail('发起面板缺分支信息（setup 需调 gitBranches，模板需有分支信息区）')
}
// 9.2 发起成功不再跳项目页：router.push / router.replace 指向 /project/detail 移除，改 toast + 会话抽屉
//     （正则组合判断，防 router.replace 或单参写法 router.push('/project/detail') 绕过旧的精确串匹配）
const navJump = /router\.(push|replace)/
if ((navJump.test(cardSetup) && /project\/detail/.test(cardSetup)) || (navJump.test(cardTpl) && /project\/detail/.test(cardTpl))) {
  fail('发起成功仍含跳项目页（router.push/replace /project/detail 必须移除，改 toast + 打开会话抽屉）')
} else {
  pass('发起成功不再跳项目页（无 router.push/replace /project/detail 跳转）')
}
// 9.3 sessions 落卡：合并既有 props.card.sessions 全量列表 + 新记录（只传新一条会清掉既有记录），
// leaderName 取发起面板选定的队长（selectedLeader），不是卡片当前 leader
if (/\.\.\.\(props\.card\.sessions\s*\|\|\s*\[\]\)/.test(cardSetup) && /leaderName:\s*selectedLeader\.value/.test(cardSetup)) {
  pass('发起落卡 sessions：合并既有 props.card.sessions + 新记录，leaderName 用面板选定队长')
} else {
  fail('发起落卡 sessions 缺失或不安全（必须展开合并 props.card.sessions 全量列表，leaderName 取 selectedLeader）')
}
// 9.4 分支信息降级文案：非 git 仓库 / git 不可用时灰字提示，不阻塞发起
if (cardTpl.includes('分支信息不可用')) pass('分支信息降级文案「分支信息不可用」存在（失败不阻塞发起）')
else fail('分支信息缺降级文案「分支信息不可用（非 git 仓库或 git 不可用）」')
// 9.5 任务单预览折叠（el-collapse）与队员阵容只读区
if (/el-collapse/.test(cardTpl) && cardTpl.includes('队员阵容')) pass('发起面板含任务单预览折叠（el-collapse）与队员阵容区')
else fail('发起面板缺任务单预览折叠（el-collapse）或队员阵容区')
// 9.6 会话抽屉占位：conversationSession ref 状态 + 模板 v-if 占位（Task 5 换真组件）
if (/conversationSession/.test(cardSetup) && /v-if="conversationSession"/.test(cardTpl)) {
  pass('会话抽屉挂载：conversationSession ref 状态 + v-if 守卫（Task 5 真组件沿用）')
} else {
  fail('缺会话抽屉挂载（conversationSession ref + 模板 v-if）')
}
// ---------- 10. 会话记录行 + 会话抽屉真组件（Task 5） ----------
// 10.1 会话行：模板 v-for card.sessions 渲染（sessions 非空才出），点击 openConversation 打开抽屉
//     （正则兼容带 index 的 v-for 写法：会话行 key 用 sessionID || `empty-${index}` 兜底防脏数据重复 key）
if (/v-for="\(?s(?:,\s*\w+)?\)? in card\.sessions"/.test(cardTpl) && /openConversation/.test(cardTpl) && /function openConversation/.test(cardSetup)) {
  pass('会话记录行：v-for card.sessions 渲染 + 点击 openConversation 打开抽屉')
} else {
  fail('缺会话记录行（模板需 v-for="s in card.sessions" + openConversation 接线）')
}
// 10.2 真抽屉挂载：SessionConversationDrawer 组件 + 四 props 绑定（sessionID/sessionTitle/directory/leaderName）
if (/SessionConversationDrawer/.test(cardTpl)
  && /:session-id=/.test(cardTpl) && /:session-title=/.test(cardTpl)
  && /:directory=/.test(cardTpl) && /:leader-name=/.test(cardTpl)) {
  pass('会话抽屉真组件挂载：SessionConversationDrawer + sessionID/sessionTitle/directory/leaderName 四 props')
} else {
  fail('会话抽屉未挂真组件（需 SessionConversationDrawer + 四 props 绑定）')
}
// ---------- 11. 终审修复断言（发起面板闸门 + toast 文案） ----------
// 11.1 发起闸门（review 终审 Important 1）：onConfirmLaunch 函数体内必须先过 ensureTitle 标题闸、
//     再置 launching（空标题卡发起：会话标题有兜底会创建成功「假成功」，落卡 emit('save') 被插件
//     「任务卡标题不能为空」拒绝 → 用户看到成功 toast 后紧接保存失败，刷新后会话行丢失）
const onConfirmLaunchBody = (cardSetup.match(/async function onConfirmLaunch\(\) \{[\s\S]*?\n\}/) || [''])[0]
const ensureIdx = onConfirmLaunchBody.indexOf('ensureTitle()')
const launchingIdx = onConfirmLaunchBody.indexOf('launching.value = true')
if (ensureIdx !== -1 && launchingIdx !== -1 && ensureIdx < launchingIdx) {
  pass('发起闸门：onConfirmLaunch 先过 ensureTitle 标题闸再置 launching（防假成功+会话记录丢失）')
} else {
  fail('onConfirmLaunch 缺 ensureTitle 闸（须在 launching.value = true 置位之前调用 ensureTitle()）')
}
// 11.2 发起成功 toast 文案（review 终审 Minor 1）：只说「会话已发起」——emit('save') 是
//     fire-and-forget，登记结果要等 RPC 链路返回才知道，文案不得超前承诺登记完成
//     （剥掉行注释后检查，注释提及不构成行为）
const cardSetupCode = cardSetup.replace(/\/\/[^\n]*/g, '')
if (cardSetup.includes("ElMessage.success('会话已发起')") && !cardSetupCode.includes('已登记到任务卡')) {
  pass('发起成功 toast 文案为「会话已发起」（不超前承诺登记结果，登记结果由 save 链路 toast 反映）')
} else {
  fail('发起成功 toast 文案需为「会话已发起」（emit save 是 fire-and-forget，不得承诺已登记）')
}

console.log(failed ? `\n${failed} 项失败` : '\nTaskBoard 拖拽任务栏全部契约断言通过')
process.exit(failed ? 1 : 0)
