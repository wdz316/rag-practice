import { formatNumber, formatPlaytime } from '@/domain/format';
import type { DerivedStats, Theme } from '@/types/player';

type Props = {
  stats: DerivedStats;
  theme: Theme;
  libraryPrivate: boolean;
};

/**
 * Key stats. Each cell states its unit and its base, because "68 games" (owned)
 * and "16 titles" (analysed) are different claims and must not be blurred.
 * On phones the cells carry value + unit only, and one shared detail line
 * replaces the three sub-lines so nothing is clipped.
 */
export function KeyStats({ stats, theme, libraryPrivate }: Props) {
  const { achievements } = stats;
  const completion = achievements.completionPercent;

  return (
    <section className="gi-stats" aria-label="Key stats">
      <div className="gi-stat">
        <div className="gi-stat-label">
          <span className="gi-stat-index">01</span>
          {theme.copy.statLabels.playtime}
        </div>
        <div className="gi-stat-value gi-stat-value--grad">
          {stats.totalPlaytimeMinutes > 0 ? (
            <>
              {formatNumber(Math.round(stats.totalPlaytimeMinutes / 60))}
              <span className="gi-stat-unit">hours</span>
            </>
          ) : (
            <span className="gi-stat-empty" aria-label="no public playtime">
              —
            </span>
          )}
        </div>
        <p className="gi-stat-sub">
          {stats.totalPlaytimeMinutes > 0
            ? `across ${stats.gamesPlayed} title${stats.gamesPlayed === 1 ? '' : 's'} with recorded playtime`
            : 'no public playtime recorded'}
        </p>
      </div>

      <div className="gi-stat">
        <div className="gi-stat-label">
          <span className="gi-stat-index">02</span>
          {theme.copy.statLabels.games}
        </div>
        <div className="gi-stat-value">
          {formatNumber(stats.gamesOwned)}
          <span className="gi-stat-unit">owned</span>
        </div>
        <p className="gi-stat-sub">
          {libraryPrivate
            ? 'library private — nothing further is analysable'
            : `${stats.gamesPlayed} with recorded playtime · ${Math.max(
                0,
                stats.gamesOwned - stats.gamesPlayed,
              )} with no public playtime`}
        </p>
      </div>

      <div className="gi-stat">
        <div className="gi-stat-label">
          <span className="gi-stat-index">03</span>
          {theme.copy.statLabels.achievements}
        </div>
        <div className="gi-stat-value">
          {achievements.available && completion != null ? (
            <>
              {`${completion}%`}
              <span className="gi-stat-unit">unlocked</span>
            </>
          ) : (
            <span className="gi-stat-empty">insufficient data</span>
          )}
        </div>
        {achievements.available ? (
          <>
            <p className="gi-stat-sub">
              {formatNumber(achievements.unlocked)} / {formatNumber(achievements.total)} across{' '}
              {achievements.games} title{achievements.games === 1 ? '' : 's'}
            </p>
            <div className="gi-stat-bar" aria-hidden="true">
              <i style={{ width: `${completion ?? 0}%` }} />
            </div>
          </>
        ) : (
          <p className="gi-stat-sub">no achievement data exposed by this library</p>
        )}
      </div>

      <p className="gi-stats-foot">
        {stats.totalPlaytimeMinutes > 0
          ? `${formatNumber(Math.round(stats.totalPlaytimeMinutes / 60))} h analysed`
          : 'no public playtime'}{' '}
        · {stats.gamesPublic} public titles ·{' '}
        {achievements.available
          ? `${formatNumber(achievements.unlocked)}/${formatNumber(achievements.total)} achievements`
          : 'no achievement data'}
      </p>
    </section>
  );
}

export { formatPlaytime };
