/**
 * Two-page flow e2e (prep page <-> battle page) with REAL pointer gestures.
 *   desktop 1280x800: page.mouse   |   phones 390x844 / 360x740: CDP touch events   |   844x390: turned mid-battle
 * The game is played upright: nothing is ever rotated. Only reads `window.__RIG0_TEST__`
 * (getStatus / getScreenPoints / getView ...); never calls core.
 * Usage: node scripts/e2e-two-page.mjs [outDir]    (starts its own vite dev server)
 * Exit code: 0 only when every check passed (and the script did not crash).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { chromium } from 'playwright';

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

const OUT = process.argv[2] || 'docs/screenshots/c_byjjge';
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
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const cdp = touch ? await ctx.newCDPSession(page) : null;

  const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
  const pts = () => page.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
  const view = () => page.evaluate(() => window.__RIG0_TEST__.getView());
  const box = (sel) =>
    page.evaluate((q) => {
      const el = document.querySelector(q);
      if (!el || getComputedStyle(el).display === 'none') return null;
      const r = el.getBoundingClientRect();
      return { x: r.left, y: r.top, width: r.width, height: r.height, top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    }, sel);
  const shot = (n) => page.screenshot({ path: `${OUT}/${label}-${n}.png` });
  const waitFor = async (fn, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await fn()) return true;
      await sleep(120);
    }
    return false;
  };

  // real pointer drag: mouse on desktop, CDP touch events on phones (both produce Pointer Events)
  async function drag(from, to, beforeRelease = null) {
    if (!touch) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
      if (beforeRelease) await beforeRelease();
      await page.mouse.up();
    } else {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
      for (let i = 1; i <= 12; i++)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 }] });
      if (beforeRelease) await beforeRelease();
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await sleep(250);
  }
  async function press(p, holdMs = 60) {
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
  /** Drag a belt card so that the floating card's CENTRE lands on `aim` (the finger sits `dragLift` below it). */
  async function dropCardAt(uid, aim, beforeRelease = null) {
    const p = await pts();
    await drag(p.parts[uid], { x: aim.x, y: aim.y + p.dragLift }, beforeRelease);
  }
  const loadoutCount = async () => Object.keys((await st()).build.loadout).length;

  // Verdict camera: the machine that was knocked about is whole inside the free part of the canvas
  // (below the top bar, clear of the result panel) and at least 25% of that free height.
  async function settleChecks(tag) {
    const f = await page.evaluate(() => window.__RIG0_TEST__.getSettleFocus());
    if (!f) return check(`${label}: ${tag} verdict framing reported`, false);
    const vis = { l: f.insets.left, t: f.insets.top, r: f.width - f.insets.right, b: f.height - f.insets.bottom };
    const tol = 4;
    const inside = (x) => x.l >= vis.l - tol && x.r <= vis.r + tol && x.t >= vis.t - tol && x.b <= vis.b + tol;
    const share = (f.car.b - f.car.t) / Math.max(1, vis.b - vis.t);
    // A portrait phone is width-bound (the machine is ~3x wider than tall): there "as big as it can be"
    // means it spans most of the width.
    const wide = (f.car.r - f.car.l) / Math.max(1, vis.r - vis.l);
    const res = await box('.pb-result');
    const clear = !res || res.left >= f.car.r - tol || res.top >= f.car.b - tol;
    check(`${label}: ${tag} knocked-about machine whole inside the free area`, inside(f.box) && inside(f.car) && clear, JSON.stringify({ vis, car: f.car }).replace(/(\.\d)\d+/g, '$1'));
    const portrait = viewport.height > viewport.width;
    if (portrait) {
      // Portrait cannot reach 25% height: the machine is ~3x wider than tall and already spans the
      // width. The size check there is the width share (reported, not hidden).
      check(`${label}: ${tag} [portrait] machine spans >= 70% of the free width (height share ${Math.round(share * 100)}%)`, wide >= 0.7, `w ${Math.round(wide * 100)}%`);
    } else {
      check(`${label}: ${tag} machine >= 25% of the free height`, share >= 0.25, `h ${Math.round(share * 100)}%`);
    }
    const why = await page.locator('.pb-result__why').innerText().catch(() => '');
    check(`${label}: ${tag} result panel names who got knocked about and why`, why.trim().length > 0, why);
  }

  // ---- top bar: one row, no clipping, >= 8px between neighbours, globe + sound side by side ----
  async function topbarChecks(tag, page2) {
    const m = await page.evaluate(() => {
      const items = [...document.querySelectorAll('.pb-card > *, .pb-util-row > *')]
        .filter((el) => getComputedStyle(el).display !== 'none')
        .map((el) => {
          const r = el.getBoundingClientRect();
          return { cls: el.className.toString().split(' ')[0], l: r.left, r: r.right, t: r.top, b: r.bottom, act: el.getAttribute('data-act') || '' };
        })
        .sort((a, b) => a.l - b.l);
      const gaps = items.slice(1).map((it, i) => it.l - items[i].r);
      const clipped = [...document.querySelectorAll('.pb-card *, .pb-util-row > *')].some((el) => getComputedStyle(el).display !== 'none' && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).overflow === 'hidden');
      const lang = document.querySelector('.pb-util-row [data-act="langmenu"]').getBoundingClientRect();
      const mute = document.querySelector('.pb-util-row [data-act="mute"]');
      const mb = mute ? mute.getBoundingClientRect() : null;
      const rows = new Set(items.map((x) => Math.round((x.t + x.b) / 2 / 12)));
      const foeEl = document.querySelector('.pb-foe');
      const foe = foeEl && getComputedStyle(foeEl).display !== 'none' ? foeEl.getBoundingClientRect() : null;
      return {
        minGap: gaps.length ? Math.min(...gaps) : 99,
        overflowX: document.documentElement.scrollWidth > innerWidth + 1 || items.some((x) => x.r > innerWidth + 0.5),
        clipped,
        langs: document.querySelectorAll('.pb-util-row [data-act="langmenu"]').length,
        mutes: document.querySelectorAll('[data-act="mute"]').length,
        muteRightOfGlobe: !!mb && mb.left > lang.right && mb.left - lang.right <= 16,
        langSize: [lang.width, lang.height],
        foeH: foe ? foe.height : null,
        oneRow: rows.size <= 2 && items.every((x) => x.t < 48),
        items: items.map((x) => x.act || x.cls).join(','),
      };
    });
    check(`${label}: ${tag} top bar gaps >=8px`, m.minGap >= 7.5, `min ${Math.round(m.minGap)}px [${m.items}]`);
    check(`${label}: ${tag} top bar single row, nothing clipped or off-screen`, m.oneRow && !m.overflowX && !m.clipped, JSON.stringify({ o: m.overflowX, c: m.clipped }));
    check(`${label}: ${tag} one globe, one sound button right beside it`, m.langs === 1 && m.mutes === 1 && m.muteRightOfGlobe, m.items);
    check(`${label}: ${tag} language icon >= 44x44`, m.langSize[0] >= 43.5 && m.langSize[1] >= 43.5, JSON.stringify(m.langSize));
    if (m.foeH !== null) check(`${label}: ${tag} opponent button >= 44px tall`, m.foeH >= 43.5, String(m.foeH));
    return m;
  }
  /** Visible socket labels must not touch each other (pairwise disjoint boxes). */
  async function chipsDisjoint(tag) {
    const r = await page.evaluate(() => {
      const bs = [...document.querySelectorAll('.pb-slotchip')]
        .filter((el) => getComputedStyle(el).display !== 'none')
        .map((el) => ({ s: el.dataset.slot, b: el.getBoundingClientRect() }));
      const hits = [];
      for (let i = 0; i < bs.length; i++)
        for (let j = i + 1; j < bs.length; j++) {
          const a = bs[i].b;
          const c = bs[j].b;
          if (Math.min(a.right, c.right) - Math.max(a.left, c.left) > 0.5 && Math.min(a.bottom, c.bottom) - Math.max(a.top, c.top) > 0.5) hits.push(`${bs[i].s}x${bs[j].s}`);
        }
      return { n: bs.length, hits };
    });
    check(`${label}: ${tag} socket labels pairwise disjoint`, r.n >= 2 && r.hits.length === 0, `${r.n} labels ${r.hits.join(' ')}`);
  }
  const mutedNow = () => page.evaluate(() => document.querySelector('.pb-util-row [data-act="mute"]').getAttribute('data-muted') === 'true');

  await page.goto(`${BASE}/?test=1&seed=7&lang=zh`);
  await page.evaluate(() => localStorage.removeItem('rig0.muted.v1'));
  await page.reload();
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  check(`${label}: starts on prep page`, (await view()) === 'prep');
  check(`${label}: nothing is rotated`, await page.evaluate(() => [...document.querySelectorAll('body *')].every((el) => !/rotate/.test(el.style.transform || ''))));
  await topbarChecks('prep');

  // ---- sound toggle: one tap flips it, the choice survives a reload, the menu has no second entry ----
  check(`${label}: sound starts on`, !(await mutedNow()));
  await tapDom('.pb-util-row [data-act="mute"]');
  check(`${label}: prep: tapping the sound icon mutes (icon flips)`, (await mutedNow()) && /🔇/.test(await page.locator('.pb-util-row [data-act="mute"]').innerText()));
  await page.reload();
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1000);
  check(`${label}: muted state survives a reload`, await mutedNow());
  await tapDom('.pb-util-row [data-act="mute"]');
  check(`${label}: prep: tapping again turns sound back on`, !(await mutedNow()));
  await tapDom('[data-act="menu"]');
  check(`${label}: menu has no mute item (single entry)`, (await page.locator('.pb-menu__panel [data-act="mute"]').count()) === 0);
  await shot('09-menu');
  await tapDom('[data-act="menu"]');

  // ---- language list ----
  await page.locator('.pb-lang').click();
  await sleep(200);
  const langItems = await page.locator('.pb-lang__item').allInnerTexts();
  check(`${label}: language list shows each language by its own name`, langItems.length >= 2 && /中文/.test(langItems[0]) && /English/.test(langItems[1]));
  check(`${label}: current language is ticked`, (await page.locator('.pb-lang__item.is-on').count()) === 1 && /中文/.test(await page.locator('.pb-lang__item.is-on').innerText()));
  await shot('11-lang-open');
  await page.locator('.pb-lang__item[data-arg="en"]').click();
  await sleep(300);
  check(`${label}: English is live, sound button label follows`, (await page.locator('.pb-lang__code').innerText()) === 'EN' && /mute/i.test(await page.locator('.pb-util-row [data-act="mute"]').getAttribute('aria-label')) && /Pick|Start/i.test(await page.locator('.pb-bar__go').innerText()));
  await page.locator('.pb-lang').click();
  await page.locator('.pb-lang__item[data-arg="zh"]').click();
  await sleep(300);
  check(`${label}: back to Chinese`, (await page.locator('.pb-lang__code').innerText()) === '中');

  // ---- prep page layout ----
  async function layoutChecks(tag) {
    const m = await page.evaluate(() => {
      const vis = (sel) => {
        const el = document.querySelector(sel);
        if (!el || getComputedStyle(el).display === 'none') return null;
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, h: r.height, sh: el.scrollHeight, ch: el.clientHeight };
      };
      const stacks = ['.pb-chips', '.pb-oc', '.pb-strip'].map(vis).filter(Boolean);
      const stageBottom = Math.min(...stacks.map((x) => x.top));
      const top = vis('.pb-hud-stack');
      const strip = vis('.pb-strip');
      return { stageTop: top ? top.bottom : 0, stageBottom, topH: top ? top.h : 0, stripOverflow: strip ? strip.sh - strip.ch : 0, vh: innerHeight };
    });
    const stageH = m.stageBottom - m.stageTop;
    const ov = await page.evaluate(() => {
      const sels = ['.pb-hud-stack', '.pb-chips', '.pb-oc', '.pb-strip', '.pb-bar'];
      const rs = sels
        .map((q) => [q, document.querySelector(q)])
        .filter(([, el]) => el && getComputedStyle(el).display !== 'none')
        .map(([q, el]) => [q, el.getBoundingClientRect()]);
      const hits = [];
      for (let i = 0; i < rs.length; i++)
        for (let j = i + 1; j < rs.length; j++) {
          const [qa, a] = rs[i];
          const [qb, b] = rs[j];
          const ix = Math.min(a.right, b.right) - Math.max(a.left, b.left);
          const iy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ix > 1 && iy > 1) hits.push(`${qa}x${qb}`);
        }
      return hits;
    });
    check(`${label}: ${tag} prep rows do not overlap`, ov.length === 0, ov.join(' '));
    check(`${label}: ${tag} top bar one row <=48px`, m.topH <= 48.5, String(m.topH));
    check(`${label}: ${tag} 3D stage >=40% of viewport`, stageH / m.vh >= 0.4, `${Math.round((stageH / m.vh) * 100)}%`);
    check(`${label}: ${tag} info strip needs no scrolling`, m.stripOverflow <= 1, String(m.stripOverflow));
  }
  await layoutChecks('R1');
  await shot('01-prep-r1');

  // ---- Round 1: preview names the target; drop = inside the drawn ring ----
  let s = await st();
  let p = await pts();
  const uid = s.conveyor[0].uid;
  const say = () => page.locator('.pb-strip__say').getAttribute('data-guide').catch(() => null);
  check(`${label}: guide step 1 = card`, (await say()) === 'card');
  check(`${label}: main button greyed until a part is picked`, (await page.locator('.pb-bar__go--locked').count()) === 1);
  await press(p.parts[uid]);
  check(`${label}: first tap previews, does not install`, (await page.locator('.pb-strip__row2 .pb-schip').count()) === 4 && !(await st()).build.loadout.back);
  check(`${label}: guide step 2 = socket (only the tail ring lit)`, (await page.locator('.pb-slotchip').count()) === 1 && (await page.locator('.pb-slotchip[data-slot="back"]').count()) === 1);
  {
    const strip = await page.locator('.pb-strip').innerText();
    check(`${label}: strip shows weight, durability, thrust`, /kg/.test(strip) && /耐久/.test(strip) && /155/.test(strip), strip.replace(/\n/g, ' | ').slice(0, 100));
  }
  check(`${label}: preview button names the target socket`, /装到尾舱/.test(await page.locator('.pb-strip__go').innerText()));
  check(`${label}: socket label names the socket`, /装入·尾舱/.test(await page.locator('.pb-slotchip.is-target').innerText()));
  check(`${label}: main button names the target too`, /装到尾舱并开战/.test(await page.locator('.pb-bar__go').innerText()));
  check(`${label}: preview lights the target socket (labelled)`, (await page.locator('.pb-slotchip.is-target[data-slot="back"]').count()) === 1);
  await layoutChecks('R1-selected');
  await shot('01b-prep-r1-selected');
  await tapDom('[data-act="closePreview"]');

  p = await pts();
  const ring = p.slots.back;
  const R = p.slotRadius;
  // (1) 30 px outside the ring: nothing happens
  await dropCardAt(uid, { x: ring.x, y: ring.y + R + 30 });
  check(`${label}: drop 30px outside the ring does not install`, !(await st()).build.loadout.back, JSON.stringify({ ring, R: Math.round(R), lift: p.dragLift }));
  // (2) just inside the ring's bottom edge: installs
  await dropCardAt(uid, { x: ring.x, y: ring.y + R - 3 });
  check(`${label}: drop inside the ring's bottom edge installs`, (await st()).build.loadout.back === 'rocket');
  // E: drag this round's pick off the machine -> back on the belt
  await shot('13-uninstall-before');
  p = await pts();
  await drag(p.slots.back, { x: 24, y: Math.max(70, p.slots.back.y - 4 * R) });
  s = await st();
  check(`${label}: dragging this round's pick off the machine takes it off`, !s.build.loadout.back && s.conveyor.length === 1, JSON.stringify(s.build.loadout));
  check(`${label}: a notice says it came off`, /已卸下/.test(await page.locator('.pb-strip').innerText()));
  await shot('14-uninstall-after');
  // (3) ring centre, with the sockets labelled mid-drag
  p = await pts();
  await dropCardAt(uid, p.slots.back, async () => {
    check(`${label}: mid-drag: the "taken off" notice is gone`, !/已卸下/.test(await page.locator('.pb-strip').innerText().catch(() => '')));
    check(`${label}: mid-drag: sockets labelled, the hovered one says what a release does`, (await page.locator('.pb-slotchip').count()) >= 1 && /装入 ⟶ 尾舱/.test(await page.locator('.pb-slottag').innerText().catch(() => '')), await page.locator('.pb-slottag').innerText().catch(() => ''));
    await shot('12-drag-hover');
  });
  check(`${label}: drop on the ring centre installs`, (await st()).build.loadout.back === 'rocket');
  check(`${label}: guide step 3 = lever`, (await say()) === 'lever');
  await sleep(1800);
  {
    const pred = await page.locator('.pb-pred__chip').innerText();
    check(`${label}: predicted impact chip beside the car`, /J/.test(pred) && /\d/.test(pred), pred.replace(/\n/g, ' '));
    const sb = await box('.pb-bar__go');
    check(`${label}: start button in thumb zone (bottom, >=44px)`, sb.height >= 44 && sb.y + sb.height > viewport.height - 100, JSON.stringify(sb));
  }

  // ---- to the battle page: a short fade, no rotation ----
  await page.locator('.pb-bar__go').click({ noWaitAfter: true }).catch(async () => tapDom('.pb-bar__go'));
  await sleep(90);
  await shot('02a-transition');
  check(`${label}: tapping start switches to battle page`, await waitFor(async () => (await view()) === 'battle', 5000));
  check(`${label}: battle page is upright (no rotation)`, await page.evaluate(() => [...document.querySelectorAll('body *')].every((el) => !/rotate/.test(el.style.transform || ''))));
  await sleep(1400);
  await topbarChecks('battle');
  await tapDom('.pb-util-row [data-act="mute"]');
  check(`${label}: battle: the same sound icon mutes`, await mutedNow());
  await tapDom('.pb-util-row [data-act="mute"]');
  check(`${label}: battle: and turns sound back on`, !(await mutedNow()));
  await shot('02-battle-r1');
  check(`${label}: battle ends -> result panel`, await waitFor(async () => (await st()).phase === 'roundEnd'));
  await sleep(1300);
  await shot('03-result-r1');
  await settleChecks('R1');
  {
    const banner = await page.locator('.pb-result__text').innerText();
    check(`${label}: round banner has the real round number (no {n})`, !/[{}]/.test(banner) && /1/.test(banner), banner);
  }
  await tapDom('[data-act="returnPrep"]');
  check(`${label}: back to prep`, await waitFor(async () => (await view()) === 'prep' && (await st()).round === 2, 5000));
  check(`${label}: last round's combo layer is cleared`, (await page.locator('.pb-ticker__combo').textContent()) === '' && (await page.locator('.pb-ticker__joules').textContent()) === '');
  await sleep(900);

  // ---- Round 2 ----
  s = await st();
  p = await pts();
  await layoutChecks('R2');
  await topbarChecks('R2 prep (with opponent)');
  await shot('04-prep-r2');
  check(`${label}: R2 briefing names one threat and one recommendation`, (await page.locator('.pb-strip__say[data-brief] .pb-strip__rec').count()) === 1);
  await press(p.parts[s.conveyor[0].uid], 700);
  check(`${label}: long-press on a belt card previews (and does not install)`, (await page.locator('.pb-strip__row2 .pb-schip').count()) === 4 && Object.keys((await st()).build.loadout).length === 1);
  await tapDom('[data-act="closePreview"]');
  check(`${label}: preview closes -> briefing returns`, (await page.locator('.pb-strip__say[data-brief]').count()) === 1);
  await tapDom('[data-act="opponent"]');
  check(`${label}: opponent preview lists parts with stats`, (await page.locator('.pb-foe-part .pb-stat').count()) >= 4);
  await shot('06-opponent');
  await tapDom('[data-act="closeOverlay"]');
  {
    const r = await box('.pb-oc__range');
    await drag({ x: r.x + 18, y: r.y + r.height / 2 }, { x: r.x + r.width * 0.55, y: r.y + r.height / 2 });
    const oc = (await st()).build.overclock;
    check(`${label}: overclock slider drag changes the knob`, oc > 1.3, String(oc));
  }
  // an earlier round's part: tapping it explains it can only be replaced
  p = await pts();
  await press(p.slots.back);
  check(`${label}: earlier part: no take-off, says it can only be replaced`, (await page.locator('[data-act="uninstall"]').count()) === 0 && /只能被替换/.test(await page.locator('.pb-strip').innerText()));
  await tapDom('[data-act="closeInfo"]');
  // preview -> lit sockets; tap a lit socket that is not the suggested one -> installs there
  s = await st();
  p = await pts();
  const uids = s.conveyor.map((c) => c.uid);
  const xs = uids.map((u) => p.parts[u].x).sort((a, b) => a - b);
  check(`${label}: card hit areas >=44px apart`, xs[1] - xs[0] >= 44 && xs[2] - xs[1] >= 44, JSON.stringify(xs));
  const pick = uids[0];
  const part = s.conveyor[0].part;
  const nameOf = async () => (await page.locator('.pb-strip__name').innerText().catch(() => '')).trim();
  await press(p.parts[uids[2]]);
  const n2 = await nameOf();
  await press(p.parts[pick]);
  const n0 = await nameOf();
  check(`${label}: tapping another card switches the preview`, n0 !== '' && n2 !== '' && n0 !== n2, `${n2} -> ${n0}`);
  const chips = await page.locator('.pb-slotchip').evaluateAll((els) => els.map((e) => ({ slot: e.dataset.slot, kind: e.dataset.kind, target: e.classList.contains('is-target') })));
  check(`${label}: preview labels every socket that can take it, one is the target`, chips.length >= 2 && chips.filter((c) => c.target).length === 1, JSON.stringify(chips));
  await layoutChecks('R2-selected');
  await chipsDisjoint('preview');
  await shot('05-prep-r2-selected');
  // a drag in progress (released over empty stage, so nothing is installed)
  await tapDom('[data-act="closePreview"]');
  {
    const q = await pts();
    await drag(q.parts[pick], { x: viewport.width / 2, y: 140 + q.dragLift }, async () => {
      await chipsDisjoint('mid-drag');
      await shot('05b-prep-r2-dragging');
    });
    check(`${label}: drag released over empty stage installs nothing`, Object.keys((await st()).build.loadout).length === 1);
    await sleep(700);
    const q2 = await pts();
    await press(q2.parts[pick]);
  }
  const other = chips.find((c) => !c.target && c.kind === 'new') ?? chips.find((c) => !c.target);
  await press(p.slots[other.slot]);
  s = await st();
  check(`${label}: tapping another lit socket installs it right there`, s.build.loadout[other.slot] === part, `${other.slot} ${JSON.stringify(s.build.loadout)}`);
  // tap it: this round's pick offers "take off"
  p = await pts();
  await press(p.slots[other.slot]);
  check(`${label}: this round's pick offers a take-off button`, (await page.locator('[data-act="uninstall"]').count()) === 1);
  {
    const slotNames = { front: '前械', top: '顶舱', core: '核心', back: '尾舱', ext_front: '前扩展架', ext_rear: '后扩展架' };
    const tail = await page.locator('.pb-strip__slot').innerText();
    check(`${label}: info strip names the socket the part actually sits in`, tail.trim() === slotNames[other.slot], `${other.slot} -> ${tail}`);
  }
  await shot('15-take-off-button');
  await tapDom('[data-act="uninstall"]');
  s = await st();
  check(`${label}: take-off button puts the belt back`, !s.build.loadout[other.slot] && s.conveyor.length === 3);
  // second tap on the same card installs it where the preview showed (after the belt rolls back in)
  await sleep(900);
  p = await pts();
  await press(p.parts[pick]);
  const target = await page.locator('.pb-slotchip.is-target').getAttribute('data-slot', { timeout: 3000 }).catch(() => null);
  check(`${label}: re-preview after a take-off lights a target`, target !== null);
  await press(p.parts[pick]);
  s = await st();
  check(`${label}: second tap installs exactly at the shown target`, s.build.loadout[target] === part && Object.keys(s.build.loadout).length === 2, `${target} ${JSON.stringify(s.build.loadout)}`);
  await sleep(300);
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
  await sleep(200);
  await shot('16-prep-r3');
  await tapDom('[data-act="menu"]');
  await tapDom('[data-act="codex"]');
  await sleep(300);
  await shot('10-codex');
  check(`${label}: codex modal opens`, await page.evaluate(() => window.__RIG0_TEST__.isModalOpen()));
  await page.keyboard.press('Escape').catch(() => {});
  check(`${label}: no horizontal scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}

/**
 * A phone turned on its side mid-battle (844x390, nothing rotated by the app): the battle plays on in
 * the short-landscape layout with the result panel docked right, clear of the machine; back on the
 * prep page a cover asks for the phone upright, and goes away when it is.
 */
async function runSideways() {
  const label = 'l844';
  if (ONLY.length && !ONLY.includes(label)) return;
  const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
  const pts = () => page.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
  const view = () => page.evaluate(() => window.__RIG0_TEST__.getView());
  const tap = async (x, y) => {
    await page.touchscreen.tap(x, y);
    await sleep(300);
  };
  const tapSel = async (sel) => {
    const b = await page.locator(sel).first().boundingBox();
    await tap(b.x + b.width / 2, b.y + b.height / 2);
  };
  await page.goto(`${BASE}/?test=1&seed=7&lang=zh`);
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  const s = await st();
  const p = await pts();
  await tap(p.parts[s.conveyor[0].uid].x, p.parts[s.conveyor[0].uid].y);
  await tapSel('.pb-strip__go');
  await sleep(1800);
  await tapSel('.pb-bar__go');
  await page.setViewportSize({ width: 844, height: 390 });
  check(`${label}: battle carries on after turning the phone sideways`, await waitForFn(async () => (await view()) === 'battle', 5000));
  check(`${label}: still nothing rotated`, await page.evaluate(() => [...document.querySelectorAll('body *')].every((el) => !/rotate/.test(el.style.transform || ''))));
  check(`${label}: battle ends -> result panel`, await waitForFn(async () => (await st()).phase === 'roundEnd', 20000));
  await sleep(1300);
  await page.screenshot({ path: `${OUT}/${label}-03-result-r1.png` });
  const f = await page.evaluate(() => window.__RIG0_TEST__.getSettleFocus());
  const res = await page.evaluate(() => { const r = document.querySelector('.pb-result').getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom }; });
  check(`${label}: result panel docks to the right`, res.l > 844 / 3 && res.t <= 60, JSON.stringify(res));
  const clear = f && (res.l >= f.car.r - 4 || res.t >= f.car.b - 4);
  check(`${label}: result panel does not cover the machine`, !!clear, JSON.stringify(f && f.car));
  const share = f ? (f.car.b - f.car.t) / Math.max(1, f.height - f.insets.top - f.insets.bottom) : 0;
  check(`${label}: machine >= 25% of the free height`, share >= 0.25, `${Math.round(share * 100)}%`);
  await tapSel('[data-act="returnPrep"]');
  await sleep(600);
  check(`${label}: prep page on a sideways phone asks for upright`, await page.evaluate(() => getComputedStyle(document.querySelector('.pb-upright')).display === 'flex'));
  await page.screenshot({ path: `${OUT}/${label}-04-prep-upright-cover.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(600);
  check(`${label}: upright again -> cover gone, prep page usable`, await page.evaluate(() => getComputedStyle(document.querySelector('.pb-upright')).display === 'none'));
  check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}
async function waitForFn(fn, ms) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    if (await fn()) return true;
    await sleep(120);
  }
  return false;
}

try {
  await run('desktop', { width: 1280, height: 800 }, false);
  await run('m390', { width: 390, height: 844 }, true);
  await run('m360', { width: 360, height: 740 }, true);
  await runSideways();
} catch (e) {
  console.log(`FAIL  e2e crashed: ${e && e.stack ? e.stack : e}`);
  failures++;
} finally {
  stop();
}
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
