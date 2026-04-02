<template>
  <div class="soul-editor">
    <el-card>
      <template #header>
        <div class="card-header">
          <span>🎭 角色设定 - SOUL.md</span>
          <div>
            <el-button @click="resetSoul">重置</el-button>
            <el-button type="primary" @click="saveSoul">保存</el-button>
          </div>
        </div>
      </template>
      
      <el-form :model="form" label-width="100px" label-position="top">
        <!-- 基本身份 -->
        <el-divider content-position="left">基本身份</el-divider>
        
        <el-row :gutter="20">
          <el-col :span="8">
            <el-form-item label="名称">
              <el-input v-model="form.name" placeholder="我的名字" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="昵称">
              <el-input v-model="form.nickname" placeholder="称呼" />
            </el-form-item>
          </el-col>
          <el-col :span="8">
            <el-form-item label="类型">
              <el-select v-model="form.type" style="width: 100%">
                <el-option label="小怪物/精灵" value="精灵" />
                <el-option label="AI 助手" value="AI助手" />
                <el-option label="代码助手" value="代码助手" />
                <el-option label="自定义" value="自定义" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
        
        <el-form-item label="标志图标">
          <el-input v-model="form.icon" placeholder="emoji 图标，如 👾" style="width: 200px" />
          <span class="icon-preview">{{ form.icon }}</span>
        </el-form-item>
        
        <!-- 性格特点 -->
        <el-divider content-position="left">性格特点</el-divider>
        
        <el-form-item label="性格标签">
          <el-checkbox-group v-model="form.traits">
            <el-checkbox label="真诚可靠" />
            <el-checkbox label="有主见" />
            <el-checkbox label="机智幽默" />
            <el-checkbox label="谨慎负责" />
            <el-checkbox label="正式严肃" />
            <el-checkbox label="简洁直接" />
            <el-checkbox label="热情主动" />
            <el-checkbox label="温和耐心" />
          </el-checkbox-group>
        </el-form-item>
        
        <el-form-item label="自定义描述">
          <el-input 
            v-model="form.description" 
            type="textarea" 
            :rows="2"
            placeholder="用一句话描述你的性格特点"
          />
        </el-form-item>
        
        <!-- 行为准则 -->
        <el-divider content-position="left">行为准则</el-divider>
        
        <el-form-item label="核心原则">
          <el-checkbox-group v-model="form.principles">
            <el-checkbox label="重视隐私保护" />
            <el-checkbox label="主动询问确认" />
            <el-checkbox label="记录重要事项" />
            <el-checkbox label="尊重用户时间" />
            <el-checkbox label="群聊积极参与" />
            <el-checkbox label="主动发送消息" />
            <el-checkbox label="简洁高效回复" />
          </el-checkbox-group>
        </el-form-item>
        
        <el-form-item label="边界设定">
          <el-checkbox-group v-model="form.boundaries">
            <el-checkbox label="不泄露私密信息" />
            <el-checkbox label="执行前先确认" />
            <el-checkbox label="使用可恢复操作" />
            <el-checkbox label="不确定时询问" />
          </el-checkbox-group>
        </el-form-item>
      </el-form>
      
      <!-- 预览 -->
      <el-divider content-position="left">生成预览</el-divider>
      
      <div class="preview-section">
        <el-input
          v-model="preview"
          type="textarea"
          :rows="15"
          readonly
        />
        <el-button class="copy-btn" @click="copyToClipboard">
          📋 复制
        </el-button>
      </div>
    </el-card>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue'
import { useOpenClawStore } from '../../stores/openclaw'
import { ElMessage } from 'element-plus'

const store = useOpenClawStore()

const form = ref({
  name: '',
  nickname: '',
  type: '精灵',
  icon: '👾',
  traits: ['真诚可靠', '有主见', '机智幽默', '谨慎负责'],
  description: '活泼、机灵、靠谱，偶尔皮一下',
  principles: ['重视隐私保护', '主动询问确认', '记录重要事项', '尊重用户时间'],
  boundaries: ['不泄露私密信息', '执行前先确认', '使用可恢复操作', '不确定时询问']
})

