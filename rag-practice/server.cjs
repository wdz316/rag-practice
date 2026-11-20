// RAG仪表盘后端 v2：三池切换 + 空查拦截 + token计数 + 每次查询自动落表 + 切分方法切换 + /api/apply
// 用法：node server.cjs → 打开 http://localhost:8080/rag-dash.html
// 切块是建库时定的：仪表盘只能切换"已切好的库"，不能运行时改切块（切块锁定原则）
const fs = require('fs');
const path = require('path');
const http = require('http');
const { pipeline, AutoTokenizer, AutoModelForSequenceClassification } = require('@xenova/transformers');

const PORT = 8080;
const ROOT = __dirname;
const PDFD = path.join(__dirname, '..', 'pdf-practice');

const opt = (args, n, d) => {
  const i = args.indexOf(n);
  return i >= 0 && args[i + 1] !== undefined ? args[i + 1] : d;
};

const METHODS = {
  fixed500: '固定500字：按固定字数切分，好比豆腐刀，快但可能从句中切断',
  para: '按自然段：按作者原有的段落切分，一段一块',
  recur: '递归切分：按段落→句子→分号逐级切分，大块拆小直到达标，不断句',
  punct: '标点语义边界：按句号断句，块长度保持在300–600字之间',
  struct: '按文档结构：标题与段落组合切分，每块前面带上标题（好比每页盖公章）',
  child: '父子块：用200字小块检索，命中后返回它所属的整段（小块定位、大块给料）',
};
const POOLS = {
  trial: {
    name: 'trial·中文百科', lang: 'zh', model: 'Xenova/bge-small-zh-v1.5',
    chunkRule: '6切分方法可切（见切分方法下拉），基线256块',
    years: null, // 百科无年份概念，不做时间校验
    methods: true,
    load(method = 'para') {
      const chunks = JSON.parse(fs.readFileSync(path.join(ROOT, `chunks_trial_${method}.json`), 'utf-8'))
        .map((c) => ({ title: c.title.split('#')[0], context: c.context, _id: c.title, parent: c.parent, source: 'CMRC trial·' + c.title.split('#')[0] }));
      let parents = null;
      if (method === 'child') parents = JSON.parse(fs.readFileSync(path.join(ROOT, 'parents_trial_child.json'), 'utf-8'));
      return { chunks, vecs: JSON.parse(fs.readFileSync(path.join(ROOT, `emb_trial_${method}.json`), 'utf-8')), parents };
    },
  },
  moutai: {
    name: 'moutai·茅台年报', lang: 'zh', model: 'Xenova/bge-small-zh-v1.5',
    chunkRule: '6切分方法可切（正文）+ 269张表共享',
    years: [2022, 2023, 2024], // 2024年报：只有2022–2024全年数，无2025全年数
    docYear: 2024, // 报告期年份：无年份的块默认按此年记（供年份感知降权用，见 computeSearch）
    entity: ['茅台', '贵州茅台', '茅台酒'], // 本库主体。问句在年份前点名了别的公司时，要实体+指标同块共现证据，否则兜底（见 noAnswerGate）
    methods: { ...METHODS },
    load(method = 'recur') {
      // 6新法：正文现切 + 269张整表共享（从v1切片，零重算）
      const texts = JSON.parse(fs.readFileSync(path.join(PDFD, `chunks_moutai_${method}.json`), 'utf-8'))
        .map((c) => ({ title: '茅台年报', context: c.context, _id: c.title, parent: c.parent, source: '茅台2024年报正文·' + c.title }));
      const tvecs = JSON.parse(fs.readFileSync(path.join(PDFD, `emb_moutai_${method}.json`), 'utf-8'));
      const v1chunks = fs.readFileSync(path.join(PDFD, 'moutai_chunks.jsonl'), 'utf-8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
      const v1vecs = JSON.parse(fs.readFileSync(path.join(PDFD, 'moutai_embeddings.json'), 'utf-8'));
      const tables = [], tvec = [];
      v1chunks.forEach((c, i) => {
        if (c.chunk_type === 'table') { tables.push({ title: c.chunk_id, context: c.text, source: c.source }); tvec.push(v1vecs[i]); }
      });
      let parents = null;
      if (method === 'child') parents = JSON.parse(fs.readFileSync(path.join(PDFD, 'parents_moutai_child.json'), 'utf-8'));
      return { chunks: [...texts, ...tables], vecs: [...tvecs, ...tvec], parents };
    },
  },
  tatqa: {
    name: 'tatqa1634·英文财报表文', lang: 'en', model: 'Xenova/bge-small-en-v1.5',
    chunkRule: '表整存转markdown，段落原生，共1634块（dev）',
    years: null, // 财报年份杂，不做时间校验
    load() {
      const chunks = fs.readFileSync(path.join(ROOT, 'tatqa', 'tatqa_dev_chunks.jsonl'), 'utf-8').split('\n').filter(Boolean).map((l) => {
        const c = JSON.parse(l);
        return { title: c.chunk_id, context: c.text, source: c.source };
      });
      return { chunks, vecs: JSON.parse(fs.readFileSync(path.join(ROOT, 'tatqa', 'tatqa_dev_embeddings.json'), 'utf-8')) };
    },
  },
};
const cache = {};
const jobs = {}; // 后台现切任务：id -> {status, done, total, pool, method, error, result}
// 自定义池注册表（本地目录导入，持久化，重启不丢）
const REG = path.join(ROOT, 'custom_pools.json');
function loadRegistry() {
  try {
    if (fs.existsSync(REG)) {
      for (const r of JSON.parse(fs.readFileSync(REG, 'utf-8'))) {
        POOLS[r.id] = {
          name: r.name,
          lang: r.lang || 'zh',
          model: r.model || (r.lang === 'en' ? 'Xenova/bge-small-en-v1.5' : 'Xenova/bge-small-zh-v1.5'),
          chunkRule: r.chunkRule, custom: true,
          load() {
            const chunks = JSON.parse(fs.readFileSync(path.join(ROOT, r.chunksFile), 'utf-8'));
            return { chunks, vecs: JSON.parse(fs.readFileSync(path.join(ROOT, r.vecFile), 'utf-8')) };
          },
        };
      }
    }
  } catch (e) { console.error('注册表损坏，已跳过：' + e.message); }
}
loadRegistry();
function getPool(id, method) {
  const key = id + ':' + (method || '');
  if (!cache[key]) {
    const P = POOLS[id];
    const { chunks, vecs, parents } = P.load(method);
    if (vecs.length !== chunks.length) throw new Error(id + '向量与块数对不上');
    cache[key] = { ...P, chunks, vecs, parents: parents || null };
  }
  return cache[key];
}
const models = {};
async function getExtractor(model) {
  if (!models[model]) models[model] = await pipeline('feature-extraction', model);
  return models[model];
}

// 重排（第二段检索）：交叉编码器把「问题 + 候选块」当成一句话一起读，直接输出相关性分，
// 比"各自算向量再比距离"准得多（双塔只看大意，交叉看一眼就知道对不对）。
// 可选、默认关闭。模型懒加载并常驻：首次约 3s，之后约 43ms/块（topK=5 约 0.2s/查询）。
// 注意用 AutoTokenizer/AutoModelForSequenceClassification 手动配对——pipeline('text-classification')
// 只把文本直接丢给 tokenizer，传 {text, text_pair} 会报 "text.split is not a function"。
const RERANK_MODEL = 'Xenova/bge-reranker-base';
const reranker = { loading: null };
function getReranker() {
  if (!reranker.loading) {
    reranker.loading = (async () => {
      reranker.tok = await AutoTokenizer.from_pretrained(RERANK_MODEL);
      reranker.model = await AutoModelForSequenceClassification.from_pretrained(RERANK_MODEL);
      return reranker;
    })();
  }
  return reranker.loading;
}
// 逐块打分（logits 单值 = 相关性，越大越相关）。返回与 docs 等长的分数数组。
async function rerankScores(query, docs) {
  const { tok, model } = await getReranker();
  const out = [];
  for (const d of docs) {
    const inputs = await tok(query, { text_pair: d, padding: true, truncation: true });
    const o = await model(inputs);
    out.push(o.logits.data[0]);
  }
  return out;
}

// 关键词那条腿：字面命中分。用 IDF 给稀有词提权、常见词降权（BM25 思路）。
// 否则“贵州/茅台/公司”这种到处都是的词会淹没“净利润”这种真正区分答案的词，捞回董监高表。
function termsOf(text, lang) {
  const set = new Set();
  if (lang === 'en') {
    for (const w of (text.toLowerCase().match(/[a-z0-9%$.\-]+/g) || [])) if (w.length > 1) set.add(w);
    return set;
  }
  const s = text.replace(/\s+/g, '');
  for (let i = 0; i < s.length; i++) set.add(s[i]);
  for (let i = 0; i < s.length - 1; i++) set.add(s.slice(i, i + 2));
  return set;
}
// 池内每个词的文档频率 → IDF；懒算并缓存到池对象上（只在首次查询时算一次）
function idfOf(P) {
  if (P._idf) return P._idf;
  const N = P.chunks.length, df = new Map();
  for (const c of P.chunks) for (const t of termsOf(c.context, P.lang)) df.set(t, (df.get(t) || 0) + 1);
  const idf = new Map();
  for (const [t, d] of df) idf.set(t, Math.log(1 + (N - d + 0.5) / (d + 0.5)));
  P._idf = idf;
  return idf;
}
// 命中词占“问题稀有度权重”的比例 → 0..1（越接近 1，问题里真正有区分力的词越被命中）
function kwScore(qTerms, denom, cset, idf) {
  let hit = 0;
  for (const t of qTerms) if (cset.has(t)) hit += idf.get(t);
  return denom > 0 ? hit / denom : 0;
}
function cosSim(a, b) {
  let dot = 0, na = 0, nb = 0;
  for (let i = 0; i < a.length; i++) { dot += a[i] * b[i]; na += a[i] * a[i]; nb += b[i] * b[i]; }
  return dot / (Math.sqrt(na) * Math.sqrt(nb));
}
function euclidSim(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i] - b[i]) * (a[i] - b[i]);
  return 1 - Math.sqrt(s) / 2;
}
// token预估：中文字符×0.9，英文单词×1.3（量级参考，非计费口径）
function estTokens(text, lang) {
  if (lang === 'en') return Math.round(((text.match(/[a-zA-Z0-9%$.\-]+/g) || []).length) * 1.3);
  return Math.round(text.replace(/\s+/g, '').length * 0.9);
}

