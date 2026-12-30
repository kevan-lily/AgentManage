// 文档条目展示用的格式化工具（文件大小 / 创建时间），供项目文档树与工作台折叠栏共用

// 文件大小格式化：字节 → B / KB / MB；非法或负数返回空串
export function formatFileSize(bytes) {
  const n = Number(bytes)
  if (!Number.isFinite(n) || n < 0) return ''
  if (n < 1024) return n + ' B'
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB'
  return (n / 1024 / 1024).toFixed(1) + ' MB'
}

// 创建时间格式化（YYYY-MM-DD HH:mm）：ctime 取不到（<=0）时回退 mtime，都无效返回空串
export function formatCreateTime(entry) {
  const ctime = Number(entry?.ctime)
  const mtime = Number(entry?.mtime)
  const raw = ctime > 0 ? ctime : mtime
  if (!Number.isFinite(raw) || raw <= 0) return ''
  const d = new Date(raw)
  const pad = (v) => String(v).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
