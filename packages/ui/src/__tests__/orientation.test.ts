import { describe, expect, it } from 'vitest';
import { clientToLocal, decideTurn, frameOf, localToClient, stateFor } from '../orientation';

describe('phone orientation: prep page portrait, battle page landscape', () => {
  it('desktop is never turned', () => {
    expect(decideTurn(false, true, 390, 844, 0)).toBe(0);
    expect(decideTurn(false, false, 1280, 800, 0)).toBe(0);
  });
  it('portrait phone: battle page turned clockwise, prep page upright', () => {
    expect(decideTurn(true, true, 390, 844, 0)).toBe(90);
    expect(decideTurn(true, false, 390, 844, 0)).toBe(0);
  });
  it('landscape phone (auto-rotate on): battle page as is, prep page turned back to the phone top', () => {
    expect(decideTurn(true, true, 844, 390, 90)).toBe(0);
    expect(decideTurn(true, false, 844, 390, 90)).toBe(-90);
    expect(decideTurn(true, false, 844, 390, 270)).toBe(90);
    expect(decideTurn(true, false, 844, 390, -90)).toBe(90);
  });
  it('the app frame swaps width and height when turned', () => {
    expect(stateFor(90, 390, 844)).toMatchObject({ width: 844, height: 390, frame: 'landscape-short' });
    expect(stateFor(0, 1280, 800).frame).toBe('landscape');
    expect(frameOf(390, 844)).toBe('portrait');
  });
  for (const turn of [0, 90, -90] as const) {
    it(`client <-> app px round-trip (turn ${turn})`, () => {
      const [vw, vh] = turn === 90 ? [390, 844] : turn === -90 ? [844, 390] : [390, 844];
      for (const p of [
        { x: 0, y: 0 },
        { x: 120, y: 40 },
        { x: 300, y: 380 },
      ]) {
        const c = localToClient(p, turn, vw, vh);
        expect(c.x).toBeGreaterThanOrEqual(0);
        expect(c.x).toBeLessThanOrEqual(vw);
        expect(c.y).toBeGreaterThanOrEqual(0);
        expect(c.y).toBeLessThanOrEqual(vh);
        expect(clientToLocal(c, turn, vw, vh)).toEqual(p);
      }
    });
  }
  it('turned clockwise: the app top-left lands at the screen top-right', () => {
    expect(localToClient({ x: 0, y: 0 }, 90, 390, 844)).toEqual({ x: 390, y: 0 });
    expect(localToClient({ x: 0, y: 0 }, -90, 844, 390)).toEqual({ x: 0, y: 390 });
  });
});
