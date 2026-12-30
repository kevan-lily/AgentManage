<!--
  TaskCard：组队任务摘要卡（2026-12-16 第三轮返工：摘要展示 + 抽屉编辑拆分）
  - 单行摘要：队长头像（24px 岗位配色）+ 标题 + 队长岗位徽章 + 队员重叠小头像组
    + 附件数/会话数徽章 + 「未保存」标记（防御性）+ 最近活动时间；整卡可点击
  - 点击整卡 → emit open → 容器（TaskBoard）打开编辑抽屉：完整编辑表单（标题/描述/队长/
    队员管理/附件/保存/导出/发起会话/会话记录）在 TaskCardEditor，本组件不再有动作按钮与行内草稿
  - drop 入队保留：整卡是放置目标（dragover 虚线高亮），读 text/agent-name → addMember 纯函数
    → buildTaskInput 组装保存入参 → emit save 容器持久化；抽屉开着同一张卡时容器同步刷新表单
  - 纯函数区（非 setup 块导出，供校验脚本直接 import）：addMember / buildTaskInput / buildTaskMd /
    formatSize / relativeTime；编辑抽屉按需 import buildTaskMd / formatSize（单 setup 块无共享作用域）
  - 数据流：props.card 由容器传入，本组件不持有编辑草稿；卡片数据落盘与列表刷新都在容器侧
-->
<script>
// 纯函数区（非 setup 块导出，供校验脚本直接 import；行为与 UI 解耦）：
// addMember——拖拽入队；buildTaskInput——保存入参纯数据组装（摘要卡 drop 入队用）；
// buildTaskMd——任务单 Markdown 产出（结构照设计文档 5.4）；formatSize——附件尺寸；
// relativeTime——相对时间（摘要卡「最近活动」与会话行共用口径）
import { matchRole } from '../../constants/agentRoles.js'
import { crownVisible } from './AvatarIcon.vue'

// 未设岗队员的通用职责文案（matchRole 未命中岗位时的兜底）
const GENERIC_DUTY = '按任务描述协助队长完成分配工作'

// 附件根目录（展示用波浪线写法，照插件侧实际落盘位置 ~/.config/opencode/amui/taskboard/attachments/）。
// 任务单只给目录不给文件全路径：磁盘文件名在极端重名场景会带后缀，给目录让 agent 自己列更稳
const ATTACHMENT_ROOT = '~/.config/opencode/amui/taskboard/attachments/'

/**
 * 入队纯函数：members 尾部追加 name。重复入队返回 error 非空且 members 原样返回（同一引用）。
 * @param {string[]} members 当前队员名数组
 * @param {string} name 待入队 agent 名
 * @returns {{ members: string[], error: string }}
 */
export function addMember(members, name) {
  if (!Array.isArray(members)) return { members: [], error: '队员列表无效，无法入队' }
  if (typeof name !== 'string' || name.trim() === '') return { members, error: 'agent 名为空，无法入队' }
  if (members.includes(name)) return { members, error: `${name} 已在队伍中，不可重复入队` }
  return { members: [...members, name], error: '' }
}

/**
 * 候选网格切换队员（2026-12-17 抽屉内多选添加队员）：未入队→加入（复用 addMember 去重与
 * 错误语义），已入队→移出；被移出者是队长则顺位给剩余首位，队伍清空则队长置空。
 * 返回 { members, leader, error }，非法入参 error 拦截不抛异常。
 * @param {string[]} members 当前队员 id 列表
 * @param {string} leader 当前队长 id（可为空串）
 * @param {string} name 切换的 agent id
 */
export function toggleMember(members, leader, name) {
  if (!Array.isArray(members)) return { members: [], leader: leader || '', error: '队员列表无效，无法操作' }
  if (typeof name !== 'string' || name.trim() === '') return { members, leader: leader || '', error: 'agent 名为空，无法操作' }
  if (!members.includes(name)) {
    const res = addMember(members, name)
    return { members: res.members, leader: leader || '', error: res.error }
  }
  const next = members.filter((m) => m !== name)
  return { members: next, leader: leader === name ? (next[0] || '') : (leader || ''), error: '' }
}

