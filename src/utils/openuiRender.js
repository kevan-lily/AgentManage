// openui-lang 只读 UI 预览渲染（从 SessionConversationDrawer.vue 迁出，供 SessionMessageFlow 复用）
// 把 parseOpenuiProgram 解析出的组件树渲染成只读 VNode 树。原则：
//   - 只读预览：Button / Choice / Input 一律不可交互，只显示组件名与参数摘要；
//   - 内容安全：除 Text 正文走与消息正文同一套 marked 渲染（信任级别与既有 v-html 段一致）外，
//     其余用户字符串全部走文本插值（Vue 自动转义），绝不当 HTML 插入；
//   - 内容不丢：未知组件、缺参数、结构怪一律回落灰色只读小标签（ouUnknown），不报错不吞内容。
import { h } from 'vue'
import {
  ElAlert,
  ElCollapse,
  ElCollapseItem,
  ElDescriptions,
  ElDescriptionsItem,
  ElProgress,
  ElStep,
  ElSteps,
  ElTable,
  ElTableColumn,
  ElTag
} from 'element-plus'
import { isOpenuiNode, renderMarkdown } from './sessionMarkdown.js'

// el-tag 的 type（error 在 el-tag 里叫 danger）
const OU_TAG_TYPES = { success: 'success', warning: 'warning', error: 'danger', danger: 'danger', info: 'info', primary: 'primary' }
// el-alert 的 type（原生认 error）
const OU_ALERT_TYPES = { success: 'success', warning: 'warning', error: 'error', danger: 'error', info: 'info', primary: 'info' }
// el-step 合法 status，非法省略交给默认
const OU_STEP_STATUS = new Set(['wait', 'process', 'finish', 'error', 'success'])

// 参数值摘要（灰标签与悬浮提示用）：浅层字符串化，节点显示为 Component(参数…)，嵌套超一层折叠
function ouBrief(value, depth = 0) {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (isOpenuiNode(value)) return ouSummarize(value)
  if (Array.isArray(value)) return depth > 0 ? '[…]' : '[' + value.map((v) => ouBrief(v, depth + 1)).join(', ') + ']'
  if (typeof value === 'object') return depth > 0 ? '{…}' : '{' + Object.entries(value).map(([k, v]) => k + ': ' + ouBrief(v, depth + 1)).join(', ') + '}'
  return String(value)
}

// 节点 → `组件名(参数摘要)`；limit 截断展示长度（title 用大一点的额度看全文）
function ouSummarize(node, limit = 90) {
  const inner = (node.args || []).map((a) => ouBrief(a)).join(', ')
  const text = node.component + '(' + inner + ')'
  return text.length > limit ? text.slice(0, limit - 1) + '…' : text
}

// 取 args 里第一个字符串（Text/Card 标题、Badge 文案等）；skipSet 里的词（如 tone）跳过
function ouFirstString(args, skipSet) {
  for (const a of args) {
    if (typeof a === 'string' && (!skipSet || !skipSet.has(a.trim().toLowerCase()))) return a
  }
  return ''
}

// 拆出 tone 字符串（命中 toneMap 的第一个）与其余参数：Badge/Callout 两种参数写法都兼容
// （tone 在前在后都行：Badge("文本","success") 与 Badge("success","文本")）
function ouSplitTone(args, toneMap) {
  let tone = ''
  const rest = []
  for (const a of args) {
    const key = typeof a === 'string' ? a.trim().toLowerCase() : ''
    if (!tone && key && Object.prototype.hasOwnProperty.call(toneMap, key)) {
      tone = toneMap[key]
      continue
    }
    rest.push(a)
  }
  return { tone, rest }
}

function ouFirstArray(args) {
  for (const a of args) if (Array.isArray(a)) return a
  return null
}

// 第一个「用户写的普通对象参数」（排除组件节点本身）
function ouFirstObject(args) {
  for (const a of args) {
    if (a !== null && typeof a === 'object' && !Array.isArray(a) && !isOpenuiNode(a)) return a
  }
  return null
}

function ouFirstNumber(args) {
  for (const a of args) if (typeof a === 'number' && Number.isFinite(a)) return a
  return null
}

