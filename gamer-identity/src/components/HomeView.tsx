import { Icon } from '@/components/ui/Icon';
import { DEMO_GLOBAL } from '@/data/demo-global';
import { fill, formatDate, formatDateCompact, formatNumber, formatPlaytime, initials } from '@/domain/format';
import { buildPageData, homePath, profilePath } from '@/lib/page-data';
import type { Locale } from '@/types/player';
import { HeatHotspots, HeatHud } from './home/GlobalHeat';

type SearchParams = Promise<{ player?: string }>;

/**
 * The GI landing page in the graphite HUD composition: nav, a left column
 * led by the player's total hours, the free-spin WebGL globe with region
 * hotspots and its floating HUD card, and three bottom cards (real arc
 * bars, real recent play, demo-labelled regional heat). The hero pill is
 * still the page's single entry point, by design decision; the feature
 * band below the first screen carries no button.
 *
 * There is no account system behind this page, so the single entry point
 * opens the player's own archive. Figures are only what this library can
 * support: arcs split recorded hours, recent play anchors its 14-day
 * window on the newest dated record, and the regional shares remain
 * demo data, labelled wherever they render.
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
  const { copy, arcs: arcCopy } = theme;
  const tag = theme.locale;
  const homeHref = homePath(locale, playerParam);
  const profileHref = profilePath(locale, playerParam);
  const enHome = homePath('en', playerParam);
  const zhHome = homePath('zh', playerParam);

  const sourceLabel = isLive ? copy.liveBadge : copy.mockBadge;
  const importedLabel = importedOn ? formatDate(importedOn, tag) : null;

  const totalHours = Math.round(signature.analysis.totalHours);

  const composition = Object.values(signature.arcById)
    .filter((arc) => arc.hours > 0)
    .sort((a, b) => b.hours - a.hours || a.id.localeCompare(b.id));
  const topArc = composition[0] ?? null;
  const unclassifiedShare =
    signature.analysis.totalHours > 0
      ? signature.analysis.unclassifiedHours / signature.analysis.totalHours
      : 0;

  // Recent play: the 14-day window anchors on this library's newest dated
  // record (the same anchoring the profile windows use), never on today —
  // a stale library must not read as "not played recently".
  const publicTimed = player.games.filter(
    (game) => game.availability === 'public' && game.playtimeMinutes > 0,
  );
  const anchorMs = publicTimed.reduce((max, game) => {
    const t = game.lastPlayedAt ? Date.parse(game.lastPlayedAt) : NaN;
    return Number.isFinite(t) && t > max ? t : max;
  }, 0);
  const recentGames = (
    anchorMs > 0
      ? publicTimed.filter((game) => {
          const t = game.lastPlayedAt ? Date.parse(game.lastPlayedAt) : NaN;
          return Number.isFinite(t) && t >= anchorMs - 14 * 24 * 60 * 60 * 1000;
        })
      : []
  ).sort((a, b) => b.playtimeMinutes - a.playtimeMinutes || a.appId - b.appId);
  const recentRows = recentGames.slice(0, 3);
  const recentHours = Math.round(
    recentGames.reduce((sum, game) => sum + game.playtimeMinutes, 0) / 60,
  );

  const meta = [
    {
      key: 'games',
      label: copy.homeMetaGames,
      value: formatNumber(signature.analysis.analysedGames, tag),
    },
    ...(player.steamLevel != null
      ? [
          {
            key: 'level',
            label: copy.levelLabel,
            value: formatNumber(player.steamLevel, tag),
          },
        ]
      : []),
    ...(signature.trophies.available
      ? [
          {
            key: 'achievements',
            label: copy.homeMetaAchievements,
            value: formatNumber(signature.trophies.unlocked, tag),
          },
        ]
      : []),
  ];

  // Demo-only regional heat for the clickable globe. Names resolve to this
  // locale (with the other script kept as the latin/alternate line); the
  // figures stay inside the demo-labelled HUD and card on this page and
  // never touch this player's real arcs.
  const heatRegions = DEMO_GLOBAL.regions.map((region) => ({
    id: region.id,
    name: locale === 'zh' ? region.nameZh : region.nameEn,
    nameAlt: locale === 'zh' ? region.nameEn.toUpperCase() : region.nameZh,
    share: region.share,
    games: region.games,
  }));
  const heatByShare = [...heatRegions].sort((a, b) => b.share - a.share);

  const nav = [
    { href: homeHref, label: copy.homeNavHome, current: true },
    { href: `${profileHref}#games`, label: copy.homeNavPlanet },
    { href: profileHref, label: copy.homeNavProfile },
    { href: `${profileHref}#vault`, label: copy.homeNavAnnual },
  ];

  return (
    <div className="gi-home">
      <div className="gi-home-sky" aria-hidden="true" />

      <header className="gi-home-nav">
        <a className="gi-home-brand" href={homeHref} aria-label={`${copy.brand} ${copy.homeNavHome}`}>
          <span className="gi-home-logo" aria-hidden="true">
            GI
          </span>
          <span className="gi-home-brand-text">
            <b>{copy.homeBrandMain}</b>
            <small>{copy.homeBrandLatin}</small>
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
          <span className="gi-home-nav-name" aria-hidden="true">
            {player.personaName}
          </span>
          <span className="gi-home-avatar" title={player.personaName} aria-hidden="true">
            {player.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={player.avatarUrl} alt="" width={56} height={56} />
            ) : (
              initials(player.personaName)
            )}
          </span>
          <span className="gi-sr-only">{fill(copy.avatarAlt, { name: player.personaName })}</span>
        </div>
      </header>

      <main className="gi-home-main">
        <section className="gi-home-hero" aria-labelledby="gi-home-title">
          <div className="gi-home-copy">
            <p className="gi-home-kicker">{copy.homeEyebrow}</p>
            <h1 className="gi-home-big" id="gi-home-title">
              {formatNumber(totalHours, tag)}
              <small>{copy.homeStatHours}</small>
              <span className="gi-sr-only">
                {`${copy.homeTitleLine1}${locale === 'zh' ? '' : ' '}${copy.homeTitleLine2}`}
              </span>
            </h1>
            <p className="gi-home-sub">
              {fill(copy.homeHeroSub, {
                games: formatNumber(signature.analysis.analysedGames, tag),
                hours: formatNumber(totalHours, tag),
              })}
            </p>

            <ul className="gi-home-meta">
              {meta.map((item) => (
                <li key={item.key}>
                  {item.label}
                  <b>{item.value}</b>
                </li>
              ))}
            </ul>

            <div className="gi-home-srcline">
              <p>
                {copy.homeSrcLabel}　<b>{sourceLabel}</b>
              </p>
              <p>
                {copy.homeSyncLabel}　<b>{importedLabel ?? copy.homeSyncNone}</b>　·{' '}
                {copy.homeSyncReadonly}
              </p>
              <p>{copy.homeDemoScope}</p>
            </div>

            <div className="gi-home-hero-foot">
              <a className="gi-home-hero-cta" href={profileHref}>
                <span>{copy.homeHeroCta}</span>
                <Icon name="chevron" size={15} />
              </a>
              <p className="gi-home-legend">
                <span>
                  <i aria-hidden="true" />
                  {copy.homeLegendDrag}
                </span>
                <span>
                  <i aria-hidden="true" />
                  {copy.homeLegendHotspot}
                </span>
              </p>
            </div>
          </div>

          {/* The WebGL globe + its hotspot buttons (HeatHotspots renders both
              layers; on small screens the buttons become the chip row). */}
          <HeatHotspots regions={heatRegions} hint={copy.homeGlobeHint} />
          <HeatHud
            regions={heatRegions}
            totalHours={signature.analysis.totalHours}
            labels={{
              demo: copy.homeHeatDemo,
              global: copy.homeHeatGlobal,
              shareLabel: copy.homeHeatShareLabel,
              hourUnit: copy.homeStatHours,
              hottest: copy.homeHudHottest,
              topRegion: copy.homeHudTopRegion,
              regionsLine: fill(copy.homeHudRegions, { count: String(heatRegions.length) }),
            }}
          />

          <div className="gi-home-cardrow" role="group" aria-label={copy.homePanelsLabel}>
            <article className="gi-home-minicard" data-card="arcs">
              <header className="gi-home-minicard-head">
                <span>{copy.homeCardArcsTitle}</span>
                <i>{copy.homeCardArcsBy}</i>
              </header>
              {topArc ? (
                <>
                  <p className="gi-home-minicard-num">
                    {Math.round(topArc.share * 100)}
                    <em>% {arcCopy[topArc.id]?.name ?? topArc.id}</em>
                  </p>
                  {unclassifiedShare >= 0.01 ? (
                    <p className="gi-home-minicard-note">
                      {fill(copy.homeCardArcsNote, {
                        share: String(Math.round(unclassifiedShare * 100)),
                      })}
                    </p>
                  ) : null}
                  <div className="gi-home-bars" aria-hidden="true">
                    {composition.map((arc, index) => (
                      <i
                        key={arc.id}
                        className={index === 0 ? 'on' : undefined}
                        style={{
                          height: `${Math.max(6, Math.round((arc.share / topArc.share) * 100))}%`,
                        }}
                      />
                    ))}
                  </div>
                  <ul className="gi-sr-only">
                    {composition.map((arc) => (
                      <li key={arc.id}>
                        {arcCopy[arc.id]?.name ?? arc.id} {Math.round(arc.share * 100)}% ·{' '}
                        {formatPlaytime(arc.hours * 60, tag)}
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="gi-home-minicard-note">{copy.homeDistEmpty}</p>
              )}
            </article>

            <article className="gi-home-minicard" data-card="recent">
              <header className="gi-home-minicard-head">
                <span>{copy.homeCardRecentTitle}</span>
                <i>{copy.homeCardRecentWindow}</i>
              </header>
              <p className="gi-home-minicard-num">
                {formatNumber(recentGames.length, tag)}
                <em>{copy.homeStatGames}</em>
              </p>
              <p className="gi-home-minicard-note">
                {recentGames.length > 0
                  ? fill(copy.homeCardRecentNote, {
                      count: formatNumber(recentGames.length, tag),
                      hours: formatNumber(recentHours, tag),
                    })
                  : copy.recentEmpty}
              </p>
              {recentRows.length > 0 ? (
                <ul className="gi-home-minicard-rows gi-home-recent-rows">
                  {recentRows.map((game) => (
                    <li key={game.appId}>
                      <span>{game.name}</span>
                      <b>{formatPlaytime(game.playtimeMinutes, tag)}</b>
                      {game.lastPlayedAt ? (
                        <small
                          title={fill(copy.recentLastPlayed, {
                            date: formatDate(game.lastPlayedAt, tag) ?? '',
                          })}
                        >
                          {formatDateCompact(game.lastPlayedAt)}
                        </small>
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : null}
            </article>

            <article className="gi-home-minicard" data-card="heat">
              <header className="gi-home-minicard-head">
                <span>{copy.homeHeatTitle}</span>
                <span className="gi-home-demo-pill">{copy.homeHeatDemo}</span>
              </header>
              <p className="gi-home-minicard-num">
                {formatNumber(heatRegions.length, tag)}
                <em>{copy.homeCardHeatRegions}</em>
              </p>
              <p className="gi-home-minicard-note">{copy.homeHeatNote}</p>
              <ul className="gi-home-minicard-rows">
                {heatByShare.slice(0, 3).map((region) => (
                  <li key={region.id}>
                    <span>{region.name}</span>
                    <b>{region.share}%</b>
                  </li>
                ))}
              </ul>
            </article>
          </div>
        </section>

        <section className="gi-home-cta" aria-labelledby="gi-home-cta-title">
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
