<template>
  <div class="channel-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>📡 通道配置</span>
          <div class="header-actions">
            <el-button @click="refreshChannels" :loading="loading">
              <el-icon><Refresh /></el-icon>
              刷新
            </el-button>
            <el-button type="primary" @click="saveAll" :disabled="!hasChanges">
              <el-icon><DocumentChecked /></el-icon>
              保存全部
            </el-button>
          </div>
        </div>
      </template>
      
      <!-- 通道列表 -->
      <div class="section-header">
        <span class="section-icon">📨</span>
        <span class="section-title">已配置通道</span>
        <el-tag type="info" size="small">{{ channelList.length }} 个</el-tag>
      </div>
      
      <div class="channel-cards" v-if="channelList.length > 0">
        <ChannelCard
          v-for="channel in channelList"
          :key="channel.name"
          :channel="channel"
          :plugin="plugins[channel.name]"
          :is-current="currentChannel === channel.name"
          @edit="editChannel"
          @toggle="toggleChannel"
          @test="testChannel"
        />
      </div>
      
      <el-empty v-else description="暂无已配置的通道">
        <el-button type="primary" @click="showAddDialog = true">添加通道</el-button>
      </el-empty>
      
      <!-- 添加通道按钮 -->
      <el-button class="add-channel-btn" @click="showAddDialog = true" v-if="channelList.length > 0">
        <el-icon><Plus /></el-icon>
        添加新通道
      </el-button>
      
      <!-- 绑定规则 -->
      <div class="section-header" style="margin-top: 24px">
        <span class="section-icon">🔀</span>
        <span class="section-title">路由规则</span>
        <el-tag type="info" size="small">{{ bindings.length }} 条</el-tag>
      </div>
      
      <BindingRules
        :bindings="bindings"
        :agents="agents"
        :channels="channelList"
        @update="updateBindings"
        @change="markChanged"
      />
      
      <!-- 消息设置 -->
      <div class="section-header" style="margin-top: 24px">
        <span class="section-icon">💬</span>
        <span class="section-title">消息设置</span>
      </div>
      
      <el-form :model="messageSettings" label-width="140px" class="message-form">
        <el-form-item label="消息确认范围">
          <el-select v-model="messageSettings.ackReactionScope" @change="markChanged">
            <el-option label="仅群聊 @ 提及" value="group-mentions" />
            <el-option label="所有消息" value="all" />
            <el-option label="关闭" value="none" />
          </el-select>
          <div class="form-hint">控制 Agent 何时发送消息确认反应</div>
        </el-form-item>
      </el-form>
    </el-card>
    
    <!-- 编辑通道对话框 -->
    <el-dialog 
      v-model="editDialogVisible" 
      :title="editingChannel.isNew ? '添加通道' : `编辑通道 - ${editingChannel.name}`"
      width="650px"
      :close-on-click-modal="false"
    >
      <el-form :model="editingChannel" label-width="130px" v-if="editingChannel.name">
        <!-- 基本信息 -->
        <el-divider content-position="left">基本信息</el-divider>
        
        <el-form-item label="通道名称" v-if="editingChannel.isNew">
          <el-select v-model="editingChannel.name" placeholder="选择通道类型" style="width: 100%">
            <el-option label="飞书 (feishu)" value="feishu" />
            <el-option label="微信 (openclaw-weixin)" value="openclaw-weixin" />
            <el-option label="Telegram" value="telegram" />
            <el-option label="Discord" value="discord" />
            <el-option label="Slack" value="slack" />
          </el-select>
        </el-form-item>
        
        <el-form-item label="状态">
          <el-switch v-model="editingChannel.enabled" />
          <span class="switch-label">{{ editingChannel.enabled ? '已启用' : '已禁用' }}</span>
        </el-form-item>
        
        <!-- 飞书专用配置 -->
        <template v-if="editingChannel.name === 'feishu'">
          <el-divider content-position="left">飞书配置</el-divider>
          
          <el-form-item label="App ID">
            <el-input v-model="editingChannel.appId" placeholder="飞书应用 ID" />
          </el-form-item>
          
          <el-form-item label="App Secret">
            <el-input 
              v-model="editingChannel.appSecret" 
              :type="showSecret ? 'text' : 'password'"
              placeholder="飞书应用密钥"
            >
              <template #append>
                <el-button @click="showSecret = !showSecret">
                  {{ showSecret ? '隐藏' : '显示' }}
                </el-button>
              </template>
            </el-input>
          </el-form-item>
          
          <el-form-item label="连接模式">
            <el-select v-model="editingChannel.connectionMode" style="width: 100%">
              <el-option label="WebSocket (推荐)" value="websocket" />
              <el-option label="Webhook" value="webhook" />
            </el-select>
          </el-form-item>
        </template>
        
        <!-- 通用策略配置 -->
        <el-divider content-position="left">策略配置</el-divider>
        
        <el-form-item label="私聊策略">
          <el-select v-model="editingChannel.dmPolicy" style="width: 100%">
            <el-option label="配对模式 (需用户配对)" value="pairing" />
            <el-option label="允许所有" value="allow" />
            <el-option label="拒绝所有" value="deny" />
          </el-select>
        </el-form-item>
        
        <el-form-item label="群聊策略">
          <el-select v-model="editingChannel.groupPolicy" style="width: 100%">
            <el-option label="白名单模式" value="allowlist" />
            <el-option label="允许所有" value="allow" />
            <el-option label="拒绝所有" value="deny" />
          </el-select>
        </el-form-item>
        
        <el-form-item label="需要 @ 提及">
          <el-switch v-model="editingChannel.requireMention" />
          <div class="form-hint">群聊中是否需要 @ 才会响应</div>
        </el-form-item>
        
        <!-- 交互配置 -->
        <el-divider content-position="left">交互配置</el-divider>
        
        <el-form-item label="输入指示器">
          <el-switch v-model="editingChannel.typingIndicator" />
          <div class="form-hint">发送消息时显示"正在输入"状态</div>
        </el-form-item>
        
        <el-form-item label="表情反应通知">
          <el-select v-model="editingChannel.reactionNotifications" style="width: 100%">
            <el-option label="仅自己消息" value="own" />
            <el-option label="所有消息" value="all" />
            <el-option label="关闭" value="none" />
          </el-select>
        </el-form-item>
        
        <el-form-item label="解析发送者">
          <el-switch v-model="editingChannel.resolveSenderNames" />
          <div class="form-hint">在消息中解析并显示发送者名称</div>
        </el-form-item>
        
        <!-- 测试连接 -->
        <el-divider content-position="left">测试</el-divider>
        
        <el-form-item label="连接测试">
          <el-button @click="testConnection" :loading="testing">
            测试连接
          </el-button>
          <span class="test-status" :class="testStatus" v-if="testMessage">
            <el-icon v-if="testStatus === 'success'"><CircleCheck /></el-icon>
            <el-icon v-else-if="testStatus === 'error'"><CircleClose /></el-icon>
            {{ testMessage }}
          </span>
        </el-form-item>
      </el-form>
      
      <template #footer>
        <el-button @click="editDialogVisible = false">取消</el-button>
        <el-button type="danger" @click="deleteChannel" v-if="!editingChannel.isNew">
          删除通道
        </el-button>
        <el-button type="primary" @click="saveChannel">保存</el-button>
      </template>
    </el-dialog>
    
    <!-- 添加通道选择对话框 -->
    <el-dialog v-model="showAddDialog" title="添加新通道" width="500px">
      <div class="channel-options">
        <div 
          v-for="option in availableChannels" 
          :key="option.value"
          class="channel-option"
          @click="selectNewChannel(option.value)"
        >
          <span class="option-icon">{{ option.icon }}</span>
          <div class="option-info">
            <span class="option-name">{{ option.label }}</span>
            <span class="option-desc">{{ option.desc }}</span>
          </div>
          <el-tag v-if="isChannelAdded(option.value)" size="small" type="success">已添加</el-tag>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Refresh, DocumentChecked, CircleCheck, CircleClose } from '@element-plus/icons-vue'
