#!/usr/bin/env node
/**
 * 导入体检：把「磁盘文件 → 登记清单 → 统一记录 → 切块」逐层对账，产出 import-report.json
 *
 * 用法：
 *   node corpus/audit.cjs            # 体检 corpus/，写 corpus/import-report.json
 *   node corpus/audit.cjs <dir>      # 体检任意语料目录（需有 manifest.json）
 *
 * 查的是四类问题：
 *   ① 漏：磁盘上有内容文件、清单里没登记（导入器不会处理它）
 *   ② 断：清单登记了、磁盘上找不到
 *   ③ 变：文件被改过但 manifest 的 sha256 没更新（产物与源不一致）
 *   ④ 丢：原文 → 去噪 → 切块 这条链上，字符/段落有没有掉（标题被剥进 heading_path、
 *      注释被清掉是可解释的；无法解释的残差才是问题）
 *
 * 设计约束：确定性（同一输入两次构建 content_hash 一致，generated_at 不参与哈希）、不引第三方依赖。
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const {
  buildLibrary, parseCsv, toObjects, parseDocument, splitFrontmatter, MAX_CHUNK, MIN_CHUNK,
} = require('./ingest.cjs');

const ns = (s) => String(s == null ? '' : s).replace(/\s+/g, '');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const ratio = (a, b) => (b ? +(a / b).toFixed(4) : 1);

/* 内容类扩展名：出现在语料目录里就该被登记，否则就是漏 */
const CONTENT_EXT = new Set([
  '.md', '.markdown', '.rst', '.txt', '.csv', '.tsv', '.json', '.xml', '.yaml', '.yml',
  '.png', '.jpg', '.jpeg', '.gif', '.svg', '.webp', '.pdf',
  '.docx', '.doc', '.xlsx', '.xls', '.pptx', '.ppt', '.eml', '.msg', '.mdmp',
]);
/* 当前导入器能处理的内容类型（其余的会进 unsupported，提示"看见了但没解析"） */
const SUPPORTED_EXT = new Set(['.md', '.markdown', '.rst', '.txt', '.csv', '.png']);
/* 语料目录里的工程文件：不算内容遗漏 */
const INFRA_FILES = /^(manifest\.json|library\.json|import-report\.json|profile\.json|README\.md|.*\.cjs|.*\.mjs|.*\.bak)$/i;

function walk(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (e.name.startsWith('.')) continue;
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walk(abs, base, out);
    else out.push(path.relative(base, abs).replace(/\\/g, '/'));
  }
  return out;
}

/* ───────────────────────── 文档：原文 → 块 的逐层对账 ───────────────────────── */

