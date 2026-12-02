import path from 'node:path';

import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Steam covers are served from Valve's CDN; plain <img> keeps the prototype
  // dependency-free. Swap to next/image once image domains are locked down.
  images: { unoptimized: true },
  // @napi-rs/canvas ships a native Skia addon; it must stay a Node require,
  // not be bundled into an ESM chunk.
  serverExternalPackages: ['@napi-rs/canvas'],
  // The repo root holds several projects with their own lockfiles.
  turbopack: { root: path.resolve(import.meta.dirname) },
};

export default nextConfig;
