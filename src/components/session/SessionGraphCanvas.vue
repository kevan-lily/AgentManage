<!--
  SessionGraphCanvas：会话关系图画布（任务级时间线，2026-12-22 用户确认设计稿）
  - 根会话行：SessionGraphNode 根节点 + 子会话完成进度分段条
  - 任务时间线：每个子会话任务按派发时刻 created 定位在时间轴上，同一分钟（分钟粒度）的多个任务
    共享同一个横向时间点并沿纵轴上下两列交错叠加（lane 逐层递增），不同分钟仍按时间点槽位等距排开；
    节点头像复用 RoleAvatar 岗位色头像卡片（运行中带打字动效），圆点颜色表示任务状态；
    时间轴不按小时画网格：每个时间点圆点下方标出自身时间（同分钟只标一次），同分钟圆点沿轴小幅错开
    仍可逐个点选，时间轴基线与容器高度随最大叠加层数动态增长，总宽度随时间点数量伸缩
  - 任务详情卡：点击任务节点或时间点，下方展示任务全名称、岗位、任务状态（失败附失败原因）、
    执行结果（2026-12-24 用户确认方案B：详情主体恢复左右两栏，右侧为「最近会话」面板，
    展示当前任务最近 5 条消息的角色、时间与两行摘要，底部「查看全部」/点击消息透传 open-node
    打开任务完整会话抽屉；当日已按用户要求去掉头部左上角小眼睛按钮）；
    2026-12-23 用户要求：git_admin 岗位任务明细卡增加「Git 提交流程」二级入口（默认收起），
    展开后展示当前项目提交历史（逻辑复用首页 GitAdminLog），分支名与 tag 点击自动复制；
    其它岗位按统一注册表（taskDetailPanels.js）挂专项二级入口：所有岗位先展示通用「变更概览」
    （直接统计 node.files），DBA 挂「DDL 审计」、测试/前端挂「验证回执」、
    后端挂「接口与变更」、架构师挂「设计文档」，未注册岗位只展示变更概览
  - 根会话行（首席技术官那一行）：展示根会话最新一条带正文消息（角色 + 时间 + 正文两行截断），
    随页面每 5 秒轮询与续聊发送后刷新实时更新（2026-12-22 用户要求）
  - 运行中任务气泡（2026-12-22 用户要求）：时间线上状态为运行中的任务节点旁渲染会话气泡，
    实时展示该 agent 会话最新一条带正文消息（节点上侧气泡在上方、下侧气泡在下方）；
    气泡宽度随正文长度自适应，限制最大宽度 240px、最窄 88px 与最大三行（45px）；
    2026-12-23 用户要求：气泡可点击，点击透传 open-bubble 打开会话抽屉并自动定位到该任务会话
  - 顶部四态统计筛选：不匹配状态的任务节点与圆点变淡
  - 时间线左上角 agent 迷你头像（2026-12-24）：点击按该 agent 筛选（不匹配节点变淡），
    同时按该 agent 全部任务节点的横向跨度自动缩放时间线全局比例（transform scale）并滚动居中，
    保证点击后一眼看到该 agent 的所有时间节点；再次点击取消筛选并恢复 1:1
  - 根节点（首席技术官会话）支持点击打开详情抽屉与文件差异弹窗
  - 所有持续动画在 prefers-reduced-motion: reduce 下关闭
-->
<template>
  <div class="sg-canvas-wrap">
    <div class="graph-board">
      <!-- 时间线卡片顶部插槽：项目标识 + 任务说明（由 SessionGraphPage 通过 #timeline-meta 传入，位于根会话行上方） -->
      <slot name="timeline-meta" />
      <!-- 根会话行：根节点卡片 + 子会话完成进度 -->
      <div class="sg-root-row">
        <div class="sg-root-node">
          <SessionGraphNode
            v-if="rootNode"
            :node="rootNode"
            :is-root="true"
            :context-usage="rootContextUsage"
            @open="(n) => emit('open-node', n)"
            @open-file="(f, n) => emit('open-file', f, n)"
          />
        </div>
        <div class="sg-root-status-area">
          <!-- 四态状态筛选（2026-12-23 优化：由页顶栏迁到子会话进度左侧） -->
          <div class="sg-root-stats">
            <slot name="root-stats" />
          </div>
          <div class="sg-root-side">
            <div class="sg-root-side-head">
              <span>子会话进度</span>
              <span><b>{{ stats.completed }}</b> / {{ stats.total }} 已完成</span>
            </div>
            <div class="sg-segbar" role="img" :aria-label="progressLabel">
              <span
                v-for="seg in progressSegs"
                :key="seg.key"
                class="sg-seg"
                :class="'seg-' + seg.key"
                :style="{ flex: seg.count }"
              />
            </div>
          </div>
        </div>
        <!-- 根会话最新一条会话内容（2026-12-22 用户要求：首席技术官那一行实时更新最新会话；
             2026-12-28 用户要求：内容超出两行自动折叠，点一下会话展开，再点一下会话框收起，点其它位置不做操作；
             2026-12-28 用户要求：正文先按 Markdown 渲染再展示，复用共享 renderMarkdown，与文档预览/会话消息同口径） -->
        <div
          v-if="rootLatest"
          class="sg-root-latest"
          :class="{ 'is-expandable': rootLatestOverflow, 'is-expanded': rootLatestExpanded }"
          :title="rootLatestExpanded ? '' : rootLatestTitle"
          :role="rootLatestOverflow ? 'button' : undefined"
          :tabindex="rootLatestOverflow ? 0 : undefined"
          :aria-expanded="rootLatestOverflow ? (rootLatestExpanded ? 'true' : 'false') : undefined"
          @click="toggleRootLatest"
          @keydown.enter.prevent="toggleRootLatest"
          @keydown.space.prevent="toggleRootLatest"
        >
          <div class="sg-root-latest-meta">
            <span class="sg-root-latest-label">最新会话</span>
            <span class="sg-root-latest-role" :class="'is-' + rootLatest.role">{{ rootLatest.roleLabel }}</span>
            <span v-if="rootLatestTime" class="sg-root-latest-time">{{ rootLatestTime }}</span>
            <span v-if="rootLatestOverflow" class="sg-root-latest-toggle">
              {{ rootLatestExpanded ? '点击收起' : '点击展开全部' }}
            </span>
          </div>
          <div ref="rootLatestTextRef" class="sg-root-latest-text sg-root-latest-md" v-html="rootLatestHtml" />
        </div>
      </div>

      <template v-if="timelineNodes.length > 0">
        <!-- 任务时间线标题 -->
        <div class="sg-timeline-hd">
          <div class="sg-timeline-hd-left">
            <span class="sg-timeline-title">任务时间线</span>
            <!-- 本次任务各 agent 迷你头像与子任务数（2026-12-24 用户要求，参考员工简报迷你头像；
                 点击头像只看该 agent 的任务节点，其余变淡，再点取消） -->
            <div
              v-if="agentGroups.length"
              class="sg-agent-strip"
              :class="{ 'has-filter': activeAgent !== '' }"
              role="group"
              aria-label="本次任务各 agent 的子任务数（点击头像只看该 agent 的任务）"
            >
              <button
                v-for="g in agentGroups"
                :key="g.agent"
                type="button"
                class="sg-agent-mini"
                :class="{ 'is-active': activeAgent === g.agent }"
                :title="agentMiniTitle(g)"
                :aria-label="agentGroupTitle(g)"
                :aria-pressed="activeAgent === g.agent"
                @click="toggleAgent(g.agent)"
              >
                <RoleAvatar :role-key="g.roleKey" :agent-name="g.agent" :size="22" :working="g.running > 0" :round="true" />
                <span class="sg-agent-count" :class="{ 'is-failed': g.failed > 0 }">{{ g.count }}</span>
              </button>
            </div>
          </div>
          <span class="sg-timeline-sub">{{ view.items.length }} 个任务 · 右侧为最新任务，当天与历史任务按日期动态排布 · 点击任务或时间点查看详情</span>
        </div>

        <!-- 横向任务时间线（不同分钟一个时间点槽位；同一分钟的多个任务共享横坐标并纵向叠加多层）；点击 agent 头像时按该 agent 节点跨度自动缩放全局比例 -->
        <div ref="scrollerRef" class="sg-timeline-scroll" :class="{ 'is-agent-zoomed': activeAgent !== '' }">
          <div class="sg-timeline-stage" :style="stageStyle">
            <div
              class="sg-timeline"
              :class="{ 'has-bubbles': hasTaskBubbles }"
              :style="timelineStyle"
            >
              <div class="sg-axis" :style="{ top: axisY + 'px' }" aria-hidden="true" />

              <template v-for="it in view.items" :key="'task-' + it.index">
                <div class="sg-stem" :style="stemStyle(it)" aria-hidden="true" />
                <div v-if="it.isTimeLeader" class="sg-dot-time" :style="{ left: it.x + 'px', '--sg-seq': seqOf(it) }">{{ it.timeLabel }}</div>
                <button
                  type="button"
                  class="sg-dot"
                  :class="['st-' + it.status, { 'is-active': it.index === activeIndex, 'is-dim': isDimItem(it) }]"
                  :style="{ left: it.dotX + 'px', top: (axisY - 5) + 'px', '--sg-seq': seqOf(it) }"
                  :aria-label="nodeLabel(it)"
                  :title="nodeLabel(it)"
                  @click="toggleTask(it.index, $event)"
                />
                <button
                  type="button"
                  class="sg-task-node"
                  :class="['st-' + it.status, { 'is-active': it.index === activeIndex, 'is-dim': isDimItem(it) }]"
                  :style="cardStyle(it)"
                  :aria-pressed="it.index === activeIndex"
                  :title="nodeLabel(it)"
                  @click="toggleTask(it.index, $event)"
                >
                  <span class="sg-task-avatar">
                    <RoleAvatar
                      :role-key="it.node.roleKey"
                      :agent-name="it.node.agent"
                      :size="26"
                      :working="it.status === 'running'"
                    />
                  </span>
                  <span class="sg-task-name">{{ nodeTitle(it.node) }}</span>
                  <span class="sg-task-status" aria-hidden="true" />
                </button>
                <!-- 运行中任务会话气泡（2026-12-22 用户要求：节点旁实时展示 agent 最新会话内容；
                     2026-12-23：气泡可点击，透传 open-bubble 打开会话抽屉并自动定位到该任务会话） -->
                <button
                  v-if="it.status === 'running' && taskLatestOf(it.node)"
                  type="button"
                  class="sg-task-bubble"
                  :class="it.side === 'up' ? 'is-up' : 'is-down'"
                  :style="bubbleStyle(it)"
                  :title="bubbleTitle(it.node) + '（点击打开会话）'"
                  :aria-label="'打开当前会话：' + nodeTitle(it.node)"
                  @click.stop="openBubble(it)"
                >
                  <div class="sg-bubble-meta">
                    <span class="sg-bubble-role" :class="'is-' + taskLatestOf(it.node).role">{{ taskLatestOf(it.node).roleLabel }}</span>
                    <span v-if="bubbleTime(it)" class="sg-bubble-time">{{ bubbleTime(it) }}</span>
                  </div>
                  <p class="sg-bubble-text">{{ taskLatestOf(it.node).text }}</p>
                </button>
              </template>
              <!-- 输出文档泳道：任务轴内容下方按任务对齐展示各任务产出的 .md/.mdx 文档（2026-12-24）；
                   点击 chip 预览全文并同步选中任务，「+N」展开完整列表；组高亮/置灰与节点口径一致 -->
              <section class="sg-doc-lane" :style="{ top: docLaneTop + 'px' }" aria-label="输出文档">
                <div class="sg-doc-hd">
                  <span class="sg-doc-title">输出文档</span>
                  <span class="sg-doc-count">{{ docLane.total }} 篇</span>
                </div>
                <div v-if="docLane.entries.length === 0" class="sg-doc-empty">本次任务暂无输出文档</div>
                <div
                  v-for="entry in docLane.entries"
                  :key="'doc-' + entry.index"
                  class="sg-doc-group"
                  :class="{ 'is-active': entry.index === activeIndex, 'is-dim': isDimDocEntry(entry) }"
                  :style="{ left: entry.x + 'px', top: (DOC_LANE_HEAD_H + entry.row * (DOC_ROW_HEIGHT + DOC_ROW_GAP)) + 'px' }"
                >
                  <button
                    v-for="(d, di) in entry.shown"
                    :key="d.file"
                    type="button"
                    class="sg-doc-chip"
                    :title="d.file"
                    :aria-label="'预览文档：' + d.file"
                    @click="openDocPreview(entry, di)"
                  >
                    <span class="sg-doc-name">{{ d.name }}</span>
                    <span class="sg-doc-stat"><b class="add">+{{ d.additions }}</b><b class="del">-{{ d.deletions }}</b></span>
                  </button>
                  <button
                    v-if="entry.more > 0"
                    type="button"
                    class="sg-doc-chip sg-doc-more"
                    :title="'查看全部 ' + entry.total + ' 篇文档'"
                    :aria-label="'查看全部 ' + entry.total + ' 篇文档'"
                    @click="openDocPreview(entry, docShownCount(entry))"
                  >+{{ entry.more }}</button>
                </div>
              </section>
              <TaskDocPreviewDialog v-model="docPreviewVisible" :directory="directory" :docs="docPreviewDocs" :initial-index="docPreviewIndex" />
            </div>
          </div>
        </div>

        <!-- 下方任务详情卡（ref 供点击节点时的放大展开动效测量目标位置） -->
        <section v-if="selectedItem" ref="detailRef" class="sg-task-detail" aria-label="选中任务详情">
          <div class="sg-detail-head">
            <span class="sg-detail-avatar">
              <RoleAvatar
                :role-key="selectedItem.node.roleKey"
                :agent-name="selectedItem.node.agent"
                :size="40"
                :working="selectedItem.status === 'running'"
              />
            </span>
            <div class="sg-detail-title-wrap">
              <div class="sg-detail-title">{{ nodeTitle(selectedItem.node) }}</div>
              <div class="sg-detail-tags">
                <span class="sg-badge" :class="'is-' + selectedItem.status">{{ statusText(selectedItem.status) }}</span>
                <span class="sg-badge is-role">{{ roleLabelOf(selectedItem.node) }}</span>
                <span class="sg-detail-meta">
                  派发 {{ selectedItem.timeLabel }}<template v-if="selectedDuration"> · 耗时 {{ selectedDuration }}</template>
                </span>
              </div>
            </div>
          </div>

          <!-- 详情主体：左侧任务状态与执行结果，右侧「最近会话」（2026-12-24 用户确认方案B） -->
          <div class="sg-detail-body">
            <dl class="sg-detail-grid">
              <dt>任务状态</dt>
              <dd>
                {{ statusText(selectedItem.status) }}
                <div v-if="selectedFailureReason" class="sg-failure">失败原因：{{ selectedFailureReason }}</div>
              </dd>
              <dt>执行结果</dt>
              <dd>{{ selectedResultText }}</dd>
            </dl>
            <aside class="sg-detail-recent" aria-label="最近会话">
              <div class="sg-recent-head">
                <span class="sg-recent-title">最近会话</span>
                <button
                  type="button"
                  class="sg-recent-all"
                  title="打开任务完整会话"
                  @click="openTaskSession"
                >查看全部 →</button>
              </div>
              <div v-if="selectedRecent.loading" class="sg-recent-state">加载中…</div>
              <div v-else-if="selectedRecent.error" class="sg-recent-state is-error">
                <span>{{ selectedRecent.error }}</span>
                <button type="button" class="sg-recent-retry" @click="retrySelectedRecent">重试</button>
              </div>
              <div v-else-if="selectedRecent.list.length === 0" class="sg-recent-state">暂无会话消息</div>
              <ul v-else class="sg-recent-list">
                <li
                  v-for="(m, idx) in selectedRecent.list"
                  :key="m.id || ('recent-' + idx)"
                  class="sg-recent-item"
                >
                  <button
                    type="button"
                    class="sg-recent-msg"
                    title="点击打开任务完整会话"
                    @click="openTaskSession"
                  >
                    <span class="sg-recent-meta">
                      <span class="sg-recent-role" :class="'is-' + m.role">{{ m.roleLabel }}</span>
                      <span class="sg-recent-time">{{ recentTime(m.created) }}</span>
                    </span>
                    <span class="sg-recent-text">{{ m.text }}</span>
                  </button>
                </li>
              </ul>
            </aside>
          </div>

          <!-- 通用变更概览：所有岗位直接基于生成文件统计增删行与分类，不额外请求 -->
          <TaskChangeSummary :files="selectedFiles" />

          <!-- 岗位专项二级入口：默认收起，点开才拉数据，切换任务自动收起 -->
          <!-- git_admin 岗位专项：当前项目 Git 提交流程（默认收起，点击二级按钮展开，分支/tag 可点击复制） -->
          <TaskGitFlow
            v-if="selectedIsGitAdmin"
            :directory="directory"
            :task-id="selectedTaskId"
          />
          <!-- DBA 岗位专项：当前任务 DDL 审计 -->
          <TaskDdlPanel
            v-else-if="selectedPanelKey === 'ddl'"
            :task-id="selectedTaskId"
            :created="selectedItem.node.created"
            :updated="selectedItem.node.updated"
          />
          <!-- 测试工程师 / 前端工程师专项：验证回执（前端另列改动组件与校验脚本） -->
          <TaskReceiptPanel
            v-else-if="selectedPanelKey === 'receipt'"
            :task-id="selectedTaskId"
            :mode="receiptMode"
            :files="selectedFiles"
            @open-file="openSelectedFile"
          />
          <!-- 后端工程师专项：路由候选与改动文件 -->
          <TaskBackendPanel
            v-else-if="selectedPanelKey === 'backend-change'"
            :task-id="selectedTaskId"
            :files="selectedFiles"
            @open-file="openSelectedFile"
          />
          <!-- 架构师专项：设计文档产出与方案文档目录候选 -->
          <TaskArchitectDocPanel
            v-else-if="selectedPanelKey === 'docs'"
            :task-id="selectedTaskId"
            :files="selectedFiles"
            :directory="directory"
            @open-file="openSelectedFile"
          />
        </section>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import SessionGraphNode from './SessionGraphNode.vue'
