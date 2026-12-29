// 主题模块验证脚本：theme.js 行为桩测试（Node ESM + 假 root / 假 matchMedia）
// + main.js 入口接入断言 + theme.css 变量层断言（Task 1 Step 6 追加）
// 断言工具风格照抄 scripts/verify-briefing-sfc.mjs：PASS:/FAIL: 即时打印，失败退出码非零
// theme.js 依赖浏览器全局（window / document），此处用桩对象替代，不触碰真实 DOM
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

const rootDir = join(dirname(fileURLToPath(import.meta.url)), '..')
const themeJsPath = join(rootDir, 'src/utils/theme.js')

// 断言工具：PASS/FAIL 即时打印，失败置退出码
let failedCount = 0
const fail = (name) => { console.error(`FAIL: ${name}`); failedCount++ }
const pass = (name) => console.log(`PASS: ${name}`)
const assert = (cond, name) => { if (cond) pass(name); else fail(name) }

// ---------- 桩工具 ----------
// 假 root：只带 classList.toggle/contains 与 style 对象，模拟 document.documentElement
function makeFakeRoot() {
  const classes = new Set()
  const style = {}
  return {
    style,
    classList: {
      toggle(name, force) {
        const has = classes.has(name)
        const next = force === undefined ? !has : !!force
        if (next) classes.add(name); else classes.delete(name)
        return next
      },
      contains(name) { return classes.has(name) },
    },
  }
}

// 假 MediaQueryList：记录 change 监听，_dispatch 手动派发模拟系统切换明暗（回调收到 { matches }）
function makeFakeMql(initialMatches) {
  const listeners = []
  const mql = {
    matches: initialMatches,
    addEventListener(type, cb) { if (type === 'change') listeners.push(cb) },
    removeEventListener(type, cb) {
      const i = listeners.indexOf(cb)
      if (i >= 0) listeners.splice(i, 1)
    },
    _dispatch(matches) {
      mql.matches = matches
      for (const cb of [...listeners]) cb({ matches })
    },
  }
  return mql
}

// 安装假 window（theme.js 经 window.matchMedia 读系统模式）；返回命中过的 query 列表与还原函数
function installFakeWindow(mql) {
  const queries = []
  const originalWindow = globalThis.window
  globalThis.window = {
    matchMedia(query) { queries.push(query); return mql },
  }
  return {
    queries,
    uninstall() {
      if (originalWindow === undefined) delete globalThis.window
      else globalThis.window = originalWindow
    },
  }
}

// 安装假 document（isDarkNow 读 document.documentElement）
function installFakeDocument(fakeRoot) {
  const originalDocument = globalThis.document
  globalThis.document = { documentElement: fakeRoot }
  return () => {
    if (originalDocument === undefined) delete globalThis.document
    else globalThis.document = originalDocument
  }
}

// ---------- 1. 模块可导入 ----------
let theme = null
try {
  theme = await import(pathToFileURL(themeJsPath).href)
  pass('模块可导入: src/utils/theme.js')
} catch (e) {
  fail(`模块导入失败（src/utils/theme.js 不存在或语法错误）: ${e.message}`)
  console.log('\n1 项失败')
  process.exit(1)
}

// ---------- 2. DARK_QUERY 常量 ----------
assert(theme.DARK_QUERY === '(prefers-color-scheme: dark)', 'DARK_QUERY === "(prefers-color-scheme: dark)"')

// ---------- 3. applyTheme 行为 ----------
{
  const root = makeFakeRoot()
  theme.applyTheme(true, root)
  assert(root.classList.contains('dark') === true, 'applyTheme(true) → root.classList.contains("dark") 为真')
  assert(root.style.colorScheme === 'dark', 'applyTheme(true) → root.style.colorScheme === "dark"')

  theme.applyTheme(false, root)
  assert(root.classList.contains('dark') === false, 'applyTheme(false) → root.classList.contains("dark") 为假')
  assert(root.style.colorScheme === 'light', 'applyTheme(false) → root.style.colorScheme === "light"')

  theme.applyTheme(undefined, root)
  assert(root.classList.contains('dark') === false, 'applyTheme(undefined) 等同 applyTheme(false)')
  assert(root.style.colorScheme === 'light', 'applyTheme(undefined) → colorScheme === "light"')

  theme.applyTheme(1, root)
  assert(root.classList.contains('dark') === true, 'applyTheme(1) 布尔化为 true → dark')
  theme.applyTheme(0, root)
  assert(root.classList.contains('dark') === false, 'applyTheme(0) 布尔化为 false → light')
}

