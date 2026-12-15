import { buildPageData, homePath, profilePath } from '@/lib/page-data';
import { formatNumber } from '@/domain/format';
import type { Locale } from '@/types/player';
import { CoverWall, EmptySlotCard } from './home/CoverWall';
import { HomeGlobe } from './home/HomeGlobe';
import {
  HOME_AGGREGATE_MIN_PLAYERS,
  HOME_AGGREGATE_PLAYERS,
  HOME_CITY_MIN_PLAYERS,
  HOME_CITY_STATS,
  HOME_DEMO_NEVER_PLAYED,
  HOME_DEMO_TOTAL_HOURS,
  HOME_WALL_GAMES,
  filterQualifiedCities,
} from './home/homeDemoData';

type SearchParams = Promise<{ player?: string }>;

/**
 * 首页 M7 三段式（定稿方向）：第一屏定位 + 档案样品 + 唯一转化入口，
 * 第二屏示例数据（带「示例」标签，聚合区带样本下限闸门），第三屏能做什么
 * + 愿景。权重约 60/25/15。
 *
 * 红线：全页只有一个 CTA（首屏「开启我的档案」），第二、三屏不放第二个
 * 按钮或链接式入口（地球热点是演示交互按钮，不是转化 CTA）；页内所有
 * 示例数字都来自 homeDemoData（示例数据，不得进入 /player 或任何档案页
 * 数据源）；本阶段纯前端，不新增接口。
 * 第二屏主视觉为可旋转的地球（HomeGlobe，苔绿大气、延迟挂载 WebGL、2D
 * 降级、12 座城市点位与演示面板）；旧的 GlobalHeat.tsx 文件与旧样式仍保留
 * 未删未改，现无入口，等负责人决定去处。
 *
 * 文案全部走主题 copy（m7* 键，中英双份）；本组件只负责取玩家参数以便
 * CTA 与语言切换保留 ?player=，不使用签名数据渲染任何数字。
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
      <CoverWall
        locale={locale}
        labels={{
          slotTitle: copy.m7SlotTitle,
          slotSub: copy.m7SlotSub,
          slotAria: copy.m7SlotAria,
          spotTop: copy.m7SpotTop,
          spotOnWall: copy.m7SpotOnWall,
          achWord: copy.m7AchWord,
          noAch: copy.m7NoAch,
          ofTotal: copy.m7OfTotal,
          hoursUnit: copy.m7HoursUnit,
          hoursWord: copy.m7HoursWord,
        }}
      >
        <header className="gi-m7-top">
          <div className="gi-m7-brand">
            <span className="gi-m7-mark" aria-hidden="true">
              GI
            </span>
            <span className="gi-m7-brand-name">
              {copy.m7BrandMain}
              <i>{copy.m7BrandSub}</i>
            </span>
          </div>
          <div className="gi-m7-top-right">
            <span className="gi-m7-tag">
              <i aria-hidden="true" />
              {copy.m7DemoTag}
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

        <div className="gi-m7-hero">
          <p className="gi-m7-eyebrow">
            <s aria-hidden="true" />
            {copy.m7Eyebrow}
          </p>
          <h1 className="gi-m7-title">
            {copy.m7TitleA}
            {locale === 'zh' ? <br /> : null}
            {copy.m7TitleB}
            <b>{copy.m7TitleHi}</b>
            {copy.m7TitleC}
          </h1>
          <p className="gi-m7-sub">
            {copy.m7Sub1}
            <br />
            {copy.m7Sub2}
          </p>
          <EmptySlotCard title={copy.m7SlotTitle} sub={copy.m7SlotSub} ariaLabel={copy.m7SlotAria} />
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

        <p className="gi-m7-caption">
          {copy.m7CaptionA}
          <b>{copy.m7CaptionB}</b>
          <br />
          {copy.m7Caption2}
        </p>
        <div className="gi-m7-down" aria-hidden="true">
          {copy.m7DownWord}
          <s />
        </div>
      </CoverWall>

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
