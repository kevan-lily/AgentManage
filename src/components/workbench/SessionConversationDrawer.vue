<!--
  SessionConversationDrawer：任务卡会话抽屉（Task 5，平台内闭环）
  - 结构：620px el-drawer（风格照 AgentEditor 换版详情抽屉）+ #header 信息区（标题 / 队长 / 目录 / 刷新按钮）
    + 消息流固定高度内部滚动（extractMessages 映射渲染，user/assistant 气泡区分样式，tools 段折叠行
    「工具调用 N 次」，空态 el-empty「暂无消息」）+ #footer 输入区置底（textarea + 发送按钮）
  - 数据：抽屉打开（或切换会话）时经 client.message.list({ sessionID, limit: '200' }) 自拉消息
    （接口形状照 SessionMessagesDialog.vue 实测口径：→ { data: [消息], cursor }）；刷新按钮手动重拉
  - 续聊：client.session.prompt({ sessionID, text, agents: [{ name }] })（照 TaskCard 发起链路现役形状，
    leaderName 由 TaskCard 侧 agentNameOf 映射为 agent 名后传入）；发送中按钮 :loading + 输入 :disabled
    防重复提交，成功后清空输入并自动重拉消息流
-->
<template>
  <el-drawer
    :model-value="props.modelValue"
    size="620px"
    :with-header="true"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <!-- 头部信息区：标题 + 队长 / 目录小字 + 刷新按钮（拉取中 :loading） -->
    <template #header>
      <div class="drawer-head">
        <div class="drawer-head-info">
          <span class="drawer-title">{{ props.sessionTitle || '（无标题会话）' }}</span>
          <span class="drawer-meta">
            队长：{{ props.leaderName || '未知' }} · {{ directoryName(props.directory) }}
          </span>
        </div>
        <el-button size="small" :loading="loading" :disabled="sending" @click="loadMessages">刷新</el-button>
      </div>
    </template>

    <!-- 消息流：固定高度内部滚动；空态「暂无消息」 -->
    <div ref="msgsBox" v-loading="loading" class="drawer-msgs">
      <template v-if="messages.length > 0">
        <div v-for="m in messages" :key="m.id" class="msg-item" :class="m.role">
          <div class="msg-head">
            <span class="msg-role">{{ m.role === 'user' ? '用户' : '助手' }}</span>
            <span class="msg-clock">{{ formatClock(m.created) }}</span>
          </div>
          <div v-for="(t, ti) in m.texts" :key="'t' + ti" class="msg-text">{{ t }}</div>
          <!-- tools 段折叠行：默认收起，点击展开工具名清单（照 SessionMessagesDialog 折叠交互） -->
          <div v-if="m.tools.length > 0" class="msg-tools">
            <div class="tools-toggle" @click="toolsOpen[m.id] = !toolsOpen[m.id]">
              ⚙ 工具调用 {{ m.tools.length }} 次 <span class="tools-arrow">{{ toolsOpen[m.id] ? '▾' : '▸' }}</span>
            </div>
            <div v-if="toolsOpen[m.id]" class="tools-list">
              <div v-for="tool in m.tools" :key="tool.id" class="tool-line">
                {{ tool.name }}<span v-if="tool.executed === false">（未执行）</span>
              </div>
            </div>
          </div>
        </div>
      </template>
      <el-empty v-else-if="!loading" description="暂无消息" :image-size="70" />
    </div>

    <!-- 输入区置底：发送中按钮 :loading + 输入 :disabled（防重复提交），Ctrl+Enter 快捷发送 -->
    <template #footer>
      <div class="drawer-input">
        <el-input
          v-model="draft"
          type="textarea"
          :rows="3"
          :disabled="sending"
          placeholder="输入续聊内容（Ctrl+Enter 发送）"
          @keydown.ctrl.enter="onSend"
        />
        <el-button type="primary" :loading="sending" :disabled="sending || !draft.trim()" @click="onSend">
          发送
        </el-button>
      </div>
    </template>
  </el-drawer>
</template>

