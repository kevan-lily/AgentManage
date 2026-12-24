<!--
  FileDiffDialog：生成文件差异弹窗（unified diff 着色展示）
  - 头部：文件名（title 完整路径）+ 状态标签（新增/修改/删除）+ 增删行统计
  - 正文：parseDiffPatch 解析行列表（文本插值渲染，不用 v-html）：
    新增行淡绿底、删除行淡红底、hunk 段头淡蓝底、文件头灰字、上下文白底
  - 空补丁显示「无补丁内容」；超过 600 行截断并提示
-->
<template>
  <el-dialog
    :model-value="props.modelValue"
    width="900px"
    append-to-body
    destroy-on-close
    class="sg-diff-dialog"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <template #header>
      <div class="diff-head">
        <span class="diff-file-name" :title="filePath">{{ fileName || '文件差异' }}</span>
        <span v-if="file" class="diff-head-tags">
          <el-tag size="small" :type="statusTag.type" effect="light">{{ statusTag.text }}</el-tag>
          <span class="diff-stat">
            <span class="diff-add">+{{ parsed.additions }}</span>
            <span class="diff-del">-{{ parsed.deletions }}</span>
          </span>
        </span>
      </div>
    </template>

    <div v-if="file" class="diff-body">
      <div v-if="parsed.lines.length === 0" class="diff-empty">无补丁内容</div>
      <template v-else>
        <div class="diff-lines">
          <div
            v-for="(line, i) in parsed.lines"
            :key="i"
            class="diff-line"
            :class="'line-' + line.type"
          >{{ line.text || ' ' }}</div>
        </div>
        <div v-if="parsed.truncated" class="diff-truncated">补丁过长，仅展示前 600 行</div>
      </template>
    </div>
  </el-dialog>
</template>

<script setup>
import { computed } from 'vue'
import { parseDiffPatch } from '../../utils/sessionGraph.js'

const props = defineProps({
  // 弹窗显隐（v-model）
  modelValue: { type: Boolean, default: false },
  // 文件差异条目：{ file, patch, additions, deletions, status }
  file: { type: Object, default: null }
})

const emit = defineEmits(['update:modelValue'])

const filePath = computed(() => (typeof props.file?.file === 'string' ? props.file.file : ''))

const fileName = computed(() => {
  const normalized = filePath.value.replace(/\\/g, '/').replace(/\/+$/, '')
  const parts = normalized.split('/').filter(Boolean)
  return parts.length > 0 ? parts[parts.length - 1] : normalized
})

const parsed = computed(() => parseDiffPatch(props.file?.patch || '', 600))

// 文件状态标签：added 新增 / modified 修改 / deleted 删除
const statusTag = computed(() => {
  const s = props.file?.status
  if (s === 'added') return { text: '新增', type: 'success' }
  if (s === 'deleted') return { text: '删除', type: 'danger' }
  return { text: '修改', type: 'primary' }
})
</script>

<style scoped>
.diff-head {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  padding-right: 24px;
}
.diff-file-name {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.diff-head-tags {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}
.diff-stat {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.diff-add {
  color: #16a34a;
  margin-right: 4px;
}
.diff-del {
  color: #dc2626;
}

.diff-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.diff-empty {
  padding: 28px 0;
  text-align: center;
  font-size: 13px;
  color: var(--am-text-muted);
  background: var(--am-bg-soft);
  border-radius: 8px;
}
.diff-lines {
  max-height: 60vh;
  overflow: auto;
  border: 1px solid var(--am-border);
  border-radius: 8px;
  background: var(--am-bg-card);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 20px;
}
.diff-line {
  padding: 0 12px;
  white-space: pre;
  color: #374151;
}
.diff-line.line-add {
  background: #ecfdf3;
  color: #166534;
}
.diff-line.line-del {
  background: #fef2f2;
  color: #b91c1c;
}
.diff-line.line-hunk {
  background: #eff6ff;
  color: #1d4ed8;
}
.diff-line.line-meta {
  color: var(--am-text-muted);
  background: var(--am-bg-soft);
}
.diff-truncated {
  font-size: 12px;
  color: #b45309;
}

/* ===== 夜间模式覆盖（html.dark 类驱动，见 src/utils/theme.js）：diff 行浅底转半透明暗色，白天原值不变 ===== */
html.dark .diff-line {
  color: var(--am-text);
}
html.dark .diff-line.line-add {
  background: rgba(34, 197, 94, 0.16);
  color: #86efac;
}
html.dark .diff-line.line-del {
  background: rgba(239, 68, 68, 0.16);
  color: #fca5a5;
}
html.dark .diff-line.line-hunk {
  background: rgba(59, 130, 246, 0.16);
  color: #93c5fd;
}
html.dark .diff-truncated {
  color: #fcd34d;
}
</style>
