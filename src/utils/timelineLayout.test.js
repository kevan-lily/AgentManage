// timelineLayout 单测 —— 时间主轴+枝干布局纯函数（node:test，node --test 直接跑）
// 用例口径来自计划 Task 1 / spec「确定性与测试」节：
// 空数组、单条居中、时间递增单调、全同时间均匀、同簇堆叠不重叠、无 NaN、
// 画布边界内、createdAt 缺失兜底、稳定排序、确定性、语义边端点过滤。
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { timelineLayout } from './timelineLayout.js'

// 组件同款画布参数（520×380，主轴 y=190，聚簇阈值 30，枝干层距 30，标签叶距 12）
const OPTS = { width: 520, leftMargin: 40, rightMargin: 40, trunkY: 190, clusterGap: 30, laneSpacing: 30, leafSpacing: 12 }

// 造条目工具：字段对齐 store.insightEntries 元素形状
function mk(id, createdAt, tags = ['t']) {
  return { id, title: `标题-${id}`, tags, body: '正文', source: 'manual', createdAt, updatedAt: createdAt }
}

// 用例 1：空数组 —— 空节点空刻度空簇，主轴仍给出（模板层可画空轴）
test('空数组返回空节点空刻度', () => {
  const r = timelineLayout([], OPTS)
  assert.deepEqual(r.ticks, [])
  assert.deepEqual(r.nodes, [])
  assert.deepEqual(r.groups, [])
  assert.ok(r.trunk && typeof r.trunk.x1 === 'number', 'trunk 应为数值字段')
  assert.ok(typeof r.trunk.y === 'number')
})

// 用例 2：单条 —— 居中不除零（t1==t0 且 n==1 的兜底分支）
test('单条居中不除零', () => {
  const r = timelineLayout([mk('a', 1000)], OPTS)
  assert.equal(r.nodes.length, 1)
  assert.equal(r.nodes[0].clusterX, 260, '单条应居中在可用区间中点 (40+480)/2')
  assert.equal(r.nodes[0].id, 'a')
})

// 用例 3：时间递增 —— clusterX 沿主轴单调递增（左旧右新）
test('时间递增 clusterX 单调递增', () => {
  const r = timelineLayout([mk('c', 3000), mk('a', 1000), mk('b', 2000)], OPTS)
  const xs = r.nodes.map(n => n.clusterX)
  assert.ok(xs[0] < xs[1] && xs[1] < xs[2], `clusterX 应单调递增，实际 ${xs}`)
  assert.equal(r.nodes[0].id, 'a', '最早时间排最左')
})

// 用例 4：全同时间 —— 簇级等距下聚单簇居中，簇内 dot 逐条错开（不重叠、不出画布）
test('全同时间聚单簇居中 dot 错开不重叠', () => {
  const entries = Array.from({ length: 11 }, (_, i) => mk(`e${i}`, 5000))
  const r = timelineLayout(entries, OPTS)
  assert.equal(r.groups.length, 1, '全同时间应聚成单簇')
  assert.equal(r.nodes.length, 11)
  const xs = r.nodes.map(n => n.dotX)
  for (let i = 1; i < xs.length; i++) {
    assert.ok(Math.abs(xs[i] - xs[i - 1]) >= 7, `相邻 dot 间距应 ≥ 7，实际 ${Math.abs(xs[i] - xs[i - 1])}`)
  }
  for (const x of xs) {
    assert.ok(x >= OPTS.leftMargin && x <= 520 - OPTS.rightMargin, `dotX ${x} 出画布`)
  }
})

