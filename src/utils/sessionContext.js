// 会话上下文用量计算纯函数（供会话抽屉上下文栏与校验脚本共用，零依赖）
// 口径与服务端 compaction 估算同源：取最近一条带 tokens 的助手消息，
// 上下文占用 = input + cache.read + cache.write + output + reasoning（当前窗口实际占用）。
// 窗口上限取该消息/会话模型在 model.list 中的 limit.context；缺失返回 0 表示未知。

// 单条消息 tokens 五段求和（缺字段或非法数值按 0 计）
export function messageContextTokens(tokens) {
  if (!tokens || typeof tokens !== 'object') return 0
  const cache = tokens.cache && typeof tokens.cache === 'object' ? tokens.cache : {}
  const parts = [tokens.input, tokens.output, tokens.reasoning, cache.read, cache.write]
  let total = 0
  for (const n of parts) {
    if (typeof n === 'number' && Number.isFinite(n) && n > 0) total += n
  }
  return total
}

// 最近一条带有效 tokens 的助手消息（从后往前找）；没有返回 null。
// 只认最近一次已完成压缩（type=compaction status=completed）之后的助手消息：
// 压缩完成后上下文已被重写，旧助手消息的 tokens 不再代表当前窗口占用（新助手消息到来前按 0 展示）。
export function latestContextMessage(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return null
  // 按 time.created 升序复制一份（入参可能是服务端倒序返回或增量归并后的乱序，不假设数组顺序）；
  // 缺时间戳视为最旧（排在前面），最新有效时间的助手消息在末尾被优先取到
  const ordered = rows.slice().sort((a, b) => {
    const ta = typeof a?.time?.created === 'number' && Number.isFinite(a.time.created) ? a.time.created : -Infinity
    const tb = typeof b?.time?.created === 'number' && Number.isFinite(b.time.created) ? b.time.created : -Infinity
    return ta - tb
  })
  let startIndex = 0
  for (let i = ordered.length - 1; i >= 0; i -= 1) {
    const row = ordered[i]
    if (row && row.type === 'compaction' && row.status === 'completed') {
      startIndex = i + 1
      break
    }
  }
  for (let i = ordered.length - 1; i >= startIndex; i -= 1) {
    const row = ordered[i]
    if (!row || row.type !== 'assistant') continue
    if (messageContextTokens(row.tokens) <= 0) continue
    return row
  }
  return null
}

// 模型窗口上限：按 providerID + 模型 id 精确匹配 model.list 的 limit.context；未匹配返回 0
export function resolveContextLimit(modelRef, modelList) {
  if (!modelRef || !Array.isArray(modelList)) return 0
  const modelId = modelRef.id ?? modelRef.modelID
  if (!modelId) return 0
  const matched = modelList.find(
    (m) => m && m.providerID === modelRef.providerID && (m.id === modelId || m.modelID === modelId)
  )
  const limit = matched?.limit?.context
  return typeof limit === 'number' && Number.isFinite(limit) && limit > 0 ? limit : 0
}

// 汇总上下文用量：used 已用 tokens / limit 窗口上限（0=未知）/ percent 百分比（可超 100）/
// ratio 原始占比 / exceeded 是否超出窗口 / level 分档（0 正常、1 ≥40% 警告、2 ≥70% 危险，
// 与首页岗位 tag 的 80K/140K 阈值按 200K 窗口换算的 40%/70% 同口径）
export function contextUsageOf(rows, sessionModel, modelList) {
  const msg = latestContextMessage(rows)
  const used = msg ? messageContextTokens(msg.tokens) : 0
  const modelRef = msg?.model || sessionModel || null
  const limit = resolveContextLimit(modelRef, modelList)
  const ratio = limit > 0 ? used / limit : 0
  const percent = limit > 0 ? Math.round(ratio * 100) : 0
  const level = limit > 0 ? (ratio >= 0.7 ? 2 : ratio >= 0.4 ? 1 : 0) : 0
  return {
    used,
    limit,
    percent,
    ratio,
    exceeded: limit > 0 && used > limit,
    level,
    model: modelRef ? modelRef.id ?? modelRef.modelID ?? '' : ''
  }
}

// 上下文 token 缩写：≥100 万显示 M，≥1000 显示 K（一位小数并去掉 .0），其余原样
export function formatContextTokens(num) {
  const n = Number(num)
  if (!Number.isFinite(n) || n <= 0) return '0'
  if (n >= 1000000) return `${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}K`
  return String(Math.round(n))
}
