import { describe, expect, it } from 'vitest';
import {
  LAB_LEVELS,
  LAB_OVERCLOCKS,
  OVERCLOCK_DETENTS,
  computeBuildStats,
  judgeLab,
  labBuild,
  labCapacity,
  labFill,
  labLayout,
  labLevelById,
  labShelf,
  labSpoilers,
  labUndoSlots,
  labUnlockedSlots,
  makeBuild,
  playLab,
  runLab,
  type ClashEvent,
  type ClashResult,
  type LabLevel,
  type LabRun,
  type PartId,
  type WinReason,
} from '@core/index';

const L1 = labLevelById('lab-01')!;
const L4 = labLevelById('lab-04')!;
const L8 = labLevelById('lab-08')!;

function fakeRun(winner: 'player' | 'enemy', reason: WinReason, events: [number, ClashEvent][]): LabRun {
  const result: ClashResult = {
    winner,
    reason,
    decideTick: 999,
    endTick: 999,
    blocksBroken: 0,
    maxHitEnergy: 0,
    totalEnergy: 0,
    maxCombo: 0,
  };
  return { result, events: events.map(([tick, event]) => ({ tick, event })) };
}

const outEnemy: ClashEvent = { type: 'out_of_bounds', car: 'enemy' };
const outPlayer: ClashEvent = { type: 'out_of_bounds', car: 'player' };
const coreEnemy: ClashEvent = { type: 'core_destroyed', car: 'enemy' };

function judge(level: LabLevel, parts: PartId[], run: LabRun, oc = 1) {
  return judgeLab(level, parts, labBuild(level, parts, oc)!, run);
}

describe('crash lab levels', () => {
  it('ships chapter 1 with unique ids and well-formed orders', () => {
    expect(LAB_LEVELS).toHaveLength(8);
    expect(new Set(LAB_LEVELS.map((l) => l.id)).size).toBe(8);
    for (const l of LAB_LEVELS) {
      expect(new Set(l.bin).size).toBe(l.bin.length);
      if (l.kind === 'teach') {
        expect(l.slotCap).toBeLessThan(l.bin.length);
        expect(l.lesson?.length).toBeGreaterThan(0);
        expect(l.stars.length).toBeLessThanOrEqual(2);
        for (const p of l.lesson!) expect(l.bin).toContain(p);
      } else {
        expect(l.stars).toHaveLength(2);
      }
    }
  });

  it('offers every knob detent', () => {
    expect(LAB_OVERCLOCKS).toHaveLength(OVERCLOCK_DETENTS);
    expect(LAB_OVERCLOCKS[0]).toBe(1);
  });
});

describe('labLayout', () => {
  it('does not care where or in what order the player dropped the parts', () => {
    const a = labLayout(L4, ['wedge', 'rocket', 'anvil', 'spring']);
    const b = labLayout(L4, ['spring', 'anvil', 'rocket', 'wedge']);
    expect(a).toEqual(b);
    // bin order: rocket back; wedge front; spring and anvil spill into top, core in that order.
    expect(a).toEqual({ back: 'rocket', front: 'wedge', top: 'spring', core: 'anvil' });
  });

  it('spills a second same-slot part into ext_rear after the base slots', () => {
    expect(labLayout(L4, ['rocket', 'gas_canister', 'wedge', 'mag_thief', 'inflatable_hammer'])).toEqual({
      back: 'rocket',
      front: 'wedge',
      core: 'mag_thief',
      top: 'inflatable_hammer',
      ext_rear: 'gas_canister',
    });
  });

  it('keeps locked parts in place and never moves player parts into them', () => {
    const lo = labLayout(L8, ['rocket', 'bomb']);
    expect(lo).toEqual({ ext_front: 'anvil', back: 'rocket', core: 'bomb' });
    expect(labUnlockedSlots(L8)).toContain('ext_front');
    expect(labUndoSlots(L8, lo!)).toEqual(['core', 'back']);
  });

  it('refuses more parts than the order allows and ignores parts outside the bin', () => {
    expect(labCapacity(L1)).toBe(2);
    expect(labLayout(L1, ['rocket', 'anvil', 'mini_welder'])).toBeNull();
    expect(labLayout(L1, ['rocket', 'magnet' as PartId])).toEqual({ back: 'rocket' });
  });
});