// 用例 5：近同时间 5 条 —— 聚成一簇，簇内上下交替堆叠，枝干末端两两不重叠（层距 30 > 阈值 16）
test('近同时间 5 条聚成一簇上下堆叠不重叠', () => {
  // 模拟真实数据比例：总时间跨度 ~67 分钟，5 条聚在 4 秒内 → x 差 < 1px，远小于 clusterGap
  const entries = Array.from({ length: 5 }, (_, i) => mk(`e${i}`, i * 1000)).concat([mk('far', 4000000)])
  const r = timelineLayout(entries, OPTS)
  assert.equal(r.groups.length, 2, '5 条近邻应聚成一簇，远端 1 条另一簇')
  const near = r.groups.find(g => g.ids.length === 5)
  assert.ok(near, '应存在 5 成员的簇')
  const ys = r.nodes.filter(n => near.ids.includes(n.id)).map(n => n.branchEnd.y)
  for (let i = 0; i < ys.length; i++) {
    for (let j = i + 1; j < ys.length; j++) {
      assert.ok(Math.abs(ys[i] - ys[j]) >= 16, `枝干末端 y 应错开 ≥ 16，实际 e${i}=${ys[i]} e${j}=${ys[j]}`)
    }
  }
  // 簇内 k 偶数 up / 奇数 down，首位应朝上
  const first = r.nodes.find(n => n.id === 'e0')
  const second = r.nodes.find(n => n.id === 'e1')
  assert.equal(first.side, 'up')
  assert.equal(second.side, 'down')
  // 主轴圆点共用簇心（同簇同 x）
  for (const n of r.nodes) {
    if (near.ids.includes(n.id)) assert.equal(n.clusterX, near.x)
  }
})

// 用例 6：全字段有限（无 NaN/Infinity）
test('所有坐标有限且在画布内', () => {
  const entries = [
    mk('a', 1000, ['x', 'y', 'z']),
    mk('b', 2000),
    Array.from({ length: 4 }, (_, i) => mk(`c${i}`, 3000 + i)),
    mk('d', 4000, ['长标签文字测试']),
  ].flat()
  const r = timelineLayout(entries, OPTS)
  assert.ok(r.nodes.length > 0)
  for (const n of r.nodes) {
    const all = [n.clusterX, n.dotX, n.trunkY, n.branchEnd.x, n.branchEnd.y, n.title.x, n.title.y]
    for (const v of all) {
      assert.ok(Number.isFinite(v), `坐标应有限，实际 ${v}（节点 ${n.id}）`)
    }
    assert.ok(n.clusterX >= 0 && n.clusterX <= 520, `clusterX 应在画布内，实际 ${n.clusterX}`)
    assert.ok(n.branchEnd.y >= 0 && n.branchEnd.y <= 380, `branchEnd.y 应在画布内，实际 ${n.branchEnd.y}`)
    for (const t of n.tags) {
      assert.ok(Number.isFinite(t.x) && Number.isFinite(t.y), `标签叶坐标应有限，实际 (${t.x}, ${t.y})`)
      assert.ok(t.y >= 0 && t.y <= 380, `标签叶 y 应在画布内，实际 ${t.y}`)
    }
  }
  for (const tk of r.ticks) {
    assert.ok(Number.isFinite(tk.x) && tk.x >= 0 && tk.x <= 520, `刻度 x 应有限且在画布内`)
    assert.ok(typeof tk.label === 'string' && /^\d{2}:\d{2}$/.test(tk.label), `刻度 label 应为 HH:mm，实际 ${tk.label}`)
  }
})

// 用例 7：createdAt 缺失 —— 按 0 兜底，不 NaN 不抛错
test('createdAt 缺失按 0 兜底不 NaN', () => {
  const entries = [mk('bad', undefined), mk('good', 2000)]
  const r = timelineLayout(entries, OPTS)
  assert.equal(r.nodes.length, 2)
  for (const n of r.nodes) {
    assert.ok(Number.isFinite(n.clusterX), `缺失 createdAt 的节点坐标应有限，实际 ${n.clusterX}`)
  }
  assert.equal(r.nodes[0].id, 'bad', 'createdAt 按 0 兜底排最左')
})

// 用例 8：同 createdAt —— id 字典序稳定排序（同时间簇内顺序可复现）
test('同 createdAt 按 id 字典序稳定', () => {
  const r = timelineLayout([mk('b', 5000), mk('a', 5000), mk('c', 5000)], OPTS)
  assert.deepEqual(r.nodes.map(n => n.id), ['a', 'b', 'c'])
})

// 用例 9：确定性 —— 同输入两次调用输出一致（无随机、无 Date.now）
test('同输入两次调用结果一致（确定性）', () => {
  const entries = [mk('a', 1000, ['x']), mk('b', 3000), mk('c', 3001), mk('d', 9000, ['y', 'z'])]
  const r1 = timelineLayout(entries, OPTS)
  const r2 = timelineLayout(entries, OPTS)
  assert.deepEqual(JSON.parse(JSON.stringify(r1)), JSON.parse(JSON.stringify(r2)))
})

