// timelineLayout —— 时间主轴+枝干布局纯函数模块（零依赖、无随机、无 Date.now）
// 契约：同输入同输出（确定性）；只吃传入数据，不读全局时间。
// 产出坐标全部落在 opts 画布内；条目按 createdAt 落轴（左旧右新），
// 近邻聚簇共用簇心，簇内/单簇枝干上下交替长出，标签叶沿枝干方向逐级外延。
// 规格来源：docs/superpowers/specs/2026-12-10-insight-graph-timeline-design.md「布局算法」节。

// 默认画布参数：520×380（与 InsightStream 图谱 viewBox 一致），主轴 y 居中
const DEFAULTS = {
  width: 520,
  leftMargin: 40,
  rightMargin: 40,
  trunkY: 190,
  clusterGap: 30,
  laneSpacing: 30,
  leafSpacing: 12,
}

// 时间戳 → 「HH:mm」刻度文字
function fmtTick(ts) {
  const d = new Date(ts)
  const p = (x) => String(x).padStart(2, '0')
  return `${p(d.getHours())}:${p(d.getMinutes())}`
}

/**
 * 计算时间主轴布局。
 * @param {Array<{id: string, title?: string, tags?: string[], createdAt?: number}>} entries 片段数组
 * @param {object} [opts] 画布参数（见 DEFAULTS）
 * @returns {{trunk: {x1: number, y: number, x2: number}, ticks: Array<{x: number, label: string}>,
 *           nodes: Array<{id, clusterX, trunkY, side, tier, branchEnd: {x, y},
 *           labelAnchor: {x, y}, tags: Array<{text, x, y}>}>, groups: Array<{x, ids: string[]}>}}
 */
export function timelineLayout(entries, opts = {}) {
  const { width, leftMargin, rightMargin, trunkY, clusterGap, laneSpacing, leafSpacing } = {
    ...DEFAULTS, ...opts,
  }
  const usableW = width - leftMargin - rightMargin
  const trunk = { x1: leftMargin, y: trunkY, x2: width - rightMargin }

  // 1. 空数组：空节点空刻度空簇，主轴仍返回（模板层可画空轴）
  if (!Array.isArray(entries) || entries.length === 0) {
    return { trunk, ticks: [], nodes: [], groups: [] }
  }

  // 2. 排序：createdAt 升序（缺失按 0 兜底），同值按 id 字典序稳定
  const sorted = [...entries].sort((a, b) => {
    const ta = a.createdAt ?? 0
    const tb = b.createdAt ?? 0
    if (ta !== tb) return ta - tb
    return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
  })

  // 3. 时间 → x 线性映射；t1 == t0 时改均匀分布（避免全堆一点）
  const ts = sorted.map(e => e.createdAt ?? 0)
  const t0 = ts[0]
  const t1 = ts[ts.length - 1]
  const xOf = (i) => {
    if (t1 === t0) {
      // 单条居中；多条均匀铺满可用区间
      return sorted.length === 1 ? leftMargin + usableW / 2 : leftMargin + (i * usableW) / (sorted.length - 1)
    }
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

  // 8. 时间刻度：约 5 个等距（含两端）「HH:mm」，置于主轴下方；时间跨度为零无刻度
  const ticks = []
  if (t1 > t0) {
    for (let i = 0; i <= 4; i++) {
      const t = t0 + ((t1 - t0) * i) / 4
      ticks.push({ x: leftMargin + ((t - t0) / (t1 - t0)) * usableW, label: fmtTick(t) })
    }
  }

  // 5/6/7. 簇内堆叠与枝干、标签叶坐标
  const nodes = []
  const groups = []
  for (const members of clusters) {
    const clusterX = members.reduce((s, i) => s + rawX[i], 0) / members.length
    groups.push({ x: clusterX, ids: members.map(i => sorted[i].id) })
    for (let k = 0; k < members.length; k++) {
      const i = members[k]
      const e = sorted[i]
      // 多成员簇：序号 k 偶上奇下、tier 逐层外推；单成员簇：按全局序号奇偶交替（tier=0）
      const isSingle = members.length === 1
      const side = isSingle
        ? (i % 2 === 0 ? 'up' : 'down')
        : (k % 2 === 0 ? 'up' : 'down')
      const tier = isSingle ? 0 : Math.floor(k / 2)
      const dir = side === 'up' ? -1 : 1
      const branchEnd = { x: clusterX, y: trunkY + dir * (tier + 1) * laneSpacing }
      // 标签叶：从枝干末端沿枝干方向逐个外延，文本挂在叶圆点右侧
      const tags = (e.tags || []).map((text, k2) => ({
        text,
        x: clusterX + 4,
        y: branchEnd.y + dir * (k2 + 1) * leafSpacing,
      }))
      nodes.push({
        id: e.id,
        clusterX,
        trunkY,
        side,
        tier,
        branchEnd,
        labelAnchor: { x: clusterX, y: branchEnd.y },
        tags,
      })
    }
  }

  return { trunk, ticks, nodes, groups }
}
