/**
 * 首页 M7 演示数据 —— 示例数据，不得进入档案页。
 *
 * 这 17 款游戏、2486 小时总量和「买了没打开过」数字只服务于首页第一屏的
 * 封面墙、会走的展框和第二屏示例卡。它们是写死的演示样本，不是任何玩家
 * 的真实记录：不得接入 /player 或 /zh/player 的数据源，不得与 mock/live
 * 玩家数据混用，也不得出现在分享卡里。页面上凡引用这里数字的位置都必须
 * 带「示例」小标签（第二屏卡片右上角、顶栏示例数据胶囊）。
 *
 * 封面走 Steam CDN capsule_616x353.jpg；2622380（黑夜君临）没有 capsule，
 * 只有 header.jpg，因此单独标记 artType。
 */
export interface HomeDemoGame {
  appId: number;
  nameZh: string;
  nameEn: string;
  /** 示例累计时长（小时）。 */
  hours: number;
  achievements: number;
  achievementsTotal: number;
  from: string;
  to: string;
  artType: 'capsule_616x353' | 'header';
}

export const HOME_DEMO_GAMES: HomeDemoGame[] = [
  { appId: 292030, nameZh: '巫师 3', nameEn: 'The Witcher 3', hours: 174, achievements: 78, achievementsTotal: 78, from: '2016.05', to: '2016.09', artType: 'capsule_616x353' },
  { appId: 413150, nameZh: '星露谷物语', nameEn: 'Stardew Valley', hours: 196, achievements: 41, achievementsTotal: 40, from: '2016.10', to: '2021.03', artType: 'capsule_616x353' },
  { appId: 367520, nameZh: '空洞骑士', nameEn: 'Hollow Knight', hours: 71, achievements: 63, achievementsTotal: 63, from: '2018.02', to: '2018.06', artType: 'capsule_616x353' },
  { appId: 105600, nameZh: '泰拉瑞亚', nameEn: 'Terraria', hours: 96, achievements: 88, achievementsTotal: 115, from: '2018.07', to: '2020.02', artType: 'capsule_616x353' },
  { appId: 646570, nameZh: '杀戮尖塔', nameEn: 'Slay the Spire', hours: 128, achievements: 32, achievementsTotal: 48, from: '2019.01', to: '2022.04', artType: 'capsule_616x353' },
  { appId: 814380, nameZh: '只狼', nameEn: 'Sekiro', hours: 88, achievements: 34, achievementsTotal: 34, from: '2019.03', to: '2019.06', artType: 'capsule_616x353' },
  { appId: 501300, nameZh: '艾迪芬奇的记忆', nameEn: 'What Remains of Edith Finch', hours: 6, achievements: 0, achievementsTotal: 10, from: '2019.09', to: '2019.10', artType: 'capsule_616x353' },
  { appId: 632470, nameZh: '极乐迪斯科', nameEn: 'Disco Elysium', hours: 62, achievements: 12, achievementsTotal: 12, from: '2020.04', to: '2020.06', artType: 'capsule_616x353' },
  { appId: 1091500, nameZh: '赛博朋克 2077', nameEn: 'Cyberpunk 2077', hours: 133, achievements: 44, achievementsTotal: 45, from: '2020.12', to: '2021.02', artType: 'capsule_616x353' },
  { appId: 1145360, nameZh: '黑帝斯', nameEn: 'Hades', hours: 58, achievements: 32, achievementsTotal: 49, from: '2021.03', to: '2021.07', artType: 'capsule_616x353' },
  { appId: 588650, nameZh: '死亡细胞', nameEn: 'Dead Cells', hours: 61, achievements: 28, achievementsTotal: 60, from: '2021.02', to: '2022.01', artType: 'capsule_616x353' },
  { appId: 1426210, nameZh: '双人成行', nameEn: 'It Takes Two', hours: 22, achievements: 9, achievementsTotal: 20, from: '2021.11', to: '2021.12', artType: 'capsule_616x353' },
  { appId: 1245620, nameZh: '艾尔登法环', nameEn: 'Elden Ring', hours: 612, achievements: 42, achievementsTotal: 42, from: '2022.02', to: '2023.01', artType: 'capsule_616x353' },
  { appId: 1086940, nameZh: '博德之门 3', nameEn: "Baldur's Gate 3", hours: 241, achievements: 41, achievementsTotal: 54, from: '2023.08', to: '2024.02', artType: 'capsule_616x353' },
  { appId: 2358720, nameZh: '黑神话：悟空', nameEn: 'Black Myth: Wukong', hours: 388, achievements: 61, achievementsTotal: 81, from: '2024.08', to: '2024.12', artType: 'capsule_616x353' },
  { appId: 1030300, nameZh: '丝之歌', nameEn: 'Silksong', hours: 34, achievements: 18, achievementsTotal: 32, from: '2025.09', to: '2025.11', artType: 'capsule_616x353' },
  { appId: 2622380, nameZh: '黑夜君临', nameEn: 'Nightreign', hours: 22, achievements: 11, achievementsTotal: 30, from: '2026.03', to: '2026.06', artType: 'header' },
];

/** 演示玩家十年总时长（小时）。17 款展示游戏合计 2392h，其余为样本库未上墙部分。 */
export const HOME_DEMO_TOTAL_HOURS = 2486;

/** 演示样本库规模（副文案「十年 128 款」）。 */
export const HOME_DEMO_LIBRARY_GAMES = 128;

/** 演示数字：买了没打开过的款数（第二屏 NEVER PLAYED 卡）。 */
export const HOME_DEMO_NEVER_PLAYED = 37;

/** 展框静止时的默认游戏：艾尔登法环（612h，墙上最投入的一款）。 */
export const HOME_DEMO_DEFAULT_INDEX = 12;

/** 封面墙空槽位置（唯一视觉缺口）：第 7 排第 5 列，0 起下标（原第 6 列会被默认态展框盖住，实测后左移一列）。 */
export const HOME_EMPTY_SLOT = { row: 6, col: 4 } as const;

/**
 * 全站聚合下限（红线集中处）：真实玩家样本未达到该下限时，第二屏只渲染
 * 「样本未达下限，暂不展示」缺省态，绝不显示任何聚合数字；达到下限后才
 * 允许渲染带样本量的真聚合。本阶段纯前端、没有真实聚合数据源，所以
 * HOME_AGGREGATE_PLAYERS 恒为 0，缺省态就是实际渲染态。数值定为 100 名
 * 真实玩家——改这里一处即可，组件的达标分支已写好等真实数据接入。
 */
export const HOME_AGGREGATE_MIN_PLAYERS = 100;
export const HOME_AGGREGATE_PLAYERS = 0;

export function homeDemoCoverUrl(game: HomeDemoGame): string {
  return `https://cdn.cloudflare.steamstatic.com/steam/apps/${game.appId}/${game.artType}.jpg`;
}

export function homeDemoGameName(game: HomeDemoGame, locale: 'en' | 'zh'): string {
  return locale === 'zh' ? game.nameZh : game.nameEn;
}

export function homeDemoPercent(game: HomeDemoGame): number {
  return Math.round((game.hours / HOME_DEMO_TOTAL_HOURS) * 100);
}
