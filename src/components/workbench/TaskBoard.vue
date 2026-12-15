<!--
  TaskBoard：组队任务栏容器（Task 10）
  - 职责：任务卡列表管理（store.taskCards + 本地未保存占位卡）、新建入口、空态、保存/删除中转
  - 数据链：挂载即 loadTaskboard 拉取（操作驱动刷新、不轮询）；保存/删除后 store 内部重拉保持快照一致
  - 拖拽接收在 TaskCard 槽位区内（本容器不接 drop）；agents props 用于岗位识别、头像配色
    与发起会话的 agent id→name 映射（透传给 TaskCard）
  - 新建：push 本地无 id 空卡（标题默认「新任务」；工位清单里有最高管理员时默认他当队长），
    保存成功后由 saveTaskboard 返回正式卡并移除占位
-->
<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import TaskCard from './TaskCard.vue'
// crownVisible：最高管理员判定纯函数（AvatarIcon 非 setup 块导出，与皇冠徽章/队长标注同一口径）
import { crownVisible } from './AvatarIcon.vue'
import { useOpenCodeStore } from '../../stores/opencode.js'

// agents：工位卡片墙同款清单（WorkbenchPage 传入 mergeAgentView 行，{ id, description, ... }），
// 仅用于任务单岗位识别（agent 名 → description 喂 matchRole）与队员头像岗位配色，不落盘
const props = defineProps({
  agents: { type: Array, default: () => [] }
})

const store = useOpenCodeStore()

// 挂载即拉取任务卡；失败 toast（本地图数据，重试靠刷新页面或再次操作）
onMounted(async () => {
  try {
    await store.loadTaskboard()
  } catch (e) {
    ElMessage.error('加载任务卡失败: ' + e.message)
  }
})

// 队员岗位识别映射：agent 名 → description（matchRole 靠岗位名前缀匹配）
const agentDescMap = computed(() => Object.fromEntries(props.agents.map((a) => [a.id, a.description || ''])))

// 本地未保存占位卡（无 id）：保存成功落盘后从占位列表移除（正式卡已进 store.taskCards）
const unsavedCards = ref([])

// 本地未保存占位卡的稳定递增 uid：v-for key 用它生成（unsaved-${uid}），
// 不依赖列表索引——新建保存成功或删除正式卡使 store.taskCards 长度变化时，
// 占位卡 key 稳定不变，组件不销毁重建，未保存草稿不丢失（uid 为纯前端标识，不进 save RPC 入参）
let unsavedUidSeq = 0

// 新建任务卡：空卡标题默认「新任务」，尚未落盘（保存时校验 title 非空）
// 默认带队：工位 agent 清单（props.agents）里存在最高管理员（id 命中 crownVisible 口径）
// 时，新卡默认拉他当队长并进队员列；清单里没有他则保持空值，不硬编码不存在的名字
function onCreate() {
  const topAdmin = props.agents.find((a) => crownVisible(a.id))?.id ?? ''
  unsavedCards.value.push({
    id: null,
    uid: ++unsavedUidSeq,
    title: '新任务',
    description: '',
    leader: topAdmin,
    members: topAdmin ? [topAdmin] : []
  })
}

// 保存任务卡中转：无 id 新建 / 有 id 更新；成功后清掉对应本地占位卡
async function onSaveCard(input, localCard) {
  try {
    await store.saveTaskboard(input)
    if (!input.id && localCard) {
      unsavedCards.value = unsavedCards.value.filter((c) => c !== localCard)
    }
    ElMessage.success(input.id ? '任务卡已保存' : '任务卡已创建')
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}

// 删除任务卡中转：无 id 本地占位卡直接丢弃；有 id 走 removeTaskboard
// （remove 非幂等：目标不存在插件侧抛错，catch 后 toast 含原因，不假设幂等）
async function onRemoveCard(id, localCard) {
  if (!id) {
    unsavedCards.value = unsavedCards.value.filter((c) => c !== localCard)
    ElMessage.success('已丢弃未保存的任务卡')
    return
  }
  try {
    await store.removeTaskboard(id)
    ElMessage.success('任务卡已删除')
  } catch (e) {
    ElMessage.error('删除失败: ' + e.message)
  }
}
</script>

<template>
  <div class="task-board">
    <!-- 头部：标题 + 新建入口 -->
    <div class="board-head">
      <span class="board-title">组队任务栏</span>
      <el-button type="primary" size="small" @click="onCreate">＋ 新建任务卡</el-button>
    </div>

    <!-- 空态：无任务卡时给拖拽引导 -->
    <div v-if="!store.taskCards.length && !unsavedCards.length" class="board-empty">
      <div class="board-empty-icon">🧩</div>
      <p class="board-empty-text">拖一个 agent 开始组队</p>
      <p class="board-empty-sub">从左侧工位卡片墙拖 agent 卡片进来，或点击按钮新建任务卡</p>
      <el-button type="primary" plain size="small" @click="onCreate">＋ 新建任务卡</el-button>
    </div>

    <!-- 任务卡列表：正式卡（store）在前、本地未保存占位卡在后 -->
    <div v-else class="board-list">
      <TaskCard
        v-for="card in [...store.taskCards, ...unsavedCards]"
        :key="card.id ?? `unsaved-${card.uid}`"
        :card="card"
        :agent-desc-map="agentDescMap"
        :agents="agents"
        @save="(input, local) => onSaveCard(input, local)"
        @remove="(id, local) => onRemoveCard(id, local)"
      />
    </div>
  </div>
</template>

<style scoped>
/* 容器：填满右栏高度，竖排（头部 + 列表滚动） */
.task-board {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-height: 0;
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

/* 列表区：占满剩余高度，内部滚动 */
.board-list {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding-top: 12px;
}

/* 空态区：占满剩余高度居中 */
.board-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 32px 16px;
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