// 用例 10：语义边端点过滤后都在节点集内 —— 复刻组件双保险规则（idSet.has(a) && idSet.has(b)）
// 防 edges.json 悬空引用（片段已删）导致渲染 NaN；过滤发生在组件层，本用例钉住规则契约
test('语义边端点过滤后都在节点集内', () => {
  const entries = [mk('a', 1000), mk('b', 2000), mk('c', 3000)]
  const rawEdges = [
    { a: 'a', b: 'b', reason: '同一主题' },
    { a: 'a', b: 'ghost', reason: '悬空端点' }, // 引用不存在的片段 id
    { a: 'ghost', b: 'c', reason: '另一端悬空' },
  ]
  const r = timelineLayout(entries, OPTS)
  const idSet = new Set(r.nodes.map(n => n.id))
  const shown = rawEdges.filter(e => idSet.has(e.a) && idSet.has(e.b))
  assert.equal(shown.length, 1, '悬空边应被过滤')
  for (const e of shown) {
    assert.ok(idSet.has(e.a) && idSet.has(e.b), '过滤后端点必须都在节点集内')
  }
})

// ===== 以下为最终审查修复（C1/C2/C3/I4/I5/I6）的回归用例 =====
// 审查发现：同簇成员共享 (clusterX, trunkY) 锚点导致命中区重合、文字成片互叠、
// 同簇边退化成重叠竖短线、大簇出画布、长标签无截断。
// v2 契约：布局产出成员级几何（dotX 错开、斜向枝干、title/tags 锚点与可用宽 maxPx、
// estimateTextWidth 截断口径），组件只渲染不做几何。

import * as TL from './timelineLayout.js'

// —— 测试几何工具 ——

// 点到线段距离
function ptSeg(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / len2))
  const ex = x1 + t * dx, ey = y1 + t * dy
  return Math.hypot(px - ex, py - ey)
}

// 两线段是否相交（快速排斥 + 叉积跨立）
function segsCross(a, b) {
  const rot = (o, p, q) => (p.x - o.x) * (q.y - o.y) - (p.y - o.y) * (q.x - o.x)
  const pa = { x: a.x1, y: a.y1 }, pb = { x: a.x2, y: a.y2 }
  const qa = { x: b.x1, y: b.y1 }, qb = { x: b.x2, y: b.y2 }
  return rot(pa, pb, qa) * rot(pa, pb, qb) < 0 && rot(qa, qb, pa) * rot(qa, qb, pb) < 0
}

// 两线段最小距离（相交为 0）
function segDist(a, b) {
  if (segsCross(a, b)) return 0
  return Math.min(
    ptSeg(a.x1, a.y1, b.x1, b.y1, b.x2, b.y2),
    ptSeg(a.x2, a.y2, b.x1, b.y1, b.x2, b.y2),
    ptSeg(b.x1, b.y1, a.x1, a.y1, a.x2, a.y2),
    ptSeg(b.x2, b.y2, a.x1, a.y1, a.x2, a.y2),
  )
}

// AABB 相交判定（含容差：正重叠才算，擦边 1px 放过）
function boxesOverlap(r1, r2, tol = 1) {
  return r1.x + r1.w - tol > r2.x && r2.x + r2.w - tol > r1.x &&
    r1.y + r1.h - tol > r2.y && r2.y + r2.h - tol > r1.y
}

// 复刻组件渲染：锚点 + 截断后的实际文字框（基线 y，上伸 fontSize-2）
function textBox(el, fullText, fontSize) {
  const w = Math.min(TL.estimateTextWidth(fullText, fontSize), el.maxPx)
  const x0 = el.anchor === 'start' ? el.x : el.x - w
  return { x: x0, y: el.y - fontSize + 2, w, h: fontSize - 1, id: fullText }
}

