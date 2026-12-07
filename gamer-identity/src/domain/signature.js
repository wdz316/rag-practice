/**
 * The page-level "game signature": arcs + identity + representative games +
 * recent worlds + the records shown on the poster.
 *
 * This module replaces the old six-dimension profile. It answers "what have you
 * actually played, and how do we know", never "what kind of person are you".
 */

import { ARC_IDS, arcWeightsForGame, buildIdentity, computeArcs } from './arcs.js';
import { deriveStats } from './stats.js';

/**
 * @param {object} player
 * @param {{ now?: string }} [options] Snapshot date for the recency windows.
 *   Live imports pass the import timestamp; fixtures fall back to their newest
 *   recorded session so the demo stays meaningful instead of ageing out.
 */
export function buildSignature(player, options = {}) {
  const stats = deriveStats(player);
  const { arcs, all, analysis } = computeArcs(player);
  const identity = buildIdentity(arcs, analysis.totalHours);

  const arcById = Object.fromEntries(all.map((arc) => [arc.id, arc]));
  const publicGames = [...(player?.games ?? [])]
    .filter((game) => game.availability === 'public' && (game.playtimeMinutes ?? 0) > 0)
    .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || a.appId - b.appId);

  // Representative games = the games with the most recorded time. They are the
  // ones a player would recognise as "yes, that's me", and each one is labelled
  // with the arc(s) its own tags put it in.
  const signatureGames = publicGames.slice(0, 4).map((game) => {
    const sorted = [...gameArcs(game)].sort(
      (a, b) => b.hours - a.hours || ARC_IDS.indexOf(a.id) - ARC_IDS.indexOf(b.id),
    );
    return {
      appId: game.appId,
      name: game.name,
      coverUrl: game.coverUrl,
      playtimeMinutes: game.playtimeMinutes,
      arcs: sorted.map((entry) => ({
        id: entry.id,
        hours: round(entry.hours, 1),
        share: round(entry.hours / (game.playtimeMinutes / 60), 4),
        tag: entry.tag,
      })),
    };
  });

  const recentActivity = buildRecentActivity(player, options.now);
  const achievementTimeline = buildAchievementTimeline(player);

  const completion = completionRecord(player);
  const trophies = trophyRecord(player, completion);
  const dataGaps = collectGaps(player, stats, arcs, completion);

  return {
    arcs,
    arcById,
    analysis,
    identity,
    signatureGames,
    recentActivity,
    achievementTimeline,
    completion,
    trophies,
    dataGaps,
    stats: {
      totalHours: Math.round(stats.totalPlaytimeMinutes / 60),
      playedGames: stats.gamesPlayed,
      publicGames: stats.gamesPublic,
      ownedGames: stats.gamesOwned,
      gamesAnalysed: analysis.analysedGames,
    },
  };
}

/** Which arc(s) one game's own tags put it in, with the hours it brings. */
function gameArcs(game) {
  const hours = (game.playtimeMinutes ?? 0) / 60;
  const weights = arcWeightsForGame(game);
  const entries = Object.entries(weights);
  const best = entries.reduce((max, [, value]) => Math.max(max, value.weight), 0);
  if (best <= 0) return [];
  const winners = entries.filter(([, value]) => Math.abs(value.weight - best) < 1e-6);
  return winners.map(([id, value]) => ({ id, hours: hours / winners.length, tag: value.tag }));
}

const DAY_MS = 24 * 60 * 60 * 1000;
const WINDOW_DAYS = { last30: 30, lastYear: 365 };

/**
 * Two recency windows counted back from the library snapshot. They answer
 * "which games have a recorded session inside this window", never "how many
 * hours were played inside it": the library only carries a last-played date
 * and lifetime totals, so anything else would be invented.
 */
function buildRecentActivity(player, now) {
  const dated = (player?.games ?? [])
    .filter((game) => game.availability === 'public' && game.lastPlayedAt)
    .map((game) => ({ game, time: Date.parse(game.lastPlayedAt) }))
    .filter((entry) => Number.isFinite(entry.time));

  const reference = resolveReference(now, dated);
  if (!reference) {
    return { available: false, referenceAt: null, last30: [], lastYear: [] };
  }

  const referenceTime = Date.parse(reference);
  const sorted = dated
    // A date after the snapshot is a source error, not a session: leave it out.
    .filter((entry) => entry.time <= referenceTime)
    .sort((a, b) => b.time - a.time || a.game.appId - b.game.appId);

  const within = (days) =>
    sorted
      .filter((entry) => referenceTime - entry.time <= days * DAY_MS)
      .map((entry) => recentEntry(entry.game));

  return {
    available: true,
    referenceAt: reference,
    last30: within(WINDOW_DAYS.last30),
    lastYear: within(WINDOW_DAYS.lastYear),
  };
}

function resolveReference(now, dated) {
  const explicit = Date.parse(now ?? '');
  if (Number.isFinite(explicit)) return new Date(explicit).toISOString();
  if (dated.length === 0) return null;
  return new Date(Math.max(...dated.map((entry) => entry.time))).toISOString();
}

function recentEntry(game) {
  const primary = [...gameArcs(game)].sort((a, b) => b.hours - a.hours)[0] ?? null;
  return {
    appId: game.appId,
    name: game.name,
    coverUrl: game.coverUrl,
    lastPlayedAt: game.lastPlayedAt,
    playtimeMinutes: game.playtimeMinutes,
    playtimeTwoWeeksMinutes: game.playtimeTwoWeeksMinutes,
    playtimeTwoWeeksKnown: game.playtimeTwoWeeksKnown !== false,
    arcId: primary?.id ?? null,
  };
}

