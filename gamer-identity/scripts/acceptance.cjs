#!/usr/bin/env node
/**
 * Acceptance probe for the shipped page, against a running server.
 *
 *   node scripts/acceptance.cjs [baseUrl]
 *
 * Checks, for each state:
 *   - HTTP 200 and the right <html lang>
 *   - identity title / arc heading present
 *   - OG + Twitter tags, and no highlight image when data is thin
 *   - the share dialog opens, preloads the card, offers 3 sizes and a download
 *   - the no-native-share fallback copies the link and reports it
 *   - /api/card PNG dimensions match the TV, square and story formats
 *
 * No personal values are printed; live data is only checked for structure.
 */

const assert = require('node:assert/strict');
const { chromium } = require('playwright');

const BASE = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 'http://127.0.0.1:3210';
const results = [];

function check(name, fn) {
  try {
    const value = fn();
    if (value && typeof value.then === 'function') throw new Error('async check');
    results.push({ name, ok: true });
    console.log(`  [ok]   ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.log(`  [FAIL] ${name}\n      ${error.message.split('\n')[0]}`);
  }
}

async function checkAsync(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`  [ok]   ${name}`);
  } catch (error) {
    results.push({ name, ok: false, error });
    console.log(`  [FAIL] ${name}\n      ${error.message.split('\n')[0]}`);
  }
}

async function pngSize(url) {
  const response = await fetch(url);
  const buffer = Buffer.from(await response.arrayBuffer());
  assert.equal(response.status, 200, `${url} -> ${response.status}`);
  assert.equal(buffer.subarray(0, 4).toString('hex'), '89504e47', 'not a PNG');
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
    bytes: buffer.length,
  };
}

function meta(html, property) {
  const byProperty = html.match(
    new RegExp(`<meta[^>]+property="${property}"[^>]+content="([^"]*)"`, 'i'),
  );
  if (byProperty) return byProperty[1];
  const byName = html.match(new RegExp(`<meta[^>]+name="${property}"[^>]+content="([^"]*)"`, 'i'));
  return byName ? byName[1] : null;
}

