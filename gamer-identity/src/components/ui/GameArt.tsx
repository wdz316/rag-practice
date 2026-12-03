'use client';

import { useState } from 'react';

const CDN = 'https://cdn.cloudflare.steamstatic.com/steam/apps';

/**
 * Hero artwork for one game. Steam ships a wide `library_hero.jpg` for most
 * titles; when it is missing we fall back to the `header.jpg` already stored in
 * the library record. No artwork is invented for games without a cover.
 */
export function GameArt({
  appId,
  coverUrl,
  alt,
  className,
}: {
  appId: number;
  coverUrl: string | null;
  alt: string;
  className?: string;
}) {
  const hero = coverUrl ? `${CDN}/${appId}/library_hero.jpg` : null;
  const [src, setSrc] = useState<string | null>(hero);
  const [failed, setFailed] = useState(false);

  if (!src) return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className={className}
      src={src}
      alt={alt}
      loading="eager"
      decoding="async"
      onError={() => {
        if (!failed && coverUrl && src !== coverUrl) {
          setSrc(coverUrl);
          setFailed(true);
        }
      }}
    />
  );
}
