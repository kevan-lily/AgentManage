// timelineLayout —— 时间主轴+枝干布局纯函数模块（零依赖、无随机、无 Date.now）
// 契约：同输入同输出（确定性）；只吃传入数据，不读全局时间。
// 产出坐标全部落在 opts 画布内；条目按 createdAt 落轴（左旧右新），
// 近邻聚簇共用簇心，簇内成员 dot 沿主轴错开、枝干对生斜向扇出（up 左上 / down 右下），
// 超大簇深层成员走压缩尾与斜尾层防出画布；
// 标题与标签叶各带锚点方向（start/end）与可用宽 maxPx，组件按 estimateTextWidth 截断。
// 规格来源：docs/superpowers/specs/2026-12-10-insight-graph-timeline-design.md「布局算法」节。

// 默认画布参数：520×380（与 InsightStream 图谱 viewBox 一致），主轴 y 居中
const DEFAULTS = {
  width: 520,
  height: 380,
  leftMargin: 40,
  rightMargin: 40,
  trunkY: 190,
  clusterGap: 30,
  laneSpacing: 30,
  leafSpacing: 12,
  // v2 成员级几何参数（审查修复 C1/C2/C3/I4/I5/I6）
  dotStep: 9,    // 簇内主轴 dot 横向错开步距（相邻成员 dot 距 9；保证相邻 up/down 枝干胶囊距 ≥ 7）
  fanStep: 14,   // 枝干斜向扇出步距（tier 越深末端越斜）
  minTextPx: 22, // 标题/叶可用宽下限（极端拥挤时保底约 2 字）
  maxTitlePx: 160, // 标题截断上限（约 14 字，克制原则）
  maxLeafPx: 120,  // 叶文本截断上限（约 10-12 字）
  bandGap: 16,   // 文字带纵向间距阈值：同侧其他成员 BE.y 差小于它视为同带邻居
  rowPad: 6,     // 走廊平分后对向行之间留的缝
  topSafe: 8,    // 纵向安全界：文字/叶不出画布顶底
  bottomSafe: 8,
}

// 压缩尾起点：slot ≥ tailFrom 的成员改用 12px 密集层（防大簇深层出画布）
const TAIL_FROM = 4
// 斜尾起点：slot ≥ skewFrom 的成员 y 钉在最后一层、末端改为向画布中心斜排
const SKEW_FROM = 7

// 字符宽度启发（与旧版 estimateTextWidth 同口径）：
// ASCII 记 0.6em，其余（CJK、全角标点等）记 1em；按 Unicode 码点迭代，代理对不切半
export function estimateTextWidth(text, fontSize = 11) {
  if (text == null) return 0
  let w = 0
  for (const ch of String(text)) {
    w += ch.codePointAt(0) < 0x80 ? fontSize * 0.6 : fontSize
  }
  return w
}

// 按可用像素截断（尾部补省略号；省略号按 1em 预留）
export function truncateToWidth(text, maxPx, fontSize = 11) {
  const s = String(text ?? '')
  if (estimateTextWidth(s, fontSize) <= maxPx) return s
  let out = ''
  let w = 0
  for (const ch of s) {
    const cw = ch.codePointAt(0) < 0x80 ? fontSize * 0.6 : fontSize
    if (w + cw > maxPx - fontSize) break
    out += ch
    w += cw
  }
  return out + '…'
}