const TIMELINE_YEARS = 6;
const TIMELINE_MIN_UNLOCKS = 4;

/**
 * Dated achievements per calendar year, split by the arc of the game each one
 * belongs to. This is the only real time series the public profile exposes:
 * Steam has lifetime totals, not per-year hours, so nothing here is estimated.
 * Years without a dated unlock stay at zero instead of being filled in.
 */
function buildAchievementTimeline(player) {
  const games = new Map(
    (player?.games ?? [])
      .filter((game) => game.availability === 'public')
      .map((game) => [game.appId, game]),
  );

  const dated = (player?.achievements ?? [])
    .map((entry) => {
      const time = Date.parse(entry?.unlockedAt ?? '');
      if (!Number.isFinite(time)) return null;
      const game = games.get(Number(entry.appId));
      if (!game) return null;
      return { year: new Date(time).getUTCFullYear(), arcId: primaryArcId(game) };
    })
    .filter(Boolean);

  if (dated.length === 0) return emptyTimeline();

  const endYear = Math.max(...dated.map((entry) => entry.year));
  const startYear = endYear - (TIMELINE_YEARS - 1);
  const years = Array.from({ length: TIMELINE_YEARS }, (_, index) => String(startYear + index));
  const counts = Object.fromEntries(ARC_IDS.map((id) => [id, years.map(() => 0)]));

  let total = 0;
  for (const entry of dated) {
    const index = entry.year - startYear;
    if (index < 0 || index >= TIMELINE_YEARS) continue;
    total += 1;
    if (entry.arcId) counts[entry.arcId][index] += 1;
  }

  const series = ARC_IDS.map((id) => ({ id, counts: counts[id] })).filter((entry) =>
    entry.counts.some((value) => value > 0),
  );
  const max = Math.max(0, ...series.flatMap((entry) => entry.counts));
  const activeYears = years.filter((_, index) =>
    series.some((entry) => entry.counts[index] > 0),
  ).length;

  return {
    available: total >= TIMELINE_MIN_UNLOCKS && activeYears >= 2 && max > 0,
    years,
    series,
    max,
    total,
    startYear,
    endYear,
  };
}

/** The strongest arc for one game; exact ties follow the canonical arc order. */
function primaryArcId(game) {
  const entries = Object.entries(arcWeightsForGame(game));
  const best = entries.reduce((max, [, value]) => Math.max(max, value.weight), 0);
  if (best <= 0) return null;
  const winners = entries
    .filter(([, value]) => Math.abs(value.weight - best) < 1e-6)
    .map(([id]) => id)
    .sort((a, b) => ARC_IDS.indexOf(a) - ARC_IDS.indexOf(b));
  return winners[0] ?? null;
}

function emptyTimeline() {
  return {
    available: false,
    years: [],
    series: [],
    max: 0,
    total: 0,
    startYear: null,
    endYear: null,
  };
}

function completionRecord(player) {
  const games = (player?.games ?? []).filter(
    (game) => game.availability === 'public' && game.achievementsTotal != null,
  );
  if (games.length === 0) return { available: false };
  const unlocked = games.reduce((sum, game) => sum + (game.achievementsUnlocked ?? 0), 0);
  const total = games.reduce((sum, game) => sum + (game.achievementsTotal ?? 0), 0);
  if (total <= 0) return { available: false };
  return {
    available: true,
    unlocked,
    total,
    games: games.length,
    percent: Math.round((unlocked / total) * 100),
  };
}

/**
 * The trophy vault: counts that already exist in the library plus the dated
 * unlocks the importer recorded. A game is a "perfect" run only when its own
 * counts say unlocked === total; nothing is inferred from playtime.
 */
function trophyRecord(player, completion) {
  if (!completion.available) {
    return {
      available: false,
      unlocked: 0,
      total: 0,
      games: 0,
      percent: null,
      perfect: [],
      latest: [],
    };
  }

  const perfect = (player?.games ?? [])
    .filter(
      (game) =>
        game.availability === 'public' &&
        (game.achievementsTotal ?? 0) > 0 &&
        game.achievementsUnlocked === game.achievementsTotal,
    )
    .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || a.appId - b.appId)
    .map((game) => ({
      appId: game.appId,
      name: game.name,
      coverUrl: game.coverUrl,
      hours: Math.round((game.playtimeMinutes ?? 0) / 60),
      count: game.achievementsTotal,
    }));

  const latest = (player?.achievements ?? [])
    .filter((entry) => entry?.title && entry?.unlockedAt)
    .sort((a, b) => String(b.unlockedAt).localeCompare(String(a.unlockedAt)))
    .slice(0, 4)
    .map((entry) => ({
      appId: entry.appId,
      gameName: entry.gameName,
      title: entry.title,
      icon: entry.icon ?? null,
      unlockedAt: entry.unlockedAt,
    }));

  return {
    available: true,
    unlocked: completion.unlocked,
    total: completion.total,
    games: completion.games,
    percent: completion.percent,
    perfect,
    latest,
  };
}

function collectGaps(player, stats, arcs, completion) {
  const gaps = [];
  if (player?.libraryVisibility === 'private') gaps.push('library_private');
  if (!player?.avatarUrl) gaps.push('avatar_missing');
  if (player?.steamLevel == null) gaps.push('steam_level_unavailable');
  if (!completion.available) gaps.push('achievements_unavailable');
  if (arcs.length === 0 && stats.gamesPlayed > 0) gaps.push('arcs_insufficient');
  if (!(player?.games ?? []).some((game) => game.playtimeTwoWeeksKnown !== false)) {
    gaps.push('recent_playtime_unavailable');
  }
  return gaps;
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
