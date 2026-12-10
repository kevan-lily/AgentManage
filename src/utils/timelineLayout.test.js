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

// 用例 4：全同时间 —— n 条均匀铺满可用区间，相邻距离 ≥ clusterGap（各自成簇不重叠）
test('全同时间均匀分布不重叠', () => {
  const entries = Array.from({ length: 11 }, (_, i) => mk(`e${i}`, 5000))
  const r = timelineLayout(entries, OPTS)
  assert.equal(r.nodes.length, 11)
  for (let i = 1; i < r.nodes.length; i++) {
    assert.ok(r.nodes[i].clusterX - r.nodes[i - 1].clusterX >= 30, `相邻簇距离应 ≥ clusterGap=30，实际 ${r.nodes[i].clusterX - r.nodes[i - 1].clusterX}`)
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
    const all = [n.clusterX, n.trunkY, n.branchEnd.x, n.branchEnd.y, n.labelAnchor.x, n.labelAnchor.y]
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
