import { PlayerAvatar } from '@/components/identity/PlayerAvatar';
import { Icon } from '@/components/ui/Icon';
import { fill, formatDate, formatNumber, formatPlaytime } from '@/domain/format';
import { buildPageData, homePath, profilePath } from '@/lib/page-data';
import type { Locale } from '@/types/player';
import { PlanetMark } from './home/PlanetMark';

type SearchParams = Promise<{ player?: string }>;

/**
 * The GI landing page: one hero with the player's own record, three panels that
 * only show numbers the library can support, and one honest call to action.
 *
 * There is no login: the public Steam importer needs no account, so the single
 * entry point opens the player profile instead of pretending to sign anyone in.
 */
export async function HomeView({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const data = buildPageData(locale, params?.player);
  const { theme, player, signature, isLive, importedOn, playerParam } = data;
  const { copy, arcs: arcCopy, arcColors, titles } = theme;
  const tag = theme.locale;
  const homeHref = homePath(locale, playerParam);
  const profileHref = profilePath(locale, playerParam);
  const enHome = homePath('en', playerParam);
  const zhHome = homePath('zh', playerParam);

  const title = titles[signature.identity.titleId] ?? titles.INSUFFICIENT;
  const hasIdentity = signature.identity.kind !== 'none' && signature.arcs.length > 0;
  const titleName = hasIdentity ? title.name : copy.posterNoTitle;
  const sourceLabel = isLive ? copy.liveBadge : copy.mockBadge;
  const importedLabel = importedOn ? formatDate(importedOn, tag) : null;

  const ranking = [...player.games]
    .filter((game) => game.availability === 'public' && game.playtimeMinutes > 0)
    .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || a.appId - b.appId)
    .slice(0, 5);

  const composition = Object.values(signature.arcById)
    .filter((arc) => arc.hours > 0)
    .sort((a, b) => b.hours - a.hours);
  const maxArcHours = Math.max(1, ...composition.map((arc) => arc.hours));

  const { recentActivity } = signature;
  // Prefer the 30-day window, but never claim "nothing this year" when the
  // one-year list still has dated sessions.
  const recent = (
    recentActivity.last30.length > 0 ? recentActivity.last30 : recentActivity.lastYear
  ).slice(0, 3);

  const stats = [
    {
      key: 'hours',
      icon: 'clock' as const,
      value: formatNumber(Math.round(signature.analysis.totalHours), tag),
      label: copy.homeStatHours,
    },
    {
      key: 'games',
      icon: 'gamepad' as const,
      value: formatNumber(signature.analysis.analysedGames, tag),
      label: copy.homeStatGames,
    },
    ...(signature.trophies.available
      ? [
          {
            key: 'achievements',
            icon: 'trophy' as const,
            value: formatNumber(signature.trophies.unlocked, tag),
            label: copy.homeStatAchievements,
          },
        ]
      : []),
  ];

  const heroTagline = hasIdentity
    ? title.tagline
    : player.libraryVisibility === 'private'
      ? copy.privateLibrary
      : fill(copy.posterNoArcLine, {
          hours: formatNumber(Math.round(signature.analysis.totalHours), tag),
        });

  const nav = [
    { href: homeHref, label: copy.homeNavHome, current: true },
    { href: profileHref, label: copy.homeNavProfile },
    { href: `${profileHref}#arcs`, label: copy.homeNavArcs },
    { href: `${profileHref}#vault`, label: copy.homeNavVault },
  ];

  return (
    <div className="gi-home">
      <div className="gi-home-sky" aria-hidden="true" />

      <header className="gi-home-nav">
        <a className="gi-home-brand" href={homeHref} aria-label={`${copy.brand} ${copy.homeNavHome}`}>
          <PlanetMark />
          <span className="gi-home-brand-text">
            <b>GI</b>
            <small>{copy.homeBrandSub}</small>
          </span>
        </a>

        <nav className="gi-home-links" aria-label={copy.homeNavLabel}>
          {nav.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className={item.current ? 'is-on' : undefined}
              aria-current={item.current ? 'page' : undefined}
            >
              {item.label}
            </a>
          ))}
          <details className="gi-home-more">
            <summary>
              {copy.homeNavMore}
              <span className="gi-home-caret" aria-hidden="true" />
            </summary>
            <div className="gi-home-more-menu">
              <a href={`${profileHref}#games`}>{copy.homeNavGames}</a>
              <a href={`${profileHref}#gi-archive`}>{copy.homeNavArchive}</a>
              <a href={`${profileHref}#share`}>{copy.homeNavShare}</a>
            </div>
          </details>
        </nav>

        <div className="gi-home-tools">
          <div className="gi-lang" role="group" aria-label={copy.languageLabel}>
            <a
              href={enHome}
              hrefLang="en"
              className={locale === 'en' ? 'is-on' : undefined}
              aria-current={locale === 'en' ? 'page' : undefined}
            >
              {copy.langEnglish}
            </a>
            <a
              href={zhHome}
              hrefLang="zh-CN"
              className={locale === 'zh' ? 'is-on' : undefined}
              aria-current={locale === 'zh' ? 'page' : undefined}
            >
              {copy.langChinese}
            </a>
          </div>
          <a
            className={`gi-chip ${isLive ? 'gi-chip--live' : 'gi-chip--mock'}`}
            href={homeHref}
            title={isLive ? copy.liveNote : copy.mockNote}
          >
            <i className="gi-chip-dot" aria-hidden="true" />
            {sourceLabel}
          </a>
        </div>
      </header>

      <main className="gi-home-main">
        <section className="gi-home-hero" aria-labelledby="gi-home-title">
          <div className="gi-home-copy">
            <p className="gi-home-kicker">
              <span aria-hidden="true" />
              {copy.homeWelcome}
            </p>
            <h1 className="gi-home-title" id="gi-home-title">
              <span>{copy.homeTitleLine1}</span>
              <span className="gi-home-title-accent">{copy.homeTitleLine2}</span>
            </h1>
            <p className="gi-home-sub">{copy.homeSubtitle}</p>

            <article className="gi-home-card">
              <PlayerAvatar
                name={player.personaName}
                avatarUrl={player.avatarUrl}
                level={player.steamLevel}
                theme={theme}
                size="lg"
                online={isLive}
              />
              <div className="gi-home-card-body">
                <div className="gi-home-card-head">
                  <h2>{player.personaName}</h2>
                  <span className="gi-home-card-chip">{sourceLabel}</span>
                </div>
                {signature.analysis.analysedGames > 0 ? (
                  <ul className="gi-home-card-stats">
                    {stats.map((stat) => (
                      <li key={stat.key} data-key={stat.key}>
                        <Icon name={stat.icon} size={13} />
                        <b>{stat.value}</b>
                        <span>{stat.label}</span>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <div className="gi-home-card-title">
                  <b>{titleName}</b>
                  <p>{heroTagline}</p>
                </div>
              </div>
              <a
                className="gi-home-card-arrow"
                href={profileHref}
                aria-label={copy.homeProfileCta}
              >
                <Icon name="chevron" size={20} />
              </a>
            </article>

            <a className="gi-home-hero-cta" href={profileHref}>
              <Icon name="spark" size={18} />
              <span>{copy.homeHeroCta}</span>
              <Icon name="chevron" size={18} />
            </a>
          </div>

          <div className="gi-home-art" aria-hidden="true">
            <div className="gi-home-globe">
              <div className="gi-home-globe-atmo" />
              <div className="gi-home-globe-sphere" />
              <div className="gi-home-globe-shade" />
              <div className="gi-home-globe-rim" />
            </div>
            <span className="gi-home-orbit gi-home-orbit--a" />
            <span className="gi-home-orbit gi-home-orbit--b" />
          </div>
        </section>

        <section className="gi-home-panels" aria-label={copy.homeNavProfile}>
          <article className="gi-home-panel gi-home-panel--rank">
            <header className="gi-home-panel-head">
              <span className="gi-home-panel-icon">
                <Icon name="gamepad" size={16} />
              </span>
              <div>
                <span className="gi-home-panel-kicker">{copy.homeRankingKicker}</span>
                <h2>{copy.homeRankingTitle}</h2>
              </div>
              {ranking.length > 0 ? (
                <a className="gi-home-panel-link" href={`${profileHref}#games`}>
                  {copy.homeSeeAll}
                  <Icon name="chevron" size={13} />
                </a>
              ) : null}
            </header>
            <p className="gi-home-panel-note">{copy.homeRankingNote}</p>

            {ranking.length === 0 ? (
              <p className="gi-home-panel-empty">{copy.libraryEmpty}</p>
            ) : (
              <ol className="gi-home-rank">
                {ranking.map((game, index) => (
                  <li key={game.appId}>
                    <span className="gi-home-rank-no">{index + 1}</span>
                    <span className="gi-home-rank-cover">
                      {game.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={game.coverUrl} alt="" width={184} height={86} loading="lazy" />
                      ) : (
                        <span aria-hidden="true" />
                      )}
                    </span>
                    <span className="gi-home-rank-main">
                      <b>{game.name}</b>
                      <small>{formatPlaytime(game.playtimeMinutes, tag)}</small>
                      {game.lastPlayedAt ? (
                        <small>
                          {fill(copy.recentLastPlayed, {
                            date: formatDate(game.lastPlayedAt, tag) ?? '',
                          })}
                        </small>
                      ) : null}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </article>

          <article className="gi-home-panel gi-home-panel--chart">
            <header className="gi-home-panel-head">
              <span className="gi-home-panel-icon gi-home-panel-icon--cyan">
                <Icon name="layers" size={16} />
              </span>
              <div>
                <span className="gi-home-panel-kicker">{copy.homeCompositionKicker}</span>
                <h2>{copy.homeCompositionTitle}</h2>
              </div>
              {composition.length > 0 ? (
                <a className="gi-home-panel-link" href={`${profileHref}#arcs`}>
                  {copy.homeSeeAll}
                  <Icon name="chevron" size={13} />
                </a>
              ) : null}
            </header>
            <p className="gi-home-panel-note">{copy.homeCompositionNote}</p>

            {composition.length === 0 ? (
              <p className="gi-home-panel-empty">{copy.homeCompositionEmpty}</p>
            ) : (
              <ul className="gi-home-bars">
                {composition.map((arc) => (
                  <li key={arc.id} style={{ ['--arc' as string]: arcColors[arc.id] }}>
                    <span className="gi-home-bar-name">
                      <i aria-hidden="true" />
                      {arcCopy[arc.id]?.name ?? arc.id}
                    </span>
                    <span className="gi-home-bar-track">
                      <i style={{ width: `${(arc.hours / maxArcHours) * 100}%` }} />
                    </span>
                    <span className="gi-home-bar-value">
                      {fill(copy.arcHours, { hours: formatNumber(Math.round(arc.hours), tag) })}
                      <small>{Math.round(arc.share * 100)}%</small>
                    </span>
                  </li>
                ))}
              </ul>
            )}

            {signature.analysis.unclassifiedHours > 0 ? (
              <p className="gi-home-panel-foot">
                {fill(copy.homeCompositionUnclassified, {
                  hours: formatPlaytime(signature.analysis.unclassifiedHours * 60, tag),
                })}
              </p>
            ) : null}
          </article>

          <article className="gi-home-panel gi-home-panel--recent">
            <header className="gi-home-panel-head">
              <span className="gi-home-panel-icon gi-home-panel-icon--pink">
                <Icon name="clock" size={16} />
              </span>
              <div>
                <span className="gi-home-panel-kicker">{copy.homeRecentKicker}</span>
                <h2>{copy.homeRecentTitle}</h2>
              </div>
              {recentActivity.available ? (
                <a className="gi-home-panel-link" href={`${profileHref}#recent`}>
                  {copy.homeSeeAll}
                  <Icon name="chevron" size={13} />
                </a>
              ) : null}
            </header>

            {recentActivity.available ? (
              <>
                <div className="gi-home-recent-counts">
                  <div>
                    <b>{formatNumber(recentActivity.last30.length, tag)}</b>
                    <span>{copy.homeRecent30}</span>
                  </div>
                  <div>
                    <b>{formatNumber(recentActivity.lastYear.length, tag)}</b>
                    <span>{copy.homeRecentYear}</span>
                  </div>
                </div>

                {recent.length === 0 ? (
                  <p className="gi-home-panel-empty">{copy.homeRecentEmpty}</p>
                ) : (
                  <ul className="gi-home-recent">
                    {recent.map((entry) => (
                      <li key={entry.appId}>
                        <span className="gi-home-recent-cover">
                          {entry.coverUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={entry.coverUrl} alt="" width={184} height={86} loading="lazy" />
                          ) : (
                            <span aria-hidden="true" />
                          )}
                        </span>
                        <span className="gi-home-recent-main">
                          <b>{entry.name}</b>
                          <small>{formatDate(entry.lastPlayedAt, tag) ?? '—'}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </>
            ) : (
              <p className="gi-home-panel-empty">{copy.recentEmpty}</p>
            )}
          </article>
        </section>

        <section className="gi-home-cta" aria-labelledby="gi-home-cta-title">
          <span className="gi-home-cta-orb" aria-hidden="true" />
          <div className="gi-home-cta-copy">
            <h2 id="gi-home-cta-title">{copy.homeCtaTitle}</h2>
            <p>{copy.homeCtaBody}</p>
          </div>
          <a className="gi-home-cta-btn" href={profileHref}>
            {copy.homeCtaButton}
            <Icon name="chevron" size={16} />
          </a>
        </section>
      </main>

      <footer className="gi-home-footer">
        <div className="gi-home-footer-main">
          <span className={`gi-home-footer-badge ${isLive ? 'is-live' : 'is-mock'}`}>
            {sourceLabel}
          </span>
          <p>
            {isLive ? copy.liveNote : copy.mockNote} {copy.footerNoRank}{' '}
            {importedLabel ? fill(copy.footerSource, { date: importedLabel }) : ''}
          </p>
        </div>
        <div className="gi-home-footer-meta">
          <span>
            {copy.brand} · {theme.name}
          </span>
          <span>{copy.homeEarthCredit}</span>
        </div>
      </footer>
    </div>
  );
}
