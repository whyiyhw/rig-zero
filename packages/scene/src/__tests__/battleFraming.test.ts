import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { SPAWN_X, CAR_HALF, CAR_TOP, TRACK_END } from '@core/clash';
import {
  applyFraming,
  computeFraming,
  computeSettleFraming,
  projectToCanvasPx,
  settleFramedBox,
  STAGE_FOV_DEG,
  type StageInsets,
  type WorldBox,
} from '../stageLayout';

/** Half of the visible world width on the rail plane for a framing. */
function halfWidth(width: number, height: number, z: number): number {
  const stageH = height; // battle page: the stage fills the canvas
  const aspect = width / stageH;
  return z * Math.tan((STAGE_FOV_DEG * Math.PI) / 360) * aspect;
}

describe('battle page framing', () => {
  const viewports = [
    [390, 844],
    [360, 740],
    [1280, 800],
    [1440, 900],
  ] as const;
  for (const [w, h] of viewports) {
    it(`${w}x${h}: both machines are inside the frame before the first hit`, () => {
      const spread = SPAWN_X * 2; // start of the clash: spawn points either side
      const f = computeFraming(w, h, 'clash', 0, spread, 0);
      expect(halfWidth(w, h, f.z)).toBeGreaterThanOrEqual(SPAWN_X + CAR_HALF);
    });
    it(`${w}x${h}: after the first hit the camera closes in but keeps the pair in frame`, () => {
      const far = computeFraming(w, h, 'clash', 0, SPAWN_X * 2, 0);
      const near = computeFraming(w, h, 'clash', 0, 1.5, 1);
      expect(near.z).toBeLessThan(far.z);
      expect(halfWidth(w, h, near.z)).toBeGreaterThanOrEqual(1.5 / 2 + CAR_HALF);
    });
  }
  it('every viewport: the frame at contact is less than half the launch frame (the camera follows the pair in)', () => {
    for (const [w, h] of viewports) {
      const launch = computeFraming(w, h, 'clash', 0, SPAWN_X * 2, 0);
      const contact = computeFraming(w, h, 'clash', 0, 1.5, 1);
      expect(contact.z / launch.z).toBeLessThan(0.5);
    }
  });
  it('portrait zooms in far more than before (span <= 4 m on contact)', () => {
    const f = computeFraming(390, 844, 'clash', 0, 1.5, 1);
    expect(halfWidth(390, 844, f.z) * 2).toBeLessThanOrEqual(4);
  });
  it('the settle framing can aim below the rail for a machine that fell off', () => {
    const f = computeFraming(390, 844, 'clash', 5, 0, 1, 0, -4);
    expect(f.lookY).toBeLessThan(0);
  });
});

describe('verdict framing: the knocked-about machine sits whole in the free area', () => {
  const project = (f: ReturnType<typeof computeSettleFraming>, w: number, h: number, box: WorldBox) => {
    const cam = new THREE.PerspectiveCamera();
    applyFraming(cam, f, w / h);
    const pts = [
      [box.x0, box.y0],
      [box.x1, box.y0],
      [box.x0, box.y1],
      [box.x1, box.y1],
    ].map(([x, y]) => projectToCanvasPx(cam, new THREE.Vector3(x, y, 0), w, h));
    return {
      l: Math.min(...pts.map((p) => p.x)),
      r: Math.max(...pts.map((p) => p.x)),
      t: Math.min(...pts.map((p) => p.y)),
      b: Math.max(...pts.map((p) => p.y)),
    };
  };
  const cases: { name: string; w: number; h: number; insets: StageInsets }[] = [
    { name: 'phone on its side 844x390, panel docked right', w: 844, h: 390, insets: { top: 92, right: 300, bottom: 0, left: 0 } },
    { name: 'phone on its side 740x360, panel docked right', w: 740, h: 360, insets: { top: 92, right: 281, bottom: 0, left: 0 } },
    { name: 'desktop 1280x800, panel at the bottom', w: 1280, h: 800, insets: { top: 48, right: 0, bottom: 121, left: 0 } },
    { name: 'portrait 390x844, panel at the bottom', w: 390, h: 844, insets: { top: 48, right: 0, bottom: 150, left: 0 } },
  ];
  const machines: { name: string; car: WorldBox; context: WorldBox }[] = [
    { name: 'on the rail', car: { x0: 1.2, x1: 3.4, y0: 0, y1: 1.3 }, context: { x0: 1.2, x1: 3.4, y0: -0.1, y1: 1.3 } },
    { name: 'flew off the end of the rail', car: { x0: 6.1, x1: 8.0, y0: -0.35, y1: 0.95 }, context: { x0: TRACK_END - 0.6, x1: 8.0, y0: -0.35, y1: 0.95 } },
    { name: 'airborne, tilted', car: { x0: -2.2, x1: 0.1, y0: 1.8, y1: 3.6 }, context: { x0: -2.2, x1: 0.1, y0: -0.1, y1: 3.6 } },
    { name: 'wall round: player and the blocks left standing', car: { x0: 0.5, x1: 2.4, y0: 0, y1: 1.3 }, context: { x0: 0.5, x1: 4.6, y0: -0.1, y1: 2.52 } },
  ];
  for (const c of cases) {
    for (const m of machines) {
      it(`${c.name}: ${m.name}`, () => {
        const f = computeSettleFraming(c.w, c.h, c.insets, m.context, m.car);
        const vis = { l: c.insets.left, t: c.insets.top, r: c.w - c.insets.right, b: c.h - c.insets.bottom };
        const framed = settleFramedBox(m.context, m.car, c.w, c.h, c.insets);
        for (const box of [framed, m.car]) {
          const r = project(f, c.w, c.h, box);
          expect(r.l).toBeGreaterThanOrEqual(vis.l - 2);
          expect(r.r).toBeLessThanOrEqual(vis.r + 2);
          expect(r.t).toBeGreaterThanOrEqual(vis.t - 2);
          expect(r.b).toBeLessThanOrEqual(vis.b + 2);
        }
        const car = project(f, c.w, c.h, m.car);
        expect((car.b - car.t) / (vis.b - vis.t)).toBeGreaterThanOrEqual(0.25);
      });
    }
  }
  it('landscape battle with the top bar and HP bars: both machines still in the free area before the hit', () => {
    const insets = { top: 92, right: 0, bottom: 0, left: 0 };
    const f = computeFraming(844, 390, 'clash', 0, SPAWN_X * 2, 0, 0, 0, insets);
    const cam = new THREE.PerspectiveCamera();
    applyFraming(cam, f, 844 / 390);
    for (const x of [-(SPAWN_X + CAR_HALF), SPAWN_X + CAR_HALF]) {
      for (const y of [0, CAR_TOP]) {
        const p = projectToCanvasPx(cam, new THREE.Vector3(x, y, 0), 844, 390);
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThanOrEqual(844);
        expect(p.y).toBeGreaterThanOrEqual(insets.top - 2);
        expect(p.y).toBeLessThanOrEqual(390);
      }
    }
  });

  it('portrait places the rail around ~60% down the visible height and keeps airborne peak inside', () => {
    const w = 390;
    const h = 844;
    const insets: StageInsets = { top: 100, right: 0, bottom: 0, left: 0 };
    const pair: WorldBox = { x0: -2.4, x1: 2.5, y0: 0, y1: 3.4 };
    const f = computeFraming(w, h, 'clash', 0.05, 2.2, 1, 0, 0, insets, pair);
    const cam = new THREE.PerspectiveCamera(f.fov, w / h, 0.1, 200);
    applyFraming(cam, f, w / h);
    const railPx = projectToCanvasPx(cam, new THREE.Vector3(0, 0, 0), w, h).y;
    const peakPx = projectToCanvasPx(cam, new THREE.Vector3(0, pair.y1, 0), w, h).y;
    const visFrac = (railPx - insets.top) / (h - insets.top);
    expect(visFrac).toBeGreaterThanOrEqual(0.55);
    expect(visFrac).toBeLessThanOrEqual(0.74);
    expect(peakPx).toBeGreaterThanOrEqual(insets.top);
  });
});

