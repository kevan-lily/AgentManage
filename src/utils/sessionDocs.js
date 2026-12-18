// 会话文档清单提取（纯函数，供会话抽屉顶部文档栏使用）
// 数据源优先级：
//   1. 助手消息的 snapshot.files（OpenCode 返回的本次消息修改文件清单）——数组存在即采用，
//      空数组也表示本次没有修改，不再回退工具提取；
//   2. snapshot.files 缺失时，从写类工具调用（write/edit/patch/create/modify/replace）兜底提取，
//      路径取自工具 state.input 的 filePath / file_path / path 字段。
// 只保留 .md 结尾文件（大小写不敏感），按消息顺序首次出现去重，返回 [{ path, absPath, label }]。

const WRITE_TOOL_RE = /(write|edit|patch|create|modify|replace)/i

// 路径规范化：反斜杠转 /，反复去掉开头 ./
function normalizePath(value) {
  let p = String(value || '').replace(/\\/g, '/')
  while (p.startsWith('./')) p = p.slice(2)
  return p
}

// 目录规范化：反斜杠转 /，去掉末尾多余斜杠（根路径 / 保留）
function normalizeDirectory(directory) {
  let d = String(directory || '').replace(/\\/g, '/')
  while (d.length > 1 && d.endsWith('/')) d = d.slice(0, -1)
  return d
}

// 是否绝对路径（POSIX 以 / 开头，或 Windows 盘符 C:/ 形式）
function isAbsolutePath(p) {
  return p.startsWith('/') || /^[A-Za-z]:\//.test(p)
}

// snapshot.files 条目兼容字符串路径与对象（各常见路径字段）
function snapshotFilePath(file) {
  if (typeof file === 'string') return file
  if (file && typeof file === 'object') {
    const p = file.filePath ?? file.file_path ?? file.path ?? file.filename ?? file.name ?? ''
    return typeof p === 'string' ? p : ''
  }
  return ''
}

export function collectSessionDocs(messages, directory) {
  const list = Array.isArray(messages) ? messages : []
  const dir = normalizeDirectory(directory)
  const result = []
  const seen = new Set()

  for (const m of list) {
    // 只收集助手消息产生的文档
    if (!m || m.role !== 'assistant') continue
    let rawPaths = []
    if (Array.isArray(m.snapshot?.files)) {
      // snapshot.files 存在即采用（空数组也不回退工具提取）
      rawPaths = m.snapshot.files.map(snapshotFilePath)
    } else {
      for (const tool of m.tools || []) {
        const name = String(tool?.name || '')
        if (!WRITE_TOOL_RE.test(name)) continue
        const input = tool?.state?.input
        if (!input || typeof input !== 'object') continue
        const p = input.filePath ?? input.file_path ?? input.path
        if (typeof p === 'string') rawPaths.push(p)
      }
    }

    for (const raw of rawPaths) {
      if (typeof raw !== 'string') continue
      const normalized = normalizePath(raw)
      if (!normalized || !/\.md$/i.test(normalized)) continue

      let path = normalized
      let absPath = normalized
      if (isAbsolutePath(normalized)) {
        // 绝对路径：在会话目录内则展示相对路径，否则原样保留
        if (dir && (normalized === dir || normalized.startsWith(dir + '/'))) {
          path = normalized.slice(dir.length + 1)
        }
        absPath = normalized
      } else if (dir) {
        // 相对路径：与目录拼接出读取用绝对路径
        absPath = dir.endsWith('/') ? dir + normalized : dir + '/' + normalized
      }

      if (seen.has(path)) continue
      seen.add(path)
      const segments = path.split('/').filter(Boolean)
      result.push({ path, absPath, label: segments.length > 0 ? segments[segments.length - 1] : path })
    }
  }

  return result
}
