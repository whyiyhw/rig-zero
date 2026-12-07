/**
 * Two-page flow e2e (prep page <-> battle page) with REAL pointer gestures.
 *   desktop 1280x800: page.mouse drag   |   mobile 390x844 / 360x740: CDP touch drag
 * Only reads `window.__RIG0_TEST__` (getStatus / getScreenPoints / getView ...); never calls core.
 * Usage: node scripts/e2e-two-page.mjs [outDir]    (starts its own vite dev server)
 */
import { spawn } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';

// Fall back to any installed Chromium when the exact revision for this playwright build is absent.
function findChromium() {
  if (process.env.CHROMIUM_PATH) return process.env.CHROMIUM_PATH;
  const root = `${homedir()}/Library/Caches/ms-playwright`;
  if (!existsSync(root)) return undefined;
  const dirs = readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const d of dirs) {
    const app = `${root}/${d}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
    if (existsSync(app)) return app;
  }
  return undefined;
}

const OUT = process.argv[2] || 'docs/screenshots/c_t4ebcf';
mkdirSync(OUT, { recursive: true });
const PORT = 5199;
const BASE = `http://127.0.0.1:${PORT}`;

const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' });
const stop = () => server.kill('SIGTERM');
process.on('exit', stop);
for (let i = 0; i < 60; i++) {
  try {
    if ((await fetch(BASE)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 500));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${extra ? '  ' + extra : ''}`);
  if (!ok) failures++;
};

async function run(label, viewport, touch) {
  const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const cdp = touch ? await ctx.newCDPSession(page) : null;

  const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
  const pts = () => page.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
  const view = () => page.evaluate(() => window.__RIG0_TEST__.getView());
  const shot = (n) => page.screenshot({ path: `${OUT}/${label}-${n}.png` });
  const waitFor = async (fn, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await fn()) return true;
      await sleep(120);
    }
    return false;
  };

  // real pointer drag: mouse on desktop, CDP touch events on mobile (both produce Pointer Events)
  async function drag(from, to, holdMs = 0) {
    if (!touch) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      if (holdMs) await sleep(holdMs);
      for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
      await page.mouse.up();
    } else {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
      if (holdMs) await sleep(holdMs);
      for (let i = 1; i <= 12; i++)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await sleep(250);
  }
  async function press(p, holdMs) {
    if (!touch) {
      await page.mouse.move(p.x, p.y);
      await page.mouse.down();
      await sleep(holdMs);
      await page.mouse.up();
    } else {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: p.x, y: p.y }] });
      await sleep(holdMs);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await sleep(250);
  }
  const tapDom = async (sel) => {
    const el = page.locator(sel).first();
    if (touch) {
      const b = await el.boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    } else await el.click();
    await sleep(250);
  };

  await page.goto(`${BASE}/?test=1&seed=7&lang=zh`);
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  check(`${label}: starts on prep page`, (await view()) === 'prep');
  await shot('01-prep-r1');

  // Round 1: drag the starter card onto the back socket
  let s = await st();
  let p = await pts();
  const uid = s.conveyor[0].uid;
  await drag(p.parts[uid], p.slots.back);
  s = await st();
  check(`${label}: R1 real drag installs rocket`, s.build.loadout.back === 'rocket');
  const startBtn = page.locator('.pb-bar__go');
  const sb = await startBtn.boundingBox();
  check(`${label}: start button in thumb zone (bottom, >=44px)`, sb.height >= 44 && sb.y + sb.height > viewport.height - 100, JSON.stringify(sb));

  await tapDom('.pb-bar__go');
  check(`${label}: tapping start switches to battle page`, await waitFor(async () => (await view()) === 'battle', 5000));
  await sleep(1200);
  await shot('02-battle-r1');
  check(`${label}: battle ends -> result panel`, await waitFor(async () => (await st()).phase === 'roundEnd'));
  await sleep(500);
  await shot('03-result-r1');
  await tapDom('[data-act="returnPrep"]');
  check(`${label}: back to prep`, await waitFor(async () => (await view()) === 'prep' && (await st()).round === 2, 5000));
  await sleep(900);

  // Round 2: chips + long-press + inspect mode (part stats must be visible without hover)
  s = await st();
  p = await pts();
  await shot('04-prep-r2');
  const chip = page.locator('.pb-chip').first();
  const cb = await chip.boundingBox();
  check(`${label}: stat chip >=44px tall`, cb && cb.height >= 44, JSON.stringify(cb));
  await tapDom('.pb-chip');
  check(`${label}: tapping a chip opens the part info card`, (await page.locator('.pb-info__card .pb-stat').count()) === 4);
  await shot('05-info-card');
  await tapDom('[data-act="closeInfo"]');
  check(`${label}: info card closes`, (await page.locator('.pb-info__card').count()) === 0);
  await press(p.parts[s.conveyor[0].uid], 700);
  check(`${label}: long-press on a belt card opens info (and does not install)`, (await page.locator('.pb-info__card').count()) === 1 && Object.keys((await st()).build.loadout).length === 1);
  await page.mouse.click(5, 5).catch(() => {});
  await tapDom('[data-act="inspect"]');
  await page.evaluate(() => 0);
  s = await st();
  p = await pts();
  await press(p.parts[s.conveyor[0].uid], 60);
  check(`${label}: inspect mode tap shows info instead of installing`, Object.keys((await st()).build.loadout).length === 1 && (await page.locator('.pb-info__card').count()) === 1);
  await tapDom('[data-act="inspect"]');
  if (await page.locator('[data-act="closeInfo"]').count()) await tapDom('[data-act="closeInfo"]');
  // opponent preview
  await tapDom('[data-act="opponent"]');
  check(`${label}: opponent preview lists parts with stats`, (await page.locator('.pb-foe-part .pb-stat').count()) >= 4);
  await shot('06-opponent');
  await tapDom('[data-act="closeOverlay"]');

  // real drag install onto a free socket
  s = await st();
  p = await pts();
  const target = s.unlockedSlots.find((x) => !s.build.loadout[x] && x !== 'back') ?? 'front';
  await drag(p.parts[s.conveyor[0].uid], p.slots[target]);
  s = await st();
  check(`${label}: R2 real drag installs second part`, Object.keys(s.build.loadout).length === 2, JSON.stringify(s.build.loadout));
  // re-arrange: drag installed part onto another socket
  await shot('07-prep-armed');
  await tapDom('.pb-bar__go');
  await waitFor(async () => (await st()).phase === 'roundEnd');
  await sleep(500);
  await shot('08-result-r2');
  await tapDom('[data-act="returnPrep"]');
  await waitFor(async () => (await view()) === 'prep');
  // modals: menu -> codex / garage open and close
  await tapDom('[data-act="menu"]');
  await shot('09-menu');
  await tapDom('[data-act="codex"]');
  await sleep(300);
  await shot('10-codex');
  check(`${label}: codex modal opens`, await page.evaluate(() => window.__RIG0_TEST__.isModalOpen()));
  const closeBtn = page.locator('.pb-modal--codex [data-act="close"], .pb-modal--codex [data-act="closeCodex"], .pb-modal--open [data-act="close"]').first();
  if (await closeBtn.count()) await closeBtn.click().catch(() => {});
  await sleep(200);
  check(`${label}: no horizontal scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}

try {
  await run('desktop', { width: 1280, height: 800 }, false);
  await run('m390', { width: 390, height: 844 }, true);
  await run('m360', { width: 360, height: 740 }, true);
} finally {
  stop();
}
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
