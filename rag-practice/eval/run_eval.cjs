#!/usr/bin/env node
/* RAG 评测: 跑 golden set × (切法 × alpha) 网格, 出 Hit@K / MRR / 答案命中率 / 拒答率.
   依赖本地 server: node server.cjs (默认 :8080)
   用法示例:
     node eval/run_eval.cjs
     node eval/run_eval.cjs --methods recur,tablerow --alphas 0.5,0.7,1 --topK 5
     node eval/run_eval.cjs --q Q01,Q09,Q12            # 只跑几题
     node eval/run_eval.cjs --base http://localhost:8080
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
const ONLY = argv.q ? argv.q.split(',') : null;

const norm = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
const golden = JSON.parse(fs.readFileSync(path.join(__dirname, 'golden_moutai.json'), 'utf8'));
const items = golden.items.filter((it) => !ONLY || ONLY.includes(it.id));

async function search(body) {
  const r = await fetch(BASE + '/api/search', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200));
  return r.json();
}

async function evalOne(method, alpha) {
  const rows = [];
  for (const it of items) {
    const res = await search({ query: it.q, topK: TOPK, alpha, metric: 'cosine', pool: POOL, method });
    const texts = (res.top || []).map((h) => norm(h.full != null ? h.full : h.snippet));
    const answerText = res.answer ? res.answer.text || '' : '';
    const bestSv = Math.max(0, ...(res.top || []).map((h) => h.sv || 0));
    let hitRank = 0, ansOk = false;
    if (it.reject) {
      ansOk = bestSv < 0.55 || /不予回答|无法回答/.test(answerText);
    } else {
      const gs = it.gold.map(norm);
      const ri = texts.findIndex((t) => gs.some((g) => t.includes(g)));
      hitRank = ri >= 0 ? ri + 1 : 0;
      ansOk = gs.some((g) => norm(answerText).includes(g));
    }
    rows.push({ id: it.id, q: it.q, gold: it.gold || null, reject: !!it.reject, hitRank, ansOk, bestSv: +bestSv.toFixed(4), top1: (res.top && res.top[0] && res.top[0].title) || '-' });
  }
  return rows;
}

(async () => {
  console.log(`评测: pool=${POOL} topK=${TOPK} 题数=${items.length} 网格=${METHODS.length}切法 × ${ALPHAS.length}α\n`);
  const results = [];
  for (const method of METHODS) {
    for (const alpha of ALPHAS) {
      let rows;
      try { rows = await evalOne(method, alpha); }
      catch (e) { console.log(`!! ${method} α=${alpha} FAILED: ${e.message}`); continue; }
      const n = rows.length;
      const hit1 = rows.filter((r) => r.hitRank === 1).length;
      const hitK = rows.filter((r) => r.hitRank >= 1).length;
      const mrr = rows.reduce((a, r) => a + (r.hitRank ? 1 / r.hitRank : 0), 0) / n;
      const ansAcc = rows.filter((r) => r.ansOk).length;
      results.push({ method, alpha, n, hit1, hitK, mrr: +mrr.toFixed(3), ansAcc, rows });
      console.log(`${method.padEnd(9)} a=${alpha}  Hit@1=${String(Math.round((hit1 / n) * 100)).padStart(3)}%  Hit@${TOPK}=${String(Math.round((hitK / n) * 100)).padStart(3)}%  MRR=${mrr.toFixed(3)}  答对=${String(Math.round((ansAcc / n) * 100)).padStart(3)}%`);
    }
  }

  // 热力图: 切法 × alpha, 值=Hit@K
  if (results.length) {
    console.log('\n热力图 (Hit@' + TOPK + '):');
    console.log('方法'.padEnd(11) + ALPHAS.map((a) => ('a=' + a).padStart(9)).join(''));
    for (const m of METHODS) {
      const cells = ALPHAS.map((a) => {
        const r = results.find((x) => x.method === m && x.alpha === a);
        return (r ? Math.round((r.hitK / r.n) * 100) + '%' : '-').padStart(9);
      });
      console.log(m.padEnd(11) + cells.join(''));
    }
  }

  const outdir = path.join(__dirname, 'runs');
  fs.mkdirSync(outdir, { recursive: true });
  const file = path.join(outdir, `eval_${POOL}_${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
  fs.writeFileSync(file, JSON.stringify({ ts: new Date().toISOString(), pool: POOL, topK: TOPK, methods: METHODS, alphas: ALPHAS, results }, null, 2));

  const best = [...results].sort((a, b) => (b.hitK - a.hitK) || (b.hit1 - a.hit1) || (b.mrr - a.mrr))[0];
  if (best) {
    console.log(`\n最优(按 Hit@${TOPK}): ${best.method} α=${best.alpha}  Hit@1=${best.hit1}/${best.n} Hit@${TOPK}=${best.hitK}/${best.n} 答对=${best.ansAcc}/${best.n}`);
    const miss = best.rows.filter((r) => !r.ansOk);
    if (miss.length) { console.log('该组合答错的题:'); miss.forEach((r) => console.log(`  ${r.id} ${r.reject ? '[拒答]' : ''} Top1=${r.top1} bestSv=${r.bestSv}  ${r.q}`)); }
  }
  console.log('\n结果已写入 ' + file);
})();
