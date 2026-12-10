// graphEdges 词面边模块单测（Node 原生 node:test，零依赖）
// 断言依据 .superpowers/sdd/2026-12-10-insight-graph-redesign/task-1-brief.md 逐字照用
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { tokenize, buildEdges, STOP_WORDS, STRONG_EDGE_MIN_SHARED, DF_THRESHOLD, WEIGHT_MIN, WEIGHT_MAX } from './graphEdges.js';

// 构造 entry 的辅助函数：与 store 的 insightEntries 形态一致
function mkEntry(id, title, tags = [], body = '') {
  return { id, title, tags, body, source: 'test', createdAt: 0, updatedAt: 0 };
}

test('常量导出符合规格', () => {
  assert.equal(STRONG_EDGE_MIN_SHARED, 3);
  assert.equal(DF_THRESHOLD, 0.5);
  assert.equal(WEIGHT_MIN, 0.4);
  assert.equal(WEIGHT_MAX, 1.0);
  assert.ok(STOP_WORDS instanceof Set);
  // brief 点名的停用词必须收录
  for (const w of ['的', '了', '完成', '发现', '报告', '必须', '可以', '需要']) {
    assert.ok(STOP_WORDS.has(w), `停用词表缺少「${w}」`);
  }
});

test('tokenize 含中文双字词', () => {
  const r = tokenize('插件与宿主进程共写 JSON 文件');
  assert.ok(r.has('插件'), '2-gram 应切出「插件」');
  assert.ok(r.has('共写'), '2-gram 应切出「共写」');
  assert.ok(r.has('宿主'), '2-gram 应切出「宿主」');
  assert.ok(!r.has('插'), '不应产出单字「插」');
});

test('tokenize 剔除含停用字的碎片', () => {
  const r = tokenize('文件的保真模式');
  assert.ok(!r.has('件的'), '含停用字「的」的窗口「件的」应被剔除');
  assert.ok(!r.has('的保'), '含停用字「的」的窗口「的保」应被剔除');
});

test('tokenize 保留英数与代号', () => {
  const r = tokenize('verify-dashboard-sfc.mjs 跑 2 次');
  assert.ok(r.has('verify'));
  assert.ok(r.has('dashboard'));
  assert.ok(r.has('2'), '含数字的单字符应保留（年月日数字是有效关联词）');
  assert.ok(!r.has('s'), '长度 1 且不含数字的碎片不应保留');
});

test('buildEdges 空串 id 跳过', () => {
  const entries = [
    mkEntry('e1', 'alpha shared1'),
    mkEntry('', 'alpha 空id条目'),
    mkEntry('e2', 'alpha shared2'),
  ];
  const r = buildEdges(entries);
  assert.ok(r.edges.every((e) => e.a !== '' && e.b !== ''), '空串 id 不得出现在任何边');
  assert.ok(!r.keywords.has(''), '空串 id 不得出现在 keywords');
});

test('buildEdges 强弱边阈值', () => {
  // 共享词 DF=2/3，样本 <4 条不启用 DF 剔除，边可正常建立
  const entries = [
    mkEntry('A', 'alpha beta gamma delta aa1'),
    mkEntry('B', 'alpha beta gamma delta bb2'),
    mkEntry('C', 'alpha cc3'),
  ];
  const r = buildEdges(entries);
  const ab = r.edges.find((e) => (e.a === 'A' && e.b === 'B') || (e.a === 'B' && e.b === 'A'));
  const ac = r.edges.find((e) => (e.a === 'A' && e.b === 'C') || (e.a === 'C' && e.b === 'A'));
  assert.ok(ab, 'A-B 应建边');
  assert.ok(ac, 'A-C 应建边');
  assert.equal(ab.shared.length, 4, 'A-B 应共享 4 个词');
  assert.equal(ac.shared.length, 1, 'A-C 应共享 1 个词');
  assert.ok(ab.weight > ac.weight, '强边权重应大于弱边');
  assert.ok(ab.weight >= WEIGHT_MIN && ab.weight <= WEIGHT_MAX, `A-B 权重 ${ab.weight} 应在 [0.4, 1.0]`);
  assert.ok(ac.weight >= WEIGHT_MIN && ac.weight <= WEIGHT_MAX, `A-C 权重 ${ac.weight} 应在 [0.4, 1.0]`);
});

test('buildEdges DF 剔除', () => {
  // 4 条中 3 条含「审查」：DF=0.75>0.5，应全局剔除
  const entries = [
    mkEntry('A', '审查 planA aa11'),
    mkEntry('B', '审查 planB bb22'),
    mkEntry('C', '审查 planC cc33'),
    mkEntry('D', 'planD dd44'),
  ];
  const r = buildEdges(entries);
  for (const [id, words] of r.keywords) {
    assert.ok(!words.includes('审查'), `条目 ${id} 的 keywords 不应含被 DF 剔除的「审查」`);
  }
  const ab = r.edges.find((e) => (e.a === 'A' && e.b === 'B') || (e.a === 'B' && e.b === 'A'));
  assert.ok(!ab, '仅靠「审查」共享的 A/B 对不应建边');
});

test('极端共现权重封顶', () => {
  // 两条正文全同：50 个共享词，权重应封顶 1.0
  const body = Array.from({ length: 50 }, (_, i) => `word${String(i).padStart(2, '0')}`).join(' ');
  const entries = [mkEntry('X', '同文标题一', [], body), mkEntry('Y', '同文标题二', [], body)];
  const r = buildEdges(entries);
  assert.equal(r.edges.length, 1, '全同正文应出一条边');
  assert.equal(r.edges[0].weight, WEIGHT_MAX, '极端共现权重应封顶 1.0');
});

test('单条片段返回空边', () => {
  const r = buildEdges([mkEntry('solo', '独立片段内容')]);
  assert.deepEqual(r.edges, []);
  assert.equal(r.keywords.size, 1);
  assert.ok(r.keywords.has('solo'));
});