// ---------- 4. initTheme：立即应用 + 实时切换 + cleanup ----------
{
  const root = makeFakeRoot()
  const mql = makeFakeMql(true) // 系统当前为深色
  const fake = installFakeWindow(mql)
  const cleanup = theme.initTheme(root)
  assert(typeof cleanup === 'function', 'initTheme 返回清理函数')
  assert(fake.queries.includes('(prefers-color-scheme: dark)'), 'initTheme 用 DARK_QUERY 查询系统模式')
  assert(root.classList.contains('dark') === true, 'matchMedia.matches === true 时 initTheme 立即加 dark')

  mql._dispatch(false) // 系统切到浅色
  assert(root.classList.contains('dark') === false, '触发 change {matches:false} 后 dark 移除')
  assert(root.style.colorScheme === 'light', '切换浅色后 colorScheme === "light"')

  mql._dispatch(true)
  assert(root.classList.contains('dark') === true, '再触发 change {matches:true} 后 dark 恢复')

  cleanup() // 清理订阅
  theme.applyTheme(false, root) // 手动置浅色，用于验证监听已移除
  mql._dispatch(false)
  assert(root.classList.contains('dark') === false, 'cleanup 后再触发 change 不再改变主题（监听已移除）')

  cleanup() // cleanup 幂等
  assert(true, 'cleanup 可重复调用不抛错')
  fake.uninstall()
}

// ---------- 5. initTheme：系统当前为浅色 ----------
{
  const root = makeFakeRoot()
  const mql = makeFakeMql(false)
  const fake = installFakeWindow(mql)
  theme.initTheme(root)
  assert(root.classList.contains('dark') === false, 'matchMedia.matches === false 时 initTheme 按浅色初始化')
  assert(root.style.colorScheme === 'light', '浅色初始化后 colorScheme === "light"')
  fake.uninstall()
}

// ---------- 6. initTheme：无 matchMedia 宿主按白天处理不抛错 ----------
{
  const root = makeFakeRoot()
  const originalWindow = globalThis.window
  globalThis.window = {} // 无 matchMedia
  let cleanup = null
  let threw = false
  try {
    cleanup = theme.initTheme(root)
  } catch {
    threw = true
  }
  assert(threw === false, '无 window.matchMedia 时 initTheme 不抛错')
  assert(root.classList.contains('dark') === false, '无 matchMedia 时按白天处理（不加 dark）')
  assert(typeof cleanup === 'function' && (() => { cleanup(); cleanup(); return true })(), '无 matchMedia 时返回可重复调用的清理函数')
  if (originalWindow === undefined) delete globalThis.window
  else globalThis.window = originalWindow
}

// ---------- 7. onThemeChange：布尔回调 + cleanup 后不再回调 ----------
{
  const mql = makeFakeMql(false)
  const fake = installFakeWindow(mql)
  const received = []
  const cleanup = theme.onThemeChange((isDark) => received.push(isDark))
  assert(typeof cleanup === 'function', 'onThemeChange 返回清理函数')
  assert(received.length === 0, 'onThemeChange 注册时不立即回调')

  mql._dispatch(true)
  assert(received.length === 1 && received[0] === true, 'change {matches:true} → 回调收到布尔 true')

  mql._dispatch(false)
  assert(received.length === 2 && received[1] === false, 'change {matches:false} → 回调收到布尔 false')

  cleanup()
  mql._dispatch(true)
  assert(received.length === 2, 'cleanup 后再触发 change 不再回调')

  cleanup() // cleanup 幂等
  assert(true, 'onThemeChange 的 cleanup 可重复调用不抛错')
  fake.uninstall()
}

