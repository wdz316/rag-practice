#!/usr/bin/env node
/**
 * Steam live-data importer.
 *
 * Pulls a real Steam library into the same `Player` shape the mock fixtures use,
 * so the page can be tested against a genuine account without touching the
 * scoring rules.
 *
 * Two data sources, because Steam's free API key now requires a mobile
 * authenticator on the account:
 *
 *   A. Web API (needs a key)
 *      STEAM_API_KEY=xxx node scripts/steam-live.mjs 7656119xxxxxxxxxx [--achievements]
 *
 *   B. Browser export (no key; uses the owner's own logged-in session)
 *      node scripts/steam-live.mjs --raw src/data/steam-live.raw.json
 *      The raw file is produced by reading the games page DOM in the browser:
 *      name, hours, achievement counts and last-played text are already there.
 *
 * What comes from where (all real, nothing invented):
 *   identity, avatar                       public profile XML (no key)
 *   level, owned games, playtime           Steam Web API (mode A)
 *   per-game tags                          Steam store page (no key)
 *   achievement counts                     Web API (A) or library page (B)
 *   individual achievement titles          Web API (A only)
 *
 * The output file is gitignored on purpose: it is somebody's personal play data.
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ARC_TAG_WEIGHTS } from '../src/domain/arcs.js';
import { parseSteamInput, profileXmlUrl } from './lib/steam-input.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = join(ROOT, 'src/data/steam-live.local.json');
const TAG_CACHE = join(ROOT, '.cache/steam-tags.json');

const argv = process.argv.slice(2);
const RAW_INDEX = argv.indexOf('--raw');
const RAW_FILE = RAW_INDEX >= 0 ? argv[RAW_INDEX + 1] : null;
const PROFILE_INPUT = RAW_FILE ? '' : (argv[0] ?? '').trim();
const KEY = process.env.STEAM_API_KEY ?? '';
const WITH_ACHIEVEMENTS = argv.includes('--achievements');
const TOP_GAMES = Number(process.env.STEAM_TOP_GAMES ?? 40);
const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function die(message) {
  console.error(`\n✗ ${message}\n`);
  process.exit(1);
}

async function getJson(url) {
  const res = await fetch(url, { headers: { 'user-agent': UA } });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url.replace(/key=[^&]+/, 'key=***')}`);
  return res.json();
}

function cdata(xml, tag) {
  const match = xml.match(new RegExp(`<${tag}><!\\[CDATA\\[([\\s\\S]*?)\\]\\]></${tag}>`));
  return match ? match[1].trim() : '';
}

/**
 * Achievement names, icons and unlock dates from the public profile XML.
 * No API key: `?xml=1` has been serving public achievement lists for years.
 * `closed="1"` means unlocked on this profile; locked rows carry no timestamp.
 * Names are Steam's canonical (English) strings, which the UI labels as such.
 */
function parseAchievementsXml(xml) {
  const blocks = [...xml.matchAll(/<achievement closed="([01])">([\s\S]*?)<\/achievement>/g)];
  return blocks
    .filter(([, closed]) => closed === '1')
    .map(([, , body]) => ({
      title: cdata(body, 'name'),
      apiName: cdata(body, 'apiname'),
      description: cdata(body, 'description'),
      icon: cdata(body, 'iconOpen') || null,
      unlockedAt: Number(body.match(/<unlockTimestamp>(\d+)<\/unlockTimestamp>/)?.[1] ?? 0),
    }))
    .filter((entry) => entry.title && entry.unlockedAt > 0);
}

