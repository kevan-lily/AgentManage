// 模型/Provider 五组件编译验证：@vue/compiler-sfc 逐个编译，模板与脚本零错误即通过
// 运行方式：node scripts/verify-model-sfc.mjs（纯 Node，可任意 cwd）
import { readFileSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const dir = join(dirname(fileURLToPath(import.meta.url)), '../src/components/config')

// 本任务清单（5 个组件，语义重写）
const taskFiles = [
  'ModelEditor.vue',
  'ProviderManager.vue',
  'ModelCard.vue',
  'ModelEditDialog.vue',
  'QuickModelSwitch.vue'
]

let failed = 0

for (const file of taskFiles) {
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

  // 编译脚本（script setup 会做完整的语法检查）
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
    console.log(`PASS: ${file}`)
  }
}

console.log(failed ? `\n${failed} 个组件编译失败` : `\n全部 ${taskFiles.length} 个组件编译零错误`)
process.exit(failed ? 1 : 0)
