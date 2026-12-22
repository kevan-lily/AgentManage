// 思维脑网络布局纯函数模块（2026-12-22 用户确认：大脑思考式关系图谱）
// 契约：同输入同输出（确定性、无随机、无 Date.now），零依赖业务代码，可被 Node 校验脚本直接 import。
// 把思维片段按标签聚成脑区簇，簇内节点按黄金角螺线散布，中央放「思维中枢」节点并向各簇代表节点
// 连出语义光丝；片段对之间的语义边/词面边按贝塞尔弧连接并按总边数上限裁剪词面噪声边。
// 规格见 docs/superpowers/specs/2026-12-22-insight-brain-graph-design.md。
import { truncateToWidth } from './timelineLayout.js'

// 默认画布尺寸（与组件 viewBox 一致）
export const BRAIN_WIDTH = 720
export const BRAIN_HEIGHT = 380
// 脑区配色（按簇顺序循环）
export const BRAIN_COLORS = ['#60a5fa', '#fb7185', '#34d399', '#fbbf24', '#c084fc', '#22d3ee', '#f472b6', '#a3e635']
// 脑区数量上限（超出时按标签使用频次合并为「其他」脑区）
export const BRAIN_MAX_REGIONS = 8
// 渲染词面边上限（全量词面边可能有上万条，全画会变成毛线球；按权重复制前 N 条）
export const BRAIN_MAX_LEXICAL = 70
// 词面边最低展示权重（与 graphEdges 权重区间 0.4–1.0 对应）
export const BRAIN_MIN_LEXICAL_WEIGHT = 0.5
// 中央思维中枢节点 id
const HUB_ID = 'brain-hub'

// 主标签：取首个非空标签，无标签归「其他」
function primaryTagOf(entry) {
  const tags = Array.isArray(entry?.tags) ? entry.tags : []
  for (const t of tags) {
    if (typeof t === 'string' && t.trim()) return t.trim()
  }
  return '其他'
}

// 决定聚类方式并分簇：
// 1) 小样本或主标签种类 ≤ 上限：直接按主标签分簇（保留设计稿的三脑区效果）
// 2) 大数据集：取使用频次最高的标签当脑区（最多 上限-1 个），片段归入它命中的最高频标签，
//    一个高频标签都没命中的归「其他」；人数仅 1 的小脑区并入「其他」，避免出现孤立痛点
function groupClusters(nodes) {
  const primaryMap = new Map()
  for (const n of nodes) {
    const tag = primaryTagOf(n.entry)
    if (!primaryMap.has(tag)) primaryMap.set(tag, [])
    primaryMap.get(tag).push(n)
  }

  let groups
  if (primaryMap.size <= BRAIN_MAX_REGIONS) {
    groups = [...primaryMap.entries()].map(([tag, items]) => ({ tag, items }))
  } else {
    const freq = new Map()
    for (const n of nodes) {
      const tags = Array.isArray(n.entry?.tags) ? n.entry.tags : []
      for (const t of tags) {
        if (typeof t === 'string' && t.trim()) freq.set(t, (freq.get(t) || 0) + 1)
      }
    }
    const topTags = [...freq.keys()]
      .sort((a, b) => (freq.get(b) - freq.get(a)) || a.localeCompare(b, 'zh'))
      .slice(0, BRAIN_MAX_REGIONS - 1)
    const rank = new Map(topTags.map((t, i) => [t, i]))
    const map = new Map()
    for (const n of nodes) {
      const tags = Array.isArray(n.entry?.tags) ? n.entry.tags : []
      const matched = tags
        .filter((t) => typeof t === 'string' && rank.has(t))
        .sort((a, b) => rank.get(a) - rank.get(b))[0]
      const tag = matched || '其他'
      if (!map.has(tag)) map.set(tag, [])
      map.get(tag).push(n)
    }
    // 小簇合并进「其他」，保证脑区数量不超过上限且不出现过小区域
    const kept = []
    const others = map.get('其他') || []
    for (const [tag, items] of map) {
      if (tag === '其他') continue
      if (items.length < 2) others.push(...items)
      else kept.push({ tag, items })
    }
    if (others.length > 0) kept.push({ tag: '其他', items: others })
    groups = kept
  }

  return groups
    .sort((a, b) => (b.items.length - a.items.length) || a.tag.localeCompare(b.tag, 'zh'))
    .slice(0, BRAIN_MAX_REGIONS)
}

