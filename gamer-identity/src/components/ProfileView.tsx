import { PosterHero } from '@/components/PosterHero';
import { ArcBands } from '@/components/ArcBands';
import { SignatureGames } from '@/components/SignatureGames';
import { TrophyVault } from '@/components/TrophyVault';
import { RecentActivity } from '@/components/RecentActivity';
import { DeepArchive } from '@/components/DeepArchive';
import { ShareLauncher } from '@/components/share/ShareLauncher';
import { MobileShareBar } from '@/components/share/MobileShareBar';
import { BrandMark } from '@/components/ui/BrandMark';
import { Icon } from '@/components/ui/Icon';
import { PlayerAvatar } from '@/components/identity/PlayerAvatar';
import { fill, formatDate } from '@/domain/format';
import { buildShareStats } from '@/domain/share';
import { buildPageData, cardPath, homePath, profilePath } from '@/lib/page-data';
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
  const hasVault = signature.trophies.available && signature.trophies.unlocked > 0 && arcs.length > 0;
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

  const nav = [
    { href: '#identity', label: copy.homeLabel, icon: 'home' as const },
    ...(arcs.length > 0
      ? [{ href: '#arcs', label: copy.arcsTitle, icon: 'compass' as const }]
      : []),
    ...(signature.signatureGames.length > 0
      ? [{ href: '#games', label: copy.gamesTitle, icon: 'gamepad' as const }]
      : []),
    ...(hasVault ? [{ href: '#vault', label: copy.vaultTitle, icon: 'trophy' as const }] : []),
    ...(signature.recentActivity.available
      ? [{ href: '#recent', label: copy.recentTitle, icon: 'clock' as const }]
      : []),
    { href: '#share', label: copy.shareStudioTitle, icon: 'share' as const },
  ];

  return (
    <div className="gi-stage">
      <div className="gi-aurora" aria-hidden="true" />
      <div className="gi-grid" aria-hidden="true" />

      <div className="gi-shell">
        <aside className="gi-rail" aria-label={copy.homeLabel}>
          <a
            className="gi-rail-logo"
            href={homePath(locale, playerParam)}
            aria-label={`${copy.brand} ${copy.homeLabel}`}
          >
            <BrandMark />
          </a>
          <nav className="gi-rail-nav">
            {nav.map((item) => (
              <a key={item.href} href={item.href} aria-label={item.label} title={item.label}>
                <Icon name={item.icon} size={19} />
              </a>
            ))}
          </nav>
          {player.steamLevel != null ? (
            <span className="gi-rail-level" aria-label={`${copy.levelLabel} ${player.steamLevel}`}>
              <small>{copy.levelLabel}</small>
              <b>{player.steamLevel}</b>
            </span>
          ) : null}
        </aside>

        <div className="gi-app">
          <header className="gi-appbar">
            <a className="gi-appbar-brand" href={homePath(locale, playerParam)}>
              <span className="gi-appbar-brandtext">
                <b>{copy.brand}</b>
                <small>{copy.brandSub}</small>
              </span>
            </a>

            <div className="gi-appbar-right">
              <div className="gi-lang" role="group" aria-label={copy.languageLabel}>
                <a
                  href={profilePath('en', playerParam)}
                  hrefLang="en"
                  className={locale === 'en' ? 'is-on' : undefined}
                  aria-current={locale === 'en' ? 'true' : undefined}
                >
                  {copy.langEnglish}
                </a>
                <a
                  href={profilePath('zh', playerParam)}
                  hrefLang="zh-CN"
                  className={locale === 'zh' ? 'is-on' : undefined}
                  aria-current={locale === 'zh' ? 'true' : undefined}
                >
                  {copy.langChinese}
                </a>
              </div>
              <a
                className={`gi-chip ${isLive ? 'gi-chip--live' : 'gi-chip--mock'}`}
                href={profilePath(otherLocale, playerParam)}
                title={isLive ? copy.liveNote : copy.mockNote}
              >
                <i className="gi-chip-dot" aria-hidden="true" />
                {sourceLabel}
              </a>
              <span className="gi-appbar-avatar">
                <PlayerAvatar
                  name={player.personaName}
                  avatarUrl={player.avatarUrl}
                  level={null}
                  theme={theme}
                  size="sm"
                  online={isLive}
                />
              </span>
            </div>
          </header>

          <main className="gi-main">
            <PosterHero data={data} cardUrls={hasCard ? cardUrls : null} />

            <ArcBands signature={signature} theme={theme} />

            {signature.arcs.length > 0 ? (
              <SignatureGames signature={signature} theme={theme} />
            ) : null}

            <TrophyVault signature={signature} theme={theme} />

            <RecentActivity signature={signature} theme={theme} />

            <section className="gi-shareband" id="share" aria-labelledby="gi-shareband-title">
              <div className="gi-shareband-copy">
                <span className="gi-section-eyebrow">
                  <Icon name="share" size={14} />
                  {copy.shareStudioTitle}
                </span>
                <h2 className="gi-shareband-title" id="gi-shareband-title">
                  {copy.shareStudioTitle}
                </h2>
                <p className="gi-shareband-body">
                  {hasCard ? copy.shareStudioBody : copy.shareBandNoCard}
                </p>
                <ShareLauncher
                  variant="bar"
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
              {hasCard ? (
                <div className="gi-shareband-preview">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={cardUrls.wide}
                    alt={fill(copy.sharePreviewAlt, { size: copy.cardSizes.wide })}
                    width={1200}
                    height={630}
                    loading="lazy"
                  />
                  <span className="gi-shareband-preview-tag">
                    <Icon name="spark" size={13} />
                    {copy.cardSizes.wide}
                  </span>
                </div>
              ) : (
                <div className="gi-shareband-empty">
                  <Icon name="share" size={34} />
                  <p>{copy.shareNoCard}</p>
                </div>
              )}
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
        </div>
      </div>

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
