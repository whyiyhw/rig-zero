import { describe, expect, it } from 'vitest';
import {
  CAR_HALF,
  CODE_ALPHABET,
  CRIT_MULT,
  GHOSTS,
  OVERCLOCK_MAX,
  OVERCLOCK_MIN,
  PART_IDS,
  RED_ZONE_OC,
  SHAKEOFF_CHANCE_MAX,
  SLOT_IDS,
  TRACK_END,
  WALL_BLOCK_COUNT,
  clampOverclock,
  computeBuildStats,
  createClash,
  decodeVsCode,
  encodeVsCode,
  heatOf,
  isRedZone,
  massOfLoadout,
  modelTitle,
  pickConveyorParts,
  powerOfLoadout,
  predictImpactEnergy,
  runClash,
  shakeOffChance,
  snapOverclock,
  suggestSlot,
  targetForRound,
  type ClashConfig,
  type ClashEvent,
  type ClashTarget,
  type Loadout,
  type PartId,
  type SlotId,
  type VsCode,
} from '../core';

const ROCKET: Loadout = { back: 'rocket' };
const WALL: ClashTarget = { kind: 'wall' };
const ghost = (loadout: Loadout, overclock = 1, name = '@TEST'): ClashTarget => ({
  kind: 'ghost',
  name,
  loadout,
  overclock,
});

function firstOf<T extends ClashEvent['type']>(events: readonly ClashEvent[], type: T) {
  return events.find((e): e is Extract<ClashEvent, { type: T }> => e.type === type);
}

function countOf(events: readonly ClashEvent[], type: ClashEvent['type']): number {
  return events.filter((e) => e.type === type).length;
}

describe('determinism', () => {
  const busy: ClashConfig = {
    player: { back: 'rocket', top: 'duck_head', front: 'spring', core: 'bomb' },
    overclock: 1.8,
    target: targetForRound(5),
    seed: 4242,
  };

  it('replays identical seeds with zero drift (events + final snapshot)', () => {
    const a = runClash(busy);
    const b = runClash(busy);
    expect(JSON.stringify(a.events)).toBe(JSON.stringify(b.events));
    expect(JSON.stringify(a.snapshot)).toBe(JSON.stringify(b.snapshot));
    expect(a.result).toEqual(b.result);
  });

  it('is independent of how the tick stream is chunked', () => {
    const whole = runClash(busy);
    const sim = createClash(busy);
    const events: ClashEvent[] = [];
    while (!sim.isDone()) {
      // Ragged batch sizes on purpose: the sim must not care how it is pumped
      for (let i = 0; i < 1 + (sim.getSnapshot().tick % 5) && !sim.isDone(); i++) {
        events.push(...sim.step());
      }
    }
    expect(JSON.stringify(events)).toBe(JSON.stringify(whole.events));
    expect(JSON.stringify(sim.getSnapshot())).toBe(JSON.stringify(whole.snapshot));
  });

  it('produces identical snapshots at identical tick counts mid-fight', () => {
    const a = createClash(busy);
    const b = createClash(busy);
    for (let i = 0; i < 200; i++) {
      expect(JSON.stringify(a.step())).toBe(JSON.stringify(b.step()));
    }
    expect(JSON.stringify(a.getSnapshot())).toBe(JSON.stringify(b.getSnapshot()));
  });

  it('changes debris scatter when the seed changes', () => {
    const cfg = (seed: number): ClashConfig => ({ player: ROCKET, overclock: 1, target: WALL, seed });
    const a = runClash(cfg(1)).snapshot.debris;
    const b = runClash(cfg(2)).snapshot.debris;
    expect(a.length).toBe(WALL_BLOCK_COUNT);
    expect(a.map((d) => d.x)).not.toEqual(b.map((d) => d.x));
  });

  it('stops producing events once the clash is over', () => {
    const sim = createClash({ player: ROCKET, overclock: 1, target: WALL, seed: 3 });
    while (!sim.isDone()) sim.step();
    expect(sim.step()).toEqual([]);
    expect(sim.getResult()?.winner).toBe('player');
  });
});