import RoleAvatar from '../workbench/RoleAvatar.vue'
import TaskGitFlow from './TaskGitFlow.vue'
import TaskChangeSummary from './TaskChangeSummary.vue'
import TaskDdlPanel from './TaskDdlPanel.vue'
import TaskReceiptPanel from './TaskReceiptPanel.vue'
import TaskBackendPanel from './TaskBackendPanel.vue'
import TaskArchitectDocPanel from './TaskArchitectDocPanel.vue'
import TaskDocPreviewDialog from './TaskDocPreviewDialog.vue'
import { taskPanelKeyOf } from '../../utils/taskDetailPanels.js'
import { renderMarkdown } from '../../utils/sessionMarkdown.js'
import {
  buildTaskTimeline,
  buildDocLane,
  docFilesOf,
  groupAgentsOfTask,
  agentKeyOf,
  taskFailureReason,
  taskResultText,
  GRAPH_STATUS,
  ROLE_LABELS,
  TIMELINE_CARD_WIDTH,
  DOC_ROW_HEIGHT,
  DOC_ROW_GAP,
  formatDuration,
  formatListTime
} from '../../utils/sessionGraph.js'

const props = defineProps({
  // 关系图数据（buildSessionGraph + attachFiles 产物）：{ root, children, stats }
  graph: { type: Object, default: null },
  // 顶部四态统计筛选：'all' | 'running' | 'completed' | 'failed' | 'waiting'
  statusFilter: { type: String, default: 'all' },
  // 页面轮询时间（毫秒时间戳）：用于时间标签与「现在」标记
  now: { type: Number, default: 0 },
  // 根会话（首席技术官）最新一条带正文消息：{ id, role, roleLabel, created, text } 或 null
  rootLatestMessage: { type: Object, default: null },
  // 根会话上下文用量（2026-12-29）：{ used, limit, percent, ratio, level, exceeded, model }，首席技术官任务卡整卡进度条用
  rootContextUsage: { type: Object, default: () => ({ used: 0, limit: 0, percent: 0, ratio: 0, level: 0, exceeded: false, model: '' }) },
  // 运行中子会话最新一条带正文消息映射：{ [sessionID]: { id, role, roleLabel, created, text } }（时间线气泡用）
  taskLatestMessages: { type: Object, default: () => ({}) },
  // 选中任务最近 5 条会话消息映射：{ [sessionID]: { loading, loaded, error, list: [{ id, role, roleLabel, created, text }] } }（详情卡右侧「最近会话」面板用）
  taskRecentMessages: { type: Object, default: () => ({}) },
  // 当前项目目录（根会话 location.directory）：git_admin 任务明细的 Git 提交流程按此过滤项目记录
  directory: { type: String, default: '' }
})

const emit = defineEmits(['open-node', 'open-file', 'open-bubble', 'select-task'])

// 时间线布局常量（与模板样式保持一致）
const AXIS_Y = 150
const AXIS_TOP_SAFE = 8
const CARD_H = 40
const LANE_STEP = 46
const STEM_GAP = 12
const CARD_OFFSET_X = 15
// 卡片自身高度之外的层间缝（LANE_STEP - CARD_H = 6）
const CARD_GAP = LANE_STEP - CARD_H
// 气泡与卡片间距、气泡最大高度（正文最多三行 45px + 头部约 16px + 间距 2px + 内边距 12px + 边框 2px）
// 气泡所在层为它预留 BUBBLE_SPACE 纵向空间，避免纵叠后气泡盖住相邻层卡片
const BUBBLE_GAP = 8
const BUBBLE_MAX_H = 80
const BUBBLE_SPACE = BUBBLE_GAP + BUBBLE_MAX_H
// 时间线基础高度（无叠加基准 238）
const TIMELINE_H = 238
// 时间点下方时间标签行与底部留白（238 = 150 + 12 + 40 + 36）
const TIMELINE_BOTTOM_PAD = 36
// 输出文档泳道：标题行高、与时间线主体的间距、底部留白（泳道计入容器高度，随整体缩放滚动）
const DOC_LANE_HEAD_H = 26
const DOC_LANE_GAP = 14
const DOC_LANE_BOTTOM_PAD = 12
// 点击 agent 头像后自动缩放全局比例：按该 agent 节点跨度适配可视区，限制缩放范围
const AGENT_SCALE_MIN = 0.35
const AGENT_SCALE_MAX = 1.4
// 节点跨度两侧留白与滚动容器左右内边距（对应 .sg-timeline-scroll padding: 0 14px）
const AGENT_SPAN_PAD_X = 20
const SCROLLER_PAD_X = 28

const children = computed(() => (Array.isArray(props.graph?.children) ? props.graph.children : []))
const rootNode = computed(() => props.graph?.root || null)
const nowMs = computed(() => (Number.isFinite(props.now) && props.now > 0 ? props.now : Date.now()))

// 时间线节点：根会话（首席技术官任务）+ 子会话（2026-12-24 用户确认：CTO 节点划入时间线，
// 按根会话创建时间定位，计入头像组统计与「N 个任务」）
const timelineNodes = computed(() => {
  const list = Array.isArray(children.value) ? children.value : []
  const root = rootNode.value
  return root && typeof root === 'object' ? [root, ...list] : list
})

// 任务级时间线数据：由纯函数计算位置、轨道、刻度与默认选中任务
// （同一分钟的多个任务共享同一横坐标，lane 大于 1 表示纵轴叠加层数）
const view = computed(() => buildTaskTimeline(timelineNodes.value, { now: nowMs.value }))