describe('judgeLab', () => {
  it('clears an out order only on a clean ring-out and times it by the ring-out tick', () => {
    const j = judge(L4, ['rocket'], fakeRun('player', 'out_of_bounds', [[150, outEnemy]]));
    expect(j.cleared).toBe(true);
    expect(j.tick).toBe(150);
  });

  it('does not clear an out order on timeout, double ring-out or mutual destruction', () => {
    expect(judge(L4, ['rocket'], fakeRun('player', 'timeout', [])).cleared).toBe(false);
    expect(judge(L4, ['rocket'], fakeRun('player', 'timeout', [[700, outEnemy]])).cleared).toBe(false);
    expect(
      judge(L4, ['rocket'], fakeRun('player', 'out_of_bounds', [[100, outEnemy], [110, outPlayer]])).cleared,
    ).toBe(false);
    expect(judge(L4, ['rocket'], fakeRun('player', 'mutual_destruction', [[90, coreEnemy]])).cleared).toBe(false);
    expect(judge(L4, ['rocket'], fakeRun('enemy', 'out_of_bounds', [[90, outPlayer]])).cleared).toBe(false);
  });

  it('does not clear a core order on a ring-out win, mutual destruction or a core kill after the player fell off', () => {
    expect(judge(L8, ['bomb'], fakeRun('player', 'out_of_bounds', [[80, outEnemy]])).cleared).toBe(false);
    expect(
      judge(L8, ['bomb'], fakeRun('player', 'mutual_destruction', [[80, coreEnemy], [80, { type: 'core_destroyed', car: 'player' }]]))
        .cleared,
    ).toBe(false);
    expect(
      judge(L8, ['bomb'], fakeRun('player', 'core_destroyed', [[100, outPlayer], [120, coreEnemy]])).cleared,
    ).toBe(false);
    const ok = judge(L8, ['bomb'], fakeRun('player', 'core_destroyed', [[40, outEnemy], [212, coreEnemy]]));
    expect(ok.cleared).toBe(true);
    expect(ok.tick).toBe(212);
  });

  it('counts locked parts in the mass but not in the part count', () => {
    const j = judge(L8, ['bomb', 'rocket'], fakeRun('player', 'core_destroyed', [[100, coreEnemy]]));
    expect(j.parts).toBe(2);
    expect(j.mass).toBe(38 + 16 + 6 + 4);
  });

  it('grades each star rule on its own and never without a clear', () => {
    const lvl = (stars: LabLevel['stars']): LabLevel => ({ ...L4, stars });
    const win = fakeRun('player', 'out_of_bounds', [[200, outEnemy]]);
    const lose = fakeRun('enemy', 'out_of_bounds', [[200, outPlayer]]);
    const parts: PartId[] = ['rocket', 'wedge'];
    const mass = 24 + 4 + 5;
    expect(judge(lvl([{ kind: 'maxMass', kg: mass }, { kind: 'maxMass', kg: mass - 1 }]), parts, win).stars).toEqual([true, true, false]);
    expect(judge(lvl([{ kind: 'maxTick', tick: 200 }, { kind: 'maxTick', tick: 199 }]), parts, win).stars).toEqual([true, true, false]);
    expect(judge(lvl([{ kind: 'maxParts', n: 2 }, { kind: 'maxParts', n: 1 }]), parts, win).stars).toEqual([true, true, false]);
    expect(judge(lvl([{ kind: 'noPart', part: 'anvil' }, { kind: 'noPart', part: 'wedge' }]), parts, win).stars).toEqual([true, true, false]);
    expect(judge(lvl([{ kind: 'noFamily', family: 'propulsion' }, { kind: 'maxParts', n: 9 }]), parts, win).stars).toEqual([true, false, true]);
    expect(judge(lvl([{ kind: 'maxParts', n: 9 }, { kind: 'maxMass', kg: 999 }]), parts, lose).stars).toEqual([false, false, false]);
    expect(judge(lvl([]), parts, win).stars).toEqual([true, false, false]);
  });
});

describe('runLab', () => {
  it('replays a work order identically and stamps the deciding event', () => {
    const build = labBuild(L1, ['rocket', 'anvil'], 1)!;
    const a = runLab(L1, build);
    const b = runLab(L1, build);
    expect(a).toEqual(b);
    const j = judgeLab(L1, ['rocket', 'anvil'], build, a);
    expect(j.cleared).toBe(true);
    const ring = a.events.find((e) => e.event.type === 'out_of_bounds' && e.event.car === 'enemy')!;
    expect(j.tick).toBe(ring.tick);
    expect(j.tick!).toBeLessThanOrEqual(a.result.decideTick);
    expect(j.mass).toBe(computeBuildStats(build).mass);
  });

  it('solves the first order with the known answer and refuses one without thrust', () => {
    expect(playLab(L1, ['rocket', 'anvil'], 1)!.judgement.cleared).toBe(true);
    expect(playLab(L1, ['anvil', 'mini_welder'], 1)!.judgement.cleared).toBe(false);
    expect(playLab(L1, ['anvil', 'mini_welder', 'rocket'], 1)).toBeNull();
  });

  it('uses the full opponent build of the order, not a ghost lookup', () => {
    expect(L1.target).toEqual(makeBuild({ back: 'rocket', top: 'duck_head' }));
  });
});

describe('labSpoilers', () => {
  const names = { wedge: '楔形铲', rocket: 'Rocket' } as const;
  it('finds names and nicknames (zh substring, en whole word)', () => {
    expect(labSpoilers('请用铲子', ['wedge'], names, 'zh')).toEqual(['铲']);
    expect(labSpoilers('Bring a SCOOP.', ['wedge'], names, 'en')).toEqual(['scoop']);
    expect(labSpoilers('the rocketeer', ['rocket'], names, 'en')).toEqual([]);
    expect(labSpoilers('this tank will not budge', ['wedge', 'rocket'], names, 'en')).toEqual([]);
  });
});

describe('lab crate display order (shelf)', () => {
  it('every order lists its crate as a reordering of the bin, never the bin order itself', () => {
    for (const level of LAB_LEVELS) {
      const shelf = labShelf(level);
      expect(level.shelf, level.id).toBeDefined();
      expect([...shelf].sort(), level.id).toEqual([...level.bin].sort());
      expect(new Set(shelf).size, level.id).toBe(shelf.length);
      expect(shelf, level.id).not.toEqual(level.bin);
    }
  });

  it('labFill keeps each part the car accepts, up to the cap, in bin order', () => {
    const fill = labFill(L1, labShelf(L1));
    expect(fill).toHaveLength(labCapacity(L1));
    expect(fill).toEqual(L1.bin.filter((p) => fill.includes(p)));
    expect(labFill(L1, [])).toEqual([]);
  });
});
