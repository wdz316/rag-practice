#!/usr/bin/env node
/**
 * Steam live-data importer.
 *
 * Pulls a real Steam library into the same `Player` shape the mock fixtures use,
 * so the page can be tested against a genuine account without touching the
 * scoring rules.
 *
 *   STEAM_API_KEY=xxxxxxxx node scripts/steam-live.mjs 7656119xxxxxxxxxx
 *   STEAM_API_KEY=xxxxxxxx node scripts/steam-live.mjs 7656119xxxxxxxxxx --achievements
 *
 * What comes from where (all real, nothing invented):
 *   identity, level, owned games, playtime   Steam Web API (needs a free key)
 *   per-game tags                            Steam store page (no key)
 *   achievements (optional)                  Steam Web API, per game
 *
 * The output file is gitignored on purpose: it is somebody's personal play data.
 */

import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TAG_WEIGHTS } from '../src/domain/dimensions.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_FILE = join(ROOT, 'src/data/steam-live.local.json');
const TAG_CACHE = join(ROOT, '.cache/steam-tags.json');

const KEY = process.env.STEAM_API_KEY ?? '';
const STEAM_ID = (process.argv[2] ?? '').trim();
const WITH_ACHIEVEMENTS = process.argv.includes('--achievements');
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

async function fetchProfileXml(steamId) {
  const res = await fetch(`https://steamcommunity.com/profiles/${steamId}/?xml=1`, {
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
    stateMessage: pick('stateMessage'),
  };
}

async function main() {
  if (!STEAM_ID) die('Usage: STEAM_API_KEY=xxx node scripts/steam-live.mjs <steamid64> [--achievements]');

  // Always available, key or not: proves the profile exists and is public.
  const profile = await fetchProfileXml(STEAM_ID);
  console.log(`profile   : ${profile.personaName} (${profile.steamId}) — ${profile.privacyState}`);
  if (!profile.personaName) die('Steam returned no profile for that id. Check the id or the profile URL.');
  if (profile.privacyState !== 'public') die('Profile is not public. Set Profile > Privacy > My profile = Public.');

  if (!KEY) {
    die(
      'STEAM_API_KEY is missing.\n' +
        '  Steam retired the keyless games XML endpoint, and the Web API returns 401 without a key.\n' +
        '  Free key: https://steamcommunity.com/dev/apikey (domain field: localhost)\n' +
        '  Then:  $env:STEAM_API_KEY="<key>"; node scripts/steam-live.mjs ' +
        STEAM_ID,
    );
  }

  const summary = await getJson(
    `https://api.steampowered.com/ISteamUser/GetPlayerSummaries/v2/?key=${KEY}&steamids=${STEAM_ID}`,
  );
  const person = summary?.response?.players?.[0];
  if (!person) die('GetPlayerSummaries returned nothing. Is the key valid?');

  const level = await getJson(
    `https://api.steampowered.com/IPlayerService/GetSteamLevel/v1/?key=${KEY}&steamid=${STEAM_ID}`,
  );

  const owned = await getJson(
    `https://api.steampowered.com/IPlayerService/GetOwnedGames/v1/?key=${KEY}&steamid=${STEAM_ID}` +
      '&include_appinfo=1&include_played_free_games=1',
  );
  const games = owned?.response?.games ?? [];
  const ownedCount = owned?.response?.game_count ?? games.length;

  if (games.length === 0) {
    die(
      'The API returned an empty library.\n' +
        '  That is the privacy gate, not an error: Profile > Privacy > Game details must be Public.\n' +
        '  (Owned games and playtime are both hidden while that setting is private.)',
    );
  }

  const played = games
    .filter((g) => (g.playtime_forever ?? 0) > 0)
    .sort((a, b) => b.playtime_forever - a.playtime_forever)
    .slice(0, TOP_GAMES);

  console.log(`library   : ${ownedCount} owned, ${played.length} with playtime (importing top ${TOP_GAMES})`);

  const cache = readCache();
  const records = [];
  for (const [index, g] of played.entries()) {
    const tags = await fetchStoreTags(g.appid, cache);
    process.stdout.write(`\r  tags ${index + 1}/${played.length} … ${g.name.slice(0, 28).padEnd(30)}`);
    await sleep(1200);
    records.push({
      appId: g.appid,
      name: g.name,
      coverUrl: `https://cdn.cloudflare.steamstatic.com/steam/apps/${g.appid}/header.jpg`,
      playtimeMinutes: g.playtime_forever ?? 0,
      playtimeTwoWeeksMinutes: g.playtime_2weeks ?? 0,
      tags,
      achievementsUnlocked: null,
      achievementsTotal: null,
      lastPlayedAt: g.rtime_last_played ? new Date(g.rtime_last_played * 1000).toISOString() : null,
      availability: 'public',
    });
  }
  mkdirSync(dirname(TAG_CACHE), { recursive: true });
  writeFileSync(TAG_CACHE, JSON.stringify(cache, null, 0));
  console.log('');

  // Which real tags our weight table does not know about yet.
  const seen = new Set(records.flatMap((r) => r.tags));
  const unknown = [...seen].filter((t) => !Object.hasOwn(TAG_WEIGHTS, t)).sort();
  const known = [...seen].filter((t) => Object.hasOwn(TAG_WEIGHTS, t)).sort();
  console.log(`tags      : ${known.length} mapped, ${unknown.length} unmapped`);
  if (unknown.length) console.log(`  unmapped: ${unknown.join(', ')}`);

  const achievements = [];
  if (WITH_ACHIEVEMENTS) {
    const targets = records.slice(0, 8);
    for (const [i, rec] of targets.entries()) {
      try {
        const [stats, schema] = await Promise.all([
          getJson(
            `https://api.steampowered.com/ISteamUserStats/GetPlayerAchievements/v1/?key=${KEY}&steamid=${STEAM_ID}&appid=${rec.appId}`,
          ),
          getJson(
            `https://api.steampowered.com/ISteamUserStats/GetSchemaForGame/v2/?key=${KEY}&appid=${rec.appId}`,
          ),
        ]);
        const list = stats?.playerstats?.achievements ?? [];
        if (list.length === 0) continue;
        rec.achievementsTotal = list.length;
        rec.achievementsUnlocked = list.filter((a) => a.achieved === 1).length;

        const names = new Map(
          (schema?.game?.availableGameStats?.achievements ?? []).map((a) => [a.name, a.displayName]),
        );
        for (const a of list.filter((x) => x.achieved === 1 && x.unlocktime > 0).slice(-2)) {
          achievements.push({
            appId: rec.appId,
            gameName: rec.name,
            title: names.get(a.apiname) ?? a.apiname,
            unlockedAt: new Date(a.unlocktime * 1000).toISOString(),
          });
        }
      } catch (err) {
        // A game without stats is normal (many titles have no achievements).
        process.stdout.write(`\r  achievements ${i + 1}/${targets.length} … ${err.message.slice(0, 40)}\n`);
      }
      await sleep(300);
    }
    achievements.sort((a, b) => b.unlockedAt.localeCompare(a.unlockedAt));
    console.log(`achievements: ${achievements.length} dated unlocks from ${targets.length} games`);
  }

  const player = {
    source: 'steam',
    steamId: STEAM_ID,
    personaName: person.personaname,
    avatarUrl: person.avatarfull ?? null,
    steamLevel: level?.response?.player_level ?? null,
    countryCode: person.loccountrycode ?? null,
    accountCreatedAt: person.timecreated ? new Date(person.timecreated * 1000).toISOString() : null,
    libraryVisibility: 'public',
    stats: { gamesOwned: ownedCount },
    games: records,
    achievements,
    badges: [],
  };

  writeFileSync(
    OUT_FILE,
    JSON.stringify({ generatedAt: new Date().toISOString(), player }, null, 2) + '\n',
  );

  const totalHours = Math.round(records.reduce((s, r) => s + r.playtimeMinutes, 0) / 60);
  console.log(`\n✓ wrote ${OUT_FILE}`);
  console.log(`  ${records.length} games, ${totalHours} h in the analysed set, ${achievements.length} achievements`);
  console.log('  next: npm run build, then open /?player=live');
}

main().catch((err) => die(err.stack ?? String(err)));
