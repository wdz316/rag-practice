#!/usr/bin/env node
/**
 * Verification gate for GI (game-arc edition).
 *
 * Runs with plain Node — no build step, no test framework — because the point is
 * that a reviewer can run it on a fresh clone and see the rules hold.
 *
 *   node verify/run.cjs
 */

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const results = [];

function check(name, fn) {
  try {
    const value = fn();
    if (value && typeof value.then === 'function') {
      throw new Error('async checks must be awaited by the caller');
    }
    results.push({ name, ok: true });
    console.log(`  [ok]   ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.log(`  [FAIL] ${name}`);
    console.log(`      ${error.message.split('\n')[0]}`);
  }
}

function read(relPath) {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
    const rel = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'node_modules' || entry.name === '.next') continue;
      walk(rel, out);
    } else {
      out.push(rel.replaceAll('\\', '/'));
    }
  }
  return out;
}

function leafKeys(value, prefix = '', out = {}) {
  for (const [key, entry] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (entry && typeof entry === 'object') leafKeys(entry, path, out);
    else out[path] = entry;
  }
  return out;
}

function placeholders(text) {
  return [...String(text).matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
}

async function main() {
  const { MOCK_PLAYERS } = await import('../src/data/mock-player.js');
  const { DEMO_GLOBAL } = await import('../src/data/demo-global.js');
  const {
    ARC_IDS,
    ARC_TAG_WEIGHTS,
    PAIR_TITLES,
    SINGLE_TITLES,
    CROSS_TITLE,
    CROSS_MARGIN,
    MIN_ARC_HOURS,
    MIN_ARC_SHARE,
    MAX_ARCS,
    computeArcs,
    buildIdentity,
  } = await import('../src/domain/arcs.js');
  const { buildSignature } = await import('../src/domain/signature.js');
  const { deriveStats } = await import('../src/domain/stats.js');
  const { getTheme, LOCALES, resolveLocale } = await import('../src/themes/registry.js');
  const { fill, formatDate, formatDateCompact, formatDemoMonth, formatNumber } = await import('../src/domain/format.js');
  const { parseSteamInput } = await import('../scripts/lib/steam-input.mjs');
  const { buildShareStats } = await import('../src/domain/share.js');
  const { buildWallTileMap } = await import('../src/components/home/wallTileMap.js');
  const { CITY_SEEDS, deriveCityDemoStats, filterQualifiedCities } = await import('../src/components/home/cityDemoData.js');
const { deriveHomeTimeData } = await import('../src/components/home/timeDemoData.js');

  const flagship = buildSignature(MOCK_PLAYERS.flagship);
  const sparse = buildSignature(MOCK_PLAYERS.sparse);
  const privateLib = buildSignature(MOCK_PLAYERS.private);
  const mixed = buildSignature(MOCK_PLAYERS.mixed);

  console.log('\n[1] Arc attribution adds up and is traceable');
  check('same input -> identical signature (run twice)', () => {
    const a = JSON.stringify(buildSignature(MOCK_PLAYERS.flagship));
    const b = JSON.stringify(buildSignature(MOCK_PLAYERS.flagship));
    assert.equal(a, b);
  });
  check('arc hours are non-negative and shares stay within 0–1', () => {
    for (const sig of [flagship, mixed]) {
      for (const arc of sig.arcs) {
        assert.ok(arc.hours >= 0, `${arc.id} has negative hours`);
        assert.ok(arc.share >= 0 && arc.share <= 1.0001, `${arc.id} share out of range`);
        assert.ok(sig.arcById[arc.id], 'arc missing from arcById');
      }
    }
  });
  check('hours are not counted twice: arcs + unclassified = analysed time', () => {
    for (const [id, sig] of Object.entries({
      flagship,
      mixed,
      sparse,
      private: privateLib,
    })) {
      const attributed = Object.values(sig.arcById).reduce((sum, arc) => sum + arc.hours, 0);
      const total = sig.analysis.totalHours;
      assert.ok(
        Math.abs(attributed + sig.analysis.unclassifiedHours - total) < 0.5,
        `${id}: ${attributed} + ${sig.analysis.unclassifiedHours} != ${total}`,
      );
    }
  });
  check('shares of all arcs never sum above 100%', () => {
    const sum = Object.values(flagship.arcById).reduce((total, arc) => total + arc.share, 0);
    assert.ok(sum <= 1.0001, `share sum ${sum}`);
  });
  check('displayed arcs are sorted, capped and pass the thresholds', () => {
    for (const sig of [flagship, mixed]) {
      assert.ok(sig.arcs.length <= MAX_ARCS);
      for (let i = 1; i < sig.arcs.length; i += 1) {
        assert.ok(sig.arcs[i - 1].hours >= sig.arcs[i].hours, 'arcs not sorted');
      }
      for (const arc of sig.arcs) {
        assert.ok(arc.hours >= MIN_ARC_HOURS, `${arc.id} below hour threshold`);
        assert.ok(arc.share >= MIN_ARC_SHARE, `${arc.id} below share threshold`);
      }
    }
  });
  check('each arc game belongs to the arc and fits inside the game playtime', () => {
    for (const arc of Object.values(flagship.arcById)) {
      for (const game of arc.games) {
        const record = MOCK_PLAYERS.flagship.games.find((g) => g.appId === game.appId);
        assert.ok(record, `${game.name} not in the library`);
        assert.ok(game.hours > 0);
        assert.ok(
          game.hours <= record.playtimeMinutes / 60 + 0.11,
          `${game.name} contributes more than it has`,
        );
        assert.ok(ARC_TAG_WEIGHTS[game.tag], `${game.tag} is not a mapped tag`);
      }
    }
  });
  check('an exact tag tie is split evenly instead of picking a favourite', () => {
    const tied = {
      games: [
        {
          appId: 1,
          name: 'Tie Fixture',
          coverUrl: null,
          playtimeMinutes: 100 * 60,
          playtimeTwoWeeksMinutes: 0,
          tags: ['competitive', 'story-rich'],
          achievementsUnlocked: null,
          achievementsTotal: null,
          lastPlayedAt: null,
          availability: 'public',
        },
      ],
      source: 'mock',
    };
    const { all } = computeArcs(tied);
    const arenas = all.find((arc) => arc.id === 'ARENAS');
    const stories = all.find((arc) => arc.id === 'STORIES');
    assert.ok(Math.abs(arenas.hours - 50) < 0.01, `arenas ${arenas.hours}`);
    assert.ok(Math.abs(stories.hours - 50) < 0.01, `stories ${stories.hours}`);
  });

  console.log('\n[2] Identity titles are rule-based, never scored');
  check('every arc pair and single has a title in the rules table', () => {
    assert.equal(Object.keys(PAIR_TITLES).length, 10);
    assert.equal(Object.keys(SINGLE_TITLES).length, ARC_IDS.length);
    for (const key of Object.keys(PAIR_TITLES)) {
      for (const id of key.split('|')) assert.ok(ARC_IDS.includes(id), `bad pair key ${key}`);
    }
  });
  check('the title follows the two strongest arcs', () => {
    const arcs = [
      { id: 'ARENAS', share: 0.4, hours: 400, topGames: [], games: [] },
      { id: 'SYSTEMS', share: 0.25, hours: 250, topGames: [], games: [] },
      { id: 'WORLDS', share: 0.2, hours: 200, topGames: [], games: [] },
    ];
    const identity = buildIdentity(arcs, 1000);
    assert.equal(identity.titleId, PAIR_TITLES['ARENAS|SYSTEMS']);
    assert.equal(identity.kind, 'pair');
    assert.deepEqual(identity.arcIds, ['ARENAS', 'SYSTEMS']);
  });
  check('a near-tie uses the explicit cross-genre title, with the arcs listed', () => {
    const arcs = [
      { id: 'WORLDS', share: 0.2, hours: 200, topGames: [], games: [] },
      { id: 'STORIES', share: 0.2 - CROSS_MARGIN / 2, hours: 190, topGames: [], games: [] },
    ];
    const identity = buildIdentity(arcs, 1000);
    assert.equal(identity.titleId, CROSS_TITLE);
    assert.equal(identity.kind, 'cross');
    assert.equal(identity.arcIds.length, 2);
  });
  check('no BROAD_SPECTRUM / personality type survives anywhere', () => {
    for (const file of walk('src')) {
      assert.ok(!/BROAD_SPECTRUM|PLAYER_TYPES|behavioural profile/i.test(read(file)), `${file}`);
    }
    assert.ok(!Object.values(PAIR_TITLES).includes('BROAD_SPECTRUM'));
  });
  check('low-data and private libraries get no invented title', () => {
    assert.equal(sparse.identity.kind, 'none');
    assert.equal(privateLib.identity.kind, 'none');
    assert.equal(sparse.arcs.length, 0);
    assert.equal(privateLib.arcs.length, 0);
  });
  check('identity facts quote the same shares as the arcs', () => {
    const first = flagship.arcs[0];
    assert.equal(flagship.identity.facts.share1, Math.round(first.share * 100));
  });

  console.log('\n[3] No personality, ability or ranking claims');
  const SOURCE_FILES = walk('src').filter((f) => /\.(js|ts|tsx)$/.test(f));
  check('no assertive percentile / global-rank wording in src', () => {
    const banned = [/top\s+\d+\s*%/i, /better than \d+%/i, /global\s+rank/i, /worldwide\s+rank/i];
    for (const file of SOURCE_FILES) {
      for (const line of read(file).split('\n')) {
        if (/\bno\b|never|not\b|without|不|无/i.test(line)) continue;
        if (/percentile/i.test(line)) {
          assert.fail(`${file} uses 'percentile' outside a disclaimer: ${line.trim().slice(0, 70)}`);
        }
        for (const pattern of banned) {
          assert.ok(!pattern.test(line), `${file} claims '${line.trim().slice(0, 70)}'`);
        }
      }
    }
  });
  check('personality / ability wording only appears in a negation', () => {
    const terms = /人格|性格|社交能力|内向|外向|personality|psychological|social skill|ability rating/i;
    const negated = /不|非|无|没有|not\b|never|no\b/i;
    for (const file of SOURCE_FILES) {
      for (const line of read(file).split('\n')) {
        if (!terms.test(line)) continue;
        assert.ok(negated.test(line), `${file} implies a personality judgement: ${line.trim()}`);
      }
    }
  });
  check('the profile carries no scores, ranks or percentiles', () => {
    const keys = new Set();
    const add = (object) => {
      if (!object || typeof object !== 'object') return;
      for (const [key, value] of Object.entries(object)) {
        keys.add(key);
        if (value && typeof value === 'object') add(value);
      }
    };
    add(flagship);
    for (const key of keys) {
      assert.ok(!/^(score|scores|percentile|globalRank|rank)$/i.test(key), `suspicious field ${key}`);
    }
  });
  check('domain layer has no randomness, network or model calls', () => {
    for (const file of walk('src/domain')) {
      const text = read(file);
      assert.ok(!/Math\.random/.test(text), `${file} uses Math.random`);
      assert.ok(!/fetch\(/.test(text), `${file} performs network calls`);
      assert.ok(!/from ['"](openai|@anthropic-ai|@langchain|langchain)/.test(text), `${file} imports a model`);
    }
  });
  check('domain layer does not import React or UI modules', () => {
    for (const file of walk('src/domain')) {
      assert.ok(!/from 'react'|components\//.test(read(file)), `${file} couples to the UI`);
    }
  });
  check('the copy itself says what an arc is not', () => {
    const en = getTheme('cyber-neon', 'en');
    const zh = getTheme('cyber-neon', 'zh');
    assert.match(en.copy.footerDisclaimer, /not a psychological test/i);
    assert.match(zh.copy.footerDisclaimer, /不是心理测评/);
    assert.match(zh.arcs.COOP.description, /游戏类型.*不是社交能力/);
  });

  console.log('\n[4] Mock data is labelled, real covers are preserved');
  check('every fixture is marked source=mock', () => {
    for (const [id, player] of Object.entries(MOCK_PLAYERS)) {
      assert.equal(player.source, 'mock', `${id} is not marked mock`);
    }
  });
  check('theme exposes mock and live badges', () => {
    for (const locale of LOCALES) {
      const theme = getTheme('cyber-neon', locale);
      assert.ok(theme.copy.mockBadge.length > 0);
      assert.ok(theme.copy.mockNote.length > 20);
      assert.ok(theme.copy.liveBadge.length > 0);
      assert.ok(theme.copy.liveNote.length > 20);
    }
  });
  check('game covers point at the Steam CDN, never generated art', () => {
    const covers = MOCK_PLAYERS.flagship.games.filter((g) => g.coverUrl);
    assert.ok(covers.length > 0);
    for (const game of covers) {
      assert.match(game.coverUrl, /^https:\/\/cdn\.cloudflare\.steamstatic\.com\/steam\/apps\/\d+\//);
    }
  });
  check('a game with no cover is labelled, not faked', () => {
    const missing = MOCK_PLAYERS.mixed.games.filter((g) => g.coverUrl === null);
    assert.ok(missing.length > 0);
    assert.match(read('src/components/SignatureGames.tsx'), /cover-empty/);
    assert.ok(getTheme('cyber-neon', 'en').copy.coverAlt.length > 0);
  });
  check('real data files stay gitignored', () => {
    const ignore = read('.gitignore');
    assert.match(ignore, /steam-live\.local\.json/);
    assert.match(ignore, /steam-live\.raw\.json/);
    assert.match(ignore, /docs\/live-screenshots/);
  });

  console.log('\n[5] Stats and records agree with the games');
  const flagshipStats = deriveStats(MOCK_PLAYERS.flagship);
  check('total playtime equals the sum of public games', () => {
    const sum = MOCK_PLAYERS.flagship.games
      .filter((g) => g.availability === 'public')
      .reduce((total, g) => total + g.playtimeMinutes, 0);
    assert.equal(flagshipStats.totalPlaytimeMinutes, sum);
  });
  check('completion never exceeds 100%', () => {
    for (const sig of [flagship, mixed]) {
      if (sig.completion.available) {
        assert.ok(sig.completion.percent >= 0 && sig.completion.percent <= 100);
        assert.ok(sig.completion.unlocked <= sig.completion.total);
      }
    }
  });
  check('recency windows nest, are sorted and stay inside their range', () => {
    const { referenceAt, last30, lastYear } = flagship.recentActivity;
    assert.ok(referenceAt, 'no reference date');
    const ref = Date.parse(referenceAt);
    const day = 86_400_000;
    const yearIds = new Set(lastYear.map((entry) => entry.appId));
    for (const entry of last30) {
      assert.ok(yearIds.has(entry.appId), `${entry.name} is in 30d but not 1y`);
      assert.ok(
        ref - Date.parse(entry.lastPlayedAt) <= 30 * day,
        `${entry.name} is outside the 30-day window`,
      );
    }
    for (const entry of lastYear) {
      assert.ok(
        ref - Date.parse(entry.lastPlayedAt) <= 365 * day,
        `${entry.name} is outside the one-year window`,
      );
      assert.ok(Date.parse(entry.lastPlayedAt) <= ref, `${entry.name} is dated after the snapshot`);
    }
    for (const list of [last30, lastYear]) {
      for (let i = 1; i < list.length; i += 1) {
        assert.ok(list[i - 1].lastPlayedAt >= list[i].lastPlayedAt, 'windows not sorted');
      }
    }
  });
  check('recency counts dated public sessions only', () => {
    const dated = (player) =>
      player.games.filter((game) => game.availability === 'public' && game.lastPlayedAt).length;
    assert.equal(flagship.recentActivity.lastYear.length, dated(MOCK_PLAYERS.flagship));
    assert.equal(sparse.recentActivity.lastYear.length, dated(MOCK_PLAYERS.sparse));
    assert.equal(privateLib.recentActivity.available, false);
    assert.equal(privateLib.recentActivity.lastYear.length, 0);
  });
  check('recent rows carry lifetime hours, not invented window hours', () => {
    for (const entry of flagship.recentActivity.last30) {
      const record = MOCK_PLAYERS.flagship.games.find((game) => game.appId === entry.appId);
      assert.ok(record, `${entry.name} is not in the library`);
      assert.equal(entry.playtimeMinutes, record.playtimeMinutes);
    }
  });
  check('data gaps are reported instead of hidden', () => {
    assert.ok(privateLib.dataGaps.includes('library_private'));
    assert.ok(sparse.dataGaps.includes('arcs_insufficient'));
    assert.ok(flagship.dataGaps.includes('steam_level_unavailable') || MOCK_PLAYERS.flagship.steamLevel != null);
  });

  console.log('\n[5a] Achievement timeline is a dated, traceable series');
  check('timeline years are contiguous and match the recorded window', () => {
    const timeline = flagship.achievementTimeline;
    assert.equal(timeline.available, true);
    assert.equal(timeline.years.length, 6);
    for (let i = 1; i < timeline.years.length; i += 1) {
      assert.equal(Number(timeline.years[i]), Number(timeline.years[i - 1]) + 1);
    }
    const inWindow = MOCK_PLAYERS.flagship.achievements.filter((entry) => {
      const year = new Date(entry.unlockedAt).getUTCFullYear();
      return year >= timeline.startYear && year <= timeline.endYear;
    }).length;
    assert.equal(timeline.total, inWindow);
  });
  check('timeline series stay inside the arcs and never exceed the total', () => {
    const timeline = flagship.achievementTimeline;
    const drawn = timeline.series.reduce(
      (sum, entry) => sum + entry.counts.reduce((a, b) => a + b, 0),
      0,
    );
    assert.ok(drawn <= timeline.total, `${drawn} drawn > ${timeline.total} total`);
    for (const entry of timeline.series) {
      assert.ok(ARC_IDS.includes(entry.id), `${entry.id} is not an arc`);
      assert.equal(entry.counts.length, timeline.years.length);
    }
    assert.ok(timeline.max >= 1);
  });
  check('no dated achievements means no chart, not a guess', () => {
    for (const sig of [sparse, privateLib]) {
      assert.equal(sig.achievementTimeline.available, false);
      assert.deepEqual(sig.achievementTimeline.series, []);
      assert.equal(sig.achievementTimeline.total, 0);
    }
  });
  check('the portal panel does not print invented global statistics', () => {
    const home = read('src/components/HomeView.tsx');
    for (const banned of ['28.4', '39.2', '全球玩家分布', 'global player distribution']) {
      assert.ok(!home.includes(banned), `HomeView hardcodes ${banned}`);
    }
  });

  console.log('\n[5b] Trophy vault repeats recorded unlocks');
  check('latest unlocks come from the imported achievement list', () => {
    const recorded = new Set(
      MOCK_PLAYERS.flagship.achievements.map((entry) => `${entry.appId}|${entry.title}`),
    );
    for (const entry of flagship.trophies.latest) {
      assert.ok(
        recorded.has(`${entry.appId}|${entry.title}`),
        `${entry.title} is not in the imported unlocks`,
      );
    }
    assert.ok(flagship.trophies.latest.length <= 4, 'the vault shows at most four unlocks');
  });
  check('a perfect run requires unlocked === total', () => {
    for (const player of Object.values(MOCK_PLAYERS)) {
      const sig = buildSignature(player);
      for (const game of sig.trophies.perfect) {
        const source = player.games.find((entry) => entry.appId === game.appId);
        assert.ok(source, `${game.name} is not in the library`);
        assert.equal(source.achievementsUnlocked, source.achievementsTotal);
        assert.ok(source.achievementsTotal > 0);
      }
    }
  });
  check('no achievement data means no vault, not a guess', () => {
    const player = {
      ...MOCK_PLAYERS.sparse,
      achievements: [],
      games: MOCK_PLAYERS.sparse.games.map((game) => ({
        ...game,
        achievementsUnlocked: null,
        achievementsTotal: null,
      })),
    };
    const sig = buildSignature(player);
    assert.equal(sig.trophies.available, false);
    assert.equal(sig.trophies.latest.length, 0);
    assert.equal(sig.trophies.perfect.length, 0);
  });
  check('achievements are imported from the keyless profile XML', () => {
    const importer = read('scripts/steam-live.mjs');
    assert.match(importer, /achievements\/\?xml=1/);
    assert.ok(!importer.includes('GetPlayerAchievements'), 'the key-only API path is gone');
  });
  check('share caption uses the singular for one perfect run', () => {
    const { copy } = getTheme('cyber-neon', 'en');
    const stats = buildShareStats(
      {
        analysis: { totalHours: 100, analysedGames: 4 },
        trophies: { available: true, unlocked: 7, perfect: [{ appId: 1 }] },
      },
      copy,
      'en',
    );
    assert.match(stats, /1 perfect run\b/);
    assert.ok(!/perfect runs/.test(stats));
  });
  check('share caption drops achievements when there is no data', () => {
    const { copy } = getTheme('cyber-neon', 'zh');
    const stats = buildShareStats(
      { analysis: { totalHours: 100, analysedGames: 4 }, trophies: { available: false } },
      copy,
      'zh',
    );
    assert.ok(!/成就/.test(stats));
  });

  console.log('\n[6] Themes and locales change wording only');
  const enTheme = getTheme('cyber-neon', 'en');
  const zhTheme = getTheme('cyber-neon', 'zh');
  const enCopy = leafKeys(enTheme.copy);
  const zhCopy = leafKeys(zhTheme.copy);
  check('zh copy has exactly the same key set as en', () => {
    assert.deepEqual(Object.keys(zhCopy).sort(), Object.keys(enCopy).sort());
  });
  check('no empty or non-string translations', () => {
    for (const [key, value] of Object.entries(zhCopy)) {
      assert.equal(typeof value, 'string', `${key} is not a string`);
      if (key.endsWith('Join')) continue;
      assert.ok(value.trim().length > 0, `${key} is empty`);
    }
  });
  check('every {placeholder} survives translation', () => {
    for (const [key, value] of Object.entries(enCopy)) {
      assert.deepEqual(placeholders(zhCopy[key]), placeholders(value), `${key} placeholders differ`);
    }
  });
  check('long English copy was actually translated', () => {
    const productNames = new Set(['brand', 'shareTitle', 'metaArc']);
    const untouched = Object.keys(enCopy).filter(
      (key) =>
        !productNames.has(key) &&
        enCopy[key] === zhCopy[key] &&
        String(enCopy[key]).length > 12,
    );
    assert.deepEqual(untouched, [], `still English: ${untouched.join(', ')}`);
  });
  check('every locale names every arc and every title', () => {
    for (const locale of LOCALES) {
      const theme = getTheme('cyber-neon', locale);
      for (const id of ARC_IDS) {
        assert.ok(theme.arcs[id], `${locale} missing arc ${id}`);
        assert.ok(theme.arcs[id].name.trim().length > 0);
        assert.ok(theme.arcs[id].description.trim().length > 10);
      }
      for (const id of [...Object.values(PAIR_TITLES), ...Object.values(SINGLE_TITLES), CROSS_TITLE, 'INSUFFICIENT']) {
        assert.ok(theme.titles[id], `${locale} missing title ${id}`);
        assert.ok(theme.titles[id].name.trim().length > 0);
        assert.ok(theme.titles[id].tagline.trim().length > 10);
      }
    }
  });
  check('zh arc and title names are translated, not reused', () => {
    for (const id of ARC_IDS) assert.notEqual(zhTheme.arcs[id].name, enTheme.arcs[id].name);
    for (const id of Object.values(PAIR_TITLES)) {
      assert.notEqual(zhTheme.titles[id].name, enTheme.titles[id].name, id);
    }
  });
  check('a locale cannot change an arc, a title or a game', () => {
    for (const locale of LOCALES) {
      const sig = buildSignature(MOCK_PLAYERS.flagship);
      assert.equal(sig.identity.titleId, flagship.identity.titleId);
      assert.deepEqual(
        sig.arcs.map((a) => [a.id, a.hours, a.share]),
        flagship.arcs.map((a) => [a.id, a.hours, a.share]),
      );
      assert.equal(formatNumber(2975, locale), '2,975');
    }
  });
  check('an unknown locale falls back to English', () => {
    assert.equal(resolveLocale('fr'), 'en');
    assert.equal(getTheme('cyber-neon', 'fr').locale, 'en');
  });
  check('dates format per locale, same value', () => {
    assert.equal(formatDate('2025-11-27', 'zh'), '2025年11月27日');
    assert.equal(formatDate('2025-11-27', 'en'), '27 Nov 2025');
  });
  check('the dense date is the same day in UTC, and rejects junk', () => {
    assert.equal(formatDateCompact('2025-11-27T23:30:00Z'), '11.27');
    assert.equal(formatDateCompact('2026-01-05'), '01.05');
    assert.equal(formatDateCompact(null), null);
    assert.equal(formatDateCompact('not-a-date'), null);
  });
  check('fill leaves an unknown placeholder visible instead of printing undefined', () => {
    assert.equal(fill('{a} / {b}', { a: 'x' }), 'x / {b}');
  });
  check('UI copy lives in the theme, not in components', () => {
    const banned = [/representative games/i, /最近进入的世界/, /分享这张身份页/];
    for (const file of walk('src/components')) {
      const text = read(file);
      for (const pattern of banned) {
        assert.ok(!pattern.test(text), `${file} hardcodes ${pattern}`);
      }
    }
  });
  check('each locale route declares its own <html lang>', () => {
    assert.match(read('src/components/RootShell.tsx'), /zh-CN/);
    assert.match(read('src/app/(en)/layout.tsx'), /locale="en"/);
    assert.match(read('src/app/(zh)/layout.tsx'), /locale="zh"/);
    assert.match(read('src/app/(zh)/zh/page.tsx'), /locale="zh"/);
  });
  check('the landing page is the portal and /player is the full profile', () => {
    assert.match(read('src/app/(en)/page.tsx'), /HomeView/);
    assert.match(read('src/app/(en)/player/page.tsx'), /ProfileView/);
    assert.match(read('src/app/(zh)/zh/page.tsx'), /HomeView/);
    assert.match(read('src/app/(zh)/zh/player/page.tsx'), /ProfileView/);
    const home = read('src/components/HomeView.tsx');
    assert.equal(
      (home.match(/gi-m7-cta/g) ?? []).length,
      1,
      'the M7 portal must keep exactly one entry point (first-screen CTA)',
    );
    assert.ok(!/log in|sign in|登录/i.test(home), 'the portal has a second login entry');
  });
  check('the M7 portal has exactly one entry CTA, four sections, and GlobalHeat styles retained', () => {
    const home = read('src/components/HomeView.tsx');
    // M7 design decision: the first-screen CTA is the page's only conversion
    // entry. Screens two and three carry no button or link-style CTA. No nav
    // button, no card arrow competing with it. GlobalHeat (globe/heat demo)
    // is preserved as a file but the portal no longer imports it.
    assert.equal(
      (home.match(/gi-m7-cta/g) ?? []).length,
      1,
      'the M7 portal must keep exactly one entry CTA',
    );
    assert.equal(
      (home.match(/gi-home-nav-cta/g) ?? []).length,
      0,
      'the nav carries a second primary button again',
    );
    assert.ok(!home.includes('gi-home-card-arrow'), 'the player card arrow came back');
    assert.ok(!home.includes('gi-home-cta-btn'), 'the feature section grew its button back');
    assert.ok(/"gi-m7-time"/.test(home), 'the M7 time section (screen 2) is gone');
    assert.ok(/"gi-m7-s2"/.test(home), 'the M7 data/globe section (screen 3) is gone');
    assert.ok(/"gi-m7-s3"/.test(home), 'the M7 capabilities/vision section (screen 4) is gone');
    assert.ok(
      home.indexOf('<section className="gi-m7-time"') > home.indexOf('<section className="gi-m7-s1') &&
      home.indexOf('<section className="gi-m7-time"') < home.indexOf('<section className="gi-m7-s2"') &&
      home.indexOf('<section className="gi-m7-s2"') < home.indexOf('<section className="gi-m7-s3"'),
      'screen order must be hero -> time -> globe -> capabilities',
    );
    assert.ok(home.includes('homeDemoData'), 'the portal lost its labelled demo-data module');
    assert.ok(home.includes('gi-m7-card-demo'), 'the example cards lost their demo tag');
    assert.ok(!home.includes('HeatHotspots') && !home.includes('HeatHud'),
      'GlobalHeat must stay unreferenced by the M7 portal until its fate is decided');
    assert.ok(fs.existsSync(path.join(ROOT, 'src/components/home/GlobalHeat.tsx')), 'GlobalHeat.tsx was deleted');
    for (const locale of LOCALES) {
      const { copy } = getTheme('cyber-neon', locale);
      assert.ok(
        !/log in|sign in|登录/i.test(copy.homeHeroCta),
        `${locale} hero CTA still promises a login that does not exist`,
      );
      assert.ok(copy.homeHeroCta.trim().length > 0, `${locale} missing hero archive CTA copy`);
      assert.ok(
        !('homeCtaButton' in copy) && !('homeNavCta' in copy),
        `${locale} still carries copy for a removed entry point`,
      );
      for (const key of ['m7Cta', 'm7TitleHi', 'm7GateB', 'm7GateOk', 'm7Vision1', 'm7FootLeft']) {
        assert.ok(copy[key] && copy[key].trim().length > 0, `${locale} missing M7 ${key} copy`);
      }
    }
    const aurora = read('src/app/aurora.css');
    // The static Americas disc survives only as the no-WebGL fallback; the
    // live planet is the WebGL equirectangular texture.
    assert.ok(aurora.includes("url('/earth-night-americas.webp')"), 'fallback planet layer lost its asset');
    assert.ok(
      (aurora.match(/width: 900px/g) ?? []).length >= 2,
      'planet stage drifted from the graphite reference size',
    );
    assert.ok(
      fs.existsSync(path.join(ROOT, 'public', 'earth-night-americas.webp')),
      'public/earth-night-americas.webp is missing',
    );
    const equirect = path.join(ROOT, 'public', 'earth-night-equirect.webp');
    assert.ok(fs.existsSync(equirect), 'public/earth-night-equirect.webp is missing');
    assert.ok(fs.statSync(equirect).size <= 800 * 1024, 'equirect texture exceeds the 800KB budget');
  });
  check('demo globe heat is labelled, self-consistent and portal-only', () => {
    assert.equal(DEMO_GLOBAL.demo, true, 'demo data lost its demo flag');
    assert.deepEqual(
      DEMO_GLOBAL.regions.map((region) => region.id).sort(),
      ['asia', 'europe', 'north-america', 'oceania', 'south-america'],
      'demo regions drifted from the five hotspots',
    );
    assert.equal(
      DEMO_GLOBAL.regions.reduce((sum, region) => sum + region.share, 0),
      100,
      'demo region shares must sum to 100',
    );
    for (const region of DEMO_GLOBAL.regions) {
      assert.ok(region.nameZh.trim() && region.nameEn.trim(), `${region.id} needs both names`);
      assert.ok(region.games.length >= 3 && region.games.length <= 5, `${region.id} needs 3-5 games`);
      assert.equal(
        region.games.reduce((sum, entry) => sum + entry.share, 0),
        100,
        `${region.id} game shares must sum to 100`,
      );
      for (const entry of region.games) {
        assert.ok(entry.share > 0 && entry.name.trim(), `${region.id} has a broken game entry`);
      }
    }
    const home = read('src/components/HomeView.tsx');
    // M7: GlobalHeat is preserved in full but has no portal entry until the
    // owner decides its fate; HomeView must not import it again by accident.
    assert.ok(!home.includes('HeatHotspots') && !home.includes('HeatHud'), 'M7 portal still references the parked GlobalHeat module');
    const heat = read('src/components/home/GlobalHeat.tsx');
    assert.ok(heat.includes('gi-home-demo-pill'), 'HUD card lost its demo label');
    const aurora = read('src/app/aurora.css');
    assert.ok(aurora.includes('.gi-home-demo-pill'), 'demo pill lost its distinct styling');
    // True 3D globe: the shader inverts the same orthographic projection the
    // JS hotspots use, around a moving view centre (default facing Asia).
    // Constants and anchors are parsed from GlobalHeat itself and recomputed
    // here (mirrors projectRegion — keep the two in sync). At the default
    // centre Asia/Oceania sit near the middle, Europe rides the limb, and
    // the Americas are on the far side (z <= 0): their buttons must be the
    // hidden ones. Centring any region on itself must project it to the
    // disc centre — that is what the click-to-region rotation lands on.
    assert.ok(!heat.includes('const SPOTS'), 'schematic hero-relative spots are back');
    assert.ok(!heat.includes('GLOBE_ROLL_DEG'), 'baked-disc roll hack is back');
    const num = (name) => {
      const match = heat.match(new RegExp(`${name} = (-?[\\d.]+)`));
      assert.ok(match, `${name} constant missing from GlobalHeat`);
      return Number(match[1]);
    };
    const lat0 = num('GLOBE_LAT0');
    const lon0 = num('GLOBE_LON0');
    const radius = num('GLOBE_DISC_RADIUS_PCT');
    assert.equal(lon0, 105, 'default view centre must face Asia (lon0)');
    assert.equal(lat0, 20, 'default view centre must face Asia (lat0)');
    const geoOf = (id) => {
      const match = heat.match(new RegExp(`'?${id}'?: \\{ lat: (-?[\\d.]+), lon: (-?[\\d.]+) \\}`));
      assert.ok(match, `${id} geographic anchor missing`);
      return { lat: Number(match[1]), lon: Number(match[2]) };
    };
    const project = (lat, lon, cLat = lat0, cLon = lon0) => {
      const toRad = Math.PI / 180;
      const phi = lat * toRad;
      const phi0 = cLat * toRad;
      const dLon = (lon - cLon) * toRad;
      const x = Math.cos(phi) * Math.sin(dLon);
      const yUp = Math.cos(phi0) * Math.sin(phi) - Math.sin(phi0) * Math.cos(phi) * Math.cos(dLon);
      const z = Math.sin(phi0) * Math.sin(phi) + Math.cos(phi0) * Math.cos(phi) * Math.cos(dLon);
      return { x: 50 + radius * x, y: 50 - radius * yUp, z, visible: z > 0 };
    };
    for (const id of ['north-america', 'europe', 'asia', 'south-america', 'oceania']) {
      const { lat, lon } = geoOf(id);
      const own = project(lat, lon, lat, lon);
      assert.ok(Math.abs(own.x - 50) < 0.001 && Math.abs(own.y - 50) < 0.001, `${id} does not centre on itself`);
      assert.ok(own.visible, `${id} is invisible at its own centre`);
      const atDefault = project(lat, lon);
      if (atDefault.visible) {
        assert.ok(atDefault.x >= 0 && atDefault.x <= 100 && atDefault.y >= 0 && atDefault.y <= 100, `${id} projects outside the sphere box`);
        assert.ok(Math.hypot(atDefault.x - 50, atDefault.y - 50) <= radius + 0.001, `${id} projects outside the disc`);
      }
    }
    assert.ok(project(...Object.values(geoOf('asia'))).visible, 'asia must be front-facing by default');
    assert.ok(!project(...Object.values(geoOf('north-america'))).visible, 'north-america must be far-side by default');
    assert.ok(!project(...Object.values(geoOf('south-america'))).visible, 'south-america must be far-side by default');
    assert.ok(heat.includes("getContext('webgl2'"), 'globe lost its WebGL2 path');
    assert.ok(heat.includes("getContext('webgl'"), 'globe lost its WebGL1 fallback path');
    assert.ok(heat.includes('/earth-night-equirect.webp'), 'globe lost its equirect texture');
    assert.ok(heat.includes('is-fallback'), 'globe lost its no-WebGL chip-row fallback');
    assert.ok(heat.includes('visibilitychange'), 'globe does not stop its RAF when the page hides');
    assert.ok(heat.includes('webglcontextlost'), 'globe does not degrade when its WebGL context is lost');
    // Round 7 free-spin: no self-rotation drift, inertia glide from the
    // release velocity, ±85° vertical clamp, keyboard steps, drag hint.
    assert.ok(!heat.includes('spinning'), 'auto-rotation drift is back');
    assert.ok(heat.includes('*= 0.94'), 'inertia decay (0.94/frame) is gone');
    assert.ok(heat.includes('Math.abs(velocity.current.lon) < 2'), 'inertia stop threshold is gone');
    assert.ok(heat.includes('Math.max(-85, Math.min(85, lat))'), 'vertical clamp must stop at ±85°');
    assert.ok(!heat.includes('Math.min(70'), 'old ±70° vertical clamp is back');
    assert.ok(heat.includes('tabIndex='), 'globe lost keyboard focusability');
    assert.ok(
      heat.includes("case 'ArrowRight':") && heat.includes("case 'Home':"),
      'globe keyboard controls (arrows/Home) are gone',
    );
    assert.ok(heat.includes('gi-home-hint'), 'drag hint is gone');
    assert.match(aurora, /\.gi-home-art \{[^}]*touch-action: none/, 'globe lost touch-action: none');
    assert.match(aurora, /\.gi-home-art \{[^}]*cursor: grab/, 'globe lost its grab cursor');
    assert.ok(aurora.includes('.gi-home-art:focus-visible'), 'globe lost its visible focus ring');
    // Round 6 polish: no black square, no square halo, centre clear of panels.
    assert.ok(
      (heat.match(/premultipliedAlpha: false/g) ?? []).length >= 3,
      'WebGL contexts must composite unpremultiplied (alpha surround stays transparent)',
    );
    assert.match(
      heat,
      /if \(r2 > 1\.0\) \{[\s\S]{0,200}gl_FragColor = vec4\(0\.0\)/,
      'shader must output alpha 0 outside the disc',
    );
    assert.match(
      aurora,
      /\.gi-home-globe-canvas \{[^}]*border-radius: 50%/,
      'canvas lost its circular clip fallback',
    );
    assert.ok(
      aurora.includes('mask-image: radial-gradient(circle closest-side'),
      'atmosphere layer lost its circular mask (square halo returns)',
    );
    // Selection rotates the region's own geo point onto the disc centre:
    // the animation target is the region anchor itself, not an offset.
    assert.ok(heat.includes('REGION_GEO[selection]'), 'selection target no longer comes from the region anchor');
    assert.ok(heat.includes('toLon: target.lon') && heat.includes('toLat: target.lat'), 'rotation target must be the region lat/lon');
    // The hotspot layer must mirror the globe box so percentages track it.
    assert.ok(
      (aurora.match(/width: 900px/g) ?? []).length >= 2,
      'hotspot layer no longer mirrors the globe geometry',
    );
    assert.ok(
      (aurora.match(/top: -64px/g) ?? []).length >= 2,
      'globe/hotspot boxes no longer share the raised centre offset',
    );
    // M7 first-screen regression guards (direction D: share card hero): 100vh
    // stage, full-bleed moss vignette, rotated real card and 52px headline.
    assert.match(
      aurora,
      /\.gi-m7-s1,\s*\.gi-m7-profile \{[^}]*height: 100vh/s,
      'M7 profile first screen lost its 100vh anchor',
    );
    assert.match(
      aurora,
      /\.gi-m7-s1,\s*\.gi-m7-profile \{[\s\S]{0,900}radial-gradient\(1100px 800px at 18% 38%[\s\S]{0,260}radial-gradient\(900px 650px at 90% 12%[\s\S]{0,300}radial-gradient\(2000px 1300px at 50% 50%/s,
      'M7 first-screen full-bleed moss vignette gradients are missing',
    );
    assert.match(
      aurora,
      /\.gi-m7-d-card \{[^}]*aspect-ratio: 1200 \/ 630;[^}]*transform: rotate\(-2deg\)/s,
      'M7 real share card lost its 1200×630 ratio or -2° tilt',
    );
    assert.match(
      aurora,
      /\.gi-m7-d-title \{[^}]*font-size: 52px/s,
      'M7 share-card headline lost its 52px scale',
    );
    assert.ok(!aurora.includes('.gi-m7-pf-banner'), 'old direction-C header band CSS should be retired');
    assert.ok(!aurora.includes('.gi-m7-pf-tl'), 'old homepage timeline CSS should be retired');
    assert.ok(aurora.includes('font-variant-numeric: tabular-nums'), 'portal numbers lost tabular figures');
    for (const locale of LOCALES) {
      const { copy } = getTheme('cyber-neon', locale);
      assert.ok(copy.homeHeatDemo.trim().length > 0, `${locale} missing demo label copy`);
      assert.ok(copy.homeHeatNote.trim().length > 0, `${locale} missing demo note copy`);
      assert.ok(copy.homeGlobeHint.trim().length > 0, `${locale} missing globe drag hint copy`);
    }
    // M7 first-screen no longer has a cover wall / floating frame; only the
    // moss-green palette is allowed in the portal rules and components.
    assert.ok(!aurora.includes('.gi-m7-frame'), 'floating frame CSS should be retired from the M7 portal');
    assert.ok(!aurora.includes('.gi-m7-tile'), 'cover wall tile CSS should be retired from the M7 portal');
    assert.ok(!aurora.includes('.gi-m7-empty'), 'empty-slot CSS should be retired from the M7 portal');
    assert.ok(aurora.includes('#8fc79b'), 'M7 moss accent token is gone');
    assert.ok(heat.includes('gi-home-hud'), 'HUD card component is gone');
    assert.ok(heat.includes('is-anchor'), 'HUD anchor tick is gone');
    assert.ok(aurora.includes('#8fd3ff'), 'ice accent token is gone');
    const homeRules = aurora
      .split('}')
      .filter((chunk) => chunk.includes('.gi-home'))
      .join('}')
      .toLowerCase();
    const homeViewText = read('src/components/HomeView.tsx').toLowerCase();
    const heatText = heat.toLowerCase();
    for (const banned of ['#a855f7', '#8b5cf6', 'purple', 'violet', 'magenta']) {
      assert.ok(!homeRules.includes(banned), `legacy colour ${banned} is back in portal styles`);
      assert.ok(!homeViewText.includes(banned), `legacy colour ${banned} is back in HomeView`);
      assert.ok(!heatText.includes(banned), `legacy colour ${banned} is back in GlobalHeat`);
    }
    const m7Rules = aurora
      .split('}')
      .filter((chunk) => chunk.includes('.gi-m7'))
      .join('}')
      .toLowerCase();
    const wallText = read('src/components/home/CoverWall.tsx').toLowerCase();
    for (const banned of ['#a855f7', '#8b5cf6', '#8fd3ff', 'purple', 'violet', 'magenta', '#fbbf24']) {
      assert.ok(!m7Rules.includes(banned), `non-moss colour ${banned} is back in M7 styles`);
      assert.ok(!homeViewText.includes(banned), `non-moss colour ${banned} is back in HomeView`);
      assert.ok(!wallText.includes(banned), `non-moss colour ${banned} is back in CoverWall`);
    }
    for (const locale of LOCALES) {
      const { copy } = getTheme('cyber-neon', locale);
      for (const key of [
        'homeEyebrow', 'homeHeroSub', 'homeBrandMain', 'homeLegendDrag',
        'homeCardArcsTitle', 'homeCardRecentTitle', 'homeHudHottest', 'homeHudRegions',
      ]) {
        assert.ok(copy[key] && copy[key].trim().length > 0, `${locale} missing ${key} copy`);
      }
    }
    // Portal-only: the demo module and its data may be referenced from the
    // portal and its own files, nowhere else in src. The M7 home demo data
    // (HOME_DEMO_*) is likewise portal-only and must never reach /player.
    const allowed = new Set([
      'src/components/HomeView.tsx',
      'src/components/home/GlobalHeat.tsx',
      'src/data/demo-global.js',
    ]);
    const demoAllowed = new Set([
      'src/components/HomeView.tsx',
      'src/components/home/CoverWall.tsx',
      'src/components/home/HomeGlobe.tsx',
      'src/components/home/HomeTime.tsx',
      'src/components/home/homeDemoData.ts',
      'src/components/home/homeDemoShareCard.ts',
      'src/components/home/timeDemoData.js',
    ]);
    for (const file of walk('src')) {
      const posix = file.split(path.sep).join('/');
      const text = read(file);
      if (text.includes('demo-global') || text.includes('DEMO_GLOBAL')) {
        assert.ok(allowed.has(posix), `${file} pulls demo heat data outside the portal`);
      }
      if (text.includes('HOME_DEMO_') || text.includes('homeDemoData')) {
        assert.ok(demoAllowed.has(posix), `${file} pulls M7 home demo data outside the portal`);
      }
      if (
        posix.startsWith('src/components/') &&
        posix !== 'src/components/home/GlobalHeat.tsx' &&
        posix !== 'src/components/HomeView.tsx'
      ) {
        assert.ok(!text.includes('gi-home-heat'), `${file} renders demo heat UI`);
      }
    }
    // Nothing may claim certification, a global rank or beating other players.
    const { copy: enCopy } = getTheme('cyber-neon', 'en');
    const { copy: zhCopy } = getTheme('cyber-neon', 'zh');
    const heatCopyText = [
      enCopy.homeHeatTitle, enCopy.homeHeatDemo, enCopy.homeHeatNote,
      zhCopy.homeHeatTitle, zhCopy.homeHeatDemo, zhCopy.homeHeatNote,
      read('src/data/demo-global.js'), heat,
    ].join('\n');
    for (const banned of ['Steam 认证', 'Steam认证', '全球排名', '超过', 'global player distribution', 'certified by Steam']) {
      assert.ok(!heatCopyText.includes(banned), `heat module still says ${banned}`);
    }
  });

  console.log('\n[6b] M7 four-part home: demo data, profile first screen, time screen and aggregate gate');
  check('M7 demo data is labelled, self-consistent and portal-only', () => {
    const demo = read('src/components/home/homeDemoData.ts');
    assert.ok(demo.includes('示例数据，不得进入档案页'), 'homeDemoData lost its do-not-feed-the-archive warning');
    assert.ok(demo.includes('HOME_AGGREGATE_MIN_PLAYERS'), 'aggregate gate threshold is not centralised in homeDemoData');
    assert.ok(
      !read('src/app/(en)/player/page.tsx').includes('homeDemoData') &&
      !read('src/app/(zh)/zh/player/page.tsx').includes('homeDemoData') &&
      !read('src/lib/page-data.ts').includes('HOME_DEMO'),
      'M7 demo data leaked into the archive data path',
    );
    // Cover wall and its empty slot are retired from the portal (archived files
    // may stay in the repo, but HomeView must not reference them and the
    // HOME_EMPTY_SLOT constant/CSS must be gone).
    const home = read('src/components/HomeView.tsx');
    const aurora = read('src/app/aurora.css');
    assert.ok(!demo.includes('HOME_EMPTY_SLOT'), 'HOME_EMPTY_SLOT empty-slot code must be retired');
    assert.ok(!home.includes('CoverWall') && !home.includes('EmptySlotCard'), 'HomeView still references the retired cover wall / empty slot');
    assert.ok(!home.includes('HOME_EMPTY_SLOT'), 'HomeView still references HOME_EMPTY_SLOT');
    assert.ok(!aurora.includes('.gi-m7-empty') && !aurora.includes('gi-m7-slot-pulse'), 'empty-slot CSS must be retired');
    assert.ok(fs.existsSync(path.join(ROOT, 'src/components/home/CoverWall.tsx')), 'CoverWall archive file was deleted');
    assert.ok((home.match(/gi-m7-card-demo/g) ?? []).length >= 1, 'M7 example cards lost their demo tag hook');
    assert.ok(home.includes('HOME_AGGREGATE_PLAYERS') && home.includes('HOME_AGGREGATE_MIN_PLAYERS'), 'aggregate gate is not wired in HomeView');
  });
  check('M7 cover pool has ~128 real games, long-tail hours add up and three totals stay in sync', () => {
    const demo = read('src/components/home/homeDemoData.ts');
    const coreStart = demo.indexOf('export const HOME_CORE_GAMES');
    const supStart = demo.indexOf('export const HOME_WALL_SUPPLEMENT');
    const wallStart = demo.indexOf('export const HOME_WALL_GAMES');
    assert.ok(coreStart > 0 && supStart > coreStart && wallStart > supStart, 'cover pool arrays are missing');
    const parseEntries = (text) => [...text.matchAll(/^\s*\{ appId: (\d+), nameZh: (?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'), nameEn: (?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'), hours: (\d+), achievements: (\d+), achievementsTotal: (\d+), from: '([^']*)', to: '([^']*)', artType: '([^']*)' \},?$/gm)].map((m) => ({
      appId: Number(m[1]), nameZh: m[2] ?? m[3], nameEn: m[4] ?? m[5], hours: Number(m[6]),
      achievements: Number(m[7]), achievementsTotal: Number(m[8]), from: m[9], to: m[10], artType: m[11],
    }));
    const core = parseEntries(demo.slice(coreStart, supStart));
    const sup = parseEntries(demo.slice(supStart, wallStart));
    assert.equal(core.length, 17, 'main 17 games drifted');
    assert.equal(sup.length, 111, 'supplement should hold 111 long-tail titles');
    const pool = [...core, ...sup];
    assert.ok(pool.length >= 100, `cover pool too small: ${pool.length}`);
    assert.equal(pool.length, 128, 'cover pool should match the 128-title copy');
    assert.equal(new Set(pool.map((g) => g.appId)).size, pool.length, 'duplicate appIds in cover pool');
    for (const g of pool) {
      assert.ok(g.nameZh.trim() && g.nameEn.trim(), `game ${g.appId} is missing a real name`);
      assert.ok(['capsule_616x353', 'header'].includes(g.artType), `game ${g.appId} has bad cover type`);
    }
    // The 17 main hours/order and Top5 are locked.
    const expectedCore = {
      292030: 174, 413150: 196, 367520: 71, 105600: 96, 646570: 128, 814380: 88, 501300: 6,
      632470: 62, 1091500: 133, 1145360: 58, 588650: 61, 1426210: 22, 1245620: 612,
      1086940: 241, 2358720: 388, 1030300: 34, 2622380: 22,
    };
    for (const g of core) assert.equal(g.hours, expectedCore[g.appId], `core game ${g.appId} hours changed`);
    const top5 = [...pool].sort((a, b) => b.hours - a.hours || a.appId - b.appId).slice(0, 5).map((g) => [g.appId, g.hours]);
    assert.deepEqual(top5, [[1245620, 612], [2358720, 388], [1086940, 241], [413150, 196], [292030, 174]], 'Top5 changed');
    // Long-tail shape: 37 unplayed (not counted), most played 1–30h, few 31–80h, none above 80.
    const zero = pool.filter((g) => g.hours === 0);
    assert.equal(zero.length, 37, 'unplayed count must stay 37');
    assert.ok(zero.every((g) => sup.some((s) => s.appId === g.appId)), 'unplayed games must come from the supplement');
    const playedSup = sup.filter((g) => g.hours > 0);
    assert.equal(playedSup.length, 74, 'played supplement count drifted');
    const shortTail = playedSup.filter((g) => g.hours >= 1 && g.hours <= 30).length;
    const midTail = playedSup.filter((g) => g.hours > 30 && g.hours <= 80).length;
    assert.ok(shortTail > playedSup.length / 2, 'most long-tail games should be 1–30h');
    assert.ok(midTail > 0 && midTail <= 15, 'only a few long-tail games should be 31–80h');
    assert.ok(Math.max(...sup.map((g) => g.hours)) <= 80, 'supplement hours must stay <= 80');
    // Total is derived, not hardcoded, and flows to card + globe + frame plaque.
    const totalHours = pool.reduce((sum, g) => sum + g.hours, 0);
    assert.ok(totalHours > 2486, 'total hours should grow after adding the long tail');
    assert.ok(demo.includes('export const HOME_DEMO_TOTAL_HOURS = HOME_WALL_GAMES.reduce((sum, game) => sum + game.hours, 0)'), 'total hours is no longer derived from the 128 pool');
    assert.ok(demo.includes('export const HOME_DEMO_NEVER_PLAYED = HOME_WALL_GAMES.filter((game) => game.hours === 0).length'), 'unplayed count is no longer derived');
    assert.ok(demo.includes('export const HOME_DEMO_LIBRARY_GAMES = HOME_WALL_GAMES.length'), 'library count is no longer derived');
    assert.ok(demo.includes('Math.round((game.hours / HOME_DEMO_TOTAL_HOURS) * 100)'), 'frame plaque percentage is not based on the same total');
    // Achievements are the sum of the 17 core games' existing achievements field,
    // never an isolated hardcoded number (312 is not the sum; the real sum is 634).
    assert.ok(
      demo.includes('export const HOME_DEMO_ACHIEVEMENTS = HOME_CORE_GAMES.reduce((sum, game) => sum + game.achievements, 0)'),
      'HOME_DEMO_ACHIEVEMENTS must be derived by summing the 17 core games',
    );
    const coreAchievements = core.reduce((sum, g) => sum + g.achievements, 0);
    assert.equal(coreAchievements, 634, `17 core achievements sum drifted: ${coreAchievements} (expected 634)`);
    assert.match(demo, /export const HOME_DEMO_TOP_GAMES: HomeDemoGame\[\] = \[\.\.\.HOME_WALL_GAMES\]/, 'profile Top5 is not derived from the 128 pool');
    assert.ok(
      demo.includes('export const HOME_DEMO_ACHIEVEMENTS_TOTAL = HOME_CORE_GAMES.reduce('),
      'HOME_DEMO_ACHIEVEMENTS_TOTAL must be derived from the core pool',
    );
    const coreAchievementsTotal = core.reduce((sum, g) => sum + g.achievementsTotal, 0);
    assert.equal(coreAchievementsTotal, 813, `17 core achievement totals drifted: ${coreAchievementsTotal}`);
    assert.ok(demo.includes('export const HOME_DEMO_DATE_RANGE = {'), 'HOME_DEMO_DATE_RANGE must be derived from pool dates');
    const dated = pool.filter((g) => g.from && g.to);
    const derivedStart = dated.map((g) => g.from).sort()[0];
    const derivedEnd = dated.map((g) => g.to).sort().at(-1);
    assert.equal(derivedStart, '2016.01', 'earliest pool date drifted');
    assert.equal(derivedEnd, '2026.06', 'latest pool date drifted');
    assert.ok(demo.includes('start: [...HOME_DEMO_DATED_GAMES].map((game) => game.from).sort()[0]'), 'span start is not derived from pool from dates');
    assert.ok(demo.includes('end: [...HOME_DEMO_DATED_GAMES].map((game) => game.to).sort().at(-1)'), 'span end is not derived from pool to dates');
    assert.ok(!demo.includes('HOME_DEMO_TIMELINE_YEARS'), 'old timeline constant should be removed');
    const homeView = read('src/components/HomeView.tsx');
    assert.ok(homeView.includes('totalHours={HOME_DEMO_TOTAL_HOURS}'), 'globe demo total is not the shared total');
    assert.ok(homeView.includes('formatNumber(HOME_DEMO_TOTAL_HOURS, tag)'), 'share-card headline total is not the derived total');
    assert.ok(homeView.includes('formatNumber(HOME_DEMO_LIBRARY_GAMES, tag)'), 'share-card game count is not the derived 128-title pool size');
    assert.ok(homeView.includes('formatNumber(HOME_DEMO_ACHIEVEMENTS, tag)'), 'share-card achievement number is not using the derived constant');
    assert.ok(!/\b312\b/.test(homeView), 'profile hardcodes the placeholder 312 achievement number');
    assert.ok(homeView.includes('HOME_DEMO_TOP_GAMES') && homeView.includes('HOME_DEMO_DATE_RANGE'), 'direction D does not wire derived Top games/date range');
    assert.ok(homeView.includes('homeDemoPercent(longest)'), '16% proof is not computed from 612/3,771');
    assert.ok(read('src/components/home/homeDemoShareCard.ts').includes('HOME_DEMO_ACHIEVEMENTS_TOTAL'), 'card completion denominator is not derived from the pool');
    assert.ok(homeView.includes('formatNumber(HOME_DEMO_NEVER_PLAYED, tag)'), 'NEVER PLAYED card lost its derived count');
    assert.ok(homeView.includes('HOME_WALL_GAMES'), 'portal is not reading the 128 cover pool');
    assert.ok(read('src/components/home/HomeGlobe.tsx').includes('{formatNum(totalHours)}'), 'globe panel no longer renders the shared total');
    // Demo data stays out of /player and the data layer.
    for (const playerFile of ['src/components/ProfileView.tsx', 'src/app/(en)/player/page.tsx', 'src/app/(zh)/zh/player/page.tsx', 'src/lib/page-data.ts']) {
      const text = read(playerFile);
      assert.ok(!/HOME_DEMO_|HOME_WALL_GAMES|HOME_CORE_GAMES|HOME_CITY_STATS|homeDemoData|ProfileShare/.test(text), `${playerFile} pulls M7 demo/profile data`);
    }
    // Portal-only guarantee: pool data must not enter archive pages/data path.
    for (const file of walk('src')) {
      const posix = file.split('/').join('/');
      if (!posix.startsWith('src/components/home/') && !posix.endsWith('HomeView.tsx')) {
        assert.ok(!read(file).includes('HOME_WALL_GAMES'), `${file} pulls the M7 cover pool outside the portal`);
      }
    }
  });
  check('M7 direction D first screen: real renderCard share card, derived proof numbers, no timeline, one CTA', () => {
    const home = read('src/components/HomeView.tsx');
    const share = read('src/components/home/ProfileShare.tsx');
    const cardHelper = read('src/components/home/homeDemoShareCard.ts');
    const aurora = read('src/app/aurora.css');
    const zhCopy = getTheme('cyber-neon', 'zh').copy;
    const enCopy = getTheme('cyber-neon', 'en').copy;
    // No cover wall / old C profile leftovers; no homepage timeline nodes.
    assert.equal((home.match(/gi-m7-tile/g) ?? []).length, 0, 'HomeView still renders .gi-m7-tile');
    assert.ok(!home.includes('CoverWall') && !home.includes('EmptySlotCard'), 'HomeView still references the retired wall');
    assert.ok(!home.includes('gi-m7-pf-card') && !home.includes('gi-m7-pf-identity'), 'old C profile cards/identity still in HomeView');
    assert.ok(!home.includes('gi-m7-pf-tl') && !home.includes('gi-m7-pf-timeline') && !home.includes('HOME_DEMO_TIMELINE_YEARS'), 'homepage timeline is still rendered');
    assert.ok(!aurora.includes('.gi-m7-pf-tl') && !aurora.includes('.gi-m7-pf-timeline'), 'old timeline CSS remains');
    // Share card is the real 1200×630 ProfileView card: same renderCard() function,
    // not a hand-built HTML replica; main stage is a figure/img only.
    assert.ok(cardHelper.includes("import { renderCard } from '@/lib/card'"), 'home share card does not import the real card renderer');
    assert.ok(cardHelper.includes("renderCard(buildHomeDemoCardData(locale), 'wide')"), 'home share card is not calling renderCard(..., wide)');
    assert.ok(cardHelper.includes('data:image/png;base64,'), 'home share card is not the rendered PNG buffer');
    assert.ok(!cardHelper.includes('createCanvas') && !cardHelper.includes('ProfileShare'), 'home share card looks like a hand-drawn fake card');
    assert.ok(read('src/app/api/card/[size]/route.ts').includes("renderCard(data, size as CardSize)"), 'profile card route no longer uses renderCard');
    assert.match(home, /<figure className="gi-m7-d-card">[\s\S]{0,500}<img[\s\S]{0,160}src=\{demoCardUri\}/, 'HomeView stage is not rendering the real card PNG');
    assert.match(home, /src=\{demoCardUri\}[\s\S]{0,220}width=\{1200\}[\s\S]{0,80}height=\{630\}/, 'home share card lost 1200×630 dimensions');
    assert.ok(home.includes('getHomeDemoShareCard(locale)') && home.includes('getHomeDemoProfileProof(locale)'), 'HomeView does not fetch the real card/proof derivation');
    assert.ok(!home.includes('m7DCardFake') && !home.includes('gi-m7-share-card-stats'), 'HomeView contains a second fake card');
    // Card data and homepage numbers use the same demo source.
    assert.ok(cardHelper.includes('HOME_DEMO_TOP_GAMES.slice(0, 3)'), 'card Top3 not from the shared Top games');
    assert.ok(cardHelper.includes('totalHours: HOME_DEMO_TOTAL_HOURS'), 'card hours not from HOME_DEMO_TOTAL_HOURS');
    assert.ok(cardHelper.includes('analysedGames: HOME_DEMO_LIBRARY_GAMES'), 'card game count not from the 128 pool');
    assert.ok(cardHelper.includes('unlocked: HOME_DEMO_ACHIEVEMENTS'), 'card achievement count not from HOME_DEMO_ACHIEVEMENTS');
    assert.ok(cardHelper.includes('total: HOME_DEMO_ACHIEVEMENTS_TOTAL'), 'card completion denominator not from the pool');
    assert.ok(cardHelper.includes('perfect: baseSig.trophies.perfect'), 'card perfect count not from profile derivation');
    // Card main title is now the signature game + derived hours (two lines), never flagship persona title.
    assert.ok(cardHelper.includes("const cardTitleId = 'HOME_DEMO_TOP_GAME';") && cardHelper.includes('const topGame = HOME_DEMO_TOP_GAMES[0];'), 'card title must derive from the homepage top game');
    assert.ok(cardHelper.includes('name: `${homeDemoGameName(topGame, locale)}\\n${hoursLabel}`'), 'card title must be top game name + derived hours on two lines');
    assert.ok(cardHelper.includes('formatNumber(topGame.hours, locale)'), 'card title hours must be formatted from the top game hours');
    assert.ok(cardHelper.includes('titleId: cardTitleId'), 'home card still uses flagship persona title id');
    assert.ok(!/星海战术家|STELLAR_TACTICIAN/.test(cardHelper + home), 'home share card still shows the flagship persona title');
    assert.ok(!/612|艾尔登法环|ELDEN RING/.test(cardHelper), 'card helper hardcodes the signature game/hours instead of deriving');
    assert.ok(cardHelper.includes('index === 0') && cardHelper.includes('/header.jpg'), 'card hero must keep the top game header art');
    assert.ok(cardHelper.includes('homeDemoCoverUrl(game)'), 'two small covers must remain the pool capsule covers');
    assert.ok(/cardCompletionLabel/.test(read('src/lib/card.ts')), 'card ring label wiring missing');
    assert.equal(zhCopy.cardCompletionLabel, '成就完成度');
    assert.equal(enCopy.cardCompletionLabel, 'Achievement completion');
    // Re-parse the 128 pool locally so this gate computes its own expected values.
    const demoText = read('src/components/home/homeDemoData.ts');
    const segText = demoText.slice(demoText.indexOf('export const HOME_CORE_GAMES'), demoText.indexOf('export const HOME_WALL_GAMES'));
    const parsedGames = [...segText.matchAll(/^\s*\{ appId: (\d+), nameZh: (?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'), nameEn: (?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'), hours: (\d+), achievements: (\d+), achievementsTotal: (\d+), from: '([^']*)', to: '([^']*)', artType: '([^']*)' \},?$/gm)].map((m) => ({
      appId: Number(m[1]), hours: Number(m[6]), achievements: Number(m[7]), achievementsTotal: Number(m[8]),
    }));
    const parsedCore = parsedGames.slice(0, 17);
    const parsedPool = parsedGames;
    const totalHours = parsedPool.reduce((sum, g) => sum + g.hours, 0);
    const coreAchievements = parsedCore.reduce((sum, g) => sum + g.achievements, 0);
    assert.equal(totalHours, 3771, 'pool total hours drifted');
    // Proof row 1: 612h signature game and 16% computed from 612/3,771.
    const topGame = [...parsedPool].sort((a, b) => b.hours - a.hours || a.appId - b.appId)[0];
    assert.equal(topGame.hours, 612);
    const computedPct = Math.round((topGame.hours / totalHours) * 100);
    assert.equal(computedPct, 16);

    // Card honor row: derived title/rank, nickname demoted to small brand line.
    const rankedPool = [...parsedPool].sort((a, b) => b.hours - a.hours || a.appId - b.appId);
    const expectedRank = rankedPool.findIndex((g) => g.appId === topGame.appId) + 1;
    assert.equal(expectedRank, 1, 'derived top-game rank drifted');
    assert.equal(parsedPool.length, 128, 'pool total drifted');
    assert.ok(cardHelper.includes('const rankedGames = [...HOME_WALL_GAMES].sort('), 'card rank must sort the full pool');
    assert.ok(cardHelper.includes('.findIndex((game) => game.appId === topGame.appId) + 1'), 'rank must be findIndex + 1, not a hardcoded 1');
    assert.ok(cardHelper.includes('total: formatNumber(HOME_DEMO_LIBRARY_GAMES, locale)'), 'honor total must come from pool length');
    assert.ok(cardHelper.includes('title: baseTheme.copy.cardHonorTitle'), 'honor title must come from i18n copy');
    assert.ok(cardHelper.includes('detail: honorDetail') && cardHelper.includes('nickname: theme.copy.m7ProfileName'), 'cardHonor payload missing');
    assert.ok(!cardHelper.includes('homeDemoPercent'), 'card honor detail should no longer repeat the 16% share');
    assert.ok(!/占你总时长|of your total|\bpct\b|16%/.test(cardHelper), 'card honor helper still carries the removed 16% half-sentence');
    assert.ok(!/['"](?:第 1|#1|128)['"]/.test(cardHelper), 'card helper hardcodes rank/total');
    assert.equal(zhCopy.cardHonorTitle, '时长榜首');
    assert.equal(enCopy.cardHonorTitle, 'MOST PLAYED');
    assert.equal(zhCopy.cardHonorDetail, '{total} 款里第 {rank}');
    assert.equal(enCopy.cardHonorDetail, '#{rank} of {total} games');
    assert.ok(!/16%|pct|占你总时长|of your total/.test(zhCopy.cardHonorDetail + enCopy.cardHonorDetail), 'honor detail copy still mentions the removed 16% share');
    const zhHonorDetail = fill(zhCopy.cardHonorDetail, {
      rank: formatNumber(expectedRank, 'zh'),
      total: formatNumber(parsedPool.length, 'zh'),
    });
    const enHonorDetail = fill(enCopy.cardHonorDetail, {
      rank: formatNumber(expectedRank, 'en'),
      total: formatNumber(parsedPool.length, 'en'),
    });
    assert.equal(zhHonorDetail, '128 款里第 1');
    assert.equal(enHonorDetail, '#1 of 128 games');
    const cardRenderText = read('src/lib/card.ts');
    assert.ok(cardRenderText.includes('export interface CardHonor'), 'CardHonor presentation type missing');
    assert.ok(cardRenderText.includes('const honorWide = Boolean(cardHonor && size === \'wide\');'), 'honor layout flag missing');
    assert.ok(cardRenderText.includes('`${copy.brand.toUpperCase()} · ${cardHonor.nickname}`'), 'nickname must be demoted into the small brand line');
    assert.ok(cardRenderText.includes('drawText(ctx, brandLine, textX, brandY'), 'brand line with nickname not drawn');
    assert.match(cardRenderText, /if \(honorWide && cardHonor\) \{[\s\S]{0,620}cardHonor\.title, honorTitleX, honorTitleBaseline[\s\S]{0,420}cardHonor\.detail, detailX, honorTitleBaseline[\s\S]{0,260}\} else \{[\s\S]{0,220}drawText\(ctx, player\.personaName/s, 'honor title/detail must replace the big persona-name row on one line');
    assert.ok(cardRenderText.includes('const detailX = Math.round(honorTitleX + honorTitleWidth + 14);'), 'honor detail must sit on the same row to the right of the title');
    assert.match(cardRenderText, /const lead = honorWide\s*\?\s*Math\.round\(titleSize \* 1\.24\)/, 'honor main-title line-height must derive from font size');
    assert.ok(cardRenderText.includes('? barY + Math.round(titleSize * 0.65)'), 'honor arc/trajectory spacing must derive from font size');
    assert.ok(cardRenderText.includes('titleFirst = 224;') && cardRenderText.includes('statsY = 402;'), 'honor left-column rhythm drifted');
    assert.ok(!cardRenderText.includes('titleLead = 52;'), 'old squeezed fixed title lead still in card layout');
    assert.ok(cardRenderText.includes('brandSize = 19;') && cardRenderText.includes('nameY = 168;'), 'nickname small text / fallback name layout drifted');
    assert.ok(!read('src/components/ProfileView.tsx').includes('cardHonor') && !read('src/lib/page-data.ts').includes('cardHonor'), 'homepage card honor leaked into /player data path');
    // Headline total is derived (3,771), never hardcoded.
    assert.ok(zhCopy.m7DTitle.includes('{hours}'), 'zh headline lost its derived hours placeholder');
    assert.ok(enCopy.m7DTitle.includes('{hours}'), 'en headline lost its derived hours placeholder');
    assert.equal(fill(zhCopy.m7DTitle, { hours: formatNumber(3771, 'zh') }), '3,771 小时，一张卡说完');
    assert.ok(home.includes("fill(copy.m7DTitle, { hours: formatNumber(HOME_DEMO_TOTAL_HOURS, tag) })"), 'headline does not insert derived total hours');
    assert.ok(home.includes('formatNumber(longest.hours, tag)'), 'proof 612h not derived from the pool top game');
    assert.ok(home.includes('homeDemoPercent(longest)'), 'proof 16% not computed via homeDemoPercent');
    assert.ok(!/\b612\b/.test(home) && !home.includes('16%'), 'HomeView hardcodes 612/16% instead of deriving');
    assert.ok(zhCopy.m7DProof1Desc.includes('{name}') && zhCopy.m7DProof1Desc.includes('{pct}'), 'proof 1 copy lacks derived placeholders');
    // Proof row 2: 634 achievements (core sum) and 2 perfect games (profile signature derivation).
    assert.equal(coreAchievements, 634);
    assert.equal(flagship.trophies.perfect.length, 2, 'flagship signature perfect count drifted');
    assert.ok(home.includes('formatNumber(HOME_DEMO_ACHIEVEMENTS, tag)'), 'proof 634 not from HOME_DEMO_ACHIEVEMENTS');
    assert.ok(home.includes('profileProof.perfectCount'), 'proof 2 perfect games not from profile proof');
    assert.ok(cardHelper.includes('perfectCount: signature.trophies.perfect.length'), 'perfect count not derived from signature');
    assert.ok(!/全站只有|3% 的玩家|3% of players/i.test(home + JSON.stringify(zhCopy) + JSON.stringify(enCopy)), 'unverifiable 3% claim came back');
    // Proof row 3: identity share comes from the existing profile arc derivation (39%, not invented 63%).
    assert.equal(flagship.arcs[0].id, 'SYSTEMS');
    assert.equal(Math.round(flagship.arcs[0].share * 100), 39);
    assert.ok(home.includes('profileProof.arcShare'), 'identity tag share not from profile derivation');
    assert.ok(cardHelper.includes('Math.round(topArc.share * 100)'), 'identity tag share not rounded from arc share');
    assert.ok(cardHelper.includes('theme.arcs[topArc.id]?.name'), 'identity tag arc name not from theme arc derivation');
    assert.ok(!home.includes('63%'), 'invented 63% is hardcoded in HomeView');
    // Bottom span dates derive from pool from/to min/max; as-of date is explicit.
    assert.ok(home.includes('HOME_DEMO_DATE_RANGE.start') && home.includes('HOME_DEMO_DATE_RANGE.end'), 'span dates not derived from pool date range');
    assert.ok(home.includes('formatDemoMonth('), 'span months not formatted from derived YYYY.MM values');
    assert.ok(!/\b2016\b|\b2026 年 6 月\b|\bJanuary 2016\b|\bJune 2026\b/.test(home), 'HomeView hardcodes span dates');
    assert.ok(zhCopy.m7DSpan.includes('{start}') && zhCopy.m7DSpan.includes('{end}') && zhCopy.m7DSpan.includes('数据截至'), 'zh span copy lost derived date/as-of wording');
    assert.ok(enCopy.m7DSpan.includes('{start}') && enCopy.m7DSpan.includes('data through'), 'en span copy lost derived date/as-of wording');
    assert.ok(zhCopy.m7DSpan.includes('{games}') && zhCopy.m7DSpan.includes('{achievements}') && zhCopy.m7DSpan.includes('{perfect}'), 'span copy lost derived counts');
    // Copy + labels + nav.
    assert.equal(zhCopy.m7DKicker, '你的游戏经历，值得一张卡');
    assert.equal(zhCopy.m7DCardCaption, '这是分享出去的那张卡 · 示例');
    assert.equal(zhCopy.m7ProfileDemoNote, '演示数据 · 上线后接真实数据');
    assert.ok(zhCopy.m7DTrust.includes('Steam 只读授权') && zhCopy.m7DTrust.includes('30 秒') && zhCopy.m7DTrust.includes('随时删除'));
    assert.ok(enCopy.m7DTrust.toLowerCase().includes('steam read-only'));
    assert.equal(zhCopy.homeNavHome, '首页');
    assert.equal(enCopy.homeNavHome, 'Home');
    for (const locale of LOCALES) {
      const { copy } = getTheme('cyber-neon', locale);
      for (const key of [
        'm7DKicker', 'm7DTitle', 'm7DSub', 'm7DCardAlt', 'm7DCardCaption',
        'm7DProof1Label', 'm7DProof1Desc', 'm7DProof2Label', 'm7DProof2Desc',
        'm7DProof3Label', 'm7DProof3Desc', 'm7DTrust', 'm7DSpan',
        'm7ProfileDemoNote', 'm7ProfileShareOpen', 'm7ProfileShareCopyLink', 'm7ProfileShareCopy',
        'm7ProfileShareCopied', 'm7ProfileShareCopyFailed', 'm7ProfileShareWechat', 'm7ProfileShareWeibo',
        'm7ProfileShareSoon', 'm7ProfileShareClose', 'm7ProfileShareDialogTitle', 'm7ProfileShareDialogNote',
        'm7ProfileSharePreviewLabel', 'm7ProfileShareCardDemo', 'm7ProfileShareTop3',
        'm7ProfileStatHours', 'm7ProfileStatGames', 'm7ProfileStatAchievements', 'm7ProfileName',
        'm7ProfileSignature', 'cardCompletionLabel', 'cardHonorTitle', 'cardHonorDetail',
      ]) {
        assert.ok(copy[key] && copy[key].trim().length > 0, `${locale} missing ${key} copy`);
      }
      assert.match(copy.m7ProfileDemoNote, /演示数据|Demo data/, `${locale} demo note lost its label`);
    }
    assert.ok(home.includes('gi-m7-pf-demo') && home.includes('copy.m7ProfileDemoNote'), 'permanent demo note is not inside the first-screen header');
    assert.ok(home.includes('copy.m7DCardCaption'), 'card caption sample label missing');
    // Accessibility + one CTA: stage is non-interactive figure, share/CTA keyboard reachable.
    assert.ok(!/<figure[^>]*tabIndex/.test(home) && !/gi-m7-d-card[\s\S]{0,120}role="button"/.test(home), 'display card must not be a fake button');
    assert.equal((home.match(/gi-m7-cta/g) ?? []).length, 1, 'direction D must keep exactly one CTA');
    assert.ok(!share.includes('gi-m7-cta'), 'share UI added a second CTA class');
    // Share row: 微信/微博 still disabled with soon label, copy site link still real.
    assert.equal(zhCopy.m7ProfileShareCopyLink, '复制网站链接');
    assert.equal(enCopy.m7ProfileShareCopyLink, 'Copy site link');
    assert.ok(share.includes('window.location.origin') && !share.includes('sharePath'), 'share copy must write the site origin');
    assert.equal((share.match(/aria-disabled="true"/g) ?? []).length >= 2, true, 'WeChat/Weibo channels must be aria-disabled');
    assert.ok(share.includes('navigator.clipboard.writeText') && share.includes("event.key === 'Escape'") && share.includes("event.key !== 'Tab'"), 'share modal interactions drifted');
    assert.ok(zhCopy.m7ProfileShareWechat.includes('微信') && zhCopy.m7ProfileShareWeibo === '微博');
    // Profile pages do not import the home card helper or demo data.
    for (const playerFile of ['src/components/ProfileView.tsx', 'src/components/PosterHero.tsx', 'src/app/(en)/player/page.tsx', 'src/app/(zh)/zh/player/page.tsx', 'src/lib/page-data.ts']) {
      const text = read(playerFile);
      assert.ok(!/homeDemoShareCard|homeDemoData|HOME_DEMO_|ProfileShare/.test(text), `${playerFile} pulls homepage demo/card helper`);
    }
  });

  check('M7 second screen has the moss globe, 12 city buttons, permanent demo note and still one CTA', () => {
    const home = read('src/components/HomeView.tsx');
    const globe = read('src/components/home/HomeGlobe.tsx');
    const aurora = read('src/app/aurora.css');
    const demo = read('src/components/home/homeDemoData.ts');
    const m7Rules = aurora.split('}').filter((chunk) => chunk.includes('.gi-m7')).join('}').toLowerCase();
    // Second screen = HomeGlobe; old GlobalHeat stays parked and unreferenced.
    assert.ok(home.includes('<HomeGlobe'), 'second screen lost the globe component');
    assert.ok(!home.includes('HeatHotspots') && !home.includes('HeatHud'), 'old GlobalHeat came back into HomeView');
    assert.ok(home.includes('HOME_CITY_STATS') && home.includes('filterQualifiedCities') && home.includes('HOME_CITY_MIN_PLAYERS'), 'globe data is not filtered city data');
    assert.equal(CITY_SEEDS.length, 12, 'city seeds must contain exactly 12 cities');
    // 12 city buttons: real <button>, aria-pressed, min 44px hit area, back-face hidden.
    assert.ok(globe.includes('type="button"') && globe.includes('gi-m7-globe-dot'), 'city dots are not real buttons');
    assert.ok(globe.includes('aria-pressed={isOn}'), 'city buttons lost aria-pressed');
    assert.match(aurora, /\.gi-m7-globe-dot \{[^}]*width: 44px[^}]*height: 44px/s, 'city dot hit area must be 44px');
    assert.ok(globe.includes('cities.map(') && globe.includes('data-city='), 'city dots are not rendered from the city list');
    assert.ok(globe.includes("classList.toggle('is-far', !spot.visible)"), 'back-face city dots are not dimmed');
    assert.match(aurora, /\.gi-m7-globe-dot\.is-far \{[^}]*opacity: 0\.25/s, 'back-face dots must be clearly dimmed (25%) in CSS');
    assert.ok(globe.includes('visible: z > 0'), 'back-face visibility criterion must be z > 0');
    assert.ok(globe.includes('activeCity') && globe.includes('gi-m7-heat-panel-cities'), 'panel is not city-based');
    // Panel Top 8 rows are real buttons with hover/active state and Enter selection;
    // city point labels exist and points raise z-index + show label on hover/focus;
    // front dots pulse, back dots are dimmed 25% and never pulse.
    assert.ok(globe.includes('gi-m7-heat-panel-city-row') && globe.includes("isActive ? ' is-active' : ''"), 'panel city rows are not real active-capable buttons');
    assert.ok(globe.includes('aria-pressed={isActive}') && globe.includes('setSelected(isActive ? null : city.id)'), 'panel city rows lost aria-pressed or click selection');
    assert.ok(globe.includes('topCities.map('), 'panel city list is not rendered from Top 8');
    assert.ok(globe.includes('gi-m7-globe-dot-label'), 'city hover/focus label element is missing');
    assert.match(aurora, /\.gi-m7-globe-dot:hover,\s*\.gi-m7-globe-dot:focus-visible,\s*\.gi-m7-globe-dot\.is-on \{[^}]*z-index: 30/s, 'hover/focus city point is not raised above neighbors');
    assert.match(aurora, /\.gi-m7-globe-dot:hover \.gi-m7-globe-dot-label[\s\S]{0,220}opacity: 1/, 'hover/focus label reveal is missing');
    assert.ok(aurora.includes('@keyframes gi-m7-city-pulse') && aurora.includes('.gi-m7-globe-dot:not(.is-far) .gi-m7-globe-dot-core'), 'front city pulse animation missing');
    assert.match(aurora, /\.gi-m7-globe-dot\.is-far \.gi-m7-globe-dot-core \{[^}]*animation: none/s, 'back-face city dots must not pulse');
    assert.ok(aurora.includes('.gi-m7-globe-dot.is-label-left .gi-m7-globe-dot-label'), 'label edge flip rule is missing');
    assert.ok(globe.includes("classList.toggle('is-label-left', spot.x > 66)"), 'label flip is not updated as the globe rotates');
    assert.match(aurora, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]{0,260}\.gi-m7-globe-dot-core \{\s*animation: none !important/, 'reduced motion does not stop the city pulse');
    // Permanent demo note + threshold note + panel demo tag; bilingual keys exist.
    assert.ok(home.includes('copy.m7GlobeNote'), 'permanent demo note copy is not wired');
    assert.ok(globe.includes('gi-m7-globe-note') && globe.includes('gi-m7-heat-panel-demo') && globe.includes('gi-m7-heat-panel-threshold') && globe.includes('gi-m7-heat-panel-note'), 'globe lost its demo/threshold labels');
    for (const locale of LOCALES) {
      const { copy } = getTheme('cyber-neon', locale);
      for (const key of [
        'm7GlobeNote', 'm7GlobeDemo', 'm7GlobePanelTitle', 'm7GlobePick', 'm7GlobeTopGames',
        'm7GlobeCityPlayers', 'm7GlobeTopCities', 'm7GlobePeopleUnit', 'm7GlobeThreshold', 'm7GlobeHint', 'm7GlobeSummary',
      ]) {
        assert.ok(copy[key] && copy[key].trim().length > 0, `${locale} missing ${key} copy`);
      }
      assert.match(copy.m7GlobeNote, /演示数据|Demo data/, `${locale} permanent globe note lost its demo label`);
      assert.match(copy.m7GlobeSummary, /\{cities\}/, `${locale} globe summary lost {cities}`);
    }
    const zhCopy = getTheme('cyber-neon', 'zh').copy;
    const enCopy = getTheme('cyber-neon', 'en').copy;
    assert.equal(zhCopy.m7GlobePick, '点地球上的城市，看占比与 Top 3 游戏');
    assert.equal(zhCopy.m7GlobeHint, '拖动旋转 · 点城市看演示数据');
    assert.equal(enCopy.m7GlobePick, 'Click a city on the globe for its share and top 3 games');
    assert.equal(enCopy.m7GlobeHint, 'Drag to spin · click a city for demo data');
    assert.ok(zhCopy.m7GlobeThreshold.includes('城市级样本门槛高于全站级，未达标的城市不展示'), 'zh threshold note drifted');
    assert.ok(zhCopy.m7GlobeSummary.includes('座城市'), 'zh summary is not city-based');
    // No Chinese “地区” wording survives anywhere in src (including CSS comments).
    for (const file of walk('src')) {
      if (!/\.(ts|tsx|js|css)$/.test(file)) continue;
      assert.ok(!read(file).includes('地区'), `${file} still contains 地区 wording`);
    }
    // Lazy mount, reduced motion, rAF pause, DPR cap, 2D fallback, moss shader.
    assert.ok(globe.includes('IntersectionObserver') && globe.includes('rootMargin'), 'globe lost its IntersectionObserver lazy mount');
    assert.ok(globe.includes('prefers-reduced-motion: reduce'), 'globe lost its reduced-motion path');
    assert.ok(globe.includes('visibilitychange') && globe.includes('inView'), 'globe does not pause rAF off-screen/hidden');
    assert.ok(globe.includes('Math.min(window.devicePixelRatio || 1, 2)'), 'globe DPR cap is gone');
    assert.ok(globe.includes("setMode('fallback')") && globe.includes('is-fallback'), 'globe lost its WebGL 2D fallback');
    assert.ok(globe.includes("getContext('webgl2'") && globe.includes("getContext('webgl'"), 'globe lost its WebGL context paths');
    assert.ok(globe.includes('/earth-night-equirect.webp'), 'globe lost its night-Earth WebGL texture');
    assert.ok(m7Rules.includes("/earth-night-americas.webp"), 'globe 2D fallback lost its static night-Earth disc');
    assert.ok(globe.includes('0.56, 0.78, 0.61') && globe.includes('0.71, 0.86, 0.75'), 'globe shader is no longer moss-green (D palette)');
    assert.ok(globe.includes('premultipliedAlpha: false'), 'globe must composite unpremultiplied (no dark square box)');
    assert.ok(!globe.toLowerCase().includes('#8fd3ff') && !globe.includes('0.20, 0.30, 0.40'), 'old ice-blue shader accent came back');
    // The second screen keeps exactly one CTA in the whole portal (the hero CTA).
    assert.equal((home.match(/gi-m7-cta/g) ?? []).length, 1, 'portal CTA count drifted from 1');
    assert.ok(!globe.includes('gi-m7-cta') && !globe.includes('<a '), 'globe/panel added a second link-style CTA');
    // M7 globe CSS: no ice-blue, moss tokens present.
    assert.ok(m7Rules.includes('rgba(143, 199, 155') && m7Rules.includes('#d9f2de'), 'globe CSS lost the moss palette');
    assert.ok(!m7Rules.includes('#8fd3ff') && !m7Rules.includes('143, 211, 255'), 'ice blue leaked into M7 styles');
    assert.ok(/\.gi-m7-s2 \{[^}]*overflow: clip/.test(aurora), 'second screen must clip the bleeding globe without horizontal scroll');
    // Demo data stays portal-only.
    for (const file of walk('src')) {
      const posix = file.split(path.sep).join('/');
      if (!posix.startsWith('src/components/home/') && !posix.endsWith('HomeView.tsx')) {
        assert.ok(!read(file).includes('HOME_DEMO_'), `${file} pulls M7 home demo data outside the portal`);
      }
    }
  });

  check('M7 city demo data: 12 real cities, shares sum 100, top 8 overview and threshold filter', () => {
    const expectedSeeds = [
      ['shanghai', 31.23, 121.47], ['beijing', 39.9, 116.4], ['chengdu', 30.57, 104.07],
      ['tokyo', 35.68, 139.69], ['seoul', 37.57, 126.98], ['singapore', 1.35, 103.82],
      ['los-angeles', 34.05, -118.24], ['new-york', 40.71, -74.01], ['london', 51.51, -0.13],
      ['paris', 48.86, 2.35], ['berlin', 52.52, 13.4], ['sao-paulo', -23.55, -46.63],
    ];
    assert.equal(CITY_SEEDS.length, 12, 'must define exactly 12 cities');
    expectedSeeds.forEach(([id, lat, lon], index) => {
      const seed = CITY_SEEDS[index];
      assert.equal(seed.id, id);
      assert.equal(seed.lat, lat);
      assert.equal(seed.lon, lon);
      assert.ok(seed.nameZh.trim() && seed.nameEn.trim(), `${id} missing name`);
    });
    const demo = read('src/components/home/homeDemoData.ts');
    assert.match(demo, /export const HOME_CITY_MIN_PLAYERS = 30/, 'HOME_CITY_MIN_PLAYERS placeholder missing');
    assert.ok(demo.includes('HOME_CITY_TOTAL_PLAYERS = HOME_WALL_GAMES.length * 12'), 'city player base is not derived from the 128 pool');
    assert.ok(demo.includes('deriveCityDemoStats('), 'city stats are not derived from the 128 pool');
    const seg = demo.slice(demo.indexOf('export const HOME_CORE_GAMES'), demo.indexOf('export const HOME_WALL_GAMES'));
    const games = [...seg.matchAll(/^\s*\{ appId: (\d+), nameZh: (?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'), nameEn: (?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'), hours: (\d+)/gm)].map((m) => ({
      appId: Number(m[1]), nameZh: m[2] ?? m[3], nameEn: m[4] ?? m[5], hours: Number(m[6]),
    }));
    assert.equal(games.length, 128, 'pool parser did not see 128 games');
    const totalPlayers = games.length * 12;
    const minPlayers = 30;
    const cities = deriveCityDemoStats(games, totalPlayers, minPlayers);
    assert.equal(cities.length, 12);
    const shareSum = cities.reduce((sum, city) => sum + city.share, 0);
    assert.equal(shareSum, 100, `city shares must sum to 100, got ${shareSum}`);
    const shareKinds = new Set(cities.map((city) => city.share));
    assert.ok(shareKinds.size >= 6, `city shares need spread (distinct values: ${shareKinds.size}, need >= 6)`);
    assert.ok(cities.every((city) => city.share > 0 && city.players > 0), 'city share/players must be positive');
    assert.ok(cities.every((city) => city.players >= minPlayers && city.qualified), 'all 12 demo cities should meet the 30-player threshold');
    // Deterministic: same pool + params -> identical stats (refresh/SSR/CSR consistent).
    assert.deepEqual(deriveCityDemoStats(games, totalPlayers, minPlayers), cities, 'city derivation is not deterministic');
    // Every city has its own Top 3 combination (pairwise distinct), no repeats inside
    // a city, shares descending and summing to 100, all from the pool top 8 by hours.
    const top8Pool = [...games].filter((g) => g.hours > 0).sort((a, b) => b.hours - a.hours || a.appId - b.appId).slice(0, 8);
    const top8Ids = new Set(top8Pool.map((g) => g.appId));
    const hoursById = new Map(games.map((g) => [g.appId, g.hours]));
    const combos = [];
    for (const city of cities) {
      assert.equal(city.games.length, 3, `${city.id} top games must be 3`);
      assert.equal(new Set(city.games.map((g) => g.appId)).size, 3, `${city.id} repeats a game inside Top 3`);
      assert.equal(city.games.reduce((sum, g) => sum + g.share, 0), 100, `${city.id} game shares must sum to 100`);
      let prevShare = Infinity;
      let prevHours = Infinity;
      for (const game of city.games) {
        assert.ok(top8Ids.has(game.appId), `${city.id} top game ${game.appId} is outside the pool top 8`);
        assert.ok(game.nameZh.trim() && game.nameEn.trim(), `${city.id} game missing name`);
        const h = hoursById.get(game.appId);
        assert.ok(h <= prevHours, `${city.id} games not sorted by pool hours`);
        assert.ok(game.share <= prevShare, `${city.id} game shares not descending (${city.games.map((g) => g.share).join(',')})`);
        prevHours = h;
        prevShare = game.share;
      }
      combos.push(city.games.map((g) => g.appId).sort((a, b) => a - b).join('-'));
    }
    assert.equal(new Set(combos).size, 12, `city Top 3 combos must be pairwise distinct (unique ${new Set(combos).size}/12)`);
    // Default overview Top 8 sorted by share; threshold filter hides under-threshold cities (never shows 0).
    const top8 = [...cities].sort((a, b) => b.share - a.share || a.id.localeCompare(b.id)).slice(0, 8);
    assert.equal(top8.length, 8);
    for (let i = 1; i < top8.length; i += 1) assert.ok(top8[i - 1].share >= top8[i].share, 'Top 8 not sorted by share');
    assert.ok(top8[0].players >= minPlayers);
    const synthetic = [
      { id: 'qualified', share: 10, players: 30, qualified: true },
      { id: 'under', share: 1, players: 29, qualified: false },
      { id: 'zero', share: 0, players: 0, qualified: false },
    ];
    const filtered = filterQualifiedCities(synthetic, minPlayers);
    assert.deepEqual(filtered.map((c) => c.id), ['qualified'], 'threshold filter must drop under-threshold and zero-player cities');
    assert.equal(filterQualifiedCities(cities, minPlayers).length, 12, 'all 12 current cities should pass threshold 30');
    assert.ok(read('src/components/HomeView.tsx').includes('filterQualifiedCities(HOME_CITY_STATS, HOME_CITY_MIN_PLAYERS)'), 'HomeView does not apply the city threshold filter');
    // Demo city data stays portal-only.
    for (const file of walk('src')) {
      const posix = file.split(path.sep).join('/');
      if (!posix.startsWith('src/components/home/') && !posix.endsWith('HomeView.tsx')) {
        const text = read(file);
        assert.ok(!text.includes('HOME_CITY_STATS') && !text.includes('cityDemoData'), `${file} pulls city demo data outside the portal`);
      }
    }
  });

  check('M7 time screen: monthly table derivation, granularities, unique section numbers, keyboard tooltip and no hardcoded numbers', () => {
    const home = read('src/components/HomeView.tsx');
    const timeComp = read('src/components/home/HomeTime.tsx');
    const timeDataSrc = read('src/components/home/timeDemoData.js');
    const demoText = read('src/components/home/homeDemoData.ts');
    const aurora = read('src/app/aurora.css');
    const zhCopy = getTheme('cyber-neon', 'zh').copy;
    const enCopy = getTheme('cyber-neon', 'en').copy;

    // Re-parse the 128-game pool locally so expectations are computed independently.
    const segText = demoText.slice(demoText.indexOf('export const HOME_CORE_GAMES'), demoText.indexOf('export const HOME_WALL_GAMES'));
    const pool = [...segText.matchAll(/^\s*\{ appId: (\d+), nameZh: (?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'), nameEn: (?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'), hours: (\d+), achievements: (\d+), achievementsTotal: (\d+), from: '([^']*)', to: '([^']*)', artType: '([^']*)' \},?$/gm)].map((m) => ({
      appId: Number(m[1]), nameZh: m[2] ?? m[3], nameEn: m[4] ?? m[5], hours: Number(m[6]),
      achievements: Number(m[7]), achievementsTotal: Number(m[8]), from: m[9], to: m[10], artType: m[11],
    }));
    assert.equal(pool.length, 128, 'pool parser did not see 128 games for the time screen');
    const derived = deriveHomeTimeData(pool);
    const dated = pool.filter((g) => g.from && g.to);
    assert.equal(dated.length, 91, 'dated games for the monthly table drifted');
    assert.equal(derived.datedGames, dated.length, 'datedGames is not derived from the pool');
    assert.equal(derived.months.length, 126, 'monthly table must be the continuous 126-month range');
    assert.equal(derived.range.start, '2016.01');
    assert.equal(derived.range.end, '2026.06');
    assert.equal(derived.range.months, derived.months.length);

    // Independent monthly-table recomputation: hours are prorated evenly across
    // every month in from..to (inclusive, at least one month); undated excluded.
    const monthIdx = (s) => {
      const [y, m] = s.split('.').map(Number);
      return y * 12 + (m - 1);
    };
    const keyOfIdx = (idx) => `${Math.floor(idx / 12)}.${String((idx % 12) + 1).padStart(2, '0')}`;
    const startIdx = Math.min(...dated.map((g) => monthIdx(g.from)));
    const endIdx = Math.max(...dated.map((g) => monthIdx(g.to)));
    const span = endIdx - startIdx + 1;
    assert.equal(span, 126);
    assert.equal(derived.range.start, keyOfIdx(startIdx));
    assert.equal(derived.range.end, keyOfIdx(endIdx));
    const indepMonths = Array.from({ length: span }, (_, k) => ({
      key: keyOfIdx(startIdx + k),
      hours: 0,
      games: new Map(),
    }));
    for (const game of dated) {
      const a = monthIdx(game.from);
      const b = monthIdx(game.to);
      const covered = Math.max(1, b - a + 1);
      for (let i = a; i <= b; i += 1) {
        const row = indepMonths[i - startIdx];
        row.hours += game.hours / covered;
        row.games.set(game.appId, (row.games.get(game.appId) ?? 0) + game.hours / covered);
      }
    }
    const indepTotal = indepMonths.reduce((sum, row) => sum + row.hours, 0);
    assert.ok(Math.abs(indepTotal - 3771) < 1e-6, 'monthly table must preserve all dated hours');
    assert.ok(Math.abs(derived.totalHours - indepTotal) < 1e-6, 'derived totalHours does not add up from the monthly table');
    for (let i = 0; i < derived.months.length; i += 1) {
      const actual = derived.months[i];
      const expected = indepMonths[i];
      assert.equal(actual.key, expected.key, 'monthly table key drifted');
      assert.ok(Math.abs(actual.hours - expected.hours) < 1e-6, `month ${expected.key} hours not prorated`);
      assert.equal(actual.gameCount, expected.games.size, `month ${expected.key} game count drifted`);
      const expectedTop = [...expected.games.entries()]
        .map(([appId, hours]) => ({ appId, hours }))
        .sort((x, y) => y.hours - x.hours || x.appId - y.appId)[0];
      assert.equal(actual.top?.appId, expectedTop?.appId, `month ${expected.key} top game drifted`);
      assert.ok(Math.abs((actual.top?.hours ?? 0) - (expectedTop?.hours ?? 0)) < 1e-6, `month ${expected.key} top hours drifted`);
    }

    // All four modes come from the same monthly table, never independently summed.
    const groupIndependent = (keyFn) => {
      const groups = new Map();
      for (const row of indepMonths) {
        const key = keyFn(row.key);
        if (!groups.has(key)) groups.set(key, { hours: 0, games: new Map() });
        const group = groups.get(key);
        group.hours += row.hours;
        for (const [appId, hours] of row.games) group.games.set(appId, (group.games.get(appId) ?? 0) + hours);
      }
      return groups;
    };
    const compareBuckets = (label, buckets, groups) => {
      assert.equal(buckets.length, groups.size, `${label} bucket count drifted`);
      for (const bucket of buckets) {
        const expected = groups.get(bucket.key);
        assert.ok(expected, `${label} bucket ${bucket.key} missing`);
        assert.ok(Math.abs(bucket.hours - expected.hours) < 1e-6, `${label} ${bucket.key} hours not from the monthly table`);
        assert.equal(bucket.gameCount, expected.games.size, `${label} ${bucket.key} game count drifted`);
        const expectedTop = [...expected.games.entries()]
          .map(([appId, hours]) => ({ appId, hours }))
          .sort((x, y) => y.hours - x.hours || x.appId - y.appId)[0];
        assert.equal(bucket.top?.appId, expectedTop?.appId, `${label} ${bucket.key} top game drifted`);
        assert.ok(Math.abs((bucket.top?.hours ?? 0) - (expectedTop?.hours ?? 0)) < 1e-6, `${label} ${bucket.key} top hours drifted`);
      }
    };
    assert.equal(derived.all.length, 1, 'all-time mode must have one aggregate bucket');
    assert.equal(derived.year.length, 11, 'year mode must have 11 bars');
    assert.equal(derived.quarter.length, 42, 'quarter mode must have 42 bars');
    assert.equal(derived.month.length, 126, 'month mode must have 126 bars');
    assert.equal(derived.month, derived.months, 'month mode must reuse the monthly table');
    compareBuckets('year', derived.year, groupIndependent((key) => key.slice(0, 4)));
    compareBuckets(
      'quarter',
      derived.quarter,
      groupIndependent((key) => `${key.slice(0, 4)}.Q${Math.floor((Number(key.slice(5, 7)) - 1) / 3) + 1}`),
    );
    compareBuckets('all', derived.all, groupIndependent(() => 'all'));
    for (const [label, buckets] of [['year', derived.year], ['quarter', derived.quarter], ['month', derived.month], ['all', derived.all]]) {
      const sum = buckets.reduce((total, bucket) => total + bucket.hours, 0);
      assert.ok(Math.abs(sum - indepTotal) < 1e-6, `${label} buckets do not add up to the monthly table total`);
    }

    // Synthetic proration check: 100h over 4 months = 25h/month; single-month
    // game counts entirely in that month; undated 999h game is ignored.
    const synthetic = deriveHomeTimeData([
      { appId: 1, nameZh: '甲', nameEn: 'A', hours: 100, from: '2020.01', to: '2020.04' },
      { appId: 2, nameZh: '乙', nameEn: 'B', hours: 60, from: '2020.01', to: '2020.01' },
      { appId: 3, nameZh: '丙', nameEn: 'C', hours: 999, from: '', to: '' },
    ]);
    assert.equal(synthetic.datedGames, 2);
    assert.equal(synthetic.range.months, 4);
    assert.equal(synthetic.month.length, 4);
    assert.equal(synthetic.quarter.length, 2);
    assert.equal(synthetic.year.length, 1);
    assert.equal(synthetic.all.length, 1);
    assert.ok(Math.abs(synthetic.months[0].hours - 85) < 1e-9);
    assert.ok(Math.abs(synthetic.months[1].hours - 25) < 1e-9);
    assert.equal(synthetic.months[0].gameCount, 2);
    assert.equal(synthetic.months[0].top?.appId, 2);
    assert.equal(synthetic.months[1].top?.appId, 1);
    assert.equal(synthetic.year[0].top?.appId, 1);
    assert.ok(Math.abs(synthetic.all[0].hours - 160) < 1e-9);
    assert.equal(synthetic.stats.peakMonth.key, '2020.01');
    assert.ok(Math.abs(synthetic.stats.peakMonth.hours - 85) < 1e-9);
    assert.equal(synthetic.stats.peakMonth.top?.appId, 2);

    // Story numbers: peak year, peak month and longest active-month streak are all derived.
    const peakYear = [...derived.year].sort((a, b) => b.hours - a.hours || a.year - b.year)[0];
    assert.equal(derived.stats.peakYear.year, peakYear.year);
    assert.equal(derived.stats.peakYear.year, 2022);
    assert.ok(Math.abs(derived.stats.peakYear.hours - 789.8833333333334) < 1e-6);
    assert.equal(derived.stats.peakYear.top?.nameZh, '艾尔登法环');
    assert.equal(Math.round(derived.stats.peakYear.top?.hours ?? 0), 561);
    const peakMonthIndep = [...indepMonths].sort((a, b) => b.hours - a.hours || a.key.localeCompare(b.key))[0];
    assert.equal(derived.stats.peakMonth.key, peakMonthIndep.key, 'peak month must be the max-hour row in the monthly table');
    assert.equal(derived.stats.peakMonth.key, '2022.07');
    assert.ok(Math.abs(derived.stats.peakMonth.hours - peakMonthIndep.hours) < 1e-6, 'peak month hours must come from the monthly table');
    assert.equal(Math.round(derived.stats.peakMonth.hours), 125);
    assert.equal(derived.stats.peakMonth.top?.nameZh, '艾尔登法环');
    assert.equal(derived.stats.peakMonth.gameCount, peakMonthIndep.games.size);
    const peakMonthTopIndep = [...peakMonthIndep.games.entries()]
      .map(([appId, hours]) => ({ appId, hours }))
      .sort((a, b) => b.hours - a.hours || a.appId - b.appId)[0];
    assert.equal(derived.stats.peakMonth.top?.appId, peakMonthTopIndep.appId, 'peak month top game must come from that month');
    assert.ok(Math.abs(derived.stats.peakMonth.top.hours - peakMonthTopIndep.hours) < 1e-6);
    let curStreak = 0;
    let curStart = '';
    let bestStreak = { months: 0, start: '', end: '' };
    for (const row of indepMonths) {
      if (row.hours > 0) {
        if (curStreak === 0) curStart = row.key;
        curStreak += 1;
        if (curStreak > bestStreak.months) bestStreak = { months: curStreak, start: curStart, end: row.key };
      } else {
        curStreak = 0;
        curStart = '';
      }
    }
    assert.deepEqual(derived.stats.longestStreak, bestStreak, 'longest streak must come from scanning every month');
    assert.equal(derived.stats.longestStreak.months, 98);
    assert.equal(derived.stats.longestStreak.start, '2016.03');
    assert.equal(derived.stats.longestStreak.end, '2024.04');
    assert.equal(Object.hasOwn(derived.stats, 'yoy'), false, 'negative YoY must not be derived for the home story row');
    assert.ok(!/yoy|YearYoy|TimeYoy/i.test(timeDataSrc + timeComp + home), 'YoY derivation/copy must be fully removed');

    // Data wiring, shared formatting and permanent demo note.
    assert.ok(timeDataSrc.includes('export function deriveHomeTimeData(games)'));
    assert.ok(demoText.includes("import { deriveHomeTimeData } from './timeDemoData'"));
    assert.ok(demoText.includes('export const HOME_DEMO_TIME = deriveHomeTimeData(HOME_WALL_GAMES)'));
    assert.ok(home.includes('HOME_DEMO_TIME') && home.includes('<HomeTime'));
    assert.ok(home.includes('fill(copy.m7TimeSub, {') && home.includes('startYear: time.range.start') && home.includes('endYear: time.range.end'));
    assert.ok(home.includes('fill(copy.m7TimeFoot, {') && home.includes('dated: formatNumber(time.datedGames, tag)'));
    assert.ok(home.includes('months: formatNumber(time.range.months, tag)'));
    assert.ok(home.includes('time.stats.peakYear') && home.includes('time.stats.peakMonth') && home.includes('time.stats.longestStreak'));
    assert.ok(home.includes('formatDemoMonth(timePeakMonth.key, locale)') && home.includes('homeDemoGameName(timePeakMonth.top, locale)'));
    assert.ok(home.includes('Math.round(timePeakMonth.hours)') && home.includes('timePeakMonth.gameCount'));
    assert.ok(timeComp.includes("from '@/domain/format'") && timeComp.includes('formatDemoMonth') && timeComp.includes('formatNumber') && timeComp.includes('fill('));
    assert.equal(formatDemoMonth('2016.01', 'zh'), '2016 年 1 月');
    assert.equal(formatDemoMonth('2016.01', 'en'), 'January 2016');
    const timeSection = home.slice(home.indexOf('<section className="gi-m7-time"'), home.indexOf('<section className="gi-m7-s2"'));
    assert.ok(timeSection.includes('copy.m7ProfileDemoNote'), 'time screen must reuse the permanent demo-data note wording');
    assert.ok(timeSection.includes('copy.m7TimeEyebrow') && timeSection.includes('copy.m7TimeTitle'));
    assert.ok(timeSection.includes('copy.m7TimeStoryPeakLabel') && timeSection.includes('copy.m7TimeStoryStreakLabel') && timeSection.includes('copy.m7TimeStoryMonthLabel'));
    assert.ok(timeSection.includes('timeSubText'));
    assert.ok(timeSection.includes('<p className="gi-m7-time-foot">{timeFootText}</p>'), 'spread method must be a small footnote inside the chart card');
    const timePanelStart = timeSection.indexOf('<div className="gi-m7-time-panel">');
    const timePanelEnd = timeSection.indexOf('<div className="gi-m7-time-stories">');
    assert.ok(timePanelStart >= 0 && timePanelStart < timeSection.indexOf('<HomeTime') && timeSection.indexOf('<HomeTime') < timeSection.indexOf('gi-m7-time-foot') && timeSection.indexOf('gi-m7-time-foot') < timePanelEnd, 'footnote must sit inside the chart panel below the chart');

    // Section numbers are unique and sequential for both locales (no duplicate 03).
    for (const [locale, copy] of [['zh', zhCopy], ['en', enCopy]]) {
      const numbered = Object.entries(copy)
        .filter(([, value]) => typeof value === 'string' && /^\d{2}\s*\//.test(value))
        .map(([, value]) => value);
      assert.equal(numbered.length, 3, `${locale} must have exactly three numbered section labels`);
      const prefixes = numbered.map((value) => value.slice(0, 2)).sort();
      assert.deepEqual(prefixes, ['02', '03', '04'], `${locale} section numbers must be 02/03/04 with no duplicate`);
      assert.equal(new Set(prefixes).size, 3, `${locale} has duplicate section numbers`);
    }
    assert.equal(zhCopy.m7TimeEyebrow, '02 / 时间');
    assert.equal(enCopy.m7TimeEyebrow, '02 / TIME');
    assert.equal(zhCopy.m7S2Eyebrow, '03 / 数据');
    assert.equal(enCopy.m7S2Eyebrow, '03 / DATA');
    assert.equal(zhCopy.m7S3Eyebrow, '04 / 能做什么');
    assert.equal(enCopy.m7S3Eyebrow, '04 / WHAT IT DOES');

    // Bilingual copy: exact title, derived subtitle placeholders, tooltip/story templates.
    assert.equal(zhCopy.m7TimeTitle, '11 年，一条线');
    assert.equal(enCopy.m7TimeTitle, 'Eleven years, one line');
    for (const locale of LOCALES) {
      const { copy } = getTheme('cyber-neon', locale);
      for (const key of [
        'm7TimeEyebrow', 'm7TimeTitle', 'm7TimeSub', 'm7TimeFoot', 'm7TimeAll', 'm7TimeYear', 'm7TimeQuarter', 'm7TimeMonth',
        'm7TimeGranularityAria', 'm7TimePeakAll', 'm7TimePeakYear', 'm7TimePeakQuarter', 'm7TimePeakMonth',
        'm7TimeTooltip', 'm7TimeTooltipEmpty', 'm7TimeYearLabel', 'm7TimeQuarterLabel', 'm7TimeAllRange',
        'm7TimeHoverHint', 'm7TimeScrollHint', 'm7TimeStoryPeakLabel', 'm7TimeStoryPeakValue',
        'm7TimeStoryPeakNote', 'm7TimeStoryStreakLabel', 'm7TimeStreakValue',
        'm7TimeStoryMonthLabel', 'm7TimeStoryMonthValue', 'm7TimeStoryMonthNote',
      ]) {
        assert.ok(typeof copy[key] === 'string' && copy[key].trim().length > 0, `${locale} missing ${key} copy`);
      }
      for (const key of ['m7TimeYoyMore', 'm7TimeYoyLess', 'm7TimeYoySame', 'm7TimeYoyNote', 'm7TimeStoryYoyLabel']) {
        assert.equal(Object.hasOwn(copy, key), false, `${locale} still carries YoY key ${key}`);
      }
      const timeCopyText = Object.entries(copy)
        .filter(([key]) => key.startsWith('m7Time'))
        .map(([, value]) => String(value))
        .join('\n');
      assert.ok(
        !/同比|比\s*\{prev\}|少\s*\{diff\}|多\s*\{diff\}|Year over year|fewer hours|more hours than|\{diff\}/i.test(timeCopyText),
        `${locale} time copy still contains negative YoY wording`,
      );
      for (const key of ['startYear', 'endYear']) {
        assert.ok(copy.m7TimeSub.includes(`{${key}}`), `${locale} time subtitle missing {${key}}`);
      }
      for (const key of ['dated', 'hours', 'months', 'start', 'end']) {
        assert.ok(copy.m7TimeFoot.includes(`{${key}}`), `${locale} time footnote missing {${key}}`);
      }
      for (const key of ['label', 'hours', 'games', 'top', 'topHours']) {
        assert.ok(copy.m7TimeTooltip.includes(`{${key}}`), `${locale} tooltip missing {${key}}`);
      }
      for (const key of ['month', 'hours']) {
        assert.ok(copy.m7TimeStoryMonthValue.includes(`{${key}}`), `${locale} peak-month story main line missing {${key}}`);
      }
      assert.ok(!copy.m7TimeStoryMonthValue.includes('{top}'), `${locale} peak-month story main line must not include the game name`);
      for (const key of ['top', 'games']) {
        assert.ok(copy.m7TimeStoryMonthNote.includes(`{${key}}`), `${locale} peak-month story note missing {${key}}`);
      }
      assert.ok(copy.m7TimeScrollHint.includes('{count}'), `${locale} scroll hint missing {count}`);
    }
    assert.equal(zhCopy.m7TimePeakYear, '最投入的一年');
    assert.equal(zhCopy.m7TimeStoryPeakLabel, '最投入的一年');
    assert.equal(zhCopy.m7TimeStoryMonthLabel, '最投入的一个月');
    assert.equal(enCopy.m7TimeStoryMonthLabel, 'Most-played month');
    assert.equal(zhCopy.m7TimeStoryMonthValue, '{month} · {hours} 小时');
    assert.equal(enCopy.m7TimeStoryMonthValue, '{month} · {hours} h');
    assert.equal(zhCopy.m7TimeStoryMonthNote, '{top} · 当月 {games} 款游戏');
    assert.equal(enCopy.m7TimeStoryMonthNote, '{top} · {games} titles that month');
    assert.equal(zhCopy.m7TimeTooltip, '{label} · {hours} 小时 · {games} 款游戏 · 最投入：{top} {topHours}h');
    assert.equal(enCopy.m7TimeTooltip, '{label} · {hours} h · {games} titles · Most played: {top} {topHours}h');
    assert.equal(zhCopy.m7TimeStreakValue, '连续 {months} 个月没断过');
    assert.ok(zhCopy.m7TimeSub.includes('从 {startYear} 到 {endYear}') && enCopy.m7TimeSub.includes('From {startYear} to {endYear}'));
    assert.ok(!zhCopy.m7TimeSub.includes('摊进') && !zhCopy.m7TimeSub.includes('每根柱') && !/dated games|bar is the total/i.test(enCopy.m7TimeSub), 'main subtitle must be human copy, not the spread implementation');
    assert.ok(zhCopy.m7TimeFoot.includes('均摊进') && zhCopy.m7TimeFoot.includes('无日期的不入图') && enCopy.m7TimeFoot.includes('spread evenly') && enCopy.m7TimeFoot.includes('undated games are left out'));
    const sampleTooltip = fill(zhCopy.m7TimeTooltip, {
      label: '2019 年',
      hours: formatNumber(290, 'zh'),
      games: formatNumber(13, 'zh'),
      top: '只狼',
      topHours: formatNumber(88, 'zh'),
    });
    assert.equal(sampleTooltip, '2019 年 · 290 小时 · 13 款游戏 · 最投入：只狼 88h');
    const samplePeakMonthMain = fill(zhCopy.m7TimeStoryMonthValue, {
      month: formatDemoMonth(derived.stats.peakMonth.key, 'zh'),
      hours: formatNumber(Math.round(derived.stats.peakMonth.hours), 'zh'),
    });
    assert.equal(samplePeakMonthMain, '2022 年 7 月 · 125 小时', 'peak-month main line must hold only the derived month and hours');
    const samplePeakMonthSub = fill(zhCopy.m7TimeStoryMonthNote, {
      top: derived.stats.peakMonth.top?.nameZh ?? '',
      games: formatNumber(Math.round(derived.stats.peakMonth.gameCount), 'zh'),
    });
    assert.equal(samplePeakMonthSub, '艾尔登法环 · 当月 5 款游戏', 'peak-month secondary line must hold the derived game and title count');
    assert.match(
      aurora,
      /\.gi-m7-time-story-value \{[^}]*white-space: nowrap;/s,
      'story main lines must not wrap',
    );
    assert.ok(home.includes('formatDemoMonth(timePeakMonth.key, locale)') && home.includes('homeDemoGameName(timePeakMonth.top, locale)'));
    assert.ok(home.includes('Math.round(timePeakMonth.gameCount)') || home.includes('timePeakMonth.gameCount'));

    // No hardcoded years / month or bar counts / story numbers in the time code.
    for (const banned of ['2016', '2026', '2019', '2025', '126', '42', '98', '138', '790', '3771', '612']) {
      assert.ok(!timeDataSrc.includes(banned), `timeDemoData.js hardcodes derived value ${banned}`);
      assert.ok(!timeComp.includes(banned), `HomeTime.tsx hardcodes derived value ${banned}`);
    }
    for (const banned of ['2016', '2026', '2019', '2025', '126', '42', '98', '138', '790', '3771', '612']) {
      assert.ok(!home.includes(banned), `HomeView hardcodes time value ${banned}`);
    }
    assert.ok(!/\b(2016|2026|2019|2025)\b/.test(timeDataSrc + timeComp), 'time components hardcode a year');

    // Keyboard/hover/touch tooltip and internal-scroll guards.
    assert.ok(timeComp.includes("if (event.pointerType === 'mouse') setActive(index)"));
    assert.ok(timeComp.includes('onPointerLeave=') && timeComp.includes('onFocus=') && timeComp.includes('onBlur='));
    assert.ok(timeComp.includes("event.key === 'Escape'") && timeComp.includes('setActive(null)'));
    assert.ok(timeComp.includes('role="tooltip"') && timeComp.includes('aria-label={tooltipFor(bucket)}'));
    assert.ok((timeComp.match(/<button/g) ?? []).length >= 2 && timeComp.includes('aria-pressed={mode === item}'));
    assert.ok(aurora.includes('.gi-m7-time-bar:focus-visible') && aurora.includes('.gi-m7-time-tip'));
    assert.match(aurora, /\.gi-m7-time-scroll \{[^}]*overflow-x: auto;[^}]*overflow-y: hidden/s);
    assert.ok(timeComp.includes('scrollWidth > element.clientWidth + 1') && timeComp.includes('ResizeObserver'));
    assert.ok(timeComp.includes('gi-m7-time-scrollhint') && timeComp.includes('minWidth:'));
    assert.match(aurora, /\.gi-m7-time-canvas \{\s*width: 100%;\s*\}/s);

    // 390 year labels alternate (2016/2018/…/2026) instead of colliding; other modes unchanged.
    assert.ok(timeComp.includes("mode === 'year' && index % 2 === 1 ? 'is-axis-muted'"), 'year axis must mark alternate labels for mobile');
    assert.match(
      aurora,
      /@media \(max-width: 760px\) \{[\s\S]*?\.gi-m7-time-axis--year span\.is-axis-muted \{\s*visibility: hidden;\s*\}/s,
      '390 year axis must hide alternate labels without removing their column spacing',
    );

    // ≥1800: time + globe share the 1800 content grid, chart grows with the viewport, stories fill it.
    assert.match(
      aurora,
      /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-time \{\s*padding-left: max\(100px, calc\(\(100% - 1800px\) \/ 2\)\);\s*padding-right: max\(100px, calc\(\(100% - 1800px\) \/ 2\)\);\s*\}/s,
      '2K time screen must use the same 1800 centered content grid as the globe screen',
    );
    assert.match(
      aurora,
      /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-s2-top \{\s*padding-left: max\(100px, calc\(\(100% - 1800px\) \/ 2\)\);\s*\}/s,
      '2K globe top row must align to the same left content edge as the time screen',
    );
    assert.match(
      aurora,
      /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-cards,\s*\.gi-m7-gate \{\s*margin-left: max\(100px, calc\(\(100% - 1800px\) \/ 2\)\);\s*margin-right: max\(100px, calc\(\(100% - 1800px\) \/ 2\)\);\s*\}/s,
      '2K globe cards/gate must align to the same 1800 content box as the time screen',
    );
    assert.match(
      aurora,
      /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-time-plot \{\s*height: clamp\(380px, 30vh, 460px\);\s*padding-top: 54px;\s*\}/s,
      '2K time chart height must grow with the viewport so bars carry visual weight',
    );
    assert.match(
      aurora,
      /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-time-stories \{\s*gap: 18px;\s*margin-top: 20px;\s*\}/s,
      '2K story cards must keep the full 1800 content width',
    );

    // Time demo data stays portal-only and never enters /player or the data layer.
    for (const file of ['src/components/ProfileView.tsx', 'src/components/PosterHero.tsx', 'src/app/(en)/player/page.tsx', 'src/app/(zh)/zh/player/page.tsx', 'src/lib/page-data.ts']) {
      assert.ok(!/HOME_DEMO_TIME|HomeTime|timeDemoData|deriveHomeTimeData/.test(read(file)), `${file} pulls the time-screen demo data`);
    }
    for (const file of walk('src')) {
      const posix = file.split(path.sep).join('/');
      if (!posix.startsWith('src/components/home/') && !posix.endsWith('HomeView.tsx')) {
        assert.ok(!/HOME_DEMO_TIME|timeDemoData|HomeTime/.test(read(file)), `${file} imports the time screen outside the portal`);
      }
    }
  });

  check('M7 capabilities list: timeline moved to shipped, in-progress excludes shipped features, month story line split', () => {
    const home = read('src/components/HomeView.tsx');
    const zhCopy = getTheme('cyber-neon', 'zh').copy;
    const enCopy = getTheme('cyber-neon', 'en').copy;
    const onKeys = ['m7RowOnA', 'm7RowOnB', 'm7RowOnC', 'm7RowOnD', 'm7RowOnE', 'm7RowOnF', 'm7RowOnG'];
    const doingKeys = ['m7RowDoingA', 'm7RowDoingB', 'm7RowDoingC', 'm7RowDoingD', 'm7RowDoingE', 'm7RowDoingF'];
    const joinCopy = (copy, keys) => keys.map((key) => copy[key]).join('');
    for (const locale of LOCALES) {
      const { copy } = getTheme('cyber-neon', locale);
      for (const key of [...onKeys, ...doingKeys]) {
        assert.ok(typeof copy[key] === 'string' && copy[key].length > 0, `${locale} missing ${key}`);
      }
    }
    const zhOn = joinCopy(zhCopy, onKeys);
    const enOn = joinCopy(enCopy, onKeys);
    const zhDoing = joinCopy(zhCopy, doingKeys);
    const enDoing = joinCopy(enCopy, doingKeys);

    // Shipped row: timeline is now listed with its real shipped capability.
    assert.equal(
      zhOn,
      '生成档案页 · 分享一条链接给人看 · 导出长图发到社交平台 · 11 年时间轴（年 / 季 / 月可切，悬停看当月时长与最投入的游戏）',
      'zh shipped row must include the shipped timeline capability without a stray space after 生成',
    );
    assert.ok(
      enOn.includes('11-year timeline (year / quarter / month switch; hover for period hours and the most-played game)'),
      'en shipped row must include the shipped timeline capability',
    );
    assert.ok(enOn.startsWith('Create your archive page') && enOn.includes('export a long image for social platforms'), 'en shipped row lost the archive/share/export items');

    // In-progress row: only unbuilt work; no shipped timeline, archive/share/export,
    // game planet/globe, or bare global heat item remains.
    assert.equal(zhDoing, '同一时期在玩几款的并行视图 · 个人游戏星图 · 全球热度接入真实数据');
    assert.equal(enDoing, 'A parallel view of how many games overlapped · personal game star map · real data for the global heat globe');
    for (const shipped of ['11 年时间轴', '时间轴', '游戏星球', '档案页', '分享一条链接', '导出长图', '长图', '发到社交平台', '生成 ']) {
      assert.ok(!zhDoing.includes(shipped), `zh in-progress row still lists shipped item: ${shipped}`);
    }
    assert.ok(!/全球热度(?!接入真实数据)/.test(zhDoing), 'zh in-progress row must not list the shipped global heat screen as a whole');
    assert.ok(zhDoing.includes('同一时期在玩几款') && zhDoing.includes('并行视图'), 'zh in-progress row must keep the unbuilt parallel view');
    assert.ok(zhDoing.includes('接入真实数据'), 'zh in-progress row must qualify the remaining global-heat work as real-data hookup');
    for (const shipped of ['11-year timeline', 'year / quarter / month', 'archive page', 'single link', 'long image', 'social platforms', 'game planet', 'game globe']) {
      assert.ok(!enDoing.toLowerCase().includes(shipped.toLowerCase()), `en in-progress row still lists shipped item: ${shipped}`);
    }
    assert.ok(
      !enDoing.replace('real data for the global heat globe', '').toLowerCase().includes('global heat'),
      'en in-progress row must only mention global heat as the remaining real-data hookup',
    );
    assert.ok(enDoing.includes('parallel view') && enDoing.includes('overlapped'), 'en in-progress row must keep the unbuilt parallel view');
    assert.ok(enDoing.includes('real data for the global heat globe'), 'en in-progress row must keep the remaining real-data hookup');
    const rowsMarkup = home.slice(home.indexOf('<div className="gi-m7-rowitem is-on">'), home.indexOf('<div className="gi-m7-vision">'));
    assert.ok(rowsMarkup.includes('copy.m7RowOnF') && rowsMarkup.includes('copy.m7RowOnG'), 'shipped row must render the new timeline copy slots');
    assert.ok(rowsMarkup.includes('copy.m7RowDoingF'), 'in-progress row must still render its copy');
  });

  check('M7 homepage copy cleanup and touch bar tooltip', () => {
    const home = read('src/components/HomeView.tsx');
    const timeComp = read('src/components/home/HomeTime.tsx');
    const aurora = read('src/app/aurora.css');
    const zhCopy = getTheme('cyber-neon', 'zh').copy;
    const enCopy = getTheme('cyber-neon', 'en').copy;

    // 04 shipped row: no stray space between 生成 and 档案页.
    assert.equal(zhCopy.m7RowOnA, '生成', 'zh shipped row still has a trailing space after 生成');
    const onKeys = ['m7RowOnA', 'm7RowOnB', 'm7RowOnC', 'm7RowOnD', 'm7RowOnE', 'm7RowOnF', 'm7RowOnG'];
    const doingKeys = ['m7RowDoingA', 'm7RowDoingB', 'm7RowDoingC', 'm7RowDoingD', 'm7RowDoingE', 'm7RowDoingF'];
    const joinCopy = (copy, keys) => keys.map((key) => copy[key]).join('');
    const zhOn = joinCopy(zhCopy, onKeys);
    const enOn = joinCopy(enCopy, onKeys);
    const enDoing = joinCopy(enCopy, doingKeys);
    assert.ok(zhOn.startsWith('生成档案页 · '), 'zh shipped row lost its clean 生成档案页 opening');
    assert.ok(!/生成\s+档案页/.test(zhOn), 'zh shipped row still has a gap between 生成 and 档案页');
    assert.ok(!/ {2,}/.test(enOn) && enOn.startsWith('Create your archive page · '), 'en shipped row fragments produce bad spacing');
    assert.ok(!/ {2,}/.test(enDoing) && enDoing.startsWith('A parallel view of how many games overlapped · '), 'en in-progress fragments produce bad spacing');

    // Time range / footnote: no stray CJK-CJK spaces around 至 / 的.
    assert.equal(zhCopy.m7TimeAllRange, '{start}至 {end}');
    assert.equal(
      fill(zhCopy.m7TimeAllRange, { start: formatDemoMonth('2016.01', 'zh'), end: formatDemoMonth('2026.06', 'zh') }),
      '2016 年 1 月至 2026 年 6 月',
      'zh time range still spaces the dates around 至',
    );
    const footSample = fill(zhCopy.m7TimeFoot, {
      dated: '91',
      hours: formatNumber(3771, 'zh'),
      months: '126',
      start: formatDemoMonth('2016.01', 'zh'),
      end: formatDemoMonth('2026.06', 'zh'),
    });
    assert.ok(!/[\u3400-\u9fff][ \t]+[\u3400-\u9fff]/.test(footSample), 'zh time footnote still has extra CJK spacing');
    assert.ok(footSample.includes('均摊进 2016 年 1 月至 2026 年 6 月的 126 个月'), 'zh time footnote range or month-count spacing drifted');

    // 04 lede: remove the redundant 顿号 before 和.
    assert.equal(zhCopy.m7S3Lede1, '这里只写已经能用和真的在做的事。');
    assert.ok(!/[、，]\s*和/.test(zhCopy.m7S3Lede1), 'zh 04 lede still duplicates punctuation and 和');

    // First-screen span: consistent separator spacing after the parenthetical.
    assert.ok(zhCopy.m7DSpan.includes('（数据截至 {end}） · '), 'zh span separator spacing drifted');
    assert.ok(!zhCopy.m7DSpan.includes('）·'), 'zh span middle dot is still glued to the closing parenthesis');

    // Generic sweep over all M7 homepage copy keys (first screen, time, globe, 04, share modal).
    for (const locale of LOCALES) {
      const { copy } = getTheme('cyber-neon', locale);
      for (const [key, value] of Object.entries(copy)) {
        if (!key.startsWith('m7') || typeof value !== 'string') continue;
        assert.ok(!/ {2,}/.test(value), `${locale} ${key} has double spaces`);
        assert.ok(!/\s+[，。；：！？、）]/.test(value), `${locale} ${key} has a space before CJK punctuation`);
        assert.ok(!/[（]\s+/.test(value), `${locale} ${key} has a space after an opening parenthesis`);
        assert.ok(!/[，。；：！？、]{2,}/.test(value), `${locale} ${key} has repeated punctuation`);
        assert.ok(!/·\s*·/.test(value), `${locale} ${key} has repeated middle dots`);
        assert.ok(!/）·/.test(value), `${locale} ${key} has a middle dot glued to a closing parenthesis`);
        if (locale === 'zh') {
          assert.ok(!/[\u3400-\u9fff][ \t]+[\u3400-\u9fff]/.test(value), `zh ${key} has extra space between Chinese characters`);
          assert.ok(!/[、，；：]\s*和/.test(value), `zh ${key} repeats a conjunction after punctuation`);
        }
      }
    }

    // Touch: tapping a bar toggles the same tooltip; tapping blank space closes it;
    // desktop hover and keyboard focus keep working; the tooltip never blocks bars.
    assert.ok(timeComp.includes('lastPointerTypeRef.current = event.pointerType;'), 'bar pointerdown must record the pointer type');
    assert.ok(
      timeComp.includes("lastPointerTypeRef.current === 'touch' || lastPointerTypeRef.current === 'pen'"),
      'touch/pen tap must be distinguished from mouse hover',
    );
    assert.ok(
      timeComp.includes('setActive((current) => (current === index ? null : index))'),
      'tapping the same bar again must close the tooltip',
    );
    assert.ok(
      timeComp.includes("if (event.pointerType === 'mouse') setActive(index)") &&
      timeComp.includes('onPointerEnter=') &&
      timeComp.includes('onPointerLeave='),
      'desktop mouse hover must stay on pointer enter/leave only',
    );
    assert.ok(timeComp.includes("event.currentTarget.matches(':focus-visible')"), 'keyboard focus must still open the tooltip');
    assert.ok(
      timeComp.includes("document.addEventListener('pointerdown', closeOnOutside)") &&
      timeComp.includes("document.removeEventListener('pointerdown', closeOnOutside)"),
      'tapping blank space must close the touch tooltip',
    );
    assert.ok(
      timeComp.includes("closest('.gi-m7-time-bar, .gi-m7-time-tip')"),
      'outside-close handler must ignore taps on bars and the tooltip itself',
    );
    assert.ok(
      timeComp.includes('id="gi-m7-time-tip"') &&
      timeComp.includes('role="tooltip"') &&
      timeComp.includes('{tooltipFor(buckets[active])}'),
      'touch must reuse the exact same tooltip as desktop hover',
    );
    assert.ok(!timeComp.includes('onMouseEnter'), 'synthetic mouseenter could close the tooltip on touch tap');
    assert.match(aurora, /\.gi-m7-time-tip \{[^}]*pointer-events: none;/s, 'time tooltip must let taps pass through to bars');
  });

  check('M7 direction D layout guards: 1800 grid/bleed, real-card stage, 390 stack and fullscreen modal', () => {
    const aurora = read('src/app/aurora.css');
    const home = read('src/components/HomeView.tsx');
    const share = read('src/components/home/ProfileShare.tsx');
    const zhCopy = getTheme('cyber-neon', 'zh').copy;
    const enCopy = getTheme('cyber-neon', 'en').copy;
    assert.match(aurora, /\.gi-m7-s1,\s*\.gi-m7-profile \{[^}]*height: 100vh;[^}]*overflow: hidden/s, 'first screen must stay a 100vh clipped stage');
    assert.match(aurora, /\.gi-m7-d-inner \{[^}]*padding: 80px var\(--m7-gutter\) 48px/s, 'direction D content lost its unified centered grid');
    // ≥1800: 版心 = min(1800px, 100vw - 200px)，padding max(100px, (100% - 1800px)/2)。
    assert.match(aurora, /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-profile \.gi-m7-top,\s*\.gi-m7-profile \.gi-m7-d-inner \{[\s\S]{0,220}padding-left: max\(100px, calc\(\(100% - 1800px\) \/ 2\)\);[\s\S]{0,160}padding-right: max\(100px, calc\(\(100% - 1800px\) \/ 2\)\)/s, '2K direction D grid must use the min(1800px, 100vw - 200px) centered width');
    assert.match(aurora, /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-d-inner \{\s*padding-top: 100px;\s*padding-bottom: 64px;\s*\}/s, '2K inner must leave header and footer anchored with centered grid');
    assert.match(aurora, /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-d-grid \{\s*grid-template-columns: clamp\(1040px, 53\.2vw, 1360px\) minmax\(0, 1fr\);[\s\S]{0,220}gap: 48px;[\s\S]{0,260}margin-left: max\(-328px, min\(0px, calc\(\(1920px - 100vw\) \* 0\.5125\)\)\);/s, '2K card must scale to ~1360×714 with left bleed and ≥560px copy column');
    assert.match(aurora, /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-d-title \{\s*font-size: 66px;\s*\}/s, '2K share-card headline must scale to 66px');
    // Full-bleed moss vignette prevents solid dead-black side bands at 2560.
    assert.match(aurora, /\.gi-m7-s1,\s*\.gi-m7-profile \{[\s\S]{0,900}radial-gradient\(920px 1050px at 0% 50%[\s\S]{0,260}radial-gradient\(920px 1050px at 100% 50%[\s\S]{0,300}radial-gradient\(2000px 1300px at 50% 50%, rgba\(var\(--m7-acc-rgb\), 0\.08\), transparent 100%\)/s, '2K full-bleed vignette/edge glow missing on the stage');
    assert.match(aurora, /\.gi-m7-d-grid \{[\s\S]{0,260}grid-template-columns: 760px minmax\(0, 1fr\);[\s\S]{0,160}align-content: center;[\s\S]{0,100}align-items: center;/s, 'base stage must use 760×399 card column and vertically centered row');
    assert.match(aurora, /\.gi-m7-d-copy \{[^}]*display: flex;[^}]*flex-direction: column;[^}]*justify-content: center;/s, 'copy column must center vertically against the card centerline');
    assert.match(aurora, /\.gi-m7-d-proof \{[^}]*flex: none;[^}]*display: grid;[^}]*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\)/s, '1440/390 proof must be three side-by-side auto-height blocks (no flex stretch)');
    assert.match(aurora, /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-d-proof \{\s*display: grid;\s*grid-template-columns: repeat\(3, minmax\(0, 1fr\)\);\s*gap: 16px;[\s\S]{0,120}margin-top: 0;\s*\}/s, '2K proof blocks must return to three side-by-side auto-height columns');
    assert.match(aurora, /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-d-copy \{\s*padding-top: 0;\s*justify-content: space-between;\s*min-height: min\(856px, calc\(100vh - 584px\)\);\s*\}/s, '2K right column must keep ≤180px top/bottom gaps with distributed spacing');
    assert.match(aurora, /@media \(min-width: 1800px\) \{[\s\S]*?\.gi-m7-d-proof li \{\s*gap: 8px;\s*padding: 20px 16px;/s, '2K proof blocks must auto-size (~150px) by padding/content, not stretch');
    assert.match(aurora, /\.gi-m7-d-proof li \{[^}]*flex-direction: column;[^}]*border: 1px solid rgba\(var\(--m7-acc-rgb\), 0\.22\);[^}]*border-radius: 12px/s, 'proof block styling missing');
    assert.match(aurora, /\.gi-m7-d-stage \{[^}]*position: relative/s, 'card stage lost its glow positioning context');
    assert.match(aurora, /\.gi-m7-d-card \{[^}]*aspect-ratio: 1200 \/ 630;[^}]*transform: rotate\(-2deg\)/s, 'real card stage lost its 1200×630 ratio / -2° tilt');
    assert.match(aurora, /\.gi-m7-d-glow \{[^}]*radial-gradient\(closest-side, rgba\(var\(--m7-acc-rgb\), 0\.28\)/s, 'real card stage lost its outer glow');
    assert.match(aurora, /\.gi-m7-d-foot \{[^}]*justify-content: space-between/s, 'bottom span/share row lost its split');
    assert.match(aurora, /\.gi-m7-share-overlay \{[^}]*position: fixed;[^}]*inset: 0/s, 'share overlay is not fixed full viewport');
    assert.match(aurora, /\.gi-m7-share-body \{[^}]*grid-template-columns: minmax\(250px, 320px\) minmax\(0, 1fr\)/s, 'desktop share modal must be preview-left, channels-right');
    // 390: single-column vertical stack, no horizontal overflow, stacked CTA/share, full-screen modal.
    assert.match(aurora, /@media \(max-width: 900px\) \{[\s\S]*?\.gi-m7-d-grid \{[\s\S]{0,120}grid-template-columns: 1fr;/s, 'tablet/mobile must stack share card above copy');
    assert.match(aurora, /@media \(max-width: 760px\) \{[\s\S]*?\.gi-m7-d-inner \{\s*min-height: 100svh;\s*justify-content: center;\s*padding: 64px 16px 14px;\s*\}/s, '390 content must use compact 16px gutters and vertical centering');
    assert.match(aurora, /@media \(max-width: 760px\) \{[\s\S]*?\.gi-m7-d-title \{\s*font-size: 29px;/s, '390 headline must scale to 29px');
    assert.match(aurora, /@media \(max-width: 760px\) \{[\s\S]*?\.gi-m7-d-foot \{[^}]*flex-direction: column/s, '390 span/share must stack vertically');
    assert.match(aurora, /@media \(max-width: 760px\) \{[\s\S]*?\.gi-m7-share-dialog \{[^}]*width: 100%;[^}]*height: 100%/s, 'mobile share modal must be fullscreen');
    assert.match(aurora, /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.gi-m7-globe-dot-core \{\s*animation: none !important/s, 'reduced motion must keep the city pulse disabled');
    assert.ok(!aurora.includes('.gi-m7-tile') && !aurora.includes('.gi-m7-empty') && !aurora.includes('.gi-m7-frame') && !aurora.includes('.gi-m7-wall'), 'old wall/frame/empty-slot CSS still exists');
    assert.ok(!aurora.includes('.gi-m7-pf-tl') && !aurora.includes('.gi-m7-pf-timeline') && !aurora.includes('.gi-m7-pf-cards'), 'old timeline/favorite cards CSS still exists');
    assert.ok(home.includes('gi-m7-pf-demo') && home.includes('copy.m7ProfileDemoNote'), 'permanent demo note is not inside the first-screen header');
    assert.ok(share.includes("navigator.clipboard?.writeText") && share.includes("Escape") && share.includes("Tab"), 'share interactions guard drifted');
    assert.ok(!share.includes('window.open(') && !share.includes('posted to'), 'share UI fakes an external share');
    assert.equal(zhCopy.m7ProfileShareCopyLink, '复制网站链接');
    assert.equal(zhCopy.m7ProfileShareCopy, '复制网站链接');
    assert.equal(enCopy.m7ProfileShareCopyLink, 'Copy site link');
    assert.equal(enCopy.m7ProfileShareCopy, 'Copy site link');
    assert.ok(share.includes('window.location.origin') && !share.includes('sharePath'), 'share copy must write the site origin');
    assert.ok(!share.includes('复制档案链接') && !share.includes('Copy profile link'), 'old archive-link wording remains');
  });

  console.log('\n[7] Share cards and link previews');
  check('three card sizes match the brief', () => {
    const card = read('src/lib/card.ts');
    assert.match(card, /wide: \{ width: 1200, height: 630 \}/);
    assert.match(card, /square: \{ width: 1080, height: 1080 \}/);
    assert.match(card, /story: \{ width: 1080, height: 1920 \}/);
  });
  check('share card is moss-green D, gold only for the perfect badge, and labels the completion ring', () => {
    const cardText = read('src/lib/card.ts');
    assert.ok(cardText.includes("const BG_START = '#0d1b12';"), 'card background start must be #0d1b12');
    assert.ok(cardText.includes("const BG_END = '#081009';"), 'card background end must be #081009');
    assert.ok(cardText.includes("const MOSS = '#8FC79B';"), 'card primary color must be #8FC79B');
    assert.ok(cardText.includes("const MOSS_HI = '#D9F2DE';"), 'card ink must be #D9F2DE');
    assert.ok(cardText.includes("const GOLD = '#fbbf24';"), 'perfect badge gold exception missing');
    assert.ok(cardText.includes('backdrop.addColorStop(0, BG_START)') && cardText.includes('backdrop.addColorStop(1, BG_END)'), 'card backdrop is not the #0d1b12→#081009 gradient');
    for (const banned of [
      '#a78bfa', '#7c3aed', '#ff3d9a', '#38bdf8', 'VIOLET', 'MAGENTA', 'CYAN',
      '167, 139, 250', '124, 58, 237', 'theme.arcColors', 'copy.vaultPercent',
    ]) {
      assert.ok(!cardText.includes(banned), `old purple/pink/cyan theme token remains in card.ts: ${banned}`);
    }
    // Every hex color in card.ts must be in the moss D palette (or gold for perfect badge).
    const allowedHex = new Set([
      '#0d1b12', '#081009', '#8fc79b', '#6fae7e', '#d9f2de', '#0b1710', '#fbbf24',
      '#7fb88b', '#558c64', '#a7d4b2', '#16281c', '#14281b', '#eaf6ec',
    ]);
    const hexColors = [...cardText.matchAll(/#[0-9a-fA-F]{6}\b/g)].map((m) => m[0].toLowerCase());
    for (const hex of hexColors) assert.ok(allowedHex.has(hex), `non-moss hex color in card.ts: ${hex}`);
    assert.ok(cardText.includes('CARD_ARC_COLORS[arc.id]') && cardText.includes('CARD_ARC_COLORS[arcs[0].id]'), 'card progress bars/glows not using moss arc palette');
    assert.ok(cardText.includes('copy.cardCompletionLabel'), 'completion ring must use the 成就完成度 label');
    assert.equal(getTheme('cyber-neon', 'zh').copy.cardCompletionLabel, '成就完成度');
    assert.equal(getTheme('cyber-neon', 'en').copy.cardCompletionLabel, 'Achievement completion');
  });
  check('the card never renders private identifiers', () => {
    const card = read('src/lib/card.ts');
    for (const banned of ['steamId', 'countryCode', 'accountCreatedAt', 'personaName']) {
      if (banned === 'personaName') continue; // nickname is public and shown on purpose
      assert.ok(!card.includes(banned), `card.ts uses ${banned}`);
    }
  });
  check('the card route validates size and player, and refuses thin data', () => {
    const route = read('src/app/api/card/[size]/route.ts');
    assert.match(route, /runtime = 'nodejs'/);
    assert.match(route, /Object\.hasOwn\(MOCK_PLAYERS/);
    assert.match(route, /status: 404/);
    assert.match(route, /status: 400/);
    assert.match(route, /status: 409/);
    assert.match(route, /Content-Type': 'image\/png'/);
  });
  check('OG / Twitter metadata comes from the same signature, images only with a title', () => {
    const meta = read('src/lib/metadata.ts');
    assert.match(meta, /openGraph/);
    assert.match(meta, /summary_large_image/);
    assert.match(meta, /cardPath\('wide'/);
    assert.match(meta, /hasCard/);
    assert.match(meta, /images/);
    assert.match(meta, /robots: data\.isLive/);
  });
  check('share flow uses native share, files and a clipboard fallback', () => {
    const share = read('src/components/share/ShareLauncher.tsx');
    assert.match(share, /navigator\.share/);
    assert.match(share, /navigator\.canShare\(\{ files/);
    assert.match(share, /navigator\.clipboard\.writeText/);
    assert.match(share, /AbortError/);
    assert.match(share, /download=/);
  });
  check('no fake "shared successfully" state', () => {
    for (const file of walk('src')) {
      assert.ok(!/已分享|shared successfully|posted to/i.test(read(file)), `${file} fakes a share`);
    }
  });
  check('the card renderer is a server-only canvas module', () => {
    const card = read('src/lib/card.ts');
    assert.match(card, /@napi-rs\/canvas/);
    assert.match(card, /createCanvas/);
    assert.match(card, /canvas\.encode\('png'\)/);
    assert.ok(!/'use client'/.test(card));
  });

  console.log('\n[8] Steam profile URLs and privacy');
  check('profile URL, id and vanity are all accepted', () => {
    assert.deepEqual(parseSteamInput('76561198081646021'), {
      kind: 'id',
      steamId: '76561198081646021',
    });
    assert.deepEqual(
      parseSteamInput('https://steamcommunity.com/profiles/76561198081646021/games/'),
      { kind: 'id', steamId: '76561198081646021' },
    );
    assert.deepEqual(parseSteamInput('https://steamcommunity.com/id/gabelogannewell/'), {
      kind: 'vanity',
      vanity: 'gabelogannewell',
    });
    assert.deepEqual(parseSteamInput('gabelogannewell'), {
      kind: 'vanity',
      vanity: 'gabelogannewell',
    });
    assert.equal(parseSteamInput('https://example.com/nope'), null);
  });
  check('the importer refuses a non-public profile instead of reading it', () => {
    const importer = read('scripts/steam-live.mjs');
    assert.match(importer, /privacyState !== 'public'/);
    assert.match(importer, /Friends-only libraries/);
    assert.match(importer, /parseSteamInput/);
  });
  check('the importer needs no API key to resolve or check a profile', () => {
    const importer = read('scripts/steam-live.mjs');
    assert.match(importer, /profileXmlUrl\(steamId\)/);
    assert.ok(
      importer.indexOf('privacyState !==') < importer.indexOf('if (!KEY)'),
      'the public-profile check must happen before any key requirement',
    );
  });

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  if (failed.length > 0) {
    console.log('FAILED:');
    for (const f of failed) console.log(`  - ${f.name}: ${f.error.message}`);
    process.exit(1);
  }
  console.log('verify: OK');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