<script setup>
import { nextTick, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import { getOpencodeClient } from '../../api/client.js'
import { extractMessages } from '../../utils/sessionmessage.js'

const props = defineProps({
  // v-model 开关：抽屉显示隐藏
  modelValue: { type: Boolean, default: false },
  // 会话 id：抽屉据此拉消息流 / 发续聊消息
  sessionID: { type: String, default: '' },
  // 头部展示：会话标题 / 项目目录 / 队长 agent 名（TaskCard 侧已完成 id→name 映射）
  sessionTitle: { type: String, default: '' },
  directory: { type: String, default: '' },
  leaderName: { type: String, default: '' }
})
const emit = defineEmits(['update:modelValue'])

const loading = ref(false)
const sending = ref(false)
const messages = ref([]) // extractMessages 产出：[{ id, role, created, texts, tools }]
const toolsOpen = ref({}) // tools 折叠行展开状态（key 为消息 id）
const draft = ref('')
const msgsBox = ref(null) // 消息流容器：重拉后滚到底部

// 拉消息流：client.message.list（limit '200'，照现役口径）→ extractMessages 映射 → 成功后滚底
async function loadMessages() {
  if (!props.sessionID) return
  loading.value = true
  try {
    const client = await getOpencodeClient()
    const r = await client.message.list({ sessionID: props.sessionID, limit: '200' })
    messages.value = extractMessages(Array.isArray(r?.data) ? r.data : [])
    await nextTick()
    if (msgsBox.value) msgsBox.value.scrollTop = msgsBox.value.scrollHeight
  } catch (e) {
    ElMessage.error('拉取会话消息失败: ' + (e.message || e))
  } finally {
    loading.value = false
  }
}

// 抽屉打开（或切换会话）时拉取消息
watch(
  () => [props.modelValue, props.sessionID],
  ([visible, sid]) => {
    if (visible && sid) {
      messages.value = []
      toolsOpen.value = {}
      loadMessages()
    }
  }
)

// 发送续聊：session.prompt（agents 带队长附件）→ 成功清空输入并自动重拉消息流；
// sending 防重复：入口直接 return，finally 复位
async function onSend() {
  const text = draft.value.trim()
  if (!text || sending.value || !props.sessionID) return
  sending.value = true
  try {
    const client = await getOpencodeClient()
    await client.session.prompt({
      sessionID: props.sessionID,
      text,
      agents: [{ name: props.leaderName }]
    })
    draft.value = ''
    ElMessage.success('消息已发送')
    await loadMessages()
  } catch (e) {
    ElMessage.error('发送失败: ' + (e.message || e))
  } finally {
    sending.value = false
  }
}

// 消息时间展示（毫秒时间戳 →「MM-DD HH:mm」，消息可能跨天故带日期）
function formatClock(ts) {
  if (!ts) return ''
  return new Date(ts).toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit'
  })
}

// 目录路径 → 末段短名（照 TaskCard 的 directoryName 口径）
function directoryName(directory) {
  const normalized = String(directory || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const segments = normalized.split('/').filter(Boolean)
  return segments.length > 0 ? segments[segments.length - 1] : normalized || '未知目录'
}
</script>

<style scoped>
/* 头部信息区（AgentEditor 抽屉头部同款结构） */
.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  width: 100%;
}
.drawer-head-info {
  display: flex;
  flex-direction: column;
  gap: 4px;
  min-width: 0;
}
.drawer-title {
  font-size: 16px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.drawer-meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

/* 消息流：固定高度内部滚动（头部/输入区由 el-drawer header/footer 承载） */
.drawer-msgs {
  height: calc(100vh - 230px);
  overflow-y: auto;
  padding: 4px 2px;
}

/* 气泡：assistant 左侧灰白、user 右侧蓝底（照 SessionMessagesDialog 配色口径） */
.msg-item {
  padding: 10px 12px;
  border-radius: 10px;
  margin-bottom: 10px;
  border: 1px solid #e5e7eb;
  background: #f9fafb;
}
.msg-item.user {
  background: #eff6ff;
  border-color: #bfdbfe;
  margin-left: 48px;
}
.msg-item.assistant {
  margin-right: 48px;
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
  line-height: 1.6;
  color: var(--el-text-color-primary);
  white-space: pre-wrap;
  word-break: break-word;
  margin-bottom: 4px;
}

/* tools 折叠行：默认收起，展开列工具名清单 */
.msg-tools {
  margin-top: 4px;
}
.tools-toggle {
  font-size: 12px;
  color: #64748b;
  cursor: pointer;
  user-select: none;
}
.tools-toggle:hover {
  color: #2563eb;
}
.tools-arrow {
  font-size: 11px;
}
.tools-list {
  margin-top: 4px;
  padding: 6px 8px;
  border-radius: 6px;
  background: #fff;
  border: 1px dashed #d1d5db;
}
.tool-line {
  font-size: 12px;
  color: #475569;
  line-height: 1.8;
}

/* 输入区置底：textarea 占满 + 发送按钮 */
.drawer-input {
  display: flex;
  align-items: flex-end;
  gap: 8px;
}
.drawer-input .el-textarea {
  flex: 1;
}
</style>
