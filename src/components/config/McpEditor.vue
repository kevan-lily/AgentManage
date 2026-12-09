<template>
  <div class="mcp-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🔌 MCP 服务器</span>
          <div class="header-actions">
            <el-button @click="refreshAll" :loading="loading">
              <el-icon><Refresh /></el-icon>
              刷新
            </el-button>
          </div>
        </div>
      </template>

      <el-alert
        v-if="!store.loaded"
        type="info"
        :closable="false"
        style="margin-bottom: 12px"
        title="连接 OpenCode 服务后加载 MCP 服务器配置"
      />

      <el-empty v-else-if="!store.configExists" description="用户级配置文件不存在，请先在「基本配置」页创建" />

      <el-alert
        v-else-if="configParseFailed"
        type="error"
        :closable="false"
        style="margin-bottom: 12px"
        title="用户级配置解析失败，无法编辑 MCP 服务器；请先到「基本配置」页修复 JSON 语法"
      />

      <template v-else>
        <!-- 运行时状态端点不可用：占位提示，配置列表不受影响（T4 unavailable 先例） -->
        <el-alert
          v-if="store.mcpStatusUnavailable"
          type="warning"
          :closable="false"
          style="margin-bottom: 12px"
          title="MCP 状态端点不可用，暂时无法显示各服务器的运行时连接状态；配置列表与编辑不受影响。"
        >
          <el-button size="small" text type="primary" @click="retryStatus">重试加载状态</el-button>
        </el-alert>

        <!-- 旧格式配置提示：mcp 顶层直接字典（无 servers 层），首次保存自动迁移为官方形态 -->
        <el-alert
          v-if="legacySource"
          type="info"
          :closable="false"
          style="margin-bottom: 12px"
          title="检测到旧格式的 mcp 配置（服务器字典直接挂在 mcp 下）。列表已兼容读取；任意一次保存会自动迁移为官方 mcp.servers 形态。"
        />

        <div class="section-header">
          <span class="section-title">已配置服务器</span>
          <el-tag type="info" size="small">{{ serverList.length }} 个</el-tag>
          <span class="spacer"></span>
          <el-button type="primary" size="small" @click="openCreate">
            <el-icon><Plus /></el-icon>
            添加服务器
          </el-button>
        </div>

        <div class="mcp-cards" v-if="serverList.length > 0">
          <McpCard
            v-for="server in serverList"
            :key="server.name"
            :server="server"
            :runtime="runtimeByName[server.name] || null"
            @edit="openEdit"
            @toggle="toggleServer"
            @delete="removeServer"
          />
        </div>

        <el-empty v-else description="暂无 MCP 服务器配置">
          <el-button type="primary" @click="openCreate">添加第一个服务器</el-button>
        </el-empty>
      </template>
    </el-card>

    <!-- 添加/编辑服务器对话框：local（stdio）与 remote（HTTP）两类表单 -->
    <el-dialog
      v-model="dialogVisible"
      :title="isEdit ? `编辑 MCP 服务器 - ${editingOriginalName}` : '添加 MCP 服务器'"
      width="680px"
      :close-on-click-modal="false"
    >
      <el-form :model="form" label-width="110px">
        <el-form-item label="类型">
          <el-radio-group v-model="form.type">
            <el-radio-button value="local">本地 stdio</el-radio-button>
            <el-radio-button value="remote">远程 HTTP</el-radio-button>
          </el-radio-group>
          <div class="form-hint">本地：本机启动子进程（stdio 通信）；远程：连接 HTTP 端点</div>
        </el-form-item>

        <el-form-item label="服务器名称">
          <el-input v-model="form.name" placeholder="例如 my-tools" />
          <div class="form-hint">保存后作为 mcp.servers 的键，需全局唯一</div>
        </el-form-item>

        <!-- 本地 stdio 表单：官方 schema 为 command: string[]（首项命令 + 其余参数） -->
        <template v-if="form.type === 'local'">
          <el-form-item label="命令">
            <el-input v-model="form.command" placeholder="例如 npx、node、codegraph" />
          </el-form-item>
          <el-form-item label="参数">
            <el-input
              v-model="form.argsText"
              type="textarea"
              :rows="3"
              placeholder="每行一个参数，例如：&#10;serve&#10;--mcp"
            />
            <div class="form-hint">与命令合并写入 command 数组（首项命令 + 其余参数）</div>
          </el-form-item>
          <el-form-item label="环境变量">
            <el-input
              v-model="form.envText"
              type="textarea"
              :rows="3"
              placeholder="每行一个，格式 KEY=VALUE，例如：&#10;API_KEY=abc123"
            />
          </el-form-item>
          <el-form-item label="工作目录">
            <el-input v-model="form.cwd" placeholder="可选；相对路径基于工作区目录解析" />
          </el-form-item>
        </template>

        <!-- 远程 HTTP 表单：官方 schema 必填 url -->
        <template v-else>
          <el-form-item label="URL">
            <el-input v-model="form.url" placeholder="例如 https://example.com/mcp" />
          </el-form-item>
          <el-form-item label="请求头">
            <el-input
              v-model="form.headersText"
              type="textarea"
              :rows="3"
              placeholder="每行一个，格式 KEY=VALUE，例如：&#10;Authorization=Bearer xxx"
            />
          </el-form-item>
        </template>

        <el-form-item label="启用">
          <el-switch v-model="form.enabled" />
          <span class="switch-label">{{ form.enabled ? '已启用' : '已禁用（写 disabled: true）' }}</span>
        </el-form-item>
      </el-form>

      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="saveDialog">保存到配置文件</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