async function main() {
  const browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  await context.addInitScript(() => {
    // Force the clipboard fallback so the probe tests a path that works headless.
    try {
      Object.defineProperty(navigator, 'share', { value: undefined, configurable: true });
    } catch {
      /* ignore */
    }
  });

  const portals = [
    { name: 'en portal', path: '/', lang: 'en', profile: '/player' },
    { name: 'zh portal', path: '/zh', lang: 'zh-CN', profile: '/zh/player' },
    { name: 'en portal live', path: '/?player=live', lang: 'en', profile: '/player?player=live' },
    { name: 'zh portal live', path: '/zh?player=live', lang: 'zh-CN', profile: '/zh/player?player=live' },
  ];

  for (const item of portals) {
    console.log(`\n[${item.name}] ${item.path}`);
    const response = await fetch(`${BASE}${item.path}`);
    const html = await response.text();
    await checkAsync('page returns 200', async () => assert.equal(response.status, 200));
    check('html lang is correct', () => assert.match(html, new RegExp(`<html lang="${item.lang}"`)));
    check('OG title and description exist', () => {
      assert.ok(meta(html, 'og:title'));
      assert.ok(meta(html, 'og:description'));
    });

    const page = await context.newPage();
    await page.goto(`${BASE}${item.path}`, { waitUntil: 'domcontentloaded' });
    await checkAsync('portal shell is rendered with no second entry point', async () => {
      assert.equal(await page.locator('.gi-home').count(), 1);
      assert.equal(await page.locator('.gi-home-cardrow .gi-home-minicard').count(), 3);
      // The bottom section stays as a feature introduction, without a button.
      assert.equal(await page.locator('.gi-home-cta').count(), 1);
      assert.equal(await page.locator('.gi-home-cta-btn').count(), 0);
      assert.equal(await page.locator('.gi-home-nav-cta').count(), 0);
      assert.equal(await page.locator('.gi-home-card-arrow').count(), 0);
    });
    await checkAsync('first screen shows nav, big number, CTA and card heads within 900px', async () => {
      const boxes = {
        nav: await page.locator('.gi-home-nav').boundingBox(),
        big: await page.locator('.gi-home-big').boundingBox(),
        cta: await page.locator('.gi-home-hero-cta').boundingBox(),
        card: await page.locator('.gi-home-minicard').first().boundingBox(),
      };
      for (const [name, b] of Object.entries(boxes)) {
        assert.ok(b, `${name} has no box`);
        assert.ok(
          b.y + b.height <= 900,
          `${name} bottom ${Math.round(b.y + b.height)} exceeds the 900px first screen`,
        );
      }
    });
    await checkAsync('there is exactly one entry point: the hero archive pill', async () => {
      assert.equal(await page.locator('.gi-home-hero-cta').count(), 1);
      const navText = await page.locator('.gi-home-nav').innerText();
      assert.doesNotMatch(navText, /\blog in\b|\bsign in\b|登录/i, 'login is repeated in the nav');
      const text = await page.locator('body').innerText();
      const entries = text.match(/\blog in\b|\bsign in\b|登录/gi) ?? [];
      assert.equal(entries.length, 0, `login entries: ${entries.length}`);
    });
    await checkAsync('the arc composition shows recorded bars or an empty state', async () => {
      assert.equal(await page.locator('.gi-home-minicard[data-card="arcs"]').count(), 1);
      const bars = await page
        .locator('.gi-home-minicard[data-card="arcs"] .gi-home-bars i')
        .count();
      const note = await page
        .locator('.gi-home-minicard[data-card="arcs"] .gi-home-minicard-note')
        .count();
      assert.ok(bars > 0 || note === 1, `bars ${bars}, empty-note ${note}`);
    });
    await checkAsync('recent play shows dated rows or an honest empty note', async () => {
      assert.equal(await page.locator('.gi-home-minicard[data-card="recent"]').count(), 1);
      const rows = await page.locator('.gi-home-recent-rows li').count();
      const note = await page
        .locator('.gi-home-minicard[data-card="recent"] .gi-home-minicard-note')
        .innerText();
      assert.ok(rows > 0 || /没有公开|No public/i.test(note), `rows ${rows}, note "${note}"`);
    });
    await checkAsync('the entry point opens the full profile', async () => {
      const href = await page.locator('.gi-home-hero-cta').getAttribute('href');
      assert.ok(href?.startsWith(item.profile.split('?')[0]), `href ${href}`);
    });
    await checkAsync('the portal credits its Earth image', async () => {
      const text = await page.locator('body').innerText();
      assert.match(text, /NASA/i);
    });
    await checkAsync('the portal shows no fabricated global statistics', async () => {
      const text = await page.locator('body').innerText();
      assert.doesNotMatch(text, /28\.4|39\.2|全球玩家分布|global player distribution/i);
    });
    await checkAsync('the demo globe HUD selects a region and resets', async () => {
      assert.equal(await page.locator('.gi-home-heat-dot').count(), 5);
      assert.ok(
        await page.locator('.gi-home-hud .gi-home-demo-pill').isVisible(),
        'HUD demo label must be visible',
      );
      assert.ok(
        await page.locator('.gi-home-minicard[data-card="heat"] .gi-home-demo-pill').isVisible(),
        'heat card demo label must be visible',
      );
      const asia = page
        .locator('.gi-home-heat-dot[aria-label="Asia"], .gi-home-heat-dot[aria-label="亚洲"]')
        .first();
      await asia.click();
      await page.waitForTimeout(900);
      const hudName = await page.locator('.gi-home-hud-name b').innerText();
      assert.match(hudName, /Asia|亚洲/);
      const hottest = await page.locator('.gi-home-hud-row b').innerText();
      assert.ok(hottest.trim().length > 0, 'HUD hottest game is missing');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(900);
      const reset = await page.locator('.gi-home-hud-name b').innerText();
      assert.match(reset, /Global|全球/);
    });
    await checkAsync('a recent game shows when it was last played', async () => {
      if ((await page.locator('.gi-home-recent-rows li').count()) === 0) return;
      const first = page.locator('.gi-home-recent-rows li').first();
      // Visible text is the short month.day form; the full date (with year)
      // is carried by the hover title so nothing is lost, just shortened.
      assert.match(await first.innerText(), /\d{2}\.\d{2}/, 'no short last-played date in the recent row');
      const title = await first.locator('small[title]').getAttribute('title');
      assert.match(title ?? '', /\d{4}/, 'full last-played date missing from the hover title');
    });
    await checkAsync('the language switch stays on the portal route', async () => {
      const en = await page.locator('.gi-home-tools a[hrefLang="en"]').getAttribute('href');
      const zh = await page.locator('.gi-home-tools a[hrefLang="zh-CN"]').getAttribute('href');
      assert.ok(en?.startsWith('/') && !en.startsWith('/zh'), `EN href ${en}`);
      assert.ok(zh?.startsWith('/zh'), `ZH href ${zh}`);
    });
    await page.close();
  }

  const cases = [
    { name: 'zh live', path: '/zh/player?player=live', lang: 'zh-CN', card: true, vault: true },
    { name: 'en live', path: '/player?player=live', lang: 'en', card: true, vault: true },
    { name: 'zh flagship', path: '/zh/player?player=flagship', lang: 'zh-CN', card: true, vault: true },
    { name: 'zh mixed', path: '/zh/player?player=mixed', lang: 'zh-CN', card: true, vault: true },
    { name: 'zh sparse', path: '/zh/player?player=sparse', lang: 'zh-CN', card: false, vault: false },
    { name: 'zh private', path: '/zh/player?player=private', lang: 'zh-CN', card: false, vault: false },
  ];

  for (const item of cases) {
    console.log(`\n[${item.name}] ${item.path}`);
    const response = await fetch(`${BASE}${item.path}`);
    const html = await response.text();
    await checkAsync('page returns 200', async () => assert.equal(response.status, 200));
    check('html lang is correct', () => assert.match(html, new RegExp(`<html lang="${item.lang}"`)));
    check('OG title and description exist', () => {
      assert.ok(meta(html, 'og:title'));
      assert.ok(meta(html, 'og:description'));
    });
    check('Twitter uses a large summary card', () => {
      assert.equal(meta(html, 'twitter:card'), 'summary_large_image');
    });
    check(
      item.card ? 'a highlight card is advertised' : 'no misleading card for thin data',
      () => {
        const image = meta(html, 'og:image');
        if (item.card) assert.ok(image, 'og:image missing');
        else assert.equal(image, null, `og:image should be absent, got ${image}`);
      },
    );
    if (item.path.includes('player=live')) {
      check('live pages are not indexed', () => assert.match(html, /name="robots"[^>]+noindex/i));
      if (item.vault) {
        check('link preview carries the achievement total', () =>
          assert.match(
            meta(html, 'og:description') ?? '',
            item.lang === 'zh-CN' ? /成就/ : /achievements unlocked/,
          ),
        );
      }
    }

    const page = await context.newPage();
    await page.goto(`${BASE}${item.path}`, { waitUntil: 'domcontentloaded' });
    await checkAsync('identity title is rendered', async () => {
      assert.equal(await page.locator('.gi-poster-title').count(), 1);
    });
    const titleText = await page.locator('.gi-poster-title').innerText();
    await checkAsync('title line is not empty', async () =>
      assert.ok(titleText.trim().length > 0),
    );

    if (item.vault) {
      await checkAsync('trophy vault shows real unlocks', async () => {
        assert.equal(await page.locator('.gi-vault').count(), 1);
        assert.equal(await page.locator('.gi-vault-stat--hero b').count(), 1);
        const unlocks = await page.locator('.gi-vault-list li').count();
        assert.ok(unlocks >= 1 && unlocks <= 4, `unlock rows: ${unlocks}`);
      });
    } else {
      await checkAsync('thin data hides the trophy vault', async () =>
        assert.equal(await page.locator('.gi-vault').count(), 0),
      );
    }

    await checkAsync('recency windows are rendered or honestly empty', async () => {
      assert.equal(await page.locator('.gi-windows').count(), 1);
      const windows = await page.locator('.gi-window').count();
      if (windows === 0) {
        assert.equal(await page.locator('.gi-windows .gi-empty').count(), 1);
        return;
      }
      assert.equal(windows, 2);
      const labels = await page.locator('.gi-window-label').allTextContents();
      assert.equal(labels.length, 2);
      assert.match(labels[0], /30/);
    });
    if ((await page.locator('.gi-window').count()) === 2) {
      await checkAsync('the one-year count covers the 30-day count', async () => {
        const counts = await page.locator('.gi-window-count b').allTextContents();
        const value = (text) => Number(text.replace(/[^\d]/g, ''));
        assert.ok(value(counts[1]) >= value(counts[0]), `year ${counts[1]} < 30d ${counts[0]}`);
      });
    }
    await checkAsync('every recent row shows a real date', async () => {
      const metas = await page.locator('.gi-window--30 .gi-recent-meta').allTextContents();
      for (const meta of metas) assert.match(meta, /\d{4}/, `no year in "${meta}"`);
    });    if (item.card) {
      await page.click('.gi-poster [data-share-open]');
      await page.waitForSelector('.gi-share-dialog');
      await checkAsync('three card sizes are offered', async () =>
        assert.equal(await page.locator('.gi-share-sizes button').count(), 3),
      );
      await page.waitForFunction(
        () => {
          const image = document.querySelector('.gi-share-preview img');
          return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
        },
        { timeout: 45000 },
      );
      await checkAsync('card preview actually loaded', async () => {
        const loaded = await page.evaluate(() => {
          const image = document.querySelector('.gi-share-preview img');
          return image instanceof HTMLImageElement && image.complete && image.naturalWidth > 0;
        });
        assert.ok(loaded);
      });
      const href = await page.locator('.gi-share-actions a[download]').getAttribute('href');
      await checkAsync('download link points at the card route', async () =>
        assert.match(href ?? '', /^\/api\/card\//),
      );

      await page.click('.gi-share-actions .gi-btn--primary');
      await page.waitForTimeout(500);
      const toast = (await page.locator('.gi-toast').last().innerText()).trim();
      await checkAsync('clipboard fallback reports a real result', async () =>
        assert.ok(toast.length > 0, 'no status after copy'),
      );

      if (item.path === '/zh/player?player=live') {
        await page.locator('.gi-share-actions .gi-btn--ghost').nth(1).click();
        await page.waitForTimeout(300);
        const caption = await page.evaluate(() => navigator.clipboard.readText());
        await checkAsync('one-click caption carries the statistic line', async () => {
          assert.match(caption, /项成就/);
          assert.ok(caption.includes(BASE), 'caption is missing the page URL');
        });
      }
      await page.keyboard.press('Escape');
    } else {
      await checkAsync('share stays available on a thin profile', async () =>
        assert.ok((await page.locator('.gi-poster [data-share-open]').count()) > 0),
      );
    }
    await page.close();
  }

  console.log('\n[card dimensions]');
  for (const [size, width, height] of [
    ['wide', 1200, 630],
    ['square', 1080, 1080],
    ['story', 1080, 1920],
  ]) {
    await checkAsync(`${size} is ${width}×${height}`, async () => {
      const info = await pngSize(`${BASE}/api/card/${size}?player=live&lang=zh`);
      assert.equal(info.width, width);
      assert.equal(info.height, height);
      assert.ok(info.bytes > 20000, `suspiciously small PNG (${info.bytes} bytes)`);
    });
  }
  await checkAsync('thin data returns no highlight card', async () => {
    const response = await fetch(`${BASE}/api/card/wide?player=sparse&lang=zh`);
    assert.equal(response.status, 409);
  });
  await checkAsync('unknown player is rejected', async () => {
    const response = await fetch(`${BASE}/api/card/wide?player=../../etc&lang=zh`);
    assert.equal(response.status, 400);
  });

  await context.close();
  await browser.close();

  const failed = results.filter((result) => !result.ok);
  console.log(`\n${results.length - failed.length}/${results.length} acceptance checks passed`);
  if (failed.length) process.exit(1);
  console.log('acceptance: OK');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
