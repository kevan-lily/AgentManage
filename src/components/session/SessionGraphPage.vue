<!--
  SessionGraphPage：会话全屏关系流程图页（路由 /session-graph?sessionId=xxx）
  - 结构：任务卡片轨道（首席技术官全部任务 + 项目过滤，置于最上方）+
    关系图画布（SessionGraphCanvas 任务级时间线：顶部经 #timeline-meta 插槽展示项目标识与任务说明，
    下接根会话行 + 每个任务一个时间节点 + 下方任务详情卡）+ 状态图例；
    2026-12-24 用户要求：去掉中间的任务标题栏（任务标题 + 首席技术官会话按钮整栏移除）
  - 工作台嵌入（2026-12-23）：传 embedded 属性标记嵌入样式，路由会话参数写入当前工作台路径；
    时间线卡片顶部的「任务说明」点击后在其下方内联面板展开全文（不遮挡画布），再次点击/收起按钮/Esc 收起
  - 状态筛选：顶部四态统计为可点击按钮，点击只看该状态子会话，其余时间站点/明细卡变淡；
    点击「子会话 N」或再次点击已选状态恢复全部
  - 数据：全部走 OpenCode 只读接口（前端 getOpencodeClient）：
    session.get（根会话）/ session.list({ parentID, limit: 100 })（子会话）/
    session.active（运行中映射）/ session.diff（每个子会话的生成文件差异，按 time.updated 缓存）/
    message.list（根会话最新一条带正文消息，随轮询实时更新根会话行；根会话首条用户消息：任务单里的任务描述，
    供顶部「任务说明」；运行中子会话最新消息，供时间线气泡实时展示）
  - 实时性：每 5 秒轮询一次（用户 2026-12-18 拍板，不用事件流）；document.hidden 时跳过；
    请求序号守卫丢弃晚到旧响应；轮询失败保留旧图并在顶部提示「刷新失败，将自动重试」；
    2026-12-25 用户要求：任务卡片轨道（任务栏）不随关系图轮询/切换任务刷新，单独走 5 秒静默定时器
    （loadTaskList + taskPollTimer，失败保留上一轮，用户无感知）
  - 抽屉：点击子会话节点打开 SubSessionDialog 只读抽屉（消息流 + 文件清单）；
    点击首席技术官根节点打开 SessionConversationDrawer 续聊抽屉
    （2026-12-22 用户要求：与首页卡片会话抽屉保持一致，支持消息流、自动刷新、续聊输入与可点选项）；
    2026-12-23 用户要求：点击运行中任务节点旁气泡同样打开 SessionConversationDrawer，
    按气泡所属任务会话自动拉消息并定位到最新一条；
    点文件 chip 弹出 FileDiffDialog
  - 筛选：图谱头顶直接点击切换首席技术官全部任务（2026-12-22 用户要求：时间线看的是这个任务的所有时间轨迹，
    不只是今日任务；不用下拉，不区分是否运行，按最后运行时间倒序；默认展示最近更新的 10 条，其余点击「展开全部」展开）；
    2026-12-23 方案 A 改版：横向任务卡片轨道，卡片含状态竖条 + 活跃子会话岗位色头像卡片 + 标题 + 项目名 + 状态与时间，
    两端箭头控制横滑；展开态改为换行网格展示全部
  - 任务卡片轨道批量删除（2026-12-24 用户要求）：标题行右侧「批量删除」进入批量模式，
    自动展开全部任务（隐藏项目过滤与展开/收起按钮），卡片展开详情并在进入批量模式时抖动一次后静止（reduced-motion 关闭），
    右上角勾选框 / 整卡点击切换勾选、全选、已选数、删除选中(N)、取消；
    删除二次确认（默认取消）后逐个调 client.session.remove 连带删除全部子会话（先删子会话再删任务），
    成功项即时剔除、失败项保留勾选并提示数量；删除当前查看任务时自动切到剩余最近任务，无剩余显示空态
  - 边界：无 sessionId 自动定位默认任务（今日任务优先），无结果显示空态；首屏失败显示错误态 + 重试；无子会话由画布显示空态提示
