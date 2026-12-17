import { buildPageData, homePath, profilePath } from '@/lib/page-data';
import { fill, formatDemoMonth, formatNumber } from '@/domain/format';
import type { Locale } from '@/types/player';
import { HomeGlobe } from './home/HomeGlobe';
import { HomeTime } from './home/HomeTime';
import { ProfileShare } from './home/ProfileShare';
import { getHomeDemoProfileProof, getHomeDemoShareCard } from './home/homeDemoShareCard';
import {
  HOME_AGGREGATE_MIN_PLAYERS,
  HOME_AGGREGATE_PLAYERS,
  HOME_CITY_MIN_PLAYERS,
  HOME_CITY_STATS,
  HOME_DEMO_ACHIEVEMENTS,
  HOME_DEMO_DATE_RANGE,
  HOME_DEMO_LIBRARY_GAMES,
  HOME_DEMO_NEVER_PLAYED,
  HOME_DEMO_TIME,
  HOME_DEMO_TOP_GAMES,
  HOME_DEMO_TOTAL_HOURS,
  HOME_WALL_GAMES,
  filterQualifiedCities,
  homeDemoCoverUrl,
  homeDemoGameName,
  homeDemoPercent,
} from './home/homeDemoData';

type SearchParams = Promise<{ player?: string }>;

