#!/usr/bin/env node
/* 验证门禁（交付前必跑）：node verify/run.cjs [--all]
 *
 *   ① 语法门禁   所有 .cjs/.js 过 node --check
 *   ② 原语单测   抽取/口径/兜底等纯函数（不启服务、不碰模型）
 *   ③ Q01 回归   审计意见那句"合并及母公司报表…"不得再把答案块判成母公司章节
 *   ④ golden 回归 15 题按切法跑端到端（默认 recur；--all 跑全部 6 种）
 *   ⑤ 红线断言   本地推理无外部 key、评测不写运行日志、六池向量与块数一致、6 种切法
 *
 * 失败任一条 → exit 1。评测数字有变化时，同步改本文件底部的 FLOOR 与 EVAL.md（不许只改文档不改断言）。
 */
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ALL = process.argv.includes('--all');
const S = require(path.join(ROOT, 'server.cjs'));

let pass = 0;
const fails = [];
function check(name, fn) {
  try { fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fails.push(name); console.log('  FAIL ' + name + '\n         ' + e.message); }
}
const eq = (a, b, msg) => { if (a !== b) throw new Error(`${msg}（期望 ${JSON.stringify(b)}，实际 ${JSON.stringify(a)}）`); };
const ok = (v, msg) => { if (!v) throw new Error(msg); };

// ───────────────────────── ① 语法门禁 ─────────────────────────
console.log('\n① 语法门禁 node --check');
const SKIP = new Set(['node_modules', 'chart.min.js', '.git']);
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(e.name)) continue;
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(c|m)?js$/.test(e.name)) out.push(p);
  }
  return out;
}
const jsFiles = walk(ROOT);
check(`${jsFiles.length} 个 JS 文件语法`, () => {
  for (const f of jsFiles) execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' });
});

// ───────────────────────── ② 原语单测 ─────────────────────────
console.log('\n② 原语单测');

check('splitSegments(line) 去空行、去首尾空白', () => {
  eq(JSON.stringify(S.splitSegments('a\n  b \n\n c', 'line')), JSON.stringify(['a', 'b', 'c']), '行切分');
});
check('splitSegments(sentence) 叙述句按行切、表格折行并回整行', () => {
  const s = S.splitSegments('甲乙，丙。丁', 'sentence');
  eq(JSON.stringify(s), JSON.stringify(['甲乙，丙。', '丁']), '叙述句');
  const t = S.splitSegments('项目 | 2024年 | 2023年\n一、营业总收入 | 174,144,069,958.25 | 150,560,330,316.45', 'sentence');
  eq(t.length, 1, '表格折行应并成一段');
  ok(t[0].includes('项目') && t[0].includes('174,144,069,958.25'), '合并后应同时含标签与数值');
});
check('isTruncatedNum / cleanTail 识别被切断的数字', () => {
  ok(S.isTruncatedNum('净额 92,463,'), '"92,463," 是截断');
  ok(S.isTruncatedNum('净额 92,46'), '"92,46" 是截断');
  ok(!S.isTruncatedNum('净额 92,463'), '"92,463" 是完整三位组');
  ok(!S.isTruncatedNum('营业收入'), '无数字不算截断');
  eq(S.cleanTail('净额 92,463,'), '净额 …', '截断尾巴清理');
});
check('repairTruncated 有全库前缀证据才补全（不拼隔壁块）', () => {
  const P = { chunks: [{ context: '经营活动产生的现金流量净额 92,463,692,168.43' }] };
  const fixed = S.repairTruncated('经营活动产生的现金流量净额 92,463,', P);
  ok(fixed.includes('92,463,692,168.43'), '证据命中应补全整行数字，实际：' + fixed);
  const P2 = { chunks: [{ context: '毫不相干的 11,111,222,333.44' }] };
  ok(!S.repairTruncated('经营活动产生的现金流量净额 92,463,', P2).includes('92,463,692'), '无证据不得编数');
});
check('scopeOf 只认行首报表标题，不认叙述句里的罗列', () => {
  const parentPool = { chunks: [{ context: '母公司资产负债表\n项目 2024年' }, { context: '货币资金 46,635,793,479.39' }] };
  eq(S.scopeOf(parentPool, 1), 'parent', '上一块的母公司表头应决定本章节口径');
  const consolPool = { chunks: [{ context: '合并资产负债表\n项目 2024年' }, { context: '货币资金 46,635,793,479.39' }] };
  eq(S.scopeOf(consolPool, 1), 'consol', '合并表头 → 合并口径');
  const narrative = { chunks: [
    { context: '（一）审计意见 包括公司合并及母公司资产负债表、合并及母公司利润表、合并及母公司所有者权益变动表和附注' },
    { context: '我们相信，获取的审计证据充分适当。2024年度营业收入为人民币 17,089,915.23 万元。' },
  ] };
  eq(S.scopeOf(narrative, 1), null, '叙述句不是章节标题，不得判成母公司口径');
  ok(!S.inParentScope({ full: narrative.chunks[1].context, ci: 1 }, narrative), '该块应留在抽取范围内');
});
check('inParentScope 块内出现"母公司"即算母公司口径', () => {
  ok(S.inParentScope({ full: '母公司利润表 营业收入 94,526,736,836.41', ci: null }, { chunks: [] }), '含母公司字样');
});
check('segScore 数值行 > 纯表头行；问句没问比率时"占比"降分', () => {
  const P = { lang: 'zh', chunks: [
    { context: '营业收入 170,899,152,276.34 147,693,604,994.14' },
    { context: '2024年 2023年 本期比上年同期增减' },
    { context: '营业收入占比 15.71' },
  ] };
  const idf = S.idfOf(P);
  const q = '2024年营业收入是多少？';
  const qTerms = [...S.termsOf(q, 'zh')].filter((t) => idf.has(t));
  const denom = qTerms.reduce((a, t) => a + idf.get(t), 0);
  const num = S.segScore('营业收入 170,899,152,276.34 147,693,604,994.14', qTerms, denom, idf, 'zh', q);
  const head = S.segScore('2024年 2023年 本期比上年同期增减', qTerms, denom, idf, 'zh', q);
  const ratio = S.segScore('营业收入占比 15.71', qTerms, denom, idf, 'zh', q);
  ok(num > head, `数值行(${num.toFixed(3)}) 应高于表头(${head.toFixed(3)})`);
  ok(num > ratio, `数值行(${num.toFixed(3)}) 应高于占比行(${ratio.toFixed(3)})`);
});
check('termsOf / idfOf：中文切单字+双字，IDF 结果缓存', () => {
  const t = S.termsOf('营业收入', 'zh');
  for (const x of ['营', '营业', '业收', '收入']) ok(t.has(x), '缺少 term ' + x);
  const en = S.termsOf('Revenue 2024', 'en');
  ok(en.has('revenue') && en.has('2024'), '英文按词切');
  const P = { lang: 'zh', chunks: [{ context: '营业收入' }, { context: '净利润' }] };
  ok(S.idfOf(P) === S.idfOf(P), 'IDF 应缓存');
});
check('noAnswerGate：年份越界 / 低置信 / 非本库主体 三条规则', () => {
  const P = S.POOLS.moutai;
  ok(S.noAnswerGate('2026年贵州茅台的营业收入是多少？', P, 0.9, []), '2026 越界应拦');
  eq(S.noAnswerGate('2024年贵州茅台的营业收入是多少？', P, 0.9, []), null, '2024 在库内应放行');
  ok(S.noAnswerGate('2024年贵州茅台的营业收入是多少？', P, 0.3, []), '低置信应拦');
  eq(S.foreignSubject('苹果公司2024财年的营业收入是多少？', P), '苹果公司', '外库主体识别');
  eq(S.foreignSubject('2023年的营业收入是多少？', P), null, '没点名主体应放行');
  ok(S.noAnswerGate('苹果公司2024财年的营业收入是多少？', P, 0.9, []), '实体+指标 0 共现应拦');
});