/**
 * 保存入参组装（纯数据版）：只认卡上数据，供摘要卡拖拽入队后整卡保存用。
 * 编辑抽屉（TaskCardEditor）内有同名语义的 buildInput（草稿版，以抽屉草稿为权威），
 * 两版字段清单保持一致：id（有才带）/ title / description / leader / members /
 * attachments / directory；sessions 沿「显式传入才覆盖」语义（patch 传才带，只传单条会清其余）
 * @param {object} card 任务卡
 * @param {object} patch 覆盖字段（如入队后的 members / leader）
 * @returns {object} taskboardSave RPC 入参
 */
export function buildTaskInput(card, patch = {}) {
  const input = {
    ...(card.id ? { id: card.id } : {}),
    title: card.title || '',
    description: card.description || '',
    leader: card.leader || '',
    members: [...(card.members || [])],
    attachments: (card.attachments || []).map((a) => ({
      id: a.id,
      name: a.name,
      size: a.size,
      mime: a.mime,
      createdAt: a.createdAt
    })),
    ...(card.directory ? { directory: card.directory } : {})
  }
  return Object.assign(input, patch)
}

/** 时间显示格式化：无效或缺失返回「未知」（不依赖 dayjs，保持纯函数零依赖） */
function formatTime(ts) {
  if (!ts) return '未知'
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? '未知' : d.toLocaleString('zh-CN', { hour12: false })
}

/**
 * 附件人读大小格式化（纯函数，导出供模板与校验脚本共用）：
 * 小于 1KB 按字节、小于 1MB 按 KB（一位小数）、其余按 MB（一位小数）。
 * @param {number} bytes 字节数
 * @returns {string} 形如「512 B」「12.3 KB」「4.0 MB」
 */
export function formatSize(bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n <= 0) return '0 B'
  if (n < 1024) return `${Math.round(n)} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/**
 * 任务单 Markdown 产出纯函数（结构照设计文档 5.4 模板）。
 * card.agentDescriptions（可选，运行时注入、不落盘）：agent 名 → 岗位识别文本，供 matchRole 判定 duty；
 * 缺省时全部队员按未设岗通用文案输出。执行建议里每个队员固定一行职责，行数恒等于队员数。
 * card.attachments（可选）：附件元数据数组，非空时在任务描述段之后插入「## 附件」段
 * （首行给附件根目录，逐行给「文件名（大小）：根目录/<附件 id>/」——agent 拿到任务单能顺着目录找文件）。
 * @param {{ title?: string, description?: string, leader?: string, members?: string[], createdAt?: string|number, agentDescriptions?: Record<string, string>, attachments?: Array<{ id?: string, name?: string, size?: number }> }} card 任务卡数据
 * @returns {string} 任务单 Markdown 全文
 */
export function buildTaskMd(card) {
  if (!card || typeof card !== 'object') throw new Error('任务卡数据无效')
  if (!card.leader) throw new Error('请先设置队长')
  const members = Array.isArray(card.members) ? card.members : []
  // 段落之间以空行分隔（对齐设计文档 5.4 任务单模板）：标题段 / 元信息段 / 任务描述段 / 附件段 / 执行建议段
  const lines = []
  lines.push(`# 任务单：${card.title || '未命名任务'}`)
  lines.push('')
  lines.push(`- 创建时间：${formatTime(card.createdAt)}`)
  // 队长行：最高管理员（crownVisible 命中）括号注明
  lines.push(`- 队长：${card.leader}${crownVisible(card.leader) ? '（最高管理员）' : ''}`)
  lines.push(`- 队员：${members.length ? members.join('、') : '（暂无）'}`)
  // 执行方式行（2026-12-17 小任务）：勾选 quickTrack 的卡明示快优先流程，agent 按此执行；未勾选/旧卡不输出（任务单结构不变）
  if (card.quickTrack === true) {
    lines.push('- 执行方式：小任务快优先（inline 顺序执行 + 一次终审，跳过 spec/plan 文档与子代理逐任务派发）')
  }
  // 自动交付行（2026-12-23 方案 B）：勾选 autoDeliver 的卡明示自动交付；未勾选/旧卡不输出（任务单结构不变）
  if (card.autoDeliver === true) {
    lines.push('- 自动交付：开（改完并测试验证通过后，由 git_admin 自动提交、打 tag 并推送）')
  }
  lines.push('')
  lines.push('## 任务描述')
  lines.push('')
  lines.push(card.description && card.description.trim() ? card.description.trim() : '（无）')
  lines.push('')
  // 附件段：有附件才出现（无附件时任务单结构与旧版完全一致）
  const attachments = Array.isArray(card.attachments) ? card.attachments : []
  if (attachments.length > 0) {
    lines.push('## 附件')
    lines.push('')
    // 目录说明行只出现一次：给根目录与「一附件一子目录」约定，agent 自己 ls 子目录最稳
    lines.push(`附件目录：${ATTACHMENT_ROOT}（每个附件一个子目录，目录名为附件 id）`)
    lines.push('')
    // 每个附件一行：只给到该附件的子目录（磁盘文件名极端重名时可能带后缀，让 agent 在目录内取文件）
    for (const att of attachments) {
      const name = (att && att.name) || '未命名附件'
      const id = (att && att.id) || ''
      lines.push(`- ${name}（${formatSize(att && att.size)}）：${ATTACHMENT_ROOT}${id}/`)
    }
    lines.push('')
  }
  lines.push('## 执行建议')

  lines.push('')
  lines.push('- 队长负责拆解与调度，队员按各自岗位职责承接子任务。')
  // 每个队员一行职责：设岗用岗位 duty，未设岗用通用文案——行数恒等于队员数
  for (const name of members) {
    const role = matchRole((card.agentDescriptions && card.agentDescriptions[name]) || '')
    lines.push(role ? `- ${name}（${role.name}）：${role.duty}` : `- ${name}：${GENERIC_DUTY}`)
  }
  return lines.join('\n')
}