describe('part bonuses and predicted impact energy', () => {
  it('satisfies the round-1 promise: one rocket predicts 850+ J and clears all 18 dummy blocks', () => {
    const predicted = predictImpactEnergy(ROCKET, 1, WALL);
    expect(predicted).toBeGreaterThanOrEqual(850);
    for (let seed = 1; seed <= 12; seed++) {
      const run = runClash({ player: ROCKET, overclock: 1, target: WALL, seed });
      expect(run.result.winner).toBe('player');
      expect(run.result.reason).toBe('wall_cleared');
      expect(run.result.blocksBroken).toBe(WALL_BLOCK_COUNT);
      expect(firstOf(run.events, 'wall_break')?.joules).toBe(predicted);
    }
  });

  it('cuts the engine once the nose reaches the last column, so the machine stops on the rail', () => {
    // The hero shot after the wall smash: no machine crawling off the far end of the rail,
    // across the thrust range the API allows (round 1 itself is always one rocket at 1.0x)
    const builds: [Loadout, number][] = [
      [{}, 1],
      [ROCKET, 1],
      [ROCKET, OVERCLOCK_MAX],
      [{ back: 'rocket', core: 'rocket' }, OVERCLOCK_MAX],
    ];
    for (const [loadout, oc] of builds) {
      for (const seed of [1, 2, 3, 4, 5, 6]) {
        const sim = createClash({ player: loadout, overclock: oc, target: WALL, seed });
        const events: ClashEvent[] = [];
        let cutAt: number | null = null;
        while (!sim.isDone()) {
          events.push(...sim.step());
          const car = sim.getSnapshot().player;
          // Still thrusting up to the last column, engine off from the tick after it is reached
          if (cutAt === null && car.thrustNow === 0 && car.x > 2.4) cutAt = car.x;
        }
        const tag = `${JSON.stringify(loadout)} @${oc} seed ${seed}`;
        const car = sim.getSnapshot().player;
        expect(cutAt, tag).not.toBeNull();
        expect(cutAt!, tag).toBeGreaterThanOrEqual(2.9);
        expect(cutAt!, tag).toBeLessThan(3.2);
        expect(car.x + CAR_HALF, tag).toBeLessThanOrEqual(TRACK_END);
        expect(car.y, tag).toBe(0);
        expect(car.thrustNow, tag).toBe(0);
        expect(sim.getResult()?.blocksBroken, tag).toBe(WALL_BLOCK_COUNT);
        expect(firstOf(events, 'wall_break')?.cause, tag).toBe('direct');
      }
    }
  });

  it('matches the real first impact exactly for wall and ghost targets', () => {
    const cases: [Loadout, number, ClashTarget][] = [
      [{}, 1, WALL],
      [ROCKET, 1, WALL],
      [ROCKET, 1.3, WALL],
      [{ back: 'rocket', front: 'anvil' }, 1, WALL],
      [ROCKET, 1, targetForRound(2)],
      [ROCKET, 1.4, targetForRound(3)],
      [{ back: 'rocket', core: 'spring' }, 1, targetForRound(4)],
      [{ back: 'rocket', front: 'anvil' }, 1.2, targetForRound(5)],
    ];
    for (const [loadout, oc, target] of cases) {
      const predicted = predictImpactEnergy(loadout, oc, target);
      const run = runClash({ player: loadout, overclock: oc, target, seed: 99 });
      const impact = firstOf(run.events, 'hit') ?? firstOf(run.events, 'wall_break');
      expect(impact, `${JSON.stringify(loadout)} @${oc}`).toBeDefined();
      expect(impact?.joules).toBe(predicted);
    }
  });

  it('makes every part change the build stats in its own direction', () => {
    const base = computeBuildStats(ROCKET, 1);
    expect(massOfLoadout(ROCKET)).toBe(base.mass);

    const anvil = computeBuildStats({ ...ROCKET, front: 'anvil' }, 1);
    expect(anvil.mass).toBeGreaterThan(base.mass);
    expect(anvil.power).toBe(2);
    expect(anvil.thrust).toBe(base.thrust);

    const duck = computeBuildStats({ ...ROCKET, top: 'duck_head' }, 1);
    expect(duck.power).toBe(base.power);
    expect(duck.hasDuck).toBe(true);

    expect(computeBuildStats({}, 1).hasRocket).toBe(false);
    expect(computeBuildStats({ core: 'spring' }, 1).hasSpring).toBe(true);
    expect(computeBuildStats({ core: 'magnet' }, 1).hasMagnet).toBe(true);
    expect(computeBuildStats({ core: 'bomb' }, 1).hasBomb).toBe(true);
    for (const part of PART_IDS) {
      expect(computeBuildStats({ core: part }, 1).partCount).toBe(1);
    }
  });

  it('raises predicted energy with overclock and lets the anvil roughly double delivered joules', () => {
    const at1 = predictImpactEnergy(ROCKET, 1, WALL);
    const at15 = predictImpactEnergy(ROCKET, OVERCLOCK_MAX - 0.5, WALL);
    expect(at15).toBeGreaterThan(at1);
    expect(at15).toBeLessThan(at1 * 1.6);

    // Same thrust over the same gap: the x2 power dominates, rolling drag only trims it slightly
    const anvil = predictImpactEnergy({ ...ROCKET, front: 'anvil' }, 1, WALL);
    expect(anvil).toBeGreaterThan(at1 * 1.9);
    expect(anvil).toBeLessThan(at1 * 2.1);

    // Heavier with the same thrust reaches the wall a touch slower
    const duck = predictImpactEnergy({ ...ROCKET, top: 'duck_head' }, 1, WALL);
    expect(duck).toBeLessThan(at1);
    expect(duck).toBeGreaterThan(at1 * 0.95);

    expect(powerOfLoadout({ front: 'anvil', core: 'anvil' })).toBe(3);
  });

  it('lets the duck head crit for x1.5 with a comedy tag (prediction stays nominal)', () => {
    const player: Loadout = { back: 'rocket', top: 'duck_head' };
    let crits = 0;
    let plain = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const run = runClash({ player, overclock: 1, target: ghost(ROCKET), seed });
      const hit = firstOf(run.events, 'hit');
      if (!hit) throw new Error('expected a head-on hit');
      const ratio = hit.joules / hit.energy;
      if (hit.crit) {
        crits++;
        expect(ratio, `seed ${seed}`).toBeCloseTo(CRIT_MULT, 9);
        expect(hit.tags).toContain('quack');
        expect(hit.playerDealt / hit.enemyDealt).toBeCloseTo(CRIT_MULT, 9);
      } else {
        plain++;
        expect(ratio, `seed ${seed}`).toBeCloseTo(1, 9);
        expect(hit.tags).not.toContain('quack');
        expect(hit.playerDealt).toBeCloseTo(hit.enemyDealt, 9);
      }
    }
    expect(crits).toBeGreaterThan(0);
    expect(plain).toBeGreaterThan(0);
    // The LED prediction is the honest nominal number: raw energy, never padded by luck
    const firstPlain = runClash({ player, overclock: 1, target: ghost(ROCKET), seed: 1 });
    const firstHit = firstOf(firstPlain.events, 'hit');
    if (!firstHit) throw new Error('expected a head-on hit');
    expect(predictImpactEnergy(player, 1, ghost(ROCKET))).toBeCloseTo(firstHit.energy, 9);
  });

  it('gives stacked rockets diminishing thrust', () => {
    const one = computeBuildStats(ROCKET, 1).thrust;
    const two = computeBuildStats({ back: 'rocket', core: 'rocket' }, 1).thrust;
    const bare = computeBuildStats({}, 1).thrust;
    expect(two - bare).toBeCloseTo((one - bare) * 1.6, 9);
  });

  it('reports hit damage split by relative power', () => {
    const run = runClash({
      player: { back: 'rocket', front: 'anvil' },
      overclock: 1,
      target: ghost(ROCKET),
      seed: 7,
    });
    const hit = firstOf(run.events, 'hit');
    if (!hit) throw new Error('expected a head-on hit');
    expect(hit.energy).toBeGreaterThan(0);
    expect(hit.joules).toBeCloseTo(hit.energy * 2, 9);
    expect(hit.playerDealt / hit.enemyDealt).toBeCloseTo(2, 9);
    expect(hit.crit).toBe(false);
  });
});

