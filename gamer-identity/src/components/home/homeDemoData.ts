import { CITY_SEEDS, deriveCityDemoStats } from './cityDemoData';
import { deriveHomeTimeData } from './timeDemoData';

/**
 * 首页 M7 演示数据 —— 示例数据，不得进入档案页。
 *
 * 只服务于首页第一屏「别人的档案」实拍、时间屏、地球演示面板与示例卡。
 * 不是任何玩家的真实记录：不得接入 /player 或 /zh/player 的数据源，不得与
 * mock/live 玩家数据混用，也不得出现在分享卡里。页面上凡引用这里数字的
 * 位置都必须带「示例」/「演示数据」标注（首屏顶栏常驻标注、第二屏卡片标签）。
 *
 * 封面池共 128 款真实 Steam 游戏，与副文案「十年 128 款」对齐：
 * - 17 款主力游戏（HOME_CORE_GAMES）：示例时长保持原值不变，Top5 与展框
 *   默认游戏（艾尔登法环 612h）都在这 17 款里；
 * - 111 款长尾游戏（HOME_WALL_SUPPLEMENT）：Steam 商店 API 取得中英文名，
 *   封面逐个验证 CDN 200（全部 capsule_616x353，404 时退回 header）；
 *   其中 37 款买了没打开（hours=0，不计入总时长），其余 74 款按长尾给
 *   1–30h 为主、少数 30–62h 的示例时长。
 *
 * 封面走 Steam CDN capsule_616x353.jpg；2622380（黑夜君临）只有 header.jpg。
 */
export interface HomeDemoGame {
  appId: number;
  nameZh: string;
  nameEn: string;
  /** 示例累计时长（小时）；0 表示买了没打开。 */
  hours: number;
  achievements: number;
  achievementsTotal: number;
  from: string;
  to: string;
  artType: 'capsule_616x353' | 'header';
}

