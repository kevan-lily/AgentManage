// 工作台项目文档折叠栏 SFC 契约校验（Node 直跑，@vue/compiler-sfc；无服务依赖）
// 运行方式：node scripts/verify-workbench-project-docs-sfc.mjs
// 覆盖：ProjectDocsBar.vue 存在且编译零错误；SessionGraphPage 在 embedded 且 rootDirectory 时挂载；
//       方案 2 全宽文件管理器：收起条计数、展开面板分段切换/面包屑/左右分栏、左树大小与创建时间、右栏即时预览；
//       三套读取链路接线（readDoc / openDoc / file.read）；md 格式化渲染（renderMarkdown）与三套 VSCode 打开；预览放大弹窗；30 秒缓存 + 刷新强制重读 + 竞态守卫；只保留放大弹窗一个 el-dialog
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

let passCount = 0
let failCount = 0
const assert = (cond, name) => {
  if (cond) {
    passCount += 1
    console.log(`PASS: ${name}`)
  } else {
    failCount += 1
    console.error(`FAIL: ${name}`)
    process.exitCode = 1
  }
}

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

// 读取并编译单个 SFC：返回 { src, tpl, script, errors }（errors 收集 parse 缺失 / 编译异常 / 模板错误）
function inspectSfc(relPath) {
  let src = ''
  try {
    src = readFileSync(join(root, relPath), 'utf-8')
  } catch {
    return { src: '', tpl: '', script: '', errors: ['文件不存在'], exists: false }
  }
  const errors = []
  let tpl = ''
  let script = ''
  try {
    const { descriptor, errors: parseErrors } = parse(src, { filename: relPath })
    for (const e of parseErrors || []) errors.push(e)
    try {
      const s = compileScript(descriptor, { id: relPath })
      script = s.content || ''
    } catch (e) {
      errors.push(e)
    }
    if (descriptor.template) {
      tpl = descriptor.template.content || ''
      try {
        const t = compileTemplate({
          id: relPath,
          filename: relPath,
          source: descriptor.template.content
        })
        for (const e of t.errors || []) errors.push(e)
      } catch (e) {
        errors.push(e)
      }
    }
  } catch (e) {
    errors.push(e)
  }
  return { src, tpl, script, errors, exists: true }
}

// ===== 1. ProjectDocsBar.vue：存在且编译零错误 =====

const bar = inspectSfc('src/components/session/ProjectDocsBar.vue')
assert(
  bar.exists && bar.errors.length === 0,
  'ProjectDocsBar.vue 存在且 parse + compileScript + compileTemplate 零错误'
)

// ===== 2. SessionGraphPage.vue：embedded 且 rootDirectory 时挂载 =====

const page = inspectSfc('src/components/session/SessionGraphPage.vue')
assert(page.exists && page.errors.length === 0, 'SessionGraphPage.vue 编译零错误（新挂载后仍零错误）')
assert(
  page.tpl.includes('<ProjectDocsBar v-if="props.embedded && rootDirectory" class="sg-docs-bar" :directory="rootDirectory" />'),
  'SessionGraphPage 在 embedded 且 rootDirectory 时挂载 ProjectDocsBar'
)
assert(
  page.script.includes("import ProjectDocsBar from './ProjectDocsBar.vue'"),
  'SessionGraphPage 引入 ProjectDocsBar'
)
const tlMetaStart = page.tpl.indexOf('<template #timeline-meta>')
const tlMetaEnd = page.tpl.indexOf('</template>', tlMetaStart)
const docsBarIdx = page.tpl.indexOf('<ProjectDocsBar')
assert(
  tlMetaStart > -1 &&
    tlMetaEnd > tlMetaStart &&
    docsBarIdx > tlMetaStart &&
    docsBarIdx < tlMetaEnd &&
    page.tpl.indexOf('class="sg-task-brief-panel"') > -1 &&
    docsBarIdx > page.tpl.indexOf('class="sg-task-brief-panel"') &&
    docsBarIdx < page.tpl.indexOf('</SessionGraphCanvas>'),
  'ProjectDocsBar 位于 #timeline-meta 插槽内、任务说明面板之后（任务说明下方）'
)
assert(
  page.src.includes('.sg-docs-bar {') && /\.sg-docs-bar\s*\{[^}]*margin:\s*0 14px 12px/.test(page.src),
  'ProjectDocsBar 在时间线卡片内左右留白与任务说明对齐（.sg-docs-bar 样式）'
)