function auditDocument(corpusDir, entry, rec) {
  const abs = path.join(corpusDir, entry.path);
  if (!fs.existsSync(abs)) return { id: entry.id, path: entry.path, status: 'missing' };
  const rawBuf = fs.readFileSync(abs);
  const raw = rawBuf.toString('utf8').replace(/\r\n/g, '\n');

  const { body, chunks, headings } = parseDocument(raw, entry.type);
  const preBody = entry.type === 'markdown' ? splitFrontmatter(raw).body : raw;

  // 被清掉的 HTML 注释里有多少是英文原文（Kubernetes 中英对照文档的惯例：
  // 中文页里用 <!-- --> 包住英文原文）。对双语知识库来说，这部分是"被当成噪声丢了的内容"。
  const comments = entry.type === 'markdown' ? (preBody.match(/<!--[\s\S]*?-->/g) || []) : [];
  const commentChars = comments.reduce((a, c) => a + ns(c).length, 0);
  const englishCommentChars = comments.reduce((a, c) => {
    const s = ns(c);
    const ascii = (s.match(/[A-Za-z]/g) || []).length;
    return a + (s.length > 80 && ascii / s.length > 0.4 ? s.length : 0);
  }, 0);

  const rawChars = ns(raw).length;
  const preChars = ns(preBody).length;
  const bodyChars = ns(body).length;
  const headingChars = headings.reduce(
    (a, h) => a + ns(h.text).length + (h.underline ? ns(h.underline).length : 0), 0);
  const chunkChars = chunks.reduce((a, c) => a + ns(c.text).length, 0);

  // 字符级残差：去噪正文 - 被剥离的标题 - 块内字符。>0 是丢字，<0 是重复计入
  const residualChars = bodyChars - headingChars - chunkChars;

  // 块回查：块文本（去空白）必须能在原文（去空白）里找到 → 证明没有"凭空造块"
  const bodyNorm = ns(body);
  const unlocatable = [];
  for (const c of chunks) {
    if (!bodyNorm.includes(ns(c.text))) {
      unlocatable.push({ id: `#${c.index}`, head: c.text.slice(0, 80), chars: c.text.length });
    }
  }

  // 顺序拼接校验：把块按顺序去空白拼起来，应当逐字等于"正文去掉标题行"。
  // 相等 = 没丢字、没重复、没乱序（比逐段回查更强：跨块的段也能过）。
  const headingLines = new Set();
  {
    let hi = 0;
    const lines = body.split('\n');
    for (let i = 0; i < lines.length && hi < headings.length; i++) {
      if (lines[i] === headings[hi].text) {
        headingLines.add(i);
        if (headings[hi].underline) headingLines.add(i + 1);
        hi++;
      }
    }
  }
  const expected = ns(body.split('\n').filter((_, i) => !headingLines.has(i)).join('\n'));
  const actual = chunks.map((c) => ns(c.text)).join('');
  const contentIntact = actual === expected;
  let divergence = null;
  if (!contentIntact) {
    let at = 0;
    while (at < actual.length && at < expected.length && actual[at] === expected[at]) at++;
    divergence = { at, expected: expected.slice(at, at + 60), actual: actual.slice(at, at + 60) };
  }

  // 段落级（只在拼接不一致时才算，用于定位）：正文按空行切段，头/尾各 24 字在全块串里找
  const paraAll = body.split(/\n{2,}/).map((s) => s.trim()).filter((s) => s && ns(s).length >= 20);
  const headingLed = (p) => headings.some((h) => ns(p).startsWith(ns(h.text)));
  const contentParas = paraAll.filter((p) => !headingLed(p));
  const lostParas = [];
  if (!contentIntact) {
    for (const p of contentParas) {
      const s = ns(p);
      if (!actual.includes(s.slice(0, 24)) || !actual.includes(s.slice(-24))) {
        lostParas.push({ head: p.slice(0, 90), chars: s.length });
      }
    }
  }

  // 块形态
  const seen = new Map();
  const duplicates = [];
  for (const c of chunks) {
    const k = ns(c.text);
    if (seen.has(k)) duplicates.push({ a: `#${seen.get(k)}`, b: `#${c.index}`, chars: c.text.length });
    else seen.set(k, c.index);
  }
  const lens = chunks.map((c) => c.text.length);
  const empty = chunks.filter((c) => ns(c.text).length === 0).length;
  const overlong = chunks.filter((c) => c.text.length > MAX_CHUNK).length;

  const hashOk = sha256(rawBuf) === entry.sha256;
  let status = 'ok';
  if (!hashOk) status = 'hash_mismatch';
  else if (ns(body).length < 500) status = 'too_short';

  return {
    id: entry.id,
    path: entry.path,
    kind: 'document',
    type: entry.type,
    status,
    bytes: rawBuf.length,
    sha256_ok: hashOk,
    raw_chars: rawChars,
    frontmatter_chars: rawChars - preChars,
    cleaned_chars: bodyChars,
    stripped_chars: preChars - bodyChars,   // 注释 / shortcode / rst 锚点
    comment_chars: commentChars,
    comment_blocks: comments.length,
    english_comment_chars: englishCommentChars,
    heading_chars: headingChars,
    heading_count: headings.length,
    chunk_chars: chunkChars,
    residual_chars: residualChars,
    searchable_ratio: ratio(chunkChars, rawChars),
    chunks: chunks.length,
    locatable: chunks.length - unlocatable.length,
    unlocatable,
    content_intact: contentIntact,
    divergence,
    paragraphs: contentParas.length,
    lost_paragraphs: lostParas.length,
    lost_paragraph_samples: lostParas.slice(0, 5),
    empty_chunks: empty,
    overlong_chunks: overlong,
    duplicate_chunks: duplicates.length,
    duplicate_samples: duplicates.slice(0, 3),
    chunk_min: lens.length ? Math.min(...lens) : 0,
    chunk_max: lens.length ? Math.max(...lens) : 0,
    chunk_avg: lens.length ? Math.round(lens.reduce((a, b) => a + b, 0) / lens.length) : 0,
  };
}

