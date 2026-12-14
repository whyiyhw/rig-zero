/**
 * The test-bay set: a painted workshop wall, a concrete floor with markings, a few props, and the
 * soft contact shadows under the two machines.
 *
 * Everything is procedural (canvas textures and primitive meshes), nothing is loaded. The wall and
 * the floor are unlit textured planes, so the toon-lit machines keep their punch against them and
 * the cost per frame is two draw calls. No text other than the brand mark and digits is painted:
 * the set must read the same in every language.
 */
import * as THREE from 'three';
import { TRACK_END } from '@core/clash';
import { createOutlinedMesh } from './toonOutline';

/** Where the desk (the floor a machine lands on when it leaves the rail) sits; the rail top is y = 0. */
export const DESK_LEVEL = -0.35;

const INK = '#141416';
const CHAR = '#26282d';
const YEL = '#f2c500';
const ORG = '#e8683a';

/** Small deterministic generator so the paint job is the same on every load. */
function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function canvasOf(w: number, h: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  return g ? { c, g } : null;
}

function texOf(c: HTMLCanvasElement, repeatX: number, repeatY: number, aniso = 1): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.repeat.set(repeatX, repeatY);
  t.anisotropy = aniso;
  return t;
}

// ---------------------------------------------------------------------------
// Wall: an 8 m x 16 m tile, 64 px per metre, repeated along x.
// ---------------------------------------------------------------------------

const WALL_PPM = 64;
const WALL_TILE_W = 8;
const WALL_TILE_H = 16;