// ===== 3. 收起条与展开面板结构与文案（方案 2 全宽文件管理器） =====

for (const text of ['文档', '收起', '刷新', '内容过长已截断', '文档读取失败：']) {
  assert(bar.tpl.includes(text), `ProjectDocsBar 模板含「${text}」文案`)
}
// 三套文档标签由脚本 SECTION_DEFS 提供（模板遍历 sections 渲染），断言查整个 SFC 源码
for (const text of ['接口文档', 'Apollo 配置', '项目文档']) {
  assert(bar.src.includes(text), `ProjectDocsBar 含「${text}」文档套标签`)
}
assert(bar.tpl.includes('在左侧选择文件查看内容'), 'ProjectDocsBar 右栏含未选文件占位文案')
assert(
  (bar.tpl.match(/<el-dialog/g) || []).length === 1,
  'ProjectDocsBar 只保留放大弹窗一个 el-dialog'
)
assert(bar.tpl.includes('class="docs-zoom-dialog"'), '放大弹窗类名 docs-zoom-dialog')
assert(!bar.tpl.includes('返回列表'), 'ProjectDocsBar 已移除弹窗预览的「返回列表」')
assert(bar.tpl.includes('VSCode 打开'), 'ProjectDocsBar 含「VSCode 打开」按钮')
{
  const tbStart = bar.tpl.indexOf('class="docs-toolbar-right"')
  const tbHtml = tbStart >= 0 ? bar.tpl.slice(tbStart, bar.tpl.indexOf('</div>', tbStart)) : ''
  assert(!tbHtml.includes('VSCode 打开'), '工具栏右侧只保留「收起」，不再重复放 VSCode 打开（入口在预览区头部）')
}
assert(bar.tpl.includes('放大') && bar.tpl.includes('FullScreen'), '预览头部含「放大」按钮（FullScreen 图标）')
assert(/const zoomVisible = ref\(false\)/.test(bar.script), '放大弹窗显隐状态 zoomVisible 默认关闭')
assert(bar.tpl.includes('v-model="zoomVisible"') && bar.tpl.includes('append-to-body'), '放大弹窗由 zoomVisible 控制并挂到 body')
assert(bar.tpl.includes('docs-zoom-body') && bar.src.includes('.docs-zoom-body'), '放大弹窗正文区独立滚动')
{
  const headStart = bar.tpl.indexOf('class="docs-preview-head"')
  const headHtml = headStart >= 0 ? bar.tpl.slice(headStart, bar.tpl.indexOf('</div>', headStart)) : ''
  assert(
    headHtml.includes('放大') && headHtml.indexOf('放大') < headHtml.indexOf('VSCode 打开'),
    '「放大」按钮位于「VSCode 打开」之前'
  )
}
assert(bar.tpl.includes('该项目暂未收录'), 'ProjectDocsBar 左树含空态文案「该项目暂未收录…」')
assert(bar.tpl.includes('docs-tab') && bar.tpl.includes('docs-breadcrumb'), '工具栏含分段切换与面包屑')
assert(bar.tpl.includes('is-selected') && bar.tpl.includes('selectedKey'), '选中文件行高亮')
assert(bar.tpl.includes('@keydown.esc') && bar.tpl.includes('expanded = false'), 'Esc 与收起按钮可收起面板')

// ===== 4. 数据读取与缓存 / 竞态 =====

