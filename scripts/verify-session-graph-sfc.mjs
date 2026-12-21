// 会话关系图页 SFC 契约校验（Node 直跑，@vue/compiler-sfc；无服务依赖）
// 运行方式：node scripts/verify-session-graph-sfc.mjs
// 覆盖：6 个新组件编译零错误 + 契约断言（岗位动效 / 节点 / 画布 / 两个弹窗 / 页面）；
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
const node = inspectSfc('src/components/session/SessionGraphNode.vue')
const laneCard = inspectSfc('src/components/session/SessionGraphLaneCard.vue')
const canvas = inspectSfc('src/components/session/SessionGraphCanvas.vue')
const diff = inspectSfc('src/components/session/FileDiffDialog.vue')
const sub = inspectSfc('src/components/session/SubSessionDialog.vue')
const page = inspectSfc('src/components/session/SessionGraphPage.vue')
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
assert(laneCard.exists && laneCard.errors.length === 0, 'SessionGraphLaneCard.vue 存在且编译零错误')
assert(canvas.exists && canvas.errors.length === 0, 'SessionGraphCanvas.vue 存在且编译零错误')
assert(diff.exists && diff.errors.length === 0, 'FileDiffDialog.vue 存在且编译零错误')
assert(sub.exists && sub.errors.length === 0, 'SubSessionDialog.vue 存在且编译零错误')
assert(page.exists && page.errors.length === 0, 'SessionGraphPage.vue 存在且编译零错误')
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

// ===== SessionGraphNode：节点卡片契约 =====

assert(
  /import AvatarIcon from '\.\.\/workbench\/AvatarIcon\.vue'/.test(node.src)
    && /import AgentRoleFx from '\.\/AgentRoleFx\.vue'/.test(node.src),
  '节点引入 AvatarIcon 与 AgentRoleFx'
)
assert(
  /:working="status === 'running'"/.test(node.tpl) && /:size="isRoot \? 56 : 34"/.test(node.tpl),
  '节点头像运行中 working 动效，根节点 56 / 子节点 34 尺寸'
)
assert(
  /class="sg-node"/.test(node.tpl) && /:class="\[isRoot \? 'is-root' : 'is-child', 'status-' \+ status/.test(node.tpl),
  '节点按根/子与 status-<状态> 输出 class'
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
  /GRAPH_STATUS\[s\] \? s : 'waiting'/.test(node.src) && /'st-' \+ status/.test(node.tpl),
  '节点状态非法兜底 waiting 且徽章带状态 class'
)
assert(
  /prefers-reduced-motion: reduce/.test(node.src) && /animation: none !important/.test(node.src),
  '节点动效遵守 prefers-reduced-motion'
)

assert(
  /sg-node-head/.test(node.tpl) && /sg-time/.test(node.tpl) && /clockText\(props\.node\?\.created\)/.test(node.src),
  '节点标题行展示创建时间（时间线顺序依据）'
)

// ===== SessionGraphLaneCard：岗位泳道子会话卡契约 =====

assert(
  /class="lane-card"/.test(laneCard.tpl) && /:class="'status-' \+ status"/.test(laneCard.tpl),
  '泳道卡片根元素 class=lane-card 并按状态输出 status-<状态> class'
)
assert(
  /role="button"/.test(laneCard.tpl) && /tabindex="0"/.test(laneCard.tpl)
    && /@click="onOpen"/.test(laneCard.tpl)
    && /@keydown\.enter\.prevent="onOpen"/.test(laneCard.tpl)
    && /@keydown\.space\.prevent="onOpen"/.test(laneCard.tpl),
  '泳道卡片可点击且支持 Enter / Space 键盘打开'
)
assert(
  /function onOpen\(\) \{[\s\S]{0,40}emit\('open', props\.node\)[\s\S]{0,20}\}/.test(laneCard.src)
    && /defineEmits\(\['open'\]\)/.test(laneCard.src),
  '泳道卡片 onOpen 触发 open 事件携带节点'
)
assert(
  /class="lane-card-shimmer"/.test(laneCard.tpl) && /status === 'running'/.test(laneCard.tpl)
    && /@keyframes lane-card-shimmer/.test(laneCard.src)
    && /lane-card\.status-running/.test(laneCard.src),
  '运行中泳道卡片带底部流光与蓝色描边'
)
assert(
  /需处理/.test(laneCard.tpl) && /status === 'failed'/.test(laneCard.tpl)
    && /lane-card\.status-failed/.test(laneCard.src),
  '失败泳道卡片带「需处理」标记与红色样式'
)
assert(
  /GRAPH_STATUS\[s\] \? s : 'waiting'/.test(laneCard.src)
    && /lane-card\.status-waiting/.test(laneCard.src),
  '泳道卡片非法状态兜底 waiting 且带虚线样式'
)
assert(
  /fileCount/.test(laneCard.src) && /\{\{ fileCount \}\} 文件/.test(laneCard.tpl),
  '泳道卡片展示生成文件数'
)
assert(
  /prefers-reduced-motion: reduce/.test(laneCard.src) && /animation: none !important/.test(laneCard.src),
  '泳道卡片遵守 prefers-reduced-motion'
)

