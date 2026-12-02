import type { CSSProperties } from 'react';
import { fill, formatNumber, formatPlaytime } from '@/domain/format';
import type { Signature, Theme } from '@/types/player';

type Props = { signature: Signature; theme: Theme };

/**
 * Two or three arcs, ordered by analysed hours. No score, no radar: each band
 * states the hours, the share and the games that produce them.
 */
export function ArcBands({ signature, theme }: Props) {
  const { copy, arcs: arcCopy, arcColors } = theme;
  const { arcs } = signature;
  if (arcs.length === 0) return null;

  return (
    <section className="gi-section" aria-labelledby="gi-arcs-title">
      <header className="gi-section-head">
        <div>
          <div className="gi-section-eyebrow">{copy.arcsKicker}</div>
          <h2 className="gi-section-title" id="gi-arcs-title">
            {copy.arcsTitle}
          </h2>
        </div>
        <p className="gi-section-lede">{copy.arcsIntro}</p>
      </header>

      <div className="gi-arc-list">
        {arcs.map((arc) => {
          const meta = arcCopy[arc.id];
          return (
            <article
              className="gi-arc"
              key={arc.id}
              style={{ '--arc-color': arcColors[arc.id] } as CSSProperties}
            >
              <div className="gi-arc-head">
                <h3 className="gi-arc-name">{meta?.name ?? arc.id}</h3>
                <div className="gi-arc-figures">
                  <b>{fill(copy.arcHours, { hours: formatNumber(Math.round(arc.hours), theme.locale) })}</b>
                  <span>{fill(copy.arcShare, { share: Math.round(arc.share * 100) })}</span>
                </div>
              </div>
              <div className="gi-arc-track" aria-hidden="true">
                <i style={{ width: `${Math.max(2, arc.share * 100)}%` }} />
              </div>
              <p className="gi-arc-desc">{meta?.description}</p>

              <div className="gi-arc-games">
                <span className="gi-arc-games-label">
                  {copy.arcTopGames} · {fill(copy.arcGamesCount, { n: arc.contributingGames })}
                </span>
                {arc.topGames.length === 0 ? (
                  <p className="gi-arc-empty">{copy.arcNoGames}</p>
                ) : (
                  <ul className="gi-arc-game-list">
                    {arc.topGames.map((game) => (
                      <li key={game.appId} className="gi-arc-game">
                        {game.coverUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img
                            src={game.coverUrl}
                            alt=""
                            width={184}
                            height={86}
                            loading="lazy"
                          />
                        ) : (
                          <span className="gi-arc-game-empty" aria-hidden="true" />
                        )}
                        <span className="gi-arc-game-text">
                          <span className="gi-arc-game-name">{game.name}</span>
                          <span className="gi-arc-game-meta">
                            {formatPlaytime(game.hours * 60, theme.locale)} · {game.tag}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
