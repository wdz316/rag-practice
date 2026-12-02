/**
 * Game arcs: the explainable replacement for the old six-dimension scoring.
 * They are not a personality or ability test.
 *
 * An arc is a theme of game experience supported by Steam tags plus recorded
 * playtime. It is NOT a personality trait, an ability, a ranking or a 0–100
 * score. Every hour shown can be traced to specific games, tags and playtime.
 *
 * Attribution rule (deliberately conservative):
 *   1. Each game is scored against every arc using its Steam tags. For one arc,
 *      the strongest matching tag wins — a long tag list cannot stack up.
 *   2. The game's hours go to the arc(s) with the highest weight. If two arcs tie
 *      exactly, the hours are split evenly between them.
 *   3. Hours are never counted in two arcs at once, so arc hours always add up to
 *      at most the analysed playtime. Games with no mapped tag stay unclassified
 *      and are reported as such instead of being spread over the arcs.
 *
 * Everything here is deterministic configuration + arithmetic. No model calls,
 * no randomness, no language. Titles and sentences come from the theme copy.
 *
 * @typedef {'ARENAS'|'SYSTEMS'|'WORLDS'|'STORIES'|'COOP'} ArcId
 */

/** Canonical order. Also the tie-break order when two arcs are indistinguishable. */
export const ARC_IDS = ['ARENAS', 'SYSTEMS', 'WORLDS', 'STORIES', 'COOP'];

/**
 * Steam tag -> arc weights.
 *
 * Rules used when adding a tag:
 * - 1.0 means the tag is direct evidence of that arc ("this is what the game is").
 * - 0.3–0.7 means partial evidence: the tag is shared by several kinds of games.
 * - Tags that describe presentation (fps, third-person, 2d, sci-fi, indie) are
 *   not mapped to ARENAS just because they are shooters; only tags that describe
 *   the kind of play are used. `fps` is the exception the brief asks for.
 * - `multiplayer` alone is weak co-op evidence (most competitive games carry it),
 *   so it sits at 0.3 while `co-op` is 0.7.
 */
export const ARC_TAG_WEIGHTS = {
  // Competitive arenas
  competitive: { ARENAS: 1 },
  pvp: { ARENAS: 0.8 },
  'online-pvp': { ARENAS: 1 },
  'pvp-shooter': { ARENAS: 1 },
  'arena-shooter': { ARENAS: 1 },
  'battle-arena': { ARENAS: 1 },
  esports: { ARENAS: 1 },
  'hero-shooter': { ARENAS: 1 },
  'battle-royale': { ARENAS: 1 },
  moba: { ARENAS: 0.9 },
  fighting: { ARENAS: 0.9 },
  'fighting-games': { ARENAS: 0.9 },
  'extraction-shooter': { ARENAS: 0.8 },
  fps: { ARENAS: 0.85 },
  shooter: { ARENAS: 0.6 },
  'looter-shooter': { ARENAS: 0.5 },
  'team-based': { ARENAS: 0.5 },
  'class-based': { ARENAS: 0.3 },

  // Systems & command
  strategy: { SYSTEMS: 1 },
  'grand-strategy': { SYSTEMS: 1 },
  'turn-based-strategy': { SYSTEMS: 0.95 },
  'real-time-strategy': { SYSTEMS: 0.95 },
  rts: { SYSTEMS: 0.9 },
  'real-time-tactics': { SYSTEMS: 0.8 },
  'turn-based-tactics': { SYSTEMS: 0.8 },
  '4x': { SYSTEMS: 1 },
  management: { SYSTEMS: 1 },
  simulation: { SYSTEMS: 0.9 },
  'city-builder': { SYSTEMS: 1 },
  'colony-sim': { SYSTEMS: 1 },
  'base-building': { SYSTEMS: 1 },
  automation: { SYSTEMS: 1 },
  'tower-defense': { SYSTEMS: 1 },
  economy: { SYSTEMS: 0.9 },
  trading: { SYSTEMS: 0.6 },
  'resource-management': { SYSTEMS: 0.9 },
  building: { SYSTEMS: 0.8 },
  tycoon: { SYSTEMS: 1 },
  programming: { SYSTEMS: 0.9 },
  'god-game': { SYSTEMS: 1 },
  'auto-battler': { SYSTEMS: 0.6 },
  deckbuilding: { SYSTEMS: 0.6 },
  'card-game': { SYSTEMS: 0.5 },
  'board-game': { SYSTEMS: 0.5 },
  chess: { SYSTEMS: 0.5 },
  'hex-grid': { SYSTEMS: 0.4 },
  'inventory-management': { SYSTEMS: 0.3 },
  'space-sim': { SYSTEMS: 0.4, WORLDS: 0.6 },

  // Worlds & discovery
  'open-world': { WORLDS: 1 },
  exploration: { WORLDS: 1 },
  'walking-simulator': { WORLDS: 0.6, STORIES: 0.4 },
  survival: { WORLDS: 0.7 },
  'survival-crafting': { WORLDS: 1 },
  sandbox: { WORLDS: 0.6, SYSTEMS: 0.2 },
  mmorpg: { WORLDS: 0.5, STORIES: 0.2, COOP: 0.3 },
  'massively-multiplayer': { WORLDS: 0.4, COOP: 0.4 },
  'procedural-generation': { WORLDS: 0.4 },
  'dungeon-crawler': { WORLDS: 0.4 },
  metroidvania: { WORLDS: 0.6 },
  crafting: { WORLDS: 0.4 },
  adventure: { WORLDS: 0.4, STORIES: 0.3 },
  rpg: { WORLDS: 0.4, STORIES: 0.3 },
  'action-rpg': { WORLDS: 0.3, STORIES: 0.2 },
  sailing: { WORLDS: 0.4 },

  // Stories & characters
  'story-rich': { STORIES: 1 },
  narrative: { STORIES: 1 },
  'visual-novel': { STORIES: 1 },
  'interactive-fiction': { STORIES: 1 },
  'choose-your-own-adventure': { STORIES: 1 },
  dialogue: { STORIES: 0.8 },
  'point-and-click': { STORIES: 0.7 },
  'choices-matter': { STORIES: 0.5 },
  'multiple-endings': { STORIES: 0.5 },
  cinematic: { STORIES: 0.6 },
  'lore-rich': { STORIES: 0.5 },
  emotional: { STORIES: 0.5 },
  'dating-sim': { STORIES: 0.7 },

  // Co-op & shared play (game types, never social skill)
  'co-op': { COOP: 0.7 },
  'online-co-op': { COOP: 0.7 },
  'co-op-campaign': { COOP: 0.9 },
  'local-co-op': { COOP: 0.9 },
  'local-multiplayer': { COOP: 0.5 },
  'shared-screen': { COOP: 0.8 },
  'party-game': { COOP: 0.6 },
  multiplayer: { COOP: 0.3 },
  'asynchronous-multiplayer': { COOP: 0.3 },
};

