/**
 * Theme registry.
 *
 * A theme owns its English copy. Other languages live in `locales/<code>.js`
 * next to it. English lives in theme.js itself, so only other locales need a pack.
 *
 * A locale may change wording, arc names, title names and fonts. It may never
 * touch an arc id, an identity title id, a game, an hour or a share.
 */

import { cyberNeon } from './cyber-neon/theme.js';
import { zh } from './cyber-neon/locales/zh.js';

export const THEMES = {
  [cyberNeon.id]: cyberNeon,
};

export const DEFAULT_THEME_ID = cyberNeon.id;

export const THEME_LIST = Object.values(THEMES);

const LOCALE_PACKS = {
  [cyberNeon.id]: { zh },
};

export const LOCALES = ['en', 'zh'];
export const DEFAULT_LOCALE = 'en';

/** Unknown or missing locale falls back to English rather than to a guess. */
export function resolveLocale(value) {
  return LOCALES.includes(value) ? value : DEFAULT_LOCALE;
}

/**
 * Applies a copy pack. Copy is replaced wholesale, not merged: a half-filled
 * pack would silently fall back to English for missing keys, which is exactly
 * the failure mode this layer exists to prevent. `verify/run.cjs` asserts the
 * English and Chinese key sets are identical.
 */
function localizeTheme(theme, locale) {
  if (locale === DEFAULT_LOCALE) return { ...theme, locale: DEFAULT_LOCALE };
  const pack = LOCALE_PACKS[theme.id]?.[locale];
  if (!pack) return { ...theme, locale: DEFAULT_LOCALE };

  return {
    ...theme,
    locale,
    name: pack.name ?? theme.name,
    tokens: { ...theme.tokens, ...pack.tokens },
    arcs: pack.arcs,
    titles: pack.titles,
    copy: pack.copy,
  };
}

/** @param {string} [id] @param {string} [locale] */
export function getTheme(id, locale) {
  return localizeTheme(THEMES[id] ?? THEMES[DEFAULT_THEME_ID], resolveLocale(locale));
}

/** Turns theme tokens into a React style object of CSS custom properties. */
export function themeStyle(theme) {
  return { ...theme.tokens };
}

/** Localised arc name, with the id as a last-resort fallback. */
export function arcName(theme, id) {
  return theme.arcs?.[id]?.name ?? id;
}

/** Localised identity title. */
export function titleCopy(theme, id) {
  return theme.titles?.[id] ?? theme.titles.INSUFFICIENT;
}
