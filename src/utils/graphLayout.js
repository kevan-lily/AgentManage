// graphLayout —— 力导向布局纯函数模块（零依赖、无随机项）
// 用途：对图谱节点/边计算 2D 坐标，供知识图谱视图渲染。
// 输入 nodes 元素 { id, r }，edges 元素 { a, b }；返回 Map<id, { x, y }>。
// 确定性保证：初始位置用固定圆环（角度按索引均分），全程无 Math.random，
// 同输入两次调用结果逐项相等（单测用例 4 锁死）。

// 布局参数（与 task-3-brief 对齐：理想边长 90、弹簧系数 0.05、向心系数 0.01、限速 8）
const IDEAL_LENGTH = 90 // 弹簧理想长度 L
const SPRING_K = 0.05 // 弹簧系数 k
const CENTER_K = 0.01 // 向心力系数（拉向画布中心）
const MAX_STEP = 8 // 每步位移上限（防振荡）
const REPULSE_RANGE = 150 // 斥力生效距离阈值（超过不施加）
const REPULSE_K = 2600 // 库仑斥力常数（f = REPULSE_K / d²）

/**
 * 力导向布局主函数。
 * @param {Array<{id: string, r: number}>} nodes 节点数组，r 为渲染半径
 * @param {Array<{a: string, b: string}>} edges 边数组，a/b 为节点 id
 * @param {{width?: number, height?: number, iterations?: number}} opts 画布与迭代配置
 * @returns {Map<string, {x: number, y: number}>} 每个节点的最终坐标（已 clamp 进画布内边距）
 */
export function forceLayout(nodes, edges, opts = {}) {
  const width = opts.width ?? 520
  const height = opts.height ?? 380
  const iterations = opts.iterations ?? 300

  const n = nodes.length
  const result = new Map()
  if (n === 0) return result

  const cx = width / 2
  const cy = height / 2

  // 固定初始圆环布局：半径 = min(width, height) * 0.35，角度按索引均分；
  // 单节点圆环退化，直接放画布中心（保证用例 3「居中附近」）
  const ringR = Math.min(width, height) * 0.35
  const xs = new Array(n)
  const ys = new Array(n)
  for (let i = 0; i < n; i++) {
    if (n === 1) {
      xs[0] = cx
      ys[0] = cy
    } else {
      const angle = (2 * Math.PI * i) / n
      xs[i] = cx + ringR * Math.cos(angle)
      ys[i] = cy + ringR * Math.sin(angle)
    }
  }

  // 边的端点索引对（id → 下标查表；未知 id 的边直接忽略）
  const indexById = new Map(nodes.map((node, i) => [node.id, i]))
  const edgePairs = []
  for (const edge of edges) {
    const ai = indexById.get(edge.a)
    const bi = indexById.get(edge.b)
    if (ai !== undefined && bi !== undefined && ai !== bi) {
      edgePairs.push([ai, bi])
    }
  }

  // 迭代主循环：斥力 + 弹簧力 + 向心力 → 限速 → 位移
  const fxs = new Array(n)
  const fys = new Array(n)
  for (let step = 0; step < iterations; step++) {
    fxs.fill(0)
    fys.fill(0)

    // 库仑斥力：两两之间，距离 < 阈值时按 1/d² 推开
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let dx = xs[i] - xs[j]
        let dy = ys[i] - ys[j]
        let d = Math.hypot(dx, dy)
        if (d >= REPULSE_RANGE) continue
        if (d < 1e-6) {
          // 完全重合时用固定微向量打破对称（禁用随机，保确定性）
          dx = 0.01
          dy = 0.01
          d = Math.SQRT2 * 0.01
        }
        const f = REPULSE_K / (d * d)
        const ux = dx / d
        const uy = dy / d
        fxs[i] += f * ux
        fys[i] += f * uy
        fxs[j] -= f * ux
        fys[j] -= f * uy
      }
    }

    // 弹簧力：有边节点对趋向理想长度 L（d > L 拉近，d < L 推开）
    for (const [ai, bi] of edgePairs) {
      const dx = xs[bi] - xs[ai]
      const dy = ys[bi] - ys[ai]
      const d = Math.max(Math.hypot(dx, dy), 1e-6)
      const f = SPRING_K * (d - IDEAL_LENGTH)
      const ux = dx / d
      const uy = dy / d
      fxs[ai] += f * ux
      fys[ai] += f * uy
      fxs[bi] -= f * ux
      fys[bi] -= f * uy
    }

    // 向心力：弱系数拉向画布中心，防止节点漂出可视区
    for (let i = 0; i < n; i++) {
      fxs[i] += CENTER_K * (cx - xs[i])
      fys[i] += CENTER_K * (cy - ys[i])
    }

    // 位移：按合力方向移动，模长 clamp 到 MAX_STEP 防振荡
    for (let i = 0; i < n; i++) {
      const fx = fxs[i]
      const fy = fys[i]
      const mag = Math.hypot(fx, fy)
      if (mag > MAX_STEP) {
        xs[i] += (fx / mag) * MAX_STEP
        ys[i] += (fy / mag) * MAX_STEP
      } else {
        xs[i] += fx
        ys[i] += fy
      }
    }
  }

  // 结束后 clamp 进画布内边距：边距 = 各节点 r + 4，保证渲染不裁切
  for (let i = 0; i < n; i++) {
    const pad = (nodes[i].r ?? 8) + 4
    result.set(nodes[i].id, {
      x: Math.min(Math.max(xs[i], pad), width - pad),
      y: Math.min(Math.max(ys[i], pad), height - pad),
    })
  }
  return result
}
