import { AvatarHex } from './AvatarHex';
import { ShareButton } from '@/components/share/ShareButton';
import { RadarChart } from '@/components/gaming-dna/RadarChart';
import { DIMENSIONS } from '@/domain/dimensions';
import { displayWidth, formatNumber } from '@/domain/format';
import type { DimensionId, Player, Profile, ResolvedType, Theme } from '@/types/player';

type Props = {
  player: Player;
  profile: Profile;
  theme: Theme;
  type: ResolvedType | null;
  analyzedHours: number;
};

export function IdentityHero({ player, profile, theme, type, analyzedHours }: Props) {
  const top = profile.topDimensions;
  const subtitle =
    type?.tagline ??
    (player.libraryVisibility === 'private'
      ? theme.copy.privateLibrary
      : theme.copy.insufficientProfile);

  return (
    <section className="gi-hero" aria-labelledby="gi-player-name">
      {/*
        Grid areas, not nesting, so mobile can promote the type title to
        full width without duplicating markup (see .gi-identity in globals.css).
      */}
      <div className="gi-identity">
        <AvatarHex name={player.personaName} avatarUrl={player.avatarUrl} level={player.steamLevel} />

        <div className="gi-headline">
          <span className="gi-kicker">{theme.copy.identityKicker}</span>
          <h1
            className={`gi-name${displayWidth(player.personaName) > 12 ? ' gi-name--long' : ''}`}
            id="gi-player-name"
          >
            {player.personaName}
          </h1>
        </div>

        <div className="gi-hero-text">
          {type ? (
            <div className="gi-typeplate">
              <span className="gi-typename">{type.name}</span>
            </div>
          ) : (
            <div className="gi-typeplate">
              <span className="gi-typename">{theme.copy.insufficientValue}</span>
            </div>
          )}

          <p className="gi-tagline">{subtitle}</p>

          <div className="gi-hero-actions">
            <ShareButton label={theme.copy.shareCta} hint={theme.copy.shareHint} />
            <span className="gi-hint">
              {analyzedHours > 0
                ? `${formatNumber(analyzedHours)} h analysed · ${profile.basis.gamesAnalyzed} public titles`
                : 'no public data to analyse'}
            </span>
          </div>
        </div>
      </div>

      <aside className="gi-signature" aria-label="Profile signature">
        <div className="gi-signature-head">
          <span className="gi-signature-title">Signature</span>
          <span className="gi-signature-code">ID/{profile.fingerprint.slice(0, 6).toUpperCase()}</span>
        </div>
        <div className="gi-signature-chart">
          <RadarChart
            scores={profile.scores}
            order={DIMENSIONS as DimensionId[]}
            size={260}
            showLabels={false}
            strokeWidth={1.6}
            idPrefix="sig"
          />
        </div>
        <div className="gi-signature-rows">
          {top.length > 0 ? (
            top.map((dim) => (
              <div className="gi-signature-row" key={dim}>
                <span>{profile.scores[dim].label}</span>
                <b>{profile.scores[dim].score}</b>
              </div>
            ))
          ) : (
            <div className="gi-signature-row">
              <span>Profile</span>
              <b>N/A</b>
            </div>
          )}
        </div>
      </aside>
    </section>
  );
}
