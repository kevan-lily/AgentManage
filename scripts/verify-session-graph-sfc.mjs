// 会话关系图页 SFC 契约校验（Node 直跑，@vue/compiler-sfc；无服务依赖）
// 运行方式：node scripts/verify-session-graph-sfc.mjs
// 覆盖：6 个组件编译零错误 + 契约断言（岗位动效 / 节点 / 画布 / 两个弹窗 / 页面）；
//       App.vue 与 router 编译零错误 + 路由与菜单高亮；无 sessionId 自动定位默认任务；关系图入口迁至首页员工事项头部
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

let passCount = 0
let failCount = 0
const assert = (cond, name) => {
  if (cond) {
    passCount += 1
    console.log(`PASS: ${name}`)
  } else {
    failCount += 1
    console.error(`FAIL: ${name}`)
    process.exitCode = 1
  }
}

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

// 读取并编译单个 SFC：返回 { src, tpl, script, errors }（errors 收集 parse 缺失 / 编译异常 / 模板错误）
function inspectSfc(relPath) {
  let src = ''
  try {
    src = readFileSync(join(root, relPath), 'utf-8')
  } catch {
    return { src: '', tpl: '', script: '', errors: ['文件不存在'], exists: false }
  }
  const errors = []
  let tpl = ''
  let script = ''
  try {
    const { descriptor, errors: parseErrors } = parse(src, { filename: relPath })
    for (const e of parseErrors || []) errors.push(e)
    try {
      const s = compileScript(descriptor, { id: relPath })
      script = s.content || ''
    } catch (e) {
      errors.push(e)
    }
    if (descriptor.template) {
      tpl = descriptor.template.content || ''
      try {
        const t = compileTemplate({
          id: relPath,
          filename: relPath,
          source: descriptor.template.content
        })
        for (const e of t.errors || []) errors.push(e)
      } catch (e) {
        errors.push(e)
      }
    }
  } catch (e) {
    errors.push(e)
  }
  return { src, tpl, script, errors, exists: true }
}

// ===== 组件编译零错误 =====

const fx = inspectSfc('src/components/session/AgentRoleFx.vue')
const roleAvatar = inspectSfc('src/components/workbench/RoleAvatar.vue')
const node = inspectSfc('src/components/session/SessionGraphNode.vue')
const canvas = inspectSfc('src/components/session/SessionGraphCanvas.vue')
const diff = inspectSfc('src/components/session/FileDiffDialog.vue')
const sub = inspectSfc('src/components/session/SubSessionDialog.vue')
const page = inspectSfc('src/components/session/SessionGraphPage.vue')
const tgf = inspectSfc('src/components/session/TaskGitFlow.vue')
const tcs = inspectSfc('src/components/session/TaskChangeSummary.vue')
const tdp = inspectSfc('src/components/session/TaskDdlPanel.vue')
const trp = inspectSfc('src/components/session/TaskReceiptPanel.vue')
const tbp = inspectSfc('src/components/session/TaskBackendPanel.vue')
const tap = inspectSfc('src/components/session/TaskArchitectDocPanel.vue')
const tdpd = inspectSfc('src/components/session/TaskDocPreviewDialog.vue')
const app = inspectSfc('src/App.vue')
const drawer = inspectSfc('src/components/workbench/SessionConversationDrawer.vue')

const routerSrc = (() => {
  try {
    return readFileSync(join(root, 'src/router/index.js'), 'utf-8')
  } catch {
    return ''
  }
})()

assert(fx.exists && fx.errors.length === 0, 'AgentRoleFx.vue 存在且 parse + compileScript + compileTemplate 零错误')
assert(node.exists && node.errors.length === 0, 'SessionGraphNode.vue 存在且编译零错误')
assert(canvas.exists && canvas.errors.length === 0, 'SessionGraphCanvas.vue 存在且编译零错误')
assert(diff.exists && diff.errors.length === 0, 'FileDiffDialog.vue 存在且编译零错误')
assert(sub.exists && sub.errors.length === 0, 'SubSessionDialog.vue 存在且编译零错误')
assert(page.exists && page.errors.length === 0, 'SessionGraphPage.vue 存在且编译零错误')
assert(tgf.exists && tgf.errors.length === 0, 'TaskGitFlow.vue（git_admin 任务明细 Git 提交流程）存在且编译零错误')
assert(tcs.exists && tcs.errors.length === 0, 'TaskChangeSummary.vue（任务明细通用变更概览）存在且编译零错误')
assert(tdp.exists && tdp.errors.length === 0, 'TaskDdlPanel.vue（DBA 任务明细 DDL 审计）存在且编译零错误')
assert(trp.exists && trp.errors.length === 0, 'TaskReceiptPanel.vue（测试/前端任务明细回执）存在且编译零错误')
assert(tbp.exists && tbp.errors.length === 0, 'TaskBackendPanel.vue（后端任务明细接口与变更）存在且编译零错误')
assert(tap.exists && tap.errors.length === 0, 'TaskArchitectDocPanel.vue（架构师任务明细设计文档）存在且编译零错误')
assert(tdpd.exists && tdpd.errors.length === 0, 'TaskDocPreviewDialog.vue（时间线输出文档预览弹窗）存在且编译零错误')
assert(app.exists && app.errors.length === 0, 'App.vue 编译零错误')
assert(drawer.exists && drawer.errors.length === 0, '会话抽屉编译零错误')
assert(routerSrc.includes("path: '/session-graph'"), 'router/index.js 存在 /session-graph 路由')

// ===== AgentRoleFx：8 类岗位专属动效 + 减弱动效规则 =====

assert(
  /class="role-fx"/.test(fx.tpl) && /'fx-' \+ fxSafe/.test(fx.tpl),
  'AgentRoleFx 根元素 role-fx 且按 fx 类型输出 fx-<类型> class'
)
for (const key of ['cto', 'frontend', 'backend', 'tester', 'dba', 'git_admin', 'architect']) {
  assert(fx.tpl.includes(`fxSafe === '${key}'`), `AgentRoleFx 含 ${key} 岗位专属分支`)
}
assert(
  /<svg v-else class="fx-svg" viewBox="0 0 48 48">/.test(fx.tpl) && /ge-dot/.test(fx.tpl),
  'AgentRoleFx 未命中岗位走 generic 通用动效分支'
)
assert(
  /const FX_LIST = \['cto', 'frontend', 'backend', 'tester', 'dba', 'git_admin', 'architect', 'generic'\]/.test(fx.src)
    && /FX_LIST\.includes\(props\.fx\)/.test(fx.src),
  'AgentRoleFx FX_LIST 8 类白名单，非法值兜底 generic'
)
assert(
  /:style="\{ '--fx-color': fxColor \}"/.test(fx.tpl)
    && /\^#\[0-9a-fA-F\]\{6\}\$/.test(fx.src)
    && /ROLE_COLORS\[fxSafe\.value\]/.test(fx.src),
  'AgentRoleFx 主色校验 #RRGGBB，非法回退岗位默认色'
)
assert(
  /:class="\['role-fx', '\?fx-' \+\s*fxSafe/.test(fx.tpl) || /'is-active': active/.test(fx.tpl),
  'AgentRoleFx 运行中 active 增强 class'
)
assert(
  /animation: sg-spin 8s linear infinite/.test(fx.src) && /animation: sg-spin-reverse 5s linear infinite/.test(fx.src),
  'AgentRoleFx 首席技术官双光环反向旋转'
)
assert(
  /animation: sg-dash 1\.6s linear infinite/.test(fx.src) && /animation: sg-bar 1\.1s ease-in-out infinite/.test(fx.src)
    && /animation: sg-spin 2\.2s linear infinite/.test(fx.src) && /animation: sg-db-flow 1\.6s ease-in-out infinite/.test(fx.src)
    && /animation: sg-dash 1\.4s linear infinite/.test(fx.src) && /animation: sg-spin 6s linear infinite/.test(fx.src)
    && /animation: sg-breathe 2s ease-in-out infinite/.test(fx.src),
  'AgentRoleFx 各岗位专属动画 keyframes 齐备'
)
assert(
  /@media \(prefers-reduced-motion: reduce\)/.test(fx.src) && /animation: none !important/.test(fx.src),
  'AgentRoleFx 遵守 prefers-reduced-motion 关闭动画'
)

// ===== RoleAvatar：岗位色头像卡片契约 =====