-->
<template>
  <div class="sg-page" :class="{ 'is-embedded': props.embedded }">
    <!-- 岗位任务筛选（2026-12-21 用户要求，2026-12-22 改为全部时间轨迹；2026-12-24 用户要求移到任务标题栏上方，与标题栏上下对调）：
         2026-12-23 方案 A 改版为横向任务卡片轨道：状态竖条 + 岗位色头像卡片 + 标题 + 项目名 + 状态与时间，
         默认展示最近 10 条、右侧按钮展开全部并改为换行网格，两端箭头控制横向滚动 -->
    <div v-if="trackReady && !emptyAfterBatch" class="sg-task-filter" :class="{ 'is-revealing': trackRevealing }">
      <div class="sg-task-filter-head">
        <i class="sg-task-filter-dot" :style="{ background: CTO_COLOR }" />
        <span class="sg-task-filter-title">首席技术官 · 全部任务</span>
        <span class="sg-task-filter-count">{{ projectFilteredTaskOptions.length }}</span>
        <!-- 右侧操作区（2026-12-24 用户要求）：展开/收起 + 批量删除入口；批量模式换成全选 / 已选数 / 删除选中(N) / 取消 -->
        <div class="sg-task-actions">
          <button
            v-if="projectFilteredTaskOptions.length > TASK_VISIBLE_LIMIT"
            v-show="!batchMode"
            type="button"
            class="sg-task-toggle"
            :aria-expanded="taskExpanded"
            :title="taskExpanded ? '收起任务列表（只看最近 10 条）' : '展开全部 ' + projectFilteredTaskOptions.length + ' 条任务'"
            @click="toggleTaskMore"
          >{{ taskExpanded ? '收起' : '展开全部 ' + projectFilteredTaskOptions.length + ' 条' }}</button>
          <template v-if="!batchMode">
            <el-button
              class="sg-batch-entry"
              size="small"
              type="danger"
              plain
              :icon="Delete"
              :disabled="!projectFilteredTaskOptions.length"
              @click="enterBatchMode"
            >批量删除</el-button>
          </template>
          <template v-else>
            <el-checkbox
              class="sg-batch-all"
              :model-value="allTasksSelected"
              :indeterminate="someTasksSelected"
              :disabled="batchDeleting || !projectFilteredTaskOptions.length"
              @change="toggleTaskSelectAll"
            >全选</el-checkbox>
            <span class="sg-batch-count">已选 {{ batchSelectedIds.length }}</span>
            <el-button
              class="sg-batch-delete"
              size="small"
              type="danger"
              :loading="batchDeleting"
              :disabled="!batchSelectedIds.length || batchDeleting"
              @click="onBatchTaskDelete"
            >删除选中 ({{ batchSelectedIds.length }})</el-button>
            <el-button size="small" :disabled="batchDeleting" @click="exitBatchMode">取消</el-button>
          </template>
        </div>
      </div>
      <!-- 项目过滤（2026-12-23 优化）：按任务卡项目名过滤任务卡片列表；批量模式展示全部任务故隐藏 -->
      <div v-if="taskOptions.length > 0 && !batchMode" class="sg-project-filter">
        <span class="sg-project-filter-label">项目过滤</span>
        <el-select
          v-model="projectFilter"
          size="small"
          class="sg-project-select"
          placeholder="全部项目"
          aria-label="按项目过滤任务"
        >
          <el-option label="全部项目" value="" />
          <el-option v-for="name in projectOptions" :key="name" :label="name" :value="name" />
        </el-select>
      </div>
      <div v-if="taskOptions.length > 0" class="sg-task-track-wrap">
        <button
          v-if="!taskExpanded && canScrollLeft"
          type="button"
          class="sg-task-arrow is-left"
          aria-label="向左滚动任务"
          title="向左滚动"
          @click="scrollTrack(-1)"
        >‹</button>
        <div
          ref="trackRef"
          class="sg-task-track"
          :class="{ 'is-expanded': taskExpanded }"
          role="group"
          aria-label="首席技术官全部任务"
          @scroll.passive="updateTrackArrows"
          @wheel="onTrackWheel"
        >
          <div
            v-for="t in visibleTaskOptions"
            :key="t.id"
            role="button"
            tabindex="0"
            class="sg-task-card"
            :class="['st-' + t.statusKey, { 'is-active': t.id === selectedTaskId, 'is-running': t.running, 'is-batch': batchMode, 'is-selected': batchMode && batchSelectedIds.includes(t.id) }]"
            :aria-pressed="batchMode ? batchSelectedIds.includes(t.id) : t.id === selectedTaskId"
            :title="batchMode ? `勾选「${t.title || '未命名任务'}」以批量删除` : t.title + ' · ' + t.roleLabel + ' · ' + t.metaText + '（点击切换关系图）'"
            @click="onTaskCardClick(t.id)"
            @keydown.enter.prevent="onTaskCardClick(t.id)"
            @keydown.space.prevent="onTaskCardClick(t.id)"
          >
            <span class="sg-task-bar" aria-hidden="true" />
            <div class="sg-task-card-main">
              <RoleAvatar
                class="sg-task-avatar-card"
                :role-key="t.roleKey"
                :agent-name="t.agent"
                :size="40"
              />
              <span class="sg-task-card-body">
                <span class="sg-task-card-title">{{ t.title }}</span>
                <span v-if="t.projectName" class="sg-task-card-project">
                  <el-icon :size="11"><Folder /></el-icon>{{ t.projectName }}
                </span>
                <span class="sg-task-card-meta">
                  <span class="sg-task-pill">{{ t.statusLabel }}</span>
                  <span class="sg-task-card-time">{{ t.timeText }}</span>
                </span>
              </span>
            </div>
            <!-- 批量删除模式（2026-12-24）：右上角勾选框，点击不冒泡触发整卡切换，避免双切换 -->
            <el-checkbox
              v-if="batchMode"
              class="sg-batch-check"
              :model-value="batchSelectedIds.includes(t.id)"
              :aria-label="`选择任务：${t.title || '未命名任务'}`"
              @click.stop
              @change="toggleTaskSelect(t.id)"
            />
            <!-- 批量删除模式：自动展开任务详情（完整标题 / 岗位 / 项目 / 状态时间 / 会话 ID） -->
            <div v-if="batchMode" class="sg-task-card-detail">
              <p class="sg-task-detail-title">{{ t.title || '（无标题）' }}</p>
              <div class="sg-task-detail-line">
                <span class="sg-task-detail-label">岗位</span>
                <span class="sg-task-detail-value">{{ t.roleLabel }}</span>
              </div>
              <div class="sg-task-detail-line">
                <span class="sg-task-detail-label">项目</span>
                <span class="sg-task-detail-value">{{ t.directory || '（未关联项目）' }}</span>
              </div>
              <div class="sg-task-detail-line">
                <span class="sg-task-detail-label">状态</span>
                <span class="sg-task-detail-value">{{ t.statusLabel }}{{ t.timeText ? ' · ' + t.timeText : '' }}</span>
              </div>
              <div class="sg-task-detail-line">
                <span class="sg-task-detail-label">会话</span>
                <span class="sg-task-detail-value">{{ t.id }}</span>
              </div>
              <div class="sg-task-detail-line">
                <span class="sg-task-detail-label">子会话</span>
                <span class="sg-task-detail-value">删除任务时一并删除</span>
              </div>
            </div>
          </div>
        </div>
        <button
          v-if="!taskExpanded && canScrollRight"
          type="button"
          class="sg-task-arrow is-right"
          aria-label="向右滚动任务"
          title="向右滚动"
          @click="scrollTrack(1)"
        >›</button>
        <div v-if="!taskExpanded && canScrollRight" class="sg-task-track-fade" aria-hidden="true" />
      </div>
      <span v-else class="sg-task-filter-hint">暂无首席技术官任务</span>
    </div>

    <!-- 缺少会话标识：自动定位默认任务（运行中首席技术官任务优先，其次最近创建的首席技术官会话） -->
    <div v-if="!sessionId" class="sg-state-card">
      <el-icon v-if="resolving" class="is-loading" :size="24"><Loading /></el-icon>
      <div v-else class="sg-state-icon"><el-icon :size="28"><Connection /></el-icon></div>
      <div class="sg-state-title">
        {{ resolving ? '正在定位首席技术官任务…' : (resolveError ? '默认会话加载失败' : '暂无可查看的首席技术官会话') }}
      </div>
      <div v-if="resolveError && !resolving" class="sg-state-desc">{{ resolveError }}</div>
      <div v-else-if="!resolving" class="sg-state-desc">请先在员工事项中发起或查看首席技术官任务</div>
      <el-button v-if="resolveError && !resolving" size="small" type="primary" @click="resolveDefaultSession">重试</el-button>
      <el-button v-if="!resolving" size="small" @click="goBack">返回上一页</el-button>
    </div>

    <!-- 首屏加载中 -->
    <div v-else-if="!hasLoaded && loading" class="sg-state-card">
      <el-icon class="is-loading" :size="24"><Loading /></el-icon>
      <div class="sg-state-title">正在加载会话关系…</div>
    </div>

    <!-- 首屏加载失败 -->
    <div v-else-if="!hasLoaded && error" class="sg-state-card is-error">
      <div class="sg-state-title">会话关系加载失败</div>
      <div class="sg-state-desc">{{ error }}</div>
      <el-button size="small" type="primary" @click="loadGraph({ initial: true })">重试</el-button>
    </div>

    <!-- 关系流程画布 -->
    <template v-else-if="hasLoaded">
      <div class="sg-canvas-scroll">
        <SessionGraphCanvas
          :graph="graph"
          :status-filter="statusFilter"
          :now="nowTs"
          :root-latest-message="rootLatestMessage"
          :root-context-usage="rootContextUsage"
          :task-recent-messages="taskRecentMessages"
          :task-latest-messages="taskLatestMessages"
          :directory="rootDirectory"
          @open-node="openNode"
          @open-file="openFile"
          @open-bubble="openBubbleSession"
          @select-task="onCanvasSelectTask"
        >
          <!-- 时间线卡片顶部：项目标识 + 任务说明（2026-12-24 用户要求：从任务标题模块移入时间线卡片顶部） -->
          <template #timeline-meta>
            <div class="sg-timeline-meta">
              <span v-if="rootDirName" class="sg-project-badge" :title="'项目：' + rootDirName">
                <el-icon :size="12"><Folder /></el-icon>
                <span class="sg-project-name">{{ rootDirName }}</span>
              </span>
              <!-- 任务说明：点击后在时间线卡片顶部内联展开全文面板（不遮挡画布；无说明时按钮置灰） -->
              <button
                type="button"
                class="sg-task-brief"
                :class="{ 'is-open': taskBriefExpanded, 'is-empty': !taskBrief }"
                :aria-expanded="taskBriefExpanded"
                :disabled="!taskBrief"
                :title="taskBrief ? (taskBriefExpanded ? '点击收起任务说明全文' : '点击展开任务说明全文') : '当前会话暂无任务说明'"
                @click="toggleTaskBrief"
              >
                <span class="sg-task-brief-label">任务说明</span>
                <span class="sg-task-brief-text">{{ taskBriefText }}</span>
                <span class="sg-task-brief-toggle" aria-hidden="true">{{ taskBriefExpanded ? '收起' : '展开' }}</span>
              </button>
            </div>
            <!-- 任务说明全文：点击任务说明条后内联展开，再次点击/收起按钮/Esc 收起，不遮挡关系图画布 -->
            <div v-if="taskBriefExpanded && taskBrief" class="sg-task-brief-panel" role="region" aria-label="任务说明全文">
              <div class="sg-task-brief-panel-head">
                <span class="sg-task-brief-label">任务说明</span>
                <button type="button" class="sg-task-brief-collapse" @click="collapseTaskBrief">收起</button>
              </div>
              <div class="sg-task-brief-full" tabindex="0">{{ taskBrief }}</div>
            </div>
            <!-- 项目文档折叠栏（2026-12-29 用户要求：放在任务说明下方；仅工作台嵌入模式且有项目目录时显示） -->
            <ProjectDocsBar v-if="props.embedded && rootDirectory" class="sg-docs-bar" :directory="rootDirectory" />
          </template>
          <template #root-stats>
            <div v-if="hasLoaded" class="sg-stats" role="group" aria-label="按状态筛选子会话">
              <button
                type="button"
                class="sg-stat sg-stat-total"
                :class="{ 'is-active': statusFilter === 'all' }"
                :aria-pressed="statusFilter === 'all'"
                @click="setStatusFilter('all')"
              >子会话 {{ stats.total }}</button>
              <button
                type="button"
                class="sg-stat st-running"
                :class="{ 'is-active': statusFilter === 'running' }"
                :aria-pressed="statusFilter === 'running'"
                @click="toggleStatusFilter('running')"
              >
                <i class="sg-stat-dot" />{{ GRAPH_STATUS.running.label }} {{ stats.running }}
              </button>
              <button
                type="button"
                class="sg-stat st-completed"
                :class="{ 'is-active': statusFilter === 'completed' }"
                :aria-pressed="statusFilter === 'completed'"
                @click="toggleStatusFilter('completed')"
              >
                <i class="sg-stat-dot" />{{ GRAPH_STATUS.completed.label }} {{ stats.completed }}
              </button>
              <button
                type="button"
                class="sg-stat st-failed"
                :class="{ 'is-active': statusFilter === 'failed' }"
                :aria-pressed="statusFilter === 'failed'"
                @click="toggleStatusFilter('failed')"
              >
                <i class="sg-stat-dot" />{{ GRAPH_STATUS.failed.label }} {{ stats.failed }}
              </button>
              <button
                type="button"
                class="sg-stat st-waiting"
                :class="{ 'is-active': statusFilter === 'waiting' }"
                :aria-pressed="statusFilter === 'waiting'"
                @click="toggleStatusFilter('waiting')"
              >
                <i class="sg-stat-dot" />{{ GRAPH_STATUS.waiting.label }} {{ stats.waiting }}
              </button>
            </div>
          </template>
        </SessionGraphCanvas>
      </div>
      <div class="sg-legend">
        <span class="sg-legend-item"><i class="lg-dot lg-running" />运行中</span>
        <span class="sg-legend-item"><i class="lg-dot lg-completed" />已完成</span>
        <span class="sg-legend-item"><i class="lg-dot lg-failed" />失败 · 节点上下分层排列，头像为执行岗位</span>
        <span class="sg-legend-item"><i class="lg-dot lg-waiting" />等待中</span>
        <span class="sg-legend-item sg-legend-tip">点击任务节点或时间点查看下方任务详情；点击详情卡小眼睛查看任务会话；点击运行中气泡打开会话抽屉并定位当前会话；首席技术官节点状态按该任务最新子会话状态显示，无子会话时按自身状态显示；顶部状态统计可筛选并置灰</span>
      </div>
    </template>

    <!-- 会话抽屉（2026-12-22 用户要求：首席技术官会话续聊抽屉）；
         2026-12-23 用户要求：点击运行中任务气泡同样打开此抽屉，自动定位到气泡对应的任务会话 -->
    <SessionConversationDrawer
      v-model="chatVisible"
      :session-id="chatSessionId"
      :session-title="chatSessionTitle"
      :session-time="chatSessionTime"
      :directory="rootDirectory"
      :leader-name="chatLeaderName"
      :leader-agent-id="chatLeaderAgentId"
      @session-activity="onCtoActivity"
    />
    <!-- 子会话详情弹窗（只读消息流 + 文件清单）；node 取打开时快照，轮询不再扰动弹窗 -->
    <SubSessionDialog v-model="dialogVisible" :node="dialogNode" />
    <!-- 文件差异弹窗（节点文件 chips 触发） -->
    <FileDiffDialog v-model="diffVisible" :file="diffFile" />
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Connection, Delete, Folder, Loading } from '@element-plus/icons-vue'
import { getOpencodeClient } from '../../api/client.js'
import {
  GRAPH_STATUS,
  ROLE_COLORS,
  ROLE_LABELS,
  CTO_AGENT_ID,
  buildSessionGraph,
  buildTaskActiveRoleMap,
  buildTaskLatestChildMap,
  projectNameOfDirectory,
  roleKeyOfAgent,
  attachFiles,
  normalizeFiles,
  toSessionList,
  listAllRoleTasks,
  pickDefaultRoleTask,
  lastMessageOf,
  recentMessagesOf,
  taskBriefOfRows,
  sessionStatusOf,
  formatDuration
} from '../../utils/sessionGraph.js'
import SessionGraphCanvas from './SessionGraphCanvas.vue'
import ProjectDocsBar from './ProjectDocsBar.vue'
import SubSessionDialog from './SubSessionDialog.vue'
import FileDiffDialog from './FileDiffDialog.vue'
import SessionConversationDrawer from '../workbench/SessionConversationDrawer.vue'
import RoleAvatar from '../workbench/RoleAvatar.vue'
import { contextUsageOf } from '../../utils/sessionContext.js'

const props = defineProps({
  // embedded：嵌入工作台模式（标记嵌入样式；路由会话参数写入当前工作台路径）
  embedded: { type: Boolean, default: false }
})

const route = useRoute()
const router = useRouter()

// 轮询周期：用户 2026-12-18 拍板每 5 秒刷新一次
const POLL_MS = 5000
// 子会话拉取上限
const CHILD_LIMIT = 100
// 根会话首条用户消息拉取：只取 1 条（order=asc），解析任务单里的任务描述供顶部「任务说明」
const BRIEF_MSG_LIMIT = '1'
// 根会话最新消息拉取：最近 8 条里取最新带正文的一条（与消息解析口径一致）
const ROOT_MSG_LIMIT = '8'
// 根会话最新会话内容不按字数截断（2026-12-28 用户要求：点击展开需展示全部会话内容；0 表示不截断，折叠态由 CSS 两行截断控制）
const ROOT_MSG_MAX_CHARS = 0
// 运行中任务气泡最新消息：最近 8 条里取最新带正文一条，正文限 160 字（气泡最多展示 3 行）
const RUNNING_MSG_LIMIT = '8'
const RUNNING_MSG_MAX_CHARS = 160
// 选中任务右侧「最近会话」面板：最近 5 条消息，正文摘要最多 160 字（两行截断兜底）
const RECENT_MSG_LIMIT = '5'
const RECENT_MSG_MAX_CHARS = 160
// 任务列表拉取上限：与首页员工事项 loadProjectSessions(500) 同口径，覆盖首席技术官全部任务的时间轨迹
const SESSION_LIMIT = 500
// 子会话 diff 并发受控上限
const DIFF_CONCURRENCY = 6
// 首席技术官岗位主色（筛选条圆点）
const CTO_COLOR = ROLE_COLORS.cto
// 任务胶囊默认展示条数：最近更新的 10 条，其余需点击「点击更多」展开（2026-12-22 用户要求）
const TASK_VISIBLE_LIMIT = 10

