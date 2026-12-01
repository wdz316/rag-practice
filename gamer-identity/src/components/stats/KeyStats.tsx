import { fill, formatNumber } from '@/domain/format';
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
  const { copy } = theme;
  const locale = theme.locale;
  const { achievements } = stats;
  const completion = achievements.completionPercent;
  const hasPlaytime = stats.totalPlaytimeMinutes > 0;

  const achievementsCount = `${formatNumber(achievements.unlocked, locale)} / ${formatNumber(
    achievements.total,
    locale,
  )}`;

  const foot = hasPlaytime
    ? fill(achievements.available ? copy.statsFoot : copy.statsFootNoAchievements, {
        hours: formatNumber(Math.round(stats.totalPlaytimeMinutes / 60), locale),
        public: stats.gamesPublic,
        achievements: achievementsCount,
      })
    : achievements.available
      ? fill(copy.statsFootNoPlaytime, {
          public: stats.gamesPublic,
          achievements: achievementsCount,
        })
      : copy.statsFootNothing;

  return (
    <section className="gi-stats" aria-label={copy.statsAria}>
      <div className="gi-stat">
        <div className="gi-stat-label">
          <span className="gi-stat-index">01</span>
          {copy.statLabels.playtime}
        </div>
        <div className="gi-stat-value gi-stat-value--grad">
          {hasPlaytime ? (
            <>
              {formatNumber(Math.round(stats.totalPlaytimeMinutes / 60), locale)}
              <span className="gi-stat-unit">{copy.statHoursUnit}</span>
            </>
          ) : (
            <span className="gi-stat-empty" aria-label={copy.noPublicPlaytimeAria}>
              —
            </span>
          )}
        </div>
        <p className="gi-stat-sub">
          {hasPlaytime
            ? fill(stats.gamesPlayed === 1 ? copy.statAcrossOneTitle : copy.statAcrossTitles, {
                n: stats.gamesPlayed,
              })
            : copy.statNoPlaytime}
        </p>
      </div>

      <div className="gi-stat">
        <div className="gi-stat-label">
          <span className="gi-stat-index">02</span>
          {copy.statLabels.games}
        </div>
        <div className="gi-stat-value">
          {formatNumber(stats.gamesOwned, locale)}
          <span className="gi-stat-unit">{copy.statOwnedUnit}</span>
        </div>
        <p className="gi-stat-sub">
          {libraryPrivate
            ? copy.statPrivateSub
            : fill(copy.statPlayedSub, {
                played: stats.gamesPlayed,
                missing: Math.max(0, stats.gamesOwned - stats.gamesPlayed),
              })}
        </p>
      </div>

      <div className="gi-stat">
        <div className="gi-stat-label">
          <span className="gi-stat-index">03</span>
          {copy.statLabels.achievements}
        </div>
        <div className="gi-stat-value">
          {achievements.available && completion != null ? (
            <>
              {`${completion}%`}
              <span className="gi-stat-unit">{copy.statUnlockedUnit}</span>
            </>
          ) : (
            <span className="gi-stat-empty">{copy.statInsufficientValue}</span>
          )}
        </div>
        {achievements.available ? (
          <>
            <p className="gi-stat-sub">
              {fill(
                achievements.games === 1 ? copy.statAchievementsOneTitle : copy.statAchievementsSub,
                {
                  unlocked: formatNumber(achievements.unlocked, locale),
                  total: formatNumber(achievements.total, locale),
                  n: achievements.games,
                },
              )}
            </p>
            <div className="gi-stat-bar" aria-hidden="true">
              <i style={{ width: `${completion ?? 0}%` }} />
            </div>
          </>
        ) : (
          <p className="gi-stat-sub">{copy.statNoAchievementsSub}</p>
        )}
      </div>

      <p className="gi-stats-foot">{foot}</p>
    </section>
  );
}
