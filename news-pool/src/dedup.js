'use strict';

// 去重核心：URL 规范化 + 标题规范化 + 标题相似度(Jaccard)
// 契约见 CONTRACT v1。

const TRACKING_PARAMS = new Set([
  'fbclid', 'gclid', 'dclid', 'msclkid', 'yclid', 'igshid',
  'ref', 'ref_src', 'spm', 'scm', 'mc_cid', 'mc_eid', '_ga',
  'wt_mc', 'share_token', 'from', 'share_source'
]);

const SIMILAR_THRESHOLD = 0.6;

/**
 * 规范化 URL：统一 https、小写主机、去 fragment、去跟踪参数、排序参数、去尾斜杠
 * 返回 null 表示不是合法 http(s) URL。
 */
function normalizeUrl(input) {
  if (!input || typeof input !== 'string') return null;
  let s = input.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) {
    // 容忍用户只粘贴域名
    if (/^[a-z0-9.-]+\.[a-z]{2,}(?:[/?#]|$)/i.test(s)) s = 'https://' + s;
    else return null;
  }
  let u;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;

  const host = u.hostname.toLowerCase();
  const port = u.port ? ':' + u.port : '';
  const params = [];
  for (const [k, v] of u.searchParams.entries()) {
    const lk = k.toLowerCase();
    if (lk.startsWith('utm_') || TRACKING_PARAMS.has(lk)) continue;
    params.push([lk, v]);
  }
  params.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));

  let path = u.pathname || '/';
  if (path.length > 1) path = path.replace(/\/+$/, '');

  const query = params
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join('&');

  return `https://${host}${port}${path}${query ? '?' + query : ''}`;
}

/** 标题规范化：NFKC + 小写 + 去掉所有空白与标点 */
function normalizeTitle(input) {
  if (!input || typeof input !== 'string') return '';
  let s = input.normalize('NFKC').toLowerCase();
  s = s.replace(/\s+/gu, '');
  s = s.replace(/[\p{P}\p{S}]/gu, '');
  return s;
}

/** 标题分词：按非字母数字切分 */
function tokenizeTitle(input) {
  if (!input || typeof input !== 'string') return [];
  const s = input.normalize('NFKC').toLowerCase();
  return s.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
}

/** Jaccard 相似度 0..1 */
function jaccard(a, b) {
  if (!a || !b || !a.length || !b.length) return 0;
  const sa = new Set(a);
  const sb = new Set(b);
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  const uni = sa.size + sb.size - inter;
  return uni === 0 ? 0 : inter / uni;
}

const REASON_RANK = { url: 3, title: 2, similar: 1 };

/**
 * 在池内查找重复项。
 * @param {import('better-sqlite3').Database} db 池数据库
 * @param {{urlNorm:string|null, titleNorm:string, title:string, excludeId?:string}} opts
 * @returns {Array<{id,title,added_by_name,status,reason,score}>}
 */
function findDuplicates(db, opts) {
  const urlNorm = opts.urlNorm || null;
  const titleNorm = opts.titleNorm || '';
  const titleTokens = tokenizeTitle(opts.title || '');
  const excludeId = opts.excludeId || null;

  const rows = db
    .prepare('SELECT id, title, url_norm, title_norm, added_by_name, status FROM news_items')
    .all();

  const matches = [];
  for (const row of rows) {
    if (excludeId && row.id === excludeId) continue;
    let best = null;

    if (urlNorm && row.url_norm && row.url_norm === urlNorm) {
      best = { reason: 'url', score: 1 };
    } else if (titleNorm && row.title_norm && row.title_norm === titleNorm) {
      best = { reason: 'title', score: 1 };
    } else if (titleTokens.length) {
      const score = jaccard(titleTokens, tokenizeTitle(row.title));
      if (score >= SIMILAR_THRESHOLD) best = { reason: 'similar', score };
    }

    if (best) {
      matches.push({
        id: row.id,
        title: row.title,
        added_by_name: row.added_by_name,
        status: row.status,
        reason: best.reason,
        score: Math.round(best.score * 100) / 100
      });
    }
  }

  matches.sort((a, b) => {
    if (a.status === 'done' && b.status !== 'done') return -1;
    if (b.status === 'done' && a.status !== 'done') return 1;
    return (REASON_RANK[b.reason] || 0) - (REASON_RANK[a.reason] || 0);
  });
  return matches;
}

function decodeHtmlEntities(s) {
  return s
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)));
}

/** 抓取网页标题(og:title 优先，其次 <title>)，失败返回 null，绝不抛错 */
async function fetchTitle(url, timeoutMs = 5000, maxBytes = 512 * 1024) {
  if (!url || !/^https?:\/\//i.test(url)) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; NewsPoolBot/0.1)' }
    });
    if (!res.ok) return null;

    let html = '';
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let received = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.length;
        html += decoder.decode(value, { stream: true });
        if (received >= maxBytes) {
          try { await reader.cancel(); } catch { /* ignore */ }
          break;
        }
      }
    } else {
      html = (await res.text()).slice(0, maxBytes);
    }

    const og = html.match(/<meta[^>]+property=["']og:title["'][^>]*content=["']([^"']*)["']/i)
      || html.match(/<meta[^>]+content=["']([^"']*)["'][^>]*property=["']og:title["']/i);
    const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const raw = (og && og[1]) || (titleTag && titleTag[1]) || '';
    const cleaned = decodeHtmlEntities(raw.replace(/\s+/g, ' ').trim());
    return cleaned ? cleaned.slice(0, 300) : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** 从 URL 推断来源站名 */
function deriveSource(url) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return null;
  }
}

module.exports = {
  normalizeUrl,
  normalizeTitle,
  tokenizeTitle,
  jaccard,
  findDuplicates,
  fetchTitle,
  deriveSource,
  SIMILAR_THRESHOLD
};