// 当前会话标识：query.sessionId（非字符串按缺失处理）
const sessionId = computed(() => {
  const s = route.query.sessionId
  return typeof s === 'string' && s.trim() ? s.trim() : ''
})

const loading = ref(false)
const refreshing = ref(false)
// 无 sessionId 时自动定位默认任务的加载态与失败信息（首页员工事项入口进入）
const resolving = ref(false)
const resolveError = ref('')
const hasLoaded = ref(false)
// 任务卡片轨道就绪标记：首次加载成功置 true 后不再复位，切换任务/关系图 loading 期间任务卡片保持渲染不闪动
const trackReady = ref(false)
// 切换任务时任务卡片轨道重放「从虚到实」淡入动画（不重建 DOM，不丢滚动位置）
const trackRevealing = ref(false)
let trackRevealTimer = null
const error = ref('')
const refreshError = ref('')
const lastRefreshAt = ref(0)
const rootInfo = ref(null)
// 任务栏独立时间基准（随任务栏定时刷新更新，与关系图 nowTs 解耦）
const taskNowTs = ref(Date.now())
// 根会话（首席技术官）最新一条带正文消息：随每轮轮询更新，展示在根会话行
const rootLatestMessage = ref(null)
// 根会话上下文用量（2026-12-29 用户要求：首席技术官任务卡片整卡作进度条按百分比渐变展示）
const rootContextUsage = ref({ used: 0, limit: 0, percent: 0, ratio: 0, level: 0, exceeded: false, model: '' })
// 模型窗口上限列表（client.model.list，首次加载后缓存复用，供 contextUsageOf 查 limit.context）
const modelList = ref([])
// 运行中子会话最新一条带正文消息映射：{ [sessionID]: message|null }，随轮询实时更新时间线气泡
const taskLatestMessages = ref({})
// 选中任务最近 5 条会话消息映射：{ [sessionID]: { loading, loaded, error, list } }（画布 select-task 触发拉取）
const taskRecentMessages = ref({})
// 画布当前选中任务会话 id：轮询时据此刷新运行中任务的最近会话
const selectedCanvasTaskId = ref('')
const childrenRaw = ref([])
const allSessions = ref([])
const activeMap = ref({})
// 任务卡片轨道专用活跃映射（任务栏单独 5 秒定时刷新，与关系图 activeMap 解耦，切换任务不重拉任务栏）
const taskActiveMap = ref({})
// 当前会话任务说明（根会话首条用户消息里的任务描述）：按会话 id 缓存，取到后不再重复拉取
const taskBrief = ref('')
// 任务说明已取到的会话 id（空串 = 尚未取到有效内容，下轮轮询继续尝试）
let taskBriefSessionId = ''
// 任务说明全文面板是否展开（点击任务说明条切换；不遮画布的顶栏下方内联面板）
const taskBriefExpanded = ref(false)
const filesById = ref({})
const nowTs = ref(Date.now())
// 子会话状态筛选（顶部四态统计点击切换）：'all' | 'running' | 'completed' | 'failed' | 'waiting'
const statusFilter = ref('all')

// 弹窗状态
const dialogVisible = ref(false)
const dialogNode = ref(null)
const diffVisible = ref(false)
const diffFile = ref(null)
// 会话抽屉开关与目标（2026-12-23 扩展：气泡点击也可打开）
const chatVisible = ref(false)
// 抽屉目标子会话节点快照：null = 根会话（首席技术官）；非空 = 被点击气泡对应的任务会话
const chatNode = ref(null)
// 任务卡片是否展开全部（默认只展示最近更新的 10 条，展开后换行网格展示全部）
const taskExpanded = ref(false)
// 项目过滤：空串 = 全部项目；选项取当前任务列表里出现过的项目名
const projectFilter = ref('')
// 任务卡片轨道滚动状态：左/右箭头按该方向是否可滚动显示
const trackRef = ref(null)
const canScrollLeft = ref(false)
const canScrollRight = ref(false)

// ===== 任务卡片轨道批量删除（2026-12-24 v1.9 用户要求）：右上角入口 → 展开全部任务 + 抖动 + 勾选框 → 二次确认删除 =====
// 批量模式开关
const batchMode = ref(false)
// 批量模式勾选的任务会话 id 列表
const batchSelectedIds = ref([])
// 删除进行中：禁用勾选/取消/按钮并防连点
const batchDeleting = ref(false)
// 进入批量模式前的展开态与项目过滤值：退出批量模式时恢复
const taskExpandedBeforeBatch = ref(false)
const projectFilterBeforeBatch = ref('')
// 批量删除把全部任务删光后置真：不再自动定位默认任务，直接显示空态
const emptyAfterBatch = ref(false)
// 全选态：当前展示列表非空且全部勾选
const allTasksSelected = computed(() => {
  const list = projectFilteredTaskOptions.value
  return list.length > 0 && list.every((t) => batchSelectedIds.value.includes(t.id))
})
// 半选态：有勾选但未全选（el-checkbox indeterminate）
const someTasksSelected = computed(() => batchSelectedIds.value.length > 0 && !allTasksSelected.value)

// 请求序号守卫：切会话或新请求发出后，旧响应丢弃
let reqSeq = 0
// 当前是否有请求在途（防止轮询与手动刷新叠加）
let busy = false
// 轮询定时器
let pollTimer = null
// 任务卡片轨道独立刷新定时器（每 5 秒静默刷新任务栏，不随关系图切换/轮询联动）
let taskPollTimer = null
// 任务栏刷新请求序号守卫：晚到的旧响应不覆盖新结果
let taskListSeq = 0
// 子会话文件差异缓存：id -> { updated, files }（仅成功结果入缓存，失败下次重试）
const filesCache = new Map()

// 关系图数据：根节点 + 子节点（含状态、耗时、文件）
const graph = computed(() => {
  const base = buildSessionGraph({
    root: rootInfo.value,
    children: childrenRaw.value,
    activeMap: activeMap.value,
    now: nowTs.value
  })
  return attachFiles(base, filesById.value)
})

const rootNode = computed(() => graph.value.root)

// 任务说明正文：当前会话首条用户消息里的任务描述，未取到显示占位
const taskBriefText = computed(() => taskBrief.value || '暂无任务说明')

const stats = computed(() => graph.value.stats || { total: 0, running: 0, completed: 0, failed: 0, waiting: 0 })

// 首席技术官全部任务（2026-12-22 用户要求：时间线看的是这个任务的所有时间轨迹，不只是今日任务）：
// 不限时间范围，不区分是否运行，只按最后运行时间（updated 优先，回退 created）倒序
const roleTasks = computed(() => listAllRoleTasks(
  allSessions.value,
  taskActiveMap.value,
  CTO_AGENT_ID,
  taskNowTs.value
))

// 任务活跃子会话岗位映射：任务卡头像展示该任务活跃子会话的岗位，无子会话时回退任务自身岗位
const activeRoleByTask = computed(() => buildTaskActiveRoleMap(allSessions.value, taskActiveMap.value))

// 任务最新子会话映射（2026-12-25 用户要求：任务栏任务状态按该任务最新子会话状态显示）
const taskLatestChildMap = computed(() => buildTaskLatestChildMap(allSessions.value, taskActiveMap.value, taskNowTs.value))

// 任务头像岗位 key：优先活跃子会话岗位，其次任务自身 agent 岗位，兜底首席技术官
function taskRoleKeyOf(task) {
  const id = task && typeof task.id === 'string' ? task.id : ''
  const map = activeRoleByTask.value
  if (id && map && map[id] && map[id].roleKey) return map[id].roleKey
  return roleKeyOfAgent(task && task.agent) || 'cto'
}

// 根任务复合状态 → 卡片四态样式 key（executing / dispatching 归入 running）
function statusKeyOfRoot(status) {
  if (status === 'running' || status === 'executing' || status === 'dispatching') return 'running'
  return GRAPH_STATUS[status] ? status : 'waiting'
}

// 任务卡片候选：全部首席技术官任务按最后运行时间倒序；当前查看的任务不在列表时也按活动时间并入，避免选中项空白。
// 2026-12-23 方案 A：新增 statusKey / statusLabel / timeText / directory / projectName / roleKey / roleLabel
// 2026-12-25 用户要求：任务栏任务状态按该任务最新子会话状态显示（无子会话时回退任务自身状态）
// 2026-12-28 修正：任务自身（首席技术官会话）仍在运行/失败/等待时以自身状态为准，仅自身已完成时才按最新子会话状态显示
const taskOptions = computed(() => {
  const childMap = taskLatestChildMap.value
  const options = roleTasks.value.map((t) => {
    const child = childMap[t.id] || null
    const childStatus = child && GRAPH_STATUS[child.status] ? child.status : ''
    const rootDone = t.status === 'completed'
    // 仅根任务自身已完成时才采用最新子会话状态；根任务自身状态优先
    const effStatus = rootDone ? (childStatus || t.status) : t.status
    const running = effStatus === 'running' || effStatus === 'executing'
    const roleKey = taskRoleKeyOf(t)
    const directory = typeof t.directory === 'string' ? t.directory : ''
    const durationMs = !rootDone && running ? t.durationMs : (childStatus && running ? child.durationMs : t.durationMs)
    const label = GRAPH_STATUS[effStatus]?.label || t.statusLabel
    return {
      id: t.id,
      title: t.title,
      agent: typeof t.agent === 'string' ? t.agent : '',
      running,
      hasLatestChild: !!childStatus,
      statusKey: statusKeyOfRoot(effStatus),
      statusLabel: running ? '执行中' : label,
      timeText: running
        ? (durationMs !== null ? `已运行 ${formatDuration(durationMs)}` : '执行中')
        : formatTaskTime(t.activityAt),
      activityAt: t.activityAt,
      directory,
      projectName: projectNameOfDirectory(directory),
      roleKey,
      roleLabel: ROLE_LABELS[roleKey] || ROLE_LABELS.generic,
      metaText: running
        ? (durationMs !== null ? `执行中 · 已运行 ${formatDuration(durationMs)}` : '执行中')
        : `${label} · ${formatTaskTime(t.activityAt)}`
    }
  })
  const root = rootNode.value
  const rootId = root && typeof root.id === 'string' ? root.id : ''
  // 2026-12-23：首席技术官根任务展示复合状态（执行中 / 下发任务执行中 / 已完成）
  const rootStatus = root ? (root.ctoStatus || root.status) : ''
  const rootLabel = GRAPH_STATUS[rootStatus]?.label || ''
  const rootBusy = rootStatus === 'running' || rootStatus === 'executing' || rootStatus === 'dispatching'
  if (root && rootId && rootLabel) {
    const hit = options.find((o) => o.id === rootId)
    // 有最新子会话时已按子会话状态显示，不再用根复合状态覆盖
    if (hit && !hit.hasLatestChild) {
      hit.running = rootBusy
      hit.statusKey = statusKeyOfRoot(rootStatus)
      hit.statusLabel = rootLabel
      hit.timeText = rootBusy
        ? (typeof root.durationMs === 'number' && Number.isFinite(root.durationMs)
          ? `已运行 ${formatDuration(root.durationMs)}`
          : '执行中')
        : formatTaskTime(hit.activityAt)
      hit.metaText = `${rootLabel} · ${formatTaskTime(hit.activityAt)}`
    }
  }
  if (root && rootId && root.roleKey === 'cto' && !options.some((o) => o.id === rootId)) {
    const rootChild = childMap[rootId] || null
    const rootChildStatus = rootChild && GRAPH_STATUS[rootChild.status] ? rootChild.status : ''
    // 仅根任务自身已完成时才采用最新子会话状态；根任务自身运行/失败/等待时以自身复合状态为准
    const useChild = root.status === 'completed' && !!rootChildStatus
    const running = useChild ? rootChildStatus === 'running' : rootBusy
    const statusLabel = useChild
      ? (running ? '执行中' : GRAPH_STATUS[rootChildStatus].label)
      : (rootLabel || '等待中')
    const activityAt = typeof root.updated === 'number' && Number.isFinite(root.updated)
      ? root.updated
      : (typeof root.created === 'number' && Number.isFinite(root.created) ? root.created : 0)
    const directory = rootDirectory.value
    const roleKey = taskRoleKeyOf({ id: rootId, agent: root.agent })
    options.push({
      id: rootId,
      title: root.title,
      agent: typeof root.agent === 'string' ? root.agent : '',
      running,
      statusKey: useChild ? rootChildStatus : statusKeyOfRoot(rootStatus),
      statusLabel,
      timeText: '当前查看',
      activityAt,
      directory,
      projectName: projectNameOfDirectory(directory),
      roleKey,
      roleLabel: ROLE_LABELS[roleKey] || ROLE_LABELS.generic,
      metaText: `当前查看 · ${statusLabel}`
    })
    options.sort((a, b) => {
      if (a.activityAt !== b.activityAt) return b.activityAt - a.activityAt
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0
    })
  }
  return options
})

