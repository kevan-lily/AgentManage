<!--
  SessionConversationDrawer：任务卡会话抽屉（Task 5，平台内闭环）
  - 结构：620px el-drawer（风格照 AgentEditor 换版详情抽屉）+ #header 信息区（标题 / 队长 / 目录 / 刷新按钮）
    + 消息流 flex 自撑剩余高度内部滚动（extractMessages 映射渲染，user/assistant 气泡区分样式，tools 段折叠行
    「工具调用 N 次」，空态 el-empty「暂无消息」）+ #footer 输入区置底（textarea + 发送按钮）
  - 数据：抽屉打开（或切换会话）时经 client.message.list({ sessionID, limit: '200' }) 自拉消息
    （接口形状照 SessionMessagesDialog.vue 实测口径：→ { data: [消息], cursor }）；刷新按钮手动重拉；
    快速切换会话时旧响应按请求序号丢弃（stale-response 防护），消息按 time.created 升序兜底排序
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
            <template v-if="props.sessionTime"> · 发起：{{ formatClock(props.sessionTime) }}</template>
          </span>
        </div>
        <el-button size="small" :loading="loading" :disabled="sending" @click="loadMessages">刷新</el-button>
      </div>
    </template>

    <!-- 消息流：flex 自撑剩余高度内部滚动；空态「暂无消息」 -->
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
  // 头部展示：会话标题 / 项目目录 / 队长 agent 名（TaskCard 侧已完成 id→name 映射）/ 发起时间
  sessionTitle: { type: String, default: '' },
  directory: { type: String, default: '' },
  leaderName: { type: String, default: '' },
  // 会话发起时间（毫秒时间戳，TaskCard 会话记录的 createdAt）：头部展示；0 时不展示该段
  sessionTime: { type: Number, default: 0 }
})
const emit = defineEmits(['update:modelValue', 'session-activity'])

const loading = ref(false)
const sending = ref(false)
const messages = ref([]) // extractMessages 产出：[{ id, role, created, texts, tools }]
const toolsOpen = ref({}) // tools 折叠行展开状态（key 为消息 id）
const draft = ref('')
const msgsBox = ref(null) // 消息流容器：重拉后滚到底部

// 消息拉取请求序号：抽屉打开期间快速切换会话（A→B）时，A 的慢响应晚到不得覆盖 B 的消息流，
// 也不得复位 B 请求的 loading（照 TaskCard.vue branchReqSeq 的 stale-response 防护模式）
let msgReqSeq = 0

// 拉消息流：client.message.list（limit '200'，照现役口径）→ created 升序兜底排序
// → extractMessages 映射 → 成功后滚底；写回 / 报错降级 / 复位 loading 三出口全按请求序号守卫。
// 返回布尔值：成功拉到并写回 messages 返回 true；sessionID 缺失、stale 丢弃（seq 不匹配）、
// catch 失败均返回 false（watch 调用处不消费返回值；onSend 靠它判断是否回传 session-activity）
async function loadMessages() {
  if (!props.sessionID) return false
  const seq = ++msgReqSeq
  loading.value = true
  try {
    const client = await getOpencodeClient()
    const r = await client.message.list({ sessionID: props.sessionID, limit: '200' })
    if (seq !== msgReqSeq) return false // 响应回来时已有更新的请求在途，丢弃本次结果
    const rows = Array.isArray(r?.data) ? r.data : []
    // created 升序兜底排序：滚底行为隐含假定服务端按时间升序返回，此处显式排序消除静默依赖；
    // created 缺失（非数值）排最后；比较函数不得返回 NaN（Infinity - Infinity），故双缺失时返回 0
    rows.sort((a, b) => {
      const va = typeof a?.time?.created === 'number' ? a.time.created : Infinity
      const vb = typeof b?.time?.created === 'number' ? b.time.created : Infinity
      if (va === Infinity && vb === Infinity) return 0
      return va - vb
    })
    messages.value = extractMessages(rows)
    await nextTick()
    if (msgsBox.value) msgsBox.value.scrollTop = msgsBox.value.scrollHeight
    return true
  } catch (e) {
    if (seq !== msgReqSeq) return false
    ElMessage.error('拉取会话消息失败: ' + (e.message || e))
    return false
  } finally {
    if (seq === msgReqSeq) loading.value = false // stale 响应不复位新请求的 loading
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

// 发送续聊：session.prompt（agents 带队长附件）→ 成功清空输入并自动重拉消息流 → 重拉成功才
// emit session-activity（最新消息服务端时间回传任务卡刷新 lastMessageAt，失败不回传不伪造）；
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
    // 发送成功后自动重拉消息流；重拉成功（ok 为 true）且消息列表非空、末条时间为数值时，
    // 才把最新一条消息的服务端时间回传任务卡（emit session-activity，由 TaskCard 刷新
    // 会话记录的 lastMessageAt）。重拉失败不回传——时间不更新好过更新错，
    // 禁止用 Date.now() 兜底伪造服务端时间；消息已按 created 升序排序，最后一条即最新
    const ok = await loadMessages()
    const last = messages.value[messages.value.length - 1]
    if (ok && last && typeof last.created === 'number') {
      emit('session-activity', { sessionID: props.sessionID, lastMessageAt: last.created })
    }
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

/* el-drawer body 改 flex column：消息流以 flex 自撑剩余高度，替代 100vh 减魔法数的硬编码
   （标题换行或小屏下不再遮挡、不出现双滚动条）；头部/输入区在 el-drawer header/footer 插槽，
   不受 body 布局影响。body 自身不再滚动（overflow hidden），滚动收口到 .drawer-msgs */
:deep(.el-drawer__body) {
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

/* 消息流：flex 自撑剩余高度内部滚动 */
.drawer-msgs {
  flex: 1;
  min-height: 0;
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
