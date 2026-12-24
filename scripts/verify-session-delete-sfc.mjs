// 会话任务删除入口验证：照抄 scripts/verify-briefing-sfc.mjs 的 compiler-sfc 解析模式
// 断言契约：
//   1. SessionDeleteButton.vue 与三个接入组件（AgentMatters / BriefingCard / SessionTimeline）
//      parse + compileScript + compileTemplate 零错误
//   2. SessionDeleteButton：点击阻止冒泡、确认弹窗默认取消（autofocus:false + 取消按钮 + danger 确认）、
//      确认后调 client.session.remove({ sessionID })、成功 emit deleted、失败 toast、不启用 HTML 字符串渲染
//   3. 悬停显形：按钮默认透明隐藏 + focus-visible 与触屏常显 + 父任务项 hover :deep 显形规则
//   4. 三个接入组件：模板挂 SessionDeleteButton、脚本有 onSessionDeleted 本地剔除与详情关闭处理
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const targets = [
  'src/components/session/SessionDeleteButton.vue',
  'src/components/dashboard/AgentMatters.vue',
  'src/components/workbench/BriefingCard.vue',
  'src/components/project/SessionTimeline.vue'
]

let failedCount = 0
const fail = (name) => { console.error(`FAIL: ${name}`); failedCount++ }
const pass = (name) => console.log(`PASS: ${name}`)
const assert = (cond, name) => { if (cond) pass(name); else fail(name) }

// ---------- 1. 四个 SFC 解析与编译零错误 ----------
const sources = {}
for (const rel of targets) {
  const filename = rel.split('/').pop()
  let source = ''
  try {
    source = readFileSync(join(root, rel), 'utf-8')
    pass(`组件文件存在: ${rel}`)
  } catch {
    fail(`组件文件不存在: ${rel}`)
    continue
  }
  sources[rel] = source
  const { descriptor, errors } = parse(source, { filename })
  const fileErrors = [...errors]
  if (descriptor.scriptSetup || descriptor.script) {
    try {
      compileScript(descriptor, { id: filename })
    } catch (e) {
      fileErrors.push(e)
    }
  }
  if (descriptor.template) {
    const tpl = compileTemplate({
      id: filename,
      filename,
      source: descriptor.template.content,
      compilerOptions: { mode: 'module' }
    })
    fileErrors.push(...tpl.errors)
  }
  assert(
    fileErrors.length === 0,
    `${filename} parse + compileScript + compileTemplate 零错误（${fileErrors.length} 个错误${fileErrors[0] ? `：${fileErrors[0].message}` : ''}）`
  )
}

// ---------- 2. SessionDeleteButton 契约 ----------
const btn = sources['src/components/session/SessionDeleteButton.vue'] ?? ''
assert(btn.includes('@click.stop="onDelete"'), '删除按钮点击阻止冒泡（不触发任务项打开详情）')
assert(btn.includes(':icon="Delete"'), '删除按钮使用小垃圾桶 Delete 图标')
assert(btn.includes("client.session.remove({ sessionID: props.sessionId })"), '确认后调用 client.session.remove({ sessionID })')
assert(btn.includes('autofocus: false'), '确认弹窗 autofocus:false（默认不聚焦确认按钮）')
assert(btn.includes("confirmButtonType: 'danger'"), '确认按钮 danger 红色')
assert(btn.includes("cancelButtonText: '取消'") && btn.includes("confirmButtonText: '删除'"), '确认弹窗按钮文案：取消 / 删除')
assert(btn.includes("emit('deleted', props.sessionId)"), '删除成功 emit deleted 供父组件同步列表')
assert(btn.includes('ElMessage.error('), '删除失败 toast 报错')
assert(!btn.includes('dangerouslyUseHTMLString'), '确认文案不启用 HTML 字符串渲染（标题按纯文本转义）')
assert(/opacity:\s*0/.test(btn), '删除按钮默认透明隐藏')
assert(btn.includes(':focus-visible'), '键盘聚焦时显形')
assert(btn.includes('@media (hover: none)'), '触屏无 hover 时按钮常显')

// ---------- 3. 三个接入组件契约 ----------
const parents = [
  { rel: 'src/components/dashboard/AgentMatters.vue', name: 'AgentMatters' },
  { rel: 'src/components/workbench/BriefingCard.vue', name: 'BriefingCard' },
  { rel: 'src/components/project/SessionTimeline.vue', name: 'SessionTimeline' }
]
for (const { rel, name } of parents) {
  const src = sources[rel] ?? ''
  assert(src.includes("import SessionDeleteButton from '../session/SessionDeleteButton.vue'"), `${name} import SessionDeleteButton`)
  assert(src.includes('<SessionDeleteButton'), `${name} 模板挂载 SessionDeleteButton`)
  assert(src.includes('@deleted="onSessionDeleted"'), `${name} 监听删除成功回调`)
  assert(src.includes('function onSessionDeleted('), `${name} 定义 onSessionDeleted`)
  assert(src.includes('filter((s) => s.id !== id)'), `${name} 删除成功后从本地列表剔除`)
  assert(/\.session-card:hover :deep\(\.session-delete-btn\)/.test(src), `${name} 悬停任务卡显形删除按钮样式`)
}

// AgentMatters 三处任务项都挂删除入口（收起态 / 放大态 / 全部会话）
const am = sources['src/components/dashboard/AgentMatters.vue'] ?? ''
assert((am.match(/<SessionDeleteButton/g) || []).length === 3, 'AgentMatters 三处任务项均挂删除入口')
assert(am.includes('.matter-task-item:hover :deep(.session-delete-btn)'), 'AgentMatters 收起态任务项悬停显形规则')

if (failedCount > 0) {
  console.error(`\n${failedCount} 项失败`)
  process.exit(1)
}
console.log('\nSessionDelete 全部契约断言通过')
