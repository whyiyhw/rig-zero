import { describe, expect, it } from 'vitest';
import { createClash } from '@core/clash';
import { CLASH_TICK_HZ } from '@core/clash';
import type { ClashEvent, MachineBuild } from '@core/clashTypes';
import { HITSTOP_SCALE, PlaybackClock, SLOWMO_FLOOR, SLOWMO_SECONDS } from '../playbackClock';

const heavy: MachineBuild = { chassis: 'crawler', loadout: { front: 'anvil', core: 'bomb', back: 'rocket', top: 'duck_head' }, stars: {}, overclock: 1.5 };
const light: MachineBuild = { chassis: 'feather', loadout: { front: 'spring', back: 'twin_turbo', core: 'mini_welder' }, stars: {}, overclock: 1.2 };
const cfg = { player: heavy, target: { kind: 'ghost', name: 'g', build: light } as const, seed: 4242 };

/** Plays a clash the way the scene does: wall dt in, whole ticks out. Returns the per-tick log and wall time. */
function play(dts: (i: number) => number, reducedMotion: boolean): { log: string[]; wall: number; slowTicks: number } {
  const clash = createClash(cfg);
  const clock = new PlaybackClock();
  const log: string[] = [];
  let wall = 0;
  let slowTicks = 0;
  for (let i = 0; i < 20000 && !clash.isDone(); i++) {
    const dt = dts(i);
    wall += dt;
    clock.advance(dt, CLASH_TICK_HZ);
    let guard = 14;
    while (clock.acc >= 1 && guard-- > 0 && !clash.isDone()) {
      const evs: ClashEvent[] = clash.step();
      clock.acc -= 1;
      if (clock.slowActive) slowTicks++;
      const snap = clash.getSnapshot();
      log.push(JSON.stringify([snap.tick, snap.player.x, snap.player.hp, snap.enemy?.x, snap.enemy?.hp, evs.map((e) => e.type)]));
      for (const e of evs) {
        if (e.type === 'hit' && (e.crit || e.energy > 600)) clock.hitStop(0.11);
        if (e.type === 'core_destroyed') {
          clock.hitStop(0.18);
          clock.verdict(reducedMotion);
        }
        if (e.type === 'out_of_bounds') clock.verdict(reducedMotion);
      }
    }
    if (clock.acc > 3) clock.acc = 3;
  }
  return { log, wall, slowTicks };
}

describe('PlaybackClock', () => {
  it('slow-motion and hit-stop never change what the solver produces, tick for tick', () => {
    const straight = createClash(cfg);
    const ref: string[] = [];
    while (!straight.isDone()) {
      const evs = straight.step();
      const snap = straight.getSnapshot();
      ref.push(JSON.stringify([snap.tick, snap.player.x, snap.player.hp, snap.enemy?.x, snap.enemy?.hp, evs.map((e) => e.type)]));
    }
    const smooth = play(() => 1 / 60, false);
    const jittery = play((i) => (i % 7 === 0 ? 0.05 : 0.009 + (i % 3) * 0.004), false);
    const reduced = play(() => 1 / 60, true);
    expect(smooth.log).toEqual(ref);
    expect(jittery.log).toEqual(ref);
    expect(reduced.log).toEqual(ref);
  });

  it('adds well under a second of wall time per clash, and none when motion is reduced', () => {
    const plain = play(() => 1 / 60, true);
    const slow = play(() => 1 / 60, false);
    expect(slow.wall - plain.wall).toBeLessThanOrEqual(1);
    expect(slow.wall - plain.wall).toBeGreaterThan(0.2);
    const none = new PlaybackClock();
    expect(none.verdict(true)).toBe(false);
    expect(none.slowActive).toBe(false);
  });

  it('fires the verdict once and eases back to full speed', () => {
    const c = new PlaybackClock();
    expect(c.verdict(false)).toBe(true);
    expect(c.verdict(false)).toBe(false);
    expect(c.scale).toBeCloseTo(SLOWMO_FLOOR, 5);
    let last = 0;
    for (let t = 0; t < SLOWMO_SECONDS + 0.1; t += 0.01) {
      c.advance(0.01, CLASH_TICK_HZ);
      c.acc = 0;
      expect(c.scale).toBeGreaterThanOrEqual(last - 1e-9);
      last = c.scale;
    }
    expect(c.slowActive).toBe(false);
    expect(c.scale).toBe(1);
  });

  it('hit-stop alone matches the old fixed 0.22 scale', () => {
    const c = new PlaybackClock();
    c.hitStop(0.1);
    expect(c.scale).toBe(HITSTOP_SCALE);
    c.advance(0.2, CLASH_TICK_HZ);
    expect(c.scale).toBe(1);
  });
});