/* ───────────────────────── 表：字段有没有进可检索文本 ───────────────────────── */

function auditDataset(corpusDir, ds, records) {
  const abs = path.join(corpusDir, ds.path);
  if (!fs.existsSync(abs)) return { id: ds.id, path: ds.path, status: 'missing', columns: [] };
  const { header, rows } = parseCsv(fs.readFileSync(abs, 'utf8'));
  const objs = toObjects({ header, rows });
  const recs = records.filter((r) => r.path === ds.path); // 本表生成的记录
  const texts = recs.map((r) => r.text);
  const cjkLen = (s) => (s.match(/[\u4e00-\u9fff]/g) || []).length;
  // 判定"这个值能不能在可检索文本里找到"：多值单元格（; 分隔）逐段查，避免整格字符串拼不上就误判
  const seenInText = (v) => {
    const parts = String(v).split(';').map((s) => s.trim()).filter(Boolean);
    return parts.every((p) => texts.some((t) => t.includes(p)));
  };

  const columns = header.map((name) => {
    let nonempty = 0, found = 0, checked = 0, checkedFound = 0;
    objs.forEach((o) => {
      const v = String(o[name] == null ? '' : o[name]).trim();
      if (!v) return;
      nonempty++;
      const hit = seenInText(v);
      if (hit) found++;
      // 值的"辨识度"：≥4 字符，或 ≥2 个汉字（"赵敏"这种名字也算有辨识度，单个数字不算）
      const distinctive = ns(v).length >= 4 || cjkLen(v) >= 2;
      if (distinctive) { checked++; if (hit) checkedFound++; }
    });
    let where;
    if (nonempty === 0) where = 'empty';                       // 整列全空
    else if (checked === 0) where = 'undetermined';            // 值太短（单个数字等），无法判定
    else if (checkedFound / checked >= 0.9) where = 'text';    // 进了可检索文本
    else if (checkedFound === 0) where = 'meta_only';          // 只在元数据里，检索不到
    else where = 'partial';
    return { name, nonempty, found, checked, checked_found: checkedFound, where };
  });

  const lens = recs.map((r) => r.text.length);
  return {
    id: ds.id,
    path: ds.path,
    kind: 'dataset',
    status: 'ok',
    source_system: ds.source_system || 'servicenow',
    bytes: fs.statSync(abs).size,
    rows: objs.length,
    rows_declared: ds.rows == null ? null : ds.rows,
    records: recs.length,
    chunks: recs.reduce((a, r) => a + r.chunks.length, 0),
    text_chars: recs.reduce((a, r) => a + ns(r.text).length, 0),
    columns,
    columns_text: columns.filter((c) => c.where === 'text').map((c) => c.name),
    columns_meta_only: columns.filter((c) => c.where === 'meta_only').map((c) => c.name),
    columns_partial: columns.filter((c) => c.where === 'partial').map((c) => c.name),
    columns_undetermined: columns.filter((c) => c.where === 'undetermined').map((c) => c.name),
    columns_empty: columns.filter((c) => c.where === 'empty').map((c) => c.name),
    record_chars_min: lens.length ? Math.min(...lens) : 0,
    record_chars_max: lens.length ? Math.max(...lens) : 0,
    record_chars_avg: lens.length ? Math.round(lens.reduce((a, b) => a + b, 0) / lens.length) : 0,
    empty_description_rows: objs.filter((o) => 'description' in o && !String(o.description).trim()).length,
  };
}

/* ───────────────────────── 主流程 ───────────────────────── */

