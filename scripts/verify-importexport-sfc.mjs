// Task 11 前端等价验证：compiler-sfc 全量编译 + 模板绑定自动对照 + node --check
// 用法：node scripts/verify-importexport-sfc.mjs（在仓库根目录跑）
import { readFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createRequire } from 'node:module'
// ESM 从脚本自身路径解析依赖，找不到仓库本地包；用 createRequire 锚到仓库 package.json
const repoRequire = createRequire('/Users/lizhengkai/Desktop/WorkStation/AgentManangeUI/package.json')
const { parse, compileScript, compileTemplate } = repoRequire('@vue/compiler-sfc')

const repo = '/Users/lizhengkai/Desktop/WorkStation/AgentManangeUI'
const vueFiles = [
  'src/components/ImportExport.vue',
]
const jsFiles = [
  'src/stores/opencode.js',
  'src/api/client.js',
  'src/utils/base64.js',
]

let failed = 0
const fail = (msg) => { failed++; console.log('FAIL ' + msg) }
const pass = (msg) => console.log('PASS ' + msg)

// 收集模板里用到的标识符：mustache 插值、指令值、动态参数（locals 返回模板局部变量集合）
function collectTemplateRefs(templateAst) {
  const refs = new Set()
  const locals = new Set()
  const KEYWORDS = new Set(['in', 'of', 'typeof', 'instanceof', 'new', 'true', 'false', 'null', 'undefined', '$'])
  // 表达式提取：先去字符串字面量（含模板串），再去属性访问 tail（a.b.c 只留 a），最后抓标识符
  const collectFromExp = (exp) => {
    let src = exp?.loc?.source || exp?.content || ''
    src = src.replace(/'[^']*'|"[^"]*"|`[^`]*`/g, '')
    src = src.replace(/\.[A-Za-z_$][\w$]*/g, '')
    for (const m of src.matchAll(/[A-Za-z_$][\w$]*/g)) {
      if (!KEYWORDS.has(m[0])) refs.add(m[0])
    }
  }
  const walk = (node) => {
    if (!node) return
    if (Array.isArray(node)) return node.forEach(walk)
    if (typeof node !== 'object') return
    if (node.type === 5) { // INTERPOLATION
      collectFromExp(node.content)
    } else if (node.type === 0 || node.type === 1 || node.type === 11) { // ROOT / ELEMENT / FOR
      for (const prop of node.props || []) {
        if (prop.type === 6 && /^[:@]/.test(prop.name)) collectFromExp(prop.value) // :foo="exp" / @foo="exp" 静态属性形态
        if (prop.type === 7) { // DIRECTIVE
          if (prop.name === 'for' && prop.exp) {
            const src2 = prop.exp.loc?.source || prop.exp.content || ''
            const left = src2.split(/\s+(?:in|of)\s+/)[0] || ''
            for (const m of left.matchAll(/[A-Za-z_$][\w$]*/g)) locals.add(m[0])
          }
          if (prop.name === 'slot' && prop.exp) {
            const src2 = prop.exp.loc?.source || prop.exp.content || ''
            for (const m of src2.matchAll(/[A-Za-z_$][\w$]*/g)) locals.add(m[0])
          }
          if (prop.exp) collectFromExp(prop.exp)
          if (prop.arg && prop.arg.isStatic === false) collectFromExp(prop.arg)
        }
      }
      if (node.type === 11) { // FOR：迭代变量是模板局部变量
        for (const aliasNode of [node.valueAlias, node.keyAlias, node.objectIndexAlias]) {
          const src2 = aliasNode?.loc?.source || aliasNode?.content || ''
          for (const m of src2.matchAll(/[A-Za-z_$][\w$]*/g)) locals.add(m[0])
        }
      }
      for (const child of node.children || []) walk(child)
      if (node.branches) node.branches.forEach(walk)
    }
  }
  walk(templateAst)
  return { refs, locals }
}

for (const rel of vueFiles) {
  const source = readFileSync(`${repo}/${rel}`, 'utf-8')
  const { descriptor, errors } = parse(source, { filename: rel })
  let fileErrors = [...errors]

  // 编译模板
  if (descriptor.template) {
    const tpl = compileTemplate({
      id: rel,
      filename: rel,
      source: descriptor.template.content,
      compilerOptions: { mode: 'module' }
    })
    fileErrors.push(...tpl.errors)
  }

  // 编译脚本（script setup 会做完整语法检查）并拿绑定元数据
  let bindings = {}
  if (descriptor.scriptSetup || descriptor.script) {
    try {
      const scriptResult = compileScript(descriptor, { id: rel })
      bindings = scriptResult.bindings ?? {}
    } catch (e) {
      fileErrors.push(e)
    }
  }

  // 模板绑定对照：模板引用的每个标识符要么是 setup 绑定，要么是模板局部变量，
  // 要么是全局（Date/URL/Math 等，白名单比对），否则记 FAIL（T8 Critical 教训）
  if (descriptor.template && Object.keys(bindings).length > 0) {
    const { refs, locals } = collectTemplateRefs(descriptor.template.ast)
    const globalAllow = new Set([
      'Date', 'Math', 'JSON', 'URL', 'Blob', 'window', 'document', 'console',
      'String', 'Number', 'Boolean', 'Array', 'Object', 'undefined', 'null', 'true', 'false',
      'parseInt', 'parseFloat', 'isNaN', 'Infinity', 'NaN'
    ])
    const missing = [...refs].filter(
      (name) => !bindings[name] && !locals.has(name) && !globalAllow.has(name)
    )
    if (missing.length > 0) fail(`${rel} 模板引用了未定义绑定: ${missing.join(', ')}`)
    else pass(`${rel} 编译零错误 + 绑定对照通过（${refs.size} 个模板标识符）`)
  } else if (fileErrors.length === 0) {
    pass(`${rel} 编译零错误`)
  }

  if (fileErrors.length > 0) {
    for (const e of fileErrors) fail(`${rel} 编译错误: ${e.message ?? e}`)
  }
}

// JS 文件语法检查（node --check 等价：new Function 解析会破坏 import，用 --check 逐文件）
for (const rel of jsFiles) {
  try {
    execFileSync(process.execPath, ['--check', `${repo}/${rel}`], { stdio: 'pipe' })
    pass(`${rel} node --check 通过`)
  } catch (e) {
    fail(`${rel} 语法错误: ${e.stderr?.toString() ?? e.message}`)
  }
}

console.log(failed ? `\n${failed} 项失败` : '\n全部通过：编译 + 绑定对照 + 语法检查')
process.exit(failed ? 1 : 0)