// KeyValue 数据源：对象参数的键值对，或数组参数里的对象 / [标签, 值] 二元项；最多收 30 对
function ouKeyValuePairs(args) {
  const pairs = []
  const push = (label, value) => {
    const l = String(label ?? '').trim()
    if (!l) return
    pairs.push({ label: l, value: typeof value === 'string' ? value : JSON.stringify(value) ?? '' })
  }
  for (const a of args) {
    if (a !== null && typeof a === 'object' && !Array.isArray(a) && !isOpenuiNode(a)) {
      for (const [k, v] of Object.entries(a)) push(k, v)
    } else if (Array.isArray(a)) {
      for (const item of a) {
        if (Array.isArray(item) && item.length >= 2) push(item[0], item[1])
        else if (item !== null && typeof item === 'object' && !isOpenuiNode(item)) {
          for (const [k, v] of Object.entries(item)) push(k, v)
        }
      }
    }
  }
  return pairs.slice(0, 30)
}

// Table 数据源：columns 取第一个字符串数组（或对象 columns/headers 字段），rows 取
// 「数组的数组」（或对象 rows 字段）；行与列数对齐（缺补空串），列≤12、行≤50 防撑爆
function ouTableData(args) {
  let columns = null
  let rows = null
  for (const a of args) {
    if (Array.isArray(a)) {
      if (!columns && a.length > 0 && a.every((x) => typeof x === 'string')) columns = a
      else if (!rows && a.length > 0 && a.every((x) => Array.isArray(x))) rows = a
    } else if (a !== null && typeof a === 'object' && !isOpenuiNode(a)) {
      if (!columns && Array.isArray(a.columns)) columns = a.columns.filter((x) => typeof x === 'string')
      if (!columns && Array.isArray(a.headers)) columns = a.headers.filter((x) => typeof x === 'string')
      if (!rows && Array.isArray(a.rows)) rows = a.rows
    }
  }
  if (!rows) return null
  if (!columns || columns.length === 0) {
    const width = rows.reduce((w, r) => Math.max(w, Array.isArray(r) ? r.length : 1), 0)
    columns = Array.from({ length: width || 1 }, (_v, i) => '列' + (i + 1))
  }
  const data = rows.map((r) => {
    const cells = Array.isArray(r) ? r : [r]
    const row = {}
    columns.forEach((_c, i) => {
      row['ouc' + i] = cells[i] === undefined || cells[i] === null ? '' : String(cells[i])
    })
    return row
  })
  return { columns: columns.slice(0, 12), rows: data.slice(0, 50) }
}

// Button / 未知组件：灰色只读小标签（组件名 + 参数摘要），title 给更长额度看全文
function ouUnknown(node) {
  const text = ouSummarize(node, 90)
  return h('span', { class: 'ou-unknown', title: ouSummarize(node, 400) }, text)
}