describe('magnet yank / spring launch / bomb shockwave', () => {
  it('magnet rips off a light front part at close range and adds its mass', () => {
    const before = computeBuildStats({ back: 'rocket', front: 'magnet' }, 1).mass;
    const enemyBefore = computeBuildStats({ back: 'rocket', front: 'spring' }, 1).mass;
    const sim = createClash({
      player: { back: 'rocket', front: 'magnet' },
      overclock: 1,
      target: ghost({ back: 'rocket', front: 'spring' }),
      seed: 3,
    });
    let yank: ClashEvent | undefined;
    for (let i = 0; i < 300 && !yank; i++) yank = sim.step().find((e) => e.type === 'magnet_yank');
    expect(yank).toMatchObject({ car: 'player', target: 'enemy', part: 'spring' });
    const snap = sim.getSnapshot();
    expect(snap.enemy?.parts.front).toBeUndefined();
    expect(snap.enemy?.mass).toBe(enemyBefore - 6);
    expect(snap.player.captured).toEqual(['spring']);
    expect(snap.player.mass).toBe(before + 6);
  });

  it('cannot yank a part that is bolted down too well (anvil)', () => {
    const run = runClash({
      player: { back: 'rocket', front: 'magnet' },
      overclock: 1,
      target: ghost({ back: 'rocket', front: 'anvil' }),
      seed: 3,
    });
    expect(countOf(run.events, 'magnet_yank')).toBe(0);
  });

  it('spring flings the opponent airborne and slams it a second time on landing', () => {
    let sawAirborne = false;
    const sim = createClash({
      player: { back: 'rocket', front: 'spring' },
      overclock: 1,
      target: targetForRound(2),
      seed: 5,
    });
    const events: ClashEvent[] = [];
    while (!sim.isDone()) {
      events.push(...sim.step());
      const enemy = sim.getSnapshot().enemy;
      if (enemy?.launched && enemy.y > 0.5) sawAirborne = true;
    }
    const hit = firstOf(events, 'hit');
    expect(hit?.tags).toContain('spring');
    expect(sawAirborne).toBe(true);
    const slam = firstOf(events, 'second_slam');
    expect(slam).toMatchObject({ car: 'enemy' });
    expect(slam?.joules).toBeGreaterThan(0);
  });

  it('bomb detonates on impact, scatters nearby junk and counts as a crit', () => {
    const run = runClash({ player: { back: 'rocket', core: 'bomb' }, overclock: 1, target: WALL, seed: 5 });
    const blast = firstOf(run.events, 'bomb_blast');
    expect(blast).toMatchObject({ car: 'player', radius: 2.8 });
    expect(blast?.joules).toBeCloseTo(blast!.energy * CRIT_MULT, 9);
    expect(run.events.filter((e) => e.type === 'wall_break' && e.cause === 'blast').length).toBeGreaterThan(10);
    expect(run.result.blocksBroken).toBe(WALL_BLOCK_COUNT);
    expect(run.snapshot.player.parts.core).toBeUndefined();
  });

  it('bomb goes off after the hit damage so torn-off parts are already airborne', () => {
    const run = runClash({
      player: { back: 'rocket', core: 'bomb' },
      overclock: 1,
      target: targetForRound(5),
      seed: 1,
    });
    const order = run.events.filter((e) => e.type === 'hit' || e.type === 'bomb_blast').map((e) => e.type);
    expect(order[0]).toBe('hit');
    expect(order).toContain('bomb_blast');
    expect(order.length).toBeGreaterThanOrEqual(3);
  });

  it('throws broken parts on a gravity arc that settles on a surface', () => {
    const run = runClash({ player: { back: 'rocket', top: 'duck_head' }, overclock: 1, target: targetForRound(3), seed: 11 });
    const broken = run.events.filter((e) => e.type === 'break');
    expect(broken.length).toBeGreaterThan(0);
    let settled = 0;
    for (const ev of broken) {
      if (ev.type !== 'break') continue;
      const d = run.snapshot.debris.find((x) => x.id === ev.debrisId);
      expect(d, `debris ${ev.debrisId}`).toBeDefined();
      for (const v of [d!.x, d!.y, d!.z, d!.vx, d!.vy, d!.rot]) expect(Number.isFinite(v)).toBe(true);
      if (!d?.rest) continue;
      settled++;
      // Rail top (+0.18 rest offset) or the desk below the rail edge
      const surface = Math.abs(d.y - 0.18) < 1e-6 || Math.abs(d.y + 0.17) < 1e-6;
      expect(surface, `resting height ${d.y}`).toBe(true);
      expect(d.vy).toBe(0);
    }
    expect(settled).toBeGreaterThan(0);
  });
});