// 答案抽取：把命中块切成"行"或"句"，挑最像答案的那一条。
// chunk=整块照抄（现状）；line=行级；sentence=句级。行/句比整块精简，避免"答非所问还很长"。
function splitSegments(text, mode) {
  const raw = String(text == null ? '' : text);
  if (mode === 'line') return raw.split(/\n+/).map((s) => s.trim()).filter(Boolean);
  if (mode !== 'sentence') return [raw];
  // 句级：按句末标点切成「句」（硬边界）。含子句标点的句=叙述文字，照旧按换行切；
  // 不含任何子句标点的句=表格区。表格区里的换行只是 PDF 把「标签行」和「数值行」折开的排版折行，
  // 必须并回整行，否则标签段没数字、数字段没标签，两段都拿不到「标签+数值」的双重加分，
  // 于是被别处「标签+数字」齐全的叙述句顶掉（Q09 即此坑：gold 行被折成「…号填 / 列） 119,…」）。
  const CLAUSE_PUNCT = /[，。；！？;]/;
  const out = [];
  for (const sent of raw.split(/(?<=[。；！？!?;])/)) {
    const lines = sent.split(/\n+/).map((s) => s.trim()).filter(Boolean);
    if (CLAUSE_PUNCT.test(sent)) { out.push(...lines); continue; } // 叙述段：切分与原实现逐字一致
    let buf = '';
    for (let i = 0; i < lines.length; i++) {
      buf = buf ? buf + ' ' + lines[i] : lines[i];
      if (STRONG_NUM.test(buf) || i === lines.length - 1) { out.push(buf); buf = ''; }
    }
    if (buf) out.push(buf);
  }
  return out;
}
// 段打分 v2 = 覆盖率 + 「标签↔数值」配对修正：挑出问题真正问的那个指标行/句。
// 财报表把"标签行"和"数值行"分开写，光看词覆盖会挑中带限定词的邻居行，典型四种错：
//   ① 金额量级数字(千分位 / 两位小数 / ≥5位整数)加分 —— 这才像"数值行"
//   ② 只剩年份的表头行("2024年末 2023年末")减分 —— 它没数值，纯表头
//   ③ 派生/限定词(比率·占比·比例 / 扣除 / 非经常性)减分 —— 那是口径变体，不是问题要的原始数；问题本身问了就不减
//   ④ 啰嗦长句(>40字起)轻微打折 —— 避免"答非所问还很长"
// 极短段(标题)仍打折；仍用覆盖率而非绝对命中，避免短标题靠两三个双字词压过真答案。
const STRONG_NUM = /\d{1,3}(?:,\d{3})+(?:\.\d+)?|(?<![A-Za-z0-9.])\d+\.\d+(?!\.\d)|\d{5,}/;
function segScore(seg, qTerms, denom, idf, lang, query = '') {
  const st = termsOf(seg, lang);
  let hit = 0;
  for (const t of qTerms) if (st.has(t)) hit += idf.get(t) || 0;
  const cov = denom > 0 ? hit / denom : 0;
  const strong = STRONG_NUM.test(seg); // 像财务数值（千分位/小数/长整数）
  const noYear = seg.replace(/(19|20)\d{2}/g, '');
  const yearOnly = !strong && /\d/.test(seg) && !/\d/.test(noYear); // 数字只剩年份 → 表头行
  let sc = cov + (strong ? 0.35 : 0) + (yearOnly ? -0.15 : 0);
  if (!/比率|占比|比例/.test(query) && /比率|占比|比例/.test(seg)) sc -= 0.3;
  if (!/扣除/.test(query) && /扣除/.test(seg)) sc -= 0.3;
  if (!/非经常性/.test(query) && /非经常性/.test(seg)) sc -= 0.2;
  sc *= 1 / (1 + Math.max(0, seg.length - 40) / 150); // 长句轻微打折
  return sc * (seg.length >= 8 ? 1 : 0.4);
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8' };
const HIST = path.join(ROOT, 'experiments.jsonl');

// 检索核心：算 top-K + 最终回答。抽成函数，供 /api/search 与 /api/eval 复用（eval 不写历史）
// 从已召回的 top-K 里抽出最终答案（纯计算，不碰模型）。
// 单独拆出来，是为了让评测台能"检索一次、三种答案模式各抽一次"——检索(含重排)最贵，模式只影响抽取，不该重复跑。
// 报表口径（合并 / 母公司）只看块内文字会误判：表头「母公司现金流量表」经常落在上一块里，
// 于是母公司表的数据行（净利润 36.8B）被当成合并口径（92.5B）答出去。
// 做法：沿同一份文档的相邻块往回最多 3 块，取**最近一个**「××报表」标题——它就代表这块所在的章节。
// 只认行首（可带缩进）的标题，不认叙述句里的罗列：审计意见里那句「包括…合并及母公司资产负债表、
// 合并及母公司利润表…」会把整块误判成母公司章节（Q01 就这么被踢出抽取，改答子公司表）。
const REPORT_TITLE = /^[ \t　]*(合并|母公司)[^\n]{0,12}?(现金流量表|利润表|资产负债表|所有者权益变动表)/gm;
function scopeOf(P, ci) {
  if (ci == null) return null;
  for (let j = ci; j >= 0 && j >= ci - 3; j--) {
    const c = P.chunks[j]; if (!c) break;
    const s = String(c.context || '');
    let last = null, m;
    REPORT_TITLE.lastIndex = 0;
    while ((m = REPORT_TITLE.exec(s))) last = m[0];
    if (last) return last.includes('母公司') ? 'parent' : 'consol';
  }
  return null;
}
function inParentScope(h, P) {
  const s = String(h.full || '');
  if (s.includes('母公司')) return true;
  return scopeOf(P, h.ci) === 'parent';
}
// 切块会把一个数拦腰切断（"…净额 92,463," 后面就没字了）。**不拼隔壁块**：父子块按 200 字切片，
// 边界处原文已经丢了，隔壁块开头往往是另一行的数（实测拼出 "92,463,5,412,761.18"），硬拼等于造数。
// 做法：候选阶段优先挑"数字完整"的那条；实在只剩截断的，就把残数字去掉并标省略号，让读者知道这里缺。
function isTruncatedNum(text) {
  const t = String(text).trimEnd();
  if (!/[0-9,]$/.test(t)) return false;
  if (/,$/.test(t)) return true; // 以逗号结尾：千分位被切断（"92,463,"）
  if (/,\d{1,2}$/.test(t)) return true; // "…,69" 这种不足三位的末组：切在千分位中间
  if (/\d{1,3}(?:,\d{3})*$/.test(t)) return false; // 末组是完整三位（"92,463"）
  return false;
}
function cleanTail(text) {
  const t = String(text).trimEnd();
  if (!isTruncatedNum(t)) return t;
  return t.replace(/[0-9][0-9,]*$/, '').trimEnd() + ' …';
}
// 有一种截断是可证的：残片 "92,463," 是全库某处 "92,463,692,168.43" 的前缀。
// 拿"指标名（去空白后）+ 残片"回全库找同一行，找到就把整行数字接上——有前缀相符的证据，不是拼凑。
// 找不到（或残片太短）就退回 cleanTail，把残数去掉并标省略号。
function repairTruncated(text, P) {
  const t = String(text).trimEnd();
  if (!isTruncatedNum(t)) return t;
  const m = t.match(/([0-9][0-9,]*)$/);
  if (!m || m[1].length < 6) return cleanTail(t);
  const frag = m[1];
  const head = t.slice(0, m.index);
  const headNorm = head.replace(/\s+/g, '');
  if (headNorm.length < 6) return cleanTail(t);
  const headTail = headNorm.slice(-10);
  for (const c of P.chunks) {
    const s = String(c.context || '');
    let from = 0;
    while (true) {
      const at = s.indexOf(frag, from);
      if (at < 0) break;
      const before = s.slice(Math.max(0, at - 40), at).replace(/\s+/g, '');
      if (before.endsWith(headTail)) {
        const le = s.indexOf('\n', at);
        const row = (le < 0 ? s.slice(at) : s.slice(at, le)).trim().slice(0, 120);
        if (row.length > frag.length) return head.trimEnd() + ' ' + row;
      }
      from = at + 1;
    }
  }
  return cleanTail(t);
}

// ── 步骤型问题："如何处理 / 怎么排查 / 流程是什么" ──────────────────────────
// 句级抽取在这类问题上必然出丑：标题行「# RB-ETCD-001 etcd 写入延迟告警处置」把问句里的
// 专有名词全占了，覆盖率接近 100%，于是"最终回答"只剩一行标题，正文步骤一个字都没给出来。
// 做法：命中块只要带 Markdown 标题，就把块切成「节」，按节给分并整节返回。
// 判分仍用行级最高分（不让长节靠堆字赢），另加"像步骤"的加分（≥2 条编号/项目符号行）。
const HOWTO_STRICT = /如何|怎么|怎样|咋办|步骤|流程|排查/;
const HOWTO_SOFT = /处置|处理|操作/;
const STEP_LINE = /^\s*(?:\d+[.、)）]|[-*+])\s+/;
// 标题里直接写着"怎么办"的节（步骤/流程/处置/分诊/排查…）优先——这是运维手册的写法惯例
const SECTION_ACTION = /步骤|流程|处置|处理|排查|分诊|操作|应急|恢复|方案/;
const SECTION_APPENDIX = /常见|误判|FAQ|附录|参考|延伸|变更记录|相关文档/;
const MD_HEAD = /^\s{0,3}#{1,6}\s/;
function splitSections(text) {
  const secs = [];
  let cur = { heading: '', body: [] };
  for (const line of String(text == null ? '' : text).split(/\r?\n/)) {
    if (MD_HEAD.test(line)) { secs.push(cur); cur = { heading: line.trim(), body: [] }; }
    else cur.body.push(line);
  }
  secs.push(cur);
  return secs
    .map((s) => ({ heading: s.heading, body: s.body.join('\n').trim() }))
    .filter((s) => s.body.length >= 4) // 只有标题、没有正文的"空节"不参与
    .map((s) => ({ heading: s.heading, body: s.body, text: (s.heading ? s.heading + '\n\n' : '') + s.body }));
}
// 滑窗切块会把一节拦腰切断（500 字窗口 + 100 重叠）。按节回答必须先把同一文档的块接回全文，
// 否则返回的是"## 2. 五分钟分诊"的前半段，第 3 步以后全丢。重叠区用最长后缀=前缀对齐，
// 对不上就换行拼接（宁可有重复，也不丢字）。
function docText(P, title) {
  const base = String(title || '').split('#')[0];
  const items = [];
  P.chunks.forEach((c, i) => {
    const t = String(c.title || '');
    if (t.split('#')[0] !== base) return;
    const n = parseInt(String(t.split('#')[1] || '').trim(), 10);
    items.push({ n: Number.isFinite(n) ? n : i, text: String(c.context == null ? '' : c.context) });
  });
  if (!items.length) return '';
  if (items.length === 1) return items[0].text;
  items.sort((a, b) => a.n - b.n || a.text.length - b.text.length);
  let out = items[0].text;
  for (let i = 1; i < items.length; i++) {
    const nx = items[i].text;
    let k = Math.min(out.length, nx.length, 300);
    for (; k >= 20; k--) if (out.endsWith(nx.slice(0, k))) break;
    out += k >= 20 ? nx.slice(k) : '\n' + nx;
  }
  return out;
}
// 覆盖率：问句词（按 IDF 加权）在段里出现了多少。0~1，不含任何数值/长度修正。
function segCoverage(seg, ctx) {
  const st = termsOf(seg, ctx.lang);
  let hit = 0;
  for (const t of ctx.qTerms) if (st.has(t)) hit += ctx.idf.get(t) || 0;
  return ctx.denom > 0 ? hit / ctx.denom : 0;
}
function bestSection(P, top, ctx, rankPen) {  const pen = rankPen == null ? 0.15 : rankPen;
  const seen = new Set();
  const out = [];
  top.forEach((h, i) => {
    const base = String(h.title || '').split('#')[0];
    if (seen.has(base)) return;
    seen.add(base);
    const text = docText(P, h.title);
    if (!MD_HEAD.test(text)) return; // 没有标题结构的文档（PDF 正文/纯段落）走原逻辑
    for (const sec of splitSections(text)) {
      let best = 0, steps = 0, lines = 0, tableLines = 0;
      for (const line of splitSegments(sec.body, 'line')) {
        if (!line || line.length < 4) continue;
        lines++;
        if (/^\|/.test(line)) tableLines++;
        if (STEP_LINE.test(line)) steps++;
        // 只看"问句词覆盖率"，不加数值加分：本节是讲步骤的，版本号/日期/命令里的数字不该加分
        best = Math.max(best, segCoverage(line, ctx));
      }
      if (!best) continue;
      // 元数据表（键值表格）永远不是"怎么办"的答案：整节都是表格行且没有步骤，直接不参选
      if (steps < 2 && lines && tableLines / lines > 0.6) continue;
      const headHit = sec.heading ? 0.3 * segCoverage(sec.heading, ctx) : 0; // 标题就点中问题主题的节，优先
      const actHit = sec.heading && SECTION_ACTION.test(sec.heading) ? 0.1 : 0;
      // 附录型小节（常见误判/FAQ/参考…）是补充说明，不是"怎么办"的正文，压一头
      const appendix = sec.heading && SECTION_APPENDIX.test(sec.heading) ? -0.25 : 0;
      out.push({
        sc: (best + 0.15 * Math.min(steps, 4) / 4 + headHit + actHit + appendix) / (1 + pen * i),
        text: sec.text, steps, title: h.title, source: h.source, via: h.via, rank: i + 1, ci: h.ci,
      });
    }
  });
  out.sort((a, b) => b.sc - a.sc);
  return out[0] || null;
}
function clipSection(text, max) {
  const t = String(text).trim();
  const n = max == null ? 800 : max;
  if (t.length <= n) return t;
  const cut = t.lastIndexOf('\n', n);
  return (cut > n * 0.5 ? t.slice(0, cut) : t.slice(0, n)).trimEnd() + ' …';
}