// 上下两侧最大叠加层数：同分钟多任务纵向叠加后可能超过单层
function maxLaneOn(items, side) {
  let max = 0
  for (const it of items) {
    if (it && it.side === side && Number.isFinite(it.lane) && it.lane > max) max = it.lane
  }
  return max
}
const laneExtent = computed(() => {
  const items = view.value.items || []
  return {
    up: Math.max(1, maxLaneOn(items, 'up')),
    down: Math.max(1, maxLaneOn(items, 'down'))
  }
})

// 运行中任务会话气泡所在层：按侧记录带气泡的 lane（气泡紧贴卡片外侧，纵向空间需由布局预留不遮挡卡片）
function hasBubbleItem(item) {
  return !!item && item.status === 'running' && !!taskLatestOf(item.node)
}
const bubbleLayers = computed(() => {
  const up = new Set()
  const down = new Set()
  for (const it of view.value.items || []) {
    if (!hasBubbleItem(it)) continue
    if (it.side === 'up') up.add(it.lane)
    else down.add(it.lane)
  }
  return { up, down }
})

// 一侧总高度：轴到该侧最外沿的占用（轴到首层间距 + 各层卡片 + 层间缝 + 带气泡层的预留空间）
function sideSpan(lanes, layers) {
  let span = STEM_GAP + lanes * CARD_H + (lanes - 1) * CARD_GAP
  for (let L = 1; L <= lanes; L += 1) {
    if (layers.has(L)) span += BUBBLE_SPACE
  }
  return span
}

// 时间轴基线 y：上侧卡片与气泡总占用超过既有余量时下移时间轴，保证顶部内容不顶出画布（顶部留 8px 安全边）
const axisY = computed(() => Math.max(
  AXIS_Y,
  AXIS_TOP_SAFE + sideSpan(laneExtent.value.up, bubbleLayers.value.up)
))

// 同侧各层卡片 top：从轴向外逐层累加，近轴一层带气泡时再让出 BUBBLE_SPACE，卡片与气泡互不遮挡
const laneTops = computed(() => {
  const up = {}
  const down = {}
  const bubbles = bubbleLayers.value
  const maxUp = laneExtent.value.up
  const maxDown = laneExtent.value.down
  let y = axisY.value - STEM_GAP - CARD_H
  up[1] = y
  for (let L = 2; L <= maxUp; L += 1) {
    y -= CARD_H + CARD_GAP + (bubbles.up.has(L - 1) ? BUBBLE_SPACE : 0)
    up[L] = y
  }
  y = axisY.value + STEM_GAP
  down[1] = y
  for (let L = 2; L <= maxDown; L += 1) {
    y += CARD_H + CARD_GAP + (bubbles.down.has(L - 1) ? BUBBLE_SPACE : 0)
    down[L] = y
  }
  return { up, down }
})

// 本次任务各 agent 任务数（含首席技术官根会话）：时间线左上角迷你头像组的展示数据（按数量降序）
const agentGroups = computed(() => groupAgentsOfTask(timelineNodes.value))

// 当前筛选的 agent：空串 = 全部；点击头像选中后只保留该 agent 的节点，其余节点变淡
const activeAgent = ref('')

// 点击迷你头像：选中该 agent（再点同一头像取消），并触发时间线全局比例自动缩放（见 timelineScale）与滚动定位
function toggleAgent(agent) {
  if (typeof agent !== 'string' || !agent) return
  activeAgent.value = activeAgent.value === agent ? '' : agent
  measureScroller()
  nextTick(() => (activeAgent.value ? focusAgentSpan() : scrollToLatest()))
}

// 迷你头像悬浮文案：基础信息 + 操作提示（已筛选提示再点取消）
function agentMiniTitle(g) {
  const base = agentGroupTitle(g)
  return activeAgent.value === g?.agent
    ? `${base}（已筛选，点击取消）`
    : `${base}（点击只看该 agent 并自动缩放到全部任务节点）`
}

// 迷你头像悬浮/无障碍文案：agent · 岗位 · 子任务数（含运行中与失败补充）
function agentGroupTitle(g) {
  if (!g) return ''
  const role = g.roleKey ? (ROLE_LABELS[g.roleKey] || ROLE_LABELS.generic) : '未设岗'
  const extra = []
  if (g.running > 0) extra.push(`运行中 ${g.running}`)
  if (g.failed > 0) extra.push(`失败 ${g.failed}`)
  return `${g.agent} · ${role} · 本次任务 ${g.count} 个任务${extra.length ? `（${extra.join('，')}）` : ''}`
}

// 用户选中的任务索引：切换根会话时清空，轮询刷新时若仍存在则保持
const selectedIndex = ref(null)
// 下方任务详情卡容器（2026-12-30 点击节点放大展开动效：测量卡片最终位置为动画终点）
const detailRef = ref(null)
// 详情卡收起态（2026-12-30 用户要求：再次点击已选中的节点卡片收起详情卡）
const detailCollapsed = ref(false)
// 收起动画进行中标记（动画期间再次点同一节点按重新展开处理）
let detailClosing = false
// 展开/收起动效进行中的飞行克隆与其 WAAPI 动画（连续点击时先清理上一次）
let detailGhost = null
let detailAnim = null

// 根会话最新一条消息：只展示含正文文本的对象（无消息或格式异常时不渲染该区块）
const rootLatest = computed(() => {
  const msg = props.rootLatestMessage
  if (!msg || typeof msg !== 'object') return null
  if (typeof msg.text !== 'string' || !msg.text.trim()) return null
  return {
    role: typeof msg.role === 'string' ? msg.role : '',
    roleLabel: typeof msg.roleLabel === 'string' && msg.roleLabel ? msg.roleLabel : '会话',
    created: msg.created,
    text: msg.text
  }
})

// 根会话最新消息时间：当天只显示时:分，跨天带月-日（与弹窗口径一致）
const rootLatestTime = computed(() => formatListTime(rootLatest.value?.created, nowMs.value))

// 根会话最新消息悬浮全文：角色 + 完整正文
const rootLatestTitle = computed(() => {
  const msg = rootLatest.value
  return msg ? `${msg.roleLabel}：${msg.text}` : ''
})

// 最新会话 Markdown 渲染（2026-12-28 用户要求）：先按 Markdown 渲染成 HTML 再展示，空文本返回空串
const rootLatestHtml = computed(() => renderMarkdown(rootLatest.value?.text || ''))

// ===== 最新会话折叠展开（2026-12-28 用户要求）=====
// 超出两行自动折叠；点一下会话展开全部正文（卡片向下撑开推动时间线），再点一下会话框收起；点其它位置不做操作；Esc 可收起
const rootLatestTextRef = ref(null)
const rootLatestOverflow = ref(false)
const rootLatestExpanded = ref(false)

// 量测最新会话正文是否超出两行：折叠态比 scrollHeight 与 clientHeight；展开态用两行行高阈值判断（内容变短自动收起）
function measureRootLatestOverflow() {
  const el = rootLatestTextRef.value
  if (!el) {
    rootLatestOverflow.value = false
    rootLatestExpanded.value = false
    return
  }
  if (rootLatestExpanded.value) {
    const lineHeight = parseFloat(window.getComputedStyle(el).lineHeight) || 20
    rootLatestOverflow.value = el.scrollHeight > lineHeight * 2 + 1
  } else {
    rootLatestOverflow.value = el.scrollHeight > el.clientHeight + 1
  }
  if (!rootLatestOverflow.value) rootLatestExpanded.value = false
}

// 点击会话：内容超出两行时在展开与收起之间切换（点其它位置不做操作）
function toggleRootLatest() {
  if (!rootLatestOverflow.value) return
  rootLatestExpanded.value = !rootLatestExpanded.value
}

// 收起最新会话（按 Esc 键触发）
function collapseRootLatest() {
  if (!rootLatestExpanded.value) return
  rootLatestExpanded.value = false
}

function onRootLatestDocKeydown(e) {
  if (e && e.key === 'Escape') collapseRootLatest()
}

// 运行中任务最新一条会话消息（时间线气泡）：按节点 id 从映射中取，非法或空正文返回 null
// 首席技术官根会话不在 taskLatestMessages 映射里，回退 rootLatestMessage（同一「最新一条带正文消息」口径）
function taskLatestOf(node) {
  const map = props.taskLatestMessages
  const id = node && typeof node.id === 'string' ? node.id : ''
  if (!id || !map || typeof map !== 'object') return null
  let msg = map[id]
  if (!msg && rootNode.value && id === rootNode.value.id) msg = props.rootLatestMessage
  if (!msg || typeof msg !== 'object') return null
  if (typeof msg.text !== 'string' || !msg.text.trim()) return null
  return {
    role: typeof msg.role === 'string' ? msg.role : '',
    roleLabel: typeof msg.roleLabel === 'string' && msg.roleLabel ? msg.roleLabel : '会话',
    created: msg.created,
    text: msg.text
  }
}

// 气泡悬浮全文：角色 + 完整正文
function bubbleTitle(node) {
  const msg = taskLatestOf(node)
  return msg ? `${msg.roleLabel}：${msg.text}` : ''
}

// 点击运行中任务气泡：透传该任务节点（会话 id）给页面打开会话抽屉，抽屉自动定位到该会话
function openBubble(item) {
  const node = item && item.node ? item.node : null
  if (!node || typeof node.id !== 'string' || !node.id) return
  emit('open-bubble', node)
}

// 气泡时间：当天只显示时:分，跨天带月-日（与弹窗口径一致）
function bubbleTime(item) {
  const msg = taskLatestOf(item?.node)
  return formatListTime(msg?.created, nowMs.value)
}

// 时间线上是否有运行中任务气泡：有气泡时时间线容器加高，给下侧气泡留出空间
const hasTaskBubbles = computed(() =>
  view.value.items.some((it) => it.status === 'running' && !!taskLatestOf(it.node))
)

// 气泡相对任务节点的位置：上侧节点气泡贴在卡片上方（底边距 BUBBLE_GAP），下侧节点气泡贴在卡片下方 BUBBLE_GAP
function bubbleStyle(item) {
  const left = (item.x - CARD_OFFSET_X) + 'px'
  const top = cardTop(item)
  const label = { '--sg-seq': seqOf(item) }
  if (item.side === 'up') {
    return { left, top: (top - BUBBLE_GAP) + 'px', transform: 'translateY(-100%)', ...label }
  }
  return { left, top: (top + CARD_H + BUBBLE_GAP) + 'px', ...label }
}

// 横向滚动容器：最右为最新时间节点，进入/切换会话时默认滚到最新节点
const scrollerRef = ref(null)
// 滚动容器可视宽度：用于计算点击 agent 头像后的全局缩放比例
const scrollerWidth = ref(0)

function measureScroller() {
  const el = scrollerRef.value
  if (el && el.clientWidth > 0) scrollerWidth.value = el.clientWidth
}

function onGraphWindowResize() {
  measureScroller()
  measureRootLatestOverflow()
}

function scrollToLatest() {
  const el = scrollerRef.value
  if (!el) return
  el.scrollLeft = Math.max(0, el.scrollWidth - el.clientWidth)
}

function scrollToItem(index) {
  const el = scrollerRef.value
  if (!el) return
  const item = view.value.items.find((it) => it.index === index)
  if (!item) return
  const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth)
  const target = Math.min(maxLeft, Math.max(0, SCROLLER_PAD_X + item.x * timelineScale.value - el.clientWidth / 2))
  if (typeof el.scrollTo === 'function') el.scrollTo({ left: target, behavior: 'smooth' })
  else el.scrollLeft = target
}

// 当前 agent 在时间线上的全部任务节点（与头像分组共用 agentKeyOf 口径）
function agentItemsOf(agent) {
  if (!agent) return []
  return view.value.items.filter((it) => agentKeyOf(it.node) === agent)
}

