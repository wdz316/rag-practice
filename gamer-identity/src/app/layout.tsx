import type { Metadata } from 'next';
import './globals.css';
import { getTheme, themeStyle } from '@/themes/registry';

export const metadata: Metadata = {
  title: 'Gamer Identity — Player Profile',
  description:
    'A Steam player profile prototype: six-dimension play DNA, featured games and a shareable identity. Phase 1 uses mock data.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const theme = getTheme();
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Chakra+Petch:wght@500;600;700&family=Space+Grotesk:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap"
        />
        <meta name="theme-color" content="#04060f" />
      </head>
      <body style={themeStyle(theme) as React.CSSProperties}>{children}</body>
    </html>
  );
}
