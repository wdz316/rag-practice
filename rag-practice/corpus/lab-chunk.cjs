// 语料实验台的切块器（纯函数，不碰模型、不读磁盘）
// 与 corpus/ingest.cjs 同源：同一套 frontmatter 剥离、去噪、标题分节；
// 区别只有两点：① 块长/最小块/重叠是参数；② 每块带回"在清洗后正文里的字符区间"，供页面做原文定位。
const { splitFrontmatter, cleanMarkup, parseCsv, toObjects } = require('./ingest.cjs');

const MODES = {
  heading: '按标题分节：1–3 级标题切节，节内按段落装到块长上限（结构最清楚）',
  fixed: '固定窗口：按字数硬切 + 重叠（讲"切断了怎么办"最直观）',
  para: '按段落：只按空行分段，不按字数合并（长短不齐，但边界最自然）',
};

const clamp = (v, lo, hi, d) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d;
};
function optsOf(o = {}) {
  const size = clamp(o.size, 120, 2000, 600);
  return {
    mode: MODES[o.mode] ? o.mode : 'heading',
    size,
    minChars: clamp(o.minChars, 0, 800, 80),
    overlap: Math.min(clamp(o.overlap, 0, 800, 0), Math.floor(size / 2)),
  };
}

/** 超长段：优先在句末切，切不到才硬切 */
function hardSplit(text, max) {
  const out = [];
  let rest = String(text);
  while (rest.length > max) {
    let cut = -1;
    for (let i = max - 1; i >= Math.floor(max * 0.55); i--) {
      if ('。！？.!?\n；;'.includes(rest[i])) { cut = i + 1; break; }
    }
    if (cut <= 0) cut = max;
    const piece = rest.slice(0, cut).trim();
    if (piece) out.push(piece);
    rest = rest.slice(cut).trim();
  }
  if (rest.trim()) out.push(rest.trim());
  return out;
}

