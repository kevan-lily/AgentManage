<!--
  TaskCard：单张任务卡（Task 10）
  - 结构：标题行内编辑、描述 textarea、队员槽位区（拖拽入队 + 队长转移 + 移出）、底部动作按钮
  - 拖拽：槽位区 @dragover.prevent 高亮 + @drop 读 dataTransfer('text/agent-name') 调 addMember，
    dataTransfer 类型与 AgentEditor dragstart 端一致（text/agent-name）
  - 队长：卡内显式「👑 队长」徽章标识当前队长，点击队员行转移队长（目标必须在 members 内）
  - 动作：保存（emit save，容器走 saveTaskboard）、导出任务单（buildTaskMd 产出，Blob 下载 +
    剪贴板复制双通道，无队长直接拦截）、删除（ElMessageBox 二次确认后 emit remove，remove RPC 非幂等）
  - directory 字段：目标项目（建卡可不填，发起会话属第二阶段），保存 input 仅在卡上已有值时透传
-->
<script>
// 纯函数区（非 setup 块导出，供校验脚本直接 import；行为与 UI 解耦）：
// addMember——拖拽入队；buildTaskMd——任务单 Markdown 产出（结构照设计文档 5.4）
import { matchRole } from '../../constants/agentRoles.js'
import { crownVisible } from './AvatarIcon.vue'

// 未设岗队员的通用职责文案（matchRole 未命中岗位时的兜底）
const GENERIC_DUTY = '按任务描述协助队长完成分配工作'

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

/** 时间显示格式化：无效或缺失返回「未知」（不依赖 dayjs，保持纯函数零依赖） */
function formatTime(ts) {
  if (!ts) return '未知'
  const d = new Date(ts)
  return Number.isNaN(d.getTime()) ? '未知' : d.toLocaleString('zh-CN', { hour12: false })
}

/**
 * 任务单 Markdown 产出纯函数（结构照设计文档 5.4 模板）。
 * card.agentDescriptions（可选，运行时注入、不落盘）：agent 名 → 岗位识别文本，供 matchRole 判定 duty；
 * 缺省时全部队员按未设岗通用文案输出。执行建议里每个队员固定一行职责，行数恒等于队员数。
 * @param {{ title?: string, description?: string, leader?: string, members?: string[], createdAt?: string|number, agentDescriptions?: Record<string, string> }} card 任务卡数据
 * @returns {string} 任务单 Markdown 全文
 */
