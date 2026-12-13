#!/usr/bin/env node
/**
 * Round-8 graphite HUD screenshots.
 *
 *   node scripts/round8-shots.cjs [baseUrl]
 *
 * One fresh browser context per shot (software-GL capture wedges when a
 * single renderer is driven through many drags; a fresh page that loads,
 * settles and captures once is reliable). Also re-measures the round-7
 * behaviours the spin probe could not reach under software GL: Europe
 * dot centring offset after click, and keyboard step deltas.
 *
 * Outputs docs/screenshots/round8-*.png. Exits non-zero on any failure.
 */

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

const BASE = process.argv.slice(2).find((arg) => !arg.startsWith('--')) ?? 'http://127.0.0.1:3210';
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots');

let failures = 0;
function measure(name, ok, detail) {
  console.log(`  [${ok ? 'ok' : 'FAIL'}] ${name} — ${detail}`);
  if (!ok) failures += 1;
}

async function openPage(browser, { width, height, mobile = false, noWebgl = false }) {
  const context = await browser.newContext({
    viewport: { width, height },
    colorScheme: 'dark',
    isMobile: mobile,
    hasTouch: mobile,
  });
  if (noWebgl) {
    await context.addInitScript(() => {
      const orig = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (type, ...args) {
        if (String(type).includes('webgl')) return null;
        return orig.call(this, type, ...args);
      };
    });
  }
  const page = await context.newPage();
  return { context, page };
}

async function gotoGlobe(page, localePath, { fallback = false } = {}) {
  await page.goto(`${BASE}${localePath}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
  if (fallback) {
    await page.waitForSelector('.gi-home-hotspots.is-fallback', { timeout: 60000 });
  } else {
    await page.waitForFunction(
      () => document.querySelector('.gi-home-art')?.classList.contains('is-live'),
      null,
      { timeout: 60000 },
    );
  }
  await page.waitForTimeout(900);
}

async function shot(page, file) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(OUT, file), timeout: 90000 });
  console.log(`  saved ${file}`);
}

async function centreOf(page, selector) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

async function orientation(page) {
  return page.evaluate(() => {
    const el = document.querySelector('.gi-home-art');
    return { lon: parseFloat(el.dataset.lon), lat: parseFloat(el.dataset.lat) };
  });
}

function wrapDelta(a, b) {
  let d = a - b;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  try {
    const defaults = [
      { file: 'round8-default-zh-1440x900.png', url: '/zh', width: 1440, height: 900 },
      { file: 'round8-default-en-1440x900.png', url: '/', width: 1440, height: 900 },
      { file: 'round8-default-zh-1280x800.png', url: '/zh', width: 1280, height: 800 },
      { file: 'round8-default-en-1280x800.png', url: '/', width: 1280, height: 800 },
      { file: 'round8-default-zh-390x844.png', url: '/zh', width: 390, height: 844, mobile: true },
      { file: 'round8-default-en-390x844.png', url: '/', width: 390, height: 844, mobile: true },
    ];
    for (const item of defaults) {
      const { context, page } = await openPage(browser, item);
      try {
        await gotoGlobe(page, item.url);
        await shot(page, item.file);
      } finally {
        await context.close();
      }
    }

    // Selected-region state + Europe centring measure (round-7 carry-over).
    {
      const { context, page } = await openPage(browser, { width: 1440, height: 900 });
      try {
        await gotoGlobe(page, '/zh');
        await page.evaluate(() =>
          document.querySelector('.gi-home-heat-dot[data-region="europe"]')?.click(),
        );
        let centred = null;
        for (let i = 0; i < 40; i += 1) {
          const [dotC, globeC] = await Promise.all([
            centreOf(page, '.gi-home-heat-dot[data-region="europe"]'),
            centreOf(page, '.gi-home-globe'),
          ]);
          centred = { dx: dotC.x - globeC.x, dy: dotC.y - globeC.y };
          if (Math.abs(centred.dx) <= 6 && Math.abs(centred.dy) <= 6) break;
          await page.waitForTimeout(200);
        }
        measure(
          'Europe dot centred on the disc (<= 6px)',
          Math.abs(centred.dx) <= 6 && Math.abs(centred.dy) <= 6,
          `dx=${centred.dx.toFixed(1)}px dy=${centred.dy.toFixed(1)}px`,
        );
        const hudName = await page.locator('.gi-home-hud-name b').innerText();
        measure('HUD switched to Europe', /Europe|欧洲/.test(hudName), hudName.trim());
        await shot(page, 'round8-selected-europe-zh-1440x900.png');

        // Keyboard steps (round-7 carry-over): 5° plain, 15° with Shift.
        await page.locator('.gi-home-art').focus();
        await page.keyboard.press('Home');
        await page.waitForTimeout(900);
        const kb0 = await orientation(page);
        await page.keyboard.press('ArrowRight');
        await page.waitForTimeout(250);
        const kb1 = await orientation(page);
        measure(
          'ArrowRight steps -5deg',
          Math.abs(wrapDelta(kb1.lon, kb0.lon) + 5) <= 1.5,
          `lon ${kb0.lon} -> ${kb1.lon}`,
        );
        await page.keyboard.press('Shift+ArrowLeft');
        await page.waitForTimeout(250);
        const kb2 = await orientation(page);
        measure(
          'Shift+ArrowLeft steps +15deg',
          Math.abs(wrapDelta(kb2.lon, kb1.lon) - 15) <= 1.5,
          `lon ${kb1.lon} -> ${kb2.lon}`,
        );
        await page.keyboard.press('Escape');
        await page.waitForTimeout(300);
        const hudAfterEsc = await page.locator('.gi-home-hud-name b').innerText();
        measure('Esc resets HUD to global', /Global|全球/.test(hudAfterEsc), hudAfterEsc.trim());
      } finally {
        await context.close();
      }
    }

    // No-WebGL fallback state.
    {
      const { context, page } = await openPage(browser, {
        width: 1440,
        height: 900,
        noWebgl: true,
      });
      try {
        await gotoGlobe(page, '/zh', { fallback: true });
        await shot(page, 'round8-nowebgl-zh-1440x900.png');
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser.close();
  }
  console.log(`\nround8 shots: ${failures === 0 ? 'OK' : `${failures} FAILURE(S)`}`);
  if (failures) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