// 真实数据形状复刻：三簇 8+3+3、跨约 60 分钟、全带 2-3 个标签、标题 8-10 字
function realish() {
  const A = Array.from({ length: 8 }, (_, i) => ({
    id: `a${i}`, title: `响应结构第${i}号发现`, tags: ['RPC', '环境事实', '踩坑'], createdAt: i * 1000,
  }))
  const B = Array.from({ length: 3 }, (_, i) => ({
    id: `b${i}`, title: `布局纯函数确定性${i}`, tags: ['布局', '测试'], createdAt: 300000 + i * 1000,
  }))
  const C = Array.from({ length: 3 }, (_, i) => ({
    id: `c${i}`, title: `语义边轮询修复记${i}`, tags: ['语义边', 'edge'], createdAt: 3594000 + i * 1000,
  }))
  return [...A, ...B, ...C]
}

// 用例 11（C1）：簇内每条成员的枝干命中走廊互不重合 —— 任意两条枝干线段
// （透明热区线 stroke-width 7 的中轴）距离 ≥ 7，即热区胶囊不叠
test('簇内成员命中走廊互不重合（枝干线段距离≥7）', () => {
  // 覆盖真实增长区间到 12 成员（压缩尾层）；15+ 极端簇只保出界（用例 13），不保完美分层
  for (const nMembers of [5, 8, 10, 12]) {
    const entries = Array.from({ length: nMembers }, (_, i) => mk(`e${i}`, i * 1000)).concat([mk('far', 4000000)])
    const r = timelineLayout(entries, OPTS)
    const segs = r.nodes.filter(n => n.id !== 'far').map(n => ({ x1: n.dotX, y1: n.trunkY, x2: n.branchEnd.x, y2: n.branchEnd.y }))
    for (let i = 0; i < segs.length; i++) {
      for (let j = i + 1; j < segs.length; j++) {
        const d = segDist(segs[i], segs[j])
        assert.ok(d >= 7, `${nMembers} 成员簇中枝干 e${i} 与 e${j} 距离应 ≥ 7，实际 ${d.toFixed(2)}`)
      }
    }
  }
})

// 用例 12（C2+C3）：文字包围盒两两不叠且不出画布 —— 复刻审查员的数值验证口径
test('真实形状数据下全部文字框两两不叠且不出画布', () => {
  const entries = realish()
  const r = timelineLayout(entries, OPTS)
  assert.equal(r.nodes.length, 14)
  const boxes = []
  for (const n of r.nodes) {
    assert.ok(n.title && typeof n.title.x === 'number', `节点 ${n.id} 缺少 v2 title 几何字段`)
    assert.ok(n.title.anchor === 'start' || n.title.anchor === 'end', `节点 ${n.id} title.anchor 应为 start/end`)
    const full = entries.find(e => e.id === n.id).title
    boxes.push(textBox(n.title, full, 11))
    for (const t of n.tags) {
      assert.ok(typeof t.x === 'number' && (t.anchor === 'start' || t.anchor === 'end'), `节点 ${n.id} 叶缺少锚点几何`)
      boxes.push(textBox(t, t.text, 10))
    }
  }
  let overlaps = 0
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxesOverlap(boxes[i], boxes[j])) {
        overlaps++
        if (overlaps <= 3) console.error(`  交叠: [${boxes[i].id}] 与 [${boxes[j].id}]`)
      }
    }
  }
  assert.equal(overlaps, 0, `文字框交叠对数应为 0，实际 ${overlaps}（共 ${boxes.length} 框）`)
  let outside = 0
  for (const b of boxes) {
    if (b.x < 39 || b.x + b.w > 481 || b.y < 7 || b.y + b.h > 373) {
      outside++
      console.error(`  出界: [${b.id}] 框 x=${b.x.toFixed(1)} w=${b.w.toFixed(1)} y=${b.y.toFixed(1)}`)
    }
  }
  assert.equal(outside, 0, `出画布文字框应为 0，实际 ${outside}`)
})

