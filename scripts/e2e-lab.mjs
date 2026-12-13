/**
 * Crash lab e2e (`?lab=1&test=1&seed=7`) with REAL pointer gestures: desktop mouse and phone touch.
 * Only reads `window.__RIG0_TEST__` (getStatus / getScreenPoints / getExport); never calls core.
 *   - order 1: drag rocket + anvil onto the machine, tap the DOM launch button, the order clears (★1);
 *     the build page has the wordless goal picture and one row per star; the clash opens with
 *     "your car / rival" tags over the right cars and a watching banner (faded by ~2.3 s), a tap on
 *     the stage pops the "no controls" bubble, none of them overlap; the result lights its star rows
 *   - order 4: the part crate pages (8 parts, 3 per page)
 *   - order 2: a training order refuses a third part (cap 2); a part dragged off the machine comes off
 *   - order 8: dragging the pre-fitted part off is refused with a notice
 *   - export: the playtest log has one record per shot and `exportedAt`
 *   - `?lang=en`: no Chinese left on the lab pages
 * Usage: node scripts/e2e-lab.mjs [outDir]    (starts its own vite dev server)
 * Exit code: 0 only when every check passed.
 */
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { chromium } from 'playwright';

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

const OUT = process.argv[2] || 'docs/screenshots/lab';
mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.E2E_PORT || 5198);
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
  const waitFor = async (fn, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await fn()) return true;
      await sleep(120);
    }
    return false;
  };
  const shot = (n) => page.screenshot({ path: `${OUT}/${label}-${n}.png` });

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
    await sleep(300);
  }
  const tapDom = async (sel) => {
    const el = page.locator(sel).first();
    await el.waitFor({ state: 'visible', timeout: 10000 });
    if (touch) {
      const b = await el.boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    } else await el.click();
    await sleep(300);
  };
  /** Drag a crate card so the floating card's centre lands on the slot ring. */
  async function install(part, slot) {
    const p = await pts();
    const from = p.parts[part];
    if (!from) return false;
    const to = p.slots[slot];
    await drag(from, { x: to.x, y: to.y + (p.dragLift ?? 0) });
    return true;
  }
  async function dragOff(slot) {
    const p = await pts();
    const from = p.slots[slot];
    const R = p.slotRadius ?? 30;
    // Well above every socket (on a phone the machine spans the whole width, so sideways is not "off").
    const topY = Math.min(...Object.values(p.slots).map((q) => q.y));
    await drag(from, { x: from.x, y: Math.max(70, topY - 3 * R - 30) });
  }
  const openOrder = async (id) => {
    if ((await st()).view !== 'orders') await tapDom('.lab-top [data-act="orders"]');
    await tapDom(`[data-act="open"][data-arg="${id}"]`);
    await waitFor(async () => (await st()).view === 'build');
    await sleep(600); // conveyor items slide in
  };

  await page.goto(`${BASE}/?lab=1&test=1&seed=7&lang=zh`);
  check(`${label}: lab boots to the work-order list`, await waitFor(async () => (await page.evaluate(() => window.__RIG0_TEST__?.getView?.())) === 'orders'));
  check(`${label}: eight work-order cards`, (await page.locator('.lab-card').count()) === 8);
  await shot('01-orders');

  // ---- order 1: rocket + anvil, DOM launch, cleared -----------------------------------------------
  await openOrder('lab-01');
  await shot('02-order1-build');
  // the goal is also a picture (no words), and every star has its own row
  const goalStrip = await page.evaluate(() => {
    const el = document.querySelector('.lab-goal');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { text: el.textContent ?? '', inner: el.innerText ?? '', shown: getComputedStyle(el).display !== 'none' && r.height > 0, drop: !!el.querySelector('.lab-goal__drop') };
  });
  check(`${label}: build page shows the wordless goal picture`, !!goalStrip && goalStrip.shown && goalStrip.text.trim() === '' && goalStrip.inner.trim() === '' && goalStrip.drop, JSON.stringify(goalStrip));
  check(`${label}: brief lists one row per star (main goal + 1 bonus)`, (await page.locator('.lab-brief .lab-star').count()) === 2);
  await install('rocket', 'back');
  await install('anvil', 'front');
  let s = await st();
  check(`${label}: two parts installed by real drags`, s.selection.length === 2 && s.loadout.back === 'rocket' && s.loadout.front === 'anvil', JSON.stringify(s.loadout));
  await tapDom('.lab-bar [data-act="launch"]');
  const launchedAt = Date.now();
  check(`${label}: launch goes to the clash`, await waitFor(async () => ['clash', 'result'].includes((await st()).view), 5000));
  // ---- clash opening: name tags over the cars, the watching banner, a bubble on a tap -------------
  const overlay = () =>
    page.evaluate(() => {
      const rect = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return { on: cs.display !== 'none' && Number(cs.opacity) > 0.5 && r.width > 0, l: r.left, t: r.top, r: r.right, b: r.bottom, text: el.textContent };
      };
      const c = document.querySelector('canvas').getBoundingClientRect();
      return { you: rect('.lab-tag.is-player'), rival: rect('.lab-tag.is-enemy'), watch: rect('.lab-watch'), bubble: rect('.lab-bubble'), canvas: { l: c.left, t: c.top, w: c.width, h: c.height } };
    });
  await waitFor(async () => {
    const o = await overlay();
    return !!(o.you?.on && o.rival?.on);
  }, 1400);
  const c0 = (await overlay()).canvas;
  const tapAt = { x: c0.l + c0.w / 2, y: c0.t + c0.h - 70 };
  if (touch) await page.touchscreen.tap(tapAt.x, tapAt.y);
  else await page.mouse.click(tapAt.x, tapAt.y);
  await sleep(120);
  const o = await overlay();
  const m = (await pts()).machines;
  const inside = Date.now() - launchedAt < 1500 + 600;
  const above = (tag, box) => !!tag?.on && !!box && tag.b <= c0.t + box.t + 2 && (tag.l + tag.r) / 2 >= c0.l + box.l - 70 && (tag.l + tag.r) / 2 <= c0.l + box.r + 70;
  check(`${label}: clash opening tags "your car" over the player and "rival" over the rival`, inside && above(o.you, m?.player) && above(o.rival, m?.target) && o.you.text === '你的车' && o.rival.text === '对手车', JSON.stringify({ you: o.you, rival: o.rival, m }));
  check(`${label}: clash opening shows the watching banner`, !!o.watch?.on && /看结果/.test(o.watch.text ?? ''), JSON.stringify(o.watch));
  check(`${label}: a tap on the stage during the clash says there are no controls`, !!o.bubble?.on && /不能操作/.test(o.bubble.text ?? ''), JSON.stringify(o.bubble));
  const hit = (a, b) => a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const layers = [o.watch, o.you, o.rival, o.bubble].filter((x) => x?.on);
  const clashes = [];
  for (let i = 0; i < layers.length; i++) for (let j = i + 1; j < layers.length; j++) if (hit(layers[i], layers[j])) clashes.push(`${layers[i].text}×${layers[j].text}`);
  check(`${label}: banner, tags and bubble never overlap`, layers.length === 4 && clashes.length === 0, clashes.join(' ; '));
  await shot('03-order1-clash');
  await sleep(Math.max(0, 2300 - (Date.now() - launchedAt)));
  const later = await overlay();
  check(`${label}: tags and banner fade after the opening`, !later.you?.on && !later.rival?.on && !later.watch?.on, JSON.stringify({ you: later.you?.on, rival: later.rival?.on, watch: later.watch?.on }));
  check(`${label}: result panel after the clash`, await waitFor(async () => (await st()).view === 'result', 30000));
  s = await st();
  check(`${label}: order 1 cleared, ★1 earned`, s.lab.stars[0] === true && s.lab.lastResult?.cleared === true, JSON.stringify(s.lab));
  check(`${label}: the clash on screen ended like the judged run`, s.lab.lastResult?.replayMatches === true);
  check(`${label}: result panel shows the timeline`, (await page.locator('.lab-result .lab-timeline li').count()) >= 1);
  const lit = s.lab.lastResult.stars.slice(0, 2).filter(Boolean).length;
  check(
    `${label}: result star rows light exactly the stars earned`,
    (await page.locator('.lab-result .lab-star').count()) === 2 && (await page.locator('.lab-result .lab-star.is-got').count()) === lit,
    JSON.stringify(s.lab.lastResult.stars),
  );
  await shot('04-order1-result');
  // change a part and go again keeps the car
  await tapDom('.lab-result [data-act="again"]');
  s = await st();
  check(`${label}: "change a part, go again" keeps the car`, s.view === 'build' && s.selection.length === 2);
  const launchAndWait = async () => {
    await tapDom('.lab-bar [data-act="launch"]');
    return waitFor(async () => (await st()).view === 'result', 30000);
  };
  check(`${label}: second shot, same car`, await launchAndWait());
  await tapDom('.lab-result [data-act="again"]');
  // third shot: only the knob moves (real pointer on the DOM slider)
  const range = await page.locator('.pb-oc__range').boundingBox();
  if (touch) await page.touchscreen.tap(range.x + range.width * 0.3, range.y + range.height / 2);
  else await page.mouse.click(range.x + range.width * 0.3, range.y + range.height / 2);
  await sleep(300);
  s = await st();
  check(`${label}: the DOM slider moves the overclock`, s.overclock > 1, String(s.overclock));
  check(`${label}: third shot, knob only`, await launchAndWait());

  // ---- order 4: crate paging ----------------------------------------------------------------------
  await openOrder('lab-04');
  s = await st();
  const firstPage = s.conveyor.map((c) => c.part).join(',');
  check(`${label}: 8-part crate shows 3 pages`, s.pages === 3 && s.conveyor.length === 3, JSON.stringify({ pages: s.pages, conveyor: firstPage }));
  await tapDom('.lab-bar [data-act="page"][data-arg="1"]');
  s = await st();
  check(`${label}: the pager turns the crate`, s.page === 1 && s.conveyor.map((c) => c.part).join(',') !== firstPage, JSON.stringify(s.conveyor));
  await shot('05-order4-page2');

  // ---- order 2: cap refusal, then take one off ----------------------------------------------------
  await openOrder('lab-02');
  await install('wedge', 'front');
  await install('rocket', 'back');
  s = await st();
  check(`${label}: training order takes two parts`, s.selection.length === 2, JSON.stringify(s.selection));
  await install('spring', 'top');
  s = await st();
  check(`${label}: a third part is refused (cap 2) with a notice`, s.selection.length === 2 && /车位满了（最多 2 件）/.test(s.notice ?? ''), JSON.stringify({ sel: s.selection, notice: s.notice }));
  await shot('06-order2-cap');
  await dragOff('back');
  s = await st();
  check(`${label}: dragging a part off the machine takes it off`, s.selection.length === 1 && !s.loadout.back, JSON.stringify(s.loadout));

  // ---- order 8: the pre-fitted part stays -----------------------------------------------------------
  await openOrder('lab-08');
  s = await st();
  check(`${label}: order 8 has a pre-fitted part`, s.loadout.ext_front === 'anvil' && s.lockedSlots.includes('ext_front'));
  await dragOff('ext_front');
  s = await st();
  check(`${label}: the pre-fitted part cannot come off`, s.loadout.ext_front === 'anvil' && /自带零件/.test(s.notice ?? ''), JSON.stringify({ lo: s.loadout, notice: s.notice }));
  await shot('07-order8-locked');

  // ---- export ---------------------------------------------------------------------------------------
  await tapDom('.lab-top [data-act="orders"]');
  await tapDom('[data-act="export"]');
  const exported = JSON.parse(await page.evaluate(() => window.__RIG0_TEST__.getExport()));
  const rec = exported.shots?.[0] ?? {};
  const [, s2, s3] = exported.shots ?? [];
  check(
    `${label}: export has one record per shot with every field and exportedAt`,
    exported.shots?.length === 3 && typeof exported.exportedAt === 'number' && ['levelId', 'parts', 'overclock', 'stars', 'cleared', 'tick', 'at', 'session'].every((k) => k in rec),
    JSON.stringify(rec),
  );
  check(
    `${label}: the knob-only shot keeps the parts and changes the overclock`,
    !!s2 && !!s3 && s2.parts.join() === s3.parts.join() && s2.overclock !== s3.overclock,
    JSON.stringify([s2?.overclock, s3?.overclock]),
  );
  check(`${label}: the export text is on screen to copy`, (await page.locator('.lab-export__text').count()) === 1);
  await shot('08-export');
  check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.reload();
  await waitFor(async () => (await page.evaluate(() => window.__RIG0_TEST__?.getView?.())) === 'orders');
  check(`${label}: ?test=1 keeps the save in memory (empty after a reload)`, JSON.parse(await page.evaluate(() => window.__RIG0_TEST__.getExport())).shots.length === 0);

  // ---- English: no Chinese left ---------------------------------------------------------------------
  await page.goto(`${BASE}/?lab=1&test=1&seed=7&lang=en`);
  await waitFor(async () => (await page.evaluate(() => window.__RIG0_TEST__?.getView?.())) === 'orders');
  const han = (t) => /\p{Script=Han}/u.test(t);
  const ordersText = await page.locator('[data-role="lab-hud"]').innerText();
  check(`${label}: en work-order list has no Chinese`, !han(ordersText), ordersText.slice(0, 80));
  await openOrder('lab-06');
  const buildText = await page.locator('[data-role="lab-hud"]').innerText();
  check(`${label}: en brief has no Chinese`, !han(buildText), buildText.slice(0, 120));
  await shot('09-en-build');

  if (process.env.E2E_LAB_TOUR === '1') await tour(page, label, { st, waitFor, shot, drag, tapDom, openOrder, pts });
  await browser.close();
}

