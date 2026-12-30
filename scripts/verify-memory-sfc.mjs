// memory 组件编译验证：@vue/compiler-sfc 逐个编译，模板与脚本零错误即通过
// 另含 DailyNotes 懒加载契约断言：正文分页拉取，不再首屏并行读全部
import { readFileSync, readdirSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const dir = join(dirname(fileURLToPath(import.meta.url)), '../src/components/memory')
const files = readdirSync(dir).filter(f => f.endsWith('.vue'))

// 本任务清单（2 个组件）
const taskFiles = ['MemoryEditor.vue', 'MemorySearch.vue']

let failed = 0

for (const file of files) {
  const source = readFileSync(join(dir, file), 'utf-8')
  const { descriptor, errors } = parse(source, { filename: file })
  let fileErrors = [...errors]

  // 编译模板
  if (descriptor.template) {
    const tpl = compileTemplate({
      id: file,
      filename: file,
      source: descriptor.template.content,
      compilerOptions: { mode: 'module' }
    })
    fileErrors.push(...tpl.errors)
  }

  // 编译脚本（script setup 会做完整的语法与引用检查）
  if (descriptor.scriptSetup || descriptor.script) {
    try {
      compileScript(descriptor, { id: file })
    } catch (e) {
      fileErrors.push(e)
    }
  }

  // DailyNotes 懒加载契约断言：只对 DailyNotes.vue 生效
  if (file === 'DailyNotes.vue' && fileErrors.length === 0) {
    // 提取 loadAll 函数体，验证首屏不再全量并行读正文
    const loadAllBody = source.match(/async function loadAll\([^)]*\) \{[\s\S]*?\n\}/)?.[0] ?? ''
    const contract = [
      ['PAGE_SIZE 常量存在且为 14', /const PAGE_SIZE = 14/.test(source)],
      ['loadAll 存在且内部调用 loadMore（首屏只拉清单+第一页）', loadAllBody.includes('loadMore')],
      ['loadAll 不再并行读全部正文', loadAllBody.length > 0 && !loadAllBody.includes('readNote')],
      ['加载更多按钮存在', source.includes('加载更多')],
      ['按需加载入口 ensureNoteLoaded 存在', source.includes('function ensureNoteLoaded')],
      ['getTagType 兜底为 primary，禁止空串触发 el-tag 校验警告', /function getTagType[\s\S]*?return typeMap\[tag\] \|\| 'primary'/.test(source)],
    ]
    for (const [name, ok] of contract) {
      if (!ok) {
        failed++
        console.error(`FAIL: ${file} 契约断言「${name}」不满足`)
      } else {
        console.log(`PASS: ${file} 契约「${name}」`)
      }
    }
  }

  if (fileErrors.length > 0) {
    failed++
    console.error(`FAIL: ${file}`)
    for (const e of fileErrors) console.error('  ', e.message ?? e)
  } else {
    const inTask = taskFiles.includes(file) ? '（本任务清单）' : '（非本任务，仅回归）'
    console.log(`PASS: ${file} ${inTask}`)
  }
}

if (failed > 0) {
  console.error(`\n${failed} 项校验失败`)
  process.exit(1)
}
console.log(`\n全部 ${files.length} 个 memory 组件编译与契约校验通过`)
