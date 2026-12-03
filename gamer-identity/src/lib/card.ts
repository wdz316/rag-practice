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

function drawCover(
  ctx: SKRSContext2D,
  image: Image | null,
  name: string,
  x: number,
  y: number,
  w: number,
  h: number,
  font: string,
) {
  // Print-style plate: solid block, hard edge, bone border.
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
  ctx.shadowBlur = 34;
  ctx.shadowOffsetY = 18;
  ctx.fillStyle = '#0b0d0f';
  ctx.fillRect(x, y, w, h);
  ctx.restore();

  ctx.save();
  ctx.beginPath();
  ctx.rect(x, y, w, h);
  ctx.clip();
  if (image) {
    // object-fit: cover
    const scale = Math.max(w / image.width, h / image.height);
    const dw = image.width * scale;
    const dh = image.height * scale;
    ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
    gradient.addColorStop(0, '#171a1d');
    gradient.addColorStop(1, '#0b0d0f');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#d8ff3e';
    ctx.font = `700 ${Math.round(h * 0.16)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 1).toUpperCase(), x + w / 2, y + h / 2);
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = '#f4efe3';
  ctx.lineWidth = 3;
  ctx.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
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
    ctx.fillStyle = '#14171b';
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.fillStyle = '#d8ff3e';
    ctx.font = `700 ${Math.round(radius * 0.8)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, cx, cy + 2);
  }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = '#d8ff3e';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.stroke();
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
  ctx.fillStyle = options.color ?? '#e9edff';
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

/** Wraps by measured width, capped to `maxLines`; the last line gets an ellipsis. */
function wrapLines(
  ctx: SKRSContext2D,
  text: string,
  maxWidth: number,
  font: string,
  maxLines: number,
): string[] {
  ctx.save();
  ctx.font = font;
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
      continue;
    }
    if (current) lines.push(current);
    // A single word longer than the line (CJK has no spaces) is cut by glyph.
    let rest = word;
    while (ctx.measureText(rest).width > maxWidth && rest.length > 1) {
      let cut = rest.length - 1;
      while (cut > 1 && ctx.measureText(rest.slice(0, cut)).width > maxWidth) cut -= 1;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    current = rest;
    if (lines.length >= maxLines) break;
  }
  if (current && lines.length < maxLines) lines.push(current);
  if (lines.length > maxLines) lines.length = maxLines;
  if (lines.length === maxLines) {
    const last = lines[maxLines - 1];
    if (ctx.measureText(last).width > maxWidth || text.length > lines.join(' ').length) {
      let cut = last;
      while (cut.length > 1 && ctx.measureText(`${cut}…`).width > maxWidth) cut = cut.slice(0, -1);
      lines[maxLines - 1] = `${cut}…`;
    }
  }
  ctx.restore();
  return lines;
}

function initialsOf(name: string): string {
  const clean = String(name ?? '').trim();
  if (!clean) return '??';
  const parts = clean.split(/\s+/).filter(Boolean);
  if (parts.length === 1) return Array.from(parts[0]).slice(0, 2).join('').toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

/** Registration crosses in the margins: a printed sheet, not a UI card. */
function drawMark(
  ctx: SKRSContext2D,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x - size, y);
  ctx.lineTo(x + size, y);
  ctx.moveTo(x, y - size);
  ctx.lineTo(x, y + size);
  ctx.stroke();
  ctx.restore();
}

type StatBlock = { value: string; label: string; color: string };

/** Four hard numbers, printed like a box score rather than a progress bar. */
function drawStats(
  ctx: SKRSContext2D,
  stats: StatBlock[],
  x: number,
  baseline: number,
  width: number,
  valueSize: number,
  labelSize: number,
  fonts: { display: string; body: string },
) {
  if (stats.length === 0) return;
  const gap = 18;
  const column = (width - gap * (stats.length - 1)) / stats.length;
  stats.forEach((stat, index) => {
    const columnX = x + index * (column + gap);
    drawText(ctx, stat.value, columnX, baseline, {
      size: valueSize,
      weight: 700,
      family: fonts.display,
      color: stat.color,
      maxWidth: column,
    });
    drawText(ctx, stat.label.toUpperCase(), columnX, baseline + labelSize + 16, {
      size: labelSize,
      weight: 500,
      family: fonts.body,
      color: 'rgba(244, 239, 227, 0.52)',
      maxWidth: column,
    });
  });
}