// ---------- 8. onThemeChange：无 matchMedia 宿主不抛错 ----------
{
  const originalWindow = globalThis.window
  globalThis.window = {}
  let threw = false
  let cleanup = null
  try {
    cleanup = theme.onThemeChange(() => {})
  } catch {
    threw = true
  }
  assert(threw === false, '无 window.matchMedia 时 onThemeChange 不抛错')
  assert(typeof cleanup === 'function' && (() => { cleanup(); return true })(), '无 matchMedia 时 onThemeChange 返回可调用清理函数')
  if (originalWindow === undefined) delete globalThis.window
  else globalThis.window = originalWindow
}

// ---------- 9. isDarkNow 与 root class 同步 ----------
{
  const root = makeFakeRoot()
  const restoreDoc = installFakeDocument(root)
  theme.applyTheme(true, root)
  assert(theme.isDarkNow() === true, 'applyTheme(true) 后 isDarkNow() === true')
  theme.applyTheme(false, root)
  assert(theme.isDarkNow() === false, 'applyTheme(false) 后 isDarkNow() === false')
  restoreDoc()
}

// ---------- 10. main.js 入口接入断言（文本层） ----------
const mainJsPath = join(rootDir, 'src/main.js')
let mainSrc = ''
try {
  mainSrc = readFileSync(mainJsPath, 'utf-8')
  pass('文件存在: src/main.js')
} catch {
  fail('文件不存在: src/main.js')
  console.log(`\n${failedCount} 项失败`)
  process.exit(1)
}

const idxBaseCss = mainSrc.indexOf('element-plus/dist/index.css')
const idxDarkCss = mainSrc.indexOf('element-plus/theme-chalk/dark/css-vars.css')
const idxAmCss = mainSrc.indexOf('./styles/theme.css')
const idxInitTheme = mainSrc.indexOf('initTheme()')
const idxMount = mainSrc.indexOf("app.mount('#app')")

assert(idxDarkCss >= 0, 'main.js 引入 element-plus/theme-chalk/dark/css-vars.css')
assert(idxBaseCss >= 0 && idxDarkCss > idxBaseCss, 'dark/css-vars.css 的 import 位于 element-plus/dist/index.css 之后')
assert(idxAmCss >= 0, 'main.js 引入 ./styles/theme.css')
assert(idxInitTheme >= 0, 'main.js 调用 initTheme()')
assert(idxMount >= 0 && idxInitTheme >= 0 && idxInitTheme < idxMount, 'initTheme() 位于 app.mount 之前')

// ---------- 11. theme.css 变量层断言（文本层） ----------
const themeCssPath = join(rootDir, 'src/styles/theme.css')
let themeCss = ''
try {
  themeCss = readFileSync(themeCssPath, 'utf-8')
  pass('文件存在: src/styles/theme.css')
} catch {
  fail('文件不存在: src/styles/theme.css')
  console.log(`\n${failedCount} 项失败`)
  process.exit(1)
}

const AM_VARS = [
  '--am-bg-page',
  '--am-bg-card',
  '--am-bg-elevated',
  '--am-bg-soft',
  '--am-bg-hover',
  '--am-border',
  '--am-border-soft',
  '--am-text',
  '--am-text-secondary',
  '--am-text-muted',
  '--am-shadow',
  '--am-mask',
]

// 截取选择器块内容：:root 与 html.dark 两块
const rootBlock = themeCss.match(/:root\s*\{([^}]*)\}/)?.[1] ?? ''
const darkBlock = themeCss.match(/html\.dark\s*\{([^}]*)\}/)?.[1] ?? ''
assert(rootBlock !== '', 'theme.css 存在 :root 变量块')
assert(darkBlock !== '', 'theme.css 存在 html.dark 变量块')

const missingInRoot = AM_VARS.filter((v) => !new RegExp(`${v}\\s*:`, 'm').test(rootBlock))
const missingInDark = AM_VARS.filter((v) => !new RegExp(`${v}\\s*:`, 'm').test(darkBlock))
assert(missingInRoot.length === 0, `:root 含全部 12 个 --am-* 变量${missingInRoot.length ? `（缺 ${missingInRoot.join('、')}）` : ''}`)
assert(missingInDark.length === 0, `html.dark 含全部 12 个 --am-* 变量${missingInDark.length ? `（缺 ${missingInDark.join('、')}）` : ''}`)

