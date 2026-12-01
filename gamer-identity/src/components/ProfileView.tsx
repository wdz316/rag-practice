import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { IdentityHero } from '@/components/identity/IdentityHero';
import { KeyStats } from '@/components/stats/KeyStats';
import { GamingDna } from '@/components/gaming-dna/GamingDna';
import { FeaturedGames } from '@/components/featured-games/FeaturedGames';
import { Chronicle } from '@/components/achievements/Chronicle';
import { MobileShareBar } from '@/components/share/MobileShareBar';
import { BrandMark } from '@/components/ui/BrandMark';
import { CityBackdrop } from '@/components/ui/CityBackdrop';
import { DEFAULT_PLAYER_ID, MOCK_PLAYERS } from '@/data/mock-player';
import { computeProfile } from '@/domain/profile';
import { deriveStats } from '@/domain/stats';
import { describeType, getTheme } from '@/themes/registry';
import { formatDate, fill } from '@/domain/format';
import type { Locale, Player, Profile } from '@/types/player';

type SearchParams = Promise<{ player?: string }>;

/**
 * Real-account data, written by scripts/steam-live.mjs. The file is gitignored
 * (it is somebody's play history), so its absence is the normal state: the page
 * simply keeps serving the mock fixtures.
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

/**
 * The page body, shared by both languages. Language is a route (`/` and `/zh`)
 * rather than a query parameter, so the server can send the right <html lang>
 * and every screen-reader reads Chinese as Chinese instead of as English.
 */
export async function ProfileView({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const requested = params?.player;
  const live = requested === 'live' ? loadLivePlayer() : null;
  const playerId =
    requested && Object.hasOwn(MOCK_PLAYERS, requested) ? requested : DEFAULT_PLAYER_ID;

  const player = (live?.player ??
    MOCK_PLAYERS[playerId as keyof typeof MOCK_PLAYERS]) as Player;
  const theme = getTheme(undefined, locale);
  const { copy } = theme;
  const profile = computeProfile(player) as Profile;
  const stats = deriveStats(player);
  const type = describeType(theme, profile);
  const isLive = player.source === 'steam';
  const importedOn = live?.generatedAt ? live.generatedAt.slice(0, 10) : null;

  /** Same player, other language. Only `player` is carried across. */
  const hrefFor = (lang: Locale) => {
    const query = new URLSearchParams();
    if (isLive) query.set('player', 'live');
    else if (requested && Object.hasOwn(MOCK_PLAYERS, requested)) query.set('player', requested);
    const qs = query.toString();
    const base = lang === 'zh' ? '/zh' : '/';
    return qs ? `${base}?${qs}` : base;
  };

  return (
    <div className="gi-stage">
      <CityBackdrop />
      <div className="gi-noise" aria-hidden="true" />

      <header className="gi-top">
        <div className="gi-top-inner">
          <a
            className="gi-brand"
            href={hrefFor(theme.locale)}
            aria-label={`${copy.brand} ${copy.homeLabel}`}
          >
            <BrandMark />
            <span className="gi-brand-text">
              <span className="gi-brand-name">{copy.brand}</span>
              <span className="gi-brand-sub">{copy.brandSub}</span>
            </span>
          </a>
          <div className="gi-top-right">
            <div className="gi-lang" role="group" aria-label={copy.languageLabel}>
              <a
                href={hrefFor('en')}
                hrefLang="en"
                className={theme.locale === 'en' ? 'is-on' : undefined}
                aria-current={theme.locale === 'en' ? 'true' : undefined}
              >
                {copy.langEnglish}
              </a>
              <a
                href={hrefFor('zh')}
                hrefLang="zh-CN"
                className={theme.locale === 'zh' ? 'is-on' : undefined}
                aria-current={theme.locale === 'zh' ? 'true' : undefined}
              >
                {copy.langChinese}
              </a>
            </div>
            <span className="gi-chip gi-chip--theme">
              <i className="gi-chip-dot" aria-hidden="true" />
              {theme.name}
            </span>
            <span
              className={`gi-chip ${isLive ? 'gi-chip--live' : 'gi-chip--mock'}`}
              title={isLive ? copy.liveNote : copy.mockNote}
            >
              <i className="gi-chip-dot" aria-hidden="true" />
              {isLive ? copy.liveBadge : copy.mockBadge}
            </span>
          </div>
        </div>
      </header>

      <main className="gi-shell">
        <IdentityHero
          player={player}
          profile={profile}
          theme={theme}
          type={type}
          analyzedHours={Math.round(stats.totalPlaytimeMinutes / 60)}
        />

        <KeyStats stats={stats} theme={theme} libraryPrivate={player.libraryVisibility === 'private'} />

        <GamingDna profile={profile} theme={theme} />

        <FeaturedGames player={player} theme={theme} />

        <Chronicle player={player} theme={theme} />

        <footer className="gi-footer">
          {isLive ? (
            <p>
              <strong style={{ color: 'var(--accent)', letterSpacing: '0.14em' }}>
                {copy.liveBadge}
              </strong>{' '}
              — {copy.liveNote}
              {importedOn
                ? ` ${fill(copy.footerImported, {
                    date: formatDate(importedOn, theme.locale) ?? importedOn,
                  })}`
                : ''}{' '}
              {copy.footerDisclaimer}
            </p>
          ) : (
            <p>
              <strong style={{ color: 'var(--warn)', letterSpacing: '0.14em' }}>
                {copy.mockBadge}
              </strong>{' '}
              — {copy.mockNote} {copy.footerDisclaimer} {copy.footerMockTail}
            </p>
          )}
          <span className="gi-footer-mark">
            {copy.brand} · {theme.name} · {copy.footerMark}
          </span>
        </footer>
      </main>

      <MobileShareBar name={player.personaName} type={type} theme={theme} />
    </div>
  );
}
