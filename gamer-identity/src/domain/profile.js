/**
 * Deterministic player-profile derivation.
 *
 * Input: a player record (mock today, Steam Web API later).
 * Output: six dimension scores, evidence, confidence, player type id.
 *
 * Rules of the house:
 *  - No randomness, no LLM, no time-dependent output.
 *  - A dimension without enough signal is `null` + `sufficient: false`.
 *  - No player type is produced when fewer than two dimensions can be scored.
 *  - No global rank / percentile is ever produced here.
 */

import {
  CALIBRATION,
  DIMENSIONS,
  DIMENSION_META,
  TAG_WEIGHTS,
  normalizeTag,
} from './dimensions.js';

/** Hours of playtime for a game record. */
export function hoursOf(game) {
  const minutes = Number(game?.playtimeMinutes ?? 0);
  return Number.isFinite(minutes) && minutes > 0 ? minutes / 60 : 0;
}

function clamp01(value) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}

function round(value, digits = 0) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

/**
 * Player type catalogue (theme-independent).
 * Themes map `id` -> their own display name; the meaning never changes.
 */
export const PLAYER_TYPES = {
  STRATEGIC_EXPLORER: {
    baseName: 'Strategic Explorer',
    meaning: 'You read a world as a system: wander wide, then take it apart.',
  },
  WORLD_WANDERER: {
    baseName: 'World Wanderer',
    meaning: 'You play for the place itself, not for the checklist.',
  },
  SYSTEMS_ARCHITECT: {
    baseName: 'Systems Architect',
    meaning: 'You optimise the machine before you finish the story.',
  },
  DEEP_STRATEGIST: {
    baseName: 'Deep Strategist',
    meaning: 'You stay for the depth: rules, plans, and slow mastery.',
  },
  TACTICAL_OPERATOR: {
    baseName: 'Tactical Operator',
    meaning: 'You want the plan tested against a live opponent.',
  },
  GUILD_MASTER: {
    baseName: 'Guild Master',
    meaning: 'You organise other players as naturally as you plan.',
  },
  CARTOGRAPHER: {
    baseName: 'Cartographer',
    meaning: 'You finish worlds by mapping every corner of them.',
  },
  CURIOUS_DRIFTER: {
    baseName: 'Curious Drifter',
    meaning: 'You follow whatever looks interesting next.',
  },
  LORE_ARCHIVIST: {
    baseName: 'Lore Archivist',
    meaning: 'You collect the world’s details and its rules at the same time.',
  },
  STORYWEAVER: {
    baseName: 'Storyweaver',
    meaning: 'You are here for the narrative pull, start to finish.',
  },
  COMPETITIVE_ACHIEVER: {
    baseName: 'Competitive Achiever',
    meaning: 'A scoreboard is only interesting when it can be beaten.',
  },
  COMPLETIONIST: {
    baseName: 'Completionist',
    meaning: 'Leaving a game unfinished is the only real loss condition.',
  },
  SQUAD_LEADER: {
    baseName: 'Squad Leader',
    meaning: 'The win matters, but the people you win with matter more.',
  },
  LADDER_CLIMBER: {
    baseName: 'Ladder Climber',
    meaning: 'You measure a session by whether you moved up.',
  },
  COMMUNITY_BUILDER: {
    baseName: 'Community Builder',
    meaning: 'Games are a place to meet people, not to hide from them.',
  },
  BROAD_SPECTRUM: {
    baseName: 'Broad Spectrum',
    meaning: 'No single drive leads: every dimension sits within a few points of the rest.',
  },
};

/**
 * How far the second dimension must lead the third before the top-two pair means
 * anything. Below this the pair is a coin flip, and claiming a type would be
 * inventing certainty — a broad library gets BROAD_SPECTRUM instead.
 */
export const TYPE_MARGIN = 2;

