<!--
  TaskBackendPanel：后端工程师任务明细卡的「接口与变更」二级入口（2026-12-23 用户确认）
  - 纯本地计算，不发请求：直接读 node.files 的 patch（代码差异补丁）
  - 展示新增路由声明候选（extractRouteCandidates，只从新增行提取，标注为候选）、
    改动文件清单（分类标签、路径、增删行数、状态），点击文件打开差异弹窗
  - 默认收起，切换任务节点自动收起
-->
<template>
  <div class="tbp">
    <button
      type="button"
      class="tbp-toggle"
      :aria-expanded="expanded"
      :title="expanded ? '收起接口与变更' : '展开接口与变更'"
      @click="expanded = !expanded"
    >
      <span class="tbp-arrow" :class="{ open: expanded }" aria-hidden="true">▾</span>
      <span class="tbp-toggle-label">接口与变更</span>
      <span class="tbp-toggle-hint">{{ expanded ? '收起' : '点击查看路由候选与后端改动文件' }}</span>
    </button>

    <div v-if="expanded" class="tbp-panel">
      <div v-if="validFiles.length === 0" class="tbp-hint">本次任务无文件变更</div>
      <template v-else>
        <div v-if="routes.length" class="tbp-section">
          <div class="tbp-section-title">路由声明候选（来自新增代码行）</div>
          <div class="tbp-routes">
            <div v-for="(r, idx) in routes" :key="r.method + r.path + r.file + idx" class="tbp-route">
              <span class="tbp-method" :class="'is-' + r.method.toLowerCase()">{{ r.method }}</span>
              <span class="tbp-route-path" :title="r.path || '（未解析到路径）'">{{ r.path || '（未解析到路径）' }}</span>
              <span class="tbp-route-file" :title="r.file">{{ shortName(r.file) }}</span>
            </div>
          </div>
        </div>

        <div class="tbp-section">
          <div class="tbp-section-title">改动文件（{{ validFiles.length }} 个）</div>
          <div class="tbp-files">
            <button
              v-for="item in fileItems"
              :key="item.file"
              type="button"
              class="tbp-file"
              :title="'查看文件差异：' + item.file"
              @click="emit('open-file', item.raw)"
            >
              <span class="tbp-cat">{{ item.category.label }}</span>
              <span class="tbp-file-path" :title="item.file">{{ item.file }}</span>
              <span class="tbp-add">+{{ item.additions }}</span>
              <span class="tbp-del">-{{ item.deletions }}</span>
              <span v-if="item.status !== 'modified'" class="tbp-status">{{ item.status === 'added' ? '新增' : '删除' }}</span>
            </button>
          </div>
        </div>
      </template>
    </div>
  </div>
</template>

<script setup>
import { computed, ref, watch } from 'vue'
import { classifyFilePath, extractRouteCandidates } from '../../utils/taskDetailPanels.js'

const props = defineProps({
  // 当前选中任务会话 id（切换任务时收起面板）
  taskId: { type: String, default: '' },
  // 选中任务的生成文件列表（node.files）
  files: { type: Array, default: () => [] }
})

const emit = defineEmits(['open-file'])

const expanded = ref(false)

const validFiles = computed(() =>
  (Array.isArray(props.files) ? props.files : []).filter((f) => f && typeof f.file === 'string' && f.file.trim())
)

// 路由声明候选（新增代码行里的注解或链式注册）
const routes = computed(() => extractRouteCandidates(validFiles.value))

// 改动文件清单：分类标签 + 增删行 + 状态
const fileItems = computed(() =>
  validFiles.value.map((raw) => ({
    raw,
    file: raw.file,
    additions: typeof raw.additions === 'number' && raw.additions > 0 ? raw.additions : 0,
    deletions: typeof raw.deletions === 'number' && raw.deletions > 0 ? raw.deletions : 0,
    status: raw.status === 'added' || raw.status === 'deleted' ? raw.status : 'modified',
    category: classifyFilePath(raw.file)
  }))
)

function shortName(file) {
  const normalized = String(file || '').replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : normalized || '文件'
}

// 切换任务节点：收起面板
watch(() => props.taskId, () => {
  expanded.value = false
})
</script>

