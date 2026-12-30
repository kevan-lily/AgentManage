<!--
  TaskBoard：组队任务栏容器（Task 10，2026-12-16 第三轮返工：摘要列表 + 编辑抽屉）
  - 职责：任务摘要卡列表管理（store.taskCards，createdAt 倒序展示）、新建入口、空态、
    编辑抽屉承载（单一 el-drawer 实例，editingCard 数据驱动）、保存/删除中转
  - 数据链：挂载即 loadTaskboard 拉取（操作驱动刷新、不轮询）；保存/删除后 store 内部重拉保持快照一致
  - 摘要卡（TaskCard）只做单行展示 + drop 入队：点击整卡开编辑抽屉，拖 agent 落卡即入队保存；
    完整编辑表单在抽屉内的 TaskCardEditor（标题/描述/队长/队员/附件/导出/发起会话/会话记录）
  - 编辑抽屉：本容器挂单一实例（每张摘要卡不各挂抽屉），editingCard 为浅拷贝快照——
    抽屉内草稿与 store 重拉解耦，其他卡的保存/删除触发重拉不会覆盖本卡未保存编辑；
    保存成功后再以服务端新卡刷新快照（watch 草稿规则按「用户没动过的字段跟随服务端值」同步）
  - 新建：创建入口收敛为两个互斥位置（2026-12-17 用户反馈：删除头部「＋ 新建任务卡」按钮，
    避免有卡时「头部按钮 + 放置位」双入口并存）——列表顶部放置位（点击开抽屉 + 拖 agent 快速建卡，
    功能超集，承担拖拽建卡链路）与空态按钮；点入口直接打开空表单抽屉（不再往列表插本地占位卡），
    默认队长沿用「工位清单里有最高管理员则默认他带队」；保存成功后新卡出现在列表顶部
  - 跨页入口（2026-12-17 新增）：主页员工事项「＋ 新建任务卡」按钮置 store 标志 + 跳工作台，
    本组件挂载时消费标志开新建抽屉（consumePendingNewTaskCard，读即清）；该入口是跨页导航入口，
    与上述卡内双入口的收敛决策（针对工作台页内部）不冲突
    （createdAt 倒序自然满足），关抽屉未保存即丢弃，无占位卡清理逻辑
  - 附件清盘（2026-12-15）：保存成功后对比第二参数 localCard.attachments（保存前服务端旧值）与入参，
    对被移除的附件 id 逐个 best-effort 调 attachment.remove（失败只 console.warn）；
    清盘放在保存成功之后，避免「文件已删、卡未保存」留下点下载报「附件不存在」的坏记录
  - 新建放置位（2026-12-16 缺陷修复）：第三轮返工把新建改为直接开抽屉后，遮罩挡住左栏卡片墙导致
    拖拽无法发起，且抽屉内 TaskCardEditor 无 drop 接收区——「拖 agent 往新任务入队」链路断在入口。
    修复：任务列表顶部常驻「＋ 新建任务卡」虚线放置位——点击仍走 onCreate 开完整表单抽屉，
    拖 agent 落上直接 onNewCardDrop 建卡（buildNewTaskDropInput 组装入参后复用 onSaveCard 新建分支）
-->
<script>
// 纯函数区（非 setup 块导出，供校验脚本直接 import；行为与 UI 解耦）：
// buildNewTaskDropInput——「新建任务卡」放置位 drop 入参组装。队长默认规则与 onCreate 一致：
// defaultLeader（工位清单里 crownVisible 命中的最高管理员）存在且 ≠ 拖入 agent 名时由他带队，
// members = [defaultLeader, agentName]；否则拖入者自任队长，members = [agentName]。
// 队员用 TaskCard 的 addMember 逐个加入（复用其去重与错误语义），字段清单走 buildTaskInput
// 既有组装（含「无 id 卡不带 id 字段」语义）。
// 新建卡不携带 id 字段：JSON 序列化丢弃 undefined，服务端走创建分支；显式 id:null 会被服务端
// saveTaskCard 的 !== undefined 判定误走更新分支，按 null 查卡抛「任务卡不存在」（2026-12-16 线上缺陷修复）。
// addMember 的 error 理论不可达（候选名单按分支去重且非空），命中时返回 null 交调用方拦截
import { addMember, buildTaskInput } from './TaskCard.vue'

