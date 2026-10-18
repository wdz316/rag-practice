// 给「财务报表」行/块补上所属报表标题（合并利润表/母公司利润表/…），重建 recur 与 tablerow 两池
// 动机：报表行本身不含报表名，"合并/母公司"限定词只落在相邻块 → 段级丢失，Q09 会取错报表口径。
// 做法：用清洗后正文里 8 张财报标题的位置，给落在报表区间内的块前置一行标题；只重算受影响块向量。
// 用法：node apply_titles.cjs  （以 _bak_titles/ 为基准，幂等；不改块边界、只改文本与向量）
const fs = require('fs');
const path = require('path');
const { pipeline } = require('@xenova/transformers');
const D = __dirname;
const MODEL = 'Xenova/bge-small-zh-v1.5';
const OUT = process.env.TEMP + '/opencode/apply_titles_out.txt';
const log = []; const L = (...a) => log.push(a.join(' '));

const clean = fs.readFileSync(path.join(D, 'moutai2024.clean.txt'), 'utf8');

// 8 张主表标题（只取报表本体区块；跳过审计报告里提及的那几处 ~58136）
const re = /(合并|母公司)(资产负债表|利润表|现金流量表|所有者权益变动表)/g;
let m, heads = [];
while ((m = re.exec(clean))) heads.push({ pos: m.index, title: m[0] });
heads = heads.filter((h) => h.pos >= 61300 && h.pos <= 77900).sort((a, b) => a.pos - b.pos);
const R0 = 61383, R1 = 77854; // 合并资产负债表 标题 ~ 三、公司基本情况（附注起始）之前
const titleAt = (pos) => { if (pos < R0 || pos > R1) return null; const h = [...heads].reverse().find((x) => x.pos <= pos); return h ? h.title : null; };
L('heads: ' + heads.map((h) => h.title + '@' + h.pos).join(', '));

const numRe = /\d{1,3}(?:,\d{3})+(?:\.\d+)?/g;
const occ = (s) => clean.split(s).length - 1;
// 表 -> 标题：按页序推进的单调度游标，避免重复数字被拉回前面的报表
function buildMap(items) {
  const groups = new Map();
  items.forEach((c) => { const g = c.chunk_id.replace(/row\d+$/, ''); if (!groups.has(g)) groups.set(g, { id: g, texts: [] }); groups.get(g).texts.push(c.text); });
  const gl = [...groups.values()].filter((g) => { const p = +(/T(\d+)_/.exec(g.id) || [])[1]; return p >= 58 && p <= 74; })
    .sort((a, b) => { const A = /T(\d+)_(\d+)/.exec(a.id), B = /T(\d+)_(\d+)/.exec(b.id); return A[1] - B[1] || A[2] - B[2]; });
  let cursor = R0; const map = {};
  for (const g of gl) {
    const toks = [...new Set((g.texts.join('\n').match(numRe) || []))].filter((t) => t.replace(/[^\d]/g, '').length >= 7);
    toks.sort((a, b) => occ(a) - occ(b) || b.length - a.length);
    let pos = -1;
    for (const t of toks) { const i = clean.indexOf(t, cursor); if (i >= 0 && i < R1) { pos = i; break; } }
    if (pos >= 0) { const ttl = titleAt(pos); if (ttl) { map[g.id] = ttl; cursor = pos; } }
  }
  return map;
}

// 备份（幂等）
const BAK = path.join(D, '_bak_titles');
if (!fs.existsSync(BAK)) fs.mkdirSync(BAK);
const FILES = ['moutai_chunks_v2.jsonl', 'moutai_embeddings_v2.json', 'chunks_moutai_recur.json', 'emb_moutai_recur.json', 'moutai_chunks.jsonl', 'moutai_embeddings.json'];
FILES.forEach((f) => { const dst = path.join(BAK, f); if (!fs.existsSync(dst)) fs.copyFileSync(path.join(D, f), dst); });
L('backups -> _bak_titles (' + FILES.length + ' files)');

