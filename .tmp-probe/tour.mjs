import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { existsSync, readdirSync, mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
function findChromium() {
  const root = `${homedir()}/Library/Caches/ms-playwright`;
  const dirs = readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const d of dirs) {
    const app = `${root}/${d}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
    if (existsSync(app)) return app;
  }
}
mkdirSync('/tmp/tour-shots', { recursive: true });
const PORT = 5202;
const BASE = `http://127.0.0.1:${PORT}`;
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' });
process.on('exit', () => server.kill('SIGTERM'));
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const results = [];
for (const vp of [{ width: 390, height: 844, touch: true }, { width: 1280, height: 800, touch: false }, { width: 360, height: 740, touch: true }]) {
  for (const lang of ['zh', 'en']) {
    const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.touch, isMobile: vp.touch });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log('PAGEERROR', String(e)));
    await page.goto(`${BASE}/?test=1&seed=7&lang=${lang}&onboarding=1`);
    await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
    await new Promise((r) => setTimeout(r, 1600));
    const r = await page.evaluate(() => {
      const card = document.querySelector('.pb-tour__card');
      const p = window.__RIG0_TEST__.getScreenPoints();
      const boxOf = (el) => { if (!el) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom), w: Math.round(b.width), h: Math.round(b.height) }; };
      const slots = Object.entries(p.slots).map(([k, q]) => ({ k, ...q }));
      const minY = Math.min(...slots.map((s) => s.y));
      const maxX = Math.max(...slots.map((s) => s.x));
      const minX = Math.min(...slots.map((s) => s.x));
      return { card: boxOf(card), bar: boxOf(document.querySelector('.pb-bar')), belt: Object.values(p.parts).map((q) => ({ x: Math.round(q.x), y: Math.round(q.y) })), slotTop: Math.round(minY), slotX: [Math.round(minX), Math.round(maxX)], step: document.querySelector('.pb-tour__step')?.textContent, vh: innerHeight };
    });
    await page.screenshot({ path: `/tmp/tour-shots/${vp.width}-${lang}-1.png` });
    // next -> screen 2, 3
    for (const step of [2, 3]) {
      const btn = page.locator('[data-role="tour-next"]');
      if (vp.touch) { const b = await btn.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); } else await btn.click();
      await new Promise((r) => setTimeout(r, 250));
      await page.screenshot({ path: `/tmp/tour-shots/${vp.width}-${lang}-${step}.png` });
    }
    const after = await page.evaluate(() => ({ open: !!document.querySelector('.pb-tour--open'), step: document.querySelector('.pb-tour__step')?.textContent }));
    results.push({ vp: vp.width + 'x' + vp.height, lang, ...r, after });
    await ctx.close();
  }
}
console.log(JSON.stringify(results, null, 1));
await browser.close();
process.exit(0);
