/**
 * Six-dimension player profile: definitions, tag weights, calibration.
 *
 * Everything in this file is deterministic configuration. No LLM, no randomness.
 * The same player data must always produce the same scores, in every theme.
 *
 * @typedef {'EXPLORATION'|'IMMERSION'|'COMPETITION'|'ACHIEVEMENT'|'STRATEGY'|'SOCIAL'} DimensionId
 */

/** Canonical dimension order. Used for stable tie-breaking. @type {DimensionId[]} */
export const DIMENSIONS = [
  'EXPLORATION',
  'IMMERSION',
  'COMPETITION',
  'ACHIEVEMENT',
  'STRATEGY',
  'SOCIAL',
];

/**
 * Neutral (theme-independent) dimension metadata.
 * Themes may override labels, but never the id or the score.
 */
export const DIMENSION_META = {
  EXPLORATION: {
    label: 'Exploration',
    question: 'How far off the main path do you wander?',
  },
  IMMERSION: {
    label: 'Immersion',
    question: 'How deep do you sink into a world once you are in it?',
  },
  COMPETITION: {
    label: 'Competition',
    question: 'How much does winning against others matter to you?',
  },
  ACHIEVEMENT: {
    label: 'Achievement',
    question: 'How strongly do you chase completion and mastery marks?',
  },
  STRATEGY: {
    label: 'Strategy',
    question: 'How much do you enjoy planning, systems and optimisation?',
  },
  SOCIAL: {
    label: 'Social',
    question: 'How much of your play happens with other people?',
  },
};

/**
 * Steam store tags -> partial dimension weights.
 *
 * Phase 1 these tags live on each mock game record. In the real integration they
 * are resolved from Steam store metadata (appdetails) and are therefore auditable
 * per game, not invented per player.
 *
 * @type {Record<string, Partial<Record<DimensionId, number>>>}
 */
