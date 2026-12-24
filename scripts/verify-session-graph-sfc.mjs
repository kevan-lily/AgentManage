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
    && /working: \{ type: Boolean, default: false \}/.test(roleAvatar.src),
  'RoleAvatar 声明 roleKey / agentName / size / working 属性与默认值'
)
assert(
  /Math\.round\(cardSize\.value \* 0\.76\)/.test(roleAvatar.src)
    && /Math\.round\(cardSize\.value \* 0\.3\)/.test(roleAvatar.src)
    && /color-mix\(in srgb, var\(--ra-color, #90a4ae\) 55%, transparent\)/.test(roleAvatar.src)
    && /linear-gradient\([\s\S]{0,80}color-mix\(in srgb, var\(--ra-color, #90a4ae\) 14%, white\)/.test(roleAvatar.src),
  'RoleAvatar 卡片圆角为边长 30%、头像为 76%，浅渐变底与半透明岗位色边框'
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
  /const displayStatus = computed\(\(\) => \{[\s\S]{0,160}props\.isRoot[\s\S]{0,120}GRAPH_STATUS\[c\]/.test(node.src)
    && /const isWorkingLike = computed\(\(\) => displayStatus\.value === 'running' \|\| displayStatus\.value === 'executing'\)/.test(node.src)
    && /if \(displayStatus\.value === 'dispatching'\) return '↻'/.test(node.src)
    && /\.sg-status\.st-dispatching \{ color: #d97706; \}/.test(node.src)
    && /\.sg-node\.status-executing/.test(node.src),
  '首席技术官根节点用复合状态展示（执行中 / 下发任务执行中 / 已完成），执行中沿用运行态动效与配色'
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
  /const view = computed\(\(\) => buildTaskTimeline\(children\.value, \{ now: nowMs\.value \}\)\)/.test(canvas.src),
  '画布用纯函数 buildTaskTimeline 计算每个任务的等距位置、上下侧与默认选中任务'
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
    && /\{\{ rootLatest\.text \}\}/.test(canvas.tpl)
    && /:title="rootLatestTitle"/.test(canvas.tpl)
    && /\.sg-root-latest\s*\{[\s\S]{0,160}flex: 1 1 100%/.test(canvas.src)
    && /-webkit-line-clamp: 2/.test(canvas.src)
    && /\.sg-root-latest-role\.is-assistant\s*\{/.test(canvas.src),
  '根会话行渲染最新会话区块（角色/时间/正文两行截断），随 rootLatestMessage 更新'
)
assert(
  /children\.length === 0/.test(canvas.tpl) && /当前会话暂未派发子会话/.test(canvas.tpl)
    && /每个任务会按派发时刻显示在时间线上/.test(canvas.tpl),
  '无子会话显示空态提示（按派发时刻显示在时间线上）'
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
    && /@click="selectTask\(it\.index\)"/.test(canvas.tpl)
    && /:aria-pressed="it\.index === activeIndex"/.test(canvas.tpl),
  '每个任务渲染节点卡片、连接线与时间轴圆点，点击走 selectTask 切换选中'
)
assert(
  /RoleAvatar[\s\S]{0,160}:role-key="it\.node\.roleKey"[\s\S]{0,80}:agent-name="it\.node\.agent"[\s\S]{0,80}:size="26"[\s\S]{0,80}:working="it\.status === 'running'"/.test(canvas.tpl),
  '任务节点复用 RoleAvatar 岗位色头像卡片（运行中带打字动效）'
)
assert(
  /:class="\['st-' \+ it\.status, \{ 'is-active': it\.index === activeIndex, 'is-dim': isDimStatus\(it\.status\) \}\]"/.test(canvas.tpl),
  '任务节点与圆点回显状态、选中态与状态筛选置灰'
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
    && /\.sg-task-bubble\s*\{[^}]*width: max-content;[^}]*min-width: 88px;[^}]*max-width: 240px;/.test(canvas.src)
    && /\.sg-bubble-text\s*\{[^}]*max-height: 45px;[^}]*-webkit-line-clamp: 3/.test(canvas.src)
    && /\.sg-task-bubble\.is-up::after\s*\{[^}]*bottom: -5px/.test(canvas.src)
    && /\.sg-task-bubble\.is-down::after\s*\{[^}]*top: -5px/.test(canvas.src)
    && /\.sg-bubble-role\.is-assistant\s*\{/.test(canvas.src),
  '气泡样式：宽度随正文自适应（最小 88px、最大 240px、最多三行 45px）、可点击（cursor:pointer 无 pointer-events:none）、上下尾巴朝向节点、有气泡时时间线加高 316px'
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
    && /v-for="f in selectedFiles"/.test(canvas.tpl) && /class="sg-file-chip"/.test(canvas.tpl)
    && /@click="emit\('open-file', f, selectedItem\.node\)"/.test(canvas.tpl)
    && /暂无生成文件/.test(canvas.tpl),
  '详情卡展示任务状态（失败附失败原因）、执行结果与生成文件（文件 chip 打开差异弹窗）'
)
assert(
  /class="sg-detail-body"/.test(canvas.tpl)
    && /<dl class="sg-detail-grid">[\s\S]{0,400}<div class="sg-detail-files-panel">[\s\S]{0,120}生成的文件/.test(canvas.tpl)
    && !/<dt>生成的文件<\/dt>/.test(canvas.tpl)
    && /\.sg-detail-body\s*\{[^}]*display: flex;/.test(canvas.src)
    && /\.sg-detail-files-panel\s*\{[^}]*flex: 0 0 260px;[^}]*border-left: 1px solid/.test(canvas.src)
    && /@media \(max-width: 560px\)[\s\S]{0,200}\.sg-detail-body\s*\{[^}]*flex-direction: column;/.test(canvas.src),
  '生成的文件移到详情卡右侧独立面板展示（窄屏回退纵向排列）'
)
assert(
  !/class="sg-open-session"/.test(canvas.tpl) && !/class="sg-detail-foot"/.test(canvas.tpl)
    && !/class="sg-open-session"/.test(canvas.src) && !/\.sg-detail-foot\s*\{/.test(canvas.src),
  '详情卡去掉底部「查看任务会话」按钮与底部操作栏'
)
assert(
  /class="sg-last-eye"/.test(canvas.tpl) && /title="查看任务会话"/.test(canvas.tpl)
    && /aria-label="查看任务会话"/.test(canvas.tpl)
    && /@click="openTaskSession"/.test(canvas.tpl) && /<el-icon><View \/><\/el-icon>/.test(canvas.tpl)
    && /import \{ View \} from '@element-plus\/icons-vue'/.test(canvas.src),
  '任务详情卡头部小眼睛按钮（View 图标）点击查看任务会话'
)
assert(
  /function openTaskSession\(\)[\s\S]{0,160}emit\('open-node', selectedItem\.value\.node\)/.test(canvas.src)
    && !/import LastMessageDialog/.test(canvas.src) && !/<LastMessageDialog/.test(canvas.tpl)
    && !/lastDialogVisible/.test(canvas.src) && !/openLastMessage/.test(canvas.src),
  '小眼睛点击直接透传 open-node 打开任务完整会话弹窗，移除最后一次会话弹窗依赖'
)
assert(
  !/sg-last-msg/.test(canvas.tpl) && !/sg-last-text/.test(canvas.tpl) && !/\{\{ lastMessage\.text \}\}/.test(canvas.tpl)
    && !/lastMessageOf/.test(canvas.src) && !/getOpencodeClient/.test(canvas.src),
  '详情卡不直接展示消息内容，画布不直接拉消息'
)
assert(
  /\.sg-last-eye\s*\{[^}]*align-self: center;[^}]*\}/.test(canvas.src)
    && !/\.sg-last-eye\s*\{[^}]*margin-left: auto;/.test(canvas.src)
    && /<div class="sg-detail-head">[\s\S]{0,160}class="sg-last-eye"[\s\S]{0,400}class="sg-detail-avatar"/.test(canvas.tpl),
  '小眼睛按钮位于详情卡头部左侧（头像之前），不再靠右'
)
assert(
  /\.sg-last-eye:hover/.test(canvas.src)
    && /transition: none !important/.test(canvas.src),
  '小眼睛按钮样式齐备并遵守 prefers-reduced-motion'
)
assert(
  /const selectedIndex = ref\(null\)/.test(canvas.src) && /const activeIndex = computed\(/.test(canvas.src)
    && /view\.value\.defaultIndex/.test(canvas.src) && /function selectTask\(index\)/.test(canvas.src)
    && /selectedIndex\.value = null/.test(canvas.src),
  '画布维护选中任务索引，根会话切换时清空，失效回退默认选中任务'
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
  /const emit = defineEmits\(\['open-node', 'open-file', 'open-bubble'\]\)/.test(canvas.src)
    && /const props = defineProps\(\{[\s\S]{0,160}graph:[\s\S]{0,260}statusFilter:[\s\S]{0,120}now:/.test(canvas.src),
  '画布 defineProps / defineEmits 契约保持不变（新增 open-bubble）'
)
assert(
  /\.sg-timeline\s*\{/.test(canvas.src) && /\.sg-task-node\s*\{/.test(canvas.src)
    && /\.sg-task-avatar\s*\{/.test(canvas.src) && /\.sg-task-detail\s*\{/.test(canvas.src)
    && /\.sg-failure\s*\{/.test(canvas.src) && /\.sg-file-chip\s*\{/.test(canvas.src)
    && /\.sg-detail-files-panel\s*\{/.test(canvas.src),
  '任务时间线、节点卡片、岗位头像容器、详情卡、右侧文件面板与失败原因样式已补齐'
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
  /\.sg-axis\s*\{[^}]*left: 21px;[^}]*right: 21px;[^}]*top: 150px;[^}]*background: #e2e8f0;/.test(canvas.src)
    && /class="sg-axis"/.test(canvas.tpl),
  '时间轴横线样式已补齐（left/right 21px、top 150px、背景色）'
)
assert(
  /ref="scrollerRef" class="sg-timeline-scroll"/.test(canvas.tpl)
    && /const scrollerRef = ref\(null\)/.test(canvas.src)
    && /function scrollToLatest\(\)[\s\S]{0,200}el\.scrollLeft = Math\.max\(0, el\.scrollWidth - el\.clientWidth\)/.test(canvas.src)
    && /function scrollToItem\(index\)/.test(canvas.src)
    && /onMounted\(\(\) => \{\s*nextTick\(scrollToLatest\)/.test(canvas.src)
    && /nextTick\(\(\) => scrollToItem\(index\)\)/.test(canvas.src),
  '时间线滚动容器默认滚到最右最新节点，点击任务时把选中节点滚入可视区'
)
assert(
  /右侧为最新任务，当天与历史任务按日期动态排布/.test(canvas.tpl)
    && /\.sg-timeline-scroll\s*\{[^}]*overflow-x: auto;/.test(canvas.src),
  '时间线说明为右侧最新与动态排列口径，容器支持横向滚动'
)
assert(
  /v-html/.test(canvas.tpl) === false,
  '画布不新增 v-html（文本全部插值渲染）'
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
    && /lastMessageOf\(msgRows, ROOT_MSG_MAX_CHARS\)/.test(page.src)
    && /:root-latest-message="rootLatestMessage"/.test(page.tpl)
    && /const rootLatestMessage = ref\(null\)/.test(page.src),
  '页面每轮轮询拉取根会话（首席技术官）最新一条会话并用 lastMessageOf 解析传给画布'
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
  '轮询失败保留旧图并提示「刷新失败，将自动重试」'
)
assert(
  /每 5 秒自动刷新/.test(page.tpl) && /:loading="refreshing"/.test(page.tpl),
  '顶部展示每 5 秒自动刷新状态与手动刷新按钮 loading 态'
)
assert(
  /<SessionGraphCanvas[\s\S]{0,260}:graph="graph"[\s\S]{0,80}:status-filter="statusFilter"[\s\S]{0,80}:now="nowTs"[\s\S]{0,120}:root-latest-message="rootLatestMessage"[\s\S]{0,120}:task-latest-messages="taskLatestMessages"[\s\S]{0,140}@open-node="openNode"[\s\S]{0,80}@open-file="openFile"[\s\S]{0,80}@open-bubble="openBubbleSession"[\s\S]{0,80}>[\s\S]{0,80}<template #root-stats>/.test(page.tpl),
  '画布接收 graph / statusFilter / now / rootLatestMessage / taskLatestMessages 并接住 open-node / open-file / open-bubble，四态统计通过 root-stats 插槽传入'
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
  /class="sg-cto-chat-btn"/.test(page.tpl) && /:disabled="!ctoChatSessionId"/.test(page.tpl)
    && /@click="openCtoChat"/.test(page.tpl) && /首席技术官会话/.test(page.tpl)
    && /ChatDotRound/.test(page.src),
  '顶部栏新增「首席技术官会话」按钮，非首席技术官根会话时禁用'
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
    && /v-for="t in visibleTaskOptions"[\s\S]{0,700}@click="onPickTask\(t\.id\)"/.test(page.tpl),
  '任务候选渲染为横向轨道任务卡片按钮，点击走 onPickTask'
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
  /function resetState\(\)[\s\S]{0,1600}taskExpanded\.value = false/.test(page.src)
    && /\.sg-task-toggle\s*\{/.test(page.src)
    && /scrollActiveCardIntoView\(\)/.test(page.src),
  '切换会话时重置展开状态，展开按钮样式与选中卡片滚入视口已补齐'
)
assert(
  /'is-active': t\.id === selectedTaskId/.test(page.tpl) && /:aria-pressed="t\.id === selectedTaskId"/.test(page.tpl),
  '当前查看任务卡片高亮（is-active + aria-pressed）'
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
assert(
  /const roleTasks = computed\(\(\) => listAllRoleTasks\([\s\S]{0,140}allSessions\.value[\s\S]{0,60}activeMap\.value[\s\S]{0,60}CTO_AGENT_ID[\s\S]{0,60}nowTs\.value\s*\)\)/.test(page.src),
  'roleTasks 由 listAllRoleTasks(allSessions + activeMap + CTO_AGENT_ID + nowTs) 计算（不限今日）'
)
assert(
  /const running = t\.status === 'running'/.test(page.src) && /activityAt: t\.activityAt/.test(page.src)
    && /statusLabel\} · \$\{formatTaskTime\(t\.activityAt\)\}/.test(page.src)
    && /statusKey: GRAPH_STATUS\[t\.status\] \? t\.status : 'waiting'/.test(page.src),
  '任务卡片区分四态（运行中耗时，其余显示状态与最后运行时间）'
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
    && /const activeRoleByTask = computed\(\(\) => buildTaskActiveRoleMap\(allSessions\.value, activeMap\.value\)\)/.test(page.src)
    && /projectName: projectNameOfDirectory\(directory\)/.test(page.src)
    && /function taskRoleKeyOf\(task\)/.test(page.src),
  '任务卡片接入活跃子会话岗位映射（无子会话回退任务自身岗位）与项目名口径'
)
assert(
  /\[rootForFiles, \.\.\.children\]/.test(page.src),
  '根会话文件差异与子会话一起拉取（根节点点击查看时可见文件清单）'
)
assert(
  /<span class="sg-page-title"[^>]*>\{\{ rootNode \? rootNode\.title : '会话关系图' \}\}<\/span>/.test(page.tpl)
    && !/sg-root-role/.test(page.tpl) && !/\.sg-root-role\s*\{/.test(page.src),
  '顶部标题改为当前会话名称，移除旁边的首席技术官岗位标识'
)
assert(
  /class="sg-task-brief"/.test(page.tpl) && /class="sg-task-brief-label">任务说明<\/span>/.test(page.tpl)
    && /\{\{ taskBriefText \}\}/.test(page.tpl) && /:aria-expanded="taskBriefExpanded"/.test(page.tpl)
    && /:disabled="!taskBrief"/.test(page.tpl) && /@click="toggleTaskBrief"/.test(page.tpl)
    && /class="sg-task-brief-panel"/.test(page.tpl) && /@click="collapseTaskBrief"/.test(page.tpl)
    && /class="sg-task-brief-full"[^>]*>\{\{ taskBrief \}\}/.test(page.tpl),
  '顶部栏中部任务说明条可点击展开内联全文面板（带 aria-expanded、收起按钮与无说明置灰）'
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
    && /v-if="!props\.embedded" size="small" class="sg-back-btn"/.test(page.tpl)
    && /:class="\{ 'is-embedded': props\.embedded \}"/.test(page.tpl),
  'SessionGraphPage 支持 embedded 嵌入属性：隐藏返回按钮并标记嵌入样式'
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

console.log(`\n共 ${passCount} 项 PASS，${failCount} 项 FAIL`)