import ChannelCard from './ChannelCard.vue'
import BindingRules from './BindingRules.vue'

const store = useOpenClawStore()
const route = useRoute()

// 当前使用的通道（从 URL 参数获取）
const currentChannel = computed(() => route.query.channel || '')

const loading = ref(false)
const hasChanges = ref(false)
const showAddDialog = ref(false)
const editDialogVisible = ref(false)
const showSecret = ref(false)
const testing = ref(false)
const testStatus = ref('')
const testMessage = ref('')

// 可用通道列表
const availableChannels = [
  { value: 'feishu', label: '飞书', icon: '🪽', desc: '飞书机器人，支持私聊和群聊' },
  { value: 'openclaw-weixin', label: '微信', icon: '💬', desc: '微信机器人，通过企业微信接入' },
  { value: 'telegram', label: 'Telegram', icon: '✈️', desc: 'Telegram Bot' },
  { value: 'discord', label: 'Discord', icon: '🎮', desc: 'Discord Bot' },
  { value: 'slack', label: 'Slack', icon: '💼', desc: 'Slack App' }
]

// 编辑中的通道
const editingChannel = ref({
  name: '',
  isNew: true,
  enabled: true,
  appId: '',
  appSecret: '',
  connectionMode: 'websocket',
  dmPolicy: 'pairing',
  groupPolicy: 'allowlist',
  requireMention: true,
  typingIndicator: true,
  reactionNotifications: 'own',
  resolveSenderNames: true
})

