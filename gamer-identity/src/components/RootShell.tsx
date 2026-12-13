import type { ReactNode } from 'react';
import { getTheme, themeStyle } from '@/themes/registry';
import type { Locale } from '@/types/player';

/**
 * Both languages need a root layout (to set <html lang> correctly), so the
 * shell markup lives here and each route group renders it with its own locale.
 */
export function RootShell({ locale, children }: { locale: Locale; children: ReactNode }) {
  const theme = getTheme(undefined, locale);

  return (
    <html lang={locale === 'zh' ? 'zh-CN' : 'en'}>
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Archivo+Black&family=Inter:wght@200;300;400;500&family=JetBrains+Mono:wght@300;400;500&family=Noto+Sans+SC:wght@300;400;500;700;900&family=Space+Grotesk:wght@400;500;600;700&display=swap"
        />
        <meta name="theme-color" content={theme.tokens['--bg']} />
      </head>
      <body style={themeStyle(theme) as React.CSSProperties}>{children}</body>
    </html>
  );
}
