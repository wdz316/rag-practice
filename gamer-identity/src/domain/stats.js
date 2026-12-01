/**
 * Key stats are derived from the same game records the DNA is computed from,
 * so the headline numbers can never drift away from the analysis.
 */

import { formatPercent } from './format.js';

export function deriveStats(player) {
  const games = Array.isArray(player?.games) ? player.games : [];
  const publicGames = games.filter((g) => g.availability !== 'private');

  const totalPlaytimeMinutes = publicGames.reduce(
    (sum, g) => sum + (Number(g.playtimeMinutes) || 0),
    0,
  );
  const playedGames = publicGames.filter((g) => (Number(g.playtimeMinutes) || 0) >= 60);

  let unlocked = 0;
  let total = 0;
  let gamesWithAchievements = 0;
  for (const game of publicGames) {
    if (Number.isFinite(game.achievementsTotal) && game.achievementsTotal > 0) {
      gamesWithAchievements += 1;
      total += game.achievementsTotal;
      unlocked += Number(game.achievementsUnlocked) || 0;
    }
  }

  return {
    totalPlaytimeMinutes,
    gamesOwned: Number.isFinite(player?.stats?.gamesOwned)
      ? player.stats.gamesOwned
      : publicGames.length,
    gamesPublic: publicGames.length,
    gamesPlayed: playedGames.length,
    achievements: {
      unlocked,
      total,
      games: gamesWithAchievements,
      completionPercent: formatPercent(unlocked, total),
      available: gamesWithAchievements > 0,
    },
  };
}