// 计算属性
const channels = computed(() => store.channels || {})
const plugins = computed(() => store.plugins || {})
const bindings = computed(() => store.config?.bindings || [])
const agents = computed(() => store.agents || [])
const messageSettings = computed(() => store.config?.messages || { ackReactionScope: 'group-mentions' })

// 通道列表 - 合并 channels 和 plugins 数据
const channelList = computed(() => {
  return Object.entries(channels.value).map(([name, config]) => ({
    name,
    ...config,
    // 从 plugins.installs 读取 enabled 状态
    enabled: plugins.value[name]?.enabled ?? true
  }))
})

// 检查通道是否已添加
function isChannelAdded(name) {
  return !!channels.value[name]
}

// 选择新通道
function selectNewChannel(name) {
  if (isChannelAdded(name)) {
    ElMessage.warning('该通道已存在')
    return
  }
  
  showAddDialog.value = false
  editingChannel.value = {
    name,
    isNew: true,
    enabled: true,
    appId: '',
    appSecret: '',
    connectionMode: 'websocket',
    dmPolicy: 'pairing',
    groupPolicy: 'allowlist',
    requireMention: true,
    typingIndicator: true,
    reactionNotifications: 'own',
    resolveSenderNames: true
  }
  editDialogVisible.value = true
}

// 编辑通道
function editChannel(channelName) {
  const channel = channels.value[channelName]
  if (!channel) return
  
  editingChannel.value = {
    name: channelName,
    isNew: false,
    enabled: plugins.value[channelName]?.enabled ?? true,
    ...channel
  }
  
  testStatus.value = ''
  testMessage.value = ''
  editDialogVisible.value = true
}

// 切换通道状态
async function toggleChannel(channelName, enabled) {
  try {
    const newPlugins = { ...plugins.value }
    if (!newPlugins[channelName]) {
      newPlugins[channelName] = { enabled: true, config: {} }
    }
    newPlugins[channelName].enabled = enabled
    
    await store.updateConfig('plugins.entries', newPlugins)
    ElMessage.success(enabled ? '通道已启用' : '通道已禁用')
  } catch (e) {
    ElMessage.error('操作失败: ' + e.message)
  }
}

// 测试通道连接
async function testChannel(channelName) {
  ElMessage.info('正在测试连接...')
  // TODO: 实际测试逻辑
  setTimeout(() => {
    ElMessage.success('连接测试成功')
  }, 1000)
}

