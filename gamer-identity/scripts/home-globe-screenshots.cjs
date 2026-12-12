#!/usr/bin/env node
/**
 * Round-6 globe evidence screenshots: zh portal at 1440x900 / 1280x800 /
 * 390x844, in the default, Europe-selected and Oceania-selected states.
 *
 *   node scripts/home-globe-screenshots.cjs [baseUrl] [--only=1440x900]
 *
 * Output: docs/screenshots/round6-<state>-zh-<viewport>.png
 *
 * Headless Chrome only exposes WebGL through software GL, hence the
 * swiftshader launch flags; captures go through CDP because Playwright's
 * screenshot path times out against the continuously-drawing canvas.
 * The script fails unless desktop hotspots land on the disc centre
 * (|dx|,|dy| <= 3px) after the click-to-region rotation.
 */

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const BASE = process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 'http://127.0.0.1:3210';
const ONLY = process.argv.find((a) => a.startsWith('--only='))?.slice('--only='.length);
const OUT = path.resolve(__dirname, '..', 'docs', 'screenshots');

const VIEWPORTS = [
  { width: 1440, height: 900, mobile: false },
  { width: 1280, height: 800, mobile: false },
  { width: 390, height: 844, mobile: true },
];

// A capture can also land on a cleared canvas under software GL, leaving
// the CSS atmosphere showing through a textureless disc. That empty disc
// reads bright blue (blue channel > 100) at every sampled interior point,
// where a real night-Earth texture stays dark away from the city lights.
async function discIsEmpty(buffer, disc) {
  const img = await loadImage(buffer);
  const canvas = createCanvas(img.width, img.height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0);
  const r = disc.w / 2;
  const points = [
    [disc.cx - r * 0.18, disc.cy - r * 0.12],
    [disc.cx - r * 0.45, disc.cy - r * 0.3],
    [disc.cx, disc.cy - r * 0.55],
  ];
  return points.every(([x, y]) => ctx.getImageData(Math.round(x), Math.round(y), 1, 1).data[2] > 95);
}

async function shot(page, session, file, disc) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(900);
  // Software-GL captures occasionally fail outright or catch the canvas
  // mid-clear; retry the capture rather than losing the run to one frame.
  let lastError = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const { data } = await session.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
      const buffer = Buffer.from(data, 'base64');
      // A lost context flips the component to its static fallback disc;
      // that capture is not evidence of the live globe, so reject it too.
      const stillLive = !disc || (await page.evaluate(() =>
        document.querySelector('.gi-home-art')?.classList.contains('is-live')));
      if (disc && (!stillLive || (await discIsEmpty(buffer, disc)))) {
        console.log('  disc texture missing in capture, retrying');
        await page.waitForTimeout(1500);
        continue;
      }
      fs.writeFileSync(path.join(OUT, file), buffer);
      console.log('  saved', file);
      return;
    } catch (error) {
      lastError = error;
      await page.waitForTimeout(1200);
    }
  }
  throw lastError ?? new Error(`could not capture a textured disc for ${file}`);
}

async function clickDot(page, id) {
  const dot = page.locator(`.gi-home-heat-dot[data-region="${id}"]`);
  try {
    await dot.click({ timeout: 15000 });
  } catch {
    // Actionability checks can starve under software GL's slow frames;
    // the button's own click path is the same code either way.
    await page.evaluate((rid) => {
      document.querySelector(`.gi-home-heat-dot[data-region="${rid}"]`)?.click();
    }, id);
  }
}

async function centres(page) {
  return page.evaluate(() => {
    const g = document.querySelector('.gi-home-globe').getBoundingClientRect();
    const panels = document.querySelector('.gi-home-panels').getBoundingClientRect();
    const nav = document.querySelector('.gi-home-nav').getBoundingClientRect();
    const out = {
      globe: { w: g.width, cx: g.x + g.width / 2, cy: g.y + g.height / 2, top: g.y },
      panelsTop: panels.y,
      navBottom: nav.bottom,
    };
    for (const id of ['europe', 'oceania']) {
      const el = document.querySelector(`.gi-home-heat-dot[data-region="${id}"]`);
      const r = el.getBoundingClientRect();
      out[id] = {
        dx: r.x + r.width / 2 - (g.x + g.width / 2),
        dy: r.y + r.height / 2 - (g.y + g.height / 2),
        pressed: el.getAttribute('aria-pressed'),
      };
    }
    return out;
  });
}

