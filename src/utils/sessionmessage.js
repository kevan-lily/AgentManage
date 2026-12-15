// 会话消息映射公共函数（从 SessionMessagesDialog.vue 的 parsedMessages 内联逻辑抽出，供多处共用）
// 消息形状（SDK 组装层实测口径）：{ id, time:{created}, type:'user'|'assistant', content:[段] }
// 段形状：text{text} / reasoning{text} / tool{id,name,executed}
// 映射规则：text 段收 texts、tool 段收 tools（原对象）、reasoning（思考过程）忽略、role 取 m.type

/**
 * 把 message.list 的原始消息数组映射为渲染友好的结构
 * 入参为消息数组（调用方保证为数组，如 client.message.list 返回的 data）
 * 返回：[{ id, role, created, texts: string[], tools: object[] }]
 */
export function extractMessages(list) {
  return list.map((m) => {
    const texts = []
    const tools = []
    for (const seg of m.content || []) {
      if (seg.type === 'text' && seg.text) texts.push(seg.text)
      else if (seg.type === 'tool') tools.push(seg)
    }
    return { id: m.id, role: m.type, created: m.time?.created, texts, tools }
  })
}
