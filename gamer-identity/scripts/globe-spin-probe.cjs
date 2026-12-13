#!/usr/bin/env node
/**
 * Round-7 free-spin globe probe: drives the live portal globe with real
 * pointer/keyboard input and prints the measured numbers.
 *
 *   node scripts/globe-spin-probe.cjs [baseUrl]
 *
 * Desktop (1440x900, zh):
 *   1. a 300px horizontal drag from the disc centre turns the view >= 70°
 *   2. releasing mid-flick keeps gliding >= 15° on inertia, then stops
 *   3. once stopped (or held still on release) the view stays put for 1s —
 *      the globe never drifts back to a resting view on its own
 *   4. vertical drags clamp at +85° / -85° without flipping
 *   5. clicking Europe centres its dot (<= 5px), then a 200px drag still
 *      turns freely and the Europe panel/selection survives the drag
 *   plus: keyboard steps (5° / Shift 15° / Home), grab cursor, touch-action,
 *   hint visibility on hover.
 * Mobile (390x844, zh): hint is permanently visible; screenshots in the
 * default, Pacific (via keyboard) and Europe-selected states.
 *
 * Screenshots: docs/screenshots/round7-<state>-zh-<viewport>.png
 * Exits non-zero if any assertion fails.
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

function wrapDelta(a, b) {
  let d = a - b;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

async function orientation(page) {
  return page.evaluate(() => {
    const el = document.querySelector('.gi-home-art');
    return { lon: parseFloat(el.dataset.lon), lat: parseFloat(el.dataset.lat) };
  });
}

async function globeCentre(page) {
  return page.evaluate(() => {
    const g = document.querySelector('.gi-home-globe').getBoundingClientRect();
    return { x: g.x + g.width / 2, y: g.y + g.height / 2, w: g.width };
  });
}

/** Poll until two consecutive reads agree, or the timeout wins. */
async function waitStable(page, timeoutMs = 9000) {
  const start = Date.now();
  let prev = await orientation(page);
  let cur = prev;
  while (Date.now() - start < timeoutMs) {
    await page.waitForTimeout(150);
    cur = await orientation(page);
    if (Math.abs(wrapDelta(cur.lon, prev.lon)) < 0.2 && Math.abs(cur.lat - prev.lat) < 0.2) {
      return { ...cur, waitedMs: Date.now() - start };
    }
    prev = cur;
  }
  return { ...cur, waitedMs: Date.now() - start, timedOut: true };
}

async function reloadLive(page) {
  await page.goto(page.url(), { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(
    () => document.querySelector('.gi-home-art')?.classList.contains('is-live'),
    null,
    { timeout: 60000 },
  );
  await page.waitForTimeout(900);
}

async function shot(page, session, file, restore) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(700);
  const tryCaptures = async () => {
    let lastError = null;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        // Software-GL compositing can stall outright; never wait unbounded.
        const capture = session.send('Page.captureScreenshot', { format: 'png', fromSurface: true });
        const timed = Promise.race([
          capture,
          new Promise((_, reject) => setTimeout(() => reject(new Error('captureScreenshot timeout')), 45000)),
        ]);
        const { data } = await timed;
        const buffer = Buffer.from(data, 'base64');
        const stillLive = await page.evaluate(() =>
          document.querySelector('.gi-home-art')?.classList.contains('is-live'));
        if (!stillLive) throw new Error('globe fell back to static disc during capture');
        fs.writeFileSync(path.join(OUT, file), buffer);
        console.log(`  saved ${file}`);
        return true;
      } catch (error) {
        lastError = error;
        console.log(`  capture attempt ${attempt + 1} failed (${error.message}), retrying`);
        await page.waitForTimeout(1200);
      }
    }
    throw lastError ?? new Error(`could not capture ${file}`);
  };
  try {
    await tryCaptures();
  } catch (error) {
    // A wedged software-GL renderer never recovers in place (round 6 hit
    // the same wall): reload the page and replay the state via `restore`.
    await restore?.();
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(700);
    await tryCaptures();
  }
}

/**
 * Poll until the view stops moving, accumulating total travel (the glide
 * may legitimately wrap past ±180°, so a single endpoint delta lies).
 */
