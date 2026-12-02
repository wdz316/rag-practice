import { MOCK_PLAYERS } from '@/data/mock-player';
import { renderCard, CARD_SIZES } from '@/lib/card';
import { buildPageData, type CardSize } from '@/lib/page-data';
import { resolveLocale } from '@/themes/registry';

/** Native canvas needs the Node runtime; it cannot run on the edge. */
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const SIZES = Object.keys(CARD_SIZES) as CardSize[];

export async function GET(
  request: Request,
  context: { params: Promise<{ size: string }> },
) {
  const { size } = await context.params;
  if (!SIZES.includes(size as CardSize)) {
    return new Response('Unknown card size', { status: 404 });
  }

  const url = new URL(request.url);
  const locale = resolveLocale(url.searchParams.get('lang') ?? 'en');
  const requested = url.searchParams.get('player') ?? undefined;

  // Only known fixtures and the local live import. No arbitrary path input.
  if (requested !== 'live' && !(requested && Object.hasOwn(MOCK_PLAYERS, requested))) {
    return new Response('Unknown player', { status: 400 });
  }

  const data = buildPageData(locale, requested);
  let png: Buffer | null = null;
  try {
    png = await renderCard(data, size as CardSize);
  } catch (error) {
    console.error('card render failed', error);
    return new Response('Card rendering is unavailable on this host', { status: 503 });
  }

  if (!png) {
    return new Response('Public data is too thin for a highlight card', { status: 409 });
  }

  return new Response(new Uint8Array(png), {
    headers: {
      'Content-Type': 'image/png',
      'Content-Length': String(png.length),
      'Cache-Control': 'public, max-age=300, s-maxage=300',
      'Content-Disposition': `inline; filename="gamer-identity-${size}.png"`,
      ...(data.isLive ? { 'X-Robots-Tag': 'noindex' } : {}),
    },
  });
}