// 节点半径：小样本节点画大（设计稿的发光神经元），大数据集缩小防重叠；度数越高略大
function radiusOf(degree, nodeCount, scale) {
  const dense = nodeCount > 60
  let base
  if (nodeCount <= 24) base = 5.2 + Math.min(3, degree * 0.45)
  else if (dense) base = 3.2 + Math.min(2.2, degree * 0.25)
  else base = 4.2 + Math.min(2.5, degree * 0.35)
  return +Math.max(2.2, base * scale).toFixed(1)
}

// 脑区半径：按簇内条数估算，小样本更宽松，大数据集收紧
function clusterRadiusOf(count, nodeCount, scale) {
  const base = nodeCount <= 24
    ? 38 + Math.sqrt(count) * 16
    : 18 + Math.sqrt(count) * 6.4
  return Math.round(Math.max(32, Math.min(72, base)) * scale)
}

/**
 * 两个节点间的二次贝塞尔弧线几何（语义边朝一侧弯、词面边反向微弯）
 * @returns {{ d: string, mx: number, my: number }}
 */
export function brainEdgeCurve(p, q, kind = 'semantic') {
  const mx = (p.x + q.x) / 2
  const my = (p.y + q.y) / 2
  const dx = q.x - p.x
  const dy = q.y - p.y
  const len = Math.sqrt(dx * dx + dy * dy) || 1
  const bend = kind === 'lexical'
    ? -Math.max(7, Math.min(14, len * 0.045))
    : Math.max(10, Math.min(22, len * 0.075))
  const cx = mx + (-dy / len) * bend
  const cy = my + (dx / len) * bend
  return {
    d: `M ${p.x} ${p.y} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${q.x} ${q.y}`,
    mx,
    my
  }
}