describe('battle page: both machines whole in frame (>= 4% spare each side)', () => {
  // A long machine: chassis plus a rocket out the back and a ram out the front (2.8 m), 1.4 m tall,
  // 0.9 m deep; corners are projected in 3D so perspective cannot sneak a nose past an edge.
  const box = (cx: number): WorldBox => ({ x0: cx - 1.4, x1: cx + 1.4, y0: 0, y1: 1.4 });
  const corners = (b: WorldBox): THREE.Vector3[] => {
    const out: THREE.Vector3[] = [];
    for (const x of [b.x0, b.x1]) for (const y of [b.y0, b.y1]) for (const z of [-0.45, 0.45]) out.push(new THREE.Vector3(x, y, z));
    return out;
  };
  const cases: { name: string; w: number; h: number; insets: StageInsets }[] = [
    { name: 'portrait 390x844', w: 390, h: 844, insets: { top: 120, right: 0, bottom: 0, left: 0 } },
    { name: 'portrait 360x740', w: 360, h: 740, insets: { top: 120, right: 0, bottom: 0, left: 0 } },
    { name: 'desktop 1280x800', w: 1280, h: 800, insets: { top: 100, right: 0, bottom: 0, left: 0 } },
    { name: 'desktop 1440x900', w: 1440, h: 900, insets: { top: 100, right: 0, bottom: 0, left: 0 } },
  ];
  for (const c of cases) {
    for (const [label, px, ex, tighten] of [
      ['at the spawn points', -SPAWN_X, SPAWN_X, 0],
      ['closing in', -1.6, 1.6, 0.5],
      ['at contact', -CAR_HALF, CAR_HALF + 0.1, 1],
    ] as const) {
      it(`${c.name}, ${label}`, () => {
        const a = box(px);
        const b = box(ex);
        const pair: WorldBox = { x0: Math.min(a.x0, b.x0), x1: Math.max(a.x1, b.x1), y0: 0, y1: 1.4 };
        const f = computeFraming(c.w, c.h, 'clash', (px + ex) / 2, Math.abs(ex - px), tighten, 0, 0, c.insets, pair);
        const cam = new THREE.PerspectiveCamera(f.fov, c.w / c.h, 0.1, 200);
        applyFraming(cam, f, c.w / c.h);
        for (const v of [...corners(a), ...corners(b)]) {
          const p = projectToCanvasPx(cam, v, c.w, c.h);
          expect(p.x).toBeGreaterThanOrEqual(c.w * 0.04);
          expect(p.x).toBeLessThanOrEqual(c.w * 0.96);
          expect(p.y).toBeGreaterThanOrEqual(c.insets.top);
          expect(p.y).toBeLessThanOrEqual(c.h);
        }
      });
    }
  }
});
