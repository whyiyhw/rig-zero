import { describe, expect, it } from 'vitest';
import type { MachineBuild } from '../clashTypes';
import { DEFEAT_AXES, DEFEAT_CAUSES, diagnoseDefeat, threatOfPart, threatClassOf } from '../guidance';
import { CHASSIS_SPECS, makeBuild, massOfBuild, OVERCLOCK_MIN, OVERCLOCK_YELLOW_MIN } from '../parts';
import { PART_IDS, type PartId, type WinReason } from '../clashTypes';

/** A light machine. */
const light: MachineBuild = makeBuild({ back: 'rocket' }, { chassis: 'feather' });
/** A heavy machine. */
const heavy: MachineBuild = makeBuild({ front: 'anvil', core: 'magnet' }, { chassis: 'crawler' });
const foeLift: MachineBuild = makeBuild({ front: 'spring', back: 'rocket' });
const foeWedge: MachineBuild = makeBuild({ front: 'wedge', back: 'rocket' });
const foeBlast: MachineBuild = makeBuild({ core: 'bomb', back: 'rocket' });
const foeSpeed: MachineBuild = makeBuild({ back: 'rocket' }, { overclock: 1.8 });
const foePunch: MachineBuild = makeBuild({ front: 'anvil', back: 'rocket' });

const LOSSES: readonly WinReason[] = ['out_of_bounds', 'core_destroyed', 'mutual_destruction', 'timeout'];

describe('defeat diagnosis: the cause is the verdict event, never the threat class', () => {
  it('reads each lost verdict as its own cause and names one axis of tuning', () => {
    expect(diagnoseDefeat('out_of_bounds', light, foePunch)).toMatchObject({ cause: 'rail', axis: 'ballast' });
    expect(diagnoseDefeat('out_of_bounds', heavy, foeWedge)).toMatchObject({ cause: 'rail', axis: 'lighter' });
    expect(diagnoseDefeat('core_destroyed', light, foeBlast)).toMatchObject({ cause: 'durability', axis: 'hp' });
    expect(diagnoseDefeat('mutual_destruction', light, foePunch)).toMatchObject({ cause: 'trade', axis: 'hp' });
    expect(diagnoseDefeat('timeout', light, foeSpeed)).toMatchObject({ cause: 'clock', axis: 'thrust' });
    // the round-1 wall: a timeout there is a plain loss, not a durability comparison
    expect(diagnoseDefeat('timeout', light, null)).toMatchObject({ cause: 'wall', axis: 'thrust' });
    // a win is not a defeat: nothing to diagnose on the cleared wall
    expect(diagnoseDefeat('wall_cleared', light, null)).toBeNull();
  });

  it('keeps the four classes of the table in step with what it can return', () => {
    for (const r of LOSSES) {
      const d = diagnoseDefeat(r, light, foeLift)!;
      expect(DEFEAT_CAUSES).toContain(d.cause);
      expect(DEFEAT_AXES).toContain(d.axis);
    }
  });

  it('shoved off by a wedge: shed weight (it only gets under a heavier machine); by anything else, a spring included: ballast', () => {
    const wedgeAndSpring = makeBuild({ front: 'wedge', top: 'spring', back: 'rocket' });
    for (const me of [light, heavy]) {
      expect(diagnoseDefeat('out_of_bounds', me, foeWedge)!.axis).toBe('lighter');
      for (const foe of [foeLift, wedgeAndSpring, foeBlast, foeSpeed, foePunch, null]) expect(diagnoseDefeat('out_of_bounds', me, foe)!.axis).toBe('ballast');
    }
    expect(massOfBuild(heavy)).toBeGreaterThan(massOfBuild(light));
    expect(CHASSIS_SPECS.crawler.mass).toBeGreaterThan(0);
  });

  it('the threat class is only background: the cause stays the verdict even when the foe is a lifter', () => {
    const d = diagnoseDefeat('core_destroyed', light, foeLift)!;
    expect(d.cause).toBe('durability');
    expect(d.threat).toBe('lift');
    // and the same verdict against another foe keeps the same cause and axis
    const other = diagnoseDefeat('core_destroyed', light, foePunch)!;
    expect(other.cause).toBe(d.cause);
    expect(other.axis).toBe(d.axis);
  });

  it('a wall round names no trick at all (there is no foe to read)', () => {
    expect(diagnoseDefeat('timeout', light, null)!.threat).toBe('plain');
    expect(threatClassOf('plain')).toBeNull();
  });

  it('the knob warning follows the machine, not the verdict', () => {
    expect(diagnoseDefeat('timeout', makeBuild({ back: 'rocket' }, { overclock: OVERCLOCK_MIN }), null)!.hot).toBe(false);
    expect(diagnoseDefeat('timeout', makeBuild({ back: 'rocket' }, { overclock: OVERCLOCK_YELLOW_MIN }), null)!.hot).toBe(true);
    expect(diagnoseDefeat('core_destroyed', makeBuild({ back: 'rocket' }, { overclock: 2.5 }), foeBlast)!.hot).toBe(true);
  });

  it('is a pure read: the same inputs give the same diagnosis, and nothing is mutated', () => {
    const build = makeBuild({ back: 'rocket', front: 'wedge' }, { stars: { front: 2 }, overclock: 1.5 });
    const snapshot = JSON.stringify({ build, loadout: build.loadout, stars: build.stars });
    const a = diagnoseDefeat('out_of_bounds', build, foeLift);
    const b = diagnoseDefeat('out_of_bounds', build, foeLift);
    expect(a).toEqual(b);
    expect(JSON.stringify({ build, loadout: build.loadout, stars: build.stars })).toBe(snapshot);
  });

  it('deterministic over the whole verdict × foe matrix', () => {
    const foes: (MachineBuild | null)[] = [foeLift, foeBlast, foeSpeed, foePunch, null];
    for (const reason of LOSSES) {
      for (const foe of foes) {
        const first = diagnoseDefeat(reason, heavy, foe);
        const again = diagnoseDefeat(reason, heavy, foe);
        expect(again).toEqual(first);
        expect(first!.reason).toBe(reason);
      }
    }
  });
});

describe('per-part threat class (the codex counter line reads this)', () => {
  it('gives every part a class, and only the four trick classes carry one', () => {
    const cls = new Set<string>();
    for (const id of PART_IDS) {
      const t = threatOfPart(id as PartId);
      expect(['lift', 'blast', 'speed', 'punch', 'plain']).toContain(t);
      cls.add(t);
    }
    expect([...cls].sort()).toEqual(['blast', 'lift', 'plain', 'punch']);
    // speed is the whole machine running hot, never a single part
    expect(cls.has('speed')).toBe(false);
  });

  it('names the parts that carry each class', () => {
    expect(threatOfPart('spring')).toBe('lift');
    expect(threatOfPart('wedge')).toBe('lift');
    expect(threatOfPart('suction_grapple')).toBe('lift');
    expect(threatOfPart('bomb')).toBe('blast');
    expect(threatOfPart('microwave_core')).toBe('blast');
    expect(threatOfPart('anvil')).toBe('punch');
    expect(threatOfPart('buzzsaw')).toBe('punch');
    expect(threatOfPart('inflatable_hammer')).toBe('punch');
    expect(threatOfPart('rocket')).toBe('plain');
  });
});
