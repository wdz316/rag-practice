// 就地清洗 tablerow 池：块边界与块ID 一律不动，只删除每块文本里的"运行页眉/页码/分页符"行
// 理由：重建窗口会改变 500/100 字符对齐，把个别答案切到边界外（混淆变量）；
//       就地删除既除污染、又保持原对齐，只重算受影响块的向量。
// 用法：node strip_v2_headers.cjs   （以 _bak_v2_raw/ 为基准，幂等）
const fs = require('fs');
const path = require('path');
const { pipeline } = require('@xenova/transformers');

const D = __dirname;
const MODEL = 'Xenova/bge-small-zh-v1.5';
const BASE = path.join(D, '_bak_v2_raw');
const chunksPath = path.join(D, 'moutai_chunks_v2.jsonl');
const embPath = path.join(D, 'moutai_embeddings_v2.json');

// 整行才删（^...$），避免误伤正文里的同类词
const DROP = [
  /^贵州茅台酒股份有限公司[ \t]*2024[ \t]*年年度报告$/,
  /^\d+\s*\/\s*143$/,
  /^-{0,2}\s*\d+\s*of\s*143\s*-{0,2}$/,
];
const chunks = fs.readFileSync(path.join(BASE, 'moutai_chunks_v2.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const emb = JSON.parse(fs.readFileSync(path.join(BASE, 'moutai_embeddings_v2.json'), 'utf8'));
if (emb.length !== chunks.length) throw new Error('raw 备份的块与向量对不上');

const changedIdx = [];
chunks.forEach((c, i) => {
  if (c.chunk_type !== 'text') return;
  const lines = c.text.split('\n');
  const kept = lines.filter((l) => !DROP.some((re) => re.test(l.trim())));
  if (kept.length !== lines.length) { c.text = kept.join('\n'); changedIdx.push(i); }
});
console.log(`块 ${chunks.length}，其中文本块 ${chunks.filter((c) => c.chunk_type === 'text').length}，需重算向量 ${changedIdx.length}`);

(async () => {
  const ex = await pipeline('feature-extraction', MODEL);
  const t0 = Date.now();
  for (let j = 0; j < changedIdx.length; j++) {
    const i = changedIdx[j];
    const o = await ex(chunks[i].text.slice(0, 1500), { pooling: 'mean', normalize: true });
    emb[i] = Array.from(o.data);
    if ((j + 1) % 100 === 0 || j + 1 === changedIdx.length) console.log(`  重算 ${j + 1}/${changedIdx.length}  ${Math.round((Date.now() - t0) / 1000)}s`);
  }
  const bak = path.join(D, '_bak_v2_prestrip');
  if (!fs.existsSync(bak)) fs.mkdirSync(bak);
  if (fs.existsSync(chunksPath)) fs.copyFileSync(chunksPath, path.join(bak, 'moutai_chunks_v2.jsonl'));
  if (fs.existsSync(embPath)) fs.copyFileSync(embPath, path.join(bak, 'moutai_embeddings_v2.json'));
  fs.writeFileSync(chunksPath, chunks.map((c) => JSON.stringify(c)).join('\n') + '\n');
  fs.writeFileSync(embPath, JSON.stringify(emb));
  const txt = chunks.filter((c) => c.chunk_type === 'text');
  let resid = 0;
  txt.forEach((c) => { if (c.text.split('\n').some((l) => DROP.some((re) => re.test(l.trim())))) resid++; });
  console.log(`写出(就地清洗)：chunks ${chunks.length}，embeddings ${emb.length}`);
  console.log(`  文块残留页眉/页码/分页符 = ${resid}（应为 0）`);
})();
