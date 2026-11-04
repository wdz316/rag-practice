#!/usr/bin/env node
/**
 * 把多源语料装进一个统一的库（library.json）
 *
 *   文档 (md/rst) → 标题树 + 按节切块
 *   图片 (png)    → 记录 + caption，标记 needs_ocr
 *   工单/CMDB/变更 (csv) → 一行一条记录，保留字段
 *   关系           → 按 manifest 的声明解析成边，悬空的单独标出，不丢
 *
 * 用法：
 *   node corpus/ingest.cjs                 # 处理 corpus/，写 corpus/library.json
 *   node corpus/ingest.cjs <dir>           # 处理任意目录（需有 manifest.json）
 *
 * 设计约束：
 *   - 不引第三方依赖
 *   - 确定性：同一输入两次构建结果字节一致（content_hash 可校验）
 *   - 脏数据不静默丢弃：能修的不修，进 warnings
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const MAX_CHUNK = 600;   // 单块字符上限
const MIN_CHUNK = 80;    // 过短的块并入上一块

/* ─────────────────────────── 通用 ─────────────────────────── */

const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const cjkCount = (s) => (s.match(/[\u4e00-\u9fff]/g) || []).length;
const norm = (s) => String(s || '').replace(/\r\n/g, '\n').replace(/\u00a0/g, ' ');

function detectLang(text) {
  const c = cjkCount(text);
  return c / Math.max(1, text.length) > 0.05 ? 'zh' : 'en';
}

