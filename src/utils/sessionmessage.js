// 会话消息映射公共函数（从 SessionMessagesDialog.vue 的 parsedMessages 内联逻辑抽出，供多处共用）
// 消息形状（SDK 组装层实测口径）：{ id, time:{created}, type:'user'|'assistant', content:[段] }
// 段形状：text{text} / reasoning{text} / tool{id,name,executed}
// 映射规则（2026-12-17 增有序 segments）：
// - texts：仅 text 段文字（兼容旧调用方；reasoning 思考过程不进 texts）
// - tools：仅 tool 段原对象（兼容旧调用方）
// - segments：按 content 原数组顺序保留全部段，供只读展示按「思考过程 → 工具调用 → 正文」连贯渲染
//   { type:'text', text } / { type:'reasoning', text } / 原 tool 段对象（自带 type:'tool'）

/**
 * 把 message.list 的原始消息数组映射为渲染友好的结构
 * 入参为消息数组（调用方保证为数组，如 client.message.list 返回的 data）
 * 返回：[{ id, role, created, texts: string[], tools: object[], segments: object[], snapshot: object|null }]
 */
export function extractMessages(list) {
  return list.map((m) => {
    const texts = []
    const tools = []
    const segments = []
    for (const seg of m.content || []) {
      if (seg.type === 'text' && seg.text) {
        texts.push(seg.text)
        segments.push({ type: 'text', text: seg.text })
      } else if (seg.type === 'reasoning' && seg.text) {
        segments.push({ type: 'reasoning', text: seg.text })
      } else if (seg.type === 'tool') {
        tools.push(seg)
        segments.push(seg) // 原 tool 段对象自带 type:'tool'，原样保留 id/name/executed
      }
    }
    // snapshot：OpenCode 返回的本次消息修改文件清单等元数据（缺失为 null，供会话文档清单使用）
    return { id: m.id, role: m.type, created: m.time?.created, texts, tools, segments, snapshot: m.snapshot || null }
  })
}