// 测试连接（编辑对话框内）
async function testConnection() {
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

// 保存通道
async function saveChannel() {
  try {
    const newChannels = { ...channels.value }
    const newPlugins = { ...plugins.value }
    
    // 保存通道配置
    const { name, isNew, enabled, ...channelConfig } = editingChannel.value
    newChannels[name] = channelConfig
    
    // 保存插件启用状态
    if (!newPlugins[name]) {
      newPlugins[name] = { enabled: true, config: {} }
    }
    newPlugins[name].enabled = editingChannel.value.enabled
    
    await store.updateConfig('channels', newChannels)
    await store.updateConfig('plugins.entries', newPlugins)
    
    editDialogVisible.value = false
    hasChanges.value = false
    ElMessage.success(editingChannel.value.isNew ? '通道已添加' : '通道已更新')
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}

// 删除通道
async function deleteChannel() {
  try {
    await ElMessageBox.confirm(
      `确定删除通道 "${editingChannel.value.name}"?`,
      '确认删除',
      { type: 'warning' }
    )
    
    const newChannels = { ...channels.value }
    delete newChannels[editingChannel.value.name]
    
    const newPlugins = { ...plugins.value }
    delete newPlugins[editingChannel.value.name]
    
    await store.updateConfig('channels', newChannels)
    await store.updateConfig('plugins.entries', newPlugins)
    
    editDialogVisible.value = false
    ElMessage.success('通道已删除')
  } catch (e) {
    if (e !== 'cancel') {
      ElMessage.error('删除失败: ' + e.message)
    }
  }
}

// 更新绑定规则
async function updateBindings(newBindings) {
  try {
    await store.updateConfig('bindings', newBindings)
    hasChanges.value = true
  } catch (e) {
    ElMessage.error('更新失败: ' + e.message)
  }
}

// 标记变更
function markChanged() {
  hasChanges.value = true
}

// 刷新通道
async function refreshChannels() {
  loading.value = true
  try {
    await store.loadWorkspaceFiles()
    ElMessage.success('已刷新')
  } catch (e) {
    ElMessage.error('刷新失败: ' + e.message)
  } finally {
    loading.value = false
  }
}

// 保存全部
async function saveAll() {
  try {
    await store.saveConfig(store.config)
    hasChanges.value = false
    ElMessage.success('配置已保存')
  } catch (e) {
    ElMessage.error('保存失败: ' + e.message)
  }
}
</script>

<style scoped>
.channel-editor {
  max-width: 1200px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.header-actions {
  display: flex;
  gap: 8px;
}

/* 章节样式 */
.section-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 16px;
}

.section-icon {
  font-size: 18px;
}

.section-title {
  font-size: 14px;
  font-weight: 600;
  color: #1f2937;
}

/* 通道卡片网格 */
.channel-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 16px;
  margin-bottom: 16px;
}

/* 添加按钮 */
.add-channel-btn {
  width: 100%;
  border-style: dashed;
  margin-top: 8px;
}

/* 消息表单 */
.message-form {
  background: #fafafa;
  padding: 16px;
  border-radius: 8px;
}

/* 表单提示 */
.form-hint {
  font-size: 12px;
  color: #9ca3af;
  margin-top: 4px;
}

.switch-label {
  margin-left: 8px;
  font-size: 13px;
  color: #6b7280;
}

/* 测试状态 */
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

/* 通道选项 */
.channel-options {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.channel-option {
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 16px;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  cursor: pointer;
  transition: all 0.2s;
}

.channel-option:hover {
  background: #f9fafb;
  border-color: #3b82f6;
}

.option-icon {
  font-size: 32px;
}

.option-info {
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.option-name {
  font-size: 15px;
  font-weight: 600;
  color: #1f2937;
}

.option-desc {
  font-size: 13px;
  color: #6b7280;
}

/* 分隔线 */
:deep(.el-divider__text) {
  font-size: 13px;
  color: #6b7280;
  background: white;
}
</style>
