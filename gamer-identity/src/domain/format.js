/**
 * Formatting helpers. All displayed numbers/strings pass through here so that
 * the themes and locales can never disagree about a value.
 *
 * A locale may change how a number, a date or a unit is written. It may not
 * change the number itself: `formatNumber(2975, 'zh')` and `formatNumber(2975,
 * 'en')` both mean 2,975 hours.
 */

const MINUTE = 1;

/** Locales the UI can be rendered in. Adding one here is not enough: it also
 * needs a copy pack under src/themes/<theme>/locales/. */
export const LOCALES = ['en', 'zh'];

export function normalizeLocale(locale) {
  return LOCALES.includes(locale) ? locale : 'en';
}

const INTL_TAGS = { en: 'en-US', zh: 'zh-CN' };

/**
 * "{n} titles" -> "12 titles". An unknown placeholder is left visible instead of
 * becoming "undefined", so a missing variable shows up as a bug, not as data.
 */
export function fill(template, vars = {}) {
  return String(template).replace(/\{(\w+)\}/g, (whole, key) =>
    Object.hasOwn(vars, key) ? String(vars[key]) : whole,
  );
}

export function formatNumber(value, locale = 'en') {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString(INTL_TAGS[normalizeLocale(locale)]);
}

const EN_MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

/** 'YYYY.MM' -> 中文年月 / 英文月年；只做格式转换，不参与日期来源。 */
export function formatDemoMonth(yearMonth, locale = 'en') {
  const [year, month] = String(yearMonth ?? '').split('.');
  if (!year || !month) return String(yearMonth ?? '');
  if (normalizeLocale(locale) === 'zh') return `${Number(year)} 年 ${Number(month)} 月`;
  return `${EN_MONTHS[Number(month) - 1] ?? month} ${year}`;
}

/** "312 h" / "48 min" — hours is the unit players actually use. */
export function formatPlaytime(minutes, locale = 'en') {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return '—';
  const zh = normalizeLocale(locale) === 'zh';
  if (m < 60) return zh ? `${Math.round(m)} 分钟` : `${Math.round(m)} min`;
  const hours = m / 60;
  const amount = hours < 10 ? hours.toFixed(1) : formatNumber(Math.round(hours), locale);
  return zh ? `${amount} 小时` : `${amount} h`;
}

/** Short form for stat blocks: 1847 -> "1.8k". */
export function formatCompact(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (n < 1000) return String(n);
  if (n < 10000) return `${(n / 1000).toFixed(1)}k`;
  return `${Math.round(n / 1000)}k`;
}

export function formatPercent(part, total) {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return null;
  return Math.round((part / total) * 100);
}

/**
 * Dense date for narrow cards: "11.28". Five ranked covers in a row cannot
 * fit the year (it truncated to "2026.11.2…"), so the year lives only in
 * the hover title / long locale form; the day itself is the same UTC day.
 */
export function formatDateCompact(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(date.getUTCMonth() + 1)}.${pad(date.getUTCDate())}`;
}

const DATE_FORMATS = {
  // "27 Nov 2025"
  en: new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }),
  // "2025年11月27日"
  zh: new Intl.DateTimeFormat('zh-CN', {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }),
};

export function formatDate(iso, locale = 'en') {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return DATE_FORMATS[normalizeLocale(locale)].format(date);
}

export function initials(name) {
  const clean = String(name ?? '').trim();
  if (!clean) return '??';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join('').toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/**
 * Rough display width in "latin characters", so a 9-glyph CJK handle is treated
 * as long (18) and gets the smaller hero type instead of overflowing.
 */
export function displayWidth(name) {
  return Array.from(String(name ?? '')).reduce((total, char) => {
    return total + (/[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe4f\uff00-\uff60]/.test(char) ? 2 : 1);
  }, 0);
}

export { MINUTE };