// 步骤型答案回归：正文是 Markdown 的 runbook 上，"如何处理"曾被答成一行标题
// （标题行把问句里的专有名词全占了，覆盖率最高）。这里用一份合成 runbook 固化修复。
const RB_DOC = [
  '# RB-ETCD-001 etcd 写入延迟告警处置',
  '',
  '| 项目 | 内容 |',
  '|---|---|',
  '| 文档编号 | RB-ETCD-001 |',
  '| 密级 | 内部 |',
  '',
  '## 1. 触发条件',
  '',
  '以下任一告警持续 5 分钟即按本手册处置：',
  '',
  '## 2. 五分钟分诊',
  '',
  '按顺序执行，任一步命中就跳到对应处置段。',
  '',
  '1. **看磁盘**：`df -h /var/lib/etcd`。使用率超过 80% 直接转第 3 节。',
  '2. **看 fsync**：`etcdctl endpoint status`，对比三个节点的 DB SIZE 与 RAFT TERM。',
  '',
].join('\n');
const RB_CHUNKS = [{ title: 'runbook.md#0', context: RB_DOC.slice(0, 300) }, { title: 'runbook.md#1', context: RB_DOC.slice(200) }];
const RB_POOL = { lang: 'zh', chunks: RB_CHUNKS };
const rbTop = (i) => [{ title: RB_CHUNKS[i].title, full: RB_CHUNKS[i].context, source: '本地', via: 'hybrid', rank: 1, ci: i }];

