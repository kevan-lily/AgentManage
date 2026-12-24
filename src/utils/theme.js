// 主题驱动模块：跟随系统明暗实时切换（方案 A：html.dark 类 + matchMedia 监听，无手动开关与存储）
// 契约见 docs/superpowers/specs/2026-12-23-system-dark-theme-design.md：
//   导出 DARK_QUERY / applyTheme(isDark, root?) / initTheme(root?)→cleanup / isDarkNow()→boolean / onThemeChange(cb)→cleanup
// 状态只存内存与 html 的 class，不读写 localStorage

// 系统明暗媒体查询串：initTheme 与 onThemeChange 共用同一查询
export const DARK_QUERY = '(prefers-color-scheme: dark)'

// 应用主题：isDark 强制布尔化（undefined 等同 false），切换 root 的 dark 类与 colorScheme
export function applyTheme(isDark, root = document.documentElement) {
  const dark = !!isDark
  root.classList.toggle('dark', dark)
  // colorScheme 让浏览器原生控件（滚动条、input 等）跟随明暗
  root.style.colorScheme = dark ? 'dark' : 'light'
}

// 初始化主题：读系统当前模式并立即应用，注册实时监听；返回幂等清理函数
// 无 window.matchMedia 或监听 API 的宿主环境按白天处理，不抛错
export function initTheme(root = document.documentElement) {
  // 先按白天兜底，保证任何环境下 root 状态确定
  applyTheme(false, root)
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const mql = window.matchMedia(DARK_QUERY)
  // 立即对齐系统当前模式
  applyTheme(mql.matches, root)
  if (typeof mql.addEventListener !== 'function') {
    return () => {}
  }
  const handler = (e) => applyTheme(e.matches, root)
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

// 订阅主题实时变更：系统切换明暗时以布尔值回调 isDark；注册时不回调，只回调后续变化
// 返回幂等清理函数；无 matchMedia 或监听 API 的宿主返回空清理函数
export function onThemeChange(callback) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return () => {}
  }
  const mql = window.matchMedia(DARK_QUERY)
  if (typeof mql.addEventListener !== 'function') {
    return () => {}
  }
  const handler = (e) => callback(!!e.matches)
  mql.addEventListener('change', handler)
  let disposed = false
  return () => {
    if (disposed) return
    disposed = true
    mql.removeEventListener('change', handler)
  }
}