function extractFromTop(top, query, P, mode) {
  const idf = idfOf(P);
  const qTerms = [...termsOf(query, P.lang)].filter((t) => idf.has(t));
  const denom = qTerms.reduce((a, t) => a + idf.get(t), 0);
  const junkChunk = (t) => { // 块级碎屑：太短的块 + 页脚"1 / 143" + 纯编号行
    const s = String(t).trim();
    return s.length < 40 || /^\d+\s*\/\s*\d+$/.test(s) || /^\d+\s*[、.．)）]$/.test(s);
  };
  const junkSeg = (t) => { // 段级碎屑：页脚/纯编号/标题行/表格分隔线。这类行是"结构"，不是答案
    const s = String(t).trim();
    return s.length < 4 || /^\d+\s*\/\s*\d+$/.test(s) || /^\d+\s*[、.．)）]$/.test(s) ||
      MD_HEAD.test(s) || // Markdown 标题：章节名几乎命中问句里的全部词，不筛掉就会"答标题"
      /^\|?[\s:|-]*-{3,}[\s:|-]*\|?$/.test(s); // 表格分隔行 |---|---|
  };
  const answerMode = ['chunk', 'line', 'sentence'].includes(mode) ? mode : 'line';
  if (answerMode === 'chunk') {
    const cand = top.find((h) => !junkChunk(h.full)) || top[0];
    return { title: cand.title, source: cand.source, text: cand.full, via: cand.via, rank: top.indexOf(cand) + 1, ci: cand.ci, mode: 'chunk' };
  }
  // 步骤型问题优先按「节」返回：明说"如何/步骤/流程/排查"直接走；只说"处理/操作"的，
  // 要求命中的那一节确实有 ≥2 条步骤行，避免把"处理状态是什么"这类事实问题也拆成步骤。
  if (HOWTO_STRICT.test(String(query)) || HOWTO_SOFT.test(String(query))) {
    const sec = bestSection(P, top, { qTerms, denom, idf, lang: P.lang, query });
    if (sec && (HOWTO_STRICT.test(String(query)) || sec.steps >= 2)) {
      const head = String(sec.text).split('\n')[0].replace(/^#+\s*/, '').trim();
      return { title: sec.title, source: sec.source, text: clipSection(sec.text), via: sec.via, rank: sec.rank, ci: sec.ci, mode: 'section', section: head };
    }
  }
  // 段级抽取：扫 top-K 每块的行/句，挑打分最高的一条；块排名越靠后越打折
  // RANK_PEN=块排名折扣。A/B 实测(茅台15题, recur, α0.5)：0.15→行级53%/句级60%，0(不打折)→行级47%，故保留0.15
  // （n=15，单题差≈6.7pp，属噪声量级，不再细调以免过拟合题库）
  const RANK_PEN = 0.15;
  // 年份串台（Q07）：问题点名年份时，整块年份对不上的块不参与抽取（无年份的块按 docYear 兜底）。
  // 理由：正确候选是财务数据行（行不印年份），而串台块（如审计报告「2024年度…营业收入为…」）整块只含 2024；
  // 若一个"年份对得上"的块存在，就别从"年份对不上"的块里取答案。全都不匹配时退回全部（不乱杀）。
  const qYears = [...new Set((String(query).match(/(?:19|20)\d{2}/g) || []).map(Number))];
  const yearsOf = (t) => { const s = new Set(); const m = String(t).match(/(?:19|20)\d{2}/g) || []; for (const x of m) s.add(+x); return s; };
  const mism = top.map((h) => {
    let cy = yearsOf(h.full);
    if (!cy.size && P.docYear) cy = new Set([P.docYear]);
    return !!(qYears.length && cy.size && ![...cy].some((y) => qYears.includes(y)));
  });
  const anyMatch = mism.some((m) => !m);
  // 口径过滤（Q03）：问题没点名"母公司"时，母公司报表块不作为答案来源（默认要合并口径）。
  // 与年份过滤同构：只有当存在"非母公司"块时才排除；全是母公司块就退回全部（不乱杀）。
  const noParent = !/母公司/.test(String(query));
  const anyConsol = top.some((h) => !inParentScope(h, P));
  // 问"增长/百分比"时（Q08）：答案段里必须有「问句里的词紧跟数字」的标签+数值对。
  // 否则表头段（标签一堆、数值在别的行）会因为标签覆盖高而赢——Q08 的 MR78 段即如此
  // （"分地区 营业收入 营业成本 … 国内 165,423,308,808.24"，数据行是国内不是营业收入）。
  // 一个合格段都没有就退回全部（fail-open）。
  const asksPct = /(增长|百分之|百分比|增减|同比|涨幅|跌幅)/.test(String(query));
  const qBig = [...termsOf(query, P.lang)].filter((t) => t.length >= 2 && !/\d/.test(t));
  const hasPair = (seg) => {
    const s = String(seg).replace(/[\s|｜:：,，]+/g, '');
    return qBig.some((t) => new RegExp(t + '\\d').test(s));
  };
  // 指标全名优先（Q03）：问句点了完整指标名时，答案段必须含它。
  // 「经营活动产生的现金流量净额」和「投资活动产生的现金流量净额」只差两个字，其余 bigram 全同，
  // 覆盖率几乎打平；于是排第 2 的块里只要有一行"投资活动…"，就会把投资额当经营额答出去。
  // 三层回落（含指标+数值 → 含指标 → 全部候选），任何一层为空都不硬杀。
  const metricQ = METRICS.find((x) => String(query).includes(x)) || null;
  const cands = [];
  top.forEach((h, i) => {
    if (qYears.length && anyMatch && mism[i]) return; // 整块年份对不上 → 该块不作为答案来源
    if (noParent && anyConsol && inParentScope(h, P)) return; // 母公司报表块不参与（默认合并口径）
    for (const seg of splitSegments(h.full, answerMode)) {
      if (junkSeg(seg)) continue;
      const sc = segScore(seg, qTerms, denom, idf, P.lang, query) / (1 + RANK_PEN * i);
      cands.push({ sc, text: seg, title: h.title, source: h.source, via: h.via, rank: i + 1, ci: h.ci });
    }
  });
  const metricCands = metricQ ? cands.filter((c) => String(c.text).includes(metricQ)) : [];
  const metricNumCands = metricCands.filter((c) => STRONG_NUM.test(c.text) && !isTruncatedNum(c.text));
  const base = metricNumCands.length ? metricNumCands : (metricCands.length ? metricCands : cands);
  const pairCands = asksPct && qBig.length ? base.filter((c) => hasPair(c.text)) : [];
  const pool = pairCands.length ? pairCands : base;
  pool.sort((a, b) => b.sc - a.sc);
  let best = pool[0] || null;
  if (!best) { const c = top.find((h) => !junkChunk(h.full)) || top[0]; best = { text: c.full, title: c.title, source: c.source, via: c.via, rank: top.indexOf(c) + 1, ci: c.ci }; }
  const text = answerMode === 'chunk' ? best.text : repairTruncated(best.text, P);
  return { title: best.title, source: best.source, text, via: best.via, rank: best.rank, ci: best.ci, mode: answerMode };
}

