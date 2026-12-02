/**
 * Caption text for sharing. It may only restate numbers the page already shows:
 * hours, analysed games, recorded achievements and perfect runs.
 */

import { fill, formatNumber } from './format.js';

/**
 * @param {{ analysis: { totalHours: number, analysedGames: number }, trophies?: object }} signature
 * @param {Record<string, string>} copy
 * @param {'en'|'zh'} locale
 */
export function buildShareStats(signature, copy, locale) {
  const hours = formatNumber(Math.round(signature.analysis.totalHours), locale);
  const games = signature.analysis.analysedGames;
  const trophies = signature.trophies;
  if (!trophies?.available) {
    return fill(copy.shareStatsBase, { hours, games });
  }
  const achievements = formatNumber(trophies.unlocked, locale);
  if (trophies.perfect?.length) {
    if (trophies.perfect.length === 1) {
      return fill(copy.shareStatsPerfectOne, { hours, games, achievements });
    }
    return fill(copy.shareStatsPerfect, {
      hours,
      games,
      achievements,
      perfect: trophies.perfect.length,
    });
  }
  return fill(copy.shareStatsAchievements, { hours, games, achievements });
}