export const MIN_ARC_HOURS = 10;
export const MIN_ARC_SHARE = 0.04;
export const MAX_ARCS = 3;
/** If the top two arcs are closer than this share, no single pair defines the player. */
export const CROSS_MARGIN = 0.02;

export const ARC_PAIRS = [
  'ARENAS|SYSTEMS',
  'ARENAS|WORLDS',
  'ARENAS|STORIES',
  'ARENAS|COOP',
  'SYSTEMS|WORLDS',
  'SYSTEMS|STORIES',
  'SYSTEMS|COOP',
  'WORLDS|STORIES',
  'WORLDS|COOP',
  'STORIES|COOP',
];

/** Pair -> title id. Rules table, not a model. */
export const PAIR_TITLES = {
  'ARENAS|SYSTEMS': 'TACTICAL_COMMANDER',
  'ARENAS|WORLDS': 'EXPEDITION_VANGUARD',
  'ARENAS|STORIES': 'FRONTLINE_CHRONICLER',
  'ARENAS|COOP': 'SQUAD_ANCHOR',
  'SYSTEMS|WORLDS': 'STELLAR_TACTICIAN',
  'SYSTEMS|STORIES': 'NARRATIVE_ARCHITECT',
  'SYSTEMS|COOP': 'OPERATIONS_LEAD',
  'WORLDS|STORIES': 'WORLDBOUND_STORYTELLER',
  'WORLDS|COOP': 'TRAIL_COMPANION',
  'STORIES|COOP': 'STORY_CIRCLE',
};

export const SINGLE_TITLES = {
  ARENAS: 'ARENA_REGULAR',
  SYSTEMS: 'SYSTEMS_TINKERER',
  WORLDS: 'WORLD_WALKER',
  STORIES: 'STORY_CHASER',
  COOP: 'SHARED_WORLD_REGULAR',
};

export const CROSS_TITLE = 'CROSS_GENRE';
export const INSUFFICIENT_TITLE = 'INSUFFICIENT';

const EPS = 1e-6;

/** Strongest weight per arc for one game, keeping the tag that produced it. */
export function arcWeightsForGame(game) {
  const weights = {};
  for (const tag of game?.tags ?? []) {
    const row = ARC_TAG_WEIGHTS[tag];
    if (!row) continue;
    for (const arc of ARC_IDS) {
      const weight = row[arc];
      if (!weight) continue;
      if (!weights[arc] || weight > weights[arc].weight) {
        weights[arc] = { weight, tag };
      }
    }
  }
  return weights;
}

