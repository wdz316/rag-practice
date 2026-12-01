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
import type { Player, Profile } from '@/types/player';

type SearchParams = Promise<{ player?: string }>;

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  const params = await searchParams;
  const requested = params?.player;
  const playerId =
    requested && Object.hasOwn(MOCK_PLAYERS, requested) ? requested : DEFAULT_PLAYER_ID;

  const player = MOCK_PLAYERS[playerId as keyof typeof MOCK_PLAYERS] as Player;
  const theme = getTheme();
  const profile = computeProfile(player) as Profile;
  const stats = deriveStats(player);
  const type = describeType(theme, profile);

  return (
    <div className="gi-stage">
      <CityBackdrop />
      <div className="gi-noise" aria-hidden="true" />

      <header className="gi-top">
        <div className="gi-top-inner">
          <a className="gi-brand" href="/" aria-label={`${theme.copy.brand} home`}>
            <BrandMark />
            <span className="gi-brand-text">
              <span className="gi-brand-name">{theme.copy.brand}</span>
              <span className="gi-brand-sub">{theme.copy.brandSub}</span>
            </span>
          </a>
          <div className="gi-top-right">
            <span className="gi-chip gi-chip--theme">
              <i className="gi-chip-dot" aria-hidden="true" />
              {theme.name}
            </span>
            <span className="gi-chip gi-chip--mock" title={theme.copy.mockNote}>
              <i className="gi-chip-dot" aria-hidden="true" />
              {theme.copy.mockBadge}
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
          <p>
            <strong style={{ color: 'var(--warn)', letterSpacing: '0.14em' }}>{theme.copy.mockBadge}</strong>{' '}
            — {theme.copy.mockNote} Profile derived from tag-weighted playtime, not from psychology:
            these numbers describe play patterns, not people. No rankings or global percentiles are
            produced. Steam login and live data arrive in Phase 6.
          </p>
          <span className="gi-footer-mark">
            {theme.copy.brand} · {theme.name} · prototype v0.1
          </span>
        </footer>
      </main>

      <MobileShareBar name={player.personaName} type={type} theme={theme} />
    </div>
  );
}