// 递归渲染：openui 节点 → VNode（children 由解析器展平过，这里只按 component 分发）
export function ouRenderNode(node) {
  if (!isOpenuiNode(node)) {
    return h('span', { class: 'ou-unknown' }, String(node ?? '')) // 防御：children 理论上只有节点
  }
  const children = node.children || []
  switch (node.component) {
    case 'Stack': // 纵向 flex
      return h('div', { class: 'ou-stack' }, children.map(ouRenderNode))
    case 'Row': // 横向 flex，可换行
      return h('div', { class: 'ou-row' }, children.map(ouRenderNode))
    case 'Card': { // 第一个字符串参数为标题
      const title = ouFirstString(node.args)
      return h('div', { class: 'ou-card' }, [
        title ? h('div', { class: 'ou-card-head' }, title) : null,
        h('div', { class: 'ou-card-body' }, children.map(ouRenderNode))
      ].filter(Boolean))
    }
    case 'Text': { // 正文按 markdown 渲染（breaks 保留换行）；无字符串参数回落灰标签
      const body = ouFirstString(node.args)
      if (!body) return ouUnknown(node)
      return h('div', { class: 'ou-text', innerHTML: renderMarkdown(body) })
    }
    case 'Badge': { // tone 映射 el-tag type；缺省 tone 不传 type（默认样式）
      const { tone, rest } = ouSplitTone(node.args, OU_TAG_TYPES)
      const label = rest.find((a) => typeof a === 'string' || typeof a === 'number')
      const type = tone || undefined
      return h(ElTag, { type, size: 'small' }, () => (label === undefined ? node.component : String(label)))
    }
    case 'Callout': { // el-alert；children 优先当正文，没有就用第二个字符串参数
      const { tone, rest } = ouSplitTone(node.args, OU_ALERT_TYPES)
      const strings = rest.filter((a) => typeof a === 'string')
      const slot = children.length > 0 ? () => children.map(ouRenderNode) : undefined
      return h(
        ElAlert,
        {
          type: tone || 'info',
          title: strings[0] || node.component,
          description: slot ? undefined : strings[1] || undefined,
          closable: false,
          showIcon: true
        },
        slot
      )
    }
    case 'KeyValue': { // el-descriptions（单列带边框）
      const pairs = ouKeyValuePairs(node.args)
      if (pairs.length === 0) return ouUnknown(node)
      return h(ElDescriptions, { column: 1, border: true, size: 'small' }, () =>
        pairs.map((p, i) => h(ElDescriptionsItem, { key: i, label: p.label }, () => p.value))
      )
    }
    case 'Table': { // el-table（列名 + 行数据）
      const table = ouTableData(node.args)
      if (!table) return ouUnknown(node)
      return h(ElTable, { data: table.rows, size: 'small', class: 'ou-table' }, () =>
        table.columns.map((label, i) => h(ElTableColumn, { key: i, prop: 'ouc' + i, label }))
      )
    }
    case 'Steps': { // el-steps（气泡偏窄用纵向）；items 的 title/description/status，
      // status 只认合法值，非法省略；markdown 字段按派单约定当 description 展示
      const items = ouFirstArray(node.args) || ouFirstObject(node.args)?.items
      if (!Array.isArray(items) || items.length === 0) return ouUnknown(node)
      const steps = items.map((it) => {
        const o = it !== null && typeof it === 'object' && !Array.isArray(it) ? it : { title: String(it ?? '') }
        const step = { title: String(o.title ?? o.label ?? '').trim() }
        const desc = String(o.description ?? o.markdown ?? o.text ?? '').trim()
        if (desc) step.description = desc
        const st = String(o.status ?? '').trim().toLowerCase()
        if (OU_STEP_STATUS.has(st)) step.status = st
        return step
      })
      return h(ElSteps, { direction: 'vertical', class: 'ou-steps' }, () =>
        steps.map((s, i) => h(ElStep, { key: i, ...s }))
      )
    }
    case 'Progress': { // el-progress：数字参数（或对象 value/percentage），clamp 到 0~100
      const obj = ouFirstObject(node.args)
      let pct = ouFirstNumber(node.args)
      if (pct === null && obj) {
        pct = typeof obj.value === 'number' ? obj.value : typeof obj.percentage === 'number' ? obj.percentage : null
      }
      if (pct === null) return ouUnknown(node)
      return h(ElProgress, { percentage: Math.min(100, Math.max(0, pct)) })
    }
    case 'Stat': { // 数字卡：第一个字符串是标签，第一个数字（或对象 value）是数值
      const obj = ouFirstObject(node.args)
      let label = ouFirstString(node.args)
      let value = ouFirstNumber(node.args)
      if (obj) {
        label = label || String(obj.label ?? obj.title ?? obj.name ?? '')
        if (value === null && obj.value !== undefined) value = obj.value
      }
      if (!label && (value === null || value === undefined)) return ouUnknown(node)
      return h('div', { class: 'ou-stat' }, [
        h('div', { class: 'ou-stat-label' }, label),
        h('div', { class: 'ou-stat-value' }, value === null || value === undefined ? '—' : String(value))
      ])
    }
    case 'Details': { // el-collapse 单项：第一个字符串参数是标题，children 是内容
      const title = ouFirstString(node.args) || '详情'
      if (children.length === 0) return ouUnknown(node)
      return h(ElCollapse, { class: 'ou-details' }, () => h(ElCollapseItem, { title }, () => children.map(ouRenderNode)))
    }
    default: // Button / Choice / Input / DateInput / Slider / Series / 未知组件：只读灰标签
      return ouUnknown(node)
  }
}

// 模板入口（函数式组件）：整个 openui 段渲染成一颗 VNode 树
export const OuNode = (props) => ouRenderNode(props.node)
OuNode.props = ['node']
