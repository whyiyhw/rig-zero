/**
 * Breakout Campaign e2e (`?test=1&seed=7`) with REAL pointer gestures (desktop mouse + phone touch).
 * Only reads `window.__RIG0_TEST__` and interacts through DOM clicks and real Pointer drags.
 * Viewports: desktop 1280x800, desktop-wide 1366x768, phone 390x844 (touch).
 * Usage: node scripts/e2e-campaign.mjs [outDir]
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

const OUT = process.argv[2] || '/tmp/rig0-campaign';
mkdirSync(OUT, { recursive: true });
const PORT = Number(process.env.E2E_PORT || 5201);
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

async function run(label, viewport, touch, fullWalkthrough, lamps = null) {
  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const ctx = await browser.newContext({
    viewport,
    hasTouch: touch,
    isMobile: touch,
    deviceScaleFactor: touch ? 2 : 1,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(() => {
    window.addEventListener('webglcontextlost', () => {
      window.__RIG0_WGL_LOST__ = (window.__RIG0_WGL_LOST__ || 0) + 1;
    }, true);
  });

  const cdp = touch ? await ctx.newCDPSession(page) : null;
  const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
  const pts = () => page.evaluate(() => window.__RIG0_TEST__.getScreenPoints());
  const waitFor = async (fn, ms = 25000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await fn()) return true;
      await sleep(100);
    }
    return false;
  };
  const shot = (name) => page.screenshot({ path: `${OUT}/${label}-${name}.png` });

  async function drag(from, to) {
    if (!touch) {
      await page.mouse.move(from.x, from.y);
      await page.mouse.down();
      for (let i = 1; i <= 12; i++) {
        await page.mouse.move(from.x + ((to.x - from.x) * i) / 12, from.y + ((to.y - from.y) * i) / 12);
      }
      await sleep(50);
      await page.mouse.up();
    } else {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from.x, y: from.y }] });
      for (let i = 1; i <= 12; i++) {
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [{ x: from.x + ((to.x - from.x) * i) / 12, y: from.y + ((to.y - from.y) * i) / 12 }],
        });
      }
      await sleep(50);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await sleep(450);
  }

  async function tap(sel) {
    const loc = page.locator(sel).first();
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    if (!box) throw new Error(`Missing element ${sel}`);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    if (!touch) {
      await page.mouse.click(x, y);
    } else {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await sleep(220);
  }

  async function dragPartToSlot(partId, slotId) {
    for (let retry = 0; retry < 2; retry++) {
      let s = await st();
      if (s.loadout[slotId] === partId) return;
      for (const existingSlot of Object.keys(s.loadout)) {
        if (s.loadout[existingSlot] === partId) {
          const p = await pts();
          await drag(p.slots[existingSlot], p.slots[slotId]);
          if ((await st()).loadout[slotId] === partId) return;
        }
      }
      for (let attempt = 0; attempt <= s.pages; attempt++) {
        s = await st();
        const hit = s.conveyor.find((c) => c.part === partId);
        if (hit) {
          await sleep(450);
          const p = await pts();
          if (p.parts[hit.uid] && p.slots[slotId]) {
            const to = p.slots[slotId];
            await drag(p.parts[hit.uid], { x: to.x, y: to.y + (p.dragLift ?? 0) });
            if ((await st()).loadout[slotId] === partId) return;
          }
        }
        // The pager hides itself when the tray fits one page, so a stale `pages` reading must not
        // make the helper wait on a hidden button (timeout, not a real failure).
        const pager = page.locator('[data-role="campaign-stage-hud"] [data-act="nextPage"]').first();
        if (s.pages > 1 && (await pager.isVisible().catch(() => false)) && !(await pager.isDisabled().catch(() => true))) {
          await tap('[data-role="campaign-stage-hud"] [data-act="nextPage"]');
          await sleep(450);
        } else {
          break;
        }
      }
    }
    throw new Error(`Could not mount ${partId} into ${slotId}`);
  }

  async function setLoadout(want) {
    let s = await st();
    const keepParts = new Set(Object.values(want));
    // First clear any slot whose part does not belong in `want`, or whose slot holds a different wanted part
    for (const slot of ['ext_front', 'front', 'top', 'core', 'back', 'ext_rear']) {
      const cur = s.loadout[slot];
      if (!cur) continue;
      if (!keepParts.has(cur)) {
        const p = await pts();
        const offX = 24;
        const offY = Math.max(240, Math.min(viewport.height - 260, p.slots[slot].y));
        await drag(p.slots[slot], { x: offX, y: offY });
        s = await st();
      }
    }
    for (const [slot, part] of Object.entries(want)) {
      await dragPartToSlot(part, slot);
    }
  }

  async function verifyBuildGeometry(tag) {
    const geom = await page.evaluate(() => {
      const pts = window.__RIG0_TEST__.getScreenPoints();
      const overlays = [...document.querySelectorAll('[data-role="campaign-stage-hud"] .lab-boardwrap, [data-role="campaign-stage-hud"] .cmp-controls, [data-role="campaign-stage-hud"] .lab-oc, [data-role="campaign-stage-hud"] .lab-bar')]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0);
      const hits = (pt) => overlays.some((r) => pt.x >= r.left && pt.x <= r.right && pt.y >= r.top && pt.y <= r.bottom);
      const badSlots = Object.entries(pts.slots).filter(([, p]) => hits(p)).map(([k]) => k);
      const badParts = Object.entries(pts.parts).filter(([, p]) => hits(p)).map(([k]) => k);
      const blockedParts = Object.entries(pts.parts)
        .map(([k, p]) => ({ k, tag: document.elementFromPoint(p.x, p.y)?.tagName || null }))
        .filter((x) => x.tag !== 'CANVAS');
      const oc = document.querySelector('[data-role="campaign-stage-hud"] .lab-oc');
      const ctrl = document.querySelector('[data-role="campaign-stage-hud"] .cmp-controls');
      const ocBottomStyle = oc ? parseFloat(oc.style.bottom || '0') : 0;
      const ocRect = oc?.getBoundingClientRect();
      const ctrlRect = ctrl?.getBoundingClientRect();
      const ctrlAboveOc = !ocRect || !ctrlRect || ctrlRect.bottom <= ocRect.top + 1;
      return { badSlots, badParts, blockedParts, ocBottomStyle, ctrlAboveOc };
    });
    check(
      `${label} ${tag}: slots & tray parts clear of HUD overlays`,
      geom.badSlots.length === 0 &&
        geom.badParts.length === 0 &&
        geom.blockedParts.length === 0 &&
        geom.ocBottomStyle >= 100 &&
        geom.ctrlAboveOc,
      JSON.stringify(geom),
    );
  }

  async function launchAndSettle(salvagePick) {
    await tap('[data-role="campaign-stage-hud"] [data-act="launch"]');
    await waitFor(async () => (await st()).view === 'clash');
    await waitFor(async () => {
      const v = (await st()).view;
      return v === 'salvage' || v === 'result';
    }, 25000);
    if ((await st()).view === 'salvage' && salvagePick) {
      await tap(`[data-act="pickSalvage"][data-arg="${salvagePick}"]`);
      await waitFor(async () => (await st()).view === 'result');
    }
    return st();
  }

  // ---- Load Zero Bay Hub ----
  await page.goto(`${BASE}/?test=1&seed=7&lang=zh&mode=campaign${lamps === null ? '' : `&lamps=${lamps}`}`);
  await waitFor(async () => (await page.evaluate(() => Boolean(window.__RIG0_TEST__))) === true);
  await sleep(750);
  let s = await st();
  check(`${label}: initial landing is campaign hub`, s.mode === 'campaign' && s.view === 'hub');
  if (lamps === null) {
    check(`${label}: initial lamps 0/6 and rogue locked`, s.save.prototypes.length === 0 && (await page.locator('[data-act="rogue"]').count()) === 0);
  }
  check(`${label}: single WebGL canvas mounted`, (await page.locator('canvas').count()) === 1);
  await shot('01-hub-first');

  // ---- Phase 2: all 6 zones / 30 stages are on the hub map ----
  check(
    `${label}: hub lists 6 zones and 30 stages`,
    (await page.locator('.hub-zone').count()) === 6 && (await page.locator('.hub-stagebtn').count()) === 30,
    `zones=${await page.locator('.hub-zone').count()} stages=${await page.locator('.hub-stagebtn').count()}`,
  );
  check(`${label}: zone heads carry the 4 Phase-2 track modifiers`, (await page.locator('.hub-modchip').count()) === 4);
  check(`${label}: zone 3-6 stages start locked`, await page.locator('[data-act="play"][data-arg="3-1"]').isDisabled());
  const hubDock = await page.evaluate(() => {
    const dock = document.querySelector('.hub-dock');
    if (!dock) return null;
    const last = dock.querySelectorAll('.hub-zone')[dock.querySelectorAll('.hub-zone').length - 1];
    return { scrollable: dock.scrollHeight > dock.clientHeight + 1, lastVisible: Boolean(last) };
  });
  check(`${label}: hub dock scrolls to reach zones 3-6`, hubDock?.scrollable === true && hubDock?.lastVisible === true, JSON.stringify(hubDock));
  await page.locator('.hub-dock').evaluate((d) => d.scrollTo({ top: d.scrollHeight }));
  await sleep(250);
  await shot('01b-hub-zones-3-6');
  await page.locator('.hub-dock').evaluate((d) => d.scrollTo({ top: 0 }));
  await sleep(200);

  // ---- Stage 1-1: Fail -> Retry ("again") regression guard + real pointer drag install + clear ----
  await tap('[data-act="play"][data-arg="1-1"]');
  await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '1-1');
  await sleep(900);
  await verifyBuildGeometry('1-1');
  // Deliberately lose once with only duck_head, then click "again" ("回去改车") and verify conveyor stays unblocked
  await setLoadout({ top: 'duck_head' });
  s = await launchAndSettle(null);
  check(`${label}: 1-1 deliberate loss enters result`, s.view === 'result' && s.lastResult?.cleared === false);
  await tap('[data-role="campaign-stage-hud"] [data-act="again"]');
  await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '1-1');
  await sleep(600);
  await verifyBuildGeometry('1-1-after-again');
  await setLoadout({ back: 'rocket', front: 'anvil', top: 'spring' });
  s = await st();
  check(`${label}: 1-1 real pointer drag mounted rocket, anvil & spring`, s.loadout.back === 'rocket' && s.loadout.front === 'anvil' && s.loadout.top === 'spring');
  await shot('02-1-1-build');

  await tap('[data-role="campaign-stage-hud"] [data-act="launch"]');
  await waitFor(async () => (await st()).view === 'clash');
  check(`${label}: 1-1 clash started with clash audioPhase`, (await st()).audioPhase === 'clash');
  await waitFor(async () => (await st()).view === 'salvage', 25000);
  s = await st();
  check(`${label}: 1-1 cleared with replayMatches & opened salvage`, s.lastResult?.cleared === true && s.lastResult?.replayMatches === true && s.salvageOptions.length === 3);
  check(`${label}: 1-1 turned off Lamp 1`, s.save.prototypes.includes('stage_1_1'));
  // v0.6: the same lamp state rides inline on the prototype tag strip, readable without a tooltip.
  await waitFor(async () => (await page.locator('.hub-proto__tag .hub-proto__dot.is-off').count()) === s.save.prototypes.length, 4000);
  check(`${label}: the prototype strip carries the lamp state inline`, (await page.locator('.hub-proto__tag .hub-proto__dot.is-off').count()) === s.save.prototypes.length);
  await shot('03-salvage');

  await tap('[data-act="pickSalvage"][data-arg="wedge"]');
  await waitFor(async () => (await st()).view === 'result');
  s = await st();
  check(`${label}: salvage added wedge, recorded blueprints, and +2 scrap`, Boolean(s.save.inventory.wedge) && s.save.scrap >= 2 && s.save.seenBlueprints.length >= 2);
  await shot('04-1-1-result');

  // Back to Hub & check lamps + Garage ★1->★2 upgrade
  await tap('[data-role="campaign-stage-hud"] [data-act="hub"]');
  await waitFor(async () => (await st()).view === 'hub');
  if (lamps === null) check(`${label}: Hub shows 1 lamp off`, (await page.locator('.hub-lamp.is-off').count()) === 1);
  await tap('[data-act="garage"]');
  await waitFor(async () => (await page.locator('[data-panel="garage"]').count()) === 1);
  check(`${label}: Garage shows collection & mastery summary`, (await page.locator('[data-role="garage-collection"]').count()) === 1);
  await tap('[data-act="upgrade"][data-arg="rocket"]');
  s = await st();
  check(`${label}: Garage upgraded rocket to ★2`, s.save.inventory.rocket?.star === 2);
  await shot('05-garage');
  await tap('[data-act="closeGarage"]');

  if (fullWalkthrough) {
    // ---- Stage 1-2: move mounted slot via real pointer drag + clear ----
    await tap('[data-act="play"][data-arg="1-2"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '1-2');
    await sleep(900);
    // Test real pointer drag slot move: anvil front -> core (before clearing spring)
    if ((await st()).loadout.front === 'anvil') {
      const p = await pts();
      await drag(p.slots.front, p.slots.core);
      s = await st();
      check(`${label}: 1-2 real pointer drag moved anvil to core slot`, s.loadout.core === 'anvil');
    }
    await setLoadout({ back: 'rocket', front: 'anvil' });
    s = await launchAndSettle('firework');
    check(`${label}: 1-2 cleared`, s.lastResult?.cleared === true && s.lastResult?.replayMatches === true);

    // ---- Stage 1-3 ----
    await tap('[data-role="campaign-stage-hud"] [data-act="next"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '1-3');
    await sleep(900);
    await setLoadout({ back: 'rocket', front: 'spring' });
    s = await launchAndSettle('gas_canister');
    check(`${label}: 1-3 cleared`, s.lastResult?.cleared === true && s.lastResult?.replayMatches === true);

    // ---- Stage 1-4: Conveyor trial 2-step ----
    await tap('[data-role="campaign-stage-hud"] [data-act="next"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '1-4');
    await sleep(900);
    check(`${label}: 1-4 launch disabled before 2 conveyor picks`, await page.locator('[data-role="campaign-stage-hud"] [data-act="launch"]').isDisabled());
    await dragPartToSlot('wedge', 'front');
    check(`${label}: 1-4 launch still disabled after step 1`, (await st()).conveyorStep === 1 && await page.locator('[data-role="campaign-stage-hud"] [data-act="launch"]').isDisabled());
    await dragPartToSlot('gas_canister', 'back');
    s = await st();
    check(`${label}: 1-4 step 2 unlocks launch`, s.conveyorStep === 2 && !(await page.locator('[data-role="campaign-stage-hud"] [data-act="launch"]').isDisabled()));
    s = await launchAndSettle(null);
    check(`${label}: 1-4 conveyor trial cleared`, s.lastResult?.cleared === true && s.lastResult?.replayMatches === true);

    // ---- Stage 1-5 Boss -> Lamp 2 off ----
    await tap('[data-role="campaign-stage-hud"] [data-act="next"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '1-5');
    await sleep(900);
    await verifyBuildGeometry('1-5-after-conveyor-next');
    await setLoadout({ back: 'rocket', front: 'anvil' });
    s = await launchAndSettle('wedge');
    check(`${label}: 1-5 Boss cleared & Lamp 2 off`, s.lastResult?.cleared === true && s.save.prototypes.includes('zone_1_boss'));

    // ---- Stage 2-1 (oilFloor + unlocks crawler) ----
    await tap('[data-role="campaign-stage-hud"] [data-act="next"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '2-1');
    await sleep(900);
    check(`${label}: 2-1 shows oilFloor trackMod badge`, (await page.locator('.cmp-tag.is-mod').count()) === 1);
    await setLoadout({ back: 'rocket', front: 'spring' });
    s = await launchAndSettle('twin_turbo');
    check(`${label}: 2-1 cleared & unlocked crawler`, s.lastResult?.cleared === true && s.save.chassis.includes('crawler'));

    // ---- Stage 2-2 (switch to crawler) ----
    await tap('[data-role="campaign-stage-hud"] [data-act="next"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '2-2');
    await tap('[data-act="chassis"][data-arg="crawler"]');
    await sleep(900);
    await setLoadout({ back: 'rocket', front: 'wedge', ext_front: 'firework' });
    s = await launchAndSettle('oil_sprayer');
    check(`${label}: 2-2 cleared`, s.lastResult?.cleared === true && s.lastResult?.replayMatches === true);

    // ---- Stage 2-3 ----
    await tap('[data-role="campaign-stage-hud"] [data-act="next"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '2-3');
    await sleep(900);
    await setLoadout({ back: 'rocket', front: 'wedge', ext_front: 'firework' });
    s = await launchAndSettle('buzzsaw');
    check(`${label}: 2-3 cleared`, s.lastResult?.cleared === true && s.lastResult?.replayMatches === true);

    // ---- Stage 2-4 (Conveyor Trial II — resets cleanly to standard chassis) ----
    await tap('[data-role="campaign-stage-hud"] [data-act="next"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '2-4');
    await sleep(900);
    check(`${label}: 2-4 resets to standard chassis`, (await st()).chassisId === 'standard');
    await dragPartToSlot('wedge', 'front');
    await dragPartToSlot('rocket', 'back');
    s = await launchAndSettle(null);
    check(`${label}: 2-4 conveyor trial cleared`, s.lastResult?.cleared === true && s.lastResult?.replayMatches === true);

    // ---- Stage 2-5 Boss (oilFloor Crawler Boss -> Lamp 3 + phase1Certified + Rogue unlocked) ----
    await tap('[data-role="campaign-stage-hud"] [data-act="next"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '2-5');
    await tap('[data-act="chassis"][data-arg="crawler"]');
    await sleep(900);
    await setLoadout({ back: 'rocket', front: 'wedge' });
    s = await launchAndSettle('mini_welder');
    check(`${label}: 2-5 Boss cleared, Lamp 3 off, phase1Certified`, s.lastResult?.cleared === true && s.save.prototypes.includes('zone_2_boss') && s.save.phase1Certified);

    await tap('[data-role="campaign-stage-hud"] [data-act="hub"]');
    await waitFor(async () => (await st()).view === 'hub');
    check(`${label}: Hub shows 3 lamps off and unlocks Rogue & Daily`, (await page.locator('.hub-lamp.is-off').count()) === 3 && (await page.locator('[data-act="rogue"]').count()) === 1 && (await page.locator('[data-act="daily"]').count()) === 1);
    await shot('06-hub-certified');

    // ---- 3x Hub <-> Rogue round-trips + Space launch check ----
    for (let rt = 1; rt <= 3; rt++) {
      const btn = rt === 3 ? '[data-act="daily"]' : '[data-act="rogue"]';
      await tap(btn);
      await waitFor(async () => {
        const cur = await st();
        return cur.mode !== 'campaign' && typeof cur.round === 'number';
      });
      await sleep(300);
      const canvasCount = await page.locator('canvas').count();
      const rs = await st();
      check(`${label}: round-trip ${rt} entered ${rt === 3 ? 'daily' : 'rogue'} on single canvas`, canvasCount === 1 && (rt === 3 ? rs.mode === 'daily' : rs.mode === 'free'));
      await tap('[data-act="menu"]');
      await waitFor(async () => (await page.locator('[data-act="hub"]:visible').count()) === 1);
      await tap('[data-act="hub"]');
      await waitFor(async () => (await st()).mode === 'campaign' && (await st()).view === 'hub');
    }
    check(`${label}: zero rogue DOM leftovers after round-trips`, (await page.locator('[data-role="hub-hud"]').count()) === 1 && (await page.locator('.pb-top').count()) === 0);

    // Space key guard + mid-clash language switch guard: Space launches once cleanly, switching lang mid-clash never hardlocks
    await tap('[data-act="play"][data-arg="1-1"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === '1-1');
    await sleep(900);
    await setLoadout({ back: 'rocket', front: 'anvil', top: 'spring' });
    await page.keyboard.press('Space');
    await page.keyboard.press('Space');
    await waitFor(async () => (await st()).view === 'clash');
    await tap('[data-role="campaign-stage-hud"] [data-act="langmenu"]');
    await tap('[data-role="campaign-stage-hud"] [data-act="lang"][data-arg="en"]');
    const settledAfterLang = await waitFor(async () => (await st()).view === 'result', 25000);
    check(`${label}: mid-clash locale switch finishes cleanly without hardlock`, settledAfterLang && (await st()).locale === 'en');
    await tap('[data-role="campaign-stage-hud"] [data-act="langmenu"]');
    await tap('[data-role="campaign-stage-hud"] [data-act="lang"][data-arg="zh"]');
    await tap('[data-role="campaign-stage-hud"] [data-act="hub"]');
    await waitFor(async () => (await st()).view === 'hub');
  }

  // ---- GATE-0 finale walkthrough (`?lamps=6` seeded six lamps; same real-pointer helpers) ----
  if (lamps !== null) {
    s = await st();
    check(`${label}: six lamps are pre-lit`, s.save.prototypes.length === 6 && (await page.locator('.hub-lamp.is-off').count()) === 6);
    check(
      `${label}: hub opens the GATE-0 finale once all lamps are dark`,
      (await page.locator('[data-act="play"][data-arg="gate-0"]:not([disabled])').count()) === 1,
    );
    await page.locator('.hub-dock').evaluate((d) => d.scrollTo({ top: 0 }));
    await sleep(200);
    await shot('09-gate-open');

    await tap('[data-act="play"][data-arg="gate-0"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === 'gate-0');
    await sleep(900);
    check(`${label}: entering the finale opens the gate-0 build page`, (await st()).stageId === 'gate-0');
    await setLoadout({ back: 'rocket', front: 'anvil', top: 'spring' });
    s = await st();
    check(`${label}: finale build page accepts a machine`, Object.keys(s.loadout).length >= 2, JSON.stringify(s.loadout));
    await shot('10-gate-build');

    await tap('[data-role="campaign-stage-hud"] [data-act="launch"]');
    await waitFor(async () => (await st()).view === 'clash');
    check(`${label}: finale phase 1 started the gatekeeper clash`, (await st()).audioPhase === 'clash');
    const after = await waitFor(async () => {
      const cur = await st();
      return cur.view === 'result' || (cur.view === 'clash' && cur.lastResult !== null);
    }, 30000);
    s = await st();
    check(`${label}: finale reaches a verdict without a hardlock`, after === true && (s.view === 'result' || s.view === 'clash'), s.view);
    await shot('11-gate-verdict');
    await tap('[data-role="campaign-stage-hud"] [data-act="hub"]');
    await waitFor(async () => (await st()).view === 'hub');
  }

  // ---- Language switch zh -> en: zero CJK characters anywhere ----
  await tap('[data-role="hub-hud"] [data-act="langmenu"]');
  await tap('[data-role="hub-hud"] [data-act="lang"][data-arg="en"]');
  await sleep(250);
  const bodyEn = await page.locator('body').innerText();
  check(`${label}: en hub has zero CJK characters`, !/[\u4e00-\u9fff]/.test(bodyEn));
  // Every Phase 2 stage brief must be translated too (no zh-only fallback titles)
  check(
    `${label}: en hub shows translated zone 3-6 stage names`,
    (await page.locator('.hub-stagebtn__name').count()) === 30 && /Arc Handler/.test(bodyEn) && /Gate Captain/.test(bodyEn),
  );
  await shot('07-hub-en');

  // Check build page in en as well
  await tap('[data-act="play"][data-arg="1-2"]');
  await waitFor(async () => (await st()).view === 'build');
  await sleep(900);
  const buildEn = await page.locator('body').innerText();
  check(`${label}: en build has zero CJK characters`, !/[\u4e00-\u9fff]/.test(buildEn));
  await shot('08-build-en');

  const wgl = await page.evaluate(() => window.__RIG0_WGL_LOST__ || 0);
  check(`${label}: zero WebGL context loss`, wgl === 0, `lost=${wgl}`);
  check(`${label}: zero console/page errors`, errors.length === 0, errors.join(' | '));
  await browser.close();
}

async function runEndgamePolish(label, viewport, touch, checkGateBuild = false) {
  const browser = await chromium.launch({
    executablePath: findChromium(),
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  const ctx = await browser.newContext({
    viewport,
    hasTouch: touch,
    isMobile: touch,
    deviceScaleFactor: touch ? 2 : 1,
  });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  await page.addInitScript(() => {
    window.addEventListener('webglcontextlost', () => {
      window.__RIG0_WGL_LOST__ = (window.__RIG0_WGL_LOST__ || 0) + 1;
    }, true);
  });

  const cdp = touch ? await ctx.newCDPSession(page) : null;
  const st = () => page.evaluate(() => window.__RIG0_TEST__.getStatus());
  const waitFor = async (fn, ms = 25000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await fn()) return true;
      await sleep(100);
    }
    return false;
  };
  const shot = (name) => page.screenshot({ path: `${OUT}/${label}-${name}.png` });
  async function tap(sel) {
    const loc = page.locator(sel).first();
    await loc.scrollIntoViewIfNeeded();
    const box = await loc.boundingBox();
    if (!box) throw new Error(`Missing element ${sel}`);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    if (!touch) {
      await page.mouse.click(x, y);
    } else {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    }
    await sleep(220);
  }

  // A. Broken GATE-0 -> Endless Overload 1-5 + Daily zero-impact
  await page.goto(`${BASE}/?test=1&seed=7&lang=zh&broken=1`);
  await waitFor(async () => (await page.evaluate(() => Boolean(window.__RIG0_TEST__))) === true);
  await sleep(600);
  let s = await st();
  check(`${label}: broken save unlocks Overload 1-5`, s.save.gateBroken === true && s.overloadUnlocked === 5 && s.overloadPick === 1);
  check(`${label}: broken hub switches banner to Endless Overload (no dead gate-0 CTA)`, (await page.locator('[data-act="play"][data-arg="gate-0"]').count()) === 0 && (await page.locator('[data-role="overload-badge"]').count()) === 1);
  // v0.6 hub polish: one banner at a time, and none of them carries a disabled button any more.
  check(
    `${label}: the hub speaks in a single banner with no dead CTA`,
    (await page.locator('.hub-dock .hub-banner').count()) === 1 && (await page.locator('.hub-dock .hub-banner button[disabled]').count()) === 0 && (await page.locator('.hub-dock .hub-banner [data-act="rogue"]').count()) === 1,
  );
  const topbarOk = await page.evaluate(() => {
    const top = document.querySelector('.hub-top');
    return top ? top.scrollWidth <= top.clientWidth + 1 : false;
  });
  check(`${label}: hub topbar has zero horizontal overflow`, topbarOk);

  await page.locator('.hub-dock').evaluate((d) => d.scrollTo({ top: d.scrollHeight }));
  await sleep(250);
  await tap('[data-act="pickOverload"][data-arg="3"]');
  s = await st();
  check(`${label}: overload picker selects level 3 with rule text`, s.overloadPick === 3 && (await page.locator('[data-role="hub-olrule"]').count()) === 1);
  await shot('12-endgame-hub-zh');

  await tap('.hub-modedock [data-act="rogue"]');
  await waitFor(async () => (await st()).mode === 'free');
  await sleep(300);
  const rs = await st();
  check(`${label}: entering rogue from hub starts directly at Overload 3`, rs.mode === 'free' && rs.overload === 3 && rs.meta.overload === 5);

  await tap('[data-act="menu"]');
  await waitFor(async () => (await page.locator('[data-act="hub"]:visible').count()) === 1);
  await tap('[data-act="hub"]');
  await waitFor(async () => (await st()).mode === 'campaign' && (await st()).view === 'hub');

  // v0.6: the bay remembers the deepest endless ride and shows it next to the dock title.
  await page.goto(`${BASE}/?test=1&seed=7&lang=zh&broken=1&best=45`);
  await waitFor(async () => (await page.evaluate(() => Boolean(window.__RIG0_TEST__))) === true);
  await sleep(500);
  check(`${label}: the bay shows the endless best chip (zh)`, (await page.locator('[data-role="endless-best"]').innerText().catch(() => '')) === '无尽最佳 · 第 45 轮');
  await tap('[data-role="hub-hud"] [data-act="langmenu"]');
  await tap('[data-role="hub-hud"] [data-act="lang"][data-arg="en"]');
  await sleep(250);
  check(`${label}: the endless best chip translates (en)`, (await page.locator('[data-role="endless-best"]').innerText().catch(() => '')) === 'Endless best · round 45');
  await page.goto(`${BASE}/?test=1&seed=7&lang=zh&broken=1`);
  await waitFor(async () => (await page.evaluate(() => Boolean(window.__RIG0_TEST__))) === true);
  await sleep(400);
  check(`${label}: no endless chip without a ride`, (await page.locator('[data-role="endless-best"]').count()) === 0);

  await page.locator('.hub-dock').evaluate((d) => d.scrollTo({ top: d.scrollHeight }));
  await sleep(200);
  await tap('[data-act="daily"]');
  await waitFor(async () => (await st()).mode === 'daily');
  await sleep(300);
  const ds = await st();
  check(`${label}: daily challenge stays at overload 0 (zero impact)`, ds.mode === 'daily' && ds.overload === 0);

  await tap('[data-act="menu"]');
  await waitFor(async () => (await page.locator('[data-act="hub"]:visible').count()) === 1);
  await tap('[data-act="hub"]');
  await waitFor(async () => (await st()).mode === 'campaign' && (await st()).view === 'hub');

  // B. Mastered 27/27 + 30/30 full-star collection (zh & en)
  await page.goto(`${BASE}/?test=1&seed=7&lang=zh&mastered=1`);
  await waitFor(async () => (await page.evaluate(() => Boolean(window.__RIG0_TEST__))) === true);
  await sleep(600);
  s = await st();
  check(
    `${label}: mastered save reports 27/27 owned, 27/27 ★3, 30/30 full-star (84 stars)`,
    s.collection.ownedParts === 27 &&
      s.collection.maxedParts === 27 &&
      s.collection.fullStarredStages === 30 &&
      s.collection.starsEarned === 84 &&
      s.collection.fullCodex &&
      s.collection.fullMaxStars &&
      s.collection.allStagesFullStars,
  );
  check(`${label}: hub collection lights all 3 mastery badges`, (await page.locator('[data-role="hub-collection"] .hub-ach.is-done').count()) === 3);
  // v0.6: a fully cleared save is greeted as finished — one celebration banner that hands the
  // player to the endless ladder, and no "continue" pointer at an already-cleared stage.
  check(
    `${label}: the completed bay celebrates and points at the endless ride`,
    /30 关全部通关/.test(await page.locator('.hub-dock .hub-banner').innerText().catch(() => '')) &&
      (await page.locator('.hub-dock .hub-banner').count()) === 1 &&
      (await page.locator('.hub-dock .hub-banner [data-act="rogue"]').count()) === 1 &&
      (await page.locator('.hub-stagebtn.is-next').count()) === 0,
  );

  await tap('[data-act="garage"]');
  await waitFor(async () => (await page.locator('[data-panel="garage"]').count()) === 1);
  check(`${label}: garage modal lights all 3 mastery badges`, (await page.locator('[data-role="garage-collection"] .hub-ach.is-done').count()) === 3);
  await shot('13-mastered-garage-zh');
  await tap('[data-act="closeGarage"]');

  await tap('[data-role="hub-hud"] [data-act="langmenu"]');
  await tap('[data-role="hub-hud"] [data-act="lang"][data-arg="en"]');
  await sleep(250);
  await page.locator('.hub-dock').evaluate((d) => d.scrollTo({ top: d.scrollHeight }));
  await sleep(200);
  const enHubText = await page.locator('body').innerText();
  check(`${label}: en mastered hub has zero CJK & shows 27/27`, !/[\u4e00-\u9fff]/.test(enHubText) && /27\/27/.test(enHubText));
  await shot('14-endgame-hub-en');

  await tap('[data-act="garage"]');
  await waitFor(async () => (await page.locator('[data-panel="garage"]').count()) === 1);
  const enGarageCheck = await page.evaluate(() => {
    const modal = document.querySelector('.hub-modal');
    const txt = document.body.innerText;
    return {
      noCjk: !/[\u4e00-\u9fff]/.test(txt),
      noOverflow: modal ? modal.scrollWidth <= modal.clientWidth + 1 : false,
    };
  });
  check(`${label}: en mastered garage has zero CJK and zero horizontal overflow`, enGarageCheck.noCjk && enGarageCheck.noOverflow, JSON.stringify(enGarageCheck));
  await shot('15-mastered-garage-en');
  await tap('[data-act="closeGarage"]');

  // C. Narrow-screen GATE-0 build page chip & red-zone rule readability
  if (checkGateBuild) {
    await page.goto(`${BASE}/?test=1&seed=7&lang=zh&lamps=6`);
    await waitFor(async () => (await page.evaluate(() => Boolean(window.__RIG0_TEST__))) === true);
    await sleep(600);
    await tap('[data-act="play"][data-arg="gate-0"]');
    await waitFor(async () => (await st()).view === 'build' && (await st()).stageId === 'gate-0');
    await sleep(700);
    const gateUiZh = await page.evaluate(() => {
      const board = document.querySelector('[data-role="campaign-stage-hud"] .lab-board')?.getBoundingClientRect();
      const cap = document.querySelector('[data-role="campaign-stage-hud"] .lab-goalcap')?.getBoundingClientRect();
      const quote = document.querySelector('[data-role="campaign-stage-hud"] .lab-board__quote')?.textContent ?? '';
      const fixedChips = [...document.querySelectorAll('[data-role="campaign-stage-hud"] .cmp-tag.is-mod, [data-role="campaign-stage-hud"] .cmp-tag.is-gatephase')];
      const chipsFit = fixedChips.length === 2 && fixedChips.every((el) => el.scrollWidth <= el.clientWidth + 1);
      return { capClear: Boolean(board && cap && cap.top >= board.bottom - 1), hasRule: /2\.05/.test(quote), chipsFit };
    });
    check(`${label}: gate-0 build chips unclipped & goalcap clear of board (zh)`, gateUiZh.capClear && gateUiZh.hasRule && gateUiZh.chipsFit, JSON.stringify(gateUiZh));
    await shot('16-phone-gate-build-zh');

    await tap('[data-role="campaign-stage-hud"] [data-act="langmenu"]');
    await tap('[data-role="campaign-stage-hud"] [data-act="lang"][data-arg="en"]');
    await sleep(300);
    const gateUiEn = await page.evaluate(() => {
      const board = document.querySelector('[data-role="campaign-stage-hud"] .lab-board')?.getBoundingClientRect();
      const cap = document.querySelector('[data-role="campaign-stage-hud"] .lab-goalcap')?.getBoundingClientRect();
      const fixedChips = [...document.querySelectorAll('[data-role="campaign-stage-hud"] .cmp-tag.is-mod, [data-role="campaign-stage-hud"] .cmp-tag.is-gatephase')];
      const chipsFit = fixedChips.length === 2 && fixedChips.every((el) => el.scrollWidth <= el.clientWidth + 1);
      return { capClear: Boolean(board && cap && cap.top >= board.bottom - 1), noCjk: !/[\u4e00-\u9fff]/.test(document.body.innerText), chipsFit };
    });
    check(`${label}: gate-0 build chips unclipped & zero CJK (en)`, gateUiEn.capClear && gateUiEn.noCjk && gateUiEn.chipsFit, JSON.stringify(gateUiEn));
    await shot('17-phone-gate-build-en');
  }

  const wgl = await page.evaluate(() => window.__RIG0_WGL_LOST__ || 0);
  check(`${label}: zero WebGL context loss`, wgl === 0, `lost=${wgl}`);
  check(`${label}: zero console/page errors`, errors.length === 0, errors.join(' | '));
  await browser.close();
}

await run('desktop', { width: 1280, height: 800 }, false, true);
await run('desktop-wide', { width: 1366, height: 768 }, false, false);
await run('phone', { width: 390, height: 844 }, true, false);
await run('gate', { width: 1280, height: 800 }, false, false, 6);
await runEndgamePolish('polish-desktop', { width: 1280, height: 800 }, false, false);
await runEndgamePolish('polish-wide', { width: 1366, height: 768 }, false, false);
await runEndgamePolish('polish-phone', { width: 390, height: 844 }, true, true);

stop();
console.log(`\nTotal failures: ${failures}`);
process.exit(failures === 0 ? 0 : 1);
