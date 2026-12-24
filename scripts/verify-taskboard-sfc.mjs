// TaskBoard 拖拽任务栏验证：照抄 scripts/verify-agentboard-sfc.mjs（compiler-sfc 解析 + 临时 mjs 动态导入纯函数）
// 断言十五类契约：
//   1. TaskBoard.vue / TaskCard.vue / TaskCardEditor.vue 三组件文件存在 + parse / compileScript / compileTemplate 零错误
//   2. TaskCard 普通 <script> 块导出 addMember / toggleMember / buildTaskMd / formatSize / buildTaskInput / relativeTime 纯函数，行为断言：
//      addMember 新增成功（新数组含 name、error 空串）、重复返回 error 非空且 members 不变（引用级）；
//      toggleMember 未入队→加入、移出普通队员 leader 不变、移出队长顺位剩余首位、清空置空、非法入参 error 拦截；
//      buildTaskMd 无队长抛「请先设置队长」、产出含「队长」「队员」「任务描述」「执行建议」四段、
//      段间以空行分隔（照设计文档 5.4 模板）、
//      队员职责行数等于队员数、未设岗队员用通用文案、设岗队员输出岗位 duty、最高管理员括号注明
//   3. 纯函数依赖纪律：普通块 import 仅限 agentRoles.js 与 AvatarIcon.vue（白名单）；
//      crownVisible 保持单一事实源（验证端从 AvatarIcon.vue 提取注入，不在 TaskCard 复制实现）
//   4. 拖拽链路（2026-12-16 三轮改版）：TaskCard 摘要卡整卡 @dragover.prevent 高亮 + @drop 读
//      dataTransfer.getData('text/agent-name')；上游 AgentEditor 卡片 draggable="true" + dragstart
//      setData('text/agent-name')——两端 dataTransfer 类型一致
//   5. 导出任务单（编辑抽屉 TaskCardEditor 内）：模板含「导出任务单」按钮，setup 走 Blob 下载 +
//      navigator.clipboard 双通道，无队长拦截（leader 为空时先报「请先设置队长」，不调 buildTaskMd 不产文件）
//   6. 队长转移：点击队员行换 leader 且校验目标仍在 members 内；首位入队者默认队长（摘要卡 drop 端）；
//      2026-12-17 草稿语义：抽屉内转移/移出/候选切换改草稿，校验目标为草稿队员 draftMembers
//   7. 持久化链路：TaskBoard setup 调 store.loadTaskboard / saveTaskboard / removeTaskboard 且挂载即拉取；
//      编辑器删除走 ElMessageBox.confirm 二次确认；TaskBoard 删除失败 catch 后 toast 含原因（remove 非幂等）
//   8. 空态与新建（三轮改版）：TaskBoard 模板含空态文案「拖一个 agent 开始组队」与「新建任务卡」按钮；
//      点新建直接打开空表单抽屉（默认标题「新任务」，不再插本地占位卡，unsavedCards 机制移除）；
//      列表按 createdAt 倒序，保存成功后新卡出现在顶部
//   9. 发起会话面板（Task 4）：setup 调 gitBranches 读分支且模板含分支信息区；发起成功不再 router.push
//      跳项目页（改 toast + 会话抽屉占位）；sessions 落卡合并既有 props.card.sessions 全量列表且
//      leaderName 取面板选定队长；分支读取失败降级灰字「分支信息不可用」不阻塞发起；
//      面板含任务单预览折叠（el-collapse）与队员阵容只读区
//  10. 会话记录行 + 会话抽屉（Task 5）：模板 v-for card.sessions 渲染会话行（点击 openConversation 开抽屉）、
//      真组件 SessionConversationDrawer 挂载且绑定 sessionID/sessionTitle/directory/leaderName 四 props、
//      append-to-body 透传（编辑抽屉内嵌套层级正确，组件本体不改）
//  11. 描述区 Markdown（2026-12-15）：descMode 默认 preview、预览走 marked(breaks+gfm)、编辑态 8 行 textarea、
//      工具栏八项语法在光标处插入、大编辑弹窗宽 min(1100px,92vw) + 左写右预览 + 草稿独立 + 确定回写
//  12. 附件与队员网格（2026-12-15）：buildTaskMd 有附件插「## 附件」段（无附件不出现）、formatSize 人读大小、
//      5MiB 前端拦截、复用 utils/base64.js、串行上传（无 Promise.all）、draftAttachments 草稿与 watch、
//      buildInput 带 attachments、删除先改草稿再 best-effort 清目录、下载 base64→Blob；
//      队员槽位 grid repeat(auto-fill,minmax(84px,1fr))、tile 挂 avatar-hover-host + AvatarIcon size 44、
//      队长 is-leader + 👑、× 移出 @click.stop、点击 tile 仍 onPromote；client.js 三个附件门面方法；
//      候选网格（2026-12-17）：切换只改草稿 draftMembers/draftLeader、不 emit save，点「保存」统一落盘
//      （用户反馈推翻设计文档「变更即保存」，断言 12.5.1 与块 6 同步按草稿语义改写）
//  13. 附件清盘时机（验收缺陷修复）：TaskBoard 保存成功后按差集清盘
//  14. 摘要卡 + 编辑抽屉（2026-12-16 三轮返工）：TaskCard 单行摘要（队长头像 24/标题/岗位徽章/队员重叠头像/
//      附件会话徽章/最近活动时间）整卡点击 emit open、drop 入队走 buildTaskInput；TaskBoard 单一 el-drawer
//      挂 TaskCardEditor（editingCard 浅拷贝快照驱动、:key 按卡 id 防切卡串草稿、destroy-on-close）；
//      保存成功新建关抽屉、更新刷新快照，删除成功关抽屉；board-list 单列 flex 撤销双列 grid、不做内部滚动
//  15. 新建放置位（2026-12-16 缺陷修复）：列表顶部常驻「＋ 新建任务卡」虚线放置位（board-list 内第一项），
//      点击仍 onCreate 开完整表单抽屉、拖 agent 落上 onNewCardDrop 直接建卡（读 text/agent-name 空名静默、
//      复用 onSaveCard 新建分支 toast「任务卡已创建」）；TaskBoard 普通块导出 buildNewTaskDropInput：
//      topAdmin 带队 / 队长即拖入者去重 / 无 topAdmin 拖入者自任 三场景，队员经 TaskCard addMember 逐个加入；
//      契约修正（2026-12-16 线上缺陷）：新建入参不含 id 字段——JSON 序列化丢弃 undefined，服务端
//      saveTaskCard 的 !== undefined 判定走创建分支；此前显式补 id:null 被误判为更新分支，按 null
//      查卡抛「任务卡不存在: null」（17:57 两次 taskboard.save 服务端日志实锤）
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
const editorCardPath = join(root, 'src/components/workbench/TaskCardEditor.vue')
const editorPath = join(root, 'src/components/config/AgentEditor.vue')
const rolesPath = join(root, 'src/constants/agentRoles.js')
const avatarPath = join(root, 'src/components/workbench/AvatarIcon.vue')

let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => console.log('PASS ' + msg)

// ---------- 1. 三组件文件存在 + 编译零错误 ----------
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
const editorCard = compileCheck(editorCardPath, 'TaskCardEditor.vue')
if (!board || !card || !editorCard) {
  console.log(`\n${failed + 1} 项失败（组件缺失，先实现再验证）`)
  process.exit(1)
}

