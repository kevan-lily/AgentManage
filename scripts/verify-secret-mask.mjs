// secretMask 纯函数断言：Node 直跑（无测试框架，与 verify-usage-agg.mjs 同方式）
// 运行方式：node scripts/verify-secret-mask.mjs（纯 Node，不依赖服务）
// 覆盖：maskSecrets 打码不改原对象 / mergeSecrets 继承与覆盖两分支 / 嵌套 provider 结构 / 边界输入
import { maskSecrets, mergeSecrets, SECRET_PLACEHOLDER } from '../src/utils/secretMask.js'

const assert = (cond, name) => {
  if (!cond) {
    console.error(`FAIL: ${name}`)
    process.exitCode = 1
  } else {
    console.log(`PASS: ${name}`)
  }
}

// 构造接近真实形状的样例（providerID → settings.apiKey 嵌套，密钥用明显假值）
function sampleConfig() {
  return {
    $schema: 'https://opencode.ai/config.json',
    model: { providerID: 'llmproxy', model: 'auto' },
    providers: {
      llmproxy: {
        name: 'llmproxy',
        package: 'aisdk:@ai-sdk/openai-compatible',
        settings: { baseURL: 'https://llm.bitv-ex.com/v1', apiKey: 'sk-test-amui-verify-123456' },
        models: {
          auto: { name: 'auto' },
          'glm5.1': { name: 'glm5.1', limit: { context: 200000, output: 8192 } }
        }
      },
      other: {
        settings: { baseURL: 'https://example.com/v1' },
        models: { m1: { name: 'm1' } }
      },
      emptykey: {
        settings: { apiKey: '' }
      }
    }
  }
}

// ===== maskSecrets =====

const original = sampleConfig()
const masked = maskSecrets(original)

assert(masked !== original, 'maskSecrets 返回新对象')
assert(masked.providers.llmproxy.settings.apiKey === 'sk-***', 'apiKey 打码为 sk-***')
assert(original.providers.llmproxy.settings.apiKey === 'sk-test-amui-verify-123456', '原对象 apiKey 不被修改')
assert(masked.providers.llmproxy.settings.baseURL === 'https://llm.bitv-ex.com/v1', 'baseURL 等非密钥字段原样保留')
assert(masked.providers.other.settings.baseURL === 'https://example.com/v1', '无 apiKey 的 provider 结构原样保留')
assert(!('apiKey' in masked.providers.other.settings), '无 apiKey 的 provider 不新增字段')
assert(masked.providers.emptykey.settings.apiKey === '', '空串 apiKey 保持原样（空值由 mergeSecrets 处理）')
assert(masked.model.providerID === 'llmproxy', '顶层 model 字段不受影响')
assert(JSON.stringify(masked.providers.llmproxy.models) === JSON.stringify(original.providers.llmproxy.models), 'models 字典深拷贝一致')
assert(maskSecrets(null) === null && maskSecrets(undefined) === undefined, 'null/undefined 输入原样返回')
assert(Object.keys(maskSecrets({ model: { providerID: 'a', model: 'b' } })).length === 1, '无 providers 的 config 安全返回')

// ===== mergeSecrets =====

// 分支 1：next 里 apiKey 留空（用户未改）→ 继承 prev 原值
const editedKeep = sampleConfig()
editedKeep.providers.llmproxy.settings.apiKey = ''
editedKeep.providers.emptykey.settings.apiKey = ''
const mergedKeep = mergeSecrets(editedKeep, original)
assert(mergedKeep.providers.llmproxy.settings.apiKey === 'sk-test-amui-verify-123456', '留空 apiKey 继承 prev 原值')
assert(mergedKeep.providers.emptykey.settings.apiKey === undefined && !('apiKey' in mergedKeep.providers.emptykey.settings), 'prev 也无值的空 apiKey 字段被删除')
assert(editedKeep.providers.llmproxy.settings.apiKey === '', 'mergeSecrets 不修改 next 入参')

// 分支 2：next 里填了新值 → 用新值覆盖
const editedNew = sampleConfig()
editedNew.providers.llmproxy.settings.apiKey = 'sk-test-amui-new-value'
const mergedNew = mergeSecrets(editedNew, original)
assert(mergedNew.providers.llmproxy.settings.apiKey === 'sk-test-amui-new-value', '非空新值原样保留（覆盖）')
assert(original.providers.llmproxy.settings.apiKey === 'sk-test-amui-verify-123456', 'mergeSecrets 不修改 prev 入参')

