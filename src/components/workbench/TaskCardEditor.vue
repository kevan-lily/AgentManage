<!--
  TaskCardEditor：任务卡编辑抽屉的内容组件（2026-12-16 第三轮返工：任务卡改摘要展示 + 抽屉编辑），
  由 TaskBoard 挂单一 el-drawer 实例、以 editingCard 数据驱动（不在每张摘要卡上挂抽屉）。
  - 内容 = 原任务卡完整编辑体整体迁入（标题/描述/队员管理/附件/保存导出删除/发起会话面板/
    会话记录区），字段绑定与数据流不变：保存/删除仍 emit 给 TaskBoard 中转（onSaveCard/onRemoveCard 契约不变）
  - 新建场景：TaskBoard 传无 id 空卡对象（引用稳定），保存成功后新卡出现在列表顶部（createdAt 倒序）
  - drop 入队不在此处：摘要卡（TaskCard）整卡是 drop 目标，入队后 store 重拉、props.card 换新引用，
    本组件 watch 按草稿规则同步（draftMembers/draftLeader 与 title/desc/attachments 同口径草稿规则）
  - 队员管理含候选网格（2026-12-17 添加队员）：队员区下方平铺工位 agent 候选卡，勾选集=队员全集。
    2026-12-17 用户反馈推翻设计文档「变更即保存」旧语义：抽屉内选人/移出/转队长只改草稿
    （draftMembers/draftLeader），点「保存」按钮统一落盘——用户可以连续勾选多个队员再一次性保存。
    保留即时保存的链路：摘要卡拖拽入队（TaskCard emit save）、已落盘卡删附件同步（onRemoveAttachment）
  - 发起会话面板：队长只读展示首席技术官（2026-12-17 会话入口锁首席技术官，leaderOptions/selectedLeader 已删）；
    onLaunchSession 不再拦截「请先设置队长」；promptText 的 taskMd leader、session.create 的 agent、
    落卡会话记录 leaderName 恒取 LAUNCH_LEADER='lizhengkai_skill'；任务卡草稿队长/队员/保存/导出/转移队长逻辑不变
  - SessionConversationDrawer 经 attrs 透传 append-to-body（组件本体不改）：编辑抽屉内嵌套会话抽屉
    需要挂 body 才有正确层级；发起面板与大编辑 el-dialog 同样 append-to-body
  - 纯函数（addMember/toggleMember/buildTaskMd/formatSize/relativeTime）仍在 TaskCard.vue 非 setup 块导出，
    本组件按需 import（校验脚本从 TaskCard 提取纯函数块直接测行为，锚点不变）