// 归因规则链：把"答案错了"这个症状，追到"是哪一步出的问题"，并给一句能照做的建议。
// 顺序=从后往前追：先判答案对不对 → 再回溯到抽取/排序/重排/召回/切块/数据。供 /api/explain 的"分步演示"用。
function diagnose(d) {
  const { reject, gold, goldRank = 0, goldRankAfter = 0, topK = 5, reranked, ansOk, ansLen = 0, bestSv = 0, top1IsGold, fallback = false, reason = '' } = d;
  const has = Array.isArray(gold) && gold.length > 0;
  if (reject) {
    return fallback
      ? { level: 'ok', stage: null, msg: `这题本来就该「没有合适答案」，系统正确地回了「暂无合适答案」${reason ? '（' + reason + '）' : ''}。` }
      : { level: 'bad', stage: 'recall', msg: `这题本来就该「没有合适答案」，但系统还是硬答了（最相关块相似度 ${bestSv}，没触发兜底）→ 库里恰好有相似的字面词。这类"库里其实没有、但字面像"的题，纯靠相似度分不开，是幻觉检测的难题。` };
  }
  if (!has) return { level: 'ok', stage: null, msg: '没有配标准答案，这里只展示链路；想要归因，请从上面选一道「例题」再演示。' };
  if (goldRank === 0) return { level: 'bad', stage: 'chunk', msg: '正确原文没出现在任何块里 → 问题出在 ①切块 / 数据源：答案被切碎、丢失，或根本没导入。' };
  if (goldRank > topK) return { level: 'bad', stage: 'recall', msg: `正确原文排第 ${goldRank} 名，掉在 Top-${topK} 之外 → 问题出在 ③召回：调大 TopK，或调 alpha 偏向更有效的一侧。` };
  if (!ansOk) {
    if (reranked && (goldRankAfter === 0 || goldRankAfter > goldRank)) return { level: 'bad', stage: 'rerank', msg: `重排把正确块从第 ${goldRank} 名压到第 ${goldRankAfter || 'Top-K 外'} → ④重排这次帮了倒忙，关掉它反而更好。` };
    if (goldRank === 1) return { level: 'bad', stage: 'extract', msg: '正确块已经是第 1 名，但答案没取对 → 问题出在 ⑤⑥抽取：换答案模式（整块/行/句），或该块数值格式特殊。' };
    return { level: 'warn', stage: 'rank', msg: `正确块在第 ${goldRank} 名、没排第 1${top1IsGold === false ? '（被第 1 名顶了位置——去③里看第 1 名那块像不像页眉/表格污染）' : ''} → 排序没把最相关的放最前：调 alpha，或加排重排。` };
  }
  if (ansLen > 150) return { level: 'warn', stage: 'extract', msg: `答案是对的，但偏长（${ansLen} 字）→ 想要精简就换成句级/行级抽取。` };
  return { level: 'ok', stage: null, msg: `链路正常：正确块被召回（第 ${goldRank} 名）、答案也取对了。` };
}

// 委婉兜底：能"有把握"判定库里没有这条信息时，回一句人话，而不是硬凑一个答案。
// 三条确定性规则，拿不准就放行（宁可不拦，不可误拦）：
//   ① 时间越界：库声明的覆盖年份(P.years)里没有题目问的年份（如拿2026问只到2024的年报库）
//   ② 置信过低：最相关块相似度 < 0.45（粗兜底）
//   ③ 实体+指标同块共现 0 次：问句在年份前点名了非本库主体（苹果公司/大麦网/五粮液），
//      且召回块里没有任何一段同时出现该实体和所问指标 → 判定"库里没有这条"。
//      为什么不用"关键词 0 命中"：同形异义会骗过它（"大麦"是酿酒原料，也是大麦网）；
//      要求"实体与指标同块"才能把"字面像"和"真答得上"分开（离线 19 例实测：13 正例全部有共现、
//      5 个负例全部 0 次；而相似度阈值分不开——Q15 的 0.5434 比最弱正例 Q07 的 0.4908 还高）。
const FALLBACK_TEXT = '抱歉，我在现有资料里没有找到能回答这个问题的内容。您可以换个说法，或补充更多信息（例如具体年份、公司或指标名称）。';
// 财报常见指标词表（长词优先，避免"利润"先把"利润总额"截断）。命中不了就放行，不硬猜。
const METRICS = [
  '经营活动产生的现金流量净额', '加权平均净资产收益率', '归属于上市公司股东的净利润',
  '营业总收入', '营业收入', '利润总额', '净利润', '现金流量净额', '每股收益', '净资产收益率',
  '总资产', '净资产', '董事会', '会计师事务所', '现金红利', '研发费用', '营业成本', '毛利率',
  '碳排放', '员工人数', '分红', '派息', '利润',
];
// 问句"年份之前"点名的非本库主体；返回 null = 不拦（没点名 / 点的就是本库主体 / 无法判定）
function foreignSubject(query, P) {
  const al = P.entity;
  if (!al || !al.length) return null; // 该库未声明主体 → 不做这条
  const m = String(query).match(/^(.*?)(?:19|20)\d{2}/); // 第一个年份之前的部分
  if (!m) return null; // 没有年份 → 无法可靠切出主体，放行
  const subj = m[1].replace(/\s+/g, '')
    .replace(/^(?:报告期内|本报告期|报告期|年度内|年内)/, '')
    .replace(/的$/, '');
  if (!subj) return null; // "2023年的营业收入是多少" 这类没点名主体 → 放行
  if (al.some((a) => subj.includes(a))) return null; // 本库主体（茅台/贵州茅台/茅台酒）
  if (/^(?:本)?(?:公司|集团)$/.test(subj)) return null; // "公司/本公司" 自指
  return subj;
}
function noAnswerGate(query, P, bestSv, top = []) {
  const yrs = (String(query).match(/(19|20)\d{2}/g) || []).map(Number);
  if (P.years && P.years.length && yrs.length && !yrs.some((y) => P.years.includes(y))) {
    return `问题问到 ${[...new Set(yrs)].join('/')} 年，但本库只收录 ${P.years.join('/')} 年`;
  }
  if (bestSv < 0.45) return `最相关的资料相似度只有 ${bestSv}（低于 0.45），库里很可能没有对应内容`;
  const subj = foreignSubject(query, P);
  if (subj) {
    const metric = METRICS.find((x) => String(query).includes(x));
    if (metric && !top.some((h) => h.full.includes(subj) && h.full.includes(metric))) {
      return `问题问的是「${subj}」，但召回的资料里没有同时出现「${subj}」和「${metric}」的段落（实体+指标同块共现 0 次）`;
    }
  }
  return null;
}
// 统一"出答案"入口：先过兜底闸门，再走抽取。保证 /api/search、/api/explain、/api/eval 三处口径一致。
function decideAnswer({ query, P, top, mode }) {
  const bestSv = top.length ? Math.max(...top.map((h) => h.sv)) : 0;
  const reason = noAnswerGate(query, P, +bestSv.toFixed(4), top);
  if (reason) return { title: '(暂无合适答案)', source: '', text: FALLBACK_TEXT, rank: 0, mode, fallback: true, reason };
  return extractFromTop(top, query, P, mode);
}

