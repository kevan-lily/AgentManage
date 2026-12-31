<template>
  <div
    class="project-docs-bar"
    :class="{ 'is-expanded': expanded }"
    tabindex="-1"
    v-loading="loading"
    @keydown.esc="expanded = false"
  >
    <!-- 收起态摘要条（整条可点展开/收起）：文档 + 三套计数 chip + 刷新 -->
    <div class="docs-summary" title="点击展开或收起文档栏" @click="toggleExpanded">
      <div class="docs-summary-left">
        <el-icon class="docs-summary-icon"><Folder /></el-icon>
        <span class="docs-summary-title">文档</span>
        <button
          v-for="sec in sections"
          :key="sec.id"
          type="button"
          class="docs-count-chip"
          :class="{ 'is-active': expanded && activeSection === sec.id }"
          :title="`查看${sec.label}（${sec.fileCount} 个文件）`"
          @click.stop="openSection(sec.id)"
        >
          <span>{{ sec.label }}</span>
          <b>{{ sec.fileCount }}</b>
        </button>
      </div>
      <div class="docs-summary-right">
        <template v-if="loadError">
          <span class="docs-bar-error" :title="loadError">文档读取失败：{{ loadError }}</span>
          <el-button size="small" text @click.stop="reload">重试</el-button>
        </template>
        <el-button size="small" text @click.stop="reload" :loading="loading">
          <el-icon><Refresh /></el-icon>
          刷新
        </el-button>
      </div>
    </div>

    <!-- 展开态：工具栏（套切换 / 面包屑 / VSCode 打开 / 收起）+ 左树右预览 -->
    <div v-if="expanded" class="docs-manager">
      <div class="docs-toolbar">
        <div class="docs-tabs" role="tablist" aria-label="文档分类">
          <button
            v-for="sec in sections"
            :key="sec.id"
            type="button"
            role="tab"
            class="docs-tab"
            :class="{ 'is-active': activeSection === sec.id }"
            :aria-selected="activeSection === sec.id"
            @click="switchSection(sec.id)"
          >
            {{ sec.label }}
            <span class="docs-tab-count">{{ sec.fileCount }}</span>
          </button>
        </div>
        <div class="docs-breadcrumb" :title="breadcrumb">{{ breadcrumb }}</div>
        <div class="docs-toolbar-right">
          <el-button size="small" text @click="expanded = false">收起</el-button>
        </div>
      </div>

      <div class="docs-body">
        <!-- 左栏：当前套目录树（文件行展示大小与创建时间） -->
        <div class="docs-tree-pane">
          <el-empty
            v-if="activeSectionFiles === 0"
            :description="`该项目暂未收录${activeSectionLabel}`"
            :image-size="56"
          />
          <div v-else class="pd-tree-scroll">
            <div v-for="group in activeGroups" :key="group.name" class="pd-tree-group">
              <div class="pd-tree-group-title">
                <el-icon><FolderOpened /></el-icon>
                <span>{{ group.name }}</span>
                <span class="pd-tree-group-count">{{ group.fileCount }} 篇</span>
              </div>
              <div
                v-for="(node, idx) in flattenGroupEntries(group, activeSection)"
                :key="node.key + '#' + idx"
                class="pd-tree-row"
                :class="{
                  'is-dir': node.entry.isDir,
                  'is-file': !node.entry.isDir,
                  'is-selected': selectedKey === node.key
                }"
                :style="{ paddingLeft: 8 + node.depth * 16 + 'px' }"
                @click="node.entry.isDir ? toggleDir(node) : selectEntry(activeSection, group, node)"
              >
                <el-icon
                  v-if="node.entry.isDir"
                  class="pd-tree-caret"
                  :class="{ 'is-expanded': !collapsedDirs.has(node.key) }"
                >
                  <CaretRight />
                </el-icon>
                <el-icon class="pd-tree-icon">
                  <FolderOpened v-if="node.entry.isDir && !collapsedDirs.has(node.key)" />
                  <Folder v-else-if="node.entry.isDir" />
                  <Document v-else />
                </el-icon>
                <span class="pd-tree-name" :title="node.entry.relPath">{{ node.entry.name }}</span>
                <span class="pd-tree-meta">
                  <span v-if="!node.entry.isDir" class="pd-tree-size">{{ formatFileSize(node.entry.size) }}</span>
                  <span v-if="formatCreateTime(node.entry)" class="pd-tree-time" title="创建时间">{{ formatCreateTime(node.entry) }}</span>
                </span>
              </div>
            </div>
          </div>
        </div>

        <!-- 右栏：即时预览 -->
        <div class="docs-preview-pane">
          <div v-if="!selectedEntry" class="docs-preview-empty">在左侧选择文件查看内容</div>
          <template v-else>
            <div class="docs-preview-head">
              <span class="docs-preview-name" :title="selectedEntry.entry.name">{{ selectedEntry.entry.name }}</span>
              <span class="docs-preview-path" :title="previewPath">{{ previewPath }}</span>
              <span class="docs-preview-meta">{{ selectedMeta }}</span>
              <el-button
                size="small"
                text
                class="docs-copy-btn"
                title="复制文档内容"
                :disabled="!canCopy"
                @click="copyPreview"
              >
                <el-icon><DocumentCopy /></el-icon>
                复制
              </el-button>
              <el-button size="small" text title="弹窗放大预览" @click="zoomVisible = true">
                <el-icon><FullScreen /></el-icon>
                放大
              </el-button>
              <el-button v-if="canOpenVscode" size="small" text @click="openInVscode">
                <el-icon><EditPen /></el-icon>
                VSCode 打开
              </el-button>
            </div>
            <el-alert
              v-if="previewTruncated"
              title="内容过长已截断"
              type="warning"
              show-icon
              :closable="false"
              class="docs-preview-truncated"
            />
            <div v-loading="previewLoading" class="docs-preview-body">
              <div v-if="isMarkdown" class="docs-markdown" v-html="previewHtml"></div>
              <pre v-else>{{ previewContent }}</pre>
            </div>
          </template>
        </div>
      </div>
    </div>

    <!-- 放大预览弹窗：复用当前预览内容与渲染类型（.md 渲染 HTML，其余文本原样） -->
    <el-dialog
      v-model="zoomVisible"
      width="76vw"
      top="6vh"
      append-to-body
      destroy-on-close
      class="docs-zoom-dialog"
      :title="zoomTitle"
      aria-label="文档放大预览"
    >
      <div class="docs-zoom-content">
        <div class="docs-zoom-meta">
          <span class="docs-preview-path" :title="previewPath">{{ previewPath }}</span>
          <span class="docs-preview-meta">{{ selectedMeta }}</span>
          <el-button
            size="small"
            text
            class="docs-copy-btn"
            title="复制文档内容"
            :disabled="!canCopy"
            @click="copyPreview"
          >
            <el-icon><DocumentCopy /></el-icon>
            复制
          </el-button>
          <el-button v-if="canOpenVscode" size="small" text @click="openInVscode">
            <el-icon><EditPen /></el-icon>
            VSCode 打开
          </el-button>
        </div>
        <el-alert
          v-if="previewTruncated"
          title="内容过长已截断"
          type="warning"
          show-icon
          :closable="false"
          class="docs-preview-truncated"
        />
        <div v-loading="previewLoading" class="docs-zoom-body">
          <div v-if="isMarkdown" class="docs-markdown" v-html="previewHtml"></div>
          <pre v-else>{{ previewContent }}</pre>
        </div>
      </div>
    </el-dialog>
  </div>