/** 17 款主力游戏：时长/成就/时间跨度保持原值不变（Top5 不变）。 */
export const HOME_CORE_GAMES: HomeDemoGame[] = [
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

/** 新增 111 款长尾真实游戏（中英文名来自 Steam 商店 API，封面已验证 200）。 */
export const HOME_WALL_SUPPLEMENT: HomeDemoGame[] = [
  { appId: 1468810, nameZh: "鬼谷八荒", nameEn: "鬼谷八荒 Tale of Immortal", hours: 4, achievements: 1, achievementsTotal: 12, from: '2016.01', to: '2016.01', artType: 'capsule_616x353' },
  { appId: 1366540, nameZh: "戴森球计划", nameEn: "Dyson Sphere Program", hours: 11, achievements: 4, achievementsTotal: 24, from: '2019.06', to: '2019.07', artType: 'capsule_616x353' },
  { appId: 1203220, nameZh: "永劫无间", nameEn: "NARAKA: BLADEPOINT", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 838350, nameZh: "太吾绘卷：天幕心帷", nameEn: "The Scroll of Taiwu : Beyond The Dome", hours: 25, achievements: 14, achievementsTotal: 48, from: '2025.07', to: '2025.08', artType: 'capsule_616x353' },
  { appId: 666140, nameZh: "波西亚时光", nameEn: "My Time at Portia", hours: 2, achievements: 4, achievementsTotal: 60, from: '2018.03', to: '2018.03', artType: 'capsule_616x353' },
  { appId: 1217060, nameZh: "枪火重生", nameEn: "Gunfire Reborn", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1296830, nameZh: "暖雪 Warm Snow", nameEn: "暖雪 Warm Snow", hours: 16, achievements: 3, achievementsTotal: 12, from: '2024.04', to: '2024.04', artType: 'capsule_616x353' },
  { appId: 1084600, nameZh: "沙石镇时光", nameEn: "My Time at Sandrock", hours: 23, achievements: 7, achievementsTotal: 24, from: '2017.09', to: '2017.10', artType: 'capsule_616x353' },
  { appId: 730, nameZh: "Counter-Strike 2", nameEn: "Counter-Strike 2", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 570, nameZh: "Dota 2", nameEn: "Dota 2", hours: 7, achievements: 6, achievementsTotal: 48, from: '2023.01', to: '2023.02', artType: 'capsule_616x353' },
  { appId: 578080, nameZh: "PUBG: BATTLEGROUNDS", nameEn: "PUBG: BATTLEGROUNDS", hours: 62, achievements: 40, achievementsTotal: 60, from: '2016.06', to: '2016.10', artType: 'capsule_616x353' },
  { appId: 1172470, nameZh: "Apex Legends™", nameEn: "Apex Legends™", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 359550, nameZh: "彩虹六号：围攻", nameEn: "Tom Clancy's Rainbow Six Siege", hours: 28, achievements: 4, achievementsTotal: 12, from: '2022.07', to: '2022.07', artType: 'capsule_616x353' },
  { appId: 553850, nameZh: "HELLDIVERS™ 绝地潜兵2", nameEn: "HELLDIVERS™ 2", hours: 5, achievements: 2, achievementsTotal: 24, from: '2025.03', to: '2025.04', artType: 'capsule_616x353' },
  { appId: 271590, nameZh: "Grand Theft Auto V 传承版", nameEn: "Grand Theft Auto V Legacy", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1174180, nameZh: "Red Dead Redemption 2", nameEn: "Red Dead Redemption 2", hours: 19, achievements: 12, achievementsTotal: 48, from: '2021.04', to: '2021.05', artType: 'capsule_616x353' },
  { appId: 440, nameZh: "Team Fortress 2", nameEn: "Team Fortress 2", hours: 26, achievements: 19, achievementsTotal: 60, from: '2024.09', to: '2024.09', artType: 'capsule_616x353' },
  { appId: 252950, nameZh: "Rocket League®", nameEn: "Rocket League®", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 550, nameZh: "Left 4 Dead 2", nameEn: "Left 4 Dead 2", hours: 10, achievements: 2, achievementsTotal: 12, from: '2020.01', to: '2020.01', artType: 'capsule_616x353' },
  { appId: 582010, nameZh: "Monster Hunter: World", nameEn: "Monster Hunter: World", hours: 17, achievements: 5, achievementsTotal: 24, from: '2023.06', to: '2023.07', artType: 'capsule_616x353' },
  { appId: 4000, nameZh: "Garry's Mod", nameEn: "Garry's Mod", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1446780, nameZh: "MONSTER HUNTER RISE", nameEn: "MONSTER HUNTER RISE", hours: 1, achievements: 3, achievementsTotal: 48, from: '2019.07', to: '2019.08', artType: 'capsule_616x353' },
  { appId: 2246340, nameZh: "Monster Hunter Wilds", nameEn: "Monster Hunter Wilds", hours: 55, achievements: 36, achievementsTotal: 60, from: '2022.03', to: '2022.07', artType: 'capsule_616x353' },
  { appId: 1888160, nameZh: "机战佣兵™VI 境界天火™", nameEn: "ARMORED CORE™ VI FIRES OF RUBICON™", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 374320, nameZh: "DARK SOULS™ III", nameEn: "DARK SOULS™ III", hours: 22, achievements: 3, achievementsTotal: 12, from: '2018.04', to: '2018.04', artType: 'capsule_616x353' },
  { appId: 377160, nameZh: "Fallout 4", nameEn: "Fallout 4", hours: 29, achievements: 8, achievementsTotal: 24, from: '2021.09', to: '2021.10', artType: 'capsule_616x353' },
  { appId: 22380, nameZh: "Fallout: New Vegas", nameEn: "Fallout: New Vegas", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 489830, nameZh: "The Elder Scrolls V: Skyrim Special Edition", nameEn: "The Elder Scrolls V: Skyrim Special Edition", hours: 13, achievements: 9, achievementsTotal: 48, from: '2017.01', to: '2017.02', artType: 'capsule_616x353' },
  { appId: 203160, nameZh: "Tomb Raider Game of the Year", nameEn: "Tomb Raider Game of the Year", hours: 20, achievements: 15, achievementsTotal: 60, from: '2020.06', to: '2020.06', artType: 'capsule_616x353' },
  { appId: 49520, nameZh: "Borderlands 2", nameEn: "Borderlands 2", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 391220, nameZh: "Rise of the Tomb Raider™", nameEn: "Rise of the Tomb Raider™", hours: 4, achievements: 1, achievementsTotal: 12, from: '2016.07', to: '2016.07', artType: 'capsule_616x353' },
  { appId: 207610, nameZh: "The Walking Dead", nameEn: "The Walking Dead", hours: 11, achievements: 4, achievementsTotal: 24, from: '2019.03', to: '2019.04', artType: 'capsule_616x353' },
  { appId: 427520, nameZh: "Factorio", nameEn: "Factorio", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 526870, nameZh: "幸福工厂", nameEn: "Satisfactory", hours: 25, achievements: 14, achievementsTotal: 48, from: '2025.04', to: '2025.05', artType: 'capsule_616x353' },
  { appId: 281990, nameZh: "Stellaris", nameEn: "Stellaris", hours: 49, achievements: 32, achievementsTotal: 60, from: '2018.09', to: '2019.01', artType: 'capsule_616x353' },
  { appId: 319630, nameZh: "Life is Strange - Episode 1", nameEn: "Life is Strange - Episode 1", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 289070, nameZh: "Sid Meier’s Civilization® VI", nameEn: "Sid Meier’s Civilization® VI", hours: 16, achievements: 3, achievementsTotal: 12, from: '2024.01', to: '2024.01', artType: 'capsule_616x353' },
  { appId: 236850, nameZh: "Europa Universalis IV", nameEn: "Europa Universalis IV", hours: 23, achievements: 7, achievementsTotal: 24, from: '2017.06', to: '2017.07', artType: 'capsule_616x353' },
  { appId: 255710, nameZh: "Cities: Skylines", nameEn: "Cities: Skylines", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 949230, nameZh: "《都市：天际线2》", nameEn: "Cities: Skylines II", hours: 7, achievements: 6, achievementsTotal: 48, from: '2023.07', to: '2023.08', artType: 'capsule_616x353' },
  { appId: 394360, nameZh: "Hearts of Iron IV", nameEn: "Hearts of Iron IV", hours: 14, achievements: 11, achievementsTotal: 60, from: '2016.03', to: '2016.03', artType: 'capsule_616x353' },
  { appId: 457140, nameZh: "缺氧", nameEn: "Oxygen Not Included", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 323190, nameZh: "冰汽时代", nameEn: "Frostpunk", hours: 28, achievements: 4, achievementsTotal: 12, from: '2022.04', to: '2022.04', artType: 'capsule_616x353' },
  { appId: 813780, nameZh: "Age of Empires II: Definitive Edition", nameEn: "Age of Empires II: Definitive Edition", hours: 5, achievements: 2, achievementsTotal: 24, from: '2025.09', to: '2025.10', artType: 'capsule_616x353' },
  { appId: 294100, nameZh: "边缘世界 RimWorld", nameEn: "RimWorld", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1466860, nameZh: "Age of Empires IV: Anniversary Edition", nameEn: "Age of Empires IV: Anniversary Edition", hours: 19, achievements: 12, achievementsTotal: 48, from: '2021.01', to: '2021.02', artType: 'capsule_616x353' },
  { appId: 220200, nameZh: "Kerbal Space Program", nameEn: "Kerbal Space Program", hours: 45, achievements: 30, achievementsTotal: 60, from: '2024.06', to: '2024.10', artType: 'capsule_616x353' },
  { appId: 703080, nameZh: "动物园之星", nameEn: "Planet Zoo", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 244850, nameZh: "Space Engineers", nameEn: "Space Engineers", hours: 10, achievements: 2, achievementsTotal: 12, from: '2020.07', to: '2020.07', artType: 'capsule_616x353' },
  { appId: 493340, nameZh: "过山车之星", nameEn: "Planet Coaster", hours: 17, achievements: 5, achievementsTotal: 24, from: '2023.03', to: '2023.04', artType: 'capsule_616x353' },
  { appId: 1336490, nameZh: "风暴之城 Against the Storm", nameEn: "Against the Storm", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 264710, nameZh: "Subnautica - 深海迷航", nameEn: "Subnautica", hours: 1, achievements: 3, achievementsTotal: 48, from: '2019.04', to: '2019.05', artType: 'capsule_616x353' },
  { appId: 275850, nameZh: "No Man's Sky 无人深空", nameEn: "No Man's Sky", hours: 8, achievements: 8, achievementsTotal: 60, from: '2022.09', to: '2022.09', artType: 'capsule_616x353' },
  { appId: 242760, nameZh: "The Forest", nameEn: "The Forest", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1326470, nameZh: "Sons Of The Forest", nameEn: "Sons Of The Forest", hours: 22, achievements: 3, achievementsTotal: 12, from: '2018.01', to: '2018.01', artType: 'capsule_616x353' },
  { appId: 848450, nameZh: "深海迷航：冰点之下", nameEn: "Subnautica: Below Zero", hours: 29, achievements: 8, achievementsTotal: 24, from: '2021.06', to: '2021.07', artType: 'capsule_616x353' },
  { appId: 251570, nameZh: "7 Days to Die", nameEn: "7 Days to Die", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 346110, nameZh: "ARK: Survival Evolved", nameEn: "ARK: Survival Evolved", hours: 13, achievements: 9, achievementsTotal: 48, from: '2017.07', to: '2017.08', artType: 'capsule_616x353' },
  { appId: 1203620, nameZh: "雾锁王国 (Enshrouded)", nameEn: "Enshrouded", hours: 42, achievements: 28, achievementsTotal: 60, from: '2020.03', to: '2020.07', artType: 'capsule_616x353' },
  { appId: 892970, nameZh: "Valheim: 英灵神殿", nameEn: "Valheim", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 728880, nameZh: "Overcooked! 2", nameEn: "Overcooked! 2", hours: 4, achievements: 1, achievementsTotal: 12, from: '2016.04', to: '2016.04', artType: 'capsule_616x353' },
  { appId: 477160, nameZh: "人类一败涂地 / Human Fall Flat", nameEn: "Human Fall Flat", hours: 11, achievements: 4, achievementsTotal: 24, from: '2019.09', to: '2019.10', artType: 'capsule_616x353' },
  { appId: 1604030, nameZh: "夜族崛起", nameEn: "V Rising", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 548430, nameZh: "深岩银河", nameEn: "Deep Rock Galactic", hours: 25, achievements: 14, achievementsTotal: 48, from: '2025.01', to: '2025.02', artType: 'capsule_616x353' },
  { appId: 322330, nameZh: "饥荒联机版", nameEn: "Don't Starve Together", hours: 2, achievements: 4, achievementsTotal: 60, from: '2018.06', to: '2018.06', artType: 'capsule_616x353' },
  { appId: 391540, nameZh: "Undertale", nameEn: "Undertale", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 460950, nameZh: "武士 零", nameEn: "Katana ZERO", hours: 16, achievements: 3, achievementsTotal: 12, from: '2024.07', to: '2024.07', artType: 'capsule_616x353' },
  { appId: 387290, nameZh: "Ori and the Blind Forest: Definitive Edition", nameEn: "Ori and the Blind Forest: Definitive Edition", hours: 23, achievements: 7, achievementsTotal: 24, from: '2017.03', to: '2017.04', artType: 'capsule_616x353' },
  { appId: 1057090, nameZh: "Ori and the Will of the Wisps", nameEn: "Ori and the Will of the Wisps", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 311690, nameZh: "挺进地牢", nameEn: "Enter the Gungeon", hours: 7, achievements: 6, achievementsTotal: 48, from: '2023.04', to: '2023.05', artType: 'capsule_616x353' },
  { appId: 268910, nameZh: "Cuphead", nameEn: "Cuphead", hours: 38, achievements: 26, achievementsTotal: 60, from: '2016.09', to: '2017.01', artType: 'capsule_616x353' },
  { appId: 1313140, nameZh: "咩咩启示录", nameEn: "Cult of the Lamb", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1868140, nameZh: "潜水员戴夫 DAVE THE DIVER", nameEn: "DAVE THE DIVER", hours: 28, achievements: 4, achievementsTotal: 12, from: '2022.01', to: '2022.01', artType: 'capsule_616x353' },
  { appId: 753640, nameZh: "Outer Wilds", nameEn: "Outer Wilds", hours: 5, achievements: 2, achievementsTotal: 24, from: '2025.06', to: '2025.07', artType: 'capsule_616x353' },
  { appId: 972660, nameZh: "《Spiritfarer®》Farewell版", nameEn: "Spiritfarer®: Farewell Edition", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1150690, nameZh: "OMORI", nameEn: "OMORI", hours: 19, achievements: 12, achievementsTotal: 48, from: '2021.07', to: '2021.08', artType: 'capsule_616x353' },
  { appId: 736260, nameZh: "Baba Is You", nameEn: "Baba Is You", hours: 26, achievements: 19, achievementsTotal: 60, from: '2024.03', to: '2024.03', artType: 'capsule_616x353' },
  { appId: 306130, nameZh: "《上古卷轴OL》", nameEn: "The Elder Scrolls® Online", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1147560, nameZh: "小骨：英雄杀手(Skul: The Hero Slayer)", nameEn: "Skul: The Hero Slayer", hours: 10, achievements: 2, achievementsTotal: 12, from: '2020.04', to: '2020.04', artType: 'capsule_616x353' },
  { appId: 1222670, nameZh: "The Sims™ 4", nameEn: "The Sims™ 4", hours: 17, achievements: 5, achievementsTotal: 24, from: '2023.09', to: '2023.10', artType: 'capsule_616x353' },
  { appId: 1063730, nameZh: "New World: Aeternum", nameEn: "New World: Aeternum", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1551360, nameZh: "极限竞速：地平线 5", nameEn: "Forza Horizon 5", hours: 1, achievements: 3, achievementsTotal: 48, from: '2019.01', to: '2019.02', artType: 'capsule_616x353' },
  { appId: 945360, nameZh: "Among Us", nameEn: "Among Us", hours: 36, achievements: 25, achievementsTotal: 60, from: '2022.06', to: '2022.10', artType: 'capsule_616x353' },
  { appId: 244210, nameZh: "神力科莎 Assetto Corsa", nameEn: "Assetto Corsa", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 2073850, nameZh: "THE FINALS", nameEn: "THE FINALS", hours: 22, achievements: 3, achievementsTotal: 12, from: '2018.07', to: '2018.07', artType: 'capsule_616x353' },
  { appId: 739630, nameZh: "Phasmophobia 恐鬼症", nameEn: "Phasmophobia", hours: 29, achievements: 8, achievementsTotal: 24, from: '2021.03', to: '2021.04', artType: 'capsule_616x353' },
  { appId: 1966720, nameZh: "Lethal Company", nameEn: "Lethal Company", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 108600, nameZh: "Project Zomboid", nameEn: "Project Zomboid", hours: 13, achievements: 9, achievementsTotal: 48, from: '2017.04', to: '2017.05', artType: 'capsule_616x353' },
  { appId: 107410, nameZh: "武装突袭3", nameEn: "Arma 3", hours: 20, achievements: 15, achievementsTotal: 60, from: '2020.09', to: '2020.09', artType: 'capsule_616x353' },
  { appId: 393380, nameZh: "Squad", nameEn: "Squad", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 686810, nameZh: "人间地狱", nameEn: "Hell Let Loose", hours: 4, achievements: 1, achievementsTotal: 12, from: '2016.01', to: '2016.01', artType: 'capsule_616x353' },
  { appId: 219740, nameZh: "饥荒", nameEn: "Don't Starve", hours: 11, achievements: 4, achievementsTotal: 24, from: '2019.06', to: '2019.07', artType: 'capsule_616x353' },
  { appId: 594650, nameZh: "猎杀：对决 1896", nameEn: "Hunt: Showdown 1896", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 304930, nameZh: "Unturned", nameEn: "Unturned", hours: 25, achievements: 14, achievementsTotal: 48, from: '2025.07', to: '2025.08', artType: 'capsule_616x353' },
  { appId: 1237970, nameZh: "Titanfall® 2", nameEn: "Titanfall® 2", hours: 34, achievements: 23, achievementsTotal: 60, from: '2018.03', to: '2018.07', artType: 'capsule_616x353' },
  { appId: 1593500, nameZh: "God of War", nameEn: "God of War", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1238810, nameZh: "战地风云 5", nameEn: "Battlefield™ V", hours: 16, achievements: 3, achievementsTotal: 12, from: '2024.04', to: '2024.04', artType: 'capsule_616x353' },
  { appId: 440900, nameZh: "Conan Exiles Enhanced", nameEn: "Conan Exiles Enhanced", hours: 23, achievements: 7, achievementsTotal: 24, from: '2017.09', to: '2017.10', artType: 'capsule_616x353' },
  { appId: 238960, nameZh: "Path of Exile", nameEn: "Path of Exile", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 214950, nameZh: "全面战争：罗马2 - 帝皇版", nameEn: "Total War: ROME II - Emperor Edition", hours: 7, achievements: 6, achievementsTotal: 48, from: '2023.01', to: '2023.02', artType: 'capsule_616x353' },
  { appId: 201810, nameZh: "Wolfenstein: The New Order", nameEn: "Wolfenstein: The New Order", hours: 14, achievements: 11, achievementsTotal: 60, from: '2016.06', to: '2016.06', artType: 'capsule_616x353' },
  { appId: 400, nameZh: "Portal", nameEn: "Portal", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 620, nameZh: "Portal 2", nameEn: "Portal 2", hours: 28, achievements: 4, achievementsTotal: 12, from: '2022.07', to: '2022.07', artType: 'capsule_616x353' },
  { appId: 1817070, nameZh: "Marvel’s Spider-Man Remastered", nameEn: "Marvel’s Spider-Man Remastered", hours: 5, achievements: 2, achievementsTotal: 24, from: '2025.03', to: '2025.04', artType: 'capsule_616x353' },
  { appId: 2050650, nameZh: "Resident Evil 4", nameEn: "Resident Evil 4", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 883710, nameZh: "Resident Evil 2", nameEn: "Resident Evil 2", hours: 19, achievements: 12, achievementsTotal: 48, from: '2021.04', to: '2021.05', artType: 'capsule_616x353' },
  { appId: 990080, nameZh: "霍格沃茨之遗", nameEn: "Hogwarts Legacy", hours: 31, achievements: 22, achievementsTotal: 60, from: '2024.09', to: '2025.01', artType: 'capsule_616x353' },
  { appId: 1172620, nameZh: "Sea of Thieves: 2026 Edition", nameEn: "Sea of Thieves: 2026 Edition", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
  { appId: 1144200, nameZh: "Ready or Not", nameEn: "Ready or Not", hours: 10, achievements: 2, achievementsTotal: 12, from: '2020.01', to: '2020.01', artType: 'capsule_616x353' },
  { appId: 311210, nameZh: "Call of Duty®: Black Ops III", nameEn: "Call of Duty®: Black Ops III", hours: 17, achievements: 5, achievementsTotal: 24, from: '2023.06', to: '2023.07', artType: 'capsule_616x353' },
  { appId: 250900, nameZh: "The Binding of Isaac: Rebirth", nameEn: "The Binding of Isaac: Rebirth", hours: 0, achievements: 0, achievementsTotal: 0, from: '', to: '', artType: 'capsule_616x353' },
];

/** 完整封面墙池：17 款主力 + 111 款长尾 = 128 款真实游戏。 */
export const HOME_WALL_GAMES: HomeDemoGame[] = [...HOME_CORE_GAMES, ...HOME_WALL_SUPPLEMENT];

/** 仅 17 款主力样本别名（保留给旧引用；地球数据改用下方 12 城维度）。 */
export const HOME_DEMO_GAMES: HomeDemoGame[] = HOME_CORE_GAMES;

/** 演示玩家十年总时长（小时）：由 128 款池内所有有时长的游戏自动求和；37 款未打开的不计入。 */
export const HOME_DEMO_TOTAL_HOURS = HOME_WALL_GAMES.reduce((sum, game) => sum + game.hours, 0);

/** 演示样本库规模（副文案「十年 128 款」）。 */
export const HOME_DEMO_LIBRARY_GAMES = HOME_WALL_GAMES.length;

/** 演示数字：买了没打开过的款数（第二屏 NEVER PLAYED 卡），由池内 0 小时游戏自动统计。 */
export const HOME_DEMO_NEVER_PLAYED = HOME_WALL_GAMES.filter((game) => game.hours === 0).length;

/** 展框静止时的默认游戏：艾尔登法环（612h，墙上最投入的一款，index=12）。 */
export const HOME_DEMO_DEFAULT_INDEX = HOME_WALL_GAMES.findIndex((game) => game.appId === 1245620);

/**
 * 128 池内时长 Top5（艾尔登法环 612 / 黑神话：悟空 388 / 博德之门 3 241 /
 * 星露谷 196 / 巫师 3 174）；首页“封神单品”与分享卡 Top3 直接取这里。
 */
export const HOME_DEMO_TOP_GAMES: HomeDemoGame[] = [...HOME_WALL_GAMES]
  .sort((a, b) => b.hours - a.hours || a.appId - b.appId)
  .slice(0, 5);

/** 演示成就总数：仅从 17 款主力游戏已有的 achievements 字段累加派生，不写死 312。 */
export const HOME_DEMO_ACHIEVEMENTS = HOME_CORE_GAMES.reduce((sum, game) => sum + game.achievements, 0);

/** 17 款主力的成就总数（分母）：用于分享卡完成度环，仍由池派生。 */
export const HOME_DEMO_ACHIEVEMENTS_TOTAL = HOME_CORE_GAMES.reduce(
  (sum, game) => sum + game.achievementsTotal,
  0,
);

/**
 * 首页底部跨度日期：取自 128 池内游戏 from/to 的最早/最晚月份（不手写日期）。
 * 37 款未打开的游戏没有日期；91 款有日期的正好是全部玩过的游戏。
 */
const HOME_DEMO_DATED_GAMES = HOME_WALL_GAMES.filter((game) => game.from && game.to);
export const HOME_DEMO_DATE_RANGE = {
  start: [...HOME_DEMO_DATED_GAMES].map((game) => game.from).sort()[0] ?? '',
  end: [...HOME_DEMO_DATED_GAMES].map((game) => game.to).sort().at(-1) ?? '',
  datedGames: HOME_DEMO_DATED_GAMES.length,
  totalGames: HOME_WALL_GAMES.length,
} as const;

/**
 * 时间屏演示数据：月表、全部 / 年 / 季 / 月四档柱状桶与三个故事数字全部由
 * 128 款池中有日期的游戏确定性派生（规则见 timeDemoData.js），不手写年份、
 * 月数或小时数；仅首页引用，不得进入档案页。
 */
export const HOME_DEMO_TIME = deriveHomeTimeData(HOME_WALL_GAMES);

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

/**
 * 地球演示城市维度（示例数据，仅首页第二屏地球与面板引用，不得进入档案页）。
 * 12 座城市采用真实经纬度（见 cityDemoData.js 的 CITY_SEEDS）；城市占比合计
 * 恒等于 100%，示例玩家数与城市 Top3 游戏全部由 128 款池派生：
 * - 权重 = 城市从池内时长 Top8 取到的 3 款游戏的小时和，最大余数法归一化；
 * - 示例玩家总数 = 池规模 128 × 12 = 1536，城市玩家数 = 总玩家数 × 占比；
 * - Top3 游戏 = 池内时长 Top8 中的 3 款（按小时降序），与墙上时长排名不矛盾。
 */
export interface HomeCityGame {
  appId: number;
  nameZh: string;
  nameEn: string;
  share: number;
}

export interface HomeDemoCity {
  id: string;
  nameZh: string;
  nameEn: string;
  lat: number;
  lon: number;
  share: number;
  players: number;
  qualified: boolean;
  games: HomeCityGame[];
}

/** 城市级样本展示门槛（占位值，后续接真实统计可直接复用）：未达标的城市不上球、不显示 0。 */
export const HOME_CITY_MIN_PLAYERS = 30;

/** 示例玩家总数：由 128 款池规模派生（128 × 12 = 1536）。 */
export const HOME_CITY_TOTAL_PLAYERS = HOME_WALL_GAMES.length * 12;

export const HOME_CITY_SEEDS = CITY_SEEDS;

export const HOME_CITY_STATS: HomeDemoCity[] = deriveCityDemoStats(
  HOME_WALL_GAMES,
  HOME_CITY_TOTAL_PLAYERS,
  HOME_CITY_MIN_PLAYERS,
) as HomeDemoCity[];

/** 城市门槛过滤（可复用）：只有达到 HOME_CITY_MIN_PLAYERS 的城市才会被渲染/展示。 */
export { filterQualifiedCities } from './cityDemoData';
