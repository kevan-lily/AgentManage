// 岗位模板常量校验：AGENT_ROLES / DEFAULT_ROLE / matchRole 的结构与文案断言
// 运行方式：node scripts/verify-agent-roles.mjs（纯 Node，可任意 cwd）
import assert from 'node:assert/strict'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, join } from 'node:path'

const moduleUrl = pathToFileURL(
  join(dirname(fileURLToPath(import.meta.url)), '../src/constants/agentRoles.js')
)

let mod
try {
  mod = await import(moduleUrl)
} catch (e) {
  console.error(`FAIL: 无法加载 src/constants/agentRoles.js —— ${e.message}`)
  console.error('\n岗位模板校验未通过')
  process.exit(1)
}

const { AGENT_ROLES, DEFAULT_ROLE, matchRole } = mod

let failed = 0
function check(name, fn) {
  try {
    fn()
    console.log(`PASS: ${name}`)
  } catch (e) {
    failed++
    console.error(`FAIL: ${name} —— ${e.message}`)
  }
}

// —— 结构断言 ——

check('AGENT_ROLES 是数组且岗位数 ≥ 8', () => {
  assert.ok(Array.isArray(AGENT_ROLES), 'AGENT_ROLES 应为数组')
  assert.ok(AGENT_ROLES.length >= 8, `岗位数应 ≥ 8，实际 ${AGENT_ROLES.length}`)
})

check('必含 8 类规定岗位', () => {
  const required = ['项目经理', '前端工程师', '后端工程师', '测试工程师', 'DBA', '安全审计', '文档工程师', '运维工程师']
  for (const name of required) {
    assert.ok(AGENT_ROLES.some((r) => r.name === name), `缺少岗位「${name}」`)
  }
})

check('每项 key 非空、英文小写标识且唯一', () => {
  const keys = new Set()
  for (const r of AGENT_ROLES) {
    assert.ok(typeof r.key === 'string' && r.key.trim() !== '', `「${r.name}」key 应非空`)
    assert.match(r.key, /^[a-z][a-z0-9_]*$/, `「${r.name}」key「${r.key}」应为英文小写标识`)
    assert.ok(!keys.has(r.key), `key「${r.key}」重复`)
    keys.add(r.key)
  }
})

check('每项 name 非空且唯一', () => {
  const names = new Set()
  for (const r of AGENT_ROLES) {
    assert.ok(typeof r.name === 'string' && r.name.trim() !== '', `key「${r.key}」name 应非空`)
    assert.ok(!names.has(r.name), `name「${r.name}」重复`)
    names.add(r.name)
  }
})

check('每项 duty 非空', () => {
  for (const r of AGENT_ROLES) {
    assert.ok(typeof r.duty === 'string' && r.duty.trim() !== '', `「${r.name}」duty 应非空`)
  }
})

check('每项 icon 为单个 emoji', () => {
  for (const r of AGENT_ROLES) {
    assert.ok(
      typeof r.icon === 'string' && r.icon.trim() !== '' && !/\s/.test(r.icon),
      `「${r.name}」icon 应为单个 emoji`
    )
  }
})

check('每项 color 为 CSS 色值', () => {
  for (const r of AGENT_ROLES) {
    assert.match(r.color, /^#[0-9a-fA-F]{6}$/, `「${r.name}」color 应为 #RRGGBB 色值`)
  }
})

check('frontmatter.mode 取值合法（all/primary/subagent）', () => {
  for (const r of AGENT_ROLES) {
    assert.ok(
      ['all', 'primary', 'subagent'].includes(r.frontmatter?.mode),
      `「${r.name}」mode 应为 all/primary/subagent，实际 ${r.frontmatter?.mode}`
    )
  }
})

check('frontmatter.model 非空', () => {
  for (const r of AGENT_ROLES) {
    assert.ok(
      typeof r.frontmatter?.model === 'string' && r.frontmatter.model.trim() !== '',
      `「${r.name}」model 应非空`
    )
  }
})

check('frontmatter.description 以「岗位名：」开头', () => {
  for (const r of AGENT_ROLES) {
    assert.ok(
      typeof r.frontmatter?.description === 'string' && r.frontmatter.description.startsWith(`${r.name}：`),
      `「${r.name}」description 应以「${r.name}：」开头`
    )
  }
})

check('promptBody 含职责/工作规则/输出要求三段', () => {
  for (const r of AGENT_ROLES) {
    const body = r.promptBody ?? ''
    assert.ok(body.includes('职责'), `「${r.name}」promptBody 缺「职责」段`)
    assert.ok(body.includes('工作规则'), `「${r.name}」promptBody 缺「工作规则」段`)
    assert.ok(body.includes('输出要求'), `「${r.name}」promptBody 缺「输出要求」段`)
  }
})

check('DEFAULT_ROLE 存在且属于 AGENT_ROLES', () => {
  assert.ok(DEFAULT_ROLE && AGENT_ROLES.includes(DEFAULT_ROLE), 'DEFAULT_ROLE 应为 AGENT_ROLES 之一')
})

// —— matchRole 行为断言 ——

check("matchRole('项目经理：管理整个项目') 命中项目经理", () => {
  const hit = matchRole('项目经理：管理整个项目')
  assert.ok(hit && hit.name === '项目经理', '应命中项目经理岗位')
})

check("matchRole('乱写的') 返回 null", () => {
  assert.equal(matchRole('乱写的'), null)
})

check('description 内嵌其它岗位名时按开头前缀优先命中（防误匹配）', () => {
  // 真实场景：测试工程师 description 里提到「（后端/前端工程师）」，数组顺序 frontend 在 tester 前，
  // 全文 includes 会误命中 frontend；正确语义是开头「岗位名：」前缀优先
  const desc = '测试工程师：负责研发交付的验证把关——代码编译验证与功能接口验证；主要与研发 agent（后端/前端工程师）交互。'
  assert.equal(matchRole(desc)?.name, '测试工程师', '应命中测试工程师而非排在前面的前端工程师')
})

check('无前缀但正文含岗位名时退回全文匹配（兼容旧数据）', () => {
  assert.equal(matchRole('他的产出由文档工程师负责评审')?.name, '文档工程师')
})

check('每个岗位的 description 能被 matchRole 命中自身', () => {
  for (const r of AGENT_ROLES) {
    assert.equal(matchRole(r.frontmatter.description), r, `「${r.name}」的 description 应命中自身`)
  }
})

console.log(failed ? `\n${failed} 条断言未通过` : '\n岗位模板校验通过')
process.exit(failed ? 1 : 0)