</template>

<script setup>
// 工作台任务说明下方「文档」全宽文件管理器（方案 2，SPEC-20261230-WORKBENCH-DOCS-MANAGER-V1）：
//   收起态一行摘要条（文档 + 三套计数 chip + 刷新），点击整条摘要条直接展开/收起，展开默认显示接口文档；
//   展开态工具栏（三套分段切换 / 面包屑 / VSCode 打开 / 收起）+ 左右分栏
//   （左目录树含大小与创建时间，右即时预览）。
// .md 文件预览走既有 renderMarkdown 格式化展示，非 .md 仍按原始文本 pre 展示；
// 三套文档均支持 VSCode 打开（docs.open 的 rootId：httpfile / apollo / project）。
// 数据源：projectDocs.tree（directory 入参），组件内存缓存 TTL 30 秒，刷新强制重读；
// 竞态：requestSeq（树）与 previewSeq（预览）序号守卫丢弃晚到旧响应，卸载后不再赋值。
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { ElMessage } from 'element-plus'
import {
  CaretRight,
  Document,
  DocumentCopy,
  EditPen,
  Folder,
  FolderOpened,
  FullScreen,
  Refresh
} from '@element-plus/icons-vue'
import { getAmuiRpc, getOpencodeClient } from '../../api/client.js'
import { useOpenCodeStore } from '../../stores/opencode.js'
import { formatCreateTime, formatFileSize } from '../../utils/docMeta.js'
import { renderMarkdown } from '../../utils/sessionMarkdown.js'
import { copyText } from '../../utils/clipboard.js'

