// 检索结果体检：把一次检索的关键指标对照「经验参考区间」，给出结论和可执行建议。
// 纯函数，不读盘、不碰模型 —— 门禁可以直接单测（见 verify/run.cjs）。
//
// 设计口径：
//   ① 参考值来自这套语料 + bge-small 的实测区间，不是行业标准；换语料/换模型要重新校准。
//   ② 只报「能改变下一步动作」的指标；不做加权总分（总分好看但不可解释）。
//   ③ 每条异常都必须带一个参数级的建议（块长/切法/alpha/最小块…），否则等于没说。

const pct = (v) => Math.round(v * 100) + '%';

/** 问句实词：英文/数字整词 + 中文 bigram（中文没有空格，用 bigram 近似"词"） */
function qTerms(q) {
  const s = String(q || '').toLowerCase();
  const out = [];
  for (const t of s.match(/[a-z0-9][a-z0-9_.-]{1,}/g) || []) out.push(t);
  const cjk = s.replace(/[^\u4e00-\u9fa5]/g, '');
  for (let i = 0; i + 1 < cjk.length; i++) out.push(cjk.slice(i, i + 2));
  return [...new Set(out)];
}

/** 问句词覆盖率：问句 bigram/整词有多少出现在命中块里 */
function coverage(q, text) {
  const terms = qTerms(q);
  if (!terms.length) return 1;
  const t = String(text || '').toLowerCase();
  let hit = 0;
  for (const x of terms) if (t.includes(x)) hit++;
  return hit / terms.length;
}

const statusOf = (v, ok, warn, highIsBad) => {
  if (highIsBad) return v <= ok ? 'ok' : (v <= warn ? 'warn' : 'bad');
  return v >= ok ? 'ok' : (v >= warn ? 'warn' : 'bad');
};

/**
 * @param {object} r  computeSearch 的返回（含 top / answer / mode / ms / fallback…）
 * @param {string} query  原始问句（覆盖率要用）
 * @returns {{note:string, verdict:object, metrics:object[]}}
 */