async function fetchAchievementsXml(steamId, appId) {
  const res = await fetch(
    `https://steamcommunity.com/profiles/${steamId}/stats/${appId}/achievements/?xml=1`,
    { headers: { 'user-agent': UA, 'accept-language': 'en' } },
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const xml = await res.text();
  const privacy = xml.match(/<privacyState>([^<]+)<\/privacyState>/)?.[1];
  if (privacy && privacy !== 'public') throw new Error(`achievements ${privacy}`);
  const total = (xml.match(/<achievement closed="[01]">/g) ?? []).length;
  return { total, unlocked: parseAchievementsXml(xml) };
}

/** Steam tag -> our tag vocabulary ("Base Building" -> "base-building"). */
function kebab(tag) {
  return String(tag)
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function readCache() {
  try {
    return JSON.parse(readFileSync(TAG_CACHE, 'utf8'));
  } catch {
    return {};
  }
}

/** Top ~20 user tags, straight from the public store page. No key needed. */
async function fetchStoreTags(appId, cache) {
  if (cache[appId]) return cache[appId];
  const res = await fetch(`https://store.steampowered.com/app/${appId}/?l=english`, {
    headers: { 'user-agent': UA },
  });
  const html = await res.text();
  const tags = [...html.matchAll(/class="app_tag"[^>]*>\s*([^<]+?)\s*</g)].map((m) => kebab(m[1]));
  cache[appId] = [...new Set(tags)];
  return cache[appId];
}

async function fetchProfileXml(xmlUrl) {
  const res = await fetch(xmlUrl, {
    headers: { 'user-agent': UA },
  });
  const xml = await res.text();
  const pick = (tag) => {
    const cdata = xml.match(new RegExp(`<${tag}><!\\[CDATA\\[(.*?)\\]\\]></${tag}>`, 's'));
    if (cdata) return cdata[1].trim() || null;
    const plain = xml.match(new RegExp(`<${tag}>(.*?)</${tag}>`, 's'));
    return plain ? plain[1].trim() || null : null;
  };
  return {
    steamId: pick('steamID64'),
    personaName: pick('steamID'),
    avatarUrl: pick('avatarFull'),
    privacyState: pick('privacyState'),
  };
}

/** Vanity URL -> steamID64, through the keyless profile XML. */
async function resolveVanity(vanity) {
  const profile = await fetchProfileXml(profileXmlUrl(vanity));
  return profile.steamId;
}

const pad = (n) => String(n).padStart(2, '0');
const ymd = (y, m, d) => `${y}-${pad(m)}-${pad(d)}T00:00:00Z`;

/**
 * The library page prints a localised date, not a timestamp: "今天", "昨天",
 * "11月27日" (same year) or "2025年9月28日" (other year). Anything else stays null
 * rather than being guessed.
 */
function parseLastPlayed(text, now = new Date()) {
  if (!text) return null;
  const t = text.trim();
  if (t === '今天') return ymd(now.getUTCFullYear(), now.getUTCMonth() + 1, now.getUTCDate());
  if (t === '昨天') {
    const y = new Date(now.getTime() - 86400000);
    return ymd(y.getUTCFullYear(), y.getUTCMonth() + 1, y.getUTCDate());
  }
  let m = t.match(/^(\d{4})年(\d{1,2})月(\d{1,2})日$/);
  if (m) return ymd(m[1], m[2], m[3]);
  m = t.match(/^(\d{1,2})月(\d{1,2})日$/);
  if (m) {
    const year = now.getUTCFullYear();
    const same = ymd(year, m[1], m[2]);
    return new Date(same) > now ? ymd(year - 1, m[1], m[2]) : same;
  }
  return null;
}

async function main() {
  let raw = null;
  if (RAW_FILE) {
    try {
      raw = JSON.parse(readFileSync(join(ROOT, RAW_FILE), 'utf8'));
    } catch (err) {
      die(`Cannot read ${RAW_FILE}: ${err.message}`);
    }
    if (!Array.isArray(raw.rows) || raw.rows.length === 0) die(`${RAW_FILE} has no rows.`);
  } else if (!PROFILE_INPUT) {
    die(
      'Usage:\n' +
        '  node scripts/steam-live.mjs <profile url | steamid64 | vanity>\n' +
        '  node scripts/steam-live.mjs <profile> --achievements\n' +
        '  node scripts/steam-live.mjs --raw <export.json>\n' +
        'A profile URL or id needs no API key; see README for the library import modes.',
    );
  }

  let steamId = raw?.steamId ?? '';
  if (!raw) {
    const parsed = parseSteamInput(PROFILE_INPUT);
    if (!parsed) die(`Cannot read "${PROFILE_INPUT}" as a Steam profile URL or id.`);
    steamId = parsed.kind === 'id' ? parsed.steamId : await resolveVanity(parsed.vanity);
    if (!steamId) die(`Steam did not resolve "${PROFILE_INPUT}" to a profile.`);
  }

  // Always available, key or not: proves the profile exists and is public.
  const profile = await fetchProfileXml(profileXmlUrl(steamId));
  console.log(`profile   : ${profile.personaName} (${profile.steamId}) — ${profile.privacyState}`);
  if (!profile.personaName) die('Steam returned no profile for that id. Check the id or the profile URL.');
  if (profile.privacyState !== 'public') {
    die(
      `Profile is not public (privacyState = ${profile.privacyState}).\n` +
        '  A public Steam URL is readable, but the library is only importable when the owner\n' +
        '  has set Game details = Public (or has explicitly consented). Friends-only libraries\n' +
        '  are refused on purpose: friend visibility is not permission to build a profile page.',
    );
  }

  let persona = profile.personaName;
  let avatarUrl = profile.avatarUrl;
  let steamLevel = null;
  let countryCode = null;
  let accountCreatedAt = null;
  let ownedCount = 0;
  let source;
  let played;

  if (raw) {
    const rows = [...raw.rows].sort((a, b) => (b.hours ?? 0) - (a.hours ?? 0));
    ownedCount = rows.length;
    played = rows.filter((r) => (r.hours ?? 0) > 0).slice(0, TOP_GAMES);
    source = 'library page export';
    console.log(`library   : ${ownedCount} owned (exported), ${played.length} with playtime`);
    if (raw.personaName) persona = raw.personaName;
  } else {
    if (!KEY) {
      die(
        'STEAM_API_KEY is missing.\n' +
          '  Steam now requires a mobile authenticator before it will issue a key, and the\n' +
          '  keyless games XML endpoint no longer returns data.\n' +
          '  Use the browser export instead:  node scripts/steam-live.mjs --raw <file.json>\n' +
          '  Or get a key: https://steamcommunity.com/dev/apikey (needs Steam Guard mobile)',
      );
    }

    const summary = await getJson(
      `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${KEY}&steamids=${steamId}`,
    );
    const person = summary?.response?.players?.[0];
    if (!person) die('GetPlayerSummaries returned nothing. Is the key valid?');
    persona = person.personaname;
    avatarUrl = person.avatarfull ?? null;
    countryCode = person.loccountrycode ?? null;
    accountCreatedAt = person.timecreated ? new Date(person.timecreated * 1000).toISOString() : null;

    const level = await getJson(
      `https://api.steampowered.com/IPlayerService/GetSteamLevel/v1/?key=${KEY}&steamid=${steamId}`,
    );
    steamLevel = level?.response?.player_level ?? null;

    const owned = await getJson(
      `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${KEY}&steamid=${steamId}` +
        '&include_appinfo=1&include_played_free_games=1',
    );
    const games = owned?.response?.games ?? [];
    ownedCount = owned?.response?.game_count ?? games.length;
    if (games.length === 0) {
      die(
        'The API returned an empty library.\n' +
          '  That is the privacy gate, not an error: Profile > Privacy > Game details must be Public.',
      );
    }
    played = games
      .filter((g) => (g.playtime_forever ?? 0) > 0)
      .sort((a, b) => b.playtime_forever - a.playtime_forever)
      .slice(0, TOP_GAMES);
    source = 'Steam Web API';
    console.log(`library   : ${ownedCount} owned, ${played.length} with playtime (importing top ${TOP_GAMES})`);
  }

  const cache = readCache();
  const records = [];
  for (const [index, g] of played.entries()) {
    const tags = await fetchStoreTags(g.appId, cache);
    process.stdout.write(`\r  tags ${index + 1}/${played.length} … ${g.name.slice(0, 28).padEnd(30)}`);
    await sleep(1200);
    records.push({
      appId: g.appId,
      name: g.name,
      coverUrl: `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.appId}/header.jpg`,
      playtimeMinutes: raw ? Math.round((g.hours ?? 0) * 60) : (g.playtime_forever ?? 0),
      playtimeTwoWeeksMinutes: raw ? 0 : (g.playtime_2weeks ?? 0),
      playtimeTwoWeeksKnown: !raw,
      tags,
      achievementsUnlocked: g.achievementsUnlocked ?? null,
      achievementsTotal: g.achievementsTotal ?? null,
      lastPlayedAt: raw
        ? parseLastPlayed(g.lastPlayedText)
        : g.rtime_last_played
          ? new Date(g.rtime_last_played * 1000).toISOString()
          : null,
      availability: 'public',
    });
  }
  mkdirSync(dirname(TAG_CACHE), { recursive: true });
  writeFileSync(TAG_CACHE, JSON.stringify(cache, null, 0));
  console.log('');

  // Which real tags our weight table does not know about yet.
  const seen = new Set(records.flatMap((r) => r.tags));
  const unknown = [...seen].filter((t) => !Object.hasOwn(ARC_TAG_WEIGHTS, t)).sort();
  const known = [...seen].filter((t) => Object.hasOwn(ARC_TAG_WEIGHTS, t)).sort();
  console.log(`tags      : ${known.length} mapped, ${unknown.length} unmapped`);
  console.log(`  mapped  : ${known.join(', ')}`);
  if (unknown.length) console.log(`  unmapped: ${unknown.join(', ')}`);

  // Achievements come from the public profile XML, so `--achievements` works
  // without an API key. Only games with playtime are queried, newest unlocks
  // first, and a private game simply contributes nothing.
  const achievements = [];
  if (WITH_ACHIEVEMENTS && steamId) {
    // Every played game is queried, so "recent unlocks" really is the recent
    // list for the library rather than a sample of the top few games.
    const limit = Number(process.env.STEAM_ACHIEVEMENT_GAMES ?? 40);
    const targets = records.slice(0, limit);
    for (const [i, rec] of targets.entries()) {
      try {
        const { total, unlocked } = await fetchAchievementsXml(steamId, rec.appId);
        if (total === 0) continue;
        rec.achievementsTotal = total;
        rec.achievementsUnlocked = unlocked.length;
        for (const entry of unlocked) {
          achievements.push({
            appId: rec.appId,
            gameName: rec.name,
            title: entry.title,
            description: entry.description,
            icon: entry.icon,
            unlockedAt: new Date(entry.unlockedAt * 1000).toISOString(),
          });
        }
        process.stdout.write(
          `\r  achievements ${i + 1}/${targets.length} … ${unlocked.length}/${total} ${rec.name.slice(0, 24)}\n`,
        );
      } catch (err) {
        process.stdout.write(
          `\r  achievements ${i + 1}/${targets.length} … skipped: ${err.message.slice(0, 40)}\n`,
        );
      }
      await sleep(600);
    }
    achievements.sort((a, b) => b.unlockedAt.localeCompare(a.unlockedAt));
    console.log(`achievements: ${achievements.length} dated unlocks from ${targets.length} games`);
  }

  const player = {
    source: 'steam',
    steamId,
    personaName: persona,
    avatarUrl,
    steamLevel,
    countryCode,
    accountCreatedAt,
    libraryVisibility: 'public',
    stats: { gamesOwned: ownedCount },
    games: records,
    achievements,
    badges: [],
  };

  writeFileSync(
    OUT_FILE,
    JSON.stringify({ generatedAt: new Date().toISOString(), source, player }, null, 2) + '\n',
  );

  const totalHours = Math.round(records.reduce((s, r) => s + r.playtimeMinutes, 0) / 60);
  console.log(`\n✓ wrote ${OUT_FILE}`);
  console.log(`  ${records.length} games, ${totalHours} h in the analysed set, ${achievements.length} achievements`);
  console.log('  next: npm run build, then open /?player=live');
}

main().catch((err) => die(err.stack ?? String(err)));