const props = defineProps({
  // 当前任务卡根会话目录（rootDirectory；为空时父组件不渲染本组件）
  directory: {
    type: String,
    default: ''
  }
})

const store = useOpenCodeStore()

// ===== 常量 =====

// 三套文档定义：id 对应 projectDocs.tree 的返回键；rootId 为 docs.open / docs.read 的根 id
// （三套均在白名单内：httpfile / apollo / project，project 根只收 .md）
const SECTION_DEFS = [
  { id: 'api', label: '接口文档', rootId: 'httpfile', canVscode: true },
  { id: 'apollo', label: 'Apollo 配置', rootId: 'apollo', canVscode: true },
  { id: 'projectDoc', label: '项目文档', rootId: 'project', canVscode: true }
]
// 内存缓存 TTL：30 秒（同项目切换任务卡命中缓存直接展示）
const CACHE_TTL = 30 * 1000
// 预览内容截断阈值：256KB
const PREVIEW_MAX_BYTES = 256 * 1024

// ===== 状态 =====

const tree = ref(null) // projectDocs.tree 返回（{ api, projectDoc, apollo }）
const loading = ref(false)
const loadError = ref('')
const expanded = ref(false) // 管理器展开态（默认收起）
const activeSection = ref('') // 当前套 id（加载后由 ensureActiveSection 选默认）
const collapsedDirs = ref(new Set()) // 目录收起集合，key = sectionId/group.name/relPath
const selectedKey = ref('') // 当前选中文件 key（同 collapsedDirs 规则）
const zoomVisible = ref(false) // 放大预览弹窗显隐
let requestSeq = 0 // 树请求序号：晚到旧响应丢弃
let previewSeq = 0 // 预览请求序号：晚到旧响应丢弃
let destroyed = false // 卸载守卫

// 组件内存缓存：directory → { tree, ts }
const cacheMap = new Map()

// 预览共享状态
const previewPath = ref('') // 展示与控制 VSCode 打开用：group.name/relPath
const previewContent = ref('')
const previewLoading = ref(false)
const previewTruncated = ref(false)
const previewRootId = ref('') // docs.open 的 rootId（httpfile / apollo / project）

// ===== 派生数据 =====

// 三套文档视图模型：groups 过滤 exists=true，fileCount 取后端组计数之和
const sections = computed(() =>
  SECTION_DEFS.map((def) => {
    const rawGroups = tree.value?.[def.id]?.groups || []
    const groups = rawGroups
      .filter((g) => g && g.exists)
      .map((g) => ({
        name: g.name,
        path: g.path,
        fileCount: Number.isFinite(g.fileCount) ? g.fileCount : 0,
        entries: Array.isArray(g.entries) ? g.entries : []
      }))
    return {
      ...def,
      groups,
      fileCount: groups.reduce((sum, g) => sum + g.fileCount, 0)
    }
  })
)

const activeSectionDef = computed(() => sections.value.find((s) => s.id === activeSection.value) || null)
const activeGroups = computed(() => activeSectionDef.value?.groups || [])
const activeSectionLabel = computed(() => activeSectionDef.value?.label || '')
const activeSectionFiles = computed(() => activeSectionDef.value?.fileCount || 0)

