import { fill, formatDate, formatPlaytime } from '@/domain/format';
import type { Player, Theme } from '@/types/player';

type Props = { player: Player; theme: Theme };

/**
 * Chronicle is built only from dates that exist in the dataset (achievements and
 * last-played stamps). Nothing is invented to make the timeline look fuller.
 */
export function Chronicle({ player, theme }: Props) {
  const { copy } = theme;
  const locale = theme.locale;
  const achievements = [...player.achievements]
    .filter((a) => a.unlockedAt)
    .sort((a, b) => b.unlockedAt.localeCompare(a.unlockedAt))
    .slice(0, 5);

  const recent = [...player.games]
    .filter((g) => g.lastPlayedAt && g.availability === 'public')
    .sort((a, b) => (b.lastPlayedAt ?? '').localeCompare(a.lastPlayedAt ?? ''))
    .slice(0, 5);

  // Counts exist but no titles were exported (browser import): say that, rather
  // than claiming the account has no achievements.
  const titlesMissing =
    player.achievements.length === 0 && player.games.some((g) => g.achievementsTotal != null);

  return (
    <section className="gi-section" aria-labelledby="gi-chronicle-title">
      <div className="gi-section-head">
        <div>
          <div className="gi-section-eyebrow">{copy.chronicleKicker}</div>
          <h2 className="gi-section-title" id="gi-chronicle-title">
            {copy.chronicleTitle}
          </h2>
        </div>
      </div>

      <div className="gi-chronicle">
        <div>
          <h3 className="gi-col-title">
            <span>◆</span> {copy.achievementsColumn}
          </h3>
          {achievements.length === 0 ? (
            <div className="gi-empty">
              <strong>{titlesMissing ? copy.noAchievementTitles : copy.noAchievementsTitle}</strong>
              <span>{titlesMissing ? copy.emptyAchievementTitles : copy.emptyAchievements}</span>
            </div>
          ) : (
            <ul className="gi-ach-list">
              {achievements.map((achievement) => (
                <li className="gi-ach" key={`${achievement.appId}-${achievement.title}`}>
                  <span className="gi-ach-glyph" aria-hidden="true" />
                  <span>
                    <span className="gi-ach-title">{achievement.title}</span>
                    <br />
                    <span className="gi-ach-game">{achievement.gameName}</span>
                  </span>
                  <time className="gi-ach-date" dateTime={achievement.unlockedAt}>
                    {formatDate(achievement.unlockedAt, locale) ?? '—'}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="gi-col-title">
            <span>◈</span> {copy.activityColumn}
          </h3>
          {recent.length === 0 ? (
            <div className="gi-empty">
              <strong>{copy.noActivity}</strong>
              <span>{copy.emptyChronicle}</span>
            </div>
          ) : (
            <ol className="gi-rail">
              {recent.map((game) => (
                <li key={game.appId}>
                  <div className="gi-rail-game">
                    <span>{game.name}</span>
                    <time dateTime={game.lastPlayedAt ?? undefined}>
                      {formatDate(game.lastPlayedAt, locale) ?? '—'}
                    </time>
                  </div>
                  <div className="gi-rail-meta">
                    {fill(copy.playtimeTotal, {
                      time: formatPlaytime(game.playtimeMinutes, locale),
                    })}
                    {game.playtimeTwoWeeksKnown === false
                      ? ''
                      : game.playtimeTwoWeeksMinutes > 0
                        ? fill(copy.playtimeRecent, {
                            time: formatPlaytime(game.playtimeTwoWeeksMinutes, locale),
                          })
                        : copy.playtimeNoRecent}
                  </div>
                </li>
              ))}
            </ol>
          )}

          {player.badges.length > 0 && (
            <div className="gi-badges">
              {player.badges.map((badge) => (
                <span className="gi-badge" key={badge.id}>
                  {badge.name} <b>{fill(copy.badgeLevel, { n: badge.level })}</b>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