/** Markdown 1–3 级标题 → 节；RST 用下划线标题；其余整篇一节 */
function sectionsOf(body, type) {
  const lines = String(body).split('\n');
  const secs = [];
  let stack = [];
  let buf = [];
  const flush = () => {
    const text = buf.join('\n').trim();
    if (text) secs.push({ text, path: stack.slice() });
    buf = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (type === 'markdown') {
      const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (m && m[1].length <= 3) {
        flush();
        const level = m[1].length;
        stack = stack.filter((s) => s.level < level);
        stack.push({ level, title: m[2].replace(/\s*\{#[^}]*\}\s*$/, '').trim() });
        continue;
      }
    } else if (type === 'rst') {
      const next = lines[i + 1] || '';
      const under = /^([=\-~^"'`#*+])\1{2,}\s*$/.test(next);
      const over = i > 0 && /^([=\-~^"'`#*+])\1{2,}\s*$/.test(lines[i - 1]);
      if (line.trim() && under && !over && line.length < 100) {
        flush();
        stack = [{ level: 1, title: line.trim() }];
        i += 1;
        continue;
      }
    }
    buf.push(line);
  }
  flush();
  return secs;
}

/** 节 → 块：节内按空行分段，装到 size 为止；过短块并入上一块（同一节内） */
const pathKey = (p) => (p || []).map((s) => (typeof s === 'string' ? s : s.title)).join('/');

function packSections(secs, { size, minChars }) {
  const out = [];
  for (const sec of secs) {
    let cur = '';
    for (const para of sec.text.split(/\n{2,}/)) {
      if (!para.trim()) continue;
      for (const piece of para.length > size ? hardSplit(para, size) : [para.trim()]) {
        if (cur && (cur + '\n\n' + piece).length > size) { out.push({ text: cur, path: sec.path }); cur = piece; }
        else cur = cur ? cur + '\n\n' + piece : piece;
      }
    }
    if (cur) out.push({ text: cur, path: sec.path });
  }
  const merged = [];
  for (const c of out) {
    const prev = merged[merged.length - 1];
    const sameSec = prev && pathKey(prev.path) === pathKey(c.path);
    if (prev && sameSec && c.text.length < minChars && (prev.text + '\n\n' + c.text).length <= Math.max(size, minChars) * 1.6) {
      prev.text = prev.text + '\n\n' + c.text;
    } else merged.push({ text: c.text, path: c.path.slice() });
  }
  return merged;
}

/** 固定窗口 + 重叠；窗口尾部 20% 内碰得到句末就在那里收口 */
function fixedWindows(text, { size, overlap }) {
  const out = [];
  const stride = Math.max(1, size - overlap);
  let s = 0;
  while (s < text.length) {
    let end = Math.min(text.length, s + size);
    if (end < text.length) {
      for (let i = end; i > s + Math.floor(size * 0.8); i--) {
        if ('。！？.!?\n'.includes(text[i - 1])) { end = i; break; }
      }
    }
    const piece = text.slice(s, end).trim();
    if (piece) out.push({ text: piece, path: [], from: s, to: end });
    if (end >= text.length) break;
    s += stride;
  }
  return out;
}

const TYPE_OF = (name) => {
  const ext = String(name || '').toLowerCase().split('.').pop();
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'rst') return 'rst';
  if (ext === 'csv') return 'csv';
  if (ext === 'txt') return 'plain';
  return null;
};

/** 入口：一份文件 → 块。返回 body（清洗后正文）、chunks（带 path/from/to/row） */
function labChunk(rawText, type, options = {}) {
  const opts = optsOf(options);
  const text = String(rawText == null ? '' : rawText).replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ');
  const t = type || 'plain';

  if (t === 'csv') {
    const table = parseCsv(text);
    const recs = toObjects(table);
    const chunks = [];
    recs.forEach((r, i) => {
      const line = table.header.map((h) => `${h}: ${r[h] == null ? '' : r[h]}`).join('\n');
      for (const piece of line.length > opts.size ? hardSplit(line, opts.size) : [line]) {
        chunks.push({ text: piece, path: [], row: i + 2, from: -1, to: -1 });
      }
    });
    return { type: t, bodyChars: text.length, body: text, chunks, header: table.header };
  }

  const fm = t === 'markdown' ? splitFrontmatter(text) : { meta: {}, body: text };
  const body = cleanMarkup(fm.body);
  const raw = opts.mode === 'fixed' ? fixedWindows(body, opts) : packSections(sectionsOf(body, t), opts);
  // 块首带上标题路径（同仪表盘的 struct 切法：每块盖个"这是哪一节"的章），
  // 这样"如何处理"这类问题能按节回答；字符区间仍指向节内正文，不含这行标题。
  let cursor = 0;
  const chunks = raw.map((c) => {
    const titles = (c.path || []).map((s) => (typeof s === 'string' ? s : s.title));
    // 只盖最深一级标题：盖上整条路径会把文档大标题抄进每一块，问句里的专有名词会在每节都"命中"，
    // 反而分不出哪一节才是答案。完整路径放在 loc 里给页面显示。
    const prefix = titles.length ? '## ' + titles[titles.length - 1] : '';
    let from = opts.mode === 'fixed' && c.from != null ? c.from : body.indexOf(c.text, cursor);
    if (from < 0) from = body.indexOf(c.text);
    if (from < 0) from = body.indexOf(String(c.text).split('\n')[0].slice(0, 60)); // 短块合并后已不是原文连续片段
    if (from >= 0) cursor = from + c.text.length;
    return {
      text: prefix ? prefix + '\n\n' + c.text : c.text,
      path: titles,
      from,
      to: from >= 0 ? from + c.text.length : -1,
    };
  });
  return { type: t, bodyChars: body.length, body, chunks, meta: fm.meta };
}

module.exports = { labChunk, optsOf, sectionsOf, packSections, fixedWindows, hardSplit, clamp, MODES, TYPE_OF };
