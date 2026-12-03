import type { CSSProperties } from 'react';
import { PlayerAvatar } from './identity/PlayerAvatar';
import { GameArt } from './ui/GameArt';
import { Icon } from './ui/Icon';
import { ShareLauncher } from './share/ShareLauncher';
import { fill, formatDate, formatNumber, formatPlaytime } from '@/domain/format';
import { buildShareStats } from '@/domain/share';
import type { PageData } from '@/lib/page-data';

type Props = { data: PageData; cardUrls: Record<'wide' | 'square' | 'story', string> | null };

/**
 * The first screen: one featured game as the artwork, the player card beside it,
 * and the collection rail under that. Every number is a recorded hour or an
 * achievement total; the ring is achievement completion, not a personality
 * score.
 */
export function PosterHero({ data, cardUrls }: Props) {
  const { theme, player, signature, isLive, importedOn } = data;
  const { copy, titles, arcs: arcCopy } = theme;
  const { identity, arcs, analysis, signatureGames, trophies } = signature;
  const hasIdentity = identity.kind !== 'none' && arcs.length > 0;
  const title = titles[identity.titleId] ?? titles.INSUFFICIENT;
  const importedLabel = importedOn ? formatDate(importedOn, theme.locale) : null;
  const noIdentityLine =
    player.libraryVisibility === 'private'
      ? copy.privateLibrary
      : fill(copy.posterNoArcLine, {
          hours: formatNumber(Math.round(analysis.totalHours), theme.locale),
        });

  const featured = signatureGames[0] ?? null;
  const featuredRecord = featured
    ? player.games.find((game) => game.appId === featured.appId) ?? null
    : null;
  const featuredArc = featured?.arcs[0] ?? null;
  const featuredArcCopy = featuredArc ? arcCopy[featuredArc.id] : null;
  const featuredCompletion =
    featuredRecord?.achievementsTotal && featuredRecord.achievementsTotal > 0
      ? Math.round(
          ((featuredRecord.achievementsUnlocked ?? 0) / featuredRecord.achievementsTotal) * 100,
        )
      : null;

  const collection = signatureGames.slice(0, 4);
  const collectionMax = Math.max(1, ...collection.map((game) => game.playtimeMinutes));

  const evidence = hasIdentity
    ? [
        ...arcs
          .slice(0, 3)
          .map((arc) => `${arcCopy[arc.id]?.name ?? arc.id} ${Math.round(arc.share * 100)}%`),
        fill(copy.posterEvidenceHours, {
          hours: formatNumber(Math.round(analysis.totalHours), theme.locale),
        }),
      ].join(' · ')
    : '';

  const shareStats = buildShareStats(signature, copy, theme.locale);
  const sourceLabel = isLive ? copy.liveBadge : copy.mockBadge;

  const heroStats = [
    {
      key: 'hours',
      value: formatNumber(Math.round(analysis.totalHours), theme.locale),
      label: copy.statHoursLabel,
      icon: 'clock' as const,
    },
    {
      key: 'games',
      value: String(analysis.analysedGames),
      label: copy.statGamesLabel,
      icon: 'gamepad' as const,
    },
    ...(trophies.available
      ? [
          {
            key: 'achievements',
            value: formatNumber(trophies.unlocked, theme.locale),
            label: copy.statAchievementsLabel,
            icon: 'trophy' as const,
          },
        ]
      : []),
    ...(trophies.perfect.length > 0
      ? [
          {
            key: 'perfect',
            value: String(trophies.perfect.length),
            label: copy.statPerfectLabel,
            icon: 'spark' as const,
          },
        ]
      : []),
  ];

  return (
    <section className="gi-poster" id="identity" aria-labelledby="gi-player-name">
      <div className="gi-hub-hero">
        <article
          className={`gi-hub-feature${featured ? '' : ' gi-hub-feature--empty'}`}
          style={
            featuredArc
              ? ({ '--arc-color': theme.arcColors[featuredArc.id] } as CSSProperties)
              : undefined
          }
        >
          {featured ? (
            <GameArt
              appId={featured.appId}
              coverUrl={featured.coverUrl}
              alt={fill(copy.coverAlt, { name: featured.name })}
              className="gi-hub-feature-art"
            />
          ) : null}
          <div className="gi-hub-feature-scrim" aria-hidden="true" />

          <div className="gi-hub-feature-top">
            <span className="gi-hub-pill gi-hub-pill--live">
              <i aria-hidden="true" />
              {copy.posterKicker}
            </span>
            {featuredArcCopy ? (
              <span className="gi-hub-pill gi-hub-pill--arc">{featuredArcCopy.name}</span>
            ) : null}
          </div>

          {featured ? (
            <div className="gi-hub-feature-body">
              <span className="gi-hub-feature-kicker">{copy.posterGames}</span>
              <h2 className="gi-hub-feature-name">{featured.name}</h2>
              <div className="gi-hub-feature-meta">
                <span>
                  <b>{formatNumber(Math.round(featured.playtimeMinutes / 60), theme.locale)}</b>
                  {copy.statHoursLabel}
                </span>
                {featuredRecord?.achievementsTotal ? (
                  <span>
                    <b>
                      {featuredRecord.achievementsUnlocked ?? 0}/{featuredRecord.achievementsTotal}
                    </b>
                    {copy.statAchievementsLabel}
                  </span>
                ) : null}
                {featuredArc ? (
                  <span>
                    <b>{Math.round(featuredArc.share * 100)}%</b>
                    {featuredArcCopy?.name}
                  </span>
                ) : null}
              </div>
            </div>
          ) : (
            <div className="gi-hub-feature-body gi-hub-feature-body--empty">
              <span className="gi-hub-feature-kicker">{copy.posterKicker}</span>
              <h2 className="gi-hub-feature-name">{copy.posterNoTitle}</h2>
              <p className="gi-hub-feature-emptyline">{noIdentityLine}</p>
            </div>
          )}

          {featuredCompletion != null ? (
            <div className="gi-hub-ring" aria-hidden="true">
              <svg viewBox="0 0 120 120">
                <circle className="gi-hub-ring-track" cx="60" cy="60" r="50" />
                <circle
                  className="gi-hub-ring-fill"
                  cx="60"
                  cy="60"
                  r="50"
                  style={{
                    strokeDasharray: `${Math.max(2, featuredCompletion) * 3.14} 314`,
                  }}
                />
              </svg>
              <span className="gi-hub-ring-value">{featuredCompletion}%</span>
              <span className="gi-hub-ring-label">{copy.vaultPercent}</span>
            </div>
          ) : null}
        </article>

        <aside className="gi-hub-side">
          <div className="gi-hub-profile">
            <div className="gi-hub-profile-head">
              <PlayerAvatar
                name={player.personaName}
                avatarUrl={player.avatarUrl}
                level={player.steamLevel}
                theme={theme}
                size="lg"
                online={isLive}
              />
              <div className="gi-hub-profile-id">
                <span className="gi-hub-profile-kicker">{copy.profileKicker}</span>
                <h1 className="gi-poster-name" id="gi-player-name">
                  {player.personaName}
                </h1>
                <span className={`gi-hub-source${isLive ? ' is-live' : ' is-mock'}`}>
                  <i aria-hidden="true" />
                  {sourceLabel}
                </span>
              </div>
            </div>

            <h2 className={`gi-poster-title${hasIdentity ? '' : ' gi-poster-title--empty'}`}>
              {hasIdentity ? title.name : copy.posterNoTitle}
            </h2>
            <p className="gi-poster-tagline">{hasIdentity ? title.tagline : noIdentityLine}</p>
            {hasIdentity ? <p className="gi-poster-evidence">{evidence}</p> : null}

            <ul className="gi-hub-stats" aria-label={copy.recordsTitle}>
              {heroStats.map((stat) => (
                <li key={stat.key} data-key={stat.key}>
                  <Icon name={stat.icon} size={16} />
                  <b>{stat.value}</b>
                  <span>{stat.label}</span>
                </li>
              ))}
            </ul>

            <div className="gi-hub-profile-actions">
              <ShareLauncher
                variant="primary"
                name={player.personaName}
                titleName={hasIdentity ? title.name : copy.posterNoTitle}
                sourceLabel={sourceLabel}
                importedOn={importedLabel}
                cardUrls={hasIdentity ? cardUrls : null}
                isLive={isLive}
                stats={shareStats}
                copy={copy}
              />
              {importedLabel ? (
                <p className="gi-poster-source">
                  {fill(copy.importedOn, { date: importedLabel })}
                </p>
              ) : null}
            </div>
          </div>

          {collection.length > 0 ? (
            <div className="gi-hub-collection">
              <div className="gi-hub-collection-head">
                <div>
                  <span>{copy.collectionKicker}</span>
                  <b>{copy.collectionTitle}</b>
                </div>
                <span className="gi-hub-collection-count">
                  {String(collection.length).padStart(2, '0')}
                </span>
              </div>
              <ul className="gi-hub-collection-list">
                {collection.map((game) => {
                  const arc = game.arcs[0] ?? null;
                  const record =
                    player.games.find((entry) => entry.appId === game.appId) ?? null;
                  const lastPlayed = record?.lastPlayedAt
                    ? formatDate(record.lastPlayedAt, theme.locale)
                    : null;
                  return (
                    <li key={game.appId}>
                      <span className="gi-hub-collection-cover">
                        {game.coverUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={game.coverUrl} alt="" width={184} height={86} loading="lazy" />
                        ) : (
                          <span aria-hidden="true" />
                        )}
                      </span>
                      <span className="gi-hub-collection-main">
                        <span className="gi-hub-collection-name">{game.name}</span>
                        <span className="gi-hub-collection-meta">
                          {formatPlaytime(game.playtimeMinutes, theme.locale)}
                          {lastPlayed
                            ? ` · ${fill(copy.recentLastPlayed, { date: lastPlayed })}`
                            : arc
                              ? ` · ${arcCopy[arc.id]?.name ?? arc.id}`
                              : ''}
                        </span>
                        <span className="gi-hub-collection-bar" aria-hidden="true">
                          <i
                            style={{
                              width: `${Math.max(4, (game.playtimeMinutes / collectionMax) * 100)}%`,
                              background: arc ? theme.arcColors[arc.id] : 'var(--accent)',
                            }}
                          />
                        </span>
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </aside>
      </div>
    </section>
  );
}
