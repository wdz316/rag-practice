import type { Metadata } from 'next';
import { fill, formatNumber } from '@/domain/format';
import type { Locale } from '@/types/player';
import { cardPath, homePath, profilePath, buildPageData } from './page-data';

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

  const canonical = profilePath(locale, data.playerParam);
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
        en: profilePath('en', data.playerParam),
        'zh-CN': profilePath('zh', data.playerParam),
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

/**
 * Landing-page metadata. It advertises the same profile card as the poster, but
 * only when the profile actually has a title; thin data gets no image.
 */
export function buildHomeMetadata(locale: Locale, requested?: string): Metadata {
  const data = buildPageData(locale, requested);
  const { copy, titles } = data.theme;
  const { identity, arcs } = data.signature;
  const hasCard = identity.kind !== 'none' && arcs.length > 0;
  const canonical = homePath(locale, data.playerParam);
  const titleCopy = titles[identity.titleId] ?? titles.INSUFFICIENT;

  const title = copy.homeMetaTitle;
  const description = data.isLive
    ? fill(copy.homeMetaDescription, { name: data.player.personaName, title: titleCopy.name })
    : `${fill(copy.homeMetaDescription, { name: data.player.personaName, title: titleCopy.name })} ${copy.metaMockSuffix}`;

  const images = hasCard
    ? [
        {
          url: new URL(cardPath('wide', locale, data.playerParam), siteUrl()).toString(),
          width: 1200,
          height: 630,
          alt: fill(copy.homeMetaImageAlt, { name: data.player.personaName }),
        },
      ]
    : undefined;

  return {
    metadataBase: new URL(siteUrl()),
    title,
    description,
    alternates: {
      canonical,
      languages: {
        en: homePath('en', data.playerParam),
        'zh-CN': homePath('zh', data.playerParam),
      },
    },
    robots: data.isLive ? { index: false, follow: false } : undefined,
    openGraph: {
      type: 'website',
      siteName: 'Gamer Identity',
      title,
      description,
      url: canonical,
      images,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: images?.map((image) => image.url),
    },
  };
}
