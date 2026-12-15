import { buildSignature } from '@/domain/signature';
import { fill, formatNumber } from '@/domain/format';
import { MOCK_PLAYERS } from '@/data/mock-player';
import { renderCard } from '@/lib/card';
import type { CardHonor } from '@/lib/card';
import type { PageData } from '@/lib/page-data';
import { getTheme } from '@/themes/registry';
import type { Locale, Player, Signature, SignatureGame } from '@/types/player';
import {
  HOME_DEMO_ACHIEVEMENTS,
  HOME_DEMO_ACHIEVEMENTS_TOTAL,
  HOME_DEMO_LIBRARY_GAMES,
  HOME_DEMO_TOP_GAMES,
  HOME_DEMO_TOTAL_HOURS,
  HOME_WALL_GAMES,
  homeDemoCoverUrl,
  homeDemoGameName,
  homeDemoPercent,
} from './homeDemoData';

/**
 * 首页首屏「分享卡当主角」：
 * - 分享卡不是另画的 HTML 假卡，而是直接调用档案页 /api/card/wide 用的同一个
 *   renderCard()（src/lib/card.ts，1200×630）按首页同一套 demo 数据现场生成；
 * - 轨迹占比 / 全成就款数沿用档案页现有 flagship 签名派生（/player 已标
 *   「模拟数据」），首页由「演示数据」标注覆盖；卡面主标题取池内时长第一名
 *   （封神单品）的游戏名 + 小时数两行派生；头像旁的可炫耀称号 / 名次 / 占比
 *   全部现算（按时长降序排序取下标、池长度、homeDemoPercent），昵称降级为
 *   顶部小字；右侧 hero 用该游戏 header 图，两张小图保留池内第 2/3 名封面；
 *   总时长、游戏数、成就数、四个数字全部来自 homeDemoData，与右栏同源。
 */
export interface HomeDemoProfileProof {
  arcId: string;
  arcName: string;
  arcShare: number;
  perfectCount: number;
}

function flagshipSignature(): Signature {
  return buildSignature(MOCK_PLAYERS.flagship) as Signature;
}

export function getHomeDemoProfileProof(locale: Locale): HomeDemoProfileProof {
  const theme = getTheme('cyber-neon', locale);
  const signature = flagshipSignature();
  const topArc = signature.arcs[0];
  return {
    arcId: topArc?.id ?? '',
    arcName: topArc ? theme.arcs[topArc.id]?.name ?? topArc.id : '',
    arcShare: topArc ? Math.round(topArc.share * 100) : 0,
    perfectCount: signature.trophies.perfect.length,
  };
}

function buildHomeDemoCardData(locale: Locale): PageData & { cardHonor: CardHonor } {
  const baseTheme = getTheme('cyber-neon', locale);
  const topGame = HOME_DEMO_TOP_GAMES[0];
  const hoursLabel = locale === 'zh'
    ? `${formatNumber(topGame.hours, locale)} 小时`
    : `${formatNumber(topGame.hours, locale)} hours`;
  // 名次不写死：池内按时长降序实际排序后找 topGame 的下标 + 1；总款数取池长度。
  const rankedGames = [...HOME_WALL_GAMES].sort(
    (a, b) => b.hours - a.hours || a.appId - b.appId,
  );
  const topRank = rankedGames.findIndex((game) => game.appId === topGame.appId) + 1;
  const topSharePct = homeDemoPercent(topGame);
  const honorDetail = fill(baseTheme.copy.cardHonorDetail, {
    rank: formatNumber(topRank, locale),
    total: formatNumber(HOME_DEMO_LIBRARY_GAMES, locale),
    pct: formatNumber(topSharePct, locale),
  });
  const cardTitleId = 'HOME_DEMO_TOP_GAME';
  const theme = {
    ...baseTheme,
    titles: {
      ...baseTheme.titles,
      [cardTitleId]: {
        name: `${homeDemoGameName(topGame, locale)}\n${hoursLabel}`,
        tagline: '',
      },
    },
  };
  const baseSig = flagshipSignature();
  const signatureGames: SignatureGame[] = HOME_DEMO_TOP_GAMES.slice(0, 3).map((game, index) => ({
    appId: game.appId,
    name: homeDemoGameName(game, locale),
    // hero 用 Steam header 图与「封神单品」主标题呼应；两枚小图继续用池内胶囊封面。
    coverUrl: index === 0
      ? `https://cdn.cloudflare.steamstatic.com/steam/apps/${game.appId}/header.jpg`
      : homeDemoCoverUrl(game),
    playtimeMinutes: Math.round(game.hours * 60),
    arcs: [],
  }));
  const completedPercent = HOME_DEMO_ACHIEVEMENTS_TOTAL > 0
    ? Math.round((HOME_DEMO_ACHIEVEMENTS / HOME_DEMO_ACHIEVEMENTS_TOTAL) * 100)
    : 0;
  const signature: Signature = {
    ...baseSig,
    identity: {
      ...baseSig.identity,
      titleId: cardTitleId,
    },
    analysis: {
      ...baseSig.analysis,
      totalHours: HOME_DEMO_TOTAL_HOURS,
      analysedGames: HOME_DEMO_LIBRARY_GAMES,
    },
    signatureGames,
    trophies: {
      ...baseSig.trophies,
      available: true,
      unlocked: HOME_DEMO_ACHIEVEMENTS,
      total: HOME_DEMO_ACHIEVEMENTS_TOTAL,
      percent: completedPercent,
      // 2 款全成就来自档案页现有旗舰样本的轨迹派生。
      perfect: baseSig.trophies.perfect,
    },
  };
  const player: Player = {
    ...(MOCK_PLAYERS.flagship as Player),
    source: 'mock',
    personaName: theme.copy.m7ProfileName,
    avatarUrl: null,
  };
  return {
    theme,
    player,
    signature,
    isLive: false,
    importedOn: null,
    playerParam: 'home-demo',
    cardHonor: {
      nickname: theme.copy.m7ProfileName,
      title: baseTheme.copy.cardHonorTitle,
      detail: honorDetail,
    },
  };
}

const cardCache = new Map<string, Promise<string>>();

export function getHomeDemoShareCard(locale: Locale): Promise<string> {
  const cached = cardCache.get(locale);
  if (cached) return cached;
  const pending = renderCard(buildHomeDemoCardData(locale), 'wide').then((png) =>
    png ? `data:image/png;base64,${png.toString('base64')}` : '',
  );
  cardCache.set(locale, pending);
  pending.catch(() => cardCache.delete(locale));
  return pending;
}
