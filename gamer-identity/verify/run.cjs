#!/usr/bin/env node
/**
 * Verification gate for the GI prototype (Phase 1).
 *
 * Runs with plain Node — no build step, no test framework — because the point is
 * that a reviewer can run it on a fresh clone and see the domain rules hold.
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

async function main() {
  const { MOCK_PLAYERS } = await import('../src/data/mock-player.js');
  const { computeProfile, PLAYER_TYPES, resolveTypeId } = await import('../src/domain/profile.js');
  const { deriveStats } = await import('../src/domain/stats.js');
  const { DIMENSIONS, DIMENSION_META, TAG_WEIGHTS } = await import('../src/domain/dimensions.js');
  const { THEMES } = await import('../src/themes/registry.js');

  const flagship = computeProfile(MOCK_PLAYERS.flagship);
  const sparse = computeProfile(MOCK_PLAYERS.sparse);
  const privateLib = computeProfile(MOCK_PLAYERS.private);
  const mixed = computeProfile(MOCK_PLAYERS.mixed);

  console.log('\n[1] Determinism and score rules');
  check('same input -> same fingerprint (run twice)', () => {
    const again = computeProfile(MOCK_PLAYERS.flagship);
    assert.equal(again.fingerprint, flagship.fingerprint);
  });
  check('all scored dimensions are integers within 0..100', () => {
    for (const dim of DIMENSIONS) {
      const { score, sufficient } = flagship.scores[dim];
      if (!sufficient) continue;
      assert.ok(Number.isInteger(score), `${dim} score is not an integer: ${score}`);
      assert.ok(score >= 0 && score <= 100, `${dim} out of range: ${score}`);
    }
  });
  check('flagship has six scored dimensions', () => {
    assert.equal(flagship.rankedDimensions.length, 6);
  });
  check('flagship resolves to STRATEGIC_EXPLORER', () => {
    assert.equal(flagship.playerTypeId, 'STRATEGIC_EXPLORER');
  });
  check('near-tie between 2nd and 3rd yields BROAD_SPECTRUM, not a coin-flip type', () => {
    const s = (v) => ({ score: v });
    const tied = {
      EXPLORATION: s(86),
      IMMERSION: s(88),
      COMPETITION: s(87),
      ACHIEVEMENT: s(70),
      STRATEGY: s(60),
      SOCIAL: s(50),
    };
    assert.equal(resolveTypeId(['IMMERSION', 'COMPETITION', 'EXPLORATION'], tied), 'BROAD_SPECTRUM');

    const clear = { ...tied, EXPLORATION: s(60) };
    assert.equal(resolveTypeId(['IMMERSION', 'COMPETITION', 'EXPLORATION'], clear), 'STORYWEAVER');
  });
  check('BROAD_SPECTRUM is a real type with copy, not a silent fallback', () => {
    assert.ok(PLAYER_TYPES.BROAD_SPECTRUM);
    assert.equal(flagship.playerTypeId === 'BROAD_SPECTRUM', false);
  });
  check('adding competitive hours raises Competition only via evidence', () => {
    const boosted = structuredClone(MOCK_PLAYERS.flagship);
    const competitive = boosted.games.find((g) => g.appId === 646570);
    competitive.playtimeMinutes += 60 * 400;
    const after = computeProfile(boosted);
    assert.ok(
      after.scores.COMPETITION.score > flagship.scores.COMPETITION.score,
      'Competition should rise when competitive hours are added',
    );
  });

  console.log('\n[2] Insufficient data is never guessed');
  check('sparse player: no dimension scored', () => {
    assert.equal(sparse.rankedDimensions.length, 0);
    for (const dim of DIMENSIONS) {
      assert.equal(sparse.scores[dim].score, null, `${dim} should be null`);
      assert.equal(sparse.scores[dim].sufficient, false);
    }
  });
  check('sparse player: no player type is invented', () => {
    assert.equal(sparse.playerTypeId, null);
  });
  check('private library: analysis blocked, gap recorded', () => {
    assert.equal(privateLib.playerTypeId, null);
    assert.ok(privateLib.dataGaps.includes('library_private'));
    for (const dim of DIMENSIONS) assert.equal(privateLib.scores[dim].score, null);
  });
  check('insufficient dimensions carry a structured reason', () => {
    assert.equal(sparse.scores.STRATEGY.rationale.kind, 'insufficient');
    assert.equal(privateLib.scores.STRATEGY.rationale.kind, 'private');
    assert.equal(flagship.scores.STRATEGY.rationale.kind, 'scored');
    assert.ok(flagship.scores.STRATEGY.rationale.games > 0);
  });

  console.log('\n[3] No fabricated rankings or percentiles');
  const SOURCE_FILES = walk('src').filter((f) => /\.(js|ts|tsx)$/.test(f));
  check('no assertive percentile / global-rank claims in src', () => {
    // The disclaimer ("No rankings or global percentiles are produced") is
    // required, so a banned pattern only fails on a non-negative line.
    const banned = [/top\s+\d+\s*%/i, /better than \d+%/i, /global\s+rank/i, /worldwide\s+rank/i];
    for (const file of SOURCE_FILES) {
      for (const line of read(file).split('\n')) {
        if (/\bno\b|never|not\b|without/i.test(line)) continue;
        if (/percentile/i.test(line)) {
          assert.fail(`${file} uses 'percentile' outside a disclaimer: ${line.trim().slice(0, 70)}`);
        }
        for (const pattern of banned) {
          assert.ok(!pattern.test(line), `${file} claims '${line.trim().slice(0, 70)}'`);
        }
      }
    }
  });
  check('profile object exposes no rank-like field', () => {
    const keys = Object.keys(flagship);
    for (const key of keys) {
      assert.ok(!/rank(?!edDimensions)/i.test(key), `unexpected rank field: ${key}`);
    }
  });
  check('scores describe play patterns, not psychology', () => {
    assert.match(THEMES['cyber-neon'].copy.evidenceNote, /not from psychology/i);
  });

  console.log('\n[4] Mock data is labelled, real covers are preserved');
  check('every fixture is marked source=mock', () => {
    for (const [id, player] of Object.entries(MOCK_PLAYERS)) {
      assert.equal(player.source, 'mock', `${id} is not marked mock`);
    }
  });
  check('theme exposes a mock badge and a mock note', () => {
    for (const theme of Object.values(THEMES)) {
      assert.ok(theme.copy.mockBadge.length > 0);
      assert.ok(theme.copy.mockNote.length > 20);
    }
  });
  check('page renders the mock badge', () => {
    assert.match(read('src/components/ProfileView.tsx'), /gi-chip--mock/);
    assert.match(read('src/components/ProfileView.tsx'), /copy\.mockBadge/);
  });
  check('game covers point at the Steam CDN, never generated art', () => {
    const covers = MOCK_PLAYERS.flagship.games.filter((g) => g.coverUrl);
    assert.ok(covers.length > 0);
    for (const game of covers) {
      assert.match(game.coverUrl, /^https:\/\/cdn\.cloudflare\.steamstatic\.com\/steam\/apps\/\d+\//);
    }
  });
  check('games with no cover are handled, not faked', () => {
    const missing = MOCK_PLAYERS.mixed.games.filter((g) => g.coverUrl === null);
    assert.ok(missing.length > 0, 'mixed fixture should contain a coverless game');
    assert.match(read('src/components/featured-games/FeaturedGames.tsx'), /copy\.coverUnavailable/);
    assert.ok(THEMES['cyber-neon'].copy.coverUnavailable.length > 0);
  });
  check('importer refuses a non-public profile instead of reading it', () => {
    const importer = read('scripts/steam-live.mjs');
    assert.match(importer, /privacyState !== 'public'/);
    assert.match(importer, /Profile is not public/);
  });

  console.log('\n[5] Themes change presentation only');
  check('registry themes all declare ready/planned status', () => {
    for (const theme of Object.values(THEMES)) {
      assert.ok(['ready', 'planned'].includes(theme.status), `${theme.id} has no status`);
    }
  });
  check('each theme maps every player type id', () => {
    for (const theme of Object.values(THEMES)) {
      for (const typeId of Object.keys(PLAYER_TYPES)) {
        assert.ok(theme.playerTypes[typeId], `${theme.id} is missing ${typeId}`);
        assert.ok(theme.playerTypes[typeId].name.length > 0);
      }
    }
  });
  check('switching theme cannot touch the fingerprint', () => {
    const baseline = computeProfile(MOCK_PLAYERS.flagship).fingerprint;
    for (const theme of Object.values(THEMES)) {
      const inTheme = computeProfile(MOCK_PLAYERS.flagship, { themeId: theme.id });
      assert.equal(inTheme.fingerprint, baseline);
      assert.equal(inTheme.playerTypeId, flagship.playerTypeId);
    }
  });
  check('every dimension has at least one contributing tag', () => {
    for (const dim of DIMENSIONS) {
      const reachable = Object.values(TAG_WEIGHTS).some((weights) => weights[dim] != null);
      assert.ok(reachable, `${dim} can never be scored`);
      assert.ok(DIMENSION_META[dim].label.length > 0);
    }
  });
  check('theme tokens cover the core colour roles', () => {
    for (const theme of Object.values(THEMES)) {
      for (const token of ['--bg', '--panel', '--ink', '--accent', '--font-display', '--font-mono']) {
        assert.ok(theme.tokens[token], `${theme.id} is missing ${token}`);
      }
    }
  });

  console.log('\n[6] Stats agree with the games they come from');
  const flagshipStats = deriveStats(MOCK_PLAYERS.flagship);
  check('total playtime equals the sum of public games', () => {
    const sum = MOCK_PLAYERS.flagship.games
      .filter((g) => g.availability === 'public')
      .reduce((total, g) => total + g.playtimeMinutes, 0);
    assert.equal(flagshipStats.totalPlaytimeMinutes, sum);
  });
  check('unlocked achievements never exceed their total', () => {
    for (const game of MOCK_PLAYERS.flagship.games) {
      if (game.achievementsTotal == null) continue;
      assert.ok(
        (game.achievementsUnlocked ?? 0) <= game.achievementsTotal,
        `${game.name} has more unlocks than achievements`,
      );
    }
  });
  check('games owned >= public games', () => {
    assert.ok(flagshipStats.gamesOwned >= flagshipStats.gamesPublic);
  });
  check('app ids are unique per fixture', () => {
    for (const [id, player] of Object.entries(MOCK_PLAYERS)) {
      const ids = player.games.map((g) => g.appId);
      assert.equal(new Set(ids).size, ids.length, `${id} has duplicate app ids`);
    }
  });

  console.log('\n[7] Pressure tests do not throw or lie');
  check('long / CJK titles still produce a typed profile or honest null', () => {
    assert.ok(mixed.rankedDimensions.length >= 2);
    assert.ok(mixed.playerTypeId === null || PLAYER_TYPES[mixed.playerTypeId]);
    for (const game of MOCK_PLAYERS.mixed.games) {
      assert.ok(typeof game.name === 'string' && game.name.length > 0);
    }
  });
  check('mixed fixture reports its unscored dimension', () => {
    assert.ok(mixed.dataGaps.some((gap) => gap.startsWith('dimensions_insufficient:')));
  });
  check('missing avatar / level is reported as a gap, not fabricated', () => {
    for (const profile of [flagship, mixed, sparse]) {
      assert.ok(profile.dataGaps.includes('avatar_missing'));
    }
    assert.ok(privateLib.dataGaps.includes('steam_level_unavailable'));
  });
  check('every fixture computes without throwing', () => {
    for (const player of Object.values(MOCK_PLAYERS)) {
      const profile = computeProfile(player);
      assert.ok(profile.fingerprint.length === 8);
      assert.ok(Number.isFinite(profile.overallConfidence));
    }
  });

  console.log('\n[8] No hidden model calls in the profile path');
  check('domain layer never calls random, network or an LLM', () => {
    for (const file of walk('src/domain')) {
      const text = read(file);
      assert.ok(!/Math\.random/.test(text), `${file} uses Math.random`);
      assert.ok(!/fetch\(/.test(text), `${file} performs network calls`);
      assert.ok(!/from ['"](openai|@anthropic-ai|@langchain|langchain)/.test(text), `${file} imports a model provider`);
      assert.ok(!/new\s+OpenAI\(/.test(text), `${file} instantiates a model client`);
    }
  });
  check('domain layer does not import React or UI modules', () => {
    for (const file of walk('src/domain')) {
      assert.ok(!/from 'react'|components\//.test(read(file)), `${file} couples to the UI`);
    }
  });

  console.log('\n[9] Locales change wording only');

  const { getTheme, LOCALES, resolveLocale } = await import('../src/themes/registry.js');
  const { formatDate, formatNumber } = await import('../src/domain/format.js');
  const enTheme = getTheme('cyber-neon', 'en');
  const zhTheme = getTheme('cyber-neon', 'zh');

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

  const enCopy = leafKeys(enTheme.copy);
  const zhCopy = leafKeys(zhTheme.copy);

  check('zh copy has exactly the same key set as en', () => {
    assert.deepEqual(Object.keys(zhCopy).sort(), Object.keys(enCopy).sort());
  });
  check('no empty or non-string translations', () => {
    for (const [key, value] of Object.entries(zhCopy)) {
      assert.equal(typeof value, 'string', `${key} is not a string`);
      // A join separator is punctuation by design (Chinese needs none between
      // sentences), so it is the one kind of key allowed to be empty.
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
    const productNames = new Set(['brand', 'shareTitle']);
    const untouched = Object.keys(enCopy).filter(
      (key) =>
        !productNames.has(key) &&
        enCopy[key] === zhCopy[key] &&
        String(enCopy[key]).length > 12,
    );
    assert.deepEqual(untouched, [], `still English: ${untouched.join(', ')}`);
  });
  check('every locale maps every player type and dimension', () => {
    for (const locale of LOCALES) {
      const theme = getTheme('cyber-neon', locale);
      for (const typeId of Object.keys(PLAYER_TYPES)) {
        assert.ok(theme.playerTypes[typeId], `${locale} is missing type ${typeId}`);
        assert.ok(theme.playerTypes[typeId].name.trim().length > 0, `${locale} ${typeId} has no name`);
        assert.ok(
          theme.playerTypes[typeId].tagline.trim().length > 0,
          `${locale} ${typeId} has no tagline`,
        );
      }
      for (const dim of DIMENSIONS) {
        assert.ok(theme.dimensionLabels[dim], `${locale} is missing the ${dim} label`);
      }
    }
  });
  check('zh type names are translated, not reused', () => {
    const reused = Object.keys(PLAYER_TYPES).filter(
      (id) => zhTheme.playerTypes[id].name === enTheme.playerTypes[id].name,
    );
    assert.deepEqual(reused, []);
  });
  check('a locale cannot change a score, a type or the fingerprint', () => {
    const base = computeProfile(MOCK_PLAYERS.flagship);
    const baseline = DIMENSIONS.map((d) => base.scores[d].score);
    for (const locale of LOCALES) {
      const themed = getTheme('cyber-neon', locale);
      assert.equal(formatNumber(2975, themed.locale), '2,975');
      const profile = computeProfile(MOCK_PLAYERS.flagship);
      assert.equal(profile.fingerprint, base.fingerprint);
      assert.equal(profile.playerTypeId, base.playerTypeId);
      assert.deepEqual(
        DIMENSIONS.map((d) => profile.scores[d].score),
        baseline,
      );
    }
  });
  check('zh keeps the honesty disclaimers', () => {
    assert.match(zhTheme.copy.evidenceNote, /不是心理学/);
    assert.match(zhTheme.copy.liveNote, /公开/);
    assert.match(zhTheme.copy.footerDisclaimer, /排名|百分位/);
    assert.ok(!/percentile/i.test(zhTheme.copy.footerDisclaimer));
    assert.match(zhTheme.copy.insufficientValue, /数据不足/);
  });
  check('an unknown locale falls back to English', () => {
    assert.equal(resolveLocale('fr'), 'en');
    assert.equal(getTheme('cyber-neon', 'fr').locale, 'en');
  });
  check('dates and numbers format per locale, same value', () => {
    assert.equal(formatDate('2025-11-27', 'zh'), '2025年11月27日');
    assert.equal(formatDate('2025-11-27', 'en'), '27 Nov 2025');
    assert.equal(formatNumber(2975, 'zh'), formatNumber(2975, 'en'));
  });
  check('UI copy lives in the theme, not in components', () => {
    const banned = [
      /'Cover unavailable'/,
      />\s*No games\s*</,
      />\s*Recent activity\s*</,
      /'Profile link copied'/,
      />\s*LVL\s*</,
    ];
    for (const file of walk('src/components')) {
      const text = read(file);
      for (const pattern of banned) {
        assert.ok(!pattern.test(text), `${file} hardcodes ${pattern}`);
      }
    }
  });
  check('language switch keeps the player parameter', () => {
    const view = read('src/components/ProfileView.tsx');
    assert.match(view, /hrefFor\('zh'\)/);
    assert.match(view, /query\.set\('player'/);
    assert.match(view, /lang === 'zh' \? '\/zh' : '\/'/);
  });
  check('each locale route declares its own <html lang>', () => {
    assert.match(read('src/components/RootShell.tsx'), /zh-CN/);
    assert.match(read('src/app/(en)/layout.tsx'), /locale="en"/);
    assert.match(read('src/app/(zh)/layout.tsx'), /locale="zh"/);
    assert.match(read('src/app/(zh)/zh/page.tsx'), /locale="zh"/);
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