/** 极简 frontmatter：只取顶层 key: value，不处理嵌套 */
function splitFrontmatter(text) {
  if (!text.startsWith('---\n')) return { meta: {}, body: text };
  const end = text.indexOf('\n---', 4);
  if (end < 0) return { meta: {}, body: text };
  const head = text.slice(4, end);
  const meta = {};
  for (const line of head.split('\n')) {
    const m = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (m) meta[m[1]] = m[2].replace(/^["']|["']$/g, '').trim();
  }
  return { meta, body: text.slice(end + 4).replace(/^\n+/, '') };
}

/* ─────────────────────────── 切块 ─────────────────────────── */

/** 去掉注释、shortcode、RST 锚点等非正文噪声 */
function cleanMarkup(s) {
  return s
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\{\{[<%][\s\S]*?[>%]\}\}/g, '')
    .replace(/^\s*\.\.\s+_[^:]*:\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** Markdown：按 1–3 级标题分节，超长再按段落切。headings 为出参，记录被剥离的标题（供审计对账） */
function chunkMarkdown(body, headings = []) {
  const lines = cleanMarkup(body).split('\n');
  const sections = [];
  let stack = [];
  let buf = [];

  const flush = () => {
    const text = buf.join('\n').trim();
    if (text) sections.push({ text, path: stack.map((s) => s.title) });
    buf = [];
  };

  for (const line of lines) {
    const m = /^(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
    if (m && m[1].length <= 3) {
      flush();
      const level = m[1].length;
      stack = stack.filter((s) => s.level < level);
      stack.push({ level, title: m[2].replace(/\s*\{#[^}]*\}\s*$/, '').trim() });
      headings.push({ level, text: line, title: stack[stack.length - 1].title });
    } else {
      buf.push(line);
    }
  }
  flush();
  return packSections(sections);
}

/** reStructuredText：用下划线标题切，退化到按段落 */
function chunkRst(body, headings = []) {
  const lines = cleanMarkup(body).split('\n');
  const sections = [];
  let title = '';
  let buf = [];

  const flush = () => {
    const text = buf.join('\n').trim();
    if (text) sections.push({ text, path: title ? [title] : [] });
    buf = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1] || '';
    const isUnderline = /^([=\-~^"'`#*+])\1{2,}\s*$/.test(next);
    const isOverline = i > 0 && /^([=\-~^"'`#*+])\1{2,}\s*$/.test(lines[i - 1]);
    if (line.trim() && isUnderline && !isOverline && line.length < 100) {
      flush();
      title = line.trim();
      headings.push({ level: 1, text: line, underline: next, title });
      i += 1;
      continue;
    }
    buf.push(line);
  }
  flush();
  return packSections(sections);
}

/** 单段超长时按句末标点切，切不到才硬切 */
function hardSplit(text, max) {
  const out = [];
  let rest = text;
  while (rest.length > max) {
    let cut = -1;
    for (let i = max - 1; i >= Math.floor(max * 0.6); i--) {
      if ('。！？.!?\n'.includes(rest[i])) { cut = i + 1; break; }
    }
    if (cut <= 0) cut = max;
    const piece = rest.slice(0, cut).trim();
    if (piece) out.push(piece);
    rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** 把超过 MAX_CHUNK 的节按段落切开，过短的相邻块合并 */
function packSections(sections) {
  const out = [];
  for (const sec of sections) {
    if (sec.text.length <= MAX_CHUNK) {
      out.push({ text: sec.text, path: sec.path });
      continue;
    }
    const paras = sec.text.split(/\n{2,}/);
    let cur = '';
    for (const p of paras) {
      if (!p.trim()) continue;
      if (cur && (cur + '\n\n' + p).length > MAX_CHUNK) {
        out.push({ text: cur, path: sec.path });
        cur = p;
      } else {
        cur = cur ? cur + '\n\n' + p : p;
      }
      if (cur.length > MAX_CHUNK) {
        const pieces = hardSplit(cur, MAX_CHUNK);
        cur = pieces.pop() || '';
        for (const piece of pieces) out.push({ text: piece, path: sec.path });
      }
    }
    if (cur.trim()) out.push({ text: cur, path: sec.path });
  }
  // 合并过短块（只合并同一标题路径下的）
  const merged = [];
  for (const c of out) {
    const prev = merged[merged.length - 1];
    if (prev && c.text.length < MIN_CHUNK && prev.text.length + c.text.length + 2 <= MAX_CHUNK &&
        prev.path.join('>') === c.path.join('>')) {
      prev.text += '\n\n' + c.text;
    } else {
      merged.push({ ...c });
    }
  }
  return merged.map((c, i) => ({ ...c, index: i }));
}

/* ─────────────────────────── CSV ─────────────────────────── */

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const header = rows.shift() || [];
  return { header, rows: rows.filter((r) => r.some((x) => x !== '')) };
}

/* ─────────────────────────── 记录构建 ─────────────────────────── */

/** 行数组 → 以表头为键的对象 */
function toObjects({ header, rows }) {
  return rows.map((r) => {
    const o = {};
    header.forEach((h, i) => { o[h] = r[i] == null ? '' : r[i]; });
    return o;
  });
}

/** 一份文档 → frontmatter + 去噪正文 + 块。切块与审计共用这一条路径，避免两处规则漂移 */
function parseDocument(rawText, type = 'markdown') {
  const text = norm(rawText);
  const isMd = type === 'markdown';
  const { meta, body } = isMd ? splitFrontmatter(text) : { meta: {}, body: text };
  const cleanBody = cleanMarkup(body);
  const headings = [];
  const chunks = isMd ? chunkMarkdown(cleanBody, headings) : chunkRst(cleanBody, headings);
  return { meta, body: cleanBody, chunks, headings };
}

function buildDocumentRecords(corpusDir, manifest) {
  const recs = [];
  for (const d of manifest.documents) {
    const abs = path.join(corpusDir, d.path);
    const raw = fs.readFileSync(abs, 'utf8');
    const text = norm(raw);
    const { meta, body: cleanBody, chunks } = parseDocument(text, d.type);
    const title = meta.title || d.id;
    recs.push({
      id: 'doc:' + d.id,
      kind: 'document',
      title,
      path: d.path,
      source_system: d.source_system,
      type: d.type,
      lang: d.lang,
      acl: d.acl,
      license: d.license,
      sha256: sha256(fs.readFileSync(abs)),
      bytes: d.bytes,
      chars: text.length,
      cjk: cjkCount(text),
      frontmatter: meta,
      text: cleanBody,
      chunks: chunks.map((c) => ({
        id: `doc:${d.id}#${c.index}`,
        text: c.text,
        heading_path: c.path.length ? c.path : [title],
      })),
    });
  }
  return recs;
}

function buildImageRecords(corpusDir, manifest) {
  return manifest.images.map((im) => {
    const abs = path.join(corpusDir, im.path);
    const caption = im.caption || im.id;
    return {
      id: 'img:' + im.id,
      kind: 'image',
      title: caption,
      path: im.path,
      source_system: im.source_system,
      type: 'image',
      lang: 'und',
      acl: im.acl,
      license: im.license,
      sha256: sha256(fs.readFileSync(abs)),
      bytes: im.bytes,
      width: im.width,
      height: im.height,
      needs_ocr: true,
      text: caption,
      chunks: [{ id: `img:${im.id}#0`, text: caption, heading_path: [caption] }],
    };
  });
}

function buildIncidentRecords(rows) {
  return rows.map((r) => {
    const parts = [
      `${r.number} ${r.short_description}`,
      r.description ? `描述：${r.description}` : '描述：空',
      `类别：${r.category || '未分类'}/${r.subcategory || '-'}`,
      `处理组：${r.assignment_group}；负责人：${r.assigned_to}`,
      `配置项：${r.cmdb_ci || '无'}；优先级：P${r.priority}；状态：${r.state}`,
      r.close_notes ? `关闭说明：${r.close_notes}` : '',
    ].filter(Boolean);
    const text = parts.join('\n');
    return {
      id: 'inc:' + r.number,
      kind: 'incident',
      title: `${r.number} ${r.short_description}`,
      path: 'csv/incident.csv',
      source_system: 'servicenow',
      type: 'record',
      lang: detectLang(r.short_description + ' ' + (r.description || '')),
      acl: ['itsm', 'infra'],
      meta: r,
      text,
      chunks: [{ id: `inc:${r.number}#0`, text, heading_path: [r.category || '未分类'] }],
    };
  });
}

function buildCiRecords(rows) {
  return rows.map((r) => {
    const text = [
      `${r.name}（${r.sys_class_name}，${r.environment}）`,
      `负责组：${r.owner_group}；所有人：${r.owner}；位置：${r.location}`,
      r.ip_address && r.ip_address !== '-' ? `IP：${r.ip_address}` : '',
      `状态：${r.install_status}；主要性：${r.criticality}`,
      r.depends_on ? `依赖：${r.depends_on.split(';').join('、')}` : '',
    ].filter(Boolean).join('\n');
    return {
      id: 'ci:' + r.name,
      kind: 'ci',
      title: `${r.name} ${r.sys_class_name}`,
      path: 'csv/cmdb_ci.csv',
      source_system: 'servicenow',
      type: 'record',
      lang: 'und',
      acl: ['infra'],
      meta: r,
      text,
      chunks: [{ id: `ci:${r.name}#0`, text, heading_path: [r.sys_class_name] }],
    };
  });
}

function buildChangeRecords(rows) {
  return rows.map((r) => {
    const text = [
      `${r.number} ${r.short_description}`,
      `类型：${r.type}；状态：${r.state}；风险：${r.risk}`,
      `对象：${r.cmdb_ci}；处理组：${r.assignment_group}；申请人：${r.requested_by}`,
      `窗口：${r.start_date} → ${r.end_date}`,
      `回滚方案：${r.backout_plan}`,
    ].join('\n');
    return {
      id: 'chg:' + r.number,
      kind: 'change',
      title: `${r.number} ${r.short_description}`,
      path: 'csv/change_request.csv',
      source_system: 'servicenow',
      type: 'record',
      lang: detectLang(r.short_description),
      acl: ['itsm', 'infra'],
      meta: r,
      text,
      chunks: [{ id: `chg:${r.number}#0`, text, heading_path: ['变更'] }],
    };
  });
}

/* ─────────────────────────── 关系 ─────────────────────────── */

function buildEdges(records, manifest, docManifest) {
  const ids = new Set(records.map((r) => r.id));
  const edges = [];
  const dangling = [];

  const add = (from, to, type, source) => {
    const e = { from, to, type, source };
    if (!ids.has(to)) {
      e.dangling = true;
      dangling.push(e);
    }
    edges.push(e);
  };

  const incs = records.filter((r) => r.kind === 'incident');
  const chgs = records.filter((r) => r.kind === 'change');
  const cis = records.filter((r) => r.kind === 'ci');

  for (const r of incs) {
    const m = r.meta;
    if (m.cmdb_ci) add(r.id, 'ci:' + m.cmdb_ci, 'affected_ci', 'declared');
    if (m.kb_ref) add(r.id, 'doc:' + m.kb_ref, 'suggested_kb', 'declared');
    if (m.parent) add(r.id, 'inc:' + m.parent, 'child_of', 'declared');
  }
  for (const r of chgs) {
    const m = r.meta;
    if (m.cmdb_ci) add(r.id, 'ci:' + m.cmdb_ci, 'changed_ci', 'declared');
    if (m.incident_ref) add(r.id, 'inc:' + m.incident_ref, 'caused_incident', 'declared');
  }
  for (const r of cis) {
    const dep = (r.meta.depends_on || '').split(';').filter(Boolean);
    for (const d of dep) add(r.id, 'ci:' + d, 'depends_on', 'declared');
  }
  for (const d of docManifest) {
    for (const ci of d.mentions_ci || []) add('doc:' + d.id, 'ci:' + ci, 'mentions', 'extracted');
  }

  return { edges, dangling };
}

/* ─────────────────────────── 质量告警 ─────────────────────────── */

function buildWarnings(records, edges, dangling) {
  const w = [];
  const push = (code, subject, detail) => w.push({ code, subject, detail });

  for (const r of records) {
    if (r.kind === 'document' && r.chars < 500) {
      push('doc_too_short', r.id, `${r.chars} 字符，可能是列表页或占位`);
    }
    if (r.kind === 'image' && r.needs_ocr) {
      push('image_needs_ocr', r.id, '只有 caption 可检索，图内文字未被索引');
    }
    if (r.kind === 'incident') {
      const m = r.meta;
      if (!m.description) push('incident_missing_description', r.id, '描述为空，向量化会得到近乎空的块');
      if (m.state === 'Closed' && !m.close_notes) push('incident_closed_without_notes', r.id, '已关闭但无关闭说明');
      if (m.resolved_at && m.opened_at && m.resolved_at < m.opened_at) {
        push('resolved_before_opened', r.id, `${m.opened_at} → ${m.resolved_at}`);
      }
    }
  }

  const seen = new Map();
  for (const r of records.filter((x) => x.kind === 'incident')) {
    const k = r.meta.short_description + '|' + r.meta.cmdb_ci + '|' + (r.meta.opened_at || '').slice(0, 10);
    if (seen.has(k)) push('duplicate_incident', r.id, '与 ' + seen.get(k) + ' 同日同 CI 同描述');
    else seen.set(k, r.id);
  }

  for (const d of dangling) {
    push('dangling_edge', `${d.from} -[${d.type}]-> ${d.to}`, '目标不在库中，已保留边并标记');
  }

  return w;
}

/* ─────────────────────────── 主流程 ─────────────────────────── */

function buildLibrary(corpusDir) {
  const manifestPath = path.join(corpusDir, 'manifest.json');
  if (!fs.existsSync(manifestPath)) throw new Error('缺少 manifest.json：' + corpusDir);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));

  const csv = {};
  for (const d of manifest.datasets) {
    csv[d.id] = toObjects(parseCsv(fs.readFileSync(path.join(corpusDir, d.path), 'utf8')));
  }

  const records = [
    ...buildDocumentRecords(corpusDir, manifest),
    ...buildImageRecords(corpusDir, manifest),
    ...buildIncidentRecords(csv.incident),
    ...buildCiRecords(csv.cmdb_ci),
    ...buildChangeRecords(csv.change_request),
  ].sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

  const { edges, dangling } = buildEdges(records, manifest, manifest.documents);
  const warnings = buildWarnings(records, edges, dangling);

  const chunks = records.flatMap((r) => r.chunks);
  const byKind = {};
  records.forEach((r) => { byKind[r.kind] = (byKind[r.kind] || 0) + 1; });
  const byEdge = {};
  edges.forEach((e) => { byEdge[e.type] = (byEdge[e.type] || 0) + 1; });

  const stats = {
    records: records.length,
    by_kind: byKind,
    chunks: chunks.length,
    chunk_avg_chars: Math.round(chunks.reduce((a, c) => a + c.text.length, 0) / Math.max(1, chunks.length)),
    chunk_max_chars: Math.max(...chunks.map((c) => c.text.length)),
    edges: edges.length,
    edges_by_type: byEdge,
    dangling: dangling.length,
    warnings: warnings.length,
    warnings_by_code: warnings.reduce((a, x) => { a[x.code] = (a[x.code] || 0) + 1; return a; }, {}),
  };

  const content = { corpus: manifest.corpus, records, edges, warnings, stats };
  const content_hash = sha256(JSON.stringify({ records, edges }));

  return { ...content, content_hash };
}

function main() {
  const corpusDir = process.argv[2] ? path.resolve(process.argv[2]) : __dirname;
  const lib = buildLibrary(corpusDir);
  const out = path.join(corpusDir, 'library.json');
  fs.writeFileSync(out, JSON.stringify(lib, null, 1), 'utf8');
  console.log(JSON.stringify({
    out,
    bytes: fs.statSync(out).size,
    content_hash: lib.content_hash,
    stats: lib.stats,
  }, null, 1));
}

if (require.main === module) main();

module.exports = { buildLibrary, parseCsv, toObjects, chunkMarkdown, chunkRst, splitFrontmatter, detectLang, cleanMarkup, parseDocument, MAX_CHUNK, MIN_CHUNK };