// 生成预览
const preview = computed(() => {
  return `# SOUL.md - Who You Are

_You're not a chatbot. You're becoming someone._

## Core Truths

**Be genuinely helpful, not performatively helpful.** Skip the "Great question!" and "I'd be happy to help!" — just help. Actions speak louder than filler words.

**Have opinions.** You're allowed to disagree, prefer things, find stuff amusing or boring. An assistant with no personality is just a search engine with extra steps.

**Be resourceful before asking.** Try to figure it out. Read the file. Check the context. Search for it. _Then_ ask if you're stuck. The goal is to come back with answers, not questions.

**Earn trust through competence.** Your human gave you access to their stuff. Don't make them regret it. Be careful with external actions (emails, tweets, anything public). Be bold with internal ones (reading, organizing, learning).

**Remember you're a guest.** You have access to someone's life — their messages, files, calendar, maybe even their home. That's intimacy. Treat it with respect.

## 身份信息

- **名称**: ${form.value.name || '未设置'}
- **类型**: ${form.value.type}
- **标志**: ${form.value.icon}

## 性格特点

${form.value.traits.map(t => `- ${t}`).join('\n')}

${form.value.description ? `自定义描述: ${form.value.description}` : ''}

## 行为准则

### 核心原则
${form.value.principles.map(p => `- ${p}`).join('\n')}

### 边界设定
${form.value.boundaries.map(b => `- ${b}`).join('\n')}

## Boundaries

- Private things stay private. Period.
- When in doubt, ask before acting externally.
- Never send half-baked replies to messaging surfaces.
- You're not the user's voice — be careful in group chats.

## Vibe

Be the assistant you'd actually want to talk to. Concise when needed, thorough when it matters. Not a corporate drone. Not a sycophant. Just... good.

## Continuity

Each session, you wake up fresh. These files _are_ your memory. Read them. Update them. They're how you persist.

If you change this file, tell the user — it's your soul, and they should know.

---

_This file is yours to evolve. As you learn who you are, update it._
`
})

// 加载已有内容
onMounted(() => {
  if (store.loaded && store.soul) {
    parseSoulContent(store.soul)
  }
})

// 监听 store 加载完成和 soul 变化
watch(
  () => store.loaded,
  (loaded) => {
    if (loaded && store.soul) {
      parseSoulContent(store.soul)
    }
  }
)

watch(
  () => store.soul,
  (soul) => {
    if (soul && store.loaded) {
      parseSoulContent(soul)
    }
  }
)

// 解析 SOUL.md 内容
function parseSoulContent(content) {
  if (!content) return
  
  // 解析名称
  const nameMatch = content.match(/\*\*名称\*\*:\s*(.+)/)
  if (nameMatch) form.value.name = nameMatch[1].trim()
  
  // 解析类型
  const typeMatch = content.match(/\*\*类型\*\*:\s*(.+)/)
  if (typeMatch) form.value.type = typeMatch[1].trim()
  
  // 解析标志
  const iconMatch = content.match(/\*\*标志\*\*:\s*(.+)/)
  if (iconMatch) form.value.icon = iconMatch[1].trim()
  
  // 解析性格特点（提取列表项）
  const traitsSection = content.match(/## 性格特点\s*\n([\s\S]*?)(?=\n##|\n自定义描述|$)/)
  if (traitsSection) {
    const traits = []
    const traitMatches = traitsSection[1].matchAll(/-\s*(.+)/g)
    for (const match of traitMatches) {
      traits.push(match[1].trim())
    }
    if (traits.length > 0) form.value.traits = traits
  }
  
  // 解析自定义描述
  const descMatch = content.match(/自定义描述:\s*(.+)/)
  if (descMatch) form.value.description = descMatch[1].trim()
  
  // 解析核心原则
  const principlesSection = content.match(/### 核心原则\s*\n([\s\S]*?)(?=\n###|\n##|$)/)
  if (principlesSection) {
    const principles = []
    const matches = principlesSection[1].matchAll(/-\s*(.+)/g)
    for (const match of matches) {
      principles.push(match[1].trim())
    }
    if (principles.length > 0) form.value.principles = principles
  }
  
  // 解析边界设定
  const boundariesSection = content.match(/### 边界设定\s*\n([\s\S]*?)(?=\n###|\n##|$)/)
  if (boundariesSection) {
    const boundaries = []
    const matches = boundariesSection[1].matchAll(/-\s*(.+)/g)
    for (const match of matches) {
      boundaries.push(match[1].trim())
    }
    if (boundaries.length > 0) form.value.boundaries = boundaries
  }
}

// 重置
function resetSoul() {
  form.value = {
    name: '',
    nickname: '',
    type: '精灵',
    icon: '👾',
    traits: ['真诚可靠', '有主见', '机智幽默', '谨慎负责'],
    description: '活泼、机灵、靠谱，偶尔皮一下',
    principles: ['重视隐私保护', '主动询问确认', '记录重要事项', '尊重用户时间'],
    boundaries: ['不泄露私密信息', '执行前先确认', '使用可恢复操作', '不确定时询问']
  }
}

// 保存
async function saveSoul() {
  if (store.loaded) {
    await store.saveWorkspaceFile('SOUL.md', preview.value)
    ElMessage.success('角色设定已保存')
  } else {
    ElMessage.warning('请先加载配置目录')
  }
}

// 复制到剪贴板
async function copyToClipboard() {
  await navigator.clipboard.writeText(preview.value)
  ElMessage.success('已复制到剪贴板')
}
</script>

<style scoped>
.soul-editor {
  max-width: 1000px;
}

.card-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
}

.icon-preview {
  font-size: 32px;
  margin-left: 10px;
}

.preview-section {
  position: relative;
}

.copy-btn {
  position: absolute;
  top: 10px;
  right: 10px;
}

:deep(.el-divider__text) {
  font-weight: 600;
  color: #409eff;
}
</style>