export function buildNewTaskDropInput(defaultLeader, agentName) {
  const leader = defaultLeader && defaultLeader !== agentName ? defaultLeader : agentName
  const names = leader === agentName ? [agentName] : [leader, agentName]
  let members = []
  for (const name of names) {
    if (!name) continue
    const res = addMember(members, name)
    if (res.error) return null
    members = res.members
  }
  return buildTaskInput({ title: '新任务', description: '', leader, members, attachments: [] })
}
</script>

<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete } from '@element-plus/icons-vue'
import TaskCard from './TaskCard.vue'
import TaskCardEditor from './TaskCardEditor.vue'
// crownVisible：最高管理员判定纯函数（AvatarIcon 非 setup 块导出，与皇冠徽章/队长标注同一口径）
import { crownVisible } from './AvatarIcon.vue'
import { getAmuiRpc } from '../../api/client.js'
import { useOpenCodeStore } from '../../stores/opencode.js'

// agents：工位卡片墙同款清单（WorkbenchPage 传入 mergeAgentView 行，{ id, description, ... }），
// 用于任务单岗位识别（agentDescMap → matchRole）与编辑抽屉发起会话面板的 agent 清单，不落盘
const props = defineProps({
  agents: { type: Array, default: () => [] }
})

const store = useOpenCodeStore()

// 挂载即拉取任务卡；失败 toast（本地图数据，重试靠刷新页面或再次操作）
// 主页员工事项「＋ 新建任务卡」入口：跳转落地即消费置位标志开新建抽屉（读即清，未消费不残留）
onMounted(async () => {
  if (store.consumePendingNewTaskCard()) onCreate()
  try {
    await store.loadTaskboard()
  } catch (e) {
    ElMessage.error('加载任务卡失败: ' + e.message)
  }
  // 任务生命周期状态（2026-12-29）：挂载即启动事件流并做一次全量对账；卸载时停止连接
  store.startTaskEventStream()
  store.syncTaskStatuses()
})

onBeforeUnmount(() => {
  store.stopTaskEventStream()
})

// 队员岗位识别映射：agent 名 → description（matchRole 靠岗位名前缀匹配）
const agentDescMap = computed(() => Object.fromEntries(props.agents.map((a) => [a.id, a.description || ''])))

// 展示顺序：正式卡按 createdAt 倒序（最新的在上）——新建保存成功后自然出现在列表顶部。
// 只调展示顺序，文件里的存储顺序（按创建先后 push）不动——存储顺序是数据，展示顺序是交互
const displayCards = computed(() => [...store.taskCards].sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0)))

// ===== 批量删除（2026-12-24 用户要求）：右上角入口 → 展开全部卡片 + 抖动 + 勾选框 → 二次确认删除 =====

// 批量模式开关：进入后所有任务卡展开多行详情并抖动一次后静止，右上角出现勾选框
const batchMode = ref(false)
// 已勾选的任务卡 id 列表（数组便于模板 includes 判定与计数）
const selectedIds = ref([])
// 删除进行中：禁用勾选/取消/按钮并防连点
const batchDeleting = ref(false)
// 全选态：当前列表全部任务卡都在勾选列表里（列表为空不算全选）
const allSelected = computed(
  () => displayCards.value.length > 0 && displayCards.value.every((c) => selectedIds.value.includes(c.id))
)
// 半选态：有勾选但未全选（el-checkbox indeterminate 展示）
const someSelected = computed(() => selectedIds.value.length > 0 && !allSelected.value)