assert(
  /const CACHE_TTL = 30 \* 1000/.test(bar.script),
  'ProjectDocsBar 内存缓存 TTL 30 秒（CACHE_TTL = 30 * 1000）'
)
assert(
  bar.script.includes('const cacheMap = new Map()') && bar.script.includes('cacheMap.get(props.directory)'),
  'ProjectDocsBar 按 directory 内存缓存读取结果'
)
assert(
  bar.script.includes('loadTree({ force: true })'),
  'ProjectDocsBar 刷新按钮清缓存强制重读（force）'
)
assert(
  bar.script.includes('rpc.projectDocsTree(props.directory)'),
  'ProjectDocsBar 按 directory 调 projectDocsTree'
)
assert(bar.script.includes('requestSeq'), 'ProjectDocsBar 请求序号守卫（requestSeq）')
assert(bar.script.includes('previewSeq'), 'ProjectDocsBar 预览请求序号守卫（previewSeq）')
assert(bar.script.includes('fileCount'), 'ProjectDocsBar 计数口径用 group.fileCount')
assert(
  bar.script.includes('destroyed') && bar.script.includes('onBeforeUnmount'),
  'ProjectDocsBar 卸载守卫（onBeforeUnmount 置 destroyed，不再赋值）'
)

// ===== 5. 三套读取链路接线 =====

