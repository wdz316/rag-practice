/**
 * Cyber Neon — 中文文案包。
 *
 * 这里是唯一放中文的地方：组件不写死任何一句话。英文 copy 是 key 的基准，
 * 这个文件必须拥有完全相同的 key 集合（verify/run.cjs 会逐个比对）。
 *
 * 翻译原则：
 * - 不删信息，不加褒贬。数据不足、私密库、模拟数据、无成就等状态逐句保留。
 * - 用玩家会说的话，不用产品报告腔，也不把游戏时长写成能力或性格判断。
 * - 数字、日期、单位不在这里拼，交给 format.js；模板只放 {占位符}。
 */

import { cyberNeon } from '../theme.js';

/** CJK 字体回退：拉丁字面仍用主题字体，汉字落到系统里最正常的无衬线字体。 */
const CJK = "'Noto Sans SC', 'Microsoft YaHei', 'PingFang SC', 'Hiragino Sans GB', sans-serif";

export const zh = {
  name: '极光',
  tokens: {
    ...cyberNeon.tokens,
    '--font-display': cyberNeon.tokens['--font-display'].replace(/,\s*sans-serif$/, `, ${CJK}`),
    '--font-body': cyberNeon.tokens['--font-body'].replace(/,\s*sans-serif$/, `, ${CJK}`),
  },
  arcs: {
    ARENAS: {
      name: '竞技战场',
      description: '时间主要落在比赛型、对抗性强的游戏里。',
    },
    SYSTEMS: {
      name: '系统与统御',
      description: '长期停留在需要规划、经营和掌控规则的游戏中。',
    },
    WORLDS: {
      name: '世界漫游',
      description: '时长花在可以漫游、可以探索的大世界上。',
    },
    STORIES: {
      name: '故事与角色',
      description: '跟着剧情和角色，从开头走到结尾。',
    },
    COOP: {
      name: '协作与同场',
      description: '投入在合作或同场游玩的游戏里。这里描述的是游戏类型，不是社交能力。',
    },
  },
  titles: {
    TACTICAL_COMMANDER: {
      name: '战术统御者',
      tagline: '在竞技对抗和复杂系统之间来回切换，两边都不肯放手。',
    },
    EXPEDITION_VANGUARD: {
      name: '远征先锋',
      tagline: '一边打对抗，一边往没去过的地方走。',
    },
    FRONTLINE_CHRONICLER: {
      name: '前线记述者',
      tagline: '在对抗里推进，也把故事一路看到结尾。',
    },
    SQUAD_ANCHOR: {
      name: '同袍支点',
      tagline: '对抗和同场游玩都占了实打实的时长。',
    },
    STELLAR_TACTICIAN: {
      name: '星海战术家',
      tagline: '时间交给需要规划的系统，也交给可以漫游的世界。',
    },
    NARRATIVE_ARCHITECT: {
      name: '叙事构筑者',
      tagline: '你希望同一款游戏里，规则跑得通，故事也立得住。',
    },
    OPERATIONS_LEAD: {
      name: '协作统筹',
      tagline: '复杂系统和多人同场都常出现在你的时长里。',
    },
    WORLDBOUND_STORYTELLER: {
      name: '世界叙事者',
      tagline: '在一个世界里走得很深，也把故事留到最后。',
    },
    TRAIL_COMPANION: {
      name: '同行旅人',
      tagline: '探索和同场游玩分量相当，路很少是一个人的。',
    },
    STORY_CIRCLE: {
      name: '故事同行',
      tagline: '故事和多人同场撑起了大部分时长。',
    },
    ARENA_REGULAR: {
      name: '竞技常客',
      tagline: '你的时间主要留在比赛型、对抗性的游戏里。',
    },
    SYSTEMS_TINKERER: {
      name: '秩序调校者',
      tagline: '你把规则拆开、理顺，再让它跑起来。',
    },
    WORLD_WALKER: {
      name: '世界漫步者',
      tagline: '你把时间花在可以漫游的世界里。',
    },
    STORY_CHASER: {
      name: '追故事的人',
      tagline: '你追着剧情和角色走，一部接一部。',
    },
    SHARED_WORLD_REGULAR: {
      name: '同场玩家',
      tagline: '你的时间大多在合作或同场游玩的游戏里。',
    },
    CROSS_GENRE: {
      name: '跨界玩家',
      tagline: '几条轨迹的占比咬得很紧，没有哪一个世界压倒其他。',
    },
    INSUFFICIENT: {
      name: '数据不足',
      tagline: '公开记录还撑不起一个身份称号。没有为了凑称号而补数据。',
    },
  },
  copy: {
    brand: 'GAMER IDENTITY',
    brandSub: '玩家海报 / 01',
    homeLabel: '首页',
    languageLabel: '语言',
    langEnglish: 'EN',
    langChinese: '中文',
    mockBadge: '模拟数据',
    mockNote: '原型数据集。这个页面上的任何数字都不来自真实 Steam 账号。',
    liveBadge: '真实 Steam 数据',
    liveNote: '从公开 Steam 游戏资料导入。轨迹在本地按标签与记录时长计算，不向任何服务器发送数据。',
    importedOn: '导入于 {date}',
    posterKicker: '玩家身份海报',
    posterNoTitle: '数据不足',
    posterNoArcLine: '已分析 {hours} 小时，还不足以归入一条游戏轨迹。缺口没有猜测填充。',
    privateLibrary: '游戏库为私密，只能展示汇总记录。',
    posterEmptyVisual: '没有可展示的公开封面。',
    posterEvidenceHours: '已分析 {hours} 小时',
    posterGames: '{n} 款游戏',
    posterCompletion: '成就 {percent}%',
    posterCompletionUnavailable: '无成就数据',
    posterAchievements: '{n} 项成就',
    posterPerfect: '{n} 款全成就',
    posterPerfectOne: '1 款全成就',
    shareCta: '分享我的游戏身份',
    shareBarCta: '分享身份',
    shareHint: '链接、系统分享或下载分享卡',
    collageAlt: '{n} 款代表作的封面',
    avatarAlt: '{name} 的头像',
    avatarMissingAlt: '{name} 的头像不可用，显示姓名缩写',
    coverAlt: '{name} 的封面',
    levelLabel: '等级',
    arcsKicker: '游戏轨迹',
    arcsTitle: '我的游戏轨迹',
    arcsIntro: '按已分析时长排序。每条轨迹都能回到具体游戏、Steam 标签和记录时长，不是人格分数。',
    arcHours: '{hours} 小时',
    arcShare: '占已分析时长 {share}%',
    arcTopGames: '代表游戏',
    arcGamesCount: '{n} 款游戏',
    arcNoGames: '没有公开的代表游戏。',
    gamesKicker: '代表作',
    gamesTitle: '这些游戏构成了我',
    gamesIntro: '记录时长最长的几款游戏。每张卡都写明它的标签主要计入哪条轨迹。',
    collectionKicker: '常驻阵容',
    collectionTitle: '你的常驻游戏',
    gameArcLine: '这款游戏 {share}% 的时长计入{arc}。',
    gameSplitLine: '当两类标签强度相同时，时长对半分给两条轨迹。',
    noArcLabel: '未归入展示中的轨迹',
    recentKicker: '最近的世界',
    recentTitle: '最近进入的世界',
    recentEmpty: '这个库没有公开的最近游玩日期。',
    recentLastPlayed: '最近游玩 {date}',
    recentHoursTotal: '共 {time}',
    recentTwoWeeks: ' · 近两周 {time}',
    vaultKicker: '成就陈列柜',
    vaultTitle: '打出来的战绩',
    vaultLede: '数字覆盖 {games} 款有公开成就总数的游戏。解锁名称照 Steam 原文记录，不改写、不补写。',
    vaultUnlocked: '项成就已解锁',
    vaultOfTotal: '共 {total} 项',
    vaultPercent: '完成度',
    vaultGames: '款游戏有记录',
    vaultPerfect: '款全成就',
    vaultPerfectBadge: '全成就',
    vaultPerfectLine: '{count} / {count} 项全解锁',
    vaultLatest: '最近解锁',
    vaultNamesNote:
      '成就名称与图标来自公开 Steam 个人资料。Steam 的 XML 接口只提供英文名称，所以这里保留原文，不擅自翻译。',
    vaultNamesMissing: 'Steam 只公开了这款游戏库的成就总数，没有提供解锁名称。上方数字照实展示，不虚构成就名。',
    archiveKicker: '深入档案',
    archiveTitle: '深入档案',
    archiveIntro: '完整记录、轨迹构成、成就与已知缺口。想核对算法时再展开。',
    compositionTitle: '时间去了哪里',
    compositionNote:
      '每小时只计入一条轨迹；标签强度完全相同时对半分。无法归类的时长单独列出，不摊到轨迹里。',
    classifiedLine: '可归类 {share}%（{hours} 小时）',
    unclassifiedLine: '未归类 {hours} 小时（{share}%）',
    recordsTitle: '记录',
    statHoursLabel: '已分析小时',
    statGamesLabel: '款已分析游戏',
    statAchievementsLabel: '项成就',
    statPerfectLabel: '款全成就',
    recordHours: '总游玩时长',
    recordGamesAnalysed: '已分析游戏',
    recordGamesOwned: '已拥有游戏',
    recordCompletion: '成就',
    completionDetail: '{unlocked} / {total}，覆盖 {n} 款游戏',
    completionUnavailable: '没有公开成就数据',
    gapsTitle: '已知缺口',
    libraryTitle: '全部已分析游戏',
    libraryIntro: '按记录时长排序。“轨迹”一列是它的标签支持最强的一条。',
    tagsTitle: '标签证据',
    tagsNote: '标签来自公开 Steam 商店页。它们描述游戏是什么，不描述玩它的人是什么样。',
    shareStudioTitle: '分享这张身份页',
    shareStudioBody:
      '分享卡只包含本页已公开的内容：昵称、身份称号、轨迹占比、代表作封面、成就数字和导入日期。不含 SteamID、好友或精确位置。',
    shareBandNoCard: '公开数据不足，不生成高光分享卡；链接仍可分享。',
    shareNative: '调用系统分享',
    shareDownload: '下载分享卡',
    shareCopy: '复制链接',
    shareCopyCaption: '复制战绩文案',
    shareCopied: '链接已复制',
    shareCaptionCopied: '文案和链接已复制',
    shareCopyFailed: '复制失败，请手动选中链接',
    shareUnavailable: '当前环境不支持直接分享图片，可以下载后手动发送。',
    shareNoCard: '公开数据太少，不生成高光分享卡；链接仍可分享。',
    shareClose: '关闭',
    sharePreviewAlt: '分享卡预览：{size}',
    shareCardNote: '由公开 Steam 数据生成',
    cardNoteMock: '原型数据集，不是真实账号',
    shareText: '{name} · {title}\n{stats}\n我的游戏身份，来自公开 Steam 记录。',
    shareTextMock: '{name} · {title}\n{stats}\nGI 原型身份页，使用模拟数据。',
    shareStatsBase: '{hours} 小时 · {games} 款游戏',
    shareStatsAchievements: '{hours} 小时 · {games} 款游戏 · {achievements} 项成就',
    shareStatsPerfect: '{hours} 小时 · {games} 款游戏 · {achievements} 项成就 · {perfect} 款全成就',
    shareStatsPerfectOne: '{hours} 小时 · {games} 款游戏 · {achievements} 项成就 · 1 款全成就',
    shareTitle: 'Gamer Identity',
    metaDescription: '{title}：{list}，共分析 {hours} 小时。来自公开 Steam 数据，不是心理测评。',
    metaDescriptionNoTitle: '公开 Steam 数据还不足以归出游戏轨迹，页面没有猜测填充。',
    metaArc: '{arc} {share}%',
    metaTrophies: ' 已解锁 {achievements} 项成就，覆盖 {games} 款游戏。',
    metaListSeparator: '，',
    metaMockSuffix: '本页是原型模拟数据，不是真实 Steam 账号。',
    cardSizes: {
      wide: '1200 × 630',
      square: '1080 × 1080',
      story: '1080 × 1920',
    },
    statLabels: {
      playtime: '总游玩时长',
      games: '游戏数量',
      achievements: '成就',
    },
    gapLabels: {
      library_private: '游戏库私密',
      achievements_unavailable: '无成就数据',
      avatar_missing: '无头像',
      steam_level_unavailable: '无 Steam 等级',
      arcs_insufficient: '带标签的时长不足，无法归出轨迹',
      recent_playtime_unavailable: '无近两周时长',
    },
    library: {
      game: '游戏',
      hours: '时长',
      arc: '轨迹',
    },
    footerDisclaimer:
      '游戏轨迹来自公开 Steam 标签与记录时长，不是心理测评、能力评级，也不是对社交能力的判断。',
    footerSource: '数据导入于 {date}。',
    footerNoRank: '不产出任何全球排名或百分位。',
    footerMark: '原型 v0.1',
    mockTail: '这是用于状态测试的模拟数据集，不是一个真实账号。',
  },
};
