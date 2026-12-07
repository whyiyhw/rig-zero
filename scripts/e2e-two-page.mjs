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
  async function drag(from, to, holdMs = 0, beforeRelease = null) {
    if (!touch) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      if (holdMs) await sleep(holdMs);
      for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
      if (beforeRelease) await beforeRelease();
      await page.mouse.up();
    } else {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
      if (holdMs) await sleep(holdMs);
      for (let i = 1; i <= 12; i++)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 }] });
      if (beforeRelease) await beforeRelease();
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

  // Round 1: one spotlight target at a time (card -> tail socket -> red lever)
  let s = await st();
  let p = await pts();
  const uid = s.conveyor[0].uid;
  const guide = () => page.locator('.pb-coach__card').getAttribute('data-guide').catch(() => null);
  check(`${label}: guide step 1 = card`, (await guide()) === 'card');
  // first tap only previews
  await press(p.parts[uid], 60);
  check(`${label}: first tap previews, does not install`, (await page.locator('.pb-info__card--offer').count()) === 1 && !(await st()).build.loadout.back);
  const card = await page.locator('.pb-info__card--offer').innerText();
  check(`${label}: preview card shows effect, target slot, weight and durability`, /尾|back/i.test(card) && /kg/.test(card) && /耐久|\d/.test(card), card.replace(/\n/g, ' | ').slice(0, 90));
  await drag(p.parts[uid], p.slots.back, 0, async () => {
    check(`${label}: snap tag shows next to the socket mid-drag`, (await page.locator('.pb-slottag').count()) === 1, await page.locator('.pb-slottag').innerText().catch(() => ''));
  });
  s = await st();
  check(`${label}: R1 real drag installs rocket`, s.build.loadout.back === 'rocket');
  check(`${label}: guide step 3 = lever`, (await guide()) === 'lever');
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
  const banner = await page.locator('.pb-result__text').innerText();
  check(`${label}: round banner has the real round number (no {n})`, !/[{}]/.test(banner) && /1/.test(banner), banner);
  await tapDom('[data-act="returnPrep"]');
  check(`${label}: back to prep`, await waitFor(async () => (await view()) === 'prep' && (await st()).round === 2, 5000));
  check(`${label}: last round's combo layer is cleared`, (await page.locator('.pb-ticker__combo').textContent()) === '' && (await page.locator('.pb-ticker__joules').textContent()) === '');
  await sleep(900);

  // Round 2: briefing + single recommendation, preview-then-confirm, long-press, opponent preview
  s = await st();
  p = await pts();
  await shot('04-prep-r2');
  check(`${label}: R2 briefing names one threat and exactly one recommended card`, (await page.locator('.pb-coach__card[data-brief]').count()) === 1 && (await page.locator('.pb-chip--rec').count()) === 1);
  const chip = page.locator('.pb-chip').first();
  const cb = await chip.boundingBox();
  check(`${label}: stat chip >=44px tall`, cb && cb.height >= 44, JSON.stringify(cb));
  await tapDom('.pb-chip >> nth=0');
  check(`${label}: tapping a chip previews the card (stats visible, not installed)`, (await page.locator('.pb-info__card--offer').count()) === 1 && Object.keys((await st()).build.loadout).length === 1);
  await shot('05-info-card');
  await tapDom('[data-act="closePreview"]');
  check(`${label}: preview closes`, (await page.locator('.pb-info__card').count()) === 0);
  await press(p.parts[s.conveyor[0].uid], 700);
  check(`${label}: long-press on a belt card previews (and does not install)`, (await page.locator('.pb-info__card--offer').count()) === 1 && Object.keys((await st()).build.loadout).length === 1);
  await tapDom('[data-act="closePreview"]');
  // opponent preview
  await tapDom('[data-act="opponent"]');
  check(`${label}: opponent preview lists parts with stats`, (await page.locator('.pb-foe-part .pb-stat').count()) >= 4);
  await shot('06-opponent');
  await tapDom('[data-act="closeOverlay"]');
  // card hit areas are independent and >= 44px: tap each of the three cards once, a second tap installs only that one
  s = await st();
  p = await pts();
  const uids = s.conveyor.map((c) => c.uid);
  const xs = uids.map((u) => p.parts[u].x).sort((a, b) => a - b);
  check(`${label}: three card hit areas >=44px apart`, xs[1] - xs[0] >= 44 && xs[2] - xs[1] >= 44, JSON.stringify(xs));
  await press(p.parts[uids[1]], 60);
  check(`${label}: tapping the middle card previews that card only`, (await page.locator('.pb-info__card--offer').getAttribute('data-uid')) === uids[1]);
  await press(p.parts[uids[2]], 60);
  check(`${label}: tapping another card switches the preview`, (await page.locator('.pb-info__card--offer').getAttribute('data-uid')) === uids[2]);
  await tapDom('[data-act="confirmInstall"]');
  s = await st();
  check(`${label}: Install button confirms exactly the previewed card`, Object.keys(s.build.loadout).length === 2 && s.conveyor.length === 0, JSON.stringify(s.build.loadout));
  await sleep(300);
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
