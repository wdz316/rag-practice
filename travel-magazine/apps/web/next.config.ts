import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // 上级目录里有无关的 lockfile，显式锁定本应用的追踪根目录，避免 Next 向上查找
  outputFileTracingRoot: process.cwd(),
};

export default nextConfig;