assert(bar.script.includes('store.readDoc(rootId, path)'), 'ProjectDocsBar 接口/Apollo 预览走 store.readDoc(rootId, path)')
assert(
  bar.script.includes('store.openDoc(rootId, previewPath.value)'),
  'ProjectDocsBar VSCode 打开走 store.openDoc(rootId, previewPath.value)'
)
assert(
  bar.script.includes("ElMessage.warning(res?.message || 'VSCode 打开失败')"),
  'ProjectDocsBar openDoc ok=false 时 ElMessage.warning 展示 message'
)
assert(
  bar.script.includes('getOpencodeClient') && bar.script.includes('.file.read({ path: absolutePath })'),
  'ProjectDocsBar 项目文档预览走 file API（getOpencodeClient().file.read）'
)
assert(
  bar.script.includes("id: 'api'") && bar.script.includes("id: 'apollo'") && bar.script.includes("id: 'projectDoc'"),
  '三套文档 sections 定义齐全'
)
assert(
  (bar.script.match(/canVscode:\s*true/g) || []).length === 3,
  '三套文档均支持 VSCode 打开（canVscode: true × 3）'
)
assert(
  bar.script.includes("id: 'projectDoc', label: '项目文档', rootId: 'project'"),
  '项目文档 VSCode 打开走 docs.open 的 project 根'
)
assert(bar.script.includes("from '../../utils/sessionMarkdown.js'"), '复用既有 renderMarkdown 渲染 Markdown')
assert(bar.script.includes('renderMarkdown(previewContent.value)'), 'Markdown 内容经 renderMarkdown 转 HTML')
assert(/const isMarkdown = computed\(/.test(bar.script), 'isMarkdown 计算属性按 .md 后缀判定')
assert(bar.tpl.includes('v-html="previewHtml"'), '预览区用 v-html 渲染 Markdown HTML')
assert(bar.tpl.includes('<pre v-else>{{ previewContent }}</pre>'), '非 Markdown 文件仍按原始文本 pre 展示')
assert(bar.src.includes('.docs-markdown :deep(h1)'), 'Markdown 排版样式存在于组件样式')

// ===== 6. 交互形态与样式 =====

assert(/const expanded = ref\(false\)/.test(bar.script), 'ProjectDocsBar 默认收起（expanded 初始 false）')
assert(
  bar.script.includes('activeSection') &&
    (bar.script.includes("activeSection = ref('')") || bar.script.includes("activeSection = ref('projectDoc')")),
  'activeSection 状态存在'
)
assert(
  /function ensureActiveSection\(\) \{[\s\S]*?activeSection\.value = 'api'/.test(bar.script),
  '默认套为接口文档（ensureActiveSection 置 api）'
)
assert(
  /function toggleExpanded\(\) \{[\s\S]*?switchSection\('api'\)/.test(bar.script),
  '摘要条展开时默认显示接口文档（toggleExpanded）'
)
assert(bar.tpl.includes('@click="toggleExpanded"'), '点击摘要条直接展开/收起（toggleExpanded）')
assert(bar.tpl.includes('@click.stop="openSection(sec.id)"'), '计数 chip 点击阻止冒泡并定位对应套')
assert((bar.tpl.match(/@click\.stop="reload"/g) || []).length === 2, '刷新与重试按钮阻止冒泡，不触发摘要条收起')
assert(!bar.tpl.includes('展开文件管理器'), '已移除「展开文件管理器」按钮')
assert(/\.docs-summary\s*\{[^}]*cursor:\s*pointer/.test(bar.src), '摘要条样式可点（cursor pointer）')
assert(bar.script.includes('PREVIEW_MAX_BYTES = 256 * 1024'), 'ProjectDocsBar 预览截断阈值 256KB')
assert(
  bar.tpl.includes('class="pd-tree-size"') && bar.tpl.includes('formatFileSize(node.entry.size)'),
  'ProjectDocsBar 左树文件行展示文件大小'
)
assert(
  bar.tpl.includes('class="pd-tree-time"') && bar.tpl.includes('formatCreateTime(node.entry)'),
  'ProjectDocsBar 左树行展示创建时间'
)
assert(bar.script.includes("from '../../utils/docMeta.js'"), 'ProjectDocsBar 复用 docMeta 格式化工具')
assert(bar.src.includes('@container (max-width: 860px)'), '容器宽度 <860px 改上下布局')
assert(/\.docs-body\s*\{[^}]*height:\s*300px/.test(bar.src), '展开面板主体高 300px（工具栏 40px，总高 340px）')
assert(/\.docs-toolbar\s*\{[^}]*height:\s*40px/.test(bar.src), '工具栏高 40px')
assert(bar.src.includes('container-type: inline-size'), '根容器声明 container-type')
assert(bar.src.includes('white-space: pre-wrap'), '预览区保留换行（pre-wrap）')
assert(
  !/\.project-docs-bar\s*\{[^}]*margin-top/.test(bar.src),
  '组件根元素不再自带 margin-top（间距由父级 .sg-docs-bar 提供）'
)

// ===== 预览复制按钮（2026-12-31）=====
assert(bar.script.includes("from '../../utils/clipboard.js'"), 'ProjectDocsBar 引入 clipboard 工具')
assert(bar.script.includes('copyText'), 'ProjectDocsBar 复用 copyText')
assert(/function copyPreview\(\)/.test(bar.script), '含 copyPreview 函数')
assert(/const canCopy = computed\(/.test(bar.script), '含 canCopy 计算属性')
assert((bar.tpl.match(/@click="copyPreview"/g) || []).length === 2, '即时预览头部与放大弹窗各一处复制按钮')
assert(bar.tpl.includes('title="复制文档内容"'), '复制按钮带 title 提示')
assert(bar.tpl.includes(':disabled="!canCopy"'), '复制按钮在无内容/读取失败时禁用')
assert(bar.script.includes('已复制文档内容'), '复制成功提示文案')
assert(bar.script.includes('内容过长，已复制前 256KB'), '截断场景提示文案')
assert(bar.script.includes('复制失败，请手动选中内容复制'), '复制失败提示文案')
assert(
  bar.script.includes('previewContent.value ||') && bar.script.includes('.trim()') &&
    bar.script.includes("'> 读取失败：'") &&
    bar.script.includes("'> 文件不存在'"),
  'canCopy 排除空白与读取失败/文件不存在提示文本'
)
assert(bar.src.includes('.docs-copy-btn'), '复制按钮样式类 docs-copy-btn')

// ===== 汇总 =====

console.log(`\n共 ${passCount + failCount} 项断言：PASS ${passCount}，FAIL ${failCount}`)
if (failCount > 0) process.exit(1)