// ---- 1) tablerow 池（v2）：表/行块按表标题；文本块按在正文里的位置
const v2 = fs.readFileSync(path.join(D, 'moutai_chunks_v2.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const v2emb = JSON.parse(fs.readFileSync(path.join(D, 'moutai_embeddings_v2.json'), 'utf8'));
if (v2emb.length !== v2.length) throw new Error('v2 块/向量数对不上');
const tmap = buildMap(v2);
L('table map: ' + JSON.stringify(tmap));
const v2ch = [];
v2.forEach((c, i) => {
  let t = null;
  if (c.chunk_type === 'table' || c.chunk_type === 'table_row') t = tmap[c.chunk_id.replace(/row\d+$/, '')] || null;
  else { const c40 = String(c.text).slice(0, 40); if (occ(c40) === 1) t = titleAt(clean.indexOf(c40)); }
  if (t) { c.text = t + '\n' + c.text; v2ch.push(i); }
});
L('v2 titled = ' + v2ch.length + ' / ' + v2.length);

// ---- 2) recur 池正文块：重建（带 offset）→ 校验与原文件逐字一致 → 前置标题
const existing = JSON.parse(fs.readFileSync(path.join(D, 'chunks_moutai_recur.json'), 'utf8'));
const recEmb = JSON.parse(fs.readFileSync(path.join(D, 'emb_moutai_recur.json'), 'utf8'));
if (recEmb.length !== existing.length) throw new Error('recur 块/向量数对不上');
const splitSent = (t) => t.split(/(?<=[。！？])/).map((s) => s.trim()).filter(Boolean);
const raw = []; let pcursor = 0;
clean.split(/\n\s*\n/).forEach((p) => {
  p = p.trim(); if (!p) return;
  let pOff = clean.indexOf(p, pcursor); if (pOff < 0) pOff = pcursor; else pcursor = pOff + p.length;
  let sc = pOff;
  splitSent(p).forEach((s) => {
    let sOff = clean.indexOf(s, sc); if (sOff < 0) sOff = sc; else sc = sOff + s.length;
    if (s.length <= 500) raw.push({ title: `moutai2024#MR${raw.length}`, context: s, _m: true, off: sOff });
    else s.split(/(?<=[；，、])/).forEach((ss) => { const t = ss.trim(); let o = clean.indexOf(t, sc); if (o < 0) o = sc; else sc = o + t.length; raw.push({ title: `moutai2024#MR${raw.length}`, context: t, off: o }); });
  });
});
const merged = []; let cur = null;
for (const c of raw) { if (c._m && cur && (cur.context + c.context).length <= 500) cur.context += c.context; else { if (cur) { delete cur._m; merged.push(cur); } cur = { ...c }; } }
if (cur) { delete cur._m; merged.push(cur); }
const rebuilt = merged.filter((c) => c.context.trim().length >= 40);
let same = rebuilt.length === existing.length;
if (same) for (let i = 0; i < rebuilt.length; i++) if (rebuilt[i].context !== existing[i].context) { same = false; break; }
L('recur rebuild: ' + rebuilt.length + ' vs existing ' + existing.length + ' identical=' + same);
const recCh = [];
if (same) rebuilt.forEach((c, i) => { const t = titleAt(c.off); if (t) { c.context = t + '\n' + c.context; recCh.push(i); } });
L('recur titled = ' + recCh.length);

// ---- 3) recur 池共享的 269 张整表（v1）
const v1 = fs.readFileSync(path.join(D, 'moutai_chunks.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const v1emb = JSON.parse(fs.readFileSync(path.join(D, 'moutai_embeddings.json'), 'utf8'));
if (v1emb.length !== v1.length) throw new Error('v1 块/向量数对不上');
const v1map = buildMap(v1.filter((c) => c.chunk_type === 'table'));
const v1ch = [];
v1.forEach((c, i) => { if (c.chunk_type !== 'table') return; const t = v1map[c.chunk_id]; if (t) { c.text = t + '\n' + c.text; v1ch.push(i); } });
L('v1 tables titled = ' + v1ch.length);

// ---- 重算受影响块向量并落盘
(async () => {
  const ex = await pipeline('feature-extraction', MODEL);
  const embedAll = async (label, arr, idx, get, emb) => {
    const t0 = Date.now();
    for (let j = 0; j < idx.length; j++) {
      const o = await ex(get(arr[idx[j]]).slice(0, 1500), { pooling: 'mean', normalize: true });
      emb[idx[j]] = Array.from(o.data);
    }
    L(`embed ${label}: ${idx.length} chunks in ${Math.round((Date.now() - t0) / 1000)}s`);
  };
  await embedAll('v2', v2, v2ch, (c) => c.text, v2emb);
  if (same) await embedAll('recur', rebuilt, recCh, (c) => c.context, recEmb);
  await embedAll('v1', v1, v1ch, (c) => c.text, v1emb);

  fs.writeFileSync(path.join(D, 'moutai_chunks_v2.jsonl'), v2.map((c) => JSON.stringify(c)).join('\n') + '\n');
  fs.writeFileSync(path.join(D, 'moutai_embeddings_v2.json'), JSON.stringify(v2emb));
  if (same) {
    fs.writeFileSync(path.join(D, 'chunks_moutai_recur.json'), JSON.stringify(rebuilt));
    fs.writeFileSync(path.join(D, 'emb_moutai_recur.json'), JSON.stringify(recEmb));
  }
  fs.writeFileSync(path.join(D, 'moutai_chunks.jsonl'), v1.map((c) => JSON.stringify(c)).join('\n') + '\n');
  fs.writeFileSync(path.join(D, 'moutai_embeddings.json'), JSON.stringify(v1emb));
  L('written: v2=' + v2ch.length + ', recur=' + recCh.length + ', v1=' + v1ch.length);
  fs.writeFileSync(OUT, log.join('\n'), 'utf8');
  console.log('DONE -> ' + OUT);
})().catch((e) => { L('ERR ' + e.message); fs.writeFileSync(OUT, log.join('\n'), 'utf8'); console.error(e); process.exit(1); });
