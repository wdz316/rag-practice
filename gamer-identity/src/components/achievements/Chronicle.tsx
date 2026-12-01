import { formatDate, formatPlaytime } from '@/domain/format';
import type { Player, Theme } from '@/types/player';

type Props = { player: Player; theme: Theme };

/**
 * Chronicle is built only from dates that exist in the dataset (achievements and
 * last-played stamps). Nothing is invented to make the timeline look fuller.
 */
export function Chronicle({ player, theme }: Props) {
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
          <div className="gi-section-eyebrow">{theme.copy.chronicleKicker}</div>
          <h2 className="gi-section-title" id="gi-chronicle-title">
            {theme.copy.chronicleTitle}
          </h2>
        </div>
      </div>

      <div className="gi-chronicle">
        <div>
          <h3 className="gi-col-title">
            <span>◆</span> Representative achievements
          </h3>
          {achievements.length === 0 ? (
            <div className="gi-empty">
              <strong>{titlesMissing ? 'No achievement titles' : 'No achievements'}</strong>
              <span>
                {titlesMissing ? theme.copy.emptyAchievementTitles : theme.copy.emptyAchievements}
              </span>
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
                    {formatDate(achievement.unlockedAt) ?? '—'}
                  </time>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <h3 className="gi-col-title">
            <span>◈</span> Recent activity
          </h3>
          {recent.length === 0 ? (
            <div className="gi-empty">
              <strong>No activity</strong>
              <span>{theme.copy.emptyChronicle}</span>
            </div>
          ) : (
            <ol className="gi-rail">
              {recent.map((game) => (
                <li key={game.appId}>
                  <div className="gi-rail-game">
                    <span>{game.name}</span>
                    <time dateTime={game.lastPlayedAt ?? undefined}>
                      {formatDate(game.lastPlayedAt) ?? '—'}
                    </time>
                  </div>
                  <div className="gi-rail-meta">
                    {formatPlaytime(game.playtimeMinutes)} total
                    {game.playtimeTwoWeeksKnown === false
                      ? ''
                      : game.playtimeTwoWeeksMinutes > 0
                        ? ` · ${formatPlaytime(game.playtimeTwoWeeksMinutes)} in the last two weeks`
                        : ' · not played in the last two weeks'}
                  </div>
                </li>
              ))}
            </ol>
          )}

          {player.badges.length > 0 && (
            <div className="gi-badges">
              {player.badges.map((badge) => (
                <span className="gi-badge" key={badge.id}>
                  {badge.name} <b>LVL {badge.level}</b>
                </span>
              ))}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
