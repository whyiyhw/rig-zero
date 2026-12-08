import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { existsSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
function findChromium() {
  const root = `${homedir()}/Library/Caches/ms-playwright`;
  const dirs = readdirSync(root).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const d of dirs) {
    const app = `${root}/${d}/chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing`;
    if (existsSync(app)) return app;
  }
}
const PORT = 5201;
const BASE = `http://127.0.0.1:${PORT}`;
const server = spawn('npx', ['vite', '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { stdio: 'ignore' });
process.on('exit', () => server.kill('SIGTERM'));
for (let i = 0; i < 60; i++) { try { if ((await fetch(BASE)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 500)); }
const browser = await chromium.launch({ executablePath: findChromium(), args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
for (const vp of [{ width: 390, height: 844 }, { width: 1280, height: 800 }, { width: 360, height: 740 }]) {
  const ctx = await browser.newContext({ viewport: vp, hasTouch: vp.width < 500, isMobile: vp.width < 500 });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/?test=1&seed=7&lang=zh`);
  await page.waitForFunction(() => !!window.__RIG0_TEST__, null, { timeout: 30000 });
  await new Promise((r) => setTimeout(r, 1500));
  const r = await page.evaluate(() => {
    const p = window.__RIG0_TEST__.getScreenPoints();
    const box = (sel) => { const el = document.querySelector(sel); if (!el) return null; const b = el.getBoundingClientRect(); return { l: Math.round(b.left), t: Math.round(b.top), r: Math.round(b.right), b: Math.round(b.bottom) }; };
    return { slots: p.slots, lever: p.lever, knob: p.knob, parts: Object.values(p.parts), bar: box('.pb-bar'), strip: box('.pb-strip'), top: box('.pb-hud-stack'), pred: box('.pb-pred') };
  });
  console.log(vp.width + 'x' + vp.height, JSON.stringify(r));
  await ctx.close();
}
await browser.close();
process.exit(0);