// 该 agent 任务节点在时间线上的横向跨度：按任务卡片宽度取最左到最右，并两侧留白
function agentSpanOf(items) {
  let left = Infinity
  let right = -Infinity
  for (const it of items) {
    const cardLeft = it.x - CARD_OFFSET_X
    left = Math.min(left, cardLeft - AGENT_SPAN_PAD_X)
    right = Math.max(right, cardLeft + TIMELINE_CARD_WIDTH + AGENT_SPAN_PAD_X)
  }
  return { left, right }
}

// 输出文档泳道排布数据：逐任务收集 .md/.mdx 产出并按行避让放置（纯函数，不改入参）
const docLane = computed(() => buildDocLane(view.value.items))
// 泳道高度：标题行 + 每行文档（无文档时按 1 行占位）+ 底部留白
const docLaneHeight = computed(() => DOC_LANE_HEAD_H + Math.max(1, docLane.value.rowCount) * (DOC_ROW_HEIGHT + DOC_ROW_GAP) + DOC_LANE_BOTTOM_PAD)
// 时间线内容高度：下侧（卡片 + 气泡预留）总占用 + 时间标签行留白 + 泳道（间距 + 高度）；
// 上侧叠加与气泡导致的轴基线下移已含在 axisY 内
const timelineBaseHeight = computed(() => Math.max(
  TIMELINE_H,
  axisY.value + sideSpan(laneExtent.value.down, bubbleLayers.value.down) + TIMELINE_BOTTOM_PAD
) + DOC_LANE_GAP + docLaneHeight.value)
// 泳道纵向起点：时间线主体（卡片/气泡占用）高度 + 间距；
// 主体高度 = timelineBaseHeight - 泳道占用（timelineBaseHeight 已含泳道，同源相减避免重复计算）
const docLaneTop = computed(() => timelineBaseHeight.value - docLaneHeight.value)

// 点击 agent 头像后的时间线全局缩放比例：未选 agent 为 1；
// 选中时按该 agent 全部节点的横向跨度适配可视宽度（自动缩小或放大，限制在 [0.35, 1.4]）
const timelineScale = computed(() => {
  if (!activeAgent.value) return 1
  const items = agentItemsOf(activeAgent.value)
  if (items.length === 0) return 1
  const viewport = (scrollerWidth.value || 0) - SCROLLER_PAD_X
  if (viewport <= 0) return 1
  const span = agentSpanOf(items)
  const spanWidth = Math.max(1, span.right - span.left)
  const fit = viewport / spanWidth
  const clamped = Math.min(AGENT_SCALE_MAX, Math.max(AGENT_SCALE_MIN, fit))
  return Math.round(clamped * 1000) / 1000
})

// 舞台尺寸：按缩放后的时间线实际占位，保证滚动区域与视觉一致
const stageStyle = computed(() => ({
  width: Math.ceil(view.value.trackWidth * timelineScale.value) + 'px',
  height: Math.ceil(timelineBaseHeight.value * timelineScale.value) + 'px'
}))

// 时间线整体缩放（transform 不改变内部坐标，节点/气泡仍按原 px 排布，全局等比缩放；
// 高度随同分钟叠加层数动态增长，避免多层卡片被裁切）
const timelineStyle = computed(() => ({
  width: view.value.trackWidth + 'px',
  height: timelineBaseHeight.value + 'px',
  transform: `scale(${timelineScale.value})`,
  transformOrigin: 'top left'
}))

// 选中 agent 后：把该 agent 节点跨度在缩放后的中心滚到可视区中间，保证所有节点一眼可见
function focusAgentSpan() {
  const el = scrollerRef.value
  if (!el || !activeAgent.value) return
  const items = agentItemsOf(activeAgent.value)
  if (items.length === 0) return
  const k = timelineScale.value
  const span = agentSpanOf(items)
  const spanCenter = ((span.left + span.right) / 2) * k + SCROLLER_PAD_X
  const maxLeft = Math.max(0, el.scrollWidth - el.clientWidth)
  const target = Math.min(maxLeft, Math.max(0, spanCenter - el.clientWidth / 2))
  if (typeof el.scrollTo === 'function') el.scrollTo({ left: target, behavior: 'smooth' })
  else el.scrollLeft = target
}

onMounted(() => {
  measureScroller()
  nextTick(() => {
    scrollToLatest()
    measureScroller()
    measureRootLatestOverflow()
  })
  window.addEventListener('resize', onGraphWindowResize, { passive: true })
  document.addEventListener('keydown', onRootLatestDocKeydown)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onGraphWindowResize)
  document.removeEventListener('keydown', onRootLatestDocKeydown)
  clearDetailMotion()
})

watch(
  () => rootNode.value?.id || '',
  () => {
    selectedIndex.value = null
    detailCollapsed.value = false
    activeAgent.value = ''
    rootLatestExpanded.value = false
    rootLatestOverflow.value = false
    nextTick(() => {
      scrollToLatest()
      measureRootLatestOverflow()
    })
  }
)

// 最新会话内容更新 / 首次出现后重新量测是否超出两行（切换会话已由根节点 id 监听重置展开态）
watch(
  () => rootLatest.value?.text || '',
  () => {
    nextTick(measureRootLatestOverflow)
  }
)

// 轮询刷新后若筛选的 agent 已无任务，自动取消筛选，避免时间线一直全暗
watch(agentGroups, (list) => {
  if (activeAgent.value && !list.some((g) => g.agent === activeAgent.value)) {
    activeAgent.value = ''
  }
})

watch(
  () => view.value.items.length,
  (len, oldLen) => {
    if (len > 0 && len !== oldLen) {
      nextTick(() => (activeAgent.value ? focusAgentSpan() : scrollToLatest()))
    }
  }
)

// 选定/取消 agent 或缩放比例变化（窗口尺寸变化、任务列表变动）时：选中则聚焦该 agent 跨度，取消则回到最新节点
watch(
  timelineScale,
  () => {
    nextTick(() => (activeAgent.value ? focusAgentSpan() : scrollToLatest()))
  }
)

const activeIndex = computed(() => {
  const items = view.value.items
  if (!Array.isArray(items) || items.length === 0) return -1
  if (detailCollapsed.value) return -1 // 收起态：不选中任何节点，详情卡不渲染
  if (selectedIndex.value !== null && items.some((it) => it.index === selectedIndex.value)) {
    return selectedIndex.value
  }
  const def = view.value.defaultIndex
  return items.some((it) => it.index === def) ? def : items[0].index
})

const selectedItem = computed(() => {
  const items = view.value.items
  return items.find((it) => it.index === activeIndex.value) || null
})

// 点击节点卡片或时间点圆点：再次点击已选中的节点收起详情卡，其余情况选中并展开
function toggleTask(index, ev) {
  if (selectedItem.value && activeIndex.value === index && !detailClosing) {
    collapseDetail(index, ev)
    return
  }
  selectTask(index, ev)
}

// 选中任务并展开下方详情卡，把该节点滚到可视区
// 2026-12-30 用户要求：点击节点时详情卡从节点卡片位置开始放大，最后在下方展开（FLIP 克隆飞行）
function selectTask(index, ev) {
  if (typeof index !== 'number') return
  if (!view.value.items.some((it) => it.index === index)) return
  const fromRect = clickedNodeRect(ev)
  selectedIndex.value = index
  detailCollapsed.value = false
  nextTick(() => {
    scrollToItem(index)
    if (fromRect) playDetailExpand(fromRect)
  })
}

