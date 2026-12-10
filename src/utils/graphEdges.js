// graphEdges —— 词面共现关联纯函数模块
// 用途：对 insightEntries（{ id, title, tags, body, source, createdAt }）计算词面共现边，
// 供图谱视图（Task 3/4）展示片段关联。零依赖，前端可直接 import。
//
// 分词输入口径：title + tags.join(' ') + body（三段用空格拼接，防止词面跨段粘连）。
// 分词规则：
//   1. 中文段（Intl.Segmenter 词级扫描后拼接连续中文字符）做字级滑窗 2-gram；
//   2. 含停用字的 2-gram 窗口整窗剔除（避免「件的/的保」等碎片污染共现统计）；
//   3. 英数词整词保留（长度 >= 2 或含数字；含数字的单字符如年月日「2」是有效关联词）；
//   4. 停用词整词剔除。
// 建边规则：两两条目求词交集，shared >= 1 建边，同一对只出一条边；
//   DF（文档频率）> 50% 的词全局剔除后再建边；权重 = 共享词 IDF 之和归一到 [0.4, 1.0]。

/**
 * 停用词表：中文虚词单字（用于剔除 2-gram 碎片窗口）+ 高频通用词（用于整词剔除）。
 * 从 11 条真实 insight 片段的高频词面攒出，导出供单测断言。
 */
export const STOP_WORDS = new Set([
  // 中文虚词单字（剔 2-gram 窗口）
  '的', '了', '在', '是', '和', '就', '不', '上', '都', '一',
  '个', '中', '为', '大', '要', '有', '这', '那', '之', '与',
  '其', '把', '被', '让', '从', '到', '对', '向', '于', '也',
  '等', '很', '更', '会', '能', '可', '及', '或',
  // 高频通用虚词与工作通用词（整词剔除）
  '完成', '发现', '报告', '必须', '可以', '需要', '已经', '以及',
  '或者', '但是', '如果', '因为', '所以', '然后', '同时', '另外',
  '此外', '并且', '通过', '进行', '相关', '问题', '使用',
]);

/** 强边阈值：共享词数达到该值的边视为强关联 */
export const STRONG_EDGE_MIN_SHARED = 3;
/** DF 剔除阈值：文档频率超过该比例的词全局剔除 */
export const DF_THRESHOLD = 0.5;
/** 权重下限：最弱边的权重 */
export const WEIGHT_MIN = 0.4;
/** 权重上限：最强边的权重 */
export const WEIGHT_MAX = 1.0;

// 中文（CJK 统意表意文字区段）判定：命中即视为中文字符进缓冲
const CJK_RE = /[\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff]/;

// 分词器：中文语境词级扫描，模块内复用同一个实例
const segmenter = new Intl.Segmenter('zh', { granularity: 'word' });

/**
 * 判断 2-gram 窗口是否应剔除：窗口本身是停用词，或窗口内任一字是停用字。
 * @param {string} w1 窗口第一个字
 * @param {string} w2 窗口第二个字
 */
function isStopWindow(w1, w2) {
  return STOP_WORDS.has(w1) || STOP_WORDS.has(w2) || STOP_WORDS.has(w1 + w2);
}

/**
 * 将缓冲中的中文字符串按字级滑窗切成 2-gram，含停用字的窗口整窗剔除。
 * @param {string} buf 连续中文字符串
 * @param {Set<string>} out 收词结果集合
 */
function flushBuffer(buf, out) {
  for (let i = 0; i + 1 < buf.length; i++) {
    const w1 = buf[i];
    const w2 = buf[i + 1];
    if (!isStopWindow(w1, w2)) out.add(w1 + w2);
  }
}

/**
 * 分词：输入任意文本，返回词面集合。
 * 中文段切 2-gram（剔停用字窗口），英数词按长度/数字规则整词收，停用词剔除。
 * @param {string} text
 * @returns {Set<string>}
 */
