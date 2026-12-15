/**
 * Two-page flow e2e (prep page <-> battle page) with REAL pointer gestures.
 *   desktop 1280x800: page.mouse   |   phones 390x844 / 360x740: CDP touch events   |   844x390: turned mid-battle
 * The game is played upright: nothing is ever rotated. Only reads `window.__RIG0_TEST__`
 * (getStatus / getScreenPoints / getView ...); never calls core.
 * Usage: node scripts/e2e-two-page.mjs [outDir]    (starts its own vite dev server)
 * Exit code: 0 only when every check passed (and the script did not crash).
 */
import { spawn } from 'node:child_process';
import { mkdirSync, existsSync, readdirSync, readFileSync } from 'node:fs';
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

const OUT = process.argv[2] || 'docs/screenshots/c_77rchn';
mkdirSync(OUT, { recursive: true });
// Another lane may be running its own e2e on this machine: `E2E_PORT` picks another port.
const PORT = Number(process.env.E2E_PORT || 5199);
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

/** The version the game has to show: the single source in core, read side by side with CHANGELOG.md. */
function expectedVersion() {
  const readRepo = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), 'utf8');
  return {
    version: /\{ version: '([^']+)'/.exec(readRepo('packages/core/src/version.ts'))?.[1],
    logged: /^## .*?\bv(\d+(?:\.\d+)*)/m.exec(readRepo('CHANGELOG.md'))?.[1],
  };
}

const ONLY = (process.env.E2E_ONLY || '').split(',').filter(Boolean);

/**
 * Every screenshot state: the pieces of the top bar (badges, dots, shield, opponent, language,
 * sound, menu) never overlap, and - unless a sheet or modal is open over the page - a tap at the
 * centre of each button lands on that button (elementFromPoint), not on a neighbour drawn on top.
 */
async function topbarCheck(page, name) {
  const r = await page.evaluate(() => {
    const bar = document.querySelector('.pb-hud-stack');
    if (!bar || getComputedStyle(bar).display === 'none') return null;
    const shown = (el) => {
      const b = el.getBoundingClientRect();
      return b.width > 0 && b.height > 0 && getComputedStyle(el).visibility !== 'hidden' && getComputedStyle(el).display !== 'none';
    };
    const all = [...bar.querySelectorAll('button, [data-act], .pb-badge, .pb-dots, .pb-shield')].filter((el) => shown(el) && !el.closest('.pb-menu__panel'));
    const pieces = all.filter((el) => !all.some((o) => o !== el && o.contains(el)));
    const label = (el) => `${String(el.className).split(' ')[0]}${el.dataset.act ? ':' + el.dataset.act : ''}`;
    const boxes = pieces.map((el) => ({ el, name: label(el), ...(({ left: l, top: t, right: r, bottom: b }) => ({ l, t, r, b }))(el.getBoundingClientRect()) }));
    const overlaps = [];
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (a.l < b.r - 0.5 && b.l < a.r - 0.5 && a.t < b.b - 0.5 && b.t < a.b - 0.5) overlaps.push(`${a.name}x${b.name} [${Math.round(a.l)}-${Math.round(a.r)} | ${Math.round(b.l)}-${Math.round(b.r)}]`);
      }
    const covered = !!document.querySelector('.pb-modal--open, .pb-lang__sheet--open') || [...document.querySelectorAll('.pb-upright')].some((el) => getComputedStyle(el).display !== 'none');
    const missed = [];
    if (!covered) {
      for (const b of boxes) {
        if (!(b.el.tagName === 'BUTTON' || b.el.dataset.act)) continue;
        const hit = document.elementFromPoint((b.l + b.r) / 2, (b.t + b.b) / 2);
        if (!hit || !(hit === b.el || b.el.contains(hit))) missed.push(`${b.name}->${hit ? String(hit.className).split(' ')[0] : 'none'}`);
      }
    }
    return { pieces: boxes.length, overlaps, missed, covered };
  });
  check(`${name}: top bar pieces never overlap, every button takes its own tap`, r === null || (r.overlaps.length === 0 && r.missed.length === 0), JSON.stringify(r));
}

// ---- two pages, one fight (c_imzw53): what the battle page may and may not show ------------------
/**
 * Armed before the launch tap, read after the round. Every animation frame of the fight the page
 * notes what is showing (the read-only bridge says how much room the scene gives the candidate
 * deck), where the battle camera put the two machines, and whether two pieces of the battle HUD
 * sit on top of each other. Only `window.__RIG0_TEST__` is read; core is never called.
 */
