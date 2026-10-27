const fs = require('fs');
const P = 'C:/Users/Lenovo/Documents/Default Project/pdf-practice/';
const OUT = process.env.TEMP + '/opencode/titlemap_out.txt';
const lines = [];
const log = (...a) => lines.push(a.join(' '));
const clean = fs.readFileSync(P + 'moutai2024.clean.txt', 'utf8');

// 8 main statement headings (合并/母公司 x 4 statements), located in the statements block
const re = /(合并|母公司)(资产负债表|利润表|现金流量表|所有者权益变动表)/g;
let m, heads = [];
while ((m = re.exec(clean))) heads.push({ pos: m.index, title: m[0] });
heads = heads.filter((h) => h.pos > 58000 && h.pos < 82000).sort((a, b) => a.pos - b.pos);
log('statement headings:');
heads.forEach((h) => log(`  @${h.pos} ${h.title}`));

const v2 = fs.readFileSync(P + 'moutai_chunks_v2.jsonl', 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
const groups = new Map();
v2.forEach((c) => { const g = c.chunk_id.replace(/row\d+$/, ''); if (!groups.has(g)) groups.set(g, { id: g, src: c.source, texts: [] }); groups.get(g).texts.push(c.text); });

const numRe = /\d{1,3}(?:,\d{3})+(?:\.\d+)?/g;
const count = (s, sub) => s.split(sub).length - 1;

log('\npages 59-76 table groups -> title:');
const map = {};
[...groups.values()].forEach((g) => {
  const page = +(/T(\d+)_/.exec(g.id) || [])[1];
  if (!(page >= 59 && page <= 76)) return;
  const toks = [...new Set((g.texts.join('\n').match(numRe) || []))].filter((t) => t.replace(/[^\d]/g, '').length >= 7);
  if (!toks.length) { log(`  ${g.id} p${page} -> (no distinctive number)`); return; }
  toks.sort((a, b) => (count(clean, a) - count(clean, b)) || (b.length - a.length));
  const pick = toks[0];
  const p = clean.indexOf(pick);
  const h = [...heads].reverse().find((x) => x.pos <= p);
  const title = h ? h.title : null;
  map[g.id] = title;
  log(`  ${g.id} p${page} -> ${title || '(none)'}   [pick=${pick} occ=${count(clean, pick)} pos=${p}]  row2="${String(g.texts[1] || g.texts[0]).slice(0, 70)}"`);
});
log('\nassigned=' + Object.values(map).filter(Boolean).length + ' / groups=' + Object.keys(map).length);
fs.writeFileSync(OUT, lines.join('\n'), 'utf8');
console.log('wrote ' + OUT);
