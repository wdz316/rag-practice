import { fill, formatDate, formatPlaytime } from '@/domain/format';
import type { Signature, Theme } from '@/types/player';

type Props = { signature: Signature; theme: Theme };

/**
 * Recently entered worlds. If the source has no dated activity, the empty state
 * says exactly that instead of inventing a timeline.
 */
export function RecentWorlds({ signature, theme }: Props) {
  const { copy, arcs: arcCopy, arcColors } = theme;
  const { recentWorlds, arcs } = signature;
  const shownArcs = new Set(arcs.map((arc) => arc.id));

  return (
    <section className="gi-section" aria-labelledby="gi-recent-title">
      <header className="gi-section-head">
        <div>
          <div className="gi-section-eyebrow">{copy.recentKicker}</div>
          <h2 className="gi-section-title" id="gi-recent-title">
            {copy.recentTitle}
          </h2>
        </div>
      </header>

      {recentWorlds.length === 0 ? (
        <p className="gi-empty">{copy.recentEmpty}</p>
      ) : (
        <ol className="gi-recent-list">
          {recentWorlds.map((world) => (
            <li className="gi-recent" key={world.appId}>
              <div className="gi-recent-cover">
                {world.coverUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={world.coverUrl} alt="" width={184} height={86} loading="lazy" />
                ) : (
                  <span aria-hidden="true" />
                )}
              </div>
              <div className="gi-recent-main">
                <span className="gi-recent-name">{world.name}</span>
                <span className="gi-recent-meta">
                  {fill(copy.recentLastPlayed, {
                    date: formatDate(world.lastPlayedAt, theme.locale) ?? '—',
                  })}
                  {world.arcId && arcCopy[world.arcId] && shownArcs.has(world.arcId) ? (
                    <>
                      {' · '}
                      <i
                        className="gi-recent-dot"
                        aria-hidden="true"
                        style={{ background: arcColors[world.arcId] }}
                      />
                      {arcCopy[world.arcId].name}
                    </>
                  ) : null}
                </span>
              </div>
              <div className="gi-recent-hours">
                <span>{fill(copy.recentHoursTotal, {
                  time: formatPlaytime(world.playtimeMinutes, theme.locale),
                })}</span>
                {world.playtimeTwoWeeksKnown && world.playtimeTwoWeeksMinutes > 0 ? (
                  <span className="gi-recent-two-weeks">
                    {fill(copy.recentTwoWeeks, {
                      time: formatPlaytime(world.playtimeTwoWeeksMinutes, theme.locale),
                    })}
                  </span>
                ) : null}
              </div>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
