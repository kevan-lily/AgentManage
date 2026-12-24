<!--
  TaskChangeSummary：任务明细卡通用「变更概览」条（所有岗位共享，2026-12-23 用户确认）
  - 数据只读 node.files 已有字段（file / additions / deletions / status），不发起任何请求
  - 展示：文件数、增删行数合计、按文件分类（接口文档 / 测试与校验 / 文档 / 配置 / 数据库 /
    接口层 / 业务层 / 数据访问 / 前端 / 其它）的个数与增删行
  - 无文件变更时给出明确提示，不占大块空间
-->
<template>
  <div class="tcs" aria-label="变更概览">
    <span class="tcs-label">变更概览</span>
    <span class="tcs-count">{{ summary.fileCount }} 个文件</span>
    <span class="tcs-add">+{{ summary.additions }}</span>
    <span class="tcs-del">-{{ summary.deletions }}</span>
    <span
      v-for="c in summary.categories"
      :key="c.key"
      class="tcs-chip"
      :title="`${c.label}：${c.count} 个文件，新增 ${c.additions} 行，删除 ${c.deletions} 行`"
    >{{ c.label }} {{ c.count }}</span>
    <span v-if="summary.fileCount === 0" class="tcs-empty">本次任务无文件变更</span>
  </div>
</template>

<script setup>
import { computed } from 'vue'
import { buildChangeSummary } from '../../utils/taskDetailPanels.js'

const props = defineProps({
  // 选中任务的生成文件列表（node.files：{ file, additions, deletions, status, patch }）
  files: { type: Array, default: () => [] }
})

const summary = computed(() => buildChangeSummary(props.files))
</script>

<style scoped>
.tcs {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
  margin-top: 10px;
  padding: 6px 10px;
  border: 1px solid #eef2f7;
  border-radius: 8px;
  background: #f8fafc;
  font-size: 11.5px;
  color: #475569;
}
.tcs-label {
  font-weight: 600;
  color: #334155;
}
.tcs-count {
  color: #475569;
}
.tcs-add {
  color: #15803d;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.tcs-del {
  color: #b91c1c;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
.tcs-chip {
  padding: 0 6px;
  border-radius: 999px;
  background: #e2e8f0;
  color: #475569;
  font-size: 11px;
  white-space: nowrap;
}
.tcs-empty {
  color: #94a3b8;
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：只覆盖残余浅色底与深色文字，白天原值不变 ===== */
html.dark .tcs {
  border-color: var(--am-border-soft);
  background: var(--am-bg-soft);
  color: var(--am-text-secondary);
}
html.dark .tcs-label,
html.dark .tcs-count {
  color: var(--am-text-secondary);
}
html.dark .tcs-add {
  color: #86efac;
}
html.dark .tcs-del {
  color: #fca5a5;
}
html.dark .tcs-chip {
  background: var(--am-bg-hover);
  color: var(--am-text-secondary);
}
html.dark .tcs-empty {
  color: var(--am-text-muted);
}
</style>
