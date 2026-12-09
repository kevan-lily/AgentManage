// dashboard 组件编译验证：@vue/compiler-sfc 逐个编译，模板与脚本零错误即通过
import { readFileSync, readdirSync } from 'node:fs'
import { parse, compileScript, compileTemplate } from '@vue/compiler-sfc'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const dir = join(dirname(fileURLToPath(import.meta.url)), '../src/components/dashboard')
const files = readdirSync(dir).filter(f => f.endsWith('.vue'))

// 本任务清单（12 个组件：T14 思维片段改造 + 既有 dashboard 组件）
const taskFiles = [
  'TokenStats.vue', 'TokenChart.vue', 'StatsCards.vue', 'SystemStatus.vue',
  'AlertsPanel.vue', 'Dashboard.vue', 'WelcomeSection.vue',
  'InsightStream.vue', 'ProblemSessions.vue',
  'ProjectStats.vue', 'TaskTimeline.vue', 'DocumentTree.vue'
]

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

console.log(failed ? `\n${failed} 个组件编译失败` : `\n全部 ${files.length} 个组件编译零错误`)
process.exit(failed ? 1 : 0)