// 用例 13（I5）：大簇成员几何钳制在画布内 —— 枝干末端与最远叶不出界
test('16 成员大簇枝干与叶均不出画布', () => {
  const entries = Array.from({ length: 16 }, (_, i) => mk(`e${i}`, i * 1000)).concat([mk('far', 4000000)])
  const r = timelineLayout(entries, OPTS)
  for (const n of r.nodes) {
    if (n.id === 'far') continue
    // 压缩尾层最深到 y 34/346（slot 6+），故界为 [30, 350]
    assert.ok(n.branchEnd.y >= 30 && n.branchEnd.y <= 350, `节点 ${n.id} branchEnd.y=${n.branchEnd.y} 应在 [30,350]`)
    assert.ok(n.branchEnd.x >= 40 && n.branchEnd.x <= 480, `节点 ${n.id} branchEnd.x=${n.branchEnd.x} 应在 [40,480]`)
    for (const t of n.tags) {
      assert.ok(t.y >= 8 && t.y <= 372, `节点 ${n.id} 叶 y=${t.y} 应在 [8,372]`)
    }
  }
  // 大簇文字框同样要求两两不叠（压缩尾层 y 差 12px，仍应分层不叠）
  const boxes = []
  for (const n of r.nodes) {
    if (n.id === 'far') continue
    const full = entries.find(e => e.id === n.id).title
    boxes.push(textBox(n.title, full, 11))
    for (const t of n.tags) boxes.push(textBox(t, t.text, 10))
  }
  let overlaps = 0
  for (let i = 0; i < boxes.length; i++) {
    for (let j = i + 1; j < boxes.length; j++) {
      if (boxesOverlap(boxes[i], boxes[j])) overlaps++
    }
  }
  assert.equal(overlaps, 0, `16 成员大簇文字框交叠对数应为 0，实际 ${overlaps}`)
})

// 用例 14（I6）：24 字标签叶按可用宽截断 —— maxPx 有上限、渲染宽不超 maxPx
test('超长标签叶有可用宽上限并按宽截断', () => {
  const longTag = '这个标签足足有二十四个字符的长度哦'
  const entries = [mk('a', 1000, [longTag]), mk('mid', 2000000, [longTag]), mk('z', 3599000, [longTag])]
  const r = timelineLayout(entries, OPTS)
  for (const n of r.nodes) {
    for (const t of n.tags) {
      assert.ok(t.maxPx <= 120, `节点 ${n.id} 叶 maxPx=${t.maxPx} 应 ≤ 120`)
      const shown = TL.truncateToWidth(t.text, t.maxPx, 10)
      assert.ok(TL.estimateTextWidth(shown, 10) <= t.maxPx + 1, `节点 ${n.id} 叶截断后宽应 ≤ maxPx`)
      assert.ok(shown.endsWith('…'), `节点 ${n.id} 24 字标签应截断带省略号，实际「${shown}」`)
    }
  }
})

// 用例 15（I4 前置）：多成员簇内边端点（主轴 dot）互异 —— 同簇语义/词面边不退化
test('多成员簇内 dotX 与 branchEnd 两两互异', () => {
  const entries = Array.from({ length: 8 }, (_, i) => mk(`e${i}`, i * 1000)).concat([mk('far', 4000000)])
  const r = timelineLayout(entries, OPTS)
  const cluster = r.nodes.filter(n => n.id !== 'far')
  const dotXs = new Set(cluster.map(n => n.dotX))
  assert.equal(dotXs.size, 8, `簇内 8 个 dotX 应互异，实际 ${dotXs.size} 个`)
  for (let i = 0; i < cluster.length; i++) {
    for (let j = i + 1; j < cluster.length; j++) {
      const a = cluster[i], b = cluster[j]
      const d = Math.hypot(a.branchEnd.x - b.branchEnd.x, a.branchEnd.y - b.branchEnd.y)
      assert.ok(d >= 10, `簇内 branchEnd e${i} 与 e${j} 应相距 ≥ 10，实际 ${d.toFixed(2)}`)
    }
  }
})

// ====== 簇级等距（Task 5：长空档不再撕裂分布）======

const MIN = 60_000
const HOUR = 3_600_000

// 造「凌晨 2 条 + 8h 空档 + 下午 5 条」场景（用户真实数据形态：簇少、有空档）
// 时间戳以「今天本地午夜」为基准的绝对毫秒（fmtTick 按本地时区取 HH:mm，相对毫秒会被时区偏移）
function mkGapEntries() {
  const base = new Date()
  base.setHours(0, 0, 0, 0)
  const BASE = base.getTime()
  const entries = [mk('n0', BASE), mk('n1', BASE + MIN)]
  for (let k = 1; k <= 5; k++) entries.push(mk(`d${k}`, BASE + 8 * HOUR + 5 * MIN * k))
  return entries
}