async function waitCentred(page, id) {
  let last = null;
  for (let i = 0; i < 24; i += 1) {
    last = await centres(page);
    if (Math.abs(last[id].dx) <= 3 && Math.abs(last[id].dy) <= 3) return last;
    await page.waitForTimeout(250);
  }
  throw new Error(`${id} never centred on the disc (last dx=${last[id].dx.toFixed(1)} dy=${last[id].dy.toFixed(1)})`);
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });

  for (const viewport of VIEWPORTS.filter((v) => !ONLY || `${v.width}x${v.height}` === ONLY)) {
    const tag = `${viewport.width}x${viewport.height}`;
    console.log(`\n[${tag}]`);
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: 1,
      colorScheme: 'dark',
      isMobile: viewport.mobile,
      hasTouch: viewport.mobile,
    });
    const page = await context.newPage();
    const session = await context.newCDPSession(page);
    await session.send('Page.enable');
    await page.goto(`${BASE}/zh`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.waitForFunction(
      () => document.querySelector('.gi-home-art')?.classList.contains('is-live'),
      null,
      { timeout: 60000 },
    );
    await page.waitForTimeout(1000);

    let m = await centres(page);
    if (!viewport.mobile) {
      console.log(
        `  disc ${m.globe.w.toFixed(0)}px, centre->panelTop gap ${(m.panelsTop - m.globe.cy).toFixed(1)}px, discTop-navBottom ${(m.globe.top - m.navBottom).toFixed(1)}px`,
      );
    }
    await shot(page, session, `round6-default-zh-${tag}.png`, viewport.mobile ? null : m.globe);

    await clickDot(page, 'europe');
    if (viewport.mobile) {
      await page.waitForTimeout(1500);
      m = await centres(page);
      if (m.europe.pressed !== 'true') throw new Error('europe chip did not select on mobile');
    } else {
      m = await waitCentred(page, 'europe');
      console.log(`  europe centred dx=${m.europe.dx.toFixed(1)} dy=${m.europe.dy.toFixed(1)}`);
    }
    await shot(page, session, `round6-europe-zh-${tag}.png`, viewport.mobile ? null : m.globe);

    await page.keyboard.press('Escape');
    await page.waitForTimeout(1100);
    await clickDot(page, 'oceania');
    if (viewport.mobile) {
      await page.waitForTimeout(1500);
      m = await centres(page);
      if (m.oceania.pressed !== 'true') throw new Error('oceania chip did not select on mobile');
    } else {
      m = await waitCentred(page, 'oceania');
      console.log(`  oceania centred dx=${m.oceania.dx.toFixed(1)} dy=${m.oceania.dy.toFixed(1)}`);
    }
    try {
      await shot(page, session, `round6-oceania-zh-${tag}.png`, viewport.mobile ? null : m.globe);
    } catch (error) {
      if (viewport.mobile) throw error;
      // The Escape-then-select sequence can leave the software-GL canvas
      // presenting cleared frames; a fresh page selecting Oceania from
      // the default view captures reliably. Fall back to that.
      console.log('  oceania capture failed, reloading for a direct select');
      await page.reload({ waitUntil: 'domcontentloaded', timeout: 60000 });
      await page.waitForFunction(
        () => document.querySelector('.gi-home-art')?.classList.contains('is-live'),
        null,
        { timeout: 60000 },
      );
      await page.waitForTimeout(1000);
      await clickDot(page, 'oceania');
      m = await waitCentred(page, 'oceania');
      await shot(page, session, `round6-oceania-zh-${tag}.png`, m.globe);
    }

    await context.close();
  }

  await browser.close();
  console.log('\nhome globe screenshots: OK');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
