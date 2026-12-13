/**
 * Record the animated goal panel as full-page MP4s for the goal-v2 blind retest (acceptance 5,
 * dynamic group). Burst-captures the live animation at 10 fps for two loops, then assembles with
 * ffmpeg — deterministic frame order, no webm quality surprises.
 *   - push-off order (lab-01): rocket + anvil build page
 *   - core order (lab-08): fresh build page
 * Full page 1280x800, no crop, no scale. Usage: node scripts/record-goal-anim.mjs <outDir>
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
const REPO = new URL('..', import.meta.url).pathname;
const require = createRequire(`${REPO}package.json`);
const { chromium } = require('playwright');

const OUT = process.argv[2];
if (!OUT) {
  console.error('usage: node scripts/record-goal-anim.mjs <outDir>');
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.E2E_PORT || 5245);
const BASE = `http://127.0.0.1:${PORT}`;
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { cwd: REPO, stdio: 'ignore' });
process.on('exit', () => server.kill('SIGTERM'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(BASE)).ok) break;
  } catch {}
  await sleep(500);
}
function findChromium() {
  const root = `${homedir()}/Library/Caches/ms-playwright`;
  for (const d of readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse()) {
    const app = `${root}/${d}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
    if (existsSync(app)) return app;
  }
}

const FPS = 10;
const LOOPS = 2;
const TOTAL_S = 3.6 * LOOPS; // two full loops of the timeline
const FRAMES = Math.round(TOTAL_S * FPS);

const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
const pts = () => page.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
const waitFor = async (fn, ms = 20000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return true;
    await sleep(100);
  }
  return false;
};
async function drag(from, to) {
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
  await page.mouse.up();
  await sleep(400);
}
const tapDom = async (sel) => {
  const el = page.locator(sel).first();
  await el.waitFor({ state: 'visible', timeout: 10000 });
  await el.click();
  await sleep(350);
};
async function install(part, slot) {
  for (let i = 0; i < 3 && !(await st()).conveyor.some((c) => c.part === part); i++) {
    await tapDom('.lab-bar [data-act="page"][data-arg="1"]');
    await sleep(500);
  }
  const p = await pts();
  await drag(p.parts[part], { x: p.slots[slot].x, y: p.slots[slot].y + (p.dragLift ?? 0) });
}
const openOrder = async (id) => {
  if ((await st()).view !== 'orders') await tapDom('.lab-top [data-act="orders"]');
  await tapDom(`[data-act="open"][data-arg="${id}"]`);
  await waitFor(async () => (await st()).view === 'build');
};

/** Burst-capture the live animation from its current phase and assemble an MP4. */
async function record(tag) {
  const dir = join(OUT, `frames-${tag}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < FRAMES; i++) {
    const due = Date.now() + 100;
    await page.screenshot({ path: join(dir, `f${String(i).padStart(3, '0')}.png`) });
    const rest = due - Date.now();
    if (rest > 0) await sleep(rest);
  }
  const mp4 = join(OUT, `${tag}.mp4`);
  const ff = spawn('ffmpeg', ['-y', '-framerate', String(FPS), '-i', join(dir, 'f%03d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', mp4], { stdio: 'ignore' });
  await new Promise((resolve) => ff.on('close', resolve));
  rmSync(dir, { recursive: true, force: true });
  console.log(`recorded ${mp4} (${FRAMES} frames @ ${FPS}fps)`);
}

await page.goto(`${BASE}/?lab=1&test=1&seed=7&lang=zh`);
await waitFor(async () => (await page.evaluate(() => window.__RIG0_TEST__?.getView?.())) === 'orders');
await openOrder('lab-01');
await sleep(600); // conveyor settles; the goal animation runs from the build render
await record('push-l1');
await install('rocket', 'back');
await install('anvil', 'front');
await tapDom('.lab-top [data-act="orders"]');
await openOrder('lab-08');
await sleep(600);
await record('core-l8');
await browser.close();

// narrow viewport (390x844): the push-off goal on the 420x132 composition
const bn = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const ctxN = await bn.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const pageN = await ctxN.newPage();
const cdpN = await ctxN.newCDPSession(pageN);
const stN = () => pageN.evaluate(() => window.__RIG0_TEST__.getStatus());
const ptsN = () => pageN.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
const waitN = async (fn, ms = 20000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return true;
    await sleep(100);
  }
  return false;
};
async function dragN(from, to) {
  await cdpN.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
  for (let i = 1; i <= 12; i++)
    await cdpN.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 }] });
  await cdpN.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(400);
}
const tapN = async (sel) => {
  const el = pageN.locator(sel).first();
  await el.waitFor({ state: 'visible', timeout: 10000 });
  const b = await el.boundingBox();
  await pageN.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
  await sleep(350);
};
const installN = async (part, slot) => {
  for (let i = 0; i < 3 && !(await stN()).conveyor.some((c) => c.part === part); i++) {
    await tapN('.lab-bar [data-act="page"][data-arg="1"]');
    await sleep(500);
  }
  const p = await ptsN();
  await dragN(p.parts[part], { x: p.slots[slot].x, y: p.slots[slot].y + (p.dragLift ?? 0) });
};
await pageN.goto(`${BASE}/?lab=1&test=1&seed=7&lang=zh`);
await waitN(async () => (await pageN.evaluate(() => window.__RIG0_TEST__?.getView?.())) === 'orders');
await tapN('[data-act="open"][data-arg="lab-01"]');
await waitN(async () => (await stN()).view === 'build');
await sleep(600);
// record the narrow goal animation (same burst/ffmpeg pipeline, reuse record() via a shim)
const recordN = async (tag) => {
  const dir = join(OUT, `frames-${tag}`);
  rmSync(dir, { recursive: true, force: true });
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < FRAMES; i++) {
    const due = Date.now() + 100;
    await pageN.screenshot({ path: join(dir, `f${String(i).padStart(3, '0')}.png`) });
    const rest = due - Date.now();
    if (rest > 0) await sleep(rest);
  }
  const mp4 = join(OUT, `${tag}.mp4`);
  const ff = spawn('ffmpeg', ['-y', '-framerate', String(FPS), '-i', join(dir, 'f%03d.png'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '23', mp4], { stdio: 'ignore' });
  await new Promise((resolve) => ff.on('close', resolve));
  rmSync(dir, { recursive: true, force: true });
  console.log(`recorded ${mp4} (${FRAMES} frames @ ${FPS}fps)`);
};
await recordN('push-narrow');
await bn.close();
process.exit(0);