<style scoped>
.tbp {
  margin-top: 10px;
  padding-top: 10px;
  border-top: 1px solid #f1f5f9;
}
.tbp-toggle {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 100%;
  padding: 4px 10px;
  border: 1px solid var(--am-border);
  border-radius: 8px;
  background: #f8fafc;
  color: #334155;
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  transition: border-color 0.15s ease, background 0.15s ease;
}
.tbp-toggle:hover,
.tbp-toggle:focus-visible {
  border-color: #cbd5e1;
  background: #f1f5f9;
}
.tbp-arrow {
  display: inline-block;
  font-size: 11px;
  color: #94a3b8;
  transform: rotate(-90deg);
  transition: transform 0.15s ease;
}
.tbp-arrow.open {
  transform: rotate(0deg);
}
.tbp-toggle-label {
  font-weight: 600;
  color: #1f2937;
}
.tbp-toggle-hint {
  font-size: 11px;
  color: #94a3b8;
}
.tbp-panel {
  margin-top: 8px;
  padding: 10px 12px;
  border: 1px solid var(--am-border);
  border-radius: 10px;
  background: #fcfdff;
}
.tbp-hint {
  padding: 6px 0;
  font-size: 12px;
  color: #94a3b8;
}
.tbp-section + .tbp-section {
  margin-top: 10px;
}
.tbp-section-title {
  font-size: 11.5px;
  color: #64748b;
  margin-bottom: 5px;
}
.tbp-routes {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tbp-route {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  color: #334155;
  min-width: 0;
}
.tbp-method {
  flex: none;
  padding: 1px 6px;
  border-radius: 5px;
  background: #e0f2fe;
  color: #0369a1;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 10.5px;
  font-weight: 600;
}
.tbp-method.is-post {
  background: #dcfce7;
  color: #15803d;
}
.tbp-method.is-put,
.tbp-method.is-patch {
  background: #fef3c7;
  color: #92400e;
}
.tbp-method.is-delete {
  background: #fee2e2;
  color: #b91c1c;
}
.tbp-route-path {
  min-width: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tbp-route-file {
  flex: none;
  margin-left: auto;
  color: #94a3b8;
  font-size: 11px;
  max-width: 120px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tbp-files {
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.tbp-file {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 4px 7px;
  border: 1px solid #eef2f7;
  border-radius: 7px;
  background: var(--am-bg-card);
  color: #334155;
  font: inherit;
  font-size: 11.5px;
  text-align: left;
  cursor: pointer;
}
.tbp-file:hover,
.tbp-file:focus-visible {
  border-color: #bfdbfe;
  background: #f8fbff;
}
.tbp-cat {
  flex: none;
  padding: 0 6px;
  border-radius: 5px;
  background: #f1f5f9;
  color: #475569;
  font-size: 10.5px;
  white-space: nowrap;
}
.tbp-file-path {
  flex: 1 1 auto;
  min-width: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 11px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.tbp-add {
  flex: none;
  color: #15803d;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.tbp-del {
  flex: none;
  color: #b91c1c;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.tbp-status {
  flex: none;
  padding: 0 5px;
  border-radius: 5px;
  background: #fef3c7;
  color: #92400e;
  font-size: 10.5px;
}
@media (prefers-reduced-motion: reduce) {
  .tbp-toggle,
  .tbp-arrow {
    transition: none;
  }
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底与深色文字，白天原值不变 ===== */
html.dark .tbp {
  border-top-color: var(--am-border-soft);
}
html.dark .tbp-toggle {
  background: var(--am-bg-soft);
  color: var(--am-text);
}
html.dark .tbp-toggle:hover,
html.dark .tbp-toggle:focus-visible {
  border-color: var(--am-border);
  background: var(--am-bg-hover);
}
html.dark .tbp-arrow,
html.dark .tbp-toggle-hint,
html.dark .tbp-hint,
html.dark .tbp-section-title,
html.dark .tbp-route-file {
  color: var(--am-text-muted);
}
html.dark .tbp-toggle-label,
html.dark .tbp-route,
html.dark .tbp-file {
  color: var(--am-text);
}
html.dark .tbp-panel {
  background: var(--am-bg-soft);
}
/* HTTP 方法徽章转半透明暗色 */
html.dark .tbp-method {
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
}
html.dark .tbp-method.is-post {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
}
html.dark .tbp-method.is-put,
html.dark .tbp-method.is-patch {
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
html.dark .tbp-method.is-delete {
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
}
html.dark .tbp-file:hover,
html.dark .tbp-file:focus-visible {
  border-color: rgba(59, 130, 246, 0.35);
  background: rgba(59, 130, 246, 0.16);
}
html.dark .tbp-cat {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .tbp-add {
  color: #86efac;
}
html.dark .tbp-del {
  color: #fca5a5;
}
html.dark .tbp-status {
  background: rgba(245, 158, 11, 0.16);
  color: #fcd34d;
}
</style>
