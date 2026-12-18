<template>
  <!-- 会话上下文对话框（共享组件，只读）：SessionTimeline 与首页 TokenStats 的最近会话卡共用；
       2026-12-18 统一渲染：改用共享组件 SessionMessageFlow（Markdown / Mermaid / openui-lang / 选项只读展示），
       默认隐藏思考过程与工具调用行，顶部提供「隐藏思考与工具」开关 -->
  <el-dialog
    :model-value="props.modelValue"
    :title="title || '（无标题会话）'"
    width="680px"
    append-to-body
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <div class="msg-toolbar">
      <label class="hide-noise-toggle" title="默认隐藏思考过程与工具调用行，关闭开关可查看完整内容">
        <el-switch v-model="hideNoise" size="small" />
        <span>隐藏思考与工具</span>
      </label>
      <span v-if="hiddenCount > 0" class="hidden-hint">已隐藏 {{ hiddenCount }} 条</span>
    </div>
    <div class="msg-list" v-loading="dialogLoading">
      <template v-if="visibleMessages.length > 0">
        <SessionMessageFlow
          v-for="m in visibleMessages"
          :key="m.id"
          :message="m"
          :hide-noise="hideNoise"
          readonly
        />
      </template>
      <el-empty
        v-else-if="!dialogLoading"
        :description="parsedMessages.length > 0 ? '思考过程与工具调用已全部隐藏，关闭上方「隐藏思考与工具」开关可查看' : '该会话没有消息记录'"
        :image-size="70"
      >
        <el-button v-if="parsedMessages.length > 0" size="small" @click="hideNoise = false">显示全部消息</el-button>
      </el-empty>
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
import { buildMessageFlow, isMessageVisible } from '../../utils/sessionMarkdown.js'
import SessionMessageFlow from '../session/SessionMessageFlow.vue'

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
// 默认隐藏思考过程与工具调用行（与抽屉同款开关，默认开启）
const hideNoise = ref(true)

// 解析消息（2026-12-18 统一渲染）：extractMessages → 过滤空气泡 → buildMessageFlow（共享 flow/choices 构造）
const parsedMessages = computed(() =>
  extractMessages(messages.value)
    .filter((m) => m.segments.length > 0)
    .map((m) => buildMessageFlow(m))
)
// 可见消息：按隐藏开关过滤（开启隐藏时剔除纯思考 / 纯工具消息）
const visibleMessages = computed(() =>
  parsedMessages.value.filter((m) => isMessageVisible(m, hideNoise.value))
)
// 被隐藏的消息条数
const hiddenCount = computed(() => parsedMessages.value.length - visibleMessages.value.length)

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
</script>

<style scoped>
.msg-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  margin-bottom: 8px;
}
.hide-noise-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-size: 12px;
  color: #64748b;
  white-space: nowrap;
  cursor: pointer;
  user-select: none;
}
.hidden-hint {
  font-size: 12px;
  color: #94a3b8;
  white-space: nowrap;
}
.msg-list {
  min-height: 120px;
  max-height: 60vh;
  overflow: auto;
}
</style>