// 从当前套目录树中查找选中文件（key 匹配）
function findSelectedEntry() {
  if (!selectedKey.value) return null
  const def = activeSectionDef.value
  if (!def) return null
  const target = selectedKey.value
  for (const group of def.groups) {
    const stack = [...(group.entries || [])]
    while (stack.length) {
      const entry = stack.pop()
      const key = `${def.id}/${group.name}/${entry.relPath}`
      if (key === target) return { section: def, group, entry }
      if (entry.isDir && Array.isArray(entry.children)) stack.push(...entry.children)
    }
  }
  return null
}

const selectedEntry = computed(() => findSelectedEntry())

const breadcrumb = computed(() => {
  const label = activeSectionLabel.value
  const sel = selectedEntry.value
  if (!sel) return label
  return `${label} / ${sel.group.name} / ${sel.entry.relPath}`
})

const canOpenVscode = computed(() => !!selectedEntry.value?.section.canVscode)

// 是否按 Markdown 格式化渲染：仅 .md 文件
const isMarkdown = computed(() => /\.md$/i.test(selectedEntry.value?.entry?.relPath || ''))
// Markdown 渲染后的 HTML（非 Markdown 时为空串，模板走 pre 分支）
const previewHtml = computed(() => (isMarkdown.value ? renderMarkdown(previewContent.value) : ''))

const selectedMeta = computed(() => {
  const e = selectedEntry.value?.entry
  if (!e) return ''
  const parts = []
  const size = formatFileSize(e.size)
  if (size) parts.push(size)
  const time = formatCreateTime(e)
  if (time) parts.push(time)
  return parts.join(' · ')
})

// 放大弹窗标题：当前文件名，未选中时兜底
const zoomTitle = computed(() => selectedEntry.value?.entry?.name || '文档预览')

// 复制可用：有非空白原文，且不是读取失败 / 文件不存在提示文本（2026-12-31 预览复制按钮）
const canCopy = computed(() => {
  const text = (previewContent.value || '').trim()
  if (!text) return false
  if (text.startsWith('> 读取失败：') || text.startsWith('> 文件不存在')) return false
  return true
})

// 当前套目录树扁平化（按收起状态裁剪子层），key 带套前缀保证三套互不干扰
function flattenGroupEntries(group, sectionId) {
  const out = []
  const walk = (entries, depth) => {
    for (const entry of entries || []) {
      const key = `${sectionId}/${group.name}/${entry.relPath}`
      out.push({ entry, depth, key })
      if (
        entry.isDir &&
        Array.isArray(entry.children) &&
        entry.children.length > 0 &&
        !collapsedDirs.value.has(key)
      ) {
        walk(entry.children, depth + 1)
      }
    }
  }
  walk(group.entries, 0)
  return out
}

// 目录默认展开第一层：depth>=1 且含子项的目录加入收起集合
function initCollapsedDirs() {
  const set = new Set()
  const walk = (entries, depth, prefix) => {
    for (const entry of entries || []) {
      if (!entry.isDir) continue
      const key = `${prefix}/${entry.relPath}`
      if (depth >= 1 && Array.isArray(entry.children) && entry.children.length > 0) set.add(key)
      walk(entry.children, depth + 1, prefix)
    }
  }
  for (const sec of sections.value) {
    for (const group of sec.groups) {
      walk(group.entries, 0, `${sec.id}/${group.name}`)
    }
  }
  collapsedDirs.value = set
}

function toggleDir(node) {
  const next = new Set(collapsedDirs.value)
  if (next.has(node.key)) {
    next.delete(node.key)
  } else {
    next.add(node.key)
  }
  collapsedDirs.value = next
}

// 默认套：接口文档（仅补空值，不覆盖用户已选套）
function ensureActiveSection() {
  if (SECTION_DEFS.some((d) => d.id === activeSection.value)) return
  activeSection.value = 'api'
}

// ===== 展开与套切换 =====