describe('overclock heat risk', () => {
  const risky: Loadout = { back: 'rocket', top: 'duck_head', front: 'spring', core: 'bomb' };

  it('has zero risk up to the red line and scales to the documented max', () => {
    expect(shakeOffChance(OVERCLOCK_MIN)).toBe(0);
    expect(shakeOffChance(RED_ZONE_OC)).toBe(0);
    expect(isRedZone(RED_ZONE_OC)).toBe(false);
    expect(isRedZone(RED_ZONE_OC + 0.05)).toBe(true);
    expect(shakeOffChance(OVERCLOCK_MAX)).toBeCloseTo(SHAKEOFF_CHANCE_MAX, 12);
    expect(shakeOffChance(OVERCLOCK_MAX + 5)).toBeCloseTo(SHAKEOFF_CHANCE_MAX, 12);
    expect(heatOf(1)).toBe(0);
    expect(heatOf(2)).toBe(1);
    expect(clampOverclock(9)).toBe(OVERCLOCK_MAX);
    expect(clampOverclock(Number.NaN)).toBe(OVERCLOCK_MIN);
  });

  /** Launch risk is resolved on the very first tick, so one step is enough to read it. */
  function launchRisk(overclock: number, seed: number, target: ClashTarget = WALL) {
    const sim = createClash({ player: risky, overclock, target, seed });
    const events = sim.step();
    return { events, parts: Object.keys(sim.getSnapshot().player.parts) };
  }

  it('never shakes a part loose outside the red zone', () => {
    for (let seed = 1; seed <= 120; seed++) {
      for (const oc of [1, 1.2, 1.35, RED_ZONE_OC]) {
        const { events, parts } = launchRisk(oc, seed, targetForRound(2));
        expect(countOf(events, 'shakeoff'), `seed ${seed} @${oc}`).toBe(0);
        expect(parts, `seed ${seed} @${oc}`).toHaveLength(4);
      }
    }
  });

  it('shakes exactly one external part loose on some seeds and not others', () => {
    const shaken: number[] = [];
    const kept: number[] = [];
    for (let seed = 1; seed <= 40; seed++) {
      const { events, parts } = launchRisk(OVERCLOCK_MAX, seed);
      const offs = events.filter(
        (e): e is Extract<ClashEvent, { type: 'shakeoff' }> => e.type === 'shakeoff' && e.car === 'player',
      );
      if (offs.length > 0) {
        expect(offs.length, `seed ${seed}`).toBe(1);
        expect(parts, `seed ${seed}`).toHaveLength(3);
        expect(parts).not.toContain(offs[0].slot);
        shaken.push(seed);
      } else {
        expect(parts, `seed ${seed}`).toHaveLength(4);
        kept.push(seed);
      }
    }
    // Roughly the documented 35% at full overclock
    expect(shaken.length).toBeGreaterThanOrEqual(8);
    expect(shaken.length).toBeLessThanOrEqual(18);
    expect(kept.length).toBeGreaterThan(0);
  });

  it('picks the same part for the same seed every time', () => {
    const once = runClash({ player: risky, overclock: OVERCLOCK_MAX, target: WALL, seed: 7 });
    const again = runClash({ player: risky, overclock: OVERCLOCK_MAX, target: WALL, seed: 7 });
    const off = firstOf(once.events, 'shakeoff');
    expect(off).toMatchObject({ car: 'player' });
    expect(JSON.stringify(off)).toBe(JSON.stringify(firstOf(again.events, 'shakeoff')));
  });

  it('delivers more thrust in the red zone (the reward side of the trade)', () => {
    const safe = computeBuildStats(ROCKET, RED_ZONE_OC).thrust;
    const maxed = computeBuildStats(ROCKET, OVERCLOCK_MAX).thrust;
    expect(maxed).toBeGreaterThan(safe);
  });
});

