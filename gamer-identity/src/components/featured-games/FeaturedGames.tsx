import { fill, formatNumber, formatPercent, formatPlaytime } from '@/domain/format';
import type { GameRecord, Player, Theme } from '@/types/player';

type Props = { player: Player; theme: Theme; limit?: number };

/**
 * Featured games = the games that explain the profile (most playtime), not the
 * whole library. Covers are the real Steam CDN assets; a missing cover shows a
 * labelled placeholder instead of a stand-in image.
 */
export function FeaturedGames({ player, theme, limit = 4 }: Props) {
  const { copy } = theme;
  const featured: GameRecord[] = [...player.games]
    .filter((game) => (game.playtimeMinutes ?? 0) > 0 && game.availability === 'public')
    .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes)
    .slice(0, limit);

  return (
    <section className="gi-section" aria-labelledby="gi-games-title">
      <div className="gi-section-head">
        <div>
          <div className="gi-section-eyebrow">{copy.featuredKicker}</div>
          <h2 className="gi-section-title" id="gi-games-title">
            {copy.featuredTitle}
          </h2>
        </div>
        <div className="gi-section-meta">
          <span className="gi-chip">
            <i className="gi-chip-dot" aria-hidden="true" />
            {fill(copy.featuredTop, { n: featured.length })}
          </span>
        </div>
      </div>

      {featured.length === 0 ? (
        <div className="gi-empty">
          <strong>{copy.noGamesTitle}</strong>
          <span>{copy.emptyGames}</span>
        </div>
      ) : (
        <div className="gi-games">
          {featured.map((game, index) => {
            const percent = formatPercent(game.achievementsUnlocked ?? 0, game.achievementsTotal ?? 0);
            return (
              <article className="gi-game" key={game.appId}>
                <div className="gi-game-cover">
                  <span className="gi-game-rank">{String(index + 1).padStart(2, '0')}</span>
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
                    <div className="gi-game-cover-empty">
                      <span>{copy.coverUnavailable}</span>
                      <span>{fill(copy.coverAppId, { id: game.appId })}</span>
                    </div>
                  )}
                </div>
                <div className="gi-game-body">
                  <h3 className="gi-game-name">{game.name}</h3>
                  <div className="gi-game-meta">
                    <span className="gi-game-hours">
                      {formatPlaytime(game.playtimeMinutes, theme.locale)}
                    </span>
                    <span className="gi-game-ach">
                      {percent != null
                        ? `${formatNumber(game.achievementsUnlocked ?? 0, theme.locale)}/${formatNumber(
                            game.achievementsTotal ?? 0,
                            theme.locale,
                          )} · ${percent}%`
                        : copy.noAchievementData}
                    </span>
                  </div>
                  {percent != null && (
                    <div className="gi-game-bar" aria-hidden="true">
                      <i style={{ width: `${percent}%` }} />
                    </div>
                  )}
                  <div className="gi-game-signals">
                    {game.tags.slice(0, 3).map((tag) => (
                      <span className="gi-tag" key={tag}>
                        {tag.replaceAll('-', ' ')}
                      </span>
                    ))}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
