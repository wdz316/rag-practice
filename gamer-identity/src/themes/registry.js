/**
 * Theme registry.
 *
 * Phase 1 ships Cyber Neon only; Kawaii World and Dark Fantasy register here in
 * Phase 2. Keeping the registry in place now means the theme switch is a data
 * change, not a rewrite.
 */

import { cyberNeon } from './cyber-neon/theme.js';

export const THEMES = {
  [cyberNeon.id]: cyberNeon,
};

export const DEFAULT_THEME_ID = cyberNeon.id;

export const THEME_LIST = Object.values(THEMES);

/** @param {string} [id] */
export function getTheme(id) {
  return THEMES[id] ?? THEMES[DEFAULT_THEME_ID];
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