// 相对时间（摘要卡「最近活动」与会话行共用，照 ProjectStats 口径）：刚刚 / N 分钟前 / N 小时前 /
// N 天前 / N 个月前 / N 年前；无效或缺缺失返回空串（摘要卡 setup 共享作用域直用，编辑抽屉自持副本）
export function relativeTime(ms) {
  if (!ms || ms <= 0) return ''
  const diff = Date.now() - ms
  const min = Math.floor(diff / 60000)
  if (min < 1) return '刚刚'
  if (min < 60) return `${min} 分钟前`
  const hour = Math.floor(min / 60)
  if (hour < 24) return `${hour} 小时前`
  const day = Math.floor(hour / 24)
  if (day < 30) return `${day} 天前`
  const month = Math.floor(day / 30)
  if (month < 12) return `${month} 个月前`
  return `${Math.floor(month / 12)} 年前`
}
</script>

<script setup>
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import RoleAvatar from './RoleAvatar.vue'
import { TASK_STATUS, isValidTaskStatus, taskStatusLabel } from '../../utils/taskStatus.js'

// props：card 任务卡数据；agentDescMap 为 agent 名 → description 映射（容器侧注入，岗位识别用）。
// 第三轮返工后本组件只做摘要展示 + drop 入队：编辑（标题/描述/附件/会话）在 TaskBoard 的编辑抽屉
// （TaskCardEditor）完成；agents 工位清单（发起会话面板用）只进编辑器，不再透传本组件
// batchMode / selected（2026-12-24 批量删除）：批量模式下展开多行详情、右上角勾选框、整卡点击切换勾选
const props = defineProps({
  card: { type: Object, required: true },
  agentDescMap: { type: Object, default: () => ({}) },
  batchMode: { type: Boolean, default: false },
  selected: { type: Boolean, default: false }
})

// 动作：open(card) 点击整卡 → 容器打开编辑抽屉；save(input, card) 拖拽入队后的整卡保存
//（无行内编辑，入参由 buildTaskInput 纯数据组装，容器走 saveTaskboard 持久化）；
// toggle-select 批量模式下整卡点击/勾选框切换勾选
const emit = defineEmits(['open', 'save', 'toggle-select'])

// 整卡拖拽高亮态：dragover/dragenter 置真，dragleave/drop 复位（摘要卡整卡即放置目标）
const dragover = ref(false)