// 用例 17：簇心等距 —— 两簇簇心钉在可用宽 25% / 75%，长空档不再把簇挤到两端
test('簇心等距：长空档不再撕裂分布', () => {
  const r = timelineLayout(mkGapEntries(), OPTS)
  assert.equal(r.groups.length, 2, '应聚成 2 簇（凌晨簇 + 下午簇）')
  const c0 = r.groups[0].x
  const c1 = r.groups[1].x
  const usable = 520 - OPTS.leftMargin - OPTS.rightMargin
  const exp0 = OPTS.leftMargin + usable * 0.25
  const exp1 = OPTS.leftMargin + usable * 0.75
  assert.ok(Math.abs(c0 - exp0) < 1, `首簇簇心应在可用宽 25%（${exp0}），实际 ${c0}`)
  assert.ok(Math.abs(c1 - exp1) < 1, `次簇簇心应在可用宽 75%（${exp1}），实际 ${c1}`)
  // 全部 dot 在画布内
  for (const n of r.nodes) {
    assert.ok(n.dotX >= OPTS.leftMargin && n.dotX <= 520 - OPTS.rightMargin, `dotX ${n.dotX} 出画布`)
  }
})

// 用例 18：刻度视觉等距且反解真实时间 —— x 等距 110px、label 两端钳制且单调不减
test('刻度视觉等距且标真实时间', () => {
  const r = timelineLayout(mkGapEntries(), OPTS)
  assert.equal(r.ticks.length, 5, '应仍是 5 个刻度')
  // 等距：usableW=440 → 每段 110
  for (let i = 1; i < r.ticks.length; i++) {
    const d = r.ticks[i].x - r.ticks[i - 1].x
    assert.ok(Math.abs(d - 110) < 0.01, `刻度应等距 110px，第 ${i} 段实际 ${d}`)
  }
  assert.equal(r.ticks[0].x, OPTS.leftMargin, '首刻度钉左边界')
  assert.equal(r.ticks[4].x, 520 - OPTS.rightMargin, '末刻度钉右边界')
  // 反解：凌晨簇均时 00:00:30 → "00:00"（两端钳制）；下午簇均时 8h+15m → "08:15"
  assert.equal(r.ticks[0].label, '00:00', '首刻度应钳到最早簇时间')
  assert.equal(r.ticks[4].label, '08:15', '末刻度应钳到最晚簇时间')
  assert.equal(r.ticks[2].label, '04:07', '中点刻度应为两簇均时线性插值（约 04:07）')
  const toMin = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3))
  for (let i = 1; i < r.ticks.length; i++) {
    assert.ok(toMin(r.ticks[i].label) >= toMin(r.ticks[i - 1].label), `刻度时间应单调不减：${r.ticks[i - 1].label} → ${r.ticks[i].label}`)
  }
})

// 用例 19：超大簇 dot 不越界（终审 Important 1：clamp 上下界倒置缺陷）
test('超大簇 dot 不越界（54 条 × 320 宽）', () => {
  const W = 320
  const entries = Array.from({ length: 54 }, (_, i) => mk(`b${i}`, i * 1000))
  const r = timelineLayout(entries, { ...OPTS, width: W })
  const lo = OPTS.leftMargin
  const hi = W - OPTS.rightMargin
  const xs = r.nodes.map(n => n.dotX)
  for (const x of xs) assert.ok(x >= lo && x <= hi, `dotX ${x} 出画布 [${lo}, ${hi}]`)
  assert.ok(Math.max(...xs) - Math.min(...xs) <= hi - lo, 'dot 跨度不得超可用宽')
})

// ====== 跨天分隔线（Task 8：相邻簇跨本地日期时标注日期边界）======

