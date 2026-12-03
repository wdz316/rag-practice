import type { CSSProperties } from 'react';
import { Icon, ARC_ICONS } from './ui/Icon';
import { fill, formatNumber, formatPlaytime } from '@/domain/format';
import type { Signature, Theme } from '@/types/player';

type Props = { signature: Signature; theme: Theme };

/**
 * The five recorded arcs as a row of signal cards. Each card states the hours,
 * the share of analysed time, and the games that produce it. No score, no radar.
 */
export function ArcBands({ signature, theme }: Props) {
  const { copy, arcs: arcCopy, arcColors } = theme;
  const { arcs } = signature;
  if (arcs.length === 0) return null;

  return (
    <section className="gi-section gi-arcs" id="arcs" aria-labelledby="gi-arcs-title">
      <header className="gi-section-head">
        <div className="gi-section-heading">
          <span className="gi-section-eyebrow">
            <Icon name="compass" size={14} />
            {copy.arcsKicker}
          </span>
          <h2 className="gi-section-title" id="gi-arcs-title">
            {copy.arcsTitle}
          </h2>
        </div>
        <p className="gi-section-lede">{copy.arcsIntro}</p>
      </header>

      <div className="gi-arc-grid">
        {arcs.map((arc) => {
          const meta = arcCopy[arc.id];
          const color = arcColors[arc.id];
          return (
            <article
              className="gi-arc-card"
              key={arc.id}
              style={{ '--arc-color': color } as CSSProperties}
            >
              <div className="gi-arc-card-top">
                <span className="gi-arc-icon">
                  <Icon name={ARC_ICONS[arc.id] ?? 'spark'} size={18} />
                </span>
                <span className="gi-arc-pill">
                  {fill(copy.arcShare, { share: Math.round(arc.share * 100) })}
                </span>
              </div>

              <h3 className="gi-arc-card-name">{meta?.name ?? arc.id}</h3>

              <div className="gi-arc-hours">
                <b>{formatNumber(Math.round(arc.hours), theme.locale)}</b>
                <span>{copy.statHoursLabel}</span>
              </div>
              <div className="gi-arc-meter" aria-hidden="true">
                <i style={{ width: `${Math.max(3, arc.share * 100)}%` }} />
              </div>

              <p className="gi-arc-card-desc">{meta?.description}</p>

              {arc.topGames.length > 0 ? (
                <ul className="gi-arc-mini">
                  {arc.topGames.slice(0, 2).map((game) => (
                    <li key={game.appId}>
                      <span className="gi-arc-mini-cover">
                        {game.coverUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={game.coverUrl} alt="" width={92} height={43} loading="lazy" />
                        ) : (
                          <span aria-hidden="true" />
                        )}
                      </span>
                      <span className="gi-arc-mini-text">
                        <b>{game.name}</b>
                        <span>
                          {formatPlaytime(game.hours * 60, theme.locale)} · {game.tag}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="gi-arc-empty">{copy.arcNoGames}</p>
              )}

              <span className="gi-arc-count">
                {fill(copy.arcGamesCount, { n: arc.contributingGames })}
              </span>
            </article>
          );
        })}
      </div>
    </section>
  );
}
