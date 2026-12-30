<template>
  <div class="doc-trees" v-loading="loading">
    <!-- 读取失败提示：projectDocs.tree 整体失败时给出统一错误条 + 重试（不阻塞页面结构） -->
    <el-alert
      v-if="!loading && loadError"
      :title="'文档目录读取失败: ' + loadError"
      type="error"
      show-icon
      :closable="false"
      class="doc-load-error"
    >
      <el-button size="small" @click="loadOverview">重试</el-button>
    </el-alert>

    <!-- 三套文档分组区块：接口文档 / 项目文档 / Apollo 配置 -->
    <div v-for="section in sections" :key="section.key" class="doc-section">
      <div class="section-header">
        <div class="section-title">
          <el-icon><Folder /></el-icon>
          <span>{{ section.title }}</span>
          <el-tag v-if="sectionReady(section) && sectionFiles(section) > 0" size="small" type="info" effect="plain">
            {{ sectionFiles(section) }} 个文件
          </el-tag>
        </div>
        <!-- 收录的服务目录（可多个，如 Apollo 匹配 bitex-kyc-gateway 与 bitex-kyc-provider） -->
        <div class="section-groups" v-if="sectionReady(section) && existingGroups(section).length > 0">
          <el-tag
            v-for="group in existingGroups(section)"
            :key="group.path"
            size="small"
            class="group-tag"
            :title="group.path"
          >
            {{ group.name }}
          </el-tag>
        </div>
      </div>

      <!-- 根路径提示 -->
      <p class="section-root" v-if="section.data?.root">
        <el-icon><FolderOpened /></el-icon>
        <span>{{ section.data.root }}</span>
      </p>

      <!-- 空态：目录未收录或收录目录都不存在 -->
      <el-empty
        v-if="sectionReady(section) && existingGroups(section).length === 0"
        :description="section.emptyText"
        :image-size="80"
      />

      <!-- 目录树：默认展开顶层、子目录收起；点击目录行展开/收起 -->
      <div class="section-tree" v-else-if="sectionReady(section)">
        <div
          v-for="(node, idx) in flattenGroup(section)"
          :key="node.key + '#' + idx"
          class="tree-row"
          :class="{ 'is-dir': node.entry.isDir }"
          :style="{ paddingLeft: 8 + node.depth * 18 + 'px' }"
          @click="node.entry.isDir ? toggleDir(node) : null"
        >
          <el-icon
            v-if="node.entry.isDir"
            class="tree-caret"
            :class="{ 'is-expanded': !collapsed.has(node.key) }"
          >
            <CaretRight />
          </el-icon>
          <el-icon class="tree-icon">
            <FolderOpened v-if="node.entry.isDir && !collapsed.has(node.key)" />
            <Folder v-else-if="node.entry.isDir" />
            <Document v-else />
          </el-icon>
          <span class="tree-name" :title="node.entry.relPath">{{ node.entry.name }}</span>
          <!-- 2026-12-29 用户要求：项目文档列表展示创建时间与文件大小（目录只显示创建时间） -->
          <span class="tree-meta">
            <span class="tree-size" v-if="!node.entry.isDir">{{ formatFileSize(node.entry.size) || '0 B' }}</span>
            <span class="tree-time" v-if="formatCreateTime(node.entry)" title="创建时间">{{ formatCreateTime(node.entry) }}</span>
          </span>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
// 数据源：projectDocs.tree 一次返回三套（api / projectDoc / apollo），git.commits 由项目详情概览的
// ProjectCommitList 单独展示；本组件只消费文档树。目录变化时自动重读（带请求序号防竞态）。
import { ref, computed, watch } from 'vue'
import { CaretRight, Document, Folder, FolderOpened } from '@element-plus/icons-vue'
import { loadProjectDocsOverview } from '../../utils/projectDocs.js'
import { formatCreateTime, formatFileSize } from '../../utils/docMeta.js'

const props = defineProps({
  // 项目目录绝对路径
  directory: {
    type: String,
    default: ''
  }
})

const loading = ref(false)
const loadError = ref('')
const overview = ref(null)
const collapsed = ref(new Set()) // 收起状态的目录 key 集合（group.name + '/' + relPath）
let requestSeq = 0 // 请求序号：目录快速切换时旧响应直接丢弃

// 三套分组配置：标题 + 空态文案（文案同时是验证脚本的断言锚点，改动需同步 scripts/verify-project-docs-sfc.mjs）
const sections = computed(() => {
  const docs = overview.value?.docs
  return [
    { key: 'api', title: '接口文档', emptyText: '该项目暂未收录接口文档', data: docs?.api || null },
    { key: 'projectDoc', title: '项目文档', emptyText: '该项目暂未收录项目文档', data: docs?.projectDoc || null },
    { key: 'apollo', title: 'Apollo 配置', emptyText: '该项目暂未收录 Apollo 配置', data: docs?.apollo || null }
  ]
})

// docs 是否就绪（成功拿到三套数据）
function sectionReady(section) {
  return !!section.data && !loadError.value
}

