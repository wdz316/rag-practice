import type { CSSProperties } from 'react';
import { AvatarHex } from './identity/AvatarHex';
import { ShareLauncher } from './share/ShareLauncher';
import { displayWidth, fill, formatDate, formatNumber, formatPlaytime } from '@/domain/format';
import { buildShareStats } from '@/domain/share';
import type { PageData } from '@/lib/page-data';

type Props = { data: PageData; cardUrls: Record<'wide' | 'square' | 'story', string> | null };

/**
 * The poster: who this is, what they mostly play, and why the page belongs to
 * them. The representative covers are the main visual, not a grid or a chart.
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

  const collage = signatureGames.slice(0, 4);
  const shareStats = buildShareStats(signature, copy, theme.locale);
  const tickerNames = Array.from(
    new Map(
      [...arcs.flatMap((arc) => arc.topGames), ...signatureGames].map((game) => [
        game.appId,
        game.name,
      ]),
    ).values(),
  ).slice(0, 10);

  const heroStats = [
    {
      key: 'hours',
      value: formatNumber(Math.round(analysis.totalHours), theme.locale),
      label: copy.statHoursLabel,
    },
    { key: 'games', value: String(analysis.analysedGames), label: copy.statGamesLabel },
    ...(trophies.available
      ? [
          {
            key: 'achievements',
            value: formatNumber(trophies.unlocked, theme.locale),
            label: copy.statAchievementsLabel,
          },
        ]
      : []),
    ...(trophies.perfect.length > 0
      ? [
          {
            key: 'perfect',
            value: String(trophies.perfect.length),
            label: copy.statPerfectLabel,
          },
        ]
      : []),
  ];

  return (
    <section className="gi-poster" aria-labelledby="gi-player-name">
      {collage[0]?.coverUrl ? (
        <div className="gi-poster-art" aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={collage[0].coverUrl} alt="" />
        </div>
      ) : null}
      <div className="gi-poster-glow" aria-hidden="true" />

      <div className="gi-poster-copy">
        <div className="gi-poster-id">
          <AvatarHex
            name={player.personaName}
            avatarUrl={player.avatarUrl}
            level={player.steamLevel}
            theme={theme}
          />
          <div className="gi-poster-idtext">
            <span className="gi-poster-kicker">{copy.posterKicker}</span>
            <h1
              className={`gi-poster-name${
                displayWidth(player.personaName) > 14 ? ' gi-poster-name--long' : ''
              }`}
              id="gi-player-name"
            >
              {player.personaName}
            </h1>
          </div>
        </div>

        <h2 className={`gi-poster-title${hasIdentity ? '' : ' gi-poster-title--empty'}`}>
          {hasIdentity ? title.name : copy.posterNoTitle}
        </h2>
        <p className="gi-poster-tagline">
          {hasIdentity ? title.tagline : noIdentityLine}
        </p>

        {hasIdentity ? <p className="gi-poster-evidence">{evidence}</p> : null}
        {importedLabel ? (
          <p className="gi-poster-source">{fill(copy.importedOn, { date: importedLabel })}</p>
        ) : null}

        <div className="gi-poster-foot">
          <ul className="gi-poster-stats" aria-label={copy.recordsTitle}>
            {heroStats.map((stat) => (
              <li key={stat.key} data-key={stat.key}>
                <b>{stat.value}</b>
                <span>{stat.label}</span>
              </li>
            ))}
          </ul>
          <ShareLauncher
            variant="primary"
            name={player.personaName}
            titleName={hasIdentity ? title.name : copy.posterNoTitle}
            sourceLabel={isLive ? copy.liveBadge : copy.mockBadge}
            importedOn={importedLabel}
            cardUrls={hasIdentity ? cardUrls : null}
            isLive={isLive}
            stats={shareStats}
            copy={copy}
          />
        </div>

        {hasIdentity ? (
          <div className="gi-poster-strip" aria-hidden="true">
            {arcs.slice(0, 3).map((arc) => (
              <i
                key={arc.id}
                style={{
                  flexGrow: Math.max(1, Math.round(arc.share * 100)),
                  background: theme.arcColors[arc.id],
                }}
              />
            ))}
          </div>
        ) : null}
      </div>

      <div className="gi-poster-visual">
        {collage.length > 0 ? (
          <div
            className="gi-collage"
            aria-label={fill(copy.collageAlt, { n: collage.length })}
            role="img"
          >
            {collage.map((game, index) => (
              <figure className="gi-collage-tile" data-index={index} key={game.appId}>
                {game.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={game.coverUrl}
                    alt={fill(copy.coverAlt, { name: game.name })}
                    width={460}
                    height={215}
                    loading={index === 0 ? 'eager' : 'lazy'}
                  />
                ) : (
                  <div className="gi-collage-empty">
                    <span>{game.name}</span>
                  </div>
                )}
              </figure>
            ))}
          </div>
        ) : (
          <div className="gi-poster-empty">
            <span aria-hidden="true">◈</span>
            <p>{copy.posterEmptyVisual}</p>
          </div>
        )}

        {arcs[0] ? (
          <div className="gi-poster-toparc" style={{ '--arc-color': theme.arcColors[arcs[0].id] } as CSSProperties}>
            <span className="gi-poster-toparc-kicker">{copy.arcsKicker}</span>
            <div className="gi-poster-toparc-head">
              <h3>{arcCopy[arcs[0].id]?.name ?? arcs[0].id}</h3>
              <span>
                {fill(copy.arcHours, {
                  hours: formatNumber(Math.round(arcs[0].hours), theme.locale),
                })}{' '}
                · {fill(copy.arcShare, { share: Math.round(arcs[0].share * 100) })}
              </span>
            </div>
            <p>{arcCopy[arcs[0].id]?.description}</p>
            {arcs[0].topGames[0] ? (
              <span className="gi-poster-toparc-game">
                {arcs[0].topGames[0].name} ·{' '}
                {formatPlaytime(arcs[0].topGames[0].hours * 60, theme.locale)}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>

      {hasIdentity && tickerNames.length > 2 ? (
        <div className="gi-poster-ticker" aria-hidden="true">
          <div className="gi-poster-ticker-track">
            {[0, 1].map((run) => (
              <span className="gi-poster-ticker-run" key={run}>
                {tickerNames.map((name, index) => (
                  <b key={`${run}-${index}`}>
                    {name}
                    <i>/</i>
                  </b>
                ))}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </section>
  );
}