// 队长岗位识别（徽章文案 + 头像配色 key）：matchRole 普通块 import，setup 共享作用域直用
const leaderRole = computed(() => matchRole(props.agentDescMap[props.card.leader || ''] || ''))

// 队员岗位配色：重叠头像组逐人识别（matchRole 未命中时 AvatarIcon 走默认配色）
function roleKeyOf(name) {
  return matchRole(props.agentDescMap[name] || '')?.key || ''
}

// 重叠头像组：排除队长（队长单独特写 24px），空名单隐藏整组
const crewMembers = computed(() => (props.card.members || []).filter((m) => m && m !== props.card.leader))

// 最近活动时间：会话有新消息以 lastMessageAt 为准，其次 updatedAt / createdAt（relativeTime 普通块共享）
const summaryTime = computed(() => relativeTime(props.card.lastMessageAt || props.card.updatedAt || props.card.createdAt))

// 任务生命周期状态（2026-12-29）：旧卡缺 status 归一 todo；阻塞态悬停显示原因
const taskStatus = computed(() => (isValidTaskStatus(props.card.status) ? props.card.status : 'todo'))
const taskStatusLabelText = computed(() => taskStatusLabel(taskStatus.value))
const statusReasonText = computed(() => (typeof props.card.statusReason === 'string' ? props.card.statusReason : ''))
const taskStatusTip = computed(() => {
  const base = TASK_STATUS[taskStatus.value]?.label || TASK_STATUS.todo.label
  if (taskStatus.value === 'blocked' && statusReasonText.value) return `${base}：${statusReasonText.value}`
  return `任务状态：${base}`
})

// 批量模式展开详情用：队员名单（排除队长，与 crewMembers 同口径）与创建时间
const membersText = computed(() => {
  const list = (props.card.members || []).filter((m) => m && m !== props.card.leader)
  return list.length ? list.join('、') : '（暂无）'
})
const createdAtText = computed(() => formatTime(props.card.createdAt))

// 整卡点击：批量模式只切换勾选（不进编辑抽屉）；普通模式照旧打开编辑抽屉
function onCardClick() {
  if (props.batchMode) {
    emit('toggle-select')
    return
  }
  emit('open', props.card)
}

// 拖拽高亮：批量模式禁止拖拽入队（卡片处于勾选删除态），其余照旧
function onDragOver() {
  if (props.batchMode) return
  dragover.value = true
}

// 拖拽入队：drop 读 text/agent-name（与 AgentEditor dragstart 端类型一致），重复入队 toast 拦截。
// 批量模式下忽略 drop（批量删除态不允许改队员）；摘要卡无行内标题输入，标题校验由编辑抽屉保存时统一兜底
// （正式卡创建即带默认标题「新任务」）；抽屉正开着同一张卡时，容器保存成功后会以服务端新卡刷新
// editingCard，抽屉表单同步入队结果
function onDrop(e) {
  dragover.value = false
  if (props.batchMode) return
  const name = e.dataTransfer.getData('text/agent-name')
  if (!name) return
  const res = addMember(props.card.members || [], name)
  if (res.error) {
    ElMessage.warning(res.error)
    return
  }
  // 首位入队者默认队长；已有队长则保持不变
  const leader = props.card.leader || name
  emit('save', buildTaskInput(props.card, { members: res.members, leader }), props.card)
}
</script>