// 拼接源（2026-12-16 三轮改版）：TaskCard.vue 是摘要卡（drop 入队 + emit open/save），
// 完整编辑表单迁到 TaskCardEditor.vue——编辑类断言（导出/发起面板/会话/描述/附件/队员 tile）
// 针对「摘要卡 + 编辑器」拼接源执行，功能迁移不丢断言；纯函数块仍在 TaskCard.vue 普通块（见块 2）
const cardTplSummary = card.descriptor.template?.content ?? ''
const cardSetupSummary = card.descriptor.scriptSetup?.content ?? ''
const cardTplEditor = editorCard.descriptor.template?.content ?? ''
const cardSetupEditor = editorCard.descriptor.scriptSetup?.content ?? ''
const stylesSummary = (card.descriptor.styles ?? []).map((s) => s.content).join('\n')
const cardTpl = cardTplSummary + '\n' + cardTplEditor
const cardSetup = cardSetupSummary + '\n' + cardSetupEditor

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

  // --- toggleMember（2026-12-17 抽屉内候选网格切换队员）---
  const toggle = mod.toggleMember
  if (typeof toggle === 'function') {
    const t1 = toggle(['a'], '', 'b')
    if (!t1.error && t1.members.join(',') === 'a,b' && t1.leader === '') pass('toggleMember 未入队→加入：尾部追加、error 空串、leader 不变')
    else fail(`toggleMember 加入失败：${JSON.stringify(t1)}`)
    const t2 = toggle(['a'], 'a', 'a')
    if (!t2.error && t2.members.length === 0 && t2.leader === '') pass('toggleMember 移出队长且队伍清空：members 置空、leader 置空')
    else fail(`toggleMember 清空场景失败：${JSON.stringify(t2)}`)
    const t3 = toggle(['a', 'b'], 'a', 'b')
    if (!t3.error && t3.members.join(',') === 'a' && t3.leader === 'a') pass('toggleMember 移出普通队员：leader 不变')
    else fail(`toggleMember 移出普通队员失败：${JSON.stringify(t3)}`)
    const t4 = toggle(['a', 'b', 'c'], 'b', 'b')
    if (!t4.error && t4.members.join(',') === 'a,c' && t4.leader === 'a') pass('toggleMember 移出队长：顺位给剩余首位')
    else fail(`toggleMember 队长顺位失败：${JSON.stringify(t4)}`)
    const t5 = toggle('not-array', '', 'x')
    const t6 = toggle(['a'], '', '')
    if (t5.error && Array.isArray(t5.members) && t6.error) pass('toggleMember 非法参数：members 非数组 / name 空串均 error 拦截不抛异常')
    else fail(`toggleMember 非法参数拦截失败：t5=${JSON.stringify(t5)} t6=${JSON.stringify(t6)}`)
  } else {
    fail('toggleMember 不是函数（未从 TaskCard 普通块导出，候选网格切换无法直测）')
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

    // --- buildTaskMd 附件段（设计文档 2.2）：有附件在任务描述段之后插「## 附件」，无附件不出现 ---
    const withAtt = build({
      ...cardData,
      attachments: [
        { id: 'a1', name: '需求文档.md', size: 2048, mime: 'text/markdown', createdAt: 1 },
        { id: 'a2', name: '截图.png', size: 5 * 1024 * 1024, mime: 'image/png', createdAt: 2 }
      ]
    })
    const attLines = withAtt.split('\n')
    const attIdx = attLines.indexOf('## 附件')
    if (attIdx !== -1) pass('buildTaskMd 有附件时产出「## 附件」段')
    else fail('buildTaskMd 有附件时缺「## 附件」段')
    if (attIdx > attLines.indexOf('## 任务描述') && attIdx < attLines.indexOf('## 执行建议')) {
      pass('「## 附件」段位置在任务描述段之后、执行建议段之前')
    } else {
      fail('「## 附件」段位置不对（须在任务描述段之后、执行建议段之前）')
    }
    if (attLines[attIdx + 1] === '' && withAtt.includes('- 需求文档.md（2.0 KB）') && withAtt.includes('- 截图.png（5.0 MB）')) {
      pass('「## 附件」段标题后空行 + 每行「- 文件名（人读大小）」')
    } else {
      fail('「## 附件」段结构不对（须空行后每行「- 文件名（大小）」）')
    }
    const noAtt = build({ ...cardData, attachments: [] })
    if (!noAtt.includes('## 附件')) pass('buildTaskMd 无附件时不出现「## 附件」段（旧结构不变）')
    else fail('buildTaskMd 无附件时仍产出「## 附件」段')
    // 附件段标题前空行：与前一段（任务描述内容）分隔
    if (attLines[attIdx - 1] === '') pass('「## 附件」段标题前有空行（段间空行分隔）')
    else fail('「## 附件」段标题前缺空行')

    // --- 附件段可寻址（队长裁决 4）：首行给根目录，逐行给「文件名（大小）：根目录/<附件 id>/」 ---
    const ATT_ROOT = '~/.config/opencode/amui/taskboard/attachments/'
    const dirLine = `附件目录：${ATT_ROOT}（每个附件一个子目录，目录名为附件 id）`
    const dirIdx = attLines.indexOf(dirLine)
    if (dirIdx !== -1) pass('附件段含目录说明行（附件目录 + 一附件一子目录约定）')
    else fail('附件段缺目录说明行（agent 拿到任务单找不到附件文件）')
    if (attIdx !== -1 && dirIdx === attIdx + 2 && attLines[attIdx + 1] === '') {
      pass('目录说明行紧跟「## 附件」标题（中间一个空行），且只出现一次')
    } else {
      fail(`目录说明行位置不对（期望在标题后第 2 行，实际 attIdx=${attIdx} dirIdx=${dirIdx}）`)
    }
    if ((withAtt.match(/附件目录：/g) || []).length === 1) pass('「附件目录：」全篇只出现一次（不逐行重复根目录说明）')
    else fail(`「附件目录：」出现 ${(withAtt.match(/附件目录：/g) || []).length} 次（目录行只许出现一次）`)
    const attListLines = attLines.filter((l) => l.startsWith('- ') && l.includes(ATT_ROOT))
    if (attListLines.length === 2) pass('每个附件一行列表项（2 个附件 → 2 行）')
    else fail(`附件列表行数 ${attListLines.length} ≠ 附件数 2`)
    const expectEnd = [
      `- 需求文档.md（2.0 KB）：${ATT_ROOT}a1/`,
      `- 截图.png（5.0 MB）：${ATT_ROOT}a2/`
    ]
    const badEnd = expectEnd.filter((line) => !attLines.includes(line))
    if (badEnd.length === 0) pass('每行以「：根目录/<附件 id>/」结尾（给到该附件的子目录，不给文件全路径）')
    else fail('附件列表行缺 id 子目录：' + badEnd.join(' | '))
    const firstListIdx = attLines.findIndex((l) => l.startsWith('- ') && l.includes(ATT_ROOT))
    if (dirIdx !== -1 && firstListIdx > dirIdx) pass('目录说明行在附件列表行之前')
    else fail(`目录说明行未在附件列表之前（dirIdx=${dirIdx}，首个列表行=${firstListIdx}）`)
    if (!noAtt.includes('附件目录：')) pass('buildTaskMd 无附件时不出现目录说明行（整段不出现）')
    else fail('buildTaskMd 无附件时仍产出目录说明行')

    // --- buildTaskMd 执行方式行（2026-12-17 小任务）：quickTrack=true 元信息段明示快优先流程，false/缺省不输出（旧结构不变） ---
    const qtOn = build({ ...cardData, quickTrack: true })
    if (qtOn.includes('- 执行方式：小任务快优先')) pass('buildTaskMd quickTrack=true 产出执行方式行（agent 按快优先流程走）')
    else fail('buildTaskMd quickTrack=true 缺「- 执行方式：小任务快优先」行')
    const qtOff = build({ ...cardData, quickTrack: false })
    if (!qtOff.includes('执行方式')) pass('buildTaskMd quickTrack=false 不产出执行方式行（旧结构不变）')
    else fail('buildTaskMd quickTrack=false 仍产出执行方式行')
    const qtMiss = build(cardData)
    if (!qtMiss.includes('执行方式')) pass('buildTaskMd 缺 quickTrack 字段时同样不产出执行方式行（旧卡兼容）')
    else fail('buildTaskMd 缺 quickTrack 字段时仍产出执行方式行')

    // --- buildTaskMd 自动交付行（2026-12-23 方案 B）：autoDeliver=true 元信息段明示自动交付，false/缺省不输出（旧结构不变） ---
    const adOn = build({ ...cardData, autoDeliver: true })
    if (adOn.includes('- 自动交付：开（改完并测试验证通过后，由 git_admin 自动提交、打 tag 并推送）')) pass('buildTaskMd autoDeliver=true 产出自动交付行（验收通过后自动提交/打 tag/推送）')
    else fail('buildTaskMd autoDeliver=true 缺「- 自动交付：开（改完并测试验证通过后，由 git_admin 自动提交、打 tag 并推送）」行')
    const adOff = build({ ...cardData, autoDeliver: false })
    if (!adOff.includes('自动交付')) pass('buildTaskMd autoDeliver=false 不产出自动交付行（旧结构不变）')
    else fail('buildTaskMd autoDeliver=false 仍产出自动交付行')
    const adMiss = build(cardData)
    if (!adMiss.includes('自动交付')) pass('buildTaskMd 缺 autoDeliver 字段时同样不产出自动交付行（旧卡兼容）')
    else fail('buildTaskMd 缺 autoDeliver 字段时仍产出自动交付行')

    // --- formatSize 人读大小（导出纯函数） ---
    const size = mod.formatSize
    if (typeof size !== 'function') {
      fail('formatSize 不是函数（未从普通块导出）')
    } else {
      const sizeCases = [
        [0, '0 B'],
        [512, '512 B'],
        [2048, '2.0 KB'],
        [1024 * 1024, '1.0 MB'],
        [5 * 1024 * 1024, '5.0 MB']
      ]
      const bad = sizeCases.filter(([input, expect]) => size(input) !== expect)
      if (bad.length === 0) pass('formatSize 按 B / KB / MB 输出人读大小（含 5MiB 边界）')
      else fail('formatSize 输出不符：' + bad.map(([i, e]) => `${i}→期望 ${e} 实际 ${size(i)}`).join('；'))
    }
  }
}