// 关键值断言：白天值与现状硬编码色一致（白天零变化），夜间值按 spec 表
const getVar = (block, name) => block.match(new RegExp(`${name.replace(/-/g, '\\-')}\\s*:\\s*([^;\\n]+)`))?.[1]?.trim() ?? ''
assert(getVar(rootBlock, '--am-bg-page') === '#f5f7fa', ':root --am-bg-page === #f5f7fa（白天值对齐现状）')
assert(getVar(rootBlock, '--am-bg-card') === '#fff', ':root --am-bg-card === #fff（白天值对齐现状）')
assert(getVar(darkBlock, '--am-bg-page') === '#0a0a0a', 'html.dark --am-bg-page === #0a0a0a（夜间值按 spec）')
assert(getVar(darkBlock, '--am-bg-card') === '#141414', 'html.dark --am-bg-card === #141414（夜间值按 spec）')
assert(getVar(rootBlock, '--am-text') === '#303133', ':root --am-text === #303133（白天值对齐现状）')
assert(getVar(darkBlock, '--am-text') === '#e5eaf3', 'html.dark --am-text === #e5eaf3（夜间值按 spec）')

// ---------- 12. 全局残留断言：src/ 下组件样式不再出现 prefers-color-scheme 媒体查询（Task 4 追加） ----------
// 主题切换统一由 html.dark 类驱动；src/style.css 为模板遗留死文件（未被任何入口引用），白名单排除；
// 扫描范围限定 .vue/.css 样式载体：theme.js 的 DARK_QUERY 是 matchMedia 查询字符串而非 CSS 媒体查询，
// .svg 图形资产内嵌样式与页面主题无关，均不误伤
const collectVueCss = (dir) => {
  const out = []
  for (const name of readdirSync(dir)) {
    const p = join(dir, name)
    if (statSync(p).isDirectory()) out.push(...collectVueCss(p))
    else if (/\.(vue|css)$/.test(name) && p !== join(rootDir, 'src', 'style.css')) out.push(p)
  }
  return out
}
const mediaQueryLeftovers = collectVueCss(join(rootDir, 'src')).filter((p) =>
  /@media[^{]*prefers-color-scheme/.test(readFileSync(p, 'utf-8'))
)
assert(
  mediaQueryLeftovers.length === 0,
  `src/ 下（除 src/style.css 白名单）不再出现 prefers-color-scheme 媒体查询${mediaQueryLeftovers.length ? `（残留：${mediaQueryLeftovers.map((p) => p.slice(rootDir.length + 1)).join('、')}）` : ''}`
)

// ---------- 13. 三态循环切换与持久化（v1.1 追加：顶栏主题切换按钮） ----------
// 安装假 localStorage：记录读写；返回还原函数
function installFakeLocalStorage(initial = {}) {
  const store = new Map(Object.entries(initial))
  const original = globalThis.localStorage
  globalThis.localStorage = {
    getItem(k) { return store.has(k) ? store.get(k) : null },
    setItem(k, v) { store.set(k, String(v)) },
    removeItem(k) { store.delete(k) },
  }
  return {
    store,
    uninstall() {
      if (original === undefined) delete globalThis.localStorage
      else globalThis.localStorage = original
    },
  }
}

assert(theme.MODE_STORAGE_KEY === 'amui.theme.mode.v1', 'MODE_STORAGE_KEY === "amui.theme.mode.v1"')
assert(
  JSON.stringify(theme.THEME_MODES) === JSON.stringify(['system', 'light', 'dark']),
  'THEME_MODES === ["system","light","dark"]（循环顺序：跟随系统→浅色→深色）'
)
assert(theme.resolveIsDark('dark', false) === true, 'resolveIsDark("dark", false) === true')
assert(theme.resolveIsDark('light', true) === false, 'resolveIsDark("light", true) === false')
assert(theme.resolveIsDark('system', true) === true, 'resolveIsDark("system", true) === true')
assert(theme.resolveIsDark('system', false) === false, 'resolveIsDark("system", false) === false')

{
  const root = makeFakeRoot()
  const mql = makeFakeMql(true) // 系统当前深色
  const fakeWin = installFakeWindow(mql)
  const restoreDoc = installFakeDocument(root)
  const fakeLs = installFakeLocalStorage() // 空存储 → 默认跟随系统

  const cleanup = theme.initTheme(root)
  assert(theme.getThemeMode() === 'system', '空存储默认模式为 system')
  assert(root.classList.contains('dark') === true, 'system 模式 + 系统深色 → 加 dark')

  const got = []
  const unsub = theme.onThemeChange((isDark) => got.push(isDark))

  assert(theme.cycleThemeMode(root) === 'light', 'cycle: system → light')
  assert(root.classList.contains('dark') === false, 'light 模式移除 dark')
  assert(fakeLs.store.get('amui.theme.mode.v1') === 'light', 'light 模式写入 localStorage')
  assert(got.length === 1 && got[0] === false, '手动切到浅色通知订阅者 isDark=false')

  // 手动模式下系统切换不改变主题，但系统最新值被记录
  mql._dispatch(false)
  mql._dispatch(true)
  assert(root.classList.contains('dark') === false, '手动 light 模式不随系统切到深色而变化')

  assert(theme.cycleThemeMode(root) === 'dark', 'cycle: light → dark')
  assert(root.classList.contains('dark') === true, 'dark 模式加上 dark')
  assert(fakeLs.store.get('amui.theme.mode.v1') === 'dark', 'dark 模式写入 localStorage')

  assert(theme.cycleThemeMode(root) === 'system', 'cycle: dark → system')
  assert(root.classList.contains('dark') === true, '切回 system 立即对齐系统最新值（深色）')
  assert(fakeLs.store.get('amui.theme.mode.v1') === 'system', 'system 模式写回 localStorage')

  assert(theme.setThemeMode('bogus') === 'system', '非法模式被忽略并返回当前模式')
  assert(theme.getThemeMode() === 'system', '非法模式不改变当前模式')

  unsub()
  cleanup()
  restoreDoc()
  fakeWin.uninstall()
  fakeLs.uninstall()
}

// 持久化读取：存储 dark 时 initTheme 直接进入 dark（不受系统浅色影响）；非法值回退 system
{
  const root = makeFakeRoot()
  const mql = makeFakeMql(false) // 系统浅色
  const fakeWin = installFakeWindow(mql)
  const restoreDoc = installFakeDocument(root)
  const fakeLs = installFakeLocalStorage({ [theme.MODE_STORAGE_KEY]: 'dark' })

  const cleanup = theme.initTheme(root)
  assert(theme.getThemeMode() === 'dark', 'initTheme 读取 localStorage 持久化模式 dark')
  assert(root.classList.contains('dark') === true, '持久化 dark 模式不受系统浅色影响 → dark')

  fakeLs.store.set(theme.MODE_STORAGE_KEY, 'rainbow')
  const cleanup2 = theme.initTheme(root)
  assert(theme.getThemeMode() === 'system', '存储值非法时回退 system')
  assert(root.classList.contains('dark') === false, '回退 system 后对齐系统浅色 → 移除 dark')

  cleanup()
  cleanup2()
  restoreDoc()
  fakeWin.uninstall()
  fakeLs.uninstall()
}

// 手动切换通知：无 matchMedia 宿主也能收到 setThemeMode 的通知
{
  const root = makeFakeRoot()
  const restoreDoc = installFakeDocument(root)
  const originalWindow = globalThis.window
  globalThis.window = {} // 无 matchMedia
  const fakeLs = installFakeLocalStorage()
  const got = []
  const unsub = theme.onThemeChange((isDark) => got.push(isDark))
  theme.setThemeMode('dark', root)
  assert(got.length === 1 && got[0] === true, '无 matchMedia 时 setThemeMode("dark") 仍通知订阅者 true')
  unsub()
  theme.setThemeMode('light', root)
  assert(got.length === 1, 'unsub 后手动切换不再通知')
  // 复位模块状态，避免影响后续脚本
  theme.setThemeMode('system', root)
  fakeLs.uninstall()
  if (originalWindow === undefined) delete globalThis.window
  else globalThis.window = originalWindow
  restoreDoc()
}

// ---------- 14. App.vue 顶栏主题切换按钮断言（v1.1 追加） ----------
const appVuePath = join(rootDir, 'src/App.vue')
let appVue = ''
try {
  appVue = readFileSync(appVuePath, 'utf-8')
  pass('文件存在: src/App.vue')
} catch {
  fail('文件不存在: src/App.vue')
}
assert(
  /import\s*\{[^}]*getThemeMode[^}]*cycleThemeMode[^}]*\}/.test(appVue) && appVue.includes("'./utils/theme.js'"),
  'App.vue 从 ./utils/theme.js 导入 getThemeMode 与 cycleThemeMode'
)
assert(/import\s*\{[^}]*Sunny[^}]*Moon[^}]*\}/.test(appVue) || /import\s*\{[^}]*Moon[^}]*Sunny[^}]*\}/.test(appVue), 'App.vue 导入 Sunny 与 Moon 图标')
const headerRightIdx = appVue.indexOf('class="header-right"')
const themeToggleIdx = appVue.indexOf('class="theme-toggle"')
const loadedTagIdx = appVue.indexOf('el-tag v-if="opencodeStore.loaded"')
assert(
  headerRightIdx >= 0 && themeToggleIdx > headerRightIdx && loadedTagIdx > themeToggleIdx,
  '切换按钮 .theme-toggle 位于顶栏右侧 .header-right 内、已加载标签之前'
)
assert(appVue.includes('@click="toggleTheme"'), '切换按钮绑定 @click="toggleTheme"')
assert(appVue.includes(':title="themeToggleTitle"') && appVue.includes(':aria-label="themeToggleTitle"'), '切换按钮带 title 与 aria-label 提示')
assert(appVue.includes('cycleThemeMode()'), 'toggleTheme 调用 cycleThemeMode()')
assert(
  appVue.includes('跟随系统') && appVue.includes('浅色') && appVue.includes('深色'),
  '三种模式文案齐全（跟随系统 / 浅色 / 深色）'
)
assert(
  /\.theme-toggle\s*\{[^}]*var\(--am-border\)[^}]*var\(--am-bg-card\)[^}]*var\(--am-text-secondary\)/.test(appVue),
  '.theme-toggle 样式使用 --am-border / --am-bg-card / --am-text-secondary 变量'
)

