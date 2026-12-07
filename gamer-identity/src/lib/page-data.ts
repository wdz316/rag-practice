import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_PLAYER_ID, MOCK_PLAYERS } from '@/data/mock-player';
import { buildSignature } from '@/domain/signature';
import { getTheme } from '@/themes/registry';
import type { Locale, Player, Signature, Theme } from '@/types/player';

export type CardSize = 'wide' | 'square' | 'story';

export interface PageData {
  theme: Theme;
  player: Player;
  signature: Signature;
  isLive: boolean;
  importedOn: string | null;
  /** Value that round-trips through `?player=` and into the card URL. */
  playerParam: string;
}

/**
 * Real-account data, written by scripts/steam-live.mjs. The file is gitignored
 * (it is somebody's play history), so its absence is the normal state: the page
 * keeps serving the mock fixtures and labels them as mock.
 */
function loadLivePlayer(): { player: Player; generatedAt: string } | null {
  try {
    const file = join(process.cwd(), 'src/data/steam-live.local.json');
    const parsed = JSON.parse(readFileSync(file, 'utf8'));
    if (parsed?.player?.source !== 'steam') return null;
    return { player: parsed.player as Player, generatedAt: String(parsed.generatedAt ?? '') };
  } catch {
    return null;
  }
}

export function buildPageData(locale: Locale, requested?: string): PageData {
  const live = requested === 'live' ? loadLivePlayer() : null;
  const mockId =
    requested && Object.hasOwn(MOCK_PLAYERS, requested) ? requested : DEFAULT_PLAYER_ID;

  const player = (live?.player ?? MOCK_PLAYERS[mockId as keyof typeof MOCK_PLAYERS]) as Player;
  const theme = getTheme(undefined, locale);
  const signature = buildSignature(player, {
    // Live windows are counted from the import timestamp; fixtures fall back to
    // their newest recorded session so the demo does not age out.
    now: live?.generatedAt || undefined,
  }) as Signature;
  const importedOn = live?.generatedAt ? live.generatedAt.slice(0, 10) : null;

  return {
    theme,
    player,
    signature,
    isLive: player.source === 'steam',
    importedOn,
    playerParam: live ? 'live' : mockId,
  };
}

export function cardPath(size: CardSize, locale: Locale, playerParam: string): string {
  const query = new URLSearchParams({ player: playerParam, lang: locale });
  return `/api/card/${size}?${query.toString()}`;
}

/** The landing page. Keeps `?player=` so a fixture/live preview survives a language switch. */
export function homePath(locale: Locale, playerParam?: string): string {
  const base = locale === 'zh' ? '/zh' : '/';
  if (!playerParam || playerParam === DEFAULT_PLAYER_ID) return base;
  const query = new URLSearchParams({ player: playerParam });
  return `${base}?${query.toString()}`;
}

/** The full player profile, now a separate route from the landing page. */
export function profilePath(locale: Locale, playerParam: string): string {
  const base = locale === 'zh' ? '/zh/player' : '/player';
  if (!playerParam || playerParam === DEFAULT_PLAYER_ID) return base;
  const query = new URLSearchParams({ player: playerParam });
  return `${base}?${query.toString()}`;
}