// MCP 服务器管理页（OpenCode 语义，替代旧客户端的「通道配置」页）：
// - 配置列表：store.mcpServersView（configParsed.mcp 规范化视图，双层兼容读取，
//   与插件 plugin/src/services/mcp.ts 的 normalizeMcpServers 同规则）
// - 运行时状态：store.loadMcpStatus（SDK client.mcp.list 直查内置 GET /api/mcp；不可用时占位不崩）
// - 持久化：store.saveMcpServers（整体替换 mcp.servers，复用 saveConfigField → config.write 写路径，
//   不新造写路径）；官方 schema：local = { type:"local", command: string[], environment?, cwd?, disabled? }，
//   remote = { type:"remote", url, headers?, disabled? }；启用字段是 disabled（无 enabled）
// - 扩展字段保留：编辑以原条目深拷贝为底版，表单只写表单字段，codemode/timeout/protocol/pool 等原样保留
//   （T8 ModelEditDialog 先例）
import { computed, onMounted, ref } from 'vue'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Plus, Refresh } from '@element-plus/icons-vue'
import McpCard from './McpCard.vue'

const store = useOpenCodeStore()

const loading = ref(false)
const saving = ref(false)
const dialogVisible = ref(false)

// 规范化服务器列表（含 bad 条目，UI 标记「配置异常」）
const serverList = computed(() => store.mcpServersView.servers)
// 数据来自旧兼容形态（mcp 顶层字典）时提示自动迁移
const legacySource = computed(() => store.mcpServersView.source === 'legacy')

// 配置解析失败（无法编辑）
const configParseFailed = computed(() => store.loaded && store.configExists && !store.configParsed)

// 运行时状态按 name 索引（GET /api/mcp 的 data：[{ name, status: { status, error? } }]）
const runtimeByName = computed(() => {
  const map = {}
  for (const item of store.mcpStatus) map[item.name] = item
  return map
})

// ===== 对话框状态 =====

// 编辑时的原始名称；空串表示新增
const editingOriginalName = ref('')
// 编辑底版：原条目深拷贝（保留扩展字段）；新增或编辑 bad 条目时为空对象
const editingBase = ref({})

const isEdit = computed(() => editingOriginalName.value !== '')

