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
  const { fill, formatDate, formatDateCompact, formatNumber } = await import('../src/domain/format.js');
  const { parseSteamInput } = await import('../scripts/lib/steam-input.mjs');
  const { buildShareStats } = await import('../src/domain/share.js');
  const { buildWallTileMap } = await import('../src/components/home/wallTileMap.js');
  const { CITY_SEEDS, deriveCityDemoStats, filterQualifiedCities } = await import('../src/components/home/cityDemoData.js');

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
  check('the M7 portal has exactly one entry CTA, three sections, and GlobalHeat styles retained', () => {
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
    assert.ok(/"gi-m7-s2"/.test(home), 'the M7 data section (screen 2) is gone');
    assert.ok(/"gi-m7-s3"/.test(home), 'the M7 capabilities/vision section (screen 3) is gone');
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
    // M7 first-screen regression guards: hero anchor and the H1 scale.
    // (The old graphite nav-scrim/big-number guards died with that layout;
    // their CSS is retained below for the parked GlobalHeat, unreferenced.)
    assert.match(
      aurora,
      /\.gi-m7-hero \{[^}]*bottom: clamp\(78px, calc\(42\.78vh - 307px\), 340px\)/s,
      'M7 hero lost its proportional bottom anchor (78px at 1440×900)',
    );
    assert.match(
      aurora,
      /\.gi-m7-title \{[^}]*font-size: 44px/,
      'M7 H1 lost its 44px scale',
    );
    assert.ok(aurora.includes('font-variant-numeric: tabular-nums'), 'portal numbers lost tabular figures');
    for (const locale of LOCALES) {
      const { copy } = getTheme('cyber-neon', locale);
      assert.ok(copy.homeHeatDemo.trim().length > 0, `${locale} missing demo label copy`);
      assert.ok(copy.homeHeatNote.trim().length > 0, `${locale} missing demo note copy`);
      assert.ok(copy.homeGlobeHint.trim().length > 0, `${locale} missing globe drag hint copy`);
    }
    // M7 first-screen anchors (100vh stage, floating frame) and the colour
    // ban. The ban scopes to the retained (.gi-home*) globe rules, the new
    // .gi-m7* rules and the portal components; the player poster keeps its
    // own theme elsewhere. M7 may use only the moss-green palette.
    assert.match(aurora, /\.gi-m7-s1 \{[^}]*height: 100vh/, 'M7 first screen lost its 100vh anchor');
    assert.match(aurora, /\.gi-m7-frame \{[^}]*position: absolute/, 'M7 frame is no longer floating over the wall');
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
      'src/components/home/homeDemoData.ts',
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

  console.log('\n[6b] M7 three-part home: demo data, empty slot and aggregate gate');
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
    const wall = read('src/components/home/CoverWall.tsx');
    // Empty slot is now picked per viewport (nearest row-7 cell to ~46.5% width), not a fixed column.
    assert.ok(wall.includes('EMPTY_ROW') && wall.includes('EMPTY_TARGET_PCT'), 'cover wall lost its viewport-driven empty-slot logic');
    assert.ok(!/r === HOME_EMPTY_SLOT\.row/.test(wall), 'empty slot regressed to a fixed row/col');
    assert.ok(wall.includes('HOME_DEMO_DEFAULT_INDEX'), 'cover wall lost its default-game anchor');
    assert.ok(wall.includes('loading="lazy"'), 'covers must stay lazy-loaded');
    const home = read('src/components/HomeView.tsx');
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
    const homeView = read('src/components/HomeView.tsx');
    assert.ok(homeView.includes('totalHours={HOME_DEMO_TOTAL_HOURS}'), 'globe demo total is not the shared total');
    assert.ok(homeView.includes('formatNumber(HOME_DEMO_TOTAL_HOURS, tag)'), 'TOTAL HOURS card is not the shared total');
    assert.ok(homeView.includes('formatNumber(HOME_DEMO_NEVER_PLAYED, tag)'), 'NEVER PLAYED card lost its derived count');
    assert.ok(homeView.includes('HOME_WALL_GAMES'), 'portal is not reading the 128 cover pool');
    assert.ok(read('src/components/home/HomeGlobe.tsx').includes('{formatNum(totalHours)}'), 'globe panel no longer renders the shared total');
    // Portal-only guarantee: pool data must not enter archive pages/data path.
    for (const file of walk('src')) {
      const posix = file.split('/').join('/');
      if (!posix.startsWith('src/components/home/') && !posix.endsWith('HomeView.tsx')) {
        assert.ok(!read(file).includes('HOME_WALL_GAMES'), `${file} pulls the M7 cover pool outside the portal`);
      }
    }
  });
  check('M7 cover wall maps unique covers across every visible viewport', () => {
    const poolSize = 128;
    for (let emptyCol = 0; emptyCol < 10; emptyCol += 1) {
      // Desktop / 2K: 12×10-1=119 tiles, all covers unique.
      const desk = buildWallTileMap(12, 10, 6, emptyCol, poolSize);
      assert.equal(desk.size, 119);
      assert.equal(new Set(desk.values()).size, 119, `desktop has duplicate covers (emptyCol=${emptyCol})`);
      // Mobile: 16×10-1=159 tiles > 128 pool; the initial viewport across all
      // phone widths ≤760 (rows 2–14, cols 0–7) must still be unique, and no row may repeat.
      const mob = buildWallTileMap(16, 10, 6, emptyCol, poolSize);
      assert.equal(mob.size, 159);
      const visible = [];
      for (let r = 2; r <= 14; r += 1) {
        for (let c = 0; c <= 7; c += 1) {
          if (r === 6 && c === emptyCol) continue;
          visible.push(mob.get(`${r}-${c}`));
        }
      }
      assert.equal(new Set(visible).size, visible.length, `mobile visible viewport has duplicate covers (emptyCol=${emptyCol})`);
      for (let r = 0; r < 16; r += 1) {
        const row = [];
        for (let c = 0; c < 10; c += 1) {
          if (r === 6 && c === emptyCol) continue;
          row.push(mob.get(`${r}-${c}`));
        }
        assert.equal(new Set(row).size, row.length, `row ${r} repeats a cover (emptyCol=${emptyCol})`);
      }
    }
    const wall = read('src/components/home/CoverWall.tsx');
    assert.ok(wall.includes("from './wallTileMap'") && wall.includes('HOME_WALL_GAMES'), 'cover wall is not using the 128-pool tile map');
    assert.ok(!/% HOME_DEMO_GAMES\.length/.test(wall), 'old modulo-17 cover mapping came back');
    assert.ok(wall.includes('const gi = wallTileMap.get(key) ?? 0'), 'wall tiles are not mapped through the unique cover map');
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

  check('M7 wall guards: mid-breakpoint frame clearance, cover placeholders, decode-before-swap and dwell-gated hover', () => {
    const wall = read('src/components/home/CoverWall.tsx');
    const aurora = read('src/app/aurora.css');
    // Mid breakpoints: 769–1279 frame scales to 0.64 and sits top-left, so it
    // cannot overlap the empty slot, h1 or eyebrow; short viewports lift the
    // wall 110px; ≤768 hides the default frame and shows the in-copy slot card.
    assert.ok(wall.includes('frameScaleFor'), 'mid-breakpoint frame scale helper is gone');
    assert.match(wall, /width >= 769 && width <= 1279 \? 0\.64 : 1/, 'mid-breakpoint frame scale range drifted');
    assert.match(wall, /if \(b\.scale < 1\)[\s\S]{0,320}placeFrame\(b\.loX, b\.loY\)/, 'scaled frame no longer parks top-left clear of slot/title');
    assert.ok(wall.includes('computeBaseLayout') && wall.includes('logicalH < 890'), 'adaptive wall layout / short-viewport shift is gone');
    assert.ok(wall.includes('layout.shiftY') && wall.includes("'--m7-wall-shift-y'"), 'wall shift is no longer driven by layout state');
    assert.ok(wall.includes('frameW') && wall.includes('b.width - b.frameW - 140'), '2K frame default is no longer right-anchored (right gap 140)');
    assert.ok(wall.includes('EMPTY_ROW = 6') && wall.includes('EMPTY_TARGET_PCT = 0.465'), 'empty-slot target constants drifted');
    assert.ok(wall.includes('Math.abs(viewportW - DESKTOP_BASE_W) > 1'), '1440 empty-slot baseline guard is gone');
    assert.ok(wall.includes('const WALL_ROWS = 12') && wall.includes('const WALL_COLS = 10'), 'wall grid counts drifted');
    assert.ok(wall.includes('const rows = mobile ? 16 : WALL_ROWS'), 'mobile row extension is gone');
    const scaleMatch = wall.match(/Math\.min\(([\d.]+), width \/ DESKTOP_BASE_W\)/);
    assert.ok(scaleMatch, 'adaptive tile scale cap is missing');
    const wallTileAt2560 = Math.round(168 * Math.min(Number(scaleMatch[1]), 2560 / 1440));
    assert.ok(wallTileAt2560 >= 250 && wallTileAt2560 <= 300, `2560 tile size out of 250–300: ${wallTileAt2560}`);
    assert.ok(12 * 10 <= 200 && 16 * 10 <= 200, 'wall tile budget exceeds 200');
    assert.ok(wall.includes("'--m7-wall-scale'") && wall.includes("'--m7-tile-w'") && wall.includes("'--m7-row-gap'"), 'adaptive wall CSS variables are not wired');
    assert.ok(aurora.includes('perspective: calc(1250px * var(--m7-wall-scale, 1))'), 'wall perspective is no longer scaled with tile size');
    assert.ok(aurora.includes('blur(calc(2.2px * var(--m7-wall-scale, 1)))'), 'far-row blur is no longer scaled');
    assert.ok(aurora.includes('radial-gradient(calc(1100px * var(--m7-wall-scale, 1))'), 'scrim radial is no longer scaled');
    assert.ok(aurora.includes('box-shadow: inset 0 0 calc(190px * var(--m7-wall-scale, 1))'), 'vignette is no longer scaled');
    // Unified page grid (≥1800 centered, content max 1328 inside a 1440 box) and 2K second screen.
    assert.ok(aurora.includes('--m7-gutter: max(56px, calc((100% - 1328px) / 2))'), 'unified centered grid gutter is gone');
    assert.ok(aurora.includes('padding: 0 var(--m7-gutter)'), 'top bar is not on the unified grid');
    assert.ok(aurora.includes('margin: 18px var(--m7-gutter) 0'), 'cards row is not on the unified grid');
    assert.ok(aurora.includes('margin: 16px var(--m7-gutter) 0'), 'aggregate gate is not on the unified grid');
    assert.ok(aurora.includes('padding: 96px var(--m7-gutter)'), 'third screen is not on the unified grid');
    assert.ok(aurora.includes('@media (min-width: 1800px)'), '≥1800 layout block is gone');
    assert.ok(aurora.includes('--m7-globe-size: clamp(700px, 29vw, 760px)'), '2K globe size (700–760) is gone');
    assert.ok(aurora.includes('flex: 0 0 620px'), '2K title column width (620) is gone');
    // Numeric check: the widest horizontal gap on the 2K second screen stays < 600.
    const secondScreenGap = (W) => {
      const gutter = Math.max(56, (W - 1328) / 2);
      const titleRight = gutter + 620;
      const panelLeft = titleRight + 56;
      const panelRight = panelLeft + 236;
      const size = Math.max(700, Math.min(760, W * 0.29));
      const globeLeft = W + 80 - size;
      return { W, panelLeft, titleRight, globeLeft, gap: globeLeft - panelRight, size };
    };
    for (const W of [1800, 1920, 2560]) {
      const g = secondScreenGap(W);
      assert.ok(g.panelLeft - g.titleRight <= 80, `W=${W}: demo panel is not adjacent to title column (${g.panelLeft - g.titleRight}px > 80)`);
      assert.ok(g.gap >= 0 && g.gap < 600, `W=${W}: second-screen hole is ${g.gap}px (must be 0–599)`);
      assert.ok(g.size >= 700 && g.size <= 760, `W=${W}: globe size ${g.size} out of 700–760`);
    }
    assert.match(aurora, /@media \(max-width: 768px\) \{[\s\S]{0,400}\.gi-m7-frame\.is-home \{[\s\S]{0,80}display: none/, '≤768 must hide the default frame so it cannot cover the slot card');
    assert.match(aurora, /@media \(max-width: 768px\) \{[\s\S]{0,500}\.gi-m7-empty-card \{[\s\S]{0,120}display: flex/, '≤768 in-copy empty-slot card must be visible');
    // Placeholders for wall tiles and frame (never a black hole or broken icon).
    assert.ok(wall.includes('gi-m7-tile-fallback') && wall.includes('gi-m7-frame-fallback'), 'cover placeholders are gone');
    assert.ok(wall.includes("data-ready={status === 'loaded' ? 'true' : 'false'}"), 'tiles lost their image-ready state');
    assert.ok(wall.includes("status !== 'failed'"), 'failed tile still renders a broken img');
    assert.match(aurora, /\.gi-m7-tile-fallback \{[^}]*position: absolute/s, 'tile placeholder is not layered under the cover');
    assert.match(aurora, /\.gi-m7-frame-fallback \{[^}]*position: absolute[^}]*z-index: 0/s, 'frame placeholder is not layered under the frame image');
    // Frame swaps only after target image decode(); failed swap falls back to the character placeholder.
    assert.ok(wall.includes('loadAndDecodeCover') && wall.includes('img.decode()'), 'frame no longer waits for decode() before swapping');
    assert.ok(wall.includes('decodedRef'), 'decoded cover cache is gone');
    assert.ok(wall.includes('setFrameFailed(true)'), 'failed frame cover no longer degrades to placeholder');
    // Hover dwell 250ms + image ready; fast passes do not preview or dim; copy dims to 48%, CTA stays ≥85%.
    assert.ok(wall.includes('const HOVER_DWELL_MS = 250'), 'hover dwell constant drifted from 250ms');
    assert.ok(wall.includes('armHoverPreview') && wall.includes("el.dataset.ready !== 'true'"), 'hover preview is no longer gated on dwell + image readiness');
    assert.ok(wall.includes('onReady={(el) => handleTileReady(gi, key, el)}'), 'tiles no longer notify ready for pending hover');
    assert.match(aurora, /\.gi-m7-s1\[data-previewing='true'\] \.gi-m7-hero \.gi-m7-title[\s\S]{0,420}opacity: 0\.48/, 'preview copy dim drifted from 48%');
    assert.match(aurora, /\.gi-m7-s1\[data-previewing='true'\] \.gi-m7-hero \.gi-m7-cta \{[\s\S]{0,80}opacity: 0\.9/, 'CTA opacity must stay at 90% (≥85%) during preview');
    assert.ok(!/\.gi-m7-s1\[data-previewing='true'\] \.gi-m7-hero \{[^}]*opacity: 0\.22/.test(aurora), 'old 22% whole-hero dim is back');
  });

  console.log('\n[7] Share cards and link previews');
  check('three card sizes match the brief', () => {
    const card = read('src/lib/card.ts');
    assert.match(card, /wide: \{ width: 1200, height: 630 \}/);
    assert.match(card, /square: \{ width: 1080, height: 1080 \}/);
    assert.match(card, /story: \{ width: 1080, height: 1920 \}/);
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