// 分支 3：新增 provider 且 apiKey 留空 → 不写空字段
const editedAdd = sampleConfig()
editedAdd.providers.brandnew = { settings: { baseURL: 'https://new.example.com/v1', apiKey: '' }, models: {} }
const mergedAdd = mergeSecrets(editedAdd, original)
assert(!('apiKey' in mergedAdd.providers.brandnew.settings), '新增 provider 空值 apiKey 被删除')
assert(mergedAdd.providers.brandnew.settings.baseURL === 'https://new.example.com/v1', '新增 provider 其他字段保留')

// 分支 4：provider 无 settings / next 无 providers → 结构不动
const editedNoSettings = sampleConfig()
delete editedNoSettings.providers.other.settings
const mergedNoSettings = mergeSecrets(editedNoSettings, original)
assert(!('settings' in mergedNoSettings.providers.other), '无 settings 的 provider 完全不动')
assert(mergeSecrets({ model: 'a/b' }, original).model === 'a/b', '无 providers 的 next 原样返回')
assert(mergeSecrets(null, original) === null, 'null next 原样返回')

// 分支 5：undefined 也算空值（字段存在但值 undefined，JSON 序列化外的场景）
const editedUndef = sampleConfig()
editedUndef.providers.llmproxy.settings.apiKey = undefined
const mergedUndef = mergeSecrets(editedUndef, original)
assert(mergedUndef.providers.llmproxy.settings.apiKey === 'sk-test-amui-verify-123456', 'undefined apiKey 同样继承 prev')

// 分支 6：直接传 providers 映射（不含 config 外层），ProviderManager 保存路径用这种形态
const mapNext = { llmproxy: { settings: { baseURL: 'x', apiKey: '' } }, fresh: { settings: { apiKey: '' } } }
const mapPrev = { llmproxy: { settings: { baseURL: 'x', apiKey: 'sk-test-amui-keep' } } }
const mapMerged = mergeSecrets(mapNext, mapPrev)
assert(mapMerged.llmproxy.settings.apiKey === 'sk-test-amui-keep', '映射形态：留空继承 prev')
assert(!('apiKey' in mapMerged.fresh.settings), '映射形态：prev 无值则删除字段')
assert(mapMerged !== mapNext && mapMerged.llmproxy !== mapNext.llmproxy, '映射形态：返回新对象不改入参')
assert(mapNext.llmproxy.settings.apiKey === '', '映射形态：不修改 next')

// 分支 7：prev 里 apiKey 是非字符串（用户手写的对象/null）→ 保守保留原值，不静默删除
const objNext = { handwrite: { settings: { apiKey: '' } } }
const objPrev = { handwrite: { settings: { apiKey: { headerAuth: 'X-Key' } } } }
const objMerged = mergeSecrets(objNext, objPrev)
assert(objMerged.handwrite.settings.apiKey === objPrev.handwrite.settings.apiKey && typeof objMerged.handwrite.settings.apiKey === 'object', '非字符串 prevKey（对象）原样保留，不静默删除')
const nullNext = { handwrite: { settings: { apiKey: '' } } }
const nullPrev = { handwrite: { settings: { apiKey: null } } }
const nullMerged = mergeSecrets(nullNext, nullPrev)
assert(nullMerged.handwrite.settings.apiKey === null, '非字符串 prevKey（null）原样保留（与原文件一致）')
assert(JSON.stringify(nullMerged).includes('"apiKey":null'), 'null prevKey 序列化后保持 apiKey 字段为 null')
const emptyStrPrev = { handwrite: { settings: { apiKey: '' } } }
const emptyStrMerged = mergeSecrets({ handwrite: { settings: { apiKey: '' } } }, emptyStrPrev)
assert(!('apiKey' in emptyStrMerged.handwrite.settings), 'prev 为空串同样删除（不把空值写进配置文件）')

// 占位值形态
assert(SECRET_PLACEHOLDER === 'sk-***', '占位值固定为 sk-***')

console.log(process.exitCode ? '\n存在失败断言' : '\n全部断言通过')