// 一套文档的 groups（可能含 exists=false 的占位 group）
function groupsOf(section) {
  return Array.isArray(section.data?.groups) ? section.data.groups : []
}

// 实际存在的服务目录
function existingGroups(section) {
  return groupsOf(section).filter((g) => g.exists)
}

// 该套文档文件总数：各 group 的 fileCount 求和
function sectionFiles(section) {
  return groupsOf(section).reduce((sum, g) => sum + (Number.isFinite(g?.fileCount) ? g.fileCount : 0), 0)
}

// 扁平化一套文档的目录树（按收起状态裁剪子层），供缩进渲染
function flattenGroupEntries(entries, depth, prefix, out) {
  for (const entry of entries || []) {
    const key = prefix + '/' + entry.relPath
    out.push({ entry, depth, key })
    if (
      entry.isDir &&
      Array.isArray(entry.children) &&
      entry.children.length > 0 &&
      !collapsed.value.has(key)
    ) {
      flattenGroupEntries(entry.children, depth + 1, prefix, out)
    }
  }
}

function flattenGroup(section) {
  const out = []
  for (const group of existingGroups(section)) {
    flattenGroupEntries(group.entries, 0, group.name, out)
  }
  return out
}

// 初始化默认收起集合：顶层目录展开（能看到第一层内容），更深层目录收起
function collectDefaultCollapsed(entries, depth, prefix, set) {
  for (const entry of entries || []) {
    if (!entry.isDir) continue
    const key = prefix + '/' + entry.relPath
    if (depth >= 1 && Array.isArray(entry.children) && entry.children.length > 0) {
      set.add(key)
    }
    collectDefaultCollapsed(entry.children, depth + 1, prefix, set)
  }
}

function initCollapsed() {
  const set = new Set()
  const docs = overview.value?.docs
  for (const key of ['api', 'projectDoc', 'apollo']) {
    const groups = Array.isArray(docs?.[key]?.groups) ? docs[key].groups : []
    for (const group of groups) {
      if (group.exists) collectDefaultCollapsed(group.entries, 0, group.name, set)
    }
  }
  collapsed.value = set
}

// 展开/收起切换（Set 整体替换保证响应式）
function toggleDir(node) {
  const next = new Set(collapsed.value)
  if (next.has(node.key)) {
    next.delete(node.key)
  } else {
    next.add(node.key)
  }
  collapsed.value = next
}

// 读取三套文档目录树（loadProjectDocsOverview 内部单路失败降级不抛错）
async function loadOverview() {
  if (!props.directory) {
    overview.value = null
    loadError.value = ''
    return
  }
  const seq = ++requestSeq
  loading.value = true
  loadError.value = ''
  try {
    const res = await loadProjectDocsOverview(props.directory)
    if (seq !== requestSeq) return // 过期响应（目录已切换），直接丢弃
    overview.value = res
    if (res.error?.docs) loadError.value = res.error.docs
    initCollapsed()
  } catch (e) {
    if (seq !== requestSeq) return
    loadError.value = e?.message || String(e)
  } finally {
    if (seq === requestSeq) loading.value = false
  }
}

// 挂载与目录变化时自动读取
watch(
  () => props.directory,
  () => {
    loadOverview()
  },
  { immediate: true }
)
</script>

<style scoped>
.doc-trees {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.doc-load-error {
  margin-bottom: 4px;
}

.doc-section {
  border: 1px solid var(--am-border-soft);
  border-radius: 8px;
  padding: 14px 16px;
  background: var(--am-bg-card);
}

.section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}

.section-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 14px;
  font-weight: 600;
  color: var(--am-text);
}

.section-title .el-icon {
  color: var(--am-text-muted);
}

.section-groups {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.group-tag {
  max-width: 280px;
  overflow: hidden;
  text-overflow: ellipsis;
}

.section-root {
  display: flex;
  align-items: center;
  gap: 4px;
  margin: 8px 0 6px;
  font-size: 12px;
  color: var(--am-text-muted);
  word-break: break-all;
}

.section-tree {
  margin-top: 4px;
}

.tree-row {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 28px;
  padding-right: 8px;
  border-radius: 6px;
  font-size: 13px;
  color: var(--am-text-secondary);
  user-select: none;
}

.tree-row.is-dir {
  cursor: pointer;
  color: var(--am-text);
  font-weight: 500;
}

.tree-row.is-dir:hover {
  background: var(--am-bg-hover);
}

.tree-caret {
  color: var(--am-text-muted);
  transition: transform 0.15s;
  flex-shrink: 0;
}

.tree-caret.is-expanded {
  transform: rotate(90deg);
}

.tree-icon {
  color: var(--am-text-muted);
  flex-shrink: 0;
}

.tree-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-meta {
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

.tree-size {
  min-width: 52px;
  text-align: right;
  flex-shrink: 0;
}

.tree-time {
  white-space: nowrap;
  flex-shrink: 0;
}
</style>