function buildReport(r, query) {
  const q = query != null && query !== '' ? String(query) : String(r.query || '');
  const top = r.top || [];
  const a = r.answer || {};
  const t1 = top[0];
  const t2 = top[1];
  if (!t1) {
    return {
      note: '参考值是这套语料的经验区间，不是行业标准。',
      verdict: { level: 'bad', text: '一个块都没召回：先确认库不是空的、问题没有被过滤规则全部排除', nBad: 1, nWarn: 0 },
      metrics: [],
    };
  }

  const sv = Number(t1.sv) || 0;
  const margin = (Number(t1.score) || 0) - (t2 ? Number(t2.score) || 0 : 0);
  const cover = coverage(q, t1.full || t1.snippet || '');
  const chunkLen = String(t1.full || '').length;
  const ansLen = String(a.text || '').length;
  const ansRank = Number(a.rank) || 0;
  const ms = Number(r.ms) || 0;
  const locOk = !!(t1.loc && (t1.loc.from >= 0 || t1.loc.row > 0));
  const kwHit = Number(t1.sk) > 0;
  // 步骤型问题（答案整节）天然与问句字面重合低，降低覆盖率要求，避免误报
  const sectionMode = r.mode === 'section';

  const m = [];
  const add = (o) => { m.push(o); return o; };

  add({
    id: 'sem', label: '语义相似度', better: 'high', unit: '',
    raw: +sv.toFixed(4), display: sv.toFixed(3),
    ref: '≥ 0.520', refMin: 0.52, refMax: null,
    status: statusOf(sv, 0.52, 0.45),
    why: 'bge-small 在中文运维/年报语料上，真正相关的块通常 0.52–0.75；0.45 以下基本接近无关。',
    fix: '偏低：先看命中块里到底有没有答案；再把 alpha 试到 0.7（偏向量）和 0.3（偏关键词）各一次；两边都低就不是排序问题，是块切错了。',
  });

  add({
    id: 'margin', label: 'Top1−Top2 分差', better: 'high', unit: '',
    raw: +margin.toFixed(4), display: margin.toFixed(3),
    ref: '≥ 0.030', refMin: 0.03, refMax: null,
    status: statusOf(margin, 0.03, 0.01),
    why: '分差过小说明前两块几乎等价，答案会在两者之间跳 —— 这时改参数，结果看起来像"随机变"。',
    fix: '先看第 2 块是不是重复内容 / 页眉目录 / 同一段的另一种切法：是就先清洗或去重；不是就调 alpha 让一路更强势。',
  });

  add({
    id: 'cover', label: '问句词覆盖', better: 'high', unit: '',
    raw: +cover.toFixed(3), display: pct(cover),
    ref: sectionMode ? '≥ 20%（按节）' : '≥ 45%', refMin: sectionMode ? 0.2 : 0.45, refMax: null,
    status: statusOf(cover, sectionMode ? 0.2 : 0.45, sectionMode ? 0.12 : 0.3),
    why: sectionMode
      ? '答案来自整节，问句（如"如何处理"）本来就不会在正文里逐字出现，所以按节时只要求 20%。'
      : '问句实词出现在命中块里的比例。太低说明"语义像、字面不像"，多半是块首标题被切掉了。',
    fix: sectionMode
      ? '按节模式下这个分数偏低不用急着改；看答案里有没有连续的步骤，比看分数可靠。'
      : '换成「按标题分节」并保留标题；检查最小块是否把带标题的短节并走了；确认清洗没有吃掉表头。',
  });

  add({
    id: 'chunk', label: '命中块字数', better: 'band', unit: ' 字',
    raw: chunkLen, display: chunkLen + ' 字',
    ...(() => {
      // 块长没有绝对好坏：以这个库自己的均值为基准。语料本身很短（小节 40 字）时，
      // 拿 150 当下限会误报"块太小"，反而误导调参。
      const avg = Number(r.poolLenAvg) || 0;
      const lo = avg && avg < 200 ? Math.max(10, Math.round(avg * 0.4)) : 150;
      const hi = avg && avg < 200 ? Math.round(avg * 2.2) : 900;
      return {
        ref: avg && avg < 200 ? lo + '–' + hi + '（库均值 ' + Math.round(avg) + '）' : '150–900',
        refMin: lo, refMax: hi,
        status: chunkLen >= lo && chunkLen <= hi ? 'ok' : (chunkLen >= lo * 0.7 && chunkLen <= hi * 1.3 ? 'warn' : 'bad'),
      };
    })(),
    why: '块长没有绝对标准，要和这个库自己的均值比：明显短于均值答案会被切断，明显长于均值一块会混进多个主题。',
    fix: '太短 → 块长调大或"最小块"调小；太长 → 块长调小，或把切法换成「按标题分节 / 按段落」。',
  });

  add({
    id: 'ans', label: '答案字数', better: 'band', unit: ' 字',
    raw: ansLen, display: ansLen + ' 字',
    ref: '1–240', refMin: 1, refMax: 240,
    status: ansLen === 0 ? 'bad' : (ansLen <= 240 ? 'ok' : 'warn'),
    why: '准确且短是目标；0 字说明抽取没找到可用句子（或触发了兜底）。',
    fix: ansLen === 0
      ? '看下面的"兜底原因"：是年份/实体过滤误伤，还是块里确实没有可用句子；再看命中块正文。'
      : '过长 → 答案模式换「句级」；如果仍很长，多半是块本身太大，回去调块长。',
  });

  add({
    id: 'arank', label: '答案取自排名', better: 'low', unit: '',
    raw: ansRank, display: ansRank ? '第 ' + ansRank + ' 块' : '兜底',
    ref: '= 1', refMin: 1, refMax: 1,
    status: ansRank === 1 ? 'ok' : (ansRank >= 2 && ansRank <= 3 ? 'warn' : 'bad'),
    why: '排序和抽取应当一致：答案从第 1 块抽出来最稳；从第 2/3 块抽，说明前面有"长得像但不是"的块。',
    fix: '答案来自第 2/3 块 → 看第 1 块为什么更像（重复块？页眉？）；调 alpha，或先做去重。',
  });

  // 问的是"怎么做"时，答案形态比相似度更能发现问题：选错小节时分数照样高
  const stepQ = /如何|怎么|怎样|步骤|流程|处置|处理|排查|分诊|操作前|操作/.test(q);
  if (stepQ) {
    const ansTxt = String(a.text || '');
    const hasSteps = (Array.isArray(a.steps) && a.steps.length > 0) ||
      /(第[一二三四五六七八九十]+步|^\s*\d+[.、)]|^\s*[-*]\s)/m.test(ansTxt);
    add({
      id: 'shape', label: '答案形态', better: 'bool', unit: '',
      raw: hasSteps ? 1 : 0, display: hasSteps ? '含步骤' : '未见步骤',
      ref: '含步骤', refMin: 1, refMax: null,
      status: hasSteps ? 'ok' : 'warn',
      why: '问的是"怎么做"，答案里应能看出第一步/第二步；只有一段陈述，通常是选错了小节（选了"含义"而不是"处置"）。',
      fix: '看命中块里有没有标题含「步骤 / 分诊 / 处置 / 流程」的小节；有就调大块长把整节装进一块，或改用「按标题分节」。',
    });
  }

  add({
    id: 'ms', label: '检索耗时', better: 'low', unit: ' ms',
    raw: ms, display: ms + ' ms',
    ref: '≤ 300 ms', refMin: null, refMax: 300,
    status: statusOf(ms, 300, 600, true),
    why: '本地双路检索正常在 300ms 内；超过多半是块太多或模型冷启动。',
    fix: '减少文件数，或调大块长（块少了就快）；首次查询包含模型加载，可以再问一次看稳定值。',
  });

  add({
    id: 'loc', label: '原文定位', better: 'bool', unit: '',
    raw: locOk ? 1 : 0, display: locOk ? '可定位' : '定位失败',
    ref: '可定位', refMin: 1, refMax: null,
    status: locOk ? 'ok' : 'warn',
    why: '企业场景的硬要求：答案要能指回"哪个文件、哪一节、第几个字"。',
    fix: '定位失败通常是块文本被清洗过（表格折行、注释剥离、短块合并）；看块正文和 loc.from/to 是否能对上。',
  });

  add({
    id: 'kw', label: '关键词路命中', better: 'bool', unit: '',
    raw: kwHit ? 1 : 0, display: kwHit ? '命中' : '0 分',
    ref: '> 0', refMin: 1, refMax: null,
    status: kwHit ? 'ok' : 'warn',
    why: '向量和关键词两路互补；关键词路 0 分说明问句里的专名/缩写在块里一次都没出现。',
    fix: '确认专名或缩写在库里（可能是别名）；中文长词/英文缩写可以先做同义词展开或查询改写。',
  });

  const nBad = m.filter((x) => x.status === 'bad').length;
  const nWarn = m.filter((x) => x.status === 'warn').length;
  const level = nBad ? 'bad' : (nWarn ? 'warn' : 'good');
  const verdict = {
    level, nBad, nWarn,
    text: nBad
      ? nBad + ' 项明显异常' + (nWarn ? '、' + nWarn + ' 项偏低' : '') + ' —— 这份结果先别用，按下面建议调一轮再问'
      : (nWarn ? nWarn + ' 项偏低 —— 结果能用，但换参数前先看建议，别急着大面积重建' : '全部在参考范围内 —— 这次结果可以拿去对照命中块'),
  };
  return { note: '参考值是这套语料的经验区间，不是行业标准；换语料/换模型要重新校准。', verdict, metrics: m };
}

module.exports = { buildReport, coverage, qTerms };