describe('?vs=CODE challenge codec', () => {
  const slotSymbols = [undefined, ...PART_IDS] as (PartId | undefined)[];

  function loadoutFrom(digits: number[]): Loadout {
    const out: Loadout = {};
    digits.forEach((d, i) => {
      const part = slotSymbols[d];
      if (part) out[SLOT_IDS[i] as SlotId] = part;
    });
    return out;
  }

  it('round-trips every slot combination at every overclock detent', () => {
    const detents = [1, 1.05, 1.4, 1.55, 1.75, 2];
    for (let code = 0; code < 7 * 7 * 7 * 7; code++) {
      let rest = code;
      const digits = SLOT_IDS.map(() => {
        const d = rest % 7;
        rest = (rest - d) / 7;
        return d;
      });
      const loadout = loadoutFrom(digits);
      for (const oc of detents) {
        const decoded = decodeVsCode(encodeVsCode(loadout, oc));
        expect(decoded?.overclock, `${code} @${oc}`).toBe(oc);
        expect(JSON.stringify(decoded?.loadout), `${code} @${oc}`).toBe(JSON.stringify(loadout));
      }
    }
  });

  it('is 6 characters from the unambiguous alphabet, upper-case and checksummed', () => {
    const code = encodeVsCode({ front: 'anvil', top: 'duck_head', back: 'rocket', core: 'bomb' }, 1.5);
    expect(code).toHaveLength(6);
    for (const ch of code) expect(CODE_ALPHABET).toContain(ch);
    expect(decodeVsCode(code.toLowerCase())).toEqual(decodeVsCode(code));
    expect(decodeVsCode(` ${code} `)).not.toBeNull();
    for (const bad of ['', 'ABC', 'ABCDEFG', '@@@@@@', code.slice(0, 5) + (code[5] === 'A' ? 'B' : 'A')]) {
      expect(decodeVsCode(bad), JSON.stringify(bad)).toBeNull();
    }
    // 'H' is beyond the six parts in a slot position
    expect(decodeVsCode('HAAAA' + encodeVsCode({}, 1)[5])).toBeNull();
  });

  it('snaps arbitrary knob readings onto detents', () => {
    for (const oc of [1, 1.5, 1.95, 2]) expect(snapOverclock(oc)).toBe(oc);
    expect(snapOverclock(1.23)).toBeCloseTo(1.25, 9);
    expect(snapOverclock(7)).toBe(2);
  });

  it('injects the challenged machine as the round-5 target only', () => {
    const vs: VsCode = { loadout: { back: 'rocket', core: 'bomb', top: 'duck_head' }, overclock: 1.65 };
    const final = targetForRound(5, vs);
    expect(final.kind).toBe('ghost');
    expect(final).toMatchObject({ loadout: vs.loadout, overclock: vs.overclock });
    expect((final as { name: string }).name).toContain('@GHOST');
    for (const round of [1, 2, 3, 4]) {
      expect(JSON.stringify(targetForRound(round, vs))).toBe(JSON.stringify(targetForRound(round)));
    }
    expect(targetForRound(5)).toMatchObject({ loadout: GHOSTS[3].loadout });
  });
});

