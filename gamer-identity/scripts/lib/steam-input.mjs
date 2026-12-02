/**
 * Steam profile input parsing.
 *
 * Accepts what a person actually pastes:
 *   76561198081646021
 *   https://steamcommunity.com/profiles/76561198081646021/
 *   https://steamcommunity.com/id/some-vanity-name
 *   some-vanity-name
 *
 * Pure functions so `verify/run.cjs` can test them without network access.
 */

const ID = /^\d{17}$/;
const PROFILE = /steamcommunity\.com\/profiles\/(\d{17})/i;
const VANITY = /steamcommunity\.com\/id\/([^/?#]+)/i;
const VANITY_NAME = /^[a-zA-Z0-9_-]{2,64}$/;

export function parseSteamInput(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (ID.test(raw)) return { kind: 'id', steamId: raw };

  const profile = raw.match(PROFILE);
  if (profile) return { kind: 'id', steamId: profile[1] };

  const vanityUrl = raw.match(VANITY);
  if (vanityUrl) return { kind: 'vanity', vanity: decodeURIComponent(vanityUrl[1]) };

  if (VANITY_NAME.test(raw)) return { kind: 'vanity', vanity: raw };
  return null;
}

export function profileXmlUrl(input) {
  const parsed = parseSteamInput(input);
  if (!parsed) return null;
  if (parsed.kind === 'id') return `https://steamcommunity.com/profiles/${parsed.steamId}/?xml=1`;
  return `https://steamcommunity.com/id/${encodeURIComponent(parsed.vanity)}/?xml=1`;
}