export function buildTaskMd(card) {
  if (!card || typeof card !== 'object') throw new Error('任务卡数据无效')
  if (!card.leader) throw new Error('请先设置队长')
  const members = Array.isArray(card.members) ? card.members : []
  // 段落之间以空行分隔（对齐设计文档 5.4 任务单模板）：标题段 / 元信息段 / 任务描述段 / 执行建议段
  const lines = []
  lines.push(`# 任务单：${card.title || '未命名任务'}`)
  lines.push('')
  lines.push(`- 创建时间：${formatTime(card.createdAt)}`)
  // 队长行：最高管理员（crownVisible 命中）括号注明
  lines.push(`- 队长：${card.leader}${crownVisible(card.leader) ? '（最高管理员）' : ''}`)
  lines.push(`- 队员：${members.length ? members.join('、') : '（暂无）'}`)
  lines.push('')
  lines.push('## 任务描述')
  lines.push('')
  lines.push(card.description && card.description.trim() ? card.description.trim() : '（无）')
  lines.push('')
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
</script>

<script setup>
import { ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import AvatarIcon from './AvatarIcon.vue'
// matchRole 已在普通块 import（双 script 块共享同一模块作用域，setup 直接复用）

// props：card 任务卡数据；agentDescMap 为 agent 名 → description 映射（容器侧注入，岗位识别用）
const props = defineProps({
  card: { type: Object, required: true },
  agentDescMap: { type: Object, default: () => ({}) }
})

// 动作：save(input, card) 整卡保存（无 id 新建 / 有 id 更新，容器走 saveTaskboard）；remove(id, card) 删除
const emit = defineEmits(['save', 'remove'])

// 行内编辑草稿：外部卡对象刷新（保存/删除后容器重拉列表换新引用）时按需同步。
// 仅当本卡无未保存输入（草稿为空串，或草稿等于旧服务端值=用户没动过）才跟随新服务端值；
// 用户正在编辑（草稿非空且异于服务端值）则保留草稿——任何其他卡保存/删除触发重拉，
// 都不会把本卡未保存的行内编辑覆盖成服务端旧值
const draftTitle = ref(props.card.title || '')
const draftDesc = ref(props.card.description || '')
watch(() => props.card, (next, prev) => {
  if (draftTitle.value === '' || draftTitle.value === (prev?.title ?? '')) {
    draftTitle.value = next.title || ''
  }
  if (draftDesc.value === '' || draftDesc.value === (prev?.description ?? '')) {
    draftDesc.value = next.description || ''
  }
})

// 槽位区拖拽高亮态（dragover 置真、dragleave/drop 复位，虚线框样式跟随切换）
const dragover = ref(false)

// 队员岗位识别（展示用）：岗位名 + AvatarIcon 岗位配色 key
function roleNameOf(name) {
  return matchRole(props.agentDescMap[name] || '')?.name || ''
}
function roleKeyOf(name) {
  return matchRole(props.agentDescMap[name] || '')?.key || ''
}

// 组装保存 input（RPC 合同：无 id 新建 / 有 id 更新；directory 显式传入才覆盖——卡上有值才带键）
function buildInput(patch = {}) {
  const input = {
    ...(props.card.id ? { id: props.card.id } : {}),
    title: draftTitle.value.trim(),
    description: draftDesc.value,
    leader: props.card.leader || '',
    members: [...(props.card.members || [])],
    ...(props.card.directory ? { directory: props.card.directory } : {})
  }
  return Object.assign(input, patch)
}

// 保存前置校验：title 非空（保存、入队、转移队长、移出等所有触发持久化的动作统一过这道闸）
function ensureTitle() {
  if (!draftTitle.value.trim()) {
    ElMessage.warning('请输入任务标题')
    return false
  }
  return true
}

// 拖拽入队：drop 读 text/agent-name（与 AgentEditor dragstart 端类型一致），重复入队 toast 拦截
function onDrop(e) {
  dragover.value = false
  const name = e.dataTransfer.getData('text/agent-name')
  if (!name) return
  if (!ensureTitle()) return
  const res = addMember(props.card.members || [], name)
  if (res.error) {
    ElMessage.warning(res.error)
    return
  }
  // 首位入队者默认队长；已有队长则保持不变
  const leader = props.card.leader || name
  emit('save', buildInput({ members: res.members, leader }), props.card)
}

// 点击队员行转移队长：目标必须仍在 members 内（点击行即队员，防御性再校验一次）
function onPromote(name) {
  if (name === props.card.leader) return
  if (!props.card.members.includes(name)) return
  if (!ensureTitle()) return
  emit('save', buildInput({ leader: name }), props.card)
}

// 移出队员：队长被移出则顺位给剩余首位，队伍清空则队长置空
function onKick(name) {
  if (!ensureTitle()) return
  const next = (props.card.members || []).filter((m) => m !== name)
  const leader = props.card.leader === name ? (next[0] || '') : props.card.leader
  emit('save', buildInput({ members: next, leader }), props.card)
}

// 保存：title 非空校验通过后整卡 emit，由容器走 saveTaskboard 持久化
function onSave() {
  if (!ensureTitle()) return
  emit('save', buildInput(), props.card)
}

// 导出任务单：无队长直接报错拦截（不产文件）；有队长走 Blob 下载 + 剪贴板复制双通道
async function onExport() {
  if (!props.card.leader) {
    ElMessage.error('请先设置队长')
    return
  }
  // agentDescriptions 仅运行时注入 buildTaskMd（岗位识别），不进 save input、不落盘
  const md = buildTaskMd({ ...props.card, agentDescriptions: props.agentDescMap })
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = `任务单-${props.card.title || '未命名'}.md`
  a.click()
  // 延迟 1s 再释放 Blob URL：a.click() 后浏览器仍可能异步消费该 URL（大文档/弹窗拦截后恢复下载），
  // 同步 revoke 会使下载内容取不到；窗口期 1s 足够触发下载且内存占用可忽略
  setTimeout(() => URL.revokeObjectURL(url), 1000)
  try {
    await navigator.clipboard.writeText(md)
    ElMessage.success('任务单已下载并复制到剪贴板')
  } catch {
    // 剪贴板权限不可用（非 https 或用户拒绝）时下载通道不受影响
    ElMessage.success('任务单已下载（剪贴板不可用，内容以文件为准）')
  }
}

// 删除：二次确认后交给容器（有 id 走 removeTaskboard，无 id 本地占位卡直接丢弃）
function onRemove() {
  const label = props.card.title || '未命名任务'
  ElMessageBox.confirm(`确定删除任务卡「${label}」？删除后不可恢复。`, '删除任务卡', {
    confirmButtonText: '删除',
    cancelButtonText: '取消',
    type: 'warning'
  })
    .then(() => emit('remove', props.card.id, props.card))
    .catch(() => {})
}
</script>

<template>
  <div class="task-card">
    <!-- 标题：行内编辑 -->
    <el-input v-model="draftTitle" class="title-input" placeholder="任务标题" maxlength="60" />
    <!-- 描述：行内编辑 -->
    <el-input
      v-model="draftDesc"
      type="textarea"
      :rows="2"
      class="desc-input"
      placeholder="任务描述（要做什么、验收标准）"
    />

    <!-- 队员槽位区：拖拽接收区（dragover 高亮虚线框） -->
    <div
      class="member-slot"
      :class="{ 'is-dragover': dragover }"
      @dragover.prevent="dragover = true"
      @dragenter.prevent="dragover = true"
      @dragleave="dragover = false"
      @drop.prevent="onDrop"
    >
      <div v-if="!card.members || !card.members.length" class="slot-empty">拖左侧 agent 卡片到这里入队</div>
      <!-- 队员行：点击整行转移队长（目标仍在 members 内）；👑 队长徽章标识当前队长 -->
      <div
        v-for="name in card.members"
        :key="name"
        class="member-row"
        :class="{ 'is-leader': name === card.leader }"
        title="点击将该队员设为队长"
        @click="onPromote(name)"
      >
        <AvatarIcon :role-key="roleKeyOf(name)" :agent-name="name" :size="28" />
        <span class="member-name">{{ name }}</span>
        <el-tag v-if="roleNameOf(name)" size="small" effect="plain">{{ roleNameOf(name) }}</el-tag>
        <span v-if="name === card.leader" class="leader-badge">👑 队长</span>
        <!-- 移出：stop 防误触整行的队长转移 -->
        <el-button class="member-remove" text size="small" type="danger" @click.stop="onKick(name)">移出</el-button>
      </div>
    </div>

    <!-- 底部动作：保存 / 导出任务单 / 删除（发起会话属第二阶段，暂不渲染按钮） -->
    <div class="card-actions">
      <el-button type="primary" size="small" @click="onSave">保存</el-button>
      <el-button size="small" @click="onExport">导出任务单</el-button>
      <el-button class="remove-btn" text type="danger" size="small" @click="onRemove">删除</el-button>
    </div>
  </div>
</template>

<style scoped>
/* 单卡容器：竖排紧凑布局，卡片样式与工位卡墙同风格（浅边框圆角） */
.task-card {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 10px;
}

.title-input :deep(.el-input__inner) {
  font-weight: 600;
}

/* 槽位区：默认浅底，dragover 时虚线框 + 变色提示可放置 */
.member-slot {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-height: 64px;
  padding: 8px;
  border: 1.5px dashed var(--el-border-color);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
  transition: border-color 0.15s, background-color 0.15s;
}

.member-slot.is-dragover {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.slot-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

/* 队员行：整行可点（转移队长），队长行淡金底强调 */
.member-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border-radius: 6px;
  cursor: pointer;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
}

.member-row:hover {
  border-color: var(--el-color-primary-light-5);
}

.member-row.is-leader {
  background: var(--el-color-warning-light-9);
  border-color: var(--el-color-warning-light-5);
}

.member-name {
  font-size: 13px;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 队长徽章：卡内显式标识当前队长 */
.leader-badge {
  font-size: 12px;
  line-height: 20px;
  padding: 0 8px;
  border-radius: 10px;
  color: var(--el-color-warning);
  background: var(--el-bg-color);
  white-space: nowrap;
}

/* 移出按钮靠右，hover 才显现避免界面拥挤 */
.member-remove {
  margin-left: auto;
  opacity: 0;
  transition: opacity 0.15s;
}

.member-row:hover .member-remove {
  opacity: 1;
}

/* 底部动作行：按钮靠左排布，删除靠右 */
.card-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}

.card-actions .remove-btn {
  margin-left: auto;
}
</style>