describe('win / loss verdicts', () => {
  it('loses by flying off the home end of the rail', () => {
    const run = runClash({
      player: { back: 'rocket', top: 'duck_head' },
      overclock: 1,
      target: targetForRound(3),
      seed: 11,
    });
    expect(firstOf(run.events, 'out_of_bounds')).toMatchObject({ car: 'player' });
    expect(run.result).toMatchObject({ winner: 'enemy', reason: 'out_of_bounds' });
    expect(run.snapshot.player.out).toBe(true);
  });

  it('loses when the chassis gives out', () => {
    const run = runClash({ player: { back: 'rocket', core: 'bomb' }, overclock: 1, target: targetForRound(5), seed: 1 });
    expect(firstOf(run.events, 'core_destroyed')).toMatchObject({ car: 'player' });
    expect(run.result).toMatchObject({ winner: 'enemy', reason: 'core_destroyed' });
    expect(run.snapshot.player.destroyed).toBe(true);
    expect(run.snapshot.player.hp).toBe(0);
  });

  it('conserves momentum on the core impulse and throws the lighter machine further', () => {
    const displacement = (enemyLoadout: Loadout): number => {
      const sim = createClash({ player: ROCKET, overclock: 1, target: ghost(enemyLoadout), seed: 21 });
      let hitAt: number | null = null;
      let startX = 0;
      for (let i = 0; i < 400; i++) {
        const evs = sim.step();
        const enemy = sim.getSnapshot().enemy;
        if (!enemy) throw new Error('ghost missing');
        if (hitAt === null && evs.some((e) => e.type === 'hit')) {
          hitAt = i;
          startX = enemy.x;
        } else if (hitAt !== null && i === hitAt + 12) {
          return enemy.x - startX;
        }
      }
      throw new Error('no hit');
    };
    const light = displacement(ROCKET);
    const heavy = displacement({ back: 'rocket', front: 'magnet' });
    expect(light).toBeGreaterThan(0);
    expect(heavy).toBeGreaterThan(0);
    expect(heavy).toBeLessThan(light);
  });

  it('ends every round with exactly one verdict event and a result', () => {
    const targets = [1, 2, 3, 4, 5].map((r) => targetForRound(r));
    for (const target of targets) {
      for (const seed of [1, 2, 3]) {
        const run = runClash({ player: { back: 'rocket', top: 'duck_head' }, overclock: 1, target, seed });
        const ends = run.events.filter((e) => e.type === 'end');
        expect(ends, `${(target as { name?: string }).name ?? 'wall'} seed ${seed}`).toHaveLength(1);
        expect(run.snapshot.done).toBe(true);
        expect(run.snapshot.result).toEqual(run.result);
        expect(ends[0]).toMatchObject({ winner: run.result.winner, reason: run.result.reason });
      }
    }
  });
});

