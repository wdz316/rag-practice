import type { CSSProperties } from 'react';
import { fill, formatDate, formatNumber, formatPlaytime } from '@/domain/format';
import type { Arc, ArcId, Player, Signature, Theme } from '@/types/player';

type Props = { player: Player; signature: Signature; theme: Theme };

/**
 * Everything that supports the poster: full composition, records, gaps and the
 * complete analysed library. Collapsed by default — it is evidence, not the
 * first thing a visitor should read.
 */
export function DeepArchive({ player, signature, theme }: Props) {
  const { copy, arcs: arcCopy, arcColors } = theme;
  const { analysis, completion, stats, dataGaps } = signature;

  const composition = Object.values(signature.arcById)
    .filter((arc) => arc.hours > 0)
    .sort((a, b) => b.hours - a.hours);
  const unclassifiedShare =
    analysis.totalHours > 0 ? analysis.unclassifiedHours / analysis.totalHours : 0;

  const games = [...player.games]
    .filter((game) => game.availability === 'public' && game.playtimeMinutes > 0)
    .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || a.appId - b.appId);

  const arcOf = (appId: number): Arc | null => {
    let best: { arc: Arc; hours: number } | null = null;
    for (const arc of Object.values(signature.arcById)) {
      const found = arc.games.find((game) => game.appId === appId);
      if (found && (!best || found.hours > best.hours)) best = { arc, hours: found.hours };
    }
    return best?.arc ?? null;
  };

  const records: { label: string; value: string; detail?: string }[] = [
    {
      label: copy.recordHours,
      value: fill(copy.arcHours, {
        hours: formatNumber(stats.totalHours, theme.locale),
      }),
    },
    {
      label: copy.recordGamesAnalysed,
      value: formatNumber(stats.gamesAnalysed, theme.locale),
    },
    {
      label: copy.recordGamesOwned,
      value: formatNumber(stats.ownedGames, theme.locale),
    },
    {
      label: copy.recordCompletion,
      value: completion.available
        ? `${formatNumber(completion.unlocked ?? 0, theme.locale)} / ${formatNumber(
            completion.total ?? 0,
            theme.locale,
          )}`
        : copy.completionUnavailable,
      detail: completion.available
        ? fill(copy.completionDetail, {
            unlocked: formatNumber(completion.unlocked ?? 0, theme.locale),
            total: formatNumber(completion.total ?? 0, theme.locale),
            n: completion.games ?? 0,
          })
        : undefined,
    },
  ];

  return (
    <details className="gi-archive" id="gi-archive">
      <summary className="gi-archive-summary">
        <span className="gi-archive-summary-main">
          <span className="gi-section-eyebrow">{copy.archiveKicker}</span>
          <span className="gi-section-title">{copy.archiveTitle}</span>
        </span>
        <span className="gi-archive-summary-lede">{copy.archiveIntro}</span>
        <span className="gi-archive-chevron" aria-hidden="true" />
      </summary>

      <div className="gi-archive-body">
        <h3 className="gi-archive-h3">{copy.compositionTitle}</h3>
        <div className="gi-composition" aria-hidden="true">
          {composition.map((arc) => (
            <i
              key={arc.id}
              style={
                {
                  width: `${Math.max(0, arc.share * 100)}%`,
                  background: arcColors[arc.id as ArcId],
                } as CSSProperties
              }
            />
          ))}
          {unclassifiedShare > 0 ? (
            <i
              className="gi-composition-unclassified"
              style={{ width: `${unclassifiedShare * 100}%` }}
            />
          ) : null}
        </div>
        <ul className="gi-composition-legend">
          {composition.map((arc) => (
            <li key={arc.id}>
              <i aria-hidden="true" style={{ background: arcColors[arc.id as ArcId] }} />
              <span>{arcCopy[arc.id]?.name ?? arc.id}</span>
              <b>{fill(copy.arcHours, { hours: formatNumber(Math.round(arc.hours), theme.locale) })}</b>
              <span>{Math.round(arc.share * 100)}%</span>
            </li>
          ))}
          {analysis.unclassifiedHours > 0 ? (
            <li className="is-unclassified">
              <i aria-hidden="true" />
              <span>
                {fill(copy.unclassifiedLine, {
                  hours: formatNumber(analysis.unclassifiedHours, theme.locale),
                  share: Math.round(unclassifiedShare * 100),
                })}
              </span>
            </li>
          ) : null}
        </ul>
        <p className="gi-note">{copy.compositionNote}</p>

        <h3 className="gi-archive-h3">{copy.recordsTitle}</h3>
        <ul className="gi-records">
          {records.map((record) => (
            <li key={record.label}>
              <span className="gi-record-label">{record.label}</span>
              <b>{record.value}</b>
              {record.detail ? <span className="gi-record-detail">{record.detail}</span> : null}
            </li>
          ))}
        </ul>

        {dataGaps.length > 0 ? (
          <>
            <h3 className="gi-archive-h3">{copy.gapsTitle}</h3>
            <ul className="gi-gaps">
              {dataGaps.map((gap) => (
                <li key={gap}>{copy.gapLabels[gap] ?? gap}</li>
              ))}
            </ul>
          </>
        ) : null}

        <h3 className="gi-archive-h3">{copy.libraryTitle}</h3>
        <p className="gi-note">{copy.libraryIntro}</p>
        <div className="gi-library-wrap">
          <table className="gi-library">
            <thead>
              <tr>
                <th scope="col">{copy.library.game}</th>
                <th scope="col">{copy.library.hours}</th>
                <th scope="col">{copy.library.arc}</th>
              </tr>
            </thead>
            <tbody>
              {games.map((game) => {
                const arc = arcOf(game.appId);
                return (
                  <tr key={game.appId}>
                    <td>
                      <span className="gi-library-name">{game.name}</span>
                      {game.lastPlayedAt ? (
                        <span className="gi-library-date">
                          {formatDate(game.lastPlayedAt, theme.locale)}
                        </span>
                      ) : null}
                    </td>
                    <td>{formatPlaytime(game.playtimeMinutes, theme.locale)}</td>
                    <td>
                      {arc ? (
                        <span className="gi-library-arc">
                          <i aria-hidden="true" style={{ background: arcColors[arc.id] }} />
                          {arcCopy[arc.id]?.name ?? arc.id}
                        </span>
                      ) : (
                        <span className="gi-library-arc is-empty">{copy.noArcLabel}</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="gi-note">{copy.tagsNote}</p>
      </div>
    </details>
  );
}
