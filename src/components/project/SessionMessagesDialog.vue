<template>
  <!-- 会话上下文对话框（共享组件，只读）：SessionTimeline 与首页 TokenStats 的最近会话卡共用；
       2026-12-17 与会话抽屉统一口径：按 m.segments 原顺序渲染 思考过程（默认展开浅灰块）→
       工具调用行（🔧 名称 + 未执行红字）→ 正文纯文本；删除旧工具折叠逻辑 -->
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
          <template v-for="(seg, si) in m.segments" :key="m.id + '-seg-' + si">
            <details v-if="seg.type === 'reasoning'" class="seg-reasoning" open>
              <summary class="seg-reasoning-summary">💭 思考过程</summary>
              <div class="seg-reasoning-body">{{ seg.text }}</div>
            </details>
            <div v-else-if="seg.type === 'tool'" class="seg-tool">
              🔧 {{ seg.name || '工具' }}<span v-if="seg.executed === false" class="seg-tool-une">（未执行）</span>
            </div>
            <div v-else class="msg-text">{{ seg.text }}</div>
          </template>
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
import { extractMessages } from '../../utils/sessionmessage.js'

const props = defineProps({
  // v-model 开关（2026-12-16 补声明）：漏声明时 v-model 落入 attrs，props.modelValue 恒 undefined，
  // watch 守卫恒提前返回，弹窗有壳无内容——2026-12-16 简报侧实测确证
  modelValue: { type: Boolean, default: false },
  // 要查看的会话 id（弹开时拉取消息）
  sessionId: { type: String, default: '' },
  // 对话框标题（会话标题）
  title: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue'])

const dialogLoading = ref(false)
const messages = ref([])

// 解析消息（2026-12-17）：按 segments 原顺序展示 reasoning（思考过程）/ tool（工具轨迹）/ text（正文）
// 映射逻辑抽到 utils/sessionmessage.js 的 extractMessages（与会话抽屉共用同一份 segments 口径）
const parsedMessages = computed(() => extractMessages(messages.value))

// 弹开（且拿到 sessionId）时拉取消息
watch(
  () => [props.modelValue, props.sessionId],
  async ([visible, sid]) => {
    if (!visible || !sid) return
    dialogLoading.value = true
    messages.value = []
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
/* 思考过程（reasoning）：默认展开浅灰块 + 左竖线，与抽屉同款数值 */
.seg-reasoning {
  margin: 6px 0;
  padding: 6px 10px;
  border-left: 2px solid #cbd5e1;
  border-radius: 6px;
  background: #f8fafc;
  font-size: 12px;
  color: #64748b;
}
.seg-reasoning-summary {
  cursor: pointer;
  user-select: none;
  outline: none;
}
.seg-reasoning-body {
  margin-top: 4px;
  white-space: pre-wrap;
  word-break: break-word;
}
/* 工具调用轨迹：逐行等宽展示名称，未执行红字 */
.seg-tool {
  margin: 4px 0;
  font-size: 12px;
  color: #6b7280;
  font-family: 'SF Mono', Monaco, ui-monospace, monospace;
  white-space: pre-wrap;
  word-break: break-word;
}
.seg-tool-une {
  color: #dc2626;
}
@media (prefers-color-scheme: dark) {
  .seg-reasoning {
    background: #111827;
    border-left-color: #374151;
    color: #94a3b8;
  }
  .seg-tool {
    color: #9ca3af;
  }
}
</style>
