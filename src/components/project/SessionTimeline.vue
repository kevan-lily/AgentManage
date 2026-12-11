<template>
  <div class="session-timeline">
    <div class="timeline-header">
      <div class="header-left">
        <span class="timeline-title">会话时间线</span>
        <el-tag v-if="sessions.length > 0" size="small" type="info">最近 {{ sessions.length }} 条</el-tag>
      </div>
      <el-button size="small" text @click="refresh" :loading="loading">
        <el-icon><Refresh /></el-icon>
        刷新
      </el-button>
    </div>

    <div class="timeline-content" v-loading="loading">
      <template v-if="sessions.length > 0">
        <div class="session-timeline-list">
          <div
            v-for="(session, index) in sessions"
            :key="session.id"
            class="session-item"
            :class="{ first: index === 0 }"
          >
            <div class="session-connector">
              <div class="connector-line-top" v-if="index > 0"></div>
              <div class="connector-dot">
                <div class="dot-inner"></div>
              </div>
              <div class="connector-line-bottom" v-if="index < sessions.length - 1"></div>
            </div>

            <div class="session-card" title="点击查看对话上下文" @click="openSession(session)">
              <div class="session-header">
                <span class="session-title" :title="session.title">{{ session.title || '（无标题会话）' }}</span>
                <div class="session-time">
                  <el-icon><Clock /></el-icon>
                  {{ formatTime(session.time?.updated ?? session.time?.created) }}
                </div>
              </div>

              <div class="session-footer">
                <el-tag size="small" type="info">{{ session.agent || '-' }}</el-tag>
                <el-tag v-if="modelName(session.model)" size="small">{{ modelName(session.model) }}</el-tag>
                <span v-if="tokenSummary(session)" class="session-tokens">{{ tokenSummary(session) }}</span>
                <span v-if="typeof session.cost === 'number' && session.cost > 0" class="session-cost">
                  ${{ session.cost.toFixed(4) }}
                </span>
              </div>
            </div>
          </div>
        </div>
      </template>

      <el-empty v-else-if="!loading" description="该项目目录还没有会话记录" :image-size="80">
        <template #description>
          <p>在 OpenCode 里对该目录发起会话后，这里会显示时间线</p>
        </template>
      </el-empty>
    </div>

    <!-- 会话上下文对话框：点击会话卡片查看完整对话（文本为主，工具调用可展开） -->
    <el-dialog
      v-model="dialogVisible"
      :title="activeSession?.title || '（无标题会话）'"
      width="680px"
      append-to-body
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
  </div>
</template>

<script setup>
// 说明：本组件是项目会话时间线（旧名 GitCommitTree.vue 的「Git 提交历史」语义已按计划删除，
// 数据源 = 内置 GET /api/session 的 directory 过滤）。
import { ref, computed, watch } from 'vue'
import { Refresh, Clock } from '@element-plus/icons-vue'
import { ElMessage } from 'element-plus'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { getOpencodeClient } from '../../api/client.js'

const props = defineProps({
  // 项目目录绝对路径（会话按 directory 过滤）
  directory: {
    type: String,
    default: ''
  }
})

const store = useOpenCodeStore()
const loading = ref(false)
const sessions = ref([])

// 模型展示名："providerID/modelID" 短形态
function modelName(model) {
  if (!model || !model.providerID || !model.id) return ''
  return `${model.providerID}/${model.id}`
}

// token 汇总：输入+输出（含 reasoning 时标注）；全 0 时返回空串不展示
function tokenSummary(session) {
  const tokens = session.tokens
  if (!tokens || typeof tokens !== 'object') return ''
  const input = tokens.input || 0
  const output = tokens.output || 0
  const reasoning = tokens.reasoning || 0
  if (input === 0 && output === 0 && reasoning === 0) return ''
  const base = `${formatTokenCount(input)} 入 / ${formatTokenCount(output)} 出`
  return reasoning > 0 ? `${base} / ${formatTokenCount(reasoning)} 推理` : base
}

