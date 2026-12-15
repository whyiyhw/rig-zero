/**
 * Crash lab e2e (`?lab=1&test=1&seed=7`) with REAL pointer gestures: desktop mouse and phone touch.
 * Only reads `window.__RIG0_TEST__` (getStatus / getScreenPoints / getExport); never calls core.
 *   - order 1: drag rocket + anvil onto the machine, tap the DOM launch button, the order clears (★1);
 *     the build page has the wordless two-panel goal picture (cliff + pit + falling car, both cars
 *     wearing their identity marks) and one row per star; quiet socket rings are pale yellow while
 *     the order still takes parts and grey once it is full; the launch row carries the slot pips
 *     (fill with mounts, flash on a cap refusal); the identity marker stays under the goal strip;
 *     the clash opens with "your car / rival" tags over the right cars and a watching banner
 *     (faded by ~2.3 s, the watch-only eye stays by the legend), a tap on the stage pops the
 *     "no controls" bubble, none of them overlap; the result lights its star rows
 *   - order 4: the part crate pages (8 parts, 3 per page)
 *   - order 2: a training order refuses a third part (cap 2); a part dragged off the machine comes off
 *   - order 8: dragging the pre-fitted part off is refused with a notice
 *   - export: the playtest log has one record per shot and `exportedAt`
 *   - a lost run (order 1, cast-iron anvil only) shows the locked bonus box; a clear run does not
 *   - `?lang=en`: no Chinese left on the lab pages
 * Viewports: desktop 1280x800, desktop-wide 1366x768 (goal strip vs marker headroom) and phone 390x844.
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
      // a real finger scrolls a long list first (the order list runs past a phone screen)
      await el.scrollIntoViewIfNeeded();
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
  /** Hold a crate card mid-drag (button stays down) so the drag-branch rings light, then let go. */
  async function holdDrag(part, release, probes = []) {
    const p = await pts();
    const from = p.parts[part];
    if (!from) return [];
    const mid = { x: from.x + 30, y: from.y - 30 };
    if (!touch) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 4; i++) await page.mouse.move(from.x + ((mid.x - from.x) * i) / 4, from.y + ((mid.y - from.y) * i) / 4);
    } else {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
      for (let i = 1; i <= 4; i++)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((mid.x - from.x) * i) / 4, y: from.y + ((mid.y - from.y) * i) / 4 }] });
    }
    await sleep(260);
    const sampled = await sample(probes);
    if (!touch) await page.mouse.up();
    else await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    if (release) await drag(mid, release);
    await sleep(200);
    return sampled;
  }
  const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;
  /**
   * Decode the fresh screenshot inside the page and sample 1 px at each probe (page CSS px).
   * Read-only on the test bridge; the screenshot is the only thing that crosses the boundary.
   */
  async function sample(probes = []) {
    const b64 = (await page.screenshot()).toString('base64');
    const dpr = touch ? 2 : 1;
    return page.evaluate(
      async ({ b64, dpr, probes }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${b64}`;
        await img.decode();
        const cv = document.createElement('canvas');
        cv.width = img.width;
        cv.height = img.height;
        const c = cv.getContext('2d');
        c.drawImage(img, 0, 0);
        return probes.map((p) => {
          const d = c.getImageData(Math.round(p.x * dpr), Math.round(p.y * dpr), 1, 1).data;
          return { name: p.name, rgb: [d[0], d[1], d[2]] };
        });
      },
      { b64, dpr, probes },
    );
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
    return {
      text: el.textContent ?? '',
      inner: el.innerText ?? '',
      shown: getComputedStyle(el).display !== 'none' && r.height > 0,
      trace: !!el.querySelector('.lg-trace'),
      flash: !!el.querySelector('.lg-flash'),
      win: !!el.querySelector('.lg-win'),
      marks: el.querySelectorAll('.lab-goal__you,.lab-goal__rival').length,
      rect: { l: r.left, t: r.top, w: r.width, h: r.height },
    };
  });
  check(
    `${label}: build page shows the wordless animated goal picture`,
    !!goalStrip && goalStrip.shown && goalStrip.text.trim() === '' && goalStrip.inner.trim() === '' && goalStrip.trace && goalStrip.flash && goalStrip.win && goalStrip.marks >= 4,
    JSON.stringify(goalStrip),
  );
  // the animation must actually be running (a broken timeline would render a static panel)
  const anim = await page.evaluate(() => ({
    all: document.getAnimations().length,
    panel: [...document.querySelectorAll('.lab-goal .lg-animated')].filter((el) => el.getAnimations().length > 0).length,
  }));
  check(`${label}: the goal animation is live on both cars`, anim.all > 0 && anim.panel >= 2, JSON.stringify(anim));
  // order board: rival + client line on the head, the star badge opens one row per star
  const boardText = await page.evaluate(() => document.querySelector('.lab-board')?.textContent ?? '');
  check(`${label}: the order board names the rival and shows the star badge`, boardText.includes('@DUCK_LORD') && boardText.includes('最佳 0/2'), boardText);
  check(`${label}: the goal caption sits over the animation`, (await page.evaluate(() => document.querySelector('.lab-goalcap')?.textContent ?? '')).includes('把对手车推下轨道'));
  await tapDom('.lab-badge');
  check(`${label}: the star badge lists one row per star (main goal + 1 bonus)`, (await page.locator('.lab-pop.is-open .lab-star').count()) === 2);
  await tapDom('.lab-badge');
  check(`${label}: a second tap closes the star list`, (await page.locator('.lab-pop.is-open').count()) === 0);

  // ---- build-page layout + quiet sockets: pale rings, marker headroom, pips ----------------------
  const PALE = [214, 189, 88];
  const BRIGHT = [255, 208, 0];
  const GREY = [125, 135, 148];
  const GREEN = [47, 210, 122];
  const CROSS = [85, 90, 99];
  const MARKER_BLUE = [47, 107, 255];
  const p0 = await pts();
  const rects = await page.evaluate(() => {
    const box = (sel) => {
      const el = document.querySelector(sel);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width };
    };
    return { canvas: box('canvas'), goal: box('.lab-goal'), board: box('.lab-board'), oc: box('.lab-oc'), pips: box('.lab-pips') };
  });
  const cR = rects.canvas;
  const pagePt = (q) => ({ x: cR.l + q.x, y: cR.t + q.y });
  const overlaps = (a, b) => a && b && a.l < b.r && b.l < a.r && a.t < b.b && b.t < a.b;
  const R0 = p0.slotRadius ?? 30;
  const framePts = Object.values(p0.slots).map(pagePt);
  const frame = { l: Math.min(...framePts.map((q) => q.x)) - R0, t: Math.min(...framePts.map((q) => q.y)) - R0, r: Math.max(...framePts.map((q) => q.x)) + R0, b: Math.max(...framePts.map((q) => q.y)) + R0 };
  const cardRects = Object.values(p0.parts).map((q) => {
    const c = pagePt(q);
    return { l: c.x - 5, t: c.y - 5, r: c.x + 5, b: c.y + 5 };
  });
  const goalHits = [frame, rects.oc, ...cardRects].filter((b) => overlaps(rects.goal, b) || overlaps(rects.board, b));
  check(`${label}: the order board and goal picture never meet the car, the power panel or a crate card`, goalHits.length === 0, JSON.stringify(goalHits));
  const ocHits = [frame, ...cardRects].filter((b) => overlaps(rects.oc, b));
  check(`${label}: the power panel never covers the car or a crate card`, ocHits.length === 0, JSON.stringify(ocHits));
  const pipHits = [rects.oc, ...cardRects].filter((b) => overlaps(rects.pips, b));
  check(`${label}: the slot pips sit on the launch row clear of the power panel and crate cards`, !!rects.pips && rects.pips.w > 0 && pipHits.length === 0, JSON.stringify(pipHits));
  const bandProbes = [];
  for (let x = rects.goal.l + 12; x < rects.goal.r - 12; x += 10) bandProbes.push({ name: 'band', x, y: rects.goal.b + 6 });
  const band = await sample(bandProbes);
  const bandHits = band.filter((q) => dist2(q.rgb, MARKER_BLUE) <= 50 * 50);
  check(`${label}: no marker blue in the band under the goal picture`, bandHits.length === 0, JSON.stringify(bandHits));
  const ringProbes = async (slot) => {
    // the drawn ring is smaller than the hit radius (RING_REST * 0.72 in quiet mode), and the
    // on-screen size tracks the viewport: scan a disc of radii, keep the closest pixel
    const p = await pts();
    const c = pagePt(p.slots[slot]);
    const R = p.slotRadius ?? 30;
    const out = [];
    for (let rr = 4; rr <= R * 0.95; rr += 2.5) {
      for (let a = 0; a < 12; a++) {
        const ang = (a / 12) * Math.PI * 2;
        out.push({ name: `${slot}@${rr.toFixed(0)}`, x: c.x + rr * Math.cos(ang), y: c.y + rr * Math.sin(ang) });
      }
    }
    return out;
  };
  const ringIs = async (slot, rgb) => Math.min(...(await sample(await ringProbes(slot))).map((q) => dist2(q.rgb, rgb))) < 45 * 45;
  check(`${label}: quiet rings are pale yellow while the order still takes parts`, (await ringIs('top', PALE)) && (await ringIs('core', PALE)));
  const crossProbe = pagePt(p0.slots.ext_front);
  const cross = await sample([{ name: 'ext_front', x: crossProbe.x, y: crossProbe.y }]);
  check(`${label}: the chassis-less slot shows no grey cross`, dist2(cross[0].rgb, CROSS) > 40 * 40, JSON.stringify(cross[0]));
  // the abyss must read as a hole: brightness delta between pit and adjacent ground ≥60/255
  const goalH = rects.goal.b - rects.goal.t;
  const vp = (vx, vy, name) => ({ name, x: rects.goal.l + (vx / 640) * rects.goal.w, y: rects.goal.t + (vy / 160) * goalH });
  const pitProbes = await sample([vp(552, 130, 'pit'), vp(452, 107, 'ground')]);
  const lum = (rgb) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
  const pitDelta = Math.abs(lum(pitProbes[0].rgb) - lum(pitProbes[1].rgb));
  check(`${label}: the abyss pit reads as a hole (brightness delta vs ground ≥60)`, pitDelta >= 60, JSON.stringify({ pitDelta, pitProbes }));
  // frozen slices must differ deterministically: frame1 shows the contact flash, frame3 the victory
  const sliceSample = async (variant) => {
    await page.goto(`${BASE}/?lab=1&test=1&seed=7&lang=zh&test=1&labgoal=${variant}`);
    await waitFor(async () => (await page.evaluate(() => window.__RIG0_TEST__?.getView?.())) === 'orders');
    await tapDom('[data-act="open"][data-arg="lab-01"]');
    await sleep(600);
    const g = await page.evaluate(() => {
      const r = document.querySelector('.lab-goal').getBoundingClientRect();
      return { l: r.left, t: r.top, w: r.width, h: r.height };
    });
    // probe coords are per-composition: narrow serves the 420x132 svg with its own car geometry
    const narrow = g.w <= 430;
    const marks = narrow ? { flash: [230, 76.5], win: [287, 44], vw: 420, vh: 132 } : { flash: [328, 92], win: [436, 59], vw: 640, vh: 160 };
    const vp2 = (p, name) => ({ name, x: g.l + (p[0] / marks.vw) * g.w, y: g.t + (p[1] / marks.vh) * g.h });
    return sample([vp2(marks.flash, 'flash'), vp2(marks.win, 'win')]);
  };
  const f1 = await sliceSample('frame1');
  const f3 = await sliceSample('frame3');
  check(
    `${label}: frozen slices differ (frame1 contact flash vs frame3 victory signal)`,
    dist2(f1[0].rgb, f3[0].rgb) > 8 || dist2(f1[1].rgb, f3[1].rgb) > 8,
    JSON.stringify([f1, f3]),
  );
  await page.goto(`${BASE}/?lab=1&test=1&seed=7&lang=zh`);
  await waitFor(async () => (await page.evaluate(() => window.__RIG0_TEST__?.getView?.())) === 'orders');
  await sleep(600);
  await openOrder('lab-01'); // back to the build view: the installs below need the crate and slots

  await install('rocket', 'back');
  let s = await st();
  check(`${label}: slot pips fill as parts go on`, (await page.locator('.lab-pip.is-full').count()) === 1 && (await page.locator('.lab-pip').count()) === s.capacity, JSON.stringify({ cap: s.capacity }));
  await install('anvil', 'front');
  s = await st();
  check(`${label}: two parts installed by real drags`, s.selection.length === 2 && s.loadout.back === 'rocket' && s.loadout.front === 'anvil', JSON.stringify(s.loadout));
  check(`${label}: pips show the full order`, (await page.locator('.lab-pip.is-full').count()) === 2);
  check(`${label}: open rings turn grey once the order is full`, (await ringIs('top', GREY)) && (await ringIs('core', GREY)));
  const held = await holdDrag('mini_welder', null, await ringProbes('top'));
  check(`${label}: holding a crate card lights the rings green`, held.some((q) => dist2(q.rgb, GREEN) < 45 * 45), JSON.stringify(held));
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
  const watchKey = await page.evaluate(() => {
    const el = document.querySelector('.lab-key.is-watch');
    if (!el) return null;
    const r = el.getBoundingClientRect();
    return { on: r.width > 0 && getComputedStyle(el).visibility !== 'hidden', text: el.textContent };
  });
  check(`${label}: the watch-only eye stays by the legend after the banner fades`, !!watchKey?.on && /观看中/.test(watchKey.text ?? ''), JSON.stringify(watchKey));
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
  check(`${label}: a clear run shows no lock box`, (await page.locator('.lab-result .lab-lock').count()) === 0);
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
  check(`${label}: refusing a third part flashes the slot pips`, (await page.locator('.lab-pips--flash').count()) === 1);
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
  const [, shotB, shotC] = exported.shots ?? [];
  check(
    `${label}: export has one record per shot with every field and exportedAt`,
    exported.shots?.length === 3 && typeof exported.exportedAt === 'number' && ['levelId', 'parts', 'overclock', 'stars', 'cleared', 'tick', 'at', 'session'].every((k) => k in rec),
    JSON.stringify(rec),
  );
  check(
    `${label}: the knob-only shot keeps the parts and changes the overclock`,
    !!shotB && !!shotC && shotB.parts.join() === shotC.parts.join() && shotB.overclock !== shotC.overclock,
    JSON.stringify([shotB?.overclock, shotC?.overclock]),
  );
  check(`${label}: the export text is on screen to copy`, (await page.locator('.lab-export__text').count()) === 1);
  await shot('08-export');
  check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await page.reload();
  await waitFor(async () => (await page.evaluate(() => window.__RIG0_TEST__?.getView?.())) === 'orders');
  check(`${label}: ?test=1 keeps the save in memory (empty after a reload)`, JSON.parse(await page.evaluate(() => window.__RIG0_TEST__.getExport())).shots.length === 0);

  // ---- a lost run: the locked bonus box -----------------------------------------------------------
  await openOrder('lab-01');
  await install('anvil', 'back'); // cast-iron anvil only — the retest confirmed this run loses
  s = await st();
  check(`${label}: the losing run carries exactly one part`, s.selection.length === 1 && (await page.locator('.lab-pip.is-full').count()) === 1, JSON.stringify(s.selection));
  await tapDom('.lab-bar [data-act="launch"]');
  check(`${label}: the losing run reaches the result`, await waitFor(async () => (await st()).view === 'result', 30000));
  const lock = await page.evaluate(() => {
    const el = document.querySelector('.lab-lock');
    if (!el) return null;
    return {
      head: el.querySelector('.lab-lock__head')?.textContent ?? '',
      stars: /[☆★]/.test(el.textContent ?? ''),
      rows: el.querySelectorAll('.lab-lock__row').length,
    };
  });
  check(`${label}: the lost run locks the bonus rows (no stars inside)`, !!lock && /过关后才评加星/.test(lock.head) && !lock.stars && lock.rows === 1, JSON.stringify(lock));
  check(`${label}: the lost run's "this shot" keeps only the main star and a lock`, (await page.locator('.lab-result__stars .lab-lock__ico').count()) >= 1);

  // ---- order 3 (overdrive lesson): hint → default launch fails → "Tune overdrive" → ×1.10 clears -------
  await openOrder('lab-03');
  await install('mag_thief', 'front');
  await install('rocket', 'back');
  s = await st();
  check(`${label}: order 3 holds the lesson set`, s.selection.length === 2, JSON.stringify(s.selection));
  const tip = async () => page.evaluate(() => ({ cls: document.querySelector('.lab-oc__tip')?.className ?? '', text: document.querySelector('.lab-oc__tip')?.textContent ?? '', mark: !!document.querySelector('.lab-oc__mark.is-on') }));
  const t0 = await tip();
  check(`${label}: the power panel suggests two steps right to ×1.10, with the target mark`, t0.cls.includes('is-nudge') && t0.text.includes('×1.10') && t0.mark, JSON.stringify(t0));
  await tapDom('.lab-bar [data-act="launch"]');
  check(`${label}: order 3 at ×1.00 reaches the result`, await waitFor(async () => (await st()).view === 'result', 30000));
  const fail3 = await page.evaluate(() => ({
    advice: document.querySelector('.lab-advice__text')?.textContent ?? '',
    primary: document.querySelector('.lab-result .pb-btn--primary')?.getAttribute('data-act') ?? '',
    next: !!document.querySelector('.lab-result [data-act="next"]'),
    reads: document.querySelector('.lab-result__reads')?.textContent ?? '',
  }));
  check(
    `${label}: the miss says "two steps right, try ×1.10", leads with Tune overdrive, offers no next order`,
    (await st()).lab.lastResult?.cleared === false && fail3.advice.includes('×1.10') && fail3.primary === 'tune' && !fail3.next && fail3.reads.includes('×1.00'),
    JSON.stringify(fail3),
  );
  await shot('07b-order3-miss');
  await tapDom('.lab-result [data-act="tune"]');
  s = await st();
  check(`${label}: Tune overdrive goes back to the same car with the power panel pulsing`, s.view === 'build' && s.selection.length === 2 && (await page.locator('.lab-oc.is-focus').count()) === 1, JSON.stringify(s.selection));
  const r3 = await page.locator('.pb-oc__range').boundingBox();
  const at110 = { x: r3.x + 17 + ((r3.width - 34) * 2) / 31, y: r3.y + r3.height / 2 };
  if (touch) await page.touchscreen.tap(at110.x, at110.y);
  else await page.mouse.click(at110.x, at110.y);
  await sleep(300);
  s = await st();
  const t1 = await tip();
  check(`${label}: a real tap on the slider lands on ×1.10 and the tip says launch`, Math.abs(s.overclock - 1.1) < 1e-6 && t1.text.includes('×1.10') && !t1.mark, JSON.stringify({ oc: s.overclock, t1 }));
  await tapDom('.lab-bar [data-act="launch"]');
  check(`${label}: order 3 at ×1.10 reaches the result`, await waitFor(async () => (await st()).view === 'result', 30000));
  s = await st();
  check(`${label}: order 3 cleared at ×1.10, tutorial star 1/1`, s.lab.lastResult?.cleared === true && s.lab.lastResult.overclock === 1.1 && (await page.locator('.lab-result__this .lab-st.is-on').count()) === 1, JSON.stringify(s.lab.lastResult));
  await shot('07c-order3-clear');
  await tapDom('.lab-result [data-act="orders"]');
  const card3 = await page.evaluate(() => document.querySelector('[data-arg="lab-03"]')?.textContent ?? '');
  check(`${label}: the list shows order 3 as Tutorial 1/1`, card3.includes('教学 1/1'), card3);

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
  // lab-06's answer is the light lift, not a pile: the pile no longer wins at either detent.
  ['lab-06', ['spring', 'inflatable_hammer', 'gas_canister'], 0],
  ['lab-07', ['rocket', 'inflatable_hammer', 'anvil'], 0],
  // lab-08 still clears its showcase answer (buzzsaw + gas_canister + duck_head @1.00x); the
  // heaviest-first pile it used to reward now misses, which is what G10b checks.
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
  await run('desktop-wide', { width: 1366, height: 768 }, false);
  await run('phone', { width: 390, height: 844 }, true);
  if (process.env.E2E_LAB_TOUR === '1') await landscape();
} catch (e) {
  console.error(e);
  failures++;
}
stop();
console.log(failures ? `\n${failures} check(s) failed` : '\nall lab checks passed');
process.exit(failures ? 1 : 0);
