/**
 * MOCK PLAYER DATA — Phase 1 only.
 *
 * Every record here is invented. Nothing in this file is a real Steam statistic.
 * `source: 'mock'` is propagated to the UI and rendered as a MOCK badge.
 *
 * Game titles, app ids and cover URLs are real Steam catalogue entries, because
 * the brief forbids AI-faked covers: covers must be the genuine store assets.
 * Playtime, achievements, dates and the persona itself are fabricated.
 *
 * When the Steam Web API is wired up (Phase 6), it returns the same shape from
 * `services/steam/` and this file is only used by tests and storybook states.
 */

const STEAM_HEADER = (appId) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`;

/**
 * @param {object} input
 */
function game(input) {
  return {
    appId: input.appId,
    name: input.name,
    coverUrl: input.coverUrl === undefined ? STEAM_HEADER(input.appId) : input.coverUrl,
    playtimeMinutes: Math.round((input.hours ?? 0) * 60),
    playtimeTwoWeeksMinutes: Math.round((input.recentHours ?? 0) * 60),
    tags: input.tags ?? [],
    achievementsUnlocked: input.achievementsUnlocked ?? null,
    achievementsTotal: input.achievementsTotal ?? null,
    lastPlayedAt: input.lastPlayedAt ?? null,
    availability: input.availability ?? 'public',
  };
}

const FLAGSHIP_GAMES = [
  game({
    appId: 427520,
    name: 'Factorio',
    hours: 320,
    recentHours: 9.5,
    tags: ['automation', 'base-building', 'simulation'],
    achievementsUnlocked: 24,
    achievementsTotal: 38,
    lastPlayedAt: '2026-11-28T21:10:00Z',
  }),
  game({
    appId: 1245620,
    name: 'ELDEN RING',
    hours: 240,
    recentHours: 3,
    tags: ['open-world', 'soulslike', 'atmospheric', 'lore-heavy'],
    achievementsUnlocked: 42,
    achievementsTotal: 42,
    lastPlayedAt: '2026-11-24T22:40:00Z',
  }),
  game({
    appId: 1086940,
    name: "Baldur's Gate 3",
    hours: 190,
    recentHours: 6.2,
    tags: ['story-rich', 'tactics', 'co-op', 'lore-heavy'],
    achievementsUnlocked: 38,
    achievementsTotal: 54,
    lastPlayedAt: '2026-11-29T20:05:00Z',
  }),
  game({
    appId: 264710,
    name: 'Subnautica',
    hours: 150,
    recentHours: 1.5,
    tags: ['exploration', 'open-world', 'atmospheric', 'crafting'],
    achievementsUnlocked: 17,
    achievementsTotal: 17,
    lastPlayedAt: '2026-11-23T20:10:00Z',
  }),
  game({
    appId: 275850,
    name: 'No Man\u2019s Sky',
    hours: 110,
    tags: ['exploration', 'open-world', 'crafting'],
    achievementsUnlocked: 11,
    achievementsTotal: 27,
    lastPlayedAt: '2026-11-16T21:05:00Z',
  }),
  game({
    appId: 646570,
    name: 'Slay the Spire',
    hours: 132,
    tags: ['deckbuilder', 'roguelike'],
    achievementsUnlocked: 24,
    achievementsTotal: 46,
    lastPlayedAt: '2026-11-18T19:30:00Z',
  }),
  game({
    appId: 289070,
    name: "Sid Meier's Civilization VI",
    hours: 120,
    tags: ['grand-strategy', 'tactics', 'simulation'],
    achievementsUnlocked: 19,
    achievementsTotal: 320,
    lastPlayedAt: '2026-11-12T23:15:00Z',
  }),
  game({
    appId: 294100,
    name: 'RimWorld',
    hours: 96,
    tags: ['base-building', 'simulation', 'automation'],
    achievementsUnlocked: 0,
    achievementsTotal: 0,
    lastPlayedAt: '2026-11-26T22:00:00Z',
  }),
  game({
    appId: 753640,
    name: 'Outer Wilds',
    hours: 70,
    tags: ['exploration', 'mystery', 'atmospheric'],
    achievementsUnlocked: 8,
    achievementsTotal: 14,
    lastPlayedAt: '2026-11-09T20:45:00Z',
  }),
  game({
    appId: 779340,
    name: 'Total War: THREE KINGDOMS',
    hours: 145,
    tags: ['grand-strategy', 'tactics', 'simulation'],
    achievementsUnlocked: 12,
    achievementsTotal: 60,
    lastPlayedAt: '2026-11-21T22:30:00Z',
  }),
  game({
    appId: 1145360,
    name: 'Hades',
    hours: 70,
    tags: ['roguelike', 'hardcore'],
    achievementsUnlocked: 31,
    achievementsTotal: 49,
    lastPlayedAt: '2026-11-15T18:10:00Z',
  }),
  game({
    appId: 548430,
    name: 'Deep Rock Galactic',
    hours: 54,
    recentHours: 2.5,
    tags: ['co-op', 'atmospheric'],
    achievementsUnlocked: 26,
    achievementsTotal: 72,
    lastPlayedAt: '2026-11-27T19:00:00Z',
  }),
  game({
    appId: 814380,
    name: 'Sekiro: Shadows Die Twice',
    hours: 63,
    tags: ['soulslike', 'hardcore', 'atmospheric'],
    achievementsUnlocked: 22,
    achievementsTotal: 34,
    lastPlayedAt: '2026-11-02T21:00:00Z',
  }),
  game({
    appId: 590380,
    name: 'Into the Breach',
    hours: 34,
    tags: ['tactics', 'roguelike', 'puzzle'],
    achievementsUnlocked: 15,
    achievementsTotal: 30,
    lastPlayedAt: '2026-11-19T21:40:00Z',
  }),
  game({
    appId: 413150,
    name: 'Stardew Valley',
    hours: 48,
    tags: ['cozy', 'simulation', 'crafting'],
    achievementsUnlocked: 18,
    achievementsTotal: 40,
    lastPlayedAt: '2026-11-08T17:25:00Z',
  }),
  game({
    appId: 653530,
    name: 'Return of the Obra Dinn',
    hours: 12,
    tags: ['mystery', 'puzzle'],
    achievementsUnlocked: 6,
    achievementsTotal: 16,
    lastPlayedAt: '2026-10-19T20:00:00Z',
  }),
];

/** Owned but never launched: counted in Games Owned, excluded from behaviour. */
const OWNED_UNPLAYED = [
  { appId: 1174180, name: 'Red Dead Redemption 2' },
  { appId: 292030, name: 'The Witcher 3: Wild Hunt' },
  { appId: 367520, name: 'Hollow Knight' },
  { appId: 255710, name: 'Cities: Skylines' },
  { appId: 526870, name: 'Satisfactory' },
  { appId: 105600, name: 'Terraria' },
].map((g) =>
  game({
    ...g,
    hours: 0,
    tags: [],
    achievementsUnlocked: 0,
    achievementsTotal: 0,
  }),
);

export const FLAGSHIP_PLAYER = {
  source: 'mock',
  steamId: '76561198000000000',
  personaName: 'Vex',
  avatarUrl: null,
  steamLevel: 47,
  countryCode: 'NL',
  accountCreatedAt: '2013-06-11T00:00:00Z',
  libraryVisibility: 'public',
  stats: { gamesOwned: 68 },
  games: [...FLAGSHIP_GAMES, ...OWNED_UNPLAYED],
  achievements: [
    { appId: 1245620, gameName: 'ELDEN RING', title: 'Elden Lord', unlockedAt: '2026-11-24T22:31:00Z' },
    { appId: 427520, gameName: 'Factorio', title: 'Smoke me a kipper', unlockedAt: '2026-11-28T20:58:00Z' },
    { appId: 1086940, gameName: "Baldur's Gate 3", title: 'Mind Flayer, Meet Gravity', unlockedAt: '2026-11-29T19:44:00Z' },
    { appId: 1145360, gameName: 'Hades', title: 'Champion of the Underworld', unlockedAt: '2026-11-15T17:52:00Z' },
    { appId: 753640, gameName: 'Outer Wilds', title: 'The End of the Universe', unlockedAt: '2026-11-09T20:31:00Z' },
    // Older dated unlocks give the demo profile a real multi-year trend. They are
    // mock records like the rest of this fixture, never shown as live data.
    { appId: 427520, gameName: 'Factorio', title: 'Automating the Future', unlockedAt: '2021-06-12T19:20:00Z' },
    { appId: 264710, gameName: 'Subnautica', title: 'Seamoth', unlockedAt: '2021-11-11T21:05:00Z' },
    { appId: 289070, gameName: "Sid Meier's Civilization VI", title: 'One More Turn', unlockedAt: '2021-04-30T18:45:00Z' },
    { appId: 1245620, gameName: 'ELDEN RING', title: 'Roundtable Hold', unlockedAt: '2022-03-05T22:10:00Z' },
    { appId: 275850, gameName: 'No Man\u2019s Sky', title: 'The First Traveller', unlockedAt: '2022-08-23T20:15:00Z' },
    { appId: 753640, gameName: 'Outer Wilds', title: 'Quantum Wanderer', unlockedAt: '2022-12-09T19:40:00Z' },
    { appId: 646570, gameName: 'Slay the Spire', title: 'The Silent', unlockedAt: '2023-02-17T21:30:00Z' },
    { appId: 1086940, gameName: "Baldur's Gate 3", title: 'Forbidden Knowledge', unlockedAt: '2023-09-14T20:05:00Z' },
    { appId: 1145360, gameName: 'Hades', title: 'Escape Artist', unlockedAt: '2023-06-21T22:25:00Z' },
    { appId: 427520, gameName: 'Factorio', title: 'Logistic Network', unlockedAt: '2024-03-08T20:50:00Z' },
    { appId: 264710, gameName: 'Subnautica', title: 'Aurora Survivor', unlockedAt: '2024-01-20T19:10:00Z' },
    { appId: 289070, gameName: "Sid Meier's Civilization VI", title: 'World Builder', unlockedAt: '2024-10-05T21:45:00Z' },
    { appId: 779340, gameName: 'Total War: THREE KINGDOMS', title: 'Warlord', unlockedAt: '2024-07-27T20:30:00Z' },
    { appId: 1245620, gameName: 'ELDEN RING', title: 'Godslayer', unlockedAt: '2025-07-19T22:00:00Z' },
    { appId: 1086940, gameName: "Baldur's Gate 3", title: 'Absolute Power', unlockedAt: '2025-11-02T19:35:00Z' },
    { appId: 548430, gameName: 'Deep Rock Galactic', title: 'Rock and Stone', unlockedAt: '2025-05-16T21:15:00Z' },
  ],
  badges: [
    { id: 'years_of_service', name: 'Years of Service', level: 12, note: 'Mock badge' },
    { id: 'workshop_contributor', name: 'Workshop Contributor', level: 3, note: 'Mock badge' },
  ],
};

/** Pressure test: brand new account, three games, almost no signal. */
export const SPARSE_PLAYER = {
  source: 'mock',
  steamId: '76561198000000001',
  personaName: 'Newcomer',
  avatarUrl: null,
  steamLevel: 2,
  countryCode: 'JP',
  accountCreatedAt: '2026-11-20T00:00:00Z',
  libraryVisibility: 'public',
  stats: { gamesOwned: 3 },
  games: [
    game({ appId: 1245620, name: 'ELDEN RING', hours: 4.5, tags: ['open-world', 'soulslike'], achievementsUnlocked: 1, achievementsTotal: 42, lastPlayedAt: '2026-11-29T12:00:00Z' }),
    game({ appId: 413150, name: 'Stardew Valley', hours: 1.2, tags: ['cozy'], achievementsUnlocked: 0, achievementsTotal: 40 }),
    game({ appId: 105600, name: 'Terraria', hours: 0, tags: [] }),
  ],
  achievements: [],
  badges: [],
};

/** Pressure test: private library. Stats only, no analysis, no type. */
export const PRIVATE_PLAYER = {
  source: 'mock',
  steamId: '76561198000000002',
  personaName: 'Hidden Signal',
  avatarUrl: null,
  steamLevel: null,
  countryCode: null,
  accountCreatedAt: null,
  libraryVisibility: 'private',
  stats: { gamesOwned: 212 },
  games: [],
  achievements: [],
  badges: [],
};

/** Pressure test: long titles, CJK/mixed script, missing cover. */
export const MIXED_PLAYER = {
  source: 'mock',
  steamId: '76561198000000003',
  personaName: '夜行性のプレイヤー',
  avatarUrl: null,
  steamLevel: 31,
  countryCode: 'TW',
  accountCreatedAt: '2016-02-04T00:00:00Z',
  libraryVisibility: 'public',
  stats: { gamesOwned: 9 },
  games: [
    game({
      appId: 2358720,
      name: '黑神话：悟空 Black Myth: Wukong',
      hours: 62,
      recentHours: 4,
      tags: ['soulslike', 'atmospheric', 'hardcore'],
      achievementsUnlocked: 21,
      achievementsTotal: 81,
      lastPlayedAt: '2026-11-28T14:20:00Z',
    }),
    game({
      appId: 1668510,
      name: 'The Legend of Heroes: Trails into Reverie',
      hours: 88,
      tags: ['story-rich', 'lore-heavy'],
      achievementsUnlocked: 30,
      achievementsTotal: 53,
      lastPlayedAt: '2026-11-22T16:00:00Z',
    }),
    game({
      appId: 976730,
      name: 'Halo: The Master Chief Collection',
      hours: 41,
      tags: ['multiplayer', 'competitive'],
      achievementsUnlocked: 120,
      achievementsTotal: 700,
      lastPlayedAt: '2026-11-26T23:00:00Z',
    }),
    game({
      appId: 1113000,
      name: 'Persona 4 Golden',
      hours: 54,
      tags: ['story-rich', 'cozy'],
      achievementsUnlocked: 24,
      achievementsTotal: 50,
      lastPlayedAt: '2026-11-10T13:40:00Z',
    }),
    game({
      appId: 9999999,
      name: 'Unlisted Local Build (cover unavailable)',
      hours: 47,
      coverUrl: null,
      tags: ['puzzle', 'exploration'],
      achievementsUnlocked: null,
      achievementsTotal: null,
    }),
  ],
  achievements: [
    { appId: 2358720, gameName: '黑神话：悟空', title: '天命人', unlockedAt: '2026-11-28T13:10:00Z' },
    { appId: 2358720, gameName: '黑神话：悟空', title: '觉醒', unlockedAt: '2024-08-20T15:20:00Z' },
    { appId: 1113000, gameName: 'Persona 4 Golden', title: '真相追寻者', unlockedAt: '2021-12-18T14:40:00Z' },
    { appId: 976730, gameName: 'Halo: The Master Chief Collection', title: '士官长', unlockedAt: '2022-05-05T19:30:00Z' },
    { appId: 1668510, gameName: 'The Legend of Heroes: Trails into Reverie', title: '梦魇', unlockedAt: '2023-03-14T16:10:00Z' },
    { appId: 1113000, gameName: 'Persona 4 Golden', title: '黄金结局', unlockedAt: '2024-02-11T13:30:00Z' },
    { appId: 2358720, gameName: '黑神话：悟空', title: '天命所归', unlockedAt: '2025-09-02T17:45:00Z' },
  ],
  badges: [],
};

export const MOCK_PLAYERS = {
  flagship: FLAGSHIP_PLAYER,
  sparse: SPARSE_PLAYER,
  private: PRIVATE_PLAYER,
  mixed: MIXED_PLAYER,
};

export const DEFAULT_PLAYER_ID = 'flagship';
