import { PlayerAvatar } from '@/components/identity/PlayerAvatar';
import { Icon } from '@/components/ui/Icon';
import { DEMO_GLOBAL } from '@/data/demo-global';
import { fill, formatDate, formatDateCompact, formatNumber, formatPlaytime } from '@/domain/format';
import { buildPageData, homePath, profilePath } from '@/lib/page-data';
import type { Locale } from '@/types/player';
import { CardSpotlight, HeatHotspots, HeatPanel } from './home/GlobalHeat';
import { PlanetMark } from './home/PlanetMark';

type SearchParams = Promise<{ player?: string }>;

/**
 * The GI landing page: the reference composition (nav, hero with the player's
 * card, three panels) with only figures this library can support. The hero
 * pill under the card is the page's single entry point, by design decision.
 *
 * There is no account system behind this page, so the single entry point opens
 * the player's own archive. Panels never show invented global percentages or a
 * year-by-year playtime series that Steam does not expose; the overview counts
 * dated achievement unlocks instead, and the split uses recorded hours.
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
  const { copy, arcs: arcCopy, arcColors } = theme;
  const tag = theme.locale;
  const homeHref = homePath(locale, playerParam);
  const profileHref = profilePath(locale, playerParam);
  const enHome = homePath('en', playerParam);
  const zhHome = homePath('zh', playerParam);

  const sourceLabel = isLive ? copy.liveBadge : copy.mockBadge;
  const importedLabel = importedOn ? formatDate(importedOn, tag) : null;

  const ranking = [...player.games]
    .filter((game) => game.availability === 'public' && game.playtimeMinutes > 0)
    .sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || a.appId - b.appId)
    .slice(0, 5);

  const composition = Object.values(signature.arcById)
    .filter((arc) => arc.hours > 0)
    .sort((a, b) => b.hours - a.hours || a.id.localeCompare(b.id));

  const identityCopy =
    theme.titles[signature.identity.titleId] ?? theme.titles.INSUFFICIENT;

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

  const timeline = signature.achievementTimeline;
  const chartWidth = 360;
  const chartHeight = 168;
  const chartPad = { top: 14, right: 12, bottom: 26, left: 30 };
  const plotWidth = chartWidth - chartPad.left - chartPad.right;
  const plotHeight = chartHeight - chartPad.top - chartPad.bottom;
  const pointX = (index: number) =>
    chartPad.left +
    (timeline.years.length > 1 ? (index / (timeline.years.length - 1)) * plotWidth : plotWidth / 2);
  const pointY = (value: number) =>
    chartPad.top + plotHeight - (timeline.max > 0 ? value / timeline.max : 0) * plotHeight;
  // Grid lines at 0, a round midpoint and the real maximum — never invented.
  const midTick = Math.max(1, Math.round(timeline.max / 10) * 5);
  const yTicks = [...new Set([0, midTick, timeline.max])].filter(
    (tick) => tick >= 0 && tick <= timeline.max,
  );

  const donutRadius = 52;
  const donutCircumference = 2 * Math.PI * donutRadius;
  let donutOffset = 0;
  const donutSegments = composition.map((arc) => {
    const length = arc.share * donutCircumference;
    const segment = {
      id: arc.id,
      length,
      offset: donutOffset,
      color: arcColors[arc.id],
      share: Math.round(arc.share * 100),
      hours: arc.hours,
    };
    donutOffset += length;
    return segment;
  });
  const unclassifiedShare =
    signature.analysis.totalHours > 0
      ? signature.analysis.unclassifiedHours / signature.analysis.totalHours
      : 0;

  // Demo-only regional heat for the clickable globe. Names are resolved to
  // this locale here; the figures themselves stay in the demo-labelled panel
  // below and never touch this player's real arcs above.
  const heatRegions = DEMO_GLOBAL.regions.map((region) => ({
    id: region.id,
    name: locale === 'zh' ? region.nameZh : region.nameEn,
    share: region.share,
    games: region.games,
  }));

  const nav = [
    { href: homeHref, label: copy.homeNavHome, current: true },
    { href: `${profileHref}#games`, label: copy.homeNavPlanet },
    { href: profileHref, label: copy.homeNavProfile },
    { href: '#panels', label: copy.homeNavAnnual },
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
              {item.current ? <Icon name="home" size={14} /> : null}
              {item.label}
            </a>
          ))}
          <details className="gi-home-more">
            <summary>
              {copy.homeNavMore}
              <span className="gi-home-caret" aria-hidden="true" />
            </summary>
            <div className="gi-home-more-menu">
              <a href={`${profileHref}#arcs`}>{copy.homeNavArcs}</a>
              <a href={`${profileHref}#vault`}>{copy.homeNavVault}</a>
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
              {copy.homeWelcome}
            </p>
            <h1 className="gi-home-title" id="gi-home-title">
              <span>{copy.homeTitleLine1}</span>
              {locale === 'zh' ? null : ' '}
              <span className="gi-home-title-accent">{copy.homeTitleLine2}</span>
            </h1>
            <p className="gi-home-sub">{copy.homeSubtitle}</p>

            <CardSpotlight className="gi-home-card">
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
                  <span className="gi-home-card-crown" aria-hidden="true">
                    <Icon name="crown" size={16} />
                  </span>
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
              </div>
              <div className="gi-home-card-bio">
                <b>{identityCopy.name}</b>
                <p>{identityCopy.tagline}</p>
              </div>
            </CardSpotlight>

            <a className="gi-home-hero-cta" href={profileHref}>
              <Icon name="rocket" size={18} />
              <span>{copy.homeHeroCta}</span>
              <Icon name="chevron" size={18} />
            </a>
          </div>

          <HeatHotspots regions={heatRegions} />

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

        <section className="gi-home-panels" id="panels" aria-label={copy.homePanelsLabel}>
          <article className="gi-home-panel gi-home-panel--rank">
            <header className="gi-home-panel-head">
              <span className="gi-home-panel-icon">
                <Icon name="gamepad" size={16} />
              </span>
              <div>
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
                    <span className="gi-home-rank-cover">
                      {game.coverUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={game.coverUrl} alt="" width={184} height={184} loading="lazy" />
                      ) : (
                        <span aria-hidden="true" />
                      )}
                      <span className="gi-home-rank-no">{index + 1}</span>
                    </span>
                    <span className="gi-home-rank-main">
                      <b>{game.name}</b>
                      <small>{formatPlaytime(game.playtimeMinutes, tag)}</small>
                      {game.lastPlayedAt ? (
                        <small
                          title={fill(copy.recentLastPlayed, {
                            date: formatDate(game.lastPlayedAt, tag) ?? '',
                          })}
                        >
                          {formatDateCompact(game.lastPlayedAt)}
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
                <h2>{copy.homeChartTitle}</h2>
              </div>
              {timeline.available ? (
                <a className="gi-home-panel-link" href={`${profileHref}#vault`}>
                  {copy.homeSeeAll}
                  <Icon name="chevron" size={13} />
                </a>
              ) : null}
            </header>
            <p className="gi-home-panel-note">{copy.homeChartNote}</p>

            {timeline.available ? (
              <div className="gi-home-chart">
                <svg
                  viewBox={`0 0 ${chartWidth} ${chartHeight}`}
                  role="img"
                  aria-label={`${copy.homeChartTitle}: ${timeline.startYear}–${timeline.endYear}`}
                >
                  {yTicks.map((tick) => (
                    <g key={tick}>
                      <line
                        x1={chartPad.left}
                        x2={chartWidth - chartPad.right}
                        y1={pointY(tick)}
                        y2={pointY(tick)}
                        className="gi-home-chart-grid"
                      />
                      <text
                        x={chartPad.left - 8}
                        y={pointY(tick) + 3}
                        textAnchor="end"
                        className="gi-home-chart-tick"
                      >
                        {tick}
                      </text>
                    </g>
                  ))}

                  {timeline.years.map((year, index) => (
                    <text
                      key={year}
                      x={pointX(index)}
                      y={chartHeight - 6}
                      textAnchor="middle"
                      className="gi-home-chart-year"
                    >
                      {year}
                    </text>
                  ))}

                  {timeline.series.map((series) => (
                    <g key={series.id} style={{ ['--arc' as string]: arcColors[series.id] }}>
                      <polyline
                        className="gi-home-chart-line"
                        points={series.counts
                          .map((count, index) => `${pointX(index)},${pointY(count)}`)
                          .join(' ')}
                      />
                      {series.counts.map((count, index) =>
                        count > 0 ? (
                          <circle
                            key={`${series.id}-${timeline.years[index]}`}
                            cx={pointX(index)}
                            cy={pointY(count)}
                            r={2.6}
                            className="gi-home-chart-dot"
                          />
                        ) : null,
                      )}
                    </g>
                  ))}
                </svg>

                <ul className="gi-home-chart-legend">
                  {timeline.series.map((series) => (
                    <li key={series.id} style={{ ['--arc' as string]: arcColors[series.id] }}>
                      <i aria-hidden="true" />
                      {arcCopy[series.id]?.name ?? series.id}
                    </li>
                  ))}
                </ul>
              </div>
            ) : (
              <p className="gi-home-panel-empty">{copy.homeChartEmpty}</p>
            )}
          </article>

          <article className="gi-home-panel gi-home-panel--dist">
            <header className="gi-home-panel-head">
              <span className="gi-home-panel-icon gi-home-panel-icon--pink">
                <Icon name="globe" size={16} />
              </span>
              <div>
                <h2>{copy.homeDistTitle}</h2>
              </div>
              {composition.length > 0 ? (
                <a className="gi-home-panel-link" href={`${profileHref}#arcs`}>
                  {copy.homeSeeAll}
                  <Icon name="chevron" size={13} />
                </a>
              ) : null}
            </header>
            <p className="gi-home-panel-note">{copy.homeDistNote}</p>

            {composition.length === 0 ? (
              <p className="gi-home-panel-empty">{copy.homeDistEmpty}</p>
            ) : (
              <div className="gi-home-dist">
                <div className="gi-home-donut">
                  <svg viewBox="0 0 140 140" aria-hidden="true">
                    <circle
                      cx="70"
                      cy="70"
                      r={donutRadius}
                      className="gi-home-donut-track"
                      strokeWidth="15"
                    />
                    <g transform="rotate(-90 70 70)">
                      {donutSegments.map((segment) => (
                        <circle
                          key={segment.id}
                          className="gi-home-donut-seg"
                          style={{ ['--arc' as string]: segment.color }}
                          cx="70"
                          cy="70"
                          r={donutRadius}
                          stroke={segment.color}
                          strokeWidth="15"
                          fill="none"
                          strokeDasharray={`${segment.length} ${donutCircumference - segment.length}`}
                          strokeDashoffset={-segment.offset}
                          strokeLinecap="butt"
                        />
                      ))}
                    </g>
                  </svg>
                  <div className="gi-home-donut-center">
                    <b>{formatNumber(Math.round(signature.analysis.totalHours), tag)}</b>
                    <span>{copy.homeDistCenter}</span>
                  </div>
                </div>

                <ul className="gi-home-dist-list">
                  {donutSegments.map((segment) => (
                    <li key={segment.id} style={{ ['--arc' as string]: segment.color }}>
                      <i aria-hidden="true" />
                      <span>{arcCopy[segment.id]?.name ?? segment.id}</span>
                      <b>{segment.share}%</b>
                      <small>{formatPlaytime(segment.hours * 60, tag)}</small>
                    </li>
                  ))}
                  {unclassifiedShare >= 0.005 ? (
                    <li className="is-muted">
                      <i aria-hidden="true" />
                      <span>
                        {fill(copy.homeDistUnclassified, {
                          share: Math.round(unclassifiedShare * 100),
                        })}
                      </span>
                    </li>
                  ) : null}
                </ul>
              </div>
            )}
          </article>
        </section>

        <HeatPanel
          regions={heatRegions}
          labels={{
            title: copy.homeHeatTitle,
            demo: copy.homeHeatDemo,
            note: copy.homeHeatNote,
            global: copy.homeHeatGlobal,
            shareLabel: copy.homeHeatShareLabel,
            topGames: copy.homeHeatTopGames,
          }}
        />

        <section className="gi-home-cta" aria-labelledby="gi-home-cta-title">
          <span className="gi-home-cta-orb" aria-hidden="true" />
          <span className="gi-home-cta-gem" aria-hidden="true">
            <Icon name="gem" size={24} />
          </span>
          <div className="gi-home-cta-copy">
            <h2 id="gi-home-cta-title">{copy.homeCtaTitle}</h2>
            <p>{copy.homeCtaBody}</p>
            <ul className="gi-home-feature-list">
              <li>
                <Icon name="gamepad" size={15} />
                {copy.homeFeature1}
              </li>
              <li>
                <Icon name="layers" size={15} />
                {copy.homeFeature2}
              </li>
              <li>
                <Icon name="share" size={15} />
                {copy.homeFeature3}
              </li>
            </ul>
          </div>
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
