/**
 * Theme registry.
 *
 * Phase 1 ships Cyber Neon only; Kawaii World and Dark Fantasy register here in
 * Phase 2. Keeping the registry in place now means the theme switch is a data
 * change, not a rewrite.
 *
 * Locales are a second axis: a theme owns its English copy, and every other
 * language lives in `locales/<code>.js` next to it. A locale may change wording,
 * type names and fonts. It may never touch a score, a type id or a game.
 */

import { cyberNeon } from './cyber-neon/theme.js';
import { zh } from './cyber-neon/locales/zh.js';

export const THEMES = {
  [cyberNeon.id]: cyberNeon,
};

export const DEFAULT_THEME_ID = cyberNeon.id;

export const THEME_LIST = Object.values(THEMES);

/** English lives in theme.js itself, so only other locales need a pack. */
const LOCALE_PACKS = {
  [cyberNeon.id]: { zh },
};

export const LOCALES = ['en', 'zh'];
export const DEFAULT_LOCALE = 'en';

/** Unknown or missing `?lang=` falls back to English rather than to a guess. */
export function resolveLocale(value) {
  return LOCALES.includes(value) ? value : DEFAULT_LOCALE;
}

/**
 * Applies a copy pack. Copy is replaced wholesale, not merged: a half-filled
 * pack would silently fall back to English for the missing keys, which is
 * exactly the failure mode this layer exists to prevent. `verify/run.cjs`
 * asserts the English and Chinese key sets are identical.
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
    dimensionLabels: { ...theme.dimensionLabels, ...pack.dimensionLabels },
    copy: pack.copy,
    playerTypes: pack.playerTypes,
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

/**
 * Resolves what the UI shows for the current profile. The type id and scores are
 * passed in untouched; only names/copy are looked up here.
 */
export function describeType(theme, profile) {
  if (!profile?.playerTypeId) return null;
  const entry = theme.playerTypes[profile.playerTypeId];
  if (!entry) return null;
  return { id: profile.playerTypeId, ...entry };
}
