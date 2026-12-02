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

function families(): Set<string> {
  return new Set(GlobalFonts.families.map((entry) => entry.family));
}

export function pickFonts(locale: Locale): { display: string; body: string } {
  const available = families();
  const latin = LATIN_FAMILIES.find((family) => available.has(family)) ?? 'sans-serif';
  if (locale === 'en') return { display: latin, body: latin };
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

function roundedRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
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
  ctx.save();
  roundedRect(ctx, x, y, w, h, 10);
  ctx.clip();
  if (image) {
    // object-fit: cover
    const scale = Math.max(w / image.width, h / image.height);
    const dw = image.width * scale;
    const dh = image.height * scale;
    ctx.drawImage(image, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  } else {
    const gradient = ctx.createLinearGradient(x, y, x + w, y + h);
    gradient.addColorStop(0, '#141b35');
    gradient.addColorStop(1, '#28123a');
    ctx.fillStyle = gradient;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = 'rgba(233, 237, 255, 0.55)';
    ctx.font = `600 ${Math.round(h * 0.14)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name.slice(0, 1).toUpperCase(), x + w / 2, y + h / 2);
  }
  ctx.restore();

  ctx.save();
  ctx.strokeStyle = 'rgba(233, 237, 255, 0.18)';
  ctx.lineWidth = 1;
  roundedRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 10);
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
    ctx.fillStyle = '#1a2244';
    ctx.fillRect(cx - radius, cy - radius, radius * 2, radius * 2);
    ctx.fillStyle = '#9aa4c9';
    ctx.font = `600 ${Math.round(radius * 0.8)}px ${font}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials, cx, cy + 2);
  }
  ctx.restore();
  ctx.save();
  ctx.strokeStyle = 'rgba(34, 224, 255, 0.7)';
  ctx.lineWidth = 2;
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

  const title = titles[identity.titleId] ?? titles.INSUFFICIENT;
  const initials = initialsOf(player.personaName);

  // Background: deep base + two glows tinted by the top arcs.
  const base = ctx.createLinearGradient(0, 0, width, height);
  base.addColorStop(0, '#04060f');
  base.addColorStop(0.55, '#070b1b');
  base.addColorStop(1, '#0c0618');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, width, height);

  const glowA = arcs[0] ? theme.arcColors[arcs[0].id] : '#22e0ff';
  const glowB = arcs[1] ? theme.arcColors[arcs[1].id] : '#8b5cf6';
  const glow = ctx.createRadialGradient(width * 0.15, height * 0.2, 10, width * 0.15, height * 0.2, width * 0.7);
  glow.addColorStop(0, `${glowA}33`);
  glow.addColorStop(1, 'transparent');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  const glow2 = ctx.createRadialGradient(width * 0.9, height * 0.85, 10, width * 0.9, height * 0.85, width * 0.6);
  glow2.addColorStop(0, `${glowB}26`);
  glow2.addColorStop(1, 'transparent');
  ctx.fillStyle = glow2;
  ctx.fillRect(0, 0, width, height);

  // A thin arc-coloured frame: four corner brackets, no full border.
  const bracket = Math.round(width * 0.026);
  ctx.save();
  ctx.lineWidth = 2;
  ctx.strokeStyle = `${glowA}88`;
  ctx.beginPath();
  ctx.moveTo(26, 26 + bracket);
  ctx.lineTo(26, 26);
  ctx.lineTo(26 + bracket, 26);
  ctx.moveTo(width - 26 - bracket, 26);
  ctx.lineTo(width - 26, 26);
  ctx.lineTo(width - 26, 26 + bracket);
  ctx.stroke();
  ctx.strokeStyle = `${glowB}77`;
  ctx.beginPath();
  ctx.moveTo(26, height - 26 - bracket);
  ctx.lineTo(26, height - 26);
  ctx.lineTo(26 + bracket, height - 26);
  ctx.moveTo(width - 26 - bracket, height - 26);
  ctx.lineTo(width - 26, height - 26);
  ctx.lineTo(width - 26, height - 26 - bracket);
  ctx.stroke();
  ctx.restore();

  const covers = signatureGames.slice(0, 4);
  const images = await Promise.all(covers.map((game) => fetchImage(game.coverUrl)));
  const avatarImage = await fetchImage(player.avatarUrl);
  const latestTrophies = trophies.latest.slice(0, 3);
  const trophyImages = await Promise.all(
    latestTrophies.map((entry) => fetchImage(entry.icon ?? null)),
  );

  const arcLine = arcs
    .slice(0, 3)
    .map((arc) => `${arcCopy[arc.id]?.name ?? arc.id} ${Math.round(arc.share * 100)}%`)
    .join(' · ');
  const totalHours = Math.round(analysis.totalHours);
  const hoursText = fill(copy.arcHours, {
    hours: formatNumber(totalHours, locale),
  });
  const gamesText = fill(copy.posterGames, { n: analysis.analysedGames });
  const recordParts = [hoursText, gamesText];
  if (trophies.available) {
    recordParts.push(
      fill(copy.posterAchievements, { n: formatNumber(trophies.unlocked, locale) }),
    );
    if (trophies.perfect.length > 0) {
      recordParts.push(
        trophies.perfect.length === 1
          ? copy.posterPerfectOne
          : fill(copy.posterPerfect, { n: trophies.perfect.length }),
      );
    }
  } else if (signature.completion.available) {
    recordParts.push(
      fill(copy.posterCompletion, { percent: signature.completion.percent ?? 0 }),
    );
  }
  const records = recordParts.join(' · ');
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

  // Layout per aspect ratio.
  let textX = 64;
  let nameY = 0;
  let titleY = 0;
  let arcY = 0;
  let recordsY = 0;
  let nameSize = 0;
  let titleSize = 0;
  let arcSize = 0;
  let recordsSize = 0;
  let avatar: { cx: number; cy: number; r: number } | null = null;
  let textWidth = width - 128;

  if (size === 'wide') {
    textX = 64;
    textWidth = 660;
    avatar = { cx: 112, cy: 196, r: 42 };
    nameY = 212;
    titleY = 336;
    arcY = 402;
    recordsY = 468;
    nameSize = 52;
    titleSize = 68;
    arcSize = 24;
    recordsSize = 22;

    const tiles = [
      { x: 820, y: 66, w: 318, h: 180 },
      { x: 900, y: 238, w: 280, h: 158 },
      { x: 772, y: 388, w: 300, h: 170 },
    ];
    tiles.forEach((tile, index) => {
      const game = covers[index];
      if (!game) return;
      drawCover(ctx, images[index] ?? null, game.name, tile.x, tile.y, tile.w, tile.h, fonts.body);
    });
    // Blend the collage into the poster.
    const blend = ctx.createLinearGradient(width * 0.58, 0, width * 0.78, 0);
    blend.addColorStop(0, '#05070f');
    blend.addColorStop(0.7, 'rgba(5,7,15,0.55)');
    blend.addColorStop(1, 'rgba(5,7,15,0)');
    ctx.fillStyle = blend;
    ctx.fillRect(width * 0.55, 0, width * 0.45, height);
  } else if (size === 'square') {
    textX = 68;
    textWidth = width - 136;
    avatar = null;
    nameY = 486;
    titleY = 620;
    arcY = 700;
    recordsY = 770;
    nameSize = 50;
    titleSize = 76;
    arcSize = 26;
    recordsSize = 24;

    const tiles = [
      { x: -30, y: 70, w: 420, h: 236 },
      { x: 350, y: 30, w: 400, h: 225 },
      { x: 720, y: 90, w: 420, h: 236 },
    ];
    tiles.forEach((tile, index) => {
      const game = covers[index];
      if (!game) return;
      drawCover(ctx, images[index] ?? null, game.name, tile.x, tile.y, tile.w, tile.h, fonts.body);
    });
    const blend = ctx.createLinearGradient(0, 250, 0, 520);
    blend.addColorStop(0, 'rgba(5,7,15,0)');
    blend.addColorStop(1, '#05070f');
    ctx.fillStyle = blend;
    ctx.fillRect(0, 250, width, 300);

    drawAvatar(ctx, avatarImage, initials, textX + 46, 470, 34, fonts.body);
    drawText(ctx, player.personaName, textX + 100, 486, {
      size: 36,
      weight: 600,
      family: fonts.display,
      color: '#e9edff',
      maxWidth: width - textX * 2 - 110,
    });
  } else {
    // story 1080 × 1920
    textX = 72;
    textWidth = width - 144;
    avatar = null;
    nameY = 1006;
    titleY = 1128;
    arcY = 1296;
    recordsY = 1352;
    nameSize = 58;
    titleSize = 112;
    arcSize = 34;
    recordsSize = 30;

    const tiles = [
      { x: 40, y: 180, w: 470, h: 264 },
      { x: 550, y: 260, w: 490, h: 275 },
      { x: 80, y: 500, w: 490, h: 275 },
      { x: 600, y: 600, w: 440, h: 248 },
    ];
    tiles.forEach((tile, index) => {
      const game = covers[index];
      if (!game) return;
      drawCover(ctx, images[index] ?? null, game.name, tile.x, tile.y, tile.w, tile.h, fonts.body);
    });
    const blend = ctx.createLinearGradient(0, 820, 0, 1080);
    blend.addColorStop(0, 'rgba(5,7,15,0)');
    blend.addColorStop(1, '#05070f');
    ctx.fillStyle = blend;
    ctx.fillRect(0, 820, width, 300);

    drawAvatar(ctx, avatarImage, initials, textX + 52, 990, 40, fonts.body);
    drawText(ctx, player.personaName, textX + 114, 1006, {
      size: 46,
      weight: 600,
      family: fonts.display,
      color: '#e9edff',
      maxWidth: width - textX * 2 - 130,
    });
  }

  // Header mark
  if (size === 'square') {
    // The collage bleeds off the top edge, so the mark needs its own plate to
    // stay legible against cover art.
    ctx.save();
    ctx.fillStyle = 'rgba(4, 6, 15, 0.72)';
    roundedRect(ctx, textX - 14, 44, 330, 78, 10);
    ctx.fill();
    ctx.restore();
  }
  drawText(ctx, copy.brand, textX, size === 'story' ? 96 : 76, {
    size: size === 'story' ? 26 : 22,
    weight: 700,
    family: fonts.display,
    color: 'rgba(233,237,255,0.72)',
  });
  drawText(ctx, copy.brandSub, textX, size === 'story' ? 126 : 102, {
    size: size === 'story' ? 16 : 14,
    family: fonts.body,
    color: 'rgba(154,164,201,0.8)',
  });

  if (avatar) drawAvatar(ctx, avatarImage, initials, avatar.cx, avatar.cy, avatar.r, fonts.body);

  // Name (unless already drawn in the square/story block)
  if (size === 'wide') {
    drawText(ctx, player.personaName, textX + 120, nameY, {
      size: fitFont(ctx, player.personaName, textWidth - 120, nameSize, 30, 700, fonts.display),
      weight: 700,
      family: fonts.display,
      color: '#e9edff',
      maxWidth: textWidth - 120,
    });
  }

  // Identity title with an accent gradient that spans the actual glyphs.
  const titleFont = fitFont(ctx, title.name, textWidth, titleSize, 40, 700, fonts.display);
  ctx.save();
  ctx.font = `700 ${titleFont}px ${fonts.display}`;
  const titleWidth = Math.min(textWidth, ctx.measureText(title.name).width);
  ctx.restore();
  const titleGradient = ctx.createLinearGradient(textX, titleY - titleFont, textX + titleWidth, titleY);
  titleGradient.addColorStop(0, '#ffffff');
  titleGradient.addColorStop(0.52, glowA);
  titleGradient.addColorStop(1, glowB);
  drawText(ctx, title.name, textX, titleY, {
    size: titleFont,
    weight: 700,
    family: fonts.display,
    color: titleGradient,
    maxWidth: textWidth,
  });

  drawText(ctx, arcLine, textX, arcY, {
    size: fitFont(ctx, arcLine, textWidth, arcSize, 18, 500, fonts.body),
    weight: 500,
    family: fonts.body,
    color: 'rgba(233,237,255,0.82)',
    maxWidth: textWidth,
  });

  // Shares as three real bars, same numbers as the line above.
  const stripWidth = Math.min(textWidth, size === 'wide' ? 520 : 640);
  const topArcs = arcs.slice(0, 3);
  const shareSum = topArcs.reduce((sum, arc) => sum + arc.share, 0) || 1;
  let cursor = textX;
  topArcs.forEach((arc) => {
    const bar = Math.max(8, (arc.share / shareSum) * stripWidth - 8);
    ctx.save();
    ctx.fillStyle = theme.arcColors[arc.id];
    ctx.globalAlpha = 0.9;
    roundedRect(ctx, cursor, arcY + 14, bar, 5, 2.5);
    ctx.fill();
    ctx.restore();
    cursor += bar + 8;
  });

  drawText(ctx, records, textX, recordsY, {
    size: recordsSize,
    family: fonts.body,
    color: 'rgba(154,164,201,0.9)',
    maxWidth: textWidth,
  });

  if (trophyLine) {
    drawText(ctx, trophyLine, textX, recordsY + (size === 'wide' ? 40 : 44), {
      size: size === 'wide' ? 20 : 24,
      weight: 600,
      family: fonts.body,
      color: '#f5c451',
      maxWidth: textWidth,
    });
  }

  // Tagline: the one human sentence behind the title. Only when there is room.
  if (size !== 'wide') {
    const taglineSize = size === 'square' ? 26 : 36;
    const taglineFont = `400 ${taglineSize}px ${fonts.body}`;
    const startY = size === 'square' ? 862 : 1478;
    wrapLines(ctx, title.tagline, textWidth, taglineFont, 3).forEach((line, index) => {
      drawText(ctx, line, textX, startY + index * Math.round(taglineSize * 1.45), {
        size: taglineSize,
        family: fonts.body,
        color: 'rgba(233,237,255,0.72)',
      });
    });
  }

  // Story cards have room for the latest unlocks: icon, exact Steam name and
  // the game it came from. Names are truncated, never rewritten.
  if (size === 'story' && latestTrophies.length > 0) {
    drawText(ctx, copy.vaultLatest, textX, 1600, {
      size: 16,
      family: fonts.body,
      color: 'rgba(154,164,201,0.85)',
    });
    latestTrophies.forEach((entry, index) => {
      const cx = textX + 24;
      const cy = 1654 + index * 70;
      const image = trophyImages[index] ?? null;
      ctx.save();
      ctx.beginPath();
      ctx.arc(cx, cy, 23, 0, Math.PI * 2);
      ctx.closePath();
      ctx.clip();
      if (image) {
        const scale = Math.max(46 / image.width, 46 / image.height);
        ctx.drawImage(
          image,
          cx - (image.width * scale) / 2,
          cy - (image.height * scale) / 2,
          image.width * scale,
          image.height * scale,
        );
      } else {
        ctx.fillStyle = 'rgba(245,196,81,0.14)';
        ctx.fillRect(cx - 23, cy - 23, 46, 46);
      }
      ctx.restore();
      ctx.save();
      ctx.strokeStyle = 'rgba(245,196,81,0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(cx, cy, 23, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      drawText(ctx, entry.title, textX + 62, cy - 2, {
        size: 20,
        weight: 600,
        family: fonts.body,
        color: 'rgba(233,237,255,0.9)',
        maxWidth: textWidth - 72,
      });
      drawText(ctx, entry.gameName, textX + 62, cy + 20, {
        size: 14,
        family: fonts.body,
        color: 'rgba(154,164,201,0.75)',
        maxWidth: textWidth - 72,
      });
    });
  }

  // Footer
  drawText(ctx, footer, textX, height - (size === 'story' ? 72 : 44), {
    size: size === 'story' ? 20 : 17,
    family: fonts.body,
    color: 'rgba(154,164,201,0.72)',
    maxWidth: width - textX * 2,
  });

  return canvas.encode('png');
}
