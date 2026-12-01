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
const OUT = path.resolve(__dirname, '..', 'docs', LIVE ? 'live-screenshots' : 'screenshots');
const TAG = ZH ? 'zh-' : '';
const ROOT = ZH ? '/zh' : '/';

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
    const url = `${BASE}${ROOT}${state.query}`;

    const dpage = await desktop.newPage();
    await dpage.goto(url, { waitUntil: 'domcontentloaded' });
    await settle(dpage);
    await dpage.screenshot({ path: path.join(OUT, `${TAG}desktop-${state.name}.png`) });
    await dpage.addStyleTag({ content: UNSTICK });
    await dpage.screenshot({
      path: path.join(OUT, `${TAG}desktop-${state.name}-full.png`),
      fullPage: true,
    });
    await dpage.close();

    const mpage = await mobile.newPage();
    await mpage.goto(url, { waitUntil: 'domcontentloaded' });
    await settle(mpage);
    await mpage.screenshot({ path: path.join(OUT, `${TAG}mobile-${state.name}.png`) });
    // second phone screen: the DNA module, reached by scrolling
    await mpage.evaluate(() => {
      const dna = document.querySelector('#gi-dna-title');
      dna?.scrollIntoView({ block: 'start' });
      window.scrollBy(0, -70);
    });
    await mpage.waitForTimeout(400);
    await mpage.screenshot({ path: path.join(OUT, `${TAG}mobile-${state.name}-dna.png`) });
    await mpage.addStyleTag({ content: UNSTICK });
    await mpage.screenshot({
      path: path.join(OUT, `${TAG}mobile-${state.name}-full.png`),
      fullPage: true,
    });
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