function buildReport(corpusDir) {
  const manifestPath = path.join(corpusDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('缺少 manifest.json：' + corpusDir);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const lib = buildLibrary(corpusDir);

  const recById = new Map(lib.records.map((r) => [r.id, r]));
  const docRecs = new Map();
  for (const r of lib.records) if (r.kind === 'document') docRecs.set(r.path, r);

  /* 1. 文档 */
  const docs = manifest.documents.map((d) => auditDocument(corpusDir, d, docRecs.get(d.path)));

  /* 2. 图片 */
  const images = manifest.images.map((im) => {
    const abs = path.join(corpusDir, im.path);
    const exists = fs.existsSync(abs);
    const rec = recById.get('img:' + im.id);
    return {
      id: im.id, path: im.path, kind: 'image',
      status: !exists ? 'missing' : 'needs_ocr',
      type: 'image',
      bytes: exists ? fs.statSync(abs).size : 0,
      sha256_ok: exists ? sha256(fs.readFileSync(abs)) === im.sha256 : false,
      width: im.width || null, height: im.height || null,
      caption: im.caption || '',
      caption_chars: ns(im.caption || '').length,
      chunks: rec ? rec.chunks.length : 0,
      text_chars: rec ? ns(rec.text).length : 0,
      needs_ocr: true,
    };
  });

  /* 3. 表 */
  const datasets = manifest.datasets.map((ds) => auditDataset(corpusDir, ds, lib.records));

  /* 4. 磁盘 vs 清单 */
  const onDisk = walk(corpusDir).filter((p) => !INFRA_FILES.test(path.basename(p)));
  const registered = new Set([
    ...manifest.documents.map((d) => d.path),
    ...manifest.images.map((i) => i.path),
    ...manifest.datasets.map((d) => d.path),
  ]);
  const unregistered = onDisk.filter((p) => !registered.has(p));
  const missing = [...registered].filter((p) => !fs.existsSync(path.join(corpusDir, p)));
  const unsupported = onDisk.filter((p) => {
    const ext = path.extname(p).toLowerCase();
    return CONTENT_EXT.has(ext) && !SUPPORTED_EXT.has(ext);
  });
  const infra = walk(corpusDir).filter((p) => INFRA_FILES.test(path.basename(p)));

  /* 5. 记录与关系统计 */
  const recIdsByPath = new Map();
  for (const r of lib.records) {
    if (!recIdsByPath.has(r.path)) recIdsByPath.set(r.path, []);
    recIdsByPath.get(r.path).push(r.id);
  }
  const edgesOut = new Map(), edgesIn = new Map();
  for (const e of lib.edges) {
    edgesOut.set(e.from, (edgesOut.get(e.from) || 0) + 1);
    if (!e.dangling) edgesIn.set(e.to, (edgesIn.get(e.to) || 0) + 1);
  }
  const warnBySubject = new Map();
  for (const w of lib.warnings) {
    if (!warnBySubject.has(w.subject)) warnBySubject.set(w.subject, []);
    warnBySubject.get(w.subject).push(w.code);
  }

  /* 6. 逐文件视图（页面主表用这一份） */
  const files = [
    ...docs.map((d) => {
      const entry = manifest.documents.find((x) => x.id === d.id) || {};
      const ids = recIdsByPath.get(d.path) || [];
      const codes = ids.flatMap((id) => warnBySubject.get(id) || []);
      return {
        id: d.id, uid: 'document:' + d.id, path: d.path, kind: 'document', type: entry.type || d.type,
        bytes: d.bytes, size_label: fmtBytes(d.bytes),
        source_system: entry.source_system || '', origin: entry.origin_url || '',
        license: entry.license || '', acl: entry.acl || [], owner: entry.owner || '',
        synthetic: !!entry.synthetic,
        status: d.status, sha256_ok: d.sha256_ok,
        records: ids.length, record_ids: ids,
        chunks: d.chunks, chars: d.cleaned_chars, raw_chars: d.raw_chars,
        cjk: entry.stats ? entry.stats.cjk : null,
        edges_out: ids.reduce((a, id) => a + (edgesOut.get(id) || 0), 0),
        edges_in: ids.reduce((a, id) => a + (edgesIn.get(id) || 0), 0),
        warnings: codes,
      };
    }),
    ...images.map((im) => {
      const entry = manifest.images.find((x) => x.id === im.id) || {};
      const id = 'img:' + im.id;
      return {
        id: im.id, uid: 'image:' + im.id, path: im.path, kind: 'image', type: 'png',
        bytes: im.bytes, size_label: fmtBytes(im.bytes),
        source_system: entry.source_system || '', origin: entry.origin_url || '',
        license: entry.license || '', acl: entry.acl || [], owner: entry.owner || '',
        synthetic: !!entry.synthetic,
        status: im.status, sha256_ok: im.sha256_ok,
        records: 1, record_ids: [id],
        chunks: im.chunks, chars: im.text_chars, raw_chars: im.bytes,
        cjk: null,
        edges_out: edgesOut.get(id) || 0, edges_in: edgesIn.get(id) || 0,
        warnings: warnBySubject.get(id) || [],
        caption: im.caption, width: im.width, height: im.height,
      };
    }),
    ...datasets.map((ds) => {
      const entry = manifest.datasets.find((x) => x.id === ds.id) || {};
      const ids = recIdsByPath.get(ds.path) || [];
      return {
        id: ds.id, uid: 'dataset:' + ds.id, path: ds.path, kind: 'dataset', type: 'csv',
        bytes: ds.bytes, size_label: fmtBytes(ds.bytes),
        source_system: ds.source_system, origin: 'schema: ServiceNow 导出字段',
        license: 'internal', acl: ['itsm', 'infra'], owner: 'ITSM 组',
        synthetic: !!entry.synthetic,
        status: ds.status, sha256_ok: null,
        records: ids.length, record_ids: [],
        chunks: ds.chunks, chars: ds.text_chars, raw_chars: ds.bytes,
        rows: ds.rows, cjk: null,
        edges_out: ids.reduce((a, id) => a + (edgesOut.get(id) || 0), 0),
        edges_in: ids.reduce((a, id) => a + (edgesIn.get(id) || 0), 0),
        warnings: ids.flatMap((id) => warnBySubject.get(id) || []),
      };
    }),
  ].sort((a, b) => (a.kind === b.kind ? (a.path < b.path ? -1 : 1) : a.kind < b.kind ? -1 : 1));

  /* 7. 汇总 */
  const sumBy = (key) => {
    const m = new Map();
    for (const f of files) {
      const k = typeof key === 'function' ? key(f) : f[key];
      const cur = m.get(k) || { key: k, files: 0, bytes: 0, records: 0, chunks: 0 };
      cur.files += 1; cur.bytes += f.bytes; cur.records += f.records; cur.chunks += f.chunks;
      m.set(k, cur);
    }
    return [...m.values()].map((x) => ({ ...x, size_label: fmtBytes(x.bytes) }))
      .sort((a, b) => b.records - a.records || b.bytes - a.bytes);
  };

  const docChunks = docs.reduce((a, d) => a + (d.chunks || 0), 0);
  const locatable = docs.reduce((a, d) => a + (d.locatable || 0), 0);
  const lostChars = docs.reduce((a, d) => a + Math.max(0, d.residual_chars || 0), 0);
  const lostParas = docs.reduce((a, d) => a + (d.lost_paragraphs || 0), 0);
  const rawChars = docs.reduce((a, d) => a + d.raw_chars, 0);
  const chunkChars = docs.reduce((a, d) => a + d.chunk_chars, 0);

  const totals = {
    files: files.length,    by_kind_files: { document: docs.length, image: images.length, dataset: datasets.length },
    bytes: files.reduce((a, f) => a + f.bytes, 0),
    size_label: fmtBytes(files.reduce((a, f) => a + f.bytes, 0)),
    records: lib.records.length,
    chunks: lib.stats.chunks,
    doc_chunks: docChunks,
    locatable,
    unlocatable: docChunks - locatable,
    locatable_ratio: ratio(locatable, docChunks),
    docs_intact: docs.filter((d) => d.content_intact).length,
    raw_chars: rawChars,
    chunk_chars: chunkChars,
    doc_searchable_ratio: ratio(chunkChars, rawChars),
    lost_chars: lostChars,
    lost_paragraphs: lostParas,
    heading_chars: docs.reduce((a, d) => a + (d.heading_chars || 0), 0),
    stripped_chars: docs.reduce((a, d) => a + (d.stripped_chars || 0), 0),
    frontmatter_chars: docs.reduce((a, d) => a + (d.frontmatter_chars || 0), 0),
    edges: lib.edges.length,
    dangling: lib.stats.dangling,
    warnings: lib.warnings.length,
    unregistered: unregistered.length,
    missing: missing.length,
    unsupported: unsupported.length,
    chunk_hist: chunkHistogram(lib.records),
  };

  /* 8. 结论：全部由数字算出，不写死文案 */
  const findings = [];
  const add = (level, title, detail) => findings.push({ level, title, detail });

  if (missing.length) add('bad', `${missing.length} 个登记文件在磁盘上找不到`, '清单与目录不一致，导入会直接抛错：' + missing.slice(0, 6).join('、'));
  else if (unregistered.length) add('warn', `${unregistered.length} 个文件没登记，导入器不会处理`, '磁盘上有内容文件但 manifest 里没有：' + unregistered.slice(0, 6).join('、'));
  else add('ok', '清单与磁盘一致', `${onDisk.length} 个内容文件全部登记，没有漏导的文件`);

  if (unsupported.length) add('warn', `${unsupported.length} 个文件类型当前不支持`, '看得见但解析不了，需要先加解析器：' + [...new Set(unsupported.map((p) => path.extname(p)))].join('、'));
  else add('info', '当前格式覆盖', `支持 .md / .rst / .txt / .csv / .png；.pdf / .docx / .pptx / .eml 等需另加解析器`);

  const allIntact = docs.every((d) => d.content_intact);
  if (lostChars === 0 && lostParas === 0 && allIntact) {
    add('ok', '切块没有丢内容', `${docChunks} 块全部能在原文定位；逐块去空白拼接后与原文逐字一致，字符残差 0`);
  } else {
    add('bad', '切块有内容没进块',
      `未覆盖字符 ${lostChars}，丢失段落 ${lostParas}，顺序不一致的文档 ${docs.filter((d) => !d.content_intact).length} 份`);
  }

  const headingChars = totals.heading_chars;
  if (headingChars > 0) add('info', `${fmtNum(headingChars)} 个标题字符不在块正文里`,
    `标题被剥进 heading_path（共 ${docs.reduce((a, d) => a + d.heading_count, 0)} 个标题）。只按块正文做关键词/向量检索时，标题里的词检索不到。`);

  const stripped = totals.stripped_chars;
  if (stripped > 0) add('info', `${fmtNum(stripped)} 个字符在解析阶段被清掉`,
    'HTML 注释、Hugo shortcode、rst 锚点。不清会把标题和正文挤开，但清掉的部分不可检索（目前都不当正文用）。');

  const engComments = docs.reduce((a, d) => a + (d.english_comment_chars || 0), 0);
  if (engComments > 0) {
    add('warn', `${fmtNum(engComments)} 个字符是注释里的英文原文`,
      'Kubernetes 中文页用 <!-- --> 包住英文原文（Hugo 双语约定），清洗时被一起删了。要做中英跨语言检索，这部分现在是缺的。');
  }

  const extDocs = docs.filter((d) => {
    const e = manifest.documents.find((x) => x.id === d.id) || {};
    return ['vendor-docs'].includes(e.source_system);
  });
  const extMentions = extDocs.reduce((a, d) => {
    const e = manifest.documents.find((x) => x.id === d.id) || {};
    return a + (e.mentions_ci || []).length;
  }, 0);
  if (extDocs.length && extMentions === 0) {
    add('warn', '厂商文档与内部资产零关联', `${extDocs.length} 份外部文档 mentions_ci 合计 0 条 —— 官方文档不会写你的主机名，这层关系只能靠人工登记或 LLM 抽取`);
  }

  const incDs = datasets.find((d) => d.id === 'incident');
  const incRecs = lib.records.filter((r) => r.kind === 'incident');
  if (incDs && incRecs.length) {
    const withKb = incRecs.filter((r) => r.meta.kb_ref).length;
    add(withKb / incRecs.length >= 0.6 ? 'info' : 'warn', `工单挂知识 ${withKb}/${incRecs.length}`,
      `覆盖率 ${Math.round((withKb / incRecs.length) * 100)}%。没挂知识的单没有正样本，"工单→知识推荐"只能在剩下这部分上评估。`);
  }

  const metaOnly = datasets.flatMap((d) => d.columns_meta_only.map((c) => d.id + '.' + c));
  if (metaOnly.length) {
    add('warn', `${metaOnly.length} 个表字段只在元数据里`, '可检索文本里没有这些值，关键词/向量检索命中不了（结构过滤仍可用）：' + metaOnly.slice(0, 8).join('、'));
  }

  const ocrImages = images.filter((i) => i.status === 'needs_ocr');
  if (ocrImages.length) add('warn', `${ocrImages.length} 张图片只有 caption 可检索`, '图内文字未 OCR，纯文本检索一定漏：' + ocrImages.map((i) => i.path).join('、'));

  const shortDocs = docs.filter((d) => d.status === 'too_short');
  if (shortDocs.length) add('warn', `${shortDocs.length} 份文档过短`, shortDocs.map((d) => `${d.path}（${d.cleaned_chars} 字符）`).join('、') + '，多半是列表页或占位页');

  if (lib.stats.dangling) add('warn', `${lib.stats.dangling} 条关系指向库外`, '悬空边被保留并标记 dangling（删掉就看不出"工单指向已下线资产"这件事）');

  /* 9. 完整性明细 */
  const integrity = {
    edges: lib.stats.edges,
    edges_by_type: lib.stats.edges_by_type,
    dangling: lib.edges.filter((e) => e.dangling).map((e) => ({ from: e.from, to: e.to, type: e.type })),
    warnings: lib.stats.warnings,
    warnings_by_code: lib.stats.warnings_by_code,
    warning_samples: Object.entries(
      lib.warnings.reduce((a, w) => { (a[w.code] = a[w.code] || []).push(w.subject); return a; }, {}),
    ).map(([code, subjects]) => ({ code, count: subjects.length, subjects: subjects.slice(0, 6) })),
  };

  const deterministic = {
    corpus: manifest.corpus,
    config: { max_chunk: MAX_CHUNK, min_chunk: MIN_CHUNK, supported_ext: [...SUPPORTED_EXT] },
    totals,
    by_type: sumBy('kind'),
    by_source: sumBy('source_system'),
    by_license: sumBy('license'),
    files,
    disk: { on_disk: onDisk.length, registered: registered.size, unregistered, missing, unsupported, infra },
    chunking: { docs: docs.map((d) => ({ ...d })) },
    fields: datasets.map((d) => ({
      id: d.id, path: d.path, rows: d.rows, rows_declared: d.rows_declared, records: d.records,
      chunks: d.chunks, text_chars: d.text_chars,
      columns: d.columns, columns_text: d.columns_text, columns_meta_only: d.columns_meta_only,
      columns_partial: d.columns_partial, columns_undetermined: d.columns_undetermined,
      columns_empty: d.columns_empty,
      record_chars_avg: d.record_chars_avg,
      record_chars_min: d.record_chars_min,
      record_chars_max: d.record_chars_max,
      empty_description_rows: d.empty_description_rows,
    })),
    images: images.map((i) => ({ ...i })),
    integrity,
    findings,
  };

  // 哈希只覆盖语料内容，不覆盖 infra（manifest/导入器/体检脚本自身）：
  // 往 corpus/ 里加一个 .cjs 工具不该让"体检报告过期"，否则每次加脚本都要重跑体检。
  const hashInput = { ...deterministic, disk: { ...deterministic.disk } };
  delete hashInput.disk.infra;
  const content_hash = sha256(JSON.stringify(hashInput));
  return { ...deterministic, generated_at: new Date().toISOString(), content_hash };
}

/** 块长分布：看切法产出什么形状的块（空块/超长块一眼可见） */
function chunkHistogram(records) {
  const bounds = [0, 100, 200, 300, 500, 600, Infinity];
  const labels = ['<100', '100–200', '200–300', '300–500', '500–600', '600+'];
  const out = labels.map((label) => ({ label, count: 0 }));
  for (const r of records) {
    for (const c of r.chunks) {
      const L = c.text.length;
      for (let i = 0; i < labels.length; i++) {
        if (L >= bounds[i] && L < bounds[i + 1]) { out[i].count++; break; }
      }
    }
  }
  return out;
}

function fmtBytes(n) {
  if (n == null) return '-';
  if (n < 1024) return n + ' B';
  if (n < 1024 * 1024) return (n / 1024).toFixed(1) + ' KB';
  return (n / 1024 / 1024).toFixed(2) + ' MB';
}
function fmtNum(n) { return Number(n).toLocaleString('en-US'); }

function main() {
  const corpusDir = process.argv[2] ? path.resolve(process.argv[2]) : __dirname;
  const report = buildReport(corpusDir);
  const out = path.join(corpusDir, 'import-report.json');
  fs.writeFileSync(out, JSON.stringify(report, null, 1), 'utf8');
  console.log(JSON.stringify({
    out, bytes: fs.statSync(out).size, content_hash: report.content_hash, totals: report.totals,
    findings: report.findings.map((f) => `[${f.level}] ${f.title}`),
  }, null, 1));
}

if (require.main === module) main();

module.exports = { buildReport };
