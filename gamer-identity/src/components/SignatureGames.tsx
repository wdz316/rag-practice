import type { CSSProperties } from 'react';
import { Icon } from './ui/Icon';
import { fill, formatPlaytime } from '@/domain/format';
import type { Signature, Theme } from '@/types/player';

type Props = { signature: Signature; theme: Theme };

/**
 * The four games with the most recorded time. Each card says which arc its own
 * tags feed, so a conclusion can always be checked against a title.
 */
export function SignatureGames({ signature, theme }: Props) {
  const { copy, arcs: arcCopy, arcColors } = theme;
  const { signatureGames } = signature;
  if (signatureGames.length === 0) return null;

  return (
    <section className="gi-section gi-games" id="games" aria-labelledby="gi-games-title">
      <header className="gi-section-head">
        <div className="gi-section-heading">
          <span className="gi-section-eyebrow">
            <Icon name="gamepad" size={14} />
            {copy.gamesKicker}
          </span>
          <h2 className="gi-section-title" id="gi-games-title">
            {copy.gamesTitle}
          </h2>
        </div>
        <p className="gi-section-lede">{copy.gamesIntro}</p>
      </header>

      <div className="gi-sig-grid">
        {signatureGames.map((game, index) => {
          const primary = game.arcs[0] ?? null;
          const meta = primary ? arcCopy[primary.id] : null;
          return (
            <article
              className="gi-sig-card"
              key={game.appId}
              data-index={index}
              style={
                primary
                  ? ({ '--arc-color': arcColors[primary.id] } as CSSProperties)
                  : undefined
              }
            >
              <div className="gi-sig-cover">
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
                  <span className="gi-sig-cover-empty">{game.name}</span>
                )}
                <span className="gi-sig-rank" aria-hidden="true">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="gi-sig-hours">{formatPlaytime(game.playtimeMinutes, theme.locale)}</span>
                <span className="gi-sig-shade" aria-hidden="true" />
                <h3 className="gi-sig-name">{game.name}</h3>
              </div>

              <div className="gi-sig-body">
                {primary && meta ? (
                  <>
                    <p className="gi-sig-line">
                      {fill(copy.gameArcLine, {
                        share: Math.round(primary.share * 100),
                        arc: meta.name,
                      })}
                    </p>
                    <ul className="gi-sig-arcs">
                      {game.arcs.slice(0, 2).map((arc) => (
                        <li key={arc.id}>
                          <i aria-hidden="true" style={{ background: arcColors[arc.id] }} />
                          {arcCopy[arc.id]?.name ?? arc.id} {Math.round(arc.share * 100)}%
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="gi-sig-line gi-sig-line--empty">{copy.noArcLabel}</p>
                )}
              </div>
            </article>
          );
        })}
      </div>
      <p className="gi-note">{copy.gameSplitLine}</p>
    </section>
  );
}