export function tokenize(text) {
  const out = new Set();
  let buf = ''; // 中文缓冲：连续中文字符拼接，遇非中文词 flush
  for (const seg of segmenter.segment(String(text ?? ''))) {
    const s = seg.segment;
    if (s && CJK_RE.test(s)) {
      // 中文词：整个词面的字符拼进缓冲，等待滑窗切 2-gram
      buf += s;
      continue;
    }
    // 非中文：先 flush 中文缓冲
    if (buf) {
      flushBuffer(buf, out);
      buf = '';
    }
    if (!seg.isWordLike) continue; // 空格、标点等分隔符丢弃
    // 英数词：长度 >= 2 或含数字才保留（含数字的单字符如「2」是有效关联词）
    if (s.length >= 2 || /\d/.test(s)) out.add(s);
  }
  if (buf) flushBuffer(buf, out);
  // 整词停用词剔除（多字通用词如「完成」若作为独立词面出现）
  for (const w of out) {
    if (STOP_WORDS.has(w)) out.delete(w);
  }
  return out;
}

/**
 * 计算词面共现边与每条片段的有效关键词。
 * @param {Array<{id: string, title: string, tags?: string[], body?: string}>} entries
 * @returns {{ edges: Array<{a: string, b: string, shared: string[], weight: number}>, keywords: Map<string, string[]> }}
 */
export function buildEdges(entries) {
  // 1. 过滤空串 id 条目（跳过不入图）
  const valid = (entries ?? []).filter((e) => e && e.id !== '');
  const n = valid.length;

  // 2. 逐条分词。分词输入 = title + tags.join(' ') + body（空格拼接防跨段粘连）
  const tokenMap = new Map(); // id -> Set<word>
  const df = new Map(); // word -> 出现的有效条目数（文档频率）
  for (const e of valid) {
    const text = [e.title, (e.tags ?? []).join(' '), e.body].filter(Boolean).join(' ');
    const words = tokenize(text);
    tokenMap.set(e.id, words);
    for (const w of words) df.set(w, (df.get(w) ?? 0) + 1);
  }

  // 3. DF 全局剔除：文档频率超过 DF_THRESHOLD 的词没有区分度，剔掉防「全库共现」噪声边。
  //    样本 < 4 条时不启用：小样本下几乎所有共享词 DF 都会超半数，
  //    启用会把图谱退化为无边（统计上也无意义）。
  const keep = (w) => {
    if (n < 4) return true;
    return df.get(w) / n <= DF_THRESHOLD;
  };
  const keptTokens = new Map(); // id -> 存活词集合
  for (const [id, words] of tokenMap) {
    keptTokens.set(id, [...words].filter(keep).sort());
  }

  // 4. keywords：每条片段剔除 DF 高频词后的关键词数组（排序保证输出确定性）
  const keywords = new Map(keptTokens);

  // 5. 两两求交集建边（i < j 保证同一对只出一条边），shared >= 1 才建
  const edges = [];
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const a = valid[i].id;
      const b = valid[j].id;
      const wa = keptTokens.get(a);
      const wb = keptTokens.get(b);
      const shared = wa.filter((w) => wb.includes(w));
      if (shared.length < 1) continue;
      // 原始强度：共享词 IDF 之和（IDF = ln(N/DF)，全库共现词 IDF 为 0）
      const raw = shared.reduce((sum, w) => sum + Math.log(n / df.get(w)), 0);
      edges.push({ a, b, shared, weight: raw });
    }
  }

  // 6. 权重归一：线性映射到 [WEIGHT_MIN, WEIGHT_MAX]，最弱边取下限、最强边封顶。
  //    所有边原始强度相同（含单边）时无法区分强弱，极端共现直接封顶 WEIGHT_MAX。
  let minRaw = Infinity;
  let maxRaw = -Infinity;
  for (const e of edges) {
    if (e.weight < minRaw) minRaw = e.weight;
    if (e.weight > maxRaw) maxRaw = e.weight;
  }
  for (const e of edges) {
    if (maxRaw <= minRaw) {
      e.weight = WEIGHT_MAX;
    } else {
      const t = (e.weight - minRaw) / (maxRaw - minRaw);
      e.weight = Math.min(WEIGHT_MAX, Math.max(WEIGHT_MIN, WEIGHT_MIN + t * (WEIGHT_MAX - WEIGHT_MIN)));
    }
  }

  return { edges, keywords };
}
