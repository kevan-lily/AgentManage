// memory 组件编译验证：@vue/compiler-sfc 逐个编译，模板与脚本零错误即通过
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
  console.error(`\n${failed} 个组件编译失败`)
  process.exit(1)
}
console.log(`\n全部 ${files.length} 个 memory 组件编译通过`)