async function armBattleProbe(page) {
  await page.evaluate(() => {
    const T = window.__RIG0_TEST__;
    const q = (s) => document.querySelector(s);
    const shown = (el) => !!el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0;
    const box = (el) => {
      const r = el.getBoundingClientRect();
      return [r.left, r.top, r.right, r.bottom];
    };
    const workshop = [['strip', '.pb-strip'], ['slider', '.pb-oc'], ['chips', '.pb-chips'], ['prediction', '.pb-pred'], ['startBar', '.pb-bar'], ['menu', '.pb-menu'], ['slotTag', '.pb-slottag-host']];
    const P = (window.__rigBattle = { on: true, viewAt: -1, firstHitAt: -1, t0: performance.now(), frames: 0, deckFrames: 0, workshop: {}, noHp: 0, noSound: 0, noLang: 0, s: [], overlaps: {} });
    const tick = () => {
      if (!P.on) return;
      const t = performance.now() - P.t0;
      if (T.getView() !== 'battle') {
        if (P.viewAt >= 0) return void (P.on = false);
        return requestAnimationFrame(tick);
      }
      if (P.viewAt < 0) P.viewAt = t;
      if (T.getStatus().phase !== 'clash') return void (P.on = false);
      P.frames++;
      // CSS px the scene keeps for the candidate deck + start bar: anything but 0 means the deck is still laid out
      if (T.getConsoleHeight() !== 0) P.deckFrames++;
      for (const [name, sel] of workshop) if (shown(q(sel))) P.workshop[name] = (P.workshop[name] || 0) + 1;
      if (!shown(q('.pb-vs'))) P.noHp++;
      if (!shown(q('.pb-util-row [data-act="mute"]'))) P.noSound++;
      if (!shown(q('.pb-util-row [data-act="langmenu"]'))) P.noLang++;
      const m = T.getScreenPoints().machines;
      if (m) P.s.push({ t, p: [m.player.l, m.player.t, m.player.r, m.player.b], g: m.target ? [m.target.l, m.target.t, m.target.r, m.target.b] : null });
      // first contact = the first sampled frame the two boxes touch; the page waits on this for its screenshot
      if (m && m.target && P.firstHitAt < 0 && m.target.l <= m.player.r + 1) P.firstHitAt = t;
      const pieces = [['top', '.pb-hud-stack'], ['hp', '.pb-vs'], ['readout', '.pb-ticker']]
        .map(([n, sel]) => [n, q(sel)])
        .concat([...document.querySelectorAll('.pb-event')].map((e) => ['event', e]))
        .filter(([, el]) => shown(el))
        .map(([n, el]) => ({ n, b: box(el) }));
      for (let i = 0; i < pieces.length; i++)
        for (let j = i + 1; j < pieces.length; j++) {
          const a = pieces[i];
          const c = pieces[j];
          if (a.n === 'event' && c.n === 'event') continue; // the event lines stack, they never sit side by side
          if (Math.min(a.b[2], c.b[2]) - Math.max(a.b[0], c.b[0]) > 1 && Math.min(a.b[3], c.b[3]) - Math.max(a.b[1], c.b[1]) > 1) {
            const k = [a.n, c.n].sort().join(' x ');
            P.overlaps[k] = (P.overlaps[k] || 0) + 1;
          }
        }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}
/**
 * The fight just played, read back once its result panel is up. `framing` is skipped on a page that
 * was turned mid-fight: its samples would mix two viewports.
 */
async function battlePageChecks(page, label, tag, viewport, framing = true) {
  const P = await page.evaluate(() => {
    const p = window.__rigBattle;
    if (p) p.on = false;
    return p || null;
  });
  if (!P || P.viewAt < 0 || P.frames < 20) return check(`${label}: ${tag} battle probe recorded the fight`, false, JSON.stringify(P ? { frames: P.frames, viewAt: P.viewAt } : null));
  const inventory = { frames: P.frames, deckFrames: P.deckFrames, workshop: P.workshop, noHp: P.noHp, noSound: P.noSound, noLang: P.noLang };
  check(`${label}: ${tag} battle page shows none of the workshop (strip, slider, chips, prediction, start bar, menu) and lays out no deck`, P.deckFrames === 0 && Object.keys(P.workshop).length === 0, JSON.stringify(inventory));
  check(`${label}: ${tag} battle page keeps both HP bars, sound and language through the whole fight`, P.noHp === 0 && P.noSound === 0 && P.noLang === 0, JSON.stringify(inventory));
  const hits = Object.entries(P.overlaps);
  check(`${label}: ${tag} battle HUD pieces never overlap (readout, events, HP bars, top bar)`, hits.length === 0, `${P.frames} frames ${hits.map(([k, v]) => `${k} x${v}`).join(' ')}`);
  if (!framing) return;
  const W = viewport.width;
  const H = viewport.height;
  const inFrame = (b) => !!b && b[0] >= 0 && b[1] >= 0 && b[2] <= W && b[3] <= H;
  const ms = (x) => Math.round(x.t - P.viewAt);
  // first contact = the first frame the two machines' boxes touch; everything before it is the approach
  const contact = P.s.findIndex((x) => x.g && x.g[0] <= x.p[2] + 1);
  const pre = P.s.slice(0, contact < 0 ? P.s.length : contact);
  const firstIn = pre.findIndex((x) => inFrame(x.g) && inFrame(x.p));
  const held = firstIn >= 0 && pre.slice(firstIn).every((x) => inFrame(x.g) && inFrame(x.p));
  const heldFor = firstIn >= 0 ? ms(pre[pre.length - 1]) - ms(pre[firstIn]) : -1;
  check(
    `${label}: ${tag} the target is in frame before the first hit and both machines stay in frame until it`,
    held && heldFor >= 400,
    JSON.stringify({ frames: pre.length, inFrameAfterMs: firstIn >= 0 ? ms(pre[firstIn]) : null, heldForMs: heldFor, contactAfterMs: contact >= 0 ? ms(P.s[contact]) : null }),
  );
  const w = (b) => b[2] - b[0];
  const closer = firstIn >= 0 && pre.length > firstIn + 2 ? w(pre[pre.length - 1].p) / Math.max(1, w(pre[firstIn].p)) : 0;
  check(`${label}: ${tag} the camera closes in as the machines approach`, closer >= 1.25, `machine ${closer.toFixed(2)}x wider`);
}
/** Back at the workshop after a fight: the readout, the floating numbers, the event lines and the HP bars are gone. */
async function workshopLeftovers(page, label, what) {
  const r = await page.evaluate(() => {
    const vis = (q) => [...document.querySelectorAll(q)].filter((el) => getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0).length;
    const t = document.querySelector('.pb-ticker');
    return {
      view: window.__RIG0_TEST__.getView(),
      readout: t ? `${getComputedStyle(t).display}|${document.querySelector('.pb-ticker__combo')?.textContent ?? ''}${document.querySelector('.pb-ticker__joules')?.textContent ?? ''}` : 'none',
      pops: vis('.pb-pop'),
      events: vis('.pb-event'),
      hpBars: vis('.pb-vs'),
      deckPx: window.__RIG0_TEST__.getConsoleHeight(),
      strip: vis('.pb-strip'),
    };
  });
  check(
    `${label}: ${what}: nothing of the fight is left (no combo readout, no impact number, no event line, no HP bars) and the workshop is back`,
    r.view === 'prep' && r.readout === 'none|' && r.pops === 0 && r.events === 0 && r.hpBars === 0 && r.deckPx > 0 && r.strip === 1,
    JSON.stringify(r),
  );
}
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
  const shot = async (n) => {
    await topbarCheck(page, `${label} ${n}`);
    await page.screenshot({ path: `${OUT}/${label}-${n}.png` });
  };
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
  /** A real tap at a screen point: mouse on the desktop, touch on phones. */
  const tapPoint = async (x, y) => {
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await sleep(250);
  };
  /** What the release-notes sheet shows; null while it is closed. */
  const sheetState = () =>
    page.evaluate(() => {
      const card = document.querySelector('[data-role="changelog"].pb-modal--open .pb-modal__card');
      if (!card) return null;
      const rels = [...card.querySelectorAll('.pb-rel')];
      const r = card.getBoundingClientRect();
      return {
        title: card.querySelector('.pb-modal__title').textContent,
        text: card.textContent,
        first: rels[0]?.dataset.version ?? '',
        current: rels.filter((x) => x.classList.contains('pb-rel--current')).map((x) => x.dataset.version),
        dated: rels.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x.querySelector('.pb-rel__date').textContent)),
        counts: rels.map((x) => x.querySelectorAll('li').length),
        left: r.left,
        right: r.right,
        vw: innerWidth,
      };
    });
  const modalOpen = () => page.evaluate(() => window.__RIG0_TEST__.isModalOpen());
  const brief = (s) => JSON.stringify(s && { title: s.title, first: s.first, current: s.current, dated: s.dated, counts: s.counts });
  /** A screen point on the open sheet's backdrop (outside its card), read from the live layout. */
  const backdropPoint = () =>
    page.evaluate(() => {
      const modal = document.querySelector('[data-role="changelog"].pb-modal--open');
      const cands = [[innerWidth / 2, 54], [3, innerHeight / 2], [innerWidth - 3, innerHeight / 2], [innerWidth / 2, innerHeight - 3]];
      return modal ? (cands.find(([x, y]) => document.elementFromPoint(x, y) === modal) ?? null) : null;
    });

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

  await page.goto(`${BASE}/?test=1&seed=7&lang=zh&mode=rogue`);
  await page.evaluate(() => localStorage.removeItem('rig0.muted.v1'));
  await page.reload();
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  check(`${label}: starts on prep page`, (await view()) === 'prep');
  check(`${label}: starts with no pop-up (the release notes never open by themselves)`, !(await modalOpen()) && (await page.locator('[data-role="changelog"].pb-modal--open').count()) === 0);
  /**
   * A plain `?test=1` run is never taught: the first-run card and the first-time tips are off, so the
   * older flows keep their exact screens and a test page writes nothing into a real player's store.
   * (The opt-in page `&onboarding=1` is what runTour() exercises below.)
   */
  const taught = () =>
    page.evaluate(() => {
      const shown = (el) => !!el && getComputedStyle(el).display !== 'none';
      return {
        tour: shown(document.querySelector('.pb-tour--open')),
        tip: shown(document.querySelector('.pb-tip')),
      };
    });
  const quiet = await taught();
  check(`${label}: ?test=1 is never taught (no first-run card, no first-time tip)`, !quiet.tour && !quiet.tip, JSON.stringify(quiet));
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

  // ---- release notes: one quiet version line under the menu buttons; the sheet opens only on demand ----
  const ver = expectedVersion();
  check(`${label}: the version the game shows is the newest one logged in CHANGELOG.md`, !!ver.version && ver.version === ver.logged, JSON.stringify(ver));
  await tapDom('[data-act="menu"]');
  {
    const m = await page.evaluate(() => {
      const p = document.querySelector('.pb-menu__panel');
      const b = p.getBoundingClientRect();
      const lines = [...p.querySelectorAll('[data-role="version"]')];
      const v = lines[0].getBoundingClientRect();
      const btns = [...p.querySelectorAll('.pb-btn')];
      const last = btns[btns.length - 1].getBoundingClientRect();
      const hit = document.elementFromPoint((v.left + v.right) / 2, (v.top + v.bottom) / 2);
      return {
        text: lines.map((x) => x.textContent.trim()),
        under: v.left >= b.left && v.right <= b.right + 0.5 && v.top >= last.bottom,
        bottom: b.bottom,
        vh: innerHeight,
        acts: btns.map((x) => x.dataset.act),
        ownTap: !!hit && !!hit.closest('.pb-menu__ver'),
      };
    });
    check(`${label}: menu shows the version once, as a small line under its last button, inside the viewport`, m.text.length === 1 && m.text[0] === `版本 ${ver.version}` && m.under && m.bottom <= m.vh && m.ownTap, JSON.stringify(m));
    check(`${label}: the menu offers the release notes entry once, after Restart`, m.acts.filter((a) => a === 'changelog').length === 1 && m.acts.indexOf('changelog') > m.acts.indexOf('restart') && (await page.locator('.pb-menu__panel [data-act="changelog"]').innerText()).trim() === '版本记录', m.acts.join(','));
  }
  await tapDom('.pb-menu__panel [data-act="changelog"]');
  let sheet = await sheetState();
  check(`${label}: release notes sheet opens from the menu, the menu folds away, the page is locked`, !!sheet && (await modalOpen()) && !(await page.locator('.pb-menu__panel').isVisible()), brief(sheet));
  check(
    `${label}: sheet lists the running version first (tagged current); every entry has a date and 2-4 notes`,
    !!sheet && sheet.title === '版本记录' && sheet.first === ver.version && sheet.current.join() === ver.version && sheet.dated && sheet.counts.length >= 4 && sheet.counts.every((n) => n >= 2 && n <= 4),
    brief(sheet),
  );
  check(`${label}: sheet fits the viewport width`, !!sheet && sheet.left >= -0.5 && sheet.right <= sheet.vw + 0.5, JSON.stringify(sheet && { l: sheet.left, r: sheet.right, vw: sheet.vw }));
  await shot('18-release-notes');
  // a language switch while the sheet is open redraws it in place, and it stays open
  await page.locator('.pb-lang').click();
  await page.locator('.pb-lang__item[data-arg="en"]').click();
  await sleep(300);
  sheet = await sheetState();
  check(
    `${label}: language switch redraws the open sheet in English, nothing is left in Chinese`,
    !!sheet && (await modalOpen()) && sheet.title === 'Release notes' && sheet.first === ver.version && !/[\u4e00-\u9fff]/.test(sheet.text),
    sheet ? sheet.title : 'closed',
  );
  await shot('18b-release-notes-en');
  await tapDom('[data-role="changelog"] [data-act="close"]');
  check(`${label}: the close button closes the sheet`, !(await modalOpen()) && (await sheetState()) === null);
  await tapDom('[data-act="menu"]');
  {
    const t = await page.evaluate(() => ({
      ver: [...document.querySelectorAll('.pb-menu__ver')].map((x) => x.textContent.trim()),
      entry: document.querySelector('.pb-menu__panel [data-act="changelog"]')?.textContent.trim(),
      labels: [...document.querySelectorAll('.pb-menu__panel .pb-btn')].map((x) => x.textContent.trim()),
    }));
    check(`${label}: English menu names the entry and the version in English`, t.ver.length === 1 && t.ver[0] === `Version ${ver.version}` && t.entry === 'Release notes' && !/[\u4e00-\u9fff]/.test(t.labels.join(' ')), JSON.stringify(t));
  }
  await shot('09b-menu-en');
  await tapDom('[data-act="menu"]');
  await page.locator('.pb-lang').click();
  await page.locator('.pb-lang__item[data-arg="zh"]').click();
  await sleep(300);
  // a tap outside the card closes the sheet too; then the prep page is free to play on
  await tapDom('[data-act="menu"]');
  await tapDom('.pb-menu__panel [data-act="changelog"]');
  check(`${label}: sheet reopens after being closed`, (await modalOpen()) && (await sheetState()) !== null);
  const outside = await backdropPoint();
  if (outside) await tapPoint(outside[0], outside[1]);
  check(
    `${label}: a tap outside the sheet closes it; nothing is left open on the prep page`,
    !!outside && !(await modalOpen()) && (await sheetState()) === null && !(await page.locator('.pb-menu__panel').isVisible()) && (await view()) === 'prep',
    outside ? `tap ${outside.join(',')}` : 'no backdrop point found',
  );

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
  await armBattleProbe(page);
  await page.locator('.pb-bar__go').click({ noWaitAfter: true }).catch(async () => tapDom('.pb-bar__go'));
  await sleep(90);
  await shot('02a-transition');
  check(`${label}: tapping start switches to battle page`, await waitFor(async () => (await view()) === 'battle', 5000));
  check(`${label}: battle page is upright (no rotation)`, await page.evaluate(() => [...document.querySelectorAll('body *')].every((el) => !/rotate/.test(el.style.transform || ''))));
  await topbarChecks('battle');
  // launch state: the workshop has folded away, the fight is still an approach
  await shot('02-launch');
  // the first hit: wait for the probe's contact frame, then capture the page at that moment
  check(`${label}: first hit inside the frame`, await waitFor(() => page.evaluate(() => (window.__rigBattle?.firstHitAt ?? -1) >= 0), 6000));
  await shot('02b-first-hit');
  await tapDom('.pb-util-row [data-act="mute"]');
  check(`${label}: battle: the same sound icon mutes`, await mutedNow());
  await tapDom('.pb-util-row [data-act="mute"]');
  check(`${label}: battle: and turns sound back on`, !(await mutedNow()));
  await shot('02-battle-r1');
  check(`${label}: battle ends -> result panel`, await waitFor(async () => (await st()).phase === 'roundEnd'));
  await battlePageChecks(page, label, 'R1', viewport);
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
  await workshopLeftovers(page, label, 'R2 prep after a cleared round');
  await sleep(900);

  // ---- Round 2 ----
  s = await st();
  p = await pts();
  await layoutChecks('R2');
  await topbarChecks('R2 prep (with opponent)');
  await shot('04-prep-r2');
  {
    const later = await taught();
    check(`${label}: a plain ?test=1 run stays untaught on round 2 as well`, !later.tour && !later.tip, JSON.stringify(later));
  }
  check(`${label}: R2 briefing names one threat and one recommendation`, (await page.locator('.pb-strip__say[data-brief] .pb-strip__rec').count()) === 1);
  await press(p.parts[s.conveyor[0].uid], 700);
  check(`${label}: long-press on a belt card previews (and does not install)`, (await page.locator('.pb-strip__row2 .pb-schip').count()) === 4 && Object.keys((await st()).build.loadout).length === 1);
  await tapDom('[data-act="closePreview"]');
  check(`${label}: preview closes -> briefing returns`, (await page.locator('.pb-strip__say[data-brief]').count()) === 1);
  await tapDom('[data-act="opponent"]');
  check(`${label}: opponent preview lists parts with stats`, (await page.locator('.pb-foe-part .pb-stat').count()) >= 4);
  check(`${label}: opponent preview leads with its trick and how to beat it`, (await page.locator('.pb-modal--open .pb-foe-how').count()) === 1);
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
  await armBattleProbe(page);
  await tapDom('.pb-bar__go');
  await waitFor(async () => (await view()) === 'battle', 5000);
  await sleep(1200);
  await shot('07b-battle-r2');
  await waitFor(async () => (await st()).phase === 'roundEnd');
  await sleep(1300);
  await shot('08-result-r2');
  await settleChecks('R2');
  await battlePageChecks(page, label, 'R2', viewport);
  check(`${label}: result shows no stale combo / joule counter`, await page.evaluate(() => { const t = document.querySelector('.pb-ticker'); return !t || getComputedStyle(t).display === 'none'; }));
  await tapDom('[data-act="returnPrep"]');
  await waitFor(async () => (await view()) === 'prep');
  await workshopLeftovers(page, label, 'R3 prep');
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
 * HOW TO PLAY (c_hw34rj's successor, c_hlxrcx): the three-screen tour opens by itself on a machine
 * that has never read it, is skippable, never comes back once read or skipped, is not modal to the
 * launch key, keeps the rig and the start button visible, and stays one tap away in the menu. A
 * plain `?test=1` run never sees it (the older flows above prove that); this run opts in with
 * `&onboarding=1` so the real store can be exercised, then checks the first-time tips.
 */
async function runTour(label, viewport, touch) {
  if (ONLY.length && !ONLY.includes(label)) return;
  const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
  const pts = () => page.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
  const view = () => page.evaluate(() => window.__RIG0_TEST__.getView());
  const tapSel = async (sel) => {
    const el = page.locator(sel).first();
    if (touch) {
      const b = await el.boundingBox();
      await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
    } else await el.click();
    await sleep(250);
  };
  const waitFor = async (fn, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await fn()) return true;
      await sleep(120);
    }
    return false;
  };
  const shot = async (n) => {
    await topbarCheck(page, `${label} ${n}`);
    await page.screenshot({ path: `${OUT}/${label}-${n}.png` });
  };
  const tourState = () =>
    page.evaluate(() => {
      const card = document.querySelector('.pb-tour__card');
      const panel = document.querySelector('.pb-tour');
      if (!card || !panel || getComputedStyle(panel).display === 'none') return null;
      const slots = Object.values(window.__RIG0_TEST__.getScreenPoints().slots);
      const r = card.getBoundingClientRect();
      const bar = document.querySelector('.pb-bar').getBoundingClientRect();
      const top = document.querySelector('.pb-hud-stack').getBoundingClientRect();
      const lowestRing = Math.max(...slots.map((q) => q.y));
      return {
        screen: Number(card.dataset.screen),
        step: card.querySelector('.pb-tour__step').textContent.trim(),
        title: card.querySelector('.pb-tour__title').textContent.trim(),
        bullets: card.querySelectorAll('.pb-tour__lines li').length,
        dots: card.querySelectorAll('.pb-tour__dot').length,
        next: card.querySelector('[data-role="tour-next"]').textContent.trim(),
        hasSkip: !!card.querySelector('[data-act="tourSkip"]'),
        box: { l: r.left, t: r.top, r: r.right, b: r.bottom },
        /** The card sits under the top bar, clear of the start button and above every socket ring. */
        // under the top bar and clear of the start button and of every socket ring
        clear: r.top >= top.bottom - 0.5 && r.bottom <= bar.top - 0.5 && r.bottom <= Math.min(...slots.map((q) => q.y)),
      };
    });

  await page.goto(`${BASE}/?test=1&seed=7&lang=zh&onboarding=1&mode=rogue`);
  await page.evaluate(() => localStorage.removeItem('rig0.onboarding.v1'));
  await page.reload();
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1500);
  // the first run teaches by playing: no wall of text before the first part is picked
  check(`${label}-tour: the first prep page opens on the game, not on a how-to-play card`, !(await tourState()));
  check(`${label}-tour: round 1 still walks the first pick step by step`, (await page.locator('[data-guide]').count()) === 1);
  // ... the tour is one tap away in the menu, next to the field notes
  await tapSel('[data-act="menu"]');
  check(`${label}-tour: the menu carries a How to play entry`, (await page.locator('.pb-menu__panel [data-act="tour"]').innerText()).trim() === '玩法说明');
  check(`${label}-tour: the menu carries a Field notes entry`, (await page.locator('.pb-menu__panel [data-act="strategy"]').innerText()).trim() === '攻略');
  await tapSel('.pb-menu__panel [data-act="tour"]');
  let t = await tourState();
  check(
    `${label}-tour: screen 1 of 3, three bullets, dots for every screen, Next + Skip`,
    !!t && t.screen === 1 && t.step.includes('1') && t.bullets === 3 && t.dots === 3 && t.hasSkip,
    t && JSON.stringify({ step: t.step, bullets: t.bullets, next: t.next }),
  );
  check(`${label}-tour: screen 1 names the real start button, not a lever that is not on screen`, !!t && /开战/.test(t.title) && !/拉杆|红杆/.test(await page.locator('.pb-tour__card').innerText()), t && t.title);
  await shot('tour-01');
  await tapSel('[data-role="tour-next"]');
  t = await tourState();
  check(`${label}-tour: screen 2 is the integrity rule, worded as "losing is not the end"`, !!t && t.screen === 2 && /输了不是结束/.test(t.title), t && t.title);
  await tapSel('[data-role="tour-next"]');
  t = await tourState();
  check(`${label}-tour: screen 3 is reading the foe`, !!t && t.screen === 3 && /看对手/.test(t.title), t && t.title);
  // the panel is docked, not modal over the page: the rig, the belt and the start button stay clear
  const docked = await page.evaluate(() => {
    const card = document.querySelector('.pb-tour__card').getBoundingClientRect();
    const bar = document.querySelector('.pb-bar').getBoundingClientRect();
    const top = document.querySelector('.pb-hud-stack').getBoundingClientRect();
    const slots = Object.values(window.__RIG0_TEST__.getScreenPoints().slots);
    const parts = Object.values(window.__RIG0_TEST__.getScreenPoints().parts);
    const lowestRing = Math.max(...slots.map((q) => q.y));
    const belt = parts.map((q) => ({ x: q.x, y: q.y }));
    return {
      clear: card.top >= top.bottom - 0.5 && card.bottom <= bar.top - 0.5,
      aboveRings: card.bottom <= lowestRing,
      beltClear: belt.every((q) => q.y > card.bottom),
      modal: window.__RIG0_TEST__.isModalOpen(),
      inView: card.left >= 0 && card.right <= innerWidth + 0.5 && card.top >= 0 && card.bottom <= innerHeight,
    };
  });
  check(
    `${label}-tour: the card covers neither the rig, nor the belt, nor the start button`,
    docked.clear && docked.aboveRings && docked.beltClear && docked.inView,
    JSON.stringify(docked),
  );
  check(`${label}-tour: it never locks the launch key (it is an explanation, not a modal to the game)`, !docked.modal);
  // a language switch while it is open redraws it in place
  await page.locator('.pb-lang').click();
  check(`${label}-tour: the language list opens over the card, which keeps its place`, !!(await tourState()) && (await page.locator('.pb-lang__sheet--open').count()) === 1);
  await page.locator('.pb-lang__item[data-arg="en"]').click();
  await sleep(300);
  check(`${label}-tour: picking a language folds the list and uncovers the card again`, (await page.locator('.pb-lang__sheet--open').count()) === 0);
  t = await tourState();
  {
    const cardText = t ? await page.locator('.pb-tour__card').innerText() : '';
    check(`${label}-tour: switching to English redraws the open card in place, nothing left in Chinese`, !!t && t.screen === 3 && t.title === 'Read the foe, then tune' && !/[\u4e00-\u9fff]/.test(cardText), t && t.title);
  }
  await tapSel('[data-act="tourBack"]');
  await tapSel('[data-act="tourBack"]');
  t = await tourState();
  check(`${label}-tour: screen 1 in English names the start button too`, !!t && t.screen === 1 && t.title === 'Pick one, fit it, fight', t && t.title);
  await tapSel('[data-act="tourSkip"]');
  check(`${label}-tour: Skip folds it away`, !(await tourState()));
  await page.locator('.pb-lang').click();
  await page.locator('.pb-lang__item[data-arg="zh"]').click();
  await sleep(300);
  await page.reload();
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  check(`${label}-tour: it never comes back by itself`, !(await tourState()));

  // ---- the field notes: one sheet in the menu that says how a round is won ----
  const notesState = () =>
    page.evaluate(() => {
      const card = document.querySelector('[data-role="strategy"].pb-modal--open .pb-modal__card');
      if (!card) return null;
      const r = card.getBoundingClientRect();
      return {
        sections: card.querySelectorAll('[data-section]').length,
        text: card.innerText,
        inView: r.left >= -0.5 && r.right <= innerWidth + 0.5 && r.top >= -0.5,
        hScroll: document.documentElement.scrollWidth > innerWidth + 1,
        modal: window.__RIG0_TEST__.isModalOpen(),
      };
    });
  await tapSel('[data-act="menu"]');
  await tapSel('.pb-menu__panel [data-act="strategy"]');
  let notes = await notesState();
  check(
    `${label}-notes: the field notes open with six sections, in view, no sideways scroll`,
    !!notes && notes.sections === 6 && notes.inView && !notes.hScroll,
    notes && JSON.stringify({ sections: notes.sections, inView: notes.inView, hScroll: notes.hScroll }),
  );
  check(
    `${label}-notes: they say how a round is won, the four tricks with their answers, the knob zones and the bounty`,
    !!notes && /怎么赢一局/.test(notes.text) && /挑飞流/.test(notes.text) && /×1\.45/.test(notes.text) && /越级悬赏/.test(notes.text) && !/赌/.test(notes.text),
  );
  check(`${label}-notes: the sheet holds the launch key while it is open`, !!notes && notes.modal);
  await shot('notes-01');
  await page.locator('.pb-lang').click().catch(() => undefined);
  if ((await page.locator('.pb-lang__sheet--open').count()) === 1) {
    await page.locator('.pb-lang__item[data-arg="en"]').click();
    await sleep(300);
    notes = await notesState();
    check(`${label}-notes: in English, nothing left in Chinese`, !!notes && /How a round is won/.test(notes.text) && !/[一-鿿]/.test(notes.text), notes && notes.text.slice(0, 80));
    await shot('notes-02-en');
    await page.locator('.pb-lang').click();
    await page.locator('.pb-lang__item[data-arg="zh"]').click();
    await sleep(300);
  }
  await page.locator('[data-role="strategy"] [data-act="close"]').click();
  await sleep(250);
  check(`${label}-notes: Close folds the sheet`, !(await notesState()));

  // ---- teaching by playing: round 1 -> lesson -> round 2 briefing + the foe sheet -> the knob ----
  await page.evaluate(() => localStorage.removeItem('rig0.onboarding.v1'));
  await page.reload();
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  const tipState = () =>
    page.evaluate(() => {
      const tip = document.querySelector('.pb-tip');
      if (!tip || getComputedStyle(tip).display === 'none') return null;
      const r = tip.getBoundingClientRect();
      const bar = document.querySelector('.pb-bar').getBoundingClientRect();
      const top = document.querySelector('.pb-hud-stack').getBoundingClientRect();
      const slots = Object.values(window.__RIG0_TEST__.getScreenPoints().slots);
      return {
        text: tip.innerText.trim(),
        btn: tip.querySelector('.pb-tip__btn').textContent.trim(),
        box: { t: r.top, b: r.bottom },
        clear: r.top >= top.bottom - 0.5 && r.bottom <= bar.top - 0.5 && r.bottom <= Math.min(...slots.map((q) => q.y)) + 0.5,
      };
    });
  let tip = await tipState();
  tip && check(`${label}-tip: nothing is explained on round 1`, false, tip.text);
  {
    let s = await st();
    let p = await pts();
    const uid = s.conveyor[0].uid;
    if (touch) { const b = p.parts[uid]; await page.touchscreen.tap(b.x, b.y); } else await page.mouse.click(p.parts[uid].x, p.parts[uid].y);
    await sleep(300);
    await tapSel('.pb-strip__go');
    await page.locator('.pb-bar__go').click({ noWaitAfter: true }).catch(() => tapSel('.pb-bar__go'));
    await waitFor(async () => (await view()) === 'battle', 6000);
    await waitFor(async () => (await st()).phase === 'roundEnd', 40000);
    await waitFor(async () => (await page.locator('[data-role="lesson"]').count()) === 1, 4000);
    const lesson = await page.evaluate(() => {
      const el = document.querySelector('[data-role="lesson"]');
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { text: el.textContent.trim(), inView: r.top >= 0 && r.bottom <= innerHeight && r.left >= -0.5 && r.right <= innerWidth + 0.5 };
    });
    check(`${label}-lesson: after the wall, the result hands over the next idea (read the foe, then pick)`, !!lesson && /看它怎么赢你/.test(lesson.text) && lesson.inView, lesson && JSON.stringify(lesson));
    await shot('lesson-01');
    await tapSel('[data-act="returnPrep"]');
    await waitFor(async () => (await view()) === 'prep' && (await st()).round === 2, 6000);
    await sleep(900);
  }
  tip = await tipState();
  check(`${label}-tip: round 2 opens on the briefing alone - no knob tip stacked on it`, !tip && (await page.locator('.pb-strip__say[data-brief]').count()) === 1, tip && tip.text);
  // the foe sheet leads with how it wins and how to beat it
  await tapSel('[data-act="opponent"]');
  const foe = await page.evaluate(() => {
    const how = document.querySelector('.pb-foe-how');
    const card = how && how.closest('.pb-modal__card');
    const first = card && card.querySelector('.pb-foe-part');
    return how
      ? { text: how.innerText.trim(), first: !first || (how.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0 }
      : null;
  });
  check(`${label}-foe: the opponent sheet opens on its trick and the answer, before the part table`, !!foe && /它的套路/.test(foe.text) && /怎么破/.test(foe.text) && foe.first, foe && foe.text);
  await shot('foe-01');
  await tapSel('[data-act="closeOverlay"]');
  // the first turn of the knob is the moment it is explained
  {
    const r = await page.locator('.pb-oc__range').boundingBox();
    const y = r.y + r.height / 2;
    await page.mouse.move(r.x + 18, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(r.x + 18 + ((r.width * 0.3) * i) / 8, y);
    await page.mouse.up();
    await sleep(400);
  }
  tip = await tipState();
  check(
    `${label}-tip: the first turn of the knob explains it once, weighing both sides`,
    !!tip && /超频/.test(tip.text) && /超临界/.test(tip.text) && /越狠.*但/.test(tip.text) && tip.btn === '知道了',
    tip && tip.text,
  );
  check(`${label}-tip: the tip sits clear of the rig and the start button`, !!tip && tip.clear, tip && JSON.stringify(tip.box));
  await shot('tip-01-overclock');
  await page.locator('.pb-lang').click();
  await page.locator('.pb-lang__item[data-arg="en"]').click();
  await sleep(300);
  tip = await tipState();
  check(
    `${label}-tip: in English it still weighs both sides, in one line, clear of the rig and the start button`,
    !!tip && /knob/.test(tip.text) && /supercritical/.test(tip.text) && /\bbut\b/.test(tip.text) && !/[一-鿿]/.test(tip.text) && tip.btn === 'Got it' && tip.clear,
    tip && tip.text,
  );
  await shot('tip-02-overclock-en');
  await tapSel('.pb-tip__btn');
  check(`${label}-tip: dismissing it takes it away, and it does not come back`, !(await tipState()));
  check(`${label}-tip: the round-2 advice is still on the strip`, (await page.locator('.pb-strip__say[data-brief]').count()) === 1);
  check(`${label}-tour: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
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
  await page.goto(`${BASE}/?test=1&seed=7&lang=zh&mode=rogue`);
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  const s = await st();
  const p = await pts();
  await tap(p.parts[s.conveyor[0].uid].x, p.parts[s.conveyor[0].uid].y);
  await tapSel('.pb-strip__go');
  await sleep(1800);
  await armBattleProbe(page);
  await tapSel('.pb-bar__go');
  await page.setViewportSize({ width: 844, height: 390 });
  check(`${label}: battle carries on after turning the phone sideways`, await waitForFn(async () => (await view()) === 'battle', 5000));
  check(`${label}: still nothing rotated`, await page.evaluate(() => [...document.querySelectorAll('body *')].every((el) => !/rotate/.test(el.style.transform || ''))));
  check(`${label}: battle ends -> result panel`, await waitForFn(async () => (await st()).phase === 'roundEnd', 20000));
  // the viewport was turned mid-fight, so its framing samples mix two sizes: read the HUD inventory only
  await battlePageChecks(page, label, 'turned sideways', { width: 844, height: 390 }, false);
  await sleep(1300);
  await topbarCheck(page, `${label} 03-result-r1`);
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
  await topbarCheck(page, `${label} 04-prep-upright-cover`);
  await page.screenshot({ path: `${OUT}/${label}-04-prep-upright-cover.png` });
  await page.setViewportSize({ width: 390, height: 844 });
  await sleep(600);
  check(`${label}: upright again -> cover gone, prep page usable`, await page.evaluate(() => getComputedStyle(document.querySelector('.pb-upright')).display === 'none'));
  check(`${label}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}
/**
 * v0.3 after-the-run loop on a phone, all by real taps: a free run to the certificate with the stats
 * network cut (the run must still finish), the overload level picker and "play again · overload N",
 * the menu's daily entry, a full daily challenge against stubbed board answers (first challenger of
 * the day), the share card and the daily board. `E2E_LOOP_SEED` overrides the free run's seed.
 */
const UNLOCKABLE = ['bumper_pad', 'jet_skates', 'party_horn'];
const LOOP_DAY = '2026-12-07';
const LOOP_SEED = Number(process.env.E2E_LOOP_SEED || 4);
/** Same tag the server gives a player who never typed a name (functions/api/runs.ts defaultName). */
function boardName(clientId) {
  let h = 0x811c9dc5;
  for (let i = 0; i < clientId.length; i++) h = Math.imul(h ^ clientId.charCodeAt(i), 0x01000193);
  return `UNIT_${1000 + ((h >>> 0) % 9000)}`;
}
const TEST_CLIENT_ID = '00000000-0000-4000-8000-000000000000';

async function runLoop(label, viewport, viaShareSheet, dsf = 2) {
  const tag = `${label}-pg`;
  if (ONLY.length && !ONLY.includes(tag)) return;
  const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: dsf });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  // A phone with a share sheet (records what it was handed) or one without (clipboard fallback).
  await ctx.addInitScript((sheet) => {
    if (sheet) {
      Object.defineProperty(navigator, 'share', { configurable: true, value: async (d) => { window.__sharedText = d.text; } });
    } else {
      Object.defineProperty(navigator, 'share', { configurable: true, value: undefined });
    }
  }, viaShareSheet);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
  const pts = () => page.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
  const shot = async (n) => {
    await topbarCheck(page, `${tag} ${n}`);
    await page.screenshot({ path: `${OUT}/${label}-${n}.png` });
  };
  const visible = (sel) => page.evaluate((q) => [...document.querySelectorAll(q)].some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; }), sel);
  const tapAt = async (x, y) => {
    await page.touchscreen.tap(x, y);
    await sleep(280);
  };
  const tapSel = async (sel) => {
    const el = page.locator(sel).filter({ visible: true }).first();
    await el.scrollIntoViewIfNeeded().catch(() => {});
    const b = await el.boundingBox();
    await tapAt(b.x + b.width / 2, b.y + b.height / 2);
  };
  const text = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).trim();

  /** Plays the current run to its certificate: first card of every belt, never the knob or the bounty. */
  async function playToCertificate(beltParts) {
    const t0 = Date.now();
    let repairSeen = false;
    while (Date.now() - t0 < 240000) {
      const s = await st();
      if (s.certificate) return true;
      if (s.phase === 'clash') {
        await waitForFn(async () => (await st()).phase !== 'clash', 30000);
        continue;
      }
      if (s.phase === 'roundEnd') {
        if (await visible('[data-act="returnPrep"]')) await tapSel('[data-act="returnPrep"]');
        else await sleep(300);
        continue;
      }
      if (s.phase === 'repair') {
        // the first lost round: the fight's readout and event lines must not have followed us here
        if (!repairSeen) {
          repairSeen = true;
          await workshopLeftovers(page, tag, 'repair bench after a lost round');
          await shot('pg-01b-repair-bench');
        }
        await tapSel('.pb-bar__go');
        continue;
      }
      if (s.phase === 'build') {
        await sleep(900); // belt rolls in
        const s2 = await st();
        if (s2.phase !== 'build') continue;
        if (s2.conveyor.length > 0) {
          for (const c of s2.conveyor) beltParts?.push(c.part);
          const p = await pts();
          const card = p.parts[s2.conveyor[0].uid];
          if (card) await tapAt(card.x, card.y);
        }
        await tapSel('.pb-bar__go');
        await waitForFn(async () => (await st()).phase !== 'build', 4000);
        continue;
      }
      await sleep(250);
    }
    return false;
  }

  /** Plays round 1 (and any retry) until round 2's prep page is up. */
  async function playToRound(round) {
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      const s = await st();
      if (s.round >= round && s.phase === 'build') {
        await sleep(900);
        return true;
      }
      if (s.certificate) return false;
      if (s.phase === 'clash') await waitForFn(async () => (await st()).phase !== 'clash', 30000);
      else if (s.phase === 'roundEnd') {
        if (await visible('[data-act="returnPrep"]')) await tapSel('[data-act="returnPrep"]');
        else await sleep(300);
      } else if (s.phase === 'repair') await tapSel('.pb-bar__go');
      else if (s.phase === 'build') {
        await sleep(900);
        const s2 = await st();
        if (s2.conveyor.length > 0) {
          const p = await pts();
          const card = p.parts[s2.conveyor[0].uid];
          if (card) await tapAt(card.x, card.y);
        }
        await tapSel('.pb-bar__go');
        await waitForFn(async () => (await st()).phase !== 'build', 4000);
      } else await sleep(250);
    }
    return false;
  }
  /** The opponent button keeps its own room next to the language button, and takes its own tap. */
  async function foeClear(what) {
    const r = await page.evaluate(() => {
      const box = (q) => {
        const el = document.querySelector(q);
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return { l: b.left, t: b.top, r: b.right, b: b.bottom };
      };
      const foe = box('.pb-foe');
      const lang = box('.pb-lang');
      const hit = foe ? document.elementFromPoint((foe.l + foe.r) / 2, (foe.t + foe.b) / 2) : null;
      return { foe, lang, hitsFoe: !!hit && !!hit.closest('.pb-foe') };
    });
    const apart = !!r.foe && !!r.lang && (r.foe.r <= r.lang.l || r.lang.r <= r.foe.l);
    check(`${tag}: ${what} R2: opponent button and language button do not touch`, apart, JSON.stringify(r).replace(/(\.\d)\d+/g, '$1'));
    check(`${tag}: ${what} R2: a tap on the opponent button lands on it`, r.hitsFoe);
  }

  // ---- 0. a first run that falls short: two main buttons ------------------------------------------
  await page.goto(`${BASE}/?test=1&seed=3&lang=zh&day=${LOOP_DAY}&mode=rogue`);
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  await playToCertificate(null);
  let s0 = await st();
  check(`${tag}: first run (seed 3) falls short`, s0.certificate && s0.outcome === 'scrap', `outcome ${s0.outcome}`);
  await sleep(500);
  check(
    `${tag}: first fall-short: "play again" and today's challenge are both main buttons`,
    (await page.locator('.pb-pg [data-act="again"].pb-btn--primary').count()) === 1 && (await page.locator('.pb-pg [data-act="daily"].pb-btn--primary').count()) === 1,
  );
  check(`${tag}: first fall-short: no level chips yet`, (await page.locator('[data-act="olpick"]').count()) === 0);
  await shot('pg-00-first-fail');

  // ---- 1. free run, stats network cut -----------------------------------------------------------
  let attempted = 0;
  await page.route('**/api/runs', (r) => { attempted++; return r.abort(); });
  await page.route('**/api/leaderboard', (r) => r.abort());
  await page.goto(`${BASE}/?test=1&seed=${LOOP_SEED}&lang=zh&stats=1&day=${LOOP_DAY}&mode=rogue`);
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  let s = await st();
  check(`${tag}: a fresh player starts plain (no level, no unlocks)`, s.mode === 'free' && s.overload === 0 && s.meta.overload === 0 && s.meta.parts.length === 0);
  const freeDone = await playToCertificate(null);
  s = await st();
  check(`${tag}: network cut -> the run still finishes and the certificate opens`, freeDone && attempted >= 2, `reports tried ${attempted}`);
  check(`${tag}: free run cleared (seed ${LOOP_SEED})`, s.outcome === 'factory', `outcome ${s.outcome}`);
  await sleep(500);
  const unlock = await text('.pb-pg__unlock');
  check(`${tag}: first clear unlocks overload 1 and a new part, said in one line each`, /解锁过载 1！/.test(unlock) && /新零件解锁：碰碰车保险杠/.test(unlock), unlock.replace(/\n/g, ' | '));
  check(`${tag}: certificate main button is "play again · overload 1"`, (await text('[data-act="again"]')) === '再来一局·过载 1');
  check(`${tag}: unlock saved in the progress`, s.meta.overload === 1 && s.meta.parts.includes('bumper_pad'));
  await shot('pg-01-free-clear');
  // level picker: back to plain, then up to 1 again
  await tapSel('[data-act="olpick"][data-arg="0"]');
  check(`${tag}: picking the plain level relabels the main button`, (await text('[data-act="again"]')) === '再来一局');
  await tapSel('[data-act="olpick"][data-arg="1"]');
  check(`${tag}: picking level 1 shows its rule`, /过载 1：对手超频 \+0\.15/.test(await text('[data-role="level-rule"]')));
  await tapSel('[data-act="again"]');
  await sleep(800);
  s = await st();
  check(`${tag}: "play again · overload 1" starts a level-1 free run`, s.mode === 'free' && s.overload === 1 && !s.certificate && s.round === 1);
  check(`${tag}: the round badge names the level`, (await text('.pb-badge--round')) === '1/6·过1');
  check(`${tag}: the prep page says what the level adds`, /对手超频 \+0\.15/.test(await text('.pb-strip')));
  check(`${tag}: a new run shows no impact delta left over from the last one`, (await page.locator('.pb-pred__delta').count()) === 0);
  await shot('pg-02-overload1-prep');
  check(`${tag}: overload run reaches round 2`, await playToRound(2));
  check(`${tag}: overload R2 round badge`, (await text('.pb-badge--round')) === '2/6·过1');
  await foeClear('overload');
  await shot('pg-02b-overload1-r2-topbar');

  // ---- 2. today's challenge from the menu, board answers stubbed -----------------------------------
  await page.unroute('**/api/runs');
  await page.unroute('**/api/leaderboard');
  const posted = [];
  await page.route('**/api/runs', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    posted.push(body);
    const answer = body.status === 'end' ? { ok: true, verified: true, day: LOOP_DAY, mode: 'daily', stage: 3, j: 4321, ranked: true, players: 0 } : { ok: true };
    await r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(answer) });
  });
  const me = boardName(TEST_CLIENT_ID);
  await page.route('**/api/leaderboard**', (r) =>
    r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ source: 'd1', day: LOOP_DAY, total: 2, top: [{ rank: 1, name: 'UNIT_7777', stage: 7, j: 9000 }, { rank: 2, name: me, stage: 3, j: 4321 }], percentile: 0 }) }),
  );
  await tapSel('[data-act="menu"]');
  check(`${tag}: the menu offers today's challenge`, (await text('.pb-menu__panel [data-act="daily"]')) === '今日挑战');
  await shot('pg-03-daily-entry');
  await tapSel('.pb-menu__panel [data-act="daily"]');
  await sleep(800);
  s = await st();
  check(`${tag}: daily run: plain draft of the day, no level even with one unlocked`, s.mode === 'daily' && s.overload === 0 && s.day === LOOP_DAY && s.meta.overload === 1);
  check(`${tag}: the round badge says today's challenge`, (await text('.pb-badge--round')) === '1/6·今日');
  check(`${tag}: the daily opens with "same run for everyone"`, /今天所有人用同一套传送带和对手/.test(await text('.pb-strip')));
  const beltParts = [];
  check(`${tag}: daily reaches round 2`, await playToRound(2));
  {
    const s2 = await st();
    for (const c of s2.conveyor) beltParts.push(c.part);
  }
  await foeClear('daily');
  await shot('pg-03b-daily-r2-topbar');
  const dailyDone = await playToCertificate(beltParts);
  s = await st();
  check(`${tag}: daily played to the certificate`, dailyDone);
  check(`${tag}: daily belts never carry an unlocked part`, beltParts.length >= 3 && beltParts.every((p) => !UNLOCKABLE.includes(p)), beltParts.join(','));
  const end = posted.find((b) => b.status === 'end');
  check(
    `${tag}: daily end report carries the day and the clash log (round 1 = the wall)`,
    !!end && end.mode === 'daily' && end.day === LOOP_DAY && Array.isArray(end.clashes) && end.clashes.length >= 1 && end.clashes.length <= 7 && end.clashes[0].target === 'WALL',
    end ? `${end.clashes.length} clashes` : 'no end',
  );
  check(`${tag}: the daily start was reported`, posted.some((b) => b.status === 'start' && b.mode === 'daily'));
  await waitForFn(async () => (await text('.pb-pg__status')) !== '' && !/正在上传/.test(await text('.pb-pg__status')), 5000);
  check(`${tag}: players: 0 -> "first challenger of the day"`, (await text('.pb-pg__status[data-status="first"]')) === '今天第一位挑战者！');
  check(`${tag}: the server's J is shown`, /4321 J/.test(await text('[data-role="daily-result"]')));
  check(`${tag}: a finished daily unlocks the party horn`, /派对喇叭/.test(await text('.pb-pg__unlock')));
  await shot('pg-04-daily-result');
  await tapSel('[data-act="share"]');
  await sleep(500);
  const shareText = viaShareSheet ? await page.evaluate(() => window.__sharedText || '') : await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  check(
    `${tag}: share card: day, per-round grid, J and the link (${viaShareSheet ? 'share sheet' : 'clipboard'})`,
    shareText.includes(LOOP_DAY) && /[✅❌]/.test(shareText) && shareText.includes('4321 J') && shareText.includes('https://rig-zero.pages.dev'),
    JSON.stringify(shareText),
  );
  check(`${tag}: share button confirms`, (await text('[data-act="share"]')) === (viaShareSheet ? '已分享' : '战报已复制'));
  check(`${tag}: share was reported`, posted.some((b) => b.status === 'share' && b.mode === 'daily'));
  await shot('pg-05-daily-shared');
  await tapSel('[data-act="board"]');
  await waitForFn(async () => visible('.pb-pg__board[data-status="ready"]'), 4000);
  check(`${tag}: daily board lists the top and marks my row`, (await page.locator('.pb-pg__row').count()) === 2 && (await page.locator('.pb-pg__row.is-me').count()) === 1);
  await page.locator('.pb-pg__board').scrollIntoViewIfNeeded().catch(() => {});
  await shot('pg-06-board');
  check(`${tag}: no horizontal scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check(`${tag}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}