// ---------- 4. 拖拽链路：摘要卡整卡 dragover/drop（2026-12-16 三轮改版：摘要卡即放置目标）+ 两端 dataTransfer 类型一致 ----------
if (/@dragover\.prevent/.test(cardTplSummary)) pass('TaskCard 摘要卡含 @dragover.prevent（阻止默认以允许 drop，整卡接收）')
else fail('TaskCard 摘要卡缺 @dragover.prevent')
if (/@drop=|@drop\b/.test(cardTplSummary)) pass('TaskCard 摘要卡含 @drop 事件（整卡接收）')
else fail('TaskCard 摘要卡缺 @drop 事件')
if (/is-dragover|dragging|drag-over/.test(cardTplSummary + cardSetupSummary)) pass('TaskCard 摘要卡含拖拽高亮样式切换（虚线框/变色）')
else fail('TaskCard 摘要卡缺拖拽高亮态')
if (/getData\(\s*['"]text\/agent-name['"]\s*\)/.test(cardSetupSummary)) pass("TaskCard drop 读 dataTransfer.getData('text/agent-name')")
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
// 2026-12-17 草稿语义：抽屉内转移队长/移出队员/候选切换都改草稿，校验目标必须在草稿队员
// （draftMembers）内；摘要卡 drop 端（TaskCard setup）仍校验卡上 members，不受草稿改动影响
if (/draftMembers\.value\.includes\(/.test(cardSetup)) pass('队长转移校验目标仍在草稿队员内（draftMembers.value.includes，2026-12-17 草稿语义）')
else fail('队长转移缺草稿队员校验（leader 换位必须仍在 draftMembers 内）')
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
if (/import\s+TaskCardEditor\s+from\s+'\.\/TaskCardEditor\.vue'/.test(boardSetup)) {
  pass('TaskBoard 引入 TaskCardEditor（编辑抽屉内容组件，2026-12-16 三轮拆分）')
} else {
  fail('TaskBoard 未引入 TaskCardEditor（编辑表单组件缺失）')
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

// 三轮改版（2026-12-16）：新建不再插本地占位卡——unsavedCards 机制整体移除（反断言），
// 点「新建任务卡」直接打开空表单抽屉，保存成功后新卡按 createdAt 倒序出现在列表顶部
if (!/unsavedCards|unsavedUidSeq/.test(boardSetup + boardTpl)) pass('占位卡机制已移除（unsavedCards / unsavedUidSeq 不再存在）')
else fail('unsavedCards 占位卡机制残留（三轮改版要求新建走抽屉）')
if (/function onCreate/.test(boardSetup) && /openEditor\(\{/.test(boardSetup)) pass('新建直接打开空表单抽屉（onCreate → openEditor 传无 id 空卡）')
else fail('onCreate 未走抽屉新建（须调 openEditor 传无 id 空卡）')
if (/\(b\.createdAt \?\? 0\) - \(a\.createdAt \?\? 0\)/.test(boardSetup)) pass('列表 createdAt 倒序（新卡保存后出现在顶部）')
else fail('displayCards 缺 createdAt 倒序（新建卡不在顶部）')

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
// 2026-12-17 会话入口锁首席技术官：leaderName 与 session.create 的 agent 恒为 LAUNCH_LEADER
if (/\.\.\.\(props\.card\.sessions\s*\|\|\s*\[\]\)/.test(cardSetup) && /leaderName:\s*LAUNCH_LEADER/.test(cardSetup)) {
  pass('发起落卡 sessions：合并既有 props.card.sessions + 新记录，leaderName 恒用 LAUNCH_LEADER')
} else {
  fail('发起落卡 sessions 缺失或不安全（必须展开合并 props.card.sessions 全量列表，leaderName 恒取 LAUNCH_LEADER）')
}
// 9.3b 发起会话锁首席技术官（2026-12-17 用户拍板）：常量 + session.create 执行者 + taskMd leader 全链路恒等
if (/LAUNCH_LEADER\s*=\s*'lizhengkai_skill'/.test(cardSetup)) {
  pass('发起会话常量 LAUNCH_LEADER = lizhengkai_skill')
} else {
  fail('缺少常量 LAUNCH_LEADER = lizhengkai_skill（会话入口必须锁首席技术官）')
}
if (/session\.create\(\{[\s\S]{0,400}?agent:\s*LAUNCH_LEADER/.test(cardSetup)) {
  pass('session.create 的 agent 恒为 LAUNCH_LEADER（发起面板不再可选其它执行者）')
} else {
  fail('session.create 的 agent 必须恒为 LAUNCH_LEADER')
}
if (/leader:\s*LAUNCH_LEADER/.test(cardSetup)) {
  pass('promptText 的 buildTaskMd leader 恒为 LAUNCH_LEADER')
} else {
  fail('buildTaskMd 的 leader 必须恒为 LAUNCH_LEADER')
}
if (!/leaderOptions/.test(cardSetup + cardTpl) && !/selectedLeader/.test(cardSetup + cardTpl)) {
  pass('发起面板已删除 leaderOptions / selectedLeader（队长不再可选）')
} else {
  fail('发起面板仍残留 leaderOptions / selectedLeader（会话执行者必须锁死）')
}
const onLaunchSessionBody = (cardSetup.match(/async function onLaunchSession\(\) \{[\s\S]*?\n\}/) || [''])[0]
if (onLaunchSessionBody && !/请先设置队长/.test(onLaunchSessionBody) && /dialogVisible\.value\s*=\s*true/.test(onLaunchSessionBody)) {
  pass('onLaunchSession 删除「请先设置队长」拦截（发起不再依赖任务卡草稿队长）')
} else {
  fail('onLaunchSession 仍拦截「请先设置队长」或缺打开面板逻辑')
}
if (cardTpl.includes('会话指令统一由首席技术官发起') && /agentNameOf\(LAUNCH_LEADER\)/.test(cardTpl) && /roleNameOf\(LAUNCH_LEADER\)/.test(cardTpl)) {
  pass('发起面板「队长」字段只读展示首席技术官（头像名 + 岗位 tag + 说明文案）')
} else {
  fail('发起面板「队长」字段缺只读展示（agentNameOf/roleNameOf LAUNCH_LEADER + 说明文案）')
}
if (/name === LAUNCH_LEADER/.test(cardTpl)) {
  pass('队员阵容 👑 队长角标按 LAUNCH_LEADER 判定')
} else {
  fail('队员阵容 👑 队长角标未按 LAUNCH_LEADER 判定')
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
// 10.3 嵌套层级（三轮改版）：会话抽屉以 append-to-body 挂 body（attrs 透传，SessionConversationDrawer
// 本体不改）——编辑抽屉内打开会话抽屉不挂 body 会被父抽屉层叠上下文遮挡
if (/append-to-body/.test(cardTplEditor)) pass('会话抽屉 append-to-body 透传（编辑抽屉内嵌套层级正确）')
else fail('会话抽屉缺 append-to-body（嵌套在编辑抽屉内层级会错）')
// 10.4 任务卡编辑内容快照（2026-12-18 用户需求）：TaskCardEditor 以当前草稿实时组装 conversationTaskCard
//      并绑到会话抽屉 :task-card（标题/小任务执行/描述/附件/队长/队员，未保存改动也同步）
if (/:task-card="conversationTaskCard"/.test(cardTplEditor)
  && /const conversationTaskCard = computed\(/.test(cardSetup)
  && /title:\s*draftTitle\.value/.test(cardSetup) && /quickTrack:\s*draftQuickTrack\.value/.test(cardSetup)
  && /description:\s*draftDesc\.value/.test(cardSetup) && /draftAttachments\.value/.test(cardSetup)
  && /leader:\s*draftLeader\.value/.test(cardSetup) && /draftMembers\.value/.test(cardSetup)) {
  pass('会话抽屉 task-card 绑定 conversationTaskCard 草稿快照（标题/小任务/描述/附件/队长/队员）')
} else {
  fail('会话抽屉缺 task-card 草稿快照绑定（需 conversationTaskCard 覆盖全部编辑字段）')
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

// ---------- 12. 描述区 Markdown / 附件 / 队员头像网格（2026-12-15 改版，设计文档 2.2 / 2.3） ----------
// 编辑表单样式在 TaskCardEditor.vue（三轮拆分），摘要卡样式在 TaskCard.vue——两段拼接后断言
const cardStyles = stylesSummary + '\n' + (editorCard.descriptor.styles ?? []).map((s) => s.content).join('\n')

// 12.1 描述双态：默认预览，预览走 marked（breaks + gfm），编辑态 8 行等宽 textarea
if (/const descMode = ref\('preview'\)/.test(cardSetup)) pass("描述区 descMode 默认 'preview'（进卡先看渲染结果）")
else fail("描述区缺 descMode 默认 'preview'")
if (/from 'marked'/.test(cardSetup) && /marked\.setOptions\(\{\s*breaks:\s*true,\s*gfm:\s*true\s*\}\)/.test(cardSetup)) {
  pass('预览走 marked（breaks + gfm，与 DocumentTree 同口径）')
} else {
  fail('预览未按 breaks + gfm 调 marked（须与 DocumentTree / DailyNotes 同口径）')
}
if (/:rows="8"/.test(cardTpl)) pass('编辑态 textarea 至少 8 行')
else fail('编辑态 textarea 行数不足 8 行')
if (/resize:\s*vertical/.test(cardStyles)) pass('编辑态 textarea 允许纵向拉伸（resize: vertical）')
else fail('编辑态 textarea 缺 resize: vertical')
if (cardTpl.includes('暂无描述，点编辑补充')) pass('空描述灰字提示「暂无描述，点编辑补充」')
else fail('空描述缺灰字提示')

// 12.2 工具栏：八个语法按钮在光标处插入（记录 selectionStart/End，插入后恢复焦点）
const TOOL_LABELS = ['标题', '加粗', '斜体', '行内代码', '代码块', '无序列表', '有序列表', '链接']
const missingTools = TOOL_LABELS.filter((label) => !cardSetup.includes(label))
if (missingTools.length === 0) pass(`markdown 工具栏八项齐备（${TOOL_LABELS.join('、')}）`)
else fail(`markdown 工具栏缺按钮: ${missingTools.join('、')}`)
if (/selectionStart/.test(cardSetup) && /selectionEnd/.test(cardSetup) && /setSelectionRange\(/.test(cardSetup)) {
  pass('工具栏按光标选区插入语法并回置光标（selectionStart/End + setSelectionRange）')
} else {
  fail('工具栏未按光标选区插入语法（缺 selectionStart/End 或 setSelectionRange）')
}

// 12.3 大编辑弹窗：宽 min(1100px, 92vw)、左写右预览、弹窗内草稿独立、确定回写
if (/width="min\(1100px, 92vw\)"/.test(cardTpl) && cardTpl.includes('编辑任务描述')) {
  pass('大编辑弹窗宽 min(1100px, 92vw) + 标题「编辑任务描述」')
} else {
  fail('大编辑弹窗缺宽 min(1100px, 92vw) 或标题「编辑任务描述」')
}
if (/const bigDraft = ref\(''\)/.test(cardSetup) && /bigDraft\.value = draftDesc\.value/.test(cardSetup)) {
  pass('弹窗草稿独立 bigDraft（打开时从 draftDesc 拷贝）')
} else {
  fail('弹窗草稿未独立（须打开时从 draftDesc 拷贝到 bigDraft）')
}
if (/function confirmBigEdit\(\)[\s\S]{0,200}draftDesc\.value = bigDraft\.value/.test(cardSetup)) {
  pass('大编辑「确定」回写 draftDesc')
} else {
  fail('大编辑「确定」未回写 draftDesc')
}
if (/big-edit-preview[\s\S]{0,80}bigPreviewHtml/.test(cardTpl) && /const bigPreviewHtml = computed\(/.test(cardSetup)) {
  pass('大编辑右栏 marked 实时预览（bigPreviewHtml computed）')
} else {
  fail('大编辑缺右栏实时预览（big-edit-preview + bigPreviewHtml）')
}

// 12.4 附件：5MiB 前端拦截 + base64 复用既有工具 + 串行上传 + 草稿与 watch + buildInput 落卡
if (/5 \* 1024 \* 1024/.test(cardSetup)) pass('单附件上限 5MiB 常量存在（前端先拦）')
else fail('缺 5MiB 上限拦截（5 * 1024 * 1024）')
if (/file\.size > MAX_ATTACHMENT_BYTES/.test(cardSetup)) pass('选文件后先比对 size 再上传（超限不进 base64）')
else fail('未在上传前用 size 拦截超限文件')
if (/uint8ArrayToBase64\(/.test(cardSetup) && /from '\.\.\/\.\.\/utils\/base64\.js'/.test(cardSetup)) {
  pass('文件字节转 base64 复用既有 utils/base64.js（不新造工具）')
} else {
  fail('未复用 src/utils/base64.js 的 uint8ArrayToBase64')
}
const uploadIdx = cardSetup.indexOf('for (const file of files)')
const uploadBody = uploadIdx === -1 ? '' : cardSetup.slice(uploadIdx, cardSetup.indexOf('\n  } finally', uploadIdx))
if (uploadIdx !== -1 && /await rpc\.taskboardAttachmentSave\(/.test(uploadBody)) {
  pass('上传串行：for 循环内逐个 await taskboardAttachmentSave（不并发写同一目录树）')
} else {
  fail('上传未串行（须 for 循环内 await，禁止 Promise.all 并发）')
}
if (/Promise\.all/.test(cardSetup.replace(/\/\/[^\n]*/g, ''))) fail('上传链路出现 Promise.all（并发写盘会互斥失败）')
else pass('上传链路无 Promise.all（串行纪律）')
if (/type="file"[\s\S]{0,40}multiple/.test(cardTpl)) pass('隐藏文件选择框支持多选（multiple）')
else fail('文件选择框缺 multiple')
if (/const draftAttachments = ref\(\[\.\.\.\(props\.card\.attachments \|\| \[\]\)\]\)/.test(cardSetup)) {
  pass('附件草稿 draftAttachments 以卡上附件初始化')
} else {
  fail('缺 draftAttachments 草稿（须以 props.card.attachments 初始化）')
}
if (/attachmentsKey\(draftAttachments\.value\)/.test(cardSetup)) pass('附件草稿 watch 同步规则同描述（草稿未改动才跟随服务端）')
else fail('附件草稿缺 watch 同步规则（与 draftDesc 同口径）')
if (/attachments:\s*draftAttachments\.value\.map\(/.test(cardSetup)) pass('保存 input 带 attachments 全量元数据（显式传入才覆盖，防清空）')
else fail('保存 input 未带 attachments（会被插件按「不传不覆盖」保留旧值，草稿增删不生效）')
// 删除附件（验收缺陷修复）：不再直接清盘；先过标题闸 → 改草稿 → 已落盘卡立刻 emit save 同步元数据，
// 磁盘目录交给 TaskBoard 保存成功后按差集清理（草稿删了但没保存时不能先删文件）
const removeFnIdx = cardSetup.indexOf('function onRemoveAttachment')
const removeFnBody = removeFnIdx === -1 ? '' : cardSetup.slice(removeFnIdx, cardSetup.indexOf('\n}', removeFnIdx))
const filterIdx = removeFnBody.indexOf('draftAttachments.value.filter')
const ensureIdx2 = removeFnBody.indexOf('ensureTitle()')
const emitIdx = removeFnBody.indexOf("emit('save'")
if (ensureIdx2 !== -1 && ensureIdx2 < filterIdx) pass('删除附件先过 ensureTitle 标题闸（与移出队员同一口径，不通过不动草稿）')
else fail('删除附件缺 ensureTitle 前置校验（或顺序在改草稿之后）')
if (filterIdx !== -1) pass('删除附件先从草稿移出（界面立刻生效）')
else fail('删除附件未改草稿（缺 draftAttachments.value.filter）')
if (!/taskboardAttachmentRemove/.test(removeFnBody)) pass('删除附件不再直接调 taskboardAttachmentRemove（清盘挪到保存成功后）')
else fail('删除附件仍直接清盘（会留下「文件已删、卡未保存」的坏记录）')
if (/props\.card\.id/.test(removeFnBody) && emitIdx !== -1 && emitIdx > filterIdx) {
  pass('已落盘卡（有 id）删除附件立刻 emit save 同步卡上元数据')
} else {
  fail('已落盘卡删除附件未 emit save（卡上元数据要等手动保存才更新）')
}
if (removeFnBody.includes('已从任务卡移除附件')) pass('删除附件 toast 文案「已从任务卡移除附件」')
else fail('删除附件 toast 文案非「已从任务卡移除附件」')
if (/new Blob\(\[base64ToUint8Array\(/.test(cardSetup) && /a\.download/.test(cardSetup)) {
  pass('附件下载：base64 → 字节 → Blob → 临时 a[download]')
} else {
  fail('附件下载链路缺失（base64 → Blob → a.download）')
}
if (cardTpl.includes('attachment-chip') && /formatSize\(att\.size\)/.test(cardTpl)) {
  pass('附件 chip 展示文件名 + 人读大小（formatSize）')
} else {
  fail('附件 chip 缺文件名或人读大小')
}

// 12.5 队员区：网格排布 + 头像 tile + 队长金色描边 / 👑 + hover × 移出（点击仍转移队长）
if (/grid-template-columns:\s*repeat\(auto-fill, minmax\(84px, 1fr\)\)/.test(cardStyles)) {
  pass('队员槽位改网格 repeat(auto-fill, minmax(84px, 1fr))')
} else {
  fail('队员槽位未改网格（须 repeat(auto-fill, minmax(84px, 1fr))）')
}
if (/class="member-tile avatar-hover-host"/.test(cardTpl)) pass('队员 tile 加 avatar-hover-host（头像悬停动画宿主）')
else fail('队员 tile 缺 avatar-hover-host class')
if (/:size="44"/.test(cardTpl) && /class="tile-name"/.test(cardTpl) && /class="tile-role"/.test(cardTpl)) {
  pass('队员 tile：AvatarIcon size 44 + 名字（12px 省略）+ 岗位名（11px 灰字）')
} else {
  fail('队员 tile 结构不全（需 AvatarIcon size 44 + tile-name + tile-role）')
}
if (/@click\.stop="onKick\(name\)"/.test(cardTpl)) pass('移出按钮 @click.stop 防误触队长转移')
else fail('移出按钮缺 @click.stop（会连带触发队长转移）')
if (/@click="onPromote\(name\)"/.test(cardTpl)) pass('点击 tile 仍走 onPromote 转移队长（语义不变）')
else fail('点击 tile 未走 onPromote（队长转移语义被改动）')
if (cardTpl.includes('tile-crown') && /is-leader'?/.test(cardTpl)) pass('队长 tile 金色描边（is-leader）+ 右上 👑 角标')
else fail('队长 tile 缺 is-leader 或 👑 角标')

// 12.6 队员中文名优先（2026-12-16 用户要求全站中文名主显示）：tile 显示 store 快照中文人格名，title 保留 id
if (/\{\{\s*personaNameOf\(name\)\s*\|\|\s*name\s*\}\}/.test(cardTplEditor)) {
  pass('队员 tile 名：personaNameOf(name) 中文人格名优先，未命中回退 id（explore/general 不受影响）')
} else {
  fail('队员 tile 名未接 personaNameOf（中文名优先缺失）')
}
if (/function\s+personaNameOf\(id\)\s*\{[\s\S]*?store\.agentPersonaNameMap\.get\(id\)/.test(cardSetupEditor)) {
  pass('personaNameOf 读 store.agentPersonaNameMap（快照映射键 = 文件名去 .md 后缀 = 运行时 id）')
} else {
  fail('personaNameOf 未消费 store.agentPersonaNameMap')
}
if (/store\.agentPersonaNameMap\.get\(id\)\s*\|\|\s*row\?\.name\s*\|\|\s*id/.test(cardSetupEditor)) {
  pass('agentNameOf 升级中文优先：人格名 → 运行时 name（英文）→ id 三级回退（会话行队长名同源）')
} else {
  fail('agentNameOf 未接中文人格名（须 人格名 → name → id 回退）')
}
if (/:title="tileTitle\(name\)"/.test(cardTplEditor) && /`\$\{name\}\$\{role/.test(cardSetupEditor)) {
  pass('tile title 悬浮保留 agent id（tileTitle 以 id 开头，中文名与 id 可对照）')
} else {
  fail('tile title 契约缺失（:title=tileTitle(name) 且 tileTitle 以 id 开头）')
}
// 12.5.1 候选网格（2026-12-17 抽屉内多选添加队员）：区块标题/候选卡/高亮/空态/切换草稿契约。
// 2026-12-17 用户反馈推翻设计文档「变更即保存」：切换只改草稿、点「保存」统一落盘，
// 断言随之改写——onToggleCandidate 不得 emit save / ensureTitle，须写回 draftMembers/draftLeader
if (cardTpl.includes('添加队员')) pass('候选网格区块标题「添加队员」存在')
else fail('候选网格区块标题「添加队员」缺失')
if (/class="candidate-tile avatar-hover-host"/.test(cardTpl)) pass('候选网格候选卡 class="candidate-tile avatar-hover-host" 存在')
else fail('候选网格候选卡 class="candidate-tile avatar-hover-host" 缺失')
if (cardTpl.includes('onToggleCandidate')) pass('候选卡点击绑定 onToggleCandidate（勾选切换即改草稿，2026-12-17 草稿语义）')
else fail('候选卡未绑定 onToggleCandidate')
if (cardTpl.includes('is-in-team')) pass('候选卡已入队高亮 is-in-team')
else fail('候选卡缺 is-in-team 高亮态')
if (cardTpl.includes('工位清单为空')) pass('候选网格空态文案「工位清单为空」存在（工位清单为空时兜底提示）')
else fail('候选网格空态文案「工位清单为空」缺失')
if (cardSetup.includes("import { buildTaskMd, formatSize, toggleMember } from './TaskCard.vue'")) pass('TaskCardEditor 引入 toggleMember（普通块导出直测契约）')
else fail('TaskCardEditor 未按契约引入 toggleMember')
// 2026-12-17 用户反馈推翻「变更即保存」（原断言：onToggleCandidate 走 ensureTitle + emit save）：
// 抽屉内选人只改草稿，点「保存」统一落盘——onToggleCandidate 改为 toggleMember 结果写回
// draftMembers/draftLeader，不得再含 emit('save') 与 ensureTitle()（标题闸留给 onSave/onConfirmLaunch）
const toggleFnIdx = cardSetup.indexOf('function onToggleCandidate')
const toggleFnBody = toggleFnIdx === -1 ? '' : cardSetup.slice(toggleFnIdx, cardSetup.indexOf('\n}', toggleFnIdx))
if (toggleFnBody.includes('toggleMember(draftMembers.value, draftLeader.value, id)') && toggleFnBody.includes('draftMembers.value = res.members') && toggleFnBody.includes('draftLeader.value = res.leader')) {
  pass('onToggleCandidate 走 toggleMember 写回草稿（draftMembers/draftLeader，2026-12-17 草稿语义）')
} else {
  fail('onToggleCandidate 未写回草稿（须 toggleMember(draftMembers.value, draftLeader.value, id) 结果写回 draftMembers/draftLeader）')
}
if (toggleFnBody && !toggleFnBody.includes("emit('save'") && !toggleFnBody.includes('ensureTitle()')) {
  pass('onToggleCandidate 只改草稿不落盘（无 emit save、无 ensureTitle，标题闸留给 onSave/onConfirmLaunch）')
} else {
  fail('onToggleCandidate 仍走即时保存（2026-12-17 草稿语义要求删除 emit save 与 ensureTitle）')
}

// 12.5.2 候选岗位过滤（2026-12-17 用户需求）：默认只展示有岗位候选，其余收进「更多」展开态；
// 已入队但无岗位的候选收起态兜底可见（已勾选的候选永远可见），开关只动展示不动草稿
if (cardSetup.includes('const showAllCandidates = ref(false)')) pass('候选展开开关 showAllCandidates 默认 false')
else fail('候选展开开关 showAllCandidates 缺失或默认值非 false')
const hasRoleIdx = cardSetup.indexOf('function hasRole(id)')
const hasRoleBody = hasRoleIdx === -1 ? '' : cardSetup.slice(hasRoleIdx, cardSetup.indexOf('\n}', hasRoleIdx))
if (hasRoleBody.includes('roleNameOf(id)')) pass('hasRole 复用 roleNameOf 岗位判定（matchRole 口径，不新造接口）')
else fail('hasRole 未复用 roleNameOf（岗位判定必须走既有 matchRole 口径）')
const visibleIdx = cardSetup.indexOf('const visibleCandidates = computed(')
const visibleBody = visibleIdx === -1 ? '' : cardSetup.slice(visibleIdx, cardSetup.indexOf('\n})', visibleIdx))
if (visibleBody.includes('showAllCandidates.value') && visibleBody.includes('return props.agents') && visibleBody.includes('hasRole(a.id) || isInTeam(a.id)')) pass('visibleCandidates：展开态全量、收起态=有岗位∪已入队（保持 agents 原序）')
else fail('visibleCandidates 过滤口径不对（须 showAllCandidates 分支 + hasRole(a.id) || isInTeam(a.id) 过滤 + 全量 return props.agents）')
const collapsedIdx = cardSetup.indexOf('const collapsedCount = computed(')
const collapsedBody = collapsedIdx === -1 ? '' : cardSetup.slice(collapsedIdx, cardSetup.indexOf('\n})', collapsedIdx))
if (collapsedBody.includes('!hasRole(a.id) && !isInTeam(a.id)')) pass('collapsedCount 只数「无岗位且未入队」（已入队兜底可见，不进计数）')
else fail('collapsedCount 计数口径不对（须 !hasRole(a.id) && !isInTeam(a.id)）')
if (cardTpl.includes('v-for="a in visibleCandidates"') && !cardTpl.includes('v-for="a in agents"')) pass('候选网格改绑 visibleCandidates（全量 v-for a in agents 已移除）')
else fail('候选网格未改绑 visibleCandidates 或仍存在全量 v-for="a in agents"')
if (cardTpl.includes('v-if="collapsedCount"')) pass('「更多」按钮 v-if="collapsedCount"（N=0 不渲染）')
else fail('「更多」按钮缺 v-if="collapsedCount"（N=0 会渲染「更多（0）」）')
if (cardTpl.includes('showAllCandidates = !showAllCandidates') && cardTpl.includes('更多（') && cardTpl.includes("? '收起'")) pass('「更多/收起」按钮文案与 showAllCandidates 切换绑定存在')
else fail('「更多/收起」按钮文案或 showAllCandidates 切换绑定缺失')
if (visibleBody && !visibleBody.includes("emit('save'") && !visibleBody.includes('draftMembers.value =') && !visibleBody.includes('draftLeader.value =')) pass('候选过滤只动展示不动草稿（visibleCandidates 无 emit save、无草稿写回）')
else fail('visibleCandidates 内不得触碰草稿（emit save / draftMembers / draftLeader 写回）')

// 12.5.3 小任务执行勾选（2026-12-17）：抽屉勾选框落盘 quickTrack、摘要卡徽章标识、草稿与保存链路同既有口径
if (cardTpl.includes('小任务执行')) pass('编辑抽屉含「小任务执行」勾选框文案')
else fail('编辑抽屉缺「小任务执行」勾选框')
if (cardSetup.includes('const draftQuickTrack = ref(props.card.quickTrack === true)')) pass('draftQuickTrack 草稿初始值按严格布尔（card.quickTrack === true，脏值容错）')
else fail('draftQuickTrack 草稿初始值口径不对（须 ref(props.card.quickTrack === true)）')
if (cardSetup.includes('draftQuickTrack.value = next.quickTrack === true')) pass('quickTrack 草稿 watch 跟随规则存在（用户没动过才跟随服务端值，与 title/desc 同口径）')
else fail('quickTrack 草稿缺 watch 跟随规则（须 draftQuickTrack.value = next.quickTrack === true）')
if (cardSetup.includes('quickTrack: draftQuickTrack.value === true')) pass('buildInput 显式携带 quickTrack 布尔（undefined 键不落盘，插件归一铁律）')
else fail('buildInput 未显式携带 quickTrack（须 quickTrack: draftQuickTrack.value === true）')
if (cardTpl.includes('card.quickTrack === true') && cardTpl.includes('summary-quick') && cardTpl.includes('⚡ 小任务')) pass('摘要卡含小任务徽章（⚡ 小任务，quickTrack 严格布尔条件，taskboard 列表标识）')
else fail('摘要卡缺小任务徽章（须 v-if="card.quickTrack === true" 的 summary-quick「⚡ 小任务」标记）')

// 12.5.4 自动交付勾选（2026-12-23 方案 B）：抽屉勾选框 → 草稿 → 保存 / 预览 / 导出 / 会话快照全链路带 autoDeliver
if (cardTpl.includes('自动交付（提交+打 tag+推送）') && /v-model="draftAutoDeliver"/.test(cardTpl)) pass('编辑抽屉含「自动交付（提交+打 tag+推送）」勾选框并绑定 draftAutoDeliver')
else fail('编辑抽屉缺「自动交付（提交+打 tag+推送）」勾选框或未绑定 draftAutoDeliver')
if (cardSetup.includes('const draftAutoDeliver = ref(props.card.autoDeliver === true)')) pass('draftAutoDeliver 草稿初始值按严格布尔（card.autoDeliver === true，脏值容错）')
else fail('draftAutoDeliver 草稿初始值口径不对（须 ref(props.card.autoDeliver === true)）')
if (cardSetup.includes('if (draftAutoDeliver.value === (prev?.autoDeliver === true)) {') && cardSetup.includes('draftAutoDeliver.value = next.autoDeliver === true')) pass('autoDeliver 草稿 watch 跟随规则存在（用户没动过才跟随服务端值，与 quickTrack 同构）')
else fail('autoDeliver 草稿缺 watch 跟随规则（须 draftAutoDeliver.value === (prev?.autoDeliver === true) 判定后跟随 next.autoDeliver === true）')
if (cardSetup.includes('autoDeliver: draftAutoDeliver.value === true')) pass('buildInput 显式携带 autoDeliver 布尔（undefined 键不落盘，插件归一铁律）')
else fail('buildInput 未显式携带 autoDeliver（须 autoDeliver: draftAutoDeliver.value === true）')
{
  const promptIdx = cardSetup.indexOf('const promptText = computed(')
  const promptBody = promptIdx === -1 ? '' : cardSetup.slice(promptIdx, cardSetup.indexOf('\n})', promptIdx))
  if (promptBody.includes('autoDeliver: draftAutoDeliver.value === true')) pass('promptText 任务单预览显式带入 autoDeliver 草稿（未保存勾选也反映到预览与派发）')
  else fail('promptText 未显式带入 autoDeliver 草稿（任务单预览/派发会丢草稿勾选）')
  const exportIdx = cardSetup.indexOf('async function onExport()')
  const exportBody = exportIdx === -1 ? '' : cardSetup.slice(exportIdx, cardSetup.indexOf('\n}', exportIdx))
  if (exportBody.includes('buildTaskMd(') && exportBody.includes('autoDeliver: draftAutoDeliver.value === true')) pass('onExport 导出任务单显式带入 autoDeliver 草稿（导出与发起一致）')
  else fail('onExport 未显式带入 autoDeliver 草稿（导出任务单与草稿不一致）')
  const convIdx = cardSetup.indexOf('const conversationTaskCard = computed(')
  const convBody = convIdx === -1 ? '' : cardSetup.slice(convIdx, cardSetup.indexOf('\n}))', convIdx))
  if (convBody.includes('autoDeliver: draftAutoDeliver.value === true')) pass('conversationTaskCard 只读快照带入 autoDeliver 草稿（供会话抽屉按需展示）')
  else fail('conversationTaskCard 缺 autoDeliver 草稿字段')
}

// 12.6 附件 RPC 门面（api/client.js）：三个方法与插件侧 RPC 名一致
const clientSource = readFileSync(join(root, 'src/api/client.js'), 'utf-8')
const RPC_FACADES = [
  ['taskboardAttachmentSave', 'taskboard.attachment.save'],
  ['taskboardAttachmentGet', 'taskboard.attachment.get'],
  ['taskboardAttachmentRemove', 'taskboard.attachment.remove']
]
for (const [method, rpc] of RPC_FACADES) {
  const re = new RegExp(`${method}:\\s*\\([^)]*\\)\\s*=>\\s*amuiCall\\('${rpc.replace(/\./g, '\\.')}'`)
  if (re.test(clientSource)) pass(`client.js 门面 ${method} → ${rpc}`)
  else fail(`client.js 缺门面 ${method} → ${rpc}`)
}

// ---------- 13. 附件清盘时机（验收缺陷修复）：TaskBoard 保存成功后按差集清盘 ----------
if (/import \{ getAmuiRpc \} from '\.\.\/\.\.\/api\/client\.js'/.test(boardSetup)) {
  pass('TaskBoard 复用 api/client.js 的 getAmuiRpc 门面（照 TaskCard 写法）')
} else {
  fail('TaskBoard 未复用 getAmuiRpc 门面（附件清理必须走既有客户端）')
}
const cleanupIdx = boardSetup.indexOf('function cleanupRemovedAttachments')
const cleanupBody = cleanupIdx === -1 ? '' : boardSetup.slice(cleanupIdx, boardSetup.indexOf('\n}', cleanupIdx))
const saveBodyIdx = boardSetup.indexOf('async function onSaveCard')
const saveBody = saveBodyIdx === -1 ? '' : boardSetup.slice(saveBodyIdx, boardSetup.indexOf('\n}', saveBodyIdx))
if (/localCard\?\.attachments/.test(cleanupBody) && /input\?\.attachments/.test(cleanupBody) && /new Set\(/.test(cleanupBody)) {
  pass('清盘按差集：保存前 localCard.attachments 与入参 input.attachments 比 id 集合')
} else {
  fail('清盘未按差集计算（须比对 localCard.attachments 与 input.attachments）')
}
if (/Array\.isArray\(localCard\?\.attachments\)/.test(cleanupBody) && /removedIds\.length === 0\) return/.test(cleanupBody)) {
  pass('新建卡兜底：localCard 无 attachments 字段时差集为空直接返回（不报错）')
} else {
  fail('新建卡兜底缺失（本地占位卡没有 attachments，差集计算会抛错）')
}
if (/for \(const id of removedIds\)/.test(cleanupBody) && /await rpc\.taskboardAttachmentRemove\(id\)/.test(cleanupBody)) {
  pass('对每个被移除 id 逐个 best-effort 调 taskboardAttachmentRemove')
} else {
  fail('清盘未逐个调用 taskboardAttachmentRemove')
}
if (/console\.warn/.test(cleanupBody) && !/ElMessage\.(error|warning)/.test(cleanupBody)) {
  pass('清盘失败只 console.warn（不弹提示，不影响保存结果与成功 toast）')
} else {
  fail('清盘失败处理不对（须只 console.warn，不得弹提示干扰保存结果）')
}
const savedIdx = saveBody.indexOf('await store.saveTaskboard(input)')
const cleanupCallIdx = saveBody.indexOf('cleanupRemovedAttachments(localCard, input)')
if (savedIdx !== -1 && cleanupCallIdx !== -1 && savedIdx < cleanupCallIdx) {
  pass('清盘时机在保存成功之后（避免「文件已删、卡未保存」留下坏记录）')
} else {
  fail('清盘时机不对（必须在 await store.saveTaskboard 之后调用 cleanupRemovedAttachments）')
}
if (/清理被移除附件/.test(boardSetup) && /附件不存在/.test(boardSetup)) {
  pass('清盘逻辑带成因注释（文件先删、卡未保存会留下点下载报「附件不存在」的坏记录）')
} else {
  fail('清盘逻辑缺成因注释（同类缺陷容易被后人改回去）')
}

// ---------- 14. 摘要卡 + 编辑抽屉（2026-12-16 三轮返工） ----------
// 14.1 摘要卡形态：单行摘要结构 + emit open/save，无动作按钮与行内编辑草稿
if (/defineEmits\(\['open', 'save', 'toggle-select'\]\)/.test(cardSetupSummary) && /@click="onCardClick"/.test(cardTplSummary) && /emit\('open', props\.card\)/.test(cardSetupSummary)) {
  pass('摘要卡整卡点击走 onCardClick → 非批量模式 emit open（TaskBoard 据此打开编辑抽屉）')
} else {
  fail('摘要卡缺 open 事件接线（点击整卡应在非批量模式 emit open）')
}
if (/defineEmits\(\['open', 'save', 'toggle-select'\]\)/.test(cardSetupSummary)) pass('摘要卡 emit 契约：open/save/toggle-select（动作按钮移除，编辑在抽屉；批量模式切换勾选）')
else fail('摘要卡 emit 契约不对（应为 open/save/toggle-select）')
if (!/card-actions/.test(cardTplSummary)) pass('摘要卡无动作按钮区（摘要形态）')
else fail('摘要卡仍有 card-actions（摘要形态被破坏）')
if (!/draftTitle|draftDesc/.test(cardSetupSummary)) pass('摘要卡不持行内编辑草稿（草稿只在编辑抽屉）')
else fail('摘要卡残留编辑草稿（title/description 草稿应只在 TaskCardEditor）')
// 摘要行内容：队长头像（24）+ 标题 + 岗位徽章 + 队员重叠头像组 + 附件/会话徽章 + 最近活动时间
if (/:size="24"/.test(cardTplSummary) && /class="summary-title"/.test(cardTplSummary)) pass('摘要行含队长头像（24px）+ 标题')
else fail('摘要行缺队长头像或标题')
if (/summary-crew/.test(cardTplSummary) && /summary-crew-avatar \+ \.summary-crew-avatar\s*\{[^}]*margin-left:\s*-6px/.test(stylesSummary)) {
  pass('队员重叠头像组（负 margin 叠放）')
} else {
  fail('队员重叠头像组缺失')
}
if (/summary-meta/.test(cardTplSummary) && /summary-time/.test(cardTplSummary)) pass('摘要行含附件数/会话数徽章 + 最近活动时间')
else fail('摘要行缺徽章或时间展示')
// 14.2 drop 入队组装：摘要卡 emit save 走 buildTaskInput 纯数据版（编辑器草稿版 buildInput 与其字段一致）
if (/buildTaskInput\(props\.card/.test(cardSetupSummary)) pass('摘要卡 drop 入队走 buildTaskInput 组装保存入参（纯数据版）')
else fail('摘要卡 drop 未接 buildTaskInput（保存入参组装缺失）')
// 14.3 编辑抽屉：TaskBoard 挂单一实例，editingCard 浅拷贝快照驱动
if (/editorVisible/.test(boardSetup) && /editingCard/.test(boardSetup)) pass('编辑抽屉状态（editorVisible + editingCard）')
else fail('TaskBoard 缺编辑抽屉状态')
if (/:title="drawerTitle"/.test(boardTpl) && /size="680px"/.test(boardTpl)) pass('抽屉 680px + 动态标题（新建/编辑任务卡）')
else fail('抽屉缺 680px 宽或动态标题')
if (/:card="editingCard"/.test(boardTpl) && /:agents="agents"/.test(boardTpl) && /@save="onSaveCard"/.test(boardTpl) && /@remove="onRemoveCard"/.test(boardTpl)) {
  pass('抽屉挂 TaskCardEditor：card/agents 透传 + save/remove 中转契约不变')
} else {
  fail('抽屉内 TaskCardEditor 绑定不全（card/agents/save/remove）')
}
if (/:key="editingCard\.id \?\? 'new'"/.test(boardTpl) && /destroy-on-close/.test(boardTpl)) pass('编辑器按卡 id 强制重建（切卡草稿不串）+ destroy-on-close')
else fail('抽屉缺 :key 或 destroy-on-close（切换编辑不同卡可能串草稿）')
if (/function openEditor\(card\)/.test(boardSetup) && /\{\s*\.\.\.card\s*\}/.test(boardSetup)) pass('openEditor 浅拷贝快照（store 重拉不覆盖抽屉未保存编辑）')
else fail('openEditor 非快照模式（直绑 store 对象会覆盖抽屉草稿）')
// 14.4 保存/删除后的抽屉处理：新建关抽屉；更新且抽屉开着同一卡刷新 editingCard（快照同步入队结果等变更）
const boardSaveBody = boardSetup.slice(
  boardSetup.indexOf('async function onSaveCard'),
  boardSetup.indexOf('async function cleanupRemovedAttachments')
)
if (/editorVisible\.value = false/.test(boardSaveBody) && /\{\s*\.\.\.localCard,\s*\.\.\.saved\s*\}/.test(boardSaveBody)) {
  pass('保存成功：新建关抽屉，更新刷新 editingCard（表单同步入队结果等变更）')
} else {
  fail('保存成功后抽屉处理缺失（新建须关抽屉、更新须刷新快照）')
}
if (/editingCard\.value && editingCard\.value\.id === id/.test(boardSetup)) pass('删除成功且抽屉开着该卡时关抽屉')
else fail('删除成功未处理抽屉关闭')
// 14.5 board-list 单列：撤销二轮双列 grid，纵向列表随内容加长、不做内部滚动（整页滚动改版）
const boardStylesAll = (board.descriptor.styles ?? []).map((s) => s.content).join('\n')
const listMatch = boardStylesAll.match(/\.board-list\s*\{[^}]*\}/)
const listBlock = listMatch ? listMatch[0] : ''
if (listBlock && /display:\s*flex/.test(listBlock) && /flex-direction:\s*column/.test(listBlock) && !/grid-template-columns/.test(listBlock)) {
  pass('board-list 单列 flex（撤销双列 grid）')
} else {
  fail('board-list 布局不对（须单列 flex 且无 grid-template-columns）')
}
if (listBlock && !/overflow-y:\s*auto/.test(listBlock)) pass('列表不做内部滚动（整页滚动改版，随内容加长）')
else fail('board-list 仍有内部滚动（整页滚动改版要求随内容加长）')

// ---------- 15. 新建放置位（2026-12-16 缺陷修复）：列表顶部常驻「＋ 新建任务卡」虚线放置位 ----------
// 修复第三轮返工引入的「新任务无法拖拽入队」缺陷：新建改抽屉后遮罩挡住左栏卡片墙、抽屉内无 drop 接收区，
// 放置位点击仍走 onCreate 开抽屉，拖 agent 落上直接建卡（不走抽屉）
// 15.1 放置位位置与文案：board-list 容器内、TaskCard 列表之前
const slotIdx = boardTpl.indexOf('class="new-card-slot"')
const listTagIdx = boardTpl.indexOf('board-list')
const taskCardIdx = boardTpl.indexOf('<TaskCard')
if (slotIdx !== -1 && listTagIdx !== -1 && taskCardIdx !== -1 && slotIdx > listTagIdx && slotIdx < taskCardIdx) {
  pass('放置位常驻列表容器内第一项（board-list 内、TaskCard 之前）')
} else {
  fail('放置位位置不对（须渲染在 board-list 容器内、TaskCard 列表之前）')
}
if (boardTpl.includes('＋ 新建任务卡') && boardTpl.includes('拖 Agent 到此快速建卡，点击打开完整表单')) {
  pass('放置位文案：标题「＋ 新建任务卡」+ muted 副文案「拖 Agent 到此快速建卡，点击打开完整表单」')
} else {
  fail('放置位缺标题或副文案（居中「＋ 新建任务卡」+ 下方「拖 Agent 到此快速建卡，点击打开完整表单」）')
}
// 15.2 放置位事件接线：整卡可点击开抽屉、整卡可 drop（事件组写法照抄 TaskCard 的 is-dragover）
const slotBlock = slotIdx === -1 ? '' : boardTpl.slice(slotIdx, boardTpl.indexOf('</div>', slotIdx))
if (slotBlock.includes('@click="onCreate"')) pass('放置位点击仍开完整表单抽屉（onCreate）')
else fail('放置位点击未接 onCreate（点击仍须打开完整表单抽屉）')
if (/@dragover\.prevent="newCardDragover = true"/.test(slotBlock) && /@dragenter\.prevent="newCardDragover = true"/.test(slotBlock) && /@dragleave="newCardDragover = false"/.test(slotBlock) && /@drop\.prevent="onNewCardDrop"/.test(slotBlock)) {
  pass('放置位 drop 接线：dragover/dragenter 高亮、dragleave 复位、drop 走 onNewCardDrop（照抄 TaskCard）')
} else {
  fail('放置位 drop 接线不全（dragover/dragenter 置高亮、dragleave 复位、drop.prevent 接 onNewCardDrop）')
}
// 15.3 onNewCardDrop 契约：读 text/agent-name 空名静默、drop 复位高亮、组装后复用 onSaveCard
const dropFnIdx = boardSetup.indexOf('function onNewCardDrop')
const dropFnBody = dropFnIdx === -1 ? '' : boardSetup.slice(dropFnIdx, boardSetup.indexOf('\n}', dropFnIdx))
if (/getData\('text\/agent-name'\)/.test(dropFnBody) && /if \(!name\) return/.test(dropFnBody)) {
  pass('onNewCardDrop 读 text/agent-name（与 AgentEditor dragstart / TaskCard.onDrop 契约一致），空名静默返回')
} else {
  fail('onNewCardDrop 契约不对（须 getData text/agent-name，空名直接 return 不 toast）')
}
if (/newCardDragover\.value = false/.test(dropFnBody)) pass('onNewCardDrop 先复位放置位拖拽高亮')
else fail('onNewCardDrop 未复位拖拽高亮（drop 后 is-dragover 会残留）')
if (/ElMessage\.warning/.test(dropFnBody) && /onSaveCard\(input,\s*\{\s*attachments:\s*\[\]\s*\}\)/.test(dropFnBody)) {
  pass('onNewCardDrop 组装失败 warning 中止、成功复用 onSaveCard 保存链路（无 id 字段走新建分支）')
} else {
  fail('onNewCardDrop 未复用 onSaveCard 或缺 warning 拦截（组装失败须 warning 中止，成功走 onSaveCard(input, { attachments: [] })）')
}
// 15.4 组装纯函数 buildNewTaskDropInput：普通块导出，动态导入后断言三种队长默认场景
const boardPlain = board.descriptor.script?.content ?? ''
if (!boardPlain) {
  fail('TaskBoard 缺普通 <script> 块（buildNewTaskDropInput 必须从非 setup 块导出，供校验脚本直接 import）')
} else {
  // 剥掉相对 import（临时文件解析不到 .vue），注入 TaskCard.vue 普通块 addMember/buildTaskInput 真实源码
  // + AvatarIcon.vue 普通块的 crownVisible（保持单一事实源），拼临时 mjs 动态导入（照抄块 2 的注入模式）
  const boardBody = boardPlain.replace(/^\s*import[^\n]*\n/gm, '')
  const cardPlainForSlot = plainScript.replace(/^\s*import[^\n]*\n/gm, '')
  const avatarPlainForSlot = (parse(readFileSync(avatarPath, 'utf-8'), { filename: 'AvatarIcon.vue' }).descriptor.script?.content ?? '').trim()
  const patchedBoard = [
    `import { matchRole } from '${pathToFileURL(rolesPath).href}'`,
    avatarPlainForSlot,
    cardPlainForSlot,
    boardBody
  ].join('\n')
  const tmpBoardFile = join(tmpdir(), `verify-taskboard-newslot-${Date.now()}.mjs`)
  let boardMod = null
  try {
    writeFileSync(tmpBoardFile, patchedBoard)
    boardMod = await import(pathToFileURL(tmpBoardFile).href)
  } catch (e) {
    fail(`buildNewTaskDropInput 动态导入失败: ${e.message}`)
  } finally {
    rmSync(tmpBoardFile, { force: true })
  }
  const buildFn = boardMod?.buildNewTaskDropInput
  if (typeof buildFn !== 'function') {
    fail('buildNewTaskDropInput 不是函数（未从 TaskBoard 普通块导出）')
  } else {
    // 三场景统一契约：返回对象不含 id 字段（'id' in r 为假）——JSON.stringify 丢弃 undefined，
    // 服务端 saveTaskCard 的 !== undefined 判定走创建分支；显式 id:null 会被误判为更新（线上缺陷）
    // 场景一：正常（topAdmin 存在且 ≠ 拖入者）——队长带队，members=[topAdmin, 拖入者]
    const r1 = buildFn('队长甲', '队员乙')
    if (r1 && !('id' in r1) && r1.title === '新任务' && r1.description === '' && r1.leader === '队长甲' && Array.isArray(r1.members) && r1.members.length === 2 && r1.members[0] === '队长甲' && r1.members[1] === '队员乙' && Array.isArray(r1.attachments) && r1.attachments.length === 0) {
      pass('buildNewTaskDropInput 正常场景：topAdmin 带队，members=[topAdmin, 拖入者]，不含 id 字段')
    } else {
      fail('buildNewTaskDropInput 正常场景不对（应 leader=topAdmin、members=[topAdmin, 拖入者]、title「新任务」、不含 id 字段）')
    }
    // 场景二：topAdmin 等于拖入者——拖入者自任队长，members 去重只含自己
    const r2 = buildFn('队员乙', '队员乙')
    if (r2 && !('id' in r2) && r2.leader === '队员乙' && Array.isArray(r2.members) && r2.members.length === 1 && r2.members[0] === '队员乙') {
      pass('buildNewTaskDropInput 队长即拖入者：members 去重只含自己，不含 id 字段')
    } else {
      fail('buildNewTaskDropInput 队长等于拖入者断言失败（leader 应为拖入者，members 去重为单人，不含 id 字段）')
    }
    // 场景三：defaultLeader 为空——拖入者自任队长
    const r3 = buildFn('', '队员丙')
    if (r3 && !('id' in r3) && r3.leader === '队员丙' && Array.isArray(r3.members) && r3.members.length === 1 && r3.members[0] === '队员丙') {
      pass('buildNewTaskDropInput 无 topAdmin：拖入者自任队长，不含 id 字段')
    } else {
      fail('buildNewTaskDropInput 无队长断言失败（leader 应为拖入者自任，members 单人，不含 id 字段）')
    }
  }
}

// ---------- 16. 批量删除（2026-12-24 用户要求） ----------
// 16.1 TaskBoard 批量状态与右上角入口
if (/const batchMode = ref\(false\)/.test(boardSetup) && /const selectedIds = ref\(\[\]\)/.test(boardSetup) && /const batchDeleting = ref\(false\)/.test(boardSetup)) {
  pass('TaskBoard 批量删除状态：batchMode / selectedIds / batchDeleting')
} else {
  fail('TaskBoard 缺批量删除状态（batchMode / selectedIds / batchDeleting）')
}
const headStartIdx = boardTpl.indexOf('class="board-head"')
const headActionsIdx = boardTpl.indexOf('class="board-actions"')
const boardEmptyIdx = boardTpl.indexOf('class="board-empty"')
if (headStartIdx !== -1 && headActionsIdx > headStartIdx && (boardEmptyIdx === -1 || headActionsIdx < boardEmptyIdx)) {
  pass('批量操作区位于标题行 .board-head 内（右上角）')
} else {
  fail('批量操作区不在 .board-head 标题行内')
}
if (boardTpl.includes('批量删除') && /@click="enterBatchMode"/.test(boardTpl)) pass('右上角「批量删除」入口按钮 → enterBatchMode')
else fail('缺「批量删除」入口按钮或未接 enterBatchMode')
if (/batch-entry-btn/.test(boardTpl) && /:disabled="!displayCards\.length"/.test(boardTpl)) pass('无任务卡时「批量删除」入口禁用')
else fail('「批量删除」入口未在无任务卡时禁用')
if (boardTpl.includes('全选') && boardTpl.includes('已选 {{ selectedIds.length }}') && /删除选中 \(\{\{ selectedIds\.length \}\}\)</.test(boardTpl) && /@click="onBatchDelete"/.test(boardTpl) && /@click="exitBatchMode"/.test(boardTpl)) {
  pass('批量模式操作条：全选 + 已选数 + 删除选中(N)（onBatchDelete）+ 取消（exitBatchMode）')
} else {
  fail('批量模式操作条缺全选/已选数/删除选中(N)/取消 或未接线')
}
if (/:batch-mode="batchMode"/.test(boardTpl) && /:selected="batchMode && selectedIds\.includes\(card\.id\)"/.test(boardTpl) && /@toggle-select="toggleSelect\(card\.id\)"/.test(boardTpl)) {
  pass('TaskBoard 向 TaskCard 透传 batch-mode / selected 并接 toggle-select')
} else {
  fail('TaskCard 未绑定 batch-mode / selected / toggle-select')
}
if (/<div\s+v-if="!batchMode"\s+class="new-card-slot"/.test(boardTpl)) pass('批量模式隐藏新建放置位')
else fail('批量模式未隐藏新建放置位')
// 16.2 TaskBoard 批量交互行为
if (/function enterBatchMode\(\)[\s\S]*?batchMode\.value = true/.test(boardSetup) && /selectedIds\.value = \[\]/.test(boardSetup)) pass('enterBatchMode 清空勾选并进入批量模式')
else fail('enterBatchMode 未清空勾选或未置 batchMode')
if (/function exitBatchMode\(\)[\s\S]*?if \(batchDeleting\.value\) return[\s\S]*?batchMode\.value = false[\s\S]*?selectedIds\.value = \[\]/.test(boardSetup)) pass('exitBatchMode 删除中禁退、退出清空勾选')
else fail('exitBatchMode 缺删除中禁退或未清空勾选')
const toggleIdx = boardSetup.indexOf('function toggleSelect(')
const toggleBody = toggleIdx === -1 ? '' : boardSetup.slice(toggleIdx, boardSetup.indexOf('\n}', toggleIdx))
if (/selectedIds\.value\.indexOf\(id\)/.test(toggleBody) && /splice/.test(toggleBody) && /push/.test(toggleBody)) pass('toggleSelect 已选则移除、未选则加入')
else fail('toggleSelect 勾选切换逻辑缺失')
if (/function toggleSelectAll\(checked\)[\s\S]*?checked === false[\s\S]*?selectedIds\.value = displayCards\.value\.map/.test(boardSetup)) pass('toggleSelectAll 全选/取消全选')
else fail('toggleSelectAll 全选逻辑缺失')
// 16.3 批量删除二次确认与部分失败
const batchDelIdx = boardSetup.indexOf('async function onBatchDelete(')
const batchDelBody = batchDelIdx === -1 ? '' : boardSetup.slice(batchDelIdx, boardSetup.indexOf('\n}', batchDelIdx))
if (/ElMessageBox\.confirm/.test(batchDelBody) && /confirmButtonType: 'danger'/.test(batchDelBody) && /autofocus: false/.test(batchDelBody) && /确定删除选中的 \$\{ids\.length\} 个任务卡？删除后不可恢复/.test(batchDelBody)) {
  pass('批量删除二次确认：危险按钮 + 默认不聚焦 + 不可恢复文案')
} else {
  fail('批量删除缺二次确认或确认弹窗口径不对')
}
if (/\/\/ 取消 \/ 关闭 \/ ESC：默认取消，不执行删除/.test(batchDelBody)) pass('取消/关闭/ESC 默认取消不删除')
else fail('批量删除取消分支缺默认取消说明')
if (/for \(const id of ids\)/.test(batchDelBody) && /await store\.removeTaskboard\(id\)/.test(batchDelBody) && /failed\.push\(/.test(batchDelBody)) pass('批量删除逐个调 store.removeTaskboard 并收集失败项')
else fail('批量删除未逐个调 store.removeTaskboard 或未收集失败项')
if (/if \(failed\.length === 0\)[\s\S]*?ElMessage\.success\(`已删除 \$\{succeeded\.length\} 个任务卡`\)/.test(batchDelBody)) pass('全部成功：toast 成功数量并退出批量模式')
else fail('批量删除全部成功处理缺失')
if (/ElMessage\.warning\(`已删除 \$\{succeeded\.length\} 个，\$\{failed\.length\} 个删除失败`\)/.test(batchDelBody) && /failed\.map\(\(f\) => f\.id\)/.test(batchDelBody)) pass('部分失败：成功项移除、失败项保留勾选并提示数量')
else fail('批量删除部分失败处理缺失（须保留失败项勾选并 warning 提示成功/失败数量）')
// 16.4 TaskCard 批量模式：props / 点击分支 / 勾选框 / 展开详情 / 抖动动效
if (/batchMode: \{ type: Boolean, default: false \}/.test(cardSetupSummary) && /selected: \{ type: Boolean, default: false \}/.test(cardSetupSummary)) pass('TaskCard props 增加 batchMode / selected')
else fail('TaskCard 缺 batchMode / selected props')
if (/function onCardClick\(\)[\s\S]*?if \(props\.batchMode\)[\s\S]*?emit\('toggle-select'\)[\s\S]*?emit\('open', props\.card\)/.test(cardSetupSummary)) pass('批量模式整卡点击切换勾选、非批量照旧 emit open')
else fail('onCardClick 批量模式分支不对')
if (/function onDragOver\(\)[\s\S]*?if \(props\.batchMode\) return/.test(cardSetupSummary) && /if \(props\.batchMode\) return\s*\n\s*const name = e\.dataTransfer\.getData\('text\/agent-name'\)/.test(cardSetupSummary)) pass('批量模式禁用拖拽入队（onDragOver/onDrop 均拦截）')
else fail('批量模式未拦截拖拽入队')
if (/const membersText = computed\([\s\S]*?filter\(\(m\) => m && m !== props\.card\.leader\)/.test(cardSetupSummary) && /const createdAtText = computed\(\(\) => formatTime\(props\.card\.createdAt\)\)/.test(cardSetupSummary)) pass('展开详情数据：队员名单（排除队长）与创建时间')
else fail('展开详情缺 membersText / createdAtText')
if (/<el-checkbox[\s\S]*?v-if="batchMode"[\s\S]*?class="batch-check"[\s\S]*?@click\.stop[\s\S]*?@change="emit\('toggle-select'\)"/.test(cardTplSummary)) pass('批量模式卡片右上角勾选框（click.stop 防冒泡 + 切换勾选）')
else fail('批量模式缺右上角勾选框或事件接线')
if (/v-if="batchMode"[\s\S]*?class="task-card-detail"[\s\S]*?class="detail-desc"[\s\S]*?detail-label">队长[\s\S]*?detail-label">队员[\s\S]*?detail-label">创建时间/.test(cardTplSummary)) pass('批量模式展开多行详情卡（描述 + 队长/队员/创建时间）')
else fail('批量模式展开详情卡缺描述/队长/队员/创建时间')
if (/\.task-card\.is-batch\s*\{[^}]*animation:\s*task-batch-shake[^}]*\b1\s*;[^}]*\}/.test(stylesSummary) && !/task-batch-shake[^;]*infinite/.test(stylesSummary)) pass('批量模式抖动只播放 1 次后静止（task-batch-shake 1）')
else fail('批量模式抖动须为一次性（task-batch-shake 播放 1 次、不得 infinite）')
if (/@keyframes task-batch-shake/.test(stylesSummary) && /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.task-card\.is-batch\s*\{[^}]*animation:\s*none/.test(stylesSummary)) pass('减少动效偏好下关闭抖动')
else fail('缺少 @keyframes task-batch-shake 或 reduced-motion 关闭抖动')
if (/\.batch-check\s*\{[^}]*position:\s*absolute[^}]*top:[^}]*right:/.test(stylesSummary) && /\.task-card\.is-selected\s*\{[^}]*border-color/.test(stylesSummary)) pass('勾选框定位卡片右上角 + 选中态高亮')
else fail('勾选框定位或选中态样式缺失')

console.log(failed ? `\n${failed} 项失败` : '\nTaskBoard 拖拽任务栏全部契约断言通过')
process.exit(failed ? 1 : 0)