async function trackGlide(page, timeoutMs) {
  const start = Date.now();
  let prev = await orientation(page);
  let total = 0;
  let stillCount = 0;
  let cur = prev;
  while (Date.now() - start < timeoutMs) {
    await page.waitForTimeout(250);
    cur = await orientation(page);
    const dLon = Math.abs(wrapDelta(cur.lon, prev.lon));
    const dLat = Math.abs(cur.lat - prev.lat);
    total += dLon + dLat;
    if (dLon < 0.2 && dLat < 0.2) {
      stillCount += 1;
      if (stillCount >= 2) return { total, lon: cur.lon, lat: cur.lat, waitedMs: Date.now() - start, settled: true };
    } else {
      stillCount = 0;
    }
    prev = cur;
  }
  return { total, lon: cur.lon, lat: cur.lat, waitedMs: timeoutMs, settled: false };
}

/**
 * Dense 60fps-cadence pointer stream dispatched as real PointerEvents on
 * the globe element. Under software GL a physical CDP mouse stream is
 * throttled to the render cadence, which starves the 100ms velocity
 * sampler; this drives the same handler code paths at a realistic
 * pointermove cadence so the release-velocity math is what gets measured.
 */
async function syntheticFlick(page, from, dx, dy) {
  await page.evaluate(async ({ x, y, dx: ddx, dy: ddy }) => {
    const el = document.querySelector('.gi-home-art');
    const fire = (type, cx, cy) => el.dispatchEvent(new PointerEvent(type, {
      pointerId: 42, clientX: cx, clientY: cy, button: 0, bubbles: true, cancelable: true,
    }));
    fire('pointerdown', x, y);
    const steps = 16;
    for (let i = 1; i <= steps; i += 1) {
      fire('pointermove', x + (ddx * i) / steps, y + (ddy * i) / steps);
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
    fire('pointerup', x + ddx, y + ddy);
  }, { x: from.x, y: from.y, dx, dy });
}

async function centreOf(page, selector) {
  const box = await page.locator(selector).boundingBox();
  if (!box) throw new Error(`no box for ${selector}`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Pointer drag with per-step pauses, so velocity sampling sees real timing. */
async function dragWithPauses(page, from, dx, dy, { stepPx = 25, delayMs = 30 } = {}) {
  const steps = Math.max(2, Math.round(Math.hypot(dx, dy) / stepPx));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= steps; i += 1) {
    await page.mouse.move(from.x + (dx * i) / steps, from.y + (dy * i) / steps);
    await page.waitForTimeout(delayMs);
  }
}

async function pressHome(page) {
  await page.locator('.gi-home-art').focus();
  await page.keyboard.press('Home');
  return waitStable(page);
}

async function gotoLiveGlobe(page, url) {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60000 });
  await page.waitForFunction(
    () => document.querySelector('.gi-home-art')?.classList.contains('is-live'),
    null,
    { timeout: 60000 },
  );
  await page.waitForTimeout(900);
}