/**
 * 首页 M7 四段式（方向 D：分享卡当主角）：第一屏左侧直接展示档案页同一组件
 * renderCard() 生成的 1200×630 真分享卡，右侧是标题 + 三行可派生证明 + 唯一
 * CTA，底部是跨度行与分享条；第二屏多年可切粒度时间轴（月表派生），
 * 第三屏 12 城地球、第四屏能做什么 + 愿景不变。
 *
 * 红线：全页只有一个转化入口（首屏「开启我的档案」），第二、三屏不放第二个
 * 按钮或链接式入口（地球热点与分享渠道不是注册/账户入口）；页内所有示例
 * 数字都来自 homeDemoData 或档案页现有 mock 轨迹派生（示例数据，不得进入
 * /player 或任何档案页数据源）；旧封面墙 / 空槽 / 时间轴已从首页移除。
 *
 * 文案全部走主题 copy（m7* 键，中英双份）；本组件只负责取玩家参数以便
 * CTA / 分享 / 语言切换保留 ?player=，演示数字不随 ?player= 变化。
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

  const longest = HOME_DEMO_TOP_GAMES[0] ?? HOME_WALL_GAMES.reduce((best, game) => (game.hours > best.hours ? game : best));
  const aggregateSufficient = HOME_AGGREGATE_PLAYERS >= HOME_AGGREGATE_MIN_PLAYERS;

  const profileName = copy.m7ProfileName;
  const shareTopGames = HOME_DEMO_TOP_GAMES.slice(0, 3).map((game) => ({
    appId: game.appId,
    name: homeDemoGameName(game, locale),
    hours: game.hours,
    coverUrl: homeDemoCoverUrl(game),
  }));
  const demoCardUri = await getHomeDemoShareCard(locale);
  const profileProof = getHomeDemoProfileProof(locale);
  const proof1Desc = fill(copy.m7DProof1Desc, {
    name: homeDemoGameName(longest, locale),
    pct: homeDemoPercent(longest),
  });
  const proof2Desc = fill(copy.m7DProof2Desc, {
    perfect: formatNumber(profileProof.perfectCount, tag),
  });
  const proof3Desc = fill(copy.m7DProof3Desc, { arc: profileProof.arcName });
  const spanStart = formatDemoMonth(HOME_DEMO_DATE_RANGE.start, locale);
  const spanEnd = formatDemoMonth(HOME_DEMO_DATE_RANGE.end, locale);
  const spanText = fill(copy.m7DSpan, {
    start: spanStart,
    end: spanEnd,
    games: formatNumber(HOME_DEMO_LIBRARY_GAMES, tag),
    achievements: formatNumber(HOME_DEMO_ACHIEVEMENTS, tag),
    perfect: formatNumber(profileProof.perfectCount, tag),
  });

  // Time screen: every number below is derived from the single monthly table
  // (see timeDemoData.js); no year/month/hour values are written by hand here.
  const time = HOME_DEMO_TIME;
  const timePeak = time.stats.peakYear;
  const timePeakMonth = time.stats.peakMonth;
  const timeStreak = time.stats.longestStreak;
  const timeSubText = fill(copy.m7TimeSub, {
    startYear: time.range.start ? String(time.range.start).slice(0, 4) : '—',
    endYear: time.range.end ? String(time.range.end).slice(0, 4) : '—',
  });
  const timeFootText = fill(copy.m7TimeFoot, {
    dated: formatNumber(time.datedGames, tag),
    hours: formatNumber(Math.round(time.totalHours), tag),
    months: formatNumber(time.range.months, tag),
    start: formatDemoMonth(time.range.start, locale),
    end: formatDemoMonth(time.range.end, locale),
  });
  const timePeakValue = timePeak
    ? fill(copy.m7TimeStoryPeakValue, {
        year: String(timePeak.year),
        hours: formatNumber(Math.round(timePeak.hours), tag),
      })
    : '—';
  const timePeakNote = timePeak?.top
    ? fill(copy.m7TimeStoryPeakNote, {
        games: formatNumber(timePeak.gameCount, tag),
        top: homeDemoGameName(timePeak.top, locale),
        topHours: formatNumber(Math.round(timePeak.top.hours), tag),
      })
    : '';
  const timeStreakValue = fill(copy.m7TimeStreakValue, {
    months: formatNumber(timeStreak.months, tag),
  });
  const timeStreakRange = timeStreak.months > 0
    ? fill(copy.m7TimeAllRange, {
        start: formatDemoMonth(timeStreak.start, locale),
        end: formatDemoMonth(timeStreak.end, locale),
      })
    : '';
  const timePeakMonthValue = timePeakMonth
    ? fill(copy.m7TimeStoryMonthValue, {
        month: formatDemoMonth(timePeakMonth.key, locale),
        hours: formatNumber(Math.round(timePeakMonth.hours), tag),
      })
    : '—';
  const timePeakMonthNote = timePeakMonth?.top
    ? fill(copy.m7TimeStoryMonthNote, {
        top: homeDemoGameName(timePeakMonth.top, locale),
        games: formatNumber(timePeakMonth.gameCount, tag),
      })
    : '';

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
      <section className="gi-m7-s1 gi-m7-profile gi-m7-d1" aria-labelledby="gi-m7-d-title">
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

        <div className="gi-m7-d-inner">
          <div className="gi-m7-d-grid">
            <div className="gi-m7-d-stage">
              <div className="gi-m7-d-glow" aria-hidden="true" />
              <figure className="gi-m7-d-card">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={demoCardUri}
                  alt={copy.m7DCardAlt}
                  width={1200}
                  height={630}
                  loading="eager"
                  decoding="async"
                />
              </figure>
              <p className="gi-m7-d-cap">{copy.m7DCardCaption}</p>
            </div>

            <div className="gi-m7-d-copy">
              <p className="gi-m7-d-kicker">{copy.m7DKicker}</p>
              <h1 className="gi-m7-d-title" id="gi-m7-d-title">
                {fill(copy.m7DTitle, { hours: formatNumber(HOME_DEMO_TOTAL_HOURS, tag) })}
              </h1>
              <p className="gi-m7-d-sub">{copy.m7DSub}</p>
              <ul className="gi-m7-d-proof">
                <li>
                  <span className="gi-m7-d-proof-label">{copy.m7DProof1Label}</span>
                  <b className="gi-m7-d-proof-value">{formatNumber(longest.hours, tag)}h</b>
                  <span className="gi-m7-d-proof-desc">{proof1Desc}</span>
                </li>
                <li>
                  <span className="gi-m7-d-proof-label">{copy.m7DProof2Label}</span>
                  <b className="gi-m7-d-proof-value">{formatNumber(HOME_DEMO_ACHIEVEMENTS, tag)}</b>
                  <span className="gi-m7-d-proof-desc">{proof2Desc}</span>
                </li>
                <li>
                  <span className="gi-m7-d-proof-label">{copy.m7DProof3Label}</span>
                  <b className="gi-m7-d-proof-value">{profileProof.arcShare}%</b>
                  <span className="gi-m7-d-proof-desc">{proof3Desc}</span>
                </li>
              </ul>
              <a className="gi-m7-cta" href={profileHref}>
                <span>{copy.m7Cta}</span>
                <i aria-hidden="true">→</i>
              </a>
              <p className="gi-m7-d-trust">{copy.m7DTrust}</p>
            </div>
          </div>

          <div className="gi-m7-d-foot">
            <p className="gi-m7-d-span">{spanText}</p>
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

      <section className="gi-m7-time" aria-labelledby="gi-m7-time-title">
        <div className="gi-m7-time-head">
          <div className="gi-m7-time-l">
            <p className="gi-m7-eyebrow">
              <s aria-hidden="true" />
              {copy.m7TimeEyebrow}
            </p>
            <h2 className="gi-m7-h2" id="gi-m7-time-title">
              {copy.m7TimeTitle}
            </h2>
            <p className="gi-m7-lede gi-m7-time-sub">{timeSubText}</p>
          </div>
          <p className="gi-m7-time-demo">
            <i aria-hidden="true" />
            {copy.m7ProfileDemoNote}
          </p>
        </div>

        <div className="gi-m7-time-panel">
          <HomeTime
            locale={locale}
            data={{
              all: time.all,
              year: time.year,
              quarter: time.quarter,
              month: time.month,
            }}
            labels={{
              granularityAria: copy.m7TimeGranularityAria,
              modes: {
                all: copy.m7TimeAll,
                year: copy.m7TimeYear,
                quarter: copy.m7TimeQuarter,
                month: copy.m7TimeMonth,
              },
              peak: {
                all: copy.m7TimePeakAll,
                year: copy.m7TimePeakYear,
                quarter: copy.m7TimePeakQuarter,
                month: copy.m7TimePeakMonth,
              },
              tooltip: copy.m7TimeTooltip,
              tooltipEmpty: copy.m7TimeTooltipEmpty,
              yearLabel: copy.m7TimeYearLabel,
              quarterLabel: copy.m7TimeQuarterLabel,
              allRange: copy.m7TimeAllRange,
              hoverHint: copy.m7TimeHoverHint,
              scrollHint: copy.m7TimeScrollHint,
            }}
          />
          <p className="gi-m7-time-foot">{timeFootText}</p>
        </div>

        <div className="gi-m7-time-stories">
          <article className="gi-m7-time-story">
            <p className="gi-m7-time-story-label">{copy.m7TimeStoryPeakLabel}</p>
            <p className="gi-m7-time-story-value">{timePeakValue}</p>
            <p className="gi-m7-time-story-note">{timePeakNote}</p>
          </article>
          <article className="gi-m7-time-story">
            <p className="gi-m7-time-story-label">{copy.m7TimeStoryStreakLabel}</p>
            <p className="gi-m7-time-story-value">{timeStreakValue}</p>
            <p className="gi-m7-time-story-note">{timeStreakRange}</p>
          </article>
          <article className="gi-m7-time-story">
            <p className="gi-m7-time-story-label">{copy.m7TimeStoryMonthLabel}</p>
            <p className="gi-m7-time-story-value">{timePeakMonthValue}</p>
            <p className="gi-m7-time-story-note">{timePeakMonthNote}</p>
          </article>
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
                <b>{copy.m7RowOnF}</b>
                {copy.m7RowOnG}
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