/** Top dimension + second dimension -> type id. Deterministic table. */
const TYPE_TABLE = {
  STRATEGY: {
    EXPLORATION: 'STRATEGIC_EXPLORER',
    ACHIEVEMENT: 'SYSTEMS_ARCHITECT',
    IMMERSION: 'DEEP_STRATEGIST',
    COMPETITION: 'TACTICAL_OPERATOR',
    SOCIAL: 'GUILD_MASTER',
    STRATEGY: 'SYSTEMS_ARCHITECT',
  },
  EXPLORATION: {
    IMMERSION: 'WORLD_WANDERER',
    STRATEGY: 'STRATEGIC_EXPLORER',
    ACHIEVEMENT: 'CARTOGRAPHER',
    COMPETITION: 'CURIOUS_DRIFTER',
    SOCIAL: 'CURIOUS_DRIFTER',
    EXPLORATION: 'WORLD_WANDERER',
  },
  IMMERSION: {
    EXPLORATION: 'WORLD_WANDERER',
    STRATEGY: 'LORE_ARCHIVIST',
    ACHIEVEMENT: 'STORYWEAVER',
    COMPETITION: 'STORYWEAVER',
    SOCIAL: 'STORYWEAVER',
    IMMERSION: 'STORYWEAVER',
  },
  ACHIEVEMENT: {
    COMPETITION: 'COMPETITIVE_ACHIEVER',
    STRATEGY: 'SYSTEMS_ARCHITECT',
    EXPLORATION: 'CARTOGRAPHER',
    IMMERSION: 'COMPLETIONIST',
    SOCIAL: 'COMPLETIONIST',
    ACHIEVEMENT: 'COMPLETIONIST',
  },
  COMPETITION: {
    ACHIEVEMENT: 'COMPETITIVE_ACHIEVER',
    SOCIAL: 'SQUAD_LEADER',
    STRATEGY: 'TACTICAL_OPERATOR',
    EXPLORATION: 'LADDER_CLIMBER',
    IMMERSION: 'LADDER_CLIMBER',
    COMPETITION: 'LADDER_CLIMBER',
  },
  SOCIAL: {
    COMPETITION: 'SQUAD_LEADER',
    STRATEGY: 'GUILD_MASTER',
    EXPLORATION: 'COMMUNITY_BUILDER',
    IMMERSION: 'COMMUNITY_BUILDER',
    ACHIEVEMENT: 'COMMUNITY_BUILDER',
    SOCIAL: 'COMMUNITY_BUILDER',
  },
};