// 用例 20：跨天分隔线画在两簇中点、标次日日期（本地时区构造，避免 fmtTick 时区偏移坑）
test('跨天分隔线画在两簇中点标次日日期', () => {
  // 今天 23:50 一簇 + 次日 00:10 一簇（跨本地午夜）
  const eve = new Date()
  eve.setHours(23, 50, 0, 0)
  const tEve = eve.getTime()
  const tNext = tEve + 20 * 60_000
  const r = timelineLayout([mk('a', tEve), mk('b', tNext)], OPTS)
  assert.equal(r.groups.length, 2, '两条应聚成 2 簇')
  assert.equal(r.daySplits.length, 1, '跨天应有 1 条分隔')
  const s = r.daySplits[0]
  // x = 两簇心中点（等距下即 usableW/2 + leftMargin）
  assert.ok(Math.abs(s.x - (r.groups[0].x + r.groups[1].x) / 2) < 0.01, `分隔 x 应为两簇心中点，实际 ${s.x}`)
  // label = 次日 MM-DD（动态计算期望值，不硬编码日期）
  const next = new Date(tNext)
  const exp = `${String(next.getMonth() + 1).padStart(2, '0')}-${String(next.getDate()).padStart(2, '0')}`
  assert.equal(s.label, exp, `分隔应标次日日期 ${exp}，实际 ${s.label}`)
})

// 用例 21：同日多簇与单簇无分隔（分隔只在跨天簇间出现）
test('同日多簇与单簇无分隔', () => {
  const base = new Date()
  base.setHours(9, 0, 0, 0)
  const sameDay = [mk('a', base.getTime()), mk('b', base.getTime() + 3 * HOUR), mk('c', base.getTime() + 6 * HOUR)]
  assert.deepEqual(timelineLayout(sameDay, OPTS).daySplits, [], '同日 3 簇应无分隔')
  assert.deepEqual(timelineLayout([mk('only', base.getTime())], OPTS).daySplits, [], '单簇应无分隔')
  assert.deepEqual(timelineLayout([], OPTS).daySplits, [], '空输入应无分隔')
})

// ====== 簇内 dot 自适应铺开（Task 10：数据少时稀疏、多时紧凑）======

// 用例 22：数据少时簇内 dot 铺开 —— 2 簇（3 条近邻 + 1 条远端），近邻簇相邻 dot 间距 ≥ 25（旧逻辑恒 9px）
test('数据少时簇内 dot 铺开', () => {
  const base = new Date()
  base.setHours(9, 0, 0, 0)
  const B = base.getTime()
  const entries = [mk('c0', B), mk('c1', B + 2000), mk('c2', B + 4000), mk('far', B + 5 * HOUR)]
  const r = timelineLayout(entries, OPTS)
  assert.equal(r.groups.length, 2, '应聚成 2 簇')
  const nearXs = r.nodes.filter(n => r.groups[0].ids.includes(n.id)).map(n => n.dotX).sort((a, b) => a - b)
  assert.equal(nearXs.length, 3)
  for (let i = 1; i < nearXs.length; i++) {
    assert.ok(nearXs[i] - nearXs[i - 1] >= 25, `数据少时相邻 dot 应铺开 ≥ 25，实际 ${nearXs[i] - nearXs[i - 1]}`)
  }
  // 铺开后仍在画布内
  for (const x of nearXs) assert.ok(x >= OPTS.leftMargin && x <= 520 - OPTS.rightMargin, `dotX ${x} 出画布`)
})

// 用例 23：数据多时保持紧凑且不越领地 —— 54 条×320 单簇，spread ≤ territory×0.85
test('数据多时紧凑且不越领地', () => {
  const W = 320
  const entries = Array.from({ length: 54 }, (_, i) => mk(`b${i}`, i * 1000))
  const r = timelineLayout(entries, { ...OPTS, width: W })
  const xs = r.nodes.map(n => n.dotX)
  const territory = (W - OPTS.leftMargin - OPTS.rightMargin) / 1
  const spread = Math.max(...xs) - Math.min(...xs)
  assert.ok(spread <= territory * 0.85 + 0.01, `大簇 spread ${spread.toFixed(1)} 应 ≤ 领地 85%（${(territory * 0.85).toFixed(1)}）`)
  // 且不越画布（越界防线不变）
  for (const x of xs) assert.ok(x >= OPTS.leftMargin && x <= W - OPTS.rightMargin, `dotX ${x} 出画布`)
})