// 收起下方详情卡：克隆当前卡片从详情卡位置缩回被点击节点位置并淡出，结束后隐藏真实详情卡
function collapseDetail(index, ev) {
  const el = detailRef.value
  const fromRect = clickedNodeRect(ev)
  const canAnimate = !!el && !!fromRect
    && typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && typeof document !== 'undefined' && typeof el.animate === 'function'
    && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
  const cardRect = canAnimate ? el.getBoundingClientRect() : null
  if (!canAnimate || !cardRect || cardRect.width <= 0 || cardRect.height <= 0) {
    detailCollapsed.value = true
    return
  }
  clearDetailMotion()
  const ghost = createDetailGhost(el, cardRect)
  detailGhost = ghost
  detailClosing = true
  el.style.visibility = 'hidden'

  const dx = fromRect.left - cardRect.left
  const dy = fromRect.top - cardRect.top
  const sx = fromRect.width / cardRect.width
  const sy = fromRect.height / cardRect.height

  detailAnim = ghost.animate(
    [
      { transform: 'translate(0px, 0px) scale(1, 1)', opacity: 1, borderRadius: '12px' },
      {
        transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`,
        opacity: 0,
        borderRadius: '20px 10px 10px 20px'
      }
    ],
    { duration: 300, easing: 'cubic-bezier(0.4, 0, 0.2, 1)', fill: 'forwards' }
  )
  detailAnim.onfinish = () => {
    if (detailGhost !== ghost) return
    detailCollapsed.value = true
    clearDetailMotion()
  }
}

// 被点击节点的视口矩形（节点卡片或时间点圆点）；无事件或矩形不可用时返回 null
function clickedNodeRect(ev) {
  const target = ev && (ev.currentTarget || ev.target)
  if (!target || typeof target.getBoundingClientRect !== 'function') return null
  const rect = target.getBoundingClientRect()
  if (!rect || rect.width <= 0 || rect.height <= 0) return null
  return { left: rect.left, top: rect.top, width: rect.width, height: rect.height }
}

// 清理展开动效：取消在途动画、移除飞行克隆并恢复详情卡可见
function clearDetailMotion() {
  const anim = detailAnim
  const ghost = detailGhost
  detailAnim = null
  detailGhost = null
  detailClosing = false
  if (anim) {
    anim.onfinish = null
    anim.oncancel = null
    try {
      anim.cancel()
    } catch {
      // 动画可能已自然结束，忽略取消失败
    }
  }
  if (ghost && ghost.parentNode) ghost.parentNode.removeChild(ghost)
  const el = detailRef.value
  if (el) el.style.visibility = ''
}

// 创建飞行克隆：按目标矩形把详情卡克隆成 fixed 定位的悬浮层挂到 body，避免动画变换被 .graph-board 裁剪或撑出滚动条
function createDetailGhost(el, rect) {
  const ghost = el.cloneNode(true)
  ghost.setAttribute('aria-hidden', 'true')
  const style = ghost.style
  const cs = window.getComputedStyle(el)
  style.position = 'fixed'
  style.left = rect.left + 'px'
  style.top = rect.top + 'px'
  style.width = rect.width + 'px'
  style.height = rect.height + 'px'
  style.margin = '0'
  style.boxSizing = 'border-box'
  style.zIndex = '60'
  style.pointerEvents = 'none'
  style.overflow = 'hidden'
  style.transformOrigin = '0 0'
  style.willChange = 'transform, opacity'
  style.boxShadow = '0 18px 44px rgba(15, 23, 42, 0.18)'
  style.fontFamily = cs.fontFamily
  style.fontSize = cs.fontSize
  style.lineHeight = cs.lineHeight
  style.letterSpacing = cs.letterSpacing
  style.color = cs.color
  document.body.appendChild(ghost)
  return ghost
}

// 详情卡展开动效：克隆详情卡从被点击节点位置放大并下落到卡片最终位置，到位后显示真实详情卡。
// 克隆挂到 body 并用 fixed 定位，避免动画变换被 .graph-board 的 overflow: hidden 裁剪或撑出横向滚动条。
function playDetailExpand(fromRect) {
  const el = detailRef.value
  if (!el || !fromRect) return
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  if (typeof document === 'undefined' || typeof el.animate !== 'function') return
  const toRect = el.getBoundingClientRect()
  if (!toRect || toRect.width <= 0 || toRect.height <= 0) return

  clearDetailMotion()

  const ghost = createDetailGhost(el, toRect)
  detailGhost = ghost

  const dx = fromRect.left - toRect.left
  const dy = fromRect.top - toRect.top
  const sx = fromRect.width / toRect.width
  const sy = fromRect.height / toRect.height

  // 真实详情卡先隐藏占位，等克隆飞行到位后再显示，避免两卡重叠
  el.style.visibility = 'hidden'

  detailAnim = ghost.animate(
    [
      {
        transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`,
        opacity: 0.4,
        borderRadius: '20px 10px 10px 20px'
      },
      { offset: 0.55, opacity: 1 },
      { transform: 'translate(0px, 0px) scale(1, 1)', opacity: 1, borderRadius: '12px' }
    ],
    { duration: 440, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' }
  )
  detailAnim.onfinish = () => {
    if (detailGhost !== ghost) return
    const targetHeight = toRect.height
    clearDetailMotion()
    // 克隆飞行到位后：若等待期间最近会话数据到达使真实卡更高，再从目标高度平滑展开，衔接不跳变
    expandDetailHeight(targetHeight)
  }
}

// 详情卡到位后按实际高度展开：克隆到位时若真实卡因异步数据变高，从动画终态高度平滑过渡到实际高度
function expandDetailHeight(fromHeight) {
  const el = detailRef.value
  if (!el || !Number.isFinite(fromHeight) || fromHeight <= 0) return
  if (typeof el.animate !== 'function') return
  const nowRect = el.getBoundingClientRect()
  if (!nowRect || nowRect.height <= fromHeight + 4) return
  el.animate(
    [
      { height: fromHeight + 'px', boxSizing: 'border-box', overflow: 'hidden' },
      { height: nowRect.height + 'px', boxSizing: 'border-box', overflow: 'hidden' }
    ],
    { duration: 180, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
  )
}

// 点击详情卡「查看全部」或最近会话消息项：打开选中任务的完整会话弹窗（透传 open-node，由页面打开 SubSessionDialog）
function openTaskSession() {
  if (!selectedItem.value) return
  emit('open-node', selectedItem.value.node)
}

// 任务卡片纵向位置：按动态层位置表 laneTops 取 top（带气泡层的预留空间已计入），
// 未匹配到层时按轴基线与层步距兜底估算
function cardTop(item) {
  const side = item.side === 'up' ? 'up' : 'down'
  const top = laneTops.value[side][item.lane]
  if (Number.isFinite(top)) return top
  const step = (item.lane - 1) * LANE_STEP
  return item.side === 'up'
    ? axisY.value - STEM_GAP - CARD_H - step
    : axisY.value + STEM_GAP + step
}

// 切换任务进入动画的从左到右序号（seq 按时间点 x 递增；节奏 1 秒 10 个节点 = 每节点间隔 100ms，封顶 20 避免节点多时延迟过长）
function seqOf(item) {
  const seq = Number(item && item.seq)
  return String(Number.isFinite(seq) ? Math.min(Math.max(seq, 0), 20) : 0)
}

function cardStyle(item) {
  return {
    left: (item.x - CARD_OFFSET_X) + 'px',
    top: cardTop(item) + 'px',
    '--sg-seq': seqOf(item)
  }
}

// 连接卡片与时间轴圆点的虚线（圆点在同一时间点内沿轴向右微错开，连接线跟随各自圆点 dotX）
function stemStyle(item) {
  const top = cardTop(item)
  const axis = axisY.value
  const left = (Number.isFinite(item.dotX) ? item.dotX : item.x) + 'px'
  const base = { left, '--sg-seq': seqOf(item) }
  if (item.side === 'up') {
    return { ...base, top: (top + CARD_H) + 'px', height: Math.max(0, axis - top - CARD_H) + 'px' }
  }
  return { ...base, top: axis + 'px', height: Math.max(0, top - axis) + 'px' }
}

// 子会话统计：缺字段兜底 0；进度分段条按四态数量分配宽度
const stats = computed(() => {
  const raw = props.graph?.stats && typeof props.graph.stats === 'object' ? props.graph.stats : {}
  const count = (v) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)
  return {
    total: count(raw.total) || children.value.length,
    running: count(raw.running),
    completed: count(raw.completed),
    failed: count(raw.failed),
    waiting: count(raw.waiting)
  }
})

const progressSegs = computed(() => {
  const s = stats.value
  return [
    { key: 'completed', count: s.completed },
    { key: 'running', count: s.running },
    { key: 'failed', count: s.failed },
    { key: 'waiting', count: s.waiting }
  ].filter((seg) => seg.count > 0)
})

const progressLabel = computed(() => {
  const s = stats.value
  return `子会话 ${s.total}：已完成 ${s.completed}，运行中 ${s.running}，失败 ${s.failed}，等待中 ${s.waiting}`
})

// 不匹配状态筛选的任务节点置灰：筛选为 all 或非法值时不置灰
function isDimStatus(status) {
  const filter = props.statusFilter
  if (filter === 'all' || !GRAPH_STATUS[filter]) return false
  return status !== filter
}

// 不匹配 agent 筛选的任务节点置灰：未选 agent 时不置灰（口径与头像分组共用 agentKeyOf）
function isDimAgent(node) {
  if (!activeAgent.value) return false
  return agentKeyOf(node) !== activeAgent.value
}

// 节点卡片与时间轴圆点是否变淡：状态筛选与 agent 筛选任一不匹配即变淡
function isDimItem(item) {
  return isDimStatus(item.status) || isDimAgent(item.node)
}

// ===== 输出文档泳道交互（2026-12-24） =====
const docPreviewVisible = ref(false)
const docPreviewDocs = ref([])
const docPreviewIndex = ref(0)
// 「+N」折叠入口打开完整列表时定位的初始下标：直出文档之后第一篇
function docShownCount(entry) {
  return entry?.shown?.length || 0
}
// 点击文档 chip / 「+N」：打开预览弹窗（传该任务全部文档，chip 定位到所点文档、+N 定位到第一篇折叠文档），
// 并同步选中该任务（复用既有选中逻辑，与节点点击同一口径）
function openDocPreview(entry, idx) {
  const item = view.value.items.find((it) => it.index === entry?.index)
  const docs = item ? docFilesOf(item.node) : []
  docPreviewDocs.value = docs
  const i = Number.isFinite(idx) && idx >= 0 ? Math.min(idx, Math.max(0, docs.length - 1)) : 0
  docPreviewIndex.value = i
  docPreviewVisible.value = true
  selectTask(entry?.index)
}
// 泳道文档组是否置灰：复用节点筛选口径（状态筛选 / agent 筛选任一不匹配即置灰；找不到对应任务视为置灰）
function isDimDocEntry(entry) {
  const item = view.value.items.find((it) => it.index === entry?.index)
  return item ? isDimItem(item) : true
}

// 状态中文文案：失败显示「需处理」
function statusText(status) {
  if (status === 'failed') return '需处理'
  return GRAPH_STATUS[status]?.label || '等待中'
}

// 子会话标题：空标题兜底
function nodeTitle(node) {
  const title = node && node.title
  return typeof title === 'string' && title.trim() ? title : '未命名任务'
}

// 岗位中文名：优先节点已有 roleLabel，其次岗位 key 映射
function roleLabelOf(node) {
  if (node && typeof node.roleLabel === 'string' && node.roleLabel) return node.roleLabel
  const key = node && node.roleKey
  return (key && ROLE_LABELS[key]) || ROLE_LABELS.generic
}

// 节点读屏与悬浮文案：标题 · 岗位 · 状态
function nodeLabel(item) {
  if (!item) return ''
  return `${nodeTitle(item.node)} · ${roleLabelOf(item.node)} · ${statusText(item.status)}`
}

// 详情卡派生字段
const selectedDuration = computed(() => formatDuration(selectedItem.value?.node?.durationMs))
const selectedFailureReason = computed(() => taskFailureReason(selectedItem.value?.node))
const selectedResultText = computed(() => taskResultText(selectedItem.value?.node))
const selectedFiles = computed(() => {
  const files = selectedItem.value?.node?.files
  return Array.isArray(files) ? files.filter((f) => f && typeof f.file === 'string' && f.file) : []
})

// 选中任务是否 git_admin 岗位（2026-12-23：仅该岗位明细卡展示当前项目 Git 提交流程二级入口）
const selectedIsGitAdmin = computed(() => {
  const node = selectedItem.value?.node
  return !!node && (node.roleKey === 'git_admin' || node.agent === 'git_admin')
})

// 选中任务会话 id：传给 TaskGitFlow 用于切换任务时收起并清空旧数据；也用于取最近会话消息
const selectedTaskId = computed(() => {
  const id = selectedItem.value?.node?.id
  return typeof id === 'string' ? id : ''
})

// 选中任务最近 5 条会话消息（右侧「最近会话」面板数据，由页面拉取后经 taskRecentMessages 传入）
const selectedRecent = computed(() => {
  const map = props.taskRecentMessages
  const id = selectedTaskId.value
  const raw = id && map && typeof map === 'object' ? map[id] : null
  if (!raw || typeof raw !== 'object') return { loading: false, error: '', list: [] }
  const list = Array.isArray(raw.list)
    ? raw.list.filter((m) => m && typeof m === 'object' && typeof m.text === 'string' && m.text.trim())
    : []
  return {
    loading: !!raw.loading,
    error: typeof raw.error === 'string' ? raw.error : '',
    list
  }
})

// 最近会话单条消息时间：当天只显示时:分，跨天带月-日（与弹窗口径一致）
function recentTime(created) {
  return formatListTime(created, nowMs.value)
}

// 最近会话加载失败重试：重新通知页面拉取当前选中任务的最近消息
function retrySelectedRecent() {
  if (!selectedItem.value) return
  emit('select-task', selectedItem.value.node)
}

// 选中任务变化（含根会话切换、轮询后默认选中）：通知页面拉取该任务的最近 5 条会话消息
watch(
  selectedTaskId,
  (id) => {
    const node = selectedItem.value?.node
    if (id && node) emit('select-task', node)
  },
  { immediate: true, flush: 'post' }
)

// 岗位专项面板 key：统一从 taskDetailPanels 注册表解析，未注册岗位返回空串（只展示通用变更概览）
const selectedPanelKey = computed(() => taskPanelKeyOf(selectedItem.value?.node?.roleKey))

// 验证回执面板模式：前端工程师额外展示改动组件与校验脚本，其余（测试工程师）只展示验证回执
const receiptMode = computed(() => (selectedItem.value?.node?.roleKey === 'frontend' ? 'frontend' : 'tester'))

// 专项面板内点击文件：透传给页面打开文件差异弹窗
function openSelectedFile(f) {
  if (!selectedItem.value) return
  emit('open-file', f, selectedItem.value.node)
}
</script>

<style scoped>
.sg-canvas-wrap {
  position: relative;
  width: 100%;
  padding-bottom: 4px;
}

.graph-board {
  box-sizing: border-box;
  padding: 12px 0 14px;
  border: 1px solid var(--am-border);
  border-radius: 16px;
  background: var(--am-bg-card);
  box-shadow: 0 1px 3px rgba(15, 23, 42, 0.04);
  overflow: hidden;
}

/* 根会话行 */
.sg-root-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 18px;
  margin: 0 14px 10px;
  padding: 10px 12px;
  border: 1px solid #f0e2be;
  border-radius: 12px;
  background: linear-gradient(135deg, #fffdf7 0%, #fff 60%);
}
.sg-root-node {
  flex: 1 1 360px;
  min-width: 280px;
  max-width: 640px;
}
.sg-root-status-area {
  flex: 1 1 460px;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  flex-wrap: wrap;
  gap: 10px 14px;
  margin-left: auto;
}
.sg-root-stats {
  min-width: 0;
}
.sg-root-side {
  flex: 0 1 220px;
  width: 220px;
  max-width: 100%;
}
.sg-root-side-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 5px;
  font-size: 11px;
  color: #6b7280;
  white-space: nowrap;
}
.sg-root-side-head b {
  font-weight: 600;
  color: #15803d;
}
.sg-segbar {
  display: flex;
  height: 8px;
  border-radius: 99px;
  overflow: hidden;
  gap: 2px;
  background: #f1f5f9;
}
.sg-seg {
  display: block;
  height: 100%;
  border-radius: 99px;
}
.sg-seg.seg-completed { background: #22c55e; }
.sg-seg.seg-running {
  background: repeating-linear-gradient(45deg, #3b82f6 0 6px, #60a5fa 6px 12px);
  background-size: 16px 16px;
  animation: sg-seg-stripes 1s linear infinite;
}
.sg-seg.seg-failed { background: #ef4444; }
.sg-seg.seg-waiting { background: #cbd5e1; }

/* 根会话行：最新一条会话内容（2026-12-22 用户要求：首席技术官那一行实时更新最新会话） */
.sg-root-latest {
  flex: 1 1 100%;
  min-width: 0;
  padding: 8px 10px;
  border: 1px solid #f1e4c3;
  border-radius: 10px;
  background: #fffdf7;
  /* 切换任务后最新会话随后冒出（2026-12-25 用户要求） */
  transform-origin: left center;
  animation: sg-enter-bubble 0.42s cubic-bezier(0.22, 1, 0.36, 1) 0.12s backwards;
}
/* 可展开态（超出两行）显示手型与悬停反馈；展开后仍可点击会话框收起 */
.sg-root-latest.is-expandable {
  cursor: pointer;
}
.sg-root-latest.is-expandable:hover {
  border-color: #e6c878;
}
.sg-root-latest.is-expanded {
  cursor: pointer;
}
.sg-root-latest-toggle {
  margin-left: auto;
  font-size: 11px;
  color: #8a6508;
  white-space: nowrap;
}
.sg-root-latest-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-bottom: 4px;
  font-size: 11px;
  color: #6b7280;
}
.sg-root-latest-label {
  font-weight: 600;
  color: #8a6508;
}
.sg-root-latest-role {
  padding: 1px 7px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
  font-weight: 600;
}
.sg-root-latest-role.is-assistant {
  background: #e0f2fe;
  color: #0369a1;
}
.sg-root-latest-role.is-user {
  background: #fef3c7;
  color: #92400e;
}
/* 最新会话正文：Markdown 渲染后的块级 HTML；折叠态限制两行高度并裁切（-webkit-line-clamp 对块级子元素不可靠） */
.sg-root-latest-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.6;
  color: #374151;
  overflow-wrap: break-word;
  word-break: break-word;
  max-height: calc(1.6em * 2);
  overflow: hidden;
}
/* 展开态：解除两行高度限制，展示全部会话内容（卡片随内容向下撑开，推动下方时间线） */
.sg-root-latest.is-expanded .sg-root-latest-text {
  max-height: none;
  overflow: visible;
}
/* Markdown 正文排版（v-html 内容需 :deep 才能命中；与 SessionMessageFlow 的 .msg-markdown 同口径，字号更紧凑） */
.sg-root-latest-md :deep(p) {
  margin: 0 0 4px;
}
.sg-root-latest-md :deep(p:last-child) {
  margin-bottom: 0;
}
.sg-root-latest-md :deep(h1),
.sg-root-latest-md :deep(h2),
.sg-root-latest-md :deep(h3),
.sg-root-latest-md :deep(h4) {
  margin: 6px 0 4px;
  font-size: 13px;
  font-weight: 600;
  color: #1f2937;
}
.sg-root-latest-md :deep(ul),
.sg-root-latest-md :deep(ol) {
  margin: 0 0 4px;
  padding-left: 18px;
}
.sg-root-latest-md :deep(li) {
  margin-bottom: 2px;
}
.sg-root-latest-md :deep(code) {
  background: #eef1f5;
  border-radius: 4px;
  padding: 1px 4px;
  font-family: ui-monospace, Menlo, monospace;
  font-size: 11.5px;
}
.sg-root-latest-md :deep(pre) {
  background: #1f2430;
  color: #e6e6e6;
  border-radius: 8px;
  padding: 8px 10px;
  overflow-x: auto;
  margin: 0 0 4px;
}
.sg-root-latest-md :deep(pre code) {
  background: transparent;
  padding: 0;
  color: inherit;
  font-size: 11.5px;
}
.sg-root-latest-md :deep(blockquote) {
  margin: 0 0 4px;
  padding: 2px 8px;
  border-left: 2px solid #cbd5e1;
  color: #64748b;
}
.sg-root-latest-md :deep(table) {
  border-collapse: collapse;
  width: 100%;
  margin: 0 0 4px;
  font-size: 11.5px;
}
.sg-root-latest-md :deep(th),
.sg-root-latest-md :deep(td) {
  border: 1px solid #e2e8f0;
  padding: 2px 6px;
  text-align: left;
}
.sg-root-latest-md :deep(th) {
  background: #f1f5f9;
  font-weight: 600;
}
.sg-root-latest-md :deep(a) {
  color: #2563eb;
}
.sg-root-latest-md :deep(img) {
  max-width: 100%;
  border-radius: 6px;
}
.sg-root-latest-md :deep(hr) {
  border: none;
  border-top: 1px solid #e5e7eb;
  margin: 6px 0;
}

/* 任务时间线标题 */
.sg-timeline-hd {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 4px 8px;
  padding: 0 16px;
  margin-bottom: 4px;
  font-size: 11px;
  color: #6b7280;
}
.sg-timeline-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: #374151;
}
/* 方案 A「光轨玻璃」：标题前 3px 蓝色渐变小竖条 */
.sg-timeline-title::before {
  content: '';
  flex: none;
  width: 3px;
  height: 12px;
  border-radius: 2px;
  background: linear-gradient(180deg, #60a5fa, #2563eb);
}
/* 标题行左侧：标题 + 本次任务 agent 迷你头像组 */
.sg-timeline-hd-left {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 10px;
  min-width: 0;
}
/* 本次任务 agent 迷你头像组（参考 BriefingCard 员工简报 .mini-agent-strip 口径） */
.sg-agent-strip {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
  padding: 5px 3px 0;
  min-width: 0;
}
.sg-agent-mini {
  position: relative;
  width: 28px;
  height: 28px;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border: 1px solid var(--am-border);
  border-radius: 50%;
  background: var(--am-bg-card);
  box-sizing: border-box;
  font: inherit;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease;
}
.sg-agent-mini:hover,
.sg-agent-mini:focus-visible {
  border-color: #3b82f6;
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.18);
}
.sg-agent-mini:focus-visible {
  outline: 2px solid #3b82f6;
  outline-offset: 1px;
}
/* 筛选中的 agent 头像高亮，其余头像变淡提示当前只看某一 agent */
.sg-agent-mini.is-active {
  border-color: #3b82f6;
  box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.35);
}
.sg-agent-strip.has-filter .sg-agent-mini:not(.is-active) {
  opacity: 0.45;
}
.sg-agent-count {
  position: absolute;
  top: -5px;
  right: -6px;
  min-width: 14px;
  height: 14px;
  padding: 0 3px;
  border-radius: 999px;
  background: #2563eb;
  color: #fff;
  font-size: 10px;
  line-height: 14px;
  font-weight: 600;
  text-align: center;
  box-sizing: border-box;
}
.sg-agent-count.is-failed {
  background: #dc2626;
}