// 点击摘要条：直接展开或收起；展开默认显示接口文档
function toggleExpanded() {
  if (expanded.value) {
    expanded.value = false
    return
  }
  if (activeSection.value !== 'api') switchSection('api')
  else ensureActiveSection()
  expanded.value = true
}

// 摘要条计数 chip：展开并切到对应套（阻止冒泡，避免触发摘要条收起）
function openSection(id) {
  if (activeSection.value !== id) switchSection(id)
  else ensureActiveSection()
  expanded.value = true
}

function switchSection(id) {
  if (activeSection.value === id) return
  activeSection.value = id
  clearSelection()
}

// 清空选中与预览（并让在途预览响应作废）
function clearSelection() {
  selectedKey.value = ''
  previewSeq += 1
  previewPath.value = ''
  previewContent.value = ''
  previewTruncated.value = false
  previewLoading.value = false
  previewRootId.value = ''
}

// ===== 数据读取（缓存 + 竞态守卫） =====

async function loadTree({ force = false } = {}) {
  if (!props.directory) return
  // 命中缓存（30 秒内）直接展示，不发请求
  const cached = cacheMap.get(props.directory)
  if (!force && cached && Date.now() - cached.ts < CACHE_TTL) {
    tree.value = cached.tree
    loadError.value = ''
    afterTreeLoaded()
    return
  }
  if (force) cacheMap.delete(props.directory)
  const seq = ++requestSeq
  loading.value = true
  loadError.value = ''
  try {
    const rpc = await getAmuiRpc()
    const res = await rpc.projectDocsTree(props.directory)
    if (destroyed || seq !== requestSeq) return // 晚到旧响应丢弃
    cacheMap.set(props.directory, { tree: res, ts: Date.now() })
    tree.value = res
    afterTreeLoaded()
  } catch (e) {
    if (destroyed || seq !== requestSeq) return
    loadError.value = e?.message || String(e)
  } finally {
    if (!destroyed && seq === requestSeq) loading.value = false
  }
}

// 树加载完成后的收尾：重置折叠状态、补默认套、让选中文件与最新树同步
function afterTreeLoaded() {
  initCollapsedDirs()
  ensureActiveSection()
  if (selectedKey.value) {
    const found = findSelectedEntry()
    if (found) {
      loadPreview(found.section, found.group, found.entry)
    } else {
      // 刷新后选中文件已被移动/删除：清空选中与预览
      clearSelection()
    }
  }
}

// 刷新按钮：清缓存强制重读
function reload() {
  loadTree({ force: true })
}

// 目录变化（切换任务卡）：清空套选择与选中，等数据回来按默认套重新定位；收起/展开状态保留
watch(
  () => props.directory,
  () => {
    if (!props.directory) return
    activeSection.value = ''
    clearSelection()
    loadTree()
  },
  { immediate: true }
)

onBeforeUnmount(() => {
  destroyed = true
})

// ===== 文件选择与即时预览 =====

async function selectEntry(sectionId, group, node) {
  selectedKey.value = node.key
  const def = SECTION_DEFS.find((d) => d.id === sectionId)
  if (!def) return
  await loadPreview(def, group, node.entry)
}

// 统一预览入口：先清旧内容并递增序号，再按套走对应读取通道
async function loadPreview(def, group, entry) {
  const seq = ++previewSeq
  previewRootId.value = def.rootId
  previewPath.value = `${group.name}/${entry.relPath}`
  previewContent.value = ''
  previewTruncated.value = false
  previewLoading.value = true
  try {
    if (def.id === 'projectDoc') {
      await loadProjectDocPreview(group, entry, seq)
    } else {
      await loadDocPreview(def.rootId, previewPath.value, seq)
    }
  } finally {
    if (!destroyed && seq === previewSeq) previewLoading.value = false
  }
}

// 白名单文档预览（httpfile / apollo）：store.readDoc 读取
async function loadDocPreview(rootId, path, seq) {
  try {
    const res = await store.readDoc(rootId, path)
    if (destroyed || seq !== previewSeq) return
    if (!res.exists) {
      previewContent.value = `> 文件不存在（可能已被移动或删除）：${path}`
      return
    }
    if (res.truncated) previewTruncated.value = true
    previewContent.value = res.text
  } catch (e) {
    if (destroyed || seq !== previewSeq) return
    previewContent.value = `> 读取失败：${e?.message ?? e}`
  }
}

