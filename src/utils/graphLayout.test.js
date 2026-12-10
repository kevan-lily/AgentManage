// graphLayout 单测 —— 力导向布局纯函数（node:test，node --test 直接跑）
// 用例口径来自 task-3-brief：收敛不重叠、孤立不报错、单节点居中、无随机项可复现。

import { test } from 'node:test'
import assert from 'node:assert/strict'
import { forceLayout } from './graphLayout.js'

// 用例 1：两节点弹簧收敛 —— 1 条边把两节点拉到理想距离附近，既不被压重叠也不出画布
test('两节点弹簧收敛', () => {
  const nodes = [
    { id: 'a', r: 10 },
    { id: 'b', r: 10 },
  ]
  const edges = [{ a: 'a', b: 'b' }]
  const width = 520
  const height = 380
  const pos = forceLayout(nodes, edges, { width, height })

  assert.equal(pos.size, 2)
  const pa = pos.get('a')
  const pb = pos.get('b')
  const dist = Math.hypot(pa.x - pb.x, pa.y - pb.y)
  // 不被压重叠：距离 > r1 + r2 + 10
  assert.ok(dist > 10 + 10 + 10, `两节点距离 ${dist} 应大于 r1+r2+10=30`)
  // 都落在画布内
  assert.ok(pa.x >= 0 && pa.x <= width && pa.y >= 0 && pa.y <= height, '节点 a 应在画布内')
  assert.ok(pb.x >= 0 && pb.x <= width && pb.y >= 0 && pb.y <= height, '节点 b 应在画布内')
})

// 用例 2：孤立节点散布且坐标有限 —— 0 边时斥力摊开节点，坐标全部有限，不重叠
test('孤立节点散布且坐标有限', () => {
  const nodes = [
    { id: 'n1', r: 8 },
    { id: 'n2', r: 8 },
    { id: 'n3', r: 8 },
  ]
  const pos = forceLayout(nodes, [])

  assert.equal(pos.size, 3)
  const pts = [...pos.values()]
  for (const p of pts) {
    assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), '坐标必须是有限数')
  }
  // 两两距离 >= 8（不重叠）
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const dist = Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y)
      assert.ok(dist >= 8, `节点 ${i} 与 ${j} 距离 ${dist} 应 >= 8`)
    }
  }
})

// 用例 3：单节点 —— 返回 1 项，落在画布中心附近（圆环对 n=1 退化为中心）
test('单节点居中附近', () => {
  const pos = forceLayout([{ id: 'only', r: 20 }], [], { width: 520, height: 380 })

  assert.equal(pos.size, 1)
  const p = pos.get('only')
  const distToCenter = Math.hypot(p.x - 260, p.y - 190)
  assert.ok(distToCenter <= 20 + 2, `距中心 ${distToCenter} 应 <= 半径+2=22`)
})

// 用例 4：确定性 —— 无随机项，同输入两次调用结果逐项相等（固定初始圆环锁死）
test('同输入两次结果逐项相等', () => {
  const nodes = [
    { id: 'a', r: 10 },
    { id: 'b', r: 12 },
    { id: 'c', r: 14 },
  ]
  const edges = [
    { a: 'a', b: 'b' },
    { b: 'c' },
  ]
  const opts = { width: 520, height: 380, iterations: 300 }
  const first = forceLayout(nodes, edges, opts)
  const second = forceLayout(nodes, edges, opts)

  assert.equal(first.size, second.size)
  for (const [id, p] of first) {
    const q = second.get(id)
    assert.ok(q, `第二次结果应包含节点 ${id}`)
    assert.equal(p.x, q.x, `节点 ${id} 的 x 两次应逐项相等`)
    assert.equal(p.y, q.y, `节点 ${id} 的 y 两次应逐项相等`)
  }
})
