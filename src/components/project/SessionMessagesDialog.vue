<template>
  <!-- 会话上下文对话框（共享组件）：SessionTimeline 与首页 TokenStats 的最近会话卡共用 -->
  <el-dialog
    :model-value="props.modelValue"
    :title="title || '（无标题会话）'"
    width="680px"
    append-to-body
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <div class="msg-list" v-loading="dialogLoading">
      <template v-if="parsedMessages.length > 0">
        <div v-for="m in parsedMessages" :key="m.id" class="msg-item" :class="m.role">
          <div class="msg-head">
            <span class="msg-role">{{ m.role === 'user' ? '用户' : '助手' }}</span>
            <span class="msg-clock">{{ formatClock(m.created) }}</span>
          </div>
          <div v-for="(t, ti) in m.texts" :key="'t' + ti" class="msg-text">{{ t }}</div>
          <div v-if="m.tools.length > 0" class="msg-tools">
            <div class="tools-toggle" @click="toolsOpen[m.id] = !toolsOpen[m.id]">
              ⚙ {{ m.tools.length }} 次工具调用 <span class="tools-arrow">{{ toolsOpen[m.id] ? '▾' : '▸' }}</span>
            </div>
            <div v-if="toolsOpen[m.id]" class="tools-list">
              <div v-for="tool in m.tools" :key="tool.id" class="tool-line">
                {{ tool.name }}<span v-if="tool.executed === false">（未执行）</span>
              </div>
            </div>
          </div>
        </div>
      </template>
      <el-empty v-else-if="!dialogLoading" description="该会话没有消息记录" :image-size="70" />
    </div>
  </el-dialog>
</template>

<script setup>
// 会话消息接口（SDK 组装层确认）：client.message.list({ sessionID, limit }) → { data: [消息], cursor }
// 注意不是 client.session.messages（不存在，曾因此报 is not a function）；HTTP 端点 GET /api/session/{id}/message
// 消息：{ id, time:{created}, type:'user'|'assistant', content:[段] }；段：text{text}/reasoning{text}/tool{id,name,executed}
import { ref, computed, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { getOpencodeClient } from '../../api/client.js'

const props = defineProps({
  // 要查看的会话 id（弹开时拉取消息）
  sessionId: { type: String, default: '' },
  // 对话框标题（会话标题）
  title: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue'])

const dialogLoading = ref(false)
const messages = ref([])
const toolsOpen = ref({}) // 消息 id → 工具折叠展开态

// 解析消息：text 段为正文，tool 段聚合成折叠行，reasoning（思考过程）忽略——文本为主口径
const parsedMessages = computed(() => {
  return messages.value.map((m) => {
    const texts = []
    const tools = []
    for (const seg of m.content || []) {
      if (seg.type === 'text' && seg.text) texts.push(seg.text)
      else if (seg.type === 'tool') tools.push(seg)
    }
    return { id: m.id, role: m.type, created: m.time?.created, texts, tools }
  })
})

// 弹开（且拿到 sessionId）时拉取消息
watch(
  () => [props.modelValue, props.sessionId],
  async ([visible, sid]) => {
    if (!visible || !sid) return
    dialogLoading.value = true
    messages.value = []
    toolsOpen.value = {}
    try {
      const client = await getOpencodeClient()
      const r = await client.message.list({ sessionID: sid, limit: '200' })
      const list = r?.data || []
      // 按 time.created 正序排（上下文阅读顺序，不依赖服务端默认序）
      messages.value = [...list].sort((a, b) => (a.time?.created || 0) - (b.time?.created || 0))
      if (list.length >= 200) ElMessage.info('会话消息较多，仅显示 200 条')
    } catch (e) {
      console.error('加载会话消息失败:', e)
      ElMessage.error('加载会话消息失败: ' + (e?.message ?? e))
    } finally {
      dialogLoading.value = false
    }
  }
)

// 消息时间 HH:mm
function formatClock(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return ''
  return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}
</script>

<style scoped>
.msg-list {
  min-height: 120px;
  max-height: 60vh;
  overflow: auto;
}
.msg-item {
  padding: 10px 12px;
  border-radius: 10px;
  margin-bottom: 10px;
  border: 1px solid #e5e7eb;
  background: #f9fafb;
}
/* 用户消息浅蓝底区分角色；助手默认灰底 */
.msg-item.user {
  background: #eff6ff;
  border-color: #bfdbfe;
}
.msg-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  margin-bottom: 6px;
}
.msg-role {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
}
.msg-item.user .msg-role {
  color: #2563eb;
}
.msg-clock {
  font-size: 11px;
  color: #94a3b8;
}
.msg-text {
  font-size: 13px;
  color: #1f2937;
  line-height: 1.7;
  white-space: pre-wrap;
  word-break: break-word;
  margin-bottom: 4px;
}
/* 工具调用折叠行：默认收起只显示次数，点开列工具名 */
.msg-tools {
  margin-top: 4px;
}
.tools-toggle {
  display: inline-block;
  font-size: 12px;
  color: #64748b;
  cursor: pointer;
  padding: 2px 8px;
  border-radius: 6px;
  background: #f1f5f9;
  border: 1px solid #e2e8f0;
  transition: color 0.15s;
}
.tools-toggle:hover {
  color: #2563eb;
}
.tools-arrow {
  font-size: 10px;
}
.tools-list {
  margin-top: 6px;
  padding-left: 12px;
  border-left: 2px solid #e2e8f0;
}
.tool-line {
  font-size: 12px;
  color: #475569;
  line-height: 1.9;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}
</style>
