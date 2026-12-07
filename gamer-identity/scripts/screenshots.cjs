#!/usr/bin/env node
/**
 * Captures the Phase 1 acceptance screenshots.
 *
 *   node scripts/screenshots.cjs [baseUrl]
 *
 * Output: docs/screenshots/
 *   - <viewport>-<state>.png      what a user actually sees (sticky chrome included)
 *   - <viewport>-<state>-full.png stitched full page (sticky elements unfixed so
 *                                 they do not get captured mid-document)
 */

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'http://127.0.0.1:3210';
/**
 * --live captures the real-account fixture instead of the mock ones, into a
 * separate gitignored folder: those screenshots contain a real nickname, avatar
 * and play history. --zh captures the Chinese routes (/, /zh).
 */
const LIVE = process.argv.includes('--live');
const ZH = process.argv.includes('--zh');
const SHARE = process.argv.includes('--share');
const OUT = path.resolve(__dirname, '..', 'docs', LIVE ? 'live-screenshots' : 'screenshots');
const TAG = ZH ? 'zh-' : '';
const ROOT = ZH ? '/zh' : '/';
const PROFILE_ROOT = ZH ? '/zh/player' : '/player';

const STATES = LIVE
  ? [{ name: 'live', query: '?player=live' }]
  : [
      { name: 'flagship', query: '' },
      { name: 'mixed-cjk', query: '?player=mixed' },
      { name: 'sparse', query: '?player=sparse' },
      { name: 'private', query: '?player=private' },
    ];

const UNSTICK = `
  .gi-top { position: static !important; }
  .gi-mobilebar { display: none !important; }
`;

async function settle(page) {
  // Smooth scrolling would leave the viewport mid-animation during capture.
  await page.addStyleTag({ content: 'html { scroll-behavior: auto !important; }' });
  await page.waitForLoadState('networkidle');
  await page.evaluate(() => document.fonts?.ready);
  await page.evaluate(async () => {
    window.scrollTo(0, document.body.scrollHeight);
    await new Promise((r) => setTimeout(r, 600));
    window.scrollTo(0, 0);
    await new Promise((r) => setTimeout(r, 500));
  });
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  // A stale screenshot from an older layout is worse than no screenshot. Each
  // language run only clears its own prefix, so `--zh` and the English run can
  // share a folder without deleting each other's files.
  for (const file of fs.readdirSync(OUT)) {
    if (!file.endsWith('.png')) continue;
    if (file.startsWith('zh-') === ZH) fs.unlinkSync(path.join(OUT, file));
  }
  const browser = await chromium.launch();

  const desktop = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: 'dark',
  });
  const mobile = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 2,
    isMobile: true,
    hasTouch: true,
    colorScheme: 'dark',
  });

  for (const state of STATES) {
    // The portal is the landing page; the full poster lives one route deeper.
    const portalUrl = `${BASE}${ROOT}${state.query}`;
    const url = `${BASE}${PROFILE_ROOT}${state.query}`;

    const hpage = await desktop.newPage();
    await hpage.goto(portalUrl, { waitUntil: 'domcontentloaded' });
    await settle(hpage);
    await hpage.screenshot({ path: path.join(OUT, `${TAG}desktop-${state.name}-home.png`) });
    await hpage.screenshot({
      path: path.join(OUT, `${TAG}desktop-${state.name}-home-full.png`),
      fullPage: true,
    });
    await hpage.close();

    const hmpage = await mobile.newPage();
    await hmpage.goto(portalUrl, { waitUntil: 'domcontentloaded' });
    await settle(hmpage);
    await hmpage.screenshot({ path: path.join(OUT, `${TAG}mobile-${state.name}-home.png`) });
    await hmpage.screenshot({
      path: path.join(OUT, `${TAG}mobile-${state.name}-home-full.png`),
      fullPage: true,
    });
    await hmpage.close();

    const dpage = await desktop.newPage();
    await dpage.goto(url, { waitUntil: 'domcontentloaded' });
    await settle(dpage);
    await dpage.screenshot({ path: path.join(OUT, `${TAG}desktop-${state.name}.png`) });
    await dpage.addStyleTag({ content: UNSTICK });
    await dpage.screenshot({
      path: path.join(OUT, `${TAG}desktop-${state.name}-full.png`),
      fullPage: true,
    });
    if (SHARE) {
      await dpage.click('.gi-poster [data-share-open]');
      await dpage.waitForSelector('.gi-share-dialog');
      await dpage
        .waitForFunction(
          () => {
            const img = document.querySelector('.gi-share-preview img');
            return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
          },
          { timeout: 45000 },
        )
        .catch(() => {});
      await dpage.waitForTimeout(400);
      await dpage.screenshot({ path: path.join(OUT, `${TAG}desktop-${state.name}-share.png`) });
      await dpage.keyboard.press('Escape');
    }
    await dpage.close();

    const mpage = await mobile.newPage();
    await mpage.goto(url, { waitUntil: 'domcontentloaded' });
    await settle(mpage);
    await mpage.screenshot({ path: path.join(OUT, `${TAG}mobile-${state.name}.png`) });
    // second phone screen: the strongest arcs
    await mpage.evaluate(() => {
      const arcs = document.querySelector('#gi-arcs-title');
      arcs?.scrollIntoView({ block: 'start' });
      window.scrollBy(0, -70);
    });
    await mpage.waitForTimeout(400);
    await mpage.screenshot({ path: path.join(OUT, `${TAG}mobile-${state.name}-arcs.png`) });
    await mpage.addStyleTag({ content: UNSTICK });
    await mpage.screenshot({
      path: path.join(OUT, `${TAG}mobile-${state.name}-full.png`),
      fullPage: true,
    });
    if (SHARE) {
      await mpage.evaluate(() => window.scrollTo(0, 0));
      // UNSTICK hides the bar for the stitched screenshot; bring it back for
      // the share flow, which is what a phone user interacts with.
      await mpage.addStyleTag({ content: '.gi-mobilebar { display: flex !important; }' });
      await mpage.click('.gi-mobilebar [data-share-open]');
      await mpage.waitForSelector('.gi-share-dialog');
      await mpage
        .waitForFunction(
          () => {
            const img = document.querySelector('.gi-share-preview img');
            return img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0;
          },
          { timeout: 45000 },
        )
        .catch(() => {});
      await mpage.waitForTimeout(400);
      await mpage.screenshot({ path: path.join(OUT, `${TAG}mobile-${state.name}-share.png`) });
      await mpage.keyboard.press('Escape');
    }
    await mpage.close();
  }

  await desktop.close();
  await mobile.close();
  await browser.close();

  const files = fs.readdirSync(OUT).sort();
  console.log(`saved ${files.length} screenshots to ${OUT}`);
  for (const file of files) console.log('  ' + file);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
