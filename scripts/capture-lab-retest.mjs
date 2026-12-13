/**
 * Blind-retest capture for the lab visual plan (acceptance 5). Real pointer drags, read-only test bridge.
 * Frames land in <outDir> with a manifest (file + note); freezing the key and scrambling happens at
 * review time (minigame-craft blind-read), not here.
 *
 * Shot list (matches the acceptance-5 answer-sheet accounting, 12+2+2+8+7+1 = 32 sheets):
 *   goal contrast (12 sheets from 6 images): lab-01 build notext, variant a | b, at 1280x800 and
 *     390x844; lab-04 build notext, variant a | b, at 1366x768 — 2 reviewers per image;
 *   baseline (2): lab-01 build notext with the goal strip hidden (`labgoal=none`), 1280x800;
 *   core contrast (2): lab-08 build notext, both variants at 1280x800, chosen version is reviewed;
 *   identity contrast (8 sheets from 4+ images): clash frames notext, normal vs `labswap`
 *     (opening + mid-flight; at least one fling frame per pair), desktop and phone;
 *   real scenes (7): the same seven scenes as the previous retest — build lab-01 desktop (fresh /
 *     anvil), build lab-08 desktop, build lab-01 with anvil on the phone, clash opening / failed /
 *     late desktop, late phone cleared run (the s08 frame is the same cadence, sample 07);
 *   interface reader (1): the full build page with every text visible, 1280x800.
 * Usage: node scripts/capture-lab-retest.mjs <outDir>
 */
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
const REPO = new URL('..', import.meta.url).pathname;
const require = createRequire(`${REPO}package.json`);
const { chromium } = require('playwright');

const OUT = process.argv[2];
if (!OUT) {
  console.error('usage: node scripts/capture-lab-retest.mjs <outDir>');
  process.exit(2);
}
mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.E2E_PORT || 5241);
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

const manifest = [];
async function session(label, viewport, touch, url, plan) {
  const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage();
  const cdp = touch ? await ctx.newCDPSession(page) : null;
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
  const shot = async (name, note) => {
    const file = `${label}-${name}.png`;
    await page.screenshot({ path: `${OUT}/${file}` });
    manifest.push({ file, label, note, viewport: `${viewport.width}x${viewport.height}`, url });
  };
  async function drag(from, to) {
    if (!touch) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
      await page.mouse.up();
    } else {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
      for (let i = 1; i <= 12; i++)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await sleep(400);
  }
  const tapDom = async (sel) => {
    const el = page.locator(sel).first();
    await el.waitFor({ state: 'visible', timeout: 10000 });
    if (touch) {
      const b = await el.boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    } else await el.click();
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
    await sleep(800);
  };
  /** Fixed-interval clash sampling (400 ms wall clock), like the previous round. */
  async function launchAndSample(tag, stopAt) {
    await tapDom('.lab-bar [data-act="launch"]');
    const t0 = Date.now();
    let i = 0;
    while ((await st()).view !== 'result' && i < 40) {
      const due = t0 + 400 * (i + 1);
      await sleep(Math.max(0, due - Date.now()));
      if ((await st()).view === 'result') break;
      await shot(`${tag}-clash-${String(i).padStart(2, '0')}`, `${tag} clash sample ${i} (~${(0.4 * (i + 1)).toFixed(1)}s)`);
      i++;
      if (stopAt && i >= stopAt) break;
    }
    await waitFor(async () => (await st()).view === 'result', 30000);
    await sleep(700);
    await shot(`${tag}-result`, `${tag} result panel`);
  }

  await page.goto(url);
  await waitFor(async () => (await page.evaluate(() => window.__RIG0_TEST__?.getView?.())) === 'orders');
  await sleep(800);
  await plan({ shot, install, openOrder, launchAndSample, tapDom, st, pts, waitFor });
  await browser.close();
}

const NOTEXT = '&labnotext=1';
const u = (extra) => `${BASE}/?lab=1&test=1&seed=7&lang=zh${extra}`;