-->
<script setup>
import { computed, nextTick, ref, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { marked } from 'marked'
import RoleAvatar from './RoleAvatar.vue'
import SessionConversationDrawer from './SessionConversationDrawer.vue'
import { getOpencodeClient, getAmuiRpc } from '../../api/client.js'
import { base64ToUint8Array, uint8ArrayToBase64 } from '../../utils/base64.js'
import { useOpenCodeStore } from '../../stores/opencode.js'
// 岗位识别与纯函数：本组件是单 setup 块（无普通块共享作用域），从既有模块显式 import
import { matchRole } from '../../constants/agentRoles.js'
import { buildTaskMd, formatSize, toggleMember } from './TaskCard.vue'

// props：card 任务卡数据；agentDescMap 为 agent 名 → description 映射（容器侧注入，岗位识别用）；
// agents 为工位 agent 清单（TaskBoard 透传 mergeAgentView 行），用于 agent id → 展示名映射
// （摘要行与抽屉头部显示；执行者一律用 id 传给 session.create / switchAgent）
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
// 附件草稿：与描述同口径——选中文件即上传落盘，但只有点保存才写进卡片；删除同样是先改草稿
const draftAttachments = ref([...(props.card.attachments || [])])
// 队员/队长草稿（2026-12-17 用户反馈推翻「变更即保存」）：抽屉内选人/移出/转队长只改这两份草稿，
// 点「保存」按钮统一落盘——用户可以连续勾选多个队员再一次性保存；口径与 title/desc/attachments 一致
const draftMembers = ref([...(props.card.members || [])])
const draftLeader = ref(props.card.leader || '')
// 小任务执行勾选草稿（2026-12-17）：严格布尔初始化（脏值容错），与 title/desc 同口径——用户没动过才跟随服务端值
const draftQuickTrack = ref(props.card.quickTrack === true)
// 自动交付勾选草稿（2026-12-23 方案 B）：严格布尔初始化，草稿语义同 quickTrack
const draftAutoDeliver = ref(props.card.autoDeliver === true)


// 附件列表比对键（id 序列）：用于判断草稿是否还等于「旧服务端值」，判定规则与 description 一致
function attachmentsKey(list) {
  return (Array.isArray(list) ? list : []).map((a) => `${a?.id ?? ''}:${a?.name ?? ''}:${a?.size ?? ''}`).join('|')
}

// 队员列表比对键（id 序列）：队员草稿 watch 同步用，口径同 attachmentsKey（序列化后比较）
function membersKey(list) {
  return (Array.isArray(list) ? list : []).join('|')
}

watch(() => props.card, (next, prev) => {
  if (draftTitle.value === '' || draftTitle.value === (prev?.title ?? '')) {
    draftTitle.value = next.title || ''
  }
  if (draftDesc.value === '' || draftDesc.value === (prev?.description ?? '')) {
    draftDesc.value = next.description || ''
  }
  // 附件同步规则同描述：草稿为空或仍等于旧服务端列表才跟随新值，用户已增删过的草稿保留
  const prevKey = attachmentsKey(prev?.attachments)
  if (draftAttachments.value.length === 0 || attachmentsKey(draftAttachments.value) === prevKey) {
    draftAttachments.value = [...(next.attachments || [])]
  }
  // 队员同步规则同附件（序列化 key 比较）：草稿为空或仍等于旧服务端列表才跟随新值，用户已增删过的草稿保留
  const prevMembersKey = membersKey(prev?.members)
  if (draftMembers.value.length === 0 || membersKey(draftMembers.value) === prevMembersKey) {
    draftMembers.value = [...(next.members || [])]
  }
  // 队长同步规则同标题（单值直接比较）：草稿等于旧服务端值（用户没动过）才跟随新值，动过则保留
  if (draftLeader.value === '' || draftLeader.value === (prev?.leader ?? '')) {
    draftLeader.value = next.leader || ''
  }
  // 小任务勾选同步规则同队长（单值布尔比较）：用户没动过才跟随新值，动过则保留
  if (draftQuickTrack.value === (prev?.quickTrack === true)) {
    draftQuickTrack.value = next.quickTrack === true
  }
  // 自动交付勾选同步规则同小任务：仅用户没动过草稿时跟随服务端新值（2026-12-23 方案 B）
  if (draftAutoDeliver.value === (prev?.autoDeliver === true)) {
    draftAutoDeliver.value = next.autoDeliver === true
  }
})

// ===== 描述区：Markdown 预览 / 编辑双态（预览默认） =====

// 描述区展示态：preview 预览（默认）/ edit 编辑
const descMode = ref('preview')

// Markdown 渲染：与 DocumentTree.vue / DailyNotes.vue 同一口径（breaks 让单换行成行、gfm 支持表格
// 与任务列表）；数据只来自本地任务卡，按项目惯例不做额外 HTML 净化
function renderMarkdown(text) {
  if (!text || !text.trim()) return ''
  marked.setOptions({ breaks: true, gfm: true })
  return marked(text)
}

// 卡内预览 HTML / 大编辑弹窗右侧预览 HTML（同一渲染口径，两处各自跟随自己的草稿）
const descHtml = computed(() => renderMarkdown(draftDesc.value))

// 描述编辑框 DOM 引用（el-input 的 textarea 元素）：工具栏要在光标处插入语法
const descInputRef = ref(null)
// 大编辑弹窗：草稿独立 ref，打开时从 draftDesc 拷贝，取消丢弃、确定回写
const bigEditVisible = ref(false)
const bigDraft = ref('')
const bigTextareaRef = ref(null)
const bigPreviewHtml = computed(() => renderMarkdown(bigDraft.value))

// 取 el-input（type=textarea）内部的原生 textarea：优先组件暴露的 textarea 引用，取不到再进 DOM 找
function textareaOf(inputRef) {
  const inst = inputRef?.value
  if (!inst) return null
  return inst.textarea || inst.$el?.querySelector?.('textarea') || null
}

// markdown 工具栏：before + 选中文本（无选中用占位文本）+ after；caretBack 表示插入后光标从末尾回退几位
const DESC_TOOLS = [
  { key: 'h2', label: '标题', before: '## ', after: '', placeholder: '标题', caretBack: 0 },
  { key: 'bold', label: '加粗', before: '**', after: '**', placeholder: '加粗文本', caretBack: 2 },
  { key: 'italic', label: '斜体', before: '_', after: '_', placeholder: '斜体文本', caretBack: 1 },
  { key: 'code', label: '行内代码', before: '`', after: '`', placeholder: '代码', caretBack: 1 },
  { key: 'codeblock', label: '代码块', before: '```\n', after: '\n```', placeholder: '代码块', caretBack: 4 },
  { key: 'ul', label: '无序列表', before: '- ', after: '', placeholder: '列表项', caretBack: 0 },
  { key: 'ol', label: '有序列表', before: '1. ', after: '', placeholder: '列表项', caretBack: 0 },
  { key: 'link', label: '链接', before: '[', after: '](url)', placeholder: '文本', caretBack: 4 }
]

// 工具栏点按：按记录的光标选区插入语法，插入后把焦点与光标放回占位文本之后
function insertSyntax(tool) {
  const el = textareaOf(descInputRef)
  const text = draftDesc.value || ''
  const start = el && typeof el.selectionStart === 'number' ? el.selectionStart : text.length
  const end = el && typeof el.selectionEnd === 'number' ? el.selectionEnd : start
  const selected = text.slice(start, end) || tool.placeholder
  const inserted = `${tool.before}${selected}${tool.after}`
  draftDesc.value = text.slice(0, start) + inserted + text.slice(end)
  const caret = start + inserted.length - tool.caretBack
  nextTick(() => {
    const target = textareaOf(descInputRef)
    if (!target) return
    target.focus()
    target.setSelectionRange(caret, caret)
  })
}

// 打开大编辑：弹窗草稿从卡内草稿拷贝（取消不影响卡内草稿）
function openBigEdit() {
  bigDraft.value = draftDesc.value
  bigEditVisible.value = true
}

// 大编辑确定：回写卡内草稿并切回编辑态（用户还要点「完成」或保存才落卡）
function confirmBigEdit() {
  draftDesc.value = bigDraft.value
  descMode.value = 'edit'
  bigEditVisible.value = false
}

// ===== 附件：上传 / 下载 / 删除 =====

// 单附件上限 5 MiB（设计文档 C5）：前端先拦，减少无效传输
const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024

// 隐藏文件选择框与上传中状态（上传中按钮 loading，禁止重复选文件）
const fileInputRef = ref(null)
const uploading = ref(false)

// 「上传附件」按钮：点按钮触发隐藏 input
function pickFiles() {
  fileInputRef.value?.click?.()
}

// 选文件后串行上传：前端先拦 5MiB → 读字节 → base64 → taskboardAttachmentSave → 追加进草稿。
// 串行（for + await）而非 Promise.all：并发写同一目录树容易互相打断，且失败提示顺序会乱
async function onFilesPicked(event) {
  const input = event?.target
  const files = [...(input?.files || [])]
  // 清空选择值：同一文件删掉后再次选中也能触发 change
  if (input) input.value = ''
  if (!files.length) return
  uploading.value = true
  try {
    const rpc = await getAmuiRpc()
    for (const file of files) {
      if (file.size > MAX_ATTACHMENT_BYTES) {
        ElMessage.warning(`附件超过 5MB 上限：${file.name}`)
        continue
      }
      try {
        const bytes = new Uint8Array(await file.arrayBuffer())
        const res = await rpc.taskboardAttachmentSave({
          name: file.name,
          mime: file.type || 'application/octet-stream',
          dataBase64: uint8ArrayToBase64(bytes)
        })
        const att = res?.attachment
        if (!att || !att.id) throw new Error('上传返回缺少附件 id')
        draftAttachments.value = [...draftAttachments.value, att]
        ElMessage.success(`已上传：${att.name || file.name}`)
      } catch (e) {
        // 单个文件失败不影响其余文件继续上传
        ElMessage.error(`附件上传失败：${file.name}（${e?.message || e}）`)
      }
    }
  } catch (e) {
    // 拿不到 RPC 门面（连接异常）时整体失败
    ElMessage.error('附件上传失败：' + (e?.message || e))
  } finally {
    uploading.value = false
  }
}

// 下载：读回 base64 → 字节 → Blob → 临时 a[download] 触发保存
async function onDownloadAttachment(att) {
  try {
    const rpc = await getAmuiRpc()
    const res = await rpc.taskboardAttachmentGet(att.id)
    const data = res?.attachment?.dataBase64 || ''
    if (!data) throw new Error('附件内容为空')
    const blob = new Blob([base64ToUint8Array(data)], {
      type: res.attachment.mime || 'application/octet-stream'
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = res.attachment.name || att.name || '附件'
    a.click()
    // 与导出任务单同款：延迟 1s 释放，避免下载还没取到内容就被回收
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  } catch (e) {
    ElMessage.error('附件下载失败：' + (e?.message || e))
  }
}

// 删除：先过标题闸（与移出队员同一口径），再从草稿移出；卡已落盘则立刻 emit save 同步卡上元数据
// （磁盘目录清理放到 TaskBoard 保存成功后按差集做——草稿删了但用户没保存时不能先删文件，
// 否则卡上还留着这条附件元数据，下次打开点下载会报「附件不存在」）
function onRemoveAttachment(att) {
  if (!ensureTitle()) return
  draftAttachments.value = draftAttachments.value.filter((a) => a.id !== att.id)
  // 已落盘卡（有 id）：立即落卡，与「移出队员立即落卡」既有交互一致；
  // 未落盘卡（无 id）只改草稿，保存时自然不带这条附件
  if (props.card.id) emit('save', buildInput(), props.card)
  ElMessage.success('已从任务卡移除附件')
}


// 队员岗位识别（展示用）：岗位名 + AvatarIcon 岗位配色 key
function roleNameOf(name) {
  return matchRole(props.agentDescMap[name] || '')?.name || ''
}
function roleKeyOf(name) {
  return matchRole(props.agentDescMap[name] || '')?.key || ''
}

// 队员 tile 的 title 提示：tile 内文字紧凑，岗位与操作说明放这里（不占布局宽度）
function tileTitle(name) {
  const role = roleNameOf(name)
  return `${name}${role ? `（${role}）` : ''}｜点击设为队长，× 移出队伍`
}

// 组装保存 input（RPC 合同：无 id 新建 / 有 id 更新；directory 显式传入才覆盖——卡上有值才带键；
// attachments 显式传入才覆盖，所以每次保存都带草稿全量元数据，避免把已上传附件清空）。
// leader/members 取草稿全量阵容（2026-12-17 草稿语义）：所有 emit save 路径（保存按钮、附件删除
// 同步、会话记录落卡、发起会话落卡）统一带上抽屉内未保存的队员变更
function buildInput(patch = {}) {
  const input = {
    ...(props.card.id ? { id: props.card.id } : {}),
    title: draftTitle.value.trim(),
    description: draftDesc.value,
    leader: draftLeader.value,
    members: [...draftMembers.value],
    quickTrack: draftQuickTrack.value === true,
    autoDeliver: draftAutoDeliver.value === true,
    attachments: draftAttachments.value.map((a) => ({
      id: a.id,
      name: a.name,
      size: a.size,
      mime: a.mime,
      createdAt: a.createdAt
    })),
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

// 点击队员行转移队长（2026-12-17 草稿语义）：只改草稿不落盘，点「保存」统一提交；
// 目标必须仍在草稿队员内（点击行即队员，防御性再校验一次）；标题闸留给 onSave / onConfirmLaunch
function onPromote(name) {
  if (name === draftLeader.value) return
  if (!draftMembers.value.includes(name)) return
  draftLeader.value = name
}

// 移出队员（2026-12-17 草稿语义）：从草稿移出，队长被移出则顺位给剩余首位，队伍清空则队长置空；
// 只改草稿不落盘，点「保存」统一提交；标题闸留给 onSave / onConfirmLaunch
function onKick(name) {
  const next = draftMembers.value.filter((m) => m !== name)
  draftMembers.value = next
  if (draftLeader.value === name) draftLeader.value = next[0] || ''
}

// 候选网格（2026-12-17 抽屉内多选添加队员）：勾选集=草稿队员全集，点击切换只改草稿不落盘——
// 2026-12-17 用户反馈推翻「变更即保存」：选人/移出/转队长都先攒在草稿里，点「保存」统一落盘，
// 用户可以连续勾选多个队员再一次性保存；队长顺位语义仍由 toggleMember 纯函数承载
function isInTeam(id) {
  return draftMembers.value.includes(id)
}

function candidateTitle(id) {
  const role = roleNameOf(id)
  const inTeam = isInTeam(id)
  return `${id}${role ? `（${role}）` : ''}｜点击${inTeam ? '移出队伍' : '加入队伍'}`
}

function onToggleCandidate(id) {
  const res = toggleMember(draftMembers.value, draftLeader.value, id)
  if (res.error) {
    ElMessage.warning(res.error)
    return
  }
  draftMembers.value = res.members
  draftLeader.value = res.leader
}

// 候选岗位过滤（2026-12-17 用户需求）：默认只展示有岗位的候选，其余收进「更多」展开态；
// 已入队但无岗位的候选收起态保持可见（已勾选的候选永远可见，避免「选了人却找不到」）
const showAllCandidates = ref(false)

// 有岗位判定：matchRole 从 description 匹配出岗位名即非空（复用 roleNameOf，不新造接口）
function hasRole(id) {
  return roleNameOf(id) !== ''
}

// 可见候选清单：展开态全量；收起态 = 有岗位 ∪ 已入队；顺序保持 props.agents 原序
const visibleCandidates = computed(() => {
  if (showAllCandidates.value) return props.agents
  return props.agents.filter((a) => hasRole(a.id) || isInTeam(a.id))
})

// 收起的无岗位且未入队候选数：「更多（N）」徽标；N=0 按钮不渲染
const collapsedCount = computed(() =>
  props.agents.filter((a) => !hasRole(a.id) && !isInTeam(a.id)).length
)

// 保存：草稿统一落盘入口（2026-12-17 草稿语义）——抽屉内 title/描述/附件/队员/队长的全部未保存
// 变更经 buildInput 一次性 emit，由容器走 saveTaskboard 持久化
function onSave() {
  if (!ensureTitle()) return
  emit('save', buildInput(), props.card)
}

// 导出任务单：无队长直接报错拦截（不产文件）；有队长走 Blob 下载 + 剪贴板复制双通道。
// 阵容取草稿（2026-12-17 草稿语义）：未保存的队员/队长变更也反映进导出的任务单
async function onExport() {
  if (!draftLeader.value) {
    ElMessage.error('请先设置队长')
    return
  }
  // agentDescriptions 仅运行时注入 buildTaskMd（岗位识别），不进 save input、不落盘
  const md = buildTaskMd({ ...props.card, members: draftMembers.value, leader: draftLeader.value, autoDeliver: draftAutoDeliver.value === true, agentDescriptions: props.agentDescMap })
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
// client.session.create({ title, agent, location: { directory } }) → Session.Info（agent 决定谁执行）
// client.session.prompt({ sessionID, text }) → SessionInboxUser（不传 agents，那是附件语义，
// 2026-12-16 实测只传 agents 会话 agent 落成 null，服务端用默认 build 跑）=====

const store = useOpenCodeStore()

// 发起中状态：置真期间按钮 loading 禁点，完成（成功或失败）后复位——防重复点击
const launching = ref(false)

// 会话指令统一由首席技术官岗位发起（2026-12-17 用户拍板）：发起会话面板的「队长」只读展示该岗位，
// session.create 的 agent、落卡会话记录的 leaderName、任务单预览的 leader 全链路恒取它。
// 任务卡草稿队长（draftLeader）仍可编辑：保存 / 导出 / 转移队长逻辑不受影响（同样 2026-12-17 拍板）
const LAUNCH_LEADER = 'lizhengkai_skill'

// 项目/队长选择面板：打开时拉项目清单，卡上 directory 已填则默认选中
const dialogVisible = ref(false)
const selectedDirectory = ref('')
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

// 打开面板：2026-12-17 会话入口锁首席技术官——不再检查草稿队长（发起不再依赖任务卡草稿队长），
// 面板内「队长」只读展示 LAUNCH_LEADER，不再有下拉选项。
// selectedDirectory 先清空再赋目标值：重开面板且目录未变时也能触发 watch 重新拉分支
async function onLaunchSession() {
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

// agent id → 展示名映射：任务卡存的是工位 agent id（mergeAgentView 的 id = agent 文件名），
// 中文人格名优先（2026-12-16 全站中文名主显示：store 快照映射，键 = 文件名去 .md 后缀 = id），
// 再退运行时 name（实测为英文显示名如 General，不是中文名），清单里找不到时用 id 兜底。
// 只用于显示，指定执行者（session.create / switchAgent）必须用 id，不能传这里的结果
function agentNameOf(id) {
  const row = props.agents.find((a) => a.id === id)
  return store.agentPersonaNameMap.get(id) || row?.name || id
}

// 成员 tile 的显示名：中文人格名优先，无映射回退 id（explore/general 等内置）
function personaNameOf(id) {
  return store.agentPersonaNameMap.get(id) || ''
}

// prompt 全文（调度指令一句 + 任务单主体）：面板「任务单预览」折叠块与发起提交共用同一份产出，
// 实时反映行内草稿（title/description/attachments 合并未保存编辑、members 取草稿阵容——2026-12-17
// 草稿语义：未保存的队员变更进预览）；agentDescriptions 仅运行时注入 buildTaskMd
// （岗位识别），不进 save input、不落盘；leader 恒取 LAUNCH_LEADER（会话指令锁首席技术官）
const promptText = computed(() => {
  const md = buildTaskMd({
    ...props.card,
    title: draftTitle.value.trim(),
    description: draftDesc.value,
    leader: LAUNCH_LEADER,
    members: draftMembers.value,
    attachments: draftAttachments.value,
    autoDeliver: draftAutoDeliver.value === true,
    agentDescriptions: props.agentDescMap
  })
  return `请按下方任务单执行，队长负责拆解调度，队员按各自岗位职责承接子任务。\n\n${md}`
})

// 会话抽屉（Task 5 真组件）：发起成功后置 conversationSession 并打开；会话行点击同样走 openConversation
const conversationSession = ref(null)
const conversationVisible = ref(false)

// 会话抽屉「任务卡编辑内容」只读快照（2026-12-18 用户需求：标题旁小眼睛展开，默认隐藏）：
// 取编辑抽屉当前草稿（标题 / 小任务执行 / 描述 / 附件 / 队长与队员），未保存改动也实时体现；
// 展示名与岗位在容器侧解析好，SessionConversationDrawer 只负责渲染，不感知 agents/岗位映射
const conversationTaskCard = computed(() => ({
  title: draftTitle.value.trim(),
  quickTrack: draftQuickTrack.value === true,
  autoDeliver: draftAutoDeliver.value === true,
  description: draftDesc.value || '',
  attachments: (draftAttachments.value || []).map((a) => ({
    id: a.id,
    name: a.name,
    size: a.size
  })),
  leader: draftLeader.value || '',
  leaderName: draftLeader.value ? agentNameOf(draftLeader.value) : '',
  leaderRole: roleNameOf(draftLeader.value),
  members: (draftMembers.value || []).map((id) => ({
    id,
    name: agentNameOf(id),
    role: roleNameOf(id)
  }))
}))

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

// 确认发起：组 prompt（promptText computed）→ 创建会话（directory 为目标项目、agent 恒为
// LAUNCH_LEADER=首席技术官）→ 发消息 → 成功 toast + 会话记录落卡（sessions 合并既有全量列表，
// leaderName 恒记 LAUNCH_LEADER）+ 打开会话抽屉；失败 toast 含原因；launching 防重复：
// 入口直接 return，finally 复位
async function onConfirmLaunch() {
  if (launching.value) return
  if (!selectedDirectory.value) {
    ElMessage.warning('请选择目标项目')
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
    // 执行者必须在 create 时用 agent 指定（2026-12-16 修复）：
    // SessionCreateInput 才有 agent 字段；SessionPromptInput 没有 agent，只有 agents（agent 附件，
    // 语义是把该 agent 当上下文附进消息，不决定谁来执行）。此前只在 prompt 传 agents，
    // 会话 agent 落成 null，服务端取默认 primary（build）开跑，任务卡的队长被架空。
    // 执行者恒为首席技术官（2026-12-17 用户拍板）：LAUNCH_LEADER 是工位 agent id，
    // 与 GET /api/agent 的 Agent.ID 同值（mergeAgentView 以文件名作 id）
    const created = await client.session.create({
      title,
      agent: LAUNCH_LEADER,
      location: { directory: selectedDirectory.value }
    })
    if (!created?.id) throw new Error('会话创建返回缺少 id')
    // 发消息：异步流式，请求被接受（拿到返回）即视为发起成功，不等 agent 跑完、不中断执行。
    // 不带 agents：执行者已由上面 create 的 agent 定好，再传 agents 只是把队长说明当附件塞进消息
    await client.session.prompt({
      sessionID: created.id,
      text: promptText.value
    })
    // 落卡会话记录：sessions = 既有列表全量 + 新一条（save 对 sessions 是「显式传入才覆盖」语义，
    // 只传新一条会清掉既有记录）；leaderName 恒记首席技术官 LAUNCH_LEADER（会话入口锁首席技术官）
    const record = {
      sessionID: created.id,
      title,
      directory: selectedDirectory.value,
      leaderName: LAUNCH_LEADER,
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
  <div class="task-editor">
      <!-- 标题：行内编辑 -->
      <el-input v-model="draftTitle" class="title-input" placeholder="任务标题" maxlength="60" />
      <!-- 小任务执行勾选（2026-12-17）：勾选的任务卡按「小任务快优先」流程执行（inline 顺序执行 + 一次终审，跳过 spec/plan 文档与子代理逐任务派发） -->
      <el-checkbox v-model="draftQuickTrack" class="quick-track-check">小任务执行</el-checkbox>
      <!-- 自动交付勾选（2026-12-23 方案 B）：勾选后任务单带自动交付行，验收通过后自动提交+打 tag+推送 -->
      <el-checkbox v-model="draftAutoDeliver" class="quick-track-check">自动交付（提交+打 tag+推送）</el-checkbox>
    <!-- 描述区：预览 / 编辑双态（默认预览）；预览走 marked 与 DocumentTree 同口径 -->
    <div class="desc-block">
      <template v-if="descMode === 'preview'">
        <div v-if="descHtml" class="desc-preview md-body" v-html="descHtml" />
        <div v-else class="desc-empty">暂无描述，点编辑补充</div>
      </template>
      <template v-else>
        <!-- 编辑态：8 行等宽 textarea + markdown 工具栏（按钮在光标处插入语法） -->
        <el-input
          ref="descInputRef"
          v-model="draftDesc"
          type="textarea"
          :rows="8"
          class="desc-input"
          placeholder="任务描述（要做什么、验收标准），支持 Markdown"
        />
        <div class="desc-toolbar">
          <el-button
            v-for="tool in DESC_TOOLS"
            :key="tool.key"
            text
            size="small"
            class="tool-btn"
            @click="insertSyntax(tool)"
          >{{ tool.label }}</el-button>
          <span class="toolbar-spacer" />
          <el-button text size="small" :loading="uploading" @click="pickFiles">上传附件</el-button>
          <el-button text size="small" @click="openBigEdit">大编辑</el-button>
          <el-button text size="small" @click="descMode = 'preview'">完成</el-button>
        </div>
      </template>

      <!-- 附件 chips：预览态与编辑态都显示；下载读回 base64，删除先移出草稿再 best-effort 清目录 -->
      <div v-if="draftAttachments.length" class="attachment-list">
        <div v-for="att in draftAttachments" :key="att.id" class="attachment-chip">
          <span class="attachment-icon">📎</span>
          <span class="attachment-name" :title="att.name">{{ att.name }}</span>
          <span class="attachment-size">{{ formatSize(att.size) }}</span>
          <el-button text size="small" @click="onDownloadAttachment(att)">下载</el-button>
          <el-button text size="small" type="danger" @click="onRemoveAttachment(att)">删除</el-button>
        </div>
      </div>

      <!-- 预览态底部小工具条：编辑（切编辑态）/ 展开（大编辑弹窗） -->
      <div v-if="descMode === 'preview'" class="desc-footer">
        <el-button text size="small" @click="descMode = 'edit'">编辑</el-button>
        <el-button text size="small" @click="openBigEdit">展开</el-button>
      </div>

      <!-- 隐藏文件选择框：multiple 支持一次选多个，选中后逐个串行上传 -->
      <input
        ref="fileInputRef"
        class="hidden-file-input"
        type="file"
        multiple
        @change="onFilesPicked"
      />
    </div>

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

    <!-- 队员区：头像小卡片网格（auto-fill 自适应列数）；drop 入队在摘要卡上（整卡是放置目标），
         抽屉内只负责网格展示、点击转队长与移出；网格绑定草稿阵容（2026-12-17 草稿语义，
         未保存的选人/移出/转队长即时回显） -->
    <div class="member-slot">
      <div v-if="!draftMembers.length" class="slot-empty">暂无队员，点击下方候选卡即可添加</div>
      <!-- 队员 tile：点击整块转移队长（目标仍在草稿队员内）；👑 右上角标标识队长；hover 出现 × 移出 -->
      <div
        v-for="name in draftMembers"
        :key="name"
        class="member-tile avatar-hover-host"
        :class="{ 'is-leader': name === draftLeader }"
        :title="tileTitle(name)"
        @click="onPromote(name)"
      >
        <span v-if="name === draftLeader" class="tile-crown">👑</span>
        <!-- 移出：stop 防误触整块的队长转移 -->
        <button type="button" class="tile-kick" title="移出队伍" @click.stop="onKick(name)">×</button>
        <RoleAvatar :role-key="roleKeyOf(name)" :agent-name="name" :size="44" />
        <!-- 中文名优先（2026-12-16）：tile 显示中文人格名，title 悬浮保留 agent id（tileTitle 以 id 开头） -->
        <span class="tile-name">{{ personaNameOf(name) || name }}</span>
        <span v-if="roleNameOf(name)" class="tile-role">{{ roleNameOf(name) }}</span>
      </div>
    </div>

    <!-- 候选网格（2026-12-17 抽屉内多选添加队员）：工位 agent 全量候选，已入队打勾高亮、队长 👑；
         点击切换只改草稿（toggleMember 承载加入/移出/队长顺位；2026-12-17 用户反馈推翻即时保存：
         选人只改草稿，点「保存」统一落盘），摘要卡拖拽入队链路保留不变 -->
    <div class="candidate-block">
      <div class="candidate-title">
        <span>添加队员</span>
        <!-- 更多/收起开关（2026-12-17）：默认只展示有岗位候选，N=收起的无岗位且未入队数，N=0 不渲染 -->
        <el-button
          v-if="collapsedCount"
          class="candidate-more-btn"
          text
          size="small"
          @click="showAllCandidates = !showAllCandidates"
        >{{ showAllCandidates ? '收起' : `更多（${collapsedCount}）` }}</el-button>
      </div>
      <div v-if="!agents || !agents.length" class="candidate-empty">工位清单为空，无法添加队员</div>
      <div v-else class="candidate-grid">
        <div
          v-for="a in visibleCandidates"
          :key="a.id"
          class="candidate-tile avatar-hover-host"
          :class="{ 'is-in-team': isInTeam(a.id) }"
          :title="candidateTitle(a.id)"
          @click="onToggleCandidate(a.id)"
        >
          <span v-if="isInTeam(a.id)" class="candidate-check">✓</span>
          <span v-if="isInTeam(a.id) && a.id === draftLeader" class="candidate-crown">👑</span>
          <RoleAvatar :role-key="roleKeyOf(a.id)" :agent-name="a.id" :size="32" />
          <span class="candidate-name">{{ personaNameOf(a.id) || a.id }}</span>
          <span v-if="roleNameOf(a.id)" class="candidate-role">{{ roleNameOf(a.id) }}</span>
        </div>
      </div>
    </div>

    <!-- 底部动作：保存 / 导出任务单 / 发起会话 / 删除 -->
    <div class="card-actions">
      <el-button type="primary" size="small" @click="onSave">保存</el-button>
      <el-button size="small" @click="onExport">导出任务单</el-button>
      <el-button type="success" size="small" :loading="launching" @click="onLaunchSession">发起会话</el-button>
      <el-button class="remove-btn" text type="danger" size="small" @click="onRemove">删除</el-button>
    </div>
  </div>

    <!-- 发起会话面板：选目标项目（选定后只读展示分支）+ 队长只读展示首席技术官
         + 队员阵容只读区 + 任务单预览折叠（实时反映草稿） -->
    <el-dialog
      v-model="dialogVisible"
      append-to-body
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
          <!-- 2026-12-17 用户拍板：会话指令统一由首席技术官发起，队长字段只读展示不可选 -->
          <div class="launch-leader">
            <RoleAvatar :role-key="roleKeyOf(LAUNCH_LEADER)" :agent-name="LAUNCH_LEADER" :size="24" />
            <span class="launch-leader-name">{{ agentNameOf(LAUNCH_LEADER) }}</span>
            <el-tag v-if="roleNameOf(LAUNCH_LEADER)" size="small" effect="plain">{{ roleNameOf(LAUNCH_LEADER) }}</el-tag>
          </div>
          <div class="launch-hint">会话指令统一由首席技术官发起；队长负责拆解调度，队员按岗位承接</div>
        </div>

        <!-- 队员阵容：只读展示（增减队员在卡上槽位区操作），队长降至首席技术官时 👑 高亮；
             绑定草稿阵容（2026-12-17 草稿语义：未保存的队员变更也进发起面板与任务单预览） -->
        <div class="launch-field">
          <span class="launch-label">队员阵容</span>
          <div v-if="draftMembers.length" class="crew-chips">
            <div v-for="name in draftMembers" :key="name" class="crew-chip">
              <RoleAvatar :role-key="roleKeyOf(name)" :agent-name="name" :size="22" />
              <span class="crew-chip-name">{{ name }}</span>
              <el-tag v-if="roleNameOf(name)" size="small" effect="plain">{{ roleNameOf(name) }}</el-tag>
              <span v-if="name === LAUNCH_LEADER" class="leader-badge">👑 队长</span>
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

    <!-- 大编辑弹窗：左写右实时预览；宽 min(1100px, 92vw) 保证窄栏也不局促；
         弹窗内草稿独立（bigDraft），取消丢弃、确定回写卡内草稿 -->
    <el-dialog
      v-model="bigEditVisible"
      append-to-body
      title="编辑任务描述"
      width="min(1100px, 92vw)"
    >
      <div class="big-edit">
        <textarea
          ref="bigTextareaRef"
          v-model="bigDraft"
          class="big-edit-input"
          placeholder="任务描述（支持 Markdown），右侧实时预览"
        />
        <div class="big-edit-preview md-body" v-html="bigPreviewHtml" />
      </div>
      <template #footer>
        <el-button @click="bigEditVisible = false">取消</el-button>
        <el-button type="primary" @click="confirmBigEdit">确定</el-button>
      </template>
    </el-dialog>

    <!-- 会话抽屉（Task 5 真组件）：发起成功或点击会话行打开，内部自拉消息流、支持续聊与刷新；
         leader-name 走 agentNameOf 映射为展示名，leader-agent-id 传原始工位 id（switchAgent 要用 id）；
         session-activity：续聊发送成功且重拉成功后回传最新消息时间，同步刷新任务卡 lastMessageAt；
         append-to-body 经 attrs 透传到组件根 el-drawer（SessionConversationDrawer 本体未声明该 prop），
         编辑抽屉内嵌套会话抽屉必须挂 body 才有正确层叠层级 -->
    <SessionConversationDrawer
      v-if="conversationSession"
      v-model="conversationVisible"
      append-to-body
      :session-id="conversationSession.sessionID"
      :session-title="conversationSession.title"
      :directory="conversationSession.directory"
      :leader-name="agentNameOf(conversationSession.leaderName)"
      :leader-agent-id="conversationSession.leaderName"
      :session-time="conversationSession.createdAt"
      :task-card="conversationTaskCard"
      @session-activity="onSessionActivity"
    />
</template>

<style scoped>
/* 编辑抽屉内容容器：竖排紧凑布局（抽屉 body 自带留白，不再要卡片边框） */
.task-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.title-input :deep(.el-input__inner) {
  font-weight: 600;
}

/* 「小任务执行」勾选框：紧贴标题行，不额外撑高布局 */
.quick-track-check {
  margin: -4px 0 0;
  height: 22px;
}

/* 描述区：预览 / 编辑双态共用一块，chips 与底部工具条跟随其后 */
.desc-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

/* 预览态：浅底框内渲染 markdown，矮描述也不塌成一条线 */
.desc-preview {
  min-height: 44px;
  padding: 8px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}

.desc-empty {
  padding: 8px 10px;
  border: 1px dashed var(--el-border-color-lighter);
  border-radius: 8px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

/* 编辑态 textarea：等宽字体便于看清 markdown 语法，允许纵向拉高 */
.desc-input :deep(.el-textarea__inner) {
  font-family: var(--el-font-family, monospace);
  font-size: 13px;
  line-height: 1.6;
  resize: vertical;
}

/* markdown 预览排版（标题 / 列表 / 代码 / 引用 / 表格）：与工位整体紧凑风格一致 */
.md-body {
  font-size: 13px;
  line-height: 1.65;
  color: var(--el-text-color-regular);
  overflow-wrap: break-word;
  word-break: break-word;
}

.md-body :deep(h1),
.md-body :deep(h2),
.md-body :deep(h3),
.md-body :deep(h4) {
  margin: 0 0 6px;
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.md-body :deep(p) {
  margin: 0 0 6px;
}

.md-body :deep(p:last-child) {
  margin-bottom: 0;
}

.md-body :deep(ul),
.md-body :deep(ol) {
  margin: 0 0 6px;
  padding-left: 20px;
}

.md-body :deep(li) {
  margin: 2px 0;
}

.md-body :deep(code) {
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--el-fill-color);
  font-family: var(--el-font-family, monospace);
  font-size: 12px;
}

.md-body :deep(pre) {
  margin: 0 0 6px;
  padding: 8px;
  border-radius: 6px;
  background: var(--el-fill-color);
  overflow-x: auto;
}

.md-body :deep(pre code) {
  padding: 0;
  background: none;
}

.md-body :deep(blockquote) {
  margin: 0 0 6px;
  padding-left: 8px;
  border-left: 3px solid var(--el-border-color);
  color: var(--el-text-color-secondary);
}

.md-body :deep(a) {
  color: var(--el-color-primary);
}

.md-body :deep(table) {
  border-collapse: collapse;
  font-size: 12px;
}

.md-body :deep(th),
.md-body :deep(td) {
  padding: 3px 8px;
  border: 1px solid var(--el-border-color-lighter);
}

/* 编辑态工具栏：语法按钮在左，上传 / 大编辑 / 完成靠右 */
.desc-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 2px;
}

.desc-toolbar .tool-btn {
  padding: 4px 6px;
  font-size: 12px;
}

.toolbar-spacer {
  flex: 1;
}

/* 预览态底部小工具条：两个文字按钮，低调不抢视线 */
.desc-footer {
  display: flex;
  align-items: center;
  gap: 4px;
}

/* 附件 chips：一行一个，文件名过长省略（title 给全名） */
.attachment-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.attachment-chip {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 3px 8px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
  font-size: 12px;
}

.attachment-icon {
  flex-shrink: 0;
}

.attachment-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: var(--el-text-color-primary);
}

.attachment-size {
  flex-shrink: 0;
  color: var(--el-text-color-secondary);
}

/* 隐藏文件选择框：只作 pickFiles 的触发目标，不占布局 */
.hidden-file-input {
  display: none;
}

/* 大编辑弹窗：左写右预览两栏，各占一半宽度、约 60vh 高 */
.big-edit {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  height: 60vh;
  min-height: 320px;
}

.big-edit-input {
  width: 100%;
  height: 100%;
  padding: 10px;
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  font-family: var(--el-font-family, monospace);
  font-size: 13px;
  line-height: 1.6;
  color: var(--el-text-color-primary);
  background: var(--el-bg-color);
  resize: none;
  outline: none;
}

.big-edit-input:focus {
  border-color: var(--el-color-primary);
}

.big-edit-preview {
  height: 100%;
  padding: 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
  overflow-y: auto;
}

/* 槽位区：网格排布，一行按宽度自动容纳多个队员 tile（84px 起，超宽均分）；
   drop 接收已上移卡根（is-dragover 高亮跟随整卡），这里只负责网格展示 */
.member-slot {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(84px, 1fr));
  gap: 8px;
  min-height: 64px;
  padding: 8px;
  border: 1.5px dashed var(--el-border-color);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}

/* 空态占满整行（网格里跨所有列） */
.slot-empty {
  grid-column: 1 / -1;
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 48px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

/* 队员 tile：竖排居中（头像 / 名字 / 岗位），整块可点转移队长；hover 上浮 + 阴影 */
.member-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 8px 6px 6px;
  border-radius: 8px;
  border: 1px solid var(--el-border-color-lighter);
  background: var(--el-bg-color);
  cursor: pointer;
  transition: transform 0.15s, box-shadow 0.15s, border-color 0.15s;
}

.member-tile:hover {
  transform: translateY(-1px);
  box-shadow: var(--el-box-shadow-light);
  border-color: var(--el-color-primary-light-5);
}

/* 队长态：金色描边 ＋ 右上 👑 角标 */
.member-tile.is-leader {
  border-color: var(--el-color-warning);
  background: var(--el-color-warning-light-9);
}

.tile-crown {
  position: absolute;
  top: 1px;
  right: 4px;
  font-size: 12px;
  line-height: 1;
  pointer-events: none;
}

/* 移出按钮：hover 才显现，浮在右上角圆形底（队长角标同在右上，hover 时被它盖住） */
.tile-kick {
  position: absolute;
  top: 2px;
  right: 2px;
  z-index: 1;
  width: 16px;
  height: 16px;
  padding: 0;
  border: 1px solid var(--el-border-color);
  border-radius: 50%;
  background: var(--el-bg-color);
  color: var(--el-text-color-secondary);
  font-size: 12px;
  line-height: 1;
  cursor: pointer;
  opacity: 0;
  transition: opacity 0.15s, color 0.15s, border-color 0.15s;
}

.member-tile:hover .tile-kick {
  opacity: 1;
}

.tile-kick:hover {
  color: var(--el-color-danger);
  border-color: var(--el-color-danger);
}

/* 队员名：12px 单行省略；岗位名 11px 灰字（过长同样省略） */
.tile-name {
  max-width: 100%;
  font-size: 12px;
  line-height: 1.3;
  color: var(--el-text-color-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tile-role {
  max-width: 100%;
  font-size: 11px;
  line-height: 1.2;
  color: var(--el-text-color-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 候选网格（2026-12-17 抽屉内多选添加队员）：工位 agent 全量候选，紧凑卡片、
   已入队主色描边 + 右上角 ✓；视觉语言照抄 member-tile（hover 上浮 + is-leader 描边思路） */
.candidate-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.candidate-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

/* 「更多/收起」开关：小号不撑高标题行 */
.candidate-more-btn {
  height: 22px;
  padding: 0 4px;
}

.candidate-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
  gap: 8px;
}

.candidate-tile {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4px;
  padding: 10px 6px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}

.candidate-tile:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.candidate-tile.is-in-team {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.candidate-check {
  position: absolute;
  top: 4px;
  right: 6px;
  font-size: 12px;
  color: var(--el-color-primary);
}

.candidate-crown {
  position: absolute;
  top: 4px;
  left: 6px;
  font-size: 12px;
}

.candidate-name {
  font-size: 12px;
  color: var(--el-text-color-primary);
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.candidate-role {
  font-size: 11px;
  color: var(--el-text-color-secondary);
}

.candidate-empty {
  padding: 12px;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
  text-align: center;
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
}

/* 队长徽章：发起面板队员阵容区仍用横排 chip，徽章样式沿用 */
.leader-badge {
  font-size: 12px;
  line-height: 20px;
  padding: 0 8px;
  border-radius: 10px;
  color: var(--el-color-warning);
  background: var(--el-bg-color);
  white-space: nowrap;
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

/* 队长只读展示（2026-12-17 锁首席技术官）：头像 + 名字 + 岗位 tag 横排 */
.launch-leader {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}

.launch-leader-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

/* 队员阵容只读 chips：不可点（增减队员在卡上槽位区操作），队长为首席技术官时 👑 高亮 */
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