export const TAG_WEIGHTS = {
  'open-world': { EXPLORATION: 1, IMMERSION: 0.3 },
  exploration: { EXPLORATION: 1 },
  mystery: { EXPLORATION: 0.7, IMMERSION: 0.3 },
  'story-rich': { IMMERSION: 0.8, EXPLORATION: 0.2 },
  atmospheric: { IMMERSION: 0.45 },
  'lore-heavy': { IMMERSION: 0.4, EXPLORATION: 0.3 },
  simulation: { IMMERSION: 0.2, STRATEGY: 0.4 },
  cozy: { IMMERSION: 0.4, SOCIAL: 0.2 },
  soulslike: { COMPETITION: 0.6, ACHIEVEMENT: 0.6, STRATEGY: 0.3 },
  competitive: { COMPETITION: 1 },
  pvp: { COMPETITION: 0.8, SOCIAL: 0.2 },
  hardcore: { ACHIEVEMENT: 0.5, COMPETITION: 0.5 },
  roguelike: { STRATEGY: 0.7, ACHIEVEMENT: 0.4, COMPETITION: 0.3 },
  deckbuilder: { STRATEGY: 1 },
  automation: { STRATEGY: 1, ACHIEVEMENT: 0.3 },
  'base-building': { STRATEGY: 0.7, IMMERSION: 0.2 },
  tactics: { STRATEGY: 0.9, COMPETITION: 0.3 },
  'grand-strategy': { STRATEGY: 1 },
  puzzle: { STRATEGY: 0.6, EXPLORATION: 0.4 },
  crafting: { EXPLORATION: 0.4, STRATEGY: 0.4, IMMERSION: 0.2 },
  completionist: { ACHIEVEMENT: 1 },
  collectathon: { ACHIEVEMENT: 0.6, EXPLORATION: 0.4 },
  'co-op': { SOCIAL: 1, COMPETITION: 0.2 },
  multiplayer: { SOCIAL: 0.7 },
  'party-game': { SOCIAL: 0.9 },

  /*
   * Phase 1.5 extension — added after the first import of a real library, where
   * only 19% of tag-hours were covered. Two rules decide what goes in here:
   *
   *   1. Only tags that describe what a player is after. Format tags (fps,
   *      third-person, 2d, sci-fi, indie, great-soundtrack, violent, …) are
   *      deliberately absent: they say how a game looks, not why it is played.
   *   2. Coverage must be symmetric. Adding `strategy` without `esports` would
   *      have pushed every real library toward Competition purely because one
   *      family of tags happened to be listed.
   *
   * Weights stay on the same 0.2–1.0 scale as the table above.
   */

  // planning, systems, optimisation
  strategy: { STRATEGY: 0.8 },
  '4x': { STRATEGY: 1 },
  rts: { STRATEGY: 0.9 },
  'turn-based-strategy': { STRATEGY: 0.9 },
  'turn-based-tactics': { STRATEGY: 0.8, COMPETITION: 0.2 },
  'real-time-tactics': { STRATEGY: 0.8 },
  'tower-defense': { STRATEGY: 0.8 },
  'city-builder': { STRATEGY: 0.8, IMMERSION: 0.2 },
  management: { STRATEGY: 0.8 },
  economy: { STRATEGY: 0.8 },
  'resource-management': { STRATEGY: 0.8 },
  'colony-sim': { STRATEGY: 0.8, IMMERSION: 0.2 },
  'card-game': { STRATEGY: 0.6 },
  'auto-battler': { STRATEGY: 0.7 },
  tactical: { STRATEGY: 0.9, COMPETITION: 0.3 },
  stealth: { STRATEGY: 0.5, IMMERSION: 0.3 },
  building: { STRATEGY: 0.6 },
  'inventory-management': { STRATEGY: 0.5 },
  sandbox: { EXPLORATION: 0.5, STRATEGY: 0.3 },

  // winning against others
  esports: { COMPETITION: 1 },
  'battle-royale': { COMPETITION: 0.7, SOCIAL: 0.4 },
  'hero-shooter': { COMPETITION: 0.8, SOCIAL: 0.3 },
  moba: { COMPETITION: 0.8, SOCIAL: 0.4, STRATEGY: 0.3 },
  'team-based': { SOCIAL: 0.6, COMPETITION: 0.3 },
  'extraction-shooter': { COMPETITION: 0.5, SOCIAL: 0.3 },
  'looter-shooter': { COMPETITION: 0.3, ACHIEVEMENT: 0.4 },

  // completion and mastery marks
  difficult: { ACHIEVEMENT: 0.5, COMPETITION: 0.3 },
  'souls-like': { COMPETITION: 0.6, ACHIEVEMENT: 0.6, STRATEGY: 0.3 },
  roguelite: { STRATEGY: 0.5, ACHIEVEMENT: 0.4 },

  // playing with other people
  'online-co-op': { SOCIAL: 0.9 },
  'local-multiplayer': { SOCIAL: 0.8 },
  'massively-multiplayer': { SOCIAL: 0.8 },
  mmorpg: { SOCIAL: 0.7, IMMERSION: 0.3 },
  'co-op-campaign': { SOCIAL: 0.8 },
  'asynchronous-multiplayer': { SOCIAL: 0.5 },
  pve: { SOCIAL: 0.5, ACHIEVEMENT: 0.2 },

  // sinking into a world
  cinematic: { IMMERSION: 0.5 },
  narrative: { IMMERSION: 0.5 },
  emotional: { IMMERSION: 0.4 },
  immersive: { IMMERSION: 0.6 },
  'visual-novel': { IMMERSION: 0.6 },
  'walking-simulator': { IMMERSION: 0.5, EXPLORATION: 0.4 },
  horror: { IMMERSION: 0.4, ACHIEVEMENT: 0.2 },
  'survival-horror': { IMMERSION: 0.5, ACHIEVEMENT: 0.2 },
  'dark-fantasy': { IMMERSION: 0.3 },

  // wandering off the main path
  metroidvania: { EXPLORATION: 0.7 },
  survival: { EXPLORATION: 0.4, STRATEGY: 0.3 },
  'procedural-generation': { EXPLORATION: 0.4 },
  'hidden-object': { EXPLORATION: 0.6 },
  adventure: { EXPLORATION: 0.3 },
  'action-adventure': { EXPLORATION: 0.3, IMMERSION: 0.2 },
};

/**
 * Calibration constants. Documented so the numbers can be defended:
 *
 * shareK  - the share of a player's weighted signal at which a dimension reads 50
 *           on the "share" curve. 0.055 => a dimension holding 5.5% of signal = 50.
 * evidenceK - weighted hours at which the "evidence" curve reads 50.
 *
 * Final score = geometric mean of both curves, rounded. Using two independent
 * curves means a thin library cannot fake a high score just because it is narrow.
 */
export const CALIBRATION = {
  shareK: 0.055,
  evidenceK: 25,
  /** Minimum contributing games before a dimension is scored at all. */
  minGames: 2,
  /** Minimum weighted hours before a dimension is scored at all. */
  minWeightedHours: 4,
  /** Weights for structural (non-tag) signals. */
  structural: {
    achievementCompletion: 0.6,
    recentCompetitiveShare: 0.4,
    libraryBreadth: 0.5,
    multiplayerShare: 0.8,
  },
};

/** Steam tags are matched case-insensitively; unknown tags contribute nothing. */
export function normalizeTag(tag) {
  return String(tag).trim().toLowerCase();
}