// 项目文档预览（project_doc 不在 docs.read 白名单）：走 OpenCode server file API 读绝对路径
async function loadProjectDocPreview(group, entry, seq) {
  const absolutePath = `${group.path}/${entry.relPath}`
  try {
    const res = await (await getOpencodeClient()).file.read({ path: absolutePath })
    if (destroyed || seq !== previewSeq) return
    const bytes = res?.data ?? res
    const values = Object.values(bytes || {})
    const text = new TextDecoder().decode(Uint8Array.from(values))
    if (values.length > PREVIEW_MAX_BYTES) {
      previewTruncated.value = true
      previewContent.value = text.slice(0, PREVIEW_MAX_BYTES)
      return
    }
    previewContent.value = text
  } catch (e) {
    if (destroyed || seq !== previewSeq) return
    previewContent.value = `> 读取失败：${e?.message ?? e}`
  }
}

// VSCode 打开（仅接口文档 / Apollo 配置）：store.openDoc，ok=false 时 warning 展示返回 message
async function openInVscode() {
  if (!canOpenVscode.value) return
  const rootId = previewRootId.value || activeSectionDef.value?.rootId || ''
  if (!rootId || !previewPath.value) return
  try {
    const res = await store.openDoc(rootId, previewPath.value)
    if (res?.ok) {
      ElMessage.success('已在本机 VSCode 打开')
    } else {
      ElMessage.warning(res?.message || 'VSCode 打开失败')
    }
  } catch (e) {
    ElMessage.warning('VSCode 打开失败: ' + (e?.message ?? e))
  }
}

// 复制当前预览文档原文（2026-12-31）：即时预览头部与放大弹窗共用；截断时提示仅复制前 256KB，失败提示手动复制
async function copyPreview() {
  if (!canCopy.value) return
  const ok = await copyText(previewContent.value)
  if (!ok) {
    ElMessage.warning('复制失败，请手动选中内容复制')
    return
  }
  if (previewTruncated.value) ElMessage.success('内容过长，已复制前 256KB')
  else ElMessage.success('已复制文档内容')
}
</script>

<style scoped>
/* 根容器：白底卡片，间距由父级 .sg-docs-bar 提供；container-type 供窄宽度容器查询 */
.project-docs-bar {
  position: relative;
  border: 1px solid var(--am-border-soft);
  border-radius: 10px;
  background: var(--am-bg-card);
  overflow: hidden;
  container-type: inline-size;
}

/* 收起态摘要条 */
.docs-summary {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 36px;
  padding: 6px 12px;
  flex-wrap: wrap;
  cursor: pointer;
  transition: background 0.15s;
}

.docs-summary:hover {
  background: var(--am-bg-hover);
}

.docs-summary-left {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  min-width: 0;
}

.docs-summary-icon {
  color: var(--am-text-muted);
}

.docs-summary-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--am-text);
}

.docs-count-chip {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 9px;
  border: 1px solid var(--am-border-soft);
  border-radius: 999px;
  background: var(--am-bg-soft);
  font: inherit;
  font-size: 12px;
  color: var(--am-text-secondary);
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s, color 0.15s, background 0.15s;
}

.docs-count-chip b {
  color: var(--am-text);
  font-variant-numeric: tabular-nums;
}

.docs-count-chip:hover {
  border-color: var(--el-color-primary);
  color: var(--el-color-primary);
}

.docs-count-chip.is-active {
  background: rgba(64, 158, 255, 0.12);
  border-color: rgba(64, 158, 255, 0.45);
  color: var(--el-color-primary);
}

.docs-count-chip.is-active b {
  color: var(--el-color-primary);
}