// token 数量缩写：1234 → 1.2k，1234567 → 1.2M
function formatTokenCount(n) {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`
  return String(n)
}

// 加载项目会话（updated 倒序，服务端默认序）
async function loadSessions() {
  if (!props.directory) {
    sessions.value = []
    return
  }
  loading.value = true
  try {
    sessions.value = await store.loadProjectSessions(props.directory, 50)
  } catch (e) {
    console.error('加载会话时间线失败:', e)
    sessions.value = []
  } finally {
    loading.value = false
  }
}

// 相对时间展示（毫秒时间戳；缺失/无效返回 '-'；未来时间戳兜底为「刚刚」）
function formatTime(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return '-'
  const date = new Date(ts)
  if (Number.isNaN(date.getTime())) return '-'
  const now = new Date()
  const diff = Date.now() - ts

  // 兜底未来时间戳（时钟偏差等）：diff 为负时不显示奇怪的未来日期，对齐 ProjectCard 的处理
  if (diff < 0) return '刚刚'
  if (diff < 86400000 && date.getDate() === now.getDate()) {
    return '今天 ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }
  const yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (diff >= 0 && diff < 172800000 && date.getDate() === yesterday.getDate()) {
    return '昨天 ' + date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
  }
  if (diff < 604800000) {
    return `${Math.floor(diff / 86400000)} 天前`
  }
  return date.toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
}

// 刷新
function refresh() {
  loadSessions()
}

// ====== 会话上下文查看（点击会话卡片 → 拉取消息 → 对话框渲染） ======
// 消息接口真实形状（已探测确认）：client.session.messages({ sessionID, limit }) → { data: [消息], cursor }
// 消息：{ id, time:{created}, type:'user'|'assistant', content:[段] }；段：text{text}/reasoning{text}/tool{id,name,executed}
const dialogVisible = ref(false)
const dialogLoading = ref(false)
const activeSession = ref(null)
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

async function openSession(session) {
  activeSession.value = session
  dialogVisible.value = true
  dialogLoading.value = true
  messages.value = []
  toolsOpen.value = {}
  try {
    const client = await getOpencodeClient()
    const r = await client.session.messages({ sessionID: session.id, limit: '200' })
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

// 消息时间 HH:mm
function formatClock(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts)) return ''
  return new Date(ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })
}

// 目录变化时重新加载
watch(
  () => props.directory,
  () => {
    loadSessions()
  },
  { immediate: true }
)

defineExpose({ refresh })
</script>

<style scoped>
.session-timeline {
  background: #fff;
  border-radius: 12px;
  overflow: hidden;
  border: 1px solid #e5e7eb;
}

.timeline-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 16px 20px;
  border-bottom: 1px solid #f3f4f6;
  background: #fafbfc;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 12px;
}

.timeline-title {
  font-size: 16px;
  font-weight: 600;
  color: #1f2937;
}

.timeline-content {
  padding: 20px;
  max-height: 600px;
  overflow-y: auto;
}

.session-timeline-list {
  display: flex;
  flex-direction: column;
}

.session-item {
  display: flex;
  gap: 20px;
  position: relative;
}

.session-item.first .session-card {
  background: linear-gradient(135deg, #eff6ff 0%, #f0f9ff 100%);
  border-color: #3b82f6;
}

.session-connector {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
  width: 40px;
}

.connector-line-top,
.connector-line-bottom {
  width: 2px;
  background: linear-gradient(180deg, #e5e7eb 0%, #d1d5db 100%);
}

.connector-line-top {
  flex: 1;
}

.connector-line-bottom {
  flex: 1;
}

.connector-dot {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  background: white;
  border: 3px solid #d1d5db;
  display: flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  z-index: 1;
}

.session-item.first .connector-dot {
  border-color: #3b82f6;
  background: #eff6ff;
}

.dot-inner {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #d1d5db;
}

.session-item.first .dot-inner {
  background: #3b82f6;
}

.session-card {
  flex: 1;
  background: white;
  border-radius: 12px;
  padding: 16px;
  border: 1px solid #e5e7eb;
  transition: all 0.2s;
  cursor: pointer; /* 点击查看对话上下文 */
}

.session-card:hover {
  border-color: #3b82f6;
  box-shadow: 0 4px 12px rgba(59, 130, 246, 0.15);
  transform: translateX(4px);
}

.session-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}

.session-title {
  font-size: 14px;
  color: #374151;
  font-weight: 500;
  word-break: break-word;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
}

.session-time {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 13px;
  color: #6b7280;
  flex-shrink: 0;
}

.session-time .el-icon {
  font-size: 14px;
}

.session-footer {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 4px;
}

.session-tokens,
.session-cost {
  font-size: 12px;
  color: #9ca3af;
  font-family: 'SF Mono', Monaco, monospace;
}

/* 深色模式 */
@media (prefers-color-scheme: dark) {
  .session-timeline {
    background: #1f2937;
    border-color: #374151;
  }

  .timeline-header {
    background: #111827;
    border-color: #374151;
  }

  .timeline-title {
    color: #f9fafb;
  }

  .session-card {
    background: #111827;
    border-color: #374151;
  }

  .session-title {
    color: #e5e7eb;
  }

  .connector-dot {
    background: #1f2937;
  }
}

/* 滚动条美化 */
.timeline-content::-webkit-scrollbar {
  width: 6px;
}

.timeline-content::-webkit-scrollbar-track {
  background: #f3f4f6;
  border-radius: 3px;
}

.timeline-content::-webkit-scrollbar-thumb {
  background: #d1d5db;
  border-radius: 3px;
}

.timeline-content::-webkit-scrollbar-thumb:hover {
  background: #9ca3af;
}

/* ====== 会话上下文对话框（append-to-body：slot 内容保留 scoped 属性，样式直接生效） ====== */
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