function paintWall(): HTMLCanvasElement | null {
  const W = WALL_TILE_W * WALL_PPM;
  const H = WALL_TILE_H * WALL_PPM;
  const cv = canvasOf(W, H);
  if (!cv) return null;
  const { c, g } = cv;
  const X = (m: number): number => m * WALL_PPM;
  const Y = (m: number): number => H - m * WALL_PPM;
  const rect = (x: number, y: number, w: number, h: number, fill: string | null, line = 2): void => {
    if (fill) {
      g.fillStyle = fill;
      g.fillRect(X(x), Y(y + h), X(w), X(h));
    }
    if (line > 0) {
      g.strokeStyle = INK;
      g.lineWidth = line;
      g.strokeRect(X(x), Y(y + h), X(w), X(h));
    }
  };
  const round = (x: number, y: number, w: number, h: number, r: number, fill: string, line = 2): void => {
    g.beginPath();
    g.roundRect(X(x), Y(y + h), X(w), X(h), r * WALL_PPM);
    g.fillStyle = fill;
    g.fill();
    if (line > 0) {
      g.strokeStyle = INK;
      g.lineWidth = line;
      g.stroke();
    }
  };
  const circle = (x: number, y: number, r: number, fill: string | null, line = 2): void => {
    g.beginPath();
    g.arc(X(x), Y(y), r * WALL_PPM, 0, Math.PI * 2);
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    if (line > 0) {
      g.strokeStyle = INK;
      g.lineWidth = line;
      g.stroke();
    }
  };
  const hazard = (x: number, y: number, w: number, h: number, a: string, b: string): void => {
    g.save();
    g.beginPath();
    g.rect(X(x), Y(y + h), X(w), X(h));
    g.clip();
    g.fillStyle = a;
    g.fillRect(X(x), Y(y + h), X(w), X(h));
    g.fillStyle = b;
    const step = X(h) * 1.1;
    for (let sx = X(x) - X(h); sx < X(x + w) + X(h); sx += step) {
      g.beginPath();
      g.moveTo(sx, Y(y));
      g.lineTo(sx + step * 0.5, Y(y));
      g.lineTo(sx + step * 0.5 + X(h), Y(y + h));
      g.lineTo(sx + X(h), Y(y + h));
      g.closePath();
      g.fill();
    }
    g.restore();
    g.strokeStyle = INK;
    g.lineWidth = 2;
    g.strokeRect(X(x), Y(y + h), X(w), X(h));
  };

  // painted panels
  g.fillStyle = '#d9d9d1';
  g.fillRect(0, 0, W, H);
  const rnd = lcg(7);
  for (let row = 0; row < 11; row++) {
    for (let col = 0; col < 4; col++) {
      const shade = rnd() < 0.5 ? '#dcdcd4' : '#d4d4cb';
      g.fillStyle = shade;
      g.fillRect(X(col * 2) + 1, Y(1.1 + (row + 1) * 1.4) + 1, X(2) - 2, X(1.4) - 2);
    }
  }
  g.strokeStyle = '#aaaaa1';
  g.lineWidth = 2;
  for (let col = 0; col <= 4; col++) {
    g.beginPath();
    g.moveTo(X(col * 2), 0);
    g.lineTo(X(col * 2), Y(1.1));
    g.stroke();
  }
  for (let row = 0; row <= 11; row++) {
    g.beginPath();
    g.moveTo(0, Y(1.1 + row * 1.4));
    g.lineTo(W, Y(1.1 + row * 1.4));
    g.stroke();
  }
  g.fillStyle = '#9b9b92';
  for (let row = 0; row <= 11; row++) {
    for (let col = 0; col < 4; col++) {
      for (const ox of [0.14, 1.86]) {
        g.beginPath();
        g.arc(X(col * 2 + ox), Y(1.1 + row * 1.4 + 0.12), 2, 0, Math.PI * 2);
        g.fill();
      }
    }
  }

  // dado with ribs + hazard band
  // The band behind the machines and the socket rings stays plain and light so neither is lost in it.
  rect(-0.1, 0, WALL_TILE_W + 0.2, 1.5, '#b3b8be', 0);
  g.fillStyle = '#a2a8b0';
  for (let i = 0; i < 32; i++) g.fillRect(X(i * 0.25), Y(1.4), 3, X(1.3));
  hazard(-0.1, 1.5, WALL_TILE_W + 0.2, 0.18, YEL, INK);
  // everything above the band is lifted clear of the socket rings
  g.save();
  g.translate(0, -0.45 * WALL_PPM);

  // shelving unit
  const shelfX = 0.35;
  const shelfW = 3.1;
  for (const [i, y] of [1.75, 2.7, 3.65].entries()) {
    const items: readonly [number, number, number, string, boolean][] =
      i === 0
        ? [[0.15, 0.78, 0.55, '#f4f4ee', false], [1.0, 0.6, 0.42, YEL, false], [1.75, 0.5, 0.7, '#4b5058', true], [2.4, 0.55, 0.5, ORG, false]]
        : i === 1
          ? [[0.2, 0.4, 0.72, '#4b5058', true], [0.75, 0.9, 0.46, '#f4f4ee', false], [1.85, 0.5, 0.58, ORG, false], [2.45, 0.45, 0.45, YEL, false]]
          : [[0.15, 0.55, 0.6, YEL, false], [0.85, 0.7, 0.4, ORG, false], [1.75, 0.8, 0.62, '#f4f4ee', false]];
    for (const [ox, w, h, fill, can] of items) {
      if (can) round(shelfX + ox, y + 0.08, w, h, 0.12, fill, 2);
      else {
        rect(shelfX + ox, y + 0.08, w, h, fill, 2);
        if (w > 0.6) {
          g.strokeStyle = INK;
          g.lineWidth = 2;
          g.beginPath();
          g.moveTo(X(shelfX + ox + w / 2), Y(y + 0.08));
          g.lineTo(X(shelfX + ox + w / 2), Y(y + 0.08 + h));
          g.stroke();
        }
      }
    }
  }
  rect(shelfX - 0.05, 1.7, 0.1, 3.0, CHAR, 2);
  rect(shelfX + shelfW - 0.05, 1.7, 0.1, 3.0, CHAR, 2);
  for (const y of [1.7, 2.65, 3.6, 4.55]) rect(shelfX - 0.1, y, shelfW + 0.2, 0.08, ORG, 2);

  // pegboard with tools
  rect(4.3, 1.9, 3.2, 2.5, '#c3c7ca', 3);
  g.fillStyle = '#9a9fa4';
  for (let ix = 0; ix < 15; ix++) for (let iy = 0; iy < 12; iy++) g.fillRect(X(4.45 + ix * 0.2), Y(2.05 + iy * 0.2), 2, 2);
  // wrench
  g.save();
  g.translate(X(5.0), Y(3.2));
  g.rotate(-0.5);
  round(-0.07, -0.55, 0.14, 1.1, 0.06, '#59606a', 2);
  g.restore();
  circle(5.18, 3.78, 0.17, '#59606a', 2);
  circle(5.18, 3.78, 0.07, '#c3c7ca', 2);
  // hammer
  g.save();
  g.translate(X(6.0), Y(3.1));
  g.rotate(0.25);
  round(-0.05, -0.55, 0.1, 1.1, 0.04, '#b57b49', 2);
  g.restore();
  rect(5.78, 3.55, 0.5, 0.22, CHAR, 2);
  // blade
  const bx = 6.85;
  const by = 3.1;
  g.beginPath();
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    const r = (k % 2 ? 0.34 : 0.43) * WALL_PPM;
    g.lineTo(X(bx) + Math.cos(a) * r, Y(by) + Math.sin(a) * r);
  }
  g.closePath();
  g.fillStyle = '#aeb4ba';
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 2;
  g.stroke();
  circle(bx, by, 0.09, '#c3c7ca', 2);
  // pliers
  g.strokeStyle = INK;
  g.lineWidth = 8;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(X(5.5), Y(2.2));
  g.lineTo(X(5.75), Y(2.9));
  g.moveTo(X(5.95), Y(2.2));
  g.lineTo(X(5.7), Y(2.9));
  g.stroke();
  g.strokeStyle = ORG;
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(X(5.5), Y(2.2));
  g.lineTo(X(5.75), Y(2.9));
  g.moveTo(X(5.95), Y(2.2));
  g.lineTo(X(5.7), Y(2.9));
  g.stroke();
  g.lineCap = 'butt';

  // signs: brand plate + numbered disc + chevron
  round(4.5, 5.1, 2.8, 0.78, 0.1, CHAR, 3);
  rect(4.58, 5.18, 2.64, 0.62, null, 0);
  g.strokeStyle = YEL;
  g.lineWidth = 3;
  g.strokeRect(X(4.58), Y(5.8), X(2.64), X(0.62));
  g.fillStyle = YEL;
  g.font = `900 ${Math.round(0.46 * WALL_PPM)}px ui-sans-serif, system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('RIG-0', X(5.9), Y(5.5) + 2);
  circle(1.9, 5.5, 0.48, YEL, 3);
  circle(1.9, 5.5, 0.38, null, 2);
  g.fillStyle = INK;
  g.font = `900 ${Math.round(0.42 * WALL_PPM)}px ui-sans-serif, system-ui, sans-serif`;
  g.fillText('07', X(1.9), Y(5.5) + 2);
  hazard(0.4, 5.1, 0.8, 0.8, YEL, INK);
  g.fillStyle = INK;
  g.beginPath();
  g.moveTo(X(0.55), Y(5.35));
  g.lineTo(X(0.8), Y(5.7));
  g.lineTo(X(1.05), Y(5.35));
  g.lineTo(X(0.95), Y(5.35));
  g.lineTo(X(0.8), Y(5.55));
  g.lineTo(X(0.65), Y(5.35));
  g.closePath();
  g.fill();

  // windows
  for (const wx of [0.35, 2.7, 5.4]) {
    const gr = g.createLinearGradient(0, Y(8.0), 0, Y(6.4));
    gr.addColorStop(0, '#f1f8fa');
    gr.addColorStop(1, '#b9d2db');
    g.fillStyle = gr;
    g.fillRect(X(wx), Y(8.0), X(1.7), X(1.6));
    g.strokeStyle = INK;
    g.lineWidth = 4;
    g.strokeRect(X(wx), Y(8.0), X(1.7), X(1.6));
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(X(wx + 0.85), Y(8.0));
    g.lineTo(X(wx + 0.85), Y(6.4));
    g.moveTo(X(wx), Y(7.2));
    g.lineTo(X(wx + 1.7), Y(7.2));
    g.stroke();
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 6;
    g.beginPath();
    g.moveTo(X(wx + 0.25), Y(7.0));
    g.lineTo(X(wx + 0.5), Y(7.75));
    g.stroke();
    rect(wx - 0.06, 6.32, 1.82, 0.1, '#bdbdb3', 2);
  }

  // pipes, flanges and a valve wheel
  rect(-0.1, 8.75, WALL_TILE_W + 0.2, 0.36, '#3a3d43', 3);
  g.fillStyle = '#5a5f67';
  g.fillRect(0, Y(9.0), W, 5);
  rect(-0.1, 9.35, WALL_TILE_W + 0.2, 0.24, '#8e949b', 3);
  for (const fx of [1.0, 3.9, 6.6]) {
    rect(fx, 8.68, 0.16, 0.5, ORG, 3);
    rect(fx - 0.01, 9.3, 0.16, 0.34, ORG, 3);
  }
  rect(4.55, 5.95, 0.24, 2.8, '#3a3d43', 3);
  rect(4.5, 5.9, 0.34, 0.14, ORG, 3);
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(X(2.4), Y(8.75));
  g.lineTo(X(2.4), Y(8.3));
  g.stroke();
  circle(2.4, 8.2, 0.24, null, 3);
  g.strokeStyle = ORG;
  g.lineWidth = 7;
  g.beginPath();
  g.arc(X(2.4), Y(8.2), 0.2 * WALL_PPM, 0, Math.PI * 2);
  g.stroke();
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(X(2.2), Y(8.2));
  g.lineTo(X(2.6), Y(8.2));
  g.moveTo(X(2.4), Y(8.0));
  g.lineTo(X(2.4), Y(8.4));
  g.stroke();

  // hanging lamps with a warm pool of light
  for (const lx of [1.6, 5.6]) {
    const glow = g.createRadialGradient(X(lx), Y(9.9), 4, X(lx), Y(9.9), X(1.6));
    glow.addColorStop(0, 'rgba(255,226,140,0.55)');
    glow.addColorStop(1, 'rgba(255,226,140,0)');
    g.fillStyle = glow;
    g.fillRect(X(lx - 1.7), Y(11.6), X(3.4), X(3.4));
    g.strokeStyle = INK;
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(X(lx), Y(11.0));
    g.lineTo(X(lx), Y(10.55));
    g.stroke();
    g.beginPath();
    g.moveTo(X(lx - 0.16), Y(10.55));
    g.lineTo(X(lx + 0.16), Y(10.55));
    g.lineTo(X(lx + 0.5), Y(10.1));
    g.lineTo(X(lx - 0.5), Y(10.1));
    g.closePath();
    g.fillStyle = CHAR;
    g.fill();
    g.stroke();
    g.fillStyle = '#fff0b0';
    g.beginPath();
    g.ellipse(X(lx), Y(10.1), X(0.5), X(0.07), 0, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  }

  // ceiling trusses
  rect(-0.1, 11.0, WALL_TILE_W + 0.2, 0.4, CHAR, 3);
  rect(-0.1, 12.7, WALL_TILE_W + 0.2, 0.4, CHAR, 3);
  g.strokeStyle = '#3d4047';
  g.lineWidth = 7;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.moveTo(X(i * 2), Y(11.4));
    g.lineTo(X(i * 2 + 2), Y(12.7));
    g.moveTo(X(i * 2 + 2), Y(11.4));
    g.lineTo(X(i * 2), Y(12.7));
    g.stroke();
  }
  g.fillStyle = '#34363c';
  g.fillRect(0, 0, W, Y(13.1));
  hazard(-0.1, 13.1, WALL_TILE_W + 0.2, 0.2, ORG, INK);

  g.restore();

  // grade the whole wall towards the ceiling so the middle stays calm behind the machines
  const shade = g.createLinearGradient(0, Y(11), 0, Y(3));
  shade.addColorStop(0, 'rgba(20,22,28,0.28)');
  shade.addColorStop(1, 'rgba(20,22,28,0)');
  g.fillStyle = shade;
  g.fillRect(0, Y(11), W, X(8));
  return c;
}

// ---------------------------------------------------------------------------
// Floor: 4 m x 4 m tile (2x2 slabs), 128 px per metre.
// ---------------------------------------------------------------------------

function paintFloor(): HTMLCanvasElement | null {
  const S = 512;
  const cv = canvasOf(S, S);
  if (!cv) return null;
  const { c, g } = cv;
  const rnd = lcg(31);
  g.fillStyle = '#c8c8c1';
  g.fillRect(0, 0, S, S);
  const slab = S / 2;
  for (let sy = 0; sy < 2; sy++) {
    for (let sx = 0; sx < 2; sx++) {
      g.fillStyle = (sx + sy) % 2 ? '#c6c6be' : '#cbcbc4';
      g.fillRect(sx * slab, sy * slab, slab, slab);
      for (let i = 0; i < 260; i++) {
        g.fillStyle = rnd() < 0.5 ? 'rgba(90,90,80,0.10)' : 'rgba(255,255,255,0.16)';
        g.fillRect(sx * slab + rnd() * slab, sy * slab + rnd() * slab, 2, 2);
      }
    }
  }
  // oil stain
  const st = g.createRadialGradient(380, 120, 4, 380, 120, 56);
  st.addColorStop(0, 'rgba(60,60,55,0.16)');
  st.addColorStop(1, 'rgba(60,60,55,0)');
  g.fillStyle = st;
  g.fillRect(300, 40, 160, 160);
  // drain grate
  g.fillStyle = '#4a4d53';
  g.fillRect(70, 330, 120, 70);
  g.fillStyle = '#25272b';
  for (let i = 0; i < 8; i++) g.fillRect(78 + i * 14.5, 336, 7, 58);
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.strokeRect(70, 330, 120, 70);
  // corner paint and bolts
  g.strokeStyle = YEL;
  g.lineWidth = 7;
  g.beginPath();
  g.moveTo(300, 330);
  g.lineTo(300, 300);
  g.lineTo(334, 300);
  g.moveTo(470, 470);
  g.lineTo(470, 500);
  g.lineTo(436, 500);
  g.stroke();
  g.fillStyle = '#80807a';
  for (const [bx, by] of [[330, 420], [430, 420], [330, 470], [430, 470]]) {
    g.beginPath();
    g.arc(bx, by, 4, 0, Math.PI * 2);
    g.fill();
  }
  // joints and a hairline crack
  g.strokeStyle = '#9d9d94';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(slab, 0);
  g.lineTo(slab, S);
  g.moveTo(0, slab);
  g.lineTo(S, slab);
  g.stroke();
  g.strokeStyle = 'rgba(110,110,100,0.7)';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(40, 60);
  g.lineTo(80, 90);
  g.lineTo(100, 150);
  g.lineTo(150, 170);
  g.stroke();
  return c;
}

/** Measuring tape painted beside the rail: black ticks on yellow, a long mark every 4 m. */
function paintRuler(): HTMLCanvasElement | null {
  const cv = canvasOf(512, 64);
  if (!cv) return null;
  const { c, g } = cv;
  g.fillStyle = '#f2c500';
  g.fillRect(0, 0, 512, 64);
  g.fillStyle = INK;
  for (let i = 0; i < 8; i++) {
    const long = i === 0;
    g.fillRect(i * 64, 0, long ? 6 : 3, long ? 64 : 30);
  }
  g.fillRect(0, 0, 512, 4);
  g.fillRect(0, 60, 512, 4);
  return c;
}

// ---------------------------------------------------------------------------
// Contact shadows
// ---------------------------------------------------------------------------

function paintBlob(): HTMLCanvasElement | null {
  const cv = canvasOf(128, 64);
  if (!cv) return null;
  const { c, g } = cv;
  g.clearRect(0, 0, 128, 64);
  g.save();
  g.translate(64, 32);
  g.scale(2, 1);
  const gr = g.createRadialGradient(0, 0, 0, 0, 0, 32);
  gr.addColorStop(0, 'rgba(20,20,24,0.95)');
  gr.addColorStop(0.55, 'rgba(20,20,24,0.7)');
  gr.addColorStop(0.85, 'rgba(20,20,24,0.18)');
  gr.addColorStop(1, 'rgba(20,20,24,0)');
  g.fillStyle = gr;
  g.beginPath();
  g.arc(0, 0, 32, 0, Math.PI * 2);
  g.fill();
  g.restore();
  return c;
}

/** The surface under a machine at `x`: the rail, or the desk beyond its ends. */
export function surfaceAt(x: number, railEnd: number = TRACK_END): number {
  return Math.abs(x) <= railEnd + 0.15 ? 0 : DESK_LEVEL;
}

/** Opacity and scale of a contact shadow for a body `h` metres above its surface. Pure, for tests. */
export function shadowLook(h: number): { opacity: number; scale: number } {
  if (h < -0.15) return { opacity: 0, scale: 1 };
  const lift = Math.min(1, Math.max(0, h) / 2.6);
  return { opacity: 0.5 * (1 - lift), scale: 1 - 0.5 * lift };
}

/**
 * Attenuated impulse `[0..1]` delivered to a prop at `propX` by an impact at `impactX`.
 * Pure, exported for unit tests.
 */
export function propImpulse(propX: number, impactX: number, strength: number): number {
  const clamped = Math.max(0, Math.min(1, strength));
  const dist = Math.abs(propX - impactX);
  return Math.max(0, Math.min(1, clamped / (1 + dist * 0.22)));
}

export interface StageDressing {
  /** Updates a machine's contact shadow; `y` is the height of its body origin above the rail top (m). */
  setShadow(side: 'player' | 'enemy', x: number, y: number, visible: boolean): void;
  /** Shortens the rail the shadows land on (`shortTrack`); the stock 5.9 m end is the default. */
  setRailEnd(end: number): void;
  /** Shakes, jumps and topples nearby workshop props + hanging beacons on impact. */
  jolt(impactX: number, strength: number, reducedMotion?: boolean): void;
  /** Drives the overhead emergency warning beacons (`0` = off, `0..1` = hazard intensity). */
  setAlarm(level: number): void;
  /** Steps reactive prop springs, hanging pendulums and alarm strobes. */
  update(dt: number, elapsed: number, reducedMotion?: boolean): void;
  /** Snaps every displaced prop, beacon and alarm back to its neutral rest pose. */
  resetProps(): void;
  dispose(): void;
}

export function createStageDressing(stage: THREE.Scene): StageDressing {
  const root = new THREE.Group();
  root.name = 'stage_dressing';
  stage.add(root);
  const textures: THREE.Texture[] = [];
  const geos: THREE.BufferGeometry[] = [];
  const mats: THREE.Material[] = [];

  const plane = (w: number, h: number, tex: THREE.Texture | null, fallback: number): THREE.Mesh => {
    const geo = new THREE.PlaneGeometry(w, h);
    const mat = new THREE.MeshBasicMaterial({ map: tex ?? undefined, color: tex ? 0xffffff : fallback, toneMapped: false });
    geos.push(geo);
    mats.push(mat);
    return new THREE.Mesh(geo, mat);
  };

  // wall
  const wallCanvas = paintWall();
  const wallTex = wallCanvas ? texOf(wallCanvas, 6, 1, 1) : null;
  if (wallTex) textures.push(wallTex);
  const wall = plane(WALL_TILE_W * 6, WALL_TILE_H, wallTex, 0xd9d9d1);
  wall.position.set(0, WALL_TILE_H / 2 + DESK_LEVEL, -3.9);
  root.add(wall);

  // floor (extends well in front of the rail so no bare background shows at the bottom of a portrait view)
  const floorCanvas = paintFloor();
  const floorTex = floorCanvas ? texOf(floorCanvas, 20, 17.5, 1) : null;
  if (floorTex) textures.push(floorTex);
  const floor = plane(80, 70, floorTex, 0xc8c8c1);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, DESK_LEVEL, 31.1);
  root.add(floor);

  // measuring tape + lane paint along the near edge of the rail
  const rulerCanvas = paintRuler();
  const rulerTex = rulerCanvas ? texOf(rulerCanvas, 16, 1, 1) : null;
  if (rulerTex) textures.push(rulerTex);
  const ruler = plane(64, 0.3, rulerTex, 0xf2c500);
  ruler.rotation.x = -Math.PI / 2;
  ruler.position.set(0, DESK_LEVEL + 0.005, 1.18);
  root.add(ruler);
  for (const [z, w, col] of [[1.62, 0.07, 0xf2c500], [-1.16, 0.07, 0xf2c500]] as const) {
    const s = plane(80, w, null, col);
    s.rotation.x = -Math.PI / 2;
    s.position.set(0, DESK_LEVEL + 0.005, z);
    root.add(s);
  }

  // props behind the rail, kept to the sides so the centre stays clear of the clash
  interface PropBody {
    readonly mesh: THREE.Object3D;
    readonly rx: number;
    readonly ry: number;
    readonly rz: number;
    readonly seed: number;
    x: number;
    y: number;
    vx: number;
    vy: number;
    tilt: number;
    vTilt: number;
    restTilt: number;
  }
  const bodies: PropBody[] = [];
  const registerBody = (mesh: THREE.Object3D, rx: number, ry: number, rz: number): void => {
    bodies.push({ mesh, rx, ry, rz, seed: bodies.length + 1, x: rx, y: ry, vx: 0, vy: 0, tilt: 0, vTilt: 0, restTilt: 0 });
  };
  const props: THREE.Mesh[] = [];
  const crate = (x: number, y: number, z: number, s: number, color: number, strap: number): void => {
    const m = createOutlinedMesh(new THREE.BoxGeometry(s, s, s), color, 1);
    const py = DESK_LEVEL + y + s / 2;
    m.position.set(x, py, z);
    const band = createOutlinedMesh(new THREE.BoxGeometry(s * 1.02, s * 0.16, s * 1.02), strap, 0.8);
    m.add(band);
    props.push(m, band);
    root.add(m);
    registerBody(m, x, py, z);
  };
  const barrel = (x: number, z: number, color: number): void => {
    const m = createOutlinedMesh(new THREE.CylinderGeometry(0.32, 0.32, 0.85, 18), color, 1);
    const py = DESK_LEVEL + 0.425;
    m.position.set(x, py, z);
    const ring = createOutlinedMesh(new THREE.CylinderGeometry(0.335, 0.335, 0.08, 18), 0x45484f, 0.8);
    m.add(ring);
    props.push(m, ring);
    root.add(m);
    registerBody(m, x, py, z);
  };
  // muted on purpose (lower saturation, thin outline) and kept away from the rail ends, where a
  // beaten machine comes to rest: the machines must be the loudest things in the picture
  crate(-3.9, 0, -2.5, 0.95, 0xc3c3bc, 0x7b7f86);
  crate(-3.85, 0.95, -2.5, 0.62, 0xb7ae86, 0x7b7f86);
  crate(3.9, 0, -2.6, 0.8, 0xb9a08f, 0x7b7f86);
  barrel(3.2, -2.45, 0x5b5f67);
  barrel(-11.5, -2.4, 0x5b5f67);
  barrel(11.4, -2.5, 0x8a8f96);
  crate(12.6, 0, -2.5, 1.05, 0xc3c3bc, 0x7b7f86);
  crate(-12.8, 0, -2.6, 0.9, 0xb9a08f, 0x7b7f86);

  // wall-mounted industrial warning plaque that rattles on heavy impacts
  const sign = createOutlinedMesh(new THREE.BoxGeometry(1.1, 0.44, 0.08), 0xd2b348, 0.9);
  sign.position.set(0, 2.95, -3.5);
  const signBand = createOutlinedMesh(new THREE.BoxGeometry(0.92, 0.14, 0.1), 0x26282d, 0.6);
  sign.add(signBand);
  props.push(sign, signBand);
  root.add(sign);
  registerBody(sign, 0, 2.95, -3.5);

  // overhead hanging warning lamps / emergency beacons
  interface Beacon {
    readonly pivot: THREE.Group;
    readonly domeMat: THREE.MeshBasicMaterial;
    readonly coneMat: THREE.MeshBasicMaterial;
    readonly x: number;
    angle: number;
    vel: number;
  }
  const beacons: Beacon[] = [];
  const rodGeo = new THREE.BoxGeometry(0.06, 1.35, 0.06);
  const hoodGeo = new THREE.CylinderGeometry(0.18, 0.36, 0.24, 12);
  const domeGeo = new THREE.SphereGeometry(0.16, 10, 8);
  const coneGeo = new THREE.ConeGeometry(0.95, 2.4, 16);
  const rodMat = new THREE.MeshBasicMaterial({ color: 0x26282d });
  geos.push(rodGeo, hoodGeo, domeGeo, coneGeo);
  mats.push(rodMat);
  for (const bx of [-2.8, 2.8]) {
    const pivot = new THREE.Group();
    pivot.position.set(bx, 4.7, -2.3);
    const rod = new THREE.Mesh(rodGeo, rodMat);
    rod.position.y = -0.68;
    const hood = new THREE.Mesh(hoodGeo, rodMat);
    hood.position.y = -1.36;
    const domeMat = new THREE.MeshBasicMaterial({ color: 0x454952, toneMapped: false });
    const dome = new THREE.Mesh(domeGeo, domeMat);
    dome.position.y = -1.48;
    const coneMat = new THREE.MeshBasicMaterial({
      color: 0xff5a1f,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const cone = new THREE.Mesh(coneGeo, coneMat);
    cone.position.y = -2.68;
    cone.visible = false;
    mats.push(domeMat, coneMat);
    pivot.add(rod, hood, dome, cone);
    root.add(pivot);
    beacons.push({ pivot, domeMat, coneMat, x: bx, angle: 0, vel: 0 });
  }

  for (const p of props) {
    geos.push(p.geometry);
    mats.push(p.material as THREE.Material);
  }
  let alarmLevel = 0;
  /** Rails shorter than the stock one (`shortTrack`) move the desk line inwards. */
  let railEnd = TRACK_END;

  // contact shadows
  const blobCanvas = paintBlob();
  const blobTex = blobCanvas ? new THREE.CanvasTexture(blobCanvas) : null;
  if (blobTex) {
    blobTex.colorSpace = THREE.SRGBColorSpace;
    textures.push(blobTex);
  }
  const blobGeo = new THREE.PlaneGeometry(2.5, 1.2);
  geos.push(blobGeo);
  const shadows = new Map<'player' | 'enemy', { mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial }>();
  for (const side of ['player', 'enemy'] as const) {
    const mat = new THREE.MeshBasicMaterial({ map: blobTex ?? undefined, color: blobTex ? 0xffffff : 0x000000, transparent: true, opacity: 0, depthWrite: false, toneMapped: false });
    mats.push(mat);
    const mesh = new THREE.Mesh(blobGeo, mat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.y = 0.02;
    mesh.renderOrder = 2;
    mesh.visible = false;
    root.add(mesh);
    shadows.set(side, { mesh, mat });
  }

  return {
    setShadow(side, x, y, visible) {
      const sh = shadows.get(side);
      if (!sh) return;
      if (!visible) {
        sh.mesh.visible = false;
        return;
      }
      const surface = surfaceAt(x, railEnd);
      const look = shadowLook(y - surface);
      sh.mesh.visible = look.opacity > 0.01;
      sh.mat.opacity = look.opacity;
      sh.mesh.scale.set(look.scale, look.scale, 1);
      sh.mesh.position.set(x, surface + 0.02, 0);
    },
    setRailEnd(end) {
      railEnd = Math.max(1, end);
    },
    jolt(impactX, strength, reducedMotion = false) {
      if (reducedMotion) return;
      const s = Math.max(0, Math.min(1, strength));
      for (const b of bodies) {
        const imp = propImpulse(b.rx, impactX, s);
        if (imp < 0.08) continue;
        const dir = Math.sign(b.rx - impactX) || (b.seed % 2 ? 1 : -1);
        b.vy += imp * (2.5 + (b.seed % 3) * 0.6);
        b.vx += dir * imp * 1.4;
        b.vTilt += dir * imp * (4.2 + (b.seed % 2) * 1.8);
        if (s >= 0.78 && imp > 0.26) b.restTilt = dir * (0.28 + (b.seed % 3) * 0.14);
      }
      for (const bc of beacons) {
        const imp = propImpulse(bc.x, impactX, s);
        const dir = Math.sign(bc.x - impactX) || 1;
        bc.vel += dir * imp * 3.4;
      }
    },
    setAlarm(level) {
      alarmLevel = Math.max(0, Math.min(1, level));
    },
    update(dt, elapsed, reducedMotion = false) {
      for (const b of bodies) {
        b.vy -= 18 * dt;
        b.y += b.vy * dt;
        if (b.y < b.ry) {
          b.y = b.ry;
          b.vy = Math.abs(b.vy) > 0.6 ? -b.vy * 0.36 : 0;
        }
        const tx = b.rx + b.restTilt * 0.35;
        b.vx += (tx - b.x) * 14 * dt;
        b.vx *= Math.exp(-dt * 6);
        b.x += b.vx * dt;
        b.vTilt += (b.restTilt - b.tilt) * 26 * dt;
        b.vTilt *= Math.exp(-dt * 5.2);
        b.tilt += b.vTilt * dt;
        b.mesh.position.set(b.x, b.y, b.rz);
        b.mesh.rotation.z = b.tilt;
      }
      beacons.forEach((bc, idx) => {
        bc.vel += -16 * bc.angle * dt;
        bc.vel *= Math.exp(-dt * 1.8);
        bc.angle += bc.vel * dt;
        bc.pivot.rotation.z = bc.angle;
        const cone = bc.pivot.children[3] as THREE.Mesh;
        if (alarmLevel <= 0.02) {
          bc.domeMat.color.setHex(0x454952);
          bc.coneMat.opacity = 0;
          cone.visible = false;
        } else if (reducedMotion) {
          bc.domeMat.color.setHex(0xff8a2a);
          bc.coneMat.color.setHex(0xff8a2a);
          bc.coneMat.opacity = 0.08 * alarmLevel;
          cone.visible = true;
        } else {
          const hot = Math.sin(elapsed * (11 + alarmLevel * 10) + idx * Math.PI) > 0;
          bc.domeMat.color.setHex(hot ? 0xff2e2e : 0xff9a1f);
          bc.coneMat.color.setHex(hot ? 0xff2e2e : 0xff7a1a);
          bc.coneMat.opacity = (hot ? 0.26 : 0.08) * alarmLevel;
          cone.visible = true;
        }
      });
    },
    resetProps() {
      alarmLevel = 0;
      for (const b of bodies) {
        b.x = b.rx;
        b.y = b.ry;
        b.vx = 0;
        b.vy = 0;
        b.tilt = 0;
        b.vTilt = 0;
        b.restTilt = 0;
        b.mesh.position.set(b.rx, b.ry, b.rz);
        b.mesh.rotation.z = 0;
      }
      for (const bc of beacons) {
        bc.angle = 0;
        bc.vel = 0;
        bc.pivot.rotation.z = 0;
        bc.domeMat.color.setHex(0x454952);
        bc.coneMat.opacity = 0;
        (bc.pivot.children[3] as THREE.Mesh).visible = false;
      }
    },
    dispose() {
      for (const t of textures) t.dispose();
      for (const g of geos) g.dispose();
      for (const m of mats) m.dispose();
      root.removeFromParent();
    },
  };
}
