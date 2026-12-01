/**
 * Cyber Neon — 中文文案包。
 *
 * 这里是**唯一**放中文的地方：组件不写死任何一句话，主题的 en copy 是 key 的
 * 基准，这个文件必须拥有完全相同的 key 集合（verify/run.cjs 会逐个比对）。
 *
 * 翻译原则：
 * - 不删信息，不加褒贬。诚实声明（数据不足、私密库、模拟数据）逐句保留。
 * - 用玩家会说的话，不用产品报告腔：不出现"赋能""洞察""画像力"这类词。
 * - 数字、日期、单位不在这里拼，交给 format.js；模板只放 {占位符}。
 *
 * 一个 locale 只能改文字与字体，不能改分数、类型、游戏或任何数字。
 */

import { cyberNeon } from '../theme.js';

/** CJK 字体回退：拉丁字面仍用主题字体，汉字落到系统里最正常的无衬线字体。 */
const CJK = "'Noto Sans SC', 'Microsoft YaHei', 'PingFang SC', 'Hiragino Sans GB', sans-serif";

export const zh = {
  name: '赛博霓虹',
  tokens: {
    ...cyberNeon.tokens,
    '--font-display': cyberNeon.tokens['--font-display'].replace(/,\s*sans-serif$/, `, ${CJK}`),
    '--font-body': cyberNeon.tokens['--font-body'].replace(/,\s*sans-serif$/, `, ${CJK}`),
  },
  dimensionLabels: {
    EXPLORATION: '探索',
    IMMERSION: '沉浸',
    COMPETITION: '竞争',
    ACHIEVEMENT: '成就',
    STRATEGY: '策略',
    SOCIAL: '社交',
  },
  copy: {
    brand: 'GAMER IDENTITY',
    brandSub: '档案节点 / 01',
    homeLabel: '首页',
    identityKicker: '身份类别',
    statsKicker: '关键信号',
    dnaKicker: '游戏 DNA',
    dnaTitle: '行为画像',
    evidenceTitle: '信号溯源',
    featuredKicker: '精选场次',
    featuredTitle: '时间去了哪里',
    chronicleKicker: '编年史',
    chronicleTitle: '记录事件',
    shareCta: '分享身份',
    shareHint: '复制主页链接',
    shareTitle: 'Gamer Identity',
    shareCopied: '链接已复制',
    shareCopyFailed: '复制失败，请手动选中链接',
    confidence: {
      high: '置信度高',
      medium: '置信度中',
      low: '置信度低',
      insufficient: '数据不足',
    },
    insufficientValue: '数据不足',
    insufficientBody: '公开信号不够给这个维度打分。它保持空缺，而不是猜一个数填上。',
    insufficientProfile: '公开游玩时长还不足以读出画像。缺口不做任何猜测填充。',
    mockBadge: '模拟数据',
    mockNote: '原型数据集。这个页面上的任何数字都不来自真实 Steam 账号。',
    liveBadge: '真实 STEAM 数据',
    liveNote: '从公开 Steam 库导入。分数在本地按标签加权时长计算，不向任何服务器发送数据。',
    emptyAchievementTitles: '成就名称没有导出，这个账号只拿得到解锁数量。',
    privateLibrary: '游戏库为私密，只能展示汇总统计。',
    dataGapsTitle: '已知缺口',
    evidenceNote: '分数来自标签加权时长，不是心理学测评。它描述的是游玩模式，不是人。',
    emptyGames: '还没有公开的游玩时长记录。',
    emptyAchievements: '这个库没有可用的成就数据。',
    emptyChronicle: '没有带日期的活动记录。',
    statLabels: {
      playtime: '总游玩时长',
      games: '游戏数量',
      achievements: '成就',
    },
    languageLabel: '语言',
    langEnglish: 'EN',
    langChinese: '中文',
    dimensionScoredChip: '{scored}/6 个维度已评分',
    signalChip: '{hours} 小时信号',
    noSignalChip: '无信号',
    dnaCaptionNone: '没有任何维度的信号足够评分',
    dnaCaptionPartial: '虚线顶点 = 数据不足',
    dnaCaptionAll: '六个维度均已评分',
    confidenceLabel: '置信度',
    evidenceSummaryScored: '信号溯源 · {n} 款游戏',
    evidenceSummaryEmpty: '信号溯源',
    evidenceHours: '{hours} 小时',
    noContributingTitles: '没有游戏贡献这次评分。',
    rationaleScored: '{n} 款游戏 · 归因 {hours} 小时 · 占画像信号 {share}%',
    rationaleInsufficient: '信号还不够：{n} 款游戏、归因 {hours} 小时。',
    rationalePrivate: '游戏库私密，读不到任何信号。',
    structuralAchievement: '{unlocked}/{total} 个成就，覆盖 {games} 款游戏（{percent}%）。',
    structuralBreadth: '可见库里有 {tags} 个不同标签。',
    structuralRecentCompetitive: '最近两周有 {percent}% 的时长花在竞技游戏上。',
    structuralMultiplayer: '可见时长里有 {percent}% 在联机或合作游戏上。',
    gapLabels: {
      libraryPrivate: '游戏库私密',
      achievementsUnavailable: '无成就数据',
      avatarMissing: '无头像',
      steamLevelUnavailable: '无 Steam 等级',
      dimensionsUnscored: '{n}/6 个维度无信号',
    },
    statHoursUnit: '小时',
    statOwnedUnit: '款',
    statUnlockedUnit: '已解锁',
    statInsufficientValue: '数据不足',
    statAcrossTitles: '覆盖 {n} 款有游玩记录的游戏',
    statAcrossOneTitle: '覆盖 {n} 款有游玩记录的游戏',
    statNoPlaytime: '没有公开的游玩时长',
    statPrivateSub: '游戏库私密，无法进一步分析',
    statPlayedSub: '{played} 款有游玩记录 · {missing} 款没有公开时长',
    statAchievementsSub: '{unlocked} / {total}，覆盖 {n} 款游戏',
    statAchievementsOneTitle: '{unlocked} / {total}，覆盖 {n} 款游戏',
    statNoAchievementsSub: '这个库没有公开成就数据',
    statsFoot: '{hours} 小时已分析 · {public} 款公开游戏 · {achievements} 个成就',
    statsFootNoAchievements: '{hours} 小时已分析 · {public} 款公开游戏 · 无成就数据',
    statsFootNoPlaytime: '无公开游玩时长 · {public} 款公开游戏 · {achievements} 个成就',
    statsFootNothing: '无公开游玩时长 · 无成就数据',
    statsAria: '关键统计',
    noPublicPlaytimeAria: '没有公开游玩时长',
    featuredTop: '按游玩时长取前 {n} 款',
    noGamesTitle: '暂无游戏',
    coverUnavailable: '封面不可用',
    coverAppId: '应用 {id}',
    noAchievementData: '无成就数据',
    coverAlt: '{name} 封面图',
    achievementsColumn: '代表性成就',
    activityColumn: '最近活动',
    noAchievementTitles: '没有成就名称',
    noAchievementsTitle: '没有成就',
    noActivity: '没有活动',
    playtimeTotal: '共 {time}',
    playtimeRecent: ' · 最近两周 {time}',
    playtimeNoRecent: ' · 最近两周未游玩',
    heroAnalyzed: '已分析 {hours} 小时 · {n} 款公开游戏',
    heroNoData: '没有可分析的公开数据',
    signatureTitle: '雷达签名',
    signatureProfile: '画像',
    signatureNA: '不适用',
    signatureAria: '画像签名',
    avatarAlt: '{name} 的头像',
    avatarMissingAlt: '{name} 的头像不可用，显示姓名缩写',
    levelLabel: '等级',
    badgeLevel: '等级 {n}',
    footerImported: '导入于 {date}。',
    footerDisclaimer:
      '画像是按标签加权时长推算的，不是心理学测评：这些数字描述游玩模式，不描述人。不产出任何排名或全球百分位。',
    footerMockTail: 'Steam 登录尚未实现。真实游戏库可在本地导入（见 README）。',
    footerMark: '原型 v0.1',
    radar: {
      scoredFull: '六维玩家画像：{list}。',
      scoredPartial: '六维玩家画像：{list}。{missing}',
      missing: '{name} 数据不足。',
      missingJoin: '',
      listJoin: '，',
      none: '现有数据无法给任何维度评分。',
      na: '不适用',
    },
  },
  playerTypes: {
    STRATEGIC_EXPLORER: {
      name: '战略勘探者',
      tagline: '先把系统摸清，再动手拆它。',
    },
    WORLD_WANDERER: {
      name: '网格漫游者',
      tagline: '你是来看天际线的，不是来清清单的。',
    },
    SYSTEMS_ARCHITECT: {
      name: '系统架构师',
      tagline: '你会先把机器调顺，再去看剧情。',
    },
    DEEP_STRATEGIST: {
      name: '深度谋略家',
      tagline: '你留下来是为了深度：规则、计划，和慢慢磨出来的掌控。',
    },
    TACTICAL_OPERATOR: {
      name: '战术执行者',
      tagline: '计划只有活着打过对手，才算成立。',
    },
    GUILD_MASTER: {
      name: '联机指挥',
      tagline: '你组织别人打游戏，和做计划一样自然。',
    },
    CARTOGRAPHER: {
      name: '制图师',
      tagline: '你的通关方式，是把每个角落都走一遍。',
    },
    CURIOUS_DRIFTER: {
      name: '信号漂流者',
      tagline: '下一个看起来有意思的，你就去了。',
    },
    LORE_ARCHIVIST: {
      name: '设定档案员',
      tagline: '世界的细节和它的规则，你一起收。',
    },
    STORYWEAVER: {
      name: '叙事编织者',
      tagline: '你是被故事拉进来的，从开头到结尾。',
    },
    COMPETITIVE_ACHIEVER: {
      name: '天梯猎人',
      tagline: '比分只有能被打败时，才有意思。',
    },
    COMPLETIONIST: {
      name: '全成就党',
      tagline: '游戏没打完，才算真的输。',
    },
    SQUAD_LEADER: {
      name: '队长',
      tagline: '赢很重要，但和谁一起赢更重要。',
    },
    LADDER_CLIMBER: {
      name: '爬梯人',
      tagline: '这一局值不值，看排名有没有动。',
    },
    COMMUNITY_BUILDER: {
      name: '社群建设者',
      tagline: '游戏是见人的地方，不是躲人的地方。',
    },
    BROAD_SPECTRUM: {
      name: '广谱玩家',
      tagline: '没有单一驱动：六个维度彼此只差几分。',
    },
  },
};