// ---------- 15. App.vue 顶栏全屏按钮断言（2026-12-25 追加） ----------
assert(/import\s*\{[^}]*FullScreen[^}]*\}/.test(appVue), 'App.vue 导入 FullScreen 图标')
const fullscreenBtnIdx = appVue.indexOf('class="theme-toggle fullscreen-toggle"')
assert(
  fullscreenBtnIdx > loadedTagIdx && appVue.includes('@click="toggleFullscreen"'),
  '全屏按钮位于顶栏右侧已加载标签之后并绑定 toggleFullscreen'
)
assert(
  appVue.includes('requestFullscreen') && appVue.includes('exitFullscreen')
    && appVue.includes("addEventListener('fullscreenchange'")
    && appVue.includes("removeEventListener('fullscreenchange'"),
  'toggleFullscreen 调 requestFullscreen / exitFullscreen 并监听 fullscreenchange 同步退出'
)
assert(
  appVue.includes("':class=\"{ \\'is-fullscreen\\': isFullscreen }\"'") ||
    appVue.includes(':class="{ \'is-fullscreen\': isFullscreen }"'),
  '根节点按 isFullscreen 切换 .is-fullscreen 类'
)
assert(
  /\.is-fullscreen \.app-sidebar,\s*\.is-fullscreen \.header-left,\s*\.is-fullscreen \.connection-bar\s*\{[\s\S]{0,80}display: none/.test(appVue),
  '全屏模式隐藏左侧菜单栏、页头菜单名称与连接状态条'
)

console.log(failedCount ? `\n${failedCount} 项失败` : '\ntheme.js 行为断言全部通过')
process.exit(failedCount ? 1 : 0)
