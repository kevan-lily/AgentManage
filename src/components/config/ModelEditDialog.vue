<template>
  <el-dialog
    :model-value="modelValue"
    @update:model-value="$emit('update:modelValue', $event)"
    :title="modelId ? `编辑模型：${modelId}` : '添加模型'"
    width="560px"
    :close-on-click-modal="false"
  >
    <el-form :model="form" label-width="110px" v-if="form">
      <el-form-item label="模型 ID" required>
        <!-- 编辑态（modelId 有值）锁定键名；新增态可输入。script 已无 isNew，绑定直接用 props.modelId -->
        <el-input v-model="form.modelId" placeholder="如 glm5.1（provider 内的模型键名）" :disabled="!!modelId" />
        <div class="form-hint">providers.{{ providerId }}.models 的键名；写入后与该 provider 一起保存</div>
      </el-form-item>

      <el-form-item label="显示名称">
        <el-input v-model="form.name" placeholder="如 GLM 5.1（留空则用模型 ID）" />
      </el-form-item>

      <el-divider content-position="left">上下文限制（limit）</el-divider>

      <el-form-item label="上下文窗口">
        <el-input-number v-model="form.context" :min="0" :step="1000" placeholder="如 200000" style="width: 200px" />
        <span class="input-unit">tokens</span>
      </el-form-item>

      <el-form-item label="最大输出">
        <el-input-number v-model="form.output" :min="0" :step="1000" placeholder="如 8192" style="width: 200px" />
        <span class="input-unit">tokens</span>
      </el-form-item>

      <el-form-item label="停用该模型">
        <el-switch v-model="form.disabled" />
        <div class="form-hint">停用后 OpenCode 不再列出该模型（disabled: true）</div>
      </el-form-item>

      <el-alert
        type="info"
        :closable="false"
        title="成本、能力、variants 等高级字段不在本表单中编辑；保存时原样保留，不会丢失。"
      />
    </el-form>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" @click="handleSave" :disabled="!form || !form.modelId.trim()">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
// 模型条目编辑对话框：编辑 Config.ModelEncoded 的常用字段（name / limit / disabled）。
// 关键约束：原条目的其余字段（cost / capabilities / settings / variants / headers 等）
// 原样保留写回——表单只覆盖自己管的字段，绝不动表单外结构。
import { ref, watch } from 'vue'
import { ElMessage } from 'element-plus'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  // 原条目对象（providers.<id>.models 的值）；新建时传 null
  model: { type: Object, default: null },
  // 字典键名（编辑态不可改；新建态留空由用户填）
  modelId: { type: String, default: '' },
  providerId: { type: String, default: '' }
})

const emit = defineEmits(['update:modelValue', 'save'])

const form = ref(null)

// 打开时从原条目初始化表单（表单只管自己那几个字段）
watch(
  () => props.modelValue,
  (open) => {
    if (!open) return
    form.value = {
      modelId: props.modelId || '',
      name: (props.model && props.model.name) || '',
      context: (props.model && props.model.limit && props.model.limit.context) ?? undefined,
      output: (props.model && props.model.limit && props.model.limit.output) ?? undefined,
      disabled: !!(props.model && props.model.disabled)
    }
  },
  { immediate: true }
)

// 保存：原条目深拷贝为底版，只覆盖表单字段；limit 字段全空时不写 limit 键
function handleSave() {
  const id = form.value.modelId.trim()
  if (!id) {
    ElMessage.warning('请填写模型 ID')
    return
  }
  const entry = JSON.parse(JSON.stringify(props.model || {}))
  if (form.value.name) entry.name = form.value.name
  else delete entry.name
  if (form.value.disabled) entry.disabled = true
  else delete entry.disabled
  if (form.value.context || form.value.output) {
    entry.limit = entry.limit && typeof entry.limit === 'object' ? { ...entry.limit } : {}
    if (form.value.context) entry.limit.context = form.value.context
    else delete entry.limit.context
    if (form.value.output) entry.limit.output = form.value.output
    else delete entry.limit.output
    if (!Object.keys(entry.limit).length) delete entry.limit
  }
  emit('save', { modelId: id, entry })
}
</script>

<style scoped>
.form-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  margin-top: 4px;
}

.input-unit {
  margin-left: 8px;
  color: var(--el-text-color-regular);
  font-size: 13px;
}

:deep(.el-divider__text) {
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