const blankForm = () => ({
  name: '',
  type: 'local',
  command: '',
  argsText: '',
  envText: '',
  cwd: '',
  url: '',
  headersText: '',
  enabled: true
})
const form = ref(blankForm())

// 键值文本 → 对象（每行 KEY=VALUE；无 = 或空键的行跳过）
function parseKeyValueText(text) {
  const out = {}
  for (const line of String(text || '').split('\n')) {
    const t = line.trim()
    if (!t) continue
    const i = t.indexOf('=')
    if (i <= 0) continue
    out[t.slice(0, i).trim()] = t.slice(i + 1).trim()
  }
  return out
}

// 键值对象 → 键值文本（表单回填）
function kvToText(obj) {
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return ''
  return Object.entries(obj)
    .map(([k, v]) => `${k}=${v}`)
    .join('\n')
}

// 新增：空表单
function openCreate() {
  editingOriginalName.value = ''
  editingBase.value = {}
  form.value = blankForm()
  dialogVisible.value = true
}

// 编辑：从规范化条目回填表单；bad 条目只回填名称（配置形状未知，表单从空开始重建）
function openEdit(server) {
  editingOriginalName.value = server.name
  // 深拷贝一次，回填与编辑底版共用同一份（cfg 只读，editingBase 经展开拷贝使用，不共享引用）
  const cfg = server.bad ? {} : JSON.parse(JSON.stringify(server.config))
  editingBase.value = cfg
  form.value = {
    name: server.name,
    type: cfg.type === 'remote' ? 'remote' : 'local',
    command: Array.isArray(cfg.command) && cfg.command.length > 0 ? String(cfg.command[0]) : '',
    argsText: Array.isArray(cfg.command) && cfg.command.length > 1 ? cfg.command.slice(1).map(String).join('\n') : '',
    envText: kvToText(cfg.environment),
    cwd: typeof cfg.cwd === 'string' ? cfg.cwd : '',
    url: typeof cfg.url === 'string' ? cfg.url : '',
    headersText: kvToText(cfg.headers),
    enabled: server.bad ? true : !cfg.disabled
  }
  dialogVisible.value = true
}

// 由表单构建配置条目：以编辑底版为基础写表单字段、删另一类型专有字段，扩展字段原样保留
function buildServerConfig() {
  const next = { ...editingBase.value }
  if (form.value.type === 'local') {
    // 删 remote 专有字段，防类型切换后残留（oauth 是官方 remote 形态的授权字段）
    delete next.url
    delete next.headers
    delete next.oauth
    const args = form.value.argsText.split('\n').map((s) => s.trim()).filter(Boolean)
    next.type = 'local'
    next.command = [form.value.command.trim(), ...args]
    const env = parseKeyValueText(form.value.envText)
    if (Object.keys(env).length > 0) next.environment = env
    else delete next.environment
    if (form.value.cwd.trim()) next.cwd = form.value.cwd.trim()
    else delete next.cwd
  } else {
    // 删 local 专有字段，防类型切换后残留
    delete next.command
    delete next.environment
    delete next.cwd
    next.type = 'remote'
    next.url = form.value.url.trim()
    const headers = parseKeyValueText(form.value.headersText)
    if (Object.keys(headers).length > 0) next.headers = headers
    else delete next.headers
  }
  // 启用语义：启用 → 省略 disabled（缺省即启用，文件干净）；禁用 → disabled: true（官方字段）
  if (form.value.enabled) delete next.disabled
  else next.disabled = true
  return next
}

// 全量服务器字典（深拷贝每个条目，避免与 store.configParsed 共享引用被就地修改；
// bad 的非对象条目用 raw 原值写回，与插件 NormalizedMcpServer.raw 镜像，避免被改写成 {}）
function buildFullServersDict() {
  const out = {}
  for (const s of store.mcpServersView.servers) {
    out[s.name] = s.raw !== undefined ? JSON.parse(JSON.stringify(s.raw)) : JSON.parse(JSON.stringify(s.config))
  }
  return out
}