/**
 * Optional local acceptance pass (`E2E_LAB_TOUR=1`): every work order cleared once through the real
 * UI with a known answer (from the solver), the card stamped, a screenshot of each result.
 */
const TOUR = [
  ['lab-01', ['rocket', 'anvil'], 0],
  ['lab-02', ['wedge', 'rocket'], 0],
  ['lab-03', ['mag_thief', 'rocket'], 2],
  ['lab-04', ['rocket', 'wedge'], 0],
  ['lab-05', ['inflatable_hammer', 'anvil', 'spring'], 0],
  ['lab-06', ['inflatable_hammer', 'gas_canister'], 0],
  ['lab-07', ['rocket', 'inflatable_hammer', 'anvil'], 0],
  ['lab-08', ['buzzsaw', 'gas_canister', 'duck_head'], 0],
];
async function tour(page, label, h) {
  await page.goto(`${BASE}/?lab=1&test=1&seed=7&lang=zh`);
  await h.waitFor(async () => (await page.evaluate(() => window.__RIG0_TEST__?.getView?.())) === 'orders');
  for (const [id, parts, steps] of TOUR) {
    await h.openOrder(id);
    for (const part of parts) {
      let turned = false;
      for (let i = 0; i < 3 && !(await h.st()).conveyor.some((c) => c.part === part); i++) {
        await h.tapDom('.lab-bar [data-act="page"][data-arg="1"]');
        turned = true;
      }
      // the crate is shown in shelf order, so a part may sit on another page: let the cards settle
      if (turned) await sleep(600);
      const s = await h.st();
      const slot = ['back', 'front', 'top', 'core', 'ext_rear'].find((k) => !s.loadout[k] && !s.lockedSlots.includes(k));
      const p = await h.pts();
      await h.drag(p.parts[part], { x: p.slots[slot].x, y: p.slots[slot].y + (p.dragLift ?? 0) });
    }
    if (steps) {
      await page.locator('.pb-oc__range').focus();
      for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight');
      await sleep(200);
    }
    const before = await h.st();
    await h.tapDom('.lab-bar [data-act="launch"]');
    await h.waitFor(async () => (await h.st()).view === 'result', 30000);
    const s = await h.st();
    check(`${label} tour: ${id} cleared through the UI (${parts.join('+')} @${before.overclock})`, s.lab.lastResult?.cleared === true && s.lab.lastResult.replayMatches === true, JSON.stringify({ sel: before.selection, lr: s.lab.lastResult }));
    await h.shot(`tour-${id}`);
  }
  await h.tapDom('.lab-result [data-act="orders"]');
  check(`${label} tour: every card carries the stamp`, (await page.locator('.lab-card__stamp').count()) === TOUR.length);
  await h.shot('tour-orders-stamped');
}

/** Phone on its side: build page and result panel, screenshots for the layout check. */
async function landscape() {
  const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?lab=1&test=1&seed=7&lang=zh`);
  await sleep(2500);
  await page.locator('[data-act="open"][data-arg="lab-04"]').tap();
  await sleep(1200);
  await page.screenshot({ path: `${OUT}/landscape-build.png` });
  await page.locator('.lab-bar [data-act="launch"]').tap();
  await sleep(9000);
  await page.screenshot({ path: `${OUT}/landscape-result.png` });
  await browser.close();
}

try {
  await run('desktop', { width: 1280, height: 800 }, false);
  await run('phone', { width: 390, height: 844 }, true);
  if (process.env.E2E_LAB_TOUR === '1') await landscape();
} catch (e) {
  console.error(e);
  failures++;
}
stop();
console.log(failures ? `\n${failures} check(s) failed` : '\nall lab checks passed');
process.exit(failures ? 1 : 0);