async function desktop(browser) {
  console.log('\n[1440x900 desktop]');
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    colorScheme: 'dark',
  });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Page.enable');
  await gotoLiveGlobe(page, `${BASE}/zh`);

  const c = await globeCentre(page);
  console.log(`  disc centre (${c.x.toFixed(0)}, ${c.y.toFixed(0)}), diameter ${c.w.toFixed(0)}px`);

  // Resting state: Asia-facing, and it does not drift on its own.
  const o0 = await orientation(page);
  await page.waitForTimeout(1000);
  const o0b = await orientation(page);
  measure('default view faces Asia and holds still', Math.abs(o0.lon - 105) <= 1 && Math.abs(o0.lat - 20) <= 1, `lon0=${o0.lon} lat0=${o0.lat}`);
  measure('no auto-rotation at rest', Math.abs(wrapDelta(o0b.lon, o0.lon)) < 0.5 && Math.abs(o0b.lat - o0.lat) < 0.5, `drift over 1s = ${wrapDelta(o0b.lon, o0.lon).toFixed(2)}°`);

  // Discoverability: grab cursor, touch-action none, hint on hover.
  const styles = await page.evaluate(() => {
    const el = document.querySelector('.gi-home-art');
    const cs = getComputedStyle(el);
    return { cursor: cs.cursor, touchAction: cs.touchAction, userSelect: cs.userSelect };
  });
  measure('grab cursor on the globe', styles.cursor === 'grab', styles.cursor);
  measure('touch-action none scoped to the globe', styles.touchAction === 'none', styles.touchAction);
  await page.mouse.move(c.x, c.y);
  await page.waitForTimeout(350);
  const hintOpacity = await page.evaluate(() =>
    getComputedStyle(document.querySelector('.gi-home-hint')).opacity);
  measure('drag hint visible on hover', Number(hintOpacity) > 0.9, `opacity=${hintOpacity}`);
  const hintText = await page.locator('.gi-home-hint').innerText();
  measure('hint copy', /拖动旋转/.test(hintText) && /点地区/.test(hintText), hintText.trim());

  await shot(page, session, 'round7-default-zh-1440x900.png', () => reloadLive(page));

  // 1: 300px drag from the centre with a real mouse stream.
  const before = await orientation(page);
  await dragWithPauses(page, c, 300, 0, { stepPx: 30, delayMs: 20 });
  await page.mouse.up();
  await page.waitForTimeout(80);
  const atRelease = await orientation(page);
  const dragTurn = Math.abs(wrapDelta(atRelease.lon, before.lon));
  measure('300px drag turns the view >= 70°', dragTurn >= 70, `${dragTurn.toFixed(1)}° (expect ~79° pure drag + a little glide)`);

  // The same flick's glide under software GL is cadence-limited (real
  // pointermove events arrive at render rate, starving the 100ms sampler),
  // so it is reported, not asserted. The asserted glide measurement below
  // uses a dense pointer stream (see syntheticFlick).
  const realGlide = await trackGlide(page, 4000);
  console.log(`  real-mouse flick glide (informational): ${realGlide.total.toFixed(1)}° over ${(realGlide.waitedMs / 1000).toFixed(1)}s, settled=${realGlide.settled}`);

  // 2 + 3 (flick variant): dense-cadence flick, glide, stop, then hold.
  await pressHome(page);
  await syntheticFlick(page, { x: c.x - 80, y: c.y + 30 }, 160, 0);
  await page.waitForTimeout(120);
  const flickRelease = await orientation(page);
  const glideTrack = await trackGlide(page, 60000);
  measure('inertia glide after release >= 15°', glideTrack.total >= 15, `${glideTrack.total.toFixed(1)}° travelled after release (lon ${flickRelease.lon} -> ${glideTrack.lon}), stopped after ${(glideTrack.waitedMs / 1000).toFixed(1)}s`);
  measure('globe actually stops after the glide', glideTrack.settled, `settled=${glideTrack.settled}`);
  await page.waitForTimeout(1000);
  const later = await orientation(page);
  measure('settled view unchanged after 1s (no drift back)', Math.abs(wrapDelta(later.lon, glideTrack.lon)) < 0.5 && Math.abs(later.lat - glideTrack.lat) < 0.5, `lon ${glideTrack.lon} -> ${later.lon}`);

  // 4: vertical clamps.
  const home1 = await pressHome(page);
  measure('Home returns to Asia', Math.abs(wrapDelta(home1.lon, 105)) <= 2 && Math.abs(home1.lat - 20) <= 2, `lon=${home1.lon} lat=${home1.lat}`);
  await dragWithPauses(page, c, 0, 500, { stepPx: 50, delayMs: 15 });
  await page.waitForTimeout(250); // hold still: no inertia on release
  await page.mouse.up();
  await page.waitForTimeout(300);
  let ov = await orientation(page);
  measure('vertical drag clamps at +85°', ov.lat >= 84.9 && ov.lat <= 85, `lat=${ov.lat}`);
  for (let i = 0; i < 3 && ov.lat > -84.9; i += 1) {
    await dragWithPauses(page, { x: c.x, y: c.y + 30 }, 0, -350, { stepPx: 50, delayMs: 15 });
    await page.waitForTimeout(250);
    await page.mouse.up();
    await page.waitForTimeout(300);
    ov = await orientation(page);
  }
  measure('vertical drag clamps at -85° (no flip)', ov.lat <= -84.9 && ov.lat >= -85, `lat=${ov.lat}`);

  // 3 (slow variant) + Pacific screenshot: drag to a non-preset angle, hold, release.
  await pressHome(page);
  const pacStart = { x: c.x - 120, y: c.y + 40 };
  await dragWithPauses(page, pacStart, -400, 0, { stepPx: 50, delayMs: 40 });
  await page.waitForTimeout(250);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const pac = await orientation(page);
  const pacExpect = wrapDelta(105 + 400 * (180 / c.w), 0);
  measure('slow drag lands at an arbitrary angle (Pacific)', Math.abs(wrapDelta(pac.lon, pacExpect)) <= 8, `lon=${pac.lon} (expected ~${pacExpect.toFixed(1)}), lat=${pac.lat}`);
  await page.waitForTimeout(1000);
  const pacLater = await orientation(page);
  measure('arbitrary angle holds still for 1s', Math.abs(wrapDelta(pacLater.lon, pac.lon)) < 0.5, `lon ${pac.lon} -> ${pacLater.lon}`);
  const frontDots = await page.evaluate(() =>
    [...document.querySelectorAll('.gi-home-heat-dot')].filter((el) => !el.classList.contains('is-far') && getComputedStyle(el).display !== 'none').map((el) => el.dataset.region));
  console.log(`  front-facing hotspots at Pacific view: ${frontDots.join(', ') || '(none)'}`);
  await shot(page, session, 'round7-pacific-zh-1440x900.png', async () => {
    await reloadLive(page);
    await page.locator('.gi-home-art').focus();
    await page.keyboard.press('Home');
    await waitStable(page);
    for (let i = 0; i < 7; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await page.waitForTimeout(500);
    await page.evaluate(() => document.activeElement?.blur());
  });

  // 5: Europe centres, then dragging away keeps the selection and panel.
  await pressHome(page);
  const europeDot = page.locator('.gi-home-heat-dot[data-region="europe"]');
  try {
    await europeDot.click({ timeout: 15000 });
  } catch {
    await page.evaluate(() => document.querySelector('.gi-home-heat-dot[data-region="europe"]')?.click());
  }
  let centred = null;
  for (let i = 0; i < 32; i += 1) {
    const [dotC, globeC] = await Promise.all([centreOf(page, '.gi-home-heat-dot[data-region="europe"]'), globeCentre(page)]);
    centred = { dx: dotC.x - globeC.x, dy: dotC.y - globeC.y };
    if (Math.abs(centred.dx) <= 5 && Math.abs(centred.dy) <= 5) break;
    await page.waitForTimeout(200);
  }
  measure('Europe dot centred on the disc (<= 5px)', Math.abs(centred.dx) <= 5 && Math.abs(centred.dy) <= 5, `dx=${centred.dx.toFixed(1)}px dy=${centred.dy.toFixed(1)}px`);
  const euroPanel = await page.locator('.gi-home-heat-region h3').innerText().catch(() => '');
  measure('Europe panel selected', /Europe|欧洲/.test(euroPanel), euroPanel.trim());
  await shot(page, session, 'round7-europe-zh-1440x900.png', async () => {
    await reloadLive(page);
    await page.evaluate(() => document.querySelector('.gi-home-heat-dot[data-region="europe"]')?.click());
    for (let i = 0; i < 32; i += 1) {
      const [dotC, globeC] = await Promise.all([centreOf(page, '.gi-home-heat-dot[data-region="europe"]'), globeCentre(page)]);
      if (Math.abs(dotC.x - globeC.x) <= 5 && Math.abs(dotC.y - globeC.y) <= 5) break;
      await page.waitForTimeout(200);
    }
  });

  const euroLon = (await orientation(page)).lon;
  await dragWithPauses(page, { x: c.x + 90, y: c.y + 40 }, 200, 0, { stepPx: 40, delayMs: 20 });
  await page.waitForTimeout(200);
  await page.mouse.up();
  await page.waitForTimeout(300);
  const afterDrag = await orientation(page);
  const freeTurn = Math.abs(wrapDelta(afterDrag.lon, euroLon));
  measure('200px drag after centring still turns freely', freeTurn >= 40, `${freeTurn.toFixed(1)}° from lon ${euroLon}`);
  const stillEuro = await page.evaluate(() =>
    document.querySelector('.gi-home-heat-dot[data-region="europe"]')?.getAttribute('aria-pressed'));
  const panelStill = await page.locator('.gi-home-heat-region h3').innerText().catch(() => '');
  measure('selection + panel survive dragging away', stillEuro === 'true' && /Europe|欧洲/.test(panelStill), `pressed=${stillEuro}, panel=${panelStill.trim()}`);

  // Keyboard: 5° steps, Shift = 15°, Home = Asia.
  await page.locator('.gi-home-art').focus();
  await page.keyboard.press('Home');
  await waitStable(page);
  const kb0 = await orientation(page);
  await page.keyboard.press('ArrowRight');
  await page.waitForTimeout(250);
  const kb1 = await orientation(page);
  measure('ArrowRight steps 5°', Math.abs(wrapDelta(kb1.lon, kb0.lon) + 5) <= 1.5, `lon ${kb0.lon} -> ${kb1.lon}`);
  await page.keyboard.press('Shift+ArrowLeft');
  await page.waitForTimeout(250);
  const kb2 = await orientation(page);
  measure('Shift+ArrowLeft steps 15°', Math.abs(wrapDelta(kb2.lon, kb1.lon) - 15) <= 1.5, `lon ${kb1.lon} -> ${kb2.lon}`);
  await page.keyboard.press('ArrowDown');
  await page.waitForTimeout(250);
  const kb3 = await orientation(page);
  measure('ArrowDown steps latitude 5°', Math.abs(kb3.lat - kb2.lat - 5) <= 1.5, `lat ${kb2.lat} -> ${kb3.lat}`);
  await page.keyboard.press('Home');
  await waitStable(page);
  const kb4 = await orientation(page);
  measure('Home key returns to Asia front', Math.abs(wrapDelta(kb4.lon, 105)) <= 2 && Math.abs(kb4.lat - 20) <= 2, `lon=${kb4.lon} lat=${kb4.lat}`);
  await page.evaluate(() => document.activeElement?.blur());

  await context.close();
}

