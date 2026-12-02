import type { CSSProperties } from 'react';
import { AvatarHex } from './identity/AvatarHex';
import { ShareLauncher } from './share/ShareLauncher';
import { displayWidth, fill, formatDate, formatNumber, formatPlaytime } from '@/domain/format';
import type { PageData } from '@/lib/page-data';

type Props = { data: PageData; cardUrls: Record<'wide' | 'square' | 'story', string> | null };

/**
 * The poster: who this is, what they mostly play, and why the page belongs to
 * them. The representative covers are the main visual, not a grid or a chart.
 */
export function PosterHero({ data, cardUrls }: Props) {
  const { theme, player, signature, isLive, importedOn } = data;
  const { copy, titles, arcs: arcCopy } = theme;
  const { identity, arcs, analysis, signatureGames, completion } = signature;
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

  const records = [
    fill(copy.arcHours, { hours: formatNumber(Math.round(analysis.totalHours), theme.locale) }),
    fill(copy.posterGames, { n: analysis.analysedGames }),
    completion.available
      ? fill(copy.posterCompletion, { percent: completion.percent ?? 0 })
      : copy.posterCompletionUnavailable,
  ];

  const collage = signatureGames.slice(0, 4);

  return (
    <section className="gi-poster" aria-labelledby="gi-player-name">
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
          <ul className="gi-poster-records" aria-label={copy.recordsTitle}>
            {records.slice(0, 3).map((record) => (
              <li key={record}>{record}</li>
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
            copy={copy}
          />
        </div>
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
    </section>
  );
}