// 项目下拉选项：去重排序当前任务列表里出现过的项目名（无目录的任务不产生空选项）
const projectOptions = computed(() => {
  const seen = new Set()
  const list = []
  for (const t of taskOptions.value) {
    const name = t.projectName
    if (name && !seen.has(name)) {
      seen.add(name)
      list.push(name)
    }
  }
  return list.sort((a, b) => a.localeCompare(b, 'zh-CN'))
})

// 项目过滤后的任务列表：空串展示全部，否则按任务卡项目名精确匹配
const projectFilteredTaskOptions = computed(() => {
  const key = projectFilter.value
  if (!key) return taskOptions.value
  return taskOptions.value.filter((t) => t.projectName === key)
})

// 项目选项变化（任务列表刷新）时：已选项目不再存在则恢复全部项目
watch(projectOptions, (opts) => {
  if (projectFilter.value && !opts.includes(projectFilter.value)) projectFilter.value = ''
})

// 默认只展示最近更新的 10 条任务卡片，其余点「展开全部」展开（2026-12-22 用户要求，2026-12-23 改版保留）
// 当前查看的任务不在前 10 条时，保留它并替换最后一条，保证选中项始终可见
const visibleTaskOptions = computed(() => {
  const list = projectFilteredTaskOptions.value
  if (taskExpanded.value || list.length <= TASK_VISIBLE_LIMIT) return list
  const head = list.slice(0, TASK_VISIBLE_LIMIT)
  const sid = selectedTaskId.value
  if (!sid || head.some((o) => o.id === sid)) return head
  const active = list.find((o) => o.id === sid)
  return active ? head.slice(0, TASK_VISIBLE_LIMIT - 1).concat(active) : head
})

// 任务卡片步进宽度：实测首张卡片宽 + 间距 8；无卡片时回退 220 + 8
function taskCardStep() {
  const el = trackRef.value
  const first = el && typeof el.querySelector === 'function' ? el.querySelector('.sg-task-card') : null
  const width = first && Number.isFinite(first.offsetWidth) && first.offsetWidth > 0 ? first.offsetWidth : 220
  return width + 8
}

// 计算左右箭头显隐：依据实际 scrollLeft 与内容宽度，无溢出时都不显示
function updateTrackArrows() {
  const el = trackRef.value
  if (!el) return
  canScrollLeft.value = el.scrollLeft > 1
  canScrollRight.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 1
}

// 箭头点击：按一张卡片宽度步进滚动；prefers-reduced-motion 下关闭平滑动画
function scrollTrack(dir) {
  const el = trackRef.value
  if (!el) return
  const reduce = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  el.scrollBy({ left: dir * taskCardStep(), behavior: reduce ? 'auto' : 'smooth' })
}

// 折叠态滚轮横滑：竖向滚轮在可横向溢出时转为横向滚动（原生横向滚动交给浏览器）
function onTrackWheel(e) {
  if (taskExpanded.value) return
  const el = trackRef.value
  if (!el || el.scrollWidth <= el.clientWidth) return
  if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return
  el.scrollLeft += e.deltaY
  if (typeof e.preventDefault === 'function') e.preventDefault()
}

