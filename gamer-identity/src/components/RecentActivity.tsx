import { Icon } from './ui/Icon';
import { fill, formatDate, formatNumber, formatPlaytime } from '@/domain/format';
import type { RecentActivityEntry, Signature, Theme } from '@/types/player';

type Props = { signature: Signature; theme: Theme };

const DAY_MS = 24 * 60 * 60 * 1000;
const LIST_SHOWN = 6;
const EARLIER_SHOWN = 8;

/**
 * Two recency windows counted back from the library snapshot. They list the
 * games that actually have a session inside the window, with the date of that
 * session; lifetime hours stay labelled as lifetime hours. Nothing here claims
 * to know how long a game was played inside the window.
 */
export function RecentActivity({ signature, theme }: Props) {
  const { copy, arcs: arcCopy, arcColors } = theme;
  const { recentActivity, arcs } = signature;
  const shownArcs = new Set(arcs.map((arc) => arc.id));
  const locale = theme.locale;
  const reference = recentActivity.referenceAt;
  const referenceLabel = formatDate(reference, locale);

  const inThirty = new Set(recentActivity.last30.map((entry) => entry.appId));
  const earlier = recentActivity.lastYear.filter((entry) => !inThirty.has(entry.appId));
  const shown30 = recentActivity.last30.slice(0, LIST_SHOWN);

  return (
    <section className="gi-section gi-windows" id="recent" aria-labelledby="gi-windows-title">
      <div className="gi-section-head">
        <div className="gi-section-heading">
          <span className="gi-section-eyebrow">
            <Icon name="clock" size={14} />
            {copy.recentKicker}
          </span>
          <h2 className="gi-section-title" id="gi-windows-title">
            {copy.recentTitle}
          </h2>
        </div>
        {referenceLabel ? (
          <p className="gi-section-lede">{fill(copy.recentLede, { date: referenceLabel })}</p>
        ) : null}
      </div>

      {!recentActivity.available ? (
        <p className="gi-empty">{copy.recentEmpty}</p>
      ) : (
        <div className="gi-windows-grid">
          <article className="gi-window gi-window--30">
            <header className="gi-window-head">
              <span className="gi-window-label">{copy.recent30Label}</span>
              <span className="gi-window-count">
                <b>{formatNumber(recentActivity.last30.length, locale)}</b>
                <small>{copy.recentWindowUnit}</small>
              </span>
            </header>

            {recentActivity.last30.length === 0 ? (
              <p className="gi-window-empty">{copy.recent30Empty}</p>
            ) : (
              <ol className="gi-recent-list">
                {shown30.map((entry) => (
                  <GameRow
                    key={entry.appId}
                    entry={entry}
                    reference={reference}
                    theme={theme}
                    arcName={
                      entry.arcId && arcCopy[entry.arcId] && shownArcs.has(entry.arcId)
                        ? arcCopy[entry.arcId].name
                        : null
                    }
                    arcColor={entry.arcId ? arcColors[entry.arcId] : null}
                  />
                ))}
              </ol>
            )}
            {recentActivity.last30.length > LIST_SHOWN ? (
              <p className="gi-window-more">
                {fill(copy.recentMore, {
                  n: formatNumber(recentActivity.last30.length - LIST_SHOWN, locale),
                })}
              </p>
            ) : null}
          </article>

          <article className="gi-window gi-window--year">
            <header className="gi-window-head">
              <span className="gi-window-label">{copy.recentYearLabel}</span>
              <span className="gi-window-count">
                <b>{formatNumber(recentActivity.lastYear.length, locale)}</b>
                <small>{copy.recentWindowUnit}</small>
              </span>
            </header>

            {recentActivity.last30.length > 0 ? (
              <p className="gi-window-overlap">
                {fill(copy.recentYearOverlap, {
                  n: formatNumber(recentActivity.last30.length, locale),
                })}
              </p>
            ) : null}

            {earlier.length > 0 ? <p className="gi-window-note">{copy.recentYearNote}</p> : null}

            {earlier.length === 0 ? (
              <p className="gi-window-empty">{copy.recentYearEmpty}</p>
            ) : (
              <ul className="gi-window-chips">
                {earlier.slice(0, EARLIER_SHOWN).map((entry) => (
                  <li key={entry.appId}>
                    <span className="gi-window-chip-name">{entry.name}</span>
                    <span className="gi-window-chip-date">
                      {formatDate(entry.lastPlayedAt, locale) ?? '—'}
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {earlier.length > EARLIER_SHOWN ? (
              <p className="gi-window-more">
                {fill(copy.recentMore, { n: formatNumber(earlier.length - EARLIER_SHOWN, locale) })}
              </p>
            ) : null}
          </article>
        </div>
      )}
    </section>
  );
}

function GameRow({
  entry,
  reference,
  theme,
  arcName,
  arcColor,
}: {
  entry: RecentActivityEntry;
  reference: string | null;
  theme: Theme;
  arcName: string | null;
  arcColor: string | null;
}) {
  const { copy } = theme;
  const locale = theme.locale;
  const ago = daysAgo(entry.lastPlayedAt, reference);
  const agoLabel =
    ago == null
      ? null
      : ago <= 0
        ? copy.recentToday
        : ago === 1
          ? copy.recentYesterday
          : fill(copy.recentDaysAgo, { n: formatNumber(ago, locale) });

  return (
    <li className="gi-recent">
      <div className="gi-recent-cover">
        {entry.coverUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={entry.coverUrl} alt="" width={184} height={86} loading="lazy" />
        ) : (
          <span aria-hidden="true" />
        )}
      </div>
      <div className="gi-recent-main">
        <span className="gi-recent-name">{entry.name}</span>
        <span className="gi-recent-meta">
          {agoLabel ? <em className="gi-recent-ago">{agoLabel}</em> : null}
          {fill(copy.recentLastPlayed, {
            date: formatDate(entry.lastPlayedAt, locale) ?? '—',
          })}
          {arcName ? (
            <>
              {' · '}
              <i
                className="gi-recent-dot"
                aria-hidden="true"
                style={{ background: arcColor ?? 'transparent' }}
              />
              {arcName}
            </>
          ) : null}
        </span>
      </div>
      <div className="gi-recent-hours">
        <span>{fill(copy.recentHoursTotal, { time: formatPlaytime(entry.playtimeMinutes, locale) })}</span>
        {entry.playtimeTwoWeeksKnown && entry.playtimeTwoWeeksMinutes > 0 ? (
          <span className="gi-recent-two-weeks">
            {fill(copy.recentTwoWeeks, {
              time: formatPlaytime(entry.playtimeTwoWeeksMinutes, locale),
            })}
          </span>
        ) : null}
      </div>
    </li>
  );
}

function daysAgo(iso: string, reference: string | null): number | null {
  const played = Date.parse(iso);
  const anchor = Date.parse(reference ?? '');
  if (!Number.isFinite(played) || !Number.isFinite(anchor)) return null;
  return Math.max(0, Math.round((anchor - played) / DAY_MS));
}
