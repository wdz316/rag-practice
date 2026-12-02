import type { Metadata } from 'next';
import { fill, formatNumber } from '@/domain/format';
import type { Locale } from '@/types/player';
import { cardPath, pagePath, buildPageData } from './page-data';

/** Base for absolute URLs in OG/Twitter tags. Override when self-hosting. */
function siteUrl(): string {
  return process.env.GI_SITE_URL ?? 'http://127.0.0.1:3210';
}

/**
 * Metadata is generated from the same signature the page renders, so a preview
 * can never claim an identity the page does not show. Insufficient or private
 * data gets no highlight image at all.
 */
export function buildMetadata(locale: Locale, requested?: string): Metadata {
  const data = buildPageData(locale, requested);
  const { copy, arcs: arcCopy, titles } = data.theme;
  const { identity, arcs, analysis, signatureGames } = data.signature;
  const titleCopy = titles[identity.titleId] ?? titles.INSUFFICIENT;

  const hasCard = identity.kind !== 'none' && arcs.length > 0;
  const name = data.player.personaName;
  const title = `${name} · ${titleCopy.name} — Gamer Identity`;

  const list = arcs
    .map((arc) =>
      fill(copy.metaArc, {
        arc: arcCopy[arc.id]?.name ?? arc.id,
        share: Math.round(arc.share * 100),
      }),
    )
    .join(copy.metaListSeparator);

  const description = hasCard
    ? fill(copy.metaDescription, {
        title: titleCopy.name,
        list,
        hours: formatNumber(Math.round(analysis.totalHours), locale),
      })
    : copy.metaDescriptionNoTitle;

  // Link previews can carry the trophy count too, as long as it is a number the
  // page itself renders. No achievement data means the sentence is omitted.
  const trophies = data.signature.trophies;
  const trophySentence =
    hasCard && trophies.available && trophies.unlocked > 0
      ? fill(copy.metaTrophies, {
          achievements: formatNumber(trophies.unlocked, locale),
          games: formatNumber(trophies.games, locale),
        })
      : '';

  const fullDescription = data.isLive
    ? description + trophySentence
    : `${description} ${copy.metaMockSuffix}`;

  const canonical = pagePath(locale, data.playerParam);
  const imageUrl = new URL(cardPath('wide', locale, data.playerParam), siteUrl()).toString();
  const images = hasCard
    ? [
        {
          url: imageUrl,
          width: 1200,
          height: 630,
          alt: fill(copy.collageAlt, { n: Math.min(4, signatureGames.length) }),
        },
      ]
    : undefined;

  return {
    metadataBase: new URL(siteUrl()),
    title,
    description: fullDescription,
    alternates: {
      canonical,
      languages: {
        en: pagePath('en', data.playerParam),
        'zh-CN': pagePath('zh', data.playerParam),
      },
    },
    // A real play history should not be indexed by search engines; link
    // previews (Discord, X, Steam) read OG tags and are unaffected.
    robots: data.isLive ? { index: false, follow: false } : undefined,
    openGraph: {
      type: 'profile',
      siteName: 'Gamer Identity',
      title,
      description: fullDescription,
      url: canonical,
      images,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: fullDescription,
      images: images?.map((image) => image.url),
    },
  };
}