<template>
  <div
    class="task-card"
    :class="{ 'is-dragover': dragover, 'is-batch': batchMode, 'is-selected': batchMode && selected }"
    :title="batchMode ? `勾选「${card.title || '未命名任务'}」以批量删除` : `${card.title || '未命名任务'}：点击打开编辑抽屉，拖 agent 到卡上入队`"
    @click="onCardClick"
    @dragover.prevent="onDragOver"
    @dragenter.prevent="onDragOver"
    @dragleave="dragover = false"
    @drop.prevent="onDrop"
  >
    <!-- 摘要行：队长特写头像（岗位配色）+ 标题 + 队长岗位徽章 + 队员重叠头像组 + 徽章 + 最近活动 -->
    <div class="task-card-row">
      <RoleAvatar :role-key="leaderRole?.key || ''" :agent-name="card.leader" :size="24" />
      <span class="summary-title">{{ card.title || '未命名任务' }}</span>
      <!-- 任务生命周期状态徽章（2026-12-29）：四态配色，阻塞态悬停看原因 -->
      <span class="summary-status" :class="`is-${taskStatus}`" :title="taskStatusTip">{{ taskStatusLabelText }}</span>
      <el-tag v-if="leaderRole" size="small" effect="plain">{{ leaderRole.name }}</el-tag>

      <!-- 队员重叠小头像组（排除队长）：阵容一眼可见不占宽 -->
      <div v-if="crewMembers.length" class="summary-crew">
        <RoleAvatar
          v-for="m in crewMembers"
          :key="m"
          class="summary-crew-avatar"
          :role-key="roleKeyOf(m)"
          :agent-name="m"
          :size="20"
        />
      </div>

      <!-- 「未保存」徽章：无 id 卡展示（抽屉改版后列表理论上全是正式卡，防御性保留） -->
      <span v-if="!card.id" class="summary-unsaved">未保存</span>

      <!-- 小任务标识徽章（2026-12-17）：勾选 quickTrack 的卡醒目标记，任务列表一眼分辨执行模式 -->
      <span v-if="card.quickTrack === true" class="summary-quick" title="小任务：按快优先流程执行（inline 顺序执行 + 一次终审）">⚡ 小任务</span>

      <!-- 附件数 / 会话数徽章：有才显示 -->
      <span v-if="(card.attachments || []).length" class="summary-meta">📎 {{ card.attachments.length }}</span>
      <span v-if="(card.sessions || []).length" class="summary-meta">💬 {{ card.sessions.length }}</span>

      <!-- 最近活动时间 -->
      <span v-if="summaryTime" class="summary-time">{{ summaryTime }}</span>
    </div>

    <!-- 批量删除模式（2026-12-24）：右上角勾选框（点击不冒泡到整卡，避免双切换） -->
    <el-checkbox
      v-if="batchMode"
      class="batch-check"
      :model-value="selected"
      :aria-label="`选择任务卡：${card.title || '未命名任务'}`"
      @click.stop
      @change="emit('toggle-select')"
    />

    <!-- 批量删除模式：自动展开为多行详情卡（任务描述 + 队长/队员/创建时间等元信息） -->
    <div v-if="batchMode" class="task-card-detail">
      <p class="detail-desc">{{ card.description && card.description.trim() ? card.description : '（无任务描述）' }}</p>
      <div class="detail-line">
        <span class="detail-label">队长</span>
        <span class="detail-value">{{ card.leader || '（未设置）' }}</span>
      </div>
      <div class="detail-line">
        <span class="detail-label">队员</span>
        <span class="detail-value">{{ membersText }}</span>
      </div>
      <div class="detail-line">
        <span class="detail-label">创建时间</span>
        <span class="detail-value">{{ createdAtText }}</span>
      </div>
      <div class="detail-line">
        <span class="detail-label">状态</span>
        <span class="detail-value">{{ taskStatusLabelText }}<template v-if="taskStatus === 'blocked' && statusReasonText">（{{ statusReasonText }}）</template></span>
      </div>
      <div v-if="card.autoDeliver === true" class="detail-line">
        <span class="detail-label">自动交付</span>
        <span class="detail-value">开（提交 + 打 tag + 推送）</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* 摘要卡：单行紧凑（约 40px 高），整卡可点击开抽屉；列表单列纵向排列随内容加长。
   2026-12-24 批量删除模式：外层纵向排列摘要行 + 展开详情，position: relative 供勾选框定位右上角 */
.task-card {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 12px;
  min-height: 40px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s, box-shadow 0.15s;
}

