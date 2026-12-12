/**
 * DEMO-ONLY regional gaming heat for the portal globe module.
 *
 * There is no real global player data behind this: every figure here is
 * invented for the interactive demo and must stay labelled as demo wherever
 * it renders. This module is imported by the portal (HomeView) only — never
 * by the player profile pages, and never mixed into a player's real arcs.
 * Region shares sum to 100; each region's game shares sum to 100.
 */

const STEAM_HEADER = (appId) =>
  `https://cdn.cloudflare.steamstatic.com/steam/apps/${appId}/header.jpg`;

const game = (name, share, appId = null) => ({
  name,
  share,
  coverUrl: appId ? STEAM_HEADER(appId) : null,
});

export const DEMO_GLOBAL = {
  demo: true,
  regions: [
    {
      id: 'north-america',
      nameZh: '北美洲',
      nameEn: 'North America',
      share: 34,
      games: [
        game('Apex Legends', 26, 1172470),
        game('PUBG: Battlegrounds', 21, 578080),
        game("Baldur's Gate 3", 19, 1086940),
        game('Call of Duty', 18),
        game('ELDEN RING', 16, 1245620),
      ],
    },
    {
      id: 'europe',
      nameZh: '欧洲',
      nameEn: 'Europe',
      share: 27,
      games: [
        game('Counter-Strike 2', 24, 730),
        game('EA Sports FC', 22),
        game('Helldivers 2', 20, 553850),
        game("Baldur's Gate 3", 18, 1086940),
        game('Hades', 16, 1145360),
      ],
    },
    {
      id: 'asia',
      nameZh: '亚洲',
      nameEn: 'Asia',
      share: 24,
      games: [
        game('Black Myth: Wukong', 27, 2358720),
        game('PUBG: Battlegrounds', 24, 578080),
        game('Counter-Strike 2', 19, 730),
        game('Apex Legends', 16, 1172470),
        game('ELDEN RING', 14, 1245620),
      ],
    },
    {
      id: 'south-america',
      nameZh: '南美洲',
      nameEn: 'South America',
      share: 9,
      games: [
        game('Counter-Strike 2', 33, 730),
        game('PUBG: Battlegrounds', 24, 578080),
        game('Dota 2', 19, 570),
        game('EA Sports FC', 14),
        game('Rocket League', 10, 252950),
      ],
    },
    {
      id: 'oceania',
      nameZh: '大洋洲',
      nameEn: 'Oceania',
      share: 6,
      games: [
        game('Apex Legends', 30, 1172470),
        game('Helldivers 2', 24, 553850),
        game("Baldur's Gate 3", 20, 1086940),
        game('PUBG: Battlegrounds', 15, 578080),
        game('Terraria', 11, 105600),
      ],
    },
  ],
};