// ===== SessionGraphCanvas：岗位泳道时间轴（方案二，2026-12-21） =====

assert(
  /import SessionGraphNode from '\.\/SessionGraphNode\.vue'/.test(canvas.src)
    && /import SessionGraphLaneCard from '\.\/SessionGraphLaneCard\.vue'/.test(canvas.src)
    && /import \{ layoutSessionLanes, layoutAggregatedLanes, LANE_AGGREGATE_THRESHOLD, GRAPH_STATUS, formatDuration \} from '\.\.\/\.\.\/utils\/sessionGraph\.js'/.test(canvas.src),
  '画布引入卡片/聚合两种布局、阈值、状态与耗时格式化'
)
assert(
  /layoutSessionLanes\(children\.value, \{/.test(canvas.src)
    && /containerWidth: measuredWidth\.value > 0 \? measuredWidth\.value : 1440/.test(canvas.src)
    && /now: nowMs\.value/.test(canvas.src),
  '画布卡片时间轴用纯函数 layoutSessionLanes 计算（传入容器宽度与当前时间）'
)
assert(
  /children\.value\.length > LANE_AGGREGATE_THRESHOLD/.test(canvas.src)
    && /layoutAggregatedLanes\(children\.value, \{/.test(canvas.src)
    && /containerWidth: measuredWidth\.value > 0 \? measuredWidth\.value : 1440/.test(canvas.src),
  '子会话超过阈值时用 layoutAggregatedLanes 计算聚合泳道布局'
)
assert(
  /ResizeObserver/.test(canvas.src) && /wrapRef/.test(canvas.src) && /measuredWidth/.test(canvas.src),
  '画布监听容器宽度（ResizeObserver）实时重算布局'
)
assert(
  /statusFilter: \{ type: String, default: 'all' \}/.test(canvas.src)
    && /function isDimStatus\(status\)/.test(canvas.src)
    && /if \(filter === 'all' \|\| !GRAPH_STATUS\[filter\]\) return false/.test(canvas.src)
    && /return status !== filter/.test(canvas.src),
  '画布按 statusFilter 将不匹配状态的卡片置灰'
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
  /v-for="\(tick, i\) in layout\.ticks"/.test(canvas.tpl) && /class="sg-tick"/.test(canvas.tpl)
    && /class="sg-now-flag"/.test(canvas.tpl),
  '时间轴渲染刻度与「现在」时刻标签'
)
assert(
  /v-for="lane in layout\.lanes"/.test(canvas.tpl) && /class="sg-lane"/.test(canvas.tpl)
    && /:class="\{ 'is-dim': laneDim\(lane\) \}"/.test(canvas.tpl),
  '岗位泳道按 layout.lanes 渲染且无匹配状态的泳道变淡'
)
assert(
  /v-for="card in layout\.cards"/.test(canvas.tpl)
    && /<SessionGraphLaneCard :node="children\[card\.index\]" @open="\(n\) => emit\('open-node', n\)" \/>/.test(canvas.tpl),
  '子会话卡片按 layout.cards 绝对定位并由 SessionGraphLaneCard 渲染，点击透传 open-node'
)
assert(
  /:class="\{ 'is-dim': isDimStatus\(card\.status\) \}"/.test(canvas.tpl),
  '不匹配状态筛选的子会话卡片置灰'
)
assert(
  /class="sg-now-line"/.test(canvas.tpl) && /layout\.nowX/.test(canvas.tpl),
  '泳道区渲染贯穿泳道的「现在」时刻线'
)
assert(
  /animationDelay: Math\.min\(card\.index, 16\) \* 45 \+ 'ms'/.test(canvas.tpl)
    && /@keyframes sg-node-in/.test(canvas.src),
  '子会话卡片按时间顺序错峰入场'
)
// 方案 A：聚合泳道总览与时间桶下钻（2026-12-21 用户确认）
assert(
  /v-else-if="isAggregated"/.test(canvas.tpl)
    && /v-for="\(tick, i\) in aggregated\.ticks"/.test(canvas.tpl)
    && /v-for="lane in aggregated\.lanes"/.test(canvas.tpl)
    && /class="sg-agg-lanes"/.test(canvas.tpl),
  '子会话超过阈值时渲染聚合泳道视图与聚合时间刻度轴'
)
assert(
  /v-for="cell in lane\.cells"/.test(canvas.tpl)
    && /class="sg-agg-cell"/.test(canvas.tpl)
    && /:disabled="cell\.count === 0"/.test(canvas.tpl)
    && /@click="selectCell\(lane, cell\)"/.test(canvas.tpl),
  '每个时间桶渲染为可点击单元格，空桶禁用点击'
)
assert(
  /'is-sel': isSelectedCell\(lane\.key, cell\.bucket\)/.test(canvas.tpl)
    && /'is-dim': isCellDim\(cell\)/.test(canvas.tpl),
  '时间桶单元格回显选中态与状态筛选置灰态'
)
assert(
  /class="sg-agg-bar"/.test(canvas.tpl)
    && /cell\.completed/.test(canvas.tpl) && /cell\.running/.test(canvas.tpl)
    && /cell\.failed/.test(canvas.tpl) && /cell\.waiting/.test(canvas.tpl)
    && /isDimStatus\('completed'\)/.test(canvas.tpl),
  '时间桶堆叠柱按四态数量分段并为不匹配状态段置灰'
)
assert(
  /class="sg-drill"/.test(canvas.tpl)
    && /v-if="selectedCellData && selectedLane && selectedBucket"/.test(canvas.tpl)
    && /v-for="it in selectedItems"/.test(canvas.tpl)
    && /@click="emit\('open-node', it\.node\)"/.test(canvas.tpl),
  '选中时间桶后右侧明细面板列出子会话并可点击触发 open-node'
)
assert(
  /const selectedCell = ref\(null\)/.test(canvas.src)
    && /function selectCell\(lane, cell\)/.test(canvas.src)
    && /function isSelectedCell\(laneKey, bucket\)/.test(canvas.src)
    && /function aggBarHeight\(cell\)/.test(canvas.src)
    && /function aggCellTitle\(lane, cell\)/.test(canvas.src),
  '画布提供时间桶选中状态、切换函数与柱高/提示文案计算'
)
assert(
  /function aggLaneDim\(lane\)/.test(canvas.src)
    && /function isCellDim\(cell\)/.test(canvas.src)
    && /function itemMeta\(node, status\)/.test(canvas.src),
  '聚合视图按状态筛选淡化泳道与时间桶，并提供明细耗时文案'
)
assert(
  /\.sg-agg-cell\s*\{/.test(canvas.src) && /\.sg-drill\s*\{/.test(canvas.src)
    && /prefers-reduced-motion: reduce/.test(canvas.src),
  '聚合视图时间桶与明细面板样式已补齐并保留动效降级规则'
)
assert(
  /children\.length === 0/.test(canvas.tpl) && /当前会话暂未派发子会话/.test(canvas.tpl),
  '无子会话显示空态提示「当前会话暂未派发子会话」'
)
assert(
  /const emit = defineEmits\(\['open-node', 'open-file'\]\)/.test(canvas.src),
  '画布 defineEmits 声明 open-node / open-file'
)
assert(
  /const props = defineProps\(\{[\s\S]{0,160}graph:[\s\S]{0,260}statusFilter:[\s\S]{0,120}now:/.test(canvas.src),
  '画布 props 声明 graph / statusFilter / now'
)
assert(
  /prefers-reduced-motion: reduce/.test(canvas.src) && /animation: none !important/.test(canvas.src),
  '画布遵守 prefers-reduced-motion 并关闭动画'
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
    && /function resolveDefaultSession\(\)[\s\S]{0,1400}pickDefaultRoleTask\([\s\S]{0,200}router\.replace\(\{ path: '\/session-graph', query: \{ sessionId: picked \} \}\)/.test(page.src)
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
  /<SessionGraphCanvas :graph="graph" :status-filter="statusFilter" :now="nowTs" @open-node="openNode" @open-file="openFile" \/>/.test(page.tpl),
  '画布接收 graph / statusFilter / now 并接住 open-node / open-file'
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
  /运行中 · 延伸至现在并流光/.test(page.tpl) && /失败 · 红色告警「需处理」/.test(page.tpl)
    && /横轴为派发时间，同岗位子会话落在同一泳道/.test(page.tpl),
  '图例文案更新为岗位泳道时间轴四态口径'
)
assert(
  /子会话超过 12 个时自动聚合为时间柱，点击时间柱查看明细/.test(page.tpl),
  '图例提示大数据量自动聚合为时间柱并可点击查看明细'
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

// ===== 任务筛选：首席技术官今日任务（2026-12-21 新增；口径同首页首席技术官 agent 卡片展示任务） =====

assert(
  /listRoleTasks[\s\S]{0,80}from '\.\.\/\.\.\/utils\/sessionGraph\.js'/.test(page.src)
    && /CTO_AGENT_ID/.test(page.src) && /toSessionList/.test(page.src) && /formatDuration/.test(page.src)
    && /pickDefaultRoleTask/.test(page.src),
  '页面引入 listRoleTasks / pickDefaultRoleTask / CTO_AGENT_ID / toSessionList / formatDuration'
)
assert(
  page.tpl.indexOf('sg-task-filter') > 0 && page.tpl.indexOf('sg-task-filter') < page.tpl.indexOf('sg-canvas-scroll'),
  '任务筛选条位于关系图谱画布头顶'
)
assert(
  /class="sg-task-filter"/.test(page.tpl) && /首席技术官 · 今日任务/.test(page.tpl),
  '筛选条标题为「首席技术官 · 今日任务」'
)
assert(
  !/<el-select/.test(page.tpl) && !/el-option/.test(page.tpl) && !/sg-task-select/.test(page.tpl),
  '任务筛选不使用下拉选择（已按用户反馈移除 el-select）'
)
assert(
  /class="sg-task-chips"/.test(page.tpl) && /class="sg-task-chip"/.test(page.tpl)
    && /v-for="t in taskOptions"[\s\S]{0,520}@click="onPickTask\(t\.id\)"/.test(page.tpl),
  '候选取任务渲染为可直接点击的按钮胶囊，点击走 onPickTask'
)
assert(
  /'is-active': t\.id === selectedTaskId/.test(page.tpl) && /:aria-pressed="t\.id === selectedTaskId"/.test(page.tpl),
  '当前查看任务胶囊高亮（is-active + aria-pressed）'
)
assert(
  /function onPickTask\(id\)[\s\S]{0,420}router\.replace\(\{ path: '\/session-graph', query: \{ sessionId: id \} \}\)/.test(page.src),
  '切换筛选任务用 router.replace 更新 sessionId（不污染返回历史）'
)
assert(
  /client\.session\.list\(\{ limit: SESSION_LIMIT \}\)/.test(page.src) && /const SESSION_LIMIT = 500/.test(page.src)
    && /toSessionList\(sessionsRes\)/.test(page.src),
  '全局会话列表按 limit 500 拉取并归一（与首页员工事项同口径），供任务筛选取数'
)
assert(
  /const roleTasks = computed\(\(\) => listRoleTasks\([\s\S]{0,140}allSessions\.value[\s\S]{0,60}activeMap\.value[\s\S]{0,60}CTO_AGENT_ID[\s\S]{0,60}nowTs\.value,\s*1\s*\)\)/.test(page.src),
  'roleTasks 由 listRoleTasks(allSessions + activeMap + CTO_AGENT_ID + nowTs + 今日) 计算'
)
assert(
  /running: t\.status === 'running'/.test(page.src) && /activityAt: t\.activityAt/.test(page.src)
    && /statusLabel\} · \$\{formatTaskTime\(t\.activityAt\)\}/.test(page.src),
  '胶囊不区分是否运行（运行中显示脉动与耗时，其余显示状态与最后运行时间）'
)
assert(
  /function formatTaskTime\(ts\)/.test(page.src)
    && /b\.activityAt - a\.activityAt/.test(page.src),
  '当前查看任务回退时按最后运行时间并入排序'
)
assert(
  /当前查看 · \$\{statusLabel\}/.test(page.src) && /root\.roleKey === 'cto'/.test(page.src),
  '当前查看的首席技术官任务不在今日列表时也保留在候选中（含状态标注）'
)
assert(
  /今日暂无首席技术官任务/.test(page.tpl) && /sg-task-chip-meta/.test(page.tpl)
    && /sg-task-chip-dot/.test(page.tpl),
  '无今日任务时给空态提示，运行中任务胶囊带脉动点与耗时附注'
)
assert(
  /\.sg-task-filter \{[\s\S]{0,260}border-radius: 12px/.test(page.src) && /\.sg-task-chip\.is-active \{[\s\S]{0,120}border-color: #b8860b/.test(page.src),
  '筛选条与任务胶囊（含选中态）样式落地'
)
assert(
  /\[rootForFiles, \.\.\.children\]/.test(page.src),
  '根会话文件差异与子会话一起拉取（根节点点击查看时可见文件清单）'
)

// ===== 路由与 App.vue =====

assert(
  /path: '\/session-graph'/.test(routerSrc) && /name: 'SessionGraph'/.test(routerSrc)
    && /import\('\.\.\/components\/session\/SessionGraphPage\.vue'\)/.test(routerSrc),
  'router 注册 /session-graph（懒加载 SessionGraphPage）'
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

console.log(`\n共 ${passCount} 项 PASS，${failCount} 项 FAIL`)
