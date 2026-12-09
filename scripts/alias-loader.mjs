// Node ESM 别名解析 loader：把 vite 风格的 '@/xxx' 映射到项目 src/xxx
// 用法：node --import ./scripts/register-alias.mjs 脚本.mjs
export async function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const { fileURLToPath } = await import('node:url')
    const { pathToFileURL } = await import('node:url')
    const srcRoot = pathToFileURL(fileURLToPath(new URL('../src/', import.meta.url)))
    return nextResolve(srcRoot.href + specifier.slice(2), context)
  }
  return nextResolve(specifier, context)
}
