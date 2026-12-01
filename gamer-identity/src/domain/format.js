/**
 * Formatting helpers. All displayed numbers/strings pass through here so that
 * the three themes can never disagree about a value.
 */

const MINUTE = 1;

export function formatNumber(value) {
  if (!Number.isFinite(value)) return '—';
  return value.toLocaleString('en-US');
}

/** "312 h" / "48 min" — hours is the unit players actually use. */
export function formatPlaytime(minutes) {
  const m = Number(minutes);
  if (!Number.isFinite(m) || m <= 0) return '—';
  if (m < 60) return `${Math.round(m)} min`;
  const hours = m / 60;
  if (hours < 10) return `${hours.toFixed(1)} h`;
  return `${formatNumber(Math.round(hours))} h`;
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

const DATE_FMT = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});

export function formatDate(iso) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return DATE_FMT.format(date);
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