assert(roleAvatar.exists && roleAvatar.errors.length === 0, 'RoleAvatar 组件存在且编译零错误')
assert(
  /import AvatarIcon from '\.\/AvatarIcon\.vue'/.test(roleAvatar.src)
    && /AGENT_ROLES/.test(roleAvatar.src) && /FALLBACK_COLOR = '#90A4AE'/.test(roleAvatar.src)
    && /AvatarIcon[\s\S]{0,160}:role-key="roleKey"[\s\S]{0,80}:agent-name="agentName"[\s\S]{0,80}:size="avatarSize"[\s\S]{0,80}:working="working"/.test(roleAvatar.tpl),
  'RoleAvatar 复用 AvatarIcon 并按岗位色查表（未知岗位回退中性灰）'
)
assert(
  /roleKey: \{ type: String, default: '' \}/.test(roleAvatar.src)
    && /agentName: \{ type: String, default: '' \}/.test(roleAvatar.src)
    && /size: \{ type: Number, default: 32 \}/.test(roleAvatar.src)
    && /working: \{ type: Boolean, default: false \}/.test(roleAvatar.src)
    && /round: \{ type: Boolean, default: false \}/.test(roleAvatar.src),
  'RoleAvatar 声明 roleKey / agentName / size / working / round 属性与默认值'
)
assert(
  /Math\.round\(cardSize\.value \* 0\.76\)/.test(roleAvatar.src)
    && /Math\.round\(cardSize\.value \* 0\.3\)/.test(roleAvatar.src)
    && /props\.round \? '50%'/.test(roleAvatar.src)
    && /color-mix\(in srgb, var\(--ra-color, #90a4ae\) 55%, transparent\)/.test(roleAvatar.src)
    && /linear-gradient\([\s\S]{0,80}color-mix\(in srgb, var\(--ra-color, #90a4ae\) 14%, white\)/.test(roleAvatar.src),
  'RoleAvatar 卡片圆角为边长 30%（round 时 50% 正圆）、头像为 76%，浅渐变底与半透明岗位色边框'
)
assert(
  /\.role-avatar\.is-working::after/.test(roleAvatar.src)
    && /@keyframes ra-pulse/.test(roleAvatar.src)
    && /@media \(prefers-reduced-motion: reduce\)/.test(roleAvatar.src),
  'RoleAvatar 运行中展示岗位色脉冲光环并遵守 prefers-reduced-motion'
)

// ===== SessionGraphNode：节点卡片契约 =====

assert(
  /import RoleAvatar from '\.\.\/workbench\/RoleAvatar\.vue'/.test(node.src)
    && /import AgentRoleFx from '\.\/AgentRoleFx\.vue'/.test(node.src),
  '节点引入 RoleAvatar 与 AgentRoleFx'
)
assert(
  /:working="isWorkingLike"/.test(node.tpl) && /:size="isRoot \? 56 : 34"/.test(node.tpl),
  '节点头像运行/执行中 working 动效，根节点 56 / 子节点 34 尺寸'
)
assert(
  /class="sg-node"/.test(node.tpl) && /:class="\[isRoot \? 'is-root' : 'is-child', 'status-' \+ displayStatus/.test(node.tpl),
  '节点按根/子与 status-<展示状态> 输出 class'
)
assert(
  /role="button"/.test(node.tpl) && /tabindex="0"/.test(node.tpl) && !/:role="isRoot \? undefined/.test(node.tpl),
  '根节点与子节点卡片均可点击（role=button + tabindex=0）'
)
assert(
  /@keydown\.enter\.prevent="onOpen"/.test(node.tpl) && /@keydown\.space\.prevent="onOpen"/.test(node.tpl),
  '节点支持 Enter / Space 键盘打开'
)
assert(
  /function onOpen\(\) \{[\s\S]{0,40}emit\('open', props\.node\)[\s\S]{0,20}\}/.test(node.src)
    && !/if \(props\.isRoot\) return/.test(node.src),
  'onOpen 对根节点与子节点都 emit open（首席技术官会话可点击查看）'
)
assert(
  /点击查看首席技术官会话详情/.test(node.tpl) && /\.sg-node \{[\s\S]{0,60}cursor: pointer/.test(node.src),
  '根节点提示文案与整卡手型光标可点击'
)
assert(
  /@click\.stop="onFile\(f\)"/.test(node.tpl) && /emit\('open-file', f, props\.node\)/.test(node.src),
  '文件 chip 点击 stopPropagation 并 emit open-file（不冒泡触发节点弹窗）'
)
assert(
  /files\.value\.slice\(0, 4\)/.test(node.src) && /\+\{\{ extraFileCount \}\}/.test(node.tpl),
  '文件 chips 最多展示 4 个，超出显示 +N'
)
assert(
  /v-if="files\.length > 0"/.test(node.tpl) && /sd-/.test(node.tpl),
  '无文件不渲染文件行；chip 带文件状态色点'
)
assert(
  /GRAPH_STATUS\[s\] \? s : 'waiting'/.test(node.src) && /'st-' \+ displayStatus/.test(node.tpl),
  '节点状态非法兜底 waiting 且徽章带展示状态 class'
)
assert(
  /if \(!props\.isRoot\) return status\.value/.test(node.src)
    && /const d = props\.node\?\.displayStatus/.test(node.src)
    && /const c = props\.node\?\.ctoStatus/.test(node.src)
    && /const isWorkingLike = computed\(\(\) => displayStatus\.value === 'running' \|\| displayStatus\.value === 'executing'\)/.test(node.src)
    && /if \(displayStatus\.value === 'dispatching'\) return '↻'/.test(node.src)
    && /\.sg-status\.st-dispatching \{ color: #d97706; \}/.test(node.src)
    && /\.sg-node\.status-executing/.test(node.src),
  '首席技术官根节点展示状态优先取 displayStatus（最新子会话状态），无则回退复合状态 ctoStatus；执行中沿用运行态动效与配色'
)
assert(
  /prefers-reduced-motion: reduce/.test(node.src) && /animation: none !important/.test(node.src),
  '节点动效遵守 prefers-reduced-motion'
)

assert(
  /sg-node-head/.test(node.tpl) && /sg-time/.test(node.tpl) && /clockText\(props\.node\?\.created\)/.test(node.src),
  '节点标题行展示创建时间（时间线顺序依据）'
)

// ===== SessionGraphCanvas：任务级时间线 + 任务详情卡（2026-12-22 用户确认设计稿） =====

assert(
  /import SessionGraphNode from '\.\/SessionGraphNode\.vue'/.test(canvas.src)
    && /import RoleAvatar from '\.\.\/workbench\/RoleAvatar\.vue'/.test(canvas.src)
    && /import \{[\s\S]{0,200}buildTaskTimeline,[\s\S]{0,160}taskFailureReason,[\s\S]{0,160}taskResultText,[\s\S]{0,160}GRAPH_STATUS,[\s\S]{0,160}ROLE_LABELS,[\s\S]{0,160}formatDuration[\s\S]{0,80}from '\.\.\/\.\.\/utils\/sessionGraph\.js'/.test(canvas.src)
    && !/buildTimeStations/.test(canvas.src),
  '画布引入 SessionGraphNode、RoleAvatar 与任务时间线纯函数，移除旧时间站点依赖'
)
assert(
  /const timelineNodes = computed\(\(\) => \{[\s\S]{0,220}root && typeof root === 'object' \? \[root, \.\.\.list\] : list/.test(canvas.src)
    && /const view = computed\(\(\) => buildTaskTimeline\(timelineNodes\.value, \{ now: nowMs\.value \}\)\)/.test(canvas.src),
  '时间线节点合并首席技术官根会话与子会话，buildTaskTimeline 按创建时间计算位置与默认选中任务'
)
assert(
  /<SessionGraphNode\s+v-if="rootNode"\s+:node="rootNode"\s+:is-root="true"/.test(canvas.tpl)
    && /@open="\(n\) => emit\('open-node', n\)"/.test(canvas.tpl)
    && /@open-file="\(f, n\) => emit\('open-file', f, n\)"/.test(canvas.tpl),
  '根节点（首席技术官会话）仍用 SessionGraphNode 渲染并绑定 open-node / open-file'
)
assert(
  /class="sg-segbar"/.test(canvas.tpl) && /v-for="seg in progressSegs"/.test(canvas.tpl),
  '根会话行右侧渲染完成进度分段条'
)
assert(
  /rootLatestMessage: \{ type: Object, default: null \}/.test(canvas.src)
    && /const rootLatest = computed\(\(\) => \{/.test(canvas.src)
    && /formatListTime\(rootLatest\.value\?\.created, nowMs\.value\)/.test(canvas.src),
  '画布声明 rootLatestMessage 属性并派生根会话最新消息、时间与悬浮全文'
)
assert(
  /class="sg-root-status-area"/.test(canvas.tpl) && /<slot name="root-stats" \/>/.test(canvas.tpl)
    && canvas.tpl.indexOf('<slot name="root-stats" />') < canvas.tpl.indexOf('<span>子会话进度</span>')
    && /\.sg-root-status-area\s*\{[\s\S]{0,220}display: flex;[\s\S]{0,220}margin-left: auto;/.test(canvas.src)
    && /\.sg-root-side\s*\{[\s\S]{0,120}flex: 0 1 220px/.test(canvas.src),
  '根会话行新增 root-stats 插槽并把四态统计放在子会话进度左侧（同排靠右布局）'
)
assert(
  /class="sg-root-latest"/.test(canvas.tpl)
    && /v-if="rootLatest"/.test(canvas.tpl)
    && /\{\{ rootLatest\.roleLabel \}\}/.test(canvas.tpl)
    && /\{\{ rootLatestTime \}\}/.test(canvas.tpl)
    && /class="sg-root-latest-text sg-root-latest-md" v-html="rootLatestHtml"/.test(canvas.tpl)
    && /:title="rootLatestExpanded \? '' : rootLatestTitle"/.test(canvas.tpl)
    && /\.sg-root-latest\s*\{[\s\S]{0,160}flex: 1 1 100%/.test(canvas.src)
    && /\.sg-root-latest-text\s*\{[\s\S]{0,200}max-height: calc\(1\.6em \* 2\)/.test(canvas.src)
    && /\.sg-root-latest-role\.is-assistant\s*\{/.test(canvas.src),
  '根会话行渲染最新会话区块（角色/时间/Markdown 正文两行截断），随 rootLatestMessage 更新'
)
// ===== 2026-12-28 用户要求：最新会话正文先按 Markdown 渲染再展示 =====
assert(
  /import \{ renderMarkdown \} from '\.\.\/\.\.\/utils\/sessionMarkdown\.js'/.test(canvas.src)
    && /const rootLatestHtml = computed\(\(\) => renderMarkdown\(rootLatest\.value\?\.text \|\| ''\)\)/.test(canvas.src)
    && !/\.sg-root-latest-text\s*\{[^}]*white-space: pre-wrap/.test(canvas.src),
  '最新会话正文复用共享 renderMarkdown 渲染成 HTML 展示（与文档预览/会话消息同口径）'
)
assert(
  /\.sg-root-latest-md :deep\(p\)\s*\{/.test(canvas.src)
    && /\.sg-root-latest-md :deep\(pre\)\s*\{/.test(canvas.src)
    && /\.sg-root-latest-md :deep\(table\)\s*\{/.test(canvas.src)
    && /\.sg-root-latest-md :deep\(blockquote\)\s*\{/.test(canvas.src)
    && /html\.dark \.sg-root-latest-md :deep\(code\)\s*\{/.test(canvas.src),
  '最新会话 Markdown 排版样式（段落/代码块/表格/引用与暗色覆盖，v-html 用 :deep 命中）'
)
// ===== 2026-12-28：最新会话内容超出两行自动折叠，点一下会话展开，再点一下会话框收起（点其它位置不做操作） =====
assert(
  /ref="rootLatestTextRef"/.test(canvas.tpl)
    && /:class="\{ 'is-expandable': rootLatestOverflow, 'is-expanded': rootLatestExpanded \}"/.test(canvas.tpl)
    && /@click="toggleRootLatest"/.test(canvas.tpl)
    && /@keydown\.enter\.prevent="toggleRootLatest"/.test(canvas.tpl)
    && /@keydown\.space\.prevent="toggleRootLatest"/.test(canvas.tpl)
    && /rootLatestExpanded \? '点击收起' : '点击展开全部'/.test(canvas.tpl)
    && /\.sg-root-latest\.is-expanded \.sg-root-latest-text\s*\{[\s\S]{0,140}max-height: none/.test(canvas.src)
    && /\.sg-root-latest\.is-expandable\s*\{[\s\S]{0,80}cursor: pointer/.test(canvas.src)
    && /\.sg-root-latest\.is-expanded\s*\{[\s\S]{0,60}cursor: pointer/.test(canvas.src),
  '最新会话模板绑定 overflow/expanded 类、点击与键盘切换展开收起、提示文案与展开态解除两行高度限制样式，展开态保持手型光标'
)
assert(
  /const rootLatestOverflow = ref\(false\)/.test(canvas.src)
    && /const rootLatestExpanded = ref\(false\)/.test(canvas.src)
    && /function measureRootLatestOverflow\(\)[\s\S]{0,420}el\.scrollHeight > el\.clientHeight \+ 1/.test(canvas.src)
    && /function toggleRootLatest\(\)[\s\S]{0,160}rootLatestExpanded\.value = !rootLatestExpanded\.value/.test(canvas.src)
    && /function collapseRootLatest\(\)[\s\S]{0,120}rootLatestExpanded\.value = false/.test(canvas.src)
    && /document\.addEventListener\('keydown', onRootLatestDocKeydown\)/.test(canvas.src)
    && /document\.removeEventListener\('keydown', onRootLatestDocKeydown\)/.test(canvas.src)
    && !/onRootLatestDocClick/.test(canvas.src)
    && !/addEventListener\('click'/.test(canvas.src),
  '最新会话折叠展开逻辑：量测两行溢出、点击会话框切换展开收起、不注册全局点击折叠（点其它位置不做操作）、Esc 收起，键盘监听成对清理'
)
assert(
  !/sg-empty-hint/.test(canvas.src) && !/当前会话暂未派发子会话/.test(canvas.src)
    && !/每个任务会按派发时刻显示在时间线上/.test(canvas.src),
  '无子会话不显示空态提示（2026-12-25 用户要求去掉空态提示块）'
)
assert(
  /任务时间线/.test(canvas.tpl) && /\{\{ view\.items\.length \}\} 个任务/.test(canvas.tpl)
    && /右侧为最新任务，当天与历史任务按日期动态排布/.test(canvas.tpl),
  '时间线标题说明右侧最新、当天与历史任务按日期动态排布'
)
assert(
  /class="sg-axis"/.test(canvas.tpl)
    && !/view\.ticks/.test(canvas.tpl) && !/sg-gridline/.test(canvas.tpl)
    && !/view\.nowMarker/.test(canvas.tpl) && !/sg-nowline/.test(canvas.tpl)
    && !/sg-nowtag/.test(canvas.tpl),
  '时间线不再按小时画刻度网格与现在标记，只保留时间轴'
)
assert(
  /class="sg-dot-time"/.test(canvas.tpl) && /\{\{ it\.timeLabel \}\}/.test(canvas.tpl)
    && /v-for="it in view\.items"/.test(canvas.tpl),
  '每个任务圆点下方展示自身时间标签（按任务时间点排列）'
)
assert(
  /v-for="it in view\.items"/.test(canvas.tpl) && /class="sg-task-node"/.test(canvas.tpl)
    && /class="sg-stem"/.test(canvas.tpl) && /class="sg-dot"/.test(canvas.tpl)
    && /@click="toggleTask\(it\.index, \$event\)"/.test(canvas.tpl)
    && /:aria-pressed="it\.index === activeIndex"/.test(canvas.tpl),
  '每个任务渲染节点卡片、连接线与时间轴圆点，点击走 toggleTask 切换选中或收起'
)
assert(
  /RoleAvatar[\s\S]{0,160}:role-key="it\.node\.roleKey"[\s\S]{0,80}:agent-name="it\.node\.agent"[\s\S]{0,80}:size="26"[\s\S]{0,80}:working="it\.status === 'running'"/.test(canvas.tpl),
  '任务节点复用 RoleAvatar 岗位色头像卡片（运行中带打字动效）'
)
assert(
  /:class="\['st-' \+ it\.status, \{ 'is-active': it\.index === activeIndex, 'is-dim': isDimItem\(it\) \}\]"/.test(canvas.tpl),
  '任务节点与圆点回显状态、选中态与状态/agent 筛选置灰'
)
assert(
  /taskLatestMessages: \{ type: Object, default: \(\) => \(\{\}\) \}/.test(canvas.src)
    && /function taskLatestOf\(node\)/.test(canvas.src)
    && /function bubbleStyle\(item\)/.test(canvas.src)
    && /const hasTaskBubbles = computed\(\(\) =>/.test(canvas.src),
  '画布声明 taskLatestMessages 属性并派生气泡数据、定位与容器加高标记'
)
assert(
  /v-if="it\.status === 'running' && taskLatestOf\(it\.node\)"/.test(canvas.tpl)
    && /class="sg-task-bubble"/.test(canvas.tpl)
    && /:class="it\.side === 'up' \? 'is-up' : 'is-down'"/.test(canvas.tpl)
    && /:style="bubbleStyle\(it\)"/.test(canvas.tpl)
    && /\{\{ taskLatestOf\(it\.node\)\.text \}\}/.test(canvas.tpl)
    && /:class="'is-' \+ taskLatestOf\(it\.node\)\.role"/.test(canvas.tpl)
    && /class="sg-timeline"[\s\S]{0,60}:class="\{ 'has-bubbles': hasTaskBubbles \}"/.test(canvas.tpl),
  '运行中任务节点旁渲染会话气泡（角色徽章 + 时间 + 最新正文），上侧气泡在上/下侧气泡在下'
)
assert(
  /<button[\s\S]{0,240}class="sg-task-bubble"/.test(canvas.tpl)
    && /@click\.stop="openBubble\(it\)"/.test(canvas.tpl)
    && /function openBubble\(item\)[\s\S]{0,200}emit\('open-bubble', node\)/.test(canvas.src),
  '气泡为可点击按钮：点击阻止冒泡并透传 open-bubble 打开会话抽屉'
)
assert(
  /\.sg-timeline\.has-bubbles\s*\{[^}]*height: 316px/.test(canvas.src)
    && !/\.sg-task-bubble\s*\{[^}]*pointer-events: none;/.test(canvas.src)
    && /\.sg-task-bubble\s*\{[^}]*cursor: pointer;/.test(canvas.src)
    && /\.sg-task-bubble:hover\s*\{/.test(canvas.src)
    && /\.sg-task-bubble\s*\{[^}]*width: max-content;[^}]*min-width: 88px;[^}]*max-width: 196px;/.test(canvas.src)
    && /\.sg-bubble-text\s*\{[^}]*max-height: 45px;[^}]*-webkit-line-clamp: 3/.test(canvas.src)
    && /\.sg-task-bubble\.is-up::after\s*\{[^}]*bottom: -5px/.test(canvas.src)
    && /\.sg-task-bubble\.is-down::after\s*\{[^}]*top: -5px/.test(canvas.src)
    && /\.sg-bubble-role\.is-assistant\s*\{/.test(canvas.src),
  '气泡样式：宽度随正文自适应（最小 88px、最大 196px、最多三行 45px）、可点击（cursor:pointer 无 pointer-events:none）、上下尾巴朝向节点、时间线保留 has-bubbles 兜底高度 316px'
)
assert(
  /v-if="selectedItem"/.test(canvas.tpl) && /class="sg-task-detail"/.test(canvas.tpl)
    && /RoleAvatar[\s\S]{0,260}:size="40"/.test(canvas.tpl)
    && /\{\{ nodeTitle\(selectedItem\.node\) \}\}/.test(canvas.tpl)
    && /roleLabelOf\(selectedItem\.node\)/.test(canvas.tpl)
    && /派发 \{\{ selectedItem\.timeLabel \}\}/.test(canvas.tpl),
  '下方任务详情卡展示任务全名称、岗位头像、岗位、状态与派发时间'
)
assert(
  /<dt>任务状态<\/dt>/.test(canvas.tpl) && /<dt>执行结果<\/dt>/.test(canvas.tpl)
    && /v-if="selectedFailureReason"/.test(canvas.tpl) && /\{\{ selectedFailureReason \}\}/.test(canvas.tpl)
    && /\{\{ selectedResultText \}\}/.test(canvas.tpl)
    && !/生成的文件/.test(canvas.tpl) && !/v-for="f in selectedFiles"/.test(canvas.tpl)
    && !/sg-file-chip/.test(canvas.tpl) && !/暂无生成文件/.test(canvas.tpl),
  '详情卡展示任务状态（失败附失败原因）与执行结果，右侧「生成的文件」模块已移除'
)
assert(
  /class="sg-detail-body"/.test(canvas.tpl)
    && /<div class="sg-detail-body">\s*<dl class="sg-detail-grid">[\s\S]{0,320}<\/dl>\s*<aside class="sg-detail-recent"/.test(canvas.tpl)
    && !/sg-detail-files-panel|sg-detail-files-title|sg-detail-files"/.test(canvas.tpl)
    && !/\.sg-detail-files-panel\s*\{|\.sg-detail-files-title\s*\{|\.sg-detail-files\s*\{|\.sg-file-chip\s*\{|\.sg-detail-empty\s*\{/.test(canvas.src)
    && /\.sg-detail-body\s*\{[^}]*margin-top: 10px;/.test(canvas.src)
    && !/html\.dark \.sg-detail-files-panel|html\.dark \.sg-file-chip/.test(canvas.src),
  '生成的文件面板已移除（样式、响应式与夜间覆盖一并清理），详情主体由任务状态与最近会话两栏组成'
)
assert(
  !/class="sg-open-session"/.test(canvas.tpl) && !/class="sg-detail-foot"/.test(canvas.tpl)
    && !/class="sg-open-session"/.test(canvas.src) && !/\.sg-detail-foot\s*\{/.test(canvas.src),
  '详情卡去掉底部「查看任务会话」按钮与底部操作栏'
)
assert(
  !/class="sg-last-eye"/.test(canvas.tpl) && !/<el-icon><View \/><\/el-icon>/.test(canvas.tpl)
    && !/import \{ View \} from '@element-plus\/icons-vue'/.test(canvas.src)
    && !/\.sg-last-eye\s*\{/.test(canvas.src) && !/html\.dark \.sg-last-eye/.test(canvas.src),
  '任务详情卡头部左上角小眼睛按钮已移除（含 View 图标导入与对应样式）'
)
assert(
  /function openTaskSession\(\)[\s\S]{0,160}emit\('open-node', selectedItem\.value\.node\)/.test(canvas.src)
    && /class="sg-recent-all"[\s\S]{0,60}@click="openTaskSession"/.test(canvas.tpl)
    && /class="sg-recent-msg"[\s\S]{0,80}@click="openTaskSession"/.test(canvas.tpl)
    && !/import LastMessageDialog/.test(canvas.src) && !/<LastMessageDialog/.test(canvas.tpl)
    && !/lastDialogVisible/.test(canvas.src) && !/openLastMessage/.test(canvas.src),
  '「最近会话」面板的「查看全部」与消息项点击透传 open-node 打开任务完整会话弹窗'
)
assert(
  !/sg-last-msg/.test(canvas.tpl) && !/sg-last-text/.test(canvas.tpl) && !/\{\{ lastMessage\.text \}\}/.test(canvas.tpl)
    && !/lastMessageOf/.test(canvas.src) && !/getOpencodeClient/.test(canvas.src),
  '详情卡不直接展示消息内容，画布不直接拉消息'
)
assert(
  /class="sg-detail-recent"/.test(canvas.tpl) && /<aside class="sg-detail-recent" aria-label="最近会话">/.test(canvas.tpl)
    && /class="sg-recent-title">最近会话</.test(canvas.tpl)
    && /查看全部 →/.test(canvas.tpl),
  '详情卡右侧展示「最近会话」面板并带「查看全部 →」入口'
)
assert(
  /v-for="\(m, idx\) in selectedRecent\.list"/.test(canvas.tpl)
    && /\{\{ m\.roleLabel \}\}/.test(canvas.tpl) && /\{\{ m\.text \}\}/.test(canvas.tpl)
    && /recentTime\(m\.created\)/.test(canvas.tpl)
    && /class="sg-recent-role" :class="'is-' \+ m\.role"/.test(canvas.tpl)
    && /class="sg-recent-text"/.test(canvas.tpl),
  '最近会话逐条展示角色徽标、时间与摘要正文'
)
assert(
  /selectedRecent\.loading/.test(canvas.tpl) && /selectedRecent\.error/.test(canvas.tpl)
    && /selectedRecent\.list\.length === 0/.test(canvas.tpl)
    && /暂无会话消息/.test(canvas.tpl) && /加载中…/.test(canvas.tpl)
    && /retrySelectedRecent/.test(canvas.tpl),
  '最近会话面板覆盖加载中、加载失败重试与空态三种状态'
)
assert(
  /const selectedRecent = computed\(/.test(canvas.src)
    && /const map = props\.taskRecentMessages/.test(canvas.src)
    && /const selectedTaskId = computed\(/.test(canvas.src)
    && /function retrySelectedRecent\(\)[\s\S]{0,160}emit\('select-task', selectedItem\.value\.node\)/.test(canvas.src),
  '最近会话面板按当前选中任务 id 从 taskRecentMessages 取数，失败重试重新触发 select-task'
)
assert(
  /watch\(\s*selectedTaskId,[\s\S]{0,220}emit\('select-task', node\)[\s\S]{0,80}\{ immediate: true, flush: 'post' \}/.test(canvas.src),
  '选中任务变化时通知页面拉取该任务最近会话（首次在挂载后触发）'
)
assert(
  /\.sg-detail-body\s*\{[^}]*display: flex;[^}]*gap: 16px;/.test(canvas.src)
    && /\.sg-detail-recent\s*\{[^}]*flex: 0 0 320px;[^}]*border-left: 1px solid/.test(canvas.src)
    && /@media \(max-width: 560px\)[\s\S]{0,260}\.sg-detail-body\s*\{[^}]*flex-direction: column;/.test(canvas.src)
    && /\.sg-recent-text\s*\{[^}]*-webkit-line-clamp: 2;/.test(canvas.src),
  '详情主体恢复左右两栏，右侧最近会话栏宽 320px 并带分隔线，摘要两行截断，窄屏折成上下'
)
assert(
  /html\.dark \.sg-detail-recent\s*\{/.test(canvas.src) && /html\.dark \.sg-recent-msg\s*\{/.test(canvas.src)
    && /html\.dark \.sg-recent-text\s*\{/.test(canvas.src) && /html\.dark \.sg-recent-role\.is-assistant/.test(canvas.src),
  '最近会话面板的浅色样式均补齐夜间覆盖'
)
assert(
  /const selectedIndex = ref\(null\)/.test(canvas.src) && /const activeIndex = computed\(/.test(canvas.src)
    && /view\.value\.defaultIndex/.test(canvas.src) && /function selectTask\(index, ev\)/.test(canvas.src)
    && /selectedIndex\.value = null/.test(canvas.src),
  '画布维护选中任务索引，根会话切换时清空，失效回退默认选中任务'
)
assert(
  /@click="toggleTask\(it\.index, \$event\)"/.test(canvas.tpl)
    && /ref="detailRef"[\s\S]{0,60}class="sg-task-detail"/.test(canvas.tpl),
  '节点卡片与圆点点击传入事件，详情卡挂 detailRef 供放大展开动效测量终点'
)
assert(
  /function selectTask\(index, ev\)/.test(canvas.src)
    && /function clickedNodeRect\(ev\)/.test(canvas.src)
    && /const fromRect = clickedNodeRect\(ev\)/.test(canvas.src)
    && /nextTick\(\(\) => \{[\s\S]{0,120}scrollToItem\(index\)[\s\S]{0,80}playDetailExpand\(fromRect\)/.test(canvas.src),
  '点击节点时记录起点矩形，在选中切换后的 nextTick 播放详情卡放大展开动效'
)
assert(
  /function playDetailExpand\(fromRect\)/.test(canvas.src)
    && /function clearDetailMotion\(\)/.test(canvas.src)
    && /const ghost = el\.cloneNode\(true\)/.test(canvas.src)
    && /style\.position = 'fixed'/.test(canvas.src)
    && /document\.body\.appendChild\(ghost\)/.test(canvas.src)
    && /const dx = fromRect\.left - toRect\.left/.test(canvas.src)
    && /const sx = fromRect\.width \/ toRect\.width/.test(canvas.src)
    && /ghost\.animate\(/.test(canvas.src)
    && /scale\(\$\{sx\}, \$\{sy\}\)/.test(canvas.src)
    && /cubic-bezier\(0\.22, 1, 0\.36, 1\)/.test(canvas.src)
    && /el\.style\.visibility = 'hidden'/.test(canvas.src),
  '详情卡放大展开动效为 FLIP 克隆飞行：从节点矩形平移缩放到卡片终态，克隆挂 body 用 fixed 避开滚动容器裁剪'
)
assert(
  /matchMedia\('\(prefers-reduced-motion: reduce\)'\)\.matches/.test(canvas.src)
    && /clearDetailMotion\(\)\n\}\)/.test(canvas.src),
  '放大展开动效遵守 prefers-reduced-motion，组件卸载时清理克隆与动画'
)
assert(
  /const detailCollapsed = ref\(false\)/.test(canvas.src)
    && /if \(detailCollapsed\.value\) return -1/.test(canvas.src)
    && /function toggleTask\(index, ev\)/.test(canvas.src)
    && /selectedItem\.value && activeIndex\.value === index && !detailClosing/.test(canvas.src)
    && /collapseDetail\(index, ev\)/.test(canvas.src)
    && /function collapseDetail\(index, ev\)/.test(canvas.src)
    && /detailCollapsed\.value = true/.test(canvas.src),
  '再次点击已选中的节点收起详情卡：detailCollapsed 置收起态、activeIndex 返回 -1，toggleTask 分流展开与收起'
)
assert(
  /function selectTask\(index, ev\)[\s\S]{0,260}detailCollapsed\.value = false/.test(canvas.src)
    && /selectedIndex\.value = null\n\s+detailCollapsed\.value = false/.test(canvas.src),
  '选中任务时退出收起态；切换根会话重置收起态'
)
assert(
  /function createDetailGhost\(el, rect\)/.test(canvas.src)
    && /createDetailGhost\(el, toRect\)/.test(canvas.src)
    && /createDetailGhost\(el, cardRect\)/.test(canvas.src)
    && /duration: 300, easing: 'cubic-bezier\(0\.4, 0, 0\.2, 1\)'/.test(canvas.src)
    && /transform: `translate\(\$\{dx\}px, \$\{dy\}px\) scale\(\$\{sx\}, \$\{sy\}\)`,\n\s+opacity: 0/.test(canvas.src)
    && /detailClosing = false/.test(canvas.src),
  '收起动效复用飞行克隆构造：从详情卡位置 300ms 缩回被点击节点位置并淡出（ease-in-out），结束置收起态'
)
assert(
  /detailAnim\.onfinish = \(\) => \{[\s\S]{0,160}expandDetailHeight\(targetHeight\)/.test(canvas.src)
    && /function expandDetailHeight\(fromHeight\)/.test(canvas.src)
    && /nowRect\.height <= fromHeight \+ 4/.test(canvas.src)
    && /\{ height: fromHeight \+ 'px', boxSizing: 'border-box', overflow: 'hidden' \}/.test(canvas.src)
    && /duration: 180, easing: 'cubic-bezier\(0\.22, 1, 0\.36, 1\)'/.test(canvas.src),
  '克隆到位后若真实卡因异步数据变高，从目标高度平滑展开衔接（不跳变）'
)
assert(
  /function cardTop\(item\)/.test(canvas.src) && /function cardStyle\(item\)/.test(canvas.src)
    && /function stemStyle\(item\)/.test(canvas.src)
    && /item\.side === 'up'/.test(canvas.src) && /AXIS_Y/.test(canvas.src),
  '画布按任务 side/lane 计算卡片上下位置与连接线'
)
assert(
  /function isDimStatus\(status\)/.test(canvas.src)
    && /if \(filter === 'all' \|\| !GRAPH_STATUS\[filter\]\) return false/.test(canvas.src)
    && /return status !== filter/.test(canvas.src),
  '画布按 statusFilter 置灰不匹配状态的任务节点'
)
assert(
  /function statusText\(status\)/.test(canvas.src) && /function nodeTitle\(node\)/.test(canvas.src)
    && /function roleLabelOf\(node\)/.test(canvas.src) && /function nodeLabel\(item\)/.test(canvas.src)
    && /需处理/.test(canvas.src),
  '画布提供状态文案、标题兜底、岗位名与节点读屏文案计算'
)
assert(
  /const selectedFailureReason = computed\(/.test(canvas.src)
    && /const selectedResultText = computed\(/.test(canvas.src)
    && /const selectedFiles = computed\(/.test(canvas.src)
    && /const selectedDuration = computed\(/.test(canvas.src),
  '详情卡派生字段（耗时、失败原因、执行结果、生成文件）均由纯函数与节点数据计算'
)
assert(
  /const emit = defineEmits\(\['open-node', 'open-file', 'open-bubble', 'select-task'\]\)/.test(canvas.src)
    && /const props = defineProps\(\{[\s\S]{0,160}graph:[\s\S]{0,260}statusFilter:[\s\S]{0,120}now:/.test(canvas.src)
    && /taskRecentMessages: \{ type: Object, default: \(\) => \(\{\}\) \}/.test(canvas.src),
  '画布 defineProps / defineEmits 契约包含最近会话数据与 select-task 事件'
)
assert(
  /\.sg-timeline\s*\{/.test(canvas.src) && /\.sg-task-node\s*\{/.test(canvas.src)
    && /\.sg-task-avatar\s*\{/.test(canvas.src) && /\.sg-task-detail\s*\{/.test(canvas.src)
    && /\.sg-failure\s*\{/.test(canvas.src) && /\.sg-detail-grid\s*\{/.test(canvas.src)
    && /\.sg-detail-recent\s*\{/.test(canvas.src),
  '任务时间线、节点卡片、岗位头像容器、详情卡、最近会话面板、状态字段与失败原因样式已补齐'
)
assert(
  /prefers-reduced-motion: reduce/.test(canvas.src) && /animation: none !important/.test(canvas.src),
  '画布遵守 prefers-reduced-motion 并关闭动画'
)
assert(
  /import TaskGitFlow from '\.\/TaskGitFlow\.vue'/.test(canvas.src)
    && /<TaskGitFlow[\s\S]{0,120}v-if="selectedIsGitAdmin"[\s\S]{0,120}:directory="directory"[\s\S]{0,120}:task-id="selectedTaskId"/.test(canvas.tpl)
    && /const selectedIsGitAdmin = computed\(\(\) => \{[\s\S]{0,160}node\.roleKey === 'git_admin' \|\| node\.agent === 'git_admin'/.test(canvas.src)
    && /directory: \{ type: String, default: '' \}/.test(canvas.src),
  'git_admin 任务节点明细卡挂载 TaskGitFlow 二级入口（仅 git_admin 岗位显示，传当前项目目录与任务 id）'
)
assert(
  /:directory="rootDirectory"/.test(page.tpl) && /<SessionGraphCanvas[\s\S]{0,400}:directory="rootDirectory"[\s\S]{0,200}@open-bubble="openBubbleSession"/.test(page.tpl),
  '关系图页面把当前项目目录 rootDirectory 传给画布（Git 提交流程按当前项目过滤）'
)

// ===== TaskGitFlow：git_admin 任务明细 Git 提交流程（2026-12-23 用户要求，复用首页 GitAdminLog 逻辑） =====
assert(
  /from '\.\.\/dashboard\/GitAdminLog\.vue'/.test(tgf.script)
    && /buildProjectGroups/.test(tgf.script) && /normalizeDirectory/.test(tgf.script)
    && /shortHash/.test(tgf.script) && /formatHm/.test(tgf.script)
    && /formatMd/.test(tgf.script) && /localDateStr/.test(tgf.script)
    && /getAmuiRpc/.test(tgf.script) && /gitLogList/.test(tgf.script),
  'Git 提交流程复用首页 GitAdminLog 导出的纯函数与 gitlog.list RPC 口径'
)
assert(
  /const expanded = ref\(false\)/.test(tgf.script)
    && /@click="onToggle"/.test(tgf.tpl) && /:aria-expanded="expanded"/.test(tgf.tpl)
    && /v-if="expanded" class="tgf-panel"/.test(tgf.tpl)
    && /async function onToggle\(\)[\s\S]{0,160}expanded\.value = !expanded\.value[\s\S]{0,80}refresh\(\)/.test(tgf.script),
  'Git 流程默认收起（expanded=false），点击二级按钮后才展开并拉取数据'
)
assert(
  /const projectKey = computed\(\(\) => normalizeDirectory\(props\.directory\)\)/.test(tgf.script)
    && /groups\.value\.find\(\(g\) => normalizeDirectory\(g\.directory\) === key\)/.test(tgf.script)
    && /当前会话未记录项目目录/.test(tgf.tpl) && /当前项目暂无 git_admin 提交记录/.test(tgf.tpl),
  '按当前项目目录过滤 gitlog 分组，无目录/无记录时给出明确提示'
)
assert(
  /class="tgf-summary"/.test(tgf.tpl) && /class="tgf-timeline"/.test(tgf.tpl)
    && /group\.currentBranch/.test(tgf.tpl) && /group\.latestTag/.test(tgf.tpl) && /group\.latestCommit/.test(tgf.tpl)
    && /v-for="e in group\.entries"/.test(tgf.tpl) && /v-for="\(c, idx\) in e\.commits"/.test(tgf.tpl)
    && /已推送 →/.test(tgf.tpl) && /未推送/.test(tgf.tpl) && /有冲突/.test(tgf.tpl),
  '展开区展示当前项目汇总（分支/tag/最新提交）与提交历史时间线（推送/冲突/commit 列表）'
)
assert(
  /class="tgf-copy is-branch"[\s\S]{0,200}@click\.stop="copyValue\([^)]*'分支名'\)"/.test(tgf.tpl)
    && /class="tgf-copy is-tag"[\s\S]{0,200}@click\.stop="copyValue\([^)]*'tag'\)"/.test(tgf.tpl)
    && /navigator\.clipboard[\s\S]{0,120}writeText\(text\)/.test(tgf.script)
    && /document\.execCommand\('copy'\)/.test(tgf.script)
    && /ElMessage\.success\(`已复制\$\{label\}：\$\{text\}`\)/.test(tgf.script)
    && /ElMessage\.error\(`复制失败，请手动复制\$\{label\}：\$\{text\}`\)/.test(tgf.script),
  '分支名称与 tag 渲染为可点击按钮，点击自动复制（clipboard API + execCommand 降级 + 成败提示）'
)
assert(
  /watch\(\(\) => props\.taskId[\s\S]{0,220}expanded\.value = false[\s\S]{0,120}entries\.value = \[\]/.test(tgf.script)
    && /if \(seq !== requestSeq\) return/.test(tgf.script),
  '切换任务收起并清空旧数据，晚到旧响应按请求序号丢弃'
)
assert(
  !/ResizeObserver/.test(canvas.src) && !/layoutSessionLanes|layoutAggregatedLanes/.test(canvas.src),
  '画布不使用旧泳道布局与容器宽度测量'
)
assert(
  /\.sg-axis\s*\{[^}]*left: 21px;[^}]*right: 21px;[^}]*top: 150px;[^}]*height: 2px;[^}]*background: linear-gradient\(90deg, rgba\(191, 219, 254, 0\)[^;]+;/.test(canvas.src)
    && /class="sg-axis"/.test(canvas.tpl),
  '时间轴横线样式已补齐（left/right 21px、top 150px、蓝白渐变光轨背景）'
)
assert(
  /ref="scrollerRef" class="sg-timeline-scroll"/.test(canvas.tpl)
    && /const scrollerRef = ref\(null\)/.test(canvas.src)
    && /function scrollToLatest\(\)[\s\S]{0,200}el\.scrollLeft = Math\.max\(0, el\.scrollWidth - el\.clientWidth\)/.test(canvas.src)
    && /function scrollToItem\(index\)/.test(canvas.src)
    && /onMounted\(\(\) => \{[\s\S]{0,160}nextTick\(\(\) => \{[\s\S]{0,80}scrollToLatest\(\)/.test(canvas.src)
    && /nextTick\(\(\) => \{[\s\S]{0,80}scrollToItem\(index\)/.test(canvas.src),
  '时间线滚动容器默认滚到最右最新节点，点击任务时把选中节点滚入可视区'
)
assert(
  /右侧为最新任务，当天与历史任务按日期动态排布/.test(canvas.tpl)
    && /\.sg-timeline-scroll\s*\{[^}]*overflow-x: auto;/.test(canvas.src),
  '时间线说明为右侧最新与动态排列口径，容器支持横向滚动'
)
assert(
  (canvas.tpl.match(/v-html/g) || []).length === 1 && /v-html="rootLatestHtml"/.test(canvas.tpl),
  '画布仅最新会话正文用 v-html 渲染 Markdown（其余文本仍插值渲染）'
)

// ===== FileDiffDialog：差异弹窗契约 =====

assert(
  /import \{ parseDiffPatch \} from '\.\.\/\.\.\/utils\/sessionGraph\.js'/.test(diff.src)
    && /const parsed = computed\(\(\) => parseDiffPatch\(props\.file\?\.patch \|\| '', 600\)\)/.test(diff.src),
  'FileDiffDialog 用 parseDiffPatch 解析补丁（上限 600 行）'
)
assert(
  /v-for="\(line, i\) in parsed\.lines"/.test(diff.tpl)
    && /:class="'line-' \+ line\.type"/.test(diff.tpl)
    && /\{\{ line\.text \|\| ' ' \}\}/.test(diff.tpl),
  '补丁逐行文本插值渲染（不用 v-html）且按 line-<类型> 着色'
)
assert(
  /diff-line\.line-add/.test(diff.src) && /diff-line\.line-del/.test(diff.src)
    && /diff-line\.line-hunk/.test(diff.src) && /diff-line\.line-meta/.test(diff.src),
  '新增 / 删除 / hunk / 文件头四类行样式齐备'
)
assert(/无补丁内容/.test(diff.tpl), '空补丁提示「无补丁内容」')
assert(/补丁过长，仅展示前 600 行/.test(diff.tpl), '超长补丁截断提示')
assert(
  /width="900px"/.test(diff.tpl) && /append-to-body/.test(diff.tpl) && /destroy-on-close/.test(diff.tpl),
  '差异弹窗 900px 宽、append-to-body、destroy-on-close'
)
assert(
  /if \(s === 'added'\) return \{ text: '新增'/.test(diff.src)
    && /if \(s === 'deleted'\) return \{ text: '删除'/.test(diff.src)
    && /return \{ text: '修改'/.test(diff.src),
  '文件状态标签映射 added 新增 / deleted 删除 / modified 修改'
)

// ===== SubSessionDialog：子会话详情弹窗 =====

assert(
  /import SessionMessageFlow from '\.\.\/session\/SessionMessageFlow\.vue'/.test(sub.src)
    && /import \{ extractMessages \} from '\.\.\/\.\.\/utils\/sessionmessage\.js'/.test(sub.src)
    && /import \{ buildMessageFlow, isMessageVisible \} from '\.\.\/\.\.\/utils\/sessionMarkdown\.js'/.test(sub.src),
  'SubSessionDialog 复用 SessionMessageFlow + extractMessages + buildMessageFlow'
)
assert(
  /client\.message\.list\(\{ sessionID: sid, limit: MESSAGE_LIMIT, order: 'desc' \}\)/.test(sub.src)
    && /const MESSAGE_LIMIT = '50'/.test(sub.src),
  '消息拉取走 message.list（limit 字符串 50、order desc）'
)
assert(
  /function sortRows\(rows\)/.test(sub.src) && /time\?\.created/.test(sub.src),
  '消息按 time.created 升序排序'
)
assert(
  /<SessionMessageFlow[\s\S]{0,260}:hide-noise="hideNoise"[\s\S]{0,200}:can-pick="false"[\s\S]{0,120}:show-choices="false"/.test(sub.tpl),
  'SessionMessageFlow 绑定 hide-noise 且只读（can-pick / show-choices 为 false）'
)
assert(
  /const hideNoise = ref\(true\)/.test(sub.src) && /<el-switch v-model="hideNoise" size="small" \/>/.test(sub.tpl),
  '「隐藏思考与工具」开关默认开'
)
assert(
  /<FileDiffDialog v-model="diffVisible" :file="diffFile" \/>/.test(sub.tpl)
    && /import FileDiffDialog from '\.\/FileDiffDialog\.vue'/.test(sub.src)
    && /@click="openDiff\(f\)"/.test(sub.tpl),
  '子会话弹窗内嵌 FileDiffDialog，文件 chip 点击打开差异'
)
assert(
  /let reqSeq = 0/.test(sub.src) && /const seq = \+\+reqSeq/.test(sub.src) && /if \(seq !== reqSeq\) return/.test(sub.src),
  '消息拉取带请求序号守卫（旧响应丢弃）'
)
assert(
  /@click="loadMessages">刷新消息<\/el-button>/.test(sub.tpl) && /class="sub-error"/.test(sub.tpl),
  '弹窗含刷新消息按钮与错误重试块'
)
assert(
  /watch\(\s*\[\(\) => props\.modelValue, \(\) => props\.node\?\.id\][\s\S]{0,560}\{ immediate: true \}/.test(sub.src),
  '打开弹窗或切换节点时触发加载（多源 watch immediate，同一节点轮询不重置）'
)
assert(
  /if \(visible === prevVisible && id === prevId\) return/.test(sub.src),
  '同一节点 id 未变且弹窗保持打开时不重置消息与滚动'
)
assert(
  /<el-drawer[\s\S]{0,260}:model-value="props\.modelValue"[\s\S]{0,220}size="86%"[\s\S]{0,200}append-to-body[\s\S]{0,120}destroy-on-close/.test(sub.tpl),
  '子会话详情改为右侧宽抽屉（size 86%、append-to-body、destroy-on-close）'
)
assert(
  /direction="rtl"/.test(sub.tpl) && /class="sg-sub-drawer"/.test(sub.tpl)
    && !/<el-dialog/.test(sub.tpl) && !/<el-dialog/.test(sub.src),
  '抽屉从右侧滑出（direction rtl）且替换旧 el-dialog'
)
assert(
  /\.sub-body \{[\s\S]{0,160}flex: 1;[\s\S]{0,80}min-height: 0;[\s\S]{0,80}flex-direction: column/.test(sub.src),
  '抽屉内容区 flex:1 撑满高度'
)
assert(
  /\.sub-msgs \{[\s\S]{0,120}flex: 1;[\s\S]{0,80}min-height: 0;[\s\S]{0,80}overflow: auto/.test(sub.src)
    && !/calc\(72vh - 220px\)/.test(sub.src),
  '消息区 flex:1 自撑剩余高度内部滚动，移除旧小弹窗 calc 高度'
)
assert(
  /\.sg-sub-drawer \.el-drawer__body \{[\s\S]{0,160}display: flex;[\s\S]{0,80}flex-direction: column;[\s\S]{0,80}overflow: hidden;/.test(sub.src)
    && /\.sg-sub-drawer \.el-drawer__header \{/.test(sub.src),
  '非 scoped 块限定 .sg-sub-drawer 的抽屉 body/header 布局'
)
assert(
  /prefers-reduced-motion: reduce/.test(sub.src),
  '子会话弹窗动效遵守 prefers-reduced-motion'
)

// ===== SessionGraphPage：页面数据与轮询契约 =====

assert(
  /import SessionGraphCanvas from '\.\/SessionGraphCanvas\.vue'/.test(page.src)
    && /import SubSessionDialog from '\.\/SubSessionDialog\.vue'/.test(page.src)
    && /import FileDiffDialog from '\.\/FileDiffDialog\.vue'/.test(page.src),
  '页面引入画布与两个弹窗组件'
)
assert(
  /const POLL_MS = 5000/.test(page.src) && /setInterval\([\s\S]{0,160}POLL_MS\)/.test(page.src),
  '页面每 5 秒轮询（POLL_MS = 5000）'
)
assert(
  /client\.session\.list\(\{ parentID: sid, limit: CHILD_LIMIT \}\)/.test(page.src)
    && /const CHILD_LIMIT = 100/.test(page.src),
  '子会话列表调用 session.list 传 parentID，limit 100'
)
assert(
  /client\.session\.active\(\)/.test(page.src)
    && /activeRes\?\.data \?\? activeRes/.test(page.src),
  '调用 session.active 并兼容 data 包装 / 顶层映射两种形状'
)
assert(
  /client\.session\.diff\(\{ sessionID: id \}\)/.test(page.src) && /normalizeFiles\(res\)/.test(page.src),
  '调用 session.diff 拉文件差异并归一'
)
assert(
  /filesCache\.get\(id\)/.test(page.src) && /cached\.updated === updated/.test(page.src)
    && /filesCache\.set\(id, \{ updated, files \}\)/.test(page.src),
  'diff 按 time.updated 缓存复用（仅成功入缓存，失败下次重试）'
)
assert(
  /client\.session\.get\(\{ sessionID: sid \}\)/.test(page.src),
  '拉取根会话 session.get'
)
assert(
  /message\.list\(\{ sessionID: sid, limit: ROOT_MSG_LIMIT, order: 'desc' \}\)/.test(page.src)
    && /const ROOT_MSG_LIMIT = '8'/.test(page.src)
    && /const ROOT_MSG_MAX_CHARS = 0/.test(page.src)
    && /lastMessageOf\(msgRows, ROOT_MSG_MAX_CHARS\)/.test(page.src)
    && /:root-latest-message="rootLatestMessage"/.test(page.tpl)
    && /const rootLatestMessage = ref\(null\)/.test(page.src),
  '页面每轮轮询拉取根会话（首席技术官）最新一条会话并用 lastMessageOf 解析传给画布；ROOT_MSG_MAX_CHARS=0 不按字数截断（点击展开可见全部会话内容）'
)
assert(
  /rootLatestMessage\.value = null/.test(page.src)
    && /@session-activity="onCtoActivity"/.test(page.tpl)
    && /function onCtoActivity\(payload\)[\s\S]{0,240}loadGraph\(\)/.test(page.src),
  '切换会话重置根会话最新消息；续聊发送成功后立即刷新最新会话'
)
assert(
  /sessionStatusOf\(c, active\) === 'running'/.test(page.src)
    && /function loadRunningTaskMessages\(client, runningChildren, seq\)/.test(page.src)
    && /client\.message\.list\(\{ sessionID: child\.id, limit: RUNNING_MSG_LIMIT, order: 'desc' \}\)/.test(page.src)
    && /const RUNNING_MSG_LIMIT = '8'/.test(page.src)
    && /lastMessageOf\(rows, RUNNING_MSG_MAX_CHARS\)/.test(page.src)
    && /const taskLatestMessages = ref\(\{\}\)/.test(page.src)
    && /taskLatestMessages\.value = nextTaskMsgs/.test(page.src),
  '页面每轮轮询按 sessionStatusOf 找出运行中子会话并拉取最新消息映射传给画布气泡'
)
assert(
  /taskLatestMessages\.value = \{\}/.test(page.src)
    && /const prev = taskLatestMessages\.value/.test(page.src),
  '切换会话清空运行中任务气泡消息；单个任务读取失败保留上一轮内容'
)
assert(
  /if \(document\.hidden\) return/.test(page.src),
  '页面隐藏时跳过轮询'
)
assert(
  /onBeforeUnmount\(\(\) => \{[\s\S]{0,120}stopPolling\(\)/.test(page.src)
    && /clearInterval\(pollTimer\)/.test(page.src),
  '卸载时清理轮询定时器'
)
assert(
  /let reqSeq = 0/.test(page.src) && /const seq = \+\+reqSeq/.test(page.src)
    && /if \(seq !== reqSeq \|\| sessionId\.value !== sid\) return/.test(page.src),
  '轮询请求序号守卫丢弃晚到旧响应'
)
// 无 sessionId（首页员工事项入口进入）：自动定位默认任务（运行中首席技术官优先，其次最近创建）
assert(
  /route\.query\.sessionId/.test(page.src)
    && /function resolveDefaultSession\(\)[\s\S]{0,1400}pickDefaultRoleTask\([\s\S]{0,200}replaceSessionQuery\(picked\)/.test(page.src)
    && /resolveDefaultSession\(\)/.test(page.src)
    && /暂无可查看的首席技术官会话/.test(page.tpl)
    && /正在定位首席技术官任务/.test(page.tpl)
    && /请先在员工事项中发起或查看首席技术官任务/.test(page.tpl),
  '无 sessionId 自动定位默认首席技术官任务并 replace 路由，无结果展示空态提示'
)
assert(
  !/请从工作台会话抽屉点击「全屏」进入关系图页/.test(page.tpl),
  '无 sessionId 空态不再引导点击抽屉全屏按钮'
)
assert(
  /会话关系加载失败/.test(page.tpl) && /@click="loadGraph\(\{ initial: true \}\)">重试<\/el-button>/.test(page.tpl),
  '首屏加载失败显示错误态与重试按钮'
)
assert(
  /刷新失败，将自动重试/.test(page.src) && /hasLoaded/.test(page.src),
  '轮询失败保留旧图（脚本保留 refreshError 状态位，顶栏不再展示刷新提示）'
)
assert(
  !/sg-topbar-right/.test(page.tpl) && !/sg-refresh-info/.test(page.tpl)
    && !/>刷新<\/el-button>/.test(page.tpl) && !/onManualRefresh/.test(page.tpl),
  '顶栏已去掉刷新状态文字与手动刷新按钮（保留 5 秒自动轮询）'
)
assert(
  !/class="sg-topbar"/.test(page.tpl) && !/\.sg-topbar\s*\{/.test(page.src)
    && !/sg-title-block|sg-page-title|sg-cto-chat-btn|sg-back-btn/.test(page.tpl)
    && !/\.sg-cto-chat-btn|\.sg-page-title|\.sg-back-btn|\.sg-title-block/.test(page.src)
    && page.tpl.indexOf('class="sg-task-filter"') > 0
    && page.tpl.indexOf('class="sg-task-filter"') < page.tpl.indexOf('<SessionGraphCanvas'),
  '任务标题栏整栏移除（任务标题 + 首席技术官会话按钮 + 返回按钮），任务卡片轨道直接位于时间线画布上方'
)
assert(
  /<SessionGraphCanvas[\s\S]{0,260}:graph="graph"[\s\S]{0,80}:status-filter="statusFilter"[\s\S]{0,80}:now="nowTs"[\s\S]{0,120}:root-latest-message="rootLatestMessage"[\s\S]{0,120}:task-latest-messages="taskLatestMessages"[\s\S]{0,180}@open-node="openNode"[\s\S]{0,80}@open-file="openFile"[\s\S]{0,80}@open-bubble="openBubbleSession"[\s\S]{0,80}@select-task="onCanvasSelectTask"[\s\S]{0,80}>[\s\S]*<template #root-stats>(?=[\s\S]{0,60}v-if="hasLoaded")/.test(page.tpl),
  '画布接收 graph / statusFilter / now / rootLatestMessage / taskLatestMessages / taskRecentMessages 并接住 open-node / open-file / open-bubble / select-task，四态统计通过 root-stats 插槽传入'
)
assert(
  /const RECENT_MSG_LIMIT = '5'/.test(page.src) && /const RECENT_MSG_MAX_CHARS = 160/.test(page.src)
    && /async function loadTaskRecentMessages\(/.test(page.src)
    && /client\.message\.list\(\{ sessionID: sid, limit: RECENT_MSG_LIMIT, order: 'desc' \}\)/.test(page.src)
    && /recentMessagesOf\(rows, RECENT_MSG_MAX_CHARS, Number\(RECENT_MSG_LIMIT\)\)/.test(page.src)
    && /const taskRecentMessages = ref\(\{\}\)/.test(page.src),
  '页面按画布选中任务拉取最近 5 条会话消息并解析为最近会话列表'
)
assert(
  /function onCanvasSelectTask\(node\)[\s\S]{0,200}loadTaskRecentMessages\(id\)/.test(page.src)
    && /:task-recent-messages="taskRecentMessages"/.test(page.tpl)
    && /@select-task="onCanvasSelectTask"/.test(page.tpl),
  '页面接住画布 select-task 事件记录选中会话并拉取最近会话，结果经 taskRecentMessages 传回画布'
)
assert(
  /sessionStatusOf\(selectedNode,[\s\S]{0,120}=== 'running'[\s\S]{0,160}loadTaskRecentMessages\(selectedId, \{ force: true \}\)/.test(page.src)
    && /taskRecentMessages\.value = \{\}/.test(page.src)
    && /selectedCanvasTaskId\.value = ''/.test(page.src),
  '选中任务运行中随 5 秒轮询刷新最近会话，切会话重置缓存'
)
assert(
  page.tpl.indexOf('<template #root-stats>') > page.tpl.indexOf('<SessionGraphCanvas')
    && page.tpl.indexOf('<template #root-stats>') < page.tpl.indexOf('</SessionGraphCanvas>')
    && /class="sg-stat sg-stat-total"/.test(page.tpl.slice(page.tpl.indexOf('<template #root-stats>'), page.tpl.indexOf('</SessionGraphCanvas>'))),
  '子会话 / 四态统计按钮整体迁入画布根会话行插槽（不再留在顶部栏右侧）'
)
assert(
  /class="sg-stat sg-stat-total"/.test(page.tpl) && /@click="setStatusFilter\('all'\)"/.test(page.tpl),
  '「子会话总数」统计为按钮，点击恢复显示全部状态'
)
assert(
  /class="sg-stat st-running"[\s\S]{0,200}@click="toggleStatusFilter\('running'\)"/.test(page.tpl)
    && /class="sg-stat st-completed"[\s\S]{0,200}@click="toggleStatusFilter\('completed'\)"/.test(page.tpl)
    && /class="sg-stat st-failed"[\s\S]{0,200}@click="toggleStatusFilter\('failed'\)"/.test(page.tpl)
    && /class="sg-stat st-waiting"[\s\S]{0,200}@click="toggleStatusFilter\('waiting'\)"/.test(page.tpl),
  '四态统计徽章为可点击筛选按钮（toggleStatusFilter）'
)
assert(
  /:class="\{ 'is-active': statusFilter === 'all' \}"/.test(page.tpl)
    && /:aria-pressed="statusFilter === 'all'"/.test(page.tpl),
  '统计按钮回显当前筛选态（is-active + aria-pressed）'
)
assert(
  /const statusFilter = ref\('all'\)/.test(page.src)
    && /function toggleStatusFilter\(status\)[\s\S]{0,200}statusFilter\.value = statusFilter\.value === status \? 'all' : status/.test(page.src)
    && /function setStatusFilter\(status\)/.test(page.src),
  '页面维护 statusFilter 状态并提供切换/恢复全部函数'
)
assert(
  /function resetState\(\)[\s\S]{0,1200}statusFilter\.value = 'all'/.test(page.src),
  '切换会话或离开时重置状态筛选为全部'
)
assert(
  /节点上下分层排列，头像为执行岗位/.test(page.tpl)
    && /点击任务节点或时间点查看下方任务详情/.test(page.tpl)
    && /点击详情卡小眼睛查看任务会话/.test(page.tpl)
    && !/异常置顶区/.test(page.tpl),
  '图例文案更新为任务级时间线口径'
)
assert(
  /<SubSessionDialog v-model="dialogVisible" :node="dialogNode" \/>/.test(page.tpl)
    && /<FileDiffDialog v-model="diffVisible" :file="diffFile" \/>/.test(page.tpl),
  '页面挂载子会话详情弹窗与文件差异弹窗'
)
assert(
  /function snapshotNode\(node\)/.test(page.src) && /function openNode\(node\)/.test(page.src)
    && /dialogNode\.value = snapshotNode\(node\)/.test(page.src) && !/const activeNode = computed/.test(page.src),
  '点击节点时记录快照 dialogNode，轮询不替换弹窗节点对象'
)
assert(
  !/max-width: 1680px/.test(page.src),
  '页面取消 1680px 最大宽度限制，画布铺满主内容区'
)
assert(
  /prefers-reduced-motion: reduce/.test(page.src),
  '页面遵守 prefers-reduced-motion'
)
assert(
  /v-html/.test(page.tpl) === false,
  '页面不新增 v-html（文本全部插值渲染）'
)

// ===== 首席技术官会话按钮（2026-12-22 用户要求） =====

assert(
  /import SessionConversationDrawer from '\.\.\/workbench\/SessionConversationDrawer\.vue'/.test(page.src)
    && /<SessionConversationDrawer[\s\S]{0,260}v-model="chatVisible"[\s\S]{0,260}:session-id="chatSessionId"/.test(page.tpl)
    && /:leader-name="chatLeaderName"/.test(page.tpl) && /:leader-agent-id="chatLeaderAgentId"/.test(page.tpl),
  '页面引入并挂载 SessionConversationDrawer 用于首席技术官会话续聊与气泡任务会话查看'
)
assert(
  /const chatVisible = ref\(false\)/.test(page.src)
    && /const chatNode = ref\(null\)/.test(page.src)
    && /const ctoChatSessionId = computed\(\(\) => \{[\s\S]{0,180}r\.roleKey !== 'cto'/.test(page.src)
    && /function openCtoChat\(\)[\s\S]{0,160}chatVisible\.value = true/.test(page.src),
  '页面维护会话抽屉开关、气泡目标节点与可用根会话 id，打开函数校验后置开'
)
assert(
  !/sg-cto-chat-btn/.test(page.tpl) && !/ChatDotRound/.test(page.src) && !/<\/el-button>\s*<span>首席技术官会话<\/span>/.test(page.tpl)
    && /function openCtoChat\(\)[\s\S]{0,160}chatVisible\.value = true/.test(page.src)
    && /if \(root && node\.id && node\.id === root\.id && ctoChatSessionId\.value\) \{[\s\S]{0,80}openCtoChat\(\)/.test(page.src),
  '顶部「首席技术官会话」按钮随标题栏移除，仍可通过点击首席技术官根节点打开续聊抽屉'
)
assert(
  /:session-title="chatSessionTitle"/.test(page.tpl)
    && /:session-time="chatSessionTime"/.test(page.tpl)
    && /:directory="rootDirectory"/.test(page.tpl)
    && /const rootDirectory = computed\(\(\) => \{/.test(page.src),
  '会话抽屉绑定标题 / 发起时间（按气泡目标或根会话切换）与项目目录'
)
assert(
  /function resetState\(\)[\s\S]{0,1600}chatVisible\.value = false/.test(page.src)
    && /function resetState\(\)[\s\S]{0,1600}chatNode\.value = null/.test(page.src),
  '切换会话或离开时关闭会话抽屉并清空气泡目标'
)
assert(
  /function openNode\(node\)[\s\S]{0,420}ctoChatSessionId\.value[\s\S]{0,120}openCtoChat\(\)[\s\S]{0,160}dialogVisible\.value = true/.test(page.src),
  '点击首席技术官根节点打开与首页一致的续聊会话抽屉，子会话仍走只读详情弹窗'
)
assert(
  /function openBubbleSession\(node\)[\s\S]{0,200}chatNode\.value = snapshotNode\(node\)[\s\S]{0,80}chatVisible\.value = true/.test(page.src)
    && /const chatSessionId = computed\(\(\) => \{[\s\S]{0,200}n\.id[\s\S]{0,120}ctoChatSessionId\.value/.test(page.src),
  '点击任务气泡打开会话抽屉并记录子会话快照，sessionId 取气泡目标任务会话（自动定位到该会话）'
)

// ===== 任务筛选：首席技术官全部任务（2026-12-22 改为全部时间轨迹） =====

assert(
  /listAllRoleTasks[\s\S]{0,160}from '\.\.\/\.\.\/utils\/sessionGraph\.js'/.test(page.src)
    && /CTO_AGENT_ID/.test(page.src) && /toSessionList/.test(page.src) && /formatDuration/.test(page.src)
    && /pickDefaultRoleTask/.test(page.src),
  '页面引入 listAllRoleTasks / pickDefaultRoleTask / CTO_AGENT_ID / toSessionList / formatDuration'
)
assert(
  page.tpl.indexOf('sg-task-filter') > 0 && page.tpl.indexOf('sg-task-filter') < page.tpl.indexOf('sg-canvas-scroll'),
  '任务筛选条位于关系图谱画布头顶'
)
assert(
  /class="sg-task-filter"/.test(page.tpl) && /首席技术官 · 全部任务/.test(page.tpl),
  '筛选条标题为「首席技术官 · 全部任务」'
)
assert(
  /class="sg-project-filter"/.test(page.tpl)
    && /<el-select[\s\S]{0,220}v-model="projectFilter"[\s\S]{0,260}<el-option label="全部项目" value="" \/>[\s\S]{0,180}v-for="name in projectOptions"/.test(page.tpl)
    && page.tpl.indexOf('class="sg-project-filter"') < page.tpl.indexOf('class="sg-task-track-wrap"')
    && page.tpl.indexOf('class="sg-project-filter"') > page.tpl.indexOf('class="sg-task-filter"'),
  '任务卡片轨道上方新增项目下拉过滤（全部项目 + 任务列表项目选项）'
)
assert(
  /const projectFilter = ref\(''\)/.test(page.src)
    && /const projectOptions = computed\(\(\) => \{[\s\S]{0,420}projectName/.test(page.src)
    && /const projectFilteredTaskOptions = computed\(\(\) => \{[\s\S]{0,240}t\.projectName === key/.test(page.src)
    && /const list = projectFilteredTaskOptions\.value/.test(page.src)
    && /watch\(projectOptions, \(opts\) => \{[\s\S]{0,120}projectFilter\.value = ''/.test(page.src),
  '项目过滤状态、去重项目选项与过滤后任务列表计算落地（已选项目消失时恢复全部）'
)
assert(
  /class="sg-task-track"/.test(page.tpl) && /class="sg-task-card"/.test(page.tpl)
    && /v-for="t in visibleTaskOptions"[\s\S]{0,900}@click="onTaskCardClick\(t\.id\)"[\s\S]{0,300}@keydown\.enter\.prevent="onTaskCardClick\(t\.id\)"/.test(page.tpl)
    && /role="button"[\s\S]{0,200}tabindex="0"/.test(page.tpl),
  '任务候选渲染为横向轨道任务卡片（button 语义 div），点击走 onTaskCardClick（普通模式转 onPickTask，批量模式切勾选）'
)
assert(
  /class="sg-task-bar"/.test(page.tpl) && /RoleAvatar[\s\S]{0,200}:role-key="t\.roleKey"[\s\S]{0,160}:size="40"/.test(page.tpl)
    && /class="sg-task-card-title"/.test(page.tpl) && /v-if="t\.projectName"/.test(page.tpl)
    && /class="sg-task-pill"/.test(page.tpl) && /class="sg-task-card-time"/.test(page.tpl),
  '任务卡片含状态竖条、40px 岗位色头像卡片、标题、项目名（空则不渲染）、状态胶囊与时间'
)
assert(
  /const TASK_VISIBLE_LIMIT = 10/.test(page.src)
    && /const visibleTaskOptions = computed\([\s\S]{0,420}list\.slice\(0, TASK_VISIBLE_LIMIT\)/.test(page.src)
    && /function toggleTaskMore\(\)/.test(page.src)
    && /taskExpanded\.value = !taskExpanded\.value/.test(page.src),
  '任务默认只展示最近更新的 10 条，其余通过 visibleTaskOptions 折叠并支持 toggleTaskMore 切换'
)
assert(
  /v-if="projectFilteredTaskOptions\.length > TASK_VISIBLE_LIMIT"[\s\S]{0,520}@click="toggleTaskMore"[\s\S]{0,200}展开全部/.test(page.tpl)
    && /taskExpanded \? '收起'/.test(page.tpl) && /:aria-expanded="taskExpanded"/.test(page.tpl),
  '过滤后超过 10 条时展示「展开全部 N 条」按钮（展开后显示收起，带 aria-expanded）'
)
assert(
  /class="sg-task-track"\s+:class="\{ 'is-expanded': taskExpanded \}"/.test(page.tpl)
    && /v-if="!taskExpanded && canScrollLeft"[\s\S]{0,200}@click="scrollTrack\(-1\)"/.test(page.tpl)
    && /v-if="!taskExpanded && canScrollRight"[\s\S]{0,200}@click="scrollTrack\(1\)"/.test(page.tpl)
    && /@scroll\.passive="updateTrackArrows"/.test(page.tpl)
    && /@wheel="onTrackWheel"/.test(page.tpl)
    && /role="group"/.test(page.tpl) && /aria-label="首席技术官全部任务"/.test(page.tpl),
  '轨道支持展开态换行、两端箭头按可滚动显隐、滚动与滚轮横滑、无障碍分组标签'
)
assert(
  /function taskCardStep\(\)/.test(page.src)
    && /new ResizeObserver\(\(\) => updateTrackArrows\(\)\)/.test(page.src)
    && /prefers-reduced-motion: reduce[\s\S]{0,120}behavior: reduce \? 'auto' : 'smooth'/.test(page.src),
  '箭头步进取实测卡片宽，ResizeObserver 同步箭头显隐，减少动效时关闭平滑滚动'
)
assert(
  /function resetState\(\)[\s\S]{0,1600}chatNode\.value = null[\s\S]{0,240}\}/.test(page.src)
    && !/function resetState\(\)[\s\S]{0,1600}taskExpanded\.value = false/.test(page.src)
    && /\.sg-task-toggle\s*\{/.test(page.src)
    && /scrollActiveCardIntoView\(\)/.test(page.src),
  '切换会话不重置任务轨道展开态与箭头（保持轨道稳定不闪动），展开按钮样式与选中卡片滚入视口已补齐'
)
assert(
  /<div v-if="trackReady && !emptyAfterBatch" class="sg-task-filter" :class="\{ 'is-revealing': trackRevealing \}">/.test(page.tpl)
    && /const trackReady = ref\(false\)/.test(page.src)
    && /hasLoaded\.value = true[\s\S]{0,60}trackReady\.value = true/.test(page.src)
    && !/function resetState\(\)[\s\S]{0,1600}trackReady\.value = false/.test(page.src),
  '切换任务加载中任务卡片轨道保持渲染（trackReady 首次就绪后不复位，不随 hasLoaded 卸载）'
)
assert(
  /const trackRevealing = ref\(false\)/.test(page.src)
    && /function replayTrackReveal\(\)[\s\S]{0,320}nextTick\(\(\) => \{[\s\S]{0,120}trackRevealing\.value = true/.test(page.src)
    && /if \(trackReady\.value\) replayTrackReveal\(\)/.test(page.src)
    && /\.sg-task-filter\.is-revealing \.sg-task-card\s*\{[\s\S]{0,120}animation: sg-track-card-in/.test(page.src)
    && /@keyframes sg-track-card-in/.test(page.src),
  '切换任务时任务栏卡片从虚到实淡入（重放动画不重建 DOM，首次进入不播）'
)
assert(
  /'is-active': t\.id === selectedTaskId/.test(page.tpl)
    && /:aria-pressed="batchMode \? batchSelectedIds\.includes\(t\.id\) : t\.id === selectedTaskId"/.test(page.tpl),
  '当前查看任务卡片高亮（is-active + aria-pressed；批量模式 aria-pressed 表示勾选态）'
)
assert(
  /function replaceSessionQuery\(id\)[\s\S]{0,260}props\.embedded \? route\.path : '\/session-graph'[\s\S]{0,160}router\.replace\(\{ path, query: \{ \.\.\.route\.query, sessionId: id \} \}\)/.test(page.src)
    && /function onPickTask\(id\)[\s\S]{0,260}replaceSessionQuery\(id\)/.test(page.src),
  '切换筛选任务用 router.replace 更新 sessionId（嵌入工作台写当前路径并保留 query，不污染返回历史）'
)
assert(
  /client\.session\.list\(\{ limit: SESSION_LIMIT \}\)/.test(page.src) && /const SESSION_LIMIT = 500/.test(page.src)
    && /toSessionList\(sessionsRes\)/.test(page.src),
  '全局会话列表按 limit 500 拉取并归一（与首页员工事项同口径），供任务筛选取数'
)
// ===== 2026-12-25：任务栏（任务卡片轨道）独立 5 秒定时刷新，切换任务不联动刷新 =====
const loadGraphBody = (() => {
  const start = page.src.indexOf('async function loadGraph')
  const end = page.src.indexOf('function onManualRefresh', start)
  return start >= 0 && end > start ? page.src.slice(start, end) : ''
})()
assert(
  loadGraphBody.length > 0 && !/session\.list\(\{ limit: SESSION_LIMIT \}\)/.test(loadGraphBody)
    && !/allSessions\.value\s*=/.test(loadGraphBody) && !/sessionsPromise/.test(page.src),
  'loadGraph 不再拉取全局会话列表、不覆盖 allSessions（切换任务/关系图轮询不刷新任务栏）'
)
assert(
  /let taskPollTimer = null/.test(page.src)
    && /function loadTaskList\(\)[\s\S]{0,900}client\.session\.list\(\{ limit: SESSION_LIMIT \}\)[\s\S]{0,260}allSessions\.value = sessions[\s\S]{0,120}taskActiveMap\.value =[\s\S]{0,120}taskNowTs\.value = Date\.now\(\)/.test(page.src)
    && /catch \(e\)[\s\S]{0,160}console\.warn\('\[SessionGraphPage\] 任务栏静默刷新失败/.test(page.src),
  'loadTaskList 静默拉取会话列表与运行中映射更新任务栏（失败仅 console.warn 保留上一轮）'
)
assert(
  /function startTaskPolling\(\)[\s\S]{0,180}loadTaskList\(\)[\s\S]{0,140}taskPollTimer = setInterval\([\s\S]{0,120}if \(document\.hidden\) return[\s\S]{0,60}loadTaskList\(\)[\s\S]{0,60}POLL_MS\)/.test(page.src)
    && /function stopTaskPolling\(\)[\s\S]{0,160}clearInterval\(taskPollTimer\)/.test(page.src)
    && /onMounted\(\(\) => \{[\s\S]{0,260}startTaskPolling\(\)/.test(page.src)
    && /onBeforeUnmount\(\(\) => \{[\s\S]{0,160}stopTaskPolling\(\)/.test(page.src),
  '任务栏单独 5 秒定时刷新（挂载启动、卸载清理、页面隐藏跳过）'
)
assert(
  /const roleTasks = computed\(\(\) => listAllRoleTasks\([\s\S]{0,140}allSessions\.value[\s\S]{0,60}taskActiveMap\.value[\s\S]{0,60}CTO_AGENT_ID[\s\S]{0,60}taskNowTs\.value\s*\)\)/.test(page.src),
  'roleTasks 由 listAllRoleTasks(allSessions + taskActiveMap + CTO_AGENT_ID + taskNowTs) 计算（不限今日）'
)
assert(
  /const rootDone = t\.status === 'completed'/.test(page.src)
    && /const effStatus = rootDone \? \(childStatus \|\| t\.status\) : t\.status/.test(page.src)
    && /const running = effStatus === 'running' \|\| effStatus === 'executing'/.test(page.src)
    && /activityAt: t\.activityAt/.test(page.src)
    && /label\} · \$\{formatTaskTime\(t\.activityAt\)\}/.test(page.src)
    && /statusKey: statusKeyOfRoot\(effStatus\)/.test(page.src),
  '任务卡片区分四态（运行中耗时，其余显示状态与最后运行时间；executing 归入 running 样式 key）'
)
// ===== 2026-12-25：任务栏任务状态按该任务最新子会话状态显示（用户要求） =====
// ===== 2026-12-28 修正：根任务自身运行/失败时不被最新子会话状态覆盖，仅自身已完成时按最新子会话状态显示 =====
assert(
  /buildTaskLatestChildMap[^}]*\} from '\.\.\/\.\.\/utils\/sessionGraph\.js'/.test(page.src)
    && /const taskLatestChildMap = computed\(\(\) => buildTaskLatestChildMap\(allSessions\.value, taskActiveMap\.value, taskNowTs\.value\)\)/.test(page.src),
  '页面新增最新子会话映射（taskLatestChildMap 按任务栏独立刷新数据与当前时间计算）'
)
assert(
  /const child = childMap\[t\.id\] \|\| null/.test(page.src)
    && /const childStatus = child && GRAPH_STATUS\[child\.status\] \? child\.status : ''/.test(page.src)
    && /const effStatus = rootDone \? \(childStatus \|\| t\.status\) : t\.status/.test(page.src)
    && /hasLatestChild: !!childStatus/.test(page.src)
    && /statusLabel: running \? '执行中' : label/.test(page.src)
    && /const durationMs = !rootDone && running \? t\.durationMs : \(childStatus && running \? child\.durationMs : t\.durationMs\)/.test(page.src),
  '任务卡状态仅在任务自身已完成时取最新子会话状态（任务自身运行/失败时优先自身状态；运行中耗时按来源选取）'
)
assert(
  /if \(hit && !hit\.hasLatestChild\)/.test(page.src)
    && /const rootChild = childMap\[rootId\] \|\| null/.test(page.src)
    && /const useChild = root\.status === 'completed' && !!rootChildStatus/.test(page.src)
    && /statusKey: useChild \? rootChildStatus : statusKeyOfRoot\(rootStatus\)/.test(page.src),
  '根任务复合状态仅在无最新子会话时兜底；当前查看任务不在列表时也仅在根任务已完成时按最新子会话状态显示'
)
assert(
  /function formatTaskTime\(ts\)/.test(page.src)
    && /b\.activityAt - a\.activityAt/.test(page.src),
  '当前查看任务回退时按最后运行时间并入排序'
)
assert(
  /当前查看 · \$\{statusLabel\}/.test(page.src) && /root\.roleKey === 'cto'/.test(page.src),
  '当前查看的首席技术官任务不在全部任务列表时也保留在候选中（含状态标注）'
)
assert(
  /暂无首席技术官任务/.test(page.tpl) && !/今日暂无首席技术官任务/.test(page.tpl)
    && /sg-task-card-meta/.test(page.tpl) && /sg-task-bar/.test(page.tpl),
  '无任务时给空态提示，任务卡片带状态竖条与状态时间行'
)
assert(
  /\.sg-task-filter \{[\s\S]{0,260}border-radius: 12px/.test(page.src)
    && /\.sg-task-card\.is-active \{[\s\S]{0,120}border-color: #b8860b/.test(page.src)
    && /\.sg-task-card\.is-active::after/.test(page.src)
    && /\.sg-task-card\.st-running \.sg-task-bar \{ background: #2563eb; \}/.test(page.src)
    && /prefers-reduced-motion: reduce/.test(page.src),
  '筛选条与任务卡片（状态竖条、选中态金边与底部三角、减少动效）样式落地'
)
assert(
  /import \{[^}]*buildTaskActiveRoleMap[^}]*projectNameOfDirectory[^}]*\} from '\.\.\/\.\.\/utils\/sessionGraph\.js'/.test(page.src)
    && /const activeRoleByTask = computed\(\(\) => buildTaskActiveRoleMap\(allSessions\.value, taskActiveMap\.value\)\)/.test(page.src)
    && /projectName: projectNameOfDirectory\(directory\)/.test(page.src)
    && /function taskRoleKeyOf\(task\)/.test(page.src),
  '任务卡片接入活跃子会话岗位映射（无子会话回退任务自身岗位）与项目名口径'
)
assert(
  /\[rootForFiles, \.\.\.children\]/.test(page.src),
  '根会话文件差异与子会话一起拉取（根节点点击查看时可见文件清单）'
)
assert(
  !/class="sg-page-title"/.test(page.tpl) && !/\.sg-page-title\s*\{/.test(page.src)
    && !/sg-root-role/.test(page.tpl) && !/\.sg-root-role\s*\{/.test(page.src),
  '顶栏会话标题随任务标题栏整栏移除（根会话标题仍用于会话抽屉）'
)
assert(
  /class="sg-task-brief"/.test(page.tpl) && /class="sg-task-brief-label">任务说明<\/span>/.test(page.tpl)
    && /\{\{ taskBriefText \}\}/.test(page.tpl) && /:aria-expanded="taskBriefExpanded"/.test(page.tpl)
    && /:disabled="!taskBrief"/.test(page.tpl) && /@click="toggleTaskBrief"/.test(page.tpl)
    && /class="sg-task-brief-panel"/.test(page.tpl) && /@click="collapseTaskBrief"/.test(page.tpl)
    && /class="sg-task-brief-full"[^>]*>\{\{ taskBrief \}\}/.test(page.tpl),
  '时间线卡片顶部任务说明条可点击展开内联全文面板（带 aria-expanded、收起按钮与无说明置灰）'
)
// ===== 2026-12-24 v1.4：项目标识与任务说明移入时间线卡片顶部（用户确认） =====
assert(
  /<slot name="timeline-meta" \/>/.test(canvas.tpl)
    && canvas.tpl.indexOf('class="graph-board"') < canvas.tpl.indexOf('<slot name="timeline-meta" />')
    && canvas.tpl.indexOf('<slot name="timeline-meta" />') < canvas.tpl.indexOf('class="sg-root-row"'),
  '时间线画布卡片顶部（根会话行上方）预留 #timeline-meta 插槽'
)
assert(
  /<template #timeline-meta>/.test(page.tpl)
    && /class="sg-timeline-meta"/.test(page.tpl)
    && /class="sg-project-badge"[\s\S]{0,160}\{\{ rootDirName \}\}/.test(page.tpl)
    && page.tpl.indexOf('<template #timeline-meta>') > page.tpl.indexOf('<SessionGraphCanvas')
    && page.tpl.indexOf('<template #timeline-meta>') < page.tpl.indexOf('<template #root-stats>'),
  '页面通过 #timeline-meta 向时间线卡片顶部传入项目标识（rootDirName 徽标）与任务说明'
)
assert(
  !/class="sg-root-meta"/.test(page.tpl) && !/\.sg-root-meta\s*\{/.test(page.src)
    && page.tpl.indexOf('class="sg-task-brief"') > page.tpl.indexOf('<SessionGraphCanvas')
    && page.tpl.indexOf('class="sg-task-brief-panel"') > page.tpl.indexOf('<SessionGraphCanvas'),
  '任务标题模块（顶栏）不再包含项目标识与任务说明，二者只在时间线卡片顶部渲染'
)
assert(
  /\.sg-project-badge\s*\{[\s\S]{0,260}border: 1px solid var\(--am-border\)[\s\S]{0,120}background: var\(--am-bg-hover\)/.test(page.src)
    && /\.sg-timeline-meta\s*\{[\s\S]{0,160}margin: 0 14px 10px/.test(page.src)
    && /\.sg-task-brief-panel\s*\{[\s\S]{0,120}margin: 0 14px 12px/.test(page.src),
  '项目标识徽标复用 --am-* 变量（昼夜自适应），顶部行与全文面板对齐时间线卡片内边距'
)
assert(
  /import \{ getOpencodeClient \} from '\.\.\/\.\.\/api\/client\.js'/.test(page.src)
    && /const taskBrief = ref\(''\)/.test(page.src)
    && /const BRIEF_MSG_LIMIT = '1'/.test(page.src)
    && /client\.message\.list\(\{ sessionID: sid, limit: BRIEF_MSG_LIMIT, order: 'asc' \}\)/.test(page.src)
    && /taskBriefOfRows\(briefRows\)/.test(page.src)
    && !/taskboardList|taskCards|loadTaskCards|taskCardOfSession|getAmuiRpc/.test(page.src),
  '任务说明改为读取根会话首条用户消息（message.list order asc limit 1）解析任务单任务描述，不再读任务卡 description'
)
assert(
  /const taskBriefText = computed\(\(\) => taskBrief\.value \|\| '暂无任务说明'\)/.test(page.src)
    && /const taskBriefExpanded = ref\(false\)/.test(page.src)
    && /function toggleTaskBrief\(\)[\s\S]{0,160}taskBriefExpanded\.value = !taskBriefExpanded\.value/.test(page.src)
    && /function collapseTaskBrief\(\)[\s\S]{0,80}taskBriefExpanded\.value = false/.test(page.src)
    && /if \(e\.key === 'Escape' && taskBriefExpanded\.value\) taskBriefExpanded\.value = false/.test(page.src)
    && /if \(brief\) \{[\s\S]{0,120}taskBrief\.value = brief[\s\S]{0,80}taskBriefSessionId = sid/.test(page.src)
    && /taskBrief\.value = ''[\s\S]{0,80}taskBriefSessionId = ''[\s\S]{0,80}taskBriefExpanded\.value = false/.test(page.src),
  '任务说明按会话 id 缓存、取到后不重复拉取，未取到显示占位文案；点击/收起/Esc 控制全文面板，切换会话重置，失败保留旧值'
)

// ===== 路由与 App.vue =====

assert(
  /path: '\/session-graph'/.test(routerSrc) && /name: 'SessionGraph'/.test(routerSrc)
    && /redirect: \(to\) => \(\{ path: '\/workbench', query: to\.query \}\)/.test(routerSrc)
    && !/components\/session\/SessionGraphPage\.vue/.test(routerSrc),
  'router /session-graph 重定向到 /workbench 并保留 sessionId 查询参数（关系图不再独立成页）'
)
assert(
  /const props = defineProps\(\{[\s\S]{0,160}embedded: \{ type: Boolean, default: false \}/.test(page.src)
    && !/class="sg-back-btn"/.test(page.tpl) && !/\.sg-back-btn\s*\{/.test(page.src)
    && /:class="\{ 'is-embedded': props\.embedded \}"/.test(page.tpl)
    && /function goBack\(\)/.test(page.src),
  '顶部返回按钮随标题栏移除，empty 态仍保留返回上一页入口与 embedded 嵌入标记'
)
assert(
  /\.sg-task-brief-full \{[\s\S]{0,160}white-space: pre-wrap/.test(page.src)
    && /\.sg-task-brief-panel \{[\s\S]{0,200}background: #fffdf7/.test(page.src),
  '任务说明全文面板样式就位（折行、限高滚动、内联不遮挡）'
)
assert(
  /const activeMenu = computed\(\(\) => \{\s*return route\.path\.replace\('\/', ''\) \|\| 'dashboard'\s*\}\)/.test(app.src),
  'App.vue 保留 activeMenu 计算'
)
assert(
  /'session-graph': \{ title: '会话关系图', icon: Connection \}/.test(app.src),
  'App.vue pageConfigs 增加 session-graph 标题与图标'
)
assert(
  /if \(activeMenu\.value === 'session-graph'\) return 'workbench'/.test(app.src),
  'App.vue menuActive 将 session-graph 归一高亮工作台'
)
assert(
  /Connection/.test(app.src),
  'App.vue 已导入 Connection 图标'
)

// ===== 会话关系图入口：从抽屉全屏按钮迁至首页员工事项头部（2026-12-21 用户要求）=====

assert(
  !/openGraphPage/.test(drawer.src)
    && !/@click="openGraphPage"/.test(drawer.tpl)
    && !/全屏<\/el-button>/.test(drawer.tpl)
    && !/useRouter/.test(drawer.src),
  '会话抽屉不再提供全屏按钮与 /session-graph 跳转'
)
assert(
  /const drawerSize = '76%'/.test(drawer.src)
    && !/toggleFullscreen/.test(drawer.src)
    && !/fullscreen\.value/.test(drawer.src),
  '抽屉宽度固定 76%，移除全屏宽度切换状态'
)
const mattersSrc = (() => {
  try {
    return readFileSync(join(root, 'src/components/dashboard/AgentMatters.vue'), 'utf-8')
  } catch {
    return ''
  }
})()
const headerActions = (() => {
  const start = mattersSrc.indexOf('class="header-actions"')
  if (start < 0) return ''
  const end = mattersSrc.indexOf('</div>', start)
  return end > start ? mattersSrc.slice(start, end) : mattersSrc.slice(start)
})()
assert(
  /function goSessionGraph\(\)[\s\S]{0,120}router\.push\('\/session-graph'\)/.test(mattersSrc)
    && /@click="goSessionGraph"/.test(headerActions),
  '员工事项头部会话关系图按钮点击 goSessionGraph 跳转 /session-graph'
)
assert(
  headerActions.indexOf('查看全部') >= 0
    && headerActions.indexOf('会话关系图') > headerActions.indexOf('查看全部')
    && headerActions.indexOf('会话关系图') < headerActions.indexOf('刷新'),
  '会话关系图入口位于「查看全部」与「刷新」之间'
)

// ===== 任务明细岗位专项面板（2026-12-23 用户确认：通用变更概览 + 各岗位二级入口） =====
assert(
  /import \{ taskPanelKeyOf \} from '\.\.\/\.\.\/utils\/taskDetailPanels\.js'/.test(canvas.script)
    && /const selectedPanelKey = computed\(\(\) => taskPanelKeyOf\(selectedItem\.value\?\.node\?\.roleKey\)\)/.test(canvas.script)
    && /const receiptMode = computed\(\(\) => \(selectedItem\.value\?\.node\?\.roleKey === 'frontend' \? 'frontend' : 'tester'\)\)/.test(canvas.script)
    && /function openSelectedFile\(f\)[\s\S]{0,120}emit\('open-file', f, selectedItem\.value\.node\)/.test(canvas.script),
  '画布通过 taskDetailPanels 注册表解析岗位面板 key，并提供回执模式与文件差异透传'
)
assert(
  /<TaskChangeSummary :files="selectedFiles" \/>/.test(canvas.tpl)
    && /<TaskDdlPanel[\s\S]{0,160}v-else-if="selectedPanelKey === 'ddl'"[\s\S]{0,200}:task-id="selectedTaskId"[\s\S]{0,120}:created="selectedItem\.node\.created"[\s\S]{0,120}:updated="selectedItem\.node\.updated"/.test(canvas.tpl)
    && /<TaskReceiptPanel[\s\S]{0,160}v-else-if="selectedPanelKey === 'receipt'"[\s\S]{0,220}:mode="receiptMode"[\s\S]{0,120}@open-file="openSelectedFile"/.test(canvas.tpl)
    && /<TaskBackendPanel[\s\S]{0,160}v-else-if="selectedPanelKey === 'backend-change'"[\s\S]{0,160}:files="selectedFiles"[\s\S]{0,120}@open-file="openSelectedFile"/.test(canvas.tpl)
    && /<TaskArchitectDocPanel[\s\S]{0,160}v-else-if="selectedPanelKey === 'docs'"[\s\S]{0,220}:directory="directory"[\s\S]{0,120}@open-file="openSelectedFile"/.test(canvas.tpl),
  '明细卡挂载通用变更概览与四类岗位专项面板（DBA / 测试与前端 / 后端 / 架构师），git_admin 保留原有分支'
)
assert(
  /import \{ buildChangeSummary \} from '\.\.\/\.\.\/utils\/taskDetailPanels\.js'/.test(tcs.script)
    && /class="tcs"/.test(tcs.tpl) && /summary\.fileCount/.test(tcs.tpl)
    && /summary\.additions/.test(tcs.tpl) && /summary\.deletions/.test(tcs.tpl)
    && /v-for="c in summary\.categories"/.test(tcs.tpl) && /本次任务无文件变更/.test(tcs.tpl),
  'TaskChangeSummary 直接读 node.files 统计文件数 / 增删行 / 分类，零请求'
)
assert(
  /from '\.\.\/dashboard\/DdlAuditCard\.vue'/.test(tdp.script)
    && /matchDdlEntries/.test(tdp.script) && /ddlDisplaySummary/.test(tdp.script) && /ddlSqlStatements/.test(tdp.script)
    && /ddlList\(\{ agent: 'db_admin', limit: 100 \}\)/.test(tdp.script)
    && /const expanded = ref\(false\)/.test(tdp.script) && /@click="onToggle"/.test(tdp.tpl)
    && /:aria-expanded="expanded"/.test(tdp.tpl) && /v-if="expanded" class="tdp-panel"/.test(tdp.tpl),
  'TaskDdlPanel 默认收起，点开才调 ddlList（agent=db_admin），复用 DdlAuditCard 摘要与 SQL 提取纯函数'
)
assert(
  /const matchedResult = computed\(\(\) =>[\s\S]{0,240}matchDdlEntries\(/.test(tdp.script)
    && /const matched = computed\(\(\) => matchedResult\.value\.entries\)/.test(tdp.script)
    && /const inferred = computed\(\(\) => matchedResult\.value\.inferred\)/.test(tdp.script)
    && /v-if="matched\.length"/.test(tdp.tpl) && /v-for="e in matched"/.test(tdp.tpl),
  'TaskDdlPanel 匹配结果拆成数组（matched）与推断标记（inferred），列表不会把对象当数组误判为空'
)
assert(
  /watch\(\(\) => props\.taskId[\s\S]{0,200}expanded\.value = false[\s\S]{0,120}entries\.value = \[\]/.test(tdp.script)
    && /if \(seq !== requestSeq\) return/.test(tdp.script)
    && /navigator\.clipboard|copyText/.test(tdp.script)
    && /按时间窗匹配/.test(tdp.tpl) && /原始命令（已做密码遮蔽）/.test(tdp.tpl)
    && /ddlDisplaySummary\(e\)/.test(tdp.tpl) && /v-for="\(s, i\) in ddlSqlStatements\(e\)"/.test(tdp.tpl)
    && /copySql\(e\)/.test(tdp.tpl) && /未执行 SQL/.test(tdp.tpl),
  'TaskDdlPanel 切换任务收起清空、请求序号守卫，列表展示 SQL 语句（无 SQL 标注未执行）并可复制'
)
assert(
  /getOpencodeClient[\s\S]{0,60}from '\.\.\/\.\.\/api\/client\.js'/.test(trp.script)
    && /client\.message\.list\(\{ sessionID: sid, limit: '20', order: 'desc' \}\)/.test(trp.script)
    && /latestAssistantReceipt/.test(trp.script) && /parseReceiptText/.test(trp.script)
    && /const expanded = ref\(false\)/.test(trp.script) && /v-if="expanded" class="trp-panel"/.test(trp.tpl),
  'TaskReceiptPanel 默认收起，点开才拉最近消息并用 latestAssistantReceipt / parseReceiptText 生成回执'
)
assert(
  /props\.mode === 'frontend' \? '校验与组件' : '验证回执'/.test(trp.script)
    && trp.script.includes('verify-[^/]+') && trp.script.includes('.vue$/i')
    && /v-for="f in componentFiles"/.test(trp.tpl) && /v-for="f in scriptFiles"/.test(trp.tpl)
    && /@click="openFile\(f\)"/.test(trp.tpl)
    && /PASS \{\{ parsed\.passCount \}\}/.test(trp.tpl) && /FAIL \{\{ parsed\.failCount \}\}/.test(trp.tpl)
    && /v-for="\(line, idx\) in parsed\.failures"/.test(trp.tpl),
  'TaskReceiptPanel 前端模式列出改动组件与校验脚本（点击看差异），测试/前端均展示 PASS/FAIL 计数与失败条目'
)
assert(
  /import \{ renderMarkdown \} from '\.\.\/\.\.\/utils\/sessionMarkdown\.js'/.test(trp.script)
    && /const receiptHtml = computed\(\(\) => renderMarkdown\(receiptExcerpt\.value\)\)/.test(trp.script)
    && /class="trp-receipt trp-md"[^>]*v-html="receiptHtml"/.test(trp.tpl),
  'TaskReceiptPanel 验证回执默认用 renderMarkdown 渲染为 Markdown 正文（v-html 输出 receiptHtml）'
)
assert(
  /classifyFilePath/.test(tbp.script) && /extractRouteCandidates/.test(tbp.script)
    && /const expanded = ref\(false\)/.test(tbp.script) && /@click="expanded = !expanded"/.test(tbp.tpl)
    && /v-if="expanded" class="tbp-panel"/.test(tbp.tpl)
    && /v-for="\(r, idx\) in routes"/.test(tbp.tpl) && /路由声明候选（来自新增代码行）/.test(tbp.tpl)
    && /v-for="item in fileItems"/.test(tbp.tpl) && /@click="emit\('open-file', item\.raw\)"/.test(tbp.tpl),
  'TaskBackendPanel 默认收起，展示新增行路由候选与分类改动文件清单，点击文件打开差异'
)
assert(
  /getAmuiRpc/.test(tap.script) && /docsTree\(\)/.test(tap.script)
    && /docsOpen\(doc\.rootId, doc\.path\)/.test(tap.script)
    && /extractMarkdownOutline/.test(tap.script) && /filterProjectDocs/.test(tap.script)
    && /const expanded = ref\(false\)/.test(tap.script) && /@click="onToggle"/.test(tap.tpl)
    && /v-if="expanded" class="tap-panel"/.test(tap.tpl)
    && /本次任务无 Markdown 文档产出/.test(tap.tpl) && /方案文档目录候选/.test(tap.tpl),
  'TaskArchitectDocPanel 默认收起，展示本次 Markdown 大纲与方案文档目录候选（docs.tree 匹配项目名，docs.open 本机打开）'
)
assert(
  /watch\(\(\) => props\.taskId/.test(trp.script) && /requestSeq \+= 1/.test(trp.script)
    && /watch\(\(\) => props\.taskId/.test(tbp.script) && /expanded\.value = false/.test(tbp.script)
    && /watch\(\(\) => props\.taskId/.test(tap.script) && /docGroups\.value = \[\]/.test(tap.script),
  '三类岗位面板切换任务节点均自动收起并清空旧数据（回执 / 文档带请求序号守卫）'
)
// ===== 2026-12-24：时间线输出文档泳道——文档预览弹窗 TaskDocPreviewDialog =====
assert(
  /getOpencodeClient/.test(tdpd.script) && /renderMarkdown/.test(tdpd.script)
    && /client\.file\.read\(\{ path:/.test(tdpd.script),
  'TaskDocPreviewDialog 复用 OpenCode 客户端 client.file.read 读取文档并用 renderMarkdown 渲染'
)
assert(
  /modelValue: \{ type: Boolean/.test(tdpd.script) && /directory: \{ type: String/.test(tdpd.script)
    && /docs: \{ type: Array/.test(tdpd.script) && /initialIndex: \{ type: Number/.test(tdpd.script)
    && /emits: \['update:modelValue'\]/.test(tdpd.script),
  'TaskDocPreviewDialog 入参 modelValue/directory/docs/initialIndex 齐全，关闭走 update:modelValue'
)
assert(
  /previewSeq \+= 1|const seq = \+\+previewSeq/.test(tdpd.script) && /seq !== previewSeq\) return/.test(tdpd.script),
  'TaskDocPreviewDialog 请求序号守卫：连续切换文档只接受最后一次响应'
)
assert(
  /加载中…/.test(tdpd.src) && /读取失败：/.test(tdpd.src) && /暂无文档/.test(tdpd.src),
  'TaskDocPreviewDialog 加载中 / 读取失败 / 空文档三类状态文案齐全'
)
assert(
  /复制路径/.test(tdpd.tpl) && /copyText\(/.test(tdpd.script) && /ElMessage\.warning/.test(tdpd.script),
  'TaskDocPreviewDialog 提供「复制路径」（clipboard API 复用 copyText，失败 ElMessage.warning）'
)
assert(
  /absPathOf[\s\S]{0,200}replace\(\/\\\+ \$\/, ''\)/.test(tdpd.script) || (/startsWith\('\/'\)/.test(tdpd.script) && /replace\(/.test(tdpd.script)),
  'TaskDocPreviewDialog absPath 拼接：绝对路径直接用，相对路径 directory 去尾斜杠后拼接'
)
assert(
  /html\.dark \.tdpd-/.test(tdpd.src),
  'TaskDocPreviewDialog 新增样式带 html.dark 暗色变量覆盖'
)
// ===== 任务时间线左上角 agent 迷你头像与子任务数（2026-12-24 用户要求） =====
assert(
  /groupAgentsOfTask/.test(canvas.src) && /const agentGroups = computed\(\(\) => groupAgentsOfTask\(timelineNodes\.value\)\)/.test(canvas.src),
  '画布用纯函数 groupAgentsOfTask 按 agent 统计本次任务任务数（含首席技术官根会话）'
)
assert(
  /class="sg-timeline-hd-left"/.test(canvas.tpl)
    && /class="sg-agent-strip"/.test(canvas.tpl)
    && /v-for="g in agentGroups"/.test(canvas.tpl)
    && /<RoleAvatar :role-key="g\.roleKey" :agent-name="g\.agent" :size="22" :working="g\.running > 0" :round="true" \/>/.test(canvas.tpl)
    && /\{\{ g\.count \}\}/.test(canvas.tpl)
    && canvas.tpl.indexOf('class="sg-timeline-hd-left"') < canvas.tpl.indexOf('class="sg-timeline-sub"'),
  '时间线标题行左侧渲染本次任务各 agent 小头像（迷你头像 + 子任务数角标），复用 RoleAvatar'
)
assert(
  /:title="agentMiniTitle\(g\)"/.test(canvas.tpl) && /:aria-label="agentGroupTitle\(g\)"/.test(canvas.tpl)
    && /本次任务 \$\{g\.count\} 个任务/.test(canvas.src)
    && /g\.failed > 0/.test(canvas.tpl)
    && /已筛选，点击取消/.test(canvas.src) && /点击只看该 agent/.test(canvas.src),
  '迷你头像带悬浮/无障碍提示（agent、岗位、任务数、运行中与失败补充及筛选操作提示），失败角标变红'
)
assert(
  /\.sg-agent-mini\s*\{[\s\S]{0,260}border: 1px solid var\(--am-border\)[\s\S]{0,160}background: var\(--am-bg-card\)/.test(canvas.src)
    && /\.sg-agent-count\s*\{[\s\S]{0,260}border-radius: 999px/.test(canvas.src)
    && /\.sg-agent-count\.is-failed\s*\{[\s\S]{0,80}#dc2626/.test(canvas.src),
  '迷你头像与数量角标样式复用 --am-* 变量（昼夜自适应），失败角标红底'
)
// ===== 2026-12-24 v1.2：首席技术官根会话节点划入时间线（用户确认按创建时间排、计入统计、复用详情卡） =====
assert(
  /<template v-if="timelineNodes\.length > 0">/.test(canvas.tpl)
    && !/sg-empty-hint/.test(canvas.tpl)
    && /v-for="it in view\.items"/.test(canvas.tpl),
  '时间线渲染条件改为 timelineNodes 非空（仅根会话时也显示 CTO 节点），无子会话不再显示空态提示'
)
assert(
  /let msg = map\[id\][\s\S]{0,160}rootNode\.value && id === rootNode\.value\.id\) msg = props\.rootLatestMessage/.test(canvas.src),
  '首席技术官根会话运行中气泡回退 rootLatestMessage（与其他运行中节点气泡口径一致）'
)
// ===== 2026-12-24 v1.1：点击头像筛选 + 运行中动效增强 =====
assert(
  /<button\s+v-for="g in agentGroups"[\s\S]{0,240}class="sg-agent-mini"[\s\S]{0,240}:aria-pressed="activeAgent === g\.agent"[\s\S]{0,120}@click="toggleAgent\(g\.agent\)"/.test(canvas.tpl)
    && /const activeAgent = ref\(''\)/.test(canvas.src)
    && /function toggleAgent\(agent\)[\s\S]{0,200}activeAgent\.value = activeAgent\.value === agent \? '' : agent/.test(canvas.src),
  '迷你头像为可点击按钮，点击选中该 agent 筛选、再点取消（aria-pressed 标记）'
)
assert(
  /function isDimAgent\(node\)[\s\S]{0,200}agentKeyOf\(node\) !== activeAgent\.value/.test(canvas.src)
    && /function isDimItem\(item\)[\s\S]{0,160}isDimStatus\(item\.status\) \|\| isDimAgent\(item\.node\)/.test(canvas.src)
    && (canvas.tpl.match(/'is-dim': isDimItem\(it\)/g) || []).length >= 2,
  '任务节点与时间轴圆点按 isDimItem 置灰（状态筛选与 agent 筛选取并集）'
)
assert(
  /activeAgent\.value = ''/.test(canvas.src.slice(canvas.src.indexOf('() => rootNode.value?.id'), canvas.src.indexOf('() => view.value.items.length')))
    && /watch\(agentGroups,[\s\S]{0,240}activeAgent\.value = ''/.test(canvas.src),
  '切换根会话清空 agent 筛选；轮询后该 agent 无任务时自动取消筛选'
)
assert(
  /\.sg-task-node\.st-running\s*\{[\s\S]{0,240}animation: sg-enter-pop[^;]*,\s*sg-task-glow/.test(canvas.src)
    && /\.sg-task-node\.st-running::before\s*\{[\s\S]{0,320}animation: sg-task-ring/.test(canvas.src)
    && /\.sg-task-node\.st-running \.sg-task-status\s*\{[\s\S]{0,120}animation: sg-status-pulse/.test(canvas.src)
    && /\.sg-dot\.st-running\s*\{[\s\S]{0,240}animation: sg-enter-pop-center[^;]*,\s*sg-dot-pulse/.test(canvas.src)
    && /@keyframes sg-task-glow/.test(canvas.src) && /@keyframes sg-task-ring/.test(canvas.src)
    && /@keyframes sg-status-pulse/.test(canvas.src) && /@keyframes sg-dot-pulse/.test(canvas.src),
  '运行中节点/状态点/时间轴圆点具备外发光、波纹、脉冲动效（2026-12-25 起与切换进入动画组合）'
)
assert(
  /@media \(prefers-reduced-motion: reduce\)[\s\S]{0,420}\.sg-task-node\.st-running::before[\s\S]{0,200}animation: none !important/.test(canvas.src)
    && /\.sg-root-latest,\s*\.sg-dot-time,\s*\.sg-stem,\s*\.sg-dot,\s*\.sg-task-node,\s*\.sg-task-bubble\s*\{[\s\S]{0,80}animation: none !important/.test(canvas.src),
  '减少动效偏好下关闭运行中节点与圆点动画，以及切换任务进入动画'
)
// ===== 2026-12-25：切换任务时间线进入动画（用户要求） =====
assert(
  /@keyframes sg-enter-fade/.test(canvas.src) && /@keyframes sg-enter-pop/.test(canvas.src)
    && /@keyframes sg-enter-pop-center/.test(canvas.src)
    && /@keyframes sg-enter-bubble\b/.test(canvas.src) && /@keyframes sg-enter-bubble-up/.test(canvas.src),
  '画布新增切换任务进入关键帧（淡入 / 节点弹入 / 圆点居中弹入 / 上下方向气泡冒出）'
)
assert(
  /function seqOf\(item\)[\s\S]{0,200}Math\.min\(Math\.max\(seq, 0\), 20\)/.test(canvas.src)
    && /'--sg-seq': seqOf\(item\)/.test(canvas.src)
    && /'--sg-seq': seqOf\(it\)/.test(canvas.tpl)
    && /animation-delay: calc\(120ms \+ var\(--sg-seq, 0\) \* 100ms\)/.test(canvas.src)
    && /calc\(180ms \+ var\(--sg-seq, 0\) \* 100ms\)/.test(canvas.src),
  '节点/圆点/时间标签按 seq 从左到右依次延迟铺开（每秒 10 个节点，间隔 100ms，封顶 20），气泡稍后冒出'
)
assert(
  /\.sg-root-latest\s*\{[\s\S]{0,320}animation: sg-enter-bubble[^;]*0\.12s backwards/.test(canvas.src)
    && /\.sg-task-bubble\.is-up\s*\{[\s\S]{0,200}animation: sg-enter-bubble-up/.test(canvas.src)
    && /\.sg-task-bubble\.is-down\s*\{[\s\S]{0,200}animation: sg-enter-bubble\b/.test(canvas.src),
  '切换后最新会话与运行中气泡以冒泡动画展示（上侧气泡保持 translateY(-100%) 基准）'
)

// ===== 2026-12-24 v1.5：点击 agent 头像按该 agent 节点跨度自动缩放时间线全局比例 =====
assert(
  /class="sg-timeline-stage" :style="stageStyle"/.test(canvas.tpl)
    && /:style="timelineStyle"/.test(canvas.tpl)
    && !/:style="\{ width: view\.trackWidth \+ 'px' \}"/.test(canvas.tpl)
    && /\.sg-timeline-stage\s*\{[\s\S]{0,160}margin: 0 auto/.test(canvas.src)
    && /\.sg-timeline\s*\{[\s\S]{0,120}transform-origin: top left;[\s\S]{0,80}transition: transform 0\.24s ease/.test(canvas.src),
  '时间线增加缩放舞台：整体 transform scale + 舞台按缩放后尺寸占位，overflow-y 隐藏'
)
assert(
  /const AGENT_SCALE_MIN = 0\.35/.test(canvas.src) && /const AGENT_SCALE_MAX = 1\.4/.test(canvas.src)
    && /function agentItemsOf\(agent\)[\s\S]{0,140}agentKeyOf\(it\.node\) === agent/.test(canvas.src)
    && /const timelineScale = computed\(\(\) => \{[\s\S]{0,600}const fit = viewport \/ spanWidth[\s\S]{0,200}Math\.min\(AGENT_SCALE_MAX, Math\.max\(AGENT_SCALE_MIN, fit\)\)[\s\S]{0,160}Math\.round\(clamped \* 1000\) \/ 1000/.test(canvas.src)
    && /const stageStyle = computed\(\(\) => \(\{[\s\S]{0,200}view\.value\.trackWidth \* timelineScale\.value[\s\S]{0,120}timelineBaseHeight\.value \* timelineScale\.value/.test(canvas.src)
    && /const timelineStyle = computed\(\(\) => \(\{[\s\S]{0,160}transform: `scale\(\$\{timelineScale\.value\}\)`/.test(canvas.src),
  '点击 agent 后按该 agent 全部节点横向跨度适配可视宽度（自动缩小/放大并限制 0.35~1.4），舞台与 transform 同步缩放'
)
assert(
  /function focusAgentSpan\(\)[\s\S]{0,420}const spanCenter = \(\(span\.left \+ span\.right\) \/ 2\) \* k \+ SCROLLER_PAD_X[\s\S]{0,220}el\.scrollTo\(\{ left: target, behavior: 'smooth' \}\)/.test(canvas.src)
    && /function toggleAgent\(agent\)[\s\S]{0,260}nextTick\(\(\) => \(activeAgent\.value \? focusAgentSpan\(\) : scrollToLatest\(\)\)\)/.test(canvas.src)
    && /watch\(\s*timelineScale,[\s\S]{0,200}focusAgentSpan\(\)/.test(canvas.src)
    && /nextTick\(\(\) => \(activeAgent\.value \? focusAgentSpan\(\) : scrollToLatest\(\)\)\)/.test(canvas.src)
    && /function toggleAgent\(agent\)/.test(canvas.src),
  '选中 agent 后自动把该 agent 节点跨度滚到可视区居中；取消筛选或变化时回到最新节点'
)
assert(
  /onGraphWindowResize/.test(canvas.src) && /window\.addEventListener\('resize', onGraphWindowResize/.test(canvas.src)
    && /measureScroller\(\)/.test(canvas.src)
    && /已筛选，点击取消/.test(canvas.src) && /自动缩放到全部任务节点/.test(canvas.src)
    && !/\.sg-last-eye,\s*\.sg-timeline/.test(canvas.src)
    && /\.sg-timeline\s*\{[\s\S]{0,80}transition: none !important;/.test(canvas.src),
  '窗口尺寸变化重算缩放基准；悬浮提示说明自动缩放；减少动效偏好下关闭时间线缩放过渡'
)

// ===== 2026-12-24 v1.9：员工简报下方任务卡片轨道批量删除（连带子会话 + 当前任务自动切换） =====
assert(
  /const batchMode = ref\(false\)/.test(page.src)
    && /const batchSelectedIds = ref\(\[\]\)/.test(page.src)
    && /const batchDeleting = ref\(false\)/.test(page.src)
    && /const taskExpandedBeforeBatch = ref\(false\)/.test(page.src)
    && /const projectFilterBeforeBatch = ref\(''\)/.test(page.src)
    && /const emptyAfterBatch = ref\(false\)/.test(page.src)
    && /const allTasksSelected = computed\(\(\) => \{[\s\S]{0,200}batchSelectedIds\.value\.includes\(t\.id\)/.test(page.src)
    && /const someTasksSelected = computed\(\(\) => batchSelectedIds\.value\.length > 0 && !allTasksSelected\.value\)/.test(page.src),
  '批量删除状态落地：batchMode / batchSelectedIds / batchDeleting / 进入前展开与过滤快照 / emptyAfterBatch / 全选与半选 computed'
)
assert(
  /class="sg-task-actions"/.test(page.tpl)
    && /class="sg-batch-entry"[\s\S]{0,200}@click="enterBatchMode"[\s\S]{0,120}>批量删除</.test(page.tpl)
    && /:disabled="!projectFilteredTaskOptions\.length"/.test(page.tpl)
    && /v-show="!batchMode"/.test(page.tpl)
    && /v-if="taskOptions\.length > 0 && !batchMode" class="sg-project-filter"/.test(page.tpl),
  '标题行右侧新增批量操作区：非批量模式显示「批量删除」入口（无任务禁用）；批量模式隐藏展开按钮与项目过滤'
)
assert(
  /class="sg-batch-all"[\s\S]{0,240}:indeterminate="someTasksSelected"[\s\S]{0,160}@change="toggleTaskSelectAll"[\s\S]{0,120}全选</.test(page.tpl)
    && /class="sg-batch-count">已选 \{\{ batchSelectedIds\.length \}\}</.test(page.tpl)
    && /class="sg-batch-delete"[\s\S]{0,260}@click="onBatchTaskDelete"[\s\S]{0,120}删除选中 \(\{\{ batchSelectedIds\.length \}\}\)</.test(page.tpl)
    && /:disabled="batchDeleting" @click="exitBatchMode">取消</.test(page.tpl),
  '批量模式操作条：全选（半选态）、已选 N、删除选中 (N)、取消'
)
assert(
  /'is-batch': batchMode, 'is-selected': batchMode && batchSelectedIds\.includes\(t\.id\)/.test(page.tpl)
    && /class="sg-task-card-main"/.test(page.tpl)
    && /class="sg-batch-check"[\s\S]{0,240}@click\.stop[\s\S]{0,120}@change="toggleTaskSelect\(t\.id\)"/.test(page.tpl)
    && /v-if="batchMode" class="sg-task-card-detail"/.test(page.tpl)
    && /sg-task-detail-label">岗位/.test(page.tpl) && /sg-task-detail-label">项目/.test(page.tpl)
    && /sg-task-detail-label">状态/.test(page.tpl) && /sg-task-detail-label">会话/.test(page.tpl)
    && /sg-task-detail-label">子会话/.test(page.tpl),
  '任务卡片批量模式：展开详情（完整标题/岗位/项目/状态时间/会话/子会话说明），右上角勾选框 click.stop 防冒泡'
)
assert(
  /function onTaskCardClick\(id\)[\s\S]{0,200}if \(batchMode\.value\)[\s\S]{0,120}toggleTaskSelect\(id\)[\s\S]{0,120}onPickTask\(id\)/.test(page.src)
    && /function enterBatchMode\(\)[\s\S]{0,320}taskExpandedBeforeBatch\.value = taskExpanded\.value[\s\S]{0,240}projectFilter\.value = ''[\s\S]{0,160}taskExpanded\.value = true[\s\S]{0,160}batchSelectedIds\.value = \[\]/.test(page.src)
    && /function exitBatchMode\(\)[\s\S]{0,200}if \(batchDeleting\.value\) return[\s\S]{0,220}taskExpanded\.value = taskExpandedBeforeBatch\.value[\s\S]{0,120}projectFilter\.value = projectFilterBeforeBatch\.value/.test(page.src)
    && /function toggleTaskSelect\(id\)[\s\S]{0,260}batchSelectedIds\.value\.push\(id\)/.test(page.src)
    && /function toggleTaskSelectAll\(checked\)[\s\S]{0,220}projectFilteredTaskOptions\.value\.map\(\(t\) => t\.id\)\.filter\(Boolean\)/.test(page.src),
  '批量模式函数：整卡点击切换勾选、进入保存并清空过滤/强制展开全部、退出恢复快照且删除中禁退、勾选与全选只作用当前展示列表'
)
assert(
  /async function removeTaskWithChildren\(client, taskId, removedIds\)[\s\S]{0,260}client\.session\.list\(\{ parentID: taskId, limit: CHILD_LIMIT \}\)[\s\S]{0,360}await client\.session\.remove\(\{ sessionID: childId \}\)[\s\S]{0,120}removedIds\.push\(childId\)[\s\S]{0,160}await client\.session\.remove\(\{ sessionID: taskId \}\)[\s\S]{0,100}removedIds\.push\(taskId\)/.test(page.src),
  '连带删除：先按 parentID 拉取任务全部子会话并逐个 session.remove，全部成功后再删任务本身并记录已删 id'
)
assert(
  /async function onBatchTaskDelete\(\)[\s\S]{0,520}确定删除选中的 \$\{ids\.length\} 个任务？删除后不可恢复，其全部子会话会一并删除。[\s\S]{0,160}'批量删除任务'[\s\S]{0,320}confirmButtonType: 'danger'[\s\S]{0,120}autofocus: false/.test(page.src)
    && /for \(const id of ids\)[\s\S]{0,220}await removeTaskWithChildren\(client, id, removedIds\)[\s\S]{0,180}succeeded\.push\(id\)[\s\S]{0,160}failed\.push\(\{ id, message:/.test(page.src),
  '批量删除二次确认（含连带子会话与不可恢复文案，danger + autofocus:false 默认取消），逐个任务连带删除并区分成功/失败'
)
assert(
  /ElMessage\.success\(`已删除 \$\{succeeded\.length\} 个任务`\)[\s\S]{0,120}if \(batchMode\.value\) exitBatchMode\(\)/.test(page.src)
    && /const failedInList = failed\.map\(\(f\) => f\.id\)\.filter\(\(id\) => remainIds\.has\(id\)\)[\s\S]{0,120}batchSelectedIds\.value = failedInList/.test(page.src)
    && /if \(!succeeded\.length\) \{[\s\S]{0,200}ElMessage\.error\(`删除失败：\$\{failed\.length\} 个任务未删除（\$\{failed\[0\]\.message\}）`\)[\s\S]{0,160}ElMessage\.warning\(`已删除 \$\{succeeded\.length\} 个，\$\{failedInList\.length \|\| failed\.length\} 个删除失败`\)/.test(page.src),
  '删除结果处理：全部成功 toast 并退出批量模式；部分失败保留批量模式、勾选收敛为仍在列表的失败项并提示数量；全失败给原因'
)
assert(
  /if \(currentId && removedIds\.includes\(currentId\)\)[\s\S]{0,300}listAllRoleTasks\(allSessions\.value, taskActiveMap\.value, CTO_AGENT_ID, Date\.now\(\)\)[\s\S]{0,200}replaceSessionQuery\(remaining\[0\]\.id\)[\s\S]{0,220}emptyAfterBatch\.value = true[\s\S]{0,160}delete query\.sessionId/.test(page.src)
    && /allSessions\.value = allSessions\.value\.filter\(\(s\) => !dead\.has\(s\.id\)\)/.test(page.src)
    && /childrenRaw\.value = childrenRaw\.value\.filter\(\(c\) => !dead\.has\(c\.id\)\)/.test(page.src),
  '删除成功项即时从 allSessions 与当前子会话剔除；当前查看任务被删自动切剩余最近任务，无剩余清空路由会话并进入空态'
)
assert(
  /if \(batchMode\.value\) taskExpanded\.value = true[\s\S]{0,160}if \(!sid\) \{[\s\S]{0,200}if \(emptyAfterBatch\.value\) return/.test(page.src),
  'watch(sessionId)：批量模式切任务保持全部展开；全部删光后不自动定位默认任务，直接显示空态'
)
assert(
  /\.sg-task-card\.is-batch \{[\s\S]{0,200}animation: sg-task-batch-shake 0\.32s ease-in-out 1;/.test(page.src)
    && !/sg-task-batch-shake[^;]*infinite/.test(page.src)
    && /@keyframes sg-task-batch-shake/.test(page.src)
    && /@media \(prefers-reduced-motion: reduce\)[\s\S]{0,320}\.sg-task-card\.is-batch \{\s*animation: none !important;/.test(page.src)
    && /\.sg-batch-check \{[\s\S]{0,120}position: absolute;[\s\S]{0,80}top: 4px;[\s\S]{0,60}right: 8px;/.test(page.src)
    && /\.sg-task-card\.is-selected \{[\s\S]{0,160}border-color: var\(--el-color-danger\)/.test(page.src)
    && /\.sg-task-card-detail \{[\s\S]{0,260}border-top: 1px dashed var\(--am-border\)/.test(page.src)
    && /html\.dark \.sg-task-card\.is-selected \{[\s\S]{0,80}rgba\(239, 68, 68, 0\.16\)/.test(page.src),
  '批量模式样式：进入批量模式时抖动一次后静止（动画播放 1 次、reduced-motion 关闭）、右上角勾选框绝对定位、选中危险色与展开详情分隔线、暗色覆盖'
)

// ===== 2026-12-24 v1.10：同一分钟多任务共享时间点并纵向叠加（用户要求：横轴上叠加纵轴） =====
assert(
  /v-if="it\.isTimeLeader"[\s\S]{0,80}class="sg-dot-time"[\s\S]{0,120}:style="\{ left: it\.x \+ 'px', '--sg-seq': seqOf\(it\) \}"/.test(canvas.tpl)
    && /\{\{ it\.timeLabel \}\}/.test(canvas.tpl),
  '同一分钟只由簇首（isTimeLeader）渲染一个时间标签，其余成员共用该时间点'
)
assert(
  /:style="\{ left: it\.dotX \+ 'px', top: \(axisY - 5\) \+ 'px', '--sg-seq': seqOf\(it\) \}"/.test(canvas.tpl)
    && /class="sg-axis" :style="\{ top: axisY \+ 'px' \}"/.test(canvas.tpl),
  '时间轴圆点按 dotX 横向错开并跟随动态轴基线 axisY，时间轴线位置同步'
)
assert(
  /function maxLaneOn\(items, side\)/.test(canvas.src)
    && /const laneExtent = computed\(\(\) => \{[\s\S]{0,200}Math\.max\(1, maxLaneOn\(items, 'up'\)\)[\s\S]{0,120}Math\.max\(1, maxLaneOn\(items, 'down'\)\)/.test(canvas.src)
    && /function hasBubbleItem\(item\)[\s\S]{0,120}item\.status === 'running' && !!taskLatestOf\(item\.node\)/.test(canvas.src)
    && /const bubbleLayers = computed\(\(\) => \{[\s\S]{0,320}up\.add\(it\.lane\)[\s\S]{0,120}down\.add\(it\.lane\)/.test(canvas.src)
    && /function sideSpan\(lanes, layers\)[\s\S]{0,220}STEM_GAP \+ lanes \* CARD_H \+ \(lanes - 1\) \* CARD_GAP[\s\S]{0,160}layers\.has\(L\)\) span \+= BUBBLE_SPACE/.test(canvas.src)
    && /const axisY = computed\(\(\) => Math\.max\([\s\S]{0,100}AXIS_Y,\s*AXIS_TOP_SAFE \+ sideSpan\(laneExtent\.value\.up, bubbleLayers\.value\.up\)/.test(canvas.src),
  '画布按上下最大叠加层数（laneExtent）与带气泡层（bubbleLayers）动态计算时间轴基线 axisY：上侧卡片与气泡超出余量时下移轴避免顶出画布'
)
assert(
  /const laneTops = computed\(\(\) => \{[\s\S]{0,900}up\[L\] = y[\s\S]{0,700}down\[L\] = y/.test(canvas.src)
    && /bubbles\.up\.has\(L - 1\) \? BUBBLE_SPACE : 0/.test(canvas.src)
    && /bubbles\.down\.has\(L - 1\) \? BUBBLE_SPACE : 0/.test(canvas.src),
  '同侧各层卡片按 laneTops 逐层累加，近轴一层带气泡时额外让出 BUBBLE_SPACE（气泡不遮挡卡片）'
)
assert(
  /const BUBBLE_GAP = 8[\s\S]{0,160}const BUBBLE_MAX_H = 80[\s\S]{0,120}const BUBBLE_SPACE = BUBBLE_GAP \+ BUBBLE_MAX_H/.test(canvas.src)
    && /function bubbleStyle\(item\)[\s\S]{0,220}top - BUBBLE_GAP[\s\S]{0,120}top \+ CARD_H \+ BUBBLE_GAP/.test(canvas.src),
  '气泡上下贴合卡片间距 BUBBLE_GAP=8，纵向占位按最大气泡高 80px 预留（BUBBLE_SPACE=88）'
)
assert(
  /function cardTop\(item\) \{[\s\S]{0,260}const top = laneTops\.value\[side\]\[item\.lane\][\s\S]{0,200}axisY\.value - STEM_GAP - CARD_H - step[\s\S]{0,80}axisY\.value \+ STEM_GAP \+ step/.test(canvas.src)
    && /function stemStyle\(item\) \{[\s\S]{0,160}const axis = axisY\.value[\s\S]{0,120}Number\.isFinite\(item\.dotX\) \? item\.dotX : item\.x/.test(canvas.src),
  '卡片纵向位置按 laneTops（含气泡预留）取 top、兜底按 axisY 步距估算，连接线跟随圆点 dotX'
)
assert(
  /const timelineBaseHeight = computed\(\(\) => Math\.max\([\s\S]{0,160}TIMELINE_H,\s*axisY\.value \+ sideSpan\(laneExtent\.value\.down, bubbleLayers\.value\.down\) \+ TIMELINE_BOTTOM_PAD/.test(canvas.src)
    && /height: timelineBaseHeight\.value \+ 'px'/.test(canvas.src),
  '时间线容器高度随下侧层数与气泡预留动态增高（timelineStyle 输出 height），舞台同步缩放占位'
)
// ===== 2026-12-24：时间线输出文档泳道（任务轴下方按任务对齐展示 .md/.mdx 产出） =====
assert(
  /buildDocLane/.test(canvas.src) && /import TaskDocPreviewDialog from '\.\/TaskDocPreviewDialog\.vue'/.test(canvas.src),
  '画布引入纯函数 buildDocLane 与文档预览弹窗 TaskDocPreviewDialog'
)
assert(
  /class="sg-doc-lane"/.test(canvas.tpl) && /class="sg-doc-title">输出文档</.test(canvas.tpl)
    && /\{\{ docLane\.total \}\} 篇/.test(canvas.tpl)
    && /class="sg-doc-chip"/.test(canvas.tpl) && /\+\{\{ entry\.more \}\}/.test(canvas.tpl)
    && /本次任务暂无输出文档/.test(canvas.tpl),
  '时间线底部渲染输出文档泳道：标题与总数、文档 chip、+N 折叠、空态文案'
)
assert(
  /'is-active': entry\.index === activeIndex, 'is-dim': isDimDocEntry\(entry\)/.test(canvas.tpl)
    && /function isDimDocEntry\(entry\)[\s\S]{0,200}isDimItem\(item\) : true/.test(canvas.src),
  '文档组高亮与置灰复用节点口径（is-active 选中、isDimItem 筛选不匹配置灰）'
)
assert(
  /@click="openDocPreview\(entry, di\)"/.test(canvas.tpl)
    && /<TaskDocPreviewDialog v-model="docPreviewVisible" :directory="directory" :docs="docPreviewDocs" :initial-index="docPreviewIndex" \/>/.test(canvas.tpl),
  '点击文档 chip 打开 TaskDocPreviewDialog 并定位到该文档（+N 打开完整列表）'
)
assert(
  /\.sg-doc-lane\s*\{/.test(canvas.src) && /html\.dark \.sg-doc-/.test(canvas.src),
  '泳道样式带 .sg-doc-lane 与 html.dark 暗色覆盖'
)
assert(
  /const timelineBaseHeight = computed\(\(\) => Math\.max\([\s\S]{0,220}\+ DOC_LANE_GAP \+ docLaneHeight\.value\)/.test(canvas.src)
    && /const docLaneTop = computed\(\(\) => timelineBaseHeight\.value - docLaneHeight\.value\)/.test(canvas.src)
    && /const timelineStyle = computed\(\(\) => \(\{[\s\S]{0,220}height: timelineBaseHeight\.value \+ 'px'/.test(canvas.src),
  'timelineBaseHeight 计入泳道高度（主体 + DOC_LANE_GAP + docLaneHeight），docLaneTop 为泳道起点，timelineStyle 高度仍由 timelineBaseHeight 驱动'
)

// ===== 2026-12-29 用户要求：根任务卡换柔和特效 + 整卡上下文百分比渐变进度条 =====
assert(
  /contextUsage: \{ type: Object, default: \(\) => \(\{ used: 0, limit: 0, percent: 0, ratio: 0, level: 0, exceeded: false, model: '' \}\) \}/.test(node.src)
    && /class="sg-context-fill"/.test(node.tpl)
    && /:style="\{ width: contextFillWidth \}"/.test(node.tpl)
    && /上下文 \{\{ contextPercent \}\}%/.test(node.tpl)
    && /\.sg-context-fill\.lv-1/.test(node.src)
    && /\.sg-context-fill\.lv-2/.test(node.src),
  '根卡整卡上下文进度条：宽度按百分比渐变铺底（三档配色）并展示「上下文 N%」'
)
assert(
  /import \{ formatContextTokens \} from '\.\.\/\.\.\/utils\/sessionContext\.js'/.test(node.src)
    && !/contextUsageOf\(/.test(node.src),
  'SessionGraphNode 复用 sessionContext 的 token 缩写，不在组件内重算上下文'
)
assert(
  /<span v-if="isWorkingLike && !isRoot" class="sg-running-sheen"/.test(node.tpl)
    && /\.sg-node\.is-root\.status-running,[\s\S]{0,120}\.sg-node\.is-root\.status-executing[\s\S]{0,160}animation: sg-root-breathe/.test(node.src)
    && /@keyframes sg-root-breathe/.test(node.src)
    && /\.sg-node\.is-root :deep\(\.role-avatar\.is-working\)[\s\S]{0,160}sg-root-avatar-bounce/.test(node.src),
  '根卡运行中特效换为柔和呼吸光（去掉扫光），根卡头像弹跳收敛更轻'
)
assert(
  /rootContextUsage: \{ type: Object, default: \(\) => \(\{ used: 0, limit: 0, percent: 0, ratio: 0, level: 0, exceeded: false, model: '' \}\) \}/.test(canvas.src)
    && /:context-usage="rootContextUsage"/.test(canvas.tpl),
  '画布声明 rootContextUsage 并透传给根节点 SessionGraphNode'
)
assert(
  /import \{ contextUsageOf \} from '\.\.\/\.\.\/utils\/sessionContext\.js'/.test(page.src)
    && /const rootContextUsage = ref\(\{ used: 0, limit: 0, percent: 0, ratio: 0, level: 0, exceeded: false, model: '' \}\)/.test(page.src)
    && /:root-context-usage="rootContextUsage"/.test(page.tpl)
    && /contextUsageOf\([\s\S]{0,180}root && root\.model \? root\.model : null/.test(page.src)
    && /client\.model\.list\(\)/.test(page.src),
  'SessionGraphPage 用 contextUsageOf + 模型列表算根会话上下文百分比并传入画布'
)

console.log(`\n共 ${passCount} 项 PASS，${failCount} 项 FAIL`)