.docs-summary-right {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.docs-bar-error {
  font-size: 12px;
  color: var(--el-color-danger);
  max-width: 360px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

/* 展开态：工具栏 + 左右分栏 */
.docs-manager {
  border-top: 1px solid var(--am-border-soft);
}

.docs-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
  height: 40px;
  padding: 0 12px;
  border-bottom: 1px solid var(--am-border-soft);
  background: var(--am-bg-soft);
}

.docs-tabs {
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border-radius: 8px;
  background: var(--am-bg-hover);
  flex-shrink: 0;
}

.docs-tab {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 3px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  font: inherit;
  font-size: 12px;
  color: var(--am-text-secondary);
  cursor: pointer;
  white-space: nowrap;
}

.docs-tab.is-active {
  background: var(--am-bg-card);
  color: var(--am-text);
  font-weight: 600;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.1);
}

.docs-tab-count {
  font-size: 11px;
  color: var(--am-text-muted);
  font-variant-numeric: tabular-nums;
}

.docs-tab.is-active .docs-tab-count {
  color: var(--el-color-primary);
}

.docs-breadcrumb {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--am-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.docs-toolbar-right {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.docs-body {
  display: flex;
  height: 300px;
}

.docs-tree-pane {
  width: 44%;
  min-width: 280px;
  border-right: 1px solid var(--am-border-soft);
  overflow: hidden;
  display: flex;
  flex-direction: column;
  padding: 6px 6px 6px 8px;
}

.docs-tree-pane :deep(.el-empty) {
  padding: 18px 0;
}

.docs-tree-pane .pd-tree-scroll {
  height: 100%;
  max-height: none;
  overflow-y: auto;
}

.docs-preview-pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.docs-preview-empty {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  font-size: 13px;
  color: var(--am-text-muted);
}

.docs-preview-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  border-bottom: 1px solid var(--am-border-soft);
  font-size: 12px;
  flex-shrink: 0;
}

.docs-preview-name {
  font-weight: 600;
  color: var(--am-text);
  max-width: 40%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.docs-preview-path {
  flex: 1;
  min-width: 0;
  color: var(--am-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.docs-preview-meta {
  font-size: 11px;
  color: var(--am-text-muted);
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

/* 复制按钮（2026-12-31）：即时预览头部与放大弹窗共用，文字色随主题变量 */
.docs-copy-btn {
  color: var(--am-text-secondary);
}
.docs-copy-btn:hover:not(.is-disabled) {
  color: var(--am-text);
}

.docs-preview-truncated {
  margin: 6px 12px 0;
  flex-shrink: 0;
}

.docs-preview-body {
  flex: 1;
  overflow: auto;
  padding: 10px 12px;
  background: var(--am-bg-soft);
}

.docs-preview-body pre {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  color: var(--am-text);
  white-space: pre-wrap;
  word-break: break-word;
}

/* Markdown 格式化渲染排版（全部用 --am-* 主题变量，浅色/深色一致） */
.docs-markdown {
  font-size: 13px;
  line-height: 1.65;
  color: var(--am-text);
  overflow-wrap: break-word;
  word-break: break-word;
}

.docs-markdown :deep(h1),
.docs-markdown :deep(h2),
.docs-markdown :deep(h3),
.docs-markdown :deep(h4) {
  margin: 14px 0 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--am-text);
  line-height: 1.4;
}

.docs-markdown :deep(h1) {
  font-size: 16px;
}

.docs-markdown :deep(h2) {
  font-size: 15px;
}

.docs-markdown :deep(p) {
  margin: 0 0 8px;
}

.docs-markdown :deep(ul),
.docs-markdown :deep(ol) {
  margin: 0 0 8px;
  padding-left: 20px;
}

.docs-markdown :deep(li) {
  margin: 2px 0;
}

.docs-markdown :deep(blockquote) {
  margin: 0 0 8px;
  padding: 4px 10px;
  border-left: 3px solid var(--am-border);
  color: var(--am-text-secondary);
  background: var(--am-bg-card);
}

.docs-markdown :deep(code) {
  padding: 1px 5px;
  border-radius: 4px;
  background: var(--am-bg-hover);
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
}

.docs-markdown :deep(pre) {
  margin: 0 0 8px;
  padding: 8px 10px;
  border-radius: 6px;
  background: var(--am-bg-hover);
  overflow-x: auto;
}

.docs-markdown :deep(pre code) {
  padding: 0;
  background: transparent;
}

.docs-markdown :deep(table) {
  margin: 0 0 8px;
  border-collapse: collapse;
  width: 100%;
  font-size: 12px;
}

.docs-markdown :deep(th),
.docs-markdown :deep(td) {
  padding: 4px 8px;
  border: 1px solid var(--am-border-soft);
  text-align: left;
}

.docs-markdown :deep(th) {
  background: var(--am-bg-hover);
  font-weight: 600;
}

.docs-markdown :deep(hr) {
  margin: 12px 0;
  border: none;
  border-top: 1px solid var(--am-border-soft);
}

.docs-markdown :deep(a) {
  color: var(--el-color-primary);
}

/* 放大弹窗：占窗口约 76vw × 80vh，正文区内部滚动 */
:global(.docs-zoom-dialog) {
  display: flex;
  flex-direction: column;
  max-height: 80vh;
  margin-bottom: 0;
}

:global(.docs-zoom-dialog .el-dialog__body) {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.docs-zoom-content {
  display: flex;
  flex-direction: column;
  min-height: 0;
  height: 64vh;
}

.docs-zoom-meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px;
  padding: 0 0 8px;
  border-bottom: 1px solid var(--am-border-soft);
  font-size: 12px;
  flex-shrink: 0;
}

.docs-zoom-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  margin-top: 8px;
  padding: 10px 12px;
  border-radius: 6px;
  background: var(--am-bg-soft);
  position: relative;
}

.docs-zoom-body pre {
  margin: 0;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 12px;
  line-height: 1.55;
  color: var(--am-text);
  white-space: pre-wrap;
  word-break: break-word;
}

/* 左树（沿用原目录树样式，新增选中高亮） */
.pd-tree-scroll {
  overflow-y: auto;
}

.pd-tree-group + .pd-tree-group {
  margin-top: 8px;
}

.pd-tree-group-title {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 600;
  color: var(--am-text-secondary);
  margin-bottom: 4px;
}

.pd-tree-group-count {
  font-size: 11px;
  font-weight: 400;
  color: var(--am-text-muted);
}

.pd-tree-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 26px;
  padding-right: 8px;
  border-radius: 6px;
  font-size: 12px;
  color: var(--am-text-secondary);
  user-select: none;
}

.pd-tree-row.is-dir {
  cursor: pointer;
  color: var(--am-text);
  font-weight: 500;
}

.pd-tree-row.is-dir:hover {
  background: var(--am-bg-hover);
}

.pd-tree-row.is-file {
  cursor: pointer;
}

.pd-tree-row.is-file:hover {
  background: var(--am-bg-hover);
  color: var(--am-text);
}

.pd-tree-row.is-selected {
  background: rgba(64, 158, 255, 0.12);
}

.pd-tree-row.is-selected .pd-tree-name {
  color: var(--el-color-primary);
  font-weight: 600;
}

.pd-tree-caret {
  font-size: 11px;
  color: var(--am-text-muted);
  transition: transform 0.15s;
  flex-shrink: 0;
}

.pd-tree-caret.is-expanded {
  transform: rotate(90deg);
}

.pd-tree-icon {
  color: var(--am-text-muted);
  flex-shrink: 0;
}

.pd-tree-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pd-tree-meta {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
  font-size: 11px;
  font-weight: 400;
  color: var(--am-text-muted);
  font-variant-numeric: tabular-nums;
}

.pd-tree-size {
  min-width: 52px;
  text-align: right;
}

.pd-tree-time {
  white-space: nowrap;
}

/* 窄容器（<860px）：左右改上下堆叠 */
@container (max-width: 860px) {
  .docs-body {
    flex-direction: column;
    height: auto;
  }

  .docs-tree-pane {
    width: 100%;
    min-width: 0;
    border-right: none;
    border-bottom: 1px solid var(--am-border-soft);
  }

  .docs-tree-pane .pd-tree-scroll {
    height: auto;
    max-height: 180px;
  }

  .docs-preview-pane {
    height: 220px;
  }
}
</style>
