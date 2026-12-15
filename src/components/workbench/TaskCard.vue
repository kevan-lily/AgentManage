<!--
  TaskCard：单张任务卡（Task 10 + Task 11 真执行）
  - 结构：标题行内编辑、描述 textarea、队员槽位区（拖拽入队 + 队长转移 + 移出）、底部动作按钮
  - 拖拽：槽位区 @dragover.prevent 高亮 + @drop 读 dataTransfer('text/agent-name') 调 addMember，
    dataTransfer 类型与 AgentEditor dragstart 端一致（text/agent-name）
  - 队长：卡内显式「👑 队长」徽章标识当前队长，点击队员行转移队长（目标必须在 members 内）
  - 动作：保存（emit save，容器走 saveTaskboard）、导出任务单（buildTaskMd 产出，Blob 下载 +
    剪贴板复制双通道，无队长直接拦截）、删除（ElMessageBox 二次确认后 emit remove，remove RPC 非幂等）
  - 发起会话（Task 11 真执行 + Task 4 面板重做，spike 已实测 @opencode/client 2.3.2 接口通过）：点按钮弹面板选
    目标项目（复用 store 内置项目 + 最近记忆清单，卡上 directory 已填则默认选中；选定后 git.branches 只读
    展示当前分支与分支清单，非 git 仓库 / git 不可用降级灰字不阻塞发起）与队长（默认当前 leader，下拉项带头像
    与岗位 tag）+ 队员阵容只读区 + 任务单预览折叠（实时反映草稿组装产出）→ prompt = 调度指令 + buildTaskMd
    任务单 → client.session.create（location.directory）→ client.session.prompt（agents 带队长名附件）→
    成功 toast + 会话记录落卡（sessions = 既有列表 + 新一条，leaderName 记发起时选定队长）+ 打开会话抽屉；
    失败 toast 含原因；发起中按钮 loading 防重复点击
  - 会话记录行（Task 5）：card.sessions 非空在描述下方渲染（标题 + 相对时间 + 目录小字 + 队长），
    点击整行或发起成功打开 SessionConversationDrawer 真抽屉（内部自拉消息流、续聊、刷新，leaderName
    经 agentNameOf 映射为 agent 名后传入）
  - directory 字段：目标项目（建卡可不填，发起会话时在面板选定）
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
import { computed, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import AvatarIcon from './AvatarIcon.vue'
import SessionConversationDrawer from './SessionConversationDrawer.vue'
import { getOpencodeClient, getAmuiRpc } from '../../api/client.js'
import { useOpenCodeStore } from '../../stores/opencode.js'
// matchRole 已在普通块 import（双 script 块共享同一模块作用域，setup 直接复用）

// props：card 任务卡数据；agentDescMap 为 agent 名 → description 映射（容器侧注入，岗位识别用）；
// agents 为工位 agent 清单（TaskBoard 透传 mergeAgentView 行），用于 agent id → name 映射（发消息附件用）
const props = defineProps({
  card: { type: Object, required: true },
  agentDescMap: { type: Object, default: () => ({}) },
  agents: { type: Array, default: () => [] }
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

// ===== 发起会话（Task 11 真执行 + Task 4 面板重做，接口已经 spike 实测：@opencode/client 2.3.2
// client.session.create({ title, location: { directory } }) → Session.Info
// client.session.prompt({ sessionID, text, agents: [{ name }] }) → { id, sessionID, ... }）=====

const store = useOpenCodeStore()

// 发起中状态：置真期间按钮 loading 禁点，完成（成功或失败）后复位——防重复点击
const launching = ref(false)

// 项目/队长选择面板：打开时拉项目清单，卡上 directory 已填则默认选中
const dialogVisible = ref(false)
const selectedDirectory = ref('')
const selectedLeader = ref('')
const projectsLoading = ref(false)

// 项目下拉选项：内置项目（GET /api/project 的 canonical）+ 最近记忆目录合并去重
// （照 ProjectList.vue 的合并口径：内置在前、记忆补后）
const projectOptions = ref([])

// 分支信息（Task 4）：目标项目选定后经 git.branches RPC 只读拉取。
// 失败（非 git 仓库 / git 不可用）置 branchesFailed 展示灰字降级文案，不阻塞发起
const branchesLoading = ref(false)
const branchInfo = ref(null) // { directory, current, branches }；current 为空串即 detached HEAD
const branchesFailed = ref(false)

// 分支加载请求序号：快速切换项目 A→B 时丢弃 A 的慢响应（stale-response 防护），
// 防止旧请求晚到覆盖 B 的分支显示
let branchReqSeq = 0

// 拉分支：RPC 失败不抛出，静默降级（面板其余功能照常可用），console.warn 留痕便于排查
async function loadBranches(directory) {
  const seq = ++branchReqSeq
  branchesLoading.value = true
  branchesFailed.value = false
  try {
    const rpc = await getAmuiRpc()
    const info = await rpc.gitBranches(directory)
    if (seq !== branchReqSeq) return // 响应回来时已有更新的请求在途，丢弃本次结果
    branchInfo.value = info
  } catch (e) {
    if (seq !== branchReqSeq) return
    branchInfo.value = null
    branchesFailed.value = true
    console.warn('[TaskCard] gitBranches 读取失败，已降级不阻塞发起:', e?.message || e)
  } finally {
    if (seq === branchReqSeq) branchesLoading.value = false // stale 响应不复位新请求的 loading
  }
}

// 选定项目变化 → 重新拉分支；清空选择则复位分支状态
watch(selectedDirectory, (dir) => {
  if (dir) loadBranches(dir)
  else {
    branchInfo.value = null
    branchesFailed.value = false
  }
})

function directoryName(directory) {
  const normalized = String(directory).replace(/\\/g, '/').replace(/\/+$/, '')
  const segments = normalized.split('/').filter(Boolean)
  return segments.length > 0 ? segments[segments.length - 1] : normalized || directory
}

// 打开面板：无队长直接拦截（与导出任务单同款前置校验）；有队长则装载选项并给默认值。
// selectedDirectory 先清空再赋目标值：重开面板且目录未变时也能触发 watch 重新拉分支
async function onLaunchSession() {
  if (!props.card.leader) {
    ElMessage.error('请先设置队长')
    return
  }
  selectedLeader.value = props.card.leader
  selectedDirectory.value = ''
  branchInfo.value = null
  branchesFailed.value = false
  selectedDirectory.value = props.card.directory || ''
  dialogVisible.value = true
  // 项目清单：store 未加载过则拉一次；失败降级为已加载数据 + 最近记忆（面板仍可用）
  if (projectsLoading.value) return
  projectsLoading.value = true
  try {
    if (!store.projectsLoaded) await store.loadProjects()
  } catch (e) {
    console.warn('项目清单加载失败（降级为最近记忆目录）：', e.message)
  } finally {
    projectsLoading.value = false
  }
  const builtin = (store.projects || [])
    .filter((p) => p.canonical)
    .map((p) => ({ directory: p.canonical, name: directoryName(p.canonical) }))
  const seen = new Set(builtin.map((o) => o.directory))
  const remembered = (store.rememberedProjects || [])
    .filter((e) => e.directory && !seen.has(e.directory))
    .map((e) => ({ directory: e.directory, name: directoryName(e.directory) }))
  projectOptions.value = [...builtin, ...remembered]
}

// 队长下拉选项：当前队长 ∪ 全体队员（队长必须在队伍语义内，默认当前 leader）
const leaderOptions = computed(() => {
  const names = [props.card.leader, ...(props.card.members || [])].filter(Boolean)
  return [...new Set(names)]
})

// agent id → name 映射：任务卡存的是工位 agent id（mergeAgentView 的 id），
// 发消息附件 agents 用 name；文件 agent 的 id 为文件名，name 优先运行时值，清单里找不到时用 id 兜底
function agentNameOf(id) {
  const row = props.agents.find((a) => a.id === id)
  return row?.name || id
}

// prompt 全文（调度指令一句 + 任务单主体）：面板「任务单预览」折叠块与发起提交共用同一份产出，
// 实时反映行内草稿（title/description 合并未保存编辑、队长取面板选定值）；agentDescriptions
// 仅运行时注入 buildTaskMd（岗位识别），不进 save input、不落盘；
// 未选队长（理论上不会，打开面板已前置校验）返回空串防 buildTaskMd 抛错
const promptText = computed(() => {
  if (!selectedLeader.value) return ''
  const md = buildTaskMd({
    ...props.card,
    title: draftTitle.value.trim(),
    description: draftDesc.value,
    leader: selectedLeader.value,
    agentDescriptions: props.agentDescMap
  })
  return `请按下方任务单执行，队长负责拆解调度，队员按各自岗位职责承接子任务。\n\n${md}`
})

// 会话抽屉（Task 5 真组件）：发起成功后置 conversationSession 并打开；会话行点击同样走 openConversation
const conversationSession = ref(null)
const conversationVisible = ref(false)

// 打开会话抽屉：置 conversationSession（抽屉按其 sessionID 拉消息流）并置 v-model 开
function openConversation(record) {
  conversationSession.value = record
  conversationVisible.value = true
}

// 续聊活跃回传（SessionConversationDrawer emit 'session-activity'）：抽屉发送成功且消息流重拉成功后，
// 把最新一条消息的服务端时间同步到对应会话记录的 lastMessageAt（设计要求：发送成功后 lastMessageAt
// 刷新到任务卡）。找不到对应记录（sessionID 不匹配）或时间非数值则静默忽略
function onSessionActivity(payload) {
  const record = (props.card.sessions || []).find((s) => s.sessionID === payload?.sessionID)
  if (!record || typeof payload.lastMessageAt !== 'number') return
  // 本地即时生效：record 与 store.taskCards 同源（容器以 store 响应式对象传 props），直改字段即可
  // 触发会话行 relativeTime 重渲染；持久化走下方 emit('save')
  record.lastMessageAt = payload.lastMessageAt
  // sessions 是「显式传入才覆盖」语义：emit save 必须带合并完整列表（同 onConfirmLaunch 落卡），
  // 只传单条会清掉其余记录
  emit('save', buildInput({ sessions: [...(props.card.sessions || [])] }), props.card)
}

// 相对时间（会话行展示，照 ProjectStats 口径）：刚刚 / N 分钟前 / N 小时前 / N 天前 / N 个月前 / N 年前
function relativeTime(ms) {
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

// 确认发起：组 prompt（promptText computed）→ 创建会话（directory 为目标项目）→ 发消息
// （agents 带队长名）→ 成功 toast + 会话记录落卡（sessions 合并既有全量列表，leaderName 记发起时
// 选定队长）+ 打开会话抽屉；失败 toast 含原因；launching 防重复：入口直接 return，finally 复位
async function onConfirmLaunch() {
  if (launching.value) return
  if (!selectedDirectory.value) {
    ElMessage.warning('请选择目标项目')
    return
  }
  if (!selectedLeader.value) {
    ElMessage.warning('请选择队长')
    return
  }
  // 标题非空闸：空标题卡发起时 session.create/prompt 都会成功（会话标题有兜底），但落卡
  // emit('save') 会被插件「任务卡标题不能为空」拒绝——出现假成功 + 会话记录丢失。
  // 与保存/入队/转移队长/移出等所有触发持久化的动作统一过这道闸
  if (!ensureTitle()) return
  launching.value = true
  try {
    const client = await getOpencodeClient()
    // 会话标题（任务卡记录与会话保持一致）：行内草稿优先，未保存的编辑也能带上
    const title = `任务：${draftTitle.value.trim() || props.card.title || '未命名任务'}`
    // 创建会话：directory 指定目标项目（spike 实测返回 { id, title, location, ... }）
    const created = await client.session.create({
      title,
      location: { directory: selectedDirectory.value }
    })
    if (!created?.id) throw new Error('会话创建返回缺少 id')
    // 发消息：异步流式，请求被接受（拿到返回）即视为发起成功，不等 agent 跑完、不中断执行
    await client.session.prompt({
      sessionID: created.id,
      text: promptText.value,
      agents: [{ name: agentNameOf(selectedLeader.value) }]
    })
    // 落卡会话记录：sessions = 既有列表全量 + 新一条（save 对 sessions 是「显式传入才覆盖」语义，
    // 只传新一条会清掉既有记录）；leaderName 记发起面板选定的队长，后续续聊走这个人
    const record = {
      sessionID: created.id,
      title,
      directory: selectedDirectory.value,
      leaderName: selectedLeader.value,
      createdAt: Date.now(),
      lastMessageAt: Date.now()
    }
    const sessions = [...(props.card.sessions || []), record]
    // toast 只说「会话已发起」：emit('save') 是 fire-and-forget，登记结果要等 RPC 链路返回才知道，
    // 成败由 save 链路自己的 toast 反映，这里不得超前承诺「已登记到任务卡」
    ElMessage.success('会话已发起')
    dialogVisible.value = false
    openConversation(record)
    emit('save', buildInput({ sessions }), props.card)
  } catch (e) {
    ElMessage.error('发起会话失败: ' + (e.message || e))
  } finally {
    launching.value = false
  }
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

    <!-- 会话记录行（Task 5）：card.sessions 非空渲染，标题 + 相对时间 + 目录小字，点击整行开抽屉 -->
    <div v-if="card.sessions && card.sessions.length" class="session-lines">
      <div
        v-for="(s, si) in card.sessions"
        :key="s.sessionID || `empty-${si}`"
        class="session-line"
        title="点击查看会话记录"
        @click="openConversation(s)"
      >
        <div class="session-line-main">
          <span class="session-line-title">{{ s.title || '（无标题会话）' }}</span>
          <span class="session-line-meta">{{ relativeTime(s.lastMessageAt || s.createdAt) }} · {{ directoryName(s.directory) }}</span>
        </div>
        <span class="session-line-leader">队长：{{ agentNameOf(s.leaderName) }}</span>
      </div>
    </div>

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

    <!-- 底部动作：保存 / 导出任务单 / 发起会话 / 删除 -->
    <div class="card-actions">
      <el-button type="primary" size="small" @click="onSave">保存</el-button>
      <el-button size="small" @click="onExport">导出任务单</el-button>
      <el-button type="success" size="small" :loading="launching" @click="onLaunchSession">发起会话</el-button>
      <el-button class="remove-btn" text type="danger" size="small" @click="onRemove">删除</el-button>
    </div>

    <!-- 发起会话面板：选目标项目（选定后只读展示分支）+ 选队长（默认当前 leader，带头像岗位）
         + 队员阵容只读区 + 任务单预览折叠（实时反映草稿） -->
    <el-dialog
      v-model="dialogVisible"
      title="发起 OpenCode 会话"
      width="560px"
      :close-on-click-modal="!launching"
    >
      <div class="launch-form">
        <div class="launch-field">
          <span class="launch-label">目标项目</span>
          <el-select
            v-model="selectedDirectory"
            class="launch-select"
            placeholder="选择要执行任务的项目"
            filterable
            :loading="projectsLoading"
            :disabled="launching"
          >
            <el-option
              v-for="opt in projectOptions"
              :key="opt.directory"
              :label="opt.name"
              :value="opt.directory"
            />
          </el-select>
          <div v-if="!projectOptions.length && !projectsLoading" class="launch-hint">
            暂无项目记录，可先在「项目管理」页记住项目
          </div>
        </div>

        <!-- 分支信息区：选定项目后只读展示；读取失败降级灰字（非 git 仓库 / git 不可用），不阻塞发起 -->
        <div class="launch-field">
          <span class="launch-label">分支信息</span>
          <div v-if="branchesLoading" class="launch-hint">分支读取中…</div>
          <template v-else-if="branchInfo">
            <div class="branch-current">
              <span class="branch-current-label">当前分支</span>
              <el-tag size="small">{{ branchInfo.current || '（detached HEAD）' }}</el-tag>
            </div>
            <div class="branch-chips">
              <el-tag
                v-for="b in branchInfo.branches"
                :key="b"
                size="small"
                effect="plain"
                :type="b === branchInfo.current ? 'primary' : 'info'"
              >{{ b }}</el-tag>
            </div>
          </template>
          <div v-else-if="branchesFailed" class="launch-hint">分支信息不可用（非 git 仓库或 git 不可用）</div>
          <div v-else class="launch-hint">选定项目后自动读取分支</div>
        </div>

        <div class="launch-field">
          <span class="launch-label">队长</span>
          <el-select v-model="selectedLeader" class="launch-select" :disabled="launching">
            <!-- 下拉项：头像（岗位配色）+ 名字 + 岗位 tag，写法对齐卡上 member-row -->
            <el-option v-for="name in leaderOptions" :key="name" :label="name" :value="name">
              <div class="leader-option">
                <AvatarIcon :role-key="roleKeyOf(name)" :agent-name="name" :size="24" />
                <span class="leader-option-name">{{ name }}</span>
                <el-tag v-if="roleNameOf(name)" size="small" effect="plain">{{ roleNameOf(name) }}</el-tag>
              </div>
            </el-option>
          </el-select>
          <div class="launch-hint">队长负责拆解调度，队员按岗位承接；prompt 为任务单全文</div>
        </div>

        <!-- 队员阵容：只读展示（增减队员在卡上槽位区操作），队长随面板选定值高亮 -->
        <div class="launch-field">
          <span class="launch-label">队员阵容</span>
          <div v-if="card.members && card.members.length" class="crew-chips">
            <div v-for="name in card.members" :key="name" class="crew-chip">
              <AvatarIcon :role-key="roleKeyOf(name)" :agent-name="name" :size="22" />
              <span class="crew-chip-name">{{ name }}</span>
              <el-tag v-if="roleNameOf(name)" size="small" effect="plain">{{ roleNameOf(name) }}</el-tag>
              <span v-if="name === selectedLeader" class="leader-badge">👑 队长</span>
            </div>
          </div>
          <div v-else class="launch-hint">暂无队员</div>
        </div>

        <!-- 任务单预览：折叠块，内容为 promptText 组装产出（与发起提交同一份），实时反映草稿 -->
        <el-collapse class="task-preview">
          <el-collapse-item title="任务单预览（prompt 全文）" name="preview">
            <pre class="task-preview-body">{{ promptText }}</pre>
          </el-collapse-item>
        </el-collapse>
      </div>
      <template #footer>
        <el-button :disabled="launching" @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="launching" @click="onConfirmLaunch">发起</el-button>
      </template>
    </el-dialog>

    <!-- 会话抽屉（Task 5 真组件）：发起成功或点击会话行打开，内部自拉消息流、支持续聊与刷新；
         leaderName 走 agentNameOf 映射为 agent 名（落卡存的是工位 agent id）；
         session-activity：续聊发送成功且重拉成功后回传最新消息时间，同步刷新任务卡 lastMessageAt -->
    <SessionConversationDrawer
      v-if="conversationSession"
      v-model="conversationVisible"
      :session-id="conversationSession.sessionID"
      :session-title="conversationSession.title"
      :directory="conversationSession.directory"
      :leader-name="agentNameOf(conversationSession.leaderName)"
      :session-time="conversationSession.createdAt"
      @session-activity="onSessionActivity"
    />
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

/* 发起会话面板：竖排两字段，标签上、控件下（宽度撑满弹窗内宽） */
.launch-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.launch-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.launch-label {
  font-size: 13px;
  color: var(--el-text-color-regular);
}

.launch-select {
  width: 100%;
}

.launch-hint {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
  line-height: 1.4;
}

/* 分支信息区：当前分支行 + 分支 chips；chips 超出限高滚动（分支多的仓库不撑爆面板） */
.branch-current {
  display: flex;
  align-items: center;
  gap: 8px;
}

.branch-current-label {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}

.branch-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  max-height: 96px;
  overflow-y: auto;
  padding: 2px;
}

/* 队长下拉项：头像 + 名字 + 岗位 tag 横排（对齐卡上 member-row 的排布习惯） */
.leader-option {
  display: flex;
  align-items: center;
  gap: 8px;
}

.leader-option-name {
  font-size: 13px;
  color: var(--el-text-color-primary);
}

/* 队员阵容只读 chips：不可点（增减队员在卡上槽位区操作），队长随面板选定值高亮 */
.crew-chips {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.crew-chip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 4px 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}

.crew-chip-name {
  font-size: 13px;
  color: var(--el-text-color-primary);
}

/* 任务单预览折叠块：内容区等宽字体 + 限高滚动（任务单长了不撑爆面板） */
.task-preview-body {
  margin: 0;
  max-height: 220px;
  overflow-y: auto;
  padding: 8px;
  font-size: 12px;
  font-family: var(--el-font-family, monospace);
  line-height: 1.6;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--el-text-color-regular);
  background: var(--el-fill-color-lighter);
  border-radius: 6px;
}

/* 会话记录行（Task 5）：sessions 非空渲染，默认低调、hover 高亮提示可点击 */
.session-lines {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.session-line {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
  cursor: pointer;
  transition: border-color 0.15s, background 0.15s;
}
.session-line:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}
.session-line-main {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}
.session-line-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.session-line-meta {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.session-line-leader {
  flex-shrink: 0;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
</style>