// 把当前选中任务卡片滚入可视区（已可见时不滚动）
function scrollActiveCardIntoView() {
  const el = trackRef.value
  if (!el || typeof el.querySelector !== 'function') return
  const active = el.querySelector('.sg-task-card.is-active')
  if (active && typeof active.scrollIntoView === 'function') {
    active.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
}

// 切换任务重放任务卡片淡入（从虚到实）：先移除类让浏览器重新识别 animation，再下一帧加回
function replayTrackReveal() {
  trackRevealing.value = false
  if (trackRevealTimer) clearTimeout(trackRevealTimer)
  nextTick(() => {
    trackRevealing.value = true
    trackRevealTimer = setTimeout(() => {
      trackRevealing.value = false
      trackRevealTimer = null
    }, 520)
  })
}

// 切换任务列表展开 / 收起：收起后恢复单行轨道并同步箭头状态与选中项可见
function toggleTaskMore() {
  taskExpanded.value = !taskExpanded.value
  nextTick(() => {
    updateTrackArrows()
    scrollActiveCardIntoView()
  })
}

// 最后运行时间展示（MM-DD HH:mm）
function formatTaskTime(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return ''
  const d = new Date(ts)
  const pad = (n) => String(n).padStart(2, '0')
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}

// 当前选中的任务标识：仅当路由会话命中候选时才回显，否则显示占位提示
const selectedTaskId = computed(() => {
  const sid = sessionId.value
  if (!sid) return ''
  return taskOptions.value.some((o) => o.id === sid) ? sid : ''
})

// 写入选中的会话 id 到路由 query（replace 不污染返回历史）：
// 嵌入工作台时写当前工作台路径并保留其它 query；独立页写 /session-graph
function replaceSessionQuery(id) {
  const path = props.embedded ? route.path : '/session-graph'
  router.replace({ path, query: { ...route.query, sessionId: id } })
}

// 展开/收起任务说明全文：无任务说明时不展开（按钮已置灰）
function toggleTaskBrief() {
  if (!taskBrief.value) return
  taskBriefExpanded.value = !taskBriefExpanded.value
}

function collapseTaskBrief() {
  taskBriefExpanded.value = false
}

// 切换筛选任务：写入路由 query（replace 不污染返回历史），由 watch(sessionId) 重置并重载关系图
function onPickTask(id) {
  if (typeof id !== 'string' || !id || id === sessionId.value) return
  replaceSessionQuery(id)
}

// 任务卡片点击：批量模式只切换勾选（不切关系图）；普通模式照旧切换关系图任务
function onTaskCardClick(id) {
  if (batchMode.value) {
    toggleTaskSelect(id)
    return
  }
  onPickTask(id)
}

// 进入批量模式：清空勾选、记住原展开/项目过滤状态；自动展示全部任务（隐藏项目过滤并强制展开全部）
function enterBatchMode() {
  if (!taskOptions.value.length) return
  taskExpandedBeforeBatch.value = taskExpanded.value
  projectFilterBeforeBatch.value = projectFilter.value
  projectFilter.value = ''
  taskExpanded.value = true
  batchSelectedIds.value = []
  emptyAfterBatch.value = false
  batchMode.value = true
}

// 退出批量模式：删除进行中不允许退出；退出清空勾选并恢复进入前的展开与项目过滤状态
function exitBatchMode() {
  if (batchDeleting.value) return
  batchMode.value = false
  batchSelectedIds.value = []
  taskExpanded.value = taskExpandedBeforeBatch.value
  projectFilter.value = projectFilterBeforeBatch.value
}

// 勾选/取消单个任务（整卡点击与右上角勾选框共用，避免双切换口径不一致）
function toggleTaskSelect(id) {
  if (typeof id !== 'string' || !id) return
  const idx = batchSelectedIds.value.indexOf(id)
  if (idx >= 0) batchSelectedIds.value.splice(idx, 1)
  else batchSelectedIds.value.push(id)
}

// 全选/取消全选：只对当前展示列表（批量模式即全部任务）生效
function toggleTaskSelectAll(checked) {
  if (checked === false) batchSelectedIds.value = []
  else batchSelectedIds.value = projectFilteredTaskOptions.value.map((t) => t.id).filter(Boolean)
}

// 删除单个任务及其全部子会话：先逐个删除子会话（parentID=任务 id），全部成功后再删任务本身；
// 已成功删除的 id 实时记入 removedIds，供上层从本地列表剔除（子会话删除中途失败时已删子会话仍剔除）
async function removeTaskWithChildren(client, taskId, removedIds) {
  const childrenRes = await client.session.list({ parentID: taskId, limit: CHILD_LIMIT })
  const childIds = toSessionList(childrenRes)
    .map((s) => (s && typeof s.id === 'string' ? s.id : ''))
    .filter((id) => id && id !== taskId)
  for (const childId of childIds) {
    await client.session.remove({ sessionID: childId })
    removedIds.push(childId)
  }
  await client.session.remove({ sessionID: taskId })
  removedIds.push(taskId)
}

// 批量删除任务：二次确认（默认取消，ESC/遮罩关闭不删除）→ 逐个连带删除子会话与任务本身；
// 成功项即时从本地列表剔除，失败项保留勾选便于重试并提示数量；全部成功退出批量模式；
// 当前查看任务被删时自动切到剩余最近任务，无剩余则清空路由会话并显示空态
async function onBatchTaskDelete() {
  if (batchDeleting.value) return
  const ids = batchSelectedIds.value.filter(Boolean)
  if (!ids.length) return
  try {
    await ElMessageBox.confirm(
      `确定删除选中的 ${ids.length} 个任务？删除后不可恢复，其全部子会话会一并删除。`,
      '批量删除任务',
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
  const removedIds = []
  try {
    const client = await getOpencodeClient()
    for (const id of ids) {
      try {
        await removeTaskWithChildren(client, id, removedIds)
        succeeded.push(id)
      } catch (e) {
        failed.push({ id, message: e?.message || String(e) })
      }
    }
  } catch (e) {
    // 客户端不可用：全部勾选记为失败
    const msg = e?.message || String(e)
    for (const id of ids) {
      if (!succeeded.includes(id) && !failed.some((f) => f.id === id)) failed.push({ id, message: msg })
    }
  } finally {
    batchDeleting.value = false
  }

  // 本地即时剔除已删除的任务与会话，并关闭指向已删会话的弹窗/抽屉
  if (removedIds.length) {
    const dead = new Set(removedIds)
    allSessions.value = allSessions.value.filter((s) => !dead.has(s.id))
    childrenRaw.value = childrenRaw.value.filter((c) => !dead.has(c.id))
    if (dialogNode.value && dead.has(dialogNode.value.id)) {
      dialogVisible.value = false
      dialogNode.value = null
    }
    if (chatNode.value && dead.has(chatNode.value.id)) {
      chatVisible.value = false
      chatNode.value = null
    }
  }

  // 当前查看任务被删：自动切到剩余最近任务；无剩余清空路由会话，显示空态（不再自动定位）
  const currentId = sessionId.value
  if (currentId && removedIds.includes(currentId)) {
    const remaining = listAllRoleTasks(allSessions.value, taskActiveMap.value, CTO_AGENT_ID, Date.now())
    if (remaining.length) {
      replaceSessionQuery(remaining[0].id)
    } else {
      emptyAfterBatch.value = true
      const path = props.embedded ? route.path : '/session-graph'
      const query = { ...route.query }
      delete query.sessionId
      router.replace({ path, query })
    }
  }

  // 全部成功：toast + 退出批量模式并恢复进入前状态
  if (!failed.length) {
    ElMessage.success(`已删除 ${succeeded.length} 个任务`)
    if (batchMode.value) exitBatchMode()
    return
  }

  // 部分失败：保留批量模式，勾选收敛为仍在列表中的失败项
  const remainIds = new Set(taskOptions.value.map((t) => t.id))
  const failedInList = failed.map((f) => f.id).filter((id) => remainIds.has(id))
  batchSelectedIds.value = failedInList
  if (!taskOptions.value.length && batchMode.value) exitBatchMode()
  if (!succeeded.length) {
    ElMessage.error(`删除失败：${failed.length} 个任务未删除（${failed[0].message}）`)
  } else {
    ElMessage.warning(`已删除 ${succeeded.length} 个，${failedInList.length || failed.length} 个删除失败`)
  }
}
// 状态筛选：点击某状态只看该状态子会话，再次点击已选状态恢复全部
function toggleStatusFilter(status) {
  if (!GRAPH_STATUS[status]) return
  statusFilter.value = statusFilter.value === status ? 'all' : status
}

// 恢复显示全部子会话
function setStatusFilter(status) {
  statusFilter.value = GRAPH_STATUS[status] ? status : 'all'
}
// 根会话项目目录（完整路径，兼容字符串与对象两种 location 形状）
const rootDirectory = computed(() => {
  const loc = rootInfo.value?.location
  const dir = typeof loc === 'string' ? loc : (loc && typeof loc === 'object' ? (loc.directory || '') : '')
  return typeof dir === 'string' ? dir : ''
})
const rootDirName = computed(() => projectNameOfDirectory(rootDirectory.value))

// 首席技术官会话按钮可用的根会话 id：仅根节点为首席技术官且 id 非空时可用
const ctoChatSessionId = computed(() => {
  const r = rootNode.value
  if (!r || r.roleKey !== 'cto' || typeof r.id !== 'string' || !r.id) return ''
  return r.id
})

// 会话抽屉当前会话标识：气泡目标非空取子会话 id，否则取首席技术官根会话 id
const chatSessionId = computed(() => {
  const n = chatNode.value
  if (n && typeof n.id === 'string' && n.id) return n.id
  return ctoChatSessionId.value
})

// 会话抽屉标题：气泡目标标题，否则根会话标题
const chatSessionTitle = computed(() => {
  const n = chatNode.value
  if (n) return typeof n.title === 'string' ? n.title : ''
  return rootNode.value ? rootNode.value.title : ''
})

// 会话抽屉发起时间：气泡目标派发时刻，否则根会话创建时间
const chatSessionTime = computed(() => {
  const n = chatNode.value
  if (n) return Number.isFinite(n.created) ? n.created : 0
  return rootNode.value && Number.isFinite(rootNode.value.created) ? rootNode.value.created : 0
})

// 会话抽屉队长展示名：气泡目标显示执行岗位 agent，根会话显示首席技术官
const chatLeaderName = computed(() => {
  const n = chatNode.value
  if (n) return n.agent || n.roleLabel || ''
  return '首席技术官'
})

// 会话抽屉队长 agent id：气泡目标取节点 agent，根会话取首席技术官 id
const chatLeaderAgentId = computed(() => {
  const n = chatNode.value
  if (n && typeof n.agent === 'string' && n.agent) return n.agent
  return CTO_AGENT_ID
})

// 打开首席技术官会话抽屉（chatNode 置空保证目标是根会话）
function openCtoChat() {
  if (!ctoChatSessionId.value) return
  chatNode.value = null
  chatVisible.value = true
}

// 点击运行中任务气泡：记录目标子会话快照并打开抽屉，抽屉按该 sessionId 自动拉消息并定位到最新一条
function openBubbleSession(node) {
  if (!node || typeof node.id !== 'string' || !node.id) return
  chatNode.value = snapshotNode(node)
  chatVisible.value = true
}

// 续聊抽屉发送成功并重拉消息后立刻刷新根会话最新消息，不必等下一轮 5 秒轮询
function onCtoActivity(payload) {
  if (!payload || payload.sessionID !== ctoChatSessionId.value) return
  loadGraph()
}

// 弹窗绑定节点：打开时保存快照，避免每 5 秒轮询替换 node 引用影响弹窗内容与滚动位置
function snapshotNode(node) {
  if (!node || typeof node !== 'object') return node
  return {
    ...node,
    files: Array.isArray(node.files) ? [...node.files] : []
  }
}

function clockOf(ts) {
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return ''
  return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false })
}

// 返回上一页：无历史时回工作台
function goBack() {
  if (window.history.length > 1) router.back()
  else router.push('/workbench')
}

// 拉取单个子会话文件差异：time.updated 未变且已有缓存时复用；失败保留旧缓存并在下次重试
async function fetchChildFiles(client, child) {
  const id = child.id
  const updated = child?.time?.updated
  const cached = filesCache.get(id)
  if (cached && cached.updated === updated) return cached.files
  try {
    const res = await client.session.diff({ sessionID: id })
    const files = normalizeFiles(res)
    filesCache.set(id, { updated, files })
    return files
  } catch (e) {
    console.warn('[SessionGraphPage] 子会话文件差异读取失败:', id, e?.message || e)
    return cached ? cached.files : []
  }
}

// 并发受控拉取全部子会话文件差异（最多 DIFF_CONCURRENCY 路）
async function loadChildFiles(client, children, seq) {
  const target = children.filter((c) => c && typeof c.id === 'string' && c.id)
  const map = {}
  let cursor = 0
  const workerCount = Math.min(DIFF_CONCURRENCY, target.length)
  const workers = []
  for (let w = 0; w < workerCount; w += 1) {
    workers.push((async () => {
      while (cursor < target.length) {
        const child = target[cursor]
        cursor += 1
        const files = await fetchChildFiles(client, child)
        if (seq !== reqSeq) return
        map[child.id] = files
      }
    })())
  }
  await Promise.all(workers)
  return map
}

// 并发拉取运行中子会话的最新一条会话内容（时间线气泡用）：
// 每任务拉最近 8 条倒序消息 → lastMessageOf 选最新带正文一条；单任务失败保留上一轮内容，下次轮询重试
async function loadRunningTaskMessages(client, runningChildren, seq) {
  const map = {}
  const targets = runningChildren.filter((c) => c && typeof c.id === 'string' && c.id)
  if (targets.length === 0) return map
  await Promise.all(targets.map(async (child) => {
    try {
      const r = await client.message.list({ sessionID: child.id, limit: RUNNING_MSG_LIMIT, order: 'desc' })
      if (seq !== reqSeq) return
      const rows = Array.isArray(r?.data) ? r.data : (Array.isArray(r) ? r : [])
      map[child.id] = lastMessageOf(rows, RUNNING_MSG_MAX_CHARS)
    } catch (e) {
      console.warn('[SessionGraphPage] 运行中任务最新消息读取失败:', child.id, e?.message || e)
      const prev = taskLatestMessages.value ? taskLatestMessages.value[child.id] : null
      if (prev) map[child.id] = prev
    }
  }))
  return map
}

// 拉取选中任务的最近 5 条会话消息（右侧「最近会话」面板）：
// 已完成任务命中成功缓存不重复请求；运行中任务由轮询 force 刷新；失败给出可重试错误
async function loadTaskRecentMessages(id, { force = false } = {}) {
  const sid = typeof id === 'string' ? id : ''
  if (!sid) return
  const prev = taskRecentMessages.value ? taskRecentMessages.value[sid] : null
  if (!force && prev && prev.loaded && !prev.error) return
  if (prev && prev.loading) return
  taskRecentMessages.value = {
    ...taskRecentMessages.value,
    [sid]: { loading: true, loaded: !!prev?.loaded, error: '', list: prev?.list || [] }
  }
  try {
    const client = await getOpencodeClient()
    const r = await client.message.list({ sessionID: sid, limit: RECENT_MSG_LIMIT, order: 'desc' })
    const rows = Array.isArray(r?.data) ? r.data : (Array.isArray(r) ? r : [])
    const list = recentMessagesOf(rows, RECENT_MSG_MAX_CHARS, Number(RECENT_MSG_LIMIT))
    // 会话已切走或状态已重置：丢弃过期响应
    if (!taskRecentMessages.value || !Object.prototype.hasOwnProperty.call(taskRecentMessages.value, sid)) return
    taskRecentMessages.value = {
      ...taskRecentMessages.value,
      [sid]: { loading: false, loaded: true, error: '', list }
    }
  } catch (e) {
    console.warn('[SessionGraphPage] 选中任务最近会话读取失败:', sid, e?.message || e)
    if (!taskRecentMessages.value || !Object.prototype.hasOwnProperty.call(taskRecentMessages.value, sid)) return
    taskRecentMessages.value = {
      ...taskRecentMessages.value,
      [sid]: { loading: false, loaded: !!prev?.loaded, error: '消息加载失败：' + (e?.message || e), list: prev?.list || [] }
    }
  }
}

// 画布选中任务变化：记录选中会话 id 并拉取该任务最近 5 条会话消息
function onCanvasSelectTask(node) {
  const id = node && typeof node.id === 'string' ? node.id : ''
  selectedCanvasTaskId.value = id
  if (id) loadTaskRecentMessages(id)
}

// 拉取关系图数据（首屏 / 轮询 / 手动刷新共用）：失败时首屏展示错误态，轮询保留旧图
async function loadGraph({ initial = false, manual = false } = {}) {
  const sid = sessionId.value
  if (!sid) return
  if (busy && !initial) return
  const seq = ++reqSeq
  busy = true
  if (initial) {
    loading.value = true
    error.value = ''
  }
  if (manual) refreshing.value = true
  try {
    const client = await getOpencodeClient()
    // 任务卡片轨道（首席技术官 · 全部任务）不随关系图加载 / 切换任务重拉：
    // 改由独立定时器 loadTaskList 每 5 秒静默刷新，切换任务卡时任务栏数据保持不动
    // 根会话最新消息：失败时保留上一轮结果，不拖垮关系图
    const rootMsgPromise = client.message.list({ sessionID: sid, limit: ROOT_MSG_LIMIT, order: 'desc' }).catch((e) => {
      console.warn('[SessionGraphPage] 根会话最新消息读取失败:', e?.message || e)
      return null
    })
    // 任务说明：根会话首条用户消息只取一次并缓存；尚未取到（含新会话刚创建）时每轮重试，失败保留旧值
    const briefPromise = (taskBriefSessionId !== sid || !taskBrief.value)
      ? client.message.list({ sessionID: sid, limit: BRIEF_MSG_LIMIT, order: 'asc' }).catch((e) => {
          console.warn('[SessionGraphPage] 根会话首条用户消息读取失败，任务说明暂缺:', e?.message || e)
          return null
        })
      : Promise.resolve(null)
    // 模型列表：只拉一次并缓存，失败保持空列表（窗口未知时不展示百分比进度）
    const modelListPromise = modelList.value.length > 0
      ? Promise.resolve(modelList.value)
      : client.model.list().then((r) => {
          const list = Array.isArray(r?.data) ? r.data : []
          if (list.length > 0) modelList.value = list
          return modelList.value
        }).catch(() => [])
    const [rootRes, childrenRes, activeRes, rootMsgRes, briefRes, modelsRes] = await Promise.all([
      client.session.get({ sessionID: sid }),
      client.session.list({ parentID: sid, limit: CHILD_LIMIT }),
      client.session.active(),
      rootMsgPromise,
      briefPromise,
      modelListPromise
    ])
    if (seq !== reqSeq || sessionId.value !== sid) return
    const root = rootRes?.data ?? rootRes
    const children = Array.isArray(childrenRes?.data)
      ? childrenRes.data
      : (Array.isArray(childrenRes) ? childrenRes : [])
    const active = activeRes?.data ?? activeRes

    // 文件差异：并发受控 + 缓存复用（根会话与子会话都挂差异，根节点点击查看时可见文件清单）
    const rootForFiles = root && typeof root === 'object' && typeof root.id === 'string' ? root : { id: sid }
    // 运行中子会话（与图谱节点状态同一 sessionStatusOf 口径）：拉取最新消息供时间线气泡实时展示
    const runningChildren = children.filter((c) => c && typeof c.id === 'string' && c.id && sessionStatusOf(c, active) === 'running')
    const [nextFiles, nextTaskMsgs] = await Promise.all([
      loadChildFiles(client, [rootForFiles, ...children], seq),
      loadRunningTaskMessages(client, runningChildren, seq)
    ])
    if (seq !== reqSeq || sessionId.value !== sid) return

    rootInfo.value = root && typeof root === 'object' ? root : null
    // 根会话最新消息：本轮成功才更新（失败保留上一轮，避免闪空）；解析口径与弹窗一致
    if (rootMsgRes !== null) {
      const msgRows = Array.isArray(rootMsgRes?.data)
        ? rootMsgRes.data
        : (Array.isArray(rootMsgRes) ? rootMsgRes : [])
      rootLatestMessage.value = lastMessageOf(msgRows, ROOT_MSG_MAX_CHARS)
      // 根会话上下文占比：最近助手消息 tokens 对照模型窗口上限（与会话抽屉同一 contextUsageOf 口径）
      rootContextUsage.value = contextUsageOf(
        msgRows,
        root && root.model ? root.model : null,
        Array.isArray(modelsRes) ? modelsRes : []
      )
    }
    // 任务说明：首条用户消息解析出任务描述才入缓存（空结果下轮继续尝试；失败保留旧值）
    if (briefRes !== null) {
      const briefRows = Array.isArray(briefRes?.data)
        ? briefRes.data
        : (Array.isArray(briefRes) ? briefRes : [])
      const brief = taskBriefOfRows(briefRows)
      if (brief) {
        taskBrief.value = brief
        taskBriefSessionId = sid
      }
    }
    childrenRaw.value = children
    activeMap.value = active && typeof active === 'object' ? active : {}
    filesById.value = nextFiles
    taskLatestMessages.value = nextTaskMsgs
    // 选中任务的最近会话：运行中任务随每轮轮询刷新（已完成任务命中缓存不重复请求）
    const selectedId = selectedCanvasTaskId.value
    if (selectedId) {
      const selectedNode = (root && root.id === selectedId)
        ? root
        : children.find((c) => c && c.id === selectedId)
      if (selectedNode && sessionStatusOf(selectedNode, active && typeof active === 'object' ? active : {}) === 'running') {
        loadTaskRecentMessages(selectedId, { force: true })
      }
    }
    nowTs.value = Date.now()
    lastRefreshAt.value = nowTs.value
    refreshError.value = ''
    error.value = ''
    hasLoaded.value = true
    trackReady.value = true
  } catch (e) {
    if (seq !== reqSeq || sessionId.value !== sid) return
    const msg = '关系图加载失败：' + (e?.message || e)
    if (initial || !hasLoaded.value) {
      error.value = msg
    } else {
      refreshError.value = '刷新失败，将自动重试'
    }
  } finally {
    if (seq === reqSeq) {
      busy = false
      loading.value = false
      if (manual) refreshing.value = false
    }
  }
}

function onManualRefresh() {
  loadGraph({ manual: true })
}

// ===== 任务卡片轨道单独定时刷新（2026-12-25 用户要求）=====
// 静默拉取会话列表与运行中映射更新任务栏数据：不显示 loading、不改 refreshError、失败保留上一轮结果；
// 切换任务卡片只重载关系图，不重拉任务栏；任务栏每 5 秒由本定时器单独刷新（用户无感知）
async function loadTaskList() {
  const seq = ++taskListSeq
  try {
    const client = await getOpencodeClient()
    const [sessionsRes, activeRes] = await Promise.all([
      client.session.list({ limit: SESSION_LIMIT }),
      client.session.active()
    ])
    if (seq !== taskListSeq) return
    const sessions = toSessionList(sessionsRes)
    const active = activeRes?.data ?? activeRes
    allSessions.value = sessions
    taskActiveMap.value = active && typeof active === 'object' ? active : {}
    taskNowTs.value = Date.now()
  } catch (e) {
    if (seq !== taskListSeq) return
    console.warn('[SessionGraphPage] 任务栏静默刷新失败，保留上一轮任务列表:', e?.message || e)
  }
}

function stopTaskPolling() {
  if (taskPollTimer) {
    clearInterval(taskPollTimer)
    taskPollTimer = null
  }
}

function startTaskPolling() {
  stopTaskPolling()
  loadTaskList()
  taskPollTimer = setInterval(() => {
    if (document.hidden) return
    loadTaskList()
  }, POLL_MS)
}

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

function startPolling() {
  stopPolling()
  if (!sessionId.value) return
  pollTimer = setInterval(() => {
    if (document.hidden) return
    loadGraph()
  }, POLL_MS)
}

// 无会话标识时自动定位默认会话：优先运行中的首席技术官任务，其次最近创建的首席技术官会话；
// 命中后用 router.replace 写入 sessionId（不污染返回历史），由 watch(sessionId) 触发正常加载
async function resolveDefaultSession() {
  if (sessionId.value || resolving.value) return
  resolving.value = true
  resolveError.value = ''
  const seq = ++reqSeq
  try {
    const client = await getOpencodeClient()
    const [sessionsRes, activeRes] = await Promise.all([
      client.session.list({ limit: SESSION_LIMIT }),
      client.session.active()
    ])
    if (seq !== reqSeq || sessionId.value) return
    const sessions = toSessionList(sessionsRes)
    const active = activeRes?.data ?? activeRes
    const map = active && typeof active === 'object' ? active : {}
    allSessions.value = sessions
    activeMap.value = map
    taskActiveMap.value = map
    const picked = pickDefaultRoleTask(sessions, map, CTO_AGENT_ID, Date.now())
    if (seq !== reqSeq || !picked) return
    replaceSessionQuery(picked)
  } catch (e) {
    if (seq !== reqSeq) return
    resolveError.value = '默认会话加载失败：' + (e?.message || e)
  } finally {
    if (seq === reqSeq) resolving.value = false
  }
}

// 重置页面状态（切会话或离开）
function resetState() {
  stopPolling()
  reqSeq += 1
  busy = false
  loading.value = false
  refreshing.value = false
  resolving.value = false
  resolveError.value = ''
  hasLoaded.value = false
  error.value = ''
  refreshError.value = ''
  lastRefreshAt.value = 0
  statusFilter.value = 'all'
  rootInfo.value = null
  rootLatestMessage.value = null
  rootContextUsage.value = { used: 0, limit: 0, percent: 0, ratio: 0, level: 0, exceeded: false, model: '' }
  taskBrief.value = ''
  taskBriefSessionId = ''
  taskBriefExpanded.value = false
  taskLatestMessages.value = {}
  taskRecentMessages.value = {}
  selectedCanvasTaskId.value = ''
  childrenRaw.value = []
  activeMap.value = {}
  filesById.value = {}
  filesCache.clear()
  dialogVisible.value = false
  dialogNode.value = null
  diffVisible.value = false
  diffFile.value = null
  chatVisible.value = false
  chatNode.value = null
  // 切换任务时任务卡片轨道保持不动：不重置展开态与箭头状态，避免轨道闪烁/高度跳动
}

function openNode(node) {
  if (!node) return
  // 首席技术官根节点：与首页卡片会话抽屉保持一致，打开同款续聊抽屉
  const root = rootNode.value
  if (root && node.id && node.id === root.id && ctoChatSessionId.value) {
    openCtoChat()
    return
  }
  dialogNode.value = snapshotNode(node)
  dialogVisible.value = true
}

function openFile(file) {
  if (!file) return
  diffFile.value = file
  diffVisible.value = true
}

watch(
  sessionId,
  (sid) => {
    resetState()
    // 切换任务时任务栏卡片先重放「从虚到实」淡入（首次进入轨道还没就绪时不播）
    if (trackReady.value) replayTrackReveal()
    // 批量模式中切换任务（如删掉当前任务自动切剩余最近任务）保持全部展开
    if (batchMode.value) taskExpanded.value = true
    if (!sid) {
      // 批量删除把全部任务删光：直接显示空态，不再自动定位默认任务
      if (emptyAfterBatch.value) return
      resolveDefaultSession()
      return
    }
    emptyAfterBatch.value = false
    loadGraph({ initial: true })
    startPolling()
  },
  { immediate: true }
)

// 任务卡片轨道：数量 / 展开态 / 选中项 / 数据加载完成后重算箭头显隐，并把选中卡片滚入视口
watch(
  [
    () => taskOptions.value.length,
    () => visibleTaskOptions.value.length,
    () => taskExpanded.value,
    () => selectedTaskId.value,
    () => hasLoaded.value
  ],
  () => {
    nextTick(() => {
      updateTrackArrows()
      scrollActiveCardIntoView()
    })
  }
)

// 窗口尺寸变化时重算箭头显隐（轨道是否溢出可能随宽度改变）
function onWindowResize() {
  updateTrackArrows()
}

// Esc 收起任务说明全文面板
function onKeydown(e) {
  if (e.key === 'Escape' && taskBriefExpanded.value) taskBriefExpanded.value = false
}

// 轨道容器尺寸监听：数据加载 / 展开收起导致轨道宽变化时重算箭头显隐
let trackObserver = null
watch(trackRef, (el) => {
  if (trackObserver) {
    trackObserver.disconnect()
    trackObserver = null
  }
  updateTrackArrows()
  if (el && typeof ResizeObserver === 'function') {
    trackObserver = new ResizeObserver(() => updateTrackArrows())
    trackObserver.observe(el)
  }
})

onMounted(() => {
  window.addEventListener('resize', onWindowResize, { passive: true })
  window.addEventListener('keydown', onKeydown)
  // 任务栏独立定时刷新（不随关系图轮询与任务切换联动）
  startTaskPolling()
})

onBeforeUnmount(() => {
  stopPolling()
  stopTaskPolling()
  if (trackRevealTimer) {
    clearTimeout(trackRevealTimer)
    trackRevealTimer = null
  }
  reqSeq += 1
  window.removeEventListener('resize', onWindowResize)
  window.removeEventListener('keydown', onKeydown)
  if (trackObserver) {
    trackObserver.disconnect()
    trackObserver = null
  }
})
</script>

<style scoped>
.sg-page {
  width: 100%;
  padding: 0 0 24px;
}
/* 嵌入工作台：去掉页尾留白，与上下模块保持 16px 栅格间距 */
.sg-page.is-embedded {
  padding-bottom: 0;
}

/* 时间线卡片顶部：项目标识 + 任务说明（2026-12-24 用户要求：从任务标题模块移入时间线卡片顶部） */
.sg-timeline-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px 12px;
  margin: 0 14px 10px;
  padding: 0 2px;
  min-width: 0;
}
.sg-project-badge {
  flex: none;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 2px 8px;
  border: 1px solid var(--am-border);
  border-radius: 999px;
  background: var(--am-bg-hover);
  font-size: 12px;
  line-height: 18px;
  color: var(--am-text-secondary);
  box-sizing: border-box;
  white-space: nowrap;
}
.sg-project-name {
  max-width: 260px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 任务说明：时间线卡片顶部展示当前会话任务描述摘要，点击在其下方内联展开全文 */
.sg-task-brief {
  flex: 1 1 320px;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: 1px solid #f1e4c3;
  border-radius: 8px;
  background: #fffdf7;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.15s, background-color 0.15s;
}
.sg-task-brief:hover:not(:disabled),
.sg-task-brief:focus-visible:not(:disabled),
.sg-task-brief.is-open {
  border-color: #d9bf83;
  background: #fffaf0;
}
.sg-task-brief:focus-visible {
  outline: 2px solid #b8860b;
  outline-offset: 1px;
}
.sg-task-brief:disabled,
.sg-task-brief.is-empty {
  cursor: default;
  opacity: 0.78;
}
.sg-task-brief-toggle {
  flex: none;
  font-size: 11px;
  color: #8a6508;
  white-space: nowrap;
}
.sg-task-brief-label {
  flex: none;
  padding: 1px 7px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: #8a6508;
  background: #fdf6e3;
  white-space: nowrap;
}
.sg-task-brief-text {
  min-width: 0;
  flex: 1;
  font-size: 12px;
  line-height: 18px;
  color: #4b5563;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 任务说明全文内联面板：位于时间线卡片顶部任务说明条下方、占正常文档流，不遮挡画布 */
.sg-task-brief-panel {
  margin: 0 14px 12px;
  padding: 10px 14px 12px;
  border: 1px solid #f1e4c3;
  border-radius: 10px;
  background: #fffdf7;
}
.sg-task-brief-panel-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 6px;
}
.sg-task-brief-collapse {
  flex: none;
  padding: 0;
  border: none;
  background: transparent;
  font: inherit;
  font-size: 12px;
  color: #8a6508;
  cursor: pointer;
}
.sg-task-brief-collapse:hover,
.sg-task-brief-collapse:focus-visible {
  text-decoration: underline;
}
.sg-task-brief-full {
  max-height: 200px;
  overflow-y: auto;
  font-size: 13px;
  line-height: 22px;
  color: #374151;
  white-space: pre-wrap;
  word-break: break-word;
}
.sg-task-brief-full:focus-visible {
  outline: 2px solid #b8860b;
  outline-offset: 2px;
}
/* 项目文档折叠栏：位于任务说明下方（2026-12-29 用户确认），时间线卡片内左右留白与任务说明对齐 */
.sg-docs-bar {
  margin: 0 14px 12px;
}
/* 四态统计徽章 */
.sg-stats {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}
.sg-stat {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  line-height: 18px;
  font-family: inherit;
  white-space: nowrap;
  background: #f3f4f6;
  color: #4b5563;
  border: 1px solid var(--am-border);
  cursor: pointer;
  transition: box-shadow 0.15s ease, border-color 0.15s ease, filter 0.15s ease;
}
.sg-stat:hover {
  filter: brightness(0.98);
}
.sg-stat:focus-visible {
  outline: 2px solid currentColor;
  outline-offset: 1px;
}
.sg-stat.is-active {
  font-weight: 600;
  border-color: currentColor;
  box-shadow: 0 0 0 2px color-mix(in srgb, currentColor 22%, transparent);
}
.sg-stat-total {
  background: var(--am-bg-card);
  color: #374151;
}
.sg-stat.st-running {
  background: #eff6ff;
  color: #1d4ed8;
  border-color: #bfdbfe;
}
.sg-stat.st-completed {
  background: #ecfdf3;
  color: #15803d;
  border-color: #bbf7d0;
}
.sg-stat.st-failed {
  background: #fef2f2;
  color: #b91c1c;
  border-color: #fecaca;
}
.sg-stat.st-waiting {
  background: var(--am-bg-soft);
  color: #6b7280;
  border-color: var(--am-border);
}
.sg-stat-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: currentColor;
}