/**
 * Draws one card. Returns null when there is no identity to show: an
 * insufficient profile must not produce a highlight card.
 */
export async function renderCard(
  data: PageData,
  size: CardSize,
): Promise<Buffer | null> {
  const { theme, player, signature, isLive, importedOn } = data;
  const { identity, arcs, analysis, signatureGames, trophies } = signature;
  if (identity.kind === 'none' || arcs.length === 0) return null;

  const { copy, titles, arcs: arcCopy } = theme;
  const locale = theme.locale;
  const fonts = pickFonts(locale);
  const dims = CARD_SIZES[size];
  const width = dims.width;
  const height = dims.height;
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext('2d');

  const acid = theme.tokens['--accent'] ?? '#d8ff3e';
  const bone = '#f4efe3';
  const gold = theme.tokens['--gold'] ?? '#f2c14e';
  const title = titles[identity.titleId] ?? titles.INSUFFICIENT;
  const initials = initialsOf(player.personaName);

  // Ink-black sheet with two tinted glows, then a light grain so the PNG does
  // not read as a flat vector template.
  ctx.fillStyle = '#08090b';
  ctx.fillRect(0, 0, width, height);
  const glowA = arcs[0] ? theme.arcColors[arcs[0].id] : acid;
  const glowB = arcs[1] ? theme.arcColors[arcs[1].id] : theme.tokens['--accent-2'] ?? '#ff4d2e';
  const leftGlow = ctx.createRadialGradient(0, 0, 20, 0, 0, width * 0.9);
  leftGlow.addColorStop(0, `${glowA}1f`);
  leftGlow.addColorStop(1, 'transparent');
  ctx.fillStyle = leftGlow;
  ctx.fillRect(0, 0, width, height);
  const rightGlow = ctx.createRadialGradient(width, 0, 20, width, 0, width * 0.7);
  rightGlow.addColorStop(0, `${glowB}24`);
  rightGlow.addColorStop(1, 'transparent');
  ctx.fillStyle = rightGlow;
  ctx.fillRect(0, 0, width, height);

  ctx.save();
  ctx.fillStyle = 'rgba(244, 239, 227, 0.05)';
  for (let i = 0; i < 1100; i += 1) {
    const a = Math.sin(i * 127.1) * 43758.5453;
    const b = Math.sin(i * 311.7) * 24634.6345;
    const gx = (a - Math.floor(a)) * width;
    const gy = (b - Math.floor(b)) * height;
    ctx.fillRect(gx, gy, 1, 1);
  }
  ctx.restore();

  drawMark(ctx, 30, 30, 7, 'rgba(244, 239, 227, 0.32)');
  drawMark(ctx, width - 30, 30, 7, 'rgba(244, 239, 227, 0.32)');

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
    { value: formatNumber(totalHours, locale), label: copy.statHoursLabel, color: bone },
    { value: String(analysis.analysedGames), label: copy.statGamesLabel, color: bone },
  ];
  if (trophies.available) {
    stats.push({
      value: formatNumber(trophies.unlocked, locale),
      label: copy.statAchievementsLabel,
      color: acid,
    });
  }
  if (trophies.perfect.length > 0) {
    stats.push({
      value: String(trophies.perfect.length),
      label: copy.statPerfectLabel,
      color: gold,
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

  // Per-format composition. Text always occupies the left or lower band; the
  // covers are printed at an angle and never squeezed into a grid.
  let textX = 56;
  let textWidth = 690;
  let headerBrandY = 58;
  let headerSubY = 84;
  let nameX = 154;
  let nameY = 158;
  let nameSize = 34;
  let avatar: { cx: number; cy: number; r: number } | null = { cx: 98, cy: 168, r: 38 };
  let titleFirst = 252;
  let titleMax = 76;
  let titleLead = 72;
  let statsValue = 32;
  let statsLabel = 9;
  let footerH = 56;
  let footerSize = 15;
  let unlockHeaderY = 0;
  let unlockFirstY = 0;
  let unlockGap = 0;
  let tiles: { x: number; y: number; w: number; h: number; angle: number }[] = [];

  if (size === 'wide') {
    tiles = [
      { x: 800, y: 90, w: 310, h: 172, angle: -3.5 },
      { x: 878, y: 262, w: 288, h: 160, angle: 3 },
      { x: 772, y: 402, w: 300, h: 164, angle: -2 },
    ];
  } else if (size === 'square') {
    textX = 64;
    textWidth = 952;
    headerBrandY = 62;
    headerSubY = 88;
    avatar = { cx: 112, cy: 558, r: 44 };
    nameX = 170;
    nameY = 550;
    nameSize = 36;
    titleFirst = 676;
    titleMax = 92;
    titleLead = 86;
    statsValue = 40;
    statsLabel = 10;
    footerH = 72;
    footerSize = 16;
    tiles = [
      { x: 40, y: 150, w: 380, h: 214, angle: -3 },
      { x: 362, y: 132, w: 360, h: 202, angle: 2 },
      { x: 682, y: 158, w: 360, h: 202, angle: -2 },
    ];
    const scrim = ctx.createLinearGradient(0, 360, 0, 560);
    scrim.addColorStop(0, 'rgba(8, 9, 11, 0)');
    scrim.addColorStop(1, '#08090b');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 360, width, 200);
  } else {
    textX = 72;
    textWidth = 936;
    headerBrandY = 84;
    headerSubY = 112;
    avatar = { cx: 126, cy: 1108, r: 52 };
    nameX = 192;
    nameY = 1100;
    nameSize = 46;
    titleFirst = 1246;
    titleMax = 100;
    titleLead = 94;
    statsValue = 48;
    statsLabel = 12;
    footerH = 80;
    footerSize = 18;
    unlockHeaderY = 1612;
    unlockFirstY = 1662;
    unlockGap = 64;
    tiles = [
      { x: 36, y: 200, w: 470, h: 264, angle: -2.5 },
      { x: 540, y: 250, w: 480, h: 270, angle: 2.5 },
      { x: 80, y: 492, w: 480, h: 270, angle: 2 },
      { x: 600, y: 560, w: 440, h: 248, angle: -2 },
    ];
    const scrim = ctx.createLinearGradient(0, 780, 0, 1060);
    scrim.addColorStop(0, 'rgba(8, 9, 11, 0)');
    scrim.addColorStop(1, '#08090b');
    ctx.fillStyle = scrim;
    ctx.fillRect(0, 780, width, 280);
  }

  // Cover plates, rotated around their centre.
  tiles.forEach((tile, index) => {
    const game = covers[index];
    if (!game) return;
    ctx.save();
    ctx.translate(tile.x + tile.w / 2, tile.y + tile.h / 2);
    ctx.rotate((tile.angle * Math.PI) / 180);
    drawCover(ctx, images[index] ?? null, game.name, -tile.w / 2, -tile.h / 2, tile.w, tile.h, fonts.body);
    ctx.restore();
  });

  // Header: brand left, import date right.
  drawText(ctx, copy.brand.toUpperCase(), textX, headerBrandY, {
    size: size === 'story' ? 24 : 20,
    weight: 700,
    family: fonts.display,
    color: bone,
  });
  drawText(ctx, copy.brandSub.toUpperCase(), textX, headerSubY, {
    size: size === 'story' ? 14 : 12,
    weight: 500,
    family: fonts.body,
    color: 'rgba(244, 239, 227, 0.5)',
  });
  if (importedOn) {
    drawText(ctx, dateText.toUpperCase(), width - 56, headerBrandY, {
      size: size === 'story' ? 16 : 13,
      weight: 500,
      family: fonts.body,
      color: acid,
      align: 'right',
      maxWidth: width * 0.5,
    });
  }

  if (avatar) drawAvatar(ctx, avatarImage, initials, avatar.cx, avatar.cy, avatar.r, fonts.body);
  drawText(ctx, player.personaName, nameX, nameY, {
    size: nameSize,
    weight: 700,
    family: fonts.display,
    color: bone,
    maxWidth: textWidth - (nameX - textX),
  });

  // Identity title: bone, tight, uppercase in English, split into words so it
  // can be set at poster scale instead of shrinking to fit one line.
  const rawTitle = locale === 'en' ? title.name.toUpperCase() : title.name;
  const words = rawTitle.split(/\s+/).filter(Boolean);
  let titleLines = [rawTitle];
  if (words.length > 1) {
    const single = fitFont(ctx, rawTitle, textWidth, titleMax, 30, 700, fonts.display);
    if (single < titleMax * 0.86) titleLines = words;
  }
  const titleSize = Math.min(
    titleMax,
    ...titleLines.map((line) => fitFont(ctx, line, textWidth, titleMax, 30, 700, fonts.display)),
  );
  const lead = Math.round(Math.min(titleLead, titleSize * 0.96));
  titleLines.forEach((line, index) => {
    drawText(ctx, line, textX, titleFirst + index * lead, {
      size: titleSize,
      weight: 700,
      family: fonts.display,
      color: bone,
      maxWidth: textWidth,
    });
  });
  const titleBottom = titleFirst + (titleLines.length - 1) * lead;
  const barY = titleBottom + Math.round(titleSize * 0.34);
  ctx.save();
  ctx.fillStyle = acid;
  ctx.fillRect(textX, barY, Math.round(titleSize * 0.86), Math.max(7, Math.round(titleSize * 0.1)));
  ctx.restore();

  const arcY = barY + Math.round(titleSize * 0.72) + 26;
  drawText(ctx, arcLine, textX, arcY, {
    size: fitFont(ctx, arcLine, textWidth, size === 'story' ? 26 : size === 'square' ? 23 : 20, 15, 500, fonts.body),
    weight: 500,
    family: fonts.body,
    color: 'rgba(244, 239, 227, 0.74)',
    maxWidth: textWidth,
  });

  // Same three-colour strip as the page, proportional to the real shares.
  const stripY = arcY + (size === 'story' ? 16 : 13);
  const stripWidth = Math.min(textWidth, size === 'wide' ? 500 : 640);
  const topArcs = arcs.slice(0, 3);
  const shareSum = topArcs.reduce((sum, arc) => sum + arc.share, 0) || 1;
  let cursor = textX;
  topArcs.forEach((arc) => {
    const bar = Math.max(8, (arc.share / shareSum) * stripWidth - 8);
    ctx.fillStyle = theme.arcColors[arc.id];
    ctx.fillRect(cursor, stripY, bar, 5);
    cursor += bar + 8;
  });

  const statsBaseline = stripY + (size === 'story' ? 96 : size === 'square' ? 78 : 68);
  drawStats(ctx, stats, textX, statsBaseline, textWidth, statsValue, statsLabel, fonts);

  if (trophyLine) {
    drawText(ctx, trophyLine, textX, statsBaseline + statsLabel + 16 + (size === 'story' ? 44 : 34), {
      size: size === 'story' ? 20 : 16,
      weight: 600,
      family: fonts.body,
      color: gold,
      maxWidth: textWidth,
    });
  }

  // Story cards carry three named unlocks: the proof behind the number.
  if (size === 'story' && latestTrophies.length > 0) {
    drawText(ctx, copy.vaultLatest.toUpperCase(), textX, unlockHeaderY, {
      size: 14,
      weight: 500,
      family: fonts.body,
      color: 'rgba(244, 239, 227, 0.5)',
    });
    latestTrophies.forEach((entry, index) => {
      const cx = textX + 24;
      const cy = unlockFirstY + index * unlockGap;
      const image = trophyImages[index] ?? null;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      if (image) {
        const scale = Math.max(44 / image.width, 44 / image.height);
        ctx.drawImage(
          image,
          cx - (image.width * scale) / 2,
          cy - (image.height * scale) / 2,
          image.width * scale,
          image.height * scale,
        );
      } else {
        ctx.fillStyle = 'rgba(242, 193, 78, 0.16)';
        ctx.fillRect(cx - 22, cy - 22, 44, 44);
      }
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = 'rgba(242, 193, 78, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 22, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      drawText(ctx, entry.title, textX + 62, cy - 1, {
        size: 20,
        weight: 600,
        family: fonts.body,
        color: bone,
        maxWidth: textWidth - 72,
      });
      drawText(ctx, entry.gameName, textX + 62, cy + 21, {
        size: 14,
        family: fonts.body,
        color: 'rgba(244, 239, 227, 0.5)',
        maxWidth: textWidth - 72,
      });
    });
  }

  // Acid footer band: the one loud block, carrying only already-public facts.
  const footerTop = height - footerH;
  ctx.fillStyle = acid;
  ctx.fillRect(0, footerTop, width, footerH);
  drawText(ctx, footer, textX, footerTop + footerH / 2 + Math.round(footerSize * 0.36), {
    size: footerSize,
    weight: 500,
    family: fonts.body,
    color: '#0a0b05',
    maxWidth: width - textX * 2,
  });

  return canvas.encode('png');
}