// 保存对话框（新增或编辑）：校验 → 构建条目 → 全量字典写回
async function saveDialog() {
  const name = form.value.name.trim()
  if (!name) {
    ElMessage.warning('请填写服务器名称')
    return
  }
  const renamed = isEdit.value && editingOriginalName.value !== name
  if ((!isEdit.value || renamed) && store.mcpServersView.servers.some((s) => s.name === name)) {
    ElMessage.warning(`服务器 "${name}" 已存在`)
    return
  }
  if (form.value.type === 'local' && !form.value.command.trim()) {
    ElMessage.warning('本地服务器须填写命令')
    return
  }
  if (form.value.type === 'remote' && !form.value.url.trim()) {
    ElMessage.warning('远程服务器须填写 URL')
    return
  }
  saving.value = true
  try {
    const servers = buildFullServersDict()
    // 改名时先移除旧键，再写入新键
    if (renamed) delete servers[editingOriginalName.value]
    servers[name] = buildServerConfig()
    await store.saveMcpServers(servers)
    dialogVisible.value = false
    ElMessage.success(isEdit.value ? '服务器已更新，配置文件已保存' : '服务器已添加，配置文件已保存')
  } catch (e) {
    ElMessage.error('保存失败：' + (e && e.message))
  } finally {
    saving.value = false
  }
}

// 卡片上启用/禁用：改该条目 disabled 后全量写回
async function toggleServer(server) {
  if (server.bad) return
  try {
    const servers = buildFullServersDict()
    const entry = servers[server.name]
    if (!entry) return
    if (entry.disabled) delete entry.disabled
    else entry.disabled = true
    await store.saveMcpServers(servers)
    ElMessage.success(entry.disabled ? `"${server.name}" 已禁用` : `"${server.name}" 已启用`)
  } catch (e) {
    ElMessage.error('操作失败：' + (e && e.message))
  }
}

// 删除服务器：确认后从字典移除并写回
async function removeServer(server) {
  try {
    await ElMessageBox.confirm(
      `确定删除 MCP 服务器 "${server.name}"？保存后写入配置文件，服务端热加载生效。`,
      '确认删除',
      { type: 'warning' }
    )
  } catch {
    return // 用户取消
  }
  try {
    const servers = buildFullServersDict()
    delete servers[server.name]
    await store.saveMcpServers(servers)
    ElMessage.success(`"${server.name}" 已删除`)
  } catch (e) {
    ElMessage.error('删除失败：' + (e && e.message))
  }
}

// 重试加载运行时状态（端点不可用占位条上的按钮）
async function retryStatus() {
  try {
    await store.loadMcpStatus()
    ElMessage.success('状态已恢复')
  } catch (e) {
    ElMessage.error('状态端点仍不可用：' + (e && e.message))
  }
}

// 刷新：配置原文 + 运行时状态并行；任一失败不阻断另一个（allSettled）
async function refreshAll() {
  loading.value = true
  try {
    await Promise.allSettled([store.loadConfig(), store.loadMcpStatus()])
  } finally {
    loading.value = false
  }
}

// 首次进入：未加载过则加载配置 + 状态
onMounted(() => {
  if (!store.loaded) refreshAll()
  else if (!store.mcpStatusLoaded) store.loadMcpStatus().catch(() => {})
})
</script>

<style scoped>
.mcp-editor .card-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.header-actions {
  display: flex;
  gap: 8px;
}

.section-header {
  display: flex;
  align-items: center;
  gap: 8px;
  margin: 8px 0 12px;
}

.section-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.spacer {
  flex: 1;
}

.mcp-cards {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(320px, 1fr));
  gap: 12px;
}

.form-hint {
  font-size: 12px;
  color: var(--el-text-color-secondary);
  line-height: 1.4;
  margin-top: 4px;
}

.switch-label {
  margin-left: 10px;
  font-size: 13px;
  color: var(--el-text-color-secondary);
}
</style>