/* 横向任务时间线轨道 */
/* 方案 A「光轨玻璃」：时间线区域淡蓝渐变底与柔和蓝色光晕（不改宽高与内边距，避免影响缩放与坐标） */
.sg-timeline-scroll {
  overflow-x: auto;
  overflow-y: hidden;
  padding: 0 14px 8px;
  border-radius: 14px;
  background:
    radial-gradient(60% 120% at 55% 50%, rgba(96, 165, 250, 0.14), transparent 70%),
    linear-gradient(180deg, #f8fbff 0%, #edf4ff 100%);
}
/* 时间线舞台：承载全局缩放后的实际占位宽高（宽度与视觉缩放一致，空间不足时居中） */
.sg-timeline-stage {
  position: relative;
  margin: 0 auto;
}
.sg-timeline {
  position: relative;
  height: 238px;
  transform-origin: top left;
  transition: transform 0.24s ease;
}
/* 有运行中任务气泡时的静态兜底高度（实际高度由 timelineStyle 内联的 timelineBaseHeight 按叠加层与气泡预留动态计算） */
.sg-timeline.has-bubbles {
  height: 316px;
}
.sg-axis {
  position: absolute;
  left: 21px;
  right: 21px;
  top: 150px;
  height: 2px;
  border-radius: 2px;
  /* 方案 A「光轨玻璃」：蓝白渐变光轨 */
  background: linear-gradient(90deg, rgba(191, 219, 254, 0) 0%, #bfdbfe 12%, #60a5fa 50%, #bfdbfe 88%, rgba(191, 219, 254, 0) 100%);
  box-shadow: 0 0 10px rgba(96, 165, 250, 0.35);
}
.sg-dot-time {
  position: absolute;
  bottom: 4px;
  transform: translateX(-50%);
  font-size: 11px;
  line-height: 14px;
  color: #7c8aa5;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
  animation: sg-enter-fade 0.26s ease backwards;
  animation-delay: calc(120ms + var(--sg-seq, 0) * 100ms);
}
.sg-stem {
  position: absolute;
  width: 0;
  border-left: 1px dashed #93c5fd;
  pointer-events: none;
  animation: sg-enter-fade 0.26s ease backwards;
  animation-delay: calc(120ms + var(--sg-seq, 0) * 100ms);
}
.sg-dot {
  position: absolute;
  top: 145px;
  width: 10px;
  height: 10px;
  padding: 0;
  transform: translateX(-50%);
  border: 2px solid #fff;
  border-radius: 50%;
  background: #94a3b8;
  box-shadow: 0 0 0 1px rgba(59, 130, 246, 0.22), 0 0 0 4px rgba(96, 165, 250, 0.16);
  cursor: pointer;
  transition: box-shadow 0.16s ease, opacity 0.16s ease;
  animation: sg-enter-pop-center 0.3s ease backwards;
  animation-delay: calc(120ms + var(--sg-seq, 0) * 100ms);
}
.sg-dot:hover {
  box-shadow: 0 0 0 1px rgba(59, 130, 246, 0.35), 0 0 0 4px rgba(96, 165, 250, 0.25);
}
.sg-dot.st-completed { background: #22c55e; }
/* 运行中圆点：蓝色脉冲扩散环（2026-12-24 用户要求：执行中动效更强） */
.sg-dot.st-running {
  background: #3b82f6;
  --sg-dot-ring: 0 0 0 1px rgba(37, 99, 235, 0.3), 0 0 0 5px rgba(59, 130, 246, 0.22);
  animation: sg-enter-pop-center 0.3s ease backwards, sg-dot-pulse 1.4s ease-out infinite;
  animation-delay: calc(120ms + var(--sg-seq, 0) * 100ms), calc(120ms + var(--sg-seq, 0) * 100ms + 300ms);
}
.sg-dot.st-failed { background: #ef4444; }
.sg-dot.st-waiting { background: #94a3b8; }
.sg-dot.is-active {
  box-shadow: 0 0 0 2px #2563eb, 0 0 0 5px rgba(37, 99, 235, 0.18);
  /* 变量供运行中脉冲 keyframes 复用，选中蓝环 */
  --sg-dot-ring: 0 0 0 2px #2563eb, 0 0 0 5px rgba(37, 99, 235, 0.18);
  z-index: 2;
}
.sg-dot.is-dim {
  opacity: 0.35;
}

/* 任务节点卡片（复用缩小版 Agent 头像） */
.sg-task-node {
  position: absolute;
  z-index: 1;
  display: flex;
  align-items: center;
  gap: 5px;
  max-width: 178px;
  height: 40px;
  padding: 0 9px 0 4px;
  border: 1px solid rgba(147, 197, 253, 0.55);
  border-radius: 20px 10px 10px 20px;
  background: rgba(255, 255, 255, 0.78);
  box-shadow: 0 4px 14px rgba(59, 130, 246, 0.10);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  font: inherit;
  white-space: nowrap;
  cursor: pointer;
  transition: border-color 0.15s ease, box-shadow 0.15s ease, background 0.15s ease, opacity 0.16s ease;
  /* 时间线任务节点从左到右渐进铺开（2026-12-25 用户要求） */
  animation: sg-enter-pop 0.34s cubic-bezier(0.22, 1, 0.36, 1) backwards;
  animation-delay: calc(120ms + var(--sg-seq, 0) * 100ms);
}
.sg-task-node:hover,
.sg-task-node:focus-visible {
  border-color: rgba(96, 165, 250, 0.85);
  box-shadow: 0 6px 18px rgba(37, 99, 235, 0.16);
}
.sg-task-node.st-failed {
  border-color: #fecaca;
  background: rgba(255, 248, 248, 0.85);
}
/* 运行中节点：外发光呼吸 + 扩散波纹边框（2026-12-24 用户要求：执行中动效更强） */
.sg-task-node.st-running {
  border-color: #93c5fd;
  background: rgba(239, 246, 255, 0.82);
  animation: sg-enter-pop 0.34s cubic-bezier(0.22, 1, 0.36, 1) backwards, sg-task-glow 1.8s ease-in-out infinite;
  animation-delay: calc(120ms + var(--sg-seq, 0) * 100ms), calc(120ms + var(--sg-seq, 0) * 100ms + 340ms);
}
.sg-task-node.st-running::before {
  content: '';
  position: absolute;
  inset: -1px;
  border: 2px solid rgba(59, 130, 246, 0.55);
  border-radius: inherit;
  opacity: 0;
  pointer-events: none;
  animation: sg-task-ring 1.8s ease-out infinite;
}
.sg-task-node.is-active {
  border-color: #2563eb;
  background: #ffffff;
  box-shadow: 0 0 0 3px rgba(37, 99, 235, 0.14), 0 6px 18px rgba(37, 99, 235, 0.20);
  z-index: 3;
}
.sg-task-node.is-dim {
  opacity: 0.4;
}
.sg-task-avatar {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.sg-task-name {
  font-size: 12px;
  color: #1e293b;
  overflow: hidden;
  text-overflow: ellipsis;
}
.sg-task-node.st-failed .sg-task-name { color: #b91c1c; }
.sg-task-node.st-running .sg-task-name { color: #1d4ed8; }
.sg-task-status {
  flex: none;
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #94a3b8;
}
.sg-task-node.st-completed .sg-task-status { background: #22c55e; }
.sg-task-node.st-running .sg-task-status {
  background: #3b82f6;
  animation: sg-status-pulse 1.2s ease-in-out infinite;
}
.sg-task-node.st-failed .sg-task-status { background: #ef4444; }
.sg-task-node.st-waiting .sg-task-status { background: #94a3b8; }

/* 运行中任务会话气泡（2026-12-22 用户要求：节点旁实时展示 agent 最新会话内容） */
.sg-task-bubble {
  position: absolute;
  z-index: 3;
  /* 宽度随正文长度自适应：短文本收窄、长文本到上限换行；
     上限 196px（< 相邻时间点最小槽距 204px），避免同层相邻簇气泡横向重叠 */
  width: max-content;
  min-width: 88px;
  max-width: 196px;
  box-sizing: border-box;
  padding: 6px 8px;
  border: 1px solid #bfdbfe;
  border-radius: 10px;
  background: var(--am-bg-card);
  box-shadow: 0 4px 14px rgba(37, 99, 235, 0.14);
  /* 2026-12-23：气泡可点击打开会话抽屉（原 pointer-events: none 已移除） */
  cursor: pointer;
  font: inherit;
  text-align: left;
  color: inherit;
}
.sg-task-bubble:hover {
  border-color: #93c5fd;
  box-shadow: 0 6px 18px rgba(37, 99, 235, 0.22);
}
.sg-task-bubble:focus-visible {
  outline: 2px solid #3b82f6;
  outline-offset: 2px;
}
.sg-task-bubble::after {
  content: '';
  position: absolute;
  left: 50%;
  width: 8px;
  height: 8px;
  margin-left: -4px;
  background: var(--am-bg-card);
  border: 1px solid #bfdbfe;
  transform: rotate(45deg);
}
/* 切换任务后会话气泡冒出（2026-12-25 用户要求）：上侧气泡基准 transform 含 translateY(-100%)，由上侧专用关键帧保持 */
.sg-task-bubble.is-up {
  animation: sg-enter-bubble-up 0.4s cubic-bezier(0.22, 1, 0.36, 1) backwards;
  animation-delay: calc(180ms + var(--sg-seq, 0) * 100ms);
}
.sg-task-bubble.is-down {
  animation: sg-enter-bubble 0.4s cubic-bezier(0.22, 1, 0.36, 1) backwards;
  animation-delay: calc(180ms + var(--sg-seq, 0) * 100ms);
}
/* 上侧节点：气泡在节点上方，小尾巴朝下指向节点 */
.sg-task-bubble.is-up::after {
  bottom: -5px;
  border-top: none;
  border-left: none;
}
/* 下侧节点：气泡在节点下方，小尾巴朝上指向节点 */
.sg-task-bubble.is-down::after {
  top: -5px;
  border-bottom: none;
  border-right: none;
}
.sg-bubble-meta {
  display: flex;
  align-items: center;
  gap: 5px;
  margin-bottom: 2px;
  font-size: 10.5px;
  color: #94a3b8;
}
.sg-bubble-role {
  padding: 0 6px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
  font-weight: 600;
}
.sg-bubble-role.is-assistant {
  background: #e0f2fe;
  color: #0369a1;
}
.sg-bubble-role.is-user {
  background: #fef3c7;
  color: #92400e;
}
.sg-bubble-time {
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}
.sg-bubble-text {
  margin: 0;
  font-size: 11.5px;
  line-height: 15px;
  /* 最大长度：最多展示三行（3 × 15px = 45px），超出省略 */
  max-height: 45px;
  color: #374151;
  white-space: pre-wrap;
  word-break: break-word;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

/* 下方任务详情卡 */
.sg-task-detail {
  margin: 12px 14px 4px;
  padding: 12px 14px;
  border: 1px solid var(--am-border);
  border-radius: 12px;
  background: var(--am-bg-card);
}
.sg-detail-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}
.sg-detail-avatar {
  flex: none;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}
.sg-detail-title-wrap {
  min-width: 0;
}
.sg-detail-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.4;
  color: #1f2937;
  word-break: break-word;
}
.sg-detail-tags {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 5px;
}
.sg-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 8px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
}
.sg-badge.is-completed { background: #dcfce7; color: #15803d; }
.sg-badge.is-running { background: #dbeafe; color: #1d4ed8; }
.sg-badge.is-failed { background: #fee2e2; color: #b91c1c; }
.sg-badge.is-waiting { background: #f1f5f9; color: #475569; }
.sg-badge.is-role { background: #f1f5f9; color: #475569; }
.sg-detail-meta {
  font-size: 11px;
  color: #94a3b8;
}
/* 详情主体：左侧任务状态与执行结果，右侧「最近会话」（2026-12-24 用户确认方案B，替代原右侧生成文件模块） */
.sg-detail-body {
  display: flex;
  align-items: flex-start;
  gap: 16px;
  margin-top: 10px;
}
.sg-detail-grid {
  flex: 1 1 auto;
  min-width: 0;
  display: grid;
  grid-template-columns: 88px 1fr;
  gap: 8px 10px;
  margin: 0;
  font-size: 12px;
}
.sg-detail-recent {
  flex: 0 0 320px;
  max-width: 42%;
  min-width: 0;
  padding-left: 14px;
  border-left: 1px solid #f1f5f9;
}
.sg-recent-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.sg-recent-title {
  font-size: 12px;
  font-weight: 600;
  color: #64748b;
}
.sg-recent-all {
  padding: 0;
  border: none;
  background: transparent;
  color: #1d4ed8;
  font-size: 11.5px;
  cursor: pointer;
}
.sg-recent-all:hover,
.sg-recent-all:focus-visible {
  text-decoration: underline;
}
.sg-recent-state {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 0;
  font-size: 12px;
  color: #94a3b8;
}
.sg-recent-state.is-error {
  color: #b91c1c;
}
.sg-recent-retry {
  padding: 0;
  border: none;
  background: transparent;
  color: #1d4ed8;
  font-size: 12px;
  cursor: pointer;
}
.sg-recent-retry:hover,
.sg-recent-retry:focus-visible {
  text-decoration: underline;
}
.sg-recent-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  margin: 0;
  padding: 0;
  list-style: none;
}
.sg-recent-msg {
  display: block;
  width: 100%;
  padding: 6px 8px;
  border: 1px solid #f1f5f9;
  border-radius: 8px;
  background: #f8fafc;
  text-align: left;
  cursor: pointer;
}
.sg-recent-msg:hover,
.sg-recent-msg:focus-visible {
  border-color: #bfdbfe;
  background: #eff6ff;
}
.sg-recent-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 3px;
}
.sg-recent-role {
  padding: 0 6px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
  font-size: 10.5px;
  font-weight: 600;
}
.sg-recent-role.is-assistant {
  background: #e0f2fe;
  color: #0369a1;
}
.sg-recent-role.is-user {
  background: #fef3c7;
  color: #92400e;
}
.sg-recent-time {
  font-size: 10.5px;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}
.sg-recent-text {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  font-size: 12px;
  line-height: 1.45;
  color: #374151;
  word-break: break-word;
}
.sg-detail-grid dt {
  color: #94a3b8;
}
.sg-detail-grid dd {
  margin: 0;
  line-height: 1.6;
  color: #374151;
  word-break: break-word;
}
.sg-failure {
  margin-top: 4px;
  padding: 6px 9px;
  border: 1px solid #fecaca;
  border-radius: 8px;
  background: #fef2f2;
  color: #b91c1c;
}
@keyframes sg-seg-stripes {
  from { background-position: 0 0; }
  to { background-position: 16px 0; }
}

/* 运行中节点外发光呼吸、波纹边框扩散、状态点与时间轴圆点脉冲（2026-12-24） */
@keyframes sg-task-glow {
  0%,
  100% {
    box-shadow: 0 0 0 2px rgba(59, 130, 246, 0.22), 0 3px 12px rgba(59, 130, 246, 0.32);
  }
  50% {
    box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.38), 0 6px 20px rgba(59, 130, 246, 0.55);
  }
}
@keyframes sg-task-ring {
  0% {
    opacity: 0.75;
    transform: scale(1);
  }
  75% {
    opacity: 0;
    transform: scale(1.1, 1.32);
  }
  100% {
    opacity: 0;
    transform: scale(1.1, 1.32);
  }
}
@keyframes sg-status-pulse {
  0%,
  100% {
    box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.55);
    transform: scale(1);
  }
  50% {
    box-shadow: 0 0 0 4px rgba(59, 130, 246, 0);
    transform: scale(1.3);
  }
}
@keyframes sg-dot-pulse {
  0% {
    box-shadow: 0 0 0 0 rgba(59, 130, 246, 0.65), var(--sg-dot-ring);
  }
  70% {
    box-shadow: 0 0 0 9px rgba(59, 130, 246, 0), var(--sg-dot-ring);
  }
  100% {
    box-shadow: 0 0 0 9px rgba(59, 130, 246, 0), var(--sg-dot-ring);
  }
}

/* 切换任务进入动画（2026-12-25 用户要求）：最新会话/气泡冒出 + 时间线节点从左到右渐进铺开 */
@keyframes sg-enter-fade {
  from { opacity: 0; }
  to { opacity: 1; }
}
@keyframes sg-enter-pop {
  from { opacity: 0; transform: translateY(8px) scale(0.92); }
  to { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes sg-enter-pop-center {
  from { opacity: 0; transform: translateX(-50%) translateY(6px) scale(0.5); }
  to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
}
@keyframes sg-enter-bubble {
  0% { opacity: 0; transform: translateY(6px) scale(0.78); }
  65% { opacity: 1; transform: translateY(-1px) scale(1.03); }
  100% { opacity: 1; transform: translateY(0) scale(1); }
}
@keyframes sg-enter-bubble-up {
  0% { opacity: 0; transform: translateY(-100%) translateY(6px) scale(0.78); }
  65% { opacity: 1; transform: translateY(-100%) translateY(-1px) scale(1.03); }
  100% { opacity: 1; transform: translateY(-100%) translateY(0) scale(1); }
}

@media (max-width: 560px) {
  .sg-timeline-sub {
    display: none;
  }
  .sg-detail-grid {
    grid-template-columns: 72px 1fr;
  }
  .sg-detail-body {
    flex-direction: column;
    gap: 10px;
  }
  .sg-detail-recent {
    flex: none;
    width: 100%;
    max-width: none;
    padding-left: 0;
    padding-top: 10px;
    border-left: none;
    border-top: 1px solid #f1f5f9;
  }
}

@media (prefers-reduced-motion: reduce) {
  .sg-seg.seg-running,
  .sg-dot.st-running,
  .sg-task-node.st-running,
  .sg-task-node.st-running::before,
  .sg-task-node.st-running .sg-task-status {
    animation: none !important;
  }
  /* 切换任务进入动画：减少动效偏好下关闭（直接呈现最终态） */
  .sg-root-latest,
  .sg-dot-time,
  .sg-stem,
  .sg-dot,
  .sg-task-node,
  .sg-task-bubble {
    animation: none !important;
  }
  .sg-dot,
  .sg-task-node,
  .sg-timeline {
    transition: none !important;
  }
}

/* ===== 输出文档泳道：任务轴内容下方按任务对齐展示 .md/.mdx 产出（2026-12-24） =====
   绝对定位在任务轴内容下方，坐标与右侧滚动随 .sg-timeline 整体缩放同步；
   组左缘对齐任务卡片左缘（item.x - 15），宽 188px，chip 单行省略，第 3 篇起折叠为「+N」 */
.sg-doc-lane {
  position: absolute;
  left: 0;
  right: 0;
  border-top: 1px dashed rgba(147, 197, 253, 0.45);
}
.sg-doc-hd {
  display: flex;
  align-items: baseline;
  gap: 8px;
  height: 18px;
  margin: 8px 0 0;
}
.sg-doc-title {
  font-size: 12px;
  font-weight: 600;
  color: #334155;
}
.sg-doc-count {
  font-size: 11px;
  color: #94a3b8;
  font-variant-numeric: tabular-nums;
}
.sg-doc-empty {
  margin-top: 6px;
  font-size: 12px;
  color: #94a3b8;
}
.sg-doc-group {
  position: absolute;
  display: flex;
  align-items: center;
  gap: 6px;
  width: 188px;
}
.sg-doc-group.is-dim {
  opacity: 0.4;
}
.sg-doc-chip {
  flex: 1 1 0;
  min-width: 0;
  height: 28px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 0 8px;
  border: 1px solid rgba(147, 197, 253, 0.55);
  border-radius: 8px;
  background: rgba(255, 255, 255, 0.78);
  box-shadow: 0 1px 2px rgba(59, 130, 246, 0.06);
  font-size: 12px;
  color: #334155;
  cursor: pointer;
}
.sg-doc-chip:hover {
  border-color: #60a5fa;
}
.sg-doc-group.is-active .sg-doc-chip {
  border-color: #2563eb;
  box-shadow: 0 1px 6px rgba(37, 99, 235, 0.22);
}
.sg-doc-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: left;
}
.sg-doc-stat {
  flex: none;
  display: inline-flex;
  gap: 3px;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
.sg-doc-stat .add {
  color: #15803d;
  font-weight: 500;
}
.sg-doc-stat .del {
  color: #b91c1c;
  font-weight: 500;
}
.sg-doc-more {
  flex: 0 0 auto;
  font-weight: 600;
  color: #2563eb;
}
/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底/浅色状态 pill，白天原值不变 ===== */
/* 根会话行：米黄渐变与浅金边转琥珀暗底 */
html.dark .sg-root-row {
  border-color: rgba(245, 158, 11, 0.35);
  background: linear-gradient(135deg, rgba(245, 158, 11, 0.14) 0%, #141414 60%);
}
html.dark .sg-root-side-head {
  color: var(--am-text-muted);
}
html.dark .sg-root-side-head b {
  color: #86efac;
}
html.dark .sg-segbar {
  background: var(--am-bg-hover);
}
html.dark .sg-root-latest {
  border-color: rgba(245, 158, 11, 0.35);
  background: rgba(245, 158, 11, 0.16);
}
html.dark .sg-root-latest-meta {
  color: var(--am-text-muted);
}
html.dark .sg-root-latest-label {
  color: #fcd34d;
}
html.dark .sg-root-latest-toggle {
  color: #fcd34d;
}
html.dark .sg-root-latest.is-expandable:hover {
  border-color: rgba(252, 211, 77, 0.55);
}
html.dark .sg-root-latest-role {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .sg-root-latest-role.is-assistant {
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
}
html.dark .sg-root-latest-role.is-user {
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
html.dark .sg-root-latest-text {
  color: var(--am-text);
}
html.dark .sg-root-latest-md :deep(h1),
html.dark .sg-root-latest-md :deep(h2),
html.dark .sg-root-latest-md :deep(h3),
html.dark .sg-root-latest-md :deep(h4) {
  color: var(--am-text);
}
html.dark .sg-root-latest-md :deep(code) {
  background: var(--am-bg-hover);
}
html.dark .sg-root-latest-md :deep(blockquote) {
  border-left-color: var(--am-border-soft);
  color: var(--am-text-muted);
}
html.dark .sg-root-latest-md :deep(th),
html.dark .sg-root-latest-md :deep(td) {
  border-color: var(--am-border-soft);
}
html.dark .sg-root-latest-md :deep(th) {
  background: var(--am-bg-hover);
}
html.dark .sg-root-latest-md :deep(a) {
  color: #93c5fd;
}
html.dark .sg-root-latest-md :deep(hr) {
  border-top-color: var(--am-border-soft);
}
/* 方案 A「光轨玻璃」深色：时间线底色改深蓝渐变，标题竖条与轴线改天蓝 */
html.dark .sg-timeline-scroll {
  background: linear-gradient(180deg, rgba(30, 41, 59, 0.55) 0%, rgba(15, 23, 42, 0.35) 100%);
}
html.dark .sg-timeline-hd {
  color: var(--am-text-muted);
}
html.dark .sg-timeline-title {
  color: var(--am-text);
}
html.dark .sg-timeline-title::before {
  background: linear-gradient(180deg, #7dd3fc, #38bdf8);
}
html.dark .sg-axis {
  background: linear-gradient(90deg, rgba(56, 189, 248, 0) 0%, rgba(56, 189, 248, 0.25) 12%, #38bdf8 50%, rgba(56, 189, 248, 0.25) 88%, rgba(56, 189, 248, 0) 100%);
  box-shadow: 0 0 10px rgba(56, 189, 248, 0.35);
}
html.dark .sg-dot-time {
  color: var(--am-text-muted);
}
html.dark .sg-stem {
  border-left-color: rgba(96, 165, 250, 0.35);
}
/* 状态点白环转卡片底（彩色状态点保留） */
html.dark .sg-dot {
  border-color: var(--am-bg-card);
}
html.dark .sg-dot.is-active {
  box-shadow: 0 0 0 2px #38bdf8, 0 0 0 5px rgba(56, 189, 248, 0.20);
  --sg-dot-ring: 0 0 0 2px #38bdf8, 0 0 0 5px rgba(56, 189, 248, 0.20);
}
/* 任务节点卡：深色半透明玻璃底；失败红底、运行蓝底、激活天蓝底 */
html.dark .sg-task-node {
  border-color: rgba(96, 165, 250, 0.28);
  background: rgba(30, 41, 59, 0.60);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.35);
}
html.dark .sg-task-node.st-failed {
  border-color: rgba(239, 68, 68, 0.35);
  background: rgba(239, 68, 68, 0.16);
}
html.dark .sg-task-node.st-running {
  border-color: rgba(59, 130, 246, 0.35);
  background: rgba(59, 130, 246, 0.16);
}
html.dark .sg-task-node.is-active {
  border-color: #38bdf8;
  background: rgba(56, 189, 248, 0.14);
  box-shadow: 0 0 0 3px rgba(56, 189, 248, 0.18), 0 6px 18px rgba(56, 189, 248, 0.28);
}
html.dark .sg-task-name {
  color: var(--am-text);
}
html.dark .sg-task-node.st-failed .sg-task-name {
  color: #fca5a5;
}
html.dark .sg-task-node.st-running .sg-task-name {
  color: #93c5fd;
}
html.dark .sg-task-bubble {
  border-color: rgba(59, 130, 246, 0.35);
}
html.dark .sg-task-bubble::after {
  border-color: rgba(59, 130, 246, 0.35);
}
html.dark .sg-bubble-meta {
  color: var(--am-text-muted);
}
html.dark .sg-bubble-role {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .sg-bubble-role.is-assistant {
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
}
html.dark .sg-bubble-role.is-user {
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
html.dark .sg-bubble-text {
  color: var(--am-text);
}
html.dark .sg-detail-title {
  color: var(--am-text);
}
/* 详情卡状态 pill 转半透明暗色 */
html.dark .sg-badge.is-completed {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
}
html.dark .sg-badge.is-running {
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
}
html.dark .sg-badge.is-failed {
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
}
html.dark .sg-badge.is-waiting,
html.dark .sg-badge.is-role {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .sg-detail-meta {
  color: var(--am-text-muted);
}
html.dark .sg-detail-grid dt {
  color: var(--am-text-muted);
}
html.dark .sg-detail-grid dd {
  color: var(--am-text);
}
html.dark .sg-failure {
  border-color: rgba(239, 68, 68, 0.35);
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
}
html.dark .sg-detail-recent {
  border-left-color: var(--am-border-soft);
}
html.dark .sg-recent-title {
  color: var(--am-text-muted);
}
html.dark .sg-recent-all {
  color: #93c5fd;
}
html.dark .sg-recent-state {
  color: var(--am-text-muted);
}
html.dark .sg-recent-state.is-error {
  color: #fca5a5;
}
html.dark .sg-recent-retry {
  color: #93c5fd;
}
html.dark .sg-recent-msg {
  border-color: var(--am-border-soft);
  background: var(--am-bg-hover);
}
html.dark .sg-recent-msg:hover,
html.dark .sg-recent-msg:focus-visible {
  border-color: rgba(59, 130, 246, 0.35);
  background: rgba(59, 130, 246, 0.16);
}
html.dark .sg-recent-role {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .sg-recent-role.is-assistant {
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
}
html.dark .sg-recent-role.is-user {
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
html.dark .sg-recent-time {
  color: var(--am-text-muted);
}
html.dark .sg-recent-text {
  color: var(--am-text);
}
/* 窄屏下最近会话面板分隔线同步换变量 */
@media (max-width: 560px) {
  html.dark .sg-detail-recent {
    border-top-color: var(--am-border-soft);
  }
}
/* 输出文档泳道暗色覆盖：分隔线 / 标题 / chip 底色与边框 / 空态文字，白天原值不变 */
html.dark .sg-doc-lane {
  border-top-color: rgba(96, 165, 250, 0.28);
}
html.dark .sg-doc-title {
  color: var(--am-text-secondary);
}
html.dark .sg-doc-count,
html.dark .sg-doc-empty {
  color: var(--am-text-muted);
}
html.dark .sg-doc-chip {
  border-color: var(--am-border-soft);
  background: var(--am-bg-soft);
  color: var(--am-text-secondary);
}
html.dark .sg-doc-chip:hover {
  border-color: rgba(56, 189, 248, 0.45);
}
html.dark .sg-doc-group.is-active .sg-doc-chip {
  border-color: rgba(56, 189, 248, 0.45);
}
html.dark .sg-doc-stat .add {
  color: #4ade80;
}
html.dark .sg-doc-stat .del {
  color: #f87171;
}
html.dark .sg-doc-more {
  color: #38bdf8;
}
</style>
