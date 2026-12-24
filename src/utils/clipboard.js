// 复制文本到剪贴板：优先 clipboard API，不可用时降级临时 textarea + execCommand
// 返回是否复制成功；空串直接返回 false，不写剪贴板
export async function copyText(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  if (!text) return false
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(text)
      return true
    }
    if (typeof document === 'undefined') return false
    const ta = document.createElement('textarea')
    ta.value = text
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.top = '-1000px'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    try {
      ta.select()
      if (!document.execCommand('copy')) throw new Error('copy failed')
    } finally {
      document.body.removeChild(ta)
    }
    return true
  } catch {
    return false
  }
}