describe('build helpers', () => {
  it('offers three distinct conveyor parts deterministically from the seed', () => {
    for (const seed of [0, 1, 42, 9999]) {
      const a = pickConveyorParts(seed);
      expect(a).toEqual(pickConveyorParts(seed));
      expect(a).toHaveLength(3);
      expect(new Set(a).size).toBe(3);
      for (const p of a) expect(PART_IDS).toContain(p);
    }
    expect(pickConveyorParts(1)).not.toEqual(pickConveyorParts(2));
  });

  it('auto-installs into the home slot, then the first free one, else nothing', () => {
    expect(suggestSlot({}, 'rocket')).toBe('back');
    expect(suggestSlot({}, 'anvil')).toBe('front');
    expect(suggestSlot({}, 'bomb')).toBe('core');
    expect(suggestSlot({}, 'duck_head')).toBe('top');
    expect(suggestSlot({ back: 'rocket' }, 'rocket')).toBe('front');
    expect(suggestSlot({ front: 'spring' }, 'anvil')).toBe('top');
    expect(
      suggestSlot({ front: 'rocket', top: 'rocket', back: 'rocket', core: 'rocket' }, 'rocket'),
    ).toBeNull();
  });

  it('names the model after its installed parts', () => {
    expect(modelTitle({ front: 'anvil', top: 'duck_head', back: 'rocket' })).toBe('铁砧鸭头火箭机');
    expect(modelTitle({ top: 'duck_head', back: 'rocket', core: 'anvil' })).toBe('鸭头火箭铁砧机');
    expect(modelTitle({})).toBe('裸底盘机');
  });

  it('maps rounds to the wall then the four preset ghosts', () => {
    expect(targetForRound(1).kind).toBe('wall');
    expect(GHOSTS.map((g) => g.name)).toEqual(['@DUCK_LORD', '@ANVIL_99', '@MAGNETO', '@UNIT_00']);
    expect(targetForRound(2)).toMatchObject({ name: '@DUCK_LORD' });
    expect(targetForRound(3)).toMatchObject({ name: '@ANVIL_99' });
    expect(targetForRound(4)).toMatchObject({ name: '@MAGNETO' });
    expect(targetForRound(5)).toMatchObject({ name: '@UNIT_00' });
    expect(targetForRound(9)).toMatchObject({ name: '@UNIT_00' });
  });
});