check('docText 把滑窗块按重叠拼回全文（不重不漏）', () => {
  eq(S.docText(RB_POOL, 'runbook.md#0'), RB_DOC, '拼接结果应与原文逐字一致');
});
check('步骤型问题答整节步骤，不得只答标题', () => {
  const r = S.extractFromTop(rbTop(0), 'RB-ETCD-001 etcd 写入延迟告警如何处理', RB_POOL, 'sentence');
  eq(r.mode, 'section', '问"如何处理"应走按节抽取');
  ok(/\*\*看磁盘\*\*/.test(r.text) && /\*\*看 fsync\*\*/.test(r.text), '答案里应含两条具体步骤，实际：' + r.text);
  ok(!/^#\s/.test(r.text.trim()), '答案不得以一级标题开头：' + r.text.slice(0, 40));
  ok(r.text.includes('五分钟分诊'), '答案应带上节的标题');
});
check('非步骤型问题不拿标题/表格分隔行当答案', () => {
  const r = S.extractFromTop(rbTop(0), 'runbook 的密级是什么', RB_POOL, 'sentence');
  eq(r.mode, 'sentence', '"是什么"类问题仍走句级抽取');
  ok(r.text.includes('内部'), '应答到值，实际：' + r.text);
  ok(!/^#{1,6}\s/.test(r.text.trim()), '不得把 Markdown 标题当答案');
  ok(!/^\|?-{3,}/.test(r.text.trim()), '不得把表格分隔行当答案');
});

// ───────────────────────── ③ Q01 口径回归 ─────────────────────────
console.log('\n③ Q01 回归（审计意见叙述句不得误判母公司章节）');
const recur = S.getPool('moutai', 'recur');

check('recur：审计意见块与其后答案块都按合并口径抽取', () => {
  const narr = recur.chunks.findIndex((c) => String(c.context).includes('合并及母公司资产负债表'));
  ok(narr >= 0, '找不到审计意见块');
  const next = narr + 1;
  ok(String(recur.chunks[next].context).includes('17,089,915.23'), '答案块应紧跟在审计意见块之后，实际：' + String(recur.chunks[next].context).slice(0, 60));
  eq(S.scopeOf(recur, narr), null, '审计意见块本身没有报表标题（叙述句不算）');
  // 回归证据：旧写法（不锚行首）会把这句罗列当成母公司章节标题——就是 Q01 被踢出抽取的原因
  const LOOSE = /(合并|母公司)[^\n]{0,12}?(现金流量表|利润表|资产负债表|所有者权益变动表)/;
  ok(LOOSE.test(String(recur.chunks[narr].context)), '旧写法在这句上应命中（否则这条回归已失效）');
  ok(!S.inParentScope({ full: recur.chunks[next].context, ci: next }, recur), '答案块不得被判成母公司口径');
});

(async () => {
  const q01 = await S.computeSearch({ query: '2024年贵州茅台的营业收入是多少？', pool: 'moutai', method: 'recur', topK: 5, alpha: 0.5, mode: 'sentence' });
  check('Q01 答案取合并口径（不得答子公司表）', () => {
    const a = q01.answer.text;
    ok(/17,089,915\.23|170,899,152,276\.34/.test(a), '答案里没有合并营业收入，实际：' + a.slice(0, 80));
    ok(!a.includes('子公司全称'), '答案取到了子公司表');
    eq(q01.answer.rank, 1, '正确答案块应排第 1');
  });

  // ───────────────────── ④ golden 回归 ─────────────────────
  const golden = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'eval', 'golden_moutai.json'), 'utf8'));
  const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
  const METHODS = ALL ? ['fixed500', 'para', 'recur', 'punct', 'struct', 'child'] : ['recur'];
  // 各切法答对下限（= 当前实测值，只许涨不许跌；改数字必须连 EVAL.md 一起改）
  const FLOOR = { fixed500: 13, para: 12, recur: 15, punct: 11, struct: 13, child: 13 };

  console.log(`\n④ golden 回归（${METHODS.length} 切法 × α=0.5 × sentence，共 ${METHODS.length * golden.items.length} 次检索）`);
  const summary = {};
  for (const method of METHODS) {
    const rows = [];
    for (const it of golden.items) {
      const r = await S.computeSearch({ query: it.q, pool: 'moutai', method, topK: 5, alpha: 0.5, mode: 'sentence' });
      const texts = r.top.map((h) => norm(h.full));
      let hitRank = 0, ansOk = false;
      if (it.reject) ansOk = !!r.fallback;
      else {
        const gs = it.gold.map(norm);
        const ri = texts.findIndex((t) => gs.some((g) => t.includes(g)));
        hitRank = ri >= 0 ? ri + 1 : 0;
        ansOk = gs.some((g) => norm(r.answer.text).includes(g));
      }
      rows.push({ id: it.id, reject: !!it.reject, hitRank, ansOk, ans: String(r.answer.text).replace(/\s+/g, ' ').slice(0, 70) });
    }
    const ansRows = rows.filter((r) => !r.reject);
    const hit1 = ansRows.filter((r) => r.hitRank === 1).length;
    const hitK = ansRows.filter((r) => r.hitRank >= 1).length;
    const mrr = ansRows.reduce((a, r) => a + (r.hitRank ? 1 / r.hitRank : 0), 0) / ansRows.length;
    const ansAcc = rows.filter((r) => r.ansOk).length;
    summary[method] = { hit1, hitK, nAns: ansRows.length, mrr: +mrr.toFixed(3), ansAcc };
    check(`${method.padEnd(8)} 答对 ${ansAcc}/15 ≥ ${FLOOR[method]}・Hit@1 ${hit1}/${ansRows.length}・MRR ${mrr.toFixed(3)}`, () => {
      ok(ansAcc >= FLOOR[method], `答对率回退：${ansAcc} < ${FLOOR[method]}`);
      if (method === 'recur') {
        eq(hit1, ansRows.length, 'recur 正确块必须全排第 1');
        eq(hitK, ansRows.length, 'recur 正确块必须在 Top-5');
        eq(+mrr.toFixed(3), 1, 'recur MRR 必须为 1.000');
      }
      const miss = rows.filter((r) => !r.ansOk);
      if (miss.length) console.log('         未答对：' + miss.map((r) => `${r.id}${r.reject ? '[应拒答]' : ''}`).join(' ') + `（Top1 命中 ${miss.map((r) => r.hitRank).join('/')}）`);
    });
  }

  // ───────────────────── ⑤ 红线断言 ─────────────────────
  console.log('\n⑤ 红线断言');
  const src = fs.readFileSync(path.join(ROOT, 'server.cjs'), 'utf8');
  check('仅本地推理：无外部模型/API key', () => {
    ok(!/api\.openai\.com|api\.anthropic\.com|OPENAI_API_KEY|ANTHROPIC_API_KEY/.test(src), '出现外部模型调用');
  });
  check('检索函数不落盘：实验日志只在 /api/search 写一次', () => {
    eq((src.match(/appendFileSync\(HIST/g) || []).length, 1, 'appendFileSync(HIST) 出现次数');
  });
  check('require 不自动监听端口（测试可直接引用）', () => {
    ok(/if \(require\.main === module\)/.test(src), '缺少 require.main 守卫');
  });
  check('六种切法齐全 + 池声明一致', () => {
    eq(Object.keys(S.METHODS).length, 6, 'METHODS 数量');
    ok(S.POOLS.moutai.chunkRule.includes('6切分方法'), 'moutai.chunkRule 仍写着非 6 种切法');
  });
  check('六个页面都在静态白名单内（仪表盘 / 追踪 / 一页说明 / 全文切分 / 方案工作台 / 方案全景）', () => {
    for (const page of ['rag-dash.html', 'viz.html', 'brief.html', 'chunks.html', 'planner.html', 'solutions.html']) {
      ok(new RegExp(`'${page.replace('.', '\\.')}'`).test(src), `${page} 不在 allow 白名单`);
    }
  });
  check('pdf-to-interactive-web 试做页：单文件离线 + 结构标记齐全 + 白名单可达', () => {
    const file = path.join(ROOT, 'demo-moutai-p5-6.html');
    ok(fs.existsSync(file), '缺少 demo-moutai-p5-6.html');
    const html = fs.readFileSync(file, 'utf8');
    ok(src.includes("'demo-moutai-p5-6.html'"), '试做页不在 allow 白名单');
    ok(!/<script[^>]+src=/i.test(html), '试做页引用了外部脚本');
    ok(!/<link[^>]+href=/i.test(html), '试做页引用了外部样式');
    ok(!/(src|href)=["']https?:/i.test(html), '试做页引用了外链资源');
    ok(/<section[^>]*data-hero/.test(html), '试做页缺少首屏 data-hero');
    eq((html.match(/data-scene="/g) || []).length, 6, '试做页场景数');
    ok((html.match(/data-guess/g) || []).length >= 2, '先猜再看不少于 2 处');
    ok((html.match(/data-figure/g) || []).length >= 2, '主视觉不少于 2 幅');
    ok(/data-quiz/.test(html), '缺少结尾自测');
    ok((html.match(/data-cite="/g) || []).length >= 10, '出处角标少于 10 处');
    ok(/(?:const|var|let)\s+SOURCES\s*=/.test(html), '缺少 SOURCES 事实账本');
    ok(/localStorage/.test(html) && /prefers-reduced-motion/.test(html) && /prefers-color-scheme/.test(html),
      '缺少阅读进度 / 减弱动画 / 明暗跟随');
    ok(/pushState/.test(html) && /popstate/.test(html), '缺少返回键支持');
  });
  check('模拟知识库语料：manifest 哈希一致 + 关系定义能落到真实列 + 悬空引用数量吻合', () => {
    const base = path.join(ROOT, 'corpus');
    const mf = path.join(base, 'manifest.json');
    ok(fs.existsSync(mf), '缺少 corpus/manifest.json（先跑 node corpus/gen-corpus.cjs）');
    const m = JSON.parse(fs.readFileSync(mf, 'utf8'));
    ok(m.documents.length >= 10, '语料文档少于 10 份');
    eq(m.datasets.length, 3, 'CSV 数据集数量');
    for (const f of [...m.documents, ...m.images]) {
      const p = path.join(base, f.path);
      ok(fs.existsSync(p), `缺少 ${f.path}`);
      const h = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
      eq(h, f.sha256, `${f.path} 哈希不一致（改完语料请重跑 gen-corpus.cjs）`);
    }
    const heads = {};
    for (const d of m.datasets) {
      const first = fs.readFileSync(path.join(base, d.path), 'utf8').split('\n')[0];
      heads[d.id] = first.split(',').map((s) => s.trim());
    }
    for (const r of m.relations) {
      const [fromTbl, fromCol] = r.from.split('.');
      const toTbl = r.to.split('.')[0];
      if (fromTbl === 'document') {
        ok({ mentions_ci: 1, references: 1 }[fromCol] && m.documents.every((d) => Array.isArray(d[fromCol])),
          `文档缺少字段 ${fromCol}`);
      } else {
        ok((heads[fromTbl] || []).includes(fromCol), `关系 ${r.from} 的来源列不存在`);
      }
      ok(heads[toTbl] || m.documents.some((d) => d.id === toTbl) || toTbl === 'document',
        `关系 ${r.to} 的目标不存在`);
    }
    eq(m.quality_issues.dangling_ci_refs.length, 2, '悬空 CI 引用数量');
    eq(m.quality_issues.dangling_kb_refs.length, 1, '悬空知识库引用数量');
    eq(m.quality_issues.dangling_incident_refs.length, 2, '悬空工单引用数量');
    ok(m.quality_issues.closed_without_notes >= 5, '应保留若干「已关闭但无关闭说明」的单');
    ok(m.quality_issues.duplicate_incidents >= 1, '应保留至少一组重复单');
  });
  check('知识库导入器：记录/切块/关系/悬空一致，构建可复现且产物不过期', () => {
    const corpusDir = path.join(ROOT, 'corpus');
    const { buildLibrary } = require(path.join(corpusDir, 'ingest.cjs'));
    const lib = buildLibrary(corpusDir);
    eq(lib.records.length, 189, '记录总数');
    eq(lib.stats.by_kind.document, 14, '文档数');
    eq(lib.stats.by_kind.incident, 125, '工单数');
    eq(lib.stats.by_kind.ci, 19, '资产数');
    eq(lib.stats.by_kind.change, 28, '变更数');
    eq(lib.stats.by_kind.image, 3, '图片数');
    ok(lib.stats.chunk_max_chars <= 600, `单块超过上限：${lib.stats.chunk_max_chars}`);
    eq(lib.stats.dangling, 5, '悬空边数量');
    eq(lib.stats.edges, 258, '关系边数量');
    ok(lib.records.every((r) => r.id && r.text && r.chunks.length > 0), '存在空记录或空块');
    const docs = lib.records.filter((r) => r.kind === 'document');
    ok(docs.every((d) => d.chunks.every((c) => c.heading_path.length > 0)), '有文档块丢失标题路径');
    ok(!docs.some((d) => d.chunks.some((c) => /<!--|\{\{[<%]/.test(c.text))), '块里残留注释或 shortcode');
    const again = buildLibrary(corpusDir);
    eq(again.content_hash, lib.content_hash, '同一输入两次构建结果不一致');
    const disk = JSON.parse(fs.readFileSync(path.join(corpusDir, 'library.json'), 'utf8'));
    eq(disk.content_hash, lib.content_hash, 'library.json 已过期（重跑 node corpus/ingest.cjs）');
  });
  check('方案工作台：四步结构 + 5 种可用路线 + 自定义评测集', () => {
    const html = fs.readFileSync(path.join(ROOT, 'planner.html'), 'utf8');
    for (const id of ['step1', 'step2', 'step3', 'step4']) {
      ok(html.includes(`id="${id}"`), `缺少 ${id}`);
    }
    ok(html.includes('识别后写 MD'), '缺少「识别后写 MD」路线');
    ok((html.match(/status: 'ready'/g) || []).length >= 5, '可用路线少于 5 种');
    ok(html.includes("status: 'planned'"), 'GraphRAG 路线图占位缺失');
    ok((html.match(/status: 'planned'/g) || []).length >= 4, '路线图占位少于 4 种（查询改写 / 压缩 / Agentic / Wiki）');
    ok(html.includes('Wiki RAG'), '方案工作台缺少 Wiki RAG 路线图占位');
    ok(html.includes('id="metricGroup"') && html.includes('METRICS'), '相似度度量（cosine/euclid）未暴露');
    ok(html.includes('id="map"') && html.includes('关键参数起点'), '组合地图 / 参数字典缺失');
    ok(html.includes('RRF') && html.includes('MMR'), '组合地图缺少 RRF / MMR 等关键组合');
    ok(html.includes('localStorage'), '方案没有本地持久化');
    ok(html.includes('/api/eval') && html.includes('/api/search'), '评测/检索接口未接入');
    ok(html.includes('parseCustom') && html.includes('自定义'), '自定义评测集缺失');
    ok(html.includes('new Chart'), '方案对比图表缺失');
  });
  check('planner.html 内联脚本语法', () => {
    const html = fs.readFileSync(path.join(ROOT, 'planner.html'), 'utf8');
    const m = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    ok(m.length > 0, '没有内联脚本');
    const tmp = path.join(require('os').tmpdir(), 'rag_planner_inline.js');
    fs.writeFileSync(tmp, m[m.length - 1][1]);
    try {
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
    } finally {
      try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
    }
  });
  check('方案全景：单页五段 + 11 条路线主从 + 多选探针 + 参数矩阵', () => {
    const html = fs.readFileSync(path.join(ROOT, 'solutions.html'), 'utf8');
    for (const id of ['routes', 'wizard', 'params', 'judge', 'diagnose']) {
      ok(html.includes(`id="${id}"`), `缺少段落 ${id}`);
    }
    ok(!html.includes('data-tab="'), '不应再使用选项卡');
    const routes = html.match(/group: '[a-z]+', status:/g) || [];
    ok(routes.length >= 11, `路线数量不足：${routes.length}`);
    ok(!/id: 'wiki'/.test(html), 'Wiki RAG 不应出现在本轮主路线');
    ok(html.includes('暂不列入本轮'), '缺少 Wiki 的范围说明');
    ok(html.includes('probeSel') && html.includes('selectedProbes') && html.includes('aria-pressed'),
      '资料形态多选缺失');
    ok(html.includes('routeDetail') && html.includes('routes-body') && html.includes('aria-selected'),
      '路线主从结构缺失');
    ok(html.includes('matrix-mobile') && html.includes('mCol'), '窄屏参数视图缺失');
    ok(html.includes('marginFig') && html.includes('perQ'), '样本量判断缺失');
    ok(html.includes('conflictsFor') && html.includes('RULES'), '选型评分/冲突逻辑缺失');
    ok(html.includes('SYMPTOMS'), '问题诊断缺失');
    ok(html.includes('localStorage'), '问卷答案没有本地持久化');
    const m = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    ok(m.length > 0, '没有内联脚本');
    const tmp = path.join(require('os').tmpdir(), 'rag_solutions_inline.js');
    fs.writeFileSync(tmp, m[m.length - 1][1]);
    try {
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
    } finally {
      try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
    }
  });
  check('六个站点页面：索引入口统一，全文切分改为跳转', () => {
    const pages = ['solutions.html', 'planner.html', 'viz.html', 'brief.html', 'lab.html'];
    for (const page of pages) {
      const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
      for (const target of pages) {
        ok(html.includes(`href="${target}"`), `${page} 缺少到 ${target} 的导航链接`);
      }
      const active = html.match(/aria-current="page"/g) || [];
      eq(active.length, 1, `${page} 的当前页标记数量`);
      ok(!html.includes('chunks.html">全文切分'), `${page} 仍把全文切分当独立页`);
      ok(html.includes('href="site.css"'), `${page} 没有引用共用顶栏样式`);
      ok(/<header class="sitebar">/.test(html), `${page} 没有统一顶栏`);
      const bar = html.match(/<nav class="sitebar-nav"[\s\S]*?<\/nav>/);
      ok(bar, `${page} 缺少顶栏导航`);
      eq((bar[0].match(/<a /g) || []).length, 6, `${page} 顶栏标签数量`);
      ok(bar[0].includes('href="import.html"'), `${page} 顶栏缺少导入体检入口`);
      ok(bar[0].includes('href="lab.html"'), `${page} 顶栏缺少语料实验台入口`);
      ok(bar[0].includes('aria-current="page"'), `${page} 顶栏缺少当前页标记`);
    }
    const css = fs.readFileSync(path.join(ROOT, 'site.css'), 'utf8');
    ok(/\.sitebar\{[\s\S]*?position:sticky;\s*top:0/.test(css), 'site.css 顶栏不是 sticky 顶部');
    ok(/\.sitebar-nav\{[\s\S]*?margin-left:auto/.test(css), 'site.css 顶栏标签未右对齐');
    ok(/@media print\{[\s\S]*?\.sitebar\{display:none/.test(css), '打印时未隐藏顶栏');
    const server = fs.readFileSync(path.join(ROOT, 'server.cjs'), 'utf8');
    ok(server.includes("'site.css'"), 'server.cjs 静态白名单缺 site.css');
    ok(server.includes("'.css': 'text/css"), 'server.cjs 未声明 css MIME');
    const chunks = fs.readFileSync(path.join(ROOT, 'chunks.html'), 'utf8');
    ok(chunks.includes('http-equiv="refresh"') && chunks.includes('viz.html#fulltext'),
      'chunks.html 应重定向到 viz.html#fulltext');
    ok(chunks.includes('location.replace'), 'chunks.html 缺少 JS 兜底跳转');
  });
  check('chunks / viz 内联脚本语法', () => {
    for (const page of ['chunks.html', 'viz.html']) {
      const html = fs.readFileSync(path.join(ROOT, page), 'utf8');
      const m = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
      ok(m.length > 0, `${page} 没有内联脚本`);
      const tmp = path.join(require('os').tmpdir(), 'rag_' + page.replace('.html', '') + '_inline.js');
      fs.writeFileSync(tmp, m[m.length - 1][1]);
      try {
        execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
      } finally {
        try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
      }
    }
  });
  check('全文切分并入检索追踪：同页 #fulltext + 原文色笔 + 块详情', () => {
    const html = fs.readFileSync(path.join(ROOT, 'viz.html'), 'utf8');
    ok(html.includes('id="fulltext"'), '缺少 #fulltext 锚点');
    ok(html.includes('id="ftText"') && html.includes('id="ftPanel"'), '缺少原文/详情容器');
    ok(/\.blk\{[^}]*display:inline/.test(html), '.blk 应为 inline');
    ok(/\.blk-num\{[^}]*display:inline/.test(html), '.blk-num 应为 inline');
    ok(!/\.blk\{[^}]*display:block/.test(html), '.blk 不应是 block 卡片');
    ok(html.includes('data-idx="') && html.includes('blk-num'), '块应渲染为 inline span 并带块号');
    ok(html.includes('/api/pool-chunks') && html.includes('loadChunks'), '全文切分未接入块接口');
    ok(html.includes("h.ci"), '命中块应使用 trace 返回的块索引 ci');
  });
  check('问题集：≥20 条 + 搜索 + 阶段筛选 + 原文链接', () => {
    const html = fs.readFileSync(path.join(ROOT, 'solutions.html'), 'utf8');
    const start = html.indexOf('var SYMPTOMS = [');
    const end = html.indexOf('var diagSel', start);
    ok(start > 0 && end > start, '找不到 SYMPTOMS 主体');
    const block = html.slice(start, end);
    const n = (block.match(/group: '/g) || []).length;
    ok(n >= 20, `问题集条目 ${n} < 20`);
    const urls = block.match(/u: 'https:\/\/[^']+'/g) || [];
    ok(urls.length >= 35, `问题集原文链接 ${urls.length} < 35`);
    ok(block.includes('refs: ['), '条目缺少 refs');
    ok(html.includes('id="diagQ"') && html.includes('id="diagStages"') && html.includes('id="diagCount"'),
      '缺少问题集搜索 / 阶段筛选 / 计数');
    ok(html.includes('visibleSymptoms') && html.includes('symText'), '缺少搜索过滤逻辑');
    ok(html.includes('target="_blank"') && html.includes('rel="noopener noreferrer"'), '原文链接未安全新开');
    ok(html.includes('公开资料怎么说'), '详情缺少公开资料区块');
  });
  check('方案对比图表：坐标按数据动态取', () => {
    const html = fs.readFileSync(path.join(ROOT, 'planner.html'), 'utf8');
    ok(html.includes('barMax'), '柱状图缺少动态上限');
    ok(html.includes('xMin') && html.includes('xMax'), '散点图缺少动态 x 范围');
    ok(html.includes('yMin') && html.includes('yMax'), '散点图缺少动态 y 范围');
    ok(html.includes('clip: false'), '散点缺少 clip:false（顶部点会被裁）');
  });
  check('方案全景：已移除照片带与 assets 依赖', () => {
    const html = fs.readFileSync(path.join(ROOT, 'solutions.html'), 'utf8');
    ok(!html.includes('class="place"'), '照片带未移除');
    ok(!html.includes('assets/'), '仍引用 assets/');
    ok(!src.includes('isAsset'), 'server.cjs 仍保留 assets 路由');
  });
  check('六个池：向量数与块数一致', () => {
    for (const m of ['fixed500', 'para', 'recur', 'punct', 'struct', 'child']) {
      const P = S.getPool('moutai', m);
      eq(P.vecs.length, P.chunks.length, m + ' 向量/块数');
      ok(P.chunks.length > 100, m + ' 块数异常');
    }
  });
  check('题库结构：15 题 / 13 有答案 / 2 拒答 / id 唯一', () => {
    eq(golden.items.length, 15, '题数');
    eq(golden.items.filter((x) => x.reject).length, 2, '拒答题数');
    eq(golden.items.filter((x) => !x.reject && Array.isArray(x.gold) && x.gold.length).length, 13, '有答案题数');
    eq(new Set(golden.items.map((x) => x.id)).size, 15, 'id 唯一');
  });
  check('导入体检：可复现 + 报告不过期 + 切块零丢失 + 磁盘对账 + 字段覆盖', () => {
    const corpusDir = path.join(ROOT, 'corpus');
    const { buildReport } = require(path.join(corpusDir, 'audit.cjs'));

    // ① 确定性：同一输入两次构建哈希一致（generated_at 不参与哈希）
    const a = buildReport(corpusDir);
    const b = buildReport(corpusDir);
    eq(a.content_hash, b.content_hash, '两次体检 content_hash 不一致（有非确定性输入）');

    // ② 落盘报告不能过期：页面读到的是旧数据就会骗人
    const onDiskReport = JSON.parse(fs.readFileSync(path.join(corpusDir, 'import-report.json'), 'utf8'));
    eq(onDiskReport.content_hash, a.content_hash, 'import-report.json 已过期，先跑 node corpus/audit.cjs');

    // ③ 切块零丢失：块可回查、拼接逐字一致、字符残差为 0
    eq(a.totals.unlocatable, 0, '有块无法在原文定位');
    eq(a.totals.locatable, a.totals.doc_chunks, '可定位块数不等于文档块总数');
    eq(a.totals.docs_intact, a.totals.by_kind_files.document, '有文档的块拼接与原文不一致');
    eq(a.totals.lost_chars, 0, '有字符没进块');
    eq(a.totals.lost_paragraphs, 0, '有段落没进块');
    for (const d of a.chunking.docs) {
      ok(d.status === 'ok' || d.status === 'too_short', `${d.path} 状态异常：${d.status}`);
      ok(d.chunks > 0, `${d.path} 没有产出块`);
      ok(d.content_intact && d.unlocatable.length === 0, `${d.path} 切块校验未通过`);
    }
    // 短文档是已知缺口（列表页/占位页），必须被显式计数，不能静默放过
    eq(a.chunking.docs.filter((d) => d.status === 'too_short').length, 1, '过短文档数量');

    // ④ 磁盘 vs 清单：漏登 / 丢失 / 不支持都必须为 0
    eq(a.disk.unregistered.length, 0, '磁盘有未登记文件：' + a.disk.unregistered.join('、'));
    eq(a.disk.missing.length, 0, '清单登记的文件在磁盘上缺失：' + a.disk.missing.join('、'));
    eq(a.disk.unsupported.length, 0, '出现当前不支持的格式：' + a.disk.unsupported.join('、'));
    eq(a.files.length, 20, '文件行数');
    eq(a.totals.by_kind_files.document, 14, '文档数');
    eq(a.totals.by_kind_files.image, 3, '图片数');
    eq(a.totals.by_kind_files.dataset, 3, '表格数');
    eq(a.files.length, a.totals.by_kind_files.document + a.totals.by_kind_files.image + a.totals.by_kind_files.dataset,
      '按类型文件数之和与总数不符');

    // ⑤ 行标识唯一，且带类型前缀（页面抽屉靠 uid 定位）
    const uids = a.files.map((f) => f.uid);
    eq(new Set(uids).size, uids.length, '文件 uid 有重复');
    for (const f of a.files) {
      ok(f.uid === f.kind + ':' + f.id, `${f.path} 的 uid 不是 kind:id`);
      ok(f.bytes > 0 && typeof f.size_label === 'string', `${f.path} 缺大小信息`);
      ok(typeof f.source_system === 'string', `${f.path} 缺来源字段`);
      ok(Array.isArray(f.warnings), `${f.path} 告警不是数组`);
    }

    // ⑥ 字段覆盖：表里的列要么进正文、要么明确标成只在元数据
    const inc = a.fields.find((f) => f.id === 'incident');
    ok(inc, '缺 incident 字段报告');
    for (const col of ['opened_at', 'kb_ref']) ok(inc.columns_meta_only.includes(col), `incident.${col} 应判为 meta_only`);
    ok(inc.columns_text.includes('state'), 'incident.state 应判为进了正文');
    for (const ds of a.fields) {
      const sum = ds.columns_text.length + ds.columns_meta_only.length + ds.columns_partial.length
        + ds.columns_undetermined.length + ds.columns_empty.length;
      eq(sum, ds.columns.length, `${ds.id} 列分类数不等于列数`);
    }

    // ⑦ 页面存在且真的走接口，不是写死数据
    const html = fs.readFileSync(path.join(ROOT, 'import.html'), 'utf8');
    ok(html.includes('/api/import-report'), 'import.html 未接入 /api/import-report');
    ok(html.includes('rebuild=1'), 'import.html 缺少重新体检入口');
    ok(html.includes('data-uid'), 'import.html 文件行缺少 uid 标识');
    ok(src.includes("'import.html'"), 'server.cjs 静态白名单缺 import.html');

    // ⑧ 窄屏版面：KPI / 磁盘卡不得出现 6+2、3+1 的孤行；长路径要能在连字符处断行
    ok(/@media \(max-width:1180px\)\{[\s\S]*?\.kpis\{grid-template-columns:repeat\(4/.test(html),
      'KPI 卡在 1000px 宽应排 4 列（否则最后一行只剩 2 张）');
    ok(/\.disk-grid\{[^}]*repeat\(4/.test(html), '磁盘对账卡应为 4 列');
    ok(/@media \(max-width:880px\)\{[\s\S]*?\.disk-grid\{grid-template-columns:repeat\(2/.test(html),
      '磁盘对账卡在窄屏应降为 2 列');
    ok(html.includes('<wbr>'), '文件路径缺少 <wbr> 断行点');
    ok(/\.fname b\{[^}]*overflow-wrap:anywhere/.test(html), '文件名应在必要时才断行');

    // ⑨ 页面内联脚本过语法门禁（与 chunks/viz 同口径）
    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    ok(inline.length === 1, `import.html 内联脚本数量异常：${inline.length}`);
    const tmp = path.join(require('os').tmpdir(), 'rag_import_inline.js');
    fs.writeFileSync(tmp, inline[0][1]);
    try {
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
    } finally {
      try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
    }
  });

  check('语料实验台：选目录 → 建库 → 提问 → 命中块定位', () => {
    const html = fs.readFileSync(path.join(ROOT, 'lab.html'), 'utf8');
    ok(html.includes('webkitdirectory'), 'lab.html 缺少目录选择（webkitdirectory）');
    ok(html.includes('/api/lab/import'), 'lab.html 未接入 /api/lab/import');
    ok(html.includes('/api/lab/search'), 'lab.html 未接入 /api/lab/search');
    ok(html.includes('id="fileBody"'), '缺少导入清单逐文件表');
    for (const id of ['mode', 'size', 'minChars', 'overlap', 'topK', 'alpha', 'amode']) {
      ok(html.includes(`id="${id}"`), `缺少参数控件 #${id}`);
    }
    ok(html.includes('function locText'), '缺少命中块定位函数');
    ok(html.includes('loc.path') && html.includes('loc.row') && html.includes('loc.from'),
      '定位未覆盖小节路径 / CSV 行 / 字符区间');
    ok(html.includes('id="aText"') && html.includes('id="hits"'), '缺少最终回答与命中块容器');
    ok(html.includes('id="reportCard"') && html.includes('id="mBody"'), '缺少结果体检区');
    ok(html.includes('id="staleBar"') && html.includes('id="rerunBtn"'), '参数改动后没有「重跑对比」入口');
    ok(html.includes('与上一次对比'), '缺少 A/B 对比区');
    ok(!html.includes("m.better !== 'bool'"), 'bool 指标（答案形态/定位）不应从 A/B 对比里删掉');
    ok(html.includes("isBool ? '—'"), 'bool 指标对比应显示参考区间状态升降，而不是数值差');
    ok(html.includes('不受这个参数影响'), '数值移动但没跨区间时，要说明仍偏低的项与本次改动无关');
    ok(html.includes("x.judge === '看不出' || x.judge === '不变'"), '«不变» 的 bool 指标也要计入“全都没动”判定');

    const server = fs.readFileSync(path.join(ROOT, 'server.cjs'), 'utf8');
    ok(server.includes("'lab.html'"), 'server.cjs 静态白名单缺 lab.html');
    ok(server.includes("'/api/lab/import'") && server.includes("'/api/lab/search'"),
      'server.cjs 缺少实验台接口');
    ok(server.includes("'corpus', 'lab-chunk.cjs'"), '实验台未复用 corpus/lab-chunk.cjs');
    ok(server.includes("'lab-report.cjs'") && server.includes('out.report = buildReport'),
      '检索结果没有接体检报告');

    const inline = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
    ok(inline.length === 1, `lab.html 内联脚本数量异常：${inline.length}`);
    const tmp = path.join(require('os').tmpdir(), 'rag_lab_inline.js');
    fs.writeFileSync(tmp, inline[0][1]);
    try {
      execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' });
    } finally {
      try { fs.unlinkSync(tmp); } catch (e) { /* ignore */ }
    }
  });

  check('实验台切块器：最深标题盖章 / CSV 行定位 / 固定窗口重叠', () => {
    const { labChunk, optsOf, fixedWindows, TYPE_OF } = require(path.join(ROOT, 'corpus', 'lab-chunk.cjs'));

    eq(TYPE_OF('a.md'), 'markdown', 'md 类型');
    eq(TYPE_OF('a.rst'), 'rst', 'rst 类型');
    eq(TYPE_OF('a.csv'), 'csv', 'csv 类型');
    eq(TYPE_OF('a.txt'), 'plain', 'txt 类型');
    eq(TYPE_OF('a.pdf'), null, '不认识的后缀应返回 null');

    const o = optsOf({ size: 500, overlap: 900, minChars: -5, mode: 'nope' });
    eq(o.mode, 'heading', '未知切法应回落 heading');
    eq(o.overlap, 250, '重叠不得超过块长一半');
    eq(o.minChars, 0, '最小块不得为负');

    const md = ['# 手册', '', '导语。', '', '## 2. 分诊', '', '第一步：看磁盘。', '', '第二步：看日志。'].join('\n');
    const r = labChunk(md, 'markdown', { mode: 'heading', size: 600, minChars: 0 });
    const sec = r.chunks.find((c) => c.path.join('/') === '手册/2. 分诊');
    ok(sec, '未切出「2. 分诊」小节');
    ok(sec.text.startsWith('## 2. 分诊'), '块首应盖本节标题');
    ok(!sec.text.includes('# 手册'), '块首不应带上文档大标题');
    eq(sec.path.join('/'), '手册/2. 分诊', '完整路径应保留在 path 里');
    ok(sec.from >= 0 && r.body.slice(sec.from, sec.to).includes('第一步：看磁盘。'), '字符区间应指向清洗后正文');

    // 最小块合并只在同一节内：两节都短也不能并成一块（否则会答错节）
    const md2 = ['# 手册', '', '## 1. 告警含义', '', '写入延迟告警。', '', '## 2. 五分钟分诊', '', '第一步：看磁盘。'].join('\n');
    const r2 = labChunk(md2, 'markdown', { mode: 'heading', size: 600, minChars: 80 });
    eq(r2.chunks.length, 2, '不同小节的短块不应合并');
    ok(r2.chunks[0].text.startsWith('## 1. 告警含义') && !r2.chunks[0].text.includes('第一步'),
      '第 1 块不应混入下一节内容');
    ok(r2.chunks[1].text.startsWith('## 2. 五分钟分诊'), '第 2 块应保持自己的小节标题');

    const csv = labChunk('ci_id,state\nCI-1,运行\nCI-2,停机\n', 'csv', { size: 600 });
    eq(csv.chunks.length, 2, 'CSV 每条记录一块');
    eq(csv.chunks[0].row, 2, 'CSV 首条记录在表头下一行');
    eq(csv.chunks[1].row, 3, 'CSV 行号应递增');
    ok(csv.chunks[0].text.includes('ci_id: CI-1'), 'CSV 块应带列名');
    eq(csv.chunks[0].from, -1, 'CSV 无字符区间');

    const w = fixedWindows('甲'.repeat(50), { size: 20, overlap: 5 });
    eq(w.length, 3, '50 字 / 窗口 20 / 步长 15 应有 3 个窗口');
    eq(w[0].from, 0, '首窗从 0 开始');
    eq(w[1].from, 15, '步长应为 块长 − 重叠');
    eq(w[2].to, 50, '末窗应覆盖到结尾');
    for (const x of w) ok(x.to - x.from <= 20, '窗口不得超过块长上限');
  });

  check('结果体检：指标对照参考区间 + 每条异常都给参数级建议', () => {
    const { buildReport, coverage } = require(path.join(ROOT, 'corpus', 'lab-report.cjs'));

    ok(coverage('etcd 写入延迟告警', '写入延迟告警：先看磁盘 IO') > 0.5, '覆盖率应识别中文 bigram 命中');
    eq(coverage('磁盘', '完全无关的一段文字'), 0, '不相关的块覆盖率应为 0');

    const sec = buildReport({
      query: '如何处理',
      top: [{ score: 0.9, sv: 0.7, sk: 2, full: '先看磁盘。再看日志。'.repeat(10), loc: { from: 1, to: 90 } }],
      answer: { text: '先看磁盘。', rank: 1 }, mode: 'section', ms: 40,
    });
    const cover = sec.metrics.find((m) => m.id === 'cover');
    ok(cover && cover.ref.includes('按节'), '按节模式应放宽问句词覆盖要求');
    eq(cover.refMin, 0.2, '按节模式的覆盖率下限');

    const good = buildReport({
      query: 'etcd 写入延迟告警如何处理',
      top: [
        { score: 0.92, sv: 0.68, sk: 4.2, full: '## 2. 五分钟分诊\n\netcd 写入延迟告警：先看磁盘 IO，再看 WAL。'.repeat(8), loc: { from: 10, to: 600 } },
        { score: 0.71, sv: 0.5, sk: 1, full: 'x', loc: { from: 0, to: 10 } },
      ],
      answer: { text: '第一步：看磁盘 IO。\n第二步：再看 WAL。', rank: 1 }, mode: 'sentence', ms: 60,
    });
    eq(good.verdict.level, 'good', '健康结果不应报异常');
    eq(good.metrics.length, 10, '体检指标数量（含步骤题答案形态）');
    eq(new Set(good.metrics.map((m) => m.id)).size, good.metrics.length, '指标 id 应唯一');
    for (const m of good.metrics) {
      ok(m.label && m.ref && m.display != null, `${m.id} 缺少展示字段`);
      ok(m.why && m.fix, `${m.id} 缺少原因或建议`);
    }
    const shape = good.metrics.find((m) => m.id === 'shape');
    ok(shape && shape.status === 'ok', '步骤型问题 + 含步骤答案应判正常');
    const flat = buildReport({
      query: 'etcd 写入延迟告警如何处理',
      top: [{ score: 0.9, sv: 0.68, sk: 2, full: '## 1. 告警含义\n\n写入延迟表示 WAL 超过 100ms。'.repeat(6), loc: { from: 0, to: 200 } }],
      answer: { text: '写入延迟表示 WAL 超过 100ms。', rank: 1 }, mode: 'section', ms: 30,
    });
    eq(flat.metrics.find((m) => m.id === 'shape').status, 'warn', '步骤型问题答成陈述句应提示可能选错小节');

    // 块长按本库均值判定：短小节语料不应被 150 字下限误判
    const shortPool = buildReport({
      query: 'etcd 告警',
      top: [{ score: 0.9, sv: 0.7, sk: 2, full: '## 1. 告警含义\n\n写入延迟表示 WAL 超过 100ms。', loc: { from: 0, to: 40 } }],
      answer: { text: '写入延迟表示 WAL 超过 100ms。', rank: 1 }, mode: 'sentence', ms: 30,
      poolLenAvg: 43,
    });
    eq(shortPool.metrics.find((m) => m.id === 'chunk').status, 'ok', '短小节语料的命中块不应判异常');
    ok(shortPool.metrics.find((m) => m.id === 'chunk').ref.includes('库均值'), '块长参考值应带本库均值');

    const bad = buildReport({
      query: 'etcd 写入延迟告警如何处理',
      top: [{ score: 0.51, sv: 0.31, sk: 0, full: '无关的一小段。', loc: { from: -1, to: -1 } }],
      answer: { text: '', rank: 0 }, mode: 'sentence', ms: 900,
    });
    eq(bad.verdict.level, 'bad', '低相似度 + 空答案应判异常');
    ok(bad.verdict.nBad >= 4, `异常项应不少于 4 个，实际 ${bad.verdict.nBad}`);
    const flagged = bad.metrics.filter((m) => m.status !== 'ok');
    for (const m of flagged) ok(m.fix.length > 10, `${m.id} 的建议太短，无法指导下一步`);

    const none = buildReport({ query: 'x', top: [], answer: {}, mode: 'sentence', ms: 1 });
    eq(none.verdict.level, 'bad', '空召回应直接判异常');
  });

  console.log(`\n通过 ${pass} 项，失败 ${fails.length} 项`);
  if (fails.length) { console.log('失败项：\n - ' + fails.join('\n - ')); process.exit(1); }
  const rows = Object.entries(summary).map(([m, s]) => `${m.padEnd(9)} Hit@1 ${s.hit1}/${s.nAns}  MRR ${s.mrr.toFixed(3)}  答对 ${s.ansAcc}/15`).join('\n');
  console.log('\n实测：\n' + rows + (ALL ? '' : '\n（只跑了 recur；全量请加 --all）'));
  console.log('\n验证全部通过 ✅');
})();
