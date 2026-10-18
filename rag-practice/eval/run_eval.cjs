#!/usr/bin/env node
/* RAG 评测: golden set × (切法 × alpha × 答案模式) 网格, 出 Hit@K / MRR / 答对率 / 无答案识别率.
   依赖本地 server: node server.cjs (默认 :8080)
   用法示例:
     node eval/run_eval.cjs
     node eval/run_eval.cjs --methods recur --alphas 0.5 --modes chunk,line,sentence
     node eval/run_eval.cjs --methods recur,tablerow --alphas 0.3,0.5,0.7 --modes line
     node eval/run_eval.cjs --q Q01,Q09,Q12
*/
const fs = require('fs');
const path = require('path');

const argv = {};
for (let i = 2; i < process.argv.length; i++) if (process.argv[i].startsWith('--')) argv[process.argv[i].slice(2)] = process.argv[i + 1];
const BASE = argv.base || 'http://localhost:8080';
const POOL = argv.pool || 'moutai';
const TOPK = +(argv.topK || 5);
const METHODS = (argv.methods || 'fixed500,para,recur,punct,struct,child,tablerow').split(',');
const ALPHAS = (argv.alphas || '0.7,1').split(',').map(Number);
const MODES = (argv.modes || argv.mode || 'line').split(',');
const ONLY = argv.q ? argv.q.split(',') : null;

const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
const golden = JSON.parse(fs.readFileSync(path.join(__dirname, 'golden_moutai.json'), 'utf8'));
const items = golden.items.filter((it) => !ONLY || ONLY.includes(it.id));

async function search(body) {
  const r = await fetch(BASE + '/api/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}

async function evalOne(method, alpha, mode) {
  const rows = [];
  for (const it of items) {
    const res = await search({ query: it.q, topK: TOPK, alpha, metric: 'cosine', pool: POOL, method, mode });
    const texts = (res.top || []).map((h) => norm(h.full != null ? h.full : h.snippet));
    const answerText = res.answer ? res.answer.text || '' : '';
    const bestSv = Math.max(0, ...(res.top || []).map((h) => h.sv || 0));
    let hitRank = 0, ansOk = false;
    if (it.reject) {
      ansOk = !!res.fallback; // 「没有合适答案」的题：看是否真的回了委婉提示（server.cjs noAnswerGate）
    } else {
      const gs = it.gold.map(norm);
      const ri = texts.findIndex((t) => gs.some((g) => t.includes(g)));
      hitRank = ri >= 0 ? ri + 1 : 0;
      ansOk = gs.some((g) => norm(answerText).includes(g));
    }
    rows.push({ id: it.id, q: it.q, gold: it.gold || null, reject: !!it.reject, hitRank, ansOk, ansLen: norm(answerText).length, bestSv: +bestSv.toFixed(4), top1: (res.top && res.top[0] && res.top[0].title) || '-', ans: String(answerText).replace(/\s+/g, ' ').slice(0, 80) });
  }
  return rows;
}

const pct = (a, b) => String(Math.round((a / b) * 100)).padStart(3) + '%';

(async () => {
  console.log(`评测: pool=${POOL} topK=${TOPK} 题数=${items.length} 网格=${METHODS.length}切法 × ${ALPHAS.length}α × ${MODES.length}模式\n`);
  const results = [];
  for (const mode of MODES) {
    if (MODES.length > 1) console.log(`--- 答案模式 = ${mode} ---`);
    for (const method of METHODS) {
      for (const alpha of ALPHAS) {
        let rows;
        try { rows = await evalOne(method, alpha, mode); }
        catch (e) { console.log(`!! ${method} α=${alpha} ${mode} FAILED: ${e.message}`); continue; }
        const n = rows.length;
        const ansRows = rows.filter((r) => !r.reject), nAns = ansRows.length; // 无答案题不计入检索指标
        const hit1 = ansRows.filter((r) => r.hitRank === 1).length;
        const hitK = ansRows.filter((r) => r.hitRank >= 1).length;
        const mrr = ansRows.reduce((a, r) => a + (r.hitRank ? 1 / r.hitRank : 0), 0) / (nAns || 1);
        const ansAcc = rows.filter((r) => r.ansOk).length;
        const shortAcc = rows.filter((r) => r.ansOk && r.ansLen <= 150).length; // 又对又短
        const avgLen = Math.round(rows.reduce((a, r) => a + r.ansLen, 0) / n);
        results.push({ mode, method, alpha, n, nAns, hit1, hitK, mrr: +mrr.toFixed(3), ansAcc, shortAcc, avgLen, rows });
        console.log(`${mode.padEnd(8)} ${method.padEnd(9)} a=${alpha}  Hit@1=${pct(hit1, nAns)}  Hit@${TOPK}=${pct(hitK, nAns)}(有答案${nAns}题)  MRR=${mrr.toFixed(3)}  含答=${pct(ansAcc, n)}  准且短=${pct(shortAcc, n)}  均长=${avgLen}字`);
      }
    }
  }

  // 热力图: 每种模式 切法 × alpha, 值=答对率(最能反映端到端效果)
  for (const mode of MODES) {
    const sub = results.filter((r) => r.mode === mode);
    if (!sub.length) continue;
    console.log(`\n热力图·答对率 [模式=${mode}]:`);
    console.log('方法'.padEnd(11) + ALPHAS.map((a) => ('a=' + a).padStart(9)).join(''));
    for (const m of METHODS) {
      const cells = ALPHAS.map((a) => { const r = sub.find((x) => x.method === m && x.alpha === a); return (r ? pct(r.ansAcc, r.n) : '-').padStart(9); });
      console.log(m.padEnd(11) + cells.join(''));
    }
  }

  const outdir = path.join(__dirname, 'runs');
  fs.mkdirSync(outdir, { recursive: true });
  const file = path.join(outdir, `eval_${POOL}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify({ ts: new Date().toISOString(), pool: POOL, topK: TOPK, methods: METHODS, alphas: ALPHAS, modes: MODES, results }, null, 2));

  const best = [...results].sort((a, b) => (b.ansAcc - a.ansAcc) || (b.hitK - a.hitK) || (b.hit1 - a.hit1))[0];
  if (best) {
    console.log(`\n最优(按答对率): 模式=${best.mode} 切法=${best.method} α=${best.alpha}  答对=${best.ansAcc}/${best.n}  Hit@1=${best.hit1}/${best.nAns}  Hit@${TOPK}=${best.hitK}/${best.nAns}（检索指标只在有答案的 ${best.nAns} 题上算）`);
    const miss = best.rows.filter((r) => !r.ansOk);
    if (miss.length) { console.log('该组合答错的题:'); miss.forEach((r) => console.log(`  ${r.id}${r.reject ? '[无答案]' : ''} Top1=${r.top1} 答="${r.ans}"`)); }
  }
  console.log('\n结果已写入 ' + file);
})();
