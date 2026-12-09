// 密钥打码与合并纯函数（模型与 Provider 管理页专用）
//
// 设计原则：真实 apiKey 只存在于 configParsed 内存与用户配置文件，
// UI 展示层永远只见打码值。这也是「凭据永不进备份/导出」类功能的前置先例。
//
// OpenCode 配置里 provider 的密钥位置：providers.<providerID>.settings.apiKey
// （settings 是 schema 允许附加任意字段的容器，baseURL 同样走这里）。

// 打码占位值：固定形态，不保留真实密钥的任何前缀片段，防侧信道泄漏
export const SECRET_PLACEHOLDER = 'sk-***'

// 判断是否为待继承的空值（用户在输入框里没填：空串或 undefined）
function isEmptySecret(value) {
  return value === undefined || value === ''
}

// 展示用：深拷贝 config 并把 providers.<id>.settings.apiKey 全部替换为 sk-***
// 严格不改原对象；config 为 null/undefined 或没有 providers 时返回等价的安全副本
export function maskSecrets(config) {
  if (config === null || config === undefined) return config
  // 深拷贝后所有修改都发生在副本上
  const next = JSON.parse(JSON.stringify(config))
  const providers = next.providers
  if (!providers || typeof providers !== 'object') return next
  for (const id of Object.keys(providers)) {
    const settings = providers[id] && providers[id].settings
    if (settings && typeof settings === 'object' && typeof settings.apiKey === 'string' && settings.apiKey !== '') {
      settings.apiKey = SECRET_PLACEHOLDER
    }
  }
  return next
}

// 保存用：把 next（编辑副本）里的密钥空值按 prev（原配置）补回
// 输入两种形态都支持：完整 config 对象（含 providers 键）或直接的 providers 映射
// （{ providerID: { settings: { apiKey } } }）；两参形态必须一致。
// 规则：
// - next 里 settings.apiKey 为空串/undefined（用户未改）→ 按 prev 补回：
//   prev 是非空字符串 → 继承；prev 是非字符串（对象/null 等手写值）→ 原样保留不认识就不动；
//   prev 是 undefined/空串（新增 provider 且未填）→ 删除该空字段，不把空值写进配置文件
// - next 里 apiKey 为非空字符串（用户填了新值）→ 原样保留
// - provider 无 settings 或 settings 无 apiKey 字段 → 完全不动（尊重用户手写结构）
// 返回新对象，next 与 prev 都不被修改。
// 拷贝策略：按需浅拷贝（顶层/providers/被改动的 provider/settings 四层），
// 不用 JSON 往返深拷贝——JSON.stringify 会静默丢掉 undefined 值属性，
// 导致「字段存在但值为 undefined」的未改场景检测不到。
// 注意：未被改动的子树与入参共享引用（本函数自身不修改它们），
// 调用方拿到返回值后应直接交给保存链路（序列化），不要再改动共享子树。
export function mergeSecrets(next, prev) {
  if (next === null || next === undefined) return next
  // 形态探测：带 providers 键 → 完整 config；否则本身就是 providers 映射
  const asConfig = next.providers && typeof next.providers === 'object'
  const providers = asConfig ? next.providers : next
  const result = asConfig ? { ...next } : {}
  const prevRaw = prev && typeof prev === 'object' ? (prev.providers && typeof prev.providers === 'object' ? prev.providers : prev) : {}
  const mergedProviders = { ...providers }
  let touched = false
  for (const id of Object.keys(providers)) {
    const p = providers[id]
    const settings = p && p.settings
    if (!settings || typeof settings !== 'object') continue
    if (!('apiKey' in settings)) continue
    if (!isEmptySecret(settings.apiKey)) continue
    const prevSettings = prevRaw[id] && prevRaw[id].settings
    const prevKey = prevSettings && typeof prevSettings === 'object' ? prevSettings.apiKey : undefined
    const nextSettings = { ...settings }
    if (prevKey !== undefined && prevKey !== '') {
      // prev 有值就原样补回，分两种语义：
      // - 非空字符串：常规继承（用户未改 → 保留原密钥）
      // - 非字符串（用户手写的对象/null 等）：保守「不认识就不动」，原样保留绝不静默删除
      //   （本函数是备份「凭据永不外泄」语义的先例，策略必须稳）
      nextSettings.apiKey = prevKey
    } else {
      // prev 无有效密钥（undefined / 空字符串）：删除该空字段，不把空值写进配置文件
      delete nextSettings.apiKey
    }
    mergedProviders[id] = { ...p, settings: nextSettings }
    touched = true
  }
  if (touched) {
    if (asConfig) result.providers = mergedProviders
    else return mergedProviders
  }
  return asConfig ? result : mergedProviders
}