// ---- goal contrast + baseline (wordless build pages) -------------------------------------------
await session('goal-a-desk', { width: 1280, height: 800 }, false, u(`${NOTEXT}`), async ({ shot, openOrder }) => {
  await openOrder('lab-01');
  await shot('l1-build-a', 'goal contrast: lab-01 build, variant a (two-panel)');
});
await session('goal-b-desk', { width: 1280, height: 800 }, false, u(`${NOTEXT}&labgoal=b`), async ({ shot, openOrder }) => {
  await openOrder('lab-01');
  await shot('l1-build-b', 'goal contrast: lab-01 build, variant b (about-to-tip)');
});
await session('goal-none-desk', { width: 1280, height: 800 }, false, u(`${NOTEXT}&labgoal=none`), async ({ shot, openOrder }) => {
  await openOrder('lab-01');
  await shot('l1-build-none', 'baseline: lab-01 build, goal strip hidden');
});
await session('goal-a-phone', { width: 390, height: 844 }, true, u(`${NOTEXT}`), async ({ shot, openOrder }) => {
  await openOrder('lab-01');
  await shot('l1-build-a', 'goal contrast: lab-01 build phone, variant a');
});
await session('goal-b-phone', { width: 390, height: 844 }, true, u(`${NOTEXT}&labgoal=b`), async ({ shot, openOrder }) => {
  await openOrder('lab-01');
  await shot('l1-build-b', 'goal contrast: lab-01 build phone, variant b');
});
await session('goal-wide', { width: 1366, height: 768 }, false, u(`${NOTEXT}`), async ({ shot, openOrder }) => {
  await openOrder('lab-04');
  await shot('l4-build-a', 'goal contrast: lab-04 build wide, variant a');
});
await session('goal-wide-b', { width: 1366, height: 768 }, false, u(`${NOTEXT}&labgoal=b`), async ({ shot, openOrder }) => {
  await openOrder('lab-04');
  await shot('l4-build-b', 'goal contrast: lab-04 build wide, variant b');
});

// ---- core contrast (both variants; the chosen one gets reviewed) --------------------------------
await session('core-a', { width: 1280, height: 800 }, false, u(`${NOTEXT}`), async ({ shot, openOrder }) => {
  await openOrder('lab-08');
  await shot('l8-build-a', 'core contrast: lab-08 build, variant a');
});
await session('core-b', { width: 1280, height: 800 }, false, u(`${NOTEXT}&labgoal=b`), async ({ shot, openOrder }) => {
  await openOrder('lab-08');
  await shot('l8-build-b', 'core contrast: lab-08 build, variant b');
});

// ---- identity contrast: clash frames, normal vs swapped (wordless) ------------------------------
await session('id-norm-desk', { width: 1280, height: 800 }, false, u(`${NOTEXT}`), async ({ shot, install, openOrder, launchAndSample }) => {
  await openOrder('lab-01');
  await install('anvil', 'front');
  await install('rocket', 'back');
  await launchAndSample('win'); // sample 00-01 = opening, mid samples carry the fling frames
});
await session('id-swap-desk', { width: 1280, height: 800 }, false, u(`${NOTEXT}&labswap=1`), async ({ shot, install, openOrder, launchAndSample }) => {
  await openOrder('lab-01');
  await install('anvil', 'front');
  await install('rocket', 'back');
  await launchAndSample('swap');
});
await session('id-norm-phone', { width: 390, height: 844 }, true, u(`${NOTEXT}`), async ({ shot, install, openOrder, launchAndSample }) => {
  await openOrder('lab-01');
  await install('anvil', 'front');
  await install('rocket', 'back');
  await launchAndSample('win', 9); // sample 07 is the s08-equivalent same-cadence frame
});
await session('id-swap-phone', { width: 390, height: 844 }, true, u(`${NOTEXT}&labswap=1`), async ({ shot, install, openOrder, launchAndSample }) => {
  await openOrder('lab-01');
  await install('anvil', 'front');
  await install('rocket', 'back');
  await launchAndSample('swap', 9);
});

// ---- real scenes (text on), the seven from the previous round -----------------------------------
await session('real-desk', { width: 1280, height: 800 }, false, u(''), async ({ shot, install, openOrder, launchAndSample, tapDom }) => {
  await openOrder('lab-01');
  await shot('s06-l1-build-fresh', 'real: order 1 build, nothing installed');
  await install('anvil', 'front');
  await shot('s05pre-l1-build-anvil', 'real: order 1 build, anvil installed');
  await launchAndSample('s05-fail'); // opening + failed run
  await tapDom('.lab-result [data-act="again"]');
  await install('rocket', 'back');
  await launchAndSample('s11-win'); // late samples = the "after the banner" scenes
  await openOrder('lab-08');
  await shot('s03-l8-build', 'real: order 8 build');
});
await session('real-phone', { width: 390, height: 844 }, true, u(''), async ({ shot, install, openOrder, launchAndSample }) => {
  await openOrder('lab-01');
  await install('anvil', 'front');
  await shot('s09-l1-build-anvil-phone', 'real: order 1 with the anvil, phone');
  await install('rocket', 'back');
  await launchAndSample('s08-win', 9); // sample 07 = the s08 same-frame prediction check
});

// ---- interface reader (everything visible) -------------------------------------------------------
await session('reader-desk', { width: 1280, height: 800 }, false, u(''), async ({ shot, install, openOrder }) => {
  await openOrder('lab-01');
  await install('anvil', 'front');
  await shot('reader-l1-build', 'interface reader: full build page with slot pips and brief');
});

writeFileSync(`${OUT}/manifest.json`, JSON.stringify(manifest, null, 1));
console.log(`captured ${manifest.length} frames → ${OUT}`);
process.exit(0);