async function computeSearch({ query = '', topK = 5, alpha = 0.7, metric = 'cosine', pool = 'trial', method = 'para', mode = 'line', rerank = false, explain = false, trace = false, gold = null }) {
  if (!POOLS[pool]) throw new Error('未知库');
  const P = getPool(pool, POOLS[pool].methods ? method : undefined);
  const t0 = Date.now();
  const ex = await getExtractor(P.model);
  const qv = Array.from((await ex(query, { pooling: 'mean', normalize: true })).data);
  const simFn = metric === 'euclid' ? euclidSim : cosSim;
  const idf = idfOf(P);
  const qTerms = [...termsOf(query, P.lang)].filter((t) => idf.has(t));
  const denom = qTerms.reduce((a, t) => a + idf.get(t), 0);
  // 年份感知（只罚不奖）：问题点名了年份时，若某块的"年份集合"与问题年份无交集 → 降权。
  // 无年份的块按库的 docYear 记（本库=2024年报：账本每一行没印年份，年份在页眉）。
  // 只罚不奖——避免"含该年份就加分"把 Q09 这类正确但无年份的块挤下去。
  const qYears = [...new Set((String(query).match(/(?:19|20)\d{2}/g) || []).map(Number))];
  const yearsOf = (t) => { const s = new Set(); const m = String(t).match(/(?:19|20)\d{2}/g) || []; for (const x of m) s.add(+x); return s; };
  const YEAR_PENALTY = 0.2;
  const ks = P.chunks.map((c) => kwScore(qTerms, denom, termsOf(c.context, P.lang), idf));
  const vs = P.chunks.map((v, i) => simFn(qv, P.vecs[i]));
  const norm = (arr) => {
    const mn = Math.min(...arr), mx = Math.max(...arr);
    return arr.map((v) => (mx === mn ? 0 : (v - mn) / (mx - mn)));
  };
  const nk = norm(ks), nv = norm(vs);
  // 意图项（排序层）：让"召回排序"和"抽取"用同一套问句意图，否则会出现
  // "答案抽对了、但正确块排第 3"的 hit@1 假失败（Q03/Q08）。
  // 与抽取层的硬过滤不同，这里只做软加减分，永远不会把某个块排除掉（fail-open）。
  // ① 口径：问句没点名"母公司"，且库里确实存在非母公司块 → 含"母公司"的块降权（默认合并口径）。
  const noParentQ = !/母公司/.test(String(query));
  const hasConsolChunk = P.chunks.some((c) => !String(c.context).includes('母公司'));
  // ② 答案形态（行级）：问"增长/百分之"（Q08）或问"多少"（Q03/Q09）时，
  //    要求「问句片段与数字出现在同一行」才加权——即"指标名 + 数值"的数据行。
  //    为什么不用 bigram 直接贴数字：Q09 问"利润总额"，"未分配利润 115,219..." 会被
  //    "利润"误命中，把别的指标当成答案行。行级 + 3 字以上片段可排除这种蹭分。
  //    为什么要行级：Q03 的 MR66 整段是"××变动原因说明"，复述了指标名却一个数字都没有。
  const askPctQ = /(增长|百分之|百分比|增减|同比|涨幅|跌幅)/.test(String(query));
  const askValueQ = /(多少|金额|数额|几何)/.test(String(query));
  const qPhrases = (() => {
    const base = String(query).replace(/\s+/g, '');
    const set = new Set();
    for (let n = 3; n <= 8; n++) {
      for (let i = 0; i + n <= base.length; i++) {
        const s = base.slice(i, i + n);
        if (!/\d/.test(s)) set.add(s);
      }
    }
    return [...set];
  })();
  const hasMetricLine = (seg) => String(seg).split(/\n+/).some((ln) => /\d/.test(ln) && qPhrases.some((t) => ln.includes(t)));
  const PARENT_PENALTY = 0.1, FORM_BOOST = 0.1;
  // 指标全名加权（Q03）：「经营活动产生的现金流量净额」与「投资活动…」只差两个字，向量分几乎打平
  // （0.9524 vs 0.9471），不加这一项 Top1 会落到不含"经营"的整表块。加 0.1 让"排序"和"抽取"用同一口径。
  const METRIC_BOOST = Number(process.env.METRIC_BOOST ?? 0.1);
  const metricName = METRICS.find((x) => String(query).includes(x)) || null;
  const k = Math.max(1, Math.min(20, topK));
  const all = P.chunks.map((c, i) => {
    // 父子块：检索命中的是子块，展示与计费按父段（检得准、给得全）
    const shown = (method === 'child' && P.methods && P.parents && P.parents[c.parent])
      ? { title: P.parents[c.parent].title, context: P.parents[c.parent].context, via: c._id }
      : { title: c.title, context: c.context, via: null };
    const chars = shown.context.length;
    // 标题后缀块ID：同名块（如茅台年报#MP3）靠它区分，否则Top1列全一个样
    const tag = c._id && c._id.includes('#') ? '#' + c._id.split('#').pop() : '';
    const fullTitle = shown.title + tag;
    let eff = yearsOf(shown.context);
    if (!eff.size && P.docYear) eff = new Set([P.docYear]);
    const yearTerm = (qYears.length && eff.size && ![...eff].some((y) => qYears.includes(y))) ? -YEAR_PENALTY : 0;
    const parentTerm = (noParentQ && hasConsolChunk && (String(shown.context).includes('母公司') || scopeOf(P, i) === 'parent')) ? -PARENT_PENALTY : 0;
    const pctTerm = ((askPctQ || askValueQ) && hasMetricLine(shown.context)) ? FORM_BOOST : 0;
    const metricTerm = (metricName && String(shown.context).includes(metricName)) ? METRIC_BOOST : 0;
    return {
      title: fullTitle.length > 40 ? fullTitle.slice(0, 40) + '…' : fullTitle,
      score: +(alpha * nv[i] + (1 - alpha) * nk[i] + yearTerm + parentTerm + pctTerm + metricTerm).toFixed(4),
      sv: +vs[i].toFixed(4), sk: +ks[i].toFixed(4),
      chars, tokens: estTokens(shown.context, P.lang),
      snippet: shown.context.slice(0, 400),
      full: shown.context,
      via: shown.via,
      ci: i,
      source: c.source || shown.title,
    };
  }).sort((a, b) => b.score - a.score);
  const top = all.slice(0, k);
  // 第二段重排（可选，默认关）：把 top-K 候选连同问题喂给交叉编码器，按新相关性分重排。
  // 只改顺序：score/sv/sk 仍是双塔分（跨轮可比），新增 rr = 重排分（当轮可比）。
  // 抽取阶段读的是这里的顺序，所以重排会直接影响最终答案取哪一行。
  // 实测（茅台15题，recur α=0.5 sentence）：Hit@1 13/13 → 9/13、MRR 1.000 → 0.833、
  // 答对 15/15 → 14/15（Q09 被压到第 3 名并答错），交叉编码器"自信排错"。
  // 故默认关，作为"多一种排查方法"摆出来，不作为默认推荐。
  let reranked = false, preRerank = null;
  if (rerank) {
    preRerank = top.map((h) => ({ title: h.title, score: h.score, sv: h.sv }));
    const scores = await rerankScores(query, top.map((h) => h.full));
    top.forEach((h, i) => { h.rr = +scores[i].toFixed(4); });
    top.sort((a, b) => b.rr - a.rr);
    reranked = true;
  }
  const totalTokens = top.reduce((a, h) => a + h.tokens, 0);
  const ms = Date.now() - t0;
  // 时间错位拦截：问题年份超出本池覆盖（如拿2025问2024年报库）
  let timeWarn = null;
  if (P.years) {
    const m = query.match(/(19|20)\d{2}/);
    if (m && !P.years.includes(+m[0])) {
      timeWarn = `问题问的是${m[0]}年，但本库只覆盖${P.years.join('、')}年数据（如2024年报无2025全年数）。以下结果仅供参考，不要当${m[0]}年答案。`;
    }
  }
  // 最终回答：chunk=整块照抄；line/sentence=在命中块里挑最像答案的一行/一句（抽取式，非大模型生成）
  const answerMode = ['chunk', 'line', 'sentence'].includes(mode) ? mode : 'line';
  const answer = decideAnswer({ query, P, top, mode: answerMode });
  const out = { query, topK: k, alpha, metric, pool, method: POOLS[pool].methods ? method : '-', poolName: P.name, ms, poolSize: P.chunks.length, totalTokens, top, timeWarn, answer, mode: answer.mode || answerMode, rerank: reranked, fallback: !!answer.fallback, fallbackReason: answer.reason || null };
  // 可视化页（viz.html）：额外吐回「问句词 → 命中块」的真实命中关系 + 全库分数分布。
  // 只给关键词腿的逐词归因——向量分是整段语义相似度，没有逐词解释，硬拆就是编数据。
  if (trace) {
    const terms = [...new Set(qTerms)].filter((t) => t.length >= 2)
      .map((t) => ({ t, idf: +idf.get(t).toFixed(3) }))
      .sort((a, b) => b.idf - a.idf).slice(0, 30);
    out.trace = {
      terms,
      scores: all.map((h) => +h.score.toFixed(4)),
      hits: top.map((h) => {
        const ct = termsOf(h.full, P.lang);
        return { title: h.title, hit: qTerms.filter((t) => t.length >= 2 && ct.has(t)).sort((a, b) => idf.get(b) - idf.get(a)) };
      }),
      lengths: top.map((h) => h.chars),
    };
  }
  // 分步演示：额外吐回每一步的中间量（全榜排名、正确块名次、重排前后顺序、拼给模型的原文），供前端逐步展示。
  if (explain) {
    const nm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
    const gs = (gold || []).map(nm);
    const isGoldText = (t) => gs.length > 0 && gs.some((g) => nm(t).includes(g));
    // 召回名次：在"全榜"(all，未截断、未重排)里找正确块，0=没进候选
    let goldRank = 0;
    if (gs.length) { const gi = all.findIndex((h) => isGoldText(h.full)); goldRank = gi >= 0 ? gi + 1 : 0; }
    const inTop = goldRank >= 1 && goldRank <= k;
    let goldRankAfter = 0;
    if (reranked && inTop) { const gi = top.findIndex((h) => isGoldText(h.full)); goldRankAfter = gi >= 0 ? gi + 1 : 0; }
    // 切块长度直方图：看当前切法产出什么形状的块
    const bounds = [0, 100, 200, 300, 500, 800, Infinity];
    const labels = ['<100', '100-200', '200-300', '300-500', '500-800', '800+'];
    const hist = labels.map((label) => ({ label, count: 0 }));
    let sumLen = 0;
    for (const c of P.chunks) { const L = c.context.length; sumLen += L; for (let bi = 0; bi < labels.length; bi++) if (L >= bounds[bi] && L < bounds[bi + 1]) { hist[bi].count++; break; } }
    out.explain = {
      gold: gold || null, goldRank, goldRankAfter, goldInTop: inTop,
      chunk: {
        total: P.chunks.length, avgChars: Math.round(sumLen / P.chunks.length), hist,
        method: POOLS[pool].methods ? method : '-',
        methodDesc: (POOLS[pool].methods && POOLS[pool].methods[method]) || POOLS[pool].chunkRule || '',
      },
      embed: { model: P.model, dim: P.vecs[0] ? P.vecs[0].length : 0 },
      retrieve: {
        alpha, topK: k,
        ranked: all.slice(0, 20).map((h, i) => ({ rank: i + 1, title: h.title, sv: h.sv, sk: h.sk, score: h.score, chars: h.chars, isGold: goldRank === i + 1 })),
      },
      rerank: reranked
        ? { enabled: true, goldRankAfter, before: preRerank.map((h, i) => ({ rank: i + 1, title: h.title })), after: top.map((h, i) => ({ rank: i + 1, title: h.title, rr: h.rr, isGold: isGoldText(h.full) })) }
        : { enabled: false },
      assemble: { chars: top.reduce((a, h) => a + h.chars, 0), tokens: totalTokens, parts: top.map((h, i) => ({ rank: i + 1, title: h.title, text: h.full, isGold: isGoldText(h.full) })) },
    };
  }
  return out;
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (url.pathname === '/api/pools' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(Object.entries(POOLS).map(([id, p]) => ({ id, name: p.name, chunkRule: p.chunkRule, methods: p.methods === true ? METHODS : (p.methods || null) }))));
      return;
    }
    if (url.pathname === '/api/pool-chunks' && req.method === 'GET') {
      const pool = url.searchParams.get('pool');
      const method = url.searchParams.get('method');
      if (!POOLS[pool]) { res.writeHead(400); res.end(JSON.stringify({ error: '未知库: ' + pool })); return; }
      const P = getPool(pool, POOLS[pool].methods ? (method || 'recur') : undefined);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ pool, method, chunks: P.chunks.map((c, i) => ({ i, id: c._id || `chunk_${i}`, title: c.title, chars: c.context ? c.context.length : 0, text: c.context, source: c.source })) }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/apply') {
      // 应用切分：向量就绪直接返回；缺失则起后台任务现切现算，前端轮询/api/job看进度条
      let body = '';
      for await (const ch of req) body += ch;
      const { pool = 'trial', method = 'para' } = JSON.parse(body || '{}');
      if (!POOLS[pool]) throw new Error('未知库');
      // 按需现切：各池缺向量时起后台任务现切（trial/moutai；tatqa等锁池无builder，常驻）
      const BUILDERS = {
        trial: { script: 'methods_trial.cjs', cwd: ROOT, chunks: (m) => `chunks_trial_${m}.json`, vecs: (m) => `emb_trial_${m}.json`, dir: ROOT },
        moutai: { script: 'methods_moutai.cjs', cwd: PDFD, chunks: (m) => `chunks_moutai_${m}.json`, vecs: (m) => `emb_moutai_${m}.json`, dir: PDFD },
      };
      const bd = BUILDERS[pool];
      const needBuild = bd &&
        (!fs.existsSync(path.join(bd.dir, bd.chunks(method))) ||
         !fs.existsSync(path.join(bd.dir, bd.vecs(method))));
      if (needBuild) {
        const id = 'job_' + Date.now().toString(36);
        jobs[id] = { status: 'running', done: 0, total: 0, pool, method, error: null };
        const { spawn } = require('child_process');
        const child = spawn(process.execPath, [bd.script, method], { cwd: bd.cwd });
        let buf = '';
        child.stdout.on('data', (d) => {
          buf += d.toString();
          // 进度行如 "  recur 300/703 ..." 或首行 "recur: 703块"
          let m = buf.match(/(\d+)\/(\d+)\s*(已用|，|$)/) || buf.match(/(\d+)\/(\d+)/);
          const total = buf.match(/(\d+)块，已有\d*/);
          const j = jobs[id];
          if (!j) return;
          if (total) j.total = +total[1];
          if (m) { j.done = +m[1]; if (!j.total) j.total = +m[2]; }
          buf = buf.slice(-200);
        });
        child.on('error', (e) => { if (jobs[id]) { jobs[id].status = 'error'; jobs[id].error = e.message; } });
        child.on('close', (code) => {
          const j = jobs[id];
          if (!j) return;
          if (code !== 0) { j.status = 'error'; j.error = '现切进程退出码' + code; return; }
          try {
            delete cache[pool + ':' + method];
            const P = getPool(pool, method);
            const avg = Math.round(P.chunks.reduce((a, c) => a + c.context.length, 0) / P.chunks.length);
            j.status = 'done'; j.done = j.total || P.chunks.length; j.total = P.chunks.length;
            j.result = { ok: true, pool, method, chunks: P.chunks.length, avgChars: avg };
          } catch (e) { j.status = 'error'; j.error = e.message; }
        });
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ job: id }));
        return;
      }
      const P = getPool(pool, POOLS[pool].methods ? method : undefined);
      const avg = Math.round(P.chunks.reduce((a, c) => a + c.context.length, 0) / P.chunks.length);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, pool, method: POOLS[pool].methods ? method : '-', chunks: P.chunks.length, avgChars: avg }));
      return;
    }
    if (url.pathname === '/api/job' && req.method === 'GET') {
      const id = url.searchParams.get('id') || '';
      const j = jobs[id];
      if (!j) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '任务不存在' })); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(j));
      return;
    }
    if (url.pathname === '/api/golden' && req.method === 'GET') {
      // 分步演示的例题清单（含标准答案，用于归因）
      const pool = url.searchParams.get('pool') || 'moutai';
      const gfile = path.join(ROOT, 'eval', `golden_${pool}.json`);
      const items = fs.existsSync(gfile)
        ? JSON.parse(fs.readFileSync(gfile, 'utf8')).items.map((it) => ({ id: it.id, q: it.q, gold: it.gold || [], reject: !!it.reject }))
        : [];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ pool, items }));
      return;
    }
    // 分步演示：跑「一条查询」，吐回每一步的中间量 + 归因（不写历史）
    if (req.method === 'POST' && url.pathname === '/api/explain') {
      let body = '';
      for await (const ch of req) body += ch;
      const p = JSON.parse(body || '{}');
      const pool = p.pool || 'moutai';
      if (!POOLS[pool]) throw new Error('未知库');
      let gold = null, reject = false, qid = null, query = String(p.query || '').trim();
      if (p.id) {
        const gfile = path.join(ROOT, 'eval', `golden_${pool}.json`);
        if (!fs.existsSync(gfile)) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '该库没有评测集：' + gfile })); return; }
        const it = JSON.parse(fs.readFileSync(gfile, 'utf8')).items.find((x) => x.id === p.id);
        if (!it) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '题号不存在：' + p.id })); return; }
        gold = it.gold || []; reject = !!it.reject; qid = it.id; query = it.q;
      }
      if (!query) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '缺少问题' })); return; }
      const method = POOLS[pool].methods ? (p.method || Object.keys(POOLS[pool].methods)[0]) : undefined;
      const out = await computeSearch({ query, topK: p.topK || 5, alpha: p.alpha != null ? +p.alpha : 0.5, metric: p.metric || 'cosine', pool, method, mode: p.mode || 'sentence', rerank: !!p.rerank, explain: true, gold });
      const nm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
      const answerText = out.answer ? out.answer.text || '' : '';
      const bestSv = Math.max(0, ...out.top.map((h) => h.sv));
      const gs = (gold || []).map(nm);
      const ansOk = reject ? !!out.answer.fallback : gs.some((g) => nm(answerText).includes(g));
      const ranked0 = out.explain.retrieve.ranked[0];
      out.diagnosis = diagnose({ reject, gold, goldRank: out.explain.goldRank, goldRankAfter: out.explain.goldRankAfter, topK: out.topK, reranked: out.rerank, ansOk, ansLen: nm(answerText).length, bestSv: +bestSv.toFixed(4), top1IsGold: ranked0 ? ranked0.isGold : null, fallback: !!out.answer.fallback, reason: out.answer.reason || '' });
      out.qid = qid; out.reject = reject; out.ansOk = ansOk; out.bestSv = +bestSv.toFixed(4); out.answerLen = nm(answerText).length;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
      return;
    }
    // 可视化页：问句词 → 命中块的真实关键词命中 + 全库分数分布（不写历史）
    if (req.method === 'POST' && url.pathname === '/api/trace') {
      let body = '';
      for await (const ch of req) body += ch;
      const p = JSON.parse(body || '{}');
      const pool = p.pool || 'moutai';
      if (!POOLS[pool]) throw new Error('未知库');
      const query = String(p.query || '').trim();
      if (!query) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '缺少问题' })); return; }
      const method = POOLS[pool].methods ? (p.method || 'recur') : undefined;
      const out = await computeSearch({ query, topK: p.topK || 5, alpha: p.alpha != null ? +p.alpha : 0.5, metric: p.metric || 'cosine', pool, method, mode: p.mode || 'sentence', trace: true });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/search') {
      let body = '';
      for await (const ch of req) body += ch;
      const params = JSON.parse(body || '{}');
      if (!String(params.query || '').trim()) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: '请先输入问题' }));
        return;
      }
      const out = await computeSearch(params);
      // top1sv记原始向量分：混合分是归一化逼出来的，第一名恒为1.0，无信息量
      const rec = { time: new Date().toISOString(), pool: out.pool, method: out.method, q: out.query.slice(0, 30), topK: out.topK, alpha: out.alpha, metric: out.metric, rerank: out.rerank, top1: out.top[0].title.slice(0, 20), top1s: out.top[0].score, top1sv: out.top[0].sv, ms: out.ms, tokens: out.totalTokens };
      fs.appendFileSync(HIST, JSON.stringify(rec) + '\n'); // 每次查询自动落表
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
      return;
    }
    // 网页评测台：跑 golden 集，返回每个配置(方法×alpha×答案模式)的分数 + 逐题明细
    if (req.method === 'POST' && url.pathname === '/api/eval') {
      let body = '';
      for await (const ch of req) body += ch;
      const { pool = 'moutai', methods = ['para'], alphas = [0.5], modes = ['sentence'], topK = 5, metric = 'cosine', rerank = false, job = false } = JSON.parse(body || '{}');
      if (!methods.length || !alphas.length || !modes.length) { res.writeHead(400, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '请至少各勾一项' })); return; }
      const gfile = path.join(ROOT, 'eval', `golden_${pool}.json`);
      if (!fs.existsSync(gfile)) { res.writeHead(404, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ error: '该库没有评测集：' + gfile })); return; }
      const golden = JSON.parse(fs.readFileSync(gfile, 'utf8')).items;
      const nm = (s) => String(s == null ? '' : s).replace(/\s+/g, ''); // 去所有空白再比数字，避免"88,148"与"88, 148"对不上
      const totalSteps = methods.length * alphas.length * golden.length; // 进度按"检索次数"计：比按格子细，重排时也能平滑推进
      const runEval = async (onStep) => {
        const cells = [];
        // 关键提速：检索(含重排)最贵，且与答案模式无关——同一(方法,alpha)只检索一次，
        // 三种答案模式共用这份 top-K，只各抽一次答案（纯计算）。630 次 → 210 次（省 2/3）。
        for (const method of methods) for (const alpha of alphas) {
          const P = getPool(pool, POOLS[pool].methods ? method : undefined);
          const perQ = [];
          for (const it of golden) {
            try {
              const r = await computeSearch({ query: it.q, topK, alpha, metric, pool, method, mode: modes[0], rerank });
              perQ.push({ it, top: r.top, sv: Math.max(0, ...r.top.map((h) => h.sv)), ms: r.ms, err: null });
            } catch (e) { perQ.push({ it, top: [], sv: 0, ms: 0, err: e.message }); }
            if (onStep) onStep();
            await new Promise((r) => setImmediate(r)); // 让出事件循环：否则同步计算把 /api/job 轮询全堵到评测结束，进度条不动
          }
          for (const mode of modes) {
            const rows = perQ.map(({ it, top, sv, err, ms }) => {
              let hitRank = 0, ansOk = false, ansLen = 0, said;
              try {
                if (err) throw new Error(err);
                const texts = top.map((h) => nm(h.full));
                const ans = decideAnswer({ query: it.q, P, top, mode });
                ansLen = nm(ans.text).length;
                said = ans.text.slice(0, 60);
                const gs = (it.gold || []).map(nm);
                if (it.reject) { ansOk = !!ans.fallback; hitRank = 0; } // 无答案题没有可命中的原文，不计入检索命中
                else { const ri = texts.findIndex((t) => gs.some((g) => t.includes(g))); hitRank = ri >= 0 ? ri + 1 : 0; ansOk = !ans.fallback && gs.some((g) => nm(ans.text).includes(g)); }
              } catch (e) { said = 'ERR:' + e.message; }
              return { id: it.id, q: it.q, hitRank, ansOk, ansLen, sv, ms, said, reject: !!it.reject };
            });
            const n = rows.length, pct = (x) => Math.round((x / n) * 100);
            // 检索指标(Hit@1/Hit@K/MRR)只在「有标准答案」的题上算：无答案题没有可命中的原文，
            // 混进分母只会虚高(算命中)或虚低(算未命中)；它们只体现在 ansAcc(含答率)。
            const ansRows = rows.filter((r) => !r.reject), nAns = ansRows.length;
            const pctA = (x) => (nAns ? Math.round((x / nAns) * 100) : 0);
            cells.push({
              method, alpha, mode, n, nAns, rerank,
              hit1: pctA(ansRows.filter((r) => r.hitRank === 1).length),
              hitK: pctA(ansRows.filter((r) => r.hitRank >= 1).length),
              mrr: +(ansRows.reduce((a, r) => a + (r.hitRank ? 1 / r.hitRank : 0), 0) / (nAns || 1)).toFixed(3),
              ansAcc: pct(rows.filter((r) => r.ansOk).length),
              shortAcc: pct(rows.filter((r) => r.ansOk && r.ansLen <= 150).length),
              avgLen: Math.round(rows.reduce((a, r) => a + r.ansLen, 0) / n),
              avgMs: Math.round(rows.reduce((a, r) => a + (r.ms || 0), 0) / n),
              rows,
            });
          }
        }
        return { pool, topK, metric, rerank, cells };
      };
      // 异步模式：起后台任务、前端轮询 /api/job 看进度条（配置多+开重排时动辄几分钟，同步等会像卡死）
      if (job) {
        const id = 'eval_' + Date.now().toString(36);
        jobs[id] = { status: 'running', done: 0, total: totalSteps, kind: 'eval', error: null, result: null };
        runEval(() => { jobs[id].done++; })
          .then((r) => { jobs[id].status = 'done'; jobs[id].result = r; })
          .catch((e) => { jobs[id].status = 'error'; jobs[id].error = e.message; });
        res.writeHead(202, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ job: id, total: totalSteps }));
        return;
      }
      const result = await runEval(null);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(result));
      return;
    }
    if (url.pathname === '/api/runs' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(fs.existsSync(HIST) ? fs.readFileSync(HIST, 'utf-8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []));
      return;
    }
    if (url.pathname === '/api/runs' && req.method === 'DELETE') {
      // 清空历史记录（experiments.jsonl 清零，文件保留）
      fs.writeFileSync(HIST, '');
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method === 'POST' && (url.pathname === '/api/import' || url.pathname === '/api/import_texts')) {
      // 本地导入两种姿势：①填本机目录（服务端读文件）；②页面点选目录（浏览器读内容POST过来，跨机器也行）
      // 统一：txt/md，500字滑窗100重叠，<50字丢弃；限制50文件/合计5MB
      let body = '';
      for await (const ch of req) body += ch;
      const parsed = JSON.parse(body || '{}');
      let files = [];
      if (url.pathname === '/api/import_texts') {
        if (!Array.isArray(parsed.files) || !parsed.files.length) throw new Error('没收到文件，请重新选择目录');
        files = parsed.files
          .filter((f) => /\.(txt|md)$/i.test(f.name || ''))
          .slice(0, 50)
          .map((f) => ({ name: (f.name || '未命名').split('/').pop(), text: String(f.text || '') }));
        if (!files.length) throw new Error('所选目录里没有 .txt/.md 文件（PDF请先转成文本再导）');
      } else {
        const { dir = '' } = parsed;
        if (!dir.trim() || !fs.existsSync(dir) || !fs.statSync(dir).isDirectory()) throw new Error('目录不存在，请填本机文件夹完整路径');
        files = fs.readdirSync(dir).filter((f) => /\.(txt|md)$/i.test(f)).slice(0, 50)
          .map((f) => ({ name: f, text: fs.readFileSync(path.join(dir, f), 'utf-8') }));
        if (!files.length) throw new Error('目录里没有 .txt/.md 文件（PDF请先转成文本再导）');
      }
      const total = files.reduce((a, f) => a + f.text.length, 0);
      if (total > 5 * 1024 * 1024) throw new Error('文件合计超5MB，先拆小再导');
      const chunks = [];
      for (const { name, text } of files) {
        for (let s = 0, k = 0; s < text.length; s += 400, k++) {
          const part = text.slice(s, s + 500).trim();
          if (part.length < 50) continue;
          chunks.push({ title: `${name}#${k}`, context: part });
        }
      }
      const crypto = require('crypto');
      const idSeed = url.pathname === '/api/import_texts'
        ? files.map((f) => f.name + ':' + f.text.length).join('|')
        : parsed.dir;
      const id = 'custom_' + crypto.createHash('md5').update(idSeed).digest('hex').slice(0, 8);
      const chunksFile = `chunks_${id}.json`, vecFile = `emb_${id}.json`;
      fs.writeFileSync(path.join(ROOT, chunksFile), JSON.stringify(chunks));
      const ex = await getExtractor('Xenova/bge-small-zh-v1.5');
      const vecs = [];
      for (let i = 0; i < chunks.length; i++) {
        const o = await ex(chunks[i].context.slice(0, 1500), { pooling: 'mean', normalize: true });
        vecs.push(Array.from(o.data));
      }
      fs.writeFileSync(path.join(ROOT, vecFile), JSON.stringify(vecs));
      const name = url.pathname === '/api/import_texts'
        ? '自建池·页面勾选(' + files.length + '个文件)'
        : '自建池·' + path.basename(parsed.dir);
      POOLS[id] = {
        name, lang: 'zh', model: 'Xenova/bge-small-zh-v1.5',
        chunkRule: `本地目录导入（${files.length}个文件，500字滑窗100重叠），共${chunks.length}块`,
        custom: true,
        load() {
          return {
            chunks: JSON.parse(fs.readFileSync(path.join(ROOT, chunksFile), 'utf-8')),
            vecs: JSON.parse(fs.readFileSync(path.join(ROOT, vecFile), 'utf-8')),
          };
        },
      };
      const reg = fs.existsSync(REG) ? JSON.parse(fs.readFileSync(REG, 'utf-8')) : [];
      fs.writeFileSync(REG, JSON.stringify([...reg.filter((r) => r.id !== id), { id, name, chunkRule: POOLS[id].chunkRule, chunksFile, vecFile }]));
      delete cache[id + ':']; // 索引更新必须清内存缓存，否则查到的是旧向量（刚现抓一条）
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, id, name, files: files.length, chunks: chunks.length }));
      return;
    }
    if (url.pathname === '/api/import-report' && req.method === 'GET') {
      // 导入体检报告：默认读已生成的产物；?rebuild=1 现场重算（改了语料不必重启）
      const dir = path.join(ROOT, 'corpus');
      const file = path.join(dir, 'import-report.json');
      const rebuild = url.searchParams.get('rebuild') === '1';
      let body;
      if (rebuild || !fs.existsSync(file)) {
        const { buildReport } = require(path.join(dir, 'audit.cjs'));
        const rep = buildReport(dir);
        fs.writeFileSync(file, JSON.stringify(rep, null, 1), 'utf8');
        body = JSON.stringify(rep);
      } else {
        body = fs.readFileSync(file, 'utf8');
      }
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(body);
      return;
    }
    // ── 语料实验台：目录导入 → 调参切块 → 提问 → 命中块 + 原文定位 ──────────────
    // 与仪表盘的 /api/import_texts 分开：这条路走 corpus/lab-chunk.cjs（与 ingest.cjs 同源的切块器），
    // 支持 .md/.rst/.csv/.txt，块长/最小块/重叠可调，每块带回"在清洗后正文里的字符区间"。
    if (req.method === 'POST' && url.pathname === '/api/lab/import') {
      let body = '';
      for await (const ch of req) body += ch;
      const parsed = JSON.parse(body || '{}');
      const { labChunk, TYPE_OF, optsOf } = require(path.join(ROOT, 'corpus', 'lab-chunk.cjs'));
      const files = (Array.isArray(parsed.files) ? parsed.files : [])
        .filter((f) => f && TYPE_OF(f.name))
        .slice(0, 60);
      if (!files.length) throw new Error('没收到可用文件：实验台支持 .md / .rst / .csv / .txt');
      const total = files.reduce((a, f) => a + String(f.text || '').length, 0);
      if (total > 8 * 1024 * 1024) throw new Error('文件合计超过 8MB，请先拆小再导');
      const opts = optsOf(parsed.options || {});
      const t0 = Date.now();
      const chunks = [];
      const perFile = [];
      for (const f of files) {
        const name = String(f.name || '未命名').split(/[\\/]/).pop();
        const type = TYPE_OF(name);
        const r = labChunk(f.text, type, opts);
        r.chunks.forEach((c, i) => {
          chunks.push({
            title: `${name}#${i}`,
            context: c.text,
            loc: { file: name, type: r.type, path: c.path || [], from: c.from, to: c.to, row: c.row || null },
          });
        });
        perFile.push({ name, type: r.type, bodyChars: r.bodyChars, declared: String(f.text || '').length, chunks: r.chunks.length });
      }
      if (!chunks.length) throw new Error('一份文件都没切出块：把"最小块"调小，或检查文件是不是空的');
      if (chunks.length > 1200) throw new Error(`切出 ${chunks.length} 块，超过 1200 块上限：调大块长、减少文件，或分批导`);
      // 语种决定嵌入模型：中文向 bge-small-zh 与英文向 bge-small-en 都已在本地
      const { detectLang } = require(path.join(ROOT, 'corpus', 'ingest.cjs'));
      const lang = detectLang(files.map((f) => String(f.text || '').slice(0, 4000)).join('\n'));
      const model = lang === 'en' ? 'Xenova/bge-small-en-v1.5' : 'Xenova/bge-small-zh-v1.5';
      const crypto = require('crypto');
      const idSeed = files.map((f) => f.name + ':' + String(f.text || '').length).join('|') + JSON.stringify(opts);
      const id = 'lab_' + crypto.createHash('md5').update(idSeed).digest('hex').slice(0, 8);
      const chunksFile = `chunks_${id}.json`, vecFile = `emb_${id}.json`;
      const ex = await getExtractor(model);
      const vecs = [];
      for (const c of chunks) {
        const o = await ex(c.context.slice(0, 1500), { pooling: 'mean', normalize: true });
        vecs.push(Array.from(o.data));
      }
      fs.writeFileSync(path.join(ROOT, chunksFile), JSON.stringify(chunks));
      fs.writeFileSync(path.join(ROOT, vecFile), JSON.stringify(vecs));
      const name = `实验台·${files.length}个文件·${opts.mode}/${opts.size}字`;
      const chunkRule = `${opts.mode} 切法，块长 ≤${opts.size}，最小块 ${opts.minChars}${opts.mode === 'fixed' ? '，重叠 ' + opts.overlap : ''}，共 ${chunks.length} 块`;
      POOLS[id] = {
        name, lang, model, chunkRule, custom: true,
        load() {
          return {
            chunks: JSON.parse(fs.readFileSync(path.join(ROOT, chunksFile), 'utf-8')),
            vecs: JSON.parse(fs.readFileSync(path.join(ROOT, vecFile), 'utf-8')),
          };
        },
      };
      const reg = fs.existsSync(REG) ? JSON.parse(fs.readFileSync(REG, 'utf-8')) : [];
      fs.writeFileSync(REG, JSON.stringify([
        ...reg.filter((r) => r.id !== id),
        { id, name, chunkRule, chunksFile, vecFile, lang, model },
      ]));
      delete cache[id + ':'];
      const lens = chunks.map((c) => c.context.length).sort((a, b) => a - b);
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({
        ok: true, id, name, lang, model, chunkRule, options: opts,
        files: perFile.length, chunks: chunks.length, perFile,
        declaredChars: total,
        bodyChars: perFile.reduce((a, f) => a + f.bodyChars, 0),
        lenMin: lens[0], lenMax: lens[lens.length - 1], lenAvg: Math.round(lens.reduce((a, b) => a + b, 0) / lens.length),
        ms: Date.now() - t0,
      }));
      return;
    }
    if (req.method === 'POST' && url.pathname === '/api/lab/search') {
      let body = '';
      for await (const ch of req) body += ch;
      const p = JSON.parse(body || '{}');
      if (!POOLS[p.pool]) throw new Error('这个库不在内存里：请先导入，或重启后重新导入（实验台的池不跨重启复用）');
      const out = await computeSearch({
        query: String(p.query || ''), pool: p.pool, topK: p.topK || 5,
        alpha: p.alpha != null ? +p.alpha : 0.5, metric: p.metric || 'cosine',
        mode: p.mode || 'sentence', rerank: !!p.rerank,
      });
      // 命中块回填原文定位（文件 / 标题路径 / 字符区间），页面据此显示"这段原文在哪"
      const P = getPool(p.pool);
      out.top = out.top.map((h) => ({ ...h, loc: (P.chunks[h.ci] || {}).loc || null }));
      if (out.answer) out.answer.loc = out.answer.ci != null ? ((P.chunks[out.answer.ci] || {}).loc || null) : null;
      out.poolLenAvg = Math.round(P.chunks.reduce((s, c) => s + String(c.context || '').length, 0) / Math.max(1, P.chunks.length));
      // 结果体检：把指标对照经验参考区间，页面直接渲染（阈值集中在 corpus/lab-report.cjs，可单测）
      const { buildReport } = require(path.join(ROOT, 'corpus', 'lab-report.cjs'));
      out.report = buildReport(out, String(p.query || ''));
      res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(out));
      return;
    }
    const allow = new Set(['rag-dash.html', 'viz.html', 'brief.html', 'chunks.html', 'planner.html', 'solutions.html', 'import.html', 'lab.html', 'demo-moutai-p5-6.html', 'chart.min.js', 'site.css']);
    const name = decodeURIComponent(url.pathname.replace(/^\//, '')) || 'rag-dash.html';
    if (!allow.has(name)) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(name)] || 'text/plain', 'Cache-Control': 'no-store' });
    res.end(fs.readFileSync(path.join(ROOT, name)));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: e.message }));
  }
});
if (require.main === module) {
  server.listen(PORT, () => console.log('仪表盘 http://localhost:' + PORT + '/rag-dash.html'));
}

// 供测试直接调用（不启 HTTP 服务）：node verify/run.cjs
module.exports = {
  POOLS, METHODS, getPool, computeSearch, extractFromTop, decideAnswer,
  splitSegments, segScore, termsOf, idfOf,
  splitSections, bestSection, clipSection, docText,
  isTruncatedNum, cleanTail, repairTruncated,
  scopeOf, inParentScope, noAnswerGate, foreignSubject,
};