/** FNV-1a over a stable string. Lets tests prove theme switches change nothing. */
export function fingerprint(value) {
  const text = JSON.stringify(value);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/**
 * @param {object} player
 * @param {{minGames?: number, minWeightedHours?: number}} [options]
 */
export function computeProfile(player, options = {}) {
  const settings = { ...CALIBRATION, ...options };
  const games = Array.isArray(player?.games) ? player.games : [];
  const libraryPrivate = player?.libraryVisibility === 'private';
  const usable = libraryPrivate
    ? []
    : games.filter((g) => g && g.availability !== 'private');

  const rawHours = Object.fromEntries(DIMENSIONS.map((d) => [d, 0]));
  /** @type {Record<string, {game: object, hours: number, weight: number}[]>} */
  const contributors = Object.fromEntries(DIMENSIONS.map((d) => [d, []]));
  const seenTags = new Set();
  let totalHours = 0;
  let multiplayerHours = 0;
  let competitiveRecentMinutes = 0;
  let recentMinutes = 0;
  let achievementsUnlocked = 0;
  let achievementsTotal = 0;
  let gamesWithAchievements = 0;

  for (const game of usable) {
    const hours = hoursOf(game);
    totalHours += hours;
    const tags = (Array.isArray(game.tags) ? game.tags : []).map(normalizeTag);
    tags.forEach((tag) => seenTags.add(tag));

    const isMultiplayer = tags.some((t) => ['co-op', 'multiplayer', 'party-game'].includes(t));
    if (isMultiplayer) multiplayerHours += hours;

    const twoWeek = Number(game.playtimeTwoWeeksMinutes ?? 0);
    if (Number.isFinite(twoWeek) && twoWeek > 0) {
      recentMinutes += twoWeek;
      if (tags.some((t) => ['competitive', 'pvp'].includes(t))) {
        competitiveRecentMinutes += twoWeek;
      }
    }

    if (Number.isFinite(game.achievementsTotal) && game.achievementsTotal > 0) {
      gamesWithAchievements += 1;
      achievementsTotal += game.achievementsTotal;
      achievementsUnlocked += Number(game.achievementsUnlocked ?? 0);
    }

    // Unplayed titles still count toward breadth, but carry no behavioural signal.
    if (hours < 0.1) continue;

    // A game counts once per dimension, at its strongest relevant tag.
    // Without this cap a single title with three overlapping tags would triple
    // its weight and every profile would drift toward the same shape.
    /** @type {Record<string, {weight: number, tag: string}>} */
    const perDim = {};
    for (const tag of tags) {
      const weights = TAG_WEIGHTS[tag];
      if (!weights) continue;
      for (const dim of DIMENSIONS) {
        const weight = weights[dim];
        if (!weight) continue;
        const current = perDim[dim];
        if (!current || weight > current.weight) perDim[dim] = { weight, tag };
      }
    }
    for (const [dim, { weight, tag }] of Object.entries(perDim)) {
      rawHours[dim] += hours * weight;
      contributors[dim].push({ game, hours, weight, tag });
    }
  }

  // Structural signals, in attributed-hour units (see CALIBRATION.structural).
  const structural = {};
  const completionRatio = achievementsTotal > 0 ? achievementsUnlocked / achievementsTotal : null;
  if (completionRatio !== null) {
    rawHours.ACHIEVEMENT += completionRatio * 60 * settings.structural.achievementCompletion;
    structural.ACHIEVEMENT = {
      key: 'achievement_completion',
      value: completionRatio,
      detail: `${achievementsUnlocked}/${achievementsTotal} achievements unlocked across ${gamesWithAchievements} titles (${Math.round(completionRatio * 100)}%).`,
    };
  }

  const breadth = Math.min(1, seenTags.size / 8);
  if (seenTags.size > 0) {
    rawHours.EXPLORATION += breadth * 60 * settings.structural.libraryBreadth;
    structural.EXPLORATION = {
      key: 'library_breadth',
      value: breadth,
      detail: `${seenTags.size} distinct genre tags across the visible library.`,
    };
  }

  if (recentMinutes > 0) {
    const recentShare = competitiveRecentMinutes / recentMinutes;
    if (recentShare > 0) {
      rawHours.COMPETITION += recentShare * 60 * settings.structural.recentCompetitiveShare;
      structural.COMPETITION = {
        key: 'recent_competitive_share',
        value: recentShare,
        detail: `${Math.round(recentShare * 100)}% of the last two weeks went to competitive titles.`,
      };
    }
  }

  if (totalHours > 0 && multiplayerHours > 0) {
    const share = multiplayerHours / totalHours;
    rawHours.SOCIAL += share * 60 * settings.structural.multiplayerShare;
    structural.SOCIAL = {
      key: 'multiplayer_share',
      value: share,
      detail: `${Math.round(share * 100)}% of visible playtime is in co-op or multiplayer titles.`,
    };
  }

  const totalRaw = DIMENSIONS.reduce((sum, d) => sum + rawHours[d], 0);

  /** @type {Record<string, object>} */
  const scores = {};
  for (const dim of DIMENSIONS) {
    const dimContributors = contributors[dim];
    const distinctGames = new Set(dimContributors.map((c) => c.game.appId)).size;
    const hours = rawHours[dim];
    const sufficient =
      !libraryPrivate && distinctGames >= settings.minGames && hours >= settings.minWeightedHours;

    const share = totalRaw > 0 ? hours / totalRaw : 0;
    const shareCurve = 100 * (share / (share + settings.shareK));
    const evidenceCurve = 100 * (hours / (hours + settings.evidenceK));
    const score = sufficient ? Math.round(Math.sqrt(shareCurve * evidenceCurve)) : null;

    const gameFactor = clamp01(distinctGames / 3);
    const hourFactor = clamp01(hours / 60);
    const achievementFactor = gamesWithAchievements > 0 ? 1 : 0.55;
    const confidence = sufficient
      ? round(clamp01(0.45 * gameFactor + 0.35 * hourFactor + 0.2 * achievementFactor), 2)
      : 0;

    const topGames = [...dimContributors]
      .sort((a, b) => b.hours * b.weight - a.hours * a.weight || a.game.appId - b.game.appId)
      .slice(0, 3);

    scores[dim] = {
      id: dim,
      label: DIMENSION_META[dim].label,
      question: DIMENSION_META[dim].question,
      score,
      sufficient,
      confidence,
      share: round(share, 4),
      attributedHours: Math.round(hours),
      contributingGames: distinctGames,
      evidence: topGames.map((c) => ({
        appId: c.game.appId,
        name: c.game.name,
        hours: Math.round(c.hours),
        weight: c.weight,
        tag: c.tag ?? null,
      })),
      structural: structural[dim] ?? null,
      /** Why this number exists, in one line, generated from the numbers above. */
      rationale: sufficient
        ? `${distinctGames} title${distinctGames === 1 ? '' : 's'} · ${Math.round(hours)} attributed hours · ${Math.round(share * 100)}% of profile signal.`
        : libraryPrivate
          ? 'Library is private, so no signal can be read.'
          : `Not enough signal yet: ${distinctGames} title${distinctGames === 1 ? '' : 's'} and ${Math.round(hours)} attributed hours.`,
    };
  }

  const scored = DIMENSIONS.filter((d) => scores[d].sufficient);
  const ranked = [...scored].sort(
    (a, b) => scores[b].score - scores[a].score || DIMENSIONS.indexOf(a) - DIMENSIONS.indexOf(b),
  );

  const dataGaps = [];
  if (libraryPrivate) dataGaps.push('library_private');
  if (gamesWithAchievements === 0) dataGaps.push('achievements_unavailable');
  if (!player?.avatarUrl) dataGaps.push('avatar_missing');
  if (player?.steamLevel == null) dataGaps.push('steam_level_unavailable');
  const unscored = DIMENSIONS.filter((d) => !scores[d].sufficient);
  if (unscored.length > 0) dataGaps.push(`dimensions_insufficient:${unscored.join(',')}`);

  const evidenceHours = scored.reduce((sum, d) => sum + scores[d].attributedHours, 0);
  const canClassify = scored.length >= 2 && evidenceHours >= 40 && !libraryPrivate;

  const playerTypeId = canClassify ? resolveTypeId(ranked, scores) : null;

  const dimConfidence =
    scored.length > 0
      ? scored.reduce((sum, d) => sum + scores[d].confidence, 0) / scored.length
      : 0;
  const completeness =
    (gamesWithAchievements > 0 ? 0.25 : 0) +
    (player?.avatarUrl ? 0.2 : 0) +
    (player?.steamLevel != null ? 0.15 : 0) +
    (libraryPrivate ? 0 : 0.2) +
    (totalHours > 0 ? 0.2 : 0);
  const overallConfidence = round(clamp01(dimConfidence * 0.7 + completeness * 0.3), 2);

  const profile = {
    playerTypeId,
    playerType: playerTypeId ? PLAYER_TYPES[playerTypeId] : null,
    topDimensions: ranked.slice(0, 2),
    scores,
    rankedDimensions: ranked,
    overallConfidence,
    confidenceLabel: confidenceLabel(overallConfidence, scored.length),
    dataGaps,
    basis: {
      gamesAnalyzed: usable.length,
      totalHours: Math.round(totalHours),
      achievements: { unlocked: achievementsUnlocked, total: achievementsTotal, games: gamesWithAchievements },
      multiplayerHours: Math.round(multiplayerHours),
      distinctTags: seenTags.size,
    },
    summarySentence: buildSummarySentence(ranked, scores, player),
  };

  profile.fingerprint = fingerprint({
    playerTypeId,
    scores: Object.fromEntries(DIMENSIONS.map((d) => [d, scores[d].score])),
    basis: profile.basis,
  });

  return profile;
}

function classify(ranked) {
  if (ranked.length === 0) return null;
  const [top, second] = ranked;
  const row = TYPE_TABLE[top];
  return row?.[second] ?? row?.STRATEGY ?? 'CURIOUS_DRIFTER';
}

/**
 * Type id for a ranked list of scored dimensions. Exported so the gate can test
 * the near-tie rule directly instead of hoping a fixture happens to tie.
 */
export function resolveTypeId(ranked, scores) {
  if (ranked.length < 2) return null;
  const nearTie =
    ranked.length >= 3 && scores[ranked[1]].score - scores[ranked[2]].score < TYPE_MARGIN;
  return nearTie ? 'BROAD_SPECTRUM' : classify(ranked);
}

function confidenceLabel(value, scoredCount) {
  if (scoredCount < 2) return 'insufficient';
  if (value >= 0.75) return 'high';
  if (value >= 0.5) return 'medium';
  return 'low';
}

/**
 * Neutral, data-driven one-liner. Themes re-word it; the numbers stay identical.
 */
export function buildSummarySentence(ranked, scores, player) {
  if (ranked.length < 2) {
    return 'Not enough public playtime to read a profile yet.';
  }
  const [top, second] = ranked;
  const name = player?.personaName ? `${player.personaName} ` : '';
  return `${name}leans ${scores[top].label} (${scores[top].score}) with ${scores[second].label} (${scores[second].score}) close behind.`;
}