/* 状态卡片（缺参 / 加载中 / 首屏失败） */
.sg-state-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  padding: 56px 24px;
  background: var(--am-bg-card);
  border: 1px solid var(--am-border);
  border-radius: 12px;
  text-align: center;
}
.sg-state-icon {
  color: var(--am-text-muted);
}
.sg-state-title {
  font-size: 15px;
  font-weight: 600;
  color: #1f2937;
}
.sg-state-desc {
  max-width: 520px;
  font-size: 13px;
  line-height: 1.6;
  color: #6b7280;
  word-break: break-word;
}
.sg-state-card.is-error .sg-state-title {
  color: #b91c1c;
}

/* 岗位任务筛选条（图谱头顶）：2026-12-23 方案 A 改版为横向任务卡片轨道 */
/* 项目过滤行：任务卡片轨道上方 */
.sg-project-filter {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}
.sg-project-filter-label {
  flex: none;
  font-size: 12px;
  color: #6b7280;
  white-space: nowrap;
}
.sg-project-select {
  width: 180px;
  max-width: 100%;
}

.sg-task-filter {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px 12px 12px;
  margin-bottom: 12px;
  background: var(--am-bg-card);
  border: 1px solid var(--am-border);
  border-radius: 12px;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}
/* 切换任务时任务栏卡片从虚到实淡入（2026-12-25 用户要求）；不重建 DOM 不丢滚动位置 */
.sg-task-filter.is-revealing .sg-task-card {
  animation: sg-track-card-in 0.34s ease backwards;
}
@keyframes sg-track-card-in {
  from { opacity: 0; }
  to { opacity: 1; }
}
.sg-task-filter-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-height: 30px;
  font-size: 13px;
  font-weight: 600;
  color: #374151;
  white-space: nowrap;
}
.sg-task-filter-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.sg-task-filter-count {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 18px;
  height: 18px;
  padding: 0 5px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  color: #92400e;
  background: #fef3c7;
}
/* 标题行右侧操作区（2026-12-24）：展开/收起 + 批量删除入口；批量模式换全选 / 已选数 / 删除选中(N) / 取消 */
.sg-task-actions {
  margin-left: auto;
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.sg-batch-count {
  font-size: 12px;
  font-weight: 400;
  color: var(--am-text-secondary);
  white-space: nowrap;
}
.sg-task-toggle {
  margin-left: 0;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--am-border);
  border-radius: 8px;
  background: var(--am-bg-card);
  color: #4b5563;
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease, color 0.15s ease;
}
.sg-task-toggle:hover,
.sg-task-toggle:focus-visible {
  border-color: #b8860b;
  background: #fdf6e3;
  color: #7c5c08;
}
.sg-task-track-wrap {
  position: relative;
  min-width: 0;
}
.sg-task-track {
  display: flex;
  gap: 8px;
  overflow-x: auto;
  padding: 2px 2px 12px;
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.sg-task-track::-webkit-scrollbar {
  display: none;
}
/* 展开态：不限横向滚动，换行网格展示全部任务 */
.sg-task-track.is-expanded {
  flex-wrap: wrap;
  overflow-x: visible;
  padding-bottom: 8px;
  row-gap: 14px;
}
/* 任务卡片：状态色竖条 + 岗位色头像卡片 + 标题 / 项目名 / 状态与时间 */
.sg-task-card {
  position: relative;
  flex: none;
  box-sizing: border-box;
  width: 220px;
  min-height: 78px;
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0;
  padding: 8px 10px 8px 13px;
  border: 1px solid var(--am-border);
  border-radius: 12px;
  background: var(--am-bg-card);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
  font: inherit;
  text-align: left;
  color: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease;
}
/* 摘要行：原卡片横向布局拆入 main 容器，批量模式在其下方追加展开详情 */
.sg-task-card-main {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
}
.sg-task-card:hover,
.sg-task-card:focus-visible {
  border-color: #d4b25c;
  box-shadow: 0 2px 8px rgba(15, 23, 42, 0.1);
}
.sg-task-card:focus-visible {
  outline: 2px solid #b8860b;
  outline-offset: 1px;
}
.sg-task-card.is-active {
  border-color: #b8860b;
  background: #fdf6e3;
  box-shadow: 0 2px 8px rgba(184, 134, 11, 0.22);
  z-index: 1;
}
/* 选中卡片底部朝下小三角：指向下方关系图 */
.sg-task-card.is-active::after {
  content: '';
  position: absolute;
  left: 50%;
  bottom: -7px;
  width: 12px;
  height: 12px;
  margin-left: -6px;
  background: #fdf6e3;
  border-right: 1px solid #b8860b;
  border-bottom: 1px solid #b8860b;
  transform: rotate(45deg);
}
/* ===== 批量删除模式（2026-12-24 用户要求，口径照搬组队任务栏）：展开详情 + 进入时抖动一次后静止 + 右上角勾选框 + 选中危险色 ===== */
.sg-task-card.is-batch {
  width: 260px;
  /* 只在点击「批量删除」进入批量模式时抖动一次（0.32s），播放结束后保持静止 */
  animation: sg-task-batch-shake 0.32s ease-in-out 1;
}
.sg-task-card.is-batch .sg-task-card-main {
  padding-right: 20px;
}
.sg-task-card.is-batch.is-active::after {
  display: none;
}
.sg-batch-check {
  position: absolute;
  top: 4px;
  right: 8px;
  height: auto;
}
.sg-task-card.is-batch:hover,
.sg-task-card.is-batch:focus-visible {
  border-color: var(--el-color-danger);
  box-shadow: 0 2px 8px rgba(239, 68, 68, 0.18);
}
.sg-task-card.is-selected {
  border-color: var(--el-color-danger);
  background: var(--el-color-danger-light-9);
  box-shadow: 0 2px 8px rgba(239, 68, 68, 0.22);
}
@keyframes sg-task-batch-shake {
  0%, 100% { transform: translate(0, 0) rotate(0deg); }
  25% { transform: translate(1px, -1px) rotate(0.2deg); }
  50% { transform: translate(-1px, 1px) rotate(-0.2deg); }
  75% { transform: translate(1px, 1px) rotate(0.2deg); }
}
/* 批量模式展开详情：完整标题 + 岗位 / 项目 / 状态时间 / 会话 / 子会话说明 */
.sg-task-card-detail {
  margin-top: 8px;
  padding-top: 8px;
  border-top: 1px dashed var(--am-border);
  display: flex;
  flex-direction: column;
  gap: 4px;
  text-align: left;
}
.sg-task-detail-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  line-height: 17px;
  color: var(--am-text);
  white-space: normal;
  word-break: break-word;
}
.sg-task-detail-line {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 11px;
  line-height: 16px;
}
.sg-task-detail-label {
  flex: none;
  width: 30px;
  color: var(--am-text-muted);
}
.sg-task-detail-value {
  flex: 1;
  min-width: 0;
  color: var(--am-text-secondary);
  white-space: normal;
  word-break: break-all;
}
.sg-task-bar {
  position: absolute;
  left: 0;
  top: 9px;
  bottom: 9px;
  width: 3px;
  border-radius: 3px;
  background: #94a3b8;
}
.sg-task-card.st-running .sg-task-bar { background: #2563eb; }
.sg-task-card.st-completed .sg-task-bar { background: #22c55e; }
.sg-task-card.st-failed .sg-task-bar { background: #ef4444; }
.sg-task-card.st-waiting .sg-task-bar { background: #94a3b8; }
.sg-task-avatar-card {
  flex: none;
}
.sg-task-card-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.sg-task-card-title {
  font-size: 12.5px;
  font-weight: 600;
  color: #374151;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-task-card.st-failed .sg-task-card-title { color: #b91c1c; }
.sg-task-card.is-active .sg-task-card-title { color: #7c5c08; }
.sg-task-card-project {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: #6b7280;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-task-card-project .el-icon {
  flex: none;
  opacity: 0.7;
}
.sg-task-card-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 1px;
}
.sg-task-pill {
  display: inline-flex;
  align-items: center;
  height: 18px;
  padding: 0 6px;
  border-radius: 999px;
  font-size: 11px;
  line-height: 18px;
  white-space: nowrap;
  background: #f1f5f9;
  color: #475569;
}
.sg-task-card.st-running .sg-task-pill { background: #dbeafe; color: #1d4ed8; }
.sg-task-card.st-completed .sg-task-pill { background: #dcfce7; color: #15803d; }
.sg-task-card.st-failed .sg-task-pill { background: #fee2e2; color: #b91c1c; }
.sg-task-card.st-waiting .sg-task-pill { background: #f1f5f9; color: #475569; }
.sg-task-card-time {
  font-size: 11px;
  color: #9ca3af;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
}
/* 右侧渐变遮罩（仅在可向右滚动时显示）与圆形箭头按钮 */
.sg-task-track-fade {
  position: absolute;
  top: 0;
  right: 0;
  bottom: 10px;
  width: 76px;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0), var(--am-bg-card) 62%);
  pointer-events: none;
}
.sg-task-arrow {
  position: absolute;
  top: 50%;
  z-index: 2;
  width: 26px;
  height: 26px;
  margin-top: -6px;
  transform: translateY(-50%);
  padding: 0;
  border: 1px solid var(--am-border);
  border-radius: 50%;
  background: var(--am-bg-card);
  color: #6b7280;
  font-size: 16px;
  line-height: 22px;
  text-align: center;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12);
  cursor: pointer;
}
.sg-task-arrow:hover,
.sg-task-arrow:focus-visible {
  border-color: #b8860b;
  color: #7c5c08;
}
.sg-task-arrow.is-left { left: 2px; }
.sg-task-arrow.is-right { right: 2px; }
.sg-task-filter-hint {
  display: inline-flex;
  align-items: center;
  height: 30px;
  font-size: 12px;
  color: #9ca3af;
}

@media (max-width: 640px) {
  .sg-task-card {
    width: 196px;
  }
  .sg-task-card.is-batch {
    width: 100%;
  }
}

/* 画布滚动区 */
.sg-canvas-scroll {
  overflow-x: auto;
  padding: 4px 2px 10px;
}

/* 状态图例 */
.sg-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 18px;
  padding: 8px 4px 0;
  font-size: 12px;
  color: #6b7280;
}
.sg-legend-item {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}
.lg-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
}
.lg-running { background: #3b82f6; }
.lg-completed { background: #22c55e; }
.lg-failed { background: #ef4444; }
.lg-waiting { background: #c0c4cc; }

@media (prefers-reduced-motion: reduce) {
  .sg-page .is-loading {
    animation: none !important;
  }
  .sg-task-card,
  .sg-task-toggle,
  .sg-task-arrow {
    transition: none !important;
  }
  /* 批量模式卡片抖动：减少动效偏好下关闭 */
  .sg-task-card.is-batch {
    animation: none !important;
  }
  /* 切换任务轨道卡片淡入：减少动效偏好下关闭 */
  .sg-task-filter.is-revealing .sg-task-card {
    animation: none !important;
  }
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底/浅色状态 pill，白天原值不变 ===== */
/* 任务说明条与展开面板：米黄系转琥珀半透明 */
html.dark .sg-task-brief {
  border-color: rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.16);
}
html.dark .sg-task-brief:hover:not(:disabled),
html.dark .sg-task-brief:focus-visible:not(:disabled),
html.dark .sg-task-brief.is-open {
  border-color: rgba(245, 158, 11, 0.5);
  background: rgba(245, 158, 11, 0.22);
}
html.dark .sg-task-brief-toggle {
  color: #fcd34d;
}
html.dark .sg-task-brief-label {
  color: #fcd34d;
  background: rgba(245, 158, 11, 0.16);
}
html.dark .sg-task-brief-text {
  color: var(--am-text-secondary);
}
html.dark .sg-task-brief-panel {
  border-color: rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.16);
}
html.dark .sg-task-brief-collapse {
  color: #fcd34d;
}
html.dark .sg-task-brief-full {
  color: var(--am-text);
}
/* 四态统计徽章转半透明暗色 pill */
html.dark .sg-stat {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .sg-stat-total {
  color: var(--am-text);
}
html.dark .sg-stat.st-running {
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
  border-color: rgba(59, 130, 246, 0.35);
}
html.dark .sg-stat.st-completed {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
  border-color: rgba(34, 197, 94, 0.35);
}
html.dark .sg-stat.st-failed {
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
  border-color: rgba(239, 68, 68, 0.35);
}
html.dark .sg-stat.st-waiting {
  color: var(--am-text-muted);
}
html.dark .sg-state-title {
  color: var(--am-text);
}
html.dark .sg-state-desc {
  color: var(--am-text-muted);
}
html.dark .sg-state-card.is-error .sg-state-title {
  color: #fca5a5;
}
/* 任务筛选条：琥珀计数徽章与切换按钮 */
html.dark .sg-project-filter-label {
  color: var(--am-text-muted);
}
html.dark .sg-task-filter-head {
  color: var(--am-text);
}
html.dark .sg-task-filter-count {
  color: #fcd34d;
  background: rgba(245, 158, 11, 0.16);
}
html.dark .sg-task-toggle {
  color: var(--am-text-secondary);
}
html.dark .sg-task-toggle:hover,
html.dark .sg-task-toggle:focus-visible {
  border-color: rgba(245, 158, 11, 0.5);
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
/* 任务卡片：选中态琥珀底与三角指针 */
html.dark .sg-task-card:hover,
html.dark .sg-task-card:focus-visible {
  border-color: rgba(245, 158, 11, 0.5);
}
html.dark .sg-task-card.is-active {
  border-color: rgba(245, 158, 11, 0.5);
  background: rgba(245, 158, 11, 0.16);
}
html.dark .sg-task-card.is-active::after {
  background: rgba(245, 158, 11, 0.16);
  border-right-color: rgba(245, 158, 11, 0.5);
  border-bottom-color: rgba(245, 158, 11, 0.5);
}
html.dark .sg-task-card-title {
  color: var(--am-text);
}
html.dark .sg-task-card.st-failed .sg-task-card-title {
  color: #fca5a5;
}
html.dark .sg-task-card.is-active .sg-task-card-title {
  color: #fcd34d;
}
html.dark .sg-task-card-project {
  color: var(--am-text-muted);
}
/* 任务卡状态 pill 转半透明暗色 */
html.dark .sg-task-pill {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .sg-task-card.st-running .sg-task-pill {
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
}
html.dark .sg-task-card.st-completed .sg-task-pill {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
}
html.dark .sg-task-card.st-failed .sg-task-pill {
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
}
html.dark .sg-task-card.st-waiting .sg-task-pill {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .sg-task-card-time {
  color: var(--am-text-muted);
}
/* 批量模式（2026-12-24）：选中态 / hover 用危险色半透明底，覆盖上面的琥珀色规则 */
html.dark .sg-task-card.is-batch:hover,
html.dark .sg-task-card.is-batch:focus-visible,
html.dark .sg-task-card.is-selected {
  border-color: rgba(239, 68, 68, 0.65);
  background: rgba(239, 68, 68, 0.16);
}
html.dark .sg-task-card.is-selected .sg-task-card-title {
  color: var(--am-text);
}
html.dark .sg-task-card.is-batch .sg-task-card-detail {
  border-top-color: var(--am-border);
}
html.dark .sg-task-arrow {
  color: var(--am-text-muted);
}
html.dark .sg-task-arrow:hover,
html.dark .sg-task-arrow:focus-visible {
  border-color: rgba(245, 158, 11, 0.5);
  color: #fcd34d;
}
html.dark .sg-task-filter-hint {
  color: var(--am-text-muted);
}
html.dark .sg-legend {
  color: var(--am-text-muted);
}
</style>
