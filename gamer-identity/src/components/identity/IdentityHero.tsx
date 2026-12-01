import { AvatarHex } from './AvatarHex';
import { ShareButton } from '@/components/share/ShareButton';
import { RadarChart } from '@/components/gaming-dna/RadarChart';
import { DIMENSIONS } from '@/domain/dimensions';
import { displayWidth, fill, formatNumber } from '@/domain/format';
import type { DimensionId, Player, Profile, ResolvedType, Theme } from '@/types/player';

type Props = {
  player: Player;
  profile: Profile;
  theme: Theme;
  type: ResolvedType | null;
  analyzedHours: number;
};

export function IdentityHero({ player, profile, theme, type, analyzedHours }: Props) {
  const { copy } = theme;
  const top = profile.topDimensions;
  const subtitle =
    type?.tagline ??
    (player.libraryVisibility === 'private'
      ? copy.privateLibrary
      : copy.insufficientProfile);

  return (
    <section className="gi-hero" aria-labelledby="gi-player-name">
      {/*
        Grid areas, not nesting, so mobile can promote the type title to
        full width without duplicating markup (see .gi-identity in globals.css).
      */}
      <div className="gi-identity">
        <AvatarHex
          name={player.personaName}
          avatarUrl={player.avatarUrl}
          level={player.steamLevel}
          theme={theme}
        />

        <div className="gi-headline">
          <span className="gi-kicker">{copy.identityKicker}</span>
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
              <span className="gi-typename">{copy.insufficientValue}</span>
            </div>
          )}

          <p className="gi-tagline">{subtitle}</p>

          <div className="gi-hero-actions">
            <ShareButton
              label={copy.shareCta}
              hint={copy.shareHint}
              shareTitle={copy.shareTitle}
              copied={copy.shareCopied}
              failed={copy.shareCopyFailed}
            />
            <span className="gi-hint">
              {analyzedHours > 0
                ? fill(copy.heroAnalyzed, {
                    hours: formatNumber(analyzedHours, theme.locale),
                    n: profile.basis.gamesAnalyzed,
                  })
                : copy.heroNoData}
            </span>
          </div>
        </div>
      </div>

      <aside className="gi-signature" aria-label={copy.signatureAria}>
        <div className="gi-signature-head">
          <span className="gi-signature-title">{copy.signatureTitle}</span>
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
            labels={theme.dimensionLabels}
            copy={copy.radar}
          />
        </div>
        <div className="gi-signature-rows">
          {top.length > 0 ? (
            top.map((dim) => (
              <div className="gi-signature-row" key={dim}>
                <span>{theme.dimensionLabels[dim]}</span>
                <b>{profile.scores[dim].score}</b>
              </div>
            ))
          ) : (
            <div className="gi-signature-row">
              <span>{copy.signatureProfile}</span>
              <b>{copy.signatureNA}</b>
            </div>
          )}
        </div>
      </aside>
    </section>
  );
}
