// 主题驱动模块：三态循环（跟随系统 / 浅色 / 深色），html.dark 类 + matchMedia 实时监听
// 契约见 docs/superpowers/specs/2026-12-23-system-dark-theme-design.md（v1.1）：
//   导出 DARK_QUERY / MODE_STORAGE_KEY / THEME_MODES / applyTheme / initTheme / isDarkNow / onThemeChange
//       / getThemeMode / setThemeMode / cycleThemeMode / resolveIsDark

// 系统明暗媒体查询串：initTheme 与 onThemeChange 共用同一查询
export const DARK_QUERY = '(prefers-color-scheme: dark)'
// 主题模式存储键：值为 system / light / dark
export const MODE_STORAGE_KEY = 'amui.theme.mode.v1'
// 三态循环顺序：跟随系统 → 浅色 → 深色 → 跟随系统
export const THEME_MODES = ['system', 'light', 'dark']

// 模块级状态：当前模式、系统当前明暗、最近一次 initTheme 挂载的根节点
let currentMode = 'system'
let systemPrefersDark = false
let activeRoot = null

// 读取存储的模式：存储不可用或值非法时回退跟随系统
function readStoredMode() {
  try {
    if (typeof localStorage === 'undefined') return 'system'
    const raw = localStorage.getItem(MODE_STORAGE_KEY)
    return THEME_MODES.includes(raw) ? raw : 'system'
  } catch {
    return 'system'
  }
}

// 写入存储的模式：存储不可用时静默，仅内存生效
function writeStoredMode(mode) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(MODE_STORAGE_KEY, mode)
  } catch {
    // 隐私模式等存储异常时忽略，不阻断切换
  }
}

// 给定模式与系统明暗，解析最终是否夜间
export function resolveIsDark(mode, prefersDark) {
  if (mode === 'dark') return true
  if (mode === 'light') return false
  return !!prefersDark
}

// 应用主题：isDark 强制布尔化（undefined 等同 false），切换 root 的 dark 类与 colorScheme
export function applyTheme(isDark, root = document.documentElement) {
  const dark = !!isDark
  root.classList.toggle('dark', dark)
  // colorScheme 让浏览器原生控件（滚动条、input 等）跟随明暗
  root.style.colorScheme = dark ? 'dark' : 'light'
}

// 当前主题模式（system / light / dark）
export function getThemeMode() {
  return currentMode
}

// 手动切换订阅者集合：onThemeChange 注册的回调都会加入，供 setThemeMode 通知
const manualListeners = new Set()

// 通知手动订阅者主题实际明暗变化
function notifyManualListeners(isDark) {
  for (const cb of [...manualListeners]) {
    try { cb(!!isDark) } catch { /* 单个回调异常不影响其他订阅者 */ }
  }
}

// 设置主题模式：非法值忽略并返回当前模式；合法值写存储并立即应用主题
export function setThemeMode(mode, root = activeRoot || (typeof document !== 'undefined' ? document.documentElement : null)) {
  if (!THEME_MODES.includes(mode)) return currentMode
  currentMode = mode
  writeStoredMode(mode)
  if (root) {
    const beforeDark = typeof root.classList?.contains === 'function' ? root.classList.contains('dark') : false
    applyTheme(resolveIsDark(mode, systemPrefersDark), root)
    // 手动切换造成实际明暗变化时，通知手动订阅者（mermaid 等重渲染）
    const afterDark = root.classList.contains('dark')
    if (beforeDark !== afterDark) notifyManualListeners(afterDark)
  }
  return currentMode
}

// 三态循环切换：跟随系统 → 浅色 → 深色 → 跟随系统
export function cycleThemeMode(root) {
  const idx = THEME_MODES.indexOf(currentMode)
  const next = THEME_MODES[(idx + 1) % THEME_MODES.length]
  return setThemeMode(next, root)
}

// 初始化主题：读存储模式 + 系统当前明暗并立即应用，注册实时监听；返回幂等清理函数
// 无 window.matchMedia 或监听 API 的宿主环境按当前模式（system 视作白天）处理，不抛错
export function initTheme(root = document.documentElement) {
  activeRoot = root
  currentMode = readStoredMode()
  systemPrefersDark = false
  // 先按当前模式（无系统信息时 system 视作白天）兜底，保证任何环境下 root 状态确定
  applyTheme(resolveIsDark(currentMode, false), root)
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const mql = window.matchMedia(DARK_QUERY)
  systemPrefersDark = !!mql.matches
  // 立即对齐当前模式与系统当前值
  applyTheme(resolveIsDark(currentMode, systemPrefersDark), root)
  if (typeof mql.addEventListener !== 'function') {
    return () => {}
  }
  const handler = (e) => {
    systemPrefersDark = !!e.matches
    // 仅跟随系统模式随系统变化；手动模式保持覆盖，但记录系统最新值供切回系统时使用
    if (currentMode === 'system') applyTheme(systemPrefersDark, root)
  }
  mql.addEventListener('change', handler)
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    mql.removeEventListener('change', handler)
  }
}

// 当前是否夜间：读 html 的 dark 类，供 mermaid 等无法读 CSS 变量的场景判断
export function isDarkNow() {
  if (typeof document === 'undefined') return false
  return document.documentElement.classList.contains('dark')
}

// 订阅主题变化：系统明暗变化与手动切换（setThemeMode/cycleThemeMode 造成实际变化）都会回调 isDark
// 注册时不回调，只回调后续变化；返回幂等清理函数；无 matchMedia 时仍可收到手动切换通知
export function onThemeChange(callback) {
  manualListeners.add(callback)
  let disposed = false
  let mql = null
  let mqlHandler = null
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    mql = window.matchMedia(DARK_QUERY)
    if (typeof mql.addEventListener === 'function') {
      mqlHandler = (e) => callback(!!e.matches)
      mql.addEventListener('change', mqlHandler)
    }
  }
  return () => {
    if (disposed) return
    disposed = true
    manualListeners.delete(callback)
    if (mql && mqlHandler) mql.removeEventListener('change', mqlHandler)
  }
}
