/**
 * Share-card renderer (server-only).
 *
 * The same signature the page shows is drawn onto a PNG: nickname, identity
 * title, two or three arc shares, representative covers and the import date.
 * No SteamID, no friends, no precise location, no radar, no score bars.
 *
 * Rendering happens with Skia via @napi-rs/canvas and the system's CJK font, so
 * Chinese text is real text (not an image of text) and needs no font download.
 */

import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import type { SKRSContext2D, Image } from '@napi-rs/canvas';
import { fill, formatDate, formatNumber } from '@/domain/format';
import type { Locale } from '@/types/player';
import type { CardSize, PageData } from './page-data';

export const CARD_SIZES: Record<CardSize, { width: number; height: number }> = {
  wide: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  story: { width: 1080, height: 1920 },
};

const CJK_FAMILIES = [
  'Noto Sans SC',
  'Microsoft YaHei',
  'PingFang SC',
  'Source Han Sans SC',
  'Noto Sans CJK SC',
  'WenQuanYi Micro Hei',
];
const LATIN_FAMILIES = ['Segoe UI', 'Helvetica Neue', 'Arial'];
const DISPLAY_FAMILIES = ['Franklin Gothic Heavy', 'Arial Black', 'Segoe UI', 'Arial'];

// 苔绿 D：卡底 #0d1b12 → #081009，主色 #8FC79B，正文 #D9F2DE；金色只留给「全成就」勋章。
const BG_START = '#0d1b12';
const BG_END = '#081009';
const MOSS = '#8FC79B';
const MOSS_MID = '#6FAE7E';
const MOSS_HI = '#D9F2DE';
const MOSS_DARK = '#0B1710';
const GOLD = '#fbbf24';
const INK = '#D9F2DE';
const DIM = 'rgba(217, 242, 222, 0.68)';
const FAINT = 'rgba(217, 242, 222, 0.42)';

/** 卡片内的轨迹条全部走苔绿深浅层次（不再取旧主题的紫/粉/青）。 */
const CARD_ARC_COLORS: Record<string, string> = {
  ARENAS: '#7FB88B',
  SYSTEMS: '#8FC79B',
  WORLDS: '#6FAE7E',
  STORIES: '#558C64',
  COOP: '#A7D4B2',
};

function families(): Set<string> {
  return new Set(GlobalFonts.families.map((entry) => entry.family));
}

export function pickFonts(locale: Locale): { display: string; body: string } {
  const available = families();
  const latin = LATIN_FAMILIES.find((family) => available.has(family)) ?? 'sans-serif';
  if (locale === 'en') {
    const display = DISPLAY_FAMILIES.find((family) => available.has(family)) ?? latin;
    return { display, body: latin };
  }
  const cjk = CJK_FAMILIES.find((family) => available.has(family));
  return { display: cjk ?? latin, body: cjk ?? latin };
}

/** Shared in-process cache: the same covers are re-used by every card request. */
const imageCache = new Map<string, Image | null>();

async function fetchImage(url: string | null): Promise<Image | null> {
  if (!url) return null;
  if (imageCache.has(url)) return imageCache.get(url) ?? null;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    const response = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    const image = await loadImage(bytes);
    if (imageCache.size > 200) imageCache.clear();
    imageCache.set(url, image);
    return image;
  } catch {
    imageCache.set(url, null);
    return null;
  }
}