// 进入批量模式：清空勾选、关闭编辑抽屉（避免抽屉草稿在批量勾选其间误触保存/遮挡列表）
function enterBatchMode() {
  if (!displayCards.value.length) return
  editorVisible.value = false
  editingCard.value = null
  selectedIds.value = []
  batchMode.value = true
}

// 退出批量模式：删除进行中不允许退出；退出即清空勾选
function exitBatchMode() {
  if (batchDeleting.value) return
  batchMode.value = false
  selectedIds.value = []
}

// 勾选/取消单个任务卡（整卡点击与右上角勾选框共用同一入口）
function toggleSelect(id) {
  const idx = selectedIds.value.indexOf(id)
  if (idx >= 0) selectedIds.value.splice(idx, 1)
  else selectedIds.value.push(id)
}

// 全选/取消全选：只对当前展示列表生效
function toggleSelectAll(checked) {
  if (checked === false) selectedIds.value = []
  else selectedIds.value = displayCards.value.map((c) => c.id).filter(Boolean)
}

// 批量删除：二次确认（默认取消，ESC/遮罩关闭不删除）→ 逐个调 store.removeTaskboard；
// 成功项随 store 重拉从列表消失，失败项保留勾选便于重试并提示数量；全部成功退出批量模式
async function onBatchDelete() {
  if (batchDeleting.value) return
  const ids = selectedIds.value.filter(Boolean)
  if (!ids.length) return
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${ids.length} 个任务卡？删除后不可恢复。`,
      '批量删除任务卡',
      {
        confirmButtonText: '删除',
        cancelButtonText: '取消',
        confirmButtonType: 'danger',
        type: 'warning',
        autofocus: false
      }
    )
  } catch {
    // 取消 / 关闭 / ESC：默认取消，不执行删除
    return
  }
  batchDeleting.value = true
  const succeeded = []
  const failed = []
  try {
    for (const id of ids) {
      try {
        await store.removeTaskboard(id)
        succeeded.push(id)
      } catch (e) {
        failed.push({ id, message: e?.message || String(e) })
      }
    }
  } finally {
    batchDeleting.value = false
  }
  if (failed.length === 0) {
    selectedIds.value = []
    batchMode.value = false
    ElMessage.success(`已删除 ${succeeded.length} 个任务卡`)
    return
  }
  // 部分失败：勾选收敛到仍存在于列表中的失败项；成功项已移出列表
  const remainIds = new Set(store.taskCards.map((c) => c.id))
  selectedIds.value = failed.map((f) => f.id).filter((id) => remainIds.has(id))
  if (store.taskCards.length === 0) batchMode.value = false
  if (succeeded.length === 0) {
    ElMessage.error(`删除失败：${failed.length} 个任务卡未删除（${failed[0].message}）`)
  } else {
    ElMessage.warning(`已删除 ${succeeded.length} 个，${failed.length} 个删除失败`)
  }
}

// ===== 编辑抽屉（2026-12-16 第三轮返工）：单一实例，editingCard 数据驱动 =====

const editorVisible = ref(false)
const editingCard = ref(null)

// 抽屉标题：新建（无 id）/ 编辑（带卡名，随保存刷新）
const drawerTitle = computed(() =>
  editingCard.value?.id ? `编辑任务卡：${editingCard.value.title || '未命名任务'}` : '新建任务卡'
)

// 打开编辑抽屉：浅拷贝快照（不直绑 store 对象）——抽屉开着时其他卡的保存/删除触发重拉、
// store.taskCards 换新引用，都不会覆盖抽屉内未保存的编辑；保存成功后再以服务端新卡刷新快照。
// 浅拷贝保留 sessions[i] 等嵌套对象引用：会话行「本地即时生效」直改字段依赖同源（见编辑器注释）
function openEditor(card) {
  editingCard.value = { ...card }
  editorVisible.value = true
}

// 新建任务卡：直接打开空表单抽屉（第三轮改版，不再插本地占位卡）。
// 默认带队：工位 agent 清单（props.agents）里存在最高管理员（id 命中 crownVisible 口径）
// 时，新卡默认拉他当队长并进队员列；清单里没有他则保持空值，不硬编码不存在的名字
function onCreate() {
  const agents = Array.isArray(props.agents) ? props.agents : []
  const topAdmin = agents.find((a) => crownVisible(a?.id))?.id ?? ''
  openEditor({
    id: null,
    title: '新任务',
    description: '',
    leader: topAdmin,
    members: topAdmin ? [topAdmin] : [],
    attachments: []
  })
}

// 「新建任务卡」放置位拖拽高亮态：dragover/dragenter 置真，dragleave/drop 复位（写法照抄 TaskCard）
const newCardDragover = ref(false)

// 放置位 drop 建卡（2026-12-16，修复第三轮返工「新任务无法拖拽入队」缺陷）：新建改抽屉后遮罩挡住
// 左栏卡片墙、抽屉内无 drop 接收区，拖拽链路断在入口——放置位常驻列表顶部兜住这条链路。
// 契约照抄 TaskCard.onDrop：读 text/agent-name（与 AgentEditor dragstart 端类型一致），空名静默
// return；组装失败（addMember 报错，理论不可达）warning 拦截中止；随后复用 onSaveCard 保存链路——
// 无 id 字段走新建分支（toast「任务卡已创建」），抽屉本就关着不受影响
function onNewCardDrop(e) {
  newCardDragover.value = false
  const name = e.dataTransfer.getData('text/agent-name')
  if (!name) return
  const agents = Array.isArray(props.agents) ? props.agents : []
  const topAdmin = agents.find((a) => crownVisible(a?.id))?.id ?? ''
  const input = buildNewTaskDropInput(topAdmin, name)
  if (!input) {
    ElMessage.warning('该 agent 无法加入新任务队员名单')
    return
  }
  onSaveCard(input, { attachments: [] })
}

// 保存任务卡中转（抽屉保存与摘要卡拖拽入队共用一个入口）：无 id 新建 / 有 id 更新；
// 成功后清理本次被移除的附件目录，并按场景处理抽屉——新建关抽屉（新卡已在列表顶部），
// 更新/入队且抽屉开着同一张卡时以服务端新卡刷新 editingCard（抽屉表单同步入队结果等变更）
async function onSaveCard(input, localCard) {
  try {
    const saved = await store.saveTaskboard(input)
    ElMessage.success(input.id ? '任务卡已保存' : '任务卡已创建')
    // 卡上元数据落盘成功后才清磁盘：compare 保存前服务端旧值与本次入参的差集，
    // 顺序反过来会出现「文件已删、卡没保存」→ 下次打开卡点下载报「附件不存在」
    await cleanupRemovedAttachments(localCard, input)
    if (!input.id) {
      // 新建：关抽屉并卸载编辑器（新卡已出现在列表顶部）
      editorVisible.value = false
      editingCard.value = null
    } else if (editingCard.value && editingCard.value.id === (saved?.id ?? input.id)) {
      // 更新/入队：抽屉开着同一张卡 → 以服务端返回新卡刷新快照（合并旧值兜底缺省字段，
      // 快照语义不变），TaskCardEditor 的 watch 草稿规则按「用户没动过的字段跟随服务端值」同步
      editingCard.value = { ...localCard, ...saved }
    }
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}

// 清理被移除附件的磁盘目录：只比对两次的附件 id 集合，逐个 best-effort 调 attachment.remove，
// 单条失败只 console.warn——清理是附带动作，不改变保存结果，也不再弹 toast 干扰用户。
// 新建卡场景 localCard 是抽屉空卡（无 attachments 字段），差集自然为空，不报错
async function cleanupRemovedAttachments(localCard, input) {
  const before = Array.isArray(localCard?.attachments) ? localCard.attachments : []
  const after = Array.isArray(input?.attachments) ? input.attachments : []
  const afterIds = new Set(after.map((a) => a?.id).filter(Boolean))
  const removedIds = before.map((a) => a?.id).filter((id) => id && !afterIds.has(id))
  if (removedIds.length === 0) return
  try {
    const rpc = await getAmuiRpc()
    for (const id of removedIds) {
      try {
        await rpc.taskboardAttachmentRemove(id)
      } catch (e) {
        console.warn('[TaskBoard] 附件目录清理失败（不影响保存结果）:', id, e?.message || e)
      }
    }
  } catch (e) {
    // 拿不到 RPC 门面（连接异常）同样只告警
    console.warn('[TaskBoard] 附件清理通道不可用（不影响保存结果）:', e?.message || e)
  }
}

// 删除任务卡中转（编辑抽屉内触发）：有 id 走 removeTaskboard，成功后关抽屉；
// 无 id 只存在于抽屉未保存场景（列表不再有占位卡），关抽屉即丢弃。
// （remove 非幂等：目标不存在插件侧抛错，catch 后 toast 含原因，不假设幂等）
async function onRemoveCard(id, localCard) {
  if (!id) {
    editorVisible.value = false
    editingCard.value = null
    ElMessage.success('已丢弃未保存的任务卡')
    return
  }
  try {
    await store.removeTaskboard(id)
    ElMessage.success('任务卡已删除')
    if (editingCard.value && editingCard.value.id === id) {
      editorVisible.value = false
      editingCard.value = null
    }
  } catch (e) {
    ElMessage.error('删除失败: ' + e.message)
  }
}
</script>

<template>
  <div class="task-board">
    <!-- 头部：标题 + 右上角批量删除入口（2026-12-24 用户要求）。
         非批量模式显示「批量删除」；批量模式显示全选 / 已选数 / 删除选中(N) / 取消 -->
    <div class="board-head">
      <span class="board-title">组队任务栏</span>
      <div class="board-actions">
        <template v-if="!batchMode">
          <el-button
            class="batch-entry-btn"
            size="small"
            type="danger"
            plain
            :icon="Delete"
            :disabled="!displayCards.length"
            @click="enterBatchMode"
          >批量删除</el-button>
        </template>
        <template v-else>
          <el-checkbox
            class="batch-all-check"
            :model-value="allSelected"
            :indeterminate="someSelected"
            :disabled="batchDeleting || !displayCards.length"
            @change="toggleSelectAll"
          >全选</el-checkbox>
          <span class="batch-selected-count">已选 {{ selectedIds.length }}</span>
          <el-button
            class="batch-delete-submit"
            size="small"
            type="danger"
            :loading="batchDeleting"
            :disabled="!selectedIds.length || batchDeleting"
            @click="onBatchDelete"
          >删除选中 ({{ selectedIds.length }})</el-button>
          <el-button size="small" :disabled="batchDeleting" @click="exitBatchMode">取消</el-button>
        </template>
      </div>
    </div>

    <!-- 空态：无任务卡时给拖拽引导 -->
    <div v-if="!store.taskCards.length" class="board-empty">
      <div class="board-empty-icon">🧩</div>
      <p class="board-empty-text">拖一个 agent 开始组队</p>
      <p class="board-empty-sub">从左侧工位卡片墙拖 agent 卡片到任务卡上入队，或点击按钮新建任务卡</p>
      <el-button type="primary" plain size="small" @click="onCreate">＋ 新建任务卡</el-button>
    </div>

    <!-- 任务摘要卡列表：单列纵向、随内容自然加长（整页滚动，容器不做内部滚动）；
         点击开抽屉、拖 agent 落卡入队都在 TaskCard 上 -->
    <div v-else class="board-list">
      <!-- 常驻新建放置位（2026-12-16 缺陷修复）：点击开完整表单抽屉，拖 agent 落上直接建卡；
           高亮视觉语言照抄 TaskCard 的 is-dragover（虚线变色框），drop 契约与其一致。
           批量删除模式下隐藏（删除态不让新建/拖拽入队） -->
      <div
        v-if="!batchMode"
        class="new-card-slot"
        :class="{ 'is-dragover': newCardDragover }"
        title="点击打开完整表单，或直接拖 agent 到此快速建卡"
        @click="onCreate"
        @dragover.prevent="newCardDragover = true"
        @dragenter.prevent="newCardDragover = true"
        @dragleave="newCardDragover = false"
        @drop.prevent="onNewCardDrop"
      >
        <span class="new-card-slot-title">＋ 新建任务卡</span>
        <span class="new-card-slot-sub">拖 Agent 到此快速建卡，点击打开完整表单</span>
      </div>
      <!-- 批量删除模式：所有任务卡展开为多行详情卡（TaskCard 内部按 batchMode 展开），右上角勾选框 -->
      <TaskCard
        v-for="card in displayCards"
        :key="card.id"
        :card="card"
        :agent-desc-map="agentDescMap"
        :batch-mode="batchMode"
        :selected="batchMode && selectedIds.includes(card.id)"
        @open="openEditor"
        @save="onSaveCard"
        @toggle-select="toggleSelect(card.id)"
      />
    </div>

    <!-- 编辑抽屉：单一实例复用（每张摘要卡不各挂抽屉），editingCard 数据驱动；
         680px 与 AgentEditor 编辑抽屉同风格；key 按卡 id（新建用 'new'）——
         切换编辑不同卡时强制重建编辑器，草稿不串卡；保存/删除 emit 由本容器中转 -->
    <el-drawer v-model="editorVisible" :title="drawerTitle" size="680px" destroy-on-close>
      <TaskCardEditor
        v-if="editingCard"
        :key="editingCard.id ?? 'new'"
        :card="editingCard"
        :agent-desc-map="agentDescMap"
        :agents="agents"
        @save="onSaveCard"
        @remove="onRemoveCard"
      />
    </el-drawer>
  </div>
</template>

<style scoped>
/* 容器：自然高度随内容加长（2026-12-16 第三轮返工取消一屏锁定，整页滚动） */
.task-board {
  display: flex;
  flex-direction: column;
  background: var(--el-bg-color);
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  padding: 16px;
}

.board-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--el-border-color-lighter);
}

.board-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

/* 头部右侧批量操作区（2026-12-24）：批量删除入口 / 全选 / 已选数 / 删除选中 / 取消 */
.board-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}

.batch-selected-count {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  white-space: nowrap;
}

/* 列表区：单列纵向（2026-12-16 第三轮返工撤销双列 grid），不做内部滚动、随内容加长 */
.board-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 12px;
}

/* 新建放置位（2026-12-16 缺陷修复）：虚线空槽 + muted 文案，常驻列表顶部；整卡可点击 / 可 drop，
   drop 高亮视觉语言照抄 TaskCard 的 is-dragover（虚线变色框），放置提示全态一致 */
.new-card-slot {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 14px 12px;
  border: 1.5px dashed var(--el-border-color);
  border-radius: 8px;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}

.new-card-slot:hover {
  border-color: var(--el-color-primary-light-5);
  background: var(--el-color-primary-light-9);
}

.new-card-slot.is-dragover {
  border: 1.5px dashed var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}

.new-card-slot-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-secondary);
}

.new-card-slot-sub {
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}

/* 空态区：给个最小高度居中（不再 flex:1 撑满固定容器） */
.board-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 48px 16px;
  min-height: 200px;
}

.board-empty-icon {
  font-size: 40px;
  line-height: 1;
}

.board-empty-text {
  margin: 0;
  font-size: 14px;
  color: var(--el-text-color-secondary);
}

.board-empty-sub {
  margin: 0;
  font-size: 12px;
  color: var(--el-text-color-placeholder);
}
</style>