/* 摘要行：单行横向布局（与原摘要卡排版一致） */
.task-card-row {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.task-card:hover {
  border-color: var(--el-color-primary-light-5);
  box-shadow: var(--el-box-shadow-light);
}

/* drop 高亮：整卡虚线框 + 变色（放置提示全态一致，摘要卡无折叠概念） */
.task-card.is-dragover {
  border: 1.5px dashed var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.summary-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  flex: 1;
  min-width: 0;
}

/* 队员小头像重叠组：负 margin 叠放，白描边分隔 */
.summary-crew {
  display: inline-flex;
  align-items: center;
  flex-shrink: 0;
}

.summary-crew-avatar + .summary-crew-avatar {
  margin-left: -6px;
}

/* 「未保存」徽章：无 id 卡醒目提示（防御性保留） */
.summary-unsaved {
  flex-shrink: 0;
  font-size: 11px;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 8px;
  background: var(--el-color-warning-light-8);
  color: var(--el-color-warning-dark-2);
}

/* 任务生命周期状态徽章（2026-12-29）：四态配色（待办灰 / 进行中蓝 / 已完成绿 / 阻塞红），与摘要行同高 */
.summary-status {
  flex-shrink: 0;
  font-size: 11px;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 8px;
  white-space: nowrap;
}
.summary-status.is-todo {
  background: var(--el-fill-color-light);
  color: var(--el-text-color-secondary);
}
.summary-status.is-doing {
  background: var(--el-color-primary-light-8);
  color: var(--el-color-primary-dark-2);
}
.summary-status.is-done {
  background: var(--el-color-success-light-8);
  color: var(--el-color-success-dark-2);
}
.summary-status.is-blocked {
  background: var(--el-color-danger-light-8);
  color: var(--el-color-danger-dark-2);
}

/* 小任务徽章（2026-12-17）：success 色系与「未保存」warning 区分，同尺寸不破摘要行 */
.summary-quick {
  flex-shrink: 0;
  font-size: 11px;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 8px;
  background: var(--el-color-success-light-8);
  color: var(--el-color-success-dark-2);
}

.summary-meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
  flex-shrink: 0;
}

.summary-time {
  font-size: 11px;
  color: var(--el-text-color-placeholder);
  white-space: nowrap;
  flex-shrink: 0;
}

/* ===== 批量删除模式（2026-12-24）：点击批量删除时抖动一次后静止 + 选中高亮 + 右上角勾选框 + 展开详情 ===== */

/* 批量模式一次性轻微抖动（0.32s 位移 ±1px）：只在点击「批量删除」进入批量模式时晃一下，播放结束后保持静止 */
.task-card.is-batch {
  animation: task-batch-shake 0.32s ease-in-out 1;
}

/* 批量模式 hover 用危险色提示删除语义 */
.task-card.is-batch:hover {
  border-color: var(--el-color-danger-light-5);
  box-shadow: 0 0 0 1px var(--el-color-danger-light-7);
}

/* 选中态：危险色边框 + 浅红底，与未选中一眼区分 */
.task-card.is-selected {
  border-color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
}

/* 减少动效偏好：关闭抖动（保持静止不晃） */
@media (prefers-reduced-motion: reduce) {
  .task-card.is-batch {
    animation: none;
  }
}

@keyframes task-batch-shake {
  0%,
  100% {
    transform: translateX(0);
  }
  25% {
    transform: translateX(-1px) rotate(-0.2deg);
  }
  75% {
    transform: translateX(1px) rotate(0.2deg);
  }
}

/* 摘要行给右上角勾选框留位，避免遮住最近活动时间 */
.task-card.is-batch .task-card-row {
  padding-right: 22px;
}

/* 右上角勾选框：绝对定位到卡片右上角，点击不冒泡（@click.stop） */
.batch-check {
  position: absolute;
  top: 4px;
  right: 8px;
  z-index: 1;
}

/* 展开详情区：任务描述 + 队长/队员/创建时间/自动交付 */
.task-card-detail {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 8px;
  border-top: 1px dashed var(--el-border-color-lighter);
}

.detail-desc {
  margin: 0 0 2px;
  font-size: 12px;
  line-height: 1.5;
  color: var(--el-text-color-regular);
  white-space: pre-wrap;
  word-break: break-word;
}

.detail-line {
  display: flex;
  gap: 8px;
  font-size: 12px;
  line-height: 1.5;
}

.detail-label {
  flex-shrink: 0;
  width: 56px;
  color: var(--el-text-color-placeholder);
}

.detail-value {
  color: var(--el-text-color-secondary);
  word-break: break-word;
}
</style>
