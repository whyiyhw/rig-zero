import { describe, expect, it } from 'vitest';
import { TRACK_END } from '@core/clash';
import { DESK_LEVEL, propImpulse, shadowLook, surfaceAt } from '../stageDressing';

describe('contact shadow', () => {
  it('is darkest and widest with the wheels on the surface', () => {
    const on = shadowLook(0);
    expect(on.opacity).toBeGreaterThan(0.4);
    expect(on.scale).toBe(1);
  });
  it('shrinks and fades as the machine is thrown up', () => {
    const lo = shadowLook(0.6);
    const hi = shadowLook(2.4);
    expect(lo.opacity).toBeLessThan(shadowLook(0).opacity);
    expect(hi.opacity).toBeLessThan(lo.opacity);
    expect(hi.scale).toBeLessThan(lo.scale);
    expect(shadowLook(9).opacity).toBe(0);
  });
  it('is gone for a machine below the surface it is over', () => {
    expect(shadowLook(-1).opacity).toBe(0);
  });
  it('follows the surface: the rail, then the desk beyond its ends', () => {
    expect(surfaceAt(0)).toBe(0);
    expect(surfaceAt(TRACK_END - 0.1)).toBe(0);
    expect(surfaceAt(TRACK_END + 1)).toBe(DESK_LEVEL);
    expect(surfaceAt(-TRACK_END - 1)).toBe(DESK_LEVEL);
  });
  it('moves the desk line inwards on a shorter rail (shortTrack)', () => {
    const shortEnd = 4.6;
    expect(surfaceAt(0, shortEnd)).toBe(0);
    expect(surfaceAt(shortEnd - 0.1, shortEnd)).toBe(0);
    // A spot that is still rail on the stock bed is already desk on the broken-bridge span
    expect(surfaceAt(shortEnd + 0.5, shortEnd)).toBe(DESK_LEVEL);
    expect(surfaceAt(TRACK_END - 0.2, shortEnd)).toBe(DESK_LEVEL);
  });
});

describe('reactive prop impulse', () => {
  it('attenuates cleanly with distance and clamps to [0, 1]', () => {
    expect(propImpulse(0, 0, 1)).toBe(1);
    expect(propImpulse(4, 0, 1)).toBeLessThan(propImpulse(1, 0, 1));
    expect(propImpulse(10, 0, 5)).toBeLessThanOrEqual(1);
    expect(propImpulse(0, 0, -2)).toBe(0);
  });
});
