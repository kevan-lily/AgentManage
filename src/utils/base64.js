// 备份 zip 与 RPC base64 载荷的互转工具（纯浏览器 API，无第三方依赖）
// 导出：RPC 返回 archiveBase64 → 字节 → Blob 存 zip 文件；
// 导入：File → ArrayBuffer 字节 → base64 发给插件解包。

/** base64 → 字节（atob 产 binary string，逐字符转字节后组 Uint8Array） */
export function base64ToUint8Array(base64) {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return bytes
}

/** 字节 → base64（分块转 binary string 再 btoa，避免大文件一次性 apply 撑爆调用栈） */
export function uint8ArrayToBase64(bytes) {
  const chunkSize = 0x8000 // 32KB 每块
  let binary = ''
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize))
  }
  return btoa(binary)
}
