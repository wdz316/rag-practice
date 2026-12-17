/**
 * 首页时间屏演示数据派生（示例数据，仅首页时间屏引用，不得进入档案页）。
 *
 * 口径：
 * - 只有同时带 from / to 的游戏进入月表（与跨度行同口径）；无日期的不计入。
 * - 每款有日期的游戏，其 hours 按 from..to 覆盖的月数（含首尾，不足一月按
 *   一月计）平均摊到每个月。
 * - 先建一份从池内最早月到最晚月连续的月表；全部 / 年 / 季 / 月四档都只
 *   从这一份月表累加，不各自计算。
 * - 每个时间段：hours = 月表累加；games = 该时间段内有分摊记录的 distinct
 *   游戏数；top = 该时间段内分摊小时最大的游戏（同小时按 appId 升序）。
 * - 最长连续：从最早月到最晚月逐月扫描月表，最长连续 hours > 0 的月数。
 * - 同比：最近两年年表相减，文案与截至月份由数据派生。
 */

const MONTH_RE = /^(\d{4})\.(\d{2})$/;

function parseMonthKey(value) {
  const match = MONTH_RE.exec(String(value ?? ''));
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) return null;
  return { year, month };
}

function toMonthIndex(year, month) {
  return year * 12 + (month - 1);
}

function monthKeyFromIndex(index) {
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}.${String(month).padStart(2, '0')}`;
}

function summarize(rows, meta) {
  const byGame = new Map();
  let hours = 0;
  for (const row of rows) {
    for (const allocation of row.allocations) {
      if (!(allocation.hours > 0)) continue;
      hours += allocation.hours;
      const current = byGame.get(allocation.appId);
      if (current) {
        current.hours += allocation.hours;
      } else {
        byGame.set(allocation.appId, {
          appId: allocation.appId,
          nameZh: allocation.nameZh,
          nameEn: allocation.nameEn,
          hours: allocation.hours,
        });
      }
    }
  }
  const ranked = [...byGame.values()].sort((a, b) => b.hours - a.hours || a.appId - b.appId);
  return {
    ...meta,
    start: rows[0]?.key ?? '',
    end: rows[rows.length - 1]?.key ?? '',
    monthCount: rows.length,
    hours,
    gameCount: byGame.size,
    top: ranked[0] ?? null,
  };
}

function groupRows(rows, keyOf, metaOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  return [...groups.entries()].map(([key, group]) => summarize(group, metaOf(key, group)));
}

/**
 * @param {Array<{ appId: number, nameZh: string, nameEn: string, hours: number, from: string, to: string }>} games
 */
export function deriveHomeTimeData(games) {
  const dated = [];
  for (const game of games ?? []) {
    if (!game || !game.from || !game.to) continue;
    const from = parseMonthKey(game.from);
    const to = parseMonthKey(game.to);
    if (!from || !to) continue;
    const start = toMonthIndex(from.year, from.month);
    const end = toMonthIndex(to.year, to.month);
    const months = Math.max(1, end - start + 1);
    dated.push({
      game,
      start,
      end: start + months - 1,
      months,
      perMonth: Number(game.hours) / months,
    });
  }

  if (dated.length === 0) {
    return {
      datedGames: 0,
      totalHours: 0,
      range: { start: '', end: '', months: 0 },
      months: [],
      month: [],
      all: [],
      year: [],
      quarter: [],
      stats: {
        peakYear: null,
        longestStreak: { months: 0, start: '', end: '' },
        yoy: null,
      },
    };
  }

  const minIndex = Math.min(...dated.map((entry) => entry.start));
  const maxIndex = Math.max(...dated.map((entry) => entry.end));

  // 唯一的月表源头：每个有日期的游戏平均摊进它覆盖的每个月。
  const rows = [];
  for (let index = minIndex; index <= maxIndex; index += 1) {
    const year = Math.floor(index / 12);
    const month = (index % 12) + 1;
    rows.push({
      key: monthKeyFromIndex(index),
      year,
      month,
      allocations: [],
    });
  }
  const rowByIndex = new Map(rows.map((row, offset) => [minIndex + offset, row]));
  for (const entry of dated) {
    for (let index = entry.start; index <= entry.end; index += 1) {
      const row = rowByIndex.get(index);
      if (!row) continue;
      row.allocations.push({
        appId: entry.game.appId,
        nameZh: entry.game.nameZh,
        nameEn: entry.game.nameEn,
        hours: entry.perMonth,
      });
    }
  }

  // 月 = 单行月表；季 = 每 3 个月累加；年 = 12 个月累加；全部 = 整张月表累加。
  const months = rows.map((row) => summarize([row], { key: row.key, year: row.year, month: row.month }));
  const quarter = groupRows(
    rows,
    (row) => `${row.year}.Q${Math.floor((row.month - 1) / 3) + 1}`,
    (key, group) => ({
      key,
      year: group[0].year,
      quarter: Math.floor((group[0].month - 1) / 3) + 1,
    }),
  );
  const year = groupRows(
    rows,
    (row) => String(row.year),
    (key, group) => ({ key, year: group[0].year }),
  );
  const all = [summarize(rows, { key: 'all', year: null })];

  const peakYear = [...year].sort((a, b) => b.hours - a.hours || a.year - b.year)[0] ?? null;

  let longest = { months: 0, start: '', end: '' };
  let current = { months: 0, start: '', end: '' };
  for (const month of months) {
    if (month.hours > 0) {
      if (current.months === 0) current = { months: 1, start: month.key, end: month.key };
      else {
        current.months += 1;
        current.end = month.key;
      }
      if (current.months > longest.months) longest = { ...current };
    } else {
      current = { months: 0, start: '', end: '' };
    }
  }

  const latestYear = year[year.length - 1] ?? null;
  const previousYear = year.length > 1 ? year[year.length - 2] : null;
  let yoy = null;
  if (latestYear && previousYear) {
    const diff = latestYear.hours - previousYear.hours;
    yoy = {
      year: latestYear.year,
      prevYear: previousYear.year,
      latestHours: latestYear.hours,
      prevHours: previousYear.hours,
      diff,
      diffHours: Math.round(Math.abs(diff)),
      direction: diff > 0 ? 'more' : diff < 0 ? 'less' : 'same',
      asOf: rows[rows.length - 1].key,
      monthsInLatestYear: latestYear.monthCount,
    };
  }

  return {
    datedGames: dated.length,
    totalHours: months.reduce((sum, month) => sum + month.hours, 0),
    range: {
      start: rows[0].key,
      end: rows[rows.length - 1].key,
      months: rows.length,
    },
    // 月表（每项包含分摊明细汇总后的 hours / gameCount / top）。
    months,
    // 月粒度柱状桶与月表同一份数据（1 桶 = 1 个月）。
    month: months,
    all,
    year,
    quarter,
    stats: {
      peakYear,
      longestStreak: longest,
      yoy,
    },
  };
}