async function mobile(browser) {
  console.log('\n[390x844 mobile]');
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    colorScheme: 'dark',
    isMobile: true,
    hasTouch: true,
  });
  const page = await context.newPage();
  const session = await context.newCDPSession(page);
  await session.send('Page.enable');
  await gotoLiveGlobe(page, `${BASE}/zh`);

  const hintOpacity = await page.evaluate(() =>
    getComputedStyle(document.querySelector('.gi-home-hint')).opacity);
  measure('drag hint permanently visible on mobile', Number(hintOpacity) > 0.9, `opacity=${hintOpacity}`);

  await shot(page, session, 'round7-default-zh-390x844.png', () => reloadLive(page));

  // Touch drag attempt on the exposed disc (right of the copy block):
  // printed for the record; the copy/panels stack above the backdrop
  // globe, so this is expected to be a no-op in the shipped layout.
  const touchFrom = await orientation(page);
  await session.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: 330, y: 190, id: 1 }],
  });
  for (let i = 1; i <= 6; i += 1) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: 330 - i * 20, y: 190, id: 1 }],
    });
    await page.waitForTimeout(40);
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(400);
  const touchAfter = await orientation(page);
  console.log(`  touch drag probe: lon ${touchFrom.lon} -> ${touchAfter.lon} (backdrop globe under copy stack)`);

  // Pacific via keyboard (focus works the same at this viewport).
  await page.evaluate(() => document.querySelector('.gi-home-art')?.focus());
  await page.keyboard.press('Home');
  await page.waitForTimeout(900);
  for (let i = 0; i < 7; i += 1) await page.keyboard.press('Shift+ArrowLeft');
  await page.waitForTimeout(400);
  const pac = await orientation(page);
  measure('mobile keyboard turns to Pacific', Math.abs(wrapDelta(pac.lon, -150)) <= 6, `lon=${pac.lon} (expected ~-150)`);
  await page.evaluate(() => document.activeElement?.blur());
  await shot(page, session, 'round7-pacific-zh-390x844.png', async () => {
    await reloadLive(page);
    await page.evaluate(() => document.querySelector('.gi-home-art')?.focus());
    await page.keyboard.press('Home');
    await page.waitForTimeout(900);
    for (let i = 0; i < 7; i += 1) await page.keyboard.press('Shift+ArrowLeft');
    await page.waitForTimeout(400);
    await page.evaluate(() => document.activeElement?.blur());
  });

  // Europe chip selects and the globe turns behind the copy.
  await page.locator('.gi-home-heat-dot[data-region="europe"]').click({ timeout: 15000 }).catch(async () => {
    await page.evaluate(() => document.querySelector('.gi-home-heat-dot[data-region="europe"]')?.click());
  });
  await page.waitForTimeout(1200);
  const euro = await orientation(page);
  const pressed = await page.evaluate(() =>
    document.querySelector('.gi-home-heat-dot[data-region="europe"]')?.getAttribute('aria-pressed'));
  measure('mobile Europe chip centres the globe', pressed === 'true' && Math.abs(wrapDelta(euro.lon, 10)) <= 6, `lon=${euro.lon} pressed=${pressed}`);
  await shot(page, session, 'round7-europe-zh-390x844.png', async () => {
    await reloadLive(page);
    await page.evaluate(() => document.querySelector('.gi-home-heat-dot[data-region="europe"]')?.click());
    await page.waitForTimeout(1200);
  });

  await context.close();
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'],
  });
  try {
    await desktop(browser);
    await mobile(browser);
  } finally {
    await browser.close();
  }
  console.log(`\nglobe-spin probe: ${failures === 0 ? 'OK' : `${failures} FAILURE(S)`}`);
  if (failures) process.exit(1);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