/**
 * Assigns each game's hours to its strongest arc(s).
 * @returns {{ arcs: object[], analysis: object }}
 */
export function computeArcs(player, settings = {}) {
  const minHours = settings.minHours ?? MIN_ARC_HOURS;
  const minShare = settings.minShare ?? MIN_ARC_SHARE;
  const maxArcs = settings.maxArcs ?? MAX_ARCS;

  const publicGames = (player?.games ?? []).filter(
    (game) => game.availability === 'public' && (game.playtimeMinutes ?? 0) > 0,
  );
  const totalHours = publicGames.reduce((sum, game) => sum + game.playtimeMinutes / 60, 0);

  const hours = Object.fromEntries(ARC_IDS.map((id) => [id, 0]));
  const contributions = Object.fromEntries(ARC_IDS.map((id) => [id, []]));
  let unclassifiedHours = 0;

  for (const game of publicGames) {
    const gameHours = game.playtimeMinutes / 60;
    const weights = arcWeightsForGame(game);
    const entries = Object.entries(weights);
    const best = entries.reduce((max, [, value]) => Math.max(max, value.weight), 0);

    if (best <= 0) {
      unclassifiedHours += gameHours;
      continue;
    }

    // Exact ties are shared: the tags do not justify picking a favourite.
    const winners = entries.filter(([, value]) => Math.abs(value.weight - best) < EPS);
    const split = gameHours / winners.length;
    for (const [arc, value] of winners) {
      hours[arc] += split;
      contributions[arc].push({ game, hours: split, tag: value.tag, weight: value.weight });
    }
  }

  const all = ARC_IDS.map((id) => {
    const games = contributions[id]
      .map((entry) => ({
        appId: entry.game.appId,
        name: entry.game.name,
        coverUrl: entry.game.coverUrl,
        hours: round(entry.hours, 1),
        tag: entry.tag,
        weight: entry.weight,
      }))
      .sort((a, b) => b.hours - a.hours || a.appId - b.appId);
    const arcHours = round(hours[id], 1);
    return {
      id,
      hours: arcHours,
      share: totalHours > 0 ? round(hours[id] / totalHours, 4) : 0,
      games,
      contributingGames: games.length,
      topGames: games.slice(0, 3),
      sufficient: hours[id] >= minHours && (totalHours > 0 ? hours[id] / totalHours : 0) >= minShare,
    };
  });

  const arcs = all
    .filter((arc) => arc.sufficient)
    .sort((a, b) => b.hours - a.hours || ARC_IDS.indexOf(a.id) - ARC_IDS.indexOf(b.id))
    .slice(0, maxArcs);

  const classifiedHours = ARC_IDS.reduce((sum, id) => sum + hours[id], 0);

  return {
    arcs,
    all,
    analysis: {
      totalHours: round(totalHours, 1),
      analysedGames: publicGames.length,
      classifiedHours: round(classifiedHours, 1),
      classifiedShare: totalHours > 0 ? round(classifiedHours / totalHours, 4) : 0,
      unclassifiedHours: round(unclassifiedHours, 1),
    },
  };
}

/**
 * Identity title from the strongest arcs. The rule is a lookup table: same arcs,
 * same title, in every theme and every language (only the wording changes).
 */
export function buildIdentity(arcs, totalHours = 0) {
  if (!arcs || arcs.length === 0) {
    return { titleId: INSUFFICIENT_TITLE, kind: 'none', arcIds: [], facts: {} };
  }

  const facts = Object.fromEntries(
    arcs.map((arc, index) => [
      `share${index + 1}`,
      Math.round(arc.share * 100),
    ]),
  );
  facts.hours = Math.round(totalHours);

  if (arcs.length === 1) {
    return {
      titleId: SINGLE_TITLES[arcs[0].id],
      kind: 'single',
      arcIds: [arcs[0].id],
      facts,
    };
  }

  const [first, second] = arcs;
  const close = first.share - second.share < CROSS_MARGIN;
  if (close) {
    return {
      titleId: CROSS_TITLE,
      kind: 'cross',
      arcIds: arcs.slice(0, 3).map((arc) => arc.id),
      facts,
    };
  }

  const pair = [first.id, second.id].sort(
    (a, b) => ARC_IDS.indexOf(a) - ARC_IDS.indexOf(b),
  );
  return {
    titleId: PAIR_TITLES[pair.join('|')],
    kind: 'pair',
    arcIds: [first.id, second.id],
    facts,
  };
}

function round(value, digits) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}
