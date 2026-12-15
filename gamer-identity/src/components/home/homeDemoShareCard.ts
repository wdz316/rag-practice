import { buildSignature } from '@/domain/signature';
import { MOCK_PLAYERS } from '@/data/mock-player';
import { renderCard } from '@/lib/card';
import type { PageData } from '@/lib/page-data';
import { getTheme } from '@/themes/registry';
import type { Locale, Player, Signature, SignatureGame } from '@/types/player';
import {
  HOME_DEMO_ACHIEVEMENTS,
  HOME_DEMO_ACHIEVEMENTS_TOTAL,
  HOME_DEMO_LIBRARY_GAMES,
  HOME_DEMO_TOP_GAMES,
  HOME_DEMO_TOTAL_HOURS,
  homeDemoCoverUrl,
  homeDemoGameName,
} from './homeDemoData';

/**
 * 首页首屏「分享卡当主角」：
 * - 分享卡不是另画的 HTML 假卡，而是直接调用档案页 /api/card/wide 用的同一个
 *   renderCard()（src/lib/card.ts，1200×630）按首页同一套 demo 数据现场生成；
 * - 轨迹占比 / 全成就款数沿用档案页现有 flagship 签名派生（/player 已标
 *   「模拟数据」），首页由「演示数据」标注覆盖；卡面主标题不再使用 /player
 *   旗舰样本的称号，而是取首页身份标签同源的 top arc 名称（系统与统御 /
 *   Systems & Command），保证卡与右栏身份一致；总时长、游戏数、成就数、
 *   Top3 封面全部来自 homeDemoData，卡上四个数字与右栏同源。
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

function buildHomeDemoCardData(locale: Locale): PageData {
  const baseTheme = getTheme('cyber-neon', locale);
  const arcProof = getHomeDemoProfileProof(locale);
  const cardTitleId = 'HOME_DEMO_TOP_ARC';
  const theme = {
    ...baseTheme,
    titles: {
      ...baseTheme.titles,
      [cardTitleId]: { name: arcProof.arcName, tagline: '' },
    },
  };
  const baseSig = flagshipSignature();
  const signatureGames: SignatureGame[] = HOME_DEMO_TOP_GAMES.slice(0, 3).map((game) => ({
    appId: game.appId,
    name: homeDemoGameName(game, locale),
    coverUrl: homeDemoCoverUrl(game),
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
      // 2 款全成就来自档案页现有旗舰样本的轨迹派生（ELDEN RING / Subnautica）。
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
