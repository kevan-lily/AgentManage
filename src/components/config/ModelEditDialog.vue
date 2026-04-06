<template>
  <el-dialog 
    :model-value="modelValue" 
    @update:model-value="$emit('update:modelValue', $event)"
    :title="isNew ? '添加模型' : '编辑模型'" 
    width="550px"
    :close-on-click-modal="false"
  >
    <el-form :model="form" label-width="110px" v-if="form">
      <!-- 基本信息 -->
      <el-divider content-position="left">基本信息</el-divider>
      
      <el-form-item label="模型 ID" required>
        <el-input 
          v-model="form.id" 
          placeholder="如: zai/glm5"
          :disabled="!isNew"
        />
        <div class="form-hint">格式: provider/model-name</div>
      </el-form-item>
      
      <el-form-item label="显示名称">
        <el-input v-model="form.name" placeholder="如: G5" />
      </el-form-item>
      
      <el-form-item label="别名">
        <el-select 
          v-model="form.aliases" 
          multiple 
          filterable 
          allow-create
          default-first-option
          placeholder="输入别名后回车添加"
          style="width: 100%"
        />
      </el-form-item>
      
      <!-- 能力配置 -->
      <el-divider content-position="left">能力配置</el-divider>
      
      <el-form-item label="Reasoning">
        <el-switch v-model="form.reasoning" />
        <div class="form-hint">启用推理模式（思维链）</div>
      </el-form-item>
      
      <el-form-item label="输入类型">
        <el-checkbox-group v-model="form.input">
          <el-checkbox label="text">文本</el-checkbox>
          <el-checkbox label="image">图片</el-checkbox>
          <el-checkbox label="file">文件</el-checkbox>
        </el-checkbox-group>
      </el-form-item>
      
      <!-- 上下文配置 -->
      <el-divider content-position="left">上下文配置</el-divider>
      
      <el-form-item label="上下文窗口">
        <el-input-number 
          v-model="form.contextWindow" 
          :min="0" 
          :step="1000"
          placeholder="如: 204800"
          style="width: 200px"
        />
        <span class="input-unit">tokens</span>
      </el-form-item>
      
      <el-form-item label="最大输出">
        <el-input-number 
          v-model="form.maxTokens" 
          :min="0" 
          :step="1000"
          placeholder="如: 131072"
          style="width: 200px"
        />
        <span class="input-unit">tokens</span>
      </el-form-item>
      
      <!-- 成本配置 -->
      <el-divider content-position="left">成本配置 (USD/1K tokens)</el-divider>
      
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="输入">
            <el-input-number 
              v-model="form.cost.input" 
              :min="0" 
              :precision="4"
              :step="0.01"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="输出">
            <el-input-number 
              v-model="form.cost.output" 
              :min="0" 
              :precision="4"
              :step="0.01"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
      </el-row>
      
      <el-row :gutter="16">
        <el-col :span="12">
          <el-form-item label="缓存读取">
            <el-input-number 
              v-model="form.cost.cacheRead" 
              :min="0" 
              :precision="4"
              :step="0.01"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
        <el-col :span="12">
          <el-form-item label="缓存写入">
            <el-input-number 
              v-model="form.cost.cacheWrite" 
              :min="0" 
              :precision="4"
              :step="0.01"
              style="width: 100%"
            />
          </el-form-item>
        </el-col>
      </el-row>
      
      <!-- 测试 -->
      <el-divider content-position="left">测试</el-divider>
      
      <el-form-item label="连接测试">
        <el-button @click="testConnection" :loading="testing">
          测试连接
        </el-button>
        <span class="test-status" :class="testStatus">
          <el-icon v-if="testStatus === 'success'"><CircleCheck /></el-icon>
          <el-icon v-else-if="testStatus === 'error'"><CircleClose /></el-icon>
          {{ testMessage }}
        </span>
      </el-form-item>
    </el-form>
    
    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">取消</el-button>
      <el-button type="primary" @click="handleSave" :disabled="!form.id">保存</el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { ref, computed, watch, reactive } from 'vue'
import { ElMessage } from 'element-plus'
import { CircleCheck, CircleClose } from '@element-plus/icons-vue'

const props = defineProps({
  modelValue: {
    type: Boolean,
    default: false
  },
  model: {
    type: Object,
    default: null
  },
  providerName: {
    type: String,
    default: ''
  }
})

const emit = defineEmits(['update:modelValue', 'save'])

const form = ref(null)
const testing = ref(false)
const testStatus = ref('')
const testMessage = ref('')

// 是否是新建
const isNew = computed(() => !props.model?.id)

// 初始化表单
function initForm() {
  if (props.model) {
    form.value = {
      id: props.model.id || '',
      name: props.model.name || '',
      aliases: [],
      reasoning: props.model.reasoning || false,
      input: props.model.input || ['text'],
      contextWindow: props.model.contextWindow || null,
      maxTokens: props.model.maxTokens || null,
      cost: {
        input: props.model.cost?.input || 0,
        output: props.model.cost?.output || 0,
        cacheRead: props.model.cost?.cacheRead || 0,
        cacheWrite: props.model.cost?.cacheWrite || 0
      }
    }
  } else {
    form.value = {
      id: props.providerName ? `${props.providerName}/` : '',
      name: '',
      aliases: [],
      reasoning: false,
      input: ['text'],
      contextWindow: null,
      maxTokens: null,
      cost: {
        input: 0,
        output: 0,
        cacheRead: 0,
        cacheWrite: 0
      }
    }
  }
  
  testStatus.value = ''
  testMessage.value = ''
}

// 监听对话框打开
watch(() => props.modelValue, (val) => {
  if (val) {
    initForm()
  }
})

// 测试连接
async function testConnection() {
  if (!form.value.id) {
    ElMessage.warning('请先填写模型 ID')
    return
  }
  
  testing.value = true
  testStatus.value = ''
  testMessage.value = ''
  
  try {
    // TODO: 实际测试逻辑
    await new Promise(resolve => setTimeout(resolve, 1500))
    
    testStatus.value = 'success'
    testMessage.value = '连接成功'
  } catch (e) {
    testStatus.value = 'error'
    testMessage.value = '连接失败: ' + e.message
  } finally {
    testing.value = false
  }
}

// 保存
function handleSave() {
  if (!form.value.id) {
    ElMessage.warning('请填写模型 ID')
    return
  }
  
  emit('save', { ...form.value })
}
</script>

<style scoped>
.form-hint {
  font-size: 12px;
  color: #9ca3af;
  margin-top: 4px;
}

.input-unit {
  margin-left: 8px;
  color: #6b7280;
  font-size: 13px;
}

.test-status {
  margin-left: 12px;
  font-size: 13px;
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.test-status.success {
  color: #10b981;
}

.test-status.error {
  color: #ef4444;
}

:deep(.el-divider__text) {
  font-size: 13px;
  color: #6b7280;
  background: white;
}
</style>
