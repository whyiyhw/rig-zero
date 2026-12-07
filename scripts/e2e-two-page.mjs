/**
 * Two-page flow e2e (prep page <-> battle page) with REAL pointer gestures.
 *   desktop 1280x800: page.mouse drag   |   phones 390x844 / 360x740 / 844x390 / 740x360: CDP touch drag
 * Phones: the prep page is portrait and the battle page landscape; a viewport of the other shape gets
 * the app turned a quarter with CSS. Every layout check is done in the app's own (unrotated) frame.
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

const ONLY = (process.env.E2E_ONLY || '').split(',').filter(Boolean);
async function run(label, viewport, touch) {
  if (ONLY.length && !ONLY.includes(label)) return;
  const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage();
  // Test-side helpers (they only read the DOM): client rect -> app-frame rect, and the app frame size.
  await page.addInitScript(() => {
    const turn = () => (window.__RIG0_TEST__ ? window.__RIG0_TEST__.getTurn() : 0);
    window.__frame = () => (turn() === 0 ? [innerWidth, innerHeight] : [innerHeight, innerWidth]);
    window.__toLocal = (x, y) => {
      const t = turn();
      if (t === 90) return [y, innerWidth - x];
      if (t === -90) return [innerHeight - y, x];
      return [x, y];
    };
    window.__toClient = (x, y) => {
      const t = turn();
      if (t === 90) return [innerWidth - y, x];
      if (t === -90) return [y, innerHeight - x];
      return [x, y];
    };
    window.__lr = (el) => {
      const r = el.getBoundingClientRect();
      const a = window.__toLocal(r.left, r.top);
      const c = window.__toLocal(r.right, r.bottom);
      const left = Math.min(a[0], c[0]);
      const top = Math.min(a[1], c[1]);
      const right = Math.max(a[0], c[0]);
      const bottom = Math.max(a[1], c[1]);
      return { left, top, right, bottom, x: left, y: top, width: right - left, height: bottom - top };
    };
  });
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const cdp = touch ? await ctx.newCDPSession(page) : null;

  const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
  const pts = () => page.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
  const view = () => page.evaluate(() => window.__RIG0_TEST__.getView());
  const turn = () => page.evaluate(() => window.__RIG0_TEST__.getTurn());
  const lbox = (sel) => page.evaluate((q) => { const el = document.querySelector(q); return el ? window.__lr(el) : null; }, sel);
  const phone = touch;
  const portraitView = viewport.height > viewport.width;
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

  // Verdict camera: the machine that was knocked about is whole inside the free part of the canvas
  // (below the top bar, clear of the result panel) and at least 25% of that free height.
  async function settleChecks(tag) {
    const f = await page.evaluate(() => window.__RIG0_TEST__.getSettleFocus());
    if (!f) return check(`${label}: ${tag} verdict framing reported`, false);
    const vis = { l: f.insets.left, t: f.insets.top, r: f.width - f.insets.right, b: f.height - f.insets.bottom };
    const tol = 4;
    const inside = (x) => x.l >= vis.l - tol && x.r <= vis.r + tol && x.t >= vis.t - tol && x.b <= vis.b + tol;
    const share = (f.car.b - f.car.t) / Math.max(1, vis.b - vis.t);
    const res = await lbox('.pb-result');
    const clear = !res || res.left >= f.car.r - tol || res.top >= f.car.b - tol;
    check(`${label}: ${tag} knocked-about machine whole inside the free area`, inside(f.box) && inside(f.car) && clear, JSON.stringify({ vis, box: f.box, car: f.car }).replace(/(\.\d)\d+/g, '$1'));
    check(`${label}: ${tag} machine >= 25% of the free height`, share >= 0.25, `${Math.round(share * 100)}%`);
    const why = await page.locator('.pb-result__why').innerText().catch(() => '');
    check(`${label}: ${tag} result panel names who got knocked about and why`, why.trim().length > 0, why);
  }

  await page.goto(`${BASE}/?test=1&seed=7&lang=zh`);
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  check(`${label}: starts on prep page`, (await view()) === 'prep');
  check(`${label}: prep page is upright portrait on a phone (turned only when the viewport is landscape)`, (await turn()) === (phone && !portraitView ? -90 : 0), String(await turn()));

  // ---- top bar: no clipping, >= 8px between neighbours, one language icon ----
  async function topbarChecks(tag) {
    const m = await page.evaluate(() => {
      const [FW] = window.__frame();
      const bar = window.__lr(document.querySelector('.pb-hud-stack'));
      const items = [...document.querySelectorAll('.pb-card > *, .pb-util-row > *')]
        .filter((el) => getComputedStyle(el).display !== 'none')
        .map((el) => {
          const r = window.__lr(el);
          return { cls: el.className.toString().split(' ')[0], l: r.left, r: r.right, w: r.width };
        })
        .sort((a, b) => a.l - b.l);
      const gaps = items.slice(1).map((it, i) => it.l - items[i].r);
      const name = document.querySelector('.pb-foe__name');
      const nameVisible = name && getComputedStyle(name).display !== 'none';
      return {
        minGap: gaps.length ? Math.min(...gaps) : 99,
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1 || items.some((x) => x.r > FW + 0.5),
        nameClipped: nameVisible ? name.scrollWidth > name.clientWidth + 1 : false,
        nameVisible: !!nameVisible,
        langs: document.querySelectorAll('.pb-util-row [data-act="langmenu"]').length,
        langSize: (() => { const b = window.__lr(document.querySelector('.pb-lang')); return [b.width, b.height]; })(),
        barH: bar.height,
        items: items.map((x) => x.cls).join(','),
      };
    });
    check(`${label}: ${tag} top bar gaps >=8px`, m.minGap >= 7.5, `min ${Math.round(m.minGap)}px [${m.items}]`);
    check(`${label}: ${tag} top bar nothing clipped or off-screen`, !m.overflowX && !m.nameClipped, JSON.stringify({ o: m.overflowX, c: m.nameClipped }));
    check(`${label}: ${tag} exactly one 44x44 language icon`, m.langs === 1 && Math.round(m.langSize[0]) === 44 && Math.round(m.langSize[1]) === 44, JSON.stringify(m.langSize));
    return m;
  }
  await topbarChecks('prep');

  // ---- language list (registry driven): opens as a sheet, own names, ticked, switches live ----
  await page.locator('.pb-lang').click();
  await sleep(200);
  const langItems = await page.locator('.pb-lang__item').allInnerTexts();
  check(`${label}: language list shows each language by its own name`, langItems.length >= 2 && /中文/.test(langItems[0]) && /English/.test(langItems[1]), langItems.join(' / ').replace(/\n/g, ''));
  check(`${label}: current language is ticked`, (await page.locator('.pb-lang__item.is-on').count()) === 1);
  await shot('11-lang-open');
  await page.locator('.pb-lang__item[data-arg="en"]').click();
  await sleep(300);
  check(`${label}: switching to English is live (badge EN, strings change)`, (await page.locator('.pb-lang__code').innerText()) === 'EN' && /Pick a part|Start/i.test(await page.locator('.pb-bar__go').innerText()));
  await page.locator('.pb-lang').click();
  await page.locator('.pb-lang__item[data-arg="zh"]').click();
  await sleep(300);
  check(`${label}: back to Chinese`, (await page.locator('.pb-lang__code').innerText()) === '中');

  // ---- layout contract of the prep page (car is the main subject, nothing overlaps it, no scrolling) ----
  async function layoutChecks(tag) {
    const m = await page.evaluate(() => {
      const vis = (sel) => {
        const el = document.querySelector(sel);
        if (!el) return null;
        const cs = getComputedStyle(el);
        if (cs.display === 'none') return null;
        const r = window.__lr(el);
        return { top: r.top, bottom: r.bottom, h: r.height, sh: el.scrollHeight, ch: el.clientHeight };
      };
      const stacks = ['.pb-chips', '.pb-oc', '.pb-strip'].map(vis).filter(Boolean);
      const stageBottom = Math.min(...stacks.map((x) => x.top));
      const top = vis('.pb-hud-stack');
      const strip = vis('.pb-strip');
      return { stageTop: top ? top.bottom : 0, stageBottom, topH: top ? top.h : 0, stripOverflow: strip ? strip.sh - strip.ch : 0, vh: window.__frame()[1] };
    });
    const stageH = m.stageBottom - m.stageTop;
    check(`${label}: ${tag} top bar one row <=48px`, m.topH <= 48.5, String(m.topH));
    check(`${label}: ${tag} 3D stage >=40% of viewport`, stageH / m.vh >= 0.4, `${Math.round((stageH / m.vh) * 100)}%`);
    check(`${label}: ${tag} info strip needs no scrolling`, m.stripOverflow <= 1, String(m.stripOverflow));
  }
  await layoutChecks('R1');
  await shot('01-prep-r1');

  // Round 1: one spotlight target at a time (card -> tail socket -> red lever)
  let s = await st();
  let p = await pts();
  const uid = s.conveyor[0].uid;
  const say = () => page.locator('.pb-strip__say').getAttribute('data-guide').catch(() => null);
  check(`${label}: guide step 1 = card`, (await say()) === 'card');
  check(`${label}: main button greyed until a part is picked`, (await page.locator('.pb-bar__go--locked').count()) === 1);
  // first tap only previews
  await press(p.parts[uid], 60);
  check(`${label}: first tap previews, does not install`, (await page.locator('.pb-strip__row2 .pb-schip').count()) === 4 && !(await st()).build.loadout.back);
  const strip = await page.locator('.pb-strip').innerText();
  check(`${label}: strip shows effect, target slot, weight and durability`, /尾舱/.test(strip) && /kg/.test(strip) && /耐久/.test(strip) && /155/.test(strip), strip.replace(/\n/g, ' | ').slice(0, 100));
  check(`${label}: main button now says Install & fight`, /安装并开战/.test(await page.locator('.pb-bar__go').innerText()));
  await layoutChecks('R1-selected');
  await shot('01b-prep-r1-selected');
  await drag(p.parts[uid], p.slots.back, 0, async () => {
    check(`${label}: snap tag shows next to the socket mid-drag`, (await page.locator('.pb-slottag').count()) === 1, await page.locator('.pb-slottag').innerText().catch(() => ''));
  });
  s = await st();
  check(`${label}: R1 real drag installs rocket`, s.build.loadout.back === 'rocket');
  check(`${label}: guide step 3 = lever`, (await say()) === 'lever');
  await sleep(2200);
  const pred = await page.locator('.pb-pred__chip').innerText();
  check(`${label}: predicted impact chip beside the car`, /J/.test(pred) && /\d/.test(pred), pred.replace(/\n/g, ' '));
  const sb = await lbox('.pb-bar__go');
  const frameH = (await page.evaluate(() => window.__frame()))[1];
  check(`${label}: start button in thumb zone (bottom, >=44px)`, sb.height >= 44 && sb.y + sb.height > frameH - 100, JSON.stringify(sb));

  await tapDom('.pb-bar__go');
  check(`${label}: tapping start switches to battle page`, await waitFor(async () => (await view()) === 'battle', 5000));
  {
    const t = await turn();
    const want = phone && portraitView ? 90 : 0;
    check(`${label}: battle page is landscape (phone turned: ${want})`, t === want, String(t));
    const [fw, fh] = await page.evaluate(() => window.__frame());
    if (phone) check(`${label}: battle frame is wider than tall`, fw > fh, `${fw}x${fh}`);
    if (phone && (want !== 0 || !portraitView)) {
      const hinted = want !== 0 ? (await page.locator('.pb-turn--on').count()) === 1 : true;
      check(`${label}: "turn your phone" cue shows`, hinted);
    }
  }
  await sleep(1500);
  await topbarChecks('battle');
  await shot('02-battle-r1');
  check(`${label}: battle ends -> result panel`, await waitFor(async () => (await st()).phase === 'roundEnd'));
  await sleep(1300);
  await shot('03-result-r1');
  await settleChecks('R1');
  const banner = await page.locator('.pb-result__text').innerText();
  check(`${label}: round banner has the real round number (no {n})`, !/[{}]/.test(banner) && /1/.test(banner), banner);
  await tapDom('[data-act="returnPrep"]');
  check(`${label}: back to prep`, await waitFor(async () => (await view()) === 'prep' && (await st()).round === 2, 5000));
  check(`${label}: prep page upright again`, (await turn()) === (phone && !portraitView ? -90 : 0), String(await turn()));
  check(`${label}: last round's combo layer is cleared`, (await page.locator('.pb-ticker__combo').textContent()) === '' && (await page.locator('.pb-ticker__joules').textContent()) === '');
  await sleep(900);

  // Round 2: briefing + single recommendation, preview-then-confirm, long-press, opponent preview, overclock slider
  s = await st();
  p = await pts();
  await layoutChecks('R2');
  await topbarChecks('R2 prep (with opponent)');
  await shot('04-prep-r2');
  check(`${label}: R2 briefing names one threat and one recommendation`, (await page.locator('.pb-strip__say[data-brief] .pb-strip__rec').count()) === 1);
  const foe = await lbox('.pb-foe');
  check(`${label}: opponent icon in the top bar (>=44px tall)`, foe && foe.height >= 44 && foe.y < 48, JSON.stringify(foe));
  await press(p.parts[s.conveyor[0].uid], 700);
  check(`${label}: long-press on a belt card previews (and does not install)`, (await page.locator('.pb-strip__row2 .pb-schip').count()) === 4 && Object.keys((await st()).build.loadout).length === 1);
  await tapDom('[data-act="closePreview"]');
  check(`${label}: preview closes -> briefing returns`, (await page.locator('.pb-strip__say[data-brief]').count()) === 1);
  await tapDom('[data-act="opponent"]');
  check(`${label}: opponent preview lists parts with stats`, (await page.locator('.pb-foe-part .pb-stat').count()) >= 4);
  await shot('06-opponent');
  await tapDom('[data-act="closeOverlay"]');
  // overclock: real pointer drag on the slider
  {
    // along the slider's own axis (vertical on screen when the page is turned)
    const [a, b] = await page.evaluate(() => {
      const r = window.__lr(document.querySelector('.pb-oc__range'));
      const y = r.y + r.height / 2;
      return [window.__toClient(r.x + 18, y), window.__toClient(r.x + r.width * 0.55, y)];
    });
    await drag({ x: a[0], y: a[1] }, { x: b[0], y: b[1] });
    const oc = (await st()).build.overclock;
    check(`${label}: overclock slider drag changes the knob`, oc > 1.3, String(oc));
  }
  // three cards: independent hit areas >= 44px apart; first tap previews, tapping another switches, 2nd tap on the same installs
  s = await st();
  p = await pts();
  const uids = s.conveyor.map((c) => c.uid);
  const xs = (await page.evaluate((ps) => ps.map((q) => window.__toLocal(q.x, q.y)[0]), uids.map((u) => p.parts[u]))).sort((a, b) => a - b);
  check(`${label}: card hit areas >=44px apart`, xs[1] - xs[0] >= 44 && xs[2] - xs[1] >= 44, JSON.stringify(xs));
  await press(p.parts[uids[0]], 60);
  const nameOf = async () => (await page.locator('.pb-strip__name').innerText().catch(() => '')).trim();
  const n0 = await nameOf();
  await press(p.parts[uids[2]], 60);
  const n2 = await nameOf();
  check(`${label}: tapping another card switches the preview`, n0 !== '' && n2 !== '' && n0 !== n2, `${n0} -> ${n2}`);
  await layoutChecks('R2-selected');
  await shot('05-prep-r2-selected');
  await press(p.parts[uids[2]], 60);
  s = await st();
  check(`${label}: second tap on the same card installs it`, Object.keys(s.build.loadout).length === 2 && s.conveyor.length === 0, JSON.stringify(s.build.loadout));
  await sleep(300);
  await shot('07-prep-armed');
  await tapDom('.pb-bar__go');
  await waitFor(async () => (await view()) === 'battle', 5000);
  await sleep(1200);
  await shot('07b-battle-r2');
  await waitFor(async () => (await st()).phase === 'roundEnd');
  await sleep(1300);
  await shot('08-result-r2');
  await settleChecks('R2');
  check(`${label}: result shows no stale combo / joule counter`, await page.evaluate(() => { const t = document.querySelector('.pb-ticker'); return !t || getComputedStyle(t).display === 'none'; }));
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
  await run('l844', { width: 844, height: 390 }, true);
  await run('l740', { width: 740, height: 360 }, true);
} catch (e) {
  console.log(`FAIL  e2e crashed: ${e && e.stack ? e.stack : e}`);
  failures++;
} finally {
  stop();
}
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
