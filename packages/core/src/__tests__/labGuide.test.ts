import { describe, expect, it } from 'vitest';
import { LAB_LEVELS } from '../labLevels';
import { LAB_ALMOST_M, labAdvice, labBuild, labClearingDetents, labOcNudge, labRulePreview, type LabLevel } from '../lab';
import { OVERCLOCK_MIN } from '../parts';

const byId = (id: string): LabLevel => LAB_LEVELS.find((l) => l.id === id)!;
const L1 = byId('lab-01');
const L3 = byId('lab-03');
const L4 = byId('lab-04');
const L8 = byId('lab-08');

describe('labOcNudge (teaching overclock suggestion)', () => {
  it('order 3: the lesson set at the default detent is told to go two steps right to ×1.10', () => {
    expect(labClearingDetents(L3, ['mag_thief', 'rocket'])[0]).toBeCloseTo(1.1);
    expect(labOcNudge(L3, ['rocket', 'mag_thief'], OVERCLOCK_MIN)).toEqual({ target: 1.1, steps: 2 });
    expect(labOcNudge(L3, ['mag_thief', 'rocket'], 1.05)).toEqual({ target: 1.1, steps: 1 });
    // there: "launch" (steps 0); above the blue band and losing: back to the nearest blue answer
    expect(labOcNudge(L3, ['mag_thief', 'rocket'], 1.1)).toEqual({ target: 1.1, steps: 0 });
    const high = labOcNudge(L3, ['mag_thief', 'rocket'], 2.3)!;
    expect(high.steps).toBeLessThan(0);
    expect(high.target).toBeLessThanOrEqual(1.4 + 1e-9);
  });

  it('stays quiet without the full lesson set, on non-teaching orders, and where the default already clears', () => {
    expect(labOcNudge(L3, ['rocket'], OVERCLOCK_MIN)).toBeNull(); // short of the cap
    expect(labOcNudge(L3, ['rocket', 'anvil'], OVERCLOCK_MIN)).toBeNull(); // lesson part missing
    expect(labOcNudge(L1, ['rocket'], OVERCLOCK_MIN)).toBeNull(); // the bonus answer stays undiscovered
    expect(labOcNudge(L1, ['rocket', 'anvil'], OVERCLOCK_MIN)).toBeNull(); // clears at ×1.00 already
    expect(labOcNudge(L4, ['rocket', 'wedge'], OVERCLOCK_MIN)).toBeNull(); // apply order: never
  });

  it('fires on order 3 only across chapter 1 at the default detent', () => {
    const firing = LAB_LEVELS.filter((l) => l.kind === 'teach' && l.lesson).filter((l) => {
      const parts = [...l.lesson!, ...l.bin.filter((p) => !l.lesson!.includes(p))].slice(0, l.slotCap ?? l.bin.length);
      return labOcNudge(l, parts, OVERCLOCK_MIN) !== null;
    });
    expect(firing.map((l) => l.id)).toEqual(['lab-03']);
  });
});

describe('labAdvice (next step after a miss)', () => {
  it('orders the advice: red, core, nudge, almost, parts', () => {
    expect(labAdvice(L3, ['mag_thief', 'rocket'], 2.1, false, 0)).toEqual({ kind: 'red' });
    expect(labAdvice(L8, [], 1, false, 0)).toEqual({ kind: 'core' });
    expect(labAdvice(L3, ['mag_thief', 'rocket'], 1, false, 0)).toEqual({ kind: 'nudge', nudge: { target: 1.1, steps: 2 } });
    expect(labAdvice(L4, ['rocket'], 1, false, LAB_ALMOST_M - 0.1)).toEqual({ kind: 'almost' });
    expect(labAdvice(L4, ['rocket'], 1.4, false, 0.1)).toEqual({ kind: 'parts' }); // one more step leaves the blue band
    expect(labAdvice(L4, ['rocket'], 1, false, LAB_ALMOST_M + 0.1)).toEqual({ kind: 'parts' });
    expect(labAdvice(L4, ['rocket'], 1, true, 0)).toBeNull();
  });
});

describe('labRulePreview (live check of extra requests)', () => {
  it('checks part count, mass and banned parts now; time waits for a launch', () => {
    expect(labRulePreview(L1, ['rocket'], labBuild(L1, ['rocket'], 1))).toEqual(['ok']);
    expect(labRulePreview(L1, ['rocket', 'anvil'], labBuild(L1, ['rocket', 'anvil'], 1))).toEqual(['over']);
    const l4 = labRulePreview(L4, ['rocket'], labBuild(L4, ['rocket'], 1));
    expect(l4[0]).toBe('pending'); // maxTick
    expect(['ok', 'over']).toContain(l4[1]); // maxMass, judged on the build
    expect(labRulePreview(L4, [], null)).toEqual(['pending', 'ok']);
  });
});
