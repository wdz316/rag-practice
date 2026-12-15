import { buildPageData, homePath, profilePath } from '@/lib/page-data';
import { fill, formatNumber } from '@/domain/format';
import type { Locale } from '@/types/player';
import { HomeGlobe } from './home/HomeGlobe';
import { ProfileShare } from './home/ProfileShare';
import {
  HOME_AGGREGATE_MIN_PLAYERS,
  HOME_AGGREGATE_PLAYERS,
  HOME_CITY_MIN_PLAYERS,
  HOME_CITY_STATS,
  HOME_DEMO_ACHIEVEMENTS,
  HOME_DEMO_LIBRARY_GAMES,
  HOME_DEMO_NEVER_PLAYED,
  HOME_DEMO_TIMELINE_YEARS,
  HOME_DEMO_TOP_GAMES,
  HOME_DEMO_TOTAL_HOURS,
  HOME_WALL_GAMES,
  filterQualifiedCities,
  homeDemoCoverUrl,
  homeDemoGameName,
} from './home/homeDemoData';

type SearchParams = Promise<{ player?: string }>;

/**
 * 首页 M7 三段式（方向 C）：第一屏整屏就是一份「别人的档案」实拍（头图带、
 * 小字 + 标题、头像/昵称/签名、三项数字、最爱游戏 Top5、时间轴、唯一 CTA 与
 * 分享弹层），第二屏示例数据（12 城地球 + 示例卡 + 聚合下限闸门），第三屏
 * 能做什么 + 愿景。
 *
 * 红线：全页只有一个转化入口（首屏「开启我的档案」），第二、三屏不放第二个
 * 按钮或链接式入口（地球热点是演示交互按钮，不是转化 CTA；分享弹层里的
 * 渠道按钮是分享操作，不是注册或账户入口）；页内所有示例数字都来自
 * homeDemoData（示例数据，不得进入 /player 或任何档案页数据源）；本阶段纯
 * 前端，不新增接口。旧封面墙与 GlobalHeat 文件保留留档但不再被首页引用，
 * 空槽常量、墙面与展框样式均已下线。
 *
 * 文案全部走主题 copy（m7* 键，中英双份）；本组件只负责取玩家参数以便
 * CTA / 分享 / 语言切换保留 ?player=，不使用签名数据渲染任何数字。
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
  const { theme, playerParam } = data;
  const copy = theme.copy;
  const tag = theme.locale;

  const profileHref = profilePath(locale, playerParam);
  const enHome = homePath('en', playerParam);
  const zhHome = homePath('zh', playerParam);

  const longest = HOME_WALL_GAMES.reduce((best, game) => (game.hours > best.hours ? game : best));
  const aggregateSufficient = HOME_AGGREGATE_PLAYERS >= HOME_AGGREGATE_MIN_PLAYERS;

  const trustItems = [copy.m7Trust1, copy.m7Trust2, copy.m7Trust3, copy.m7Trust4];
  const profileName = copy.m7ProfileName;
  const favoriteGames = HOME_DEMO_TOP_GAMES.map((game) => ({
    appId: game.appId,
    name: homeDemoGameName(game, locale),
    hours: game.hours,
    coverUrl: homeDemoCoverUrl(game),
  }));
  const shareTopGames = favoriteGames.slice(0, 3);

  // Globe demo data: 12 cities derived from the 128-title pool; cities under
  // HOME_CITY_MIN_PLAYERS are filtered out before rendering (never shown as 0).
  const qualifiedCities = filterQualifiedCities(HOME_CITY_STATS, HOME_CITY_MIN_PLAYERS);
  const globeCities = qualifiedCities.map((city) => ({
    id: city.id,
    name: locale === 'zh' ? city.nameZh : city.nameEn,
    share: city.share,
    lat: city.lat,
    lon: city.lon,
    players: city.players,
    games: city.games.map((game) => ({
      name: locale === 'zh' ? game.nameZh : game.nameEn,
      share: game.share,
    })),
  }));


  return (
    <div className="gi-m7">
      <section className="gi-m7-s1 gi-m7-profile" aria-labelledby="gi-m7-profile-title">
        <div className="gi-m7-pf-banner" aria-hidden="true" />
        <header className="gi-m7-top gi-m7-pf-top">
          <div className="gi-m7-brand">
            <span className="gi-m7-mark" aria-hidden="true">
              GI
            </span>
            <span className="gi-m7-brand-name">
              {copy.m7BrandMain}
              <i>{copy.m7BrandSub}</i>
            </span>
          </div>
          <nav className="gi-m7-nav" aria-label={copy.homeNavLabel}>
            <a className="is-on" href={homePath(locale, playerParam)} aria-current="page">
              {copy.homeNavHome}
            </a>
            <span>{copy.homeNavPlanet}</span>
            <span>{copy.homeNavProfile}</span>
            <span>{copy.homeNavAnnual}</span>
          </nav>
          <div className="gi-m7-top-right">
            <span className="gi-m7-tag gi-m7-pf-demo">
              <i aria-hidden="true" />
              {copy.m7ProfileDemoNote}
            </span>
            <span className="gi-m7-lang" role="group" aria-label={copy.languageLabel}>
              <a
                href={enHome}
                hrefLang="en"
                className={locale === 'en' ? 'is-on' : undefined}
                aria-current={locale === 'en' ? 'page' : undefined}
              >
                EN
              </a>
              <a
                href={zhHome}
                hrefLang="zh-CN"
                className={locale === 'zh' ? 'is-on' : undefined}
                aria-current={locale === 'zh' ? 'page' : undefined}
              >
                {copy.langChinese}
              </a>
            </span>
          </div>
        </header>

        <div className="gi-m7-pf-inner">
          <div className="gi-m7-pf-intro">
            <p className="gi-m7-pf-kicker">{copy.m7ProfileKicker}</p>
            <h1 className="gi-m7-pf-title" id="gi-m7-profile-title">
              {copy.m7ProfileTitleA}
              <b>{copy.m7ProfileTitleHi}</b>
            </h1>
          </div>

          <div className="gi-m7-pf-identity">
            <span
              className="gi-m7-pf-avatar"
              role="img"
              aria-label={fill(copy.avatarAlt, { name: profileName })}
            />
            <div className="gi-m7-pf-idtext">
              <p className="gi-m7-pf-name">{profileName}</p>
              <p className="gi-m7-pf-sign">{copy.m7ProfileSignature}</p>
            </div>
            <div className="gi-m7-pf-stats">
              <div className="gi-m7-pf-stat">
                <strong>{formatNumber(HOME_DEMO_TOTAL_HOURS, tag)}</strong>
                <span>{copy.m7ProfileStatHours}</span>
              </div>
              <div className="gi-m7-pf-stat">
                <strong>{formatNumber(HOME_DEMO_LIBRARY_GAMES, tag)}</strong>
                <span>{copy.m7ProfileStatGames}</span>
              </div>
              <div className="gi-m7-pf-stat">
                <strong>{formatNumber(HOME_DEMO_ACHIEVEMENTS, tag)}</strong>
                <span>{copy.m7ProfileStatAchievements}</span>
              </div>
            </div>
          </div>

          <section className="gi-m7-pf-fav" aria-labelledby="gi-m7-pf-fav-title">
            <h2 className="gi-m7-pf-sec" id="gi-m7-pf-fav-title">
              {copy.m7ProfileFavLabel}
            </h2>
            <div className="gi-m7-pf-cards-wrap">
              <ul className="gi-m7-pf-cards">
                {favoriteGames.map((game) => (
                  <li className="gi-m7-pf-card" key={game.appId} data-app={game.appId}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={game.coverUrl}
                      alt={fill(copy.coverAlt, { name: game.name })}
                      width={616}
                      height={353}
                      loading="eager"
                      draggable={false}
                    />
                    <span className="gi-m7-pf-card-hrs">
                      {fill(copy.m7ProfileHoursShort, { hours: formatNumber(game.hours, tag) })}
                    </span>
                    <span className="gi-m7-pf-card-shade" aria-hidden="true" />
                    <span className="gi-m7-pf-card-name">{game.name}</span>
                  </li>
                ))}
              </ul>
              <span className="gi-m7-pf-cards-fade" aria-hidden="true" />
              <span className="gi-m7-pf-swipe">{copy.m7ProfileSwipeHint}</span>
            </div>
          </section>

          <section className="gi-m7-pf-timeline" aria-labelledby="gi-m7-pf-timeline-title">
            <h2 className="gi-m7-pf-sec" id="gi-m7-pf-timeline-title">
              {copy.m7ProfileTimelineLabel}
            </h2>
            <ol className="gi-m7-pf-tl">
              {HOME_DEMO_TIMELINE_YEARS.map((year) => (
                <li key={year}>
                  <i aria-hidden="true" />
                  <span>{year}</span>
                </li>
              ))}
            </ol>
          </section>

          <div className="gi-m7-pf-actions">
            <div className="gi-m7-pf-actions-l">
              <a className="gi-m7-cta" href={profileHref}>
                <span>{copy.m7Cta}</span>
                <i aria-hidden="true">→</i>
              </a>
              <p className="gi-m7-trust">
                {trustItems.map((item) => (
                  <span key={item}>{item}</span>
                ))}
              </p>
            </div>
            <ProfileShare
              locale={locale}
              totalHours={HOME_DEMO_TOTAL_HOURS}
              gameCount={HOME_DEMO_LIBRARY_GAMES}
              achievements={HOME_DEMO_ACHIEVEMENTS}
              topGames={shareTopGames}
              labels={{
                shareOpen: copy.m7ProfileShareOpen,
                dialogTitle: copy.m7ProfileShareDialogTitle,
                dialogNote: copy.m7ProfileShareDialogNote,
                close: copy.m7ProfileShareClose,
                previewLabel: copy.m7ProfileSharePreviewLabel,
                copyLink: copy.m7ProfileShareCopyLink,
                copy: copy.m7ProfileShareCopy,
                copied: copy.m7ProfileShareCopied,
                copyFailed: copy.m7ProfileShareCopyFailed,
                wechat: copy.m7ProfileShareWechat,
                weibo: copy.m7ProfileShareWeibo,
                soon: copy.m7ProfileShareSoon,
                cardDemo: copy.m7ProfileShareCardDemo,
                top3: copy.m7ProfileShareTop3,
                statHours: copy.m7ProfileStatHours,
                statGames: copy.m7ProfileStatGames,
                statAchievements: copy.m7ProfileStatAchievements,
                name: profileName,
                signature: copy.m7ProfileSignature,
                avatarLabel: fill(copy.avatarAlt, { name: profileName }),
                coverAlt: copy.coverAlt,
              }}
            />
          </div>
        </div>
      </section>

      <section className="gi-m7-s2" aria-labelledby="gi-m7-s2-title">
        <div className="gi-m7-s2-top">
          <div className="gi-m7-s2-l">
            <p className="gi-m7-eyebrow">
              <s aria-hidden="true" />
              {copy.m7S2Eyebrow}
            </p>
            <h2 className="gi-m7-h2" id="gi-m7-s2-title">
              {copy.m7S2TitleA}
              <br />
              {copy.m7S2TitleB}
            </h2>
            <p className="gi-m7-lede">
              {copy.m7S2Lede1a}
              <b>{copy.m7S2Lede1b}</b>
              {copy.m7S2Lede1c}
              <br />
              {copy.m7S2Lede2}
            </p>
          </div>
          <HomeGlobe
            cities={globeCities}
            totalHours={HOME_DEMO_TOTAL_HOURS}
            labels={{
              note: copy.m7GlobeNote,
              demo: copy.m7GlobeDemo,
              panelTitle: copy.m7GlobePanelTitle,
              aria: copy.m7GlobeAria,
              global: copy.m7GlobeGlobal,
              share: copy.m7GlobeShare,
              cityPlayers: copy.m7GlobeCityPlayers,
              totalHoursLabel: copy.m7GlobeTotalHours,
              topGames: copy.m7GlobeTopGames,
              topCities: copy.m7GlobeTopCities,
              peopleUnit: copy.m7GlobePeopleUnit,
              threshold: copy.m7GlobeThreshold,
              hint: copy.m7GlobeHint,
              pick: copy.m7GlobePick,
              summary: copy.m7GlobeSummary
                .replace('{cities}', String(qualifiedCities.length))
                .replace('{titles}', formatNumber(HOME_WALL_GAMES.length, tag)),
              hoursUnit: copy.m7StatHours,
              titlesUnit: copy.m7UnitTitles,
            }}
          />
        </div>
        <div className="gi-m7-cards">
          <article className="gi-m7-card">
            <span className="gi-m7-card-demo">{copy.m7DemoShort}</span>
            <p className="gi-m7-card-lab">{copy.m7CardTotalLabel}</p>
            <p className="gi-m7-card-num">
              {formatNumber(HOME_DEMO_TOTAL_HOURS, tag)}
              <small>h</small>
            </p>
            <p className="gi-m7-card-note">{copy.m7CardTotalNote}</p>
          </article>
          <article className="gi-m7-card">
            <span className="gi-m7-card-demo">{copy.m7DemoShort}</span>
            <p className="gi-m7-card-lab">{copy.m7CardLongestLabel}</p>
            <p className="gi-m7-card-num">
              {formatNumber(longest.hours, tag)}
              <small>h</small>
            </p>
            <p className="gi-m7-card-note">{copy.m7CardLongestNote}</p>
          </article>
          <article className="gi-m7-card">
            <span className="gi-m7-card-demo">{copy.m7DemoShort}</span>
            <p className="gi-m7-card-lab">{copy.m7CardNeverLabel}</p>
            <p className="gi-m7-card-num">
              {formatNumber(HOME_DEMO_NEVER_PLAYED, tag)}
              <small>{copy.m7UnitTitles}</small>
            </p>
            <p className="gi-m7-card-note">{copy.m7CardNeverNote}</p>
          </article>
        </div>
        {aggregateSufficient ? (
          <div className="gi-m7-gate">
            <span className="gi-m7-gate-dot" aria-hidden="true" />
            <p>{copy.m7GateOk.replace('{count}', formatNumber(HOME_AGGREGATE_PLAYERS, tag))}</p>
          </div>
        ) : (
          <div className="gi-m7-gate">
            <span className="gi-m7-gate-dot" aria-hidden="true" />
            <p>
              {copy.m7GateA}
              <b>{copy.m7GateB}</b>
              {copy.m7GateC}
            </p>
          </div>
        )}
      </section>

      <section className="gi-m7-s3" aria-labelledby="gi-m7-s3-title">
        <div className="gi-m7-s3-top">
          <div className="gi-m7-s3-l">
            <p className="gi-m7-eyebrow">
              <s aria-hidden="true" />
              {copy.m7S3Eyebrow}
            </p>
            <h2 className="gi-m7-h2" id="gi-m7-s3-title">
              {copy.m7S3TitleA}
              <br />
              {copy.m7S3TitleB}
            </h2>
            <p className="gi-m7-lede">
              {copy.m7S3Lede1}
              <br />
              {copy.m7S3Lede2}
            </p>
          </div>
          <div className="gi-m7-rows">
            <div className="gi-m7-rowitem is-on">
              <p className="gi-m7-rowitem-st">
                <i aria-hidden="true" />
                {copy.m7RowShipped}
              </p>
              <p className="gi-m7-rowitem-txt">
                {copy.m7RowOnA}
                <b>{copy.m7RowOnB}</b>
                {copy.m7RowOnC}
                <b>{copy.m7RowOnD}</b>
                {copy.m7RowOnE}
              </p>
            </div>
            <div className="gi-m7-rowitem is-doing">
              <p className="gi-m7-rowitem-st">
                <i aria-hidden="true" />
                {copy.m7RowDoing}
              </p>
              <p className="gi-m7-rowitem-txt">
                {copy.m7RowDoingA}
                <b>{copy.m7RowDoingB}</b>
                {copy.m7RowDoingC}
                <b>{copy.m7RowDoingD}</b>
                {copy.m7RowDoingE}
                <b>{copy.m7RowDoingF}</b>
              </p>
            </div>
          </div>
        </div>

        <div className="gi-m7-vision">
          <p className="gi-m7-vision-lab">{copy.m7VisionLabel}</p>
          <p className="gi-m7-vision-body">
            {copy.m7Vision1}
            <br />
            {copy.m7Vision2}
            <br />
            {copy.m7Vision3a}
            <i>{copy.m7Vision3Seen}</i>
            {copy.m7Vision3b}
            <b>{copy.m7Vision3Hi}</b>
            {copy.m7Vision3c}
          </p>
        </div>

        <footer className="gi-m7-foot">
          <span>{copy.m7FootLeft}</span>
          <span>
            <b>GI</b> · {copy.m7FootBrand.replace('GI · ', '')}
          </span>
        </footer>
      </section>
    </div>
  );
}