function pairKeyOf(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`
}

/**
 * 构建思维脑网络布局
 * @param {Array<{id: string, entry: object}>} nodes 片段节点（entry 含 title/tags/body/updatedAt）
 * @param {Array<{a: string, b: string, kind: string, weight?: number, shared?: string[], reason?: string}>} links 片段关系边
 * @param {{ width?: number, height?: number }} opts 画布尺寸（宽度自适应，脑区环形展开）
 * @returns {{ width: number, height: number, clusters: Array, nodes: Array, links: Array, hub: object }}
 */
export function buildBrainLayout(nodes, links, opts = {}) {
  const o = opts && typeof opts === 'object' ? opts : {}
  const width = Number.isFinite(o.width) && o.width > 0 ? o.width : BRAIN_WIDTH
  const height = Number.isFinite(o.height) && o.height > 0 ? o.height : BRAIN_HEIGHT
  const scale = Math.max(0.62, Math.min(1.15, width / BRAIN_WIDTH))
  const validNodes = (Array.isArray(nodes) ? nodes : [])
    .filter((n) => n && typeof n === 'object' && typeof n.id === 'string' && n.id)
  if (validNodes.length === 0) {
    return { width, height, clusters: [], nodes: [], links: [], hub: null }
  }

  const validSet = new Set(validNodes.map((n) => n.id))
  const rawLinks = (Array.isArray(links) ? links : [])
    .filter((l) => l && validSet.has(l.a) && validSet.has(l.b) && l.a !== l.b)

  // 词面边裁剪：保留全部语义边，词面边按权重从高到低取前 N 条（同权重按节点对排序保证确定性）
  const semanticLinks = rawLinks.filter((l) => l.kind !== 'lexical')
  const lexicalLinks = rawLinks
    .filter((l) => l.kind === 'lexical' && (typeof l.weight !== 'number' || l.weight >= BRAIN_MIN_LEXICAL_WEIGHT))
    .sort((a, b) => ((b.weight ?? 0) - (a.weight ?? 0)) || pairKeyOf(a.a, a.b).localeCompare(pairKeyOf(b.a, b.b)))
    .slice(0, BRAIN_MAX_LEXICAL)
  const keptBase = semanticLinks.concat(lexicalLinks)

  const degree = new Map()
  for (const l of keptBase) {
    degree.set(l.a, (degree.get(l.a) || 0) + 1)
    degree.set(l.b, (degree.get(l.b) || 0) + 1)
  }

  const groups = groupClusters(validNodes)
  const clusters = []
  const clusterItems = []
  const outNodes = []
  const K = groups.length
  const startAngle = -3 * Math.PI / 4
  const rx = Math.max(width * 0.33, 96)
  const ry = height * 0.31

  groups.forEach((group, ci) => {
    const count = group.items.length
    const color = BRAIN_COLORS[ci % BRAIN_COLORS.length]
    const r = clusterRadiusOf(count, validNodes.length, scale)
    let cx
    let cy
    if (K === 1) {
      cx = width / 2
      cy = Math.max(r + 26, height * 0.3)
    } else {
      const angle = startAngle + ci * (Math.PI * 2 / K)
      cx = width / 2 + Math.cos(angle) * rx
      cy = height / 2 + Math.sin(angle) * ry
    }
    // 夹在画布内（顶部多留标签高度，底部留边距）
    cx = Math.round(Math.min(width - r - 12, Math.max(r + 12, cx)))
    cy = Math.round(Math.min(height - r - 8, Math.max(r + 26, cy)))

    clusters.push({ key: 'cluster-' + ci, index: ci, tag: group.tag, label: group.tag, color, cx, cy, r, count })
    clusterItems.push(group.items)

    const spiralMax = count === 1 ? 0 : r * 0.78
    group.items.forEach((n, idx) => {
      // 黄金角螺线：叶片式散开、确定不重叠
      const angle = -Math.PI / 2 + idx * 2.399963229728653
      const dist = Math.sqrt((idx + 0.35) / count) * spiralMax
      const x = Math.round(cx + Math.cos(angle) * dist)
      const y = Math.round(cy + Math.sin(angle) * dist)
      const deg = degree.get(n.id) || 0
      const nodeR = radiusOf(deg, validNodes.length, scale)
      const fullTitle = typeof n.entry?.title === 'string' && n.entry.title.trim() ? n.entry.title : '（无标题）'
      const labelGap = nodeR >= 5 ? 7 : 10
      outNodes.push({
        id: n.id,
        entry: n.entry,
        fullTitle,
        shortTitle: truncateToWidth(fullTitle, 120, 10.5),
        tags: Array.isArray(n.entry?.tags) ? n.entry.tags : [],
        time: n.entry?.updatedAt ?? null,
        cluster: group.tag,
        clusterIndex: ci,
        color,
        x,
        y,
        r: nodeR,
        labelDy: idx % 2 === 0 ? -(nodeR + labelGap) : nodeR + labelGap + 2,
        delay: (outNodes.length * 0.3) % 1.8,
        isHub: false
      })
    })
  })

  const hubNode = {
    id: HUB_ID,
    entry: null,
    fullTitle: '思维中枢',
    shortTitle: '思维中枢',
    tags: ['全部片段'],
    time: null,
    cluster: '',
    clusterIndex: -1,
    color: '#e2e8f0',
    x: Math.round(width / 2),
    y: Math.round(height * 0.52),
    r: Math.round(12 * Math.min(1, scale + 0.08)),
    labelDy: 26,
    delay: 0,
    isHub: true,
    body: `当前共 ${validNodes.length} 条思维片段，覆盖 ${clusters.length} 个脑区：${clusters.map((c) => c.tag).join('、')}。点击任一节点查看片段全文。`
  }
  outNodes.push(hubNode)

  const byId = new Map(outNodes.map((n) => [n.id, n]))
  const allLinks = keptBase.slice()
  // 中央中枢向各脑区代表节点（簇内连接度最高者，同度取输入顺序靠前者）连语义光丝
  clusterItems.forEach((items, ci) => {
    let rep = items[0]
    let repDeg = -1
    for (const n of items) {
      const d = degree.get(n.id) || 0
      if (d > repDeg) { rep = n; repDeg = d }
    }
    allLinks.push({ a: HUB_ID, b: rep.id, kind: 'semantic', reason: clusters[ci].tag, virtual: true })
  })

  // 同一对只出一条边并统一成三种展示类型：semantic / lexical / both
  const outLinks = []
  const seen = new Set()
  for (const l of allLinks) {
    const key = pairKeyOf(l.a, l.b)
    if (seen.has(key)) continue
    seen.add(key)
    const p = byId.get(l.a)
    const q = byId.get(l.b)
    if (!p || !q) continue
    const sourceKind = l.kind === 'both' ? 'both' : (l.kind === 'lexical' ? 'lexical' : 'semantic')
    const kind = sourceKind === 'lexical' ? 'lexical' : 'semantic'
    const curve = brainEdgeCurve(p, q, kind)
    outLinks.push({
      key,
      a: l.a,
      b: l.b,
      kind,
      sourceKind,
      reason: l.reason || '',
      weight: typeof l.weight === 'number' ? l.weight : null,
      d: curve.d,
      mx: curve.mx,
      my: curve.my,
      opacity: kind === 'lexical' ? 0.3 : 0.5,
      pulse: kind === 'semantic'
    })
  }

  return { width, height, clusters, nodes: outNodes, links: outLinks, hub: hubNode }
}

// 中心节点 id 常量（校验与组件共用）
export const BRAIN_HUB_ID = HUB_ID
