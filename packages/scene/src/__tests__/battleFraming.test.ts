import { describe, expect, it } from 'vitest';
import { SPAWN_X, CAR_HALF } from '@core/clash';
import { computeFraming, STAGE_FOV_DEG } from '../stageLayout';

/** Half of the visible world width on the rail plane for a framing. */
function halfWidth(width: number, height: number, z: number): number {
  const stageH = height; // battle page: the stage fills the canvas
  const aspect = width / stageH;
  return z * Math.tan((STAGE_FOV_DEG * Math.PI) / 360) * aspect;
}

describe('battle page framing', () => {
  for (const [w, h] of [
    [390, 844],
    [360, 740],
    [1280, 800],
  ] as const) {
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
  it('portrait zooms in far more than before (span <= 4 m on contact)', () => {
    const f = computeFraming(390, 844, 'clash', 0, 1.5, 1);
    expect(halfWidth(390, 844, f.z) * 2).toBeLessThanOrEqual(4);
  });
  it('the settle framing can aim below the rail for a machine that fell off', () => {
    const f = computeFraming(390, 844, 'clash', 5, 0, 1, 0, -4);
    expect(f.lookY).toBeLessThan(0);
  });
});