/**
 * v0.4 opponent difficulty, all by real taps: the menu toggle and its persistence, a targeted
 * opponent in free play (the simulation pick, offline), the swap to Jev's pick and every fallback
 * around it (stubbed /api/counter answers), a mid-run switch that applies from the next round only,
 * the daily never taking a targeted pick, and the English labels. The full flow runs on the
 * narrowest phone; the desktop run stops after the offline part. `E2E_DIFF_SEED` overrides the
 * seed of the offline part (4: taking the first card of every belt clears the run under targeted
 * opponents); `E2E_DIFF_LIVE_SEED` the seed of the live part (33: the same policy loses round 3
 * once and takes it on the retry, so the request of round 4 carries a retried round).
 */
const DIFF_SEED = Number(process.env.E2E_DIFF_SEED || 4);
const LIVE_SEED = Number(process.env.E2E_DIFF_LIVE_SEED || 33);
/** zh line of the opponent card for each intent key (the e2e only reads the page, it never calls core). */
const INTENT_ZH = {
  anti_heavy: '针对你的重装',
  anti_trickster: '针对你的鬼手奇袭',
  anti_thermo: '针对你的火箭爆破',
  anti_overclock: '针对你的高超频',
  anti_toybox: '针对你的玩具',
  balanced_rival: '和你的配装势均力敌',
};
const CODE_RE = /^V2[A-NP-Z2-9]{16}$/;
async function runDifficulty(label, viewport, touch, full) {
  const tag = `${label}-diff`;
  if (ONLY.length && !ONLY.includes(tag)) return;
  const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: touch ? 2 : 1 });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !m.text().includes('500 (Internal Server Error)') && errors.push(m.text()));
  // /api/counter, stubbed per call. The page only asks with `counter=1` (a localhost e2e); without
  // it nothing is ever requested. The stub checks the request the way the endpoint does (one entry
  // per settled round, oldest first; at most four candidates) and answers 400 otherwise. A round's
  // answer is `answers[i]` (the last one repeats):
  //   { status, type, body }  a raw HTTP answer (a broken endpoint)
  //   { pick: 'last' | <index>, intent, delay }  a well-formed `source: 'jev'` answer for that shortlist entry
  const calls = [];
  const answers = [];
  await page.route('**/api/counter', async (r) => {
    const body = JSON.parse(r.request().postData() || '{}');
    const a = answers[Math.min(calls.length, answers.length - 1)] ?? { status: 500, type: 'text/html', body: '<!doctype html><title>RIG-0</title>' };
    calls.push({ body, at: Date.now() });
    // the endpoint's own rule: a run log with a retried round twice in it is refused as a whole
    const rounds = Array.isArray(body.history) ? body.history.map((h) => h.round) : [];
    const sane =
      body.v === 1 && rounds.length >= 1 && rounds.every((x, i) => Number.isInteger(x) && x >= 1 && x < body.round && (i === 0 || x > rounds[i - 1])) && Array.isArray(body.candidates) && body.candidates.length >= 1 && body.candidates.length <= 4 && body.candidates.every((c) => CODE_RE.test(c.vsCode));
    if (!sane) {
      await r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'bad_history' }) });
      return;
    }
    if (a.delay) await sleep(a.delay);
    const index = a.pick === undefined || a.pick === 'last' ? body.candidates.length - 1 : a.pick;
    const c = body.candidates[index] ?? {};
    await r.fulfill(
      a.status !== undefined || a.body !== undefined
        ? { status: a.status ?? 200, contentType: a.type ?? 'application/json', body: typeof a.body === 'string' ? a.body : JSON.stringify(a.body) }
        : { status: 200, contentType: 'application/json', body: JSON.stringify({ source: 'jev', index, ghost: { name: c.name, vsCode: c.vsCode }, intent: a.intent ?? 'balanced_rival', confidence: 0.77 }) },
    );
  });
  const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
  const pts = () => page.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
  const shot = async (n) => {
    await topbarCheck(page, `${tag} ${n}`);
    await page.screenshot({ path: `${OUT}/${label}-${n}.png` });
  };
  const visible = (sel) => page.evaluate((q) => [...document.querySelectorAll(q)].some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; }), sel);
  const tapAt = async (x, y) => {
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
    await sleep(280);
  };
  const tapSel = async (sel) => {
    const el = page.locator(sel).filter({ visible: true }).first();
    await el.scrollIntoViewIfNeeded().catch(() => {});
    const b = await el.boundingBox();
    await tapAt(b.x + b.width / 2, b.y + b.height / 2);
  };
  const text = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).trim();
  const attr = (sel, name) => page.locator(sel).first().getAttribute(name).catch(() => null);
  const menuOpen = () => page.locator('.pb-menu__panel').evaluate((el) => getComputedStyle(el).display !== 'none').catch(() => false);
  const openMenu = async () => {
    if (!(await menuOpen())) await tapSel('[data-act="menu"]');
    return menuOpen();
  };
  /** Plays round 1 (and any retry) until the prep page of `round` is up and its belt has rolled in. */
  async function playToRound(round) {
    const t0 = Date.now();
    while (Date.now() - t0 < 90000) {
      const s = await st();
      if (s.round >= round && s.phase === 'build') {
        await sleep(900);
        return true;
      }
      if (s.certificate) return false;
      if (s.phase === 'clash') await waitForFn(async () => (await st()).phase !== 'clash', 30000);
      else if (s.phase === 'roundEnd') {
        if (await visible('[data-act="returnPrep"]')) await tapSel('[data-act="returnPrep"]');
        else await sleep(300);
      } else if (s.phase === 'repair') await tapSel('.pb-bar__go');
      else if (s.phase === 'build') {
        await sleep(900);
        const s2 = await st();
        if (s2.conveyor.length > 0) {
          const p = await pts();
          const card = p.parts[s2.conveyor[0].uid];
          if (card) await tapAt(card.x, card.y);
        }
        await tapSel('.pb-bar__go');
        await waitForFn(async () => (await st()).phase !== 'build', 4000);
      } else await sleep(250);
    }
    return false;
  }
  /** Waits for the targeted pick of the round on show and returns it. */
  const counterOnShow = async () => {
    await waitForFn(async () => (await st()).counter !== null, 8000);
    return (await st()).counter;
  };
  /** The opponent button and the opponent card say the same thing: the intent line and who picked it. */
  async function counterCard(what, by, intent) {
    const key = intent ?? (await attr('.pb-foe', 'data-intent'));
    check(`${tag}: ${what}: opponent button wears the target mark and carries the intent`, (await page.locator('.pb-foe.pb-foe--counter[data-intent]').count()) === 1 && /🎯/.test(await text('.pb-foe')), `${await text('.pb-foe')} ${key}`);
    check(`${tag}: ${what}: no second AI chip on the top bar`, (await page.locator('.pb-badge--ai:visible').count()) === 0);
    await tapSel('.pb-foe');
    const line = await text('.pb-foe-intent');
    check(`${tag}: ${what}: opponent card names the intent and who picked it`, (await attr('.pb-foe-intent', 'data-by')) === by && (await attr('.pb-foe-intent', 'data-intent')) === key && line === `🎯 ${INTENT_ZH[key]} · ${by === 'jev' ? 'JEV 选定' : '推演选定'}`, line);
    return line;
  }
  const open = async (query, seed = DIFF_SEED) => {
    await page.goto(`${BASE}/?test=1&seed=${seed}&lang=zh&mode=rogue${query}`);
    await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
    await sleep(1200);
  };

  // ---- 1. the toggle: default, flip, notice, persistence ----------------------------------------------
  await open('');
  await page.evaluate(() => localStorage.removeItem('rig0.difficulty.v1'));
  await page.reload();
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1200);
  let s = await st();
  check(`${tag}: a fresh player starts on normal`, s.mode === 'free' && s.difficulty === 'normal' && s.counter === null);
  check(`${tag}: openMenu: the menu offers the opponent setting`, (await openMenu()) && (await text('.pb-menu__panel [data-act="difficulty"]')) === '对手：普通');
  check(`${tag}: the setting is one item, not pressed on normal`, (await page.locator('[data-act="difficulty"]').count()) === 1 && (await attr('[data-act="difficulty"]', 'aria-pressed')) === 'false');
  await shot('diff-00-menu');
  await tapSel('.pb-menu__panel [data-act="difficulty"]');
  s = await st();
  check(`${tag}: one tap switches to targeted (state, label, pressed)`, s.difficulty === 'targeted' && (await text('.pb-menu__panel [data-act="difficulty"]')) === '对手：🎯 针对' && (await attr('[data-act="difficulty"]', 'aria-pressed')) === 'true');
  check(`${tag}: the menu stays open on the new label, and a notice says when it applies`, (await menuOpen()) && /从下一轮起生效/.test(await text('.pb-strip')));
  check(`${tag}: the choice is stored`, (await page.evaluate(() => localStorage.getItem('rig0.difficulty.v1'))) === 'targeted');
  await shot('diff-01-menu-targeted');
  await tapSel('[data-act="menu"]');
  await page.reload();
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1000);
  check(`${tag}: targeted survives a reload`, (await st()).difficulty === 'targeted');
  await openMenu();
  await tapSel('.pb-menu__panel [data-act="difficulty"]');
  check(`${tag}: a second tap goes back to normal`, (await st()).difficulty === 'normal' && (await text('.pb-menu__panel [data-act="difficulty"]')) === '对手：普通' && (await page.evaluate(() => localStorage.getItem('rig0.difficulty.v1'))) === 'normal');
  await tapSel('.pb-menu__panel [data-act="difficulty"]');
  await tapSel('[data-act="menu"]');
  // English labels, the longest ones: they wrap inside the item, never out of the menu
  await page.locator('.pb-lang').click();
  await sleep(200);
  await page.locator('.pb-lang__item[data-arg="en"]').click();
  await sleep(300);
  check(`${tag}: openMenu(en): the English item names the setting`, (await openMenu()) && (await text('.pb-menu__panel [data-act="difficulty"]')) === 'Opponents: 🎯 Targeted');
  {
    const box = await page.locator('.pb-menu__panel [data-act="difficulty"]').evaluate((el) => {
      const r = el.getBoundingClientRect();
      const p = el.closest('.pb-menu__panel').getBoundingClientRect();
      return { over: el.scrollWidth > el.clientWidth + 1, h: r.height, inside: r.left >= p.left && r.right <= p.right + 0.5 && r.top >= p.top && r.bottom <= p.bottom + 0.5, vw: innerWidth };
    });
    check(`${tag}: a long label wraps inside its item and the menu (no spill)`, !box.over && box.inside && box.h >= 44 && box.h <= 80, JSON.stringify(box));
    await shot('diff-02-menu-en');
    await tapSel('.pb-menu__panel [data-act="difficulty"]');
    check(`${tag}: the English item flips too`, (await text('.pb-menu__panel [data-act="difficulty"]')) === 'Opponents: Normal' && (await st()).difficulty === 'normal');
    await tapSel('.pb-menu__panel [data-act="difficulty"]');
    await tapSel('[data-act="menu"]');
  }
  await page.locator('.pb-lang').click();
  await page.locator('.pb-lang__item[data-arg="zh"]').click();
  await sleep(300);

  // ---- 2. offline: round 2 fields the simulation pick ------------------------------------------------
  check(`${tag}: reaches round 2 (targeted, offline)`, await playToRound(2));
  s = await st();
  check(`${tag}: offline: R2 fields the simulation pick`, s.counter?.provider === 'sim' && s.counter?.mode === 'counter' && s.difficulty === 'targeted', JSON.stringify(s.counter));
  // measured for the round-1 starter (one rocket): @SPRINGY_BOI is the best counter of the round-2 pool
  check(`${tag}: offline: the pick is the counter of the round, not the normal opponent of the seed`, s.target?.name === '@SPRINGY_BOI' && s.counter?.intentKey === 'anti_thermo');
  check(`${tag}: offline: a notice says the opponent studied the build`, /🎯 对手研究了你的配装：针对你的火箭爆破/.test(await text('.pb-strip')), (await text('.pb-strip')).replace(/\n/g, ' | ').slice(0, 80));
  check(`${tag}: offline: nothing was asked of /api/counter`, calls.length === 0);
  await counterCard('offline R2', 'sim');
  await shot('diff-03-opponent-card');
  await tapSel('[data-act="closeOverlay"]');
  await waitForFn(async () => !/对手研究了你的配装/.test(await text('.pb-strip')), 5000);
  check(`${tag}: offline: the round-2 briefing is back once the notice is gone`, (await page.locator('.pb-strip__say[data-brief] .pb-strip__rec').count()) === 1);
  await shot('diff-04-r2-targeted');

  // ---- 3. a mid-run switch applies from the next round only -------------------------------------------
  await openMenu();
  await tapSel('.pb-menu__panel [data-act="difficulty"]');
  s = await st();
  check(`${tag}: switching to normal mid-round keeps the opponent on show`, s.difficulty === 'normal' && s.counter?.mode === 'counter' && s.target?.name === '@SPRINGY_BOI' && /从下一轮起生效/.test(await text('.pb-strip')));
  await tapSel('.pb-menu__panel [data-act="restart"]');
  await sleep(800);
  s = await st();
  check(`${tag}: restart: a new run starts on the new setting`, s.mode === 'free' && s.round === 1 && s.difficulty === 'normal' && s.counter === null);
  check(`${tag}: reaches round 2 (normal)`, await playToRound(2));
  s = await st();
  check(`${tag}: normal: round 2 fields the usual opponent of the seed (no target mark)`, s.counter === null && s.target?.name === '@DUCK_LORD' && (await page.locator('.pb-foe--counter').count()) === 0 && /⚔/.test(await text('.pb-foe')));
  check(`${tag}: normal: no request either`, calls.length === 0);
  await shot('diff-05-r2-normal');

  if (full) {
    // ---- 4. with the endpoint: every fallback keeps the simulation pick, a good answer swaps -------------
    // back to targeted (stored), then a fresh page with /api/counter live (stubbed)
    await openMenu();
    await tapSel('.pb-menu__panel [data-act="difficulty"]');
    check(`${tag}: live: back on targeted`, (await st()).difficulty === 'targeted');
    // R2: the endpoint is broken (500 + HTML)
    answers.length = 0;
    answers.push({ status: 500, type: 'text/html', body: '<!doctype html><title>RIG-0</title>' });
    // R3: a well-formed answer with a label that does not describe the player build
    answers.push({ pick: 0, intent: 'anti_toybox' });
    // R4: a good answer: the last of the shortlist, labelled the fair rival
    answers.push({ pick: 'last', intent: 'balanced_rival' });
    // R5: a good answer that arrives after the player has launched
    answers.push({ pick: 0, intent: 'balanced_rival', delay: 2500 });
    await open('&counter=1', LIVE_SEED);
    s = await st();
    check(`${tag}: live: reloaded on targeted with the endpoint on (seed ${LIVE_SEED}: one retried round ahead)`, s.difficulty === 'targeted' && s.round === 1);
    check(`${tag}: live: reaches round 2`, await playToRound(2));
    let c = await counterCard('live R2 (endpoint broken)', 'sim');
    s = await st();
    check(`${tag}: live R2: a 500 from /api/counter leaves the simulation pick in place`, s.counter?.provider === 'sim' && s.target?.name === '@SPRINGY_BOI' && calls.length === 1, `${calls.length} calls`);
    await tapSel('[data-act="closeOverlay"]');
    await sleep(200);
    check(`${tag}: live R2: the request carries the settled round and the ranked shortlist`, (() => {
      const b = calls[0].body;
      return b.v === 1 && b.round === 2 && b.defeats === 0 && Array.isArray(b.history) && b.history.length === 1 && b.history[0].round === 1 && b.history[0].won === true && CODE_RE.test(b.history[0].vsCode) && Array.isArray(b.candidates) && b.candidates.length >= 1 && b.candidates.length <= 4 && b.candidates.every((x) => CODE_RE.test(x.vsCode) && [0, 0.5, 1].includes(x.winRate) && x.hullLeft >= 0 && x.hullLeft <= 1) && b.candidates.every((x, i) => i === 0 || x.winRate >= b.candidates[i - 1].winRate);
    })(), JSON.stringify(calls[0].body).slice(0, 220));

    check(`${tag}: live: reaches round 3`, await playToRound(3));
    await waitForFn(() => calls.length >= 2, 8000);
    await sleep(600);
    await counterCard('live R3 (label that does not fit)', 'sim');
    s = await st();
    check(`${tag}: live R3: a label that does not describe the build is refused, the simulation pick stands`, s.counter?.provider === 'sim' && s.counter?.intentKey !== 'anti_toybox' && calls.length === 2 && calls[1].body.round === 3 && calls[1].body.history.length === 2 && calls[1].body.defeats === 0);
    await tapSel('[data-act="closeOverlay"]');
    await sleep(200);

    check(`${tag}: live: reaches round 4`, await playToRound(4));
    await waitForFn(async () => (await st()).counter?.provider === 'jev', 8000);
    s = await st();
    const sent = calls[2].body;
    const jevPick = sent.candidates[sent.candidates.length - 1];
    check(`${tag}: live R4: a good answer swaps in Jev choice of the shortlist`, s.counter?.provider === 'jev' && s.counter?.mode === 'counter' && s.counter?.intentKey === 'balanced_rival' && s.target?.name === jevPick.name, `${JSON.stringify(s.counter)} ${s.target?.name} vs ${jevPick.name} (${sent.candidates.length} candidates)`);
    check(`${tag}: live R4: round 3 cost a cell and was taken on the retry`, s.integrity === 1 && (await page.locator('.pb-cell--lost').count()) === 1, `integrity ${s.integrity}`);
    check(`${tag}: live R4: the settled builds go along once per round, oldest first, with the defeat counted beside them`, sent.round === 4 && sent.history.map((h) => h.round).join() === '1,2,3' && sent.defeats === 1 && sent.history.every((h) => h.won === true && CODE_RE.test(h.vsCode)), JSON.stringify(sent.history.map((h) => [h.round, h.won])) + ` defeats=${sent.defeats}`);
    check(`${tag}: live R4: a notice says the opponent studied the build`, /🎯 对手研究了你的配装：和你的配装势均力敌/.test(await text('.pb-strip')), (await text('.pb-strip')).replace(/\n/g, ' | ').slice(0, 80));
    await counterCard('live R4 (Jev pick)', 'jev');
    await shot('diff-06-r4-jev-pick');
    await tapSel('[data-act="closeOverlay"]');
    await sleep(200);

    // R5: launch before the late answer arrives
    check(`${tag}: live: reaches round 5`, await playToRound(5));
    const simName = (await st()).target?.name;
    check(`${tag}: live R5: the simulation pick is fielded first`, (await st()).counter?.provider === 'sim' && simName === '@BUCKET_O_BOLTS', String(simName));
    await shot('diff-07-r5-sim-first');
    {
      const s2 = await st();
      const p = await pts();
      const card = p.parts[s2.conveyor[0].uid];
      if (card) await tapAt(card.x, card.y);
      await tapSel('.pb-bar__go');
      await waitForFn(async () => (await st()).phase === 'clash', 5000);
      const launched = await st();
      await sleep(3200); // the late answer (2.5s) has landed by now
      const after = await st();
      check(`${tag}: live R5: a launch freezes the opponent: the late answer never swaps it`, launched.target?.name === simName && after.counter?.provider === 'sim' && after.target?.name === simName && calls.length === 4, `${launched.target?.name} / ${after.target?.name}`);
    }
    await waitForFn(async () => (await st()).phase !== 'clash', 30000);
    await sleep(800);
    if (await visible('[data-act="returnPrep"]')) await tapSel('[data-act="returnPrep"]');
    await sleep(600);

    // ---- 5. the daily is the same run for everyone: no setting, no targeted pick ----------------------
    await openMenu();
    s = await st();
    check(`${tag}: openMenu(daily prep)`, s.mode === 'free');
    await tapSel('.pb-menu__panel [data-act="daily"]');
    await sleep(800);
    s = await st();
    check(`${tag}: daily: no opponent setting although the preference is targeted`, s.mode === 'daily' && s.difficulty === null && s.counter === null && (await page.evaluate(() => localStorage.getItem('rig0.difficulty.v1'))) === 'targeted');
    await openMenu();
    check(`${tag}: daily: the menu has no difficulty item`, (await page.locator('[data-act="difficulty"]').count()) === 0 && (await text('.pb-menu__panel [data-act="daily"]')) === '今日挑战');
    await tapSel('[data-act="menu"]');
    check(`${tag}: daily: reaches round 2`, await playToRound(2));
    s = await st();
    check(`${tag}: daily: round 2 is the day own opponent, never a counter`, s.counter === null && s.difficulty === null && (await page.locator('.pb-foe--counter').count()) === 0 && calls.length === 4, `${s.target?.name} ${calls.length} calls`);
    await shot('diff-08-daily-r2');
    check(`${tag}: no horizontal scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  }
  check(`${tag}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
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

/**
 * v0.6 endless ladder, by real taps and real clashes: the deterministic `&round=` jump onto the
 * ladder and its "7/999·无尽" badge, two rounds ridden by pointer on the mid-grade test rig, the
 * "继续 · 无尽试车" primary button on a story-clear certificate (seed 4 = the belt loop's seed),
 * and the weak-jump scrap whose endless certificate carries the local best. `E2E_ENDLESS_SEED`
 * overrides the story seed; `E2E_LANG=en` runs the same checks against the English copy.
 */
const ENDLESS_SEED = Number(process.env.E2E_ENDLESS_SEED || 4);
const ENDLESS_LANG = process.env.E2E_LANG === 'en' ? 'en' : 'zh';
const ENDLESS_TEXT = {
  badge7: ENDLESS_LANG === 'en' ? '7/999·Endless' : '7/999·无尽',
  badge8: ENDLESS_LANG === 'en' ? '8/999·Endless' : '8/999·无尽',
  continueBtn: ENDLESS_LANG === 'en' ? 'Keep riding · Endless' : '继续 · 无尽试车',
  lapNoticeRe: ENDLESS_LANG === 'en' ? /Endless run · lap 1/ : /无尽试车 · 第 1 圈/,
  scrapCert: ENDLESS_LANG === 'en' ? 'ENDLESS SCRAP CERTIFICATE' : '无尽报废证',
  reachedRe: ENDLESS_LANG === 'en' ? /This ride ended at round 7/ : /这次坚持到第 7 轮/,
  bestRe: ENDLESS_LANG === 'en' ? /Local best · round 7/ : /本地最佳 · 第 7 轮/,
  newBest: ENDLESS_LANG === 'en' ? 'New local best!' : '新的本地最佳！',
};
async function runEndless(label, viewport) {
  const tag = `${label}-endless${ENDLESS_LANG === 'en' ? '-en' : ''}`;
  if (ONLY.length && !ONLY.includes(tag)) return;
  const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const ctx = await browser.newContext({ viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: BASE });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
  const pts = () => page.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
  const shot = async (n) => {
    await topbarCheck(page, `${tag} ${n}`);
    await page.screenshot({ path: `${OUT}/${label}-endless-${ENDLESS_LANG}-${n}.png` });
  };
  const visible = (sel) => page.evaluate((q) => [...document.querySelectorAll(q)].some((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'; }), sel);
  const tapAt = async (x, y) => {
    await page.touchscreen.tap(x, y);
    await sleep(280);
  };
  const tapSel = async (sel) => {
    const el = page.locator(sel).filter({ visible: true }).first();
    await el.scrollIntoViewIfNeeded().catch(() => {});
    const b = await el.boundingBox();
    await tapAt(b.x + b.width / 2, b.y + b.height / 2);
  };
  const text = async (sel) => (await page.locator(sel).first().innerText().catch(() => '')).trim();

  /** Plays rounds (first card of the belt, retry through the bench) until `pred` holds or time runs out. */
  async function fightUntil(pred, ms, beltParts) {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      const s = await st();
      if (await pred(s)) return true;
      if (s.phase === 'clash') {
        await waitForFn(async () => (await st()).phase !== 'clash', 45000);
        continue;
      }
      if (s.phase === 'roundEnd') {
        if (await visible('[data-act="returnPrep"]')) await tapSel('[data-act="returnPrep"]');
        else await sleep(300);
        continue;
      }
      if (s.phase === 'repair') {
        await tapSel('.pb-bar__go');
        continue;
      }
      if (s.phase === 'build') {
        await sleep(900);
        const s2 = await st();
        if (s2.phase !== 'build') continue;
        if (s2.conveyor.length > 0) {
          for (const c of s2.conveyor) beltParts?.push(c.part);
          const p = await pts();
          const card = p.parts[s2.conveyor[0].uid];
          if (card) await tapAt(card.x, card.y);
        }
        await tapSel('.pb-bar__go');
        await waitForFn(async () => (await st()).phase !== 'build', 4000);
        continue;
      }
      await sleep(250);
    }
    return false;
  }

  // ---- A) a deterministic jump stands on the ladder ------------------------------------------------
  await page.goto(`${BASE}/?test=1&seed=7&lang=${ENDLESS_LANG}&mode=rogue&round=8`);
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1000);
  let s = await st();
  check(`${tag}: the jump stands on endless round 8, whole, in build phase`, s.round === 8 && s.endless === true && s.phase === 'build' && s.integrity === 2, `round ${s.round} endless ${s.endless} phase ${s.phase}`);
  check(`${tag}: the round badge counts to 999`, (await text('.pb-badge--round')) === ENDLESS_TEXT.badge8, await text('.pb-badge--round'));
  check(`${tag}: an endless round draws its own belt`, s.conveyor.length > 0, `${s.conveyor.length} cards`);
  await shot('01-jump');
  const jumped = await fightUntil((x) => x.round >= 9 && x.phase === 'build', 90000);
  s = await st();
  check(`${tag}: riding round 8 by pointer reaches round 9 on the same machine`, jumped && s.round === 9 && s.endless === true, `round ${s.round} phase ${s.phase}`);
  check(`${tag}: the badge rides along`, (await text('.pb-badge--round')) === ENDLESS_TEXT.badge7.replace('7/', '9/'), await text('.pb-badge--round'));
  check(`${tag}: the round log grew past the story six`, s.roundStatus.length === 9, `${s.roundStatus.length}`);
  await shot('02-round9');

  // ---- B) the story-clear certificate offers the endless ride --------------------------------------
  await page.goto(`${BASE}/?test=1&seed=${ENDLESS_SEED}&lang=${ENDLESS_LANG}&day=${LOOP_DAY}&mode=rogue`);
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(1000);
  const storyOk = await fightUntil((x) => x.certificate === true, 240000);
  s = await st();
  check(`${tag}: the story run clears (seed ${ENDLESS_SEED})`, storyOk && s.outcome === 'factory', `outcome ${s.outcome}`);
  check(`${tag}: the clear certificate's primary button is the endless ride`, (await text('[data-act="endless"]')) === ENDLESS_TEXT.continueBtn, await text('[data-act="endless"]'));
  check(`${tag}: the clear certificate keeps "play again" and today's challenge`, (await page.locator('.pb-pg [data-act="endless"].pb-btn--primary').count()) === 1 && (await page.locator('.pb-pg [data-act="again"]').count()) === 1 && (await page.locator('.pb-pg [data-act="daily"]').count()) === 1);
  await shot('03-clear-cert');
  await tapSel('[data-act="endless"]');
  await sleep(700);
  s = await st();
  check(`${tag}: continuing stands the same machine on round 7`, s.round === 7 && s.endless === true && s.phase === 'build' && !s.certificate, `round ${s.round} endless ${s.endless}`);
  check(`${tag}: the badge says 7/999`, (await text('.pb-badge--round')) === ENDLESS_TEXT.badge7, await text('.pb-badge--round'));
  check(`${tag}: the prep page announces the endless lap`, ENDLESS_TEXT.lapNoticeRe.test(await text('.pb-strip')), await text('.pb-strip'));
  await shot('04-round7-prep');

  // ---- C) the weak jump scraps on the ladder and the endless certificate keeps the best -----------
  await page.goto(`${BASE}/?test=1&seed=7&lang=${ENDLESS_LANG}&mode=rogue&round=7&weak=1`);
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await sleep(900);
  s = await st();
  check(`${tag}: the weak jump fields a bare rocket on round 7`, s.round === 7 && s.endless === true && s.build.loadout.back === 'rocket' && Object.keys(s.build.loadout).length === 1, JSON.stringify(s.build.loadout));
  const scrapOk = await fightUntil((x) => x.certificate === true, 120000);
  s = await st();
  check(`${tag}: the weak ride scraps (both cells gone on the ladder)`, scrapOk && s.certificate && s.outcome === 'scrap', `outcome ${s.outcome}`);
  check(`${tag}: the endless certificate re-titles itself`, (await text('.pb-cert__stamp')).includes(ENDLESS_TEXT.scrapCert), await text('.pb-cert__stamp'));
  check(
    `${tag}: the endless block states the round, the best and the record`,
    ENDLESS_TEXT.reachedRe.test(await text('[data-role="endless-result"]')) && ENDLESS_TEXT.bestRe.test(await text('[data-role="endless-result"]')) && (await text('[data-role="endless-result"]')).includes(ENDLESS_TEXT.newBest),
    await text('[data-role="endless-result"]'),
  );
  check(`${tag}: the local best landed in the progress`, s.meta.endlessBest === 7, `best ${s.meta.endlessBest}`);
  check(`${tag}: the endless ending offers "play again", not another ride`, (await page.locator('.pb-pg [data-act="again"].pb-btn--primary').count()) === 1 && (await page.locator('[data-act="endless"]').count()) === 0);
  await shot('05-scrap-cert');
  check(`${tag}: no horizontal scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1));
  check(`${tag}: no page errors`, errors.length === 0, errors.slice(0, 3).join(' | '));
  await browser.close();
}

try {
  await run('desktop', { width: 1280, height: 800 }, false);
  await run('d1440', { width: 1440, height: 900 }, false);
  await run('m390', { width: 390, height: 844 }, true);
  await run('m360', { width: 360, height: 740 }, true);
  await runTour('tour390', { width: 390, height: 844 }, true);
  await runTour('tourdesk', { width: 1280, height: 800 }, false);
  await runSideways();
  // 1440x900 belt loop: the repair bench after a lost round has no screenshot path in the free run
  // (seed 7 clears round 1), so the five-state set is completed here.
  await runLoop('d1440', { width: 1440, height: 900 }, false, 1);
  await runLoop('m390', { width: 390, height: 844 }, true);
  await runLoop('m360', { width: 360, height: 740 }, false);
  await runDifficulty('d360', { width: 360, height: 740 }, true, true);
  await runDifficulty('ddesk', { width: 1280, height: 800 }, false, false);
  await runEndless('m390', { width: 390, height: 844 });
  await runEndless('ddesk', { width: 1280, height: 800 });
} catch (e) {
  console.log(`FAIL  e2e crashed: ${e && e.stack ? e.stack : e}`);
  failures++;
} finally {
  stop();
}
console.log(failures === 0 ? 'ALL PASS' : `${failures} FAILED`);
process.exit(failures === 0 ? 0 : 1);
