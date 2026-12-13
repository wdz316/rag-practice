#!/usr/bin/env node
/**
 * Compose docs/screenshots/round8-before-after.png: the round-6 default
 * first screen beside the round-8 graphite first screen, each scaled to
 * 720px wide with a caption label. Run node scripts/round8-shots.cjs
 * first so the "after" capture exists.
 */

const fs = require('node:fs');
const path = require('node:path');
const { createCanvas, loadImage } = require('@napi-rs/canvas');

const SHOTS = path.resolve(__dirname, '..', 'docs', 'screenshots');

async function main() {
  const beforePath = path.join(SHOTS, 'round6-default-zh-1440x900.png');
  const afterPath = path.join(SHOTS, 'round8-default-zh-1440x900.png');
  if (!fs.existsSync(beforePath)) throw new Error(`missing ${beforePath}`);
  if (!fs.existsSync(afterPath)) throw new Error(`missing ${afterPath} (run round8-shots.cjs first)`);

  const [before, after] = await Promise.all([loadImage(beforePath), loadImage(afterPath)]);
  const W = 720;
  const H = Math.round((W * before.height) / before.width);
  const LABEL = 34;
  const GAP = 16;
  const canvas = createCanvas(W * 2 + GAP + 32, H + LABEL + 32);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#101214';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const drawHalf = (img, x, label) => {
    ctx.drawImage(img, x, 16 + LABEL, W, H);
    ctx.fillStyle = '#8b9098';
    ctx.font = '500 15px sans-serif';
    ctx.fillText(label, x, 16 + 20);
  };
  drawHalf(before, 16, 'Before — round 6 (cyber-neon)');
  drawHalf(after, 16 + W + GAP, 'After — round 8 (graphite HUD)');

  const out = path.join(SHOTS, 'round8-before-after.png');
  fs.writeFileSync(out, canvas.toBuffer('image/png'));
  console.log(`saved ${path.basename(out)} (${canvas.width}x${canvas.height})`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
