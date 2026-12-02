import { PosterHero } from '@/components/PosterHero';
import { ArcBands } from '@/components/ArcBands';
import { SignatureGames } from '@/components/SignatureGames';
import { TrophyVault } from '@/components/TrophyVault';
import { RecentWorlds } from '@/components/RecentWorlds';
import { DeepArchive } from '@/components/DeepArchive';
import { ShareLauncher } from '@/components/share/ShareLauncher';
import { MobileShareBar } from '@/components/share/MobileShareBar';
import { BrandMark } from '@/components/ui/BrandMark';
import { fill, formatDate } from '@/domain/format';
import { buildShareStats } from '@/domain/share';
import { buildPageData, cardPath, pagePath } from '@/lib/page-data';
import type { Locale } from '@/types/player';

type SearchParams = Promise<{ player?: string }>;

/**
 * The page body, shared by both languages. Language is a route (`/` and `/zh`)
 * rather than a query parameter, so the server can send the right <html lang>
 * and every screen-reader reads Chinese as Chinese instead of as English.
 */
export async function ProfileView({
  locale,
  searchParams,
}: {
  locale: Locale;
  searchParams: SearchParams;
}) {
  const params = await searchParams;
  const data = buildPageData(locale, params?.player);
  const { theme, player, signature, isLive, importedOn, playerParam } = data;
  const { copy } = theme;
  const { identity, arcs } = signature;

  const hasCard = identity.kind !== 'none' && arcs.length > 0;
  const cardUrls = {
    wide: cardPath('wide', locale, playerParam),
    square: cardPath('square', locale, playerParam),
    story: cardPath('story', locale, playerParam),
  };
  const title = theme.titles[identity.titleId] ?? theme.titles.INSUFFICIENT;
  const titleName = hasIdentityTitle(identity.kind) ? title.name : copy.posterNoTitle;
  const sourceLabel = isLive ? copy.liveBadge : copy.mockBadge;
  const importedLabel = importedOn ? formatDate(importedOn, locale) : null;
  const otherLocale: Locale = locale === 'zh' ? 'en' : 'zh';
  const shareStats = buildShareStats(signature, copy, locale);

  return (
    <div className="gi-stage">
      <div className="gi-noise" aria-hidden="true" />

      <header className="gi-top">
        <div className="gi-top-inner">
          <a
            className="gi-brand"
            href={pagePath(locale, playerParam)}
            aria-label={`${copy.brand} ${copy.homeLabel}`}
          >
            <BrandMark />
            <span className="gi-brand-text">
              <span className="gi-brand-name">{copy.brand}</span>
              <span className="gi-brand-sub">{copy.brandSub}</span>
            </span>
          </a>
          <div className="gi-top-right">
            <div className="gi-lang" role="group" aria-label={copy.languageLabel}>
              <a
                href={pagePath('en', playerParam)}
                hrefLang="en"
                className={locale === 'en' ? 'is-on' : undefined}
                aria-current={locale === 'en' ? 'true' : undefined}
              >
                {copy.langEnglish}
              </a>
              <a
                href={pagePath('zh', playerParam)}
                hrefLang="zh-CN"
                className={locale === 'zh' ? 'is-on' : undefined}
                aria-current={locale === 'zh' ? 'true' : undefined}
              >
                {copy.langChinese}
              </a>
            </div>
            <a
              className={`gi-chip ${isLive ? 'gi-chip--live' : 'gi-chip--mock'}`}
              href={pagePath(otherLocale, playerParam)}
              title={isLive ? copy.liveNote : copy.mockNote}
            >
              <i className="gi-chip-dot" aria-hidden="true" />
              {sourceLabel}
            </a>
          </div>
        </div>
      </header>

      <main className="gi-main">
        <PosterHero data={data} cardUrls={hasCard ? cardUrls : null} />

        <ArcBands signature={signature} theme={theme} />

        {signature.arcs.length > 0 ? (
          <SignatureGames signature={signature} theme={theme} />
        ) : null}

        <TrophyVault signature={signature} theme={theme} />

        <RecentWorlds signature={signature} theme={theme} />

        <section className="gi-shareband" aria-labelledby="gi-shareband-title">
          <div>
            <h2 className="gi-shareband-title" id="gi-shareband-title">
              {copy.shareStudioTitle}
            </h2>
            <p className="gi-shareband-body">
              {hasCard ? copy.shareStudioBody : copy.shareBandNoCard}
            </p>
          </div>
          <ShareLauncher
            variant="primary"
            name={player.personaName}
            titleName={titleName}
            sourceLabel={sourceLabel}
            importedOn={importedLabel}
            cardUrls={hasCard ? cardUrls : null}
            isLive={isLive}
            stats={shareStats}
            copy={copy}
          />
        </section>

        <DeepArchive player={player} signature={signature} theme={theme} />

        <footer className="gi-footer">
          <p className="gi-footer-main">
            <strong className={isLive ? 'is-live' : 'is-mock'}>{sourceLabel}</strong>
            {' — '}
            {isLive ? copy.liveNote : copy.mockNote} {copy.footerDisclaimer} {copy.footerNoRank}{' '}
            {importedLabel ? fill(copy.footerSource, { date: importedLabel }) : ''}
            {isLive ? '' : ` ${copy.mockTail}`}
          </p>
          <span className="gi-footer-mark">
            {copy.brand} · {theme.name} · {copy.footerMark}
          </span>
        </footer>
      </main>

      <MobileShareBar
        name={player.personaName}
        titleName={titleName}
        sourceLabel={sourceLabel}
        importedOn={importedLabel}
        cardUrls={hasCard ? cardUrls : null}
        isLive={isLive}
        stats={shareStats}
        copy={copy}
      />
    </div>
  );
}

function hasIdentityTitle(kind: string): boolean {
  return kind === 'pair' || kind === 'single' || kind === 'cross';
}