function roundRect(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

/** One cover plate: rounded glass frame, artwork, soft moss glow. */
function drawCover(
  ctx: SKRSContext2D,
  image: Image | null,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  border: string,
  font: string,
) {
  ctx.save();
  ctx.shadowColor = 'rgba(143, 199, 155, 0.32)';
  ctx.shadowBlur = 42;
  ctx.shadowOffsetY = 16;
  ctx.fillStyle = MOSS_DARK;
  roundRect(ctx, x, y, w, h, radius);
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, x, y, w, h, radius);
  ctx.clip();
  if (image) {
    const scale = Math.max(w / image.width, h / image.height);
    const dw = image.width * scale;
    const dh = image.height * scale;
    ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
    gradient.addColorStop(0, '#16281C');
    gradient.addColorStop(1, MOSS_DARK);
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = MOSS;
    ctx.font = `700 ${Math.round(h * 0.18)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 1).toUpperCase(), x + w / 2, y + h / 2);
  }
  // Bottom scrim keeps any overlaid label readable on bright art.
  const scrim = ctx.createLinearGradient(0, y + h * 0.55, 0, y + h);
  scrim.addColorStop(0, 'rgba(8, 16, 9, 0)');
  scrim.addColorStop(1, 'rgba(8, 16, 9, 0.78)');
  ctx.fillStyle = scrim;
  ctx.fillRect(x, y + h * 0.55, w, h * 0.45);
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = border;
  ctx.lineWidth = 1.5;
  roundRect(ctx, x + 0.75, y + 0.75, w - 1.5, h - 1.5, radius);
  ctx.stroke();
  ctx.restore();
}

function drawAvatar(
  ctx: SKRSContext2D,
  image: Image | null,
  initials: string,
  cx: number,
  cy: number,
  radius: number,
  font: string,
) {
  ctx.save();
  ctx.shadowColor = 'rgba(143, 199, 155, 0.6)';
  ctx.shadowBlur = 26;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.fillStyle = MOSS_DARK;
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.closePath();
  ctx.clip();
  if (image) {
    const scale = Math.max((radius * 2) / image.width, (radius * 2) / image.height);
    const dw = image.width * scale;
    const dh = image.height * scale;
    ctx.drawImage(image, cx - dw / 2, cy - dh / 2, dw, dh);
  } else {
    ctx.fillStyle = '#14281B';
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.fillStyle = MOSS;
    ctx.font = `700 ${Math.round(radius * 0.78)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, cx, cy + 2);
  }
  ctx.restore();

  const ring = ctx.createLinearGradient(cx - radius, cy - radius, cx + radius, cy + radius);
  ring.addColorStop(0, MOSS_HI);
  ring.addColorStop(0.55, MOSS);
  ring.addColorStop(1, MOSS_MID);
  ctx.save();
  ctx.strokeStyle = ring;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

/** Achievement completion ring, drawn over the hero plate. */
function drawRing(
  ctx: SKRSContext2D,
  percent: number,
  cx: number,
  cy: number,
  radius: number,
  color: string,
  label: string,
  font: string,
) {
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 22;
  ctx.beginPath();
  ctx.arc(cx, cy, radius + 10, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(8, 16, 9, 0.86)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(217, 242, 222, 0.16)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.shadowColor = color;
  ctx.shadowBlur = 12;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * Math.max(0, Math.min(100, percent))) / 100);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.font = `700 ${Math.round(radius * 0.52)}px ${font}`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${percent}%`, cx, cy - 5);
  const labelText = label.toUpperCase();
  const maxLabelWidth = radius * 1.42;
  const words = labelText.split(/\s+/).filter(Boolean);
  let labelLines = [labelText];
  let labelSize = Math.max(9, Math.round(radius * 0.24));
  ctx.font = `500 ${labelSize}px ${font}`;
  if (words.length > 1 && ctx.measureText(labelText).width > maxLabelWidth) {
    const mid = Math.ceil(words.length / 2);
    labelLines = [words.slice(0, mid).join(' '), words.slice(mid).join(' ')];
    labelSize = Math.min(
      ...labelLines.map((line) => fitFont(ctx, line, maxLabelWidth, Math.max(9, Math.round(radius * 0.26)), 6, 500, font)),
    );
  } else {
    labelSize = fitFont(ctx, labelText, maxLabelWidth, labelSize, 6, 500, font);
  }
  ctx.font = `500 ${labelSize}px ${font}`;
  ctx.fillStyle = 'rgba(143, 199, 155, 0.92)';
  const baseY = labelLines.length > 1 ? cy + radius * 0.3 : cy + radius * 0.42;
  const lineHeight = Math.round(labelSize * 1.15);
  labelLines.forEach((line, index) => {
    ctx.fillText(line, cx, baseY + index * lineHeight);
  });
  ctx.restore();
}

function fitFont(
  ctx: SKRSContext2D,
  text: string,
  maxWidth: number,
  start: number,
  min: number,
  weight: number,
  family: string,
): number {
  let size = start;
  while (size > min) {
    ctx.font = `${weight} ${size}px ${family}`;
    if (ctx.measureText(text).width <= maxWidth) break;
    size -= 2;
  }
  return size;
}

function drawText(
  ctx: SKRSContext2D,
  text: string,
  x: number,
  y: number,
  options: {
    size: number;
    weight?: number;
    family: string;
    color?: string | CanvasGradient;
    maxWidth?: number;
    align?: CanvasTextAlign;
  },
) {
  ctx.save();
  ctx.font = `${options.weight ?? 400} ${options.size}px ${options.family}`;
  ctx.fillStyle = options.color ?? INK;
  ctx.textAlign = options.align ?? 'left';
  ctx.textBaseline = 'alphabetic';
  if (options.maxWidth && ctx.measureText(text).width > options.maxWidth) {
    // Ellipsis rather than overflow; a cut subtitle is better than clipped glyphs.
    let cut = text;
    while (cut.length > 1 && ctx.measureText(`${cut}…`).width > options.maxWidth) {
      cut = cut.slice(0, -1);
    }
    text = `${cut}…`;
  }
  ctx.fillText(text, x, y);
  ctx.restore();
}

function initialsOf(name: string): string {
  const clean = String(name ?? '').trim();
  if (!clean) return '??';
  // Split whitespace and CamelCase boundaries so "GameExplorer" gives "GE".
  const parts = clean
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join('').toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

type StatBlock = { value: string; label: string; color: string };

/** Four recorded numbers, each in its own rounded tile. */
function drawStats(
  ctx: SKRSContext2D,
  stats: StatBlock[],
  x: number,
  y: number,
  width: number,
  tileHeight: number,
  valueSize: number,
  labelSize: number,
  fonts: { display: string; body: string },
) {
  if (stats.length === 0) return;
  const gap = 10;
  const column = (width - gap * (stats.length - 1)) / stats.length;
  stats.forEach((stat, index) => {
    const columnX = x + index * (column + gap);
    ctx.save();
    roundRect(ctx, columnX, y, column, tileHeight, 14);
    ctx.fillStyle = 'rgba(143, 199, 155, 0.065)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(143, 199, 155, 0.2)';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.fillStyle = stat.color;
    roundRect(ctx, columnX + 14, y + 13, 3, tileHeight - 26, 2);
    ctx.fill();
    ctx.restore();

    drawText(ctx, stat.value, columnX + 27, y + valueSize + 9, {
      size: valueSize,
      weight: 700,
      family: fonts.display,
      color: stat.color,
      maxWidth: column - 38,
    });
    drawText(ctx, stat.label.toUpperCase(), columnX + 27, y + tileHeight - 12, {
      size: labelSize,
      weight: 500,
      family: fonts.body,
      color: FAINT,
      maxWidth: column - 38,
    });
  });
}

/**
 * Draws one card. Returns null when there is no identity to show: an
 * insufficient profile must not produce a highlight card.
 */
export interface CardHonor {
  /** 小字昵称，拼在 GAMER IDENTITY 后保留「这是谁的卡」。 */
  nickname: string;
  /** 派生的大字称号，例如池内时长榜首。 */
  title: string;
  /** 派生的小字说明：名次 / 总款数 / 占你总时长百分比。 */
  detail: string;
}

export async function renderCard(
  data: PageData & { cardHonor?: CardHonor },
  size: CardSize,
): Promise<Buffer | null> {
  const { theme, player, signature, isLive, importedOn, cardHonor } = data;
  const { identity, arcs, analysis, signatureGames, trophies } = signature;
  if (identity.kind === 'none' || arcs.length === 0) return null;
  const honorWide = Boolean(cardHonor && size === 'wide');

  const { copy, titles, arcs: arcCopy } = theme;
  const locale = theme.locale;
  const fonts = pickFonts(locale);
  const dims = CARD_SIZES[size];
  const width = dims.width;
  const height = dims.height;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const title = titles[identity.titleId] ?? titles.INSUFFICIENT;
  const initials = initialsOf(player.personaName);

  // 苔绿 D 背景：#0d1b12 → #081009 渐变 + 苔绿柔光斑 + 极淡网格；紫色/粉/青全部移除。
  const backdrop = ctx.createLinearGradient(0, 0, width, height);
  backdrop.addColorStop(0, BG_START);
  backdrop.addColorStop(1, BG_END);
  ctx.fillStyle = backdrop;
  ctx.fillRect(0, 0, width, height);

  const glowA = arcs[0] ? CARD_ARC_COLORS[arcs[0].id] ?? MOSS : MOSS;
  const glowB = arcs[1] ? CARD_ARC_COLORS[arcs[1].id] ?? MOSS_MID : MOSS_MID;
  const leftGlow = ctx.createRadialGradient(width * 0.1, 0, 20, width * 0.1, 0, width * 0.85);
  leftGlow.addColorStop(0, 'rgba(143, 199, 155, 0.24)');
  leftGlow.addColorStop(1, 'transparent');
  ctx.fillStyle = leftGlow;
  ctx.fillRect(0, 0, width, height);
  const rightGlow = ctx.createRadialGradient(width, height * 0.04, 20, width, height * 0.04, width * 0.7);
  rightGlow.addColorStop(0, 'rgba(111, 174, 126, 0.16)');
  rightGlow.addColorStop(1, 'transparent');
  ctx.fillStyle = rightGlow;
  ctx.fillRect(0, 0, width, height);
  const lowGlow = ctx.createRadialGradient(width * 0.5, height, 20, width * 0.5, height, width * 0.75);
  lowGlow.addColorStop(0, 'rgba(61, 106, 71, 0.2)');
  lowGlow.addColorStop(1, 'transparent');
  ctx.fillStyle = lowGlow;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.strokeStyle = 'rgba(143, 199, 155, 0.07)';
  ctx.lineWidth = 1;
  for (let gx = 0; gx <= width; gx += 56) {
    ctx.beginPath();
    ctx.moveTo(gx, 0);
    ctx.lineTo(gx, height);
    ctx.stroke();
  }
  for (let gy = 0; gy <= height; gy += 56) {
    ctx.beginPath();
    ctx.moveTo(0, gy);
    ctx.lineTo(width, gy);
    ctx.stroke();
  }
  ctx.restore();

  // The card itself is one rounded glass panel, like a game client window.
  const inset = size === 'wide' ? 14 : 18;
  const panelRadius = size === 'wide' ? 30 : 36;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 24;
  roundRect(ctx, inset, inset, width - inset * 2, height - inset * 2, panelRadius);
  const panel = ctx.createLinearGradient(inset, inset, width - inset, height - inset);
  panel.addColorStop(0, 'rgba(22, 43, 30, 0.94)');
  panel.addColorStop(0.55, 'rgba(13, 27, 18, 0.96)');
  panel.addColorStop(1, 'rgba(8, 16, 9, 0.98)');
  ctx.fillStyle = panel;
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = 'rgba(143, 199, 155, 0.34)';
  ctx.lineWidth = 1.5;
  roundRect(ctx, inset + 0.75, inset + 0.75, width - inset * 2 - 1.5, height - inset * 2 - 1.5, panelRadius);
  ctx.stroke();
  ctx.restore();

  const covers = signatureGames.slice(0, size === 'story' ? 4 : 3);
  const images = await Promise.all(covers.map((game) => fetchImage(game.coverUrl)));
  const avatarImage = await fetchImage(player.avatarUrl);
  const latestTrophies = size === 'story' ? trophies.latest.slice(0, 3) : [];
  const trophyImages = await Promise.all(
    latestTrophies.map((entry) => fetchImage(entry.icon ?? null)),
  );

  const arcLine = arcs
    .slice(0, 3)
    .map((arc) => `${arcCopy[arc.id]?.name ?? arc.id} ${Math.round(arc.share * 100)}%`)
    .join('  ·  ');
  const totalHours = Math.round(analysis.totalHours);
  const stats: StatBlock[] = [
    { value: formatNumber(totalHours, locale), label: copy.statHoursLabel, color: INK },
    { value: String(analysis.analysedGames), label: copy.statGamesLabel, color: INK },
  ];
  if (trophies.available) {
    stats.push({
      value: formatNumber(trophies.unlocked, locale),
      label: copy.statAchievementsLabel,
      color: MOSS,
    });
  }
  if (trophies.perfect.length > 0) {
    stats.push({
      value: String(trophies.perfect.length),
      label: copy.statPerfectLabel,
      color: GOLD,
    });
  }

  const perfectName = trophies.perfect[0]?.name ?? null;
  const trophyLine =
    trophies.available && trophies.perfect.length > 0
      ? `${copy.vaultPerfectBadge} · ${perfectName}`
      : null;
  const source = isLive ? copy.liveBadge : copy.mockBadge;
  const dateText = importedOn
    ? fill(copy.importedOn, { date: formatDate(importedOn, locale) ?? importedOn })
    : '';
  const footer = [source, isLive ? copy.shareCardNote : copy.cardNoteMock, dateText]
    .filter(Boolean)
    .join(' · ');

  // Per-format composition: a text column plus a stack of rounded cover plates.
  let textX = 62;
  let textWidth = 592;
  let brandY = 70;
  let brandSize = 20;
  let subY = 92;
  let avatar: { cx: number; cy: number; r: number } | null = { cx: 100, cy: 156, r: 34 };
  let nameX = 148;
  let nameY = 168;
  let nameSize = 30;
  let titleFirst = 250;
  let titleMax = 62;
  let titleLead = 58;
  let arcSize = 19;
  let stripWidth = 520;
  let statsY = 436;
  let statTileH = 64;
  let statValue = 26;
  let statLabel = 10;
  let footerH = 54;
  let footerSize = 13;
  let unlockHeaderY = 0;
  let unlockFirstY = 0;
  let unlockGap = 0;
  let hero: { x: number; y: number; w: number; h: number } | null = null;
  let thumbs: { x: number; y: number; w: number; h: number }[] = [];

  if (size === 'wide') {
    hero = { x: 712, y: 58, w: 426, h: 268 };
    thumbs = [
      { x: 712, y: 342, w: 206, h: 148 },
      { x: 932, y: 342, w: 206, h: 148 },
    ];
    if (honorWide) {
      // 首页真卡：昵称降级为顶部小字；头像旁放派生称号 + 同行右侧小字说明；
      // 主标题两行按字号算行高，下面各块按均匀间距排开（不重叠、不贴死）。
      brandY = 54;
      brandSize = 19;
      subY = 80;
      avatar = { cx: 94, cy: 124, r: 28 };
      titleFirst = 224;
      titleMax = 62;
      statsY = 402;
      statTileH = 64;
      statValue = 26;
      statLabel = 10;
    }
  } else if (size === 'square') {
    textX = 64;
    textWidth = 952;
    brandY = 82;
    brandSize = 22;
    subY = 106;
    avatar = { cx: 112, cy: 536, r: 42 };
    nameX = 176;
    nameY = 550;
    nameSize = 34;
    titleFirst = 646;
    titleMax = 80;
    titleLead = 76;
    arcSize = 22;
    stripWidth = 700;
    statsY = 872;
    statTileH = 70;
    statValue = 30;
    statLabel = 11;
    footerH = 60;
    footerSize = 14;
    hero = { x: 64, y: 126, w: 952, h: 340 };
  } else {
    textX = 74;
    textWidth = 932;
    brandY = 96;
    brandSize = 26;
    subY = 122;
    avatar = { cx: 132, cy: 800, r: 56 };
    nameX = 210;
    nameY = 816;
    nameSize = 44;
    titleFirst = 916;
    titleMax = 96;
    titleLead = 90;
    arcSize = 26;
    stripWidth = 820;
    statsY = 1180;
    statTileH = 90;
    statValue = 42;
    statLabel = 13;
    footerH = 74;
    footerSize = 16;
    unlockHeaderY = 1370;
    unlockFirstY = 1424;
    unlockGap = 76;
    hero = { x: 74, y: 160, w: 932, h: 536 };
    thumbs = [
      { x: 74, y: 1690, w: 296, h: 116 },
      { x: 392, y: 1690, w: 296, h: 116 },
      { x: 710, y: 1690, w: 296, h: 116 },
    ];
  }

  // Hero plate and thumbnail plates.
  if (hero && covers[0]) {
    drawCover(
      ctx,
      images[0] ?? null,
      covers[0].name,
      hero.x,
      hero.y,
      hero.w,
      hero.h,
      size === 'story' ? 30 : 26,
      `${glowA}99`,
      fonts.body,
    );
    if (trophies.available && trophies.percent != null) {
      drawRing(
        ctx,
        trophies.percent,
        hero.x + hero.w - 56,
        hero.y + hero.h - 56,
        size === 'story' ? 40 : 42,
        MOSS,
        copy.cardCompletionLabel,
        fonts.display,
      );
    }
  }
  thumbs.forEach((tile, index) => {
    const game = covers[index + 1];
    if (!game) return;
    drawCover(
      ctx,
      images[index + 1] ?? null,
      game.name,
      tile.x,
      tile.y,
      tile.w,
      tile.h,
      18,
      'rgba(143, 199, 155, 0.36)',
      fonts.body,
    );
  });

  // Header: brand left, import date right.
  const brandLine = honorWide && cardHonor
    ? `${copy.brand.toUpperCase()} · ${cardHonor.nickname}`
    : copy.brand.toUpperCase();
  drawText(ctx, brandLine, textX, brandY, {
    size: brandSize,
    weight: 700,
    family: fonts.display,
    color: INK,
    maxWidth: textWidth,
  });
  drawText(ctx, copy.brandSub.toUpperCase(), textX, subY, {
    size: size === 'story' ? 14 : 12,
    weight: 500,
    family: fonts.body,
    color: FAINT,
  });
  if (importedOn && size !== 'wide') {
    drawText(ctx, dateText.toUpperCase(), width - textX, brandY, {
      size: size === 'story' ? 16 : 13,
      weight: 500,
      family: fonts.body,
      color: MOSS,
      align: 'right',
      maxWidth: width * 0.5,
    });
  }

  if (avatar) drawAvatar(ctx, avatarImage, initials, avatar.cx, avatar.cy, avatar.r, fonts.body);
  if (honorWide && cardHonor) {
    // 头像旁不再放大字昵称：大字派生称号 + 同一行右侧更小更暗的名次小字。
    const honorTitleSize = 42;
    const honorTitleX = 144;
    const honorTitleBaseline = 141;
    ctx.save();
    ctx.font = `700 ${honorTitleSize}px ${fonts.display}`;
    const honorTitleWidth = ctx.measureText(cardHonor.title).width;
    ctx.restore();
    drawText(ctx, cardHonor.title, honorTitleX, honorTitleBaseline, {
      size: honorTitleSize,
      weight: 700,
      family: fonts.display,
      color: INK,
      maxWidth: textWidth - (honorTitleX - textX),
    });
    const detailX = Math.round(honorTitleX + honorTitleWidth + 14);
    drawText(ctx, cardHonor.detail, detailX, honorTitleBaseline, {
      size: 13,
      weight: 500,
      family: fonts.body,
      color: MOSS,
      maxWidth: textWidth - (detailX - textX),
    });
  } else {
    drawText(ctx, player.personaName, nameX, nameY, {
      size: nameSize,
      weight: 700,
      family: fonts.display,
      color: INK,
      maxWidth: textWidth - (nameX - textX),
    });
  }

  // Identity title: white-to-lavender gradient, split into words so it can be
  // set at poster scale instead of shrinking to fit one line.
  const rawTitle = locale === 'en' ? title.name.toUpperCase() : title.name;
  const explicitLines = rawTitle.split('\n').map((line) => line.trim()).filter(Boolean);
  let titleLines = explicitLines.length > 0 ? explicitLines : [rawTitle];
  if (titleLines.length === 1) {
    const words = rawTitle.split(/\s+/).filter(Boolean);
    if (words.length > 1) {
      const single = fitFont(ctx, rawTitle, textWidth, titleMax, 30, 700, fonts.display);
      if (single < titleMax * 0.86) titleLines = words;
    }
  }
  const titleSize = Math.min(
    titleMax,
    ...titleLines.map((line) => fitFont(ctx, line, textWidth, titleMax, 30, 700, fonts.display)),
  );
  const lead = honorWide
    ? Math.round(titleSize * 1.24)
    : Math.round(Math.min(titleLead, titleSize * 0.96));
  const titleGradient = ctx.createLinearGradient(textX, titleFirst - titleSize, textX + textWidth * 0.8, titleFirst);
  titleGradient.addColorStop(0, '#EAF6EC');
  titleGradient.addColorStop(0.55, MOSS_HI);
  titleGradient.addColorStop(1, MOSS);
  titleLines.forEach((line, index) => {
    drawText(ctx, line, textX, titleFirst + index * lead, {
      size: titleSize,
      weight: 700,
      family: fonts.display,
      color: titleGradient,
      maxWidth: textWidth,
    });
  });
  const titleBottom = titleFirst + (titleLines.length - 1) * lead;
  const barY = titleBottom + Math.round(titleSize * 0.34);
  const bar = ctx.createLinearGradient(textX, 0, textX + 120, 0);
  bar.addColorStop(0, MOSS);
  bar.addColorStop(1, MOSS_MID);
  ctx.save();
  ctx.shadowColor = 'rgba(143, 199, 155, 0.65)';
  ctx.shadowBlur = 16;
  ctx.fillStyle = bar;
  roundRect(ctx, textX, barY, Math.round(titleSize * 0.9), Math.max(6, Math.round(titleSize * 0.08)), 4);
  ctx.fill();
  ctx.restore();

  const arcY = honorWide
    ? barY + Math.round(titleSize * 0.65)
    : barY + Math.round(titleSize * 0.62) + 30;
  drawText(ctx, arcLine, textX, arcY, {
    size: fitFont(ctx, arcLine, textWidth, arcSize, 15, 500, fonts.body),
    weight: 500,
    family: fonts.body,
    color: DIM,
    maxWidth: textWidth,
  });

  // Same proportional colour strip as the page, with soft glow.
  const stripY = arcY + 16;
  const topArcs = arcs.slice(0, 3);
  const shareSum = topArcs.reduce((sum, arc) => sum + arc.share, 0) || 1;
  let cursor = textX;
  topArcs.forEach((arc) => {
    const barWidth = Math.max(10, (arc.share / shareSum) * stripWidth - 8);
    const color = CARD_ARC_COLORS[arc.id] ?? MOSS;
    ctx.save();
    ctx.shadowColor = color;
    ctx.shadowBlur = 10;
    ctx.fillStyle = color;
    roundRect(ctx, cursor, stripY, barWidth, 6, 3);
    ctx.fill();
    ctx.restore();
    cursor += barWidth + 8;
  });

  drawStats(ctx, stats, textX, statsY, textWidth, statTileH, statValue, statLabel, fonts);

  if (trophyLine) {
    drawText(ctx, trophyLine, textX, statsY + statTileH + (size === 'story' ? 38 : 30), {
      size: size === 'story' ? 20 : 15,
      weight: 600,
      family: fonts.body,
      color: GOLD,
      maxWidth: textWidth,
    });
  }

  // Story cards carry three named unlocks: the proof behind the number.
  if (size === 'story' && latestTrophies.length > 0) {
    drawText(ctx, copy.vaultLatest.toUpperCase(), textX, unlockHeaderY, {
      size: 14,
      weight: 500,
      family: fonts.body,
      color: FAINT,
    });
    latestTrophies.forEach((entry, index) => {
      const cx = textX + 28;
      const cy = unlockFirstY + index * unlockGap;
      const image = trophyImages[index] ?? null;
      ctx.save();
      ctx.shadowColor = 'rgba(251, 191, 36, 0.45)';
      ctx.shadowBlur = 18;
      roundRect(ctx, cx - 26, cy - 26, 52, 52, 14);
      ctx.fillStyle = 'rgba(251, 191, 36, 0.1)';
      ctx.fill();
      ctx.restore();
      ctx.save();
      roundRect(ctx, cx - 26, cy - 26, 52, 52, 14);
      ctx.clip();
      if (image) {
        const scale = Math.max(52 / image.width, 52 / image.height);
        ctx.drawImage(
          image,
          cx - (image.width * scale) / 2,
          cy - (image.height * scale) / 2,
          image.width * scale,
          image.height * scale,
        );
      }
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.55)';
      ctx.lineWidth = 1.2;
      roundRect(ctx, cx - 26, cy - 26, 52, 52, 14);
      ctx.stroke();
      ctx.restore();
      drawText(ctx, entry.title, textX + 72, cy - 4, {
        size: 22,
        weight: 600,
        family: fonts.body,
        color: INK,
        maxWidth: textWidth - 84,
      });
      drawText(ctx, entry.gameName, textX + 72, cy + 20, {
        size: 15,
        family: fonts.body,
        color: FAINT,
        maxWidth: textWidth - 84,
      });
    });
  }

  // Footer band: a quiet translucent strip, never a loud block of colour.
  const footerTop = height - inset - footerH;
  ctx.save();
  roundRect(ctx, inset + 1, footerTop, width - inset * 2 - 2, footerH, 0);
  ctx.fillStyle = 'rgba(143, 199, 155, 0.08)';
  ctx.fill();
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = 'rgba(143, 199, 155, 0.24)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(inset + 1, footerTop);
  ctx.lineTo(width - inset - 1, footerTop);
  ctx.stroke();
  ctx.restore();
  drawText(ctx, footer, textX, footerTop + footerH / 2 + Math.round(footerSize * 0.36), {
    size: footerSize,
    weight: 500,
    family: fonts.body,
    color: DIM,
    maxWidth: width - textX * 2,
  });

  return canvas.encode('png');
}