// 时间戳 → 「HH:mm」刻度文字
function fmtTick(ts) {
  const d = new Date(ts)
  const p = (x) => String(x).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

// 本地日期「MM-DD」（跨天分隔线标签；与 fmtTick 同用本地时区口径）
function fmtDate(ts) {
  const d = new Date(ts)
  const p = (x) => String(x).padStart(2, '0')
  return `${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v))

/**
 * 计算时间主轴布局（v2：成员级几何 + 文字锚点/可用宽）。
 * @param {Array<{id: string, title?: string, tags?: string[], createdAt?: number}>} entries 片段数组
 * @param {object} [opts] 画布参数（见 DEFAULTS）
 * @returns {{trunk: {x1: number, y: number, x2: number}, ticks: Array<{x: number, label: string}>,
 *           nodes: Array<{id, clusterX, dotX, trunkY, side, tier, slot, branchEnd: {x, y},
 *           title: {x, y, anchor: 'start'|'end', maxPx},
 *           tags: Array<{text, x, y, anchor: 'start'|'end', maxPx}>}>,
 *           groups: Array<{x, ids: string[]}>}}
 */
export function timelineLayout(entries, opts = {}) {
  const {
    width, height, leftMargin, rightMargin, trunkY, clusterGap, laneSpacing, leafSpacing,
    dotStep, fanStep, minTextPx, maxTitlePx, maxLeafPx, bandGap, rowPad, topSafe, bottomSafe,
  } = { ...DEFAULTS, ...opts }
  const usableW = width - leftMargin - rightMargin
  const trunk = { x1: leftMargin, y: trunkY, x2: width - rightMargin }

  // 1. 空数组：空节点空刻度空簇，主轴仍返回（模板层可画空轴）
  if (!Array.isArray(entries) || entries.length === 0) {
    return { trunk, ticks: [], nodes: [], groups: [], daySplits: [] }
  }

  // 2. 排序：createdAt 升序（缺失按 0 兜底），同值按 id 字典序稳定
  const sorted = [...entries].sort((a, b) => {
    const ta = a.createdAt ?? 0
    const tb = b.createdAt ?? 0
    if (ta !== tb) return ta - tb
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  // 3. 时间 → x 线性映射（仅用于聚簇距离判断）；t1 == t0 时全部落同一点（聚单簇，由簇级等距居中）
  const ts = sorted.map(e => e.createdAt ?? 0)
  const t0 = ts[0]
  const t1 = ts[ts.length - 1]
  const xOf = (i) => {
    if (t1 === t0) return leftMargin + usableW / 2
    return leftMargin + ((ts[i] - t0) / (t1 - t0)) * usableW
  }
  const rawX = sorted.map((_, i) => xOf(i))

  // 4. 聚簇：单遍扫描，相邻条目 x 距离小于 clusterGap 归同一簇（链式传递）；簇心取均值
  const clusters = []
  let cur = [0]
  for (let i = 1; i < sorted.length; i++) {
    if (rawX[i] - rawX[i - 1] < clusterGap) {
      cur.push(i)
    } else {
      clusters.push(cur)
      cur = [i]
    }
  }
  clusters.push(cur)

  // 5. 成员基础几何：dot 沿主轴错开、枝干向画布中心斜向扇出、深层压缩尾/斜尾
  //    fanDir 朝画布中心（左半簇向右斜、右半簇向左斜）：up/down 同向斜、线束互为
  //    平行展开（平行距 ≈ 14.5px）；dot 错开基准整体钳在 margin 内，防边缘簇折线撞界
  //    簇级等距：簇心在可用宽上均匀铺开（首尾内缩半格），时间空档不再撕裂分布；
  //    簇均时间与簇心一一对应，供刻度反解真实时间
  const members = [] // { entry, clusterX, dotX, side, slot, branchEnd }
  const groups = []
  const midX = (leftMargin + width - rightMargin) / 2
  const N = clusters.length
  const centers = []
  const clusterTimes = []
  for (let ci = 0; ci < N; ci++) {
    const idxs = clusters[ci]
    const clusterX = leftMargin + usableW * (ci + 0.5) / N
    centers.push(clusterX)
    clusterTimes.push(idxs.reduce((s, i) => s + ts[i], 0) / idxs.length)
    groups.push({ x: clusterX, ids: idxs.map(i => sorted[i].id) })
    const n = idxs.length
    const fanDir = clusterX <= midX ? 1 : -1
    // 簇内 dot 步距随簇「领地」（等距下 usableW/N）自适应：数据少（领地宽裕）时铺开到
    // 领地 55% 免得挤成一团，多成员时保底 dotStep=9（相邻枝干胶囊距 ≥7）、封顶领地 85%
    // 防撞邻簇；单成员钉簇心不变，dotBase=等距簇心的越界防线结构不变
    const territory = usableW / N
    const effStep = n > 1
      ? Math.min(Math.max(dotStep, (territory * 0.55) / (n - 1)), (territory * 0.85) / (n - 1))
      : dotStep
    const spread = (n - 1) * effStep
    const dotBase = clusterX
    for (let k = 0; k < n; k++) {
      const i = idxs[k]
      const e = sorted[i]
      // 多成员簇：序号 k 偶上奇下、slot 逐层外推；单成员簇：按全局序号奇偶交替（slot=0）
      const isSingle = n === 1
      const side = isSingle ? (i % 2 === 0 ? 'up' : 'down') : (k % 2 === 0 ? 'up' : 'down')
      const slot = isSingle ? 0 : Math.floor(k / 2)
      const dir = side === 'up' ? -1 : 1
      const dotX = dotBase + (isSingle ? 0 : (k - (n - 1) / 2) * effStep)
      // 枝干末端 y：slot 0-3 常规层（30px 间距）；4-6 压缩尾（12px）；≥7 钉最后一层
      const ySlot = slot >= SKEW_FROM ? 6 : slot
      const yDeep = ySlot <= 3
        ? trunkY + dir * (ySlot + 1) * laneSpacing
        : dir > 0
          ? trunkY + 4 * laneSpacing + (ySlot - 3) * 12
          : trunkY - 4 * laneSpacing - (ySlot - 3) * 12
      // 枝干末端 x：统一沿 fanDir 外斜（slot 越深越斜）；≥7 钉最后一层 y 继续外斜
      const beX = dotX + fanDir * fanStep * (slot + 1)
      members.push({
        entry: e,
        clusterX,
        dotX,
        side,
        slot,
        branchEnd: { x: clamp(beX, leftMargin, width - rightMargin), y: yDeep },
      })
    }
  }

  // 8. 时间刻度：主轴视觉等距 5 点（含两端），时间按「相邻簇心之间线性插值簇均时、两端钳制」
  //    反解标注（簇级等距下 x 不再与时间成正比，刻度数字仍真实）；时间跨度为零无刻度
  const ticks = []
  if (t1 > t0) {
    const tAt = (x) => {
      if (N === 1) return clusterTimes[0]
      if (x <= centers[0]) return clusterTimes[0]
      if (x >= centers[N - 1]) return clusterTimes[N - 1]
      for (let i = 1; i < N; i++) {
        if (x <= centers[i]) {
          const f = (x - centers[i - 1]) / (centers[i] - centers[i - 1])
          return clusterTimes[i - 1] + f * (clusterTimes[i] - clusterTimes[i - 1])
        }
      }
      return clusterTimes[N - 1]
    }
    for (let i = 0; i <= 4; i++) {
      const x = leftMargin + usableW * i / 4
      ticks.push({ x, label: fmtTick(tAt(x)) })
    }
  }

  // 6. 文字行走廊：同侧、枝干末端同带（BE.y 差 < bandGap）的其他成员互为邻居，
  //    界取双方 BE.x 的中点 ± 6（走廊平分：对向延伸的行在中点相遇，互不越界）
  //    anchor 取空间更大一侧，可用宽 maxPx 钳 [minTextPx, 上限]
  const bySide = { up: [], down: [] }
  for (const m of members) bySide[m.side].push(m)
  const textGeom = (m) => {
    const others = bySide[m.side].filter(o => o !== m && Math.abs(o.branchEnd.y - m.branchEnd.y) < bandGap)
    let leftBound = leftMargin
    let rightBound = width - rightMargin
    for (const o of others) {
      // 走廊平分：对向行的极限位置之间留一道缝
      const mid = (o.branchEnd.x + m.branchEnd.x) / 2
      if (o.branchEnd.x < m.branchEnd.x) leftBound = Math.max(leftBound, mid - rowPad)
      else rightBound = Math.min(rightBound, mid + rowPad)
    }
    const availL = m.branchEnd.x - 4 - leftBound
    const availR = rightBound - m.branchEnd.x - 4
    const anchor = availR >= availL ? 'start' : 'end'
    const x = anchor === 'start' ? m.branchEnd.x + 4 : m.branchEnd.x - 4
    return { anchor, x, avail: Math.max(availL, availR), leftBound, rightBound }
  }

  // 7. 组装节点：枝干末端两行——标题行与标签叶行（叶行独立预算，y 错 12px），
  //    行宽不足时逐叶丢弃并追加「+N」合成叶（点开全文可见全量标签）；
  //    跨 tier 的叶行与上一 tier 标题行纵向间隔 7px，天然分层不叠
  const nodes = []
  const rowGap = 8
  for (const m of members) {
    const { anchor, x, avail, leftBound, rightBound } = textGeom(m)
    const titleY = m.side === 'up' ? m.branchEnd.y + 6 : m.branchEnd.y - 5
    const leafY = m.side === 'up' ? m.branchEnd.y - 6 : m.branchEnd.y + 7
    // 标题预算：行宽 55%，钳 [minTextPx, maxTitlePx]
    const titleMaxPx = clamp(avail * 0.55, minTextPx, maxTitlePx)
    const titleFull = m.entry.title == null ? '' : String(m.entry.title)
    const titlePx = Math.min(estimateTextWidth(titleFull, 11), titleMaxPx)
    // 叶行预算：全额 avail；叶宽 = 自然宽钳 [minTextPx, maxLeafPx]，放不下即止
    const rawTags = m.entry.tags || []
    let used = 0
    const kept = []
    for (const text of rawTags) {
      const w = clamp(estimateTextWidth(text, 10), minTextPx, maxLeafPx)
      if (used + rowGap + w > avail) break
      used += rowGap + w
      kept.push({ text, w })
    }
    // 丢弃 ≥ 2 个叶时追加「+N」合成叶（宽度按 ASCII 口径估 5 字符内）
    const dropped = rawTags.length - kept.length
    if (dropped >= 2) {
      const w = estimateTextWidth(`+${dropped}`, 10)
      if (used + rowGap + w <= avail) {
        used += rowGap + w
        kept.push({ text: `+${dropped}`, w })
      }
    }
    // 行包络钳制：行整体平移回 [leftBound, rightBound] 走廊内（minTextPx 下限钳
    // 可能使行宽越过走廊，此时行贴障碍侧排放；画布 margin 为最终不可越界）
    const rowX = anchor === 'start'
      ? Math.max(Math.min(x, rightBound - titlePx), leftMargin)
      : Math.min(Math.max(x, leftBound + titlePx), width - rightMargin)
    // 叶行排布：同 anchor、从叶行锚点（与标题行同起点规则）向延伸方向依次排
    const leafX = anchor === 'start' ? m.branchEnd.x + 4 : m.branchEnd.x - 4
    let cursor = leafX
    const tags = kept.map((t) => {
      cursor += anchor === 'start' ? rowGap : -rowGap
      const tx = cursor
      cursor += anchor === 'start' ? t.w : -t.w
      return { text: t.text, x: tx, y: leafY, anchor, maxPx: t.w }
    })
    nodes.push({
      id: m.entry.id,
      clusterX: m.clusterX,
      dotX: m.dotX,
      trunkY,
      side: m.side,
      tier: Math.min(m.slot, 4), // 亮度档位：常规 0-3、尾层归 4
      slot: m.slot,
      branchEnd: m.branchEnd,
      title: { x: rowX, y: titleY, anchor, maxPx: titleMaxPx },
      tags,
    })
  }

  // 9. 跨天分隔：相邻簇均时间「本地日期」不同时，在两簇心中点画分隔（标后簇进入的日期 MM-DD）。
  //    只报几何位置与标签，画线由组件负责（规格红线：几何只出自本函数）
  const daySplits = []
  for (let i = 1; i < N; i++) {
    if (new Date(clusterTimes[i - 1]).toDateString() !== new Date(clusterTimes[i]).toDateString()) {
      daySplits.push({ x: (centers[i - 1] + centers[i]) / 2, label: fmtDate(clusterTimes[i]) })
    }
  }

  return { trunk, ticks, nodes, groups, daySplits }
}
